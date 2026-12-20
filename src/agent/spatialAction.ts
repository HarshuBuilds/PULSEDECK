/**
 * PulseDeck v3.18 — spatial / 8D action applier (Phase 7).
 */

import {
  NEUTRAL_SPATIAL,
  SPATIAL_PRESETS,
  normalizeSpatialConfig,
  spatialOf,
  type SpatialConfig,
  type UniversalProject,
} from '../types/universal';
import type { AgentAction } from '../types/studio';

type SpatialAction = Extract<AgentAction, { type: 'set_spatial' }>;

export interface SpatialActionResult {
  project: UniversalProject;
  spatial: SpatialConfig | null;
}

/** Apply `set_spatial` to a document and return a new document. */
export function applySpatialAction(
  project: UniversalProject,
  action: SpatialAction,
): SpatialActionResult {
  const current = normalizeSpatialConfig(project.spatial) ?? { ...NEUTRAL_SPATIAL };
  let next: SpatialConfig | undefined;
  if (action.clear === true) {
    next = undefined;
  } else if (typeof action.preset === 'string') {
    const preset = SPATIAL_PRESETS[action.preset];
    if (!preset) {
      throw new Error(
        `Unknown spatial preset "${action.preset}". Known: ${Object.keys(SPATIAL_PRESETS).join(', ')}.`,
      );
    }
    next = normalizeSpatialConfig(preset);
  } else {
    const merged: Record<string, unknown> = { ...current };
    for (const key of [
      'mode',
      'azimuthDeg',
      'width',
      'depth',
      'crossfeed',
      'orbitRateHz',
      'orbitPattern',
      'bassMono',
      'syncToStage',
    ] as const) {
      if (action[key] !== undefined) merged[key] = action[key];
    }
    next = normalizeSpatialConfig(merged);
  }
  const spatial = next && next.mode !== 'off' ? next : undefined;
  return {
    project: {
      ...project,
      ...(spatial ? { spatial } : { spatial: undefined }),
      metadata: { ...project.metadata, updatedAt: Date.now() },
    },
    spatial: spatialOf({ spatial }),
  };
}
