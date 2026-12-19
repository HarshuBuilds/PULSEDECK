/**
 * PulseDeck v3.18 — shared velocity → timbre helper.
 *
 * The procedural voices used to each carry their own brightness curve. One
 * helper keeps cutoff, resonance and brightness consistent across the voices
 * while keeping the exact legacy numbers for existing notes.
 */

const clamp01 = (value: number): number =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

/** Filter peak multiplier for a velocity (soft notes stay dark). */
export function velocityBrightness(velocity: number): number {
  return 0.45 + clamp01(velocity) * 1.1;
}

/** Linear cutoff sweep from `baseHz` at velocity 0 to `baseHz + rangeHz` at 1. */
export function velocityCutoffHz(velocity: number, baseHz: number, rangeHz: number): number {
  return baseHz + clamp01(velocity) * rangeHz;
}

/** Linear resonance sweep from `baseQ` at velocity 0 to `baseQ + rangeQ` at 1. */
export function velocityResonance(velocity: number, baseQ: number, rangeQ: number): number {
  return baseQ + clamp01(velocity) * rangeQ;
}

/** Shared drive scale for waveshaper stages (0 at silence, 1 at full hit). */
export function velocityDrive(velocity: number, base = 0, range = 1): number {
  return base + clamp01(velocity) * range;
}

export interface VelocityTimbre {
  /** 0.45…1.55 filter peak multiplier (same curve as the hook voice). */
  brightness: number;
  /** 0.65…1.35 cutoff scale. */
  cutoffScale: number;
  /** −0.4…+0.4 resonance offset. */
  resonanceDelta: number;
  /** 0…1 drive amount. */
  drive: number;
}

/** One call for voices that need several velocity-shaped values. */
export function velocityTimbre(velocity: number): VelocityTimbre {
  const amount = clamp01(velocity);
  return {
    brightness: velocityBrightness(amount),
    cutoffScale: 0.65 + amount * 0.7,
    resonanceDelta: (amount - 0.5) * 0.8,
    drive: amount,
  };
}
