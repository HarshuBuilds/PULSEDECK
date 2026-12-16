/**
 * Regressions for the 2026-12-10 audit (`docs/AUDIT_AND_FIX_PLAN.md`).
 *
 * These are the pure, deterministic paths behind the fixes: key accidentals,
 * chord velocity pairing, authored section energy, and schema-2 share links
 * running through the migration/clamping path.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveSongFile } from '../server/songFiles';
import { auditTool, improveTool } from '../server/tools';
import { getInstrument } from '../src/audio/instrumentCatalog';
import { analyzeProject, buildRecommendations } from '../src/music/analysis/analyze';
import { composeSong } from '../src/music/composer';
import {
  addChordAt,
  pasteSelection,
  removePitch,
  toggleNoteAt,
} from '../src/music/noteEditing';
import { refineComposedProject } from '../src/music/patternSearch';
import { parseKey } from '../src/music/promptComposer';
import { GENRE_TEMPLATES } from '../src/music/recipes';
import { autoRepairProject } from '../src/music/repair';
import { compileSongScript } from '../src/music/script';
import { migrateProject } from '../src/state/migrations';
import { TICKS_PER_QUARTER, ticksPerBar, type NoteEvent, type UniversalProject } from '../src/types/universal';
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

test('[AUDIT] fillSilentBars respects section activeTrackIds casts', () => {
  const base = composeSong({ style: 'jazz', bars: 8, seed: 11, evolve: false }).project;
  const barTicks = ticksPerBar(base.musical.timeSignature);
  const bass = base.tracks.find((track) => !track.legacyTrackId && track.role === 'bass')!;
  const keys = base.tracks.find((track) => !track.legacyTrackId && track.role === 'keys')!;
  const lead = base.tracks.find((track) => !track.legacyTrackId && track.role === 'melody')!;

  const makeBars = (bars: number[], pitch: number, prefix: string): NoteEvent[] =>
    bars.map((bar, index) => ({
      id: `${prefix}-${index}`,
      tick: bar * barTicks,
      pitch: [pitch],
      velocity: [0.8],
      durationTicks: TICKS_PER_QUARTER,
    }));

  // Intro (0-1): bass + keys. Verse (2-3): bass + keys (bar 3 missing on keys).
  // Chorus (4-5): bass + keys + lead. Outro (6-7): keys only.
  const project: UniversalProject = {
    ...base,
    sections: [
      { id: 's0', name: 'INTRO', bars: 2, activeTrackIds: [bass.id, keys.id], filterTargetHz: 8000, driveTarget: 0.2, energy: 0.3 },
      { id: 's1', name: 'VERSE', bars: 2, activeTrackIds: [bass.id, keys.id], filterTargetHz: 10000, driveTarget: 0.3, energy: 0.5 },
      { id: 's2', name: 'CHORUS', bars: 2, activeTrackIds: [bass.id, keys.id, lead.id], filterTargetHz: 14000, driveTarget: 0.5, energy: 0.85 },
      { id: 's3', name: 'OUTRO', bars: 2, activeTrackIds: [keys.id], filterTargetHz: 7000, driveTarget: 0.2, energy: 0.25 },
    ],
    tracks: [
      { ...bass, notes: makeBars([0, 1, 2, 3, 4, 5], 45, 'b'), loopTicks: 8 * barTicks },
      { ...keys, notes: makeBars([0, 1, 2, 4, 5, 6, 7], 60, 'k'), loopTicks: 8 * barTicks },
      { ...lead, notes: makeBars([4, 5], 72, 'l'), loopTicks: 8 * barTicks },
    ],
  };

  const repaired = autoRepairProject(project, 'jazz_quartet', 11, { refine: false });
  const barsOf = (id: string): number[] =>
    repaired.project.tracks
      .find((track) => track.id === id)!
      .notes.map((note) => Math.floor(note.tick / barTicks));

  ok(barsOf(keys.id).includes(3), 'missing bar inside active cast is filled');
  ok(
    barsOf(lead.id).every((bar) => bar === 4 || bar === 5),
    'resting lead is never injected into intro, verse, or outro',
  );
  ok(
    barsOf(bass.id).every((bar) => bar < 6),
    'resting bass is never injected into outro',
  );
  equal(repaired.audit.silentBars, 0, 'post-intro bars stay non-silent');
});

test('[AUDIT] analyzeProject clash accounts for section casts, stereo pan, and register', () => {
  const base = composeSong({ style: 'jazz', bars: 8, seed: 2, evolve: false }).project;
  const barTicks = ticksPerBar(base.musical.timeSignature);
  const keys = base.tracks.find((track) => !track.legacyTrackId && track.role === 'keys')!;
  const hits: NoteEvent[] = Array.from({ length: 32 }, (_, index) => ({
    id: `hit-${index}`,
    tick: index * TICKS_PER_QUARTER,
    pitch: [60, 64, 67],
    velocity: [0.85, 0.85, 0.85],
    durationTicks: TICKS_PER_QUARTER / 2,
  }));

  const sameSection: UniversalProject = {
    ...base,
    sections: [
      { id: 's0', name: 'A', bars: 4, activeTrackIds: ['k1', 'k2'], filterTargetHz: 9000, driveTarget: 0.3, energy: 0.4 },
      { id: 's1', name: 'B', bars: 4, activeTrackIds: ['k1', 'k2'], filterTargetHz: 12000, driveTarget: 0.5, energy: 0.8 },
    ],
    tracks: [
      { ...keys, id: 'k1', pan: 0, notes: hits, loopTicks: 8 * barTicks },
      { ...keys, id: 'k2', pan: 0, notes: hits, loopTicks: 8 * barTicks },
    ],
  };
  const colliding = analyzeProject(sameSection).clash;
  ok(colliding > 0.45, `unison same-pan same-section tracks clash (${colliding})`);

  const separateSections = analyzeProject({
    ...sameSection,
    sections: [
      { ...sameSection.sections[0]!, activeTrackIds: ['k1'] },
      { ...sameSection.sections[1]!, activeTrackIds: ['k2'] },
    ],
  }).clash;
  equal(separateSections, 0, 'tracks in disjoint sections have zero clash');

  const panned = analyzeProject({
    ...sameSection,
    tracks: [
      { ...sameSection.tracks[0]!, pan: -0.8 },
      { ...sameSection.tracks[1]!, pan: 0.8 },
    ],
  }).clash;
  ok(panned < colliding, `stereo pan spread reduces clash (${panned} < ${colliding})`);

  const octaveSeparated = analyzeProject({
    ...sameSection,
    tracks: [
      sameSection.tracks[0]!,
      {
        ...sameSection.tracks[1]!,
        notes: hits.map((note) => ({ ...note, pitch: note.pitch.map((p) => p + 12) })),
      },
    ],
  }).clash;
  ok(octaveSeparated < colliding && octaveSeparated <= 0.45, `1-octave separation clears clash (${octaveSeparated})`);

  for (const template of GENRE_TEMPLATES) {
    const compiled = compileSongScript(template.script).project;
    const audit = analyzeProject(compiled);
    ok(audit.clash <= 0.45, `template ${template.id} passes clash gate (${audit.clash})`);
  }
});

test('[AUDIT] buildRecommendations skips drums, percussion, and near-ceiling channels', () => {
  const base = composeSong({ style: 'jazz', bars: 4, seed: 5, evolve: false }).project;
  const barTicks = ticksPerBar(base.musical.timeSignature);
  const drums = base.tracks.find((track) => !track.legacyTrackId && track.role === 'drums')!;
  const keys = base.tracks.find((track) => !track.legacyTrackId && track.role === 'keys')!;
  const lead = base.tracks.find((track) => !track.legacyTrackId && track.role === 'melody')!;

  const project: UniversalProject = {
    ...base,
    tracks: [
      {
        ...drums,
        id: 'drums-1',
        notes: [{ id: 'd1', tick: 0, pitch: [36], velocity: [0.9], durationTicks: 240 }],
      },
      {
        ...drums,
        id: 'perc-1',
        name: 'WORLD PERC',
        instrumentId: 'world_percussion',
        category: 'world',
        role: 'percussion',
        notes: [{ id: 'p1', tick: 0, pitch: [60], velocity: [0.9], durationTicks: 240 }],
      },
      {
        ...lead,
        id: 'violin-high',
        name: 'HIGH VIOLIN',
        instrumentId: 'violin', // noteRange [55, 103]
        notes: [{ id: 'v1', tick: 0, pitch: [96], velocity: [0.9], durationTicks: barTicks }],
      },
      {
        ...keys,
        id: 'rhodes-mid',
        name: 'RHODES',
        instrumentId: 'rhodes', // noteRange [28, 103]
        notes: [{ id: 'r1', tick: 0, pitch: [60], velocity: [0.9], durationTicks: barTicks }],
      },
    ],
  };

  const fakeAudit = { ...analyzeProject(project), clash: 0.7 };
  const shifts = buildRecommendations(fakeAudit, project)
    .filter((rec) => rec.action === 'shift_octave')
    .map((rec) => rec.trackId);

  ok(!shifts.includes('drums-1'), 'drums are never recommended for shift_octave');
  ok(!shifts.includes('perc-1'), 'percussion is never recommended for shift_octave');
  ok(!shifts.includes('violin-high'), 'channels with <12 semitones headroom are skipped');
  ok(shifts.includes('rhodes-mid'), 'midrange channel with >=12 semitones headroom keeps shift_octave');
});

test('[AUDIT] auditTool({ audio: true }) does not leave stray WAV files in renders/', async () => {
  const prevHome = process.env.PULSEDECK_HOME;
  const home = mkdtempSync(join(tmpdir(), 'pulsedeck-audit-test-'));
  const songsDir = join(home, 'songs');
  const rendersDir = join(home, 'renders');
  mkdirSync(songsDir, { recursive: true });
  mkdirSync(rendersDir, { recursive: true });
  process.env.PULSEDECK_HOME = home;

  try {
    const project = composeSong({ style: 'lofi', bars: 4, seed: 9, title: 'AUDIT AUDIO TEST' }).project;
    const songFile = join(songsDir, 'audit-audio-test.json');
    await saveSongFile(project, { path: songFile, seed: 9, persona: project.metadata.persona });

    const result = await auditTool({ song: songFile, audio: true });
    equal(result.ok, true, 'auditTool succeeds');
    const audio = result.audio as Record<string, unknown>;
    ok(typeof audio?.peak === 'number' && audio.peak > 0, 'audio.peak is measured');
    ok(typeof audio?.rms === 'number' && audio.rms > 0, 'audio.rms is measured');
    equal(typeof audio?.clipping, 'boolean', 'audio.clipping is reported');
    equal(typeof audio?.headroomDb, 'number', 'audio.headroomDb is reported');
    ok(Boolean((result.render as Record<string, unknown>)?.analysis), 'render analysis is preserved');
    equal(readdirSync(rendersDir).length, 0, 'no stray WAV file is left in renders/');
    ok(!existsSync(join(rendersDir, 'audit-audio-test.wav')), 'title-slug WAV was not written to renders/');
  } finally {
    if (prevHome === undefined) delete process.env.PULSEDECK_HOME;
    else process.env.PULSEDECK_HOME = prevHome;
    rmSync(home, { recursive: true, force: true });
  }
});

test('[AUDIT] improveTool keeps the original song when repair regresses a passing song', async () => {
  const prevHome = process.env.PULSEDECK_HOME;
  const home = mkdtempSync(join(tmpdir(), 'pulsedeck-improve-guard-'));
  const songsDir = join(home, 'songs');
  mkdirSync(songsDir, { recursive: true });
  process.env.PULSEDECK_HOME = home;

  try {
    // This compiled BRASS WALL fixture passes every gate (clash 0.338), while
    // the improve phrase pass pushes clash to 0.583. The tool must keep the song.
    // It is built from tests/fixtures/improve-regression-script.json.
    const fixture = readFileSync(join(process.cwd(), 'tests', 'fixtures', 'improve-regression-song.json'), 'utf8');
    const songFile = join(songsDir, 'improve-regression-song.json');
    writeFileSync(songFile, fixture);

    const result = await improveTool({ song: songFile, style: 'romantic_orchestra' });
    equal(result.ok, true, 'improveTool succeeds');
    equal(result.pass, true, 'the saved song still passes');
    equal(result.keptOriginal, true, 'the regressed repair is rejected');
    const after = result.after as { audit: { clash: number } };
    const rejected = result.rejected as { audit: { clash: number } };
    ok(after.audit.clash <= 0.45, `saved clash stays under the gate (${after.audit.clash})`);
    ok(rejected.audit.clash > 0.45, `the rejected repair really regressed (${rejected.audit.clash})`);
    const reloaded = JSON.parse(readFileSync(songFile, 'utf8')) as { project: UniversalProject };
    equal(analyzeProject(reloaded.project).clash, after.audit.clash, 'the saved file is the un-regressed song');
  } finally {
    if (prevHome === undefined) delete process.env.PULSEDECK_HOME;
    else process.env.PULSEDECK_HOME = prevHome;
    rmSync(home, { recursive: true, force: true });
  }
});

void run();
