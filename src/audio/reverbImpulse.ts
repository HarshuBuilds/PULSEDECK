/**
 * PulseDeck v3.10 — deterministic convolution reverb impulse builder.
 *
 * The old impulse was raw decaying white noise through one pole of damping,
 * which sounds grainy and metallic. This builder keeps the same call shape but
 * adds the three things a believable room needs:
 *
 *   1. a 10–35 ms pre-delay, so note attacks stay dry and punchy;
 *   2. 15 decorrelated early reflections (12–75 ms), alternating polarity,
 *      skewed between the channels so the room has width;
 *   3. a filtered velvet-noise late tail (~1500 sparse ±1 pulses per second)
 *      with dual-band damping — highs die faster than lows.
 *
 * Everything comes from one seeded PRNG, so the same options give the same
 * buffer in a live `AudioContext` and in an `OfflineAudioContext`.
 */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Sparse pulse rate of the late tail. */
export const VELVET_DENSITY_HZ = 1500;
/** Number of decorrelated early-reflection taps. */
export const EARLY_REFLECTION_COUNT = 15;
/** Wet bus high-pass, so sub-bass never muddies the stereo tail. */
export const REVERB_HIGHPASS_HZ = 200;

export interface VelvetReverbOptions {
  /** −60 dB tail length in seconds. */
  decaySec: number;
  /** 0–1: highs decay faster and the early taps dimmer as it rises. */
  damping?: number;
  /** Pre-delay in seconds; derived from the decay when omitted. */
  preDelaySec?: number;
  /** Late-tail pulse rate, defaults to `VELVET_DENSITY_HZ`. */
  density?: number;
  seed?: number;
}

/** Pre-delay for a room size: 10 ms in a booth, 35 ms in a hall. */
export function reverbPreDelaySec(decaySec: number): number {
  return clamp(0.01 + clamp(decaySec, 0.15, 8) * 0.011, 0.01, 0.035);
}

/** Deterministic 32-bit PRNG (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 0x9e3779b1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a velvet-noise + early-reflection impulse. Peak and RMS are normalised
 * deterministically, so switching room size never jumps the return level.
 */
export function createVelvetReverbImpulse(
  ctx: BaseAudioContext,
  options: VelvetReverbOptions,
): AudioBuffer {
  const decaySec = clamp(options.decaySec, 0.15, 8);
  const damping = clamp(options.damping ?? 0.4, 0, 1);
  const density = clamp(options.density ?? VELVET_DENSITY_HZ, 200, 4000);
  const preDelaySec = clamp(
    options.preDelaySec ?? reverbPreDelaySec(decaySec),
    0,
    0.08,
  );
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * decaySec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const preDelaySamples = Math.min(length, Math.floor(preDelaySec * sampleRate));

  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    const random = seededRandom((options.seed ?? 1) * 2654435761 + channel * 7919);

    // One-pole coefficients for the dual band split.
    const lowCoefficient = 1 - Math.exp((-2 * Math.PI * 900) / sampleRate);
    const highCoefficient = 1 - Math.exp((-2 * Math.PI * 6000) / sampleRate);

    // Late tail: one ±1 pulse inside each density grid slot.
    const slotLength = Math.max(1, Math.round(sampleRate / density));
    let lowState = 0;
    let highState = 0;
    const highDecaySec = decaySec * (1 - 0.55 * damping);

    for (let index = preDelaySamples; index < length; index += 1) {
      const relative = index - preDelaySamples;
      const t = relative / sampleRate;
      const pulse = velvetPulse(relative, slotLength, (options.seed ?? 1) + channel * 31);

      lowState += lowCoefficient * (pulse - lowState);
      highState += highCoefficient * (pulse - highState);

      const lowEnv = Math.exp((-6.9 * t) / decaySec);
      const highEnv = Math.exp((-6.9 * t) / Math.max(0.05, highDecaySec));
      data[index] = lowState * lowEnv + highState * highEnv;
    }

    // Early reflections: sparse, decorrelated, alternating polarity.
    const roomScale = 0.7 + clamp(decaySec, 0.15, 4) * 0.28;
    for (let tap = 0; tap < EARLY_REFLECTION_COUNT; tap += 1) {
      const base = 0.012 + (tap / EARLY_REFLECTION_COUNT) * 0.063 * roomScale;
      const skew = (random() * 2 - 1) * 0.0025;
      const at = preDelaySamples + Math.round((base + skew * (channel === 0 ? 1 : -1)) * sampleRate);
      if (at < 0 || at >= length) continue;
      const amplitude = 0.55 * Math.exp(-tap * 0.16) * (1 - 0.35 * damping);
      data[at] += (tap % 2 === 0 ? 1 : -1) * amplitude * (channel === 0 ? 1 : 0.92);
    }

    // Deterministic RMS + peak normalisation on this channel.
    let sumSquares = 0;
    let peak = 0;
    for (let index = 0; index < length; index += 1) {
      const value = data[index] ?? 0;
      sumSquares += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    if (sumSquares > 0) {
      const rms = Math.sqrt(sumSquares / length);
      const gain = 0.05 / rms;
      const bounded = peak * gain > 0.98 ? 0.98 / peak : gain;
      for (let index = 0; index < length; index += 1) {
        data[index] = (data[index] ?? 0) * bounded;
      }
    }
  }

  return buffer;
}

/**
 * One sparse ±1 pulse per slot, placed deterministically inside the slot so
 * the same seed always yields the same tail.
 */
function velvetPulse(relativeSample: number, slotLength: number, seed: number): -1 | 0 | 1 {
  const slotIndex = Math.floor(relativeSample / slotLength);
  const hashed = (Math.imul(slotIndex + 1, 2654435761) + seed * 40503) >>> 0;
  if (relativeSample - slotIndex * slotLength !== hashed % slotLength) return 0;
  return hashed & 1 ? 1 : -1;
}

export interface ReverbBus {
  send: GainNode;
  /** Wet return level, so the acoustic width can be dialled live. */
  return: GainNode;
  convolver: ConvolverNode;
}

/**
 * Shared reverb bus: `send → HPF 200 → convolver → return → destination`.
 * Both the live engine and the exporter build it here.
 */
export function buildReverbBus(
  ctx: BaseAudioContext,
  destination: AudioNode,
  options: VelvetReverbOptions & { width?: number },
): ReverbBus {
  const maxHz = Math.max(100, ctx.sampleRate * 0.49);

  const send = ctx.createGain();
  send.gain.value = 1;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = Math.min(REVERB_HIGHPASS_HZ, maxHz);
  highpass.Q.value = 0.7;

  const convolver = ctx.createConvolver();
  // Our builder normalises deterministically, so the node must not rescale.
  try {
    convolver.normalize = false;
  } catch {
    // Some test backends reject the setter; the buffer is already scaled.
  }
  convolver.buffer = createVelvetReverbImpulse(ctx, options);

  const wetReturn = ctx.createGain();
  wetReturn.gain.value = options.width ?? 0.85;

  send.connect(highpass).connect(convolver).connect(wetReturn).connect(destination);

  return { send, return: wetReturn, convolver };
}
