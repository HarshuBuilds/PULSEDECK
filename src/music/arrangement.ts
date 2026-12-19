/**
 * PulseDeck v3.18 — arrangement intelligence & variation (Phase 4).
 *
 * Pure transforms on `NoteEvent[]`: call-and-response answers, diatonic
 * shifting, contour inversion, rhythmic displacement, thinning, bass/drum
 * variation and section-length fitting. Every transform is deterministic and
 * never mutates its input, so scripts, agents and tests get the same notes.
 */

import { SCALES } from './scales';
import { TICKS_PER_QUARTER, TICKS_PER_STEP, drumVoiceForPitch } from '../types/universal';
import type { NoteEvent } from '../types/universal';
import type { ScaleName } from '../types/studio';

export type SectionVariation = 'repeat' | 'answer' | 'invert' | 'octave' | 'displace' | 'thin';

export const SECTION_VARIATIONS: readonly SectionVariation[] = [
  'repeat',
  'answer',
  'invert',
  'octave',
  'displace',
  'thin',
] as const;

export interface VariationOptions {
  /** Scale used by `diatonicShift` / `answer`; omit for chromatic steps. */
  scale?: ScaleName;
  /** Inversion axis in MIDI pitch; defaults to the phrase mean. */
  anchorPitch?: number;
  /** Inclusive playable range; notes are folded by octaves into it. */
  range?: [number, number];
  /** Ticks in one bar (4/4 = 16 steps). */
  barTicks?: number;
  /** Region length used by rhythmic displacement. */
  spanTicks?: number;
  /** Region start used by rhythmic displacement. */
  startTick?: number;
  /** Scale-degree shift for answer phrases (default +1). */
  degreeShift?: number;
  /** Tick displacement for answer/displace (default one 16th step). */
  shiftTicks?: number;
  /** Prefix for generated note ids (keeps them unique in the channel). */
  idPrefix?: string;
}

const clampPitch = (value: number): number => Math.min(127, Math.max(0, Math.round(value)));

const mod = (value: number, span: number): number => {
  if (span <= 0) return value;
  return ((value % span) + span) % span;
};

function fitRange(pitch: number, range?: [number, number]): number {
  let next = clampPitch(pitch);
  if (!range) return next;
  const [min, max] = range;
  if (min > max) return next;
  while (next < min && next + 12 <= max) next += 12;
  while (next > max && next - 12 >= min) next -= 12;
  return Math.min(max, Math.max(min, next));
}

function rekey(note: NoteEvent, tag: string, index: number): NoteEvent {
  return { ...note, id: `${tag}-${index}-${note.id}` };
}

/** Shift one pitch by scale degrees when a scale is given, else semitones. */
export function shiftPitchDiatonic(
  pitch: number,
  steps: number,
  scale?: ScaleName,
): number {
  if (!scale) return clampPitch(pitch + steps * 2);
  const definition = SCALES[scale];
  if (!definition) return clampPitch(pitch + steps * 2);
  const pcs = definition.intervals;
  const rootPc = ((definition.rootMidi % 12) + 12) % 12;
  const relative = mod(pitch - rootPc, 12);
  let degree = pcs.indexOf(relative);
  if (degree < 0) {
    // Non-diatonic input snaps to the nearest lower scale degree.
    degree = 0;
    for (let index = 0; index < pcs.length; index += 1) {
      if ((pcs[index] ?? 0) <= relative) degree = index;
    }
  }
  const base = pitch - relative;
  const targetDegree = degree + Math.round(steps);
  const octave = Math.floor(targetDegree / pcs.length);
  const index = mod(targetDegree, pcs.length);
  return clampPitch(base + octave * 12 + (pcs[index] ?? 0));
}

/** Shift every note of a phrase by diatonic degrees (or semitones*2 without a scale). */
export function diatonicShift(
  notes: readonly NoteEvent[],
  steps: number,
  options: VariationOptions = {},
): NoteEvent[] {
  const prefix = options.idPrefix ?? 'shift';
  return notes.map((note, index) => ({
    ...note,
    id: `${prefix}-${index}-${note.id}`,
    pitch: note.pitch.map((pitch) =>
      fitRange(shiftPitchDiatonic(pitch, steps, options.scale), options.range),
    ),
  }));
}

