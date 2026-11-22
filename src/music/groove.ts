/**
 * Rhythmic maths for PulseDeck: Euclidean pattern generation and MPC-style
 * 16th-note swing. Pure functions only — no audio nodes, no state.
 */

import { TICKS_PER_STEP } from '../types/universal';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Bjorklund's maximally-even distribution, written in its integer-bucket
 * (Bresenham) form. Each slot adds `pulses` to the bucket; whenever the bucket
 * fills a whole bar the slot fires and the bar length is subtracted again.
 * This produces the canonical Euclidean necklace with a hit on the downbeat:
 *
 *   E(3, 8)  → x..x..x.
 *   E(4, 16) → x...x...x...x...
 *   E(5, 8)  → x.xx.xx.
 */
function bjorklund(pulses: number, steps: number): boolean[] {
  const pattern = new Array<boolean>(steps).fill(false);
  let bucket = steps - pulses;

  for (let step = 0; step < steps; step += 1) {
    bucket += pulses;
    if (bucket >= steps) {
      bucket -= steps;
      pattern[step] = true;
    }
  }

  return pattern;
}

/**
 * Euclidean rhythm generator. Always returns exactly `steps` booleans.
 * `rotation` shifts the pattern later in the bar (0 keeps it on the downbeat).
 */
export function generateEuclidean(pulses: number, steps: number, rotation = 0): boolean[] {
  const totalSteps = Math.max(0, Math.round(steps));
  if (totalSteps === 0) return [];

  const hits = clamp(Math.round(pulses), 0, totalSteps);
  if (hits === 0) return new Array<boolean>(totalSteps).fill(false);
  if (hits === totalSteps) return new Array<boolean>(totalSteps).fill(true);

  const pattern = bjorklund(hits, totalSteps).slice(0, totalSteps);
  return rotatePattern(pattern, rotation);
}

/** Rotate a step pattern to the right by `rotation` slots. */
export function rotatePattern(pattern: boolean[], rotation: number): boolean[] {
  const steps = pattern.length;
  if (steps === 0) return [];

  const shift = ((Math.round(rotation) % steps) + steps) % steps;
  if (shift === 0) return [...pattern];

  return pattern.map((_, index) => pattern[(index - shift + steps) % steps]);
}

/** Number of active slots in a pattern. */
export function countPulses(pattern: boolean[]): number {
  return pattern.reduce((total, hit) => (hit ? total + 1 : total), 0);
}

/** Length of one 16th note at a given tempo, in seconds. */
export function stepDurationSec(bpm: number): number {
  return 60 / Math.max(1, bpm) / 4;
}

/**
 * MPC-style swing offset for a 16th-note step, in seconds.
 *
 * `swingAmount` is 0–1 where 0 is perfectly straight and 1 is a full triplet
 * shuffle (off-beats land two-thirds of the way through the beat). Only odd
 * steps are delayed; down-beats stay locked to the grid.
 */
export function getSwingOffsetSec(stepIndex: number, bpm: number, swingAmount: number): number {
  const swing = clamp(swingAmount, 0, 1);
  if (swing === 0 || stepIndex % 2 === 0) return 0;

  return (stepDurationSec(bpm) / 3) * swing;
}

/**
 * Does this loop note fire on this absolute song step?
 *
 * The step must be absolute (bar 0 step 0 = 0). Passing a bar-local step here
 * is the v2.1 bug that made every multi-bar pattern play only its first bar;
 * this helper is the single shared definition used by the live rack and the
 * offline exporter.
 */
export function noteFallsOnStep(
  noteTick: number,
  loopSteps: number,
  stepInSong: number,
): boolean {
  const steps = Math.max(1, Math.round(loopSteps));
  const step = ((Math.round(stepInSong) % steps) + steps) % steps;
  const noteStep = Math.floor(noteTick / TICKS_PER_STEP) % steps;
  return noteStep === step;
}

/** Absolute start time of a step, including swing and an optional bar offset. */
export function getStepStartSec(
  stepIndex: number,
  bpm: number,
  swingAmount: number,
  barOffsetSec = 0,
): number {
  return barOffsetSec + stepIndex * stepDurationSec(bpm) + getSwingOffsetSec(stepIndex, bpm, swingAmount);
}
