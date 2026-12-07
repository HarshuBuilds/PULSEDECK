/**
 * PulseDeck v3.0 — the single section-casting contract.
 *
 * Live playback, the offline master render and the MIDI writer all have to agree
 * on which tracks an arrangement block admits. They read that cast from here
 * instead of re-deriving it, so an external caller can no longer render a WAV
 * whose cast disagrees with what the deck is playing.
 */

import { TRACK_IDS, type SongProject, type TrackId } from '../types/studio';
import type { TrackChannel, UniversalProject } from '../types/universal';

/** Active channel ids per section, aligned with `project.sections`. */
export function sectionActivity(project: UniversalProject): string[][] {
  return project.sections.map((section) => [...section.activeTrackIds]);
}

/** Which four lanes each alignment block admits, from the 1.0 projection. */
export function laneActivity(project: SongProject): TrackId[][] {
  return project.sections.map((section) =>
    section.activeTracks.filter((trackId) => TRACK_IDS.includes(trackId)),
  );
}

/**
 * Dynamic channels audible in one block: mute is always respected, and a cast
 * narrows the set to the ids the block names. Without a cast every unmuted
 * channel plays, which is the pre-1.1 behaviour the legacy export contract
 * promises.
 */
export function audibleDynamicIds(
  channels: readonly TrackChannel[],
  cast: readonly string[] | undefined,
): string[] {
  return channels
    .filter((channel) => !channel.mute && (cast ? cast.includes(channel.id) : true))
    .map((channel) => channel.id);
}
