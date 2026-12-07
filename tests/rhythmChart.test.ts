/**
 * Play-Along 6-lane rhythm chart & judging unit tests.
 */

import {
  buildRhythmBarChart,
  judgeHitDelta,
  scaleLaneLabels,
  tierForCombo,
} from '../src/game/rhythmChart';
import { STARTER_PRESETS } from '../src/music/presets';
import { equal, ok, run, test } from './harness';

test('scaleLaneLabels derives 6 note labels from any scale', () => {
  const labels = scaleLaneLabels('C_major');
  equal(labels, ['C', 'D', 'E', 'F', 'G', 'A'], 'C major first 6 scale degrees');

  const pent = scaleLaneLabels('C_minor_pentatonic');
  equal(pent.length, 6, 'pentatonic wraps cleanly to 6 lanes');
});

test('judgeHitDelta and tierForCombo score timing windows accurately', () => {
  equal(judgeHitDelta(0.02), 'perfect', '20 ms -> perfect');
  equal(judgeHitDelta(0.1), 'great', '100 ms -> great');
  equal(judgeHitDelta(0.18), 'good', '180 ms -> good');
  equal(judgeHitDelta(0.3), null, '300 ms -> out of window');

  equal(tierForCombo(0), 0, 'tier 0');
  equal(tierForCombo(10), 1, 'tier 1 at 10');
  equal(tierForCombo(25), 2, 'tier 2 at 25');
  equal(tierForCombo(50), 3, 'tier 3 at 50');
  equal(tierForCombo(100), 4, 'tier 4 at 100');
});

test('buildRhythmBarChart produces valid playable notes from starter preset', () => {
  const project = STARTER_PRESETS[0]!.project;
  const chart = buildRhythmBarChart({
    project,
    dynamicChannels: [],
    sectionIndex: 0,
    barInSong: 0,
    barStartSec: 1.0,
    barSteps: 16,
  });
  ok(chart.length > 0, `charted ${chart.length} notes in bar 0`);
  ok(
    chart.every((n) => n.lane >= 0 && n.lane <= 5 && n.timeSec >= 1.0),
    'every note stays inside lanes 0..5 after barStartSec',
  );
});

void run();
