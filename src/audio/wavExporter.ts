/**
 * PulseDeck — master export (v1.0).
 *
 * The delivered file has to be the deck's arrangement, rendered faster than
 * realtime, with zero dependencies:
 *
 *   1. Every lane's pattern repeats once per bar, so each lane is bounced for
 *      exactly one bar with the *same* voice synthesisers the live engine uses
 *      (kick/clap/hat, Titan808 + drive curve, MetallicHook, AtmosPad), tails
 *      included.
 *   2. The song is assembled in a second OfflineAudioContext of the exact
 *      section length at 44100 Hz stereo: one buffer per lane per bar, each
 *      placed at its swung bar start, through the same sidechain bus and the
 *      same tape soft-clip → DJ filter → limiter master chain, with the
 *      section filter/drive targets applied.
 *   3. The mix is peak-normalised, encoded as 16-bit PCM .WAV, and the same
 *      scheduling pass yields a Remotion-ready beats.json with kick, snare and
 *      drop frames at 60 fps.
 *
 * Bouncing a bar is what keeps a full 20-bar export inside a few seconds: a
 * dense lane costs hundreds of synthesised nodes per bar, while its periodic
 * buffer costs one. Because every bar of a lane is identical, the tiled result
 * is sample-identical to scheduling every hit by hand, and tails still ring
 * past section boundaries.
 */

import { getSwingOffsetSec, noteFallsOnStep, stepDurationSec } from '../music/groove';
import { createRng, type Rng } from '../music/random';
import { degreeToHz } from '../music/scales';
import {
  TRACK_IDS,
  trackLength,
  type PersonaId,
  type SongProject,
  type StepEvent,
  type TrackId,
} from '../types/studio';
import { createTapeCurve, resolveHookVoice } from './AudioEngine';
import { AtmosPad, chordHz } from './voices/atmosPad';
import { DRUM_BANDS, playDrumStep } from './voices/drums';
import { MetallicHook } from './voices/metallicHook';
import { Titan808, type Titan808Params } from './voices/titan808';
import {
  TICKS_PER_STEP,
  channelLoopSteps,
  drumVoiceForPitch,
  stepsPerBar as stepsInMeter,
  type TimeSignature,
  type TrackChannel,
} from '../types/universal';
import { ChannelRack } from './channelRack';
import { buildPingPongDelayBus, computeSidechainReleaseSec } from './fxBuses';
import { applyMasterGlue, buildMasterConditioning } from './masterBus';
import { buildMasterFxChain } from './masterFx';
import { buildReverbBus } from './reverbImpulse';
import { SmplrLoader } from './smplrLoader';
import { audibleDynamicIds, sectionActivity } from './sectionCasting';
import { LEGACY_CHANNEL_IDS, projectToLegacy } from '../state/migrations';
import {
  channelSwellAt,
  driveAt,
  filterHzAt,
  lastAutomationBar,
  masterDriveGain,
} from './automation';
import { integratedLoudness, normalizeToLufs, peakOf } from './loudness';
import { processSpatialBlock } from './spatialCore';
import { spatialOf } from '../types/universal';
import { LIMITER_CEILING_DB, applyLookaheadLimiter } from './limiter';
import { createZip, type ZipEntry } from './zipExport';
import { exportProjectToMidi } from './midiExporter';
import {
  dynamicChannels as projectDynamicChannels,
  meterLabel,
  hasActiveMasterFx,
  type AcousticSpace,
  type ArrangementAutomation,
  type MasterFxRack,
  type SpatialConfig,
  type UniversalProject,
} from '../types/universal';
import {
  planBarTransition,
  resolveDrumStepWithFill,
  triggerCrash,
  triggerDownlift,
  triggerImpact,
  triggerRiser,
} from './voices/transitions';

export const EXPORT_SAMPLE_RATE = 44100;
export const BEATS_FPS = 60;

const STEPS_PER_BAR = 16;
/** Long enough for the slowest release in the deck (hook FM ≈ 1.15 s). */
const BAR_TAIL_SEC = 1.6;
/** Lead-in so the first transient is never clipped by frame 0. */
const START_OFFSET_SEC = 0.03;
const DEFAULT_PAD_HOLD_STEPS = 4;
const CRACKLE_LEVEL = 0.11;
const CRACKLE_SECONDS = 2;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

const seconds = (value: number): number => Math.round(value * 1000) / 1000;

export interface RemotionKick {
  timeSec: number;
  frame60: number;
  velocity: number;
}

export interface RemotionSnare {
  timeSec: number;
  frame60: number;
}

export interface RemotionDrop {
  section: string;
  timeSec: number;
  frame60: number;
}

/** `{title}_beats.json` — drop it into a Remotion composition as-is. */
export interface RemotionBeats {
  title: string;
  bpm: number;
  fps: 60;
  durationSec: number;
  bars: number;
  kicks: RemotionKick[];
  snares: RemotionSnare[];
  drops: RemotionDrop[];
}

export interface MasterExport {
  wav: Blob;
  beats: RemotionBeats;
  beatsJson: Blob;
  /** Title slug used for `{title}.wav` / `{title}_beats.json`. */
  baseName: string;
  /** Musical length in seconds, excluding the release tail. */
  durationSec: number;
  /** Wall-clock render time, for the export receipt. */
  renderMs: number;
  /**
   * v3.2 — measured integrated loudness of the file that was written. Only
   * present when a LUFS target was requested: an untargeted bounce does not pay
   * for a measurement it never uses.
   */
  loudnessLufs?: number;
  /** v3.2 — PCM bit depth of the file. */
  bitDepth?: 16 | 24;
}

