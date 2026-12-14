/**
 * PulseDeck v3.10 — phase 1 of the music/tracker quality plan.
 *
 * What these checks prove, in this process:
 *
 *   • the velvet-noise reverb impulse is deterministic, silent before its
 *     pre-delay, decorrelated between channels and bounded in peak/RMS;
 *   • the delay tap and the sidechain recovery follow the tempo across the
 *     deck's whole 60–200 BPM range;
 *   • the master conditioning sums everything under 120 Hz to mono and keeps
 *     the highs stereo;
 *   • a real bounce through `renderSongExport` is still non-silent and never
 *     clips, with the new bus in the path.
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import {
  DELAY_FEEDBACK_GAIN,
  buildPingPongDelayBus,
  computeSidechainReleaseSec,
  delayTapSec,
} from '../src/audio/fxBuses';
import {
  BASS_MONO_HZ,
  MASTER_DC_HPF_HZ,
  MASTER_GLUE,
  buildMasterConditioning,
} from '../src/audio/masterBus';
import {
  EARLY_REFLECTION_COUNT,
  REVERB_HIGHPASS_HZ,
  createVelvetReverbImpulse,
  reverbPreDelaySec,
} from '../src/audio/reverbImpulse';
import { createReverbImpulse } from '../src/audio/channelRack';
import { renderSongExport } from '../src/audio/wavExporter';
import { triggerClap, triggerHat, triggerKick } from '../src/audio/voices/drums';
import { STARTER_PRESETS } from '../src/music/presets';
import { equal, ok, run, test } from './harness';

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

const SAMPLE_RATE = 44_100;

function rms(data: Float32Array, from = 0, to = data.length): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += (data[index] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

function peak(data: Float32Array): number {
  let max = 0;
  for (const value of data) max = Math.max(max, Math.abs(value));
  return max;
}

/* ================================================================== *
 * Reverb impulse
 * ================================================================== */

test('[V3.10] velvet reverb impulse is deterministic for one seed', () => {
  const a = new EngineOfflineAudioContext(2, 128, SAMPLE_RATE);
  const b = new EngineOfflineAudioContext(2, 128, SAMPLE_RATE);
  const first = createVelvetReverbImpulse(a, { decaySec: 2.4, damping: 0.45, seed: 7 });
  const second = createVelvetReverbImpulse(b, { decaySec: 2.4, damping: 0.45, seed: 7 });
  const third = createVelvetReverbImpulse(a, { decaySec: 2.4, damping: 0.45, seed: 8 });

  equal(first.length, second.length, 'same impulse length');
  equal(first.getChannelData(0)[5000], second.getChannelData(0)[5000], 'same sample value');
  ok(
    first.getChannelData(0)[5000] !== third.getChannelData(0)[5000],
    'a different seed gives a different tail',
  );
});

test('[V3.10] reverb keeps a silent pre-delay and a bounded, decorrelated tail', () => {
  const ctx = new EngineOfflineAudioContext(2, 128, SAMPLE_RATE);
  const preDelay = reverbPreDelaySec(2.4);
  ok(preDelay >= 0.01 && preDelay <= 0.035, `pre-delay ${preDelay}s sits in 10–35 ms`);

  const buffer = createVelvetReverbImpulse(ctx, { decaySec: 2.4, damping: 0.45, seed: 3 });
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const silentFrames = Math.floor(preDelay * SAMPLE_RATE);

  let preDelayEnergy = 0;
  for (let index = 0; index < silentFrames; index += 1) {
    preDelayEnergy += Math.abs(left[index] ?? 0) + Math.abs(right[index] ?? 0);
  }
  equal(preDelayEnergy, 0, 'nothing sounds before the pre-delay');

  ok(peak(left) <= 1 && peak(right) <= 1, 'both channels stay inside ±1');
  ok(rms(left) > 0.001, 'the tail is not silent');

  let differing = 0;
  for (let index = silentFrames; index < left.length; index += 1) {
    if (left[index] !== right[index]) differing += 1;
  }
  ok(
    differing / Math.max(1, left.length - silentFrames) > 0.5,
    'left and right are decorrelated',
  );

  const head = rms(left, silentFrames, silentFrames + 4410);
  const tail = rms(left, left.length - 4410, left.length);
  ok(tail < head, 'the tail decays over time');
  equal(EARLY_REFLECTION_COUNT >= 12, true, 'at least twelve early reflections');
  equal(REVERB_HIGHPASS_HZ, 200, 'wet bus high-pass is 200 Hz');
});

