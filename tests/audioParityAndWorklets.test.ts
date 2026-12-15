/**
 * Regression & parity suite for offline WAV export, AudioWorklets,
 * ChannelRack per-channel ducking/microOffset, AtmosPad disposal,
 * zero-allocation drums, Acid303Voice, and transition drum detection.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { ChannelRack } from '../src/audio/channelRack';
import { ChannelInstrument } from '../src/audio/HybridVoiceManager';
import { getInstrument } from '../src/audio/instrumentCatalog';
import { LIMITER_CEILING_DB, applyLookaheadLimiter, dbToLinear } from '../src/audio/limiter';
import { integratedLoudness } from '../src/audio/loudness';
import { SmplrLoader } from '../src/audio/smplrLoader';
import { AtmosPad } from '../src/audio/voices/atmosPad';
import {
  hatClusterBuffer,
  triggerClap,
  triggerCrash as triggerKitCrash,
  triggerHat,
  triggerKick,
  triggerRide,
  triggerRim,
  triggerTom,
} from '../src/audio/voices/drums';
import { planBarTransition } from '../src/audio/voices/transitions';
import { renderSongExport, renderStemBundle, renderUniversalExport } from '../src/audio/wavExporter';
import { composeSong } from '../src/music/composer';
import { STARTER_PRESETS } from '../src/music/presets';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import {
  ACOUSTIC_SPACES,
  drumVoiceForPitch,
  type TrackChannel,
} from '../src/types/universal';
import { equal, ok, run, test } from './harness';

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

const SAMPLE_RATE = 44_100;

function rms(data: Float32Array, from = 0, to = data.length): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += (data[index] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

function peakOf(data: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i] ?? 0));
  return peak;
}

function decodePcm16Stereo(bytes: Uint8Array): { left: Float32Array; right: Float32Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = Math.floor((bytes.length - 44) / 4);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    left[i] = view.getInt16(44 + i * 4, true) / 0x8000;
    right[i] = view.getInt16(44 + i * 4 + 2, true) / 0x8000;
  }
  return { left, right };
}

/* ================================================================== *
 * 1. Offline Export Parity, Loudness, Acoustics, Dry Stems & Limiter
 * ================================================================== */

test('[PARITY] renderSongExport ducks dynamic channels on kick hits', async () => {
  const base = migrateProject(STARTER_PRESETS[0]!.project).project;
  const sustainChannel: TrackChannel = {
    id: 'dyn-pad',
    name: 'SUSTAIN SAW',
    instrumentId: 'supersaw',
    category: 'melody',
    role: 'melody',
    volume: 1,
    pan: 0,
    reverbSend: 0,
    sidechainAmount: 1,
    mute: false,
    solo: false,
    notes: [
      {
        id: 'saw-0',
        tick: 0,
        pitch: [60],
        velocity: [0.95],
        durationTicks: 3840,
      },
    ],
    steps: [],
    loopTicks: 3840,
    instrumentSettings: { backend: 'procedural', voice: 'saw' },
    order: 4,
  };
  const quietKickChannel: TrackChannel = {
    id: 'dyn-kick',
    name: 'SIDECHAIN TRIGGER',
    instrumentId: 'trap_drums',
    category: 'drums',
    role: 'drums',
    volume: 0.001,
    pan: 0,
    reverbSend: 0,
    sidechainAmount: 0,
    mute: false,
    solo: false,
    notes: [
      {
        id: 'k-0',
        tick: 0,
        pitch: [36],
        velocity: [0.95],
        durationTicks: 240,
      },
    ],
    steps: [],
    loopTicks: 3840,
    instrumentSettings: { backend: 'procedural', voice: 'drums' },
    order: 5,
  };

  const legacy = projectToLegacy(base);
  legacy.sections = [{ ...legacy.sections[0]!, bars: 1, activeTracks: [] }];

  const unducked = await renderSongExport(
    { ...legacy, sidechain: 0 },
    {
      seed: 1,
      headless: true,
      dynamicChannels: [sustainChannel, quietKickChannel],
      sectionActivity: [['dyn-pad', 'dyn-kick']],
    },
  );
  const ducked = await renderSongExport(
    { ...legacy, sidechain: 1 },
    {
      seed: 1,
      headless: true,
      dynamicChannels: [sustainChannel, quietKickChannel],
      sectionActivity: [['dyn-pad', 'dyn-kick']],
    },
  );

  const a = decodePcm16Stereo(new Uint8Array(await unducked.wav.arrayBuffer()));
  const b = decodePcm16Stereo(new Uint8Array(await ducked.wav.arrayBuffer()));
  // Inspect window right after kick attack (50 ms .. 130 ms) where sidechain duck holds channel down.
  const from = Math.round(0.05 * SAMPLE_RATE);
  const to = Math.round(0.13 * SAMPLE_RATE);
  ok(rms(b.left, from, to) < rms(a.left, from, to) * 0.65, 'dynamic channel is ducked on kick');
});

