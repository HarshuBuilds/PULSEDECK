/**
 * PulseDeck — audio "ears": pure spectral verification of a rendered mix.
 *
 * Clean-room implementation of audio-level QA ideas: check that the notes an
 * agent wrote are actually audible in the render, that the hook cuts through
 * the mix, where channels mask each other, which bars are silent and how
 * similar adjacent bars sound.
 *
 * Every function is pure math over PCM (`Float32Array`), so tests can use
 * synthetic tones and the headless renderer can run the same checks as CI.
 */

import { midiToHz } from '../music/scales';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round = (value: number, places = 2): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/** Absolute floor below which a tone is treated as absent (dBFS). */
export const NOTE_FLOOR_DB = -54;
/** Minimum dB above the local spectral neighbourhood for a tone to count. */
export const NOTE_PRESENCE_MARGIN_DB = 6;
/** Minimum dB above the mix RMS for a note to stay audible. */
export const NOTE_PROMINENCE_MIN_DB = -12;
/** Channel pairs with band-energy cosine above this mask each other. */
export const MASKING_PAIR_THRESHOLD = 0.86;
/** Bars quieter than this RMS (dBFS) report as silent. */
export const SILENT_BAR_DB = -52;

/**
 * Goertzel tone level in dBFS over a window of `samples` (`startFrame` +
 * `frameCount`). Uses a Hann window so neighbouring partials do not leak in.
 * A full-scale sine reads near 0 dB.
 */
export function toneLevelDb(
  samples: Float32Array | null | undefined,
  sampleRate: number,
  hz: number,
  startFrame = 0,
  frameCount?: number,
): number {
  if (!samples || samples.length === 0) return -120;
  if (sampleRate <= 0 || hz <= 0 || hz >= sampleRate / 2) return -120;

  const start = clamp(Math.round(startFrame), 0, Math.max(0, samples.length - 1));
  const available = samples.length - start;
  const frames = Math.max(0, Math.min(available, Math.round(frameCount ?? available)));
  if (frames < 64) return -120;

  const omega = (2 * Math.PI * hz) / sampleRate;
  const coefficient = 2 * Math.cos(omega);
  let s1 = 0;
  let s2 = 0;
  let windowSum = 0;
  for (let index = 0; index < frames; index += 1) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / Math.max(1, frames - 1));
    windowSum += hann;
    const x = (samples[start + index] ?? 0) * hann + coefficient * s1 - s2;
    s2 = s1;
    s1 = x;
  }
  const power = Math.max(0, s1 * s1 + s2 * s2 - coefficient * s1 * s2);
  if (power <= 0) return -120;
  // Coherent gain of a Hann window is half its sample sum.
  const magnitude = Math.sqrt(power) / Math.max(1, windowSum * 0.5);
  if (magnitude <= 1e-6) return -120;
  return Math.max(-120, 20 * Math.log10(magnitude));
}

/** RMS in dBFS for a frame window. */
export function windowRmsDb(
  samples: Float32Array | null | undefined,
  startFrame: number,
  frameCount: number,
): number {
  if (!samples || samples.length === 0) return -120;
  const start = clamp(Math.round(startFrame), 0, Math.max(0, samples.length - 1));
  const frames = Math.max(0, Math.min(samples.length - start, Math.round(frameCount)));
  if (frames <= 0) return -120;
  let sum = 0;
  for (let index = 0; index < frames; index += 1) {
    const value = samples[start + index] ?? 0;
    sum += value * value;
  }
  if (sum <= 0) return -120;
  return Math.max(-120, 10 * Math.log10(sum / frames));
}

export interface NoteAudibilityInput {
  /** MIDI pitch the note writes. */
  pitch: number;
  /** Start time in seconds from the start of the buffer. */
  startSec: number;
  /** Sounding length in seconds. */
  durationSec: number;
  /** Stable id or label for the report. */
  id?: string;
  /** Channel / part the note belongs to. */
  channelId?: string;
}

export type NoteAudibilityStatus = 'audible' | 'weak' | 'masked' | 'detuned' | 'silent';

