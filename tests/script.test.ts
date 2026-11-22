/**
 * PulseDeck v2.3 — SongScript checks.
 *
 * P1 turns "make me a song like this" into a validated script and a compiled,
 * through-composed project. These tests pin the contract: deterministic
 * compilation, chord-derived parts, real casts, honest validation and notes
 * that stay inside the catalog.
 */

import {
  EXAMPLE_SCRIPT,
  SONG_SCRIPT_SCHEMA,
  ScriptError,
  compileSongScript,
  validateSongScript,
} from '../src/music/script';
import { projectSongTicks, sectionStats } from '../src/music/composer';
import { getInstrument } from '../src/audio/instrumentCatalog';
import { diatonicChord, theoryForLegacyScale } from '../src/music/theory';
import { equal, ok, run, test, throws } from './harness';
import type { UniversalProject } from '../src/types/universal';

function stable(project: UniversalProject): string {
  return JSON.stringify({
    ...project,
    metadata: { ...project.metadata, createdAt: 0, updatedAt: 0 },
  });
}

function pitchClass(value: number): number {
  return ((value % 12) + 12) % 12;
}

test('[V2.3] a SongScript compiles deterministically into a complete song', () => {
  const first = compileSongScript(EXAMPLE_SCRIPT);
  const second = compileSongScript(EXAMPLE_SCRIPT);

  equal(stable(first.project), stable(second.project), 'same script + seed = same project');
  equal(first.seed, second.seed, 'the seed is reported');
  equal(first.summary.bars, 32, 'the form length is honoured');
  equal(first.summary.sections.length, 4, 'all four sections exist');
  equal(first.warnings.length, 0, `the example needs no warnings (${JSON.stringify(first.warnings)})`);
  ok(first.summary.notes > 200, `the song has real content (${first.summary.notes} notes)`);
  ok(first.summary.notesPerBar > 4, `density is musical (${first.summary.notesPerBar}/bar)`);

  const songTicks = projectSongTicks(first.project);
  const performed = first.project.tracks.filter(
    (channel) => !channel.legacyTrackId && channel.notes.length > 0,
  );
  equal(performed.length, 5, 'all five scripted parts perform');
  for (const channel of performed) {
    equal(channel.loopTicks, songTicks, `${channel.name} is through-composed`);
    const last = Math.max(...channel.notes.map((note) => note.tick));
    ok(last > songTicks * 0.5, `${channel.name} plays into the second half`);
  }
});

test('[V2.3] harmony drives the bass and comping parts', () => {
  const result = compileSongScript(EXAMPLE_SCRIPT);
  const theory = theoryForLegacyScale('F_minor');
  const bass = result.project.tracks.find(
    (channel) => !channel.legacyTrackId && channel.role === 'bass',
  );
  ok(Boolean(bass), 'the script has a bass part');
  if (!bass) return;

  // Four chords, one per bar: 0, 5, 3, 4 in F minor. The bass is down an octave.
  const barTicks = 3840;
  for (let bar = 0; bar < 8; bar += 1) {
    const firstOfBar = bass.notes.find(
      (note) => note.tick >= bar * barTicks && note.tick < (bar + 1) * barTicks,
    );
    ok(Boolean(firstOfBar), `bass plays bar ${bar + 1}`);
    if (!firstOfBar) continue;
    const degree = [0, 5, 3, 4][bar % 4]!;
    const expectedRoot = diatonicChord(theory.rootMidi, theory.scale, degree).root;
    equal(
      pitchClass(firstOfBar.pitch[0]!),
      pitchClass(expectedRoot),
      `bar ${bar + 1} bass follows the progression`,
    );
  }

  const keys = result.project.tracks.find(
    (channel) => !channel.legacyTrackId && channel.role === 'keys',
  );
  ok(Boolean(keys), 'the script has a comping part');
  if (keys) {
    const tonic = pitchClass(theory.rootMidi);
    const scale = new Set([0, 2, 3, 5, 7, 8, 10]);
    for (const note of keys.notes) {
      const degree = (pitchClass(note.pitch[0]!) - tonic + 12) % 12;
      ok(scale.has(degree), `comping note ${note.pitch[0]} is diatonic to F minor`);
    }
  }
});

test('[V2.3] section casts are real and energy changes density', () => {
  const result = compileSongScript(EXAMPLE_SCRIPT);
  const stats = sectionStats(result.project);
  const verse = stats.find((section) => section.name === 'VERSE');
  const chorus = stats.find((section) => section.name === 'CHORUS');
  const solo = stats.find((section) => section.name === 'SOLO');
  ok(Boolean(verse && chorus && solo), 'the named sections exist');
  if (!verse || !chorus || !solo) return;

  ok(verse.parts.length < chorus.parts.length, 'the chorus adds parts');
  ok(!verse.parts.some((part) => part.includes('LEAD')), 'the lead waits for the chorus');
  ok(chorus.parts.some((part) => part.includes('LEAD')), 'the lead enters at the chorus');
  ok(!solo.parts.some((part) => part.includes('BASS')), 'the solo drops the bass');
  ok(chorus.notesPerBar > verse.notesPerBar, 'the chorus is denser than the verse');

  // A part must not have notes in a section whose cast excludes it.
  const lead = result.project.tracks.find(
    (channel) => !channel.legacyTrackId && channel.role === 'melody',
  );
  ok(Boolean(lead), 'the lead channel exists');
  if (lead) {
    const verseTicks = verse.bars * 3840;
    ok(
      !lead.notes.some((note) => note.tick < verseTicks),
      'the lead has no hidden notes during the verse',
    );
  }
});

