/**
 * Unit tests for arrangement section readability sizing and Key/Scale picker filtering.
 */

import {
  computeSectionCardMinWidth,
  computeTimelineMinTotalWidth,
  filterScaleOptions,
  MAX_SECTION_BASIS_PX,
  MIN_SECTION_CARD_PX,
} from '../src/components/arrangementLayout';
import { KEY_MODES, SCALES } from '../src/music/scales';
import { equal, ok, run, test } from './harness';

test('computeSectionCardMinWidth guarantees readable floor and proportional growth', () => {
  equal(
    computeSectionCardMinWidth(1),
    MIN_SECTION_CARD_PX,
    '1-bar section stays at minimum readable floor',
  );
  equal(
    computeSectionCardMinWidth(4),
    MIN_SECTION_CARD_PX,
    '4-bar section stays at minimum readable floor',
  );
  ok(
    computeSectionCardMinWidth(8) > computeSectionCardMinWidth(4),
    '8-bar section is wider than 4-bar section',
  );
  equal(
    computeSectionCardMinWidth(64),
    MAX_SECTION_BASIS_PX,
    '64-bar section caps basis cleanly',
  );
});

test('computeTimelineMinTotalWidth grows linearly so adding sections never crushes cards', () => {
  const fourSections = computeTimelineMinTotalWidth([4, 8, 4, 4]);
  const tenSections = computeTimelineMinTotalWidth([4, 8, 4, 4, 4, 4, 4, 4, 4, 4]);
  ok(fourSections >= 700, `4 default sections hold full readable width (${fourSections}px)`);
  ok(
    tenSections > fourSections + 6 * MIN_SECTION_CARD_PX,
    `10 sections preserve every card minimum width (${tenSections}px)`,
  );
});

test('filterScaleOptions scopes to 8 modes per root and searches across all 96 scales', () => {
  const all = Object.values(SCALES);
  const dScales = filterScaleOptions(all, 'D', '');
  equal(dScales.length, KEY_MODES.length, 'single root filter shows only that root modes');
  ok(
    dScales.every((s) => s.id.startsWith('D_')),
    'every filtered entry belongs to root D',
  );

  const allShown = filterScaleOptions(all, 'ALL', '');
  equal(allShown.length, all.length, 'ALL root filter returns all 96 scales');

  const queryMatches = filterScaleOptions(all, 'C', 'f# phrygian');
  equal(queryMatches.length, 1, 'text search spans all roots even when a single root is selected');
  equal(queryMatches[0]?.id, 'F#_phrygian', 'exact match found');

  const ragaMatches = filterScaleOptions(all, 'C', 'raga');
  equal(ragaMatches.length, 12, 'character search finds all 12 Bhairav scales');
});

void run();
