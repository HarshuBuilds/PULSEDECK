/**
 * PulseDeck — agentic Phase 9: MIDI reference guide extraction, transposition
 * invariance, alignment/coverage gates and determinism.
 */

import {
  applyReferenceGuide,
  buildReferenceGuideFromMidi,
  evaluateReferenceGuide,
  guideContour,
  transposeGuide,
} from '../src/music/referenceGuide';
import { buildReferenceGuideFromParsed } from '../src/music/referenceGuide';
import { parseMidiFile } from '../src/audio/midiImporter';
import { auditFailures, auditTemplate } from '../src/music/analysis/analyze';
import { compileSongScript, type SongScript } from '../src/music/script';
import { migrateProject } from '../src/state/migrations';
import { ticksPerBar, type NoteEvent, type UniversalProject } from '../src/types/universal';
import { equal, notEqual, ok, run, test } from './harness';

/* ------------------------------------------------------------------ *
 * Minimal Standard MIDI File writer for fixtures (Format 1, 480 PPQ)
 * ------------------------------------------------------------------ */

function vlq(value: number): number[] {
  const bytes = [value & 0x7f];
  let rest = value >>> 7;
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  return bytes;
}

interface FixtureNote {
  tick: number;
  pitch: number;
  duration: number;
  velocity?: number;
}

function trackChunk(events: Array<{ tick: number; order: number; bytes: number[] }>): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const event of sorted) {
    body.push(...vlq(event.tick - last), ...event.bytes);
    last = event.tick;
  }
  body.push(0x00, 0xff, 0x2f, 0x00);
  return [
    0x4d, 0x54, 0x72, 0x6b,
    (body.length >>> 24) & 0xff, (body.length >>> 16) & 0xff, (body.length >>> 8) & 0xff, body.length & 0xff,
    ...body,
  ];
}

function midiFixture(
  melody: FixtureNote[],
  bass: FixtureNote[] = [],
  transpose = 0,
): Uint8Array {
  const ppq = 480;
  const trackCount = 2 + (bass.length > 0 ? 1 : 0);
  const header = [
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6,
    0, 1, // format 1
    (trackCount >>> 8) & 0xff, trackCount & 0xff,
    (ppq >>> 8) & 0xff, ppq & 0xff,
  ];
  const tempo = 500_000; // 120 BPM
  const tempoTrack = trackChunk([
    { tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (tempo >>> 16) & 0xff, (tempo >>> 8) & 0xff, tempo & 0xff] },
    { tick: 0, order: 1, bytes: [0xff, 0x58, 0x04, 4, 2, 24, 8] },
  ]);
  const voiceChunk = (channel: number, notes: FixtureNote[]): number[] => {
    const events: Array<{ tick: number; order: number; bytes: number[] }> = [
      { tick: 0, order: 0, bytes: [0xc0 | channel, 0] },
    ];
    for (const note of notes) {
      const pitch = Math.min(127, Math.max(0, note.pitch + transpose));
      events.push({ tick: note.tick, order: 2, bytes: [0x90 | channel, pitch, note.velocity ?? 96] });
      events.push({ tick: note.tick + note.duration, order: 1, bytes: [0x80 | channel, pitch, 0] });
    }
    return trackChunk(events);
  };
  const voiceTracks = [voiceChunk(0, melody), ...(bass.length > 0 ? [voiceChunk(1, bass)] : [])];
  return Uint8Array.from([...header, ...tempoTrack, ...voiceTracks.flat()]);
}

const MELODY: FixtureNote[] = [
  { tick: 0, pitch: 72, duration: 240 },
  { tick: 240, pitch: 74, duration: 240 },
  { tick: 480, pitch: 76, duration: 240 },
  { tick: 720, pitch: 79, duration: 240 },
  { tick: 960, pitch: 76, duration: 480 },
  { tick: 1440, pitch: 74, duration: 240 },
  { tick: 1680, pitch: 72, duration: 240 },
  { tick: 1920, pitch: 71, duration: 480 },
];
const BASS: FixtureNote[] = [
  { tick: 0, pitch: 36, duration: 480 },
  { tick: 480, pitch: 36, duration: 240 },
  { tick: 1920, pitch: 41, duration: 480 },
];

