/**
 * PulseDeck v3.10 — reference-track analysis.
 *
 * Load an audio file and learn its tempo, key and energy shape. Pure functions
 * over mono PCM: an onset envelope drives a tempo autocorrelation, a Goertzel
 * chroma drives Krumhansl key matching, and no network or model is involved.
 * It is a useful starting estimate, not a lab-grade detector; the UI says so.
 */

import { KEY_ROOTS, SCALES } from '../music/scales';
import type { ScaleName } from '../types/studio';

export interface ReferenceAnalysis {
  /** Estimated tempo, 60–200 BPM. */
  bpm: number;
  /** Best major/minor key on PulseDeck's 96-key grid. */
  key: ScaleName;
  keyLabel: string;
  /** 0–1; how clearly the chroma matched the chosen key profile. */
  keyConfidence: number;
  /**
   * 0–1 tempo confidence (v3.14): normalised onset autocorrelation at the
   * winning lag, scaled by onset strength. A steady pulse scores ~0.5+; a
   * flat pad or steady noise scores near 0.
   */
  tempoConfidence: number;
  /** Mean RMS of the analysed audio. */
  rms: number;
  /** Peak absolute sample. */
  peak: number;
  /** Normalised loudness across eight equal slices; useful as an energy shape. */
  energyCurve: number[];
  durationSec: number;
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function monoMix(channels: Float32Array[], frames: number): Float32Array {
  if (channels.length === 1) return channels[0]!;
  const mono = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[index] ?? 0;
    mono[index] = sum / channels.length;
  }
  return mono;
}

function frameRms(mono: Float32Array, hop: number): Float32Array {
  const frames = Math.max(1, Math.floor(mono.length / hop));
  const out = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0;
    for (let index = 0; index < hop; index += 1) {
      const sample = mono[frame * hop + index] ?? 0;
      sum += sample * sample;
    }
    out[frame] = Math.sqrt(sum / hop);
  }
  return out;
}

/** Tempo from an onset-strength autocorrelation, with a 120 BPM preference. */
function detectBpm(onsets: Float32Array, frameRate: number, rmsFramesMean: number): { bpm: number; confidence: number } {
  const count = onsets.length;
  if (count < 8) return { bpm: 0, confidence: 0 };

  let mean = 0;
  for (const value of onsets) mean += value;
  mean /= count;
  const centred = new Float32Array(count);
  for (let index = 0; index < count; index += 1) centred[index] = (onsets[index] ?? 0) - mean;

  const minLag = Math.max(2, Math.floor((frameRate * 60) / 200));
  const maxLag = Math.min(count - 2, Math.ceil((frameRate * 60) / 60));
  let bestLag = 0;
  let bestScore = 0;
  let bestRaw = 0;
  let energy = 0;
  for (let index = 0; index < count; index += 1) energy += (centred[index] ?? 0) ** 2;
  if (energy <= 1e-9) return { bpm: 0, confidence: 0 };

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let index = lag; index < count; index += 1) {
      sum += (centred[index] ?? 0) * (centred[index - lag] ?? 0);
    }
    const bpm = (frameRate * 60) / lag;
    // Prefer the 90–150 BPM octave instead of fast hi-hat subdivisions.
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.55) ** 2);
    const score = (sum / count) * prior;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
      bestRaw = sum;
    }
  }

  if (bestLag === 0) return { bpm: 0, confidence: 0 };
  let bpm = (frameRate * 60) / bestLag;
  while (bpm < 60) bpm *= 2;
  while (bpm > 200) bpm /= 2;
  // v3.14 — proper 0–1 confidence. The old score divided by 3, so a clear
  // pulse read ~0.2 and a pad read ~0.16: unusable for a gate. Normalise the
  // autocorrelation at the winning lag (a periodic onset envelope is near
  // ±1), then scale by how much of the signal is actually onsets: a flat
  // pad correlates too, but its onset/RMS ratio is tiny and must not win.
  let shiftedEnergy = 0;
  let headEnergy = 0;
  for (let index = bestLag; index < count; index += 1) {
    shiftedEnergy += (centred[index] ?? 0) ** 2;
    headEnergy += (centred[index - bestLag] ?? 0) ** 2;
  }
  const correlationAtLag =
    shiftedEnergy > 1e-9 && headEnergy > 1e-9
      ? bestRaw / Math.sqrt(shiftedEnergy * headEnergy)
      : 0;
  let onsetMean = 0;
  for (const value of onsets) onsetMean += value;
  onsetMean /= count;
  const onsetStrength =
    rmsFramesMean > 1e-9 ? Math.min(1, onsetMean / rmsFramesMean / 0.2) : 0;
  const confidence = Math.max(0, Math.min(1, correlationAtLag * onsetStrength));
  return { bpm: Math.round(bpm * 10) / 10, confidence };
}

