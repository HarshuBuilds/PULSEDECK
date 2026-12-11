/**
 * PulseDeck v3.10 — named song snapshots.
 *
 * The autosave slot only keeps the newest document, and the library keeps one
 * saved row per project. Versions are the missing middle: named checkpoints a
 * user can return to, kept locally and capped so browser storage cannot grow
 * without a limit. Pure functions over an injected `Storage`, so tests run in
 * node with a small memory store.
 */

import type { UniversalProject } from '../types/universal';

export const VERSIONS_KEY = 'pulsedeck:versions';
export const MAX_VERSIONS = 20;

export interface SongVersion {
  id: string;
  name: string;
  savedAt: number;
  bpm: number;
  bars: number;
  project: UniversalProject;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function storageOrNull(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function barsOf(project: UniversalProject): number {
  return Math.max(1, project.sections.reduce((sum, section) => sum + section.bars, 0));
}

/** Every stored version, newest first. Bad JSON or rows are ignored. */
export function listVersions(storage?: StorageLike | null): SongVersion[] {
  const store = storageOrNull(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(VERSIONS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (row): row is SongVersion =>
          typeof row === 'object' &&
          row !== null &&
          typeof (row as SongVersion).id === 'string' &&
          typeof (row as SongVersion).name === 'string' &&
          typeof (row as SongVersion).project === 'object' &&
          (row as SongVersion).project !== null,
      )
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_VERSIONS);
  } catch {
    return [];
  }
}

function persist(storage: StorageLike | null, versions: SongVersion[]): SongVersion[] {
  const capped = versions.slice(0, MAX_VERSIONS);
  try {
    storage?.setItem(VERSIONS_KEY, JSON.stringify(capped));
  } catch {
    // A full quota must not break the studio; the caller still sees the list.
  }
  return capped;
}

/** Save one named snapshot. Re-using a name replaces that version. */
export function saveVersion(
  project: UniversalProject,
  name: string,
  storage?: StorageLike | null,
  now = Date.now(),
): SongVersion[] {
  const store = storageOrNull(storage);
  const clean = name.trim().slice(0, 60) || `Version ${new Date(now).toLocaleString()}`;
  const existing = listVersions(store).filter((version) => version.name !== clean);
  const version: SongVersion = {
    id: `version-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    savedAt: now,
    bpm: project.musical.bpm,
    bars: barsOf(project),
    project: JSON.parse(JSON.stringify(project)) as UniversalProject,
  };
  return persist(store, [version, ...existing]);
}

/** Remove one version by id. */
export function deleteVersion(id: string, storage?: StorageLike | null): SongVersion[] {
  const store = storageOrNull(storage);
  return persist(
    store,
    listVersions(store).filter((version) => version.id !== id),
  );
}

/** Find one version, or null. */
export function getVersion(id: string, storage?: StorageLike | null): SongVersion | null {
  return listVersions(storage).find((version) => version.id === id) ?? null;
}