test('[V2.3] validation rejects structural mistakes and reports substitutions', () => {
  throws(() => validateSongScript({}), 'a script without parts/form is rejected');
  throws(
    () => validateSongScript({ form: [{ name: 'A', bars: 4 }], parts: [] }),
    'an empty parts array is rejected',
  );
  throws(
    () =>
      validateSongScript({
        form: [{ name: 'A', bars: 4 }],
        parts: [{ id: 'x', role: 'keys', instrumentId: 'not_an_instrument' }],
      }),
    'an unknown instrument is rejected',
  );
  throws(
    () =>
      validateSongScript({
        form: [{ name: 'A', bars: 4 }],
        parts: [
          { id: 'x', role: 'keys', instrumentId: 'rhodes' },
          { id: 'x', role: 'keys', instrumentId: 'rhodes' },
        ],
      }),
    'duplicate part ids are rejected',
  );

  const loose = validateSongScript({
    title: 'loose',
    bpm: 400,
    key: 'H',
    style: 'polka',
    form: [{ name: 'A', bars: 4 }],
    parts: [
      {
        id: 'keys',
        role: 'keys',
        instrumentId: 'rhodes',
        pattern: 'nonsense',
        density: 9,
      },
    ],
  });
  equal(loose.script.bpm, 200, 'tempo is clamped');
  equal(loose.script.key, 'F_minor', 'an impossible key falls back');
  ok(loose.warnings.some((warning) => warning.field === 'key'), 'the key fallback is reported');
  ok(loose.warnings.some((warning) => warning.field === 'style'), 'the style fallback is reported');
  ok(
    loose.warnings.some((warning) => warning.field === 'parts.0.pattern'),
    'the pattern fallback is reported',
  );
  equal(loose.script.parts[0]?.density, 1, 'density is clamped');

  ok(SONG_SCRIPT_SCHEMA.patterns.includes('lead'), 'the schema advertises patterns');
  ok(SONG_SCRIPT_SCHEMA.patterns.includes('walking'), 'the schema advertises bass patterns');
});

test('[V2.3] every compiled note stays inside its instrument range', () => {
  const result = compileSongScript(EXAMPLE_SCRIPT);
  for (const channel of result.project.tracks) {
    if (channel.legacyTrackId || channel.notes.length === 0) continue;
    const instrument = getInstrument(channel.instrumentId);
    ok(Boolean(instrument), `${channel.instrumentId} resolves`);
    if (!instrument) continue;
    const [min, max] = instrument.noteRange;
    for (const note of channel.notes) {
      for (const pitch of note.pitch) {
        ok(
          pitch >= min && pitch <= max,
          `${channel.name} pitch ${pitch} inside ${min}–${max}`,
        );
      }
      ok(note.durationTicks > 0, `${channel.name} notes have duration`);
      ok(note.tick >= 0, `${channel.name} ticks are not negative`);
    }
  }
});

test('[V2.3] invalid scripts raise a readable ScriptError', () => {
  try {
    validateSongScript({ form: [{ name: 'A', bars: 4 }], parts: [{ id: 'x' }] });
    ok(false, 'expected a ScriptError');
  } catch (error) {
    ok(error instanceof ScriptError, 'the error type is ScriptError');
    ok(String((error as Error).message).includes('instrumentId'), 'the message names the field');
  }
});

test('[V2.3] chordsPerBar changes harmony inside the bar', () => {
  const result = compileSongScript({
    ...EXAMPLE_SCRIPT,
    title: 'HALF BAR',
    seed: 3,
    harmony: { progression: [0, 5, 3, 4], chordsPerBar: 2 },
    form: [{ name: 'A', bars: 2, parts: ['bass'] }],
    parts: [
      { id: 'bass', role: 'bass', instrumentId: 'pick_bass', pattern: 'root', octave: -1 },
    ],
  });
  const bass = result.project.tracks.find(
    (channel) => !channel.legacyTrackId && channel.role === 'bass',
  );
  ok(Boolean(bass), 'the bass channel exists');
  if (!bass) return;

  // Humanisation shifts ticks by a few milliseconds, so compare halves, not
  // exact ticks.
  const firstHalf = bass.notes.find((note) => note.tick < 1920);
  const secondHalf = bass.notes.find((note) => note.tick >= 1920 && note.tick < 3840);
  ok(Boolean(firstHalf && secondHalf), 'two chord roots land inside one bar');
  if (!firstHalf || !secondHalf) return;
  ok(
    pitchClass(firstHalf.pitch[0]!) !== pitchClass(secondHalf.pitch[0]!),
    'the chord really changes at the half-bar',
  );
});

void run();
