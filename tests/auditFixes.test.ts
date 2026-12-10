/**
 * Regressions for the 2026-12-10 audit (`docs/AUDIT_AND_FIX_PLAN.md`).
 *
 * These are the pure, deterministic paths behind the fixes: key accidentals,
 * chord velocity pairing, authored section energy, and schema-2 share links
 * running through the migration/clamping path.
 */

import { getInstrument } from '../src/audio/instrumentCatalog';
import { analyzeProject } from '../src/music/analysis/analyze';
import { composeSong } from '../src/music/composer';
import {
  addChordAt,
  pasteSelection,
  removePitch,
  toggleNoteAt,
} from '../src/music/noteEditing';
import { refineComposedProject } from '../src/music/patternSearch';
import { parseKey } from '../src/music/promptComposer';
import { migrateProject } from '../src/state/migrations';
import type { NoteEvent } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

test('[AUDIT] parseKey keeps sharps and flats', () => {
  equal(parseKey('a track in F# minor'), 'F# minor', 'sharp survives');
  equal(parseKey('Bb major at 120 bpm'), 'Bb major', 'flat survives');
  equal(parseKey('in C major'), 'C major', 'no accidental stays plain');
});

test('[AUDIT] chord edits keep pitch and velocity aligned', () => {
  const chord: NoteEvent = {
    id: 'chord',
    tick: 0,
    pitch: [60, 64, 67],
    velocity: [0.2, 0.5, 0.9],
    durationTicks: 240,
  };

  const removed = removePitch([chord], 'chord', 64);
  equal(removed[0]?.pitch, [60, 67], 'removed pitch is gone');
  equal(removed[0]?.velocity, [0.2, 0.9], 'its own velocity left with it');

  const added = toggleNoteAt([chord], 0, 72, { velocity: 0.4 });
  equal(added[0]?.pitch, [60, 64, 67, 72], 'pitch added at the same tick');
  equal(added[0]?.velocity.length, added[0]?.pitch.length, 'arrays stay the same length');

  const voiced = addChordAt([chord], 480, [55, 59, 62], { velocity: 0.6 });
  const event = voiced.find((note) => note.tick === 480);
  equal(event?.velocity.length, event?.pitch.length, 'new chord pairs every pitch');
});

test('[AUDIT] paste snaps to the selected grid', () => {
  const source: NoteEvent = {
    id: 'a',
    tick: 0,
    pitch: [60],
    velocity: [0.8],
    durationTicks: 240,
  };
  const clipboard = { notes: [{ ...source }], anchorTick: 0, spanTicks: 240 };
  const pasted = pasteSelection([], clipboard, 1300, 3840, 960);
  equal(pasted[0]?.tick, 960, '1300 ticks snaps to the 1/4 grid, not the 16th');
});

test('[AUDIT] analyzeProject reads an authored section energy', () => {
  const project = composeSong({ style: 'lofi', bars: 4, seed: 12 }).project;
  const authored = project.sections.map((section, index) => ({
    ...section,
    energy: index === 0 ? 0.15 : 0.85,
  }));
  const audit = analyzeProject({ ...project, sections: authored });
  equal(audit.energy[0], 0.15, 'first block energy is the authored value');
  equal(audit.energy[1], 0.85, 'second block energy is the authored value');
});

test('[AUDIT] refine keeps composed notes sorted and inside instrument range', () => {
  const project = composeSong({ style: 'jazz', bars: 8, seed: 31 }).project;
  for (const channel of project.tracks) {
    if (channel.legacyTrackId || channel.notes.length === 0) continue;
    const range = getInstrument(channel.instrumentId)?.noteRange;
    for (const note of channel.notes) {
      equal(note.pitch.length, note.velocity.length, `${channel.name} keeps paired arrays`);
      if (!range) continue;
      ok(
        note.pitch.every((pitch) => pitch >= range[0] && pitch <= range[1]),
        `${channel.name} stays inside ${range[0]}–${range[1]}`,
      );
    }
    const ticks = channel.notes.map((note) => note.tick);
    equal(ticks, [...ticks].sort((a, b) => a - b), `${channel.name} notes are sorted by tick`);
  }
});

test('[AUDIT] refine thins a masking part but keeps its floor', () => {
  const base = composeSong({ style: 'jazz', bars: 4, seed: 3, evolve: false }).project;
  const donor = base.tracks.find(
    (channel) =>
      !channel.legacyTrackId &&
      channel.role !== 'melody' &&
      channel.role !== 'drums' &&
      channel.category !== 'drums',
  );
  if (!donor) throw new Error('the jazz fixture has a harmonic part to twin');
  // Two identical parts on every 16th: maximum 6-band overlap on every step.
  const dense = Array.from({ length: 16 }, (_, index) => ({
    id: `dense-${index}`,
    tick: index * 240,
    pitch: [60],
    velocity: [0.8],
    durationTicks: 200,
  }));
  const original = { ...donor, id: 'original', name: 'ORIGINAL', notes: dense };
  const twin = { ...donor, id: 'twin', name: 'TWIN', order: donor.order + 1, notes: dense };
  const refined = refineComposedProject(
    {
      ...base,
      tracks: base.tracks
        .filter((channel) => channel.id !== donor.id)
        .concat([original, twin]),
    },
    'jazz_quartet',
    3,
  );
  const after = refined.tracks.find((channel) => channel.id === 'twin');
  if (!after) throw new Error('the twin survives the pass');
  ok(after.notes.length < twin.notes.length, 'a fully masked part is thinned');
  ok(
    after.notes.length >= Math.ceil(twin.notes.length * 0.7),
    'thinning never drops more than 30% of a part',
  );
});

test('[AUDIT] migration clamps a malformed v2 document', () => {
  // `decodeSharedSong` runs every v2 payload through this path, so a crafted
  // link cannot smuggle an illegal section into the deck.
  const project = composeSong({ style: 'house', bars: 2, seed: 5 }).project;
  const broken = {
    ...project,
    sections: project.sections.map((section) => ({ ...section, bars: 0 })),
  };
  const migrated = migrateProject(broken, { source: 'share-link' }).project;
  ok(
    migrated.sections.every((section) => section.bars >= 1),
    'migration repairs a zero-bar section instead of passing it through',
  );
});

void run();