/** Mirror the melodic contour around an anchor pitch (default: phrase mean). */
export function contourInversion(
  notes: readonly NoteEvent[],
  options: VariationOptions = {},
): NoteEvent[] {
  const prefix = options.idPrefix ?? 'invert';
  let anchor = options.anchorPitch;
  if (anchor === undefined) {
    let sum = 0;
    let count = 0;
    for (const note of notes) {
      for (const pitch of note.pitch) {
        sum += pitch;
        count += 1;
      }
    }
    anchor = count > 0 ? sum / count : 60;
  }
  const axis = anchor;
  return notes.map((note, index) => ({
    ...note,
    id: `${prefix}-${index}-${note.id}`,
    pitch: note.pitch.map((pitch) => fitRange(Math.round(2 * axis - pitch), options.range)),
  }));
}

/** Rotate note onsets inside a fixed region, preserving durations and order by tick. */
export function displaceRhythm(
  notes: readonly NoteEvent[],
  shiftTicks: number,
  options: VariationOptions = {},
): NoteEvent[] {
  const prefix = options.idPrefix ?? 'displace';
  const start = options.startTick ?? 0;
  const span = options.spanTicks ?? options.barTicks ?? TICKS_PER_QUARTER * 4;
  if (span <= 0) return notes.map((note, index) => rekey(note, prefix, index));
  return notes
    .map((note, index) => {
      const inside = note.tick >= start && note.tick < start + span;
      const tick = inside ? start + mod(note.tick - start + Math.round(shiftTicks), span) : note.tick;
      return { ...rekey(note, prefix, index), tick };
    })
    .sort((a, b) => a.tick - b.tick);
}

/** Keep a deterministic fraction of notes, always keeping the first and last. */
export function thinNotes(
  notes: readonly NoteEvent[],
  keepRatio = 0.7,
  options: VariationOptions = {},
): NoteEvent[] {
  if (notes.length <= 2) return notes.map((note, index) => rekey(note, options.idPrefix ?? 'thin', index));
  const ratio = Math.min(1, Math.max(0.1, keepRatio));
  const prefix = options.idPrefix ?? 'thin';
  return notes
    .filter((_, index) => {
      if (index === 0 || index === notes.length - 1) return true;
      const rank = (index * 0.61803398875) % 1;
      return rank < ratio;
    })
    .map((note, index) => rekey(note, prefix, index));
}

/**
 * Build a response phrase for a call: inverted contour, diatonic shift and a
 * small rhythmic displacement into the answer half of the region. The result
 * always differs from the call when the call has any notes.
 */
export function answerPhrase(
  call: readonly NoteEvent[],
  options: VariationOptions = {},
): NoteEvent[] {
  if (call.length === 0) return [];
  const barTicks = options.barTicks ?? TICKS_PER_QUARTER * 4;
  const spanTicks = options.spanTicks ?? barTicks;
  const startTick = options.startTick ?? 0;
  const shiftTicks = options.shiftTicks ?? Math.max(TICKS_PER_STEP, Math.round(spanTicks / 8));
  const prefix = options.idPrefix ?? 'answer';

  const inverted = contourInversion(call, {
    anchorPitch: options.anchorPitch,
    range: options.range,
    idPrefix: `${prefix}-inv`,
  });
  const shifted = diatonicShift(inverted, options.degreeShift ?? 1, {
    scale: options.scale,
    range: options.range,
    idPrefix: `${prefix}-deg`,
  });
  const displaced = displaceRhythm(shifted, shiftTicks, {
    startTick,
    spanTicks,
    idPrefix: prefix,
  });

  // Slightly softer, with a lifted final note so the answer reads as a reply.
  const answer = displaced.map((note, index) => {
    const last = index === displaced.length - 1;
    return {
      ...note,
      velocity: note.velocity.map((value) =>
        Number(Math.min(1, Math.max(0.05, value * (last ? 1.04 : 0.94))).toFixed(3)),
      ),
    };
  });

  const same = answer.length === call.length && answer.every((note, index) => {
    const original = call[index]!;
    return note.tick === original.tick && note.pitch.join() === original.pitch.join();
  });
  if (same) {
    return displaceRhythm(answer, TICKS_PER_STEP, {
      startTick,
      spanTicks,
      idPrefix: `${prefix}-b`,
    });
  }
  return answer;
}