export interface NoteAudibility {
  id?: string;
  channelId?: string;
  pitch: number;
  hz: number;
  startSec: number;
  durationSec: number;
  /** Level at the written pitch in the note's stem, dBFS. */
  stemDb: number;
  /** Level at the written pitch in the full mix, dBFS. */
  mixDb: number;
  /** Level relative to the mix RMS (how far the note pokes out). */
  prominenceDb: number;
  status: NoteAudibilityStatus;
  /** True when the note is present and not masked. */
  heard: boolean;
}

export interface NoteAuditOptions {
  /** Minimum window length in seconds (default 0.08). */
  minWindowSec?: number;
  /** Maximum window length in seconds (default 0.5). */
  maxWindowSec?: number;
  /** Presence margin over the local neighbourhood, dB. */
  presenceMarginDb?: number;
  floorDb?: number;
  prominenceMinDb?: number;
}

/**
 * Check each written note in its isolated stem buffer and in the full mix.
 *
 * A note counts as heard when its pitch is clearly present in the stem (above
 * the floor and above its detuned neighbourhood), and its level in the mix
 * stays above `prominenceMinDb` relative to the mix RMS. A strong tone a
 * semitone away flags the note as `detuned` instead of audible.
 */
export function noteAudibility(
  notes: readonly NoteAudibilityInput[],
  stem: Float32Array,
  mix: Float32Array,
  sampleRate: number,
  options: NoteAuditOptions = {},
): NoteAudibility[] {
  const minWindow = Math.max(0.04, options.minWindowSec ?? 0.08);
  const maxWindow = Math.max(minWindow, options.maxWindowSec ?? 0.5);
  const margin = options.presenceMarginDb ?? NOTE_PRESENCE_MARGIN_DB;
  const floorDb = options.floorDb ?? NOTE_FLOOR_DB;
  const prominenceMinDb = options.prominenceMinDb ?? NOTE_PROMINENCE_MIN_DB;

  const results: NoteAudibility[] = [];
  for (const note of notes) {
    const hz = midiToHz(note.pitch);
    const startFrame = Math.round(Math.max(0, note.startSec) * sampleRate);
    const windowSec = clamp(note.durationSec, minWindow, maxWindow);
    const frameCount = Math.round(windowSec * sampleRate);
    const windowStart = startFrame + Math.round(Math.min(0.01, windowSec * 0.1) * sampleRate);

    const stemDb = toneLevelDb(stem, sampleRate, hz, windowStart, frameCount);
    const mixDb = toneLevelDb(mix, sampleRate, hz, windowStart, frameCount);
    const mixRms = windowRmsDb(mix, windowStart, frameCount);
    const prominenceDb = mixRms > -120 ? mixDb - mixRms : -120;

    // Local neighbourhood: a tone at ±1 semitone that is much stronger means
    // the render drifted off pitch (detuned) rather than being absent.
    const neighbourDb = Math.max(
      toneLevelDb(stem, sampleRate, hz * 2 ** (-1 / 12), windowStart, frameCount),
      toneLevelDb(stem, sampleRate, hz * 2 ** (1 / 12), windowStart, frameCount),
    );
    // Far enough from the note that a semitone detune does not count as floor.
    const localFloor = Math.max(
      toneLevelDb(stem, sampleRate, hz * 0.8, windowStart, frameCount),
      toneLevelDb(stem, sampleRate, hz * 1.25, windowStart, frameCount),
    );
    const present =
      stemDb > floorDb && stemDb - Math.max(localFloor, -96) >= margin;

    let status: NoteAudibilityStatus;
    if (
      !present &&
      neighbourDb > floorDb &&
      neighbourDb - Math.max(localFloor, -96) >= margin &&
      neighbourDb - stemDb >= 6
    ) {
      status = 'detuned';
    } else if (!present) {
      status = 'silent';
    } else if (mixRms > -120 && prominenceDb < prominenceMinDb) {
      status = 'masked';
    } else if (mixRms > -120 && prominenceDb < prominenceMinDb + 4) {
      status = 'weak';
    } else {
      status = 'audible';
    }

    results.push({
      ...(note.id !== undefined ? { id: note.id } : {}),
      ...(note.channelId !== undefined ? { channelId: note.channelId } : {}),
      pitch: note.pitch,
      hz: round(hz, 2),
      startSec: round(note.startSec, 3),
      durationSec: round(windowSec, 3),
      stemDb: round(stemDb),
      mixDb: round(mixDb),
      prominenceDb: round(prominenceDb),
      status,
      heard: status === 'audible' || status === 'weak',
    });
  }
  return results;
}

