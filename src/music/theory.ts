/**
 * PulseDeck v1.5 — universal music theory.
 *
 * Pure helpers shared by human controls, ensembles and agents. All functions
 * return MIDI notes; nothing here touches audio or React. The deck's original
 * four scale ids stay in `scales.ts` for 1.0 compatibility; these are the wider
 * theory palette.
 */

import { KEY_MODES, KEY_ROOTS } from './scales';
import type { ScaleMode } from '../types/studio';

export type TheoryScaleId =
  | 'major'
  | 'natural_minor'
  | 'harmonic_minor'
  | 'dorian'
  | 'mixolydian'
  | 'phrygian'
  | 'phrygian_dominant'
  | 'minor_pentatonic'
  | 'bhairav';

export interface TheoryScale {
  id: TheoryScaleId;
  name: string;
  intervals: number[];
  character: string;
}

export const THEORY_SCALES: Record<TheoryScaleId, TheoryScale> = {
  major: {
    id: 'major',
    name: 'Major',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    character: 'Bright and resolved — the classical home key.',
  },
  natural_minor: {
    id: 'natural_minor',
    name: 'Natural Minor',
    intervals: [0, 2, 3, 5, 7, 8, 10],
    character: 'Dark, warm and stable.',
  },
  harmonic_minor: {
    id: 'harmonic_minor',
    name: 'Harmonic Minor',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    character: 'Raised seventh — dramatic opera tension.',
  },
  dorian: {
    id: 'dorian',
    name: 'Dorian',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    character: 'Minor with a raised sixth — jazz and modal colour.',
  },
  mixolydian: {
    id: 'mixolydian',
    name: 'Mixolydian',
    intervals: [0, 2, 4, 5, 7, 9, 10],
    character: 'Major with a flat seventh — rock and folk.',
  },
  phrygian: {
    id: 'phrygian',
    name: 'Phrygian',
    intervals: [0, 1, 3, 5, 7, 8, 10],
    character: 'Dark Spanish tension — the phonk and metal mode.',
  },
  phrygian_dominant: {
    id: 'phrygian_dominant',
    name: 'Phrygian Dominant',
    intervals: [0, 1, 4, 5, 7, 8, 10],
    character: 'Spanish and Middle-Eastern colour.',
  },
  minor_pentatonic: {
    id: 'minor_pentatonic',
    name: 'Minor Pentatonic',
    intervals: [0, 3, 5, 7, 10],
    character: 'Five notes, no wrong answers.',
  },
  bhairav: {
    id: 'bhairav',
    name: 'Bhairav',
    intervals: [0, 1, 4, 5, 7, 8, 11],
    character: 'Indian raga flavour with a raised seventh.',
  },
};

export const THEORY_SCALE_IDS = Object.keys(THEORY_SCALES) as TheoryScaleId[];

export function getTheoryScale(scale: TheoryScaleId): TheoryScale {
  return THEORY_SCALES[scale] ?? THEORY_SCALES.major;
}

/**
 * MIDI note for a scale degree (`0` = root, `7` = next octave in a seven-note
 * scale, negative values descend). Pentatonic scales use their own size.
 */
export function degreeToMidiTheory(
  rootMidi: number,
  scale: TheoryScaleId,
  degree: number,
): number {
  const { intervals } = getTheoryScale(scale);
  const size = intervals.length;
  const whole = Math.round(degree);
  const octave = Math.floor(whole / size);
  const index = ((whole % size) + size) % size;
  return rootMidi + octave * 12 + (intervals[index] ?? 0);
}

const MODE_TO_THEORY: Record<ScaleMode, TheoryScaleId> = {
  major: 'major',
  minor: 'natural_minor',
  dorian: 'dorian',
  phrygian: 'phrygian',
  mixolydian: 'mixolydian',
  harmonic_minor: 'harmonic_minor',
  minor_pentatonic: 'minor_pentatonic',
  bhairav: 'bhairav',
};

/** The 1.0 ids keep their exact original theory register. */
const LEGACY_ROOT_MIDI: Partial<Record<string, number>> = {
  D_phrygian: 50,
  F_minor: 53,
  A_dorian: 57,
  C_minor_pentatonic: 60,
};

/**
 * Map any legal key id (`root_mode`) onto theory roots and modes. The four 1.0
 * ids keep their historical root MIDI values so old songs sound identical.
 */
