/**
 * PulseDeck v2.6 — arrangement energy (P2).
 *
 * Energy is arrangement data: who plays, how hard, how open the filter is.
 * These helpers produce reproducible energy arcs and prove the contrast.
 */

export type EnergyShape = 'rise' | 'arch' | 'verse_chorus' | 'wave';

const SHAPES: Record<EnergyShape, number[]> = {
  rise: [0.4, 0.55, 0.7, 0.85, 0.95],
  arch: [0.38, 0.58, 0.78, 0.94, 0.62, 0.44],
  verse_chorus: [0.55, 0.9, 0.6, 0.95, 0.5],
  wave: [0.45, 0.62, 0.92, 0.55, 0.88, 0.5],
};

/** Pick `count` energies from a named shape, interpolating when needed. */
export function energyArc(count: number, shape: EnergyShape = 'rise'): number[] {
  const base = SHAPES[shape] ?? SHAPES.rise;
  if (count <= 0) return [];
  if (count === base.length) return [...base];
  if (count === 1) return [0.6];
  return Array.from({ length: count }, (_, index) => {
    const position = (index / (count - 1)) * (base.length - 1);
    const low = Math.floor(position);
    const high = Math.min(base.length - 1, low + 1);
    const mix = position - low;
    return Math.round((base[low]! * (1 - mix) + base[high]! * mix) * 100) / 100;
  });
}

/** Highest minus lowest energy — the contrast an arrangement actually has. */
export function energyDelta(energies: number[]): number {
  if (energies.length === 0) return 0;
  return Math.round((Math.max(...energies) - Math.min(...energies)) * 100) / 100;
}
