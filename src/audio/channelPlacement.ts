/**
 * PulseDeck v3.18 — per-channel spatial placement helper (Phase 10).
 *
 * Turns an optional `spatialPlacement` azimuth/depth into a stereo pan law
 * shared by live playback and offline export (both use ChannelRack).
 */

import type { TrackChannel } from '../types/universal';

export function channelPanFor(channel: Pick<TrackChannel, 'pan' | 'spatialPlacement'>): number {
  const placement = channel.spatialPlacement;
  if (!placement) return channel.pan;
  const azimuth = Number.isFinite(placement.azimuthDeg)
    ? Math.min(90, Math.max(-90, placement.azimuthDeg))
    : 0;
  const depth = Number.isFinite(placement.depth)
    ? Math.min(1, Math.max(0, placement.depth))
    : 0;
  const base = Math.sin((azimuth * Math.PI) / 180);
  // Depth pushes the source slightly toward the edge without changing center pan.
  return Math.min(1, Math.max(-1, base * (0.75 + depth * 0.25)));
}