/** Bass variation: keep the low anchor register, move inner notes diatonically. */
export function varyBassline(
  notes: readonly NoteEvent[],
  options: VariationOptions = {},
): NoteEvent[] {
  const barTicks = options.barTicks ?? TICKS_PER_QUARTER * 4;
  const startTick = options.startTick ?? 0;
  const range = options.range ?? [24, 55];
  return notes.map((note, index) => {
    const onDownbeat = mod(note.tick - startTick, Math.max(1, Math.round(barTicks / 4))) === 0;
    const pitch = note.pitch.map((value, voice) =>
      fitRange(
        onDownbeat && voice === 0
          ? value
          : shiftPitchDiatonic(value, options.degreeShift ?? (index % 2 === 0 ? 2 : 4), options.scale),
        range,
      ),
    );
    return { ...rekey(note, options.idPrefix ?? 'bass-var', index), pitch };
  });
}

/** Drum variation: keep kicks grounded, thin ghost hats and nudge off-beat hats. */
export function varyDrums(
  notes: readonly NoteEvent[],
  options: VariationOptions = {},
): NoteEvent[] {
  const barTicks = options.barTicks ?? TICKS_PER_QUARTER * 4;
  const spanTicks = options.spanTicks ?? barTicks;
  const startTick = options.startTick ?? 0;
  const prefix = options.idPrefix ?? 'drum-var';
  const out: NoteEvent[] = [];
  let offbeatCount = 0;
  for (const note of notes) {
    const voice = drumVoiceForPitch(note.pitch[0] ?? 36);
    const isKick = voice === 'kick';
    if (isKick) {
      out.push(note);
      continue;
    }
    offbeatCount += 1;
    // Drop every fifth non-kick hit so the groove breathes.
    if (offbeatCount % 5 === 0) continue;
    const nudge = offbeatCount % 2 === 0 ? TICKS_PER_STEP : 0;
    const inside = note.tick >= startTick && note.tick < startTick + spanTicks;
    const tick = inside
      ? startTick + mod(note.tick - startTick + nudge, Math.max(TICKS_PER_STEP, spanTicks))
      : note.tick;
    out.push({ ...note, tick, velocity: note.velocity.map((value) => Number((value * 0.92).toFixed(3))) });
  }
  return out
    .sort((a, b) => a.tick - b.tick)
    .map((note, index) => rekey(note, prefix, index));
}

/** Apply one named variation to a lane. */
export function varyLane(
  notes: readonly NoteEvent[],
  variation: SectionVariation,
  options: VariationOptions = {},
): NoteEvent[] {
  const prefix = `${options.idPrefix ?? 'vary'}-${variation}`;
  switch (variation) {
    case 'repeat':
      return notes.map((note, index) => rekey(note, prefix, index));
    case 'answer':
      return answerPhrase(notes, { ...options, idPrefix: prefix });
    case 'invert':
      return contourInversion(notes, { ...options, idPrefix: prefix });
    case 'octave': {
      const range = options.range;
      return notes.map((note, index) => ({
        ...rekey(note, prefix, index),
        pitch: note.pitch.map((pitch) => fitRange(pitch + 12, range)),
      }));
    }
    case 'displace':
      return displaceRhythm(notes, options.shiftTicks ?? TICKS_PER_STEP, {
        ...options,
        idPrefix: prefix,
      });
    case 'thin':
      return thinNotes(notes, 0.7, { ...options, idPrefix: prefix });
    default:
      return notes.map((note, index) => rekey(note, prefix, index));
  }
}

/**
 * Fit notes into a section window. `trim` drops overflow notes; `tile` repeats
 * the phrase when the section is longer than the material. Output ticks are
 * absolute and sorted.
 */
