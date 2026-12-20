/**
 * PulseDeck v3.18 — audio reference transcription (Phase 10 optional).
 *
 * Turns user-owned mono/stereo PCM (or WAV bytes) into a local ReferenceGuide:
 * monophonic pitch tracking via normalised autocorrelation, onset segmentation
 * into notes, tempo/meter quantisation and per-bar chord roots. Deterministic
 * and pure; audio reference transcription is approximate and labelled as such.
 */

import {
  TICKS_PER_QUARTER,
  ticksPerBar,
  type TimeSignature,
} from '../types/universal';
import { analyzeReference } from './referenceAnalysis';
import { decodeWav } from './wavDecoder';
import type {
  ReferenceGuide,
  ReferenceGuideChordRoot,
  ReferenceGuideNote,
} from '../music/referenceGuide';

export interface TranscribeOptions {
  /** Override the detected tempo (60…200 BPM); otherwise analyzeReference decides. */
  bpm?: number;
  meter?: TimeSignature;
  /** Lowest/highest pitch search range in Hz. */
  minHz?: number;
  maxHz?: number;
  /** Absolute RMS floor for a voiced frame (0…1). */
  silenceThreshold?: number;
  sourceName?: string;
  /** Force a fixed bar count (otherwise derived from the audio length). */
  bars?: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

function mixToMono(channels: Float32Array[] | Float32Array): Float32Array {
  const list = channels instanceof Float32Array ? [channels] : channels;
  if (list.length === 0) return new Float32Array(0);
  if (list.length === 1) return list[0]!;
  const frames = list.reduce((min, channel) => Math.min(min, channel.length), Infinity);
  const mono = new Float32Array(Number.isFinite(frames) ? frames : 0);
  for (let index = 0; index < mono.length; index += 1) {
    let sum = 0;
    for (const channel of list) sum += channel[index] ?? 0;
    mono[index] = sum / list.length;
  }
  return mono;
}

/** Normalised autocorrelation pitch estimate for one frame, or null when unvoiced. */
export function detectFramePitchHz(
  frame: Float32Array | readonly number[],
  sampleRate: number,
  minHz = 65,
  maxHz = 1800,
): number | null {
  const length = frame.length;
  const safeRate = Math.max(1000, sampleRate);
  const safeMinHz = Math.max(20, Math.min(minHz, maxHz));
  const safeMaxHz = Math.max(safeMinHz + 1, Math.min(maxHz, safeRate * 0.45));
  const minLag = Math.max(2, Math.floor(safeRate / safeMaxHz));
  const maxLag = Math.min(length - 2, Math.ceil(safeRate / safeMinHz));
  if (maxLag <= minLag) return null;
  let bestLag = -1;
  let bestScore = -1;
  const scores: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let correlation = 0;
    let energyA = 0;
    let energyB = 0;
    const limit = length - lag;
    for (let index = 0; index < limit; index += 1) {
      const a = Number(frame[index] ?? 0);
      const b = Number(frame[index + lag] ?? 0);
      correlation += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    const score = correlation / Math.sqrt(Math.max(1e-12, energyA * energyB));
    scores.push(score);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestScore < 0.45) return null;
  // Prefer the shortest local autocorrelation peak near the best score to
  // avoid octave-down errors (e.g. picking 2× the true period).
  for (let index = 1; index < scores.length - 1; index += 1) {
    const score = scores[index]!;
    if (
      score >= bestScore * 0.9 &&
      score >= scores[index - 1]! &&
      score >= scores[index + 1]!
    ) {
      bestLag = minLag + index;
      break;
    }
  }
  const previous = scores[bestLag - minLag - 1] ?? scores[bestLag - minLag] ?? 0;
  const next = scores[bestLag - minLag + 1] ?? scores[bestLag - minLag] ?? 0;
  const denominator = previous - 2 * (scores[bestLag - minLag] ?? 0) + next;
  const offset = Math.abs(denominator) > 1e-9 ? (0.5 * (previous - next)) / denominator : 0;
  const refinedLag = bestLag + clamp(offset, -0.5, 0.5);
  return safeRate / Math.max(1, refinedLag);
}

interface RawNote {
  midi: number;
  startFrame: number;
  lastFrame: number;
  velocitySum: number;
  velocityMax: number;
  frames: number;
}

/**
 * Transcribe PCM (mono or channels) into a ReferenceGuide. Approximate, deterministic.
 */
export function transcribePcmToGuide(
  input: Float32Array[] | Float32Array,
  sampleRate: number,
  options: TranscribeOptions = {},
): ReferenceGuide {
  const safeRate = Math.max(8000, Number.isFinite(sampleRate) ? sampleRate : 44100);
  const mono = mixToMono(input);
  const meter: TimeSignature = options.meter ?? '4/4';
  const tickSecondsFromBpm = (bpm: number): number => 60 / (bpm * TICKS_PER_QUARTER);
  const analysis = analyzeReference(mono, safeRate);
  const bpm =
    typeof options.bpm === 'number' && Number.isFinite(options.bpm)
      ? clamp(options.bpm, 60, 200)
      : analysis.bpm >= 60 && analysis.bpm <= 200
        ? analysis.bpm
        : 120;
  const barTicks = ticksPerBar(meter);
  const tickSec = tickSecondsFromBpm(bpm);
  const durationSec = mono.length / safeRate;
  const bars = Math.max(
    1,
    options.bars ?? Math.max(1, Math.ceil(durationSec / Math.max(0.1, (barTicks * tickSec)))),
  );
  const melody: ReferenceGuideNote[] = [];
  if (mono.length > 0) {
    const frameSize = Math.min(2048, Math.max(512, 2 ** Math.floor(Math.log2(mono.length))));
    const window = Math.max(256, Math.min(2048, frameSize));
    const hop = Math.max(64, Math.round(window / 4));
    const minHz = options.minHz ?? 65;
    const maxHz = options.maxHz ?? 1800;
    const threshold = clamp(options.silenceThreshold ?? 0.01, 0, 1);
    const rawNotes: RawNote[] = [];
    let active: RawNote | null = null;
    let silenceFrames = 0;

    const finish = (): void => {
      if (!active) return;
      rawNotes.push(active);
      active = null;
    };

    for (let start = 0; start + window <= mono.length; start += hop) {
      const frame = mono.subarray(start, start + window);
      let energy = 0;
      for (let index = 0; index < frame.length; index += 1) {
        const value = frame[index] ?? 0;
        energy += value * value;
      }
      const rms = Math.sqrt(energy / frame.length);
      const pitch = rms >= threshold ? detectFramePitchHz(frame, safeRate, minHz, maxHz) : null;
      if (pitch === null) {
        silenceFrames += 1;
        if (active && silenceFrames > 3) finish();
        continue;
      }
      silenceFrames = 0;
      const midiFloat = 69 + 12 * Math.log2(pitch / 440);
      const clampedMidi = clamp(Math.round(midiFloat), 0, 127);
      // Hysteresis: frames within 0.65 semitone of the active note keep it,
      // which absorbs boundary jitter without merging real semitone changes.
      const staysOnActive = active !== null && Math.abs(midiFloat - active.midi) <= 0.65;
      if (active && staysOnActive) {
        active.lastFrame = start / hop;
        active.velocitySum += rms;
        active.velocityMax = Math.max(active.velocityMax, rms);
        active.frames += 1;
      } else {
        finish();
        active = {
          midi: clampedMidi,
          startFrame: start / hop,
          lastFrame: start / hop,
          velocitySum: rms,
          velocityMax: rms,
          frames: 1,
        };
      }
    }
    finish();

    let lastTick = -1;
    for (const note of rawNotes) {
      const startSec = (note.startFrame * hop) / safeRate;
      const endSec = Math.max(startSec + hop / safeRate, ((note.lastFrame + 1) * hop) / safeRate);
      const tick = Math.max(0, Math.round(startSec / tickSec));
      const durationTicks = Math.max(1, Math.round((endSec - startSec) / tickSec));
      if (tick === lastTick && melody.length > 0) continue;
      lastTick = tick;
      melody.push({
        tick,
        durationTicks,
        pitch: note.midi,
        velocity:
          Math.round(
            clamp(
              0.25 + Math.max(note.velocityMax, note.velocitySum / Math.max(1, note.frames)) * 2,
              0.05,
              1,
            ) * 100,
          ) / 100,
      });
    }
  }

  const totalTicks = bars * barTicks;
  const chordRoots: ReferenceGuideChordRoot[] = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const start = bar * barTicks;
    const end = start + barTicks;
    const weights = new Array<number>(12).fill(0);
    let any = false;
    for (const note of melody) {
      if (note.tick < start || note.tick >= end) continue;
      any = true;
      const pc = ((note.pitch % 12) + 12) % 12;
      const lowBoost = note.pitch < 55 ? 2 : note.pitch < 64 ? 1.3 : 1;
      weights[pc]! += lowBoost * (1 + Math.min(1, note.durationTicks / barTicks));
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
    ...(options.sourceName ? { sourceName: options.sourceName } : {}),
    bpm,
    timeSignature: meter,
    ticksPerBar: barTicks,
    bars,
    totalTicks,
    melody,
    chordRoots,
  };
}

/** Decode WAV bytes and transcribe them into a ReferenceGuide. */
export function transcribeWavToGuide(
  bytes: Uint8Array | ArrayBuffer,
  options: TranscribeOptions = {},
): ReferenceGuide {
  const decoded = decodeWav(bytes);
  return transcribePcmToGuide(decoded.channels, decoded.sampleRate, options);
}

/** Transcribe a browser-decoded AudioBuffer-like object (channel arrays + sampleRate). */
export function transcribeAudioBuffer(
  channels: Float32Array[] | Float32Array,
  sampleRate: number,
  options: TranscribeOptions = {},
): ReferenceGuide {
  return transcribePcmToGuide(channels, sampleRate, options);
}
