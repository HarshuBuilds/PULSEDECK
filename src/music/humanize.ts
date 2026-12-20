/**
 * PulseDeck humanisation (P2) and the v3.10 tracker drift (phase 3.2).
 *
 * Seeded, bounded timing and velocity drift. The compiler already applies a
 * per-song `humanize` amount; these helpers give each genre a starting value
 * and expose the same deterministic jitter for audits and agents.
 *
 * v3.10 adds `humanizeDrift()`, which `trackerExpression.ts` adds on top of the
 * groove template for every step: up to ±2.5 % of a 16th of timing drift and
 * ±5 % of velocity. It uses the same stable hash as the tracker's probability
 * roll, so a bar never differs between playback, the MIDI file and the WAV.
 */

import { bellJitter, createRng } from './random';

const HUMANIZE_BY_STYLE: Record<string, number> = {
  jazz: 0.55,
  jazz_quartet: 0.55,
  orchestral: 0.45,
  romantic_orchestra: 0.45,
  opera: 0.4,
  opera_house: 0.4,
  ballad: 0.6,
  acoustic_ballad: 0.6,
  lofi: 0.55,
  lofi_den: 0.55,
  phonk: 0.25,
  phonk_rig: 0.25,
  trap: 0.25,
  trap_night: 0.25,
  rock: 0.35,
  rock_band: 0.35,
  metal: 0.3,
  metal_stack: 0.3,
  pop: 0.3,
  pop_stage: 0.3,
  house: 0.2,
  house_club: 0.2,
  blues: 0.6,
  blues_hall: 0.6,
  world: 0.5,
  world_ensemble: 0.5,
};

export function humanizeFor(style: string): number {
  return HUMANIZE_BY_STYLE[style] ?? 0.4;
}

/** Deterministic drift in [-amount/2, +amount/2]. */
export function jitter(seed: number, amount: number): number {
  const rng = createRng(seed >>> 0);
  return (rng() - 0.5) * Math.max(0, Math.min(1, amount));
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Largest timing drift, as a fraction of one 16th step. */
export const HUMANIZE_TIME_STEPS = 0.025;
/** Largest velocity drift, as a fraction of the step's velocity. */
export const HUMANIZE_VELOCITY = 0.05;

/** FNV-1a style hash → 0…1. Pure and stable across runs. */
export function deterministicRoll(
  seed: number,
  barIndex: number,
  stepInBar: number,
  trackId: string,
): number {
  let hash = 0x811c9dc5 ^ (Math.floor(seed) >>> 0);
  const text = `${Math.round(barIndex)}:${Math.round(stepInBar)}:${trackId}`;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x5bd1e995);
  hash ^= hash >>> 15;
  return (hash >>> 0) / 4_294_967_296;
}

/** Seeded drift in [−1, +1]; `salt` keeps timing and velocity independent. */
export function seededDrift(
  seed: number,
  barIndex: number,
  stepInBar: number,
  trackId: string,
  salt: number,
): number {
  return deterministicRoll(seed + salt * 7919, barIndex, stepInBar, trackId) * 2 - 1;
}

export interface HumanizeDrift {
  /** Timing nudge in 16th steps (already scaled by the amount and the bound). */
  timeSteps: number;
  /** Velocity multiplier offset (−0.05…+0.05 at full amount). */
  velocityScale: number;
}

/** Bounded drift for one step; `humanize` is clamped to 0…1. */
export function humanizeDrift(
  songSeed: number,
  barIndex: number,
  stepInBar: number,
  trackId: string,
  humanize: number,
): HumanizeDrift {
  const amount = clamp(humanize, 0, 1);
  return {
    timeSteps: amount * HUMANIZE_TIME_STEPS * seededDrift(songSeed, barIndex, stepInBar, trackId, 1),
    velocityScale:
      amount * HUMANIZE_VELOCITY * seededDrift(songSeed, barIndex, stepInBar, trackId, 2),
  };
}

/**
 * Performance model v2 drift: same bounds as `humanizeDrift`, but each part
 * gets its own seed stream and a bell-curved distribution. Old projects keep
 * the legacy model so their renders stay byte-identical.
 */
export function humanizeDriftV2(
  songSeed: number,
  barIndex: number,
  stepInBar: number,
  trackId: string,
  humanize: number,
): HumanizeDrift {
  const amount = clamp(humanize, 0, 1);
  return {
    timeSteps:
      amount * HUMANIZE_TIME_STEPS * bellJitter(songSeed, trackId, barIndex, stepInBar, 1),
    velocityScale:
      amount * HUMANIZE_VELOCITY * bellJitter(songSeed, trackId, barIndex, stepInBar, 2),
  };
}

export type PerformanceModel = 'legacy' | 'v2';

/** Resolve an optional performance model; missing means legacy. */
export function performanceModelOf(value: unknown): PerformanceModel {
  return value === 'v2' ? 'v2' : 'legacy';
}