/** Energy of one channel stem relative to the full mix, dB (hook presence). */
export function stemPresenceDb(
  stem: Float32Array | null | undefined,
  mix: Float32Array | null | undefined,
  sampleRate: number,
): number {
  if (!stem || !mix || sampleRate <= 0) return -120;
  const frames = Math.min(stem.length, mix.length);
  if (frames <= 0) return -120;
  let stemEnergy = 0;
  let mixEnergy = 0;
  for (let index = 0; index < frames; index += 1) {
    const s = stem[index] ?? 0;
    const m = mix[index] ?? 0;
    stemEnergy += s * s;
    mixEnergy += m * m;
  }
  if (mixEnergy <= 0 || stemEnergy <= 0) return -120;
  return round(10 * Math.log10(stemEnergy / mixEnergy), 2);
}

export interface ChannelStem {
  channelId: string;
  name?: string;
  samples: Float32Array;
}

export interface MaskingPair {
  a: string;
  b: string;
  /** Cosine similarity of the two stems' band-energy vectors, 0…1. */
  similarity: number;
  /** Centre frequencies (Hz) of the bands where both carry the most energy. */
  overlapHz: number[];
}

/** Band centres used for masking and feature analysis. */
export const AUDIT_BANDS_HZ = [60, 120, 250, 500, 1000, 2000, 4000, 8000] as const;

/** Band-energy vector (dB-normalised to 0…1) for one buffer window. */
export function bandEnergyVector(
  samples: Float32Array,
  sampleRate: number,
  startFrame = 0,
  frameCount?: number,
): number[] {
  const frames = frameCount ?? samples.length - startFrame;
  const vector = AUDIT_BANDS_HZ.map((hz) => {
    const db = toneLevelDb(samples, sampleRate, hz, startFrame, frames);
    return 10 ** (db / 20);
  });
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm > 1e-9 ? vector.map((value) => value / norm) : vector.map(() => 0);
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    dot += (a[index] ?? 0) * (b[index] ?? 0);
    na += (a[index] ?? 0) ** 2;
    nb += (b[index] ?? 0) ** 2;
  }
  if (na <= 0 || nb <= 0) return 0;
  return clamp(dot / Math.sqrt(na * nb), 0, 1);
}

/** Find channel pairs whose band energy overlaps heavily (masking). */
export function findMaskingPairs(
  stems: readonly ChannelStem[],
  sampleRate: number,
  threshold = MASKING_PAIR_THRESHOLD,
): MaskingPair[] {
  if (stems.length < 2) return [];
  const vectors = stems.map((stem) => ({
    id: stem.channelId,
    name: stem.name,
    vector: bandEnergyVector(stem.samples, sampleRate),
  }));
  const pairs: MaskingPair[] = [];
  for (let i = 0; i < vectors.length; i += 1) {
    for (let j = i + 1; j < vectors.length; j += 1) {
      const similarity = cosine(vectors[i]!.vector, vectors[j]!.vector);
      if (similarity < threshold) continue;
      const overlapHz = AUDIT_BANDS_HZ.filter((_, band) => {
        const a = vectors[i]!.vector[band] ?? 0;
        const b = vectors[j]!.vector[band] ?? 0;
        return a > 0.15 && b > 0.15;
      });
      pairs.push({
        a: vectors[i]!.id,
        b: vectors[j]!.id,
        similarity: round(similarity, 3),
        overlapHz: [...overlapHz],
      });
    }
  }
  return pairs.sort((x, y) => y.similarity - x.similarity).slice(0, 12);
}

