/**
 * PulseDeck — objective audio metrics (single source of truth).
 *
 * Every surface that measures a render (Mix Doctor A/B, `measureTool`, MCP,
 * CLI, bridge handbook and UI) reads the numbers from this module. Pure math
 * over `Float32Array[]` (channel-major PCM), so it runs in the browser, in a
 * worker, and under Node with no Web Audio dependency.
 */

import { integratedLoudness, shortTermLufs, peakOf } from './loudness';

export interface AudioMetrics {
  /** Integrated loudness in LUFS (BS.1770-style, gated); null for silence. */
  integratedLufs: number | null;
  /** Short-term loudness (3 s window); null for silence. */
  shortTermLufs: number | null;
  /** Highest absolute sample across all channels, linear 0…1+. */
  samplePeak: number;
  /** Sample peak in dBFS (floored at −120). */
  peakDb: number;
  /** RMS across all channels in dBFS (floored at −120). */
  rmsDb: number;
  /** dB between the sample peak and 0 dBFS (0 when clipped). */
  headroomDb: number;
  /** Peak dBFS minus RMS dBFS. */
  crestFactorDb: number;
  /** Samples at or above `clippingThreshold` (0.999 by default). */
  clippingSamples: number;
  /** Stereo correlation, −1 (out of phase) … +1 (mono). 1 for mono input. */
  stereoCorrelation: number;
  /** Stereo width: side RMS / mid RMS, clamped 0…2 (0 = mono). */
  stereoWidth: number;
  durationSec: number;
  sampleRate: number;
  frames: number;
  silence: boolean;
}

export interface AudioMetricOptions {
  /** Samples at or above this absolute value count as clipped. Default 0.999. */
  clippingThreshold?: number;
  /** Short-term window in seconds. Default 3. */
  shortTermSec?: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/** dBFS for a linear amplitude, floored at −120 dB. */
export function linearToDb(value: number): number {
  const magnitude = Math.abs(value);
  if (!Number.isFinite(magnitude) || magnitude <= 1e-6) return -120;
  return Math.max(-120, 20 * Math.log10(magnitude));
}

function finiteLufs(value: number): number | null {
  return Number.isFinite(value) ? round(value, 2) : null;
}

/**
 * Full objective report for one stereo (or mono) render.
 *
 * The buffers are channel-major, matching `decodeWavSamples().channels` and the
 * exporter's `[left, right]` pair. Values are finite, rounded for reports, and
 * silence is reported explicitly instead of as `-Infinity`.
 */
export function analyzeAudioMetrics(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: AudioMetricOptions = {},
): AudioMetrics {
  const rate = Math.max(1, sampleRate || 1);
  const list = channels.filter((channel) => channel instanceof Float32Array);
  const frames = list.reduce((min, channel) => Math.min(min, channel.length), list.length ? Infinity : 0);
  const safeFrames = Number.isFinite(frames) ? frames : 0;

  if (list.length === 0 || safeFrames === 0) {
    return {
      integratedLufs: null,
      shortTermLufs: null,
      samplePeak: 0,
      peakDb: -120,
      rmsDb: -120,
      headroomDb: 120,
      crestFactorDb: 0,
      clippingSamples: 0,
      stereoCorrelation: 1,
      stereoWidth: 0,
      durationSec: 0,
      sampleRate: rate,
      frames: 0,
      silence: true,
    };
  }

  const threshold = options.clippingThreshold ?? 0.999;
  let samplePeak = 0;
  let sumSquares = 0;
  let sampleCount = 0;
  let clippingSamples = 0;

  for (const channel of list) {
    for (let index = 0; index < safeFrames; index += 1) {
      const value = channel[index] ?? 0;
      const magnitude = Math.abs(value);
      if (!Number.isFinite(magnitude)) continue;
      if (magnitude > samplePeak) samplePeak = magnitude;
      if (magnitude >= threshold) clippingSamples += 1;
      sumSquares += value * value;
      sampleCount += 1;
    }
  }

  const rms = sampleCount > 0 ? Math.sqrt(sumSquares / sampleCount) : 0;
  const peakDb = linearToDb(samplePeak);
  const rmsDb = linearToDb(rms);
  const silence = samplePeak < 1e-5;

  // Stereo correlation / width only make sense with two channels.
  let stereoCorrelation = 1;
  let stereoWidth = 0;
  if (list.length >= 2) {
    const left = list[0]!;
    const right = list[1]!;
    let sumL = 0;
    let sumR = 0;
    let sumLR = 0;
    let sumL2 = 0;
    let sumR2 = 0;
    let sumMid2 = 0;
    let sumSide2 = 0;
    for (let index = 0; index < safeFrames; index += 1) {
      const l = left[index] ?? 0;
      const r = right[index] ?? 0;
      sumL += l;
      sumR += r;
      sumLR += l * r;
      sumL2 += l * l;
      sumR2 += r * r;
      const mid = (l + r) / 2;
      const side = (l - r) / 2;
      sumMid2 += mid * mid;
      sumSide2 += side * side;
    }
    const count = Math.max(1, safeFrames);
    const meanL = sumL / count;
    const meanR = sumR / count;
    const cov = sumLR / count - meanL * meanR;
    const varL = Math.max(0, sumL2 / count - meanL * meanL);
    const varR = Math.max(0, sumR2 / count - meanR * meanR);
    const denom = Math.sqrt(varL * varR);
    stereoCorrelation = denom > 1e-12 ? clamp(cov / denom, -1, 1) : 1;
    const midRms = Math.sqrt(sumMid2 / count);
    const sideRms = Math.sqrt(sumSide2 / count);
    stereoWidth = midRms > 1e-9 ? clamp(sideRms / midRms, 0, 2) : sideRms > 1e-9 ? 2 : 0;
  }

  const integrated = finiteLufs(integratedLoudness(list, rate).lufs);
  const shortTerm =
    options.shortTermSec !== undefined
      ? finiteLufs(shortTermLufs(list, rate, options.shortTermSec))
      : finiteLufs(shortTermLufs(list, rate));

  return {
    integratedLufs: integrated,
    shortTermLufs: shortTerm,
    samplePeak: round(samplePeak, 4),
    peakDb: round(peakDb, 2),
    rmsDb: round(rmsDb, 2),
    headroomDb: round(Math.max(0, -peakDb), 2),
    crestFactorDb: round(Math.max(0, peakDb - rmsDb), 2),
    clippingSamples,
    stereoCorrelation: round(stereoCorrelation, 3),
    stereoWidth: round(stereoWidth, 3),
    durationSec: round(safeFrames / rate, 3),
    sampleRate: rate,
    frames: safeFrames,
    silence,
  };
}

/** Convenience: metric report from an `AudioBuffer`-like object. */
export function analyzeAudioBuffer(
  buffer: {
    numberOfChannels: number;
    sampleRate: number;
    length: number;
    getChannelData(channel: number): Float32Array;
  },
  options: AudioMetricOptions = {},
): AudioMetrics {
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    channels.push(buffer.getChannelData(channel));
  }
  return analyzeAudioMetrics(channels, buffer.sampleRate, options);
}

/** Peak of a set of channels in dBFS; −120 for silence. */
export function peakDbOf(channels: readonly Float32Array[]): number {
  return round(linearToDb(peakOf([...channels])), 2);
}
