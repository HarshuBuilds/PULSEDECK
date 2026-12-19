/**
 * PulseDeck — agentic Phase 2: expressive score notation, chord symbols,
 * SongScript score authoring and the validated `write_notation` action.
 */

import {
  chordDegreeInScale,
  chordSymbolNotes,
  notationToNoteEvents,
  parseChordSymbol,
  parseDrumPattern,
  parseNoteLine,
  voiceLeadChordSymbol,
} from '../src/music/scoreNotation';
import { validateSongScript, compileSongScript, ScriptError } from '../src/music/script';
import { normalizeAction, ActionError } from '../src/agent/actions';
import { applyActions, createSession } from '../src/agent/session';
import { applyWriteNotation } from '../src/agent/notationAction';
import { DRUM_MIDI, TICKS_PER_STEP, createNoteEvent, ticksPerBar } from '../src/types/universal';
import { equal, ok, throws, run, test } from './harness';

test('[V3.18] note line parses pitches, rests, holds, accent, ghost, legato, ties and ornaments', () => {
  const parsed = parseNoteLine('C4:2 D4 E4! F4? | G4> A4:2 Bb4:2~ C5/ .');
  equal(parsed.errors.length, 0, 'valid line has no errors');
  equal(parsed.ticksPerBar, ticksPerBar('4/4'), '4/4 bar length');
  equal(parsed.bars, 2, 'two bars parsed');

  const c4 = parsed.events[0]!;
  equal(c4.tick, 0, 'first note starts at tick 0');
  equal(c4.pitch, [60], 'C4 is MIDI 60');
  equal(c4.durationTicks, 2 * TICKS_PER_STEP, ':2 holds two steps');

  const d4 = parsed.events[1]!;
  equal(d4.tick, 2 * TICKS_PER_STEP, 'next note follows the hold');

  const e4 = parsed.events[2]!;
  ok(e4.velocity[0]! > 0.85 && e4.velocity[0]! <= 1, '! accents above the base velocity');
  equal(e4.expression?.articulation, 'accent', 'accent articulation is tagged');

  const f4 = parsed.events[3]!;
  ok(f4.velocity[0]! < 0.35, '? ghosts the hit');
  equal(f4.expression?.articulation, 'ghost', 'ghost articulation is tagged');

  const g4 = parsed.events[4]!;
  equal(g4.glide, undefined, 'the token with > itself does not glide');
  equal(parsed.events[5]!.glide, true, 'the target note carries the glide');
  equal(parsed.events[5]!.expression?.articulation, 'legato', 'legato articulation lands on the target');

  const bb4 = parsed.events[6]!;
  equal(bb4.pitch, [70], 'Bb4 is MIDI 70');
  equal(bb4.tick, ticksPerBar('4/4') + 3 * TICKS_PER_STEP, 'second bar starts at the bar line');
  equal(bb4.durationTicks, 3 * TICKS_PER_STEP, '~ extends the note by one step');

  const c5 = parsed.events[7]!;
  equal(c5.durationTicks, Math.round(TICKS_PER_STEP / 2), '/ halves the token into a 32nd');
  equal(c5.tick, bb4.tick + bb4.durationTicks, 'ornament advances by its half step');
  equal(c5.pitch, [72], 'C5 is MIDI 72');
});

test('[V3.18] dyads, meter-aware bars and invalid tokens report positions', () => {
  const dyad = parseNoteLine('C5+E5:2 .');
  equal(dyad.errors.length, 0, 'dyad parses');
  equal(dyad.events[0]!.pitch, [72, 76], 'dyad carries both pitches');
  equal(dyad.events[0]!.velocity.length, 2, 'one velocity per pitch');

  const meter = parseNoteLine('C4 D4 E4 | F4 G4 A4', { meter: '3/4' });
  equal(meter.errors.length, 0, '3/4 line fits its bar');
  equal(meter.bars, 2, 'two 3/4 bars');
  equal(meter.events[3]!.tick, ticksPerBar('3/4'), 'bar 2 starts after 12 steps');

  const bad = parseNoteLine('C4 H9 E4!?');
  ok(bad.errors.length >= 2, 'bad pitch and conflicting modifiers are reported');
  ok(bad.errors[0]!.message.includes('Bar 1'), 'error names the bar');
  ok(bad.errors[0]!.message.includes('token 2'), 'error names the token index');
  ok(bad.errors[0]!.column >= 0, 'error carries a column');
});

