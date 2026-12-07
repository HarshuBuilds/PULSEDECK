/**
 * Transition FX & dynamic bar fill unit tests.
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import {
  classifySection,
  planBarTransition,
  resolveDrumStepWithFill,
} from '../src/audio/voices/transitions';
import { renderSongExport } from '../src/audio/wavExporter';
import { composeSong } from '../src/music/composer';
import { STARTER_PRESETS } from '../src/music/presets';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import type { TrackId } from '../src/types/studio';
import { equal, ok, run, test } from './harness';

test('classifySection and planBarTransition place impacts, risers, downlifts and fills', () => {
  const sections: Array<{ name: string; bars: number; activeTracks: TrackId[] }> = [
    { name: 'INTRO', bars: 2, activeTracks: ['drums'] },
    { name: 'BUILD', bars: 2, activeTracks: ['drums'] },
    { name: 'DROP A', bars: 8, activeTracks: ['drums'] },
    { name: 'BREAK', bars: 4, activeTracks: ['pad'] },
  ];

  equal(classifySection('DROP A'), 'drop', 'drop detected');
  equal(classifySection('BUILD'), 'build', 'build detected');
  equal(classifySection('BREAK'), 'break', 'break detected');

  const buildLast = planBarTransition(sections, 1, 1, 16);
  ok(buildLast.riser, 'riser fires at end of build');
  ok(buildLast.gapFromStep < 16, 'pre-drop gap cuts final beat');

  const dropBar0 = planBarTransition(sections, 2, 0, 16);
  ok(dropBar0.impact && dropBar0.crash > 0, 'impact + crash fire on drop entry');

  const dropBar8 = planBarTransition(sections, 2, 7, 16);
  equal(dropBar8.fillKind, 2, '8th bar triggers snare fill');

  const breakBar0 = planBarTransition(sections, 3, 0, 16);
  ok(breakBar0.downlift, 'downlift fires on break entry');
});

test('resolveDrumStepWithFill adds fill hits and silences pre-drop gap', () => {
  const filled = resolveDrumStepWithFill(undefined, 14, 16, 2, 16);
  ok(filled?.active && filled.velocity >= 0.5 && filled.velocity <= 0.75, 'fill hit falls in clap/snare band');

  const gapped = resolveDrumStepWithFill({ step: 13, active: true, velocity: 0.9 }, 13, 16, 0, 12);
  equal(gapped, undefined, 'step inside pre-drop gap is silenced');
});

test('transitions flag survives schema 1 <-> 2 migration and renders cleanly', async () => {
  (globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
    EngineOfflineAudioContext;

  const base = { ...STARTER_PRESETS[0]!.project, transitions: true };
  const universal = migrateProject(base).project;
  equal(universal.master.transitions, true, 'migrated universal keeps transitions=true');
  const roundTrip = projectToLegacy(universal);
  equal(roundTrip.transitions, true, 'projectToLegacy preserves transitions=true');

  const composed = composeSong({ style: 'phonk', bars: 4, seed: 11, transitions: true });
  equal(composed.project.master.transitions, true, 'composeSong honors transitions option');

  const rendered = await renderSongExport(base, { seed: 11, headless: true, transitions: true });
  ok(rendered.wav.size > 44, 'WAV rendered with transition FX');
});

void run();
