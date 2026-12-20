/**
 * PulseDeck v3.18 — pure 4-pole resonant ladder low-pass core (Phase 6).
 *
 * Node-testable and deterministic. The WebAudio wrapper uses a native
 * 24 dB/oct fallback when AudioWorklet is unavailable (for example the
 * headless offline renderer), keeping renders deterministic everywhere.
 */

export interface LadderParams {
  cutoffHz: number;
  /** 0…0.95 self-oscillation-adjacent resonance. */
  resonance: number;
  /** Pre-filter saturation drive, 1 = neutral. */
  drive?: number;
}

export interface LadderState {
  s1: number;
  s2: number;
  s3: number;
  s4: number;
}

export function createLadderState(): LadderState {
  return { s1: 0, s2: 0, s3: 0, s4: 0 };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** One-pole coefficient for a bilinear-transform low-pass stage. */
export function ladderCoefficient(cutoffHz: number, sampleRate: number): number {
  const safeRate = Math.max(1, sampleRate);
  const hz = clamp(cutoffHz, 10, safeRate * 0.45);
  const g = Math.tan((Math.PI * hz) / safeRate);
  return g / (1 + g);
}

/** Process one sample through four cascaded one-pole stages with feedback. */
export function processLadderSample(
  state: LadderState,
  input: number,
  coefficient: number,
  resonance: number,
  drive = 1,
): number {
  if (!Number.isFinite(input)) input = 0;
  const k = clamp(resonance, 0, 0.95) * 4;
  const driven = Math.tanh(input * clamp(drive, 0.1, 8));
  const feedback = Math.tanh(driven - k * state.s4);
  state.s1 += coefficient * (feedback - state.s1);
  state.s2 += coefficient * (state.s1 - state.s2);
  state.s3 += coefficient * (state.s2 - state.s3);
  state.s4 += coefficient * (state.s3 - state.s4);
  if (!Number.isFinite(state.s4)) {
    state.s1 = state.s2 = state.s3 = state.s4 = 0;
    return 0;
  }
  // Compensate the ladder feedback DC loss so the passband stays near unity.
  const compensated = state.s4 * (1 + k * 0.75);
  return Math.max(-1.5, Math.min(1.5, compensated));
}

/**
 * Process a block of samples. `oversample` repeats the integrated coefficient
 * twice per input sample for a closer analog knee (still deterministic).
 */
export function processLadderBlock(
  input: Float32Array | readonly number[],
  sampleRate: number,
  params: LadderParams,
): Float32Array<ArrayBuffer> {
  const output = new Float32Array(new ArrayBuffer(input.length * 4));
  const base = ladderCoefficient(params.cutoffHz, sampleRate);
  // Two half-steps approximate 2x oversampling.
  const g = 1 - Math.sqrt(1 - base);
  const state = createLadderState();
  for (let index = 0; index < input.length; index += 1) {
    const sample = Number(input[index] ?? 0);
    let y = processLadderSample(state, sample, g, params.resonance, params.drive ?? 1);
    y = processLadderSample(state, sample, g, params.resonance, params.drive ?? 1);
    output[index] = y;
  }
  return output;
}

/** Measure gain at one frequency (dB) for tests and calibration. */
export function ladderGainDb(
  frequencyHz: number,
  cutoffHz: number,
  resonance: number,
  sampleRate = 44100,
): number {
  const frames = Math.max(2048, Math.round(sampleRate * 0.25));
  const input = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    input[index] = Math.sin((2 * Math.PI * frequencyHz * index) / sampleRate);
  }
  const output = processLadderBlock(input, sampleRate, { cutoffHz, resonance, drive: 1 });
  let inRms = 0;
  let outRms = 0;
  const from = Math.floor(frames / 2);
  for (let index = from; index < frames; index += 1) {
    inRms += (input[index] ?? 0) ** 2;
    outRms += (output[index] ?? 0) ** 2;
  }
  const ratio = Math.sqrt(outRms / Math.max(1e-12, inRms));
  return 20 * Math.log10(Math.max(1e-9, ratio));
}
