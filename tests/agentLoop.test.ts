/**
 * v3.7 — closed-loop agent checks.
 *
 * Proves that an audit is actionable, that auto-repair really fixes a broken
 * song, that the surgical note edits behave, and that an agent can hand the
 * studio a whole validated document.
 */

import { applyActions, createSession } from '../src/agent/session';
import { ActionError, normalizeAction } from '../src/agent/actions';
import { composeSong } from '../src/music/composer';
import {
  analyzeProject,
  auditFailures,
  buildRecommendations,
} from '../src/music/analysis/analyze';
import { autoRepairProject } from '../src/music/repair';
import {
  editNotesAt,
  humanizeNotesInRange,
  shiftNotesInRange,
  transposeNotesInRange,
} from '../src/music/noteEditing';
import { TICKS_PER_STEP, ticksPerBar, type NoteEvent, type UniversalProject } from '../src/types/universal';
import { equal, ok, run, test, throws } from './harness';

const barOf = (tick: number, barTicks: number): number => Math.floor(tick / barTicks);

function silentBarProject(): { project: UniversalProject; bar: number } {
  const composed = composeSong({ style: 'phonk', bars: 12, seed: 5150 }).project;
  const barTicks = ticksPerBar(composed.musical.timeSignature);
  const introBars = composed.sections[0]?.bars ?? 0;
  const totalBars = composed.sections.reduce((sum, section) => sum + section.bars, 0);
  // A bar after the intro that currently sounds.
  const counts = new Map<number, number>();
  for (const channel of composed.tracks) {
    if (channel.legacyTrackId) continue;
    for (const note of channel.notes) counts.set(barOf(note.tick, barTicks), (counts.get(barOf(note.tick, barTicks)) ?? 0) + 1);
  }
  const target = [...counts.keys()].find((bar) => bar >= introBars && bar < totalBars && (counts.get(bar) ?? 0) > 2) ?? introBars + 1;
  const project: UniversalProject = {
    ...composed,
    tracks: composed.tracks.map((channel) => ({
      ...channel,
      notes: channel.notes.filter((note) => barOf(note.tick, barTicks) !== target),
    })),
  };
  return { project, bar: target };
}

test('[V3.7] an audit reports measurements, gates and actionable recommendations', () => {
  const { project } = silentBarProject();
  const audit = analyzeProject(project);
  ok(audit.bars > 0, 'the audit measures the form');
  ok(audit.silentBars > 0, `the stripped bar is detected (${audit.silentBars})`);
  ok(typeof audit.clash === 'number' && audit.clash >= 0 && audit.clash <= 1, 'clash is a 0–1 measurement');
  ok(Array.isArray(auditFailures(audit)), 'gate failures are listed');

  const recommendations = buildRecommendations(audit, project);
  ok(
    recommendations.some((entry) => entry.action === 'fill_silent_bars'),
    'silent bars produce a fill recommendation',
  );
  ok(
    recommendations.every((entry) => entry.reason.length > 0),
    'every recommendation explains itself',
  );
});

test('[V3.7] auto-repair fills silent bars, folds ranges and widens energy', () => {
  const { project } = silentBarProject();
  const fixed = autoRepairProject(project, 'phonk_rig', 5150);
  ok(fixed.repairs.length > 0, 'the repair reports what it did');
  equal(fixed.audit.silentBars, 0, 'silent post-intro bars are filled');

  // Out-of-range note: repair folds it back inside the instrument range.
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const target = project.tracks.find(
    (channel) =>
      !channel.legacyTrackId &&
      channel.notes.length > 0 &&
      channel.role !== 'drums' &&
      channel.role !== 'percussion',
  );
  ok(Boolean(target), 'a sounding channel exists');
  const broken: UniversalProject = {
    ...project,
    tracks: project.tracks.map((channel) =>
      channel.id === target!.id
        ? {
            ...channel,
            notes: [
              ...channel.notes,
              {
                id: 'out-of-range',
                tick: 0,
                pitch: [121],
                velocity: [0.8],
                durationTicks: TICKS_PER_STEP,
              },
            ],
          }
        : channel,
    ),
  };
  ok(analyzeProject(broken).outOfRange > 0, 'the broken note is out of range');
  const rangeFixed = autoRepairProject(broken, 'phonk_rig', 5150);
  equal(rangeFixed.audit.outOfRange, 0, 'the repair folds the note back into range');
  ok(barTicks > 0, 'the bar grid is real');

  // A flat form gets contrast.
  const flat: UniversalProject = {
    ...project,
    sections: project.sections.map((section) => ({ ...section, energy: 0.6 })),
  };
  const widened = autoRepairProject(flat, 'phonk_rig', 5150, { refine: false });
  ok(widened.audit.energyDelta >= 0.2, `energy contrast widened (${widened.audit.energyDelta})`);
});

test('[V3.7] surgical note edits address a tick window', () => {
  const barTicks = ticksPerBar('4/4');
  const notes: NoteEvent[] = [
    { id: 'a', tick: 0, pitch: [60], velocity: [0.8], durationTicks: TICKS_PER_STEP },
    { id: 'b', tick: barTicks, pitch: [62], velocity: [0.8], durationTicks: TICKS_PER_STEP },
  ];

  const transposed = transposeNotesInRange(notes, 0, barTicks, 12);
  equal(transposed[0]!.pitch, [72], 'only the selected window transposes');
  equal(transposed[1]!.pitch, [62], 'a note outside the window stays put');

  const shifted = shiftNotesInRange(notes, 0, barTicks, TICKS_PER_STEP, barTicks * 2);
  ok(shifted.some((note) => note.tick === TICKS_PER_STEP), 'a shift moves the event on the grid');

  const humanized = humanizeNotesInRange(notes, 0, barTicks * 2, TICKS_PER_STEP * 0.25, 7);
  ok(humanized.every((note) => note.tick >= 0), 'humanize never makes a negative tick');

  const added = editNotesAt(notes, { mode: 'add', barTicks, bar: 1, step: 2, pitch: 64 });
  ok(added.some((note) => note.tick === barTicks + TICKS_PER_STEP * 2), 'add places a note in the bar');
  const removed = editNotesAt(added, { mode: 'remove', barTicks, bar: 1, step: 2, pitch: 64 });
  ok(!removed.some((note) => note.tick === barTicks + TICKS_PER_STEP * 2), 'remove deletes that note');
});

test('[V3.7] load_project is validated and replaces the session document', () => {
  const composed = composeSong({ style: 'jazz', bars: 8, seed: 31 });
  const session = createSession();
  const before = session.universal.id;
  applyActions(session, [{ type: 'load_project', project: composed.project }]);
  equal(session.universal.id, composed.project.id, 'the session holds the new document');
  ok(session.universal.id !== before, 'the previous document was replaced');
  equal(session.project.title, composed.project.title, 'the legacy projection follows');

  throws(
    () => normalizeAction({ type: 'load_project' }),
    'a load without a project is rejected',
  );
  throws(
    () => normalizeAction({ type: 'load_project', project: 'nope' }),
    'a non-object project is rejected',
  );
  ok(normalizeAction({ type: 'load_project', project: composed.project } as never), 'a real document normalizes');
  ok(new ActionError('x') instanceof Error, 'action errors are readable errors');
});

void run();
