/**
 * Representative PulseDeck 1.0 project fixtures.
 *
 * These are hand-authored raw documents in the exact shape the shipped 1.0
 * build writes to localStorage and export files. They intentionally do not
 * import the current presets: migration must be proven against independent 1.0
 * data, including shorter lanes, note gates, open hats and a mutated seed.
 */

import type { StepEvent } from '../../src/types/studio';

function lane(hits: Array<Partial<StepEvent> & { step: number }>): StepEvent[] {
  const byStep = new Map(hits.map((hit) => [hit.step, hit]));
  return Array.from({ length: 16 }, (_, step) => {
    const hit = byStep.get(step);
    if (!hit) return { step, active: false, velocity: 0 };
    return { ...hit, step, active: true, velocity: hit.velocity ?? 0.8 } as StepEvent;
  });
}

/** A phonk-style 1.0 project with an 8-step drum loop and a variation seed. */
export const V1_PHONK_FIXTURE = {
  title: 'V1 PHONK FIXTURE',
  bpm: 134,
  scale: 'D_phrygian',
  swing: 0.52,
  sidechain: 0.62,
  drive: 0.72,
  filterHz: 11000,
  tracks: {
    drums: lane([
      { step: 0, velocity: 1, accent: true },
      { step: 2, velocity: 0.34 },
      { step: 3, velocity: 0.84 },
      { step: 6, velocity: 0.9 },
      { step: 8, velocity: 0.96, accent: true },
      { step: 11, velocity: 0.8 },
      { step: 14, velocity: 0.86 },
      { step: 15, velocity: 0.36 },
    ]),
    bass808: lane([
      { step: 0, degree: 0, velocity: 0.95, accent: true },
      { step: 1, degree: -1, velocity: 0.58, glide: true },
      { step: 6, degree: 3, velocity: 0.82 },
      { step: 8, degree: 0, velocity: 0.94, length: 4 },
      { step: 11, degree: 2, velocity: 0.7 },
    ]),
    hook: lane([
      { step: 2, degree: 7, velocity: 0.72 },
      { step: 5, degree: 10, velocity: 0.62 },
      { step: 8, degree: 12, velocity: 0.7, accent: true },
      { step: 13, degree: 10, velocity: 0.6 },
    ]),
    pad: lane([
      { step: 0, degree: 0, velocity: 0.78 },
      { step: 6, degree: 2, velocity: 0.52, accent: true },
      { step: 8, degree: 3, velocity: 0.7 },
    ]),
  },
  sections: [
    { id: 'intro', name: 'INTRO', bars: 4, activeTracks: ['pad'], filterTargetHz: 900, driveTarget: 0.35 },
    {
      id: 'drop',
      name: 'MAIN DROP',
      bars: 8,
      activeTracks: ['drums', 'bass808', 'hook', 'pad'],
      filterTargetHz: 8500,
      driveTarget: 0.72,
    },
    { id: 'break', name: 'BREAK', bars: 4, activeTracks: ['hook', 'pad'], filterTargetHz: 3200, driveTarget: 0.45 },
    { id: 'outro', name: 'OUTRO', bars: 4, activeTracks: ['drums', 'pad'], filterTargetHz: 1800, driveTarget: 0.5 },
  ],
  trackLengths: { drums: 8 },
  variationSeed: 3,
} as const;

/** A lo-fi-style 1.0 project with no track lengths and no variation seed. */
export const V1_LOFI_FIXTURE = {
  title: 'V1 LOFI FIXTURE',
  bpm: 86,
  scale: 'F_minor',
  swing: 0.62,
  sidechain: 0.35,
  drive: 0.28,
  filterHz: 4200,
  tracks: {
    drums: lane([
      { step: 0, velocity: 0.94, accent: true },
      { step: 4, velocity: 0.6 },
      { step: 7, velocity: 0.84 },
      { step: 10, velocity: 0.8 },
      { step: 12, velocity: 0.66, accent: true },
      { step: 15, velocity: 0.24 },
    ]),
    bass808: lane([
      { step: 0, degree: 0, velocity: 0.86, accent: true, length: 3 },
      { step: 6, degree: -1, velocity: 0.62 },
      { step: 8, degree: 2, velocity: 0.7 },
      { step: 12, degree: 0, velocity: 0.84, glide: true },
    ]),
    hook: lane([
      { step: 2, degree: 7, velocity: 0.6 },
      { step: 6, degree: 11, velocity: 0.56 },
      { step: 12, degree: 7, velocity: 0.58 },
    ]),
    pad: lane([
      { step: 0, degree: 0, velocity: 0.7, accent: true },
      { step: 8, degree: 3, velocity: 0.58 },
    ]),
  },
  sections: [
    { id: 'intro', name: 'INTRO', bars: 4, activeTracks: ['pad'], filterTargetHz: 1200, driveTarget: 0.2 },
    {
      id: 'drop',
      name: 'MAIN DROP',
      bars: 8,
      activeTracks: ['drums', 'bass808', 'hook', 'pad'],
      filterTargetHz: 4200,
      driveTarget: 0.3,
    },
    { id: 'outro', name: 'OUTRO', bars: 4, activeTracks: ['drums', 'pad'], filterTargetHz: 1600, driveTarget: 0.22 },
  ],
} as const;

/** The wrapper `Export project JSON` wrote in 1.0. */
export const V1_EXPORT_DOCUMENT = {
  format: 'pulsedeck-project',
  version: 1,
  title: 'Exported 1.0 song',
  persona: 'lofi',
  channels: {
    drums: { volume: 0.9, pan: -0.1 },
    bass808: { volume: 1, pan: 0 },
    hook: { volume: 0.8, pan: 0.2 },
    pad: { volume: 0.7, pan: 0 },
  },
  project: JSON.parse(JSON.stringify(V1_PHONK_FIXTURE)) as unknown,
} as const;