/** Goertzel magnitude at one frequency over a windowed frame. */
function goertzel(frame: Float32Array, sampleRate: number, hz: number): number {
  const omega = (2 * Math.PI * hz) / sampleRate;
  const coefficient = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let index = 0; index < frame.length; index += 1) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / Math.max(1, frame.length - 1));
    s0 = (frame[index] ?? 0) * hann + coefficient * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coefficient * s1 * s2));
}

function chromaFor(mono: Float32Array, sampleRate: number): number[] {
  const chroma = new Array<number>(12).fill(0);
  const window = Math.min(8192, Math.max(1024, Math.floor(sampleRate * 0.1)));
  const hop = Math.max(512, Math.floor(window / 2));
  if (mono.length < window) return chroma;

  for (let start = 0; start + window <= mono.length; start += hop) {
    const frame = mono.subarray(start, start + window);
    let frameEnergy = 0;
    for (const sample of frame) frameEnergy += sample * sample;
    if (Math.sqrt(frameEnergy / frame.length) < 0.01) continue;

    for (let midi = 36; midi <= 83; midi += 1) {
      const hz = 440 * 2 ** ((midi - 69) / 12);
      const magnitude = goertzel(frame, sampleRate, hz);
      chroma[((midi % 12) + 12) % 12] = (chroma[((midi % 12) + 12) % 12] ?? 0) + magnitude;
    }
  }
  return chroma;
}

function correlation(a: number[], b: number[]): number {
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  let numerator = 0;
  let denomA = 0;
  let denomB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const da = (a[index] ?? 0) - meanA;
    const db = (b[index] ?? 0) - meanB;
    numerator += da * db;
    denomA += da * da;
    denomB += db * db;
  }
  if (denomA <= 0 || denomB <= 0) return 0;
  return numerator / Math.sqrt(denomA * denomB);
}

function rotate(profile: number[], offset: number): number[] {
  return profile.map((_, index) => profile[(index - offset + 12 * 4) % 12] ?? 0);
}

function detectKey(chroma: number[]): { key: ScaleName; label: string; confidence: number } {
  const total = chroma.reduce((sum, value) => sum + value, 0);
  if (total <= 1e-9) return { key: 'C_major', label: 'C major', confidence: 0 };

  let best: { key: ScaleName; label: string; confidence: number } = {
    key: 'C_major',
    label: 'C major',
    confidence: 0,
  };
  for (const root of KEY_ROOTS) {
    for (const mode of ['major', 'minor'] as const) {
      const profile = rotate(mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE, root.pitchClass);
      const score = correlation(chroma, profile);
      if (score > best.confidence) {
        const key = `${root.id}_${mode}` as ScaleName;
        const scale = SCALES[key];
        best = {
          key,
          label: scale ? scale.rootLabel.replace(/\d+$/, '') + ' ' + mode : `${root.id} ${mode}`,
          confidence: Math.max(0, Math.min(1, score)),
        };
      }
    }
  }
  return best;
}

/**
 * v3.14 — confidence gate before Match (item 8). A guessy estimate must not
 * set the whole song's tempo and key, so Match unlocks only when both
 * signals read clearly. The reason names the weak signal, so the UI can
 * say exactly what is missing instead of a bare disabled button.
 */
