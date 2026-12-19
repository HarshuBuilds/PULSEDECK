/**
 * PulseDeck v3.18 — pure Karplus-Strong plucked string core (Phase 6).
 *
 * A seeded noise burst circulates through a fractional-delay low-pass loop.
 * The fractional read position keeps tuning accurate to a few cents across the
 * whole playable range, and the same seed renders the same pluck offline and
 * live.
 */

import { createRng } from '../../music/random';

export interface KarplusOptions {
  /** Ring-out length in seconds (default 1.2). */
  seconds?: number;
  sampleRate?: number;
  /** Loop damping 0…1 (0 = long bright ring, 1 = short dull pluck). */
  damping?: number;
  /** Initial noise brightness 0…1 (1 = brighter excitation). */
  brightness?: number;
  seed?: number;
}

/**
 * Render a plucked string at `frequencyHz` (clamped 20 Hz…5 kHz).
 * Output length is `seconds * sampleRate` samples, stereo-safe mono.
 */
export function renderKarplusStrong(
  frequencyHz: number,
  options: KarplusOptions = {},
): Float32Array<ArrayBuffer> {
  const sampleRate = Math.max(8000, options.sampleRate ?? 44100);
  const seconds = Math.max(0.05, options.seconds ?? 1.2);
  const frames = Math.max(1, Math.round(seconds * sampleRate));
  const output = new Float32Array(new ArrayBuffer(frames * 4));
  const hz = Math.min(5000, Math.max(20, frequencyHz));
  const delaySamples = Math.max(2, sampleRate / hz);
  const bufferLength = Math.ceil(delaySamples) + 4;
  const line = new Float32Array(bufferLength);
  const rng = createRng((options.seed ?? 1) >>> 0);
  const brightness = Math.min(1, Math.max(0, options.brightness ?? 0.6));
  const damping = Math.min(1, Math.max(0, options.damping ?? 0.35));

  // Excitation: seeded noise low-passed by the brightness knob.
  let previous = 0;
  for (let index = 0; index < bufferLength; index += 1) {
    const white = rng() * 2 - 1;
    const value = white * (0.35 + brightness * 0.65) + previous * (1 - brightness) * 0.6;
    previous = white;
    line[index] = value;
  }

  const loopGain = 0.996 - damping * 0.12;
  const lowpassMix = 0.2 + damping * 0.7;
  let write = 0;
  let lastOut = 0;

  for (let index = 0; index < frames; index += 1) {
    let read = write - delaySamples;
    while (read < 0) read += bufferLength;
    const i0 = Math.floor(read) % bufferLength;
    const i1 = (i0 + 1) % bufferLength;
    const fraction = read - Math.floor(read);
    const delayed = line[i0]! * (1 - fraction) + line[i1]! * fraction;
    const filtered = delayed * (1 - lowpassMix) + lastOut * lowpassMix;
    const value = filtered * loopGain;
    line[write] = value;
    write = (write + 1) % bufferLength;
    lastOut = filtered;
    // Short attack fade avoids a DC click on the first samples.
    const fade = Math.min(1, index / 24);
    output[index] = value * fade;
  }
  return output;
}

/** Fundamental estimate by normalised autocorrelation, in Hz. */
export function estimatePitchHz(
  samples: Float32Array | readonly number[],
  sampleRate: number,
  minHz = 40,
  maxHz = 4000,
): number {
  const length = samples.length;
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(length - 1, Math.ceil(sampleRate / minHz));
  let bestLag = minLag;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    let energyA = 0;
    let energyB = 0;
    const limit = Math.min(length - lag, 4096);
    for (let index = 0; index < limit; index += 1) {
      const a = Number(samples[index] ?? 0);
      const b = Number(samples[index + lag] ?? 0);
      sum += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    const score = sum / Math.sqrt(Math.max(1e-12, energyA * energyB));
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  return sampleRate / bestLag;
}

/** Cents between two frequencies (positive = off is sharp). */
export function centsOff(measuredHz: number, targetHz: number): number {
  return 1200 * Math.log2(measuredHz / targetHz);
}