test('[V3.18] drum alphabet maps hits to MIDI voices', () => {
  const drums = parseDrumPattern('k - h k! s? - o - - - - - - - - -');
  equal(drums.errors.length, 0, 'valid drum grid parses');
  equal(drums.bars, 1, 'one bar of hits');
  const voices = drums.events.map((event) => event.pitch[0]);
  equal(voices.slice(0, 3), [DRUM_MIDI.kick, DRUM_MIDI.closedHat, DRUM_MIDI.kick], 'kick/hat/kick order');
  ok(drums.events[2]!.velocity[0]! > 0.9, '! accents the kick');
  ok(drums.events[3]!.velocity[0]! < 0.35, '? ghosts the snare');
  equal(drums.events[4]!.pitch[0], DRUM_MIDI.openHat, 'o is the open hat');

  const invalid = parseDrumPattern('k z h');
  ok(invalid.errors.length === 1, 'unknown symbol reports an error');
  ok(invalid.errors[0]!.message.includes('z'), 'error names the symbol');
});

test('[V3.18] chord symbols parse qualities, slash bass and voice lead', () => {
  const maj9 = parseChordSymbol('Cmaj9')!;
  equal(maj9.rootPc, 0, 'C root');
  equal(maj9.quality, 'major9', 'maj9 quality');
  equal(maj9.intervals, [0, 4, 7, 11, 14], 'maj9 intervals');

  const bm7 = parseChordSymbol('Bm7')!;
  equal(bm7.rootPc, 11, 'B root');
  equal(bm7.quality, 'minor7', 'm7 quality');
  equal(bm7.intervals, [0, 3, 7, 10], 'm7 intervals');

  const half = parseChordSymbol('F#m7b5')!;
  equal(half.rootPc, 6, 'F# root');
  equal(half.quality, 'half_diminished', 'm7b5 quality');
  equal(half.intervals, [0, 3, 6, 10], 'half-diminished intervals');

  const slash = parseChordSymbol('G/B')!;
  equal(slash.rootPc, 7, 'G root');
  equal(slash.bassPc, 11, 'B slash bass');
  equal(slash.hasSlashBass, true, 'slash bass flagged');
  equal(slash.inversion, 1, 'G/B is first inversion');

  equal(parseChordSymbol('Hmaj7'), null, 'bad root is rejected');
  equal(parseChordSymbol('Cwhat'), null, 'bad quality is rejected');
  equal(parseChordSymbol('C/H'), null, 'bad slash bass is rejected');

  const notes = chordSymbolNotes(parseChordSymbol('Cmaj9')!, { octave: 4 });
  equal(notes, [60, 64, 67, 71, 74], 'close voicing from C4');
  const slashNotes = chordSymbolNotes(parseChordSymbol('G/B')!, { octave: 4 });
  equal(slashNotes[0], 59, 'slash bass sits below the chord');
  ok(slashNotes.includes(67) && slashNotes.includes(71) && slashNotes.includes(74), 'chord tones stay above');
  equal(slashNotes.length, 4, 'bass plus three chord tones');

  const voiced = voiceLeadChordSymbol(parseChordSymbol('F')!, [60, 64, 67], [55, 76]);
  equal(voiced.length, 3, 'voice leading keeps three tones');
  ok(Math.max(...voiced) - Math.min(...voiced) < 18, 'voice-led chord stays compact');

  equal(chordDegreeInScale(parseChordSymbol('F')!, 'F_minor'), 0, 'F in F minor is degree 0');
  equal(chordDegreeInScale(parseChordSymbol('C')!, 'F_minor'), 4, 'C in F minor is degree 4');
});

test('[V3.18] notation equals hand-built NoteEvents', () => {
  const parsed = parseNoteLine('C4:2 E4!> G4?');
  const built = notationToNoteEvents(parsed, { idPrefix: 't', loopTicks: ticksPerBar('4/4') });
  const hand = [
    createNoteEvent(
      { id: 'hand-0', tick: 0, pitch: [60], velocity: [0.8], durationTicks: 2 * TICKS_PER_STEP },
      { loopTicks: 3840 },
    ),
    createNoteEvent(
      {
        id: 'hand-1',
        tick: 2 * TICKS_PER_STEP,
        pitch: [64],
        velocity: [0.92],
        durationTicks: TICKS_PER_STEP,
        expression: { articulation: 'accent' },
      },
      { loopTicks: 3840 },
    ),
    createNoteEvent(
      {
        id: 'hand-2',
        tick: 3 * TICKS_PER_STEP,
        pitch: [67],
        velocity: [0.272],
        durationTicks: TICKS_PER_STEP,
        glide: true,
        expression: { articulation: 'ghost' },
      },
      { loopTicks: 3840 },
    ),
  ];
  equal(built.length, hand.length, 'same event count');
  built.forEach((event, index) => {
    const expected = hand[index]!;
    equal(event.tick, expected.tick, `tick ${index}`);
    equal(event.pitch, expected.pitch, `pitch ${index}`);
    equal(event.velocity, expected.velocity, `velocity ${index}`);
    equal(event.durationTicks, expected.durationTicks, `duration ${index}`);
    equal(event.glide, expected.glide, `glide ${index}`);
    equal(event.expression, expected.expression, `expression ${index}`);
  });
});

