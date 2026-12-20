/**
 * PulseDeck v3.18 — reference-guided composition (Phase 9).
 *
 * Turns a user-owned Standard MIDI File into a small local guide: melody
 * contour, rhythm motif and per-bar chord roots. Pure and deterministic:
 * the same MIDI bytes always produce the same guide. Audio reference
 * transcription is intentionally out of scope.
 */

import {
  TICKS_PER_QUARTER,
  ticksPerBar,
  type NoteEvent,
  type TimeSignature,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';
import {
  parseMidiFile,
  type ImportedMidiNote,
  type ParsedMidi,
} from '../audio/midiImporter';

export interface ReferenceGuideNote {
  tick: number;
  durationTicks: number;
  pitch: number;
  velocity: number;
}

export interface ReferenceGuideChordRoot {
  bar: number;
  tick: number;
  rootPitchClass: number;
}

export interface ReferenceGuide {
  sourceName?: string;
  bpm: number;
  timeSignature: string;
  /** Ticks per bar on PulseDeck's 960-per-quarter grid. */
  ticksPerBar: number;
  bars: number;
  totalTicks: number;
  melody: ReferenceGuideNote[];
  chordRoots: ReferenceGuideChordRoot[];
}

export interface ReferenceContour {
  /** Semitone intervals between consecutive melody notes (transposition invariant). */
  intervals: number[];
  /** Normalised note durations and onset fractions (rhythm motif). */
  rhythm: { onset: number; duration: number }[];
}

export interface ReferenceEvaluation {
  alignment: number;
  coverage: number;
  contour: number;
  rhythm: number;
  pass: boolean;
  reasons: string[];
}

export const REFERENCE_MIN_ALIGNMENT = 0.5;
export const REFERENCE_MIN_COVERAGE = 0.5;

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

function meterOf(parsed: ParsedMidi): TimeSignature {
  const numerator = parsed.timeSignature.numerator;
  const denominator = parsed.timeSignature.denominator;
  if (numerator === 3 && denominator === 4) return '3/4';
  if (numerator === 6 && denominator === 8) return '6/8';
  return '4/4';
}

function averagePitch(notes: readonly ImportedMidiNote[]): number {
  if (notes.length === 0) return 0;
  return notes.reduce((sum, note) => sum + note.pitch, 0) / notes.length;
}

/** Build a guide from an already-parsed MIDI file. */
export function buildReferenceGuideFromParsed(
  parsed: ParsedMidi,
  sourceName?: string,
): ReferenceGuide {
  const meter = meterOf(parsed);
  const barTicks = ticksPerBar(meter);
  const endTick = Math.max(barTicks, parsed.endTick);
  const bars = Math.max(1, Math.ceil(endTick / barTicks));
  const pitched = parsed.tracks.filter((track) => track.channel !== 9 && track.notes.length > 0);

  let melodyNotes: ImportedMidiNote[] = [];
  if (pitched.length > 0) {
    const maxCount = Math.max(...pitched.map((track) => track.notes.length));
    const candidates = pitched.filter((track) => track.notes.length >= Math.max(2, maxCount * 0.3));
    const chosen = [...candidates].sort(
      (a, b) => averagePitch(b.notes) - averagePitch(a.notes) || b.notes.length - a.notes.length,
    )[0]!;
    melodyNotes = chosen.notes;
  }
  const melody: ReferenceGuideNote[] = [...melodyNotes]
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch)
    .map((note) => ({
      tick: Math.max(0, Math.round(note.tick)),
      durationTicks: Math.max(TICKS_PER_QUARTER / 8, Math.round(note.durationTicks)),
      pitch: Math.min(127, Math.max(0, Math.round(note.pitch))),
      velocity:
        note.velocity > 1
          ? Math.min(1, Math.max(0.05, round3(note.velocity / 127)))
          : Math.min(1, Math.max(0.05, round3(note.velocity))),
    }));

  // Per-bar chord roots from every pitched track, weighting low notes and length.
  const chordRoots: ReferenceGuideChordRoot[] = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const start = bar * barTicks;
    const end = start + barTicks;
    const weights = new Array<number>(12).fill(0);
    let any = false;
    for (const track of pitched) {
      for (const note of track.notes) {
        if (note.tick < start || note.tick >= end) continue;
        any = true;
        const pc = ((note.pitch % 12) + 12) % 12;
        const lowBoost = note.pitch < 55 ? 2 : note.pitch < 64 ? 1.3 : 1;
        const lengthBoost = 1 + Math.min(1, note.durationTicks / barTicks);
        weights[pc]! += lowBoost * lengthBoost;
      }
    }
    if (!any) continue;
    let bestPc = 0;
    let bestWeight = -1;
    for (let pc = 0; pc < 12; pc += 1) {
      if (weights[pc]! > bestWeight) {
        bestWeight = weights[pc]!;
        bestPc = pc;
      }
    }
    chordRoots.push({ bar, tick: start, rootPitchClass: bestPc });
  }

  return {
    ...(sourceName ? { sourceName } : {}),
    bpm: parsed.bpm,
    timeSignature: meter,
    ticksPerBar: barTicks,
    bars,
    totalTicks: bars * barTicks,
    melody,
    chordRoots,
  };
}