export function theoryForLegacyScale(scale: string): {
  rootMidi: number;
  scale: TheoryScaleId;
  label: string;
} {
  const rootToken = scale.split('_')[0];
  const modeToken = scale.slice(scale.indexOf('_') + 1);
  const root = KEY_ROOTS.find((entry) => entry.id === rootToken);
  const mode = KEY_MODES.find((entry) => entry.id === modeToken);
  if (!root || !mode) return { rootMidi: 60, scale: 'major', label: 'C Major' };
  return {
    rootMidi: LEGACY_ROOT_MIDI[scale] ?? 48 + root.pitchClass,
    scale: MODE_TO_THEORY[mode.id],
    label: `${root.id} ${mode.name}`,
  };
}

/** One octave of MIDI notes, root first. */
export function scaleNotes(
  rootMidi: number,
  scale: TheoryScaleId,
  octaves = 1,
): number[] {
  const { intervals } = getTheoryScale(scale);
  const notes: number[] = [];
  for (let octave = 0; octave < Math.max(1, octaves); octave += 1) {
    for (const interval of intervals) notes.push(rootMidi + octave * 12 + interval);
  }
  return notes;
}

/** Snap any MIDI note to the nearest legal note of the scale. */
export function snapToScale(rootMidi: number, scale: TheoryScaleId, midi: number): number {
  const notes = scaleNotes(rootMidi - 12, scale, 6);
  let best = rootMidi;
  let distance = Number.POSITIVE_INFINITY;
  for (const candidate of notes) {
    const next = Math.abs(candidate - midi);
    if (next < distance) {
      distance = next;
      best = candidate;
    }
  }
  return best;
}

export type ChordQuality =
  | 'major'
  | 'minor'
  | 'diminished'
  | 'augmented'
  | 'major7'
  | 'minor7'
  | 'dominant7'
  | 'minor9'
  | 'major9'
  | 'diminished7'
  | 'sus2'
  | 'sus4'
  | 'add9'
  | 'power';

export interface ChordQualityDefinition {
  id: ChordQuality;
  name: string;
  symbol: string;
  intervals: number[];
}

export const CHORD_QUALITIES: Record<ChordQuality, ChordQualityDefinition> = {
  major: { id: 'major', name: 'Major', symbol: '', intervals: [0, 4, 7] },
  minor: { id: 'minor', name: 'Minor', symbol: 'm', intervals: [0, 3, 7] },
  diminished: { id: 'diminished', name: 'Diminished', symbol: 'dim', intervals: [0, 3, 6] },
  augmented: { id: 'augmented', name: 'Augmented', symbol: 'aug', intervals: [0, 4, 8] },
  major7: { id: 'major7', name: 'Major Seventh', symbol: 'maj7', intervals: [0, 4, 7, 11] },
  minor7: { id: 'minor7', name: 'Minor Seventh', symbol: 'm7', intervals: [0, 3, 7, 10] },
  dominant7: { id: 'dominant7', name: 'Dominant Seventh', symbol: '7', intervals: [0, 4, 7, 10] },
  minor9: { id: 'minor9', name: 'Minor Ninth', symbol: 'm9', intervals: [0, 3, 7, 10, 14] },
  major9: { id: 'major9', name: 'Major Ninth', symbol: 'maj9', intervals: [0, 4, 7, 11, 14] },
  diminished7: { id: 'diminished7', name: 'Diminished Seventh', symbol: 'dim7', intervals: [0, 3, 6, 9] },
  sus2: { id: 'sus2', name: 'Suspended Second', symbol: 'sus2', intervals: [0, 2, 7] },
  sus4: { id: 'sus4', name: 'Suspended Fourth', symbol: 'sus4', intervals: [0, 5, 7] },
  add9: { id: 'add9', name: 'Add Nine', symbol: 'add9', intervals: [0, 4, 7, 14] },
  power: { id: 'power', name: 'Power Chord', symbol: '5', intervals: [0, 7, 12] },
};

export const CHORD_QUALITY_IDS = Object.keys(CHORD_QUALITIES) as ChordQuality[];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function midiNoteName(midi: number): string {
  const name = NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12];
  return `${name}${Math.floor(Math.round(midi) / 12) - 1}`;
}

/** Build a chord from a MIDI root, with optional inversion. */
export function buildChord(
  rootMidi: number,
  quality: ChordQuality = 'major',
  inversion = 0,
): number[] {
  const definition = CHORD_QUALITIES[quality] ?? CHORD_QUALITIES.major;
  const notes = definition.intervals.map((interval) => rootMidi + interval);
  const turns = ((Math.round(inversion) % notes.length) + notes.length) % notes.length;
  for (let turn = 0; turn < turns; turn += 1) {
    const first = notes.shift();
    if (first !== undefined) notes.push(first + 12);
  }
  return notes;
}

