/**
 * PulseDeck v2.6 — humanisation (P2).
 *
 * Seeded, bounded timing and velocity drift. The compiler already applies a
 * per-song `humanize` amount; these helpers give each genre a starting value
 * and expose the same deterministic jitter for audits and agents.
 */

import { createRng } from './random';

const HUMANIZE_BY_STYLE: Record<string, number> = {
  jazz: 0.55,
  orchestral: 0.45,
  opera: 0.4,
  ballad: 0.6,
  lofi: 0.55,
  phonk: 0.25,
  rock: 0.35,
  pop: 0.3,
  house: 0.2,
  blues: 0.6,
  world: 0.5,
};

export function humanizeFor(style: string): number {
  return HUMANIZE_BY_STYLE[style] ?? 0.4;
}

/** Deterministic drift in [-amount/2, +amount/2]. */
export function jitter(seed: number, amount: number): number {
  const rng = createRng(seed >>> 0);
  return (rng() - 0.5) * Math.max(0, Math.min(1, amount));
}
