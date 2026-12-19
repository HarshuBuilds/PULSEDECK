/**
 * PulseDeck — Spatial / 8D core (v3.18, Phase 7).
 *
 * Clean-room pure port inspired by AudTato's MIT-licensed `src/dsp/spatial.rs`
 * (see THIRD_PARTY_NOTICES.md and NOTICE header below). The implementation is
 * written for PulseDeck's stereo buffer model: ITD fractional delay, ILD
 * equal-power panning, far-ear head shadow, bass-mono crossover, crossfeed,
 * four-tap early reflections, Orbit-8D phase motion and non-finite
 * sanitisation. It is deterministic and runs unchanged in Node tests and as
 * the offline master post-pass in `wavExporter.ts`.
 *
 * AudTato — Copyright (c) AudTato contributors, MIT License.
 * https://github.com/ (AudTato project; spatial DSP reference: src/dsp/spatial.rs)
 */

import type { SpatialConfig } from '../types/universal';

const HEAD_RADIUS_M = 0.085;
const SPEED_OF_SOUND_MPS = 343;
const MAX_DELAY_SAMPLES = 96;

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const finite = (value: number): number => (Number.isFinite(value) ? value : 0);

/** Signed interaural time difference in samples (positive = source right). */
export function spatialItdSamples(azimuthDeg: number, sampleRate = 44100): number {
  const radians = (clamp(azimuthDeg, -90, 90) * Math.PI) / 180;
  const seconds = (HEAD_RADIUS_M / SPEED_OF_SOUND_MPS) * (radians + Math.sin(radians));
  return seconds * sampleRate;
}

/** Orbit LFO phase in radians from musical time. */
export function spatialOrbitPhase(beats: number, bpm: number, rateHz: number): number {
  const seconds = (finite(beats) * 60) / Math.max(1, finite(bpm) || 120);
  return Math.PI * 2 * Math.max(0, finite(rateHz)) * seconds;
}

/** Stage orbit phase from wall-clock seconds (same formula as the stage director). */
export function stageOrbitPhase(seconds: number, rateHz: number): number {
  return Math.PI * 2 * Math.max(0, finite(rateHz)) * finite(seconds);
}

/** Azimuth in degrees at a musical position; supports static and orbit modes. */
export function orbitAzimuthAt(
  config: SpatialConfig,
  beats: number,
  bpm: number,
  stagePhase?: number,
): number {
  const base = clamp(config.azimuthDeg, -90, 90);
  const rate = clamp(config.orbitRateHz, 0, 2);
  if (rate <= 0 || config.mode === 'off') return base;
  const phase =
    config.syncToStage === true && typeof stagePhase === 'number' && Number.isFinite(stagePhase)
      ? stagePhase
      : spatialOrbitPhase(beats, bpm, rate);
  const width = clamp(config.width, 0, 2);
  const speedFactor = rate / Math.max(0.0001, rate); // pattern shaping only
  let offset: number;
  switch (config.orbitPattern) {
    case 'figure8':
      offset = Math.sin(phase * 2) * 90 * Math.min(1, width);
      break;
    case 'pendulum': {
      const triangle = Math.asin(Math.sin(phase)) * (2 / Math.PI);
      offset = triangle * 90 * Math.min(1, width);
      break;
    }
    case 'spiral': {
      // Slow width breathe over the orbit so the sweep narrows and widens.
      const breath = 0.55 + 0.45 * Math.sin(phase * 0.25);
      offset = Math.sin(phase) * 90 * Math.min(1, width) * breath;
      break;
    }
    case 'circle':
    default:
      offset = Math.sin(phase) * 90 * Math.min(1, width) * speedFactor;
      break;
  }
  return clamp(base + offset, -90, 90);
}

export interface SpatialBlockOptions {
  bpm?: number;
  /** Musical position of frame 0, in seconds (default 0). */
  startSec?: number;
  /** Optional stage orbit phase (radians), used when config.syncToStage is true. */
  stagePhase?: number;
}

export interface SpatialResult {
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
}

/**
 * Process a stereo block through the spatial stage. The input arrays are not
 * mutated. An off config returns bit-identical copies.
 */
