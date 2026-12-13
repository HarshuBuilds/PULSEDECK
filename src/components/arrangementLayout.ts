import type { ScaleDefinition } from '../music/scales';
import type { ScaleRoot } from '../types/studio';

/** Minimum readable width (px) for a single arrangement section card on horizontal timelines. */
export const MIN_SECTION_CARD_PX = 176;
/** Maximum baseline width (px) before flex-grow handles extra space on very long sections. */
export const MAX_SECTION_BASIS_PX = 420;
/** Baseline width per bar (px) used to keep longer sections visibly wider than shorter ones. */
export const PX_PER_BAR = 28;
/** Minimum draggable width (px) for each bar column in the automation envelope strip. */
export const MIN_AUTOMATION_BAR_PX = 18;

/**
 * Computes a guaranteed readable minimum width (px) for a section card so adding
 * many sections never compresses titles, bar labels, or controls into unreadable slivers.
 */
export function computeSectionCardMinWidth(bars: number): number {
  const safeBars = Math.max(1, Math.round(bars));
  const proportional = safeBars * PX_PER_BAR;
  return Math.min(MAX_SECTION_BASIS_PX, Math.max(MIN_SECTION_CARD_PX, proportional));
}

/**
 * Computes whether a horizontal section strip needs scrolling for the given container width.
 */
export function computeTimelineMinTotalWidth(barCounts: readonly number[], gapPx = 8): number {
  if (barCounts.length === 0) return 0;
  const cardsWidth = barCounts.reduce((sum, bars) => sum + computeSectionCardMinWidth(bars), 0);
  return cardsWidth + Math.max(0, barCounts.length - 1) * gapPx;
}

/**
 * Filters the 96-entry scale catalog by optional root note and free-text query
 * (matching label, root note, or character description).
 */
export function filterScaleOptions(
  options: readonly ScaleDefinition[],
  rootFilter: ScaleRoot | 'ALL',
  query: string,
): ScaleDefinition[] {
  const trimmed = query.trim().toLowerCase();
  return options.filter((entry) => {
    if (trimmed.length === 0 && rootFilter !== 'ALL') {
      const entryRoot = entry.id.split('_')[0];
      if (entryRoot !== rootFilter) return false;
    }
    if (trimmed.length === 0) return true;
    return (
      entry.label.toLowerCase().includes(trimmed) ||
      entry.rootLabel.toLowerCase().includes(trimmed) ||
      entry.character.toLowerCase().includes(trimmed)
    );
  });
}
