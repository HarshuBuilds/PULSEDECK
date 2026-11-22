import type { ScaleMode, ScaleName, ScaleRoot } from '../types/studio';
import type { PitchClass } from '../types/universal';

const A4_HZ = 440;
const A4_MIDI = 69;

/**
 * Degrees the deck can address: two octaves of sub-bass below the root
 * (-14 ≈ 18 Hz on D Phrygian) up to two octaves above it. Anything outside
 * the table is still resolved by the same formula, so agents can never emit a
 * silent or NaN frequency.
 */
export const DEGREE_RANGE = { min: -14, max: 14 } as const;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export interface ScaleDefinition {
  id: ScaleName;
  label: string;
  /** Scientific pitch name of the root the degree table is anchored to. */
  rootLabel: string;
  rootMidi: number;
  /** Semitone offsets for one octave, starting on the root. */
  intervals: number[];
  character: string;
}

export interface KeyRootDefinition {
  id: ScaleRoot;
  /** Pitch-class index, C = 0. */
  pitchClass: number;
}

/**
 * The twelve legal roots. Root octaves sit in bass territory on purpose, so
 * every key shares the same register the four 1.0 decks used (C2 = 36).
 */
export const KEY_ROOTS: readonly KeyRootDefinition[] = [
  { id: 'C', pitchClass: 0 },
  { id: 'C#', pitchClass: 1 },
  { id: 'D', pitchClass: 2 },
  { id: 'D#', pitchClass: 3 },
  { id: 'E', pitchClass: 4 },
  { id: 'F', pitchClass: 5 },
  { id: 'F#', pitchClass: 6 },
  { id: 'G', pitchClass: 7 },
  { id: 'G#', pitchClass: 8 },
  { id: 'A', pitchClass: 9 },
  { id: 'A#', pitchClass: 10 },
  { id: 'B', pitchClass: 11 },
];

export interface KeyModeDefinition {
  id: ScaleMode;
  name: string;
  intervals: number[];
  character: string;
}

/** Eight modes, including the four the 1.0 deck shipped. */
export const KEY_MODES: readonly KeyModeDefinition[] = [
  {
    id: 'major',
    name: 'Major',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    character: 'Bright and resolved — the classical home key.',
  },
  {
    id: 'minor',
    name: 'Minor',
    intervals: [0, 2, 3, 5, 7, 8, 10],
    character: 'Warm natural minor — dusty loop and tape saturation territory.',
  },
  {
    id: 'dorian',
    name: 'Dorian',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    character: 'Minor with a raised sixth — neon, optimistic synthwave.',
  },
  {
    id: 'phrygian',
    name: 'Phrygian',
    intervals: [0, 1, 3, 5, 7, 8, 10],
    character: 'Flattened second over a minor third — the dark phonk engine.',
  },
  {
    id: 'mixolydian',
    name: 'Mixolydian',
    intervals: [0, 2, 4, 5, 7, 9, 10],
    character: 'Major with a flat seventh — rock, folk and modal funk.',
  },
  {
    id: 'harmonic_minor',
    name: 'Harmonic Minor',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    character: 'Raised seventh — dramatic opera and metal tension.',
  },
  {
    id: 'minor_pentatonic',
    name: 'Minor Pentatonic',
    intervals: [0, 3, 5, 7, 10],
    character: 'Five notes, zero wrong answers — safe mutation space.',
  },
  {
    id: 'bhairav',
    name: 'Bhairav',
    intervals: [0, 1, 4, 5, 7, 8, 11],
    character: 'Indian raga flavour with a raised seventh.',
  },
];

/** Original 1.0 character lines, preserved verbatim for docs and DNA copy. */
const LEGACY_CHARACTER: Partial<Record<ScaleName, string>> = {
  D_phrygian: 'Flattened second over a minor third — the dark phonk engine.',
  F_minor: 'Warm natural minor — dusty loop and tape saturation territory.',
  A_dorian: 'Minor with a raised sixth — neon, optimistic synthwave.',
  C_minor_pentatonic: 'Five notes, zero wrong answers — safe mutation space.',
};

const ROOT_BASE_MIDI = 36;

/** Every legal key id, `root_mode`, in root-major order. */
export const KEY_IDS: readonly ScaleName[] = KEY_ROOTS.flatMap((root) =>
  KEY_MODES.map((mode) => `${root.id}_${mode.id}` as ScaleName),
);

