/**
 * PulseDeck v3.10 — smooth voice-led chord voicings (phase 3).
 *
 * Root-position chords move every voice in parallel, which is why generative
 * progressions can sound blocky. `voiceLeadChord` searches the inversions and
 * octaves inside a register and keeps the voicing whose voices move least from
 * the previous chord, holding common tones exactly where they are.
 *
 * Pure maths only — no audio nodes, no state — so it is unit-tested directly.
 */

/** Pitch class 0–11 of a MIDI note. */
export function pitchClassOf(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

/** MIDI note at or above `lowest` that carries `pitchClass`. */
function firstAtOrAbove(pitchClass: number, lowest: number): number {
  const pc = ((Math.round(pitchClass) % 12) + 12) % 12;
  return Math.ceil((lowest - pc) / 12) * 12 + pc;
}

/** Every legal placement of a pitch class inside a register, ascending. */
function placements(pitchClass: number, range: [number, number]): number[] {
  const [low, high] = range;
  const notes: number[] = [];
  for (let midi = firstAtOrAbove(pitchClass, low); midi <= high; midi += 12) notes.push(midi);
  return notes;
}

/** Penalty for muddy close-position 2nd clusters in lower/mid registers (< C4). */
function mudPenalty(candidate: number[]): number {
  let penalty = 0;
  for (let index = 1; index < candidate.length; index += 1) {
    const low = candidate[index - 1]!;
    const interval = candidate[index]! - low;
    if (low < 60 && interval <= 2) {
      penalty += interval === 1 ? (low < 54 ? 8 : 5) : low < 54 ? 5 : 3;
    }
  }
  return penalty;
}

/**
 * Distance a candidate voicing has to travel from the previous chord.
 * Voices are matched low-to-high, the standard voice-leading metric, so one
 * voice cannot "cover" a big jump and hide the movement of another.
 */
function movementCost(candidate: number[], previous: number[]): number {
  const next = [...candidate].sort((a, b) => a - b);
  const target = [...previous].sort((a, b) => a - b);
  const voices = Math.max(next.length, target.length);
  let cost = 0;
  for (let index = 0; index < voices; index += 1) {
    const note = next[Math.min(index, next.length - 1)]!;
    const old = target[Math.min(index, target.length - 1)]!;
    cost += Math.abs(note - old);
  }
  // Small penalty for spreading the chord over more than two octaves.
  const spread = next[next.length - 1]! - next[0]!;
  return cost + Math.max(0, spread - 24) * 0.25 + mudPenalty(next);
}

/** Cost of a first chord: sit near the middle of the register without spreading. */
function centredCost(candidate: number[], centre: number): number {
  const distance = candidate.reduce((sum, note) => sum + Math.abs(note - centre), 0);
  const spread = candidate[candidate.length - 1]! - candidate[0]!;
  return distance + spread * 0.4 + mudPenalty(candidate);
}

/**
 * Voice-lead a chord.
 *
 * `previousMidi` is the sounding voicing (or null for the first chord),
 * `nextPitchClasses` is the harmony as pitch classes (0–11), and `range` is the
 * instrument's comfortable register. Returns ascending MIDI notes.
 */
export function voiceLeadChord(
  previousMidi: number[] | null,
  nextPitchClasses: number[],
  range: [number, number] = [48, 84],
): number[] {
  // An empty "previous" means nothing is sounding: score the first chord by how
  // centred it sits. (An empty array would otherwise score as movement to no
  // notes at all, which no candidate can beat.)
  const previous = previousMidi && previousMidi.length > 0 ? previousMidi : null;
  const [low, high] = [Math.round(range[0]), Math.round(range[1])];
  const classes = nextPitchClasses
    .map((value) => pitchClassOf(value))
    .filter((value, index, all) => all.indexOf(value) === index)
    .sort((a, b) => a - b); // A ninth belongs between root and third in close position.
  if (classes.length === 0) return previous ? [...previous] : [];

  let best: number[] | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  const centre = (low + high) / 2;

  const walk = (options: number[][], index: number, current: number[]): void => {
    if (index === options.length) {
      const cost = previous ? movementCost(current, previous) : centredCost(current, centre);
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = [...current];
      }
      return;
    }

    for (const note of options[index]!) {
      if (current.length > 0 && note <= current[current.length - 1]!) continue;
      current.push(note);
      walk(options, index + 1, current);
      current.pop();
    }
  };

  // Every rotation lets a different chord tone be the bass note, so the search
  // covers all inversions as well as the octave placements.
  for (let rotation = 0; rotation < classes.length; rotation += 1) {
    const order = [...classes.slice(rotation), ...classes.slice(0, rotation)];
    const options = order.map((pitchClass) => placements(pitchClass, [low, high]));
    if (options.some((list) => list.length === 0)) continue;
    walk(options, 0, []);
  }

  return best ?? (previous ? [...previous] : []);
}