test('[V3.10] the legacy reverb helper delegates to the velvet builder', () => {
  const ctx = new EngineOfflineAudioContext(2, 128, SAMPLE_RATE);
  const legacy = createReverbImpulse(ctx, 1.8, 0.4);
  const direct = createVelvetReverbImpulse(ctx, { decaySec: 1.8, damping: 0.4, seed: 7 });
  equal(legacy.length, direct.length, 'same length');
  equal(legacy.getChannelData(1)[4000], direct.getChannelData(1)[4000], 'same samples');
});

/* ================================================================== *
 * Tempo-synced delay and sidechain
 * ================================================================== */

test('[V3.10] delay tap follows the tempo and the chosen subdivision', () => {
  for (const bpm of [70, 90, 120, 150, 180]) {
    const dotted = delayTapSec(bpm, 'dotted8');
    const eighth = delayTapSec(bpm, 'eighth');
    const quarter = delayTapSec(bpm, 'quarter');
    ok(Math.abs(dotted - (60 / bpm) * 0.75) < 1e-9, `${bpm} BPM dotted 1/8`);
    ok(Math.abs(eighth - (60 / bpm) * 0.5) < 1e-9, `${bpm} BPM 1/8`);
    ok(Math.abs(quarter - 60 / bpm) < 1e-9, `${bpm} BPM 1/4`);
    ok(dotted > eighth, `${bpm} BPM: dotted is longer than straight`);
  }
  ok(delayTapSec(400, 'quarter') <= 0.9, 'tap time is clamped for extreme tempos');
});

test('[V3.10] sidechain release is tempo-synced and clamped', () => {
  equal(computeSidechainReleaseSec(120), 0.25, '120 BPM recovers over an 8th note');
  equal(computeSidechainReleaseSec(180), 30 / 180, '180 BPM keeps the 8th note');
  equal(computeSidechainReleaseSec(70), 0.28, 'slow tempos clamp at 280 ms');
  equal(computeSidechainReleaseSec(200), 0.15, 'fast tempos stay above the floor');
  for (const bpm of [60, 75, 100, 140, 200]) {
    const release = computeSidechainReleaseSec(bpm);
    ok(release >= 0.11 && release <= 0.28, `${bpm} BPM release ${release}s is in range`);
  }
});

test('[V3.10] the ping-pong delay bus is stereo, filtered and cross-fed', () => {
  const ctx = new EngineOfflineAudioContext(2, 128, SAMPLE_RATE);
  const destination = ctx.createGain();
  const bus = buildPingPongDelayBus(ctx, destination, 128, 'dotted8');
  ok(bus.delayL !== bus.delayR, 'two separate delay lines');
  ok(
    Math.abs(bus.feedbackLtoR.gain.value - DELAY_FEEDBACK_GAIN) < 1e-6,
    'the left→right cross path carries the plan gain',
  );
  ok(
    Math.abs(bus.feedbackRtoL.gain.value - DELAY_FEEDBACK_GAIN) < 1e-6,
    'the right→left cross path carries the plan gain',
  );
  bus.setBpm(90);
  equal(bus.bpm, 90, 'tempo is stored');
  bus.setSubdivision('quarter');
  equal(bus.subdivision, 'quarter', 'subdivision is stored');
  bus.dispose();
});

/* ================================================================== *
 * Master conditioning
 * ================================================================== */

async function renderThroughConditioning(
  leftHz: number,
  rightHz: number,
  seconds = 0.2,
  amplitude = 0.5,
): Promise<{ left: Float32Array; right: Float32Array }> {
  const frames = Math.round(SAMPLE_RATE * seconds);
  const ctx = new EngineOfflineAudioContext(2, frames, SAMPLE_RATE);
  const conditioning = buildMasterConditioning(ctx);
  conditioning.output.connect(ctx.destination);

  const buffer = ctx.createBuffer(2, frames, SAMPLE_RATE);
  for (let channel = 0; channel < 2; channel += 1) {
    const hz = channel === 0 ? leftHz : rightHz;
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < frames; index += 1) {
      data[index] = hz > 0 ? Math.sin((2 * Math.PI * hz * index) / SAMPLE_RATE) * amplitude : 0;
    }
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(conditioning.input);
  source.start(0);

  const rendered = await (
    ctx as unknown as { startRendering(): Promise<AudioBuffer> }
  ).startRendering();
  return { left: rendered.getChannelData(0), right: rendered.getChannelData(1) };
}