export function processSpatialBlock(
  leftInput: Float32Array | readonly number[],
  rightInput: Float32Array | readonly number[],
  sampleRate: number,
  config: SpatialConfig | null | undefined,
  options: SpatialBlockOptions = {},
): SpatialResult {
  const frames = Math.max(leftInput.length, rightInput.length);
  const left = new Float32Array(new ArrayBuffer(frames * 4));
  const right = new Float32Array(new ArrayBuffer(frames * 4));
  const safeRate = Math.max(1, finite(sampleRate) || 44100);
  if (!config || config.mode === 'off') {
    for (let index = 0; index < frames; index += 1) {
      left[index] = finite(Number(leftInput[index] ?? 0));
      right[index] = finite(Number(rightInput[index] ?? 0));
    }
    return { left, right };
  }

  const bpm = Math.max(1, Number(options.bpm) || 120);
  const startSec = finite(Number(options.startSec) || 0);
  const mode = config.mode;
  const width = clamp(config.width, 0, 2);
  const depth = clamp(
    mode === 'hall' ? Math.max(0.6, config.depth) : config.depth,
    0,
    1,
  );
  const crossfeed = clamp(
    mode === 'crossfeed' ? Math.max(0.25, config.crossfeed) : mode === 'hall' ? Math.max(0.15, config.crossfeed) : config.crossfeed,
    0,
    0.85,
  );
  const bassMono = clamp(config.bassMono, 0, 400);
  const bassAlpha = bassMono > 0 ? 1 - Math.exp((-2 * Math.PI * bassMono) / safeRate) : 0;
  const shadowAlpha = clamp(0.35 - depth * 0.25, 0.05, 0.45);
  const earlyGain = depth * (mode === 'spatial' || mode === 'hall' ? 1 : 0.5);

  // Fractional-delay rings for ITD and early reflections.
  const ringLength = MAX_DELAY_SAMPLES + 8;
  const delayL = new Float32Array(ringLength);
  const delayR = new Float32Array(ringLength);
  let write = 0;
  const earlyTaps = [0.011, 0.017, 0.023, 0.031];
  const earlyAmps = [0.16, -0.11, 0.08, -0.05];
  const earlyTapSamples = earlyTaps.map((seconds) => Math.round(seconds * safeRate));

  let lpL = 0;
  let lpR = 0;
  let bassL = 0;
  let bassR = 0;

  const readDelay = (ring: Float32Array, delaySamples: number): number => {
    if (delaySamples <= 0) return ring[write] ?? 0;
    let position = write - delaySamples;
    while (position < 0) position += ringLength;
    const i0 = Math.floor(position) % ringLength;
    const i1 = (i0 + 1) % ringLength;
    const fraction = position - Math.floor(position);
    return (ring[i0] ?? 0) * (1 - fraction) + (ring[i1] ?? 0) * fraction;
  };

  const rate = clamp(config.orbitRateHz, 0, 2);
  for (let index = 0; index < frames; index += 1) {
    const inL = finite(Number(leftInput[index] ?? 0));
    const inR = finite(Number(rightInput[index] ?? 0));

    // Width (mid/side) before spatial placement.
    const mid = (inL + inR) * 0.5;
    const side = ((inL - inR) * 0.5) * width;
    const sigL = mid + side;
    const sigR = mid - side;
    delayL[write] = sigL;
    delayR[write] = sigR;

    const beats = ((startSec + index / safeRate) * bpm) / 60;
    const azimuth = orbitAzimuthAt(config, beats, bpm, options.stagePhase);
    const pan = Math.sin((azimuth * Math.PI) / 180);
    // Constant-power pan with unity gain at centre (mono stays bit-exact).
    const gainL = Math.sqrt(1 - pan);
    const gainR = Math.sqrt(1 + pan);

    // ITD: source on the right delays the left (far) ear and vice versa.
    const itd = spatialItdSamples(azimuth, safeRate);
    const sampleL = itd > 0 ? readDelay(delayL, itd) : sigL;
    const sampleR = itd < 0 ? readDelay(delayR, -itd) : sigR;

    // Far-ear head shadow (gentle one-pole low-pass scaled by depth).
    lpL += shadowAlpha * (sampleL - lpL);
    lpR += shadowAlpha * (sampleR - lpR);
    const shadowL = azimuth > 0 ? lpL + (sampleL - lpL) * (1 - depth * 0.85 * Math.abs(pan)) : sampleL;
    const shadowR = azimuth < 0 ? lpR + (sampleR - lpR) * (1 - depth * 0.85 * Math.abs(pan)) : sampleR;

    let outL = shadowL * gainL;
    let outR = shadowR * gainR;

    // Four-tap early reflections, crossing the stereo field.
    if (earlyGain > 0) {
      let reflectionsL = 0;
      let reflectionsR = 0;
      for (let tap = 0; tap < earlyTaps.length; tap += 1) {
        const delay = earlyTapSamples[tap]!;
        const amp = earlyAmps[tap]! * earlyGain;
        if (tap % 2 === 0) {
          reflectionsL += readDelay(delayR, delay) * amp;
          reflectionsR += readDelay(delayL, delay) * amp;
        } else {
          reflectionsL += readDelay(delayL, delay) * amp * 0.6;
          reflectionsR += readDelay(delayR, delay) * amp * 0.6;
        }
      }
      outL += reflectionsL;
      outR += reflectionsR;
    }

    // Crossfeed.
    if (crossfeed > 0) {
      // Energy-compensated crossfeed keeps overall level while narrowing the image.
      const norm = 1 / Math.sqrt((1 - crossfeed) ** 2 + crossfeed ** 2);
      const crossedL = (outL * (1 - crossfeed) + outR * crossfeed) * norm;
      const crossedR = (outR * (1 - crossfeed) + outL * crossfeed) * norm;
      outL = crossedL;
      outR = crossedR;
    }

    // Bass-mono crossover: low band summed to both sides.
    if (bassMono > 0) {
      bassL += bassAlpha * (outL - bassL);
      bassR += bassAlpha * (outR - bassR);
      const mono = (bassL + bassR) * 0.5;
      outL = outL - bassL + mono;
      outR = outR - bassR + mono;
    }

    left[index] = Number.isFinite(outL) ? Math.max(-4, Math.min(4, outL)) : 0;
    right[index] = Number.isFinite(outR) ? Math.max(-4, Math.min(4, outR)) : 0;
    write = (write + 1) % ringLength;
  }

  // Rate is intentionally read so the orbit pattern uses it inside orbitAzimuthAt.
  void rate;
  return { left, right };
}