export interface RenderExportOptions {
  /** Deck persona — selects the hook voice and the lo-fi crackle bed. */
  persona?: PersonaId;
  sampleRate?: number;
  /** Override the crackle bed; defaults to on for the lo-fi persona. */
  crackle?: boolean;
  /** Extra release room after the last step, in seconds. */
  tailSec?: number;
  /** 808 editor sound design, so the bounce matches live playback. */
  bassParams?: Titan808Params;
  /** 16-step 808 cutoff automation (0–1 per step), or null for none. */
  bassAutomation?: number[] | null;
  /** v1.4 — meter used for bar lengths and the beats.json grid. */
  timeSignature?: TimeSignature;
  /**
   * v1.1 — dynamic channels (tracks beyond the four shipped lanes). They are
   * rendered through the same procedural voices, channel gain/pan, reverb send
   * and kick duck, so export matches the universal song.
   */
  dynamicChannels?: TrackChannel[];
  /**
   * Active channel ids per section, aligned with `project.sections`. Required
   * when `dynamicChannels` is non-empty: without it an export would play every
   * unmuted channel in every section, which disagrees with live playback.
   * Callers that hold a whole document should use `renderUniversalExport`,
   * which derives the cast itself.
   */
  sectionActivity?: readonly (readonly string[])[];
  /**
   * v2.1 — deterministic noise seed. The live deck uses `Math.random()`; a
   * headless render passes a seed so the crackle bed and reverb tail are
   * byte-identical between runs.
   */
  seed?: number;
  /**
   * v2.1 — render with the local sample packs only. Skips soundfont downloads,
   * so a headless render never waits on the network or the 8 s preload bound.
   */
  headless?: boolean;
  /** Optional transition FX (risers, crashes, impacts) & bar fills. */
  transitions?: boolean;
  /** v3.2 — PCM bit depth; 24-bit keeps more headroom for a DAW import. */
  bitDepth?: 16 | 24;
  /** v3.2 — normalise the master (or a stem) to this LUFS target. */
  normalizeLufs?: number | null;
  /** v3.2 — the document's drawable envelopes. */
  automation?: ArrangementAutomation;
  /** v3.2 — export one shipped lane only (stem bounce). */
  onlyLegacyLane?: TrackId | null;
  /** v3.2 — export only these dynamic channels (stem bounce). */
  onlyChannelIds?: readonly string[] | null;
  /** Acoustic space for the reverb bus, matching the live engine. */
  acoustics?: AcousticSpace;
  /** Bypass master tape shaper, glue compressor, limiter, and crackle (for dry stems). */
  dryStem?: boolean;
  /** v3.18 — performance model override; defaults to the project's own field. */
  performance?: 'legacy' | 'v2';
  /** v3.18 — master FX rack override; defaults to the document's rack. */
  masterFx?: MasterFxRack;
  /** v3.18 — spatial / 8D config override; defaults to the document's config. */
  spatial?: SpatialConfig;
}

/** `MIDNIGHT PHONK` → `midnight-phonk`. */
export function exportBaseName(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'pulsedeck' : slug.slice(0, 48);
}

function stepsUntilNextHit(
  pattern: StepEvent[],
  currentStep: number,
  length = STEPS_PER_BAR,
): number {
  for (let offset = 1; offset <= length; offset += 1) {
    if (pattern[(currentStep + offset) % length]?.active) return offset;
  }
  return DEFAULT_PAD_HOLD_STEPS;
}

/** Last note of a bar — what a step-0 glide would have come from last bar. */
function previousBarNote(pattern: StepEvent[], barSteps: number): number | null {
  for (let step = barSteps - 1; step >= 0; step -= 1) {
    const event = pattern[step];
    if (event?.active) return event.degree ?? 0;
  }
  return null;
}

const driveKey = (drive: number): number => Math.round(clamp01(drive) * 100);

/* ------------------------------------------------------------------ *
 * Lane bounce
 * ------------------------------------------------------------------ */

interface BounceOptions {
  sampleRate: number;
  persona: PersonaId;
  /** Titan808 drive curve for a bass bounce. */
  drive?: number;
  bpm: number;
  swing: number;
  scale: SongProject['scale'];
  bassParams?: Titan808Params;
  bassAutomation?: number[] | null;
  /** 16th steps in one bar for the active meter. */
  barSteps: number;
}

/**
 * Render one bar of a single lane with the production voices, tails included.
 * The destination gain is unity: the lane's own output stage is already part of
 * the voice, and the song pass applies the bus gains.
 */
