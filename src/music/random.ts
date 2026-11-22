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
