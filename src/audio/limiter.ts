/**
 * PulseDeck v3.10 — true-peak style limiting (phase 4).
 *
 * The offline path gets a real lookahead brickwall limiter that runs on plain
 * `Float32Array`s, so a bounce can never overshoot the ceiling at the encoder.
 * The live path starts on a soft-clip shaper (a native node that needs no async
 * module load). `AudioEngine.ensureGraph()` then calls `upgradeLimiter()`, which
 * loads `public/worklets/true-peak-limiter.js` and swaps the shaper for that
 * worklet between the glue compressor and the analyser. The shaper stays in the
 * chain when a host has no AudioWorklet or the module fails to load.
 */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Output ceiling: −1.0 dBTP leaves inter-sample headroom for DACs. */
export const LIMITER_CEILING_DB = -1.0;
/** Lookahead window the limiter inspects before the audio arrives. */
export const LIMITER_LOOKAHEAD_SEC = 0.003;
/** Release time constant; program dependent in feel, fixed here for parity. */
export const LIMITER_RELEASE_SEC = 0.08;
/** Where the AudioWorklet version of the ceiling lives. */
export const LIMITER_WORKLET_URL = '/worklets/true-peak-limiter.js';
export const LIMITER_WORKLET_NAME = 'pulse-true-peak-limiter';

/** Linear amplitude of a dBFS value. */
export function dbToLinear(db: number): number {
  return 10 ** (db / 20);
}

/** Catmull-Rom cubic interpolation at fractional offset `t` between `y1` and `y2`. */
function catmullRom(y0: number, y1: number, y2: number, y3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * y1 +
      (-y0 + y2) * t +
      (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
      (-y0 + 3 * y1 - 3 * y2 + y3) * t3)
  );
}

/** 4x cubic inter-sample peak across `[y1, y2]` using surrounding context `[y0, y3]`. */
function cubicTruePeak(y0: number, y1: number, y2: number, y3: number): number {
  return Math.max(
    Math.abs(y1),
    Math.abs(catmullRom(y0, y1, y2, y3, 0.25)),
    Math.abs(catmullRom(y0, y1, y2, y3, 0.5)),
    Math.abs(catmullRom(y0, y1, y2, y3, 0.75)),
  );
}

/**
 * Lookahead limiter. Applies a forward-looking gain envelope so no sample or
 * 4x cubic inter-sample peak exceeds `ceilingDb`, with an instant attack (it
 * knows the peak in advance) and a smooth release. Quiet material passes with
 * gain exactly 1.
 *
 * The buffers are modified in place.
 */
export function applyLookaheadLimiter(
  channels: Float32Array[],
  sampleRate: number,
  ceilingDb = LIMITER_CEILING_DB,
  lookaheadSec = LIMITER_LOOKAHEAD_SEC,
): void {
  const frames = channels[0]?.length ?? 0;
  if (frames === 0 || channels.length === 0) return;

  const ceiling = dbToLinear(ceilingDb);
  const lookahead = Math.max(1, Math.round(lookaheadSec * sampleRate));

  // Per-sample 4x cubic true-peak across the channels, then one linear-time
  // forwardMax pass for `[i, i + lookahead)`.
  const peaks = new Float32Array(frames);
  for (const channel of channels) {
    for (let index = 0; index < frames; index += 1) {
      const y1 = channel[index] ?? 0;
      const y0 = index >= 1 ? (channel[index - 1] ?? y1) : y1;
      const y2 = index + 1 < frames ? (channel[index + 1] ?? y1) : y1;
      const y3 = index + 2 < frames ? (channel[index + 2] ?? y2) : y2;
      const value = cubicTruePeak(y0, y1, y2, y3);
      if (value > peaks[index]!) peaks[index] = value;
    }
  }

  const envelope = forwardMax(peaks, lookahead);
  let maxPeak = 0;
  for (let index = 0; index < frames; index += 1) {
    if (envelope[index]! > maxPeak) maxPeak = envelope[index]!;
  }

  // Nothing over the ceiling: leave the render untouched (bit-exact).
  if (maxPeak <= ceiling) return;

  const releaseCoefficient = 1 - Math.exp(-1 / (LIMITER_RELEASE_SEC * sampleRate));
  let gain = 1;
  for (let index = 0; index < frames; index += 1) {
    const peak = envelope[index]!;
    const target = peak > ceiling ? ceiling / peak : 1;
    if (target < gain) {
      // Attack: follow the lookahead target exactly, so the ceiling holds.
      gain = target;
    } else {
      // Release: ease back to unity instead of pumping.
      gain += releaseCoefficient * (target - gain);
      if (gain > target) gain = target;
    }
    for (const channel of channels) {
      channel[index] = (channel[index] ?? 0) * gain;
    }
  }
}

