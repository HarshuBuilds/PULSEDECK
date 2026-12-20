/**
 * PulseDeck — agentic Phase 4: arrangement intelligence, variation and the
 * repeat/novelty metric.
 */

import {
  SECTION_VARIATIONS,
  answerPhrase,
  contourInversion,
  diatonicShift,
  displaceRhythm,
  fitSectionLength,
  laneRepeatSimilarity,
  sectionTransformPlan,
  thinNotes,
  varyBassline,
  varyDrums,
  varyLane,
} from '../src/music/arrangement';
import { analyzeProject, buildRecommendations } from '../src/music/analysis/analyze';
import { compileSongScript, validateSongScript } from '../src/music/script';
import { applySectionVariation } from '../src/agent/arrangementAction';
import { normalizeAction } from '../src/agent/actions';
import { applyActions, createSession } from '../src/agent/session';
import { TICKS_PER_STEP, ticksPerBar, type NoteEvent } from '../src/types/universal';
import { equal, notEqual, ok, run, test } from './harness';

const barTicks = ticksPerBar('4/4');

function phrase(): NoteEvent[] {
  return [
    { id: 'a', tick: 0, pitch: [60], velocity: [0.8], durationTicks: TICKS_PER_STEP },
    { id: 'b', tick: TICKS_PER_STEP * 2, pitch: [64], velocity: [0.7], durationTicks: TICKS_PER_STEP },
    { id: 'c', tick: TICKS_PER_STEP * 4, pitch: [67], velocity: [0.75], durationTicks: TICKS_PER_STEP * 2 },
    { id: 'd', tick: TICKS_PER_STEP * 8, pitch: [72], velocity: [0.9], durationTicks: TICKS_PER_STEP },
  ];
}

test('[V3.20] variation transforms are deterministic, non-mutating and in range', () => {
  const call = phrase();
  const snapshot = JSON.stringify(call);

  const shiftedA = diatonicShift(call, 2, { scale: 'C_major', idPrefix: 's' });
  const shiftedB = diatonicShift(call, 2, { scale: 'C_major', idPrefix: 's' });
  equal(shiftedA, shiftedB, 'diatonic shift is deterministic');
  equal(shiftedA.map((note) => note.pitch[0]), [64, 67, 71, 76], 'C major degrees move in scale');
  ok(shiftedA.every((note) => note.pitch.every((pitch) => pitch >= 0 && pitch <= 127)), 'pitch stays MIDI-safe');

  const inverted = contourInversion(call, { anchorPitch: 60 });
  equal(inverted.map((note) => note.pitch[0]), [60, 56, 53, 48], 'contour mirrors around the anchor');

  const displaced = displaceRhythm(call, TICKS_PER_STEP, {
    startTick: 0,
    spanTicks: barTicks,
    idPrefix: 'd',
  });
  equal(displaced.length, call.length, 'displacement keeps note count');
  ok(displaced.every((note) => note.tick >= 0 && note.tick < barTicks), 'displaced ticks stay in region');
  equal(displaced.map((note) => note.tick), displaced.map((note) => note.tick).slice().sort((a, b) => a - b), 'displaced output is sorted');

  const answer = answerPhrase(call, { scale: 'C_major', barTicks });
  ok(answer.length > 0, 'answer has notes');
  notEqual(
    answer.map((note) => [note.tick, note.pitch[0]]),
    call.map((note) => [note.tick, note.pitch[0]]),
    'answer differs from the call',
  );
  const thinned = thinNotes(call, 0.6, { idPrefix: 't' });
  ok(thinned.length >= 2 && thinned.length <= call.length, 'thinning keeps a bounded subset');
  equal(thinned[0]!.id.startsWith('t'), true, 'thinned ids are re-keyed');

  for (const variation of SECTION_VARIATIONS) {
    const varied = varyLane(call, variation, { scale: 'C_major', barTicks, range: [48, 84] });
    equal(
      varied.every((note) => note.pitch.every((pitch) => pitch >= 48 && pitch <= 84)),
      true,
      `varyLane(${variation}) respects range`,
    );
    equal(
      JSON.stringify(varied),
      JSON.stringify(varyLane(call, variation, { scale: 'C_major', barTicks, range: [48, 84] })),
      `varyLane(${variation}) is deterministic`,
    );
  }

  const bass = varyBassline(call, { scale: 'C_major', range: [24, 55], barTicks });
  ok(bass.every((note) => note.pitch.every((pitch) => pitch >= 24 && pitch <= 55)), 'bass variation stays low');
  const drums = varyDrums(
    [36, 38, 42, 42, 42, 42, 38, 36].map((pitch, index) => ({
      id: `d${index}`,
      tick: (index % 8) * TICKS_PER_STEP,
      pitch: [pitch],
      velocity: [0.8],
      durationTicks: TICKS_PER_STEP,
    })),
    { barTicks },
  );
  ok(drums.length > 0 && drums.length < 8, 'drum variation thins non-kick hits');
  ok(drums.some((note) => note.pitch[0] === 36), 'kicks stay grounded');

  equal(JSON.stringify(call), snapshot, 'transforms never mutate the input');
});