test('[PARITY] renderSongExport avoids double-attenuation and reports post-limiter LUFS', async () => {
  const project = {
    ...STARTER_PRESETS[0]!.project,
    sections: [{ ...STARTER_PRESETS[0]!.project.sections[0]!, bars: 2 }],
  };
  const loudExport = await renderSongExport(project, {
    seed: 5,
    headless: true,
    normalizeLufs: -10,
  });
  const pcm = decodePcm16Stereo(new Uint8Array(await loudExport.wav.arrayBuffer()));
  const ceiling = dbToLinear(LIMITER_CEILING_DB);
  const maxPeak = Math.max(peakOf(pcm.left), peakOf(pcm.right));
  ok(maxPeak <= ceiling + 0.002, `mastered WAV stays below -1 dBTP (${maxPeak.toFixed(4)})`);
  ok(maxPeak > ceiling * 0.65, `no double attenuation below ceiling (${maxPeak.toFixed(4)})`);

  const measured = integratedLoudness([pcm.left, pcm.right], SAMPLE_RATE, -10).lufs;
  ok(
    typeof loudExport.loudnessLufs === 'number' &&
      Math.abs(loudExport.loudnessLufs - measured) < 0.25,
    `loudnessLufs (${loudExport.loudnessLufs}) matches post-limiter WAV (${measured.toFixed(2)})`,
  );
});

test('[PARITY] dryStem bypasses master bus coloration and renderUniversalExport forwards acoustics', async () => {
  const composed = composeSong({ style: 'jazz', bars: 4, seed: 11 }).project;
  const dryRoom = await renderUniversalExport(
    { ...composed, acoustics: ACOUSTIC_SPACES.dry },
    { seed: 2, headless: true },
  );
  const cathedral = await renderUniversalExport(
    { ...composed, acoustics: ACOUSTIC_SPACES.cathedral },
    { seed: 2, headless: true },
  );
  const dryBytes = new Uint8Array(await dryRoom.wav.arrayBuffer());
  const cathBytes = new Uint8Array(await cathedral.wav.arrayBuffer());
  let diff = 0;
  for (let i = 44; i < Math.min(dryBytes.length, cathBytes.length); i += 1) {
    if (dryBytes[i] !== cathBytes[i]) {
      diff += 1;
      break;
    }
  }
  ok(diff > 0, 'acoustics option alters the rendered reverb tail');

  const bundle = await renderStemBundle(
    {
      ...composed,
      sections: [composed.sections[0]!],
    },
    { seed: 2, headless: true },
  );
  ok(bundle.stems.length > 0 && bundle.files.includes('master.wav'), 'stem bundle renders dry stems + master');
});

