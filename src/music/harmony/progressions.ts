/**
 * PulseDeck v2.6 — harmony library (P2).
 *
 * A progression is a short list of diatonic scale degrees. The compiler turns
 * degrees into real chords in the song's key, so one progression works in every
 * root and mode. Degrees are scale steps (0 = tonic), never semitones.
 */

export interface ProgressionDefinition {
  id: string;
  name: string;
  degrees: number[];
  seventh: boolean;
  note: string;
}

export const PROGRESSIONS: Record<string, ProgressionDefinition> = {
  ii_v_i: {
    id: 'ii_v_i',
    name: 'ii–V–I',
    degrees: [1, 4, 0, 0],
    seventh: true,
    note: 'The jazz cadence: pre-dominant, dominant, home. Sevenths are assumed.',
  },
  pop_axis: {
    id: 'pop_axis',
    name: 'I–V–vi–IV',
    degrees: [0, 4, 5, 3],
    seventh: false,
    note: 'The four-chord pop axis; every bar can carry a different chord.',
  },
  cinematic_climb: {
    id: 'cinematic_climb',
    name: 'I–vi–IV–V climb',
    degrees: [0, 5, 3, 4],
    seventh: false,
    note: 'Slow harmonic rhythm under a cast-driven build.',
  },
  andalusian: {
    id: 'andalusian',
    name: 'Andalusian descent',
    degrees: [0, 5, 4, 3],
    seventh: false,
    note: 'Phrygian-flavoured descent used by metal, flamenco and phonk.',
  },
  blues_twelve: {
    id: 'blues_twelve',
    name: '12-bar blues',
    degrees: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
    seventh: true,
    note: 'One chord per bar; the last bar turns the form around.',
  },
  rock_open: {
    id: 'rock_open',
    name: 'I–IV–V rock',
    degrees: [0, 3, 4, 0],
    seventh: false,
    note: 'Wide, anthemic changes that leave room for a riff.',
  },
  modal_vamp: {
    id: 'modal_vamp',
    name: 'Modal vamp',
    degrees: [0, 0, 5, 5],
    seventh: false,
    note: 'Two chords, long enough to let a groove and a lead carry the song.',
  },
  house_loop: {
    id: 'house_loop',
    name: 'House loop',
    degrees: [0, 5, 3, 4],
    seventh: true,
    note: 'Four-bar loop with sevenths; filters and casts do the arranging.',
  },
  opera_cadence: {
    id: 'opera_cadence',
    name: 'Opera cadence',
    degrees: [0, 3, 4, 0],
    seventh: false,
    note: 'Tonic, subdominant, dominant, home — a sung cadence in any mode.',
  },
  raga_cell: {
    id: 'raga_cell',
    name: 'Raga cell',
    degrees: [0, 1, 4, 0],
    seventh: false,
    note: 'A short modal cell that repeats while melody and percussion develop.',
  },
};

export const PROGRESSION_IDS = Object.keys(PROGRESSIONS);

export function getProgression(id: string): ProgressionDefinition {
  return PROGRESSIONS[id] ?? PROGRESSIONS.pop_axis!;
}