export interface SilentBar {
  bar: number;
  rmsDb: number;
}

/**
 * Find bars whose RMS falls below the silence threshold. `offsetSec` skips the
 * lead-in; `barSec` is the musical bar length.
 */
export function detectSilentBars(
  samples: Float32Array | null | undefined,
  sampleRate: number,
  barSec: number,
  bars: number,
  options: { offsetSec?: number; thresholdDb?: number } = {},
): SilentBar[] {
  if (!samples || sampleRate <= 0 || barSec <= 0 || bars <= 0) return [];
  const offset = Math.max(0, options.offsetSec ?? 0);
  const threshold = options.thresholdDb ?? SILENT_BAR_DB;
  const silent: SilentBar[] = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const start = Math.round((offset + bar * barSec) * sampleRate);
    const frames = Math.max(1, Math.round(barSec * sampleRate));
    const rms = windowRmsDb(samples, start, frames);
    if (rms < threshold) silent.push({ bar, rmsDb: round(rms) });
  }
  return silent;
}

/**
 * Audio-feature repeat similarity: compare each bar's spectral envelope with
 * the next bar. Returns 0…1 averaged across adjacent bar pairs (1 = identical
 * tiling, lower = developed).
 */
export function audioRepeatSimilarity(
  samples: Float32Array | null | undefined,
  sampleRate: number,
  barSec: number,
  bars: number,
  offsetSec = 0,
): number {
  if (!samples || sampleRate <= 0 || barSec <= 0 || bars < 2) return 0;
  const vectors: number[][] = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const start = Math.round((offsetSec + bar * barSec) * sampleRate);
    const frames = Math.max(1, Math.round(barSec * sampleRate));
    vectors.push(bandEnergyVector(samples, sampleRate, start, frames));
  }
  let total = 0;
  let pairs = 0;
  for (let bar = 0; bar + 1 < vectors.length; bar += 1) {
    total += cosine(vectors[bar]!, vectors[bar + 1]!);
    pairs += 1;
  }
  return pairs > 0 ? round(total / pairs, 3) : 0;
}

export interface AudioAuditSummary {
  /** Hook/channel energy relative to the mix, dB. */
  hookPresenceDb: number;
  /** Pairs of stems that mask each other. */
  maskingPairs: MaskingPair[];
  /** Bars with no audible energy. */
  silentBars: SilentBar[];
  /** Adjacent-bar spectral similarity, 0…1. */
  repeatSimilarity: number;
  /** Per-note audibility rows. */
  notes: NoteAudibility[];
  /** Count of written notes that were not heard. */
  inaudibleNotes: number;
}

export interface AudioAuditInput {
  mix: Float32Array;
  sampleRate: number;
  barSec: number;
  bars: number;
  offsetSec?: number;
  hookStem?: Float32Array | null;
  stems?: readonly ChannelStem[];
  notes?: readonly NoteAudibilityInput[];
  noteStem?: Float32Array | null;
}

/** Run every audio-level check over a rendered project. */
export function auditAudio(input: AudioAuditInput): AudioAuditSummary {
  const notes = input.notes && input.noteStem
    ? noteAudibility(input.notes, input.noteStem, input.mix, input.sampleRate)
    : [];
  return {
    hookPresenceDb: input.hookStem
      ? stemPresenceDb(input.hookStem, input.mix, input.sampleRate)
      : -120,
    maskingPairs: input.stems ? findMaskingPairs(input.stems, input.sampleRate) : [],
    silentBars: detectSilentBars(input.mix, input.sampleRate, input.barSec, input.bars, {
      offsetSec: input.offsetSec ?? 0,
    }),
    repeatSimilarity: audioRepeatSimilarity(
      input.mix,
      input.sampleRate,
      input.barSec,
      input.bars,
      input.offsetSec ?? 0,
    ),
    notes,
    inaudibleNotes: notes.filter((note) => !note.heard).length,
  };
}
