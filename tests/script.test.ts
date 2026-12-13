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
import { composeSong, projectSongTicks, sectionStats } from '../src/music/composer';
import { getInstrument } from '../src/audio/instrumentCatalog';
import { diatonicChord, theoryForLegacyScale } from '../src/music/theory';
import { migrateProject } from '../src/state/migrations';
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

test('[V3.10] validateSongScript normalizes camelCase part IDs in section casts', () => {
  const validated = validateSongScript({
    title: 'CAST CASING',
    form: [
      { name: 'Intro', bars: 4, parts: ['slowStrings', 'MainLead'] },
      { name: 'Full', bars: 4, parts: ['slowStrings', 'MainLead', 'missingPart'] },
    ],
    parts: [
      { id: 'slowStrings', role: 'strings', instrumentId: 'slow_strings', pattern: 'sustain' },
      { id: 'MainLead', role: 'melody', instrumentId: 'violin', pattern: 'lead' },
    ],
  });

  equal(
    validated.script.parts.map((part) => part.id),
    ['slowstrings', 'mainlead'],
    'part ids normalize to lowercase',
  );
  equal(
    validated.script.form[0]?.parts,
    ['slowstrings', 'mainlead'],
    'section cast normalizes camelCase ids to match parts',
  );
  equal(
    validated.script.form[1]?.parts,
    ['slowstrings', 'mainlead'],
    'known normalized ids stay while unknown ones are stripped',
  );
  equal(validated.warnings.length, 1, 'no false warnings on camelCase cast ids');
  ok(
    validated.warnings[0]?.message.includes('"missingpart"'),
    'truly unknown part ids still warn with normalized id',
  );
});

test('[V3.10] 6/8 compound meter drives two dotted-quarter pulses across power, comp, strum, and drums', () => {
  const result = compileSongScript({
    title: 'SIX EIGHT ROCK',
    style: 'rock',
    bpm: 128,
    meter: '6/8',
    key: 'E_minor',
    seed: 99,
    humanize: 0,
    harmony: { progression: [0, 5, 3, 4], chordsPerBar: 1 },
    form: [{ name: 'Groove', bars: 4, energy: 0.85 }],
    parts: [
      { id: 'rhythm', role: 'guitars', instrumentId: 'distortion_guitar', pattern: 'power', octave: 0 },
      { id: 'organ', role: 'keys', instrumentId: 'rock_organ', pattern: 'comp', octave: 0 },
      { id: 'clean', role: 'guitars', instrumentId: 'overdrive_guitar', pattern: 'strum', octave: 0 },
      { id: 'kit_ks', name: 'KIT_KS', role: 'drums', instrumentId: 'rock_kit', pattern: 'kick_snare', density: 1 },
      { id: 'kit_4f', name: 'KIT_4F', role: 'drums', instrumentId: 'rock_kit', pattern: 'four_on_floor', density: 1 },
      { id: 'kit_sh', name: 'KIT_SH', role: 'drums', instrumentId: 'rock_kit', pattern: 'shuffle', density: 1 },
      { id: 'kit_bb', name: 'KIT_BB', role: 'drums', instrumentId: 'rock_kit', pattern: 'breakbeat', density: 1 },
    ],
  });

  const barTicks = 2880;
  const bar0Offsets = (name: string): number[] => {
    const channel = result.project.tracks.find((entry) => entry.name === name);
    ok(Boolean(channel), `${name} channel exists`);
    if (!channel) return [];
    return [
      ...new Set(
        channel.notes
          .filter((note) => note.tick < barTicks)
          .map((note) => Math.round(note.tick / 120) * 120),
      ),
    ].sort((a, b) => a - b);
  };

  equal(bar0Offsets('DISTORTION GUITAR'), [0, 1440], '6/8 power hits beats 0 and 1.5');
  equal(bar0Offsets('ROCK ORGAN'), [0, 1440], '6/8 comp hits beats 0 and 1.5');
  equal(bar0Offsets('OVERDRIVE GUITAR'), [480, 1920], '6/8 strum hits beats 0.5 and 2');

  const kitHits = (name: string, pitch: number): number[] => {
    const channel = result.project.tracks.find((entry) => entry.name === name);
    if (!channel) return [];
    return channel.notes
      .filter((note) => note.tick < barTicks && note.pitch.includes(pitch))
      .map((note) => Math.round(note.tick / 120) * 120)
      .sort((a, b) => a - b);
  };

  equal(kitHits('KIT_KS', 38), [1440], '6/8 kick_snare places snare on beat 1.5');
  equal(kitHits('KIT_KS', 36), [0, 2400], '6/8 kick_snare places kick on 0 and pickup 2.5');
  equal(kitHits('KIT_4F', 36), [0, 1440], '6/8 four_on_floor places kicks on both dotted-quarter pulses');
  equal(kitHits('KIT_SH', 36), [0, 960], '6/8 shuffle places kicks on 0 and 1');
  equal(kitHits('KIT_BB', 36), [0, 960, 2400], '6/8 breakbeat places kicks on 0, 1, and 2.5');
  equal(
    kitHits('KIT_KS', 42),
    [0, 480, 960, 1440, 1920, 2400],
    '6/8 hats subdivide all 6 eighth notes',
  );
});

