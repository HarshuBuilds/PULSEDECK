/**
 * PulseDeck v3.10 — phase 3 voice-leading checks.
 *
 * What these checks prove, in this process:
 *
 *   • a voice-led progression moves the voices less than stacked root-position
 *     chords across ii–V–I, I–V–vi–IV and the Andalusian cadence;
 *   • common tones stay exactly where they are;
 *   • every voicing stays inside the requested register.
 */

import { voiceLeadChord } from '../src/music/voiceLeading';
import { ok, run, test } from './harness';

const PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** Cadences the checks run over, as pitch-class chords. */
const PROGRESSIONS = {
  ii_V_I: [
    [2, 5, 9],
    [7, 11, 2],
    [0, 4, 7],
  ],
  I_V_vi_IV: [
    [0, 4, 7],
    [7, 11, 2],
    [9, 0, 4],
    [5, 9, 0],
  ],
  andalusian: [
    [9, 0, 4],
    [5, 9, 0],
    [7, 11, 2],
    [0, 4, 7],
  ],
} as const;

/** Note names, so a failed check says which voicing it got. */
function noteNames(midiNotes: number[]): string[] {
  return midiNotes.map(
    (midi) => `${PITCH_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`,
  );
}

/** Summed semitone movement, matched low-to-high. Independent of the metric
 *  the implementation scores with, so the check cannot mark its own homework. */
function totalMovement(from: number[], to: number[]): number {
  const before = [...from].sort((a, b) => a - b);
  const after = [...to].sort((a, b) => a - b);
  const voices = Math.max(before.length, after.length);
  let total = 0;
  for (let index = 0; index < voices; index += 1) {
    const note = after[Math.min(index, after.length - 1)];
    const old = before[Math.min(index, before.length - 1)];
    total += Math.abs((note ?? 0) - (old ?? 0));
  }
  return total;
}

/** Stacked, ascending, root-position voicing starting at C3. */
function rootPosition(pitchClasses: readonly number[]): number[] {
  const notes: number[] = [];
  let cursor = 48;
  for (const pitchClass of pitchClasses) {
    let note = cursor;
    while (((note % 12) + 12) % 12 !== ((pitchClass % 12) + 12) % 12) note += 1;
    notes.push(note);
    cursor = note + 1;
  }
  return notes;
}

/** Total semitone movement of a whole progression. */
function movementOf(voicings: number[][]): number {
  let total = 0;
  for (let index = 1; index < voicings.length; index += 1) {
    total += totalMovement(voicings[index - 1]!, voicings[index]!);
  }
  return total;
}

test('[V3.10] voice leading beats root-position chords on every cadence', () => {
  for (const [name, progression] of Object.entries(PROGRESSIONS)) {
    const stacked = progression.map(rootPosition);
    let previous: number[] | null = null;
    const led = progression.map((pitchClasses) => {
      const voicing = voiceLeadChord(previous, [...pitchClasses], [48, 84]);
      previous = voicing;
      return voicing;
    });

    const stackedMovement = movementOf(stacked);
    const ledMovement = movementOf(led);
    ok(
      ledMovement < stackedMovement,
      `${name}: leading moves ${ledMovement} semitones vs ${stackedMovement} stacked`,
    );
    ok(ledMovement >= 0, `${name}: movement cannot be negative`);
  }
});

test('[V3.10] common tones stay stationary', () => {
  const cMajor = voiceLeadChord(null, [0, 4, 7], [48, 84]);
  const aMinor = voiceLeadChord(cMajor, [9, 0, 4], [48, 84]);
  const held = cMajor.filter((note) => aMinor.includes(note));
  ok(held.length >= 2, `C and E are held (${noteNames(cMajor)} → ${noteNames(aMinor)})`);
});

test('[V3.10] voicings stay inside the requested register', () => {
  for (const range of [
    [36, 60],
    [48, 72],
    [60, 84],
  ] as Array<[number, number]>) {
    let previous: number[] | null = null;
    for (const chord of [
      [0, 4, 7],
      [5, 9, 0],
      [7, 11, 2],
      [0, 4, 7],
    ]) {
      const voicing = voiceLeadChord(previous, chord, range);
      ok(
        voicing.every((note) => note >= range[0] && note <= range[1]),
        `${noteNames(voicing)} fits ${range[0]}–${range[1]}`,
      );
      ok(
        voicing.every((note, index) => index === 0 || note > voicing[index - 1]!),
        'the voicing is ascending with no duplicates',
      );
      previous = voicing;
    }
  }
});

test('[V3.10] a first chord is centred, not dumped at the bottom', () => {
  const voicing = voiceLeadChord(null, [0, 4, 7], [48, 84]);
  const centre = 66;
  const distance = voicing.reduce((sum, note) => sum + Math.abs(note - centre), 0);
  ok(distance / voicing.length < 10, `${noteNames(voicing)} sits near the middle`);
});

void run();