/** Build a guide directly from Standard MIDI File bytes. */
export function buildReferenceGuideFromMidi(
  input: Uint8Array | ArrayBuffer,
  sourceName?: string,
): ReferenceGuide {
  return buildReferenceGuideFromParsed(parseMidiFile(input), sourceName);
}

/** Transposition-invariant contour + rhythm motif of the guide's first 16 notes. */
export function guideContour(guide: ReferenceGuide): ReferenceContour {
  const motif = [...guide.melody].sort((a, b) => a.tick - b.tick).slice(0, 16);
  const intervals: number[] = [];
  for (let index = 1; index < motif.length; index += 1) {
    intervals.push(motif[index]!.pitch - motif[index - 1]!.pitch);
  }
  const span = Math.max(1, guide.totalTicks);
  return {
    intervals,
    rhythm: motif.map((note) => ({
      onset: round3(note.tick / span),
      duration: round3(note.durationTicks / span),
    })),
  };
}

/** Shift every pitch by semitones; contour and rhythm stay identical. */
export function transposeGuide(guide: ReferenceGuide, semitones: number): ReferenceGuide {
  const shift = Math.round(semitones);
  return {
    ...guide,
    melody: guide.melody.map((note) => ({
      ...note,
      pitch: Math.min(127, Math.max(0, note.pitch + shift)),
    })),
    chordRoots: guide.chordRoots.map((root) => ({
      ...root,
      rootPitchClass: ((root.rootPitchClass + shift) % 12 + 12) % 12,
    })),
  };
}

/** Pick the project's primary melody channel (or busiest pitched channel). */
function findMelodyChannel(project: UniversalProject): TrackChannel | null {
  const pitched = project.tracks.filter(
    (channel) =>
      channel.role !== 'drums' &&
      channel.role !== 'percussion' &&
      !/drum|kit/i.test(channel.instrumentId) &&
      channel.notes.length > 0,
  );
  if (pitched.length === 0) return null;
  const melodies = pitched.filter((channel) => channel.role === 'melody');
  const pool = melodies.length > 0 ? melodies : pitched;
  return [...pool].sort((a, b) => b.notes.length - a.notes.length || a.id.localeCompare(b.id))[0] ?? null;
}

function flatMelodyNotes(project: UniversalProject): Array<{ tick: number; durationTicks: number; pitch: number }> {
  const channel = findMelodyChannel(project);
  if (!channel) return [];
  const notes: Array<{ tick: number; durationTicks: number; pitch: number }> = [];
  for (const note of channel.notes) {
    const pitch = note.pitch.length > 0 ? Math.max(...note.pitch) : 60;
    notes.push({ tick: note.tick, durationTicks: note.durationTicks, pitch });
  }
  return notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
}

/**
 * Compare a project's melody against the guide: contour similarity (0…1),
 * onset coverage (0…1), combined alignment and gate pass/fail.
 */