test('[V3.10] timpani emits pitched chord roots and fifths instead of GM kit notes', () => {
  const result = compileSongScript({
    title: 'KETTLE MARCH',
    style: 'orchestral',
    bpm: 84,
    meter: '4/4',
    key: 'F_minor',
    seed: 12,
    humanize: 0,
    harmony: { progression: [0], chordsPerBar: 1 },
    form: [{ name: 'Climax', bars: 4, energy: 0.95 }],
    parts: [
      { id: 'timp_default', name: 'TIMP_DEFAULT', role: 'drums', instrumentId: 'timpani', density: 0.8 },
      { id: 'timp_4f', name: 'TIMP_4F', role: 'drums', instrumentId: 'timpani', pattern: 'four_on_floor', density: 0.8 },
    ],
  });

  for (const name of ['TIMP_DEFAULT', 'TIMP_4F']) {
    const channel = result.project.tracks.find((entry) => entry.name === name);
    ok(Boolean(channel && channel.notes.length > 0), `${name} has timpani notes`);
    if (!channel) continue;
    const pitches = new Set(channel.notes.flatMap((note) => note.pitch));
    ok(pitches.has(41), `${name} plays F2 tonic root (41)`);
    ok(pitches.has(48), `${name} plays C3 dominant fifth (48)`);
    ok(!pitches.has(38) && !pitches.has(42), `${name} never emits GM snare (38) or hi-hat (42)`);
    for (const pitch of pitches) {
      ok(pitch >= 36 && pitch <= 57, `${name} pitch ${pitch} stays in timpani range [36, 57]`);
    }
  }
});

test('[V3.10] rock_band and metal_stack keep valid UI personas while preserving metadata.style', () => {
  const rockComposed = composeSong({ style: 'rock', bars: 8, seed: 42 });
  equal(rockComposed.project.metadata.persona, 'phonk', 'rock_band uses valid phonk UI skin');
  equal(rockComposed.project.metadata.style, 'rock_band', 'composeSong records rock_band in metadata.style');
  equal(
    migrateProject(rockComposed.project).project.metadata.style,
    'rock_band',
    'metadata.style survives migration round-trip',
  );

  const metalComposed = composeSong({ style: 'metal', bars: 8, seed: 42 });
  equal(metalComposed.project.metadata.persona, 'phonk', 'metal_stack uses valid phonk UI skin');
  equal(metalComposed.project.metadata.style, 'metal_stack', 'composeSong records metal_stack in metadata.style');

  const rockScripted = compileSongScript({ ...EXAMPLE_SCRIPT, style: 'rock' });
  equal(rockScripted.project.metadata.persona, 'phonk', 'scripted rock uses valid phonk UI skin');
  equal(rockScripted.project.metadata.style, 'rock_band', 'compileSongScript records rock_band in metadata.style');
  equal(rockScripted.summary.style, 'rock_band', 'script summary reports rock_band');
});

void run();
