/**
 * PulseDeck v3.18 — mic cleanup chain (Phase 10).
 *
 * Pure, deterministic post-processing for recorded takes: noise gate with
 * hold, simple high-band de-esser and auto-gain toward a target RMS. Neutral
 * defaults pass the input through bit-for-bit (after finite sanitisation), so
 * old takes do not change unless cleanup is enabled.
 */

export interface MicCleanupSettings {
  /** Gate threshold in dBFS; −80 = gate off (default). */
  gateThresholdDb: number;
  /** Hold time in ms after the signal drops below the gate. */
  gateHoldMs: number;
  /** De-esser split frequency in Hz. */
  deEssHz: number;
  /** De-esser amount 0…1 (0 = off). */
  deEssAmount: number;
  /** Auto-gain toward targetRmsDb. */
  autoGain: boolean;
  /** Target RMS in dBFS. */
  targetRmsDb: number;
  /** Maximum auto-gain boost in dB. */
  maxGainDb: number;
}

export const NEUTRAL_MIC_CLEANUP: MicCleanupSettings = {
  gateThresholdDb: -80,
  gateHoldMs: 60,
  deEssHz: 6000,
  deEssAmount: 0,
  autoGain: false,
  targetRmsDb: -18,
  maxGainDb: 12,
};

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

export function normalizeMicCleanup(raw: unknown): MicCleanupSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...NEUTRAL_MIC_CLEANUP };
  const value = raw as Record<string, unknown>;
  const num = (key: string, fallback: number, min: number, max: number): number => {
    const n = Number(value[key]);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  return {
    gateThresholdDb: num('gateThresholdDb', NEUTRAL_MIC_CLEANUP.gateThresholdDb, -80, 0),
    gateHoldMs: num('gateHoldMs', NEUTRAL_MIC_CLEANUP.gateHoldMs, 0, 500),
    deEssHz: num('deEssHz', NEUTRAL_MIC_CLEANUP.deEssHz, 2000, 12000),
    deEssAmount: num('deEssAmount', 0, 0, 1),
    autoGain: value.autoGain === true,
    targetRmsDb: num('targetRmsDb', NEUTRAL_MIC_CLEANUP.targetRmsDb, -36, -6),
    maxGainDb: num('maxGainDb', NEUTRAL_MIC_CLEANUP.maxGainDb, 0, 24),
  };
}

export function isNeutralMicCleanup(settings: MicCleanupSettings): boolean {
  return (
    settings.gateThresholdDb <= -80 &&
    settings.deEssAmount <= 0 &&
    settings.autoGain !== true
  );
}

/** Process one recorded take through the mic cleanup chain. */
export function processMicCleanupBlock(
  input: Float32Array | readonly number[],
  sampleRate: number,
  rawSettings: Partial<MicCleanupSettings> | MicCleanupSettings | null | undefined,
): Float32Array<ArrayBuffer> {
  const settings = normalizeMicCleanup({ ...NEUTRAL_MIC_CLEANUP, ...(rawSettings ?? {}) });
  const frames = input.length;
  const output = new Float32Array(new ArrayBuffer(frames * 4));
  const safeRate = Math.max(8000, Number.isFinite(sampleRate) ? sampleRate : 44100);
  const neutral = isNeutralMicCleanup(settings);
  if (neutral) {
    for (let index = 0; index < frames; index += 1) {
      const sample = Number(input[index] ?? 0);
      output[index] = Number.isFinite(sample) ? sample : 0;
    }
    return output;
  }

  if (settings.autoGain) {
    // Pre-compute RMS gain reduction/boost from the input envelope.
    let sum = 0;
    let count = 0;
    for (let index = 0; index < frames; index += 1) {
      const sample = Number(input[index] ?? 0);
      if (Number.isFinite(sample)) {
        sum += sample * sample;
        count += 1;
      }
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    const rmsDb = rms > 1e-9 ? 20 * Math.log10(rms) : -120;
    if (rms > 1e-9 && rmsDb < settings.targetRmsDb) {
      const gainDb = Math.min(settings.maxGainDb, settings.targetRmsDb - rmsDb);
      const gain = 10 ** (Math.min(gainDb, 24) / 20);
      for (let index = 0; index < frames; index += 1) {
        const sample = Number(input[index] ?? 0);
        output[index] = Number.isFinite(sample) ? sample * gain : 0;
      }
    } else {
      for (let index = 0; index < frames; index += 1) {
        const sample = Number(input[index] ?? 0);
        output[index] = Number.isFinite(sample) ? sample : 0;
      }
    }
  } else {
    for (let index = 0; index < frames; index += 1) {
      const sample = Number(input[index] ?? 0);
      output[index] = Number.isFinite(sample) ? sample : 0;
    }
  }

  // Noise gate with hold (dBFS threshold).
  if (settings.gateThresholdDb > -80) {
    const threshold = 10 ** (settings.gateThresholdDb / 20);
    const holdSamples = Math.round((settings.gateHoldMs / 1000) * safeRate);
    const attack = 1 - Math.exp(-1 / (0.002 * safeRate));
    const release = 1 - Math.exp(-1 / (0.05 * safeRate));
    let envelope = 0;
    let holdLeft = 0;
    let gate = 0;
    for (let index = 0; index < frames; index += 1) {
      const level = Math.abs(output[index] ?? 0);
      envelope += (level > envelope ? attack : release) * (level - envelope);
      if (Math.abs(output[index] ?? 0) >= threshold) {
        holdLeft = holdSamples;
      } else if (holdLeft > 0) {
        holdLeft -= 1;
      }
      const target = Math.abs(output[index] ?? 0) >= threshold || holdLeft > 0 ? 1 : 0;
      gate += (target > gate ? attack * 4 : release * 0.4) * (target - gate);
      gate = clamp(gate, 0, 1);
      output[index] = (output[index] ?? 0) * gate;
    }
  }

  // High-band de-esser: reduce the high-passed band when its envelope is hot.
  if (settings.deEssAmount > 0) {
    const alpha = 1 - Math.exp((-2 * Math.PI * settings.deEssHz) / safeRate);
    let low = 0;
    let highEnv = 0;
    const envAttack = 1 - Math.exp(-1 / (0.001 * safeRate));
    const envRelease = 1 - Math.exp(-1 / (0.03 * safeRate));
    for (let index = 0; index < frames; index += 1) {
      const sample = output[index] ?? 0;
      low += alpha * (sample - low);
      const high = sample - low;
      const level = Math.abs(high);
      highEnv += (level > highEnv ? envAttack : envRelease) * (level - highEnv);
      const ratio = settings.deEssAmount;
      const reduced = high / (1 + highEnv * ratio * 8);
      output[index] = low + reduced;
    }
  }

  for (let index = 0; index < frames; index += 1) {
    const value = output[index] ?? 0;
    output[index] = Number.isFinite(value) ? Math.max(-1.5, Math.min(1.5, value)) : 0;
  }
  return output;
}

/** Convenience name for recorded takes. */
export function cleanupTake(
  input: Float32Array | readonly number[],
  sampleRate: number,
  settings?: Partial<MicCleanupSettings> | null,
): Float32Array<ArrayBuffer> {
  return processMicCleanupBlock(input, sampleRate, settings);
}
