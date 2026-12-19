/**
 * PulseDeck v3.18 — validated mix/effects appliers (Phase 5).
 *
 * Shared by the headless session (`session.ts`) and the live browser
 * dispatcher (`useStudioDeck.ts`), so `set_channel_strip` and `set_fx` produce
 * the same document everywhere. Every value is clamped through the normalisers
 * in `types/universal.ts`.
 */

import {
  FX_PRESETS,
  channelStripOf,
  masterFxOf,
  normalizeCompressor,
  normalizeFxRack,
  type ChannelStrip,
  type MasterFxRack,
  type UniversalProject,
} from '../types/universal';
import type { AgentAction, ChannelStripPatch } from '../types/studio';

export interface ChannelStripWriteResult {
  project: UniversalProject;
  channelId: string;
  strip: ChannelStrip;
}

/** Merge a validated patch onto one channel's strip. */
export function applyChannelStripPatch(
  project: UniversalProject,
  trackId: string,
  patch: ChannelStripPatch,
): ChannelStripWriteResult {
  const channel = project.tracks.find((track) => track.id === trackId);
  if (!channel) {
    throw new Error(`No channel with id "${trackId}".`);
  }
  const current = channelStripOf(channel);
  const merged: Record<string, unknown> = { ...current };
  if (patch.lowDb !== undefined) merged.lowDb = patch.lowDb;
  if (patch.midDb !== undefined) merged.midDb = patch.midDb;
  if (patch.highDb !== undefined) merged.highDb = patch.highDb;
  if (patch.hpfHz !== undefined) merged.hpfHz = patch.hpfHz;
  if (patch.lpfHz !== undefined) merged.lpfHz = patch.lpfHz;
  if (patch.delaySend !== undefined) merged.delaySend = patch.delaySend;
  if (patch.drive !== undefined) merged.drive = patch.drive;

  if (patch.compressor === null) {
    delete merged.compressor;
  } else if (patch.compressor !== undefined) {
    const base = current.compressor ?? { enabled: true };
    const next = normalizeCompressor({ ...base, ...patch.compressor });
    if (next) merged.compressor = next;
  }
  const strip = channelStripOf({ strip: merged as unknown as ChannelStrip });
  return {
    project: {
      ...project,
      tracks: project.tracks.map((track) => (track.id === trackId ? { ...track, strip } : track)),
      metadata: { ...project.metadata, updatedAt: Date.now() },
    },
    channelId: trackId,
    strip,
  };
}

export interface FxRackWriteResult {
  project: UniversalProject;
  rack: MasterFxRack;
  cleared?: boolean;
}

/** Apply one validated `set_fx` action to the project document. */
export function applyFxAction(
  project: UniversalProject,
  action: Extract<AgentAction, { type: 'set_fx' }>,
): FxRackWriteResult {
  const current = masterFxOf(project);
  let rack: MasterFxRack;
  if (action.op === 'clear') {
    rack = { units: [] };
  } else if (action.op === 'preset') {
    const preset = action.preset ? FX_PRESETS[action.preset] : undefined;
    if (!preset) throw new Error(`Unknown FX preset "${String(action.preset)}".`);
    rack = normalizeFxRack(preset.rack);
  } else if (action.op === 'set') {
    rack = normalizeFxRack(action.units ?? []);
  } else {
    const index = action.index ?? -1;
    if (index < 0 || index >= current.units.length) {
      throw new Error(`No FX unit at index ${index}; the rack has ${current.units.length} unit(s).`);
    }
    const units = current.units.map((unit, position) =>
      position === index ? { ...unit, bypass: action.bypass === true } : unit,
    );
    rack = normalizeFxRack({ units });
  }
  return {
    project: {
      ...project,
      ...(rack.units.length > 0 ? { masterFx: rack } : { masterFx: undefined }),
      metadata: { ...project.metadata, updatedAt: Date.now() },
    },
    rack,
  };
}