test('[V3.18] SongScript validates and compiles score/answer/chords', () => {
  const base = {
    title: 'NOTATION TEST',
    style: 'jazz',
    bpm: 120,
    meter: '4/4',
    key: 'C',
    seed: 5,
    form: [{ name: 'A', bars: 4, energy: 0.7 }],
    parts: [
      {
        id: 'lead',
        role: 'melody',
        instrumentId: 'rhodes',
        score: 'C5:2 G4 A4 | E4:2 G4 C5 | D5:2 A4 F4 | B4 C5 D5 E5',
        answer: 'G5:2 E5 D5 | C5:2 E5 G5 | A4:2 C5 D5 | E5 D5 C5 G4',
      },
    ],
  };
  const validated = validateSongScript(base);
  ok(validated.script.parts[0]!.score !== undefined, 'score survives validation');
  ok(validated.script.parts[0]!.answer !== undefined, 'answer survives validation');

  const compiled = compileSongScript({ ...base, harmony: { chords: ['Cmaj7', 'Am7', 'Dm7', 'G7'] } });
  const lead = compiled.project.tracks.find((channel) => channel.name === 'LEAD' || channel.notes.length > 0)!;
  const barTicks = ticksPerBar('4/4');
  const bar0 = lead.notes.filter((note) => note.tick < barTicks);
  equal(bar0.map((note) => note.pitch[0]), [72, 67, 69], 'bar 1 uses the call phrase');
  const bar2 = lead.notes.filter((note) => note.tick >= 2 * barTicks && note.tick < 3 * barTicks);
  equal(bar2.map((note) => note.pitch[0]), [79, 76, 74], 'bar 3 uses the answer phrase');

  let thrown: unknown;
  try {
    compileSongScript({ ...base, parts: [{ ...base.parts[0]!, score: 'C4 X9' }] });
  } catch (error) {
    thrown = error;
  }
  ok(thrown instanceof ScriptError, 'invalid notation throws ScriptError');
  ok(String((thrown as Error).message).includes('Bar 1'), 'error names the bar/token');
  ok(String((thrown as Error).message).includes('lead'), 'error names the part');

  let chordThrown: unknown;
  try {
    validateSongScript({ ...base, harmony: { chords: ['Cmaj7', 'Zzz'] } });
  } catch (error) {
    chordThrown = error;
  }
  ok(chordThrown instanceof ScriptError, 'invalid chord symbol throws');
  ok(String((chordThrown as Error).message).includes('bar 2'), 'chord error names the bar');
});

test('[V3.18] write_notation validates, clamps and writes onto a channel', () => {
  const action = normalizeAction({
    type: 'write_notation',
    trackId: 'channel-melody-1',
    score: 'C5:2 E5 G5',
    startBar: 999,
    bars: 2,
  }) as { startBar: number; bars: number; kind?: string };
  equal(action.startBar, 255, 'startBar clamps to 255');
  equal(action.bars, 2, 'bars stays 2');

  throws(
    () => normalizeAction({ type: 'write_notation', trackId: 'x', score: 'C4 Z9' }),
    'invalid notation is rejected at validation',
  );
  throws(
    () => normalizeAction({ type: 'write_notation', score: 'C4' }),
    'missing trackId is rejected',
  );
  throws(
    () => normalizeAction({ type: 'write_notation', trackId: 'x', score: 'C4', kind: 'bogus' }),
    'bad kind is rejected',
  );
  ok(new ActionError('x') instanceof Error, 'ActionError is an Error');

  const session = createSession();
  applyActions(session, [{ type: 'add_instrument', instrumentId: 'rhodes', name: 'PIANO' }]);
  const target = session.universal.tracks.find((channel) => channel.name === 'PIANO')!;
  applyActions(session, [
    { type: 'write_notation', trackId: target.id, score: 'C5:2 E5 G5 | D5 F5 A5', startBar: 0 },
  ]);
  const written = session.universal.tracks.find((channel) => channel.id === target.id)!;
  equal(written.notes.length, 6, 'six notes written across two bars');
  equal(written.notes[0]!.pitch[0], 72, 'first note is C5');
  equal(written.notes[0]!.durationTicks, 2 * TICKS_PER_STEP, 'hold survives');
  const barTwo = written.notes.filter((note) => note.tick >= ticksPerBar('4/4'));
  equal(barTwo.map((note) => note.pitch[0]), [74, 77, 81], 'bar 2 notes land on the next bar line');

  // Drum channels use the drum alphabet automatically.
  const drumsChannel = session.universal.tracks.find(
    (channel) => channel.role === 'drums' && !channel.legacyTrackId,
  );
  if (drumsChannel) {
    const next = applyWriteNotation(session.universal, {
      trackId: drumsChannel.id,
      score: 'k - h k | s - h k',
    });
    equal(next.kind, 'drums', 'drum role selects the drum alphabet');
    equal(next.notesAdded, 6, 'six drum hits written');
  }
  throws(
    () => applyWriteNotation(session.universal, { trackId: 'nope', score: 'C4' }),
    'unknown track is rejected',
  );
});

void run();
