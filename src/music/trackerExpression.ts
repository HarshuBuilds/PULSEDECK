/**
 * PulseDeck v3.10 — tracker expression engine (phase 3).
 *
 * Pure, deterministic expansion of the modern tracker columns:
 *
 *   microOffset  a nudge inside the 16th, −0.5…+0.5 of a step
 *   probability  a seeded yes/no, so a roll always lands the same way
 *   ratchet      2x/3x/4x retriggers with a flat/up/down velocity slope
 *   groove       the project's groove template, as a timing/velocity map
 *   humanize     bounded seeded drift on top of all of it
 *
 * The live rack and the offline exporter both call `expandTrackerEvent`, so a
 * roll in the browser is the same roll in the WAV.
 */

import { isGrooveTemplateId, grooveOffsetSteps, grooveVelocityScale } from './groove';
import { deterministicRoll, humanizeDrift, humanizeDriftV2 } from './humanize';
import { partRoll } from './random';
import type { PerformanceModel } from './humanize';
import type { GrooveTemplateId } from '../types/studio';

export { deterministicRoll };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const MAX_RATCHET = 4;
export const MAX_STRUM_MS = 35;

export interface TrackerEventInput {
  /** −0.5…+0.5 of a 16th step. */
  microOffset?: number;
  /** 0…1 trigger chance (default 1). */
  probability?: number;
  /** 1…4 sub-step retriggers (default 1). */
  ratchet?: number;
  /** Velocity slope across the ratchet. */
  ratchetSlope?: 'flat' | 'up' | 'down';
}

export interface TrackerContext {
  /** Song/render seed; playback and export must pass the same value. */
  songSeed: number;
  /** Absolute bar in the song. */
  barIndex: number;
  /** Step inside the bar, 0-based. */
  stepInBar: number;
  /** Channel or lane id — keeps two tracks from rolling identically. */
  trackId: string;
  /** Length of one 16th, in seconds. */
  stepSeconds: number;
  groove?: GrooveTemplateId | null;
  /** 0…1 seeded drift. */
  humanize?: number;
  /** v3.18 — 'v2' swaps in per-part bell-curved drift and rolls; default legacy. */
  performance?: PerformanceModel;
}

export interface TrackerSubTrigger {
  timeOffsetSec: number;
  velocityScale: number;
  /** 0 for the main hit, then 1…3 for ratchet repeats. */
  index: number;
}

export interface ExpandedTrackerEvent {
  /** False when the probability roll failed. */
  fires: boolean;
  /** Total offset of the first hit (groove + micro-timing + humanize). */
  timeOffsetSec: number;
  /** Velocity multiplier applied to every hit. */
  velocityScale: number;
  /** 1…4 evenly spaced hits inside the step window. */
  triggers: TrackerSubTrigger[];
}

/** Velocity multipliers for a ratchet count and slope. */
export function ratchetVelocities(
  count: number,
  slope: 'flat' | 'up' | 'down' = 'flat',
): number[] {
  const hits = clamp(Math.round(count) || 1, 1, MAX_RATCHET);
  return Array.from({ length: hits }, (_, index) => {
    const position = hits === 1 ? 0 : index / (hits - 1);
    if (slope === 'up') return 0.6 + position * 0.4;
    if (slope === 'down') return 1 - position * 0.4;
    return 1;
  });
}

/**
 * Expand one step/note into its concrete hits. `fires: false` means the
 * probability roll dropped it; otherwise `triggers` holds one entry per hit.
 */
export function expandTrackerEvent(
  event: TrackerEventInput,
  context: TrackerContext,
): ExpandedTrackerEvent {
  const stepSeconds = Math.max(0.001, context.stepSeconds);
  const groove: GrooveTemplateId | null = isGrooveTemplateId(context.groove)
    ? context.groove
    : null;
  const humanize = clamp(context.humanize ?? 0, 0, 1);

  const grooveSteps = grooveOffsetSteps(context.stepInBar, groove);
  const micro = clamp(event.microOffset ?? 0, -0.5, 0.5);
  const v2 = context.performance === 'v2';
  const feel = v2
    ? humanizeDriftV2(
        context.songSeed,
        context.barIndex,
        context.stepInBar,
        context.trackId,
        humanize,
      )
    : humanizeDrift(
        context.songSeed,
        context.barIndex,
        context.stepInBar,
        context.trackId,
        humanize,
      );
  const timeDrift = feel.timeSteps;
  const velocityDrift = feel.velocityScale;

  const timeOffsetSec = (grooveSteps + micro + timeDrift) * stepSeconds;
  const velocityScale = clamp(
    grooveVelocityScale(context.stepInBar, groove) * (1 + velocityDrift),
    0.05,
    1.25,
  );

  const chance = clamp(event.probability ?? 1, 0, 1);
  const roll = v2
    ? partRoll(context.songSeed, context.trackId, context.barIndex, context.stepInBar)
    : deterministicRoll(context.songSeed, context.barIndex, context.stepInBar, context.trackId);
  const fires = chance >= 1 || (chance > 0 && roll < chance);

  const count = clamp(Math.round(event.ratchet ?? 1) || 1, 1, MAX_RATCHET);
  const levels = ratchetVelocities(count, event.ratchetSlope ?? 'flat');
  const stepWindow = stepSeconds;
  const triggers: TrackerSubTrigger[] = fires
    ? levels.map((level, index) => ({
        timeOffsetSec: timeOffsetSec + (index / count) * stepWindow,
        velocityScale: velocityScale * level,
        index,
      }))
    : [];

  return { fires, timeOffsetSec, velocityScale, triggers };
}

/** Chord strum in seconds, clamped to the 0–35 ms column range. */
export function strumSecOf(strumMs: number | undefined): number {
  return clamp(strumMs ?? 0, 0, MAX_STRUM_MS) / 1000;
}