export const REFERENCE_MATCH_MIN_CONFIDENCE = 0.35;

export type ReferenceGateReason =
  | 'ready'
  | 'no-tempo'
  | 'weak-tempo'
  | 'weak-key';

export interface ReferenceMatchGate {
  allowed: boolean;
  reason: ReferenceGateReason;
  /** Human-readable line for the card. */
  message: string;
}

export function referenceMatchGate(
  analysis: Pick<ReferenceAnalysis, 'bpm' | 'tempoConfidence' | 'keyConfidence'>,
): ReferenceMatchGate {
  if (!(analysis.bpm > 0)) {
    return { allowed: false, reason: 'no-tempo', message: 'No pulse found — Match needs a clearer beat.' };
  }
  if (analysis.tempoConfidence < REFERENCE_MATCH_MIN_CONFIDENCE) {
    return { allowed: false, reason: 'weak-tempo', message: 'Tempo is a guess — Match is locked until the pulse reads clearly.' };
  }
  if (analysis.keyConfidence < REFERENCE_MATCH_MIN_CONFIDENCE) {
    return { allowed: false, reason: 'weak-key', message: 'Key is ambiguous — Match is locked until the key reads clearly.' };
  }
  return { allowed: true, reason: 'ready', message: 'Tempo and key read clearly.' };
}

/** Analyse mono PCM (or a set of channels, mixed to mono). */
export function analyzeReference(
  channels: Float32Array[] | Float32Array,
  sampleRate: number,
): ReferenceAnalysis {
  const list = channels instanceof Float32Array ? [channels] : channels;
  const frames = list.reduce((min, channel) => Math.min(min, channel.length), Infinity);
  const validFrames = Number.isFinite(frames) && frames > 0 ? frames : 0;
  if (validFrames === 0 || sampleRate <= 0) {
    return {
      bpm: 0,
      key: 'C_major',
      keyLabel: 'C major',
      keyConfidence: 0,
      tempoConfidence: 0,
      rms: 0,
      peak: 0,
      energyCurve: [0, 0, 0, 0, 0, 0, 0, 0],
      durationSec: 0,
    };
  }

  const mono = monoMix(list, validFrames);
  let peak = 0;
  let sum = 0;
  for (const sample of mono) {
    const value = Math.abs(sample);
    if (value > peak) peak = value;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / validFrames);

  const hop = 1024;
  const frameRate = sampleRate / hop;
  const rmsFrames = frameRms(mono, hop);
  const onsets = new Float32Array(rmsFrames.length);
  for (let index = 1; index < rmsFrames.length; index += 1) {
    onsets[index] = Math.max(0, (rmsFrames[index] ?? 0) - (rmsFrames[index - 1] ?? 0));
  }
  const rmsFramesMean = rmsFrames.reduce((sum, value) => sum + value, 0) / Math.max(1, rmsFrames.length);
  const tempo = detectBpm(onsets, frameRate, rmsFramesMean);
  const key = detectKey(chromaFor(mono, sampleRate));

  const slices = 8;
  const energyCurve = Array.from({ length: slices }, (_, slice) => {
    const start = Math.floor((validFrames * slice) / slices);
    const end = Math.floor((validFrames * (slice + 1)) / slices);
    let local = 0;
    for (let index = start; index < end; index += 1) local += (mono[index] ?? 0) ** 2;
    const localRms = end > start ? Math.sqrt(local / (end - start)) : 0;
    return Number(Math.min(1, localRms / Math.max(1e-6, peak)).toFixed(3));
  });

  return {
    bpm: tempo.bpm,
    key: key.key,
    keyLabel: key.label,
    keyConfidence: Number(key.confidence.toFixed(2)),
    tempoConfidence: Number(tempo.confidence.toFixed(2)),
    rms: Number(rms.toFixed(2)),
    peak: Number(peak.toFixed(2)),
    energyCurve,
    durationSec: Number((validFrames / sampleRate).toFixed(2)),
  };
}