async function bounceLane(project: SongProject, lane: TrackId, options: BounceOptions): Promise<AudioBuffer> {
  const stepSec = stepDurationSec(options.bpm);
  const barSteps = Math.max(1, Math.round(options.barSteps));
  const barSec = stepSec * barSteps;
  const frames = Math.ceil((barSec + BAR_TAIL_SEC) * options.sampleRate);
  const ctx = new OfflineAudioContext(2, frames, options.sampleRate);

  const out = ctx.createGain();
  out.gain.value = 1;
  out.connect(ctx.destination);

  const pattern = project.tracks[lane];
  // Short loop lanes repeat inside the bar — the bounce must fold identically.
  const length = trackLength(project, lane);
  const titan =
    lane === 'bass808' ? new Titan808(ctx, out, clamp01(options.drive ?? project.drive), 'none') : null;
  if (titan && options.bassParams) titan.setParams(options.bassParams, 0);
  const hook = lane === 'hook' ? new MetallicHook(ctx, out) : null;
  const pad = lane === 'pad' ? new AtmosPad(ctx, out) : null;

  let lastBassHz =
    lane === 'bass808'
      ? (() => {
          const degree = previousBarNote(pattern, barSteps);
          return degree === null ? null : degreeToHz(options.scale, degree);
        })()
      : null;

  for (let step = 0; step < barSteps; step += 1) {
    const event = pattern[step % length];
    if (!event?.active) continue;

    const time = step * stepSec + getSwingOffsetSec(step, options.bpm, options.swing);

    if (lane === 'drums') {
      playDrumStep(ctx, out, time, event);
      continue;
    }

    if (lane === 'bass808' && titan) {
      const hz = degreeToHz(options.scale, event.degree ?? 0);
      if (options.bassAutomation) {
        const point = options.bassAutomation[step] ?? 0.5;
        titan.setParams({ lowpassHz: 160 + point * 3200 }, time);
      }
      titan.trigger({
        time,
        frequency: hz,
        velocity: event.velocity,
        glideFromHz: event.glide ? lastBassHz ?? undefined : undefined,
        accent: event.accent,
        gate: event.length ?? 1,
      });
      lastBassHz = hz;
      continue;
    }

    if (lane === 'hook' && hook) {
      hook.trigger({
        time,
        frequency: degreeToHz(options.scale, event.degree ?? 7),
        velocity: event.velocity,
        mode: resolveHookVoice(options.persona, options.scale),
        accent: event.accent,
      });
      continue;
    }

    if (lane === 'pad' && pad) {
      pad.trigger({
        time,
        frequencies: chordHz(options.scale, event.degree ?? 0, event.accent ? 4 : 3),
        velocity: event.velocity,
        durationSec: stepsUntilNextHit(pattern, step % length, length) * stepSec,
      });
    }
  }

  return ctx.startRendering();
}

/* ------------------------------------------------------------------ *
 * Master bus
 * ------------------------------------------------------------------ */

/** The Warm Sampler tape bed, reconstructed offline. */
function buildCrackleBed(ctx: BaseAudioContext, destination: AudioNode, random: Rng): void {
  const length = Math.floor(ctx.sampleRate * CRACKLE_SECONDS);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  for (let index = 0; index < length; index += 1) {
    data[index] = (random() * 2 - 1) * 0.05;
  }

  const pops = Math.round(length / 1600);
  for (let pop = 0; pop < pops; pop += 1) {
    const start = Math.floor(random() * (length - 48));
    const amplitude = (0.2 + random() * 0.8) * (random() < 0.5 ? -1 : 1);
    for (let tap = 0; tap < 24; tap += 1) {
      const sample = start + tap;
      if (sample >= length) break;
      data[sample] = (data[sample] ?? 0) + amplitude * Math.exp(-tap / 4) * 0.45;
    }
  }

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 1100;
  highpass.Q.value = 0.6;

  const gain = ctx.createGain();
  gain.gain.value = CRACKLE_LEVEL;

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(highpass).connect(gain).connect(destination);
  source.start();
}

interface MasterBus {
  masterFilter: BiquadFilterNode;
  sidechainGain: GainNode;
  trackGains: Record<TrackId, GainNode>;
  tapeShaper: WaveShaperNode;
  reverbSend: GainNode;
  /** v3.2 — drive automation pre-gain, unity unless a drive lane is drawn. */
  masterDrive: GainNode;
  /** v3.2 — shared per-channel delay line, mirroring the live engine. */
  delaySend: GainNode;
  /** v3.10 — sum of every music bus, before the conditioning. */
  musicSum: GainNode;
}

/**
 * Rebuild the master tape bus inside any context. Mirrors
 * `AudioEngine.ensureGraph` node for node, minus the analyser (which has no
 * effect on the rendered signal) and with the crackle bed optional.
 */
function buildMasterBus(
  ctx: BaseAudioContext,
  project: SongProject,
  crackle: boolean,
  random: Rng,
  options: {
    acoustics?: AcousticSpace;
    dryStem?: boolean;
    masterFx?: MasterFxRack;
    seed?: number;
  } = {},
): MasterBus {
  const dryStem = options.dryStem === true;
  const tapeShaper = ctx.createWaveShaper();
  // The live deck oversamples 4x for realtime aliasing headroom. Offline we run
  // the entire song through the same curve in one pass, where the extra
  // up/downsampling filters cost seconds without changing the file.
  tapeShaper.oversample = 'none';
  tapeShaper.curve = createTapeCurve();

  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = clamp(project.filterHz, 60, 18000);
  masterFilter.Q.value = 0.7;

  const compressor = ctx.createDynamicsCompressor();
  applyMasterGlue(compressor);

  // v3.2 — music passes one drive pre-gain before the fixed tape curve.
  const masterDrive = ctx.createGain();
  masterDrive.gain.value = 1;

  if (dryStem) {
    masterDrive.connect(masterFilter).connect(ctx.destination);
  } else {
    masterDrive.connect(tapeShaper);
    tapeShaper.connect(masterFilter);
    // v3.18 — serial master FX rack, inserted before the glue compressor.
    // Empty or fully bypassed racks are not built at all (legacy byte identity).
    if (hasActiveMasterFx(options.masterFx)) {
      const fx = buildMasterFxChain(ctx, options.masterFx, project.bpm, options.seed ?? 1);
      masterFilter.connect(fx.input);
      fx.output.connect(compressor);
    } else {
      masterFilter.connect(compressor);
    }
    compressor.connect(ctx.destination);
  }

  // v3.10 — same conditioning as the live engine: 25 Hz guard, < 120 Hz mono.
  const conditioning = buildMasterConditioning(ctx);
  conditioning.output.connect(masterDrive);

  // Every music bus sums here. The delay and reverb returns must not feed the
  // delay's own input, or the graph becomes one long feedback loop.
  const musicSum = ctx.createGain();
  musicSum.gain.value = 1;
  musicSum.connect(conditioning.input);

  // v3.10 — the same tempo-synced stereo ping-pong delay as playback.
  const delayBus = buildPingPongDelayBus(ctx, musicSum, project.bpm);
  const delaySend = delayBus.input;
  delaySend.gain.value = 1;

  const sidechainGain = ctx.createGain();
  sidechainGain.gain.value = 1;
  sidechainGain.connect(musicSum);

  const trackGains: Record<TrackId, GainNode> = {
    drums: ctx.createGain(),
    bass808: ctx.createGain(),
    hook: ctx.createGain(),
    pad: ctx.createGain(),
  };

  trackGains.drums.connect(musicSum);
  for (const trackId of ['bass808', 'hook', 'pad'] as const) {
    trackGains[trackId].connect(sidechainGain);
  }

  if (crackle && !dryStem) buildCrackleBed(ctx, tapeShaper, random);

  // Same acoustic send as the live engine, for dynamic channels only.
  const reverbOptions = options.acoustics
    ? {
        decaySec: options.acoustics.decaySec,
        damping: options.acoustics.damping,
        preDelaySec: options.acoustics.preDelaySec,
        seed: 7,
        width: 0.35 + options.acoustics.width * 0.6,
      }
    : {
        decaySec: 2.4,
        damping: 0.45,
        seed: 7,
        width: 0.85,
      };
  const reverbBus = buildReverbBus(ctx, musicSum, reverbOptions);
  const reverbSend = reverbBus.send;

  return {
    masterFilter,
    sidechainGain,
    trackGains,
    tapeShaper,
    reverbSend,
    masterDrive,
    delaySend,
    musicSum,
  };
}