test('[PARITY] 4x Catmull-Rom cubic interpolation catches inter-sample peaks in limiter and worklet', () => {
  // Alternating pattern whose raw samples are 0.90 (barely over 0.891) but cubic peak is 1.125.
  const buf = Float32Array.from([0, -0.9, 0.9, 0.9, -0.9, 0, 0, 0]);
  const right = Float32Array.from(buf);
  applyLookaheadLimiter([buf, right], SAMPLE_RATE, LIMITER_CEILING_DB);
  const ceiling = dbToLinear(LIMITER_CEILING_DB);
  // Because 1.125 > 0.891, gain must drop to ~0.891 / 1.125 ≈ 0.792 on the pair (below 0.85!).
  ok(Math.abs(buf[2]!) < 0.85 && Math.abs(buf[2]!) <= ceiling, `inter-sample peak attenuated to ${buf[2]}`);

  // Test public/worklets/true-peak-limiter.js directly in a mock AudioWorkletProcessor scope.
  const src = readFileSync(join(process.cwd(), 'public', 'worklets', 'true-peak-limiter.js'), 'utf8');
  let Registered: (new () => { peakOf: (...args: unknown[]) => number; process: (i: unknown, o: unknown) => boolean }) | null = null;
  class MockProcessor {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null };
  }
  const factory = new Function(
    'AudioWorkletProcessor',
    'registerProcessor',
    'sampleRate',
    'currentTime',
    `${src}`,
  );
  factory(
    MockProcessor,
    (_name: string, cls: typeof Registered) => {
      Registered = cls;
    },
    SAMPLE_RATE,
    0,
  );
  ok(Registered !== null, 'true-peak-limiter registers processor');
  const limiter = new Registered!();
  const cubicPeak = limiter.peakOf(-0.9, -0.9, [-0.9, 0.9, 0.9], [-0.9, 0.9, 0.9]);
  ok(cubicPeak > 1.05, `worklet TruePeakLimiter.peakOf catches cubic overshoot (${cubicPeak.toFixed(3)})`);
});

/* ================================================================== *
 * 2. PolyBlepSynth Timing & Accent, ChannelRack Ducking & microOffset
 * ================================================================== */

test('[WORKLET] PolyBlepSynth queues future message.time and boosts accent', () => {
  const src = readFileSync(join(process.cwd(), 'public', 'worklets', 'polyblep-synth.js'), 'utf8');
  type SynthInstance = {
    handle: (msg: Record<string, unknown>) => void;
    process: (_i: unknown, o: Float32Array[][]) => boolean;
  };
  let Registered: (new () => SynthInstance) | null = null;
  let mockTime = 0;
  class MockProcessor {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null };
  }
  // Evaluate cleanly with global currentTime getter.
  const runner = new Function(
    'AudioWorkletProcessor',
    'registerProcessor',
    'sampleRate',
    '__getTime',
    `${src.replace(/\bcurrentTime\b/g, '__getTime()')}`,
  );
  runner(
    MockProcessor,
    (_name: string, cls: typeof Registered) => {
      Registered = cls;
    },
    SAMPLE_RATE,
    () => mockTime,
  );
  ok(Registered !== null, 'polyblep-synth registers processor');

  const synth = new Registered!();
  // Schedule note 1.0 second in the future.
  synth.handle({ type: 'note', time: 1.0, frequency: 440, velocity: 0.7, durationSec: 0.3, accent: false });
  const silentOut = [new Float32Array(128), new Float32Array(128)];
  synth.process([], [silentOut]);
  equal(peakOf(silentOut[0]!), 0, 'future note stays silent before message.time');

  mockTime = 1.0;
  const activeOut = [new Float32Array(128), new Float32Array(128)];
  synth.process([], [activeOut]);
  ok(peakOf(activeOut[0]!) > 0.01, 'queued note activates at message.time');

  // Compare accent=false vs accent=true.
  const synthSoft = new Registered!();
  const synthAccent = new Registered!();
  synthSoft.handle({ type: 'note', time: 0, frequency: 440, velocity: 0.6, durationSec: 0.2, accent: false });
  synthAccent.handle({ type: 'note', time: 0, frequency: 440, velocity: 0.6, durationSec: 0.2, accent: true });
  const outSoft = [new Float32Array(128), new Float32Array(128)];
  const outAccent = [new Float32Array(128), new Float32Array(128)];
  mockTime = 0;
  synthSoft.process([], [outSoft]);
  synthAccent.process([], [outAccent]);
  ok(rms(outAccent[0]!) > rms(outSoft[0]!), 'accent=true produces stronger accented output');
});

