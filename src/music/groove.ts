/**
 * Rhythmic maths for PulseDeck: Euclidean pattern generation and MPC-style
 * 16th-note swing. Pure functions only — no audio nodes, no state.
 */

import { TICKS_PER_STEP } from '../types/universal';
import type { GrooveTemplateId } from '../types/studio';

/**
 * v3.10 — curated groove pockets. Each template carries a 16-step timing map
 * (fraction of a 16th step, −0.5…+0.5) and a velocity map (multipliers), so a
 * `laid-back` snare or a swung hat is data, not code. Live playback and the
 * offline export read the same tables.
 */
export interface GrooveTemplate {
  id: GrooveTemplateId;
  label: string;
  /** Timing offset per 16th, as a fraction of a step. */
  timing: readonly number[];
  /** Velocity multiplier per 16th. */
  velocity: readonly number[];
}

const STRAIGHT_TIMING = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] as const;
const STRAIGHT_VELOCITY = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as const;

/** Swing timing: only the off-beat 16ths move later. */
function swingTiming(offset: number): number[] {
  return STRAIGHT_TIMING.map((value, step) => (step % 2 === 1 ? offset : value));
}

function swingVelocity(offBeat: number): number[] {
  return STRAIGHT_VELOCITY.map((value, step) => (step % 2 === 1 ? offBeat : value));
}

export const GROOVE_TEMPLATES: Record<GrooveTemplateId, GrooveTemplate> = {
  straight: {
    id: 'straight',
    label: 'Straight',
    timing: STRAIGHT_TIMING,
    velocity: STRAIGHT_VELOCITY,
  },
  mpc54: {
    id: 'mpc54',
    label: 'MPC 54%',
    timing: swingTiming(0.08),
    velocity: swingVelocity(0.94),
  },
  mpc58: {
    id: 'mpc58',
    label: 'MPC 58%',
    timing: swingTiming(0.16),
    velocity: swingVelocity(0.9),
  },
  mpc62: {
    id: 'mpc62',
    label: 'MPC 62%',
    timing: swingTiming(0.24),
    velocity: swingVelocity(0.86),
  },
  dilla_pocket: {
    id: 'dilla_pocket',
    label: 'Dilla Pocket',
    // Snare/backbeat dragged ~9 ms late, hats gently pushed and pulled.
    timing: [0.02, -0.03, 0.02, -0.03, 0.09, -0.02, 0.03, -0.03, 0.02, -0.03, 0.02, -0.03, 0.09, -0.02, 0.03, -0.03],
    velocity: [1, 0.86, 0.94, 0.82, 1, 0.8, 0.92, 0.8, 0.98, 0.85, 0.93, 0.82, 0.98, 0.8, 0.9, 0.8],
  },
  triplet_bounce: {
    id: 'triplet_bounce',
    label: 'Triplet Bounce',
    timing: swingTiming(1 / 3),
    velocity: swingVelocity(0.88),
  },
};

/** True when a value names a groove template. */
export function isGrooveTemplateId(value: unknown): value is GrooveTemplateId {
  return typeof value === 'string' && value in GROOVE_TEMPLATES;
}

/** Timing offset for a 16th step, as a fraction of a step. */
export function grooveOffsetSteps(
  stepInBar: number,
  template: GrooveTemplateId | null | undefined,
): number {
  if (!template || template === 'straight') return 0;
  const map = GROOVE_TEMPLATES[template]?.timing ?? STRAIGHT_TIMING;
  const index = ((Math.round(stepInBar) % map.length) + map.length) % map.length;
  return map[index] ?? 0;
}

/** Velocity multiplier for a 16th step. */
export function grooveVelocityScale(
  stepInBar: number,
  template: GrooveTemplateId | null | undefined,
): number {
  if (!template || template === 'straight') return 1;
  const map = GROOVE_TEMPLATES[template]?.velocity ?? STRAIGHT_VELOCITY;
  const index = ((Math.round(stepInBar) % map.length) + map.length) % map.length;
  return map[index] ?? 1;
}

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