/* ------------------------------------------------------------------ *
 * WAV encoding
 * ------------------------------------------------------------------ */

/**
 * PCM RIFF encoder. Interleaved stereo, tiny, zero dependencies. 16-bit keeps
 * every existing deliverable byte-identical; 24-bit is the v3.2 hi-res option.
 */
export function encodeWav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  gain = 1,
  bitDepth: 16 | 24 = 16,
): Blob {
  const frames = Math.max(left.length, right.length);
  const channelCount = 2;
  const bytesPerSample = bitDepth === 24 ? 3 : 2;
  const dataSize = frames * channelCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeTag = (offset: number, tag: string) => {
    for (let index = 0; index < tag.length; index += 1) {
      view.setUint8(offset + index, tag.charCodeAt(index));
    }
  };

  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
  view.setUint16(32, channelCount * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeTag(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (const channel of [left, right]) {
      const sample = clamp((channel[frame] ?? 0) * gain, -1, 1);
      if (bitDepth === 24) {
        // Little-endian 24-bit two's complement, full-scale 0x7fffff.
        const value = Math.max(-0x800000, Math.min(0x7fffff, Math.round(sample * 0x7fffff)));
        const bits = value < 0 ? value + 0x1000000 : value;
        view.setUint8(offset, bits & 0xff);
        view.setUint8(offset + 1, (bits >> 8) & 0xff);
        view.setUint8(offset + 2, (bits >> 16) & 0xff);
      } else {
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      }
      offset += bytesPerSample;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/* ------------------------------------------------------------------ *
 * Song render
 * ------------------------------------------------------------------ */

/**
 * v3.0 — render a schema-2 document natively.
 *
 * The casts, the meter, the persona and the dynamic channels all come from the
 * document itself, so a browser export, the headless toolchain and a third-party
 * caller can never produce a bounce that diverges from the arrangement. The
 * 1.0 `renderSongExport` overload below remains for compatibility.
 */
export async function renderUniversalExport(
  project: UniversalProject,
  options: UniversalRenderOptions = {},
): Promise<MasterExport> {
  return renderSongExport(projectToLegacy(project), {
    ...options,
    persona: options.persona ?? project.metadata.persona,
    timeSignature: project.musical.timeSignature,
    dynamicChannels: projectDynamicChannels(project),
    sectionActivity: sectionActivity(project),
    transitions: options.transitions ?? project.master.transitions === true,
    performance: options.performance ?? project.performance,
    masterFx: options.masterFx ?? project.masterFx,
    spatial: options.spatial ?? project.spatial,
    automation: options.automation ?? project.automation,
    acoustics: options.acoustics ?? project.acoustics,
  });
}

/** Options for `renderUniversalExport` — the document supplies the rest. */
export interface UniversalRenderOptions
  extends Omit<
    RenderExportOptions,
    'persona' | 'timeSignature' | 'dynamicChannels' | 'sectionActivity' | 'transitions'
  > {
  /** Skin/persona override (the deck's preview skin). Defaults to the document. */
  persona?: PersonaId;
  /** Transition FX override; defaults to the document's own setting. */
  transitions?: boolean;
}

/**
 * Render the whole arrangement offline and return both deliverables.
 * Never touches the live AudioContext, so the deck keeps playing untouched.
 */
export async function renderSongExport(
  project: SongProject,
  options: RenderExportOptions = {},
): Promise<MasterExport> {
  const startedAt = performance.now();
  const persona = options.persona ?? 'phonk';
  const sampleRate = options.sampleRate ?? EXPORT_SAMPLE_RATE;
  const crackle = options.crackle ?? persona === 'lofi';
  const random: Rng = options.seed === undefined ? Math.random : createRng(options.seed);

  const stepSec = stepDurationSec(project.bpm);
  const barSteps = stepsInMeter(options.timeSignature ?? '4/4');
  // v3.14 — a cast is required when dynamic channels ride along. The old
  // fallback played every unmuted channel in every section, so a caller that
  // forgot the cast exported a song the deck never played. Fail loud instead:
  // throw here, before any audio work, and point at the safe wrapper.
  if ((options.dynamicChannels?.length ?? 0) > 0 && !options.sectionActivity) {
    throw new Error(
      'renderSongExport needs sectionActivity when dynamicChannels are present. ' +
        'Use renderUniversalExport with the whole document, or pass sectionActivity(project).',
    );
  }
  if (
    options.sectionActivity &&
    options.sectionActivity.length !== project.sections.length
  ) {
    throw new Error(
      `sectionActivity has ${options.sectionActivity.length} rows but the song has ${project.sections.length} sections.`,
    );
  }
  const barSec = stepSec * barSteps;
  const bars = project.sections.reduce((total, section) => total + section.bars, 0);
  if (bars <= 0) throw new Error('Nothing to export: this song has no sections.');

  const durationSec = bars * barSec;
  const tailSec = Math.max(0.5, options.tailSec ?? BAR_TAIL_SEC * 1.4);
  const ctx = new OfflineAudioContext(
    2,
    Math.ceil((durationSec + tailSec) * sampleRate),
    sampleRate,
  );

  const bounceOptions: Omit<BounceOptions, 'drive'> = {
    sampleRate,
    persona,
    bpm: project.bpm,
    swing: project.swing,
    scale: project.scale,
    bassParams: options.bassParams,
    bassAutomation: options.bassAutomation,
    barSteps,
  };

  // One periodic bar per lane, and one 808 bar per distinct section drive.
  const lanes: Partial<Record<TrackId, AudioBuffer>> = {};
  // `null` means "no shipped lane" (a dynamic-only stem); `undefined` means
  // "every lane" (the master or a legacy stem). Falsiness must not confuse them.
  const laneScope = options.onlyLegacyLane;
  const exportLanes: TrackId[] =
    laneScope === null ? [] : laneScope ? [laneScope] : [...TRACK_IDS];

  for (const trackId of TRACK_IDS) {
    if (!exportLanes.includes(trackId)) continue;
    if (trackId === 'bass808') continue;
    if (trackId !== 'drums' && !project.tracks[trackId].some((event) => event.active)) continue;
    lanes[trackId] = await bounceLane(project, trackId, bounceOptions);
  }

  const bassByDrive = new Map<number, AudioBuffer>();
  const bassDrives = project.sections
    .filter((section) => section.activeTracks.includes('bass808'))
    .map((section) => driveKey(section.driveTarget));
  if (
    exportLanes.includes('bass808') &&
    bassDrives.length > 0 &&
    project.tracks.bass808.some((event) => event.active)
  ) {
    for (const key of new Set(bassDrives)) {
      bassByDrive.set(
        key,
        await bounceLane(project, 'bass808', { ...bounceOptions, drive: key / 100 }),
      );
    }
  }

  const {
    masterFilter,
    sidechainGain,
    trackGains,
    reverbSend,
    masterDrive,
    delaySend,
    musicSum,
  } = buildMasterBus(ctx, project, crackle, random, {
    acoustics: options.acoustics,
    dryStem: options.dryStem,
    masterFx: options.masterFx,
    seed: options.seed ?? project.variationSeed ?? 1,
  });

  // v3.2 — the drawn envelopes, resolved by the same module the live engine
  // and the timeline use. An absent lane leaves the 1.0 behaviour untouched.
  const automation = options.automation;
  const automationSource = {
    automation,
    sections: project.sections,
    master: { drive: project.drive },
  };

  let rack: ChannelRack | null = null;

  // Same duck envelope as the live engine: 4 ms down into an exponential
  // recovery synced to an 8th note, so export matches playback.
  let duckUntil = 0;
  let lastDuckDepth = 1;
  const release = computeSidechainReleaseSec(project.bpm);
  const duck = (time: number): void => {
    const depth = 1 - clamp01(project.sidechain) * 0.85;
    if (depth >= 0.999) return;

    const gain = sidechainGain.gain;
    const parked = time < duckUntil;
    gain.cancelScheduledValues(time);
    gain.setValueAtTime(parked ? lastDuckDepth : 1, time);
    gain.linearRampToValueAtTime(depth, time + 0.004);
    gain.setTargetAtTime(1, time + 0.004, release / 3);

    lastDuckDepth = depth;
    duckUntil = time + release;
    rack?.duck(time, project.sidechain);
  };

  const dynamicChannels = (options.dynamicChannels ?? []).filter((channel) =>
    options.onlyChannelIds === null
      ? false
      : !options.onlyChannelIds || options.onlyChannelIds.includes(channel.id),
  );
  rack =
    dynamicChannels.length > 0
      ? new ChannelRack(
          ctx,
          {
            // v3.10 — dynamic channels are ducked once, by the rack's own
            // per-channel amount, so they bypass the shared sidechain bus.
            dry: musicSum,
            sidechain: musicSum,
            reverb: reverbSend,
            delay: delaySend,
          },
          dynamicChannels,
          new SmplrLoader({ offline: options.headless === true }),
          (time) => duck(time),
        )
      : null;
  if (rack) {
    rack.setBpm(project.bpm);
    // v3.10 — same groove/humanise/seed as live playback, so a roll or a
    // micro-timed snare lands on the same sample in the WAV.
    rack.setExpressionContext({
      grooveTemplate: project.grooveTemplate ?? null,
      humanize: project.humanize ?? 0,
      seed: options.seed ?? project.variationSeed ?? 1,
      stepsPerBar: barSteps,
      performance: options.performance ?? project.performance ?? 'legacy',
    });
    await rack.preload();
  }
  const dynamicActiveIds = audibleDynamicIds(dynamicChannels, undefined);

  const place = (
    buffer: AudioBuffer | undefined,
    destination: AudioNode,
    time: number,
    stopTime?: number,
  ): void => {
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);
    source.start(time);
    if (stopTime !== undefined) source.stop(stopTime);
  };

  const kicks: RemotionKick[] = [];
  const snares: RemotionSnare[] = [];
  const drops: RemotionDrop[] = [];

  let barCursor = 0;

  for (const [sectionIndex, section] of project.sections.entries()) {
    const sectionStartSec = barCursor * barSec + START_OFFSET_SEC;
    const audible = new Set<TrackId>(
      laneScope === null
        ? []
        : laneScope
          ? section.activeTracks.filter((trackId) => trackId === laneScope)
          : section.activeTracks,
    );
    // The cast is required above when dynamic channels are present, so this
    // only falls back to mute-only for a legacy-lane-only bounce. The
    // resolution itself lives in one place (`sectionCasting.ts`).
    const activeDynamicIds = options.sectionActivity
      ? audibleDynamicIds(dynamicChannels, options.sectionActivity[sectionIndex])
      : dynamicActiveIds;

    drops.push({
      section: section.name,
      timeSec: seconds(sectionStartSec),
      frame60: Math.round(sectionStartSec * BEATS_FPS),
    });

    // Section filter target with the same 0.3 s time constant as the live deck.
    masterFilter.frequency.setTargetAtTime(
      clamp(section.filterTargetHz, 60, 18000),
      sectionStartSec,
      0.3,
    );

    const bassBuffer = bassByDrive.get(driveKey(section.driveTarget));
    const transitionsOn = options.transitions ?? project.transitions === true;
    const rootHz = degreeToHz(project.scale, 0);

    for (let bar = 0; bar < section.bars; bar += 1) {
      const barStart = sectionStartSec + bar * barSec;
      const absoluteBar = barCursor + bar;

      // v3.2 — one bar of drawn automation, resolved by `audio/automation.ts`,
      // which is the same code the live scheduler runs.
      if (automation) {
        const driveLane = automation.drive;
        if (driveLane && lastAutomationBar(driveLane) >= 0) {
          masterDrive.gain.setTargetAtTime(
            masterDriveGain(driveAt(automationSource, absoluteBar)),
            barStart,
            0.05,
          );
        }
        const automatedHz = filterHzAt(automationSource, absoluteBar);
        if (automatedHz !== null) {
          // A low-rate render must never place the cutoff above Nyquist.
          masterFilter.frequency.setTargetAtTime(
            Math.min(automatedHz, sampleRate * 0.49),
            barStart,
            0.12,
          );
        }
        for (const trackId of TRACK_IDS) {
          trackGains[trackId].gain.setValueAtTime(
            channelSwellAt(automationSource, LEGACY_CHANNEL_IDS[trackId], absoluteBar),
            barStart,
          );
        }
        rack?.applyAutomation(automationSource, absoluteBar, barStart);
      }

      const hasDynamicDrums = dynamicChannels.some(
        (channel) =>
          activeDynamicIds.includes(channel.id) &&
          (channel.role === 'drums' || channel.category === 'drums' || channel.role === 'percussion') &&
          !channel.mute &&
          channel.notes.length > 0,
      );
      const transitionPlan = transitionsOn
        ? planBarTransition(
            project.sections,
            sectionIndex,
            bar,
            barSteps,
            audible.has('drums') || hasDynamicDrums,
          )
        : null;

      if (transitionPlan) {
        if (transitionPlan.impact) triggerImpact(ctx, musicSum, barStart, rootHz);
        if (transitionPlan.crash > 0) triggerCrash(ctx, musicSum, barStart, transitionPlan.crash);
        if (transitionPlan.downlift) triggerDownlift(ctx, musicSum, barStart, Math.min(3, barSec));
        if (transitionPlan.riser) {
          triggerRiser(ctx, musicSum, barStart, stepSec * Math.max(2, transitionPlan.gapFromStep), rootHz * 4);
        }
      }

      if (audible.has('drums')) {
        if (transitionPlan && (transitionPlan.fillKind > 0 || transitionPlan.gapFromStep < barSteps)) {
          const drumLength = Math.min(barSteps, trackLength(project, 'drums'));
          for (let stepInBar = 0; stepInBar < barSteps; stepInBar += 1) {
            const raw = project.tracks.drums[stepInBar % drumLength];
            const resolved = resolveDrumStepWithFill(
              raw,
              stepInBar,
              barSteps,
              transitionPlan.fillKind,
              transitionPlan.gapFromStep,
            );
            if (resolved?.active) {
              const t = barStart + stepInBar * stepSec + getSwingOffsetSec(stepInBar, project.bpm, project.swing);
              playDrumStep(ctx, trackGains.drums, t, resolved);
            }
          }
        } else {
          place(lanes.drums, trackGains.drums, barStart);
        }
      }
      // Pre-drop gap: live playback returns early from `gapFromStep`, so the
      // full-bar buffers stop where the drums stop instead of ringing through.
      const gapStep = transitionPlan ? transitionPlan.gapFromStep : barSteps;
      const gapStop =
        gapStep < barSteps
          ? barStart + gapStep * stepSec
          : undefined;
      if (audible.has('bass808')) place(bassBuffer, trackGains.bass808, barStart, gapStop);
      if (audible.has('hook')) place(lanes.hook, trackGains.hook, barStart, gapStop);
      if (audible.has('pad')) place(lanes.pad, trackGains.pad, barStart, gapStop);

      // The beat map is read from the same pattern the bounced lanes play,
      // including a short drums loop folded inside the bar.
      const drumLength = Math.min(barSteps, trackLength(project, 'drums'));
      for (let stepInBar = 0; stepInBar < barSteps; stepInBar += 1) {
        if (!audible.has('drums')) continue;
        if (stepInBar >= gapStep) continue;
        const event = project.tracks.drums[stepInBar % drumLength];
        if (!event?.active) continue;

        const time =
          barStart + stepInBar * stepSec + getSwingOffsetSec(stepInBar, project.bpm, project.swing);

        if (event.velocity > DRUM_BANDS.clapMax) {
          duck(time);
          kicks.push({
            timeSec: seconds(time),
            frame60: Math.round(time * BEATS_FPS),
            velocity: Math.round(event.velocity * 100) / 100,
          });
        } else if (event.velocity >= DRUM_BANDS.hatMax) {
          snares.push({ timeSec: seconds(time), frame60: Math.round(time * BEATS_FPS) });
        }
      }

      // v1.1 — dynamic channels share the bar grid and swing of the deck.
      // v2.1 — their drum notes also feed the beat map. Before this, a composed
      // song (whose four 1.0 lanes are silent) exported an empty beats.json.
      if (rack) {
        const songBar = barCursor + bar;
        for (let stepInBar = 0; stepInBar < barSteps; stepInBar += 1) {
          if (stepInBar >= gapStep) continue;
          const time =
            barStart + stepInBar * stepSec + getSwingOffsetSec(stepInBar, project.bpm, project.swing);
          const stepInSong = songBar * barSteps + stepInBar;
          rack.scheduleStep(stepInSong, time, stepSec, activeDynamicIds);

          for (const channel of dynamicChannels) {
            if (!activeDynamicIds.includes(channel.id)) continue;
            if (channel.role !== 'drums' && channel.category !== 'drums') continue;

            const loopSteps = channelLoopSteps(channel);
            for (const note of channel.notes) {
              if (!noteFallsOnStep(note.tick, loopSteps, stepInSong)) continue;

              const fraction = (note.tick % TICKS_PER_STEP) / TICKS_PER_STEP;
              const at = time + fraction * stepSec;
              for (const pitch of note.pitch) {
                const voice = drumVoiceForPitch(pitch);
                if (voice === 'kick') {
                  kicks.push({
                    timeSec: seconds(at),
                    frame60: Math.round(at * BEATS_FPS),
                    velocity: Math.round((note.velocity[0] ?? 0.8) * 100) / 100,
                  });
                } else if (voice === 'snare') {
                  snares.push({ timeSec: seconds(at), frame60: Math.round(at * BEATS_FPS) });
                }
              }
            }
          }
        }
      }
    }

    barCursor += section.bars;
  }

  const rendered = await ctx.startRendering();
  let left = rendered.getChannelData(0);
  let right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;

  // v3.18 — spatial / 8D master post-pass (post-FX, pre-normalise/limiter).
  // Absent/off config leaves the rendered buffers untouched (byte-identical).
  const spatial = spatialOf({ spatial: options.spatial });
  if (spatial) {
    const processed = processSpatialBlock(left, right, sampleRate, spatial, {
      bpm: project.bpm,
      startSec: 0,
    });
    left = processed.left;
    right = processed.right;
  }

  const bitDepth: 16 | 24 = options.bitDepth === 24 ? 24 : 16;
  const bypassLimiter = options.dryStem === true;
  let gain = 1;
  let loudnessLufs: number | undefined;

  if (typeof options.normalizeLufs === 'number') {
    const normalized = normalizeToLufs([left, right], sampleRate, options.normalizeLufs);
    loudnessLufs = normalized.after;
  }

  if (!bypassLimiter) {
    // v3.10 — brickwall ceiling after normalisation, so the file can never
    // overshoot −1.0 dBTP even when the −14 LUFS target pushes peaks up.
    applyLookaheadLimiter([left, right], sampleRate, LIMITER_CEILING_DB);
    if (typeof options.normalizeLufs === 'number') {
      // Re-measure after limiting so `loudnessLufs` reflects the final mastered buffer.
      loudnessLufs = integratedLoudness([left, right], sampleRate, options.normalizeLufs).lufs;
    }
  } else if (typeof options.normalizeLufs !== 'number') {
    // Only apply simple peak headroom trim when limiting is explicitly bypassed.
    const peak = peakOf([left, right]);
    gain = peak > 0.95 ? 0.95 / peak : 1;
  }

  const wav = encodeWav(left, right, sampleRate, gain, bitDepth);

  const beats: RemotionBeats = {
    title: project.title,
    bpm: project.bpm,
    fps: BEATS_FPS,
    durationSec: seconds(durationSec),
    bars,
    kicks,
    snares,
    drops,
  };

  return {
    wav,
    beats,
    beatsJson: new Blob([`${JSON.stringify(beats, null, 2)}\n`], { type: 'application/json' }),
    baseName: exportBaseName(project.title),
    durationSec: seconds(durationSec),
    renderMs: Math.round(performance.now() - startedAt),
    loudnessLufs:
      loudnessLufs !== undefined && Number.isFinite(loudnessLufs)
        ? Math.round(loudnessLufs * 10) / 10
        : undefined,
    bitDepth,
  };
}

/* ------------------------------------------------------------------ *
 * v3.2 — multi-stem bundle
 * ------------------------------------------------------------------ */

export interface StemBundle {
  /** Ready-to-download ZIP archive. */
  zip: Blob;
  /** The same bytes, for receipts and tests. */
  bytes: Uint8Array;
  files: string[];
  baseName: string;
  durationSec: number;
  renderMs: number;
  /** One row per rendered stem, in archive order. */
  stems: { file: string; name: string; frames: number; loudnessLufs?: number }[];
  bitDepth: 16 | 24;
}

/** File-safe stem name: `LEAD GUITAR` → `lead-guitar`. */
function stemSlug(name: string, fallback: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? fallback : slug.slice(0, 40);
}

function bytesOf(blob: Blob): Promise<Uint8Array> {
  return blob.arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

/** Sample frames in a 16/24-bit PCM WAV (header-aware, so stems can be checked). */
export function wavFrameCount(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 44 || view.getUint32(0, true) !== 0x46464952) {
    throw new Error('Not a RIFF WAVE file.');
  }
  const bits = view.getUint16(34, true);
  const channels = view.getUint16(22, true) || 2;
  return view.getUint32(40, true) / (channels * (bits / 8));
}

/** Bit depth recorded in a WAV header. */
export function wavBitDepth(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint16(34, true);
}

/**
 * v3.2 — render every channel as a dry stem plus the mastered mix, a beat map,
 * a Format-1 MIDI file and a manifest, and pack them into one ZIP.
 *
 * Every stem is rendered by the same `renderSongExport` as the master, with the
 * same lead-in offset, tempo, meter and tail, and with the channel's own strip
 * applied — so all files share one frame count and bar 1 starts at the same
 * sample, which is what lets a DAW import them on the grid. Stems are left at
 * their mix level (no per-stem loudness normalisation) so the master cannot
 * fight the balance; the master is the file that follows `normalizeLufs`.
 */
export async function renderStemBundle(
  project: UniversalProject,
  options: UniversalRenderOptions = {},
): Promise<StemBundle> {
  const startedAt = performance.now();
  const baseName = exportBaseName(project.title);
  const bitDepth: 16 | 24 = options.bitDepth === 24 ? 24 : 16;
  const dynamic = projectDynamicChannels(project).filter(
    (channel) => !channel.mute && channel.notes.length > 0,
  );

  const stems: StemBundle['stems'] = [];
  const entries: ZipEntry[] = [];

  const addStem = async (
    file: string,
    name: string,
    render: () => ReturnType<typeof renderSongExport>,
  ): Promise<void> => {
    const result = await render();
    const bytes = await bytesOf(result.wav);
    entries.push({ name: file, data: bytes });
    stems.push({
      file,
      name,
      frames: wavFrameCount(bytes),
      loudnessLufs: result.loudnessLufs,
    });
  };

  const stemOptions: UniversalRenderOptions = {
    ...options,
    bitDepth,
    normalizeLufs: null,
    dryStem: true,
    automation: options.automation ?? project.automation,
  };

  // 1. One dry stem per dynamic channel, through its own strip.
  for (const [index, channel] of dynamic.entries()) {
    const file = `stems/${String(index + 1).padStart(2, '0')}-${stemSlug(channel.name, 'track')}.wav`;
    await addStem(file, channel.name, () =>
      renderUniversalExport(project, { ...stemOptions, onlyChannelIds: [channel.id], onlyLegacyLane: null }),
    );
  }

  // 2. One stem per shipped lane that carries notes.
  const legacy = projectToLegacy(project);
  for (const trackId of TRACK_IDS) {
    if (!legacy.tracks[trackId].some((event) => event.active)) continue;
    const file = `stems/${String(dynamic.length + TRACK_IDS.indexOf(trackId) + 1).padStart(2, '0')}-${trackId}.wav`;
    await addStem(file, trackId, () =>
      renderUniversalExport(project, { ...stemOptions, onlyLegacyLane: trackId, onlyChannelIds: null }),
    );
  }

  // 3. The mastered mix, this time at the requested loudness.
  const master = await renderUniversalExport(project, {
    ...options,
    bitDepth,
    automation: options.automation ?? project.automation,
  });
  const masterBytes = await bytesOf(master.wav);
  entries.push({ name: 'master.wav', data: masterBytes });

  const totalBars = project.sections.reduce((sum, section) => sum + section.bars, 0);
  const manifest = {
    format: 'pulsedeck/stems',
    version: 1,
    title: project.title,
    bpm: project.musical.bpm,
    meter: meterLabel(project.musical.timeSignature),
    bars: totalBars,
    sampleRate: masterDurationRate(master, options),
    bitDepth,
    leadInSec: START_OFFSET_SEC,
    durationSec: master.durationSec,
    loudnessLufs: master.loudnessLufs ?? null,
    stems: stems.map((stem) => ({ file: stem.file, name: stem.name, frames: stem.frames })),
  };

  entries.push(
    { name: 'beats.json', data: await bytesOf(master.beatsJson) },
    { name: `${baseName}.mid`, data: exportProjectToMidi(project) },
    {
      name: 'manifest.json',
      data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
    },
  );

  const bytes = createZip(entries);
  return {
    zip: new Blob([bytes as unknown as BlobPart], { type: 'application/zip' }),
    bytes,
    files: entries.map((entry) => entry.name),
    baseName,
    durationSec: master.durationSec,
    renderMs: Math.round(performance.now() - startedAt),
    stems,
    bitDepth,
  };
}

/** Sample rate of a finished render (the export rate unless overridden). */
function masterDurationRate(
  _master: MasterExport,
  options: UniversalRenderOptions,
): number {
  return options.sampleRate ?? EXPORT_SAMPLE_RATE;
}

/** Trigger a browser download for an in-memory blob (no server involved). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Names the two deliverables exactly once, for the import/download pair. */
export function exportFileNames(baseName: string): { wav: string; beats: string } {
  return { wav: `${baseName}.wav`, beats: `${baseName}_beats.json` };
}

/** True when every lane (and dynamic track) is silent, so export can refuse. */
export function hasAudibleContent(project: SongProject, dynamicChannels: TrackChannel[] = []): boolean {
  const laneContent = TRACK_IDS.some((trackId) =>
    project.tracks[trackId].some((event) => event.active && event.velocity > 0),
  );
  return laneContent || dynamicChannels.some((channel) => channel.notes.length > 0 && !channel.mute);
}
