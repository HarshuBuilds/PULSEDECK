/**
 * PulseDeck v3.18 — stage show direction presets (Phase 10).
 *
 * Named camera + light + orbit combinations an agent can cue with the
 * `direct_show` action. Pure data; the stage director / renderers can overlay
 * a preset on the section-driven direction.
 */

import type { StageDirection, StageShot } from './stageDirector';

export type ShowPresetId = 'hero' | 'booth' | 'orbit' | 'build' | 'drop' | 'finale' | 'opening';

export interface ShowPreset {
  id: ShowPresetId;
  name: string;
  detail: string;
  shot: StageShot;
  temperatureK: number;
  strobeHz: number;
  danceIntensity: 1 | 2 | 3;
  bloom: number;
  /** Camera orbit multiplier (1 = the shot's default orbit). */
  orbitRate: number;
}

export const SHOW_PRESETS: Record<ShowPresetId, ShowPreset> = {
  opening: {
    id: 'opening',
    name: 'Opening',
    detail: 'Wide establishing shot, warm light, gentle sway',
    shot: 'hero',
    temperatureK: 3000,
    strobeHz: 0,
    danceIntensity: 1,
    bloom: 0.3,
    orbitRate: 1,
  },
  hero: {
    id: 'hero',
    name: 'Hero',
    detail: 'Steady hero framing with soft key light',
    shot: 'hero',
    temperatureK: 3400,
    strobeHz: 0,
    danceIntensity: 1,
    bloom: 0.35,
    orbitRate: 1,
  },
  booth: {
    id: 'booth',
    name: 'Booth Close',
    detail: 'Push in on the DJ booth',
    shot: 'booth',
    temperatureK: 3800,
    strobeHz: 0,
    danceIntensity: 2,
    bloom: 0.45,
    orbitRate: 1,
  },
  orbit: {
    id: 'orbit',
    name: 'Crowd Orbit',
    detail: 'Slow orbit around the crowd, matches the 8D orbit',
    shot: 'crowdOrbit',
    temperatureK: 4200,
    strobeHz: 0,
    danceIntensity: 2,
    bloom: 0.5,
    orbitRate: 1.2,
  },
  build: {
    id: 'build',
    name: 'Build',
    detail: 'Crowd orbit with an accelerating riser strobe',
    shot: 'crowdOrbit',
    temperatureK: 4800,
    strobeHz: 4,
    danceIntensity: 2,
    bloom: 0.65,
    orbitRate: 2,
  },
  drop: {
    id: 'drop',
    name: 'Drop',
    detail: 'Wide drop shot, hot strobe and full dance',
    shot: 'dropWide',
    temperatureK: 6200,
    strobeHz: 12,
    danceIntensity: 3,
    bloom: 0.9,
    orbitRate: 1,
  },
  finale: {
    id: 'finale',
    name: 'Finale',
    detail: 'Wide finale with bright strobe and full dance',
    shot: 'dropWide',
    temperatureK: 5600,
    strobeHz: 8,
    danceIntensity: 3,
    bloom: 1,
    orbitRate: 1,
  },
};

export const SHOW_PRESET_LIST: ShowPreset[] = Object.values(SHOW_PRESETS);

export const SHOW_PRESET_IDS: ShowPresetId[] = Object.keys(SHOW_PRESETS) as ShowPresetId[];

export function isShowPresetId(value: unknown): value is ShowPresetId {
  return typeof value === 'string' && value in SHOW_PRESETS;
}

/** Overlay a show preset on an existing StageDirection (pure, deterministic). */
export function applyShowPreset(direction: StageDirection, presetId: ShowPresetId): StageDirection {
  const preset = SHOW_PRESETS[presetId];
  if (!preset) return direction;
  return {
    ...direction,
    shot: preset.shot,
    shotLabel: preset.name.toUpperCase(),
    temperatureK: preset.temperatureK,
    strobeHz: preset.strobeHz,
    danceIntensity: preset.danceIntensity,
    bloom: preset.bloom,
  };
}