test('[V3.20] section fitting and the transform plan are deterministic', () => {
  const notes = phrase();
  const trimmed = fitSectionLength(notes, 0, barTicks, 1, 'trim');
  equal(trimmed.length, notes.length, 'one bar keeps the phrase');
  const short = fitSectionLength(notes.slice(0, 2), 0, barTicks / 8, 1, 'trim');
  equal(short.length, 1, 'trim drops notes past the short window');
  const tiled = fitSectionLength(notes.slice(0, 2), 0, barTicks, 2, 'tile');
  ok(tiled.length > 2, 'tile repeats short material');
  ok(tiled.every((note) => note.tick >= 0 && note.tick < barTicks * 2), 'tiled notes stay in window');

  const plan = sectionTransformPlan([0.6, 0.9, 0.5, 0.85]);
  equal(plan, ['repeat', 'octave', 'thin', 'octave'], 'plan picks by energy/index');
  equal(sectionTransformPlan([0.6, 0.9, 0.5, 0.85]), plan, 'plan is deterministic');
});

test('[V3.20] repeat similarity drops after variation and feeds audit recommendations', () => {
  const tiled: NoteEvent[] = [];
  for (let bar = 0; bar < 16; bar += 1) {
    const offset = bar * barTicks;
    for (const note of phrase()) {
      tiled.push({ ...note, id: `${note.id}-${bar}`, tick: offset + note.tick });
    }
  }
  const before = laneRepeatSimilarity(tiled, barTicks, 4);
  ok(before > 0.95, 'tiled 4-bar windows score near 1');

  const varied = tiled.map((note, index) => {
    const bar = Math.floor(note.tick / barTicks);
    const inWindow = Math.floor(bar / 4);
    if (inWindow % 2 === 0) return note;
    const answer = answerPhrase(
      tiled.filter((candidate) => {
        const candidateBar = Math.floor(candidate.tick / barTicks);
        return Math.floor(candidateBar / 4) === inWindow - 1;
      }),
      {
        scale: 'C_major',
        barTicks,
        startTick: inWindow * 4 * barTicks,
        spanTicks: 4 * barTicks,
        idPrefix: `win${inWindow}`,
      },
    );
    return answer[index % answer.length]!;
  });
  const after = laneRepeatSimilarity(varied, barTicks, 4);
  ok(after < before, 'varied windows repeat less than tiled windows');

  const emptyCall = answerPhrase([], {});
  equal(emptyCall.length, 0, 'empty call yields empty answer');
});

test('[V3.20] SongScript section variation and the develop_section / add_response actions', () => {
  const base = {
    title: 'VARIATION TEST',
    style: 'lofi',
    bpm: 110,
    meter: '4/4',
    key: 'C',
    seed: 21,
    form: [
      { name: 'A', bars: 4, energy: 0.6 },
      { name: 'B', bars: 4, energy: 0.8, variation: 'answer' },
    ],
    parts: [
      {
        id: 'lead',
        role: 'melody',
        instrumentId: 'rhodes',
        score: 'C5:2 E5 G5 | A4:2 C5 E5 | F4:2 A4 C5 | G4:2 B4 D5',
      },
    ],
  };
  const validated = validateSongScript(base);
  equal(validated.script.form[1]!.variation, 'answer', 'form variation survives validation');

  const repeated = compileSongScript({
    ...base,
    form: [
      { name: 'A', bars: 4, energy: 0.6 },
      { name: 'B', bars: 4, energy: 0.8 },
    ],
  });
  const varied = compileSongScript(base);
  const leadA = (project: typeof repeated.project) =>
    project.tracks.find((track) => track.role === 'melody' && track.notes.length > 0)!;
  const repeatedLead = leadA(repeated.project);
  const variedLead = leadA(varied.project);
  const sectionBStart = 4 * barTicks;
  const notesA = repeatedLead.notes
    .filter((note) => note.tick >= sectionBStart && note.tick < sectionBStart * 2)
    .map((note) => [note.tick, note.pitch[0]]);
  const notesB = variedLead.notes
    .filter((note) => note.tick >= sectionBStart && note.tick < sectionBStart * 2)
    .map((note) => [note.tick, note.pitch[0]]);
  ok(notesA.length > 0 && notesB.length > 0, 'both sections have notes');
  notEqual(notesB, notesA, 'answer variation changes the second section');

  const unknown = validateSongScript({
    ...base,
    form: [{ name: 'A', bars: 4, variation: 'wild' }],
  });
  ok(
    unknown.warnings.some((warning) => warning.field === 'form.0.variation'),
    'unknown variation warns',
  );

  const session = createSession();
  applyActions(session, [{ type: 'load_project', project: repeated.project }]);
  const before = JSON.stringify(session.universal.tracks);
  const result = applyActions(session, [
    { type: 'develop_section', sectionIndex: 1, variation: 'invert' },
    { type: 'add_response', sectionIndex: 1 },
  ]);
  equal(result.count, 2, 'both actions apply');
  equal(session.revision, 3, 'load + two edits bump the revision');
  notEqual(JSON.stringify(session.universal.tracks), before, 'actions change the document');

  const normalized = normalizeAction({
    type: 'develop_section',
    sectionIndex: 999,
    variation: 'octave',
  }) as { sectionIndex: number; variation: string };
  equal(normalized.sectionIndex, 63, 'sectionIndex clamps to 63');
  equal(normalized.variation, 'octave', 'variation survives');

  let threw = false;
  try {
    applySectionVariation(repeated.project, { sectionIndex: 9, variation: 'answer' });
  } catch {
    threw = true;
  }
  ok(threw, 'out-of-range section throws a clear error');

  const audit = analyzeProject(varied.project);
  ok(typeof audit.repeatSimilarity === 'number', 'analyzeProject reports repeatSimilarity');
  const recommendations = buildRecommendations({
    ...audit,
    repeatSimilarity: 0.99,
  });
  ok(
    recommendations.some((recommendation) => recommendation.action === 'vary_sections'),
    'high repeat similarity recommends vary_sections',
  );
});

void run();