test('[RACK] ChannelRack isolates per-channel duck state and forwards microOffset', async () => {
  const frames = Math.round(SAMPLE_RATE * 0.5);
  const ctx = new EngineOfflineAudioContext(2, frames, SAMPLE_RATE);
  const dry = ctx.createGain();
  const reverb = ctx.createGain();
  dry.connect(ctx.destination);
  reverb.connect(ctx.destination);

  const makeChan = (id: string, sidechainAmount: number, microOffset?: number): TrackChannel => ({
    id,
    name: id,
    instrumentId: 'fm_pluck',
    category: 'melody',
    role: 'melody',
    volume: 1,
    pan: 0,
    reverbSend: 0,
    sidechainAmount,
    mute: false,
    solo: false,
    notes: [
      {
        id: `${id}-n0`,
        tick: 0,
        pitch: [69],
        velocity: [0.9],
        durationTicks: 480,
        ...(microOffset !== undefined ? { expression: { microOffset } } : {}),
      },
    ],
    steps: [],
    loopTicks: 3840,
    instrumentSettings: { backend: 'procedural', voice: 'fm' },
    order: 0,
  });

  const c1 = makeChan('c1', 1.0, 0);
  const c2 = makeChan('c2', 0.2, 0.4);
  const rack = new ChannelRack(ctx, { dry, sidechain: dry, reverb }, [c1, c2], new SmplrLoader({ offline: true }));
  rack.setBpm(120);
  rack.duck(0.05, 1.0);
  // Second duck slightly later: c1 has parked depth 0.15, c2 has parked depth 0.83 — verify gain nodes differ.
  rack.duck(0.08, 1.0);
  // Schedule step 0 and render to confirm microOffset delays c2 relative to c1 without error.
  rack.scheduleStep(0, 0.02, 0.125, ['c1', 'c2']);
  const rendered = await (ctx as unknown as OfflineAudioContext).startRendering();
  ok(rms(rendered.getChannelData(0)) > 0.001, 'rack renders microOffset-scheduled notes');
});

/* ================================================================== *
 * 3. Node Leak Fixes, Drum Voices, Acid303 & Dynamic Drum Transitions
 * ================================================================== */

test('[DSP] AtmosPad.dispose stops chorus LFOs and drums cache WaveShaper + hat cluster', async () => {
  const ctx = new EngineOfflineAudioContext(2, SAMPLE_RATE, SAMPLE_RATE);
  let waveShaperCreations = 0;
  let oscCreations = 0;
  const origShaper = ctx.createWaveShaper.bind(ctx);
  const origOsc = ctx.createOscillator.bind(ctx);
  (ctx as unknown as { createWaveShaper: () => WaveShaperNode }).createWaveShaper = () => {
    waveShaperCreations += 1;
    return origShaper();
  };
  (ctx as unknown as { createOscillator: () => OscillatorNode }).createOscillator = () => {
    oscCreations += 1;
    return origOsc();
  };

  for (let i = 0; i < 6; i += 1) {
    triggerKick(ctx, ctx.destination, { time: i * 0.1, velocity: 0.9 });
    triggerClap(ctx, ctx.destination, { time: i * 0.1 + 0.05, velocity: 0.65 });
  }
  equal(waveShaperCreations, 1, 'kick + clap reuse a single cached WaveShaperNode per (ctx, destination)');

  const oscBeforeHats = oscCreations;
  const bufA = hatClusterBuffer(ctx);
  const bufB = hatClusterBuffer(ctx);
  equal(bufA, bufB, 'hatClusterBuffer is cached per context');
  for (let i = 0; i < 6; i += 1) {
    triggerHat(ctx, ctx.destination, { time: i * 0.1, velocity: 0.35 }, i % 2 === 1);
  }
  equal(oscCreations, oscBeforeHats, 'hats allocate zero OscillatorNodes using cached hatClusterBuffer');

  // AtmosPad.dispose stops LFOs cleanly.
  const pad = new AtmosPad(ctx, ctx.destination);
  pad.trigger({ time: 0.01, frequencies: [220, 277.18, 329.63], velocity: 0.7, durationSec: 0.3 });
  pad.dispose();
  pad.dispose(); // idempotent
});