/** `C4maj7`-style label for editors and agents. */
export function chordLabel(rootMidi: number, quality: ChordQuality): string {
  return `${midiNoteName(rootMidi).replace(/-?\d+$/, '')}${CHORD_QUALITIES[quality]?.symbol ?? ''}`;
}

/**
 * Diatonic triad for a scale degree, with the quality the scale implies.
 * Degree 0 in major is major; in natural minor it is minor, etc.
 */
export function diatonicChord(
  rootMidi: number,
  scale: TheoryScaleId,
  degree: number,
): { root: number; quality: ChordQuality; notes: number[] } {
  const root = degreeToMidiTheory(rootMidi, scale, degree);
  const third = degreeToMidiTheory(rootMidi, scale, degree + 2) - root;
  const fifth = degreeToMidiTheory(rootMidi, scale, degree + 4) - root;
  const quality: ChordQuality =
    third === 4 ? (fifth === 8 ? 'augmented' : 'major') : fifth === 6 ? 'diminished' : 'minor';
  return { root, quality, notes: buildChord(root, quality) };
}

/**
 * v3.8 — smooth voice leading.
 *
 * Place the target chord's pitch classes inside `range` so the total semitone
 * movement from `prevMidi` is as small as possible. Every inversion and octave
 * placement is a candidate, so a I–V–vi–IV in close position stops jumping
 * around in root position and starts moving like a keyboard player's hands.
 *
 * With no previous chord, the voicing closest to the middle of the range wins.
 */
export function voiceLeadChord(
  prevMidi: number[],
  targetChordPitchClasses: number[],
  range: [number, number],
): number[] {
  const [low, high] = [Math.min(range[0], range[1]), Math.max(range[0], range[1])];
  const classes = [...new Set(targetChordPitchClasses.map((value) => ((Math.round(value) % 12) + 12) % 12))]
    .sort((a, b) => a - b);
  if (classes.length === 0) return [];
  if (high - low < classes.length - 1) {
    return classes.map((value) => Math.min(high, Math.max(low, value)));
  }

  const candidates: number[][] = [];
  for (const bassClass of classes) {
    // Rotate so each pitch class can be the lowest note (an inversion).
    const order = [
      ...classes.slice(classes.indexOf(bassClass)),
      ...classes.slice(0, classes.indexOf(bassClass)),
    ];
    for (let start = low + ((bassClass - low) % 12 + 12) % 12; start + 24 <= high + 12; start += 12) {
      const voicing: number[] = [];
      let cursor = start;
      for (const pitchClass of order) {
        let value = cursor + (((pitchClass - cursor) % 12) + 12) % 12;
        while (value < cursor) value += 12;
        voicing.push(value);
        cursor = value + 1;
      }
      if (voicing[0]! < low || voicing[voicing.length - 1]! > high) continue;
      if (voicing[voicing.length - 1]! - voicing[0]! > 24) continue;
      candidates.push(voicing);
    }
  }

  if (candidates.length === 0) {
    // A very narrow range still gets a legal, ordered voicing.
    return classes.map((value, index) => Math.min(high, Math.max(low, low + value + index * 0)));
  }

  const cost = (voicing: number[]): number => {
    if (prevMidi.length === 0) {
      const centre = (low + high) / 2;
      const mean = voicing.reduce((sum, value) => sum + value, 0) / voicing.length;
      return Math.abs(mean - centre) + (voicing[voicing.length - 1]! - voicing[0]!) * 0.5;
    }
    let total = 0;
    for (const value of voicing) {
      total += Math.min(...prevMidi.map((prev) => Math.abs(prev - value)));
    }
    for (const prev of prevMidi) {
      total += Math.min(...voicing.map((value) => Math.abs(prev - value))) * 0.5;
    }
    const movement = Math.abs(
      voicing.reduce((sum, value) => sum + value, 0) / voicing.length -
        prevMidi.reduce((sum, value) => sum + value, 0) / prevMidi.length,
    );
    return total + movement * 0.25;
  };

  return candidates.reduce((best, candidate) =>
    cost(candidate) < cost(best) ? candidate : best,
  );
}

/** Four-chord progression helper for ensembles and agents. */
export function buildProgression(
  rootMidi: number,
  scale: TheoryScaleId,
  degrees: number[],
): Array<{ root: number; quality: ChordQuality; notes: number[] }> {
  return degrees.map((degree) => diatonicChord(rootMidi, scale, degree));
}
