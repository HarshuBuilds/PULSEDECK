/**
 * PulseDeck v2.6 — melodic phrasing (P2).
 *
 * A phrase plan labels every bar of the song as statement, response, rest or
 * cadence over four-bar phrases. Templates and audits use it to prove the lead
 * develops across the form instead of looping one bar.
 */

import { createRng } from '../random';

export type PhraseRole = 'statement' | 'response' | 'rest' | 'cadence';

export interface PhraseBar {
  bar: number;
  role: PhraseRole;
  /** 0–1 melodic weight for this bar. */
  weight: number;
}

const WEIGHT: Record<PhraseRole, number> = {
  statement: 0.85,
  response: 0.65,
  rest: 0.2,
  cadence: 1,
};

/** Deterministic four-bar phrase plan with seeded rests. */
export function phrasePlan(bars: number, seed = 1): PhraseBar[] {
  const rng = createRng(seed >>> 0);
  const plan: PhraseBar[] = [];
  for (let bar = 0; bar < Math.max(0, Math.round(bars)); bar += 1) {
    const slot = bar % 4;
    let role: PhraseRole;
    if (slot === 0) role = 'statement';
    else if (slot === 1) role = 'response';
    else if (slot === 3) role = 'cadence';
    else role = 'statement';
    // A seeded rest lands on the weak slot, never on a cadence.
    if (slot === 1 && rng() < 0.22) role = 'rest';
    plan.push({ bar, role, weight: WEIGHT[role] });
  }
  return plan;
}

/** Average melodic weight (0–1) for a plan. */
export function phraseDensity(plan: PhraseBar[]): number {
  if (plan.length === 0) return 0;
  return plan.reduce((sum, entry) => sum + entry.weight, 0) / plan.length;
}

/** Fraction of bars the plan marks for melody (statement/response/cadence). */
export function phraseCoverage(plan: PhraseBar[]): number {
  if (plan.length === 0) return 0;
  const sung = plan.filter((entry) => entry.role !== 'rest').length;
  return sung / plan.length;
}

/* ------------------------------------------------------------------ *
 * v3.8 — motif memory and development
 * ------------------------------------------------------------------ */

/** A short melodic cell: scale degrees plus one rhythmic length per note. */
export interface Motif {
  /** Scale degrees, 0 = tonic. */
  degrees: number[];
  /** Length of each note, in 16th steps (parallel to `degrees`). */
  rhythms: number[];
}

export type MotifTransform =
  | 'repeat'
  | 'sequence'
  | 'invert'
  | 'rhythmic_var'
  | 'octave_lift';

export interface MotifOptions {
  /** Degrees to start from; omitted = a seeded contour. */
  degrees?: number[];
  /** Number of notes (default 4–6, seeded). */
  length?: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

/** A deterministic 2-bar seed motif (4–6 notes) that a whole song can develop. */
export function createMotif(seed = 1, options: MotifOptions = {}): Motif {
  const rng = createRng(seed >>> 0);
  const length = Math.max(2, Math.min(8, Math.round(options.length ?? 4 + Math.floor(rng() * 3))));
  const degrees = options.degrees && options.degrees.length > 0
    ? options.degrees.map((value) => Math.round(value))
    : (() => {
        const contour: number[] = [0];
        let current = 0;
        for (let index = 1; index < length; index += 1) {
          const step = [-2, -1, 0, 1, 2][Math.floor(rng() * 5)] ?? 0;
          current = clamp(current + step, -2, 7);
          contour.push(current);
        }
        return contour;
      })();
  const rhythms = degrees.map(() => [1, 1, 2, 1, 3][Math.floor(rng() * 5)] ?? 1);
  return { degrees, rhythms };
}

/**
 * Transform a motif deterministically. `sequence` moves a step up, `invert`
 * mirrors around the first note, `rhythmic_var` doubles or halves the gate
 * lengths and `octave_lift` adds seven degrees for a chorus lift.
 */
export function developMotif(
  motif: Motif,
  transform: MotifTransform,
  amount = 1,
): Motif {
  const shift = Math.round(amount);
  switch (transform) {
    case 'repeat':
      return { degrees: [...motif.degrees], rhythms: [...motif.rhythms] };
    case 'sequence':
      return {
        degrees: motif.degrees.map((degree) => degree + (shift || 1)),
        rhythms: [...motif.rhythms],
      };
    case 'invert': {
      const anchor = motif.degrees[0] ?? 0;
      return {
        degrees: motif.degrees.map((degree) => anchor - (degree - anchor)),
        rhythms: [...motif.rhythms],
      };
    }
    case 'rhythmic_var':
      return {
        degrees: [...motif.degrees],
        rhythms: motif.rhythms.map((length) =>
          Math.max(1, Math.min(6, length + (shift || 1))),
        ),
      };
    case 'octave_lift':
      return {
        degrees: motif.degrees.map((degree) => degree + 7 * (shift || 1)),
        rhythms: [...motif.rhythms],
      };
    default:
      return { degrees: [...motif.degrees], rhythms: [...motif.rhythms] };
  }
}

/** Echo the call in contrary motion, sequence it, then settle back on its anchor with varied cadences. */
export function phraseMotif(call: Motif, bar: number): Motif {
  const phrase = Math.floor(bar / 4);
  const theme = phrase % 2 ? developMotif(call, 'sequence') : call;
  switch (bar % 4) {
    case 1: return developMotif(developMotif(theme, 'invert'), 'rhythmic_var');
    case 2: return developMotif(theme, 'sequence', 2);
    case 3: {
      const anchor = call.degrees[0] ?? 0;
      switch (phrase % 3) {
        case 1:
          // Half-cadence lift to the fifth so mid-song phrases stay open.
          return { degrees: [anchor + 4, anchor + 3, anchor + 2, anchor + 4], rhythms: [2, 1, 2, 3] };
        case 2:
          // Ascending leading-tone resolution home.
          return { degrees: [anchor - 1, anchor + 1, anchor + 2, anchor], rhythms: [1, 1, 2, 4] };
        default:
          return { degrees: [anchor + 2, anchor + 1, anchor, anchor], rhythms: [1, 2, 3, 3] };
      }
    }
    default: return theme;
  }
}

/** The development plan for a form: statement, answer, lift, homecoming. */
export function motifPlan(sectionCount: number, seed = 1): MotifTransform[] {
  const rng = createRng(seed >>> 0);
  const base: MotifTransform[] = ['repeat', 'sequence', 'octave_lift', 'rhythmic_var', 'invert'];
  return Array.from({ length: Math.max(0, Math.round(sectionCount)) }, (_, index) => {
    if (index === 0) return 'repeat';
    if (index === sectionCount - 1) return 'repeat';
    return base[1 + Math.floor(rng() * (base.length - 1))] ?? 'sequence';
  });
}