export function fitSectionLength(
  notes: readonly NoteEvent[],
  startTick: number,
  barTicks: number,
  bars: number,
  mode: 'trim' | 'tile' = 'trim',
): NoteEvent[] {
  const endTick = startTick + bars * barTicks;
  const inside = notes.filter((note) => note.tick >= startTick && note.tick < endTick);
  if (mode === 'trim' || inside.length === 0) return [...inside].sort((a, b) => a.tick - b.tick);

  const firstTick = Math.min(...inside.map((note) => note.tick));
  const last = inside.reduce(
    (max, note) => Math.max(max, note.tick + Math.max(TICKS_PER_STEP, note.durationTicks)),
    firstTick + 1,
  );
  const materialSpan = Math.max(TICKS_PER_STEP, last - firstTick);
  const out: NoteEvent[] = [];
  let copy = 0;
  for (let base = firstTick; base < endTick; base += materialSpan) {
    for (const note of inside) {
      const tick = note.tick - firstTick + base;
      if (tick < startTick || tick >= endTick) continue;
      out.push(
        copy === 0
          ? note
          : {
              ...note,
              id: `${note.id}-tile-${copy}`,
              tick,
            },
      );
    }
    copy += 1;
  }
  return out.sort((a, b) => a.tick - b.tick);
}

/**
 * Pick a deterministic section variation plan from section energies:
 * state on the first section, answer/invert in the middle, lift on peaks,
 * thin on quiet blocks.
 */
export function sectionTransformPlan(energies: readonly number[]): SectionVariation[] {
  return energies.map((energy, index) => {
    if (index === 0) return 'repeat';
    if (energy >= 0.85) return index % 2 === 0 ? 'answer' : 'octave';
    if (energy <= 0.55) return 'thin';
    return index % 2 === 0 ? 'answer' : 'invert';
  });
}

/** Two-bar-window feature vector: onset rhythm + pitch-class histogram. */
function phraseFeatures(
  notes: readonly NoteEvent[],
  startTick: number,
  barTicks: number,
  bars: number,
): { rhythm: number[]; pcs: number[] } {
  const stepsPerBar = Math.max(1, Math.round(barTicks / TICKS_PER_STEP));
  const totalSteps = stepsPerBar * bars;
  const rhythm = new Array<number>(totalSteps).fill(0);
  const pcs = new Array<number>(12).fill(0);
  const endTick = startTick + bars * barTicks;
  for (const note of notes) {
    if (note.tick < startTick || note.tick >= endTick) continue;
    const step = Math.floor((note.tick - startTick) / TICKS_PER_STEP);
    if (step >= 0 && step < totalSteps) {
      rhythm[step] = Math.max(rhythm[step] ?? 0, Math.max(...note.velocity));
    }
    for (const pitch of note.pitch) {
      pcs[mod(Math.round(pitch), 12)] = (pcs[mod(Math.round(pitch), 12)] ?? 0) + 1;
    }
  }
  return { rhythm, pcs };
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const x = a[index] ?? 0;
    const y = b[index] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 && normB === 0) return 0;
  if (normA === 0 || normB === 0) return 0;
  return dot / Math.sqrt(normA * normB);
}

/**
 * Adjacent 4-bar window similarity per lane (rhythm + pitch-class features),
 * averaged into one 0…1 `repeatSimilarity`. Tiled bars score near 1; varied
 * sections score lower. Returns 0 when there are fewer than two windows.
 */
export function laneRepeatSimilarity(
  notes: readonly NoteEvent[],
  barTicks: number,
  windowBars = 4,
): number {
  const totalBars = notes.length > 0
    ? Math.max(...notes.map((note) => Math.floor(note.tick / Math.max(1, barTicks)))) + 1
    : 0;
  if (totalBars < windowBars * 2) return 0;
  const windows = Math.floor(totalBars / windowBars);
  const features = Array.from({ length: windows }, (_, index) =>
    phraseFeatures(notes, index * windowBars * barTicks, barTicks, windowBars),
  );
  let sum = 0;
  let pairs = 0;
  for (let index = 0; index + 1 < features.length; index += 1) {
    const a = features[index]!;
    const b = features[index + 1]!;
    const similarity = cosine(a.rhythm, b.rhythm) * 0.5 + cosine(a.pcs, b.pcs) * 0.5;
    sum += similarity;
    pairs += 1;
  }
  return pairs > 0 ? sum / pairs : 0;
}
