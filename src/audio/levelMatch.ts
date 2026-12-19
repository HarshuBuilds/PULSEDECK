/**
 * PulseDeck — loudness-matched A/B for strip previews and measurements.
 *
 * Pure trim math from two renders' integrated loudness. The trim is applied to
 * the monitor side only (the preview playback path); saved strips and mixes are
 * never mutated by this module.
 */

export const LEVEL_MATCH_MIN_DB = -24;
export const LEVEL_MATCH_MAX_DB = 12;
/** Anything quieter than this is treated as silence for matching. */
export const LEVEL_MATCH_FLOOR_LUFS = -60;
/** Trims below this magnitude count as already matched. */
export const LEVEL_MATCH_DEADBAND_DB = 0.1;

export interface LevelMatchOptions {
  minDb?: number;
  maxDb?: number;
  floorLufs?: number;
}

export type LevelMatchReason = 'silence' | 'below-floor' | 'matched' | 'clamped';

export interface LevelMatchResult {
  /** True when a usable trim was produced from two loud sources. */
  matched: boolean;
  /** Trim to apply to the monitor side (source), clamped −24…+12 dB. */
  trimDb: number;
  /** Unclamped trim before the clamp. */
  rawTrimDb: number;
  /** Loudness of the side being trimmed (source / monitor side). */
  sourceLufs: number | null;
  /** Loudness of the reference side (target). */
  targetLufs: number | null;
  /** True when the clamp changed the trim. */
  clamped: boolean;
  reason: LevelMatchReason;
}

const round = (value: number, places = 2): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Compute a level-matching trim for a source side against a reference side.
 * `trimDb` is added to the source (preview) side:
 *
 *   trimDb = targetLufs − sourceLufs
 *
 * If either side is silent (null / −Infinity) or below the floor, no trim is
 * applied (`matched: false`, `trimDb: 0`).
 */
export function computeLevelMatch(
  sourceLufs: number | null | undefined,
  targetLufs: number | null | undefined,
  options: LevelMatchOptions = {},
): LevelMatchResult {
  const minDb = options.minDb ?? LEVEL_MATCH_MIN_DB;
  const maxDb = options.maxDb ?? LEVEL_MATCH_MAX_DB;
  const floor = options.floorLufs ?? LEVEL_MATCH_FLOOR_LUFS;
  const source = finiteOrNull(sourceLufs);
  const target = finiteOrNull(targetLufs);

  if (source === null || source <= floor || target === null || target <= floor) {
    return {
      matched: false,
      trimDb: 0,
      rawTrimDb: 0,
      sourceLufs: source,
      targetLufs: target,
      clamped: false,
      reason: source === null || target === null ? 'silence' : 'below-floor',
    };
  }

  const rawTrimDb = target - source;
  if (Math.abs(rawTrimDb) < LEVEL_MATCH_DEADBAND_DB) {
    return {
      matched: true,
      trimDb: 0,
      rawTrimDb: round(rawTrimDb),
      sourceLufs: round(source),
      targetLufs: round(target),
      clamped: false,
      reason: 'matched',
    };
  }

  const clampedTrim = Math.min(maxDb, Math.max(minDb, rawTrimDb));
  return {
    matched: true,
    trimDb: round(clampedTrim),
    rawTrimDb: round(rawTrimDb),
    sourceLufs: round(source),
    targetLufs: round(target),
    clamped: clampedTrim !== rawTrimDb,
    reason: clampedTrim !== rawTrimDb ? 'clamped' : 'matched',
  };
}

/** Linear gain for a dB trim. */
export function trimGain(trimDb: number): number {
  return 10 ** (trimDb / 20);
}

/** Human-facing label: `Matched −3.2 dB`, or `Raw (no match)` when skipped. */
export function describeLevelMatch(result: LevelMatchResult): string {
  if (!result.matched) return 'Raw (no match)';
  if (result.trimDb === 0) return 'Matched ±0.0 dB';
  const sign = result.trimDb > 0 ? '+' : '−';
  return `Matched ${sign}${Math.abs(result.trimDb).toFixed(1)} dB`;
}
