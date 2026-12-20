/**
 * PulseDeck — deterministic randomness for reproducible renders (v2.1).
 *
 * Live playback should feel human, so the engine defaults to `Math.random()`.
 * A headless render passes a seed instead: the crackle bed and convolution tail
 * are then byte-identical between runs, which is what makes a composed WAV
 * checkable and a song file truly reproducible.
 */

export type Rng = () => number;

/** mulberry32 — tiny, fast, good enough for noise shaping. */
export function createRng(seed: number): Rng {
  let state = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Stable seed from a song title/style, so `jazz` always renders the same bed. */
export function seedFrom(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Hash a seed plus position/part labels into an unsigned 32-bit integer. */
export function hashParts(...parts: Array<string | number>): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    const text = String(part);
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0x2c;
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x5bd1e995);
  hash ^= hash >>> 15;
  return hash >>> 0;
}

/**
 * Per-part deterministic RNG (v3.18 performance model v2). The stream depends
 * on the part id, bar and step only, so editing or reordering another lane
 * never changes this part's rolls.
 */
export function partRng(
  seed: number,
  partId: string,
  bar = 0,
  step = 0,
  salt = 0,
): Rng {
  return createRng(hashParts(seed, partId, Math.round(bar), Math.round(step), salt));
}

/** Single per-part probability roll in 0…1. */
export function partRoll(
  seed: number,
  partId: string,
  bar = 0,
  step = 0,
  salt = 0,
): number {
  return partRng(seed, partId, bar, step, salt)();
}

/**
 * Bell-curved jitter in [−1, +1]: the mean of three per-part uniforms is
 * bell-shaped around zero, so most notes sit close to the grid and outliers
 * are rare (instead of the flat distribution of a single uniform).
 */
export function bellJitter(
  seed: number,
  partId: string,
  bar = 0,
  step = 0,
  salt = 0,
): number {
  const rng = partRng(seed, partId, bar, step, salt);
  const mean = (rng() + rng() + rng()) / 3;
  return (mean - 0.5) * 2;
}