export function evaluateReferenceGuide(
  project: UniversalProject,
  guide: ReferenceGuide,
): ReferenceEvaluation {
  const reasons: string[] = [];
  const motif = [...guide.melody].sort((a, b) => a.tick - b.tick).slice(0, 16);
  if (motif.length === 0) {
    return { alignment: 0, coverage: 0, contour: 0, rhythm: 0, pass: false, reasons: ['Guide has no melody notes.'] };
  }
  const projectNotes = flatMelodyNotes(project);
  if (projectNotes.length === 0) {
    return { alignment: 0, coverage: 0, contour: 0, rhythm: 0, pass: false, reasons: ['Project has no melody notes to align.'] };
  }

  const projectBarTicks = ticksPerBar(project.musical.timeSignature);
  const scale = projectBarTicks / Math.max(1, guide.ticksPerBar);
  const mapped = motif.map((note) => ({
    tick: note.tick * scale,
    pitch: note.pitch,
  }));

  // Coverage: each guide onset has a project onset within 0.08 bars.
  const barTicksRef = projectBarTicks;
  let covered = 0;
  const matchedProject: Array<{ tick: number; pitch: number } | null> = mapped.map(() => null);
  for (let index = 0; index < mapped.length; index += 1) {
    const target = mapped[index]!.tick;
    let best: { tick: number; pitch: number } | null = null;
    let bestDistance = Infinity;
    for (const note of projectNotes) {
      const distance = Math.abs(note.tick - target) / barTicksRef;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { tick: note.tick, pitch: note.pitch };
      }
    }
    if (best && bestDistance <= 0.08) {
      covered += 1;
      matchedProject[index] = best;
    }
  }
  const coverage = covered / mapped.length;

  // Contour: compare pitch deltas relative to the first matched note so the
  // score is invariant to transposition.
  const guideBase = mapped[0]!.pitch;
  const projectBase = matchedProject.find((note) => note !== null)?.pitch ?? projectNotes[0]!.pitch;
  const gDeltas = mapped.map((note) => note.pitch - guideBase);
  const pDeltasByIndex = mapped.map((_, index) => {
    const matched = matchedProject[index];
    return matched ? matched.pitch - projectBase : null;
  });
  let contourScore = 0;
  let contourCount = 0;
  for (let index = 1; index < gDeltas.length; index += 1) {
    const guideDelta = gDeltas[index]!;
    const projectDelta = pDeltasByIndex[index];
    if (projectDelta === null || projectDelta === undefined) continue;
    contourCount += 1;
    const sameSign = Math.sign(guideDelta) === Math.sign(projectDelta);
    if (sameSign && Math.abs(guideDelta - projectDelta) <= 2) contourScore += 1;
    else if (sameSign) contourScore += 0.5;
    else if (guideDelta === 0 && projectDelta === 0) contourScore += 1;
  }
  const contour = contourCount > 0 ? contourScore / contourCount : coverage > 0 ? 0.5 : 0;
  const rhythm = coverage;
  const alignment = round3(0.65 * contour + 0.35 * coverage);
  const coverageRounded = round3(coverage);
  const contourRounded = round3(contour);

  if (alignment < REFERENCE_MIN_ALIGNMENT) {
    reasons.push(`Alignment ${alignment} is below ${REFERENCE_MIN_ALIGNMENT}.`);
  }
  if (coverageRounded < REFERENCE_MIN_COVERAGE) {
    reasons.push(`Coverage ${coverageRounded} is below ${REFERENCE_MIN_COVERAGE}.`);
  }
  return {
    alignment,
    coverage: coverageRounded,
    contour: contourRounded,
    rhythm: round3(rhythm),
    pass: reasons.length === 0,
    reasons,
  };
}

export interface AppliedReference {
  project: UniversalProject;
  channelId: string;
  evaluation: ReferenceEvaluation;
}

/**
 * Write the guide's melody contour + rhythm onto the project's melody channel
 * in the project's own register (keeps the first target pitch as the anchor).
 */
export function applyReferenceGuide(project: UniversalProject, guide: ReferenceGuide): AppliedReference {
  const motif = [...guide.melody].sort((a, b) => a.tick - b.tick);
  const channel = findMelodyChannel(project);
  if (!channel || motif.length === 0) {
    return { project, channelId: channel?.id ?? '', evaluation: evaluateReferenceGuide(project, guide) };
  }
  const projectBarTicks = ticksPerBar(project.musical.timeSignature);
  const scale = projectBarTicks / Math.max(1, guide.ticksPerBar);
  const existing = [...channel.notes].sort((a, b) => a.tick - b.tick);
  const anchor = existing[0]?.pitch[0] ?? 60;
  const transpose = anchor - motif[0]!.pitch;
  const totalTicks = project.sections.reduce(
    (sum, section) => sum + section.bars * projectBarTicks,
    0,
  );
  const notes: NoteEvent[] = [];
  const maxTick = totalTicks > 0 ? totalTicks : guide.totalTicks;
  for (let index = 0; index < motif.length; index += 1) {
    const entry = motif[index]!;
    const tick = Math.max(0, Math.round(entry.tick * scale));
    if (tick >= maxTick) break;
    const duration = Math.max(120, Math.round(entry.durationTicks * scale));
    const pitch = Math.min(127, Math.max(0, Math.round(entry.pitch + transpose)));
    notes.push({
      id: `ref-${index}`,
      tick,
      durationTicks: Math.min(duration, Math.max(120, maxTick - tick)),
      pitch: [pitch],
      velocity: [Math.min(1, Math.max(0.05, entry.velocity))],
    });
  }
  const next: UniversalProject = {
    ...project,
    tracks: project.tracks.map((track) =>
      track.id === channel.id ? { ...track, notes } : track,
    ),
  };
  return {
    project: next,
    channelId: channel.id,
    evaluation: evaluateReferenceGuide(next, guide),
  };
}
