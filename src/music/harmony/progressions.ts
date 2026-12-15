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
  /** v3.8 — put this scale degree in the bass instead of the chord root. */
  slashBassDegree?: number;
  /** v3.8 — 1 or 2 chords per bar (the harmonic rhythm this progression wants). */
  harmonicRhythm?: 1 | 2;
  /** v3.8 — degrees voiced from the parallel mode for a borrowed colour. */
  borrowedDegrees?: number[];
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
  // v3.8 — harmonic colour: pedal bass, a faster rhythm and a borrowed bVII.
  pop_pedal: {
    id: 'pop_pedal',
    name: 'Pop pedal (I–IV–V over pedal)',
    degrees: [0, 3, 4, 0],
    seventh: false,
    slashBassDegree: 0,
    harmonicRhythm: 1,
    note: 'The tonic in the bass under moving chords — modern pop and gospel.',
  },
  jazz_backdoor: {
    id: 'jazz_backdoor',
    name: 'Backdoor ii–V',
    degrees: [5, 1, 4, 0],
    seventh: true,
    harmonicRhythm: 1,
    borrowedDegrees: [5],
    note: 'A flat-seven approach into the tonic — warm jazz and neo soul colour.',
  },
  pop_borrowed: {
    id: 'pop_borrowed',
    name: 'Borrowed bVII–I',
    degrees: [0, 3, 6, 0],
    seventh: false,
    harmonicRhythm: 2,
    borrowedDegrees: [6],
    note: 'A borrowed flat-seven chord resolves home with a cinematic lift.',
  },
  cinematic_pedal: {
    id: 'cinematic_pedal',
    name: 'Cinematic pedal climb',
    degrees: [0, 5, 3, 4],
    seventh: false,
    slashBassDegree: 0,
    harmonicRhythm: 1,
    note: 'Slow climb over a held tonic pedal for a trailer-style build.',
  },
};

export const PROGRESSION_IDS = Object.keys(PROGRESSIONS);

/** Colour a written root-position chord without replacing its harmonic rhythm. */
export function colourChord(
  pitches: number[], progression: ProgressionDefinition, bar: number, inKey: (pitch: number) => boolean,
): number[] {
  const root = pitches[0]!;
  const third = pitches[1]! - root;
  if (pitches.length < 3 || (third !== 3 && third !== 4)) return pitches;
  const fifthOrSeventh = pitches[2]! - root;
  const isTriad = fifthOrSeventh === 7;
  const isShell = pitches.length === 3 && (fifthOrSeventh === 10 || fifthOrSeventh === 11);
  if (!isTriad && !isShell) return pitches;

  const chord = [...pitches];
  if (isShell) {
    if (!progression.seventh) return pitches;
    if (inKey(root + 7)) chord.splice(2, 0, root + 7);
    if (bar % 2 === 0 && inKey(root + 14)) chord.push(root + 14);
    return chord;
  }

  if (progression.seventh) {
    const seventh = [10, 11].find(interval => inKey(root + interval));
    if (chord.length === 3 && seventh) chord.push(root + seventh);
    if (chord.length === 4 && bar % 2 === 0 && inKey(root + 14)) chord.push(root + 14);
  } else if (chord.length === 3 && bar % 2 === 1) {
    const suspension = bar % 4 === 1 ? 2 : 5;
    if (inKey(root + suspension)) chord[1] = root + suspension;
  }
  return chord;
}

export function getProgression(id: string): ProgressionDefinition {
  return PROGRESSIONS[id] ?? PROGRESSIONS.pop_axis!;
}

/** v3.8 — the harmonic rhythm a progression asks for (default one chord/bar). */
export function progressionHarmony(progression: ProgressionDefinition): {
  chordsPerBar: 1 | 2 | 4;
  slashBassDegree?: number;
  borrowedDegrees?: number[];
} {
  return {
    chordsPerBar: progression.harmonicRhythm === 2 ? 2 : 1,
    ...(progression.slashBassDegree !== undefined
      ? { slashBassDegree: progression.slashBassDegree }
      : {}),
    ...(progression.borrowedDegrees && progression.borrowedDegrees.length > 0
      ? { borrowedDegrees: [...progression.borrowedDegrees] }
      : {}),
  };
}
