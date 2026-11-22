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