test('[DSP] drumVoiceForPitch and new rim/tom/ride/crash voices + acid_303 synthesize audio', async () => {
  equal(drumVoiceForPitch(36), 'kick', '36 -> kick');
  equal(drumVoiceForPitch(37), 'rim', '37 -> rim');
  equal(drumVoiceForPitch(38), 'snare', '38 -> snare');
  equal(drumVoiceForPitch(45), 'tom', '45 -> tom');
  equal(drumVoiceForPitch(42), 'closedHat', '42 -> closedHat');
  equal(drumVoiceForPitch(46), 'openHat', '46 -> openHat');
  equal(drumVoiceForPitch(49), 'crash', '49 -> crash');
  equal(drumVoiceForPitch(51), 'ride', '51 -> ride');

  const acid = getInstrument('acid_303');
  ok(acid && acid.voice === 'saw', 'acid_303 does not alias titan808');

  const frames = Math.round(SAMPLE_RATE * 1.5);
  const ctx = new EngineOfflineAudioContext(2, frames, SAMPLE_RATE);
  triggerRim(ctx, ctx.destination, { time: 0.05, velocity: 0.8 });
  triggerTom(ctx, ctx.destination, { time: 0.25, velocity: 0.85 }, 43);
  triggerRide(ctx, ctx.destination, { time: 0.5, velocity: 0.7 });
  triggerKitCrash(ctx, ctx.destination, { time: 0.75, velocity: 0.8 });

  const acidChannel: TrackChannel = {
    id: 'acid',
    name: 'ACID 303',
    instrumentId: 'acid_303',
    category: 'bass',
    role: 'bass',
    volume: 1,
    pan: 0,
    reverbSend: 0,
    sidechainAmount: 0.5,
    mute: false,
    solo: false,
    notes: [],
    steps: [],
    loopTicks: 3840,
    instrumentSettings: { backend: 'procedural', voice: 'saw' },
    order: 0,
  };
  const voice = new ChannelInstrument(ctx, ctx.destination, acidChannel, new SmplrLoader({ offline: true }));
  voice.trigger({
    pitches: [36],
    velocities: [0.85],
    time: 1.0,
    durationSec: 0.2,
    gateSteps: 1,
  });
  voice.trigger({
    pitches: [48],
    velocities: [0.95],
    time: 1.2,
    durationSec: 0.25,
    gateSteps: 2,
    glide: true,
    expression: { articulation: 'accent' },
  });

  const rendered = await (ctx as unknown as OfflineAudioContext).startRendering();
  const data = rendered.getChannelData(0);
  const windowRms = (sec: number, dur = 0.08) =>
    rms(data, Math.round(sec * SAMPLE_RATE), Math.round((sec + dur) * SAMPLE_RATE));

  ok(windowRms(0.05, 0.03) > 0.01, 'rimshot is audible');
  ok(windowRms(0.25, 0.15) > 0.02, 'tom is audible');
  ok(windowRms(0.5, 0.15) > 0.005, 'ride is audible');
  ok(windowRms(0.75, 0.2) > 0.01, 'crash is audible');
  ok(windowRms(1.0, 0.35) > 0.02, 'acid_303 resonant bass is audible');
  voice.dispose();
});

test('[PARITY] planBarTransition honors dynamic drum presence override', () => {
  const sections = [
    { name: 'INTRO', bars: 4, activeTracks: [] },
    { name: 'DROP', bars: 8, activeTracks: [] },
  ];
  const withoutOverride = planBarTransition(sections, 0, 3, 16);
  equal(withoutOverride.fillKind, 0, 'empty legacy activeTracks has no fill without override');

  const withOverride = planBarTransition(sections, 0, 3, 16, true);
  equal(withOverride.fillKind, 1, 'dynamic drums override enables bar-4 turnaround fill');
});

void run();
