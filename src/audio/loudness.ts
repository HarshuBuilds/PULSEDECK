/**
 * PulseDeck v3.2 — loudness measurement and −14 LUFS normalisation.
 *
 * A trimmed BS.1770 implementation: K-weighting (a +4 dB high shelf at
 * 1.68 kHz into a 38 Hz high-pass, coefficients derived for whatever sample
 * rate the render uses), 400 ms blocks with 75 % overlap, an absolute −70 LUFS
 * gate and the −10 LU relative gate. No dependencies, and it runs on plain
 * `Float32Array`s, so the same measurement covers the browser render and the
 * headless one.
 *
 * It is an approximation of the standard, not a certified meter: the shelf and
 * high-pass are the published shapes, the channel weighting is 1.0 for L/R.
 */

const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
const BLOCK_SEC = 0.4;
const HOP_SEC = 0.1;

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ high shelf, normalised so a1/a2 are the only denominators. */
function highShelf(fs: number, f0: number, gainDb: number, q: number): Biquad {
  const A = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const sqrtA = Math.sqrt(A);

  const b0 = A * (A + 1 + (A - 1) * cos + 2 * sqrtA * alpha);
  const b1 = -2 * A * (A - 1 + (A + 1) * cos);
  const b2 = A * (A + 1 + (A - 1) * cos - 2 * sqrtA * alpha);
  const a0 = A + 1 - (A - 1) * cos + 2 * sqrtA * alpha;
  const a1 = 2 * (A - 1 - (A + 1) * cos);
  const a2 = A + 1 - (A - 1) * cos - 2 * sqrtA * alpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** RBJ high pass — BS.1770's RLB stage. */
function highPass(fs: number, f0: number, q: number): Biquad {
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;

  return {
    b0: ((1 + cos) / 2) / a0,
    b1: (-(1 + cos)) / a0,
    b2: ((1 + cos) / 2) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** K-weighting pair for this sample rate. */
export function kWeightingBiquads(sampleRate: number): [Biquad, Biquad] {
  return [
    highShelf(sampleRate, 1681.974450955533, 3.999843853973347, 0.7071752369554196),
    highPass(sampleRate, 38.13547087602444, 0.5003270373238773),
  ];
}

function runBiquad(input: Float32Array, filter: Biquad, output: Float32Array): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  for (let index = 0; index < input.length; index += 1) {
    const x = input[index] ?? 0;
    const y =
      filter.b0 * x + filter.b1 * x1 + filter.b2 * x2 - filter.a1 * y1 - filter.a2 * y2;
    output[index] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
}

/** Apply the two K-weighting stages; returns a new buffer per channel. */
export function kWeight(channels: Float32Array[], sampleRate: number): Float32Array[] {
  const [shelf, rlb] = kWeightingBiquads(sampleRate);
  return channels.map((channel) => {
    const staged = new Float32Array(channel.length);
    const out = new Float32Array(channel.length);
    runBiquad(channel, shelf, staged);
    runBiquad(staged, rlb, out);
    return out;
  });
}

/** Short-term integration window from BS.1770 (3 s). */
export const SHORT_TERM_SEC = 3;

/**
 * Short-term loudness: K-weighted mean square over the last `windowSec`
 * seconds of the buffers, so a live meter integrates a musical phrase instead
 * of one analyser frame. Shorter material uses everything it has.
 */
export function shortTermLufs(
  channels: Float32Array[],
  sampleRate: number,
  windowSec = SHORT_TERM_SEC,
): number {
  if (channels.length === 0) return -Infinity;
  const frames = channels.reduce((min, channel) => Math.min(min, channel.length), Infinity);
  if (!Number.isFinite(frames) || frames === 0) return -Infinity;

  const windowFrames = Math.min(frames, Math.max(1, Math.round(windowSec * sampleRate)));
  const start = frames - windowFrames;
  const weighted = kWeight(
    channels.map((channel) => channel.subarray(start, frames)),
    sampleRate,
  );

  let meanSquare = 0;
  for (const channel of weighted) {
    let sum = 0;
    for (let index = 0; index < channel.length; index += 1) {
      const sample = channel[index] ?? 0;
      sum += sample * sample;
    }
    meanSquare += sum / channel.length;
  }
  if (meanSquare <= 1e-12) return -Infinity;
  return -0.691 + 10 * Math.log10(meanSquare);
}

export interface LoudnessResult {
  /** Integrated loudness in LUFS; -Infinity for silence. */
  lufs: number;
  /** Linear gain that would bring it to −14 LUFS (unclamped). */
  gain: number;
  /** Blocks that survived both gates. */
  blocks: number;
}

/** Integrated loudness (LUFS) of interleaved-by-channel PCM. */
export function integratedLoudness(
  channels: Float32Array[],
  sampleRate: number,
  target = -14,
): LoudnessResult {
  if (channels.length === 0) return { lufs: -Infinity, gain: 1, blocks: 0 };
  const frames = channels.reduce((min, channel) => Math.min(min, channel.length), Infinity);
  if (!Number.isFinite(frames) || frames === 0) {
    return { lufs: -Infinity, gain: 1, blocks: 0 };
  }

  const weighted = kWeight(channels, sampleRate);
  const blockFrames = Math.max(1, Math.round(BLOCK_SEC * sampleRate));
  const hopFrames = Math.max(1, Math.round(HOP_SEC * sampleRate));

  const energies: number[] = [];
  for (let start = 0; start + blockFrames <= frames; start += hopFrames) {
    let meanSquare = 0;
    for (const channel of weighted) {
      let sum = 0;
      for (let index = start; index < start + blockFrames; index += 1) {
        const sample = channel[index] ?? 0;
        sum += sample * sample;
      }
      meanSquare += sum / blockFrames;
    }
    const loudness = -0.691 + 10 * Math.log10(Math.max(1e-12, meanSquare));
    if (loudness > ABSOLUTE_GATE_LUFS) energies.push(meanSquare);
  }

  if (energies.length === 0) return { lufs: -Infinity, gain: 1, blocks: 0 };

  const absoluteMean = energies.reduce((sum, value) => sum + value, 0) / energies.length;
  const relativeGate = -0.691 + 10 * Math.log10(Math.max(1e-12, absoluteMean)) + RELATIVE_GATE_LU;

  let kept = 0;
  let keptSum = 0;
  for (const energy of energies) {
    if (-0.691 + 10 * Math.log10(Math.max(1e-12, energy)) <= relativeGate) continue;
    kept += 1;
    keptSum += energy;
  }

  if (kept === 0) return { lufs: -Infinity, gain: 1, blocks: 0 };

  const mean = keptSum / kept;
  const lufs = -0.691 + 10 * Math.log10(Math.max(1e-12, mean));
  return { lufs, gain: 10 ** ((target - lufs) / 20), blocks: kept };
}

export interface NormalizeResult extends LoudnessResult {
  /** Gain actually applied (capped so the render cannot clip). */
  appliedGain: number;
  before: number;
  after: number;
  peak: number;
}

/**
 * Normalise PCM to `target` LUFS. The gain is capped so the result's peak stays
 * below `ceiling` (0.98 by default), which keeps the file legal for a DAW
 * import; `appliedGain` reports the value actually used.
 */
export function normalizeToLufs(
  channels: Float32Array[],
  sampleRate: number,
  target = -14,
  ceiling = 0.98,
): NormalizeResult {
  const measured = integratedLoudness(channels, sampleRate, target);

  let peak = 0;
  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      const value = Math.abs(channel[index] ?? 0);
      if (value > peak) peak = value;
    }
  }

  const ceilingGain = peak > 0 ? ceiling / peak : 1;
  const appliedGain = Math.min(measured.gain, ceilingGain);
  if (!Number.isFinite(appliedGain) || appliedGain === 1) {
    return { ...measured, appliedGain: 1, before: measured.lufs, after: measured.lufs, peak };
  }

  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      channel[index] = (channel[index] ?? 0) * appliedGain;
    }
  }

  const after = integratedLoudness(channels, sampleRate, target).lufs;
  return { ...measured, appliedGain, before: measured.lufs, after, peak };
}

/** Peak of a set of channels, linear. */
export function peakOf(channels: Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      const value = Math.abs(channel[index] ?? 0);
      if (value > peak) peak = value;
    }
  }
  return peak;
}

/**
 * v3.14 — RMS in dBFS for one strip meter frame, floored at −100 dB.
 * Pure, so the per-strip meters (item 9) and their tests share one formula
 * with the engine's lane meters.
 */
export function rmsDbOf(samples: Float32Array): number {
  if (samples.length === 0) return -100;
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index] ?? 0;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / samples.length);
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

/**
 * v3.14 — RMS dBFS read from an analyser's time-domain frame. `buffer` is
 * reused by the caller across frames; a too-small buffer is replaced by a
 * local one only when no reusable buffer is supplied.
 */
export function analyserRmsDb(
  analyser: Pick<AnalyserNode, 'fftSize' | 'getFloatTimeDomainData'>,
  buffer?: Float32Array<ArrayBuffer>,
): number {
  const frame =
    buffer && buffer.length === analyser.fftSize
      ? buffer
      : new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(frame);
  return rmsDbOf(frame);
}