function projectWithMelody(title: string, pitches: Array<{ tick: number; pitch: number; durationTicks: number }>): UniversalProject {
  const notes: NoteEvent[] = pitches.map((note, index) => ({
    id: `n${index}`,
    tick: note.tick,
    durationTicks: note.durationTicks,
    pitch: [note.pitch],
    velocity: [0.8],
  }));
  return migrateProject(
    {
      schemaVersion: 2,
      id: 'ref-test',
      title,
      musical: { bpm: 120, timeSignature: '4/4', key: 'C', scale: 'C_major', swing: 0 },
      tracks: [
        {
          id: 'channel-lead',
          name: 'LEAD',
          instrumentId: 'rhodes',
          category: 'keys',
          role: 'melody',
          volume: 0.85,
          pan: 0,
          reverbSend: 0.2,
          sidechainAmount: 0,
          mute: false,
          solo: false,
          notes,
          steps: [],
          loopTicks: 4 * ticksPerBar('4/4'),
          instrumentSettings: { backend: 'procedural', voice: 'pad' },
          order: 0,
        },
      ],
      sections: [{ id: 's1', name: 'A', bars: 4, activeTrackIds: ['channel-lead'], filterTargetHz: 18000, driveTarget: 0 }],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;
}

test('[V3.25] MIDI round-trip extracts melody, rhythm and per-bar chord roots deterministically', () => {
  const bytes = midiFixture(MELODY, BASS);
  const parsed = parseMidiFile(bytes);
  equal(parsed.tracks.length, 2, 'fixture parses both voices');
  const guide = buildReferenceGuideFromMidi(bytes, 'fixture.mid');
  const again = buildReferenceGuideFromMidi(bytes, 'fixture.mid');
  equal(JSON.stringify(guide), JSON.stringify(again), 'same MIDI bytes give an identical guide');
  equal(guide.bars, 2, 'guide spans two bars');
  equal(guide.bpm, 120, 'guide keeps the MIDI tempo');
  equal(guide.melody.length, MELODY.length, 'every melody note is extracted');
  equal(guide.melody[0]!.pitch, 72, 'melody picks the higher register track');
  equal(guide.melody[0]!.tick, 0, 'melody ticks are on the PulseDeck grid');
  equal(guide.chordRoots.length, 2, 'one chord root per bar');
  equal(guide.chordRoots[0]!.rootPitchClass, 0, 'bar 1 root is C');
  equal(guide.chordRoots[1]!.rootPitchClass, 5, 'bar 2 root is F');
  equal(buildReferenceGuideFromParsed(parsed, 'x').melody.length, guide.melody.length, 'parsed builder matches byte builder');
});

test('[V3.25] contour and rhythm are transposition invariant', () => {
  const base = buildReferenceGuideFromMidi(midiFixture(MELODY, BASS));
  const shiftedBytes = midiFixture(MELODY, BASS, 5);
  const shifted = buildReferenceGuideFromMidi(shiftedBytes);
  equal(JSON.stringify(guideContour(base)), JSON.stringify(guideContour(shifted)), 'transposed MIDI keeps the same contour + rhythm');
  equal(
    JSON.stringify(guideContour(transposeGuide(base, 7))),
    JSON.stringify(guideContour(base)),
    'transposeGuide keeps the contour + rhythm',
  );
  equal(shifted.melody[0]!.pitch, 77, 'transposed guide shifts pitches');
  equal(shifted.chordRoots[0]!.rootPitchClass, 5, 'transposed roots shift by semitones');

  const matching = projectWithMelody(
    'MATCH',
    base.melody.map((note) => ({ tick: note.tick, pitch: note.pitch, durationTicks: note.durationTicks })),
  );
  const transposed = projectWithMelody(
    'TRANSPOSED',
    base.melody.map((note) => ({ tick: note.tick, pitch: note.pitch + 7, durationTicks: note.durationTicks })),
  );
  const a = evaluateReferenceGuide(matching, base);
  const b = evaluateReferenceGuide(transposed, base);
  equal(a.pass, true, 'matching melody passes the guide gate');
  equal(b.pass, true, 'a transposed melody still passes');
  equal(a.alignment, b.alignment, 'alignment does not depend on absolute key');
  ok(a.coverage > 0.9 && a.contour > 0.9, 'matching guide scores high on coverage and contour');
});

test('[V3.25] alignment/coverage gates reject missing or unrelated melodies', () => {
  const guide = buildReferenceGuideFromMidi(midiFixture(MELODY, BASS));
  const empty = projectWithMelody('EMPTY', []);
  const emptyEval = evaluateReferenceGuide(empty, guide);
  equal(emptyEval.pass, false, 'no melody fails the gate');
  equal(emptyEval.alignment, 0, 'no melody scores zero alignment');
  ok(emptyEval.reasons.length > 0, 'failure gives a reason');

  const unrelated = projectWithMelody('UNRELATED', [
    { tick: 0, pitch: 60, durationTicks: 1920 },
    { tick: 3000, pitch: 61, durationTicks: 480 },
    { tick: 5000, pitch: 62, durationTicks: 480 },
  ]);
  const unrelatedEval = evaluateReferenceGuide(unrelated, guide);
  ok(unrelatedEval.coverage < 0.5 || unrelatedEval.alignment < 0.5, 'unrelated melody fails at least one gate');
  equal(unrelatedEval.pass, false, 'unrelated melody fails the gate');

  const script = {
    title: 'REF',
    form: [{ name: 'A', bars: 2 }],
    parts: [{ id: 'lead', role: 'melody', instrumentId: 'rhodes', name: 'LEAD', pattern: 'lead' }],
    reference: guide,
  } as unknown as SongScript;
  const goodAudit = auditTemplate(script, projectWithMelody('GOOD', guide.melody.map((note) => ({ tick: note.tick, pitch: note.pitch, durationTicks: note.durationTicks }))));
  ok(goodAudit.reference?.pass === true, 'audit reports a passing reference block');
  ok(
    !auditFailures(goodAudit).some((failure) => failure.gate === 'referenceAlignment' || failure.gate === 'referenceCoverage'),
    'a passing guide adds no reference gate failures',
  );
  const badAudit = auditTemplate(script, empty);
  ok(badAudit.reference?.pass === false, 'audit reports a failing reference block');
  const failures = auditFailures(badAudit).map((failure) => failure.gate);
  ok(failures.includes('referenceAlignment') && failures.includes('referenceCoverage'), 'failing guide adds both gate failures');
});

test('[V3.25] applyReferenceGuide aligns a project and SongScript compiles with a reference', () => {
  const guide = buildReferenceGuideFromMidi(midiFixture(MELODY, BASS));
  const before = projectWithMelody('APPLY', [
    { tick: 0, pitch: 60, durationTicks: 480 },
    { tick: 3840, pitch: 62, durationTicks: 480 },
  ]);
  const beforeEval = evaluateReferenceGuide(before, guide);
  const applied = applyReferenceGuide(before, guide);
  equal(applied.channelId, 'channel-lead', 'guide lands on the melody channel');
  equal(applied.evaluation.pass, true, 'applied guide passes the gate');
  ok(applied.evaluation.alignment > beforeEval.alignment, 'alignment improves after applying the guide');
  const channel = applied.project.tracks.find((track) => track.id === 'channel-lead')!;
  const intervals = channel.notes
    .slice()
    .sort((a, b) => a.tick - b.tick)
    .map((note) => note.pitch[0]!);
  const projectIntervals = intervals.slice(1).map((pitch, index) => pitch - intervals[index]!);
  equal(JSON.stringify(projectIntervals), JSON.stringify(guideContour(guide).intervals), 'written melody keeps the guide contour');

  const second = applyReferenceGuide(before, guide);
  equal(JSON.stringify(second.project.tracks.find((track) => track.id === 'channel-lead')!.notes), JSON.stringify(channel.notes), 'apply is deterministic');

  const script = {
    title: 'SCRIPT REF',
    bpm: 120,
    meter: '4/4',
    key: 'C_major',
    form: [{ name: 'A', bars: 4, energy: 0.7 }],
    harmony: { chords: ['C', 'F', 'Am', 'G'] },
    parts: [
      {
        id: 'lead',
        role: 'melody',
        instrumentId: 'rhodes',
        name: 'LEAD',
        pattern: 'lead',
      },
    ],
    reference: guide,
  };
  const compiled = compileSongScript(script);
  ok(compiled.script.reference !== undefined, 'reference survives script validation');
  const audit = auditTemplate(compiled.script, compiled.project);
  ok(audit.reference !== undefined, 'compiled script audit includes the reference block');
  ok(audit.reference!.pass === true, 'compiled song aligns with the script reference');
  const compiledAgain = compileSongScript(script);
  notEqual(compiled.project.tracks.length, 0, 'compiled project has tracks');
  equal(
    JSON.stringify(compiled.project.tracks),
    JSON.stringify(compiledAgain.project.tracks),
    'reference-guided compilation is deterministic',
  );
});

void run();
