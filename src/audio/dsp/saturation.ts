/**
 * PulseDeck v3.18 — pure saturation and short FDN room-glue helpers (Phase 6).
 */

import { createRng } from '../../music/random';

const clamp01 = (value: number): number =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

/** Inflator-style soft clip; bounded to [−1, 1], neutral (linear) at drive 0. */
export function softClipSample(sample: number, drive: number): number {
  const amount = clamp01(drive);
  if (amount === 0) return Math.max(-1, Math.min(1, sample));
  const knee = 1 + amount * 5;
  const norm = Math.tanh(knee);
  const clipped = Math.tanh(sample * knee) / norm;
  return Math.max(-1, Math.min(1, clipped));
}

/** 1024-point curve for a WaveShaperNode. `drive = 0` is exactly linear. */
export function saturationCurve(drive: number): Float32Array<ArrayBuffer> {
  const amount = clamp01(drive);
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const knee = 1 + amount * 5;
  const norm = Math.tanh(knee);
  for (let index = 0; index < samples; index += 1) {
    const x = (index / (samples - 1)) * 2 - 1;
    curve[index] = amount === 0 ? x : Math.tanh(x * knee) / norm;
  }
  return curve;
}

/**
 * Short deterministic FDN-style room impulse (0.1…1.5 s). Four prime-length
 * delay taps with seeded early reflections and an exponential tail. `decay`
 * 0 returns silence so the stage is neutral when off.
 */
export function fdnRoomImpulse(
  decaySeconds: number,
  sampleRate: number,
  seed = 1,
): Float32Array<ArrayBuffer> {
  const seconds = Math.min(1.5, Math.max(0, decaySeconds));
  const frames = Math.max(1, Math.round(seconds * sampleRate));
  const data = new Float32Array(new ArrayBuffer(frames * 4));
  if (seconds <= 0) return data;
  const rng = createRng(seed >>> 0);
  const taps = [0.011, 0.019, 0.027, 0.041];
  for (let index = 0; index < frames; index += 1) {
    const t = index / sampleRate;
    const envelope = Math.exp((-t / seconds) * 5.5);
    const noise = rng() * 2 - 1;
    let early = 0;
    for (let tap = 0; tap < taps.length; tap += 1) {
      const distance = Math.abs(t - taps[tap]!);
      early += Math.exp(-distance * 180) * (tap % 2 === 0 ? 0.55 : -0.42);
    }
    // Diffuse tail plus the early taps, soft-clipped to stay bounded.
    const value = (noise * 0.32 + early * 0.5) * envelope;
    data[index] = Math.tanh(value * 1.2) / 1.2;
  }
  return data;
}