const buildScale = (root: KeyRootDefinition, mode: KeyModeDefinition): ScaleDefinition => {
  const id = `${root.id}_${mode.id}` as ScaleName;
  return {
    id,
    label: `${root.id} ${mode.name}`,
    rootLabel: `${root.id}2`,
    rootMidi: ROOT_BASE_MIDI + root.pitchClass,
    intervals: [...mode.intervals],
    character: LEGACY_CHARACTER[id] ?? mode.character,
  };
};

/**
 * Every legal key. The four 1.0 ids (D_phrygian, F_minor, A_dorian,
 * C_minor_pentatonic) are members of this table with identical root MIDI,
 * intervals and labels, so old projects keep their exact frequencies.
 */
export const SCALES = Object.fromEntries(
  KEY_ROOTS.flatMap((root) => KEY_MODES.map((mode) => [buildScale(root, mode).id, buildScale(root, mode)])),
) as Record<ScaleName, ScaleDefinition>;

/** Equal-temperament Hz for any MIDI note. */
export function midiToHz(midi: number): number {
  return A4_HZ * 2 ** ((midi - A4_MIDI) / 12);
}

/** Scientific pitch name for any MIDI note (e.g. 38 → "D2"). */
export function midiToNoteName(midi: number): string {
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}

/**
 * Scale degree → MIDI note. Degree 0 is the root, degree 7 is the root one
 * octave up, degree -1 is the last note of the octave below, etc.
 */
export function degreeToMidi(scale: ScaleName, degree: number): number {
  if (!Number.isFinite(degree)) {
    throw new RangeError(`Scale degree must be a finite number, received ${String(degree)}`);
  }

  const def = SCALES[scale];
  const size = def.intervals.length;
  const whole = Math.round(degree);
  const octave = Math.floor(whole / size);
  const index = ((whole % size) + size) % size;

  return def.rootMidi + octave * 12 + def.intervals[index];
}

const roundHz = (hz: number): number => Math.round(hz * 10_000) / 10_000;

/** Build the exact-Hz lookup table for every legal degree of a scale. */
function buildDegreeTable(scale: ScaleName): Record<number, number> {
  const table: Record<number, number> = {};
  for (let degree = DEGREE_RANGE.min; degree <= DEGREE_RANGE.max; degree += 1) {
    table[degree] = roundHz(midiToHz(degreeToMidi(scale, degree)));
  }
  return table;
}

/**
 * Precomputed frequency tables. This is the table the sequencer, the pad
 * voicing and the agent bridge all read from, so no caller ever has to
 * re-derive (or fudge) a frequency.
 */
export const SCALE_FREQUENCIES = Object.fromEntries(
  KEY_IDS.map((id) => [id, buildDegreeTable(id)]),
) as Record<ScaleName, Record<number, number>>;

export function getScale(scale: ScaleName): ScaleDefinition {
  return SCALES[scale] ?? SCALES.C_major;
}

/** Exact Hz for a scale degree, cached for the documented table range. */
export function degreeToHz(scale: ScaleName, degree: number): number {
  if (!Number.isFinite(degree)) {
    throw new RangeError(`Scale degree must be a finite number, received ${String(degree)}`);
  }

  const whole = Math.round(degree);
  const cached = SCALE_FREQUENCIES[scale]?.[whole];
  if (cached !== undefined) return cached;

  return roundHz(midiToHz(degreeToMidi(scale, degree)));
}

/** Note name for a scale degree (e.g. A Dorian degree 7 → "A3"). */
export function degreeToNoteName(scale: ScaleName, degree: number): string {
  return midiToNoteName(degreeToMidi(scale, degree));
}

/** One octave of the scale as exact Hz values, root first. */
export function scaleOctave(scale: ScaleName, octave = 0): number[] {
  const def = SCALES[scale] ?? SCALES.C_major;
  return def.intervals.map((_, index) => degreeToHz(scale, octave * def.intervals.length + index));
}

/** Pitch-class name of a key (e.g. "F#_minor" → "F#"). */
export function keyTonic(scale: ScaleName): PitchClass {
  return (SCALES[scale] ?? SCALES.C_major).rootLabel.replace(/-?\d+$/, '') as PitchClass;
}

/** Root id of a key (e.g. "F#_minor" → "F#"). */
export function keyRoot(scale: ScaleName): ScaleRoot {
  return scale.split('_')[0] as ScaleRoot;
}

/** Mode id of a key (e.g. "F#_minor" → "minor"). */
export function keyMode(scale: ScaleName): ScaleMode {
  return scale.slice(scale.indexOf('_') + 1) as ScaleMode;
}