/** Peak of one or more channels, in linear amplitude. */
export function peakOfChannels(channels: Float32Array[]): number {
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
 * `out[i] = max(values[i … i + window - 1])` in three linear passes: a running
 * max from each block start and one to each block end, then the overlap of the
 * two. A window that runs past the last sample keeps the partial max.
 */
export function forwardMax(values: Float32Array, window: number): Float32Array {
  const frames = values.length;
  const out = new Float32Array(frames);
  if (frames === 0) return out;
  const width = Math.max(1, Math.min(window, frames));
  const fromLeft = new Float32Array(frames);
  const fromRight = new Float32Array(frames);

  for (let index = 0; index < frames; index += 1) {
    const value = values[index]!;
    fromLeft[index] = index % width === 0 ? value : Math.max(value, fromLeft[index - 1]!);
  }
  for (let index = frames - 1; index >= 0; index -= 1) {
    const value = values[index]!;
    fromRight[index] =
      index === frames - 1 || (index + 1) % width === 0
        ? value
        : Math.max(value, fromRight[index + 1]!);
  }

  for (let index = 0; index < frames; index += 1) {
    const last = index + width - 1;
    out[index] =
      last < frames ? Math.max(fromRight[index]!, fromLeft[last]!) : fromRight[index]!;
  }

  return out;
}

/**
 * Soft-ceiling curve for the live master bus: linear below the ceiling, then a
 * tanh knee that approaches it. Never lets a sample past `ceilingDb`.
 */
export function softCeilingCurve(
  ceilingDb = LIMITER_CEILING_DB,
  drive = 1.6,
): Float32Array<ArrayBuffer> {
  const ceiling = clamp(dbToLinear(ceilingDb), 0.05, 1);
  const samples = 2048;
  const curve = new Float32Array(samples);
  const knee = ceiling * 0.82;

  for (let index = 0; index < samples; index += 1) {
    const x = (index / (samples - 1)) * 2 - 1;
    const magnitude = Math.abs(x);
    const shaped =
      magnitude <= knee
        ? magnitude
        : knee + (ceiling - knee) * Math.tanh(((magnitude - knee) / (1 - knee)) * drive);
    curve[index] = Math.sign(x) * Math.min(ceiling, shaped);
  }

  return curve;
}

/**
 * Load the lookahead limiter worklet. Returns null when the host has no
 * AudioWorklet (or the module fails), so the caller keeps the soft ceiling.
 */
export async function prepareLimiterWorklet(
  ctx: BaseAudioContext,
): Promise<AudioWorkletNode | null> {
  const audioWorklet = (ctx as BaseAudioContext & {
    audioWorklet?: { addModule(url: string): Promise<void> };
  }).audioWorklet;
  if (!audioWorklet || typeof AudioWorkletNode === 'undefined') return null;

  try {
    await audioWorklet.addModule(LIMITER_WORKLET_URL);
    return new AudioWorkletNode(ctx, LIMITER_WORKLET_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
  } catch {
    return null;
  }
}

/** Build the live soft-ceiling shaper: insert it before the analyser. */
export function buildSoftCeilingLimiter(
  ctx: BaseAudioContext,
  ceilingDb = LIMITER_CEILING_DB,
): WaveShaperNode {
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '4x';
  shaper.curve = softCeilingCurve(ceilingDb);
  return shaper;
}
