/**
 * PulseDeck v3.14 — deck side effects (item 6, split from useStudioDeck).
 *
 * The small effects that mirror deck state to the engine, the document and
 * storage: DNA save, persona/motion dataset, vinyl crackle, UI sounds,
 * legacy mixer mirror, dynamic-channel push, autosave and the IndexedDB
 * library hydrate. `useStudioDeck` keeps owning the state; this hook only
 * wires effects to it.
 */

import { useEffect, type MutableRefObject } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { saveDna, skinVariantById, type SkinVariantId } from '../dna/sonicDna';
import { bridgeAuthHeaders } from '../state/librarySync';
import {
  PROJECT_SCHEMA_VERSION,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';
import { TRACK_IDS, type ChannelMix, type PersonaId, type SongProject, type SonicDNA, type StudioLocks } from '../types/studio';
import {
  currentLibraryRevision,
  hydrateLibrary,
  saveSession,
  subscribeLibrary,
  type SavedProject,
  type SavedSession,
  type TrashEntry,
} from '../state/projectLibrary';
import { syncUniversalFromLegacy } from '../state/universalProject';
import type { BridgeStatus } from '../components/TopBar';

export interface DeckEffectsInput {
  engine: AudioEngine;
  dna: SonicDNA;
  skinPersona: PersonaId;
  skinVariant: SkinVariantId | null;
  motion: 'full' | 'reduced';
  uiSounds: boolean;
  channels: ChannelMix;
  dynamicChannels: TrackChannel[];
  project: SongProject;
  deckPersona: PersonaId;
  universalRef: MutableRefObject<UniversalProject>;
  projectRef: MutableRefObject<SongProject>;
  onAutosaved: (payload: SavedSession) => void;
  setProjects: (projects: SavedProject[]) => void;
  setTrash: (trash: TrashEntry[]) => void;
  locks: StudioLocks;
  bridgeStatus: BridgeStatus;
  bridgeToken: string;
}

export function useDeckEffects(input: DeckEffectsInput): void {
  const {
    engine,
    dna,
    skinPersona,
    skinVariant,
    motion,
    uiSounds,
    channels,
    dynamicChannels,
    project,
    deckPersona,
    universalRef,
    projectRef,
    onAutosaved,
    setProjects,
    setTrash,
    locks,
    bridgeStatus,
    bridgeToken,
  } = input;

  useEffect(() => {
    saveDna(dna);
  }, [dna]);

  useEffect(() => {
    document.documentElement.dataset.persona = skinPersona;
  }, [skinPersona]);

  // v3.14 — the pinned finish (item 10). Only exposed when the variant
  // belongs to the active persona; the two-attribute CSS selectors enforce
  // the same rule, so surfaces and painted accent can never disagree.
  useEffect(() => {
    const variant = skinVariantById(skinVariant);
    if (variant && variant.persona === skinPersona) {
      document.documentElement.dataset.skinVariant = variant.id;
    } else {
      delete document.documentElement.dataset.skinVariant;
    }
  }, [skinPersona, skinVariant]);

  useEffect(() => {
    document.documentElement.dataset.motion = motion;
  }, [motion]);

  useEffect(() => {
    engine.setVinylCrackle(skinPersona === 'lofi');
  }, [engine, skinPersona]);

  useEffect(() => {
    engine.setUiSounds(uiSounds);
  }, [engine, uiSounds]);

  /** Keep the engine's real mixer nodes in step with the UI channel state. */
  useEffect(() => {
    for (const trackId of TRACK_IDS) {
      engine.setTrackVolume(trackId, channels[trackId].volume);
      engine.setTrackPan(trackId, channels[trackId].pan);
    }
  }, [engine, channels]);

  /** v1.1 — dynamic tracks (anything beyond the four shipped lanes) are real. */
  useEffect(() => {
    engine.setDynamicChannels(dynamicChannels);
    engine.setDynamicSectionActivity(universalRef.current.sections);
  }, [engine, dynamicChannels]);

  /**
   * Autosave the whole deck: canonical schema-2 document, 1.0 projection, mix
   * and persona. Extra dynamic tracks survive every debounce because they live
   * on the canonical document, not on the four legacy lanes.
   */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
        channels,
        persona: deckPersona,
      });
      universalRef.current = document;
      engine.setDynamicSectionActivity(document.sections);

      const payload: SavedSession = {
        savedAt: Date.now(),
        persona: deckPersona,
        project: projectRef.current,
        channels,
        universal: document,
        schemaVersion: PROJECT_SCHEMA_VERSION,
      };
      saveSession(payload);
      onAutosaved(payload);
    }, 900);

    return () => window.clearTimeout(timer);
  }, [project, deckPersona, channels, dynamicChannels, engine]);

  /**
   * v3.4 — hydrate the full IndexedDB library over the boot mirror.
   * v3.6 — read the trash too, and re-read when another tab writes, so two
   * open tabs cannot drop each other's rows.
   */
  useEffect(() => {
    let cancelled = false;
    let request = 0;
    const load = () => {
      const current = ++request;
      void hydrateLibrary().then((record) => {
        if (cancelled || current !== request) return;
        setProjects(record.projects);
        setTrash(record.trash);
      });
    };
    load();
    // A local notice carries the merged record from the write that just
    // finished. Apply it directly when it is the newest write instead of
    // re-hydrating asynchronously (which raced with the next edit, for example
    // a pin right after an undo, and could revert it). Older notices are
    // skipped because a newer write already owns the state.
    const stop = subscribeLibrary((source, update) => {
      if (source === 'remote') {
        load();
        return;
      }
      if (!update || update.revision !== currentLibraryRevision()) return;
      request += 1;
      setProjects(update.record.projects);
      setTrash(update.record.trash);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  // v3.6 — an agent reads /agent, so the locks must live there too.
  useEffect(() => {
    if (bridgeStatus !== 'online' || typeof fetch !== 'function') return;
    const timer = window.setTimeout(() => {
      void fetch('/agent/locks', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bridgeAuthHeaders(bridgeToken) },
        body: JSON.stringify({ tracks: locks.tracks, arrangement: locks.arrangement }),
      }).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [locks, bridgeStatus, bridgeToken]);
}
