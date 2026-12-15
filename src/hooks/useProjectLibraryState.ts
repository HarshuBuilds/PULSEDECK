/**
 * PulseDeck — project library, trash, versions, and disk-sync state.
 *
 * Extracted from `useStudioDeck` and uses `projectsRef` / `trashRef` so async
 * disk sync and delete-undo always merge against the latest library state
 * rather than a stale render closure.
 */

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ActionDispatcher } from '../agent/actionDispatcher';
import type { AudioEngine, TrackMix } from '../audio/AudioEngine';
import type { HookVoice } from '../audio/voices/metallicHook';
import {
  deleteDiskProject,
  fetchDiskLibrary,
  pushLibraryToDisk,
  syncLibraryWithDisk,
  type DiskConflict,
  type DiskSyncState,
} from '../state/librarySync';
import { channelMixFromUniversal, migrateProject, projectToLegacy } from '../state/migrations';
import {
  clearSession,
  libraryStorageMode,
  loadProjects,
  newProjectId,
  parseProjectFile,
  persistProjects,
  pruneTrash,
  serializeProjectFile,
  type SavedProject,
  type SavedSession,
  type TrashEntry,
} from '../state/projectLibrary';
import { syncUniversalFromLegacy } from '../state/universalProject';
import { deleteVersion, getVersion, listVersions, saveVersion, type SongVersion } from '../state/versions';
import type {
  ChannelMix,
  NarrationTone,
  PersonaId,
  SongProject,
  TrackId,
  WorkspaceId,
} from '../types/studio';
import {
  PROJECT_SCHEMA_VERSION,
  dynamicChannels as selectDynamicChannels,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';

export interface ProjectLibraryStateInput {
  bootSession: SavedSession | null;
  workspace: WorkspaceId;
  bridgeToken: string;
  engine: AudioEngine;
  dispatcher: ActionDispatcher;
  cancelTweens: () => void;
  projectRef: MutableRefObject<SongProject>;
  universalRef: MutableRefObject<UniversalProject>;
  channelsRef: MutableRefObject<ChannelMix>;
  deckPersonaRef: MutableRefObject<PersonaId>;
  trackMixRef: MutableRefObject<TrackMix>;
  cloneProject: (project: SongProject) => SongProject;
  emptyChannels: () => ChannelMix;
  commitProject: (
    next: SongProject,
    label: string,
    coalesceKey?: string,
    universalBefore?: UniversalProject,
  ) => void;
  applyUniversalDocument: (
    next: UniversalProject,
    options?: { mixOnly?: boolean; record?: string; coalesceKey?: string },
  ) => TrackChannel[];
  setProject: (project: SongProject) => void;
  setDynamicChannels: (channels: TrackChannel[]) => void;
  clearHistory: () => void;
  setPresetIndex: (index: number) => void;
  setDeckPersona: (persona: PersonaId) => void;
  setChannels: (channels: ChannelMix) => void;
  setSelectedTrack: (track: TrackId | null) => void;
  setSelectedSectionId: (id: string | null) => void;
  setHookVoice: (voice: HookVoice) => void;
  setBassAutomation: (points: number[] | null) => void;
  selectPreset: (index: number) => void;
  pushPill: (message: string, tone?: NarrationTone) => void;
}

export function useProjectLibraryState(input: ProjectLibraryStateInput) {
  const {
    bootSession,
    workspace,
    bridgeToken,
    engine,
    dispatcher,
    cancelTweens,
    projectRef,
    universalRef,
    channelsRef,
    deckPersonaRef,
    trackMixRef,
    cloneProject,
    emptyChannels,
    commitProject,
    applyUniversalDocument,
    setProject,
    setDynamicChannels,
    clearHistory,
    setPresetIndex,
    setDeckPersona,
    setChannels,
    setSelectedTrack,
    setSelectedSectionId,
    setHookVoice,
    setBassAutomation,
    selectPreset,
    pushPill,
  } = input;

  const [projects, setProjects] = useState<SavedProject[]>(() => loadProjects());
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;

  const [session, setSession] = useState<SavedSession | null>(bootSession);
  const [libraryMode] = useState(() => libraryStorageMode());
  const [diskSync, setDiskSync] = useState<DiskSyncState>({
    status: 'idle',
    message: 'Not synced this session. The disk library lives in .pulsedeck/songs/.',
    diskCount: 0,
  });
  const bridgeTokenRef = useRef(bridgeToken);
  bridgeTokenRef.current = bridgeToken;

  const [replacedProject, setReplacedProject] = useState<SavedProject | null>(null);
  const [deletedProject, setDeletedProject] = useState<SavedProject | null>(null);
  const [trash, setTrash] = useState<TrashEntry[]>([]);
  const trashRef = useRef(trash);
  trashRef.current = trash;

  const [replacedReason, setReplacedReason] = useState<'update' | 'import'>('update');
  const [diskConflicts, setDiskConflicts] = useState<DiskConflict[]>([]);
  const [versions, setVersions] = useState<SongVersion[]>(() => listVersions());

  const saveProject = useCallback(
    (name: string, options: { restorePoint?: boolean } = {}) => {
      if (name !== projectRef.current.title) {
        commitProject({ ...projectRef.current, title: name }, 'Renamed project');
      }
      const channels = channelsRef.current;
      const deckPersona = deckPersonaRef.current;
      const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
        channels,
        persona: deckPersona,
      });
      universalRef.current = document;
      const entry: SavedProject = {
        id: currentProjectIdRef.current ?? newProjectId(),
        name,
        savedAt: Date.now(),
        persona: deckPersona,
        project: cloneProject(projectRef.current),
        channels,
        universal: document,
        schemaVersion: PROJECT_SCHEMA_VERSION,
        restorePoint: options.restorePoint ? true : undefined,
      };
      const currentProjects = projectsRef.current;
      const previous = currentProjects.find((item) => item.id === entry.id) ?? null;
      const kept: SavedProject = {
        ...entry,
        diskPath: previous?.diskPath,
        pinned: previous?.pinned,
      };
      const next = [kept, ...currentProjects.filter((item) => item.id !== entry.id)];
      projectsRef.current = next;
      setProjects(next);
      persistProjects(next);
      currentProjectIdRef.current = entry.id;
      setCurrentProjectId(entry.id);
      setReplacedProject(previous);
      setReplacedReason('update');
      pushPill(`💾 ${name} saved in this browser`, 'success');
    },
    [
      channelsRef,
      cloneProject,
      commitProject,
      deckPersonaRef,
      projectRef,
      pushPill,
      universalRef,
    ],
  );

  const openSavedProject = useCallback(
    (entry: SavedProject) => {
      dispatcher.clear();
      cancelTweens();
      const document = migrateProject(entry.universal ?? entry.project, {
        persona: entry.persona,
        source: 'library',
      }).project;
      const next = cloneProject(projectToLegacy(document));
      const nextChannels = entry.channels ?? channelMixFromUniversal(document);
      const extras = selectDynamicChannels(document);
      universalRef.current = document;
      setDynamicChannels(extras);
      engine.setDynamicChannels(extras);
      engine.setDynamicSectionActivity(document.sections);
      projectRef.current = next;
      setProject(next);
      clearHistory();
      currentProjectIdRef.current = entry.id;
      setCurrentProjectId(entry.id);
      setPresetIndex(-1);
      setDeckPersona(entry.persona);
      setChannels(nextChannels);
      setSelectedTrack(null);
      setSelectedSectionId(next.sections[0]?.id ?? null);
      engine.loadProject(next, entry.persona);
      engine.setTrackMix(trackMixRef.current);
      setHookVoice(engine.getSnapshot().hookVoice);
      setBassAutomation(null);
      engine.setBassAutomation(null);
      pushPill(`📂 Opened ${entry.name}`, 'success');
    },
    [
      cancelTweens,
      clearHistory,
      cloneProject,
      dispatcher,
      engine,
      projectRef,
      pushPill,
      setBassAutomation,
      setChannels,
      setDeckPersona,
      setDynamicChannels,
      setHookVoice,
      setPresetIndex,
      setProject,
      setSelectedSectionId,
      setSelectedTrack,
      trackMixRef,
      universalRef,
    ],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      const entry = projectsRef.current.find((item) => item.id === id);
      if (!entry) return;
      const token = bridgeTokenRef.current;
      let deleted = entry;
      if (entry.diskPath) {
        const removed = await deleteDiskProject(entry.diskPath, token, entry.id);
        if (!removed.ok) {
          setDiskSync((current) => ({
            ...current,
            status: 'error',
            message: `Could not remove the disk file: ${removed.error ?? 'unknown error'}`,
            needsToken: removed.unauthorized || current.needsToken,
          }));
          pushPill(`⚠️ ${entry.name} stayed — its disk file could not be removed`, 'warn');
          return;
        }
        if (removed.removedPath) deleted = { ...entry, diskPath: removed.removedPath };
      }
      const next = projectsRef.current.filter((item) => item.id !== id);
      const nextTrash = pruneTrash([{ entry: deleted, deletedAt: Date.now() }, ...trashRef.current]);
      projectsRef.current = next;
      trashRef.current = nextTrash;
      setProjects(next);
      setTrash(nextTrash);
      persistProjects(next, nextTrash);
      if (currentProjectIdRef.current === id) {
        currentProjectIdRef.current = null;
        setCurrentProjectId(null);
      }
      setDeletedProject(deleted);
      pushPill(
        entry.diskPath
          ? '🗑 Removed from this browser and from disk · Undo is above the list'
          : '🗑 Project removed from this browser · Undo is above the list',
        'warn',
      );
    },
    [pushPill],
  );

  const restoreEntry = useCallback(
    async (entry: SavedProject) => {
      const restored: SavedProject = { ...entry, savedAt: Date.now() };
      const next = [restored, ...projectsRef.current.filter((item) => item.id !== restored.id)];
      const nextTrash = trashRef.current.filter((item) => item.entry.id !== restored.id);
      projectsRef.current = next;
      trashRef.current = nextTrash;
      setProjects(next);
      setTrash(nextTrash);
      persistProjects(next, nextTrash);
      setDeletedProject(null);

      if (!restored.diskPath) {
        pushPill(`↺ ${restored.name} restored to the library`, 'success');
        return;
      }

      const pushed = await pushLibraryToDisk([restored], bridgeTokenRef.current);
      if (!pushed.ok) {
        setDiskSync((current) => ({
          ...current,
          status: 'error',
          message: `${restored.name} is back in the library, but its disk file was not written: ${pushed.error ?? 'unknown error'}`,
          needsToken: pushed.unauthorized || current.needsToken,
        }));
        pushPill(`⚠️ ${restored.name} is back, but the disk file was not written`, 'warn');
        return;
      }
      setDiskSync((current) => ({
        ...current,
        status: 'synced',
        message: `${restored.name} restored · its file is written back to .pulsedeck/songs`,
      }));
      pushPill(`↺ ${restored.name} restored, file written back to disk`, 'success');
    },
    [pushPill],
  );

  const restoreDeletedProject = useCallback(async () => {
    if (deletedProject) await restoreEntry(deletedProject);
  }, [deletedProject, restoreEntry]);

  const dismissDeletedProject = useCallback(() => setDeletedProject(null), []);

  const restoreTrashed = useCallback(
    (id: string) => {
      const item = trashRef.current.find((row) => row.entry.id === id);
      if (item) void restoreEntry(item.entry);
    },
    [restoreEntry],
  );

  const purgeTrash = useCallback(() => {
    trashRef.current = [];
    setTrash([]);
    persistProjects(projectsRef.current, []);
    pushPill('🧹 Deleted projects cleared for good', 'info');
  }, [pushPill]);

  const renameProject = useCallback(
    async (id: string, rawName: string) => {
      const entry = projectsRef.current.find((item) => item.id === id);
      const name = rawName.trim().slice(0, 48);
      if (!entry || !name || name === entry.name) return;
      const renamed: SavedProject = {
        ...entry,
        name,
        project: { ...entry.project, title: name },
        universal: entry.universal ? { ...entry.universal, title: name } : undefined,
        savedAt: Date.now(),
      };
      const next = projectsRef.current.map((item) => (item.id === id ? renamed : item));
      projectsRef.current = next;
      setProjects(next);
      persistProjects(next);
      if (!renamed.diskPath) {
        pushPill(`✏️ Renamed to ${name}`, 'success');
        return;
      }
      const pushed = await pushLibraryToDisk([renamed], bridgeTokenRef.current);
      pushPill(
        pushed.ok ? `✏️ Renamed to ${name} and written to disk` : `⚠️ Renamed here; the disk write failed`,
        pushed.ok ? 'success' : 'warn',
      );
    },
    [pushPill],
  );

  const togglePinnedProject = useCallback((id: string) => {
    // Bump savedAt so the IndexedDB merge prefers the pin change over an older
    // stored copy with the same savedAt (mergeSavedProjects keeps the first on a tie).
    const next = projectsRef.current.map((item) =>
      item.id === id ? { ...item, pinned: !item.pinned, savedAt: Date.now() } : item,
    );
    projectsRef.current = next;
    setProjects(next);
    persistProjects(next);
  }, []);

  const saveRestorePoint = useCallback(() => {
    const stamp = new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
    const name = `${projectRef.current.title} · restore ${stamp}`.slice(0, 48);
    saveProject(name, { restorePoint: true });
    pushPill('🕒 Restore point saved', 'success');
  }, [projectRef, pushPill, saveProject]);

  const restoreReplacedProject = useCallback(() => {
    if (!replacedProject) return;
    const next = [
      replacedProject,
      ...projectsRef.current.filter((item) => item.id !== replacedProject.id),
    ];
    projectsRef.current = next;
    setProjects(next);
    persistProjects(next);
    setReplacedProject(null);
    pushPill(`↺ ${replacedProject.name} restored to the earlier saved copy`, 'success');
  }, [pushPill, replacedProject]);

  const dismissReplacedProject = useCallback(() => setReplacedProject(null), []);

  const duplicateProject = useCallback(
    (entry: SavedProject) => {
      const copy: SavedProject = {
        ...entry,
        id: newProjectId(),
        name: `${entry.name} copy`.slice(0, 48),
        savedAt: Date.now(),
        channels: entry.channels ?? emptyChannels(),
      };
      const next = [copy, ...projectsRef.current];
      projectsRef.current = next;
      setProjects(next);
      persistProjects(next);
      pushPill(`📑 Duplicated ${entry.name}`, 'success');
    },
    [emptyChannels, pushPill],
  );

  const newProject = useCallback(() => {
    selectPreset(0);
    currentProjectIdRef.current = null;
    setCurrentProjectId(null);
    clearSession();
    pushPill('🆕 New project · MIDNIGHT PHONK', 'info');
  }, [pushPill, selectPreset]);

  const exportProjectFile = useCallback(
    (entry: SavedProject) => {
      try {
        const blob = new Blob([serializeProjectFile(entry)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${entry.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'pulsedeck'}.pulsedeck.json`;
        anchor.click();
        URL.revokeObjectURL(url);
        pushPill(`⬇ ${entry.name} exported as .pulsedeck.json`, 'success');
      } catch {
        pushPill('⚠️ The project file could not be created', 'warn');
      }
    },
    [pushPill],
  );

  const importProjectFiles = useCallback(
    async (file: File) => {
      try {
        const entry = parseProjectFile(await file.text());
        if (!entry) {
          pushPill('⚠️ That file is not a PulseDeck project', 'warn');
          return;
        }
        const currentProjects = projectsRef.current;
        const previous = currentProjects.find((item) => item.id === entry.id) ?? null;
        const next = [entry, ...currentProjects.filter((item) => item.id !== entry.id)];
        projectsRef.current = next;
        setProjects(next);
        persistProjects(next);
        if (previous) {
          setReplacedProject(previous);
          setReplacedReason('import');
          pushPill(
            `📥 ${entry.name} imported and replaced the earlier copy · Undo is above the list`,
            'warn',
          );
        } else {
          pushPill(`📥 ${entry.name} imported into the library`, 'success');
        }
      } catch {
        pushPill('⚠️ The project file could not be read', 'warn');
      }
    },
    [pushPill],
  );

  const syncLibrary = useCallback(async () => {
    setDiskSync((current) => ({
      status: 'syncing',
      message: 'Reading .pulsedeck/songs…',
      diskCount: current.diskCount,
    }));
    // Use projectsRef.current so async disk sync merges against latest state.
    const result = await syncLibraryWithDisk(projectsRef.current, bridgeTokenRef.current);
    // Merge any rows created/edited while the async disk round-trip was in flight.
    const localIds = new Set(result.projects.map((p) => p.id));
    const inFlightExtras = projectsRef.current.filter(
      (p) => !localIds.has(p.id) && !trashRef.current.some((t) => t.entry.id === p.id),
    );
    const merged = inFlightExtras.length > 0 ? [...inFlightExtras, ...result.projects] : result.projects;
    projectsRef.current = merged;
    setProjects(merged);
    persistProjects(merged);
    setDiskConflicts(result.conflicts);
    setDiskSync(result.state);
    pushPill(
      result.state.status === 'synced'
        ? `⇅ Disk library synced · ${result.state.message}`
        : `⚠️ ${result.state.message}`,
      result.state.status === 'synced' ? 'success' : 'warn',
    );
  }, [pushPill]);

  const checkDisk = useCallback(async () => {
    const listing = await fetchDiskLibrary(bridgeTokenRef.current);
    if (!listing.ok) {
      setDiskSync((current) => ({
        ...current,
        status: 'unavailable',
        message: listing.error ?? 'No disk library.',
        needsToken: listing.unauthorized || current.needsToken,
      }));
      return;
    }
    setDiskSync((current) => ({
      ...current,
      message: `${listing.songs.length} song file${listing.songs.length === 1 ? '' : 's'} in .pulsedeck/songs · press Sync to import or write the changes`,
      diskCount: listing.songs.length,
    }));
  }, []);

  useEffect(() => {
    if (workspace === 'projects') void checkDisk();
  }, [workspace, checkDisk]);

  const restoreSession = useCallback(() => {
    if (!session) return;
    dispatcher.clear();
    const document = migrateProject(session.universal ?? session.project, {
      persona: session.persona,
      source: 'autosave',
    }).project;
    const next = cloneProject(projectToLegacy(document));
    const nextChannels = session.channels ?? channelMixFromUniversal(document);
    const extras = selectDynamicChannels(document);
    universalRef.current = document;
    setDynamicChannels(extras);
    engine.setDynamicChannels(extras);
    engine.setDynamicSectionActivity(document.sections);
    projectRef.current = next;
    setProject(next);
    clearHistory();
    setPresetIndex(-1);
    setDeckPersona(session.persona);
    setChannels(nextChannels);
    setSelectedSectionId(next.sections[0]?.id ?? null);
    engine.loadProject(next, session.persona);
    setHookVoice(engine.getSnapshot().hookVoice);
    pushPill('♻️ Autosaved session restored', 'success');
  }, [
    clearHistory,
    cloneProject,
    dispatcher,
    engine,
    projectRef,
    pushPill,
    session,
    setChannels,
    setDeckPersona,
    setDynamicChannels,
    setHookVoice,
    setPresetIndex,
    setProject,
    setSelectedSectionId,
    universalRef,
  ]);

  const saveCurrentVersion = useCallback(
    (name: string) => {
      const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
        channels: channelsRef.current,
        persona: deckPersonaRef.current,
      });
      universalRef.current = document;
      setVersions(saveVersion(document, name));
      pushPill(`💾 Version saved · ${name.trim() || 'snapshot'}`, 'success');
    },
    [channelsRef, deckPersonaRef, projectRef, pushPill, universalRef],
  );

  const restoreSongVersion = useCallback(
    (id: string) => {
      const version = getVersion(id);
      if (!version) {
        pushPill('⚠️ That version is no longer stored', 'warn');
        return;
      }
      const deckPersona = deckPersonaRef.current;
      const legacy = cloneProject(projectToLegacy(version.project));
      applyUniversalDocument(version.project, { record: `Restored ${version.name}` });
      projectRef.current = legacy;
      setProject(legacy);
      setSelectedSectionId(legacy.sections[0]?.id ?? null);
      engine.loadProject(legacy, deckPersona);
      engine.setDynamicChannels(selectDynamicChannels(version.project));
      pushPill(`↺ Restored version ${version.name}`, 'success');
    },
    [
      applyUniversalDocument,
      cloneProject,
      deckPersonaRef,
      engine,
      projectRef,
      pushPill,
      setProject,
      setSelectedSectionId,
    ],
  );

  const deleteSongVersion = useCallback((id: string) => {
    setVersions(deleteVersion(id));
  }, []);

  return {
    projects,
    setProjects,
    currentProjectId,
    setCurrentProjectId,
    session,
    setSession,
    libraryMode,
    diskSync,
    replacedProject,
    deletedProject,
    trash,
    setTrash,
    replacedReason,
    diskConflicts,
    versions,
    saveProject,
    openSavedProject,
    deleteProject,
    restoreDeletedProject,
    dismissDeletedProject,
    restoreTrashed,
    purgeTrash,
    renameProject,
    togglePinnedProject,
    saveRestorePoint,
    restoreReplacedProject,
    dismissReplacedProject,
    duplicateProject,
    newProject,
    exportProjectFile,
    importProjectFiles,
    syncLibrary,
    restoreSession,
    saveCurrentVersion,
    restoreSongVersion,
    deleteSongVersion,
  };
}