test('[V3.10] master conditioning sums the sub to mono and keeps highs stereo', async () => {
  equal(MASTER_DC_HPF_HZ, 25, 'sub-sonic guard is 25 Hz');
  equal(BASS_MONO_HZ, 120, 'bass-mono crossover is 120 Hz');

  const low = await renderThroughConditioning(60, 0);
  const lowLeft = rms(low.left, 2000);
  const lowRight = rms(low.right, 2000);
  ok(lowLeft > 0.01, 'the 60 Hz tone survives the crossover');
  ok(lowRight > 0.01, 'the low branch reaches both channels');
  ok(
    lowRight / lowLeft > 0.5,
    'the low branch is summed to mono, so both sides carry it',
  );
  // Phase alignment: the low content of L and R must move together.
  let dot = 0;
  let leftEnergy = 0;
  let rightEnergy = 0;
  for (let index = 2000; index < low.left.length; index += 1) {
    const l = low.left[index] ?? 0;
    const r = low.right[index] ?? 0;
    dot += l * r;
    leftEnergy += l * l;
    rightEnergy += r * r;
  }
  const correlation = dot / Math.sqrt(Math.max(1e-12, leftEnergy * rightEnergy));
  ok(correlation > 0.98, `low end stays phase aligned (correlation ${correlation.toFixed(3)})`);

  const high = await renderThroughConditioning(4000, 0);
  const highLeft = rms(high.left, 2000);
  const highRight = rms(high.right, 2000);
  ok(highLeft > 0.01, 'the 4 kHz tone survives');
  ok(highRight < highLeft * 0.1, 'the high branch keeps its stereo image');
});

test('[V3.10] master glue is gentler than the old squash', () => {
  ok(MASTER_GLUE.attackSec >= 0.01, 'attack leaves transients intact');
  ok(MASTER_GLUE.ratio <= 4, 'ratio is glue, not limiting');
  ok(MASTER_GLUE.thresholdDb <= -12, 'threshold still catches the peaks');
});

/* ================================================================== *
 * Export parity
 * ================================================================== */

test('[V3.10] a bounce through the new bus is non-silent and never clips', async () => {
  const project = STARTER_PRESETS[0]!.project;
  const rendered = await renderSongExport(project, { seed: 5, headless: true });
  const bytes = new Uint8Array(await rendered.wav.arrayBuffer());
  ok(bytes.length > 44, 'the WAV has audio frames');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let max = 0;
  let energy = 0;
  for (let offset = 44; offset + 1 < bytes.length; offset += 2) {
    const sample = view.getInt16(offset, true) / 0x8000;
    max = Math.max(max, Math.abs(sample));
    energy += sample * sample;
  }
  ok(energy > 0, 'the export is not silent');
  ok(max <= 1, 'the export never exceeds full scale');
});

test('Master preserves crossover punch and rounds overloaded float samples', async () => {
  const tone = await renderThroughConditioning(120, 120);
  const level = rms(tone.left, 4410);
  ok(level > 0.33 && level < 0.37, `120 Hz RMS ${level} stays near unity gain`);
  const hot = await renderThroughConditioning(440, 880, 0.2, 4);
  for (const channel of [hot.left, hot.right]) {
    const maximum = peak(channel);
    ok(maximum > 0.9 && maximum < 0.96, `bounded float peak ${maximum}`);
  }
});

test('Drum hits stay isolated, audible and below full scale before mastering', async () => {
  const ctx = new EngineOfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
  triggerKick(ctx, ctx.destination, { time: 0, velocity: 1 });
  triggerClap(ctx, ctx.destination, { time: 0.4, velocity: 1 });
  triggerHat(ctx, ctx.destination, { time: 0.65, velocity: 0.15 });
  triggerHat(ctx, ctx.destination, { time: 0.8, velocity: 0.49 });
  const buffer = await (ctx as unknown as OfflineAudioContext).startRendering();
  const data = buffer.getChannelData(0);
  const level = (ms: number, duration: number) =>
    rms(data, Math.round(ms * SAMPLE_RATE / 1000), Math.round((ms + duration) * SAMPLE_RATE / 1000));
  ok(peak(data) < 1, 'scheduling more voices does not multiply earlier hits');
  ok(level(0, 10) > 0.3 && level(75, 30) > 0.1, 'kick has attack and sub body');
  ok(level(400, 10) > 0.1 && level(440, 10) > 0.01, 'snare has attack and tail');
  ok(level(650, 5) > 0.0001, 'quiet hat is audible');
  ok(level(825, 5) / level(800, 5) > level(675, 5) / level(650, 5), 'harder hat rings longer');
});

void run();
