import type { ChannelMix, PersonaId, SongProject } from '../types/studio';
import type { UniversalProject } from '../types/universal';

/**
 * PulseDeck — project library (v3.4).
 *
 * v1.1 kept the saved projects in `localStorage` and silently cut the list at
 * 24. v3.4 moves the library to IndexedDB, which has a far larger quota and no
 * entry cap. `localStorage` stays as a small boot mirror for the first paint
 * and as the fallback where IndexedDB is absent (jsdom, private modes), so the
 * studio opens instantly and never loses the autosave path.
 *
 * A project can also travel as a `.pulsedeck.json` file; `serializeProjectFile`
 * and `parseProjectFile` are the only encoder and decoder, so an import can
 * never accept a document the studio would not save.
 */

const LEGACY_PROJECTS_KEY = 'pulsedeck.projects.v1';
const PROJECTS_KEY = 'pulsedeck.projects.v2';
const SESSION_KEY = 'pulsedeck.session.v1';

export const LIBRARY_DB_NAME = 'pulsedeck.library';
export const LIBRARY_DB_VERSION = 1;
export const LIBRARY_STORE = 'projects';
export const LIBRARY_RECORD = 'library';
export const PROJECT_FILE_KIND = 'pulsedeck/project';
export const PROJECT_FILE_VERSION = 1;
/** How many entries the localStorage boot mirror keeps when the quota is tight. */
const MIRROR_LIMITS = [200, 64, 16, 4];

export interface SavedProject {
  id: string;
  name: string;
  savedAt: number;
  persona: PersonaId;
  project: SongProject;
  /** Mixer channel state travels with the project (v1.1). */
  channels?: ChannelMix;
  /** v1.1 — canonical schema-2 document; `project` stays the 1.0 projection. */
  universal?: UniversalProject;
  schemaVersion?: number;
  /** v3.4 — the disk file this row came from, so a sync writes it back in place. */
  diskPath?: string;
}

export interface SavedSession {
  savedAt: number;
  persona: PersonaId;
  project: SongProject;
  channels?: ChannelMix;
  /** v1.1 — full schema-2 document, including dynamically added tracks. */
  universal?: UniversalProject;
  schemaVersion?: number;
}

export type LibraryStorageMode = 'indexedDB' | 'localStorage';

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function isValidEntry(entry: SavedProject | null | undefined): entry is SavedProject {
  return Boolean(
    entry &&
      typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.savedAt === 'number' &&
      (entry.universal || Array.isArray(entry.project?.tracks?.drums)),
  );
}

export function loadProjects(): SavedProject[] {
  const current = parse<SavedProject[]>(localStorage.getItem(PROJECTS_KEY));
  const source = Array.isArray(current)
    ? current
    : parse<SavedProject[]>(localStorage.getItem(LEGACY_PROJECTS_KEY));
  if (!Array.isArray(source)) return [];
  // The legacy key was capped at 24 by `persistProjects`; whatever survived
  // migrates as-is and the next save writes the uncapped v2 mirror.
  return source.filter(isValidEntry).sort((a, b) => b.savedAt - a.savedAt);
}

/** Newest entry wins per id, so a stale mirror can never undo a save. */
export function mergeSavedProjects(
  first: SavedProject[],
  second: SavedProject[],
): SavedProject[] {
  const byId = new Map<string, SavedProject>();
  for (const entry of [...first, ...second]) {
    if (!isValidEntry(entry)) continue;
    const known = byId.get(entry.id);
    if (!known || entry.savedAt > known.savedAt) byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => b.savedAt - a.savedAt);
}

function writeMirror(projects: SavedProject[]): void {
  for (const limit of MIRROR_LIMITS) {
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects.slice(0, limit)));
      return;
    } catch {
      // Quota exceeded: keep fewer entries. IndexedDB keeps the full library.
    }
  }
}

/**
 * Sync the boot mirror and hand the whole library to IndexedDB.
 *
 * The IndexedDB write is asynchronous and best-effort: a private-mode refusal
 * must never block a save that the mirror already accepted.
 */
export function persistProjects(projects: SavedProject[]): void {
  writeMirror(projects);
  void writeProjectsToIndexedDb(projects);
}

export function newProjectId(): string {
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/* ------------------------------------------------------------------ *
 * IndexedDB
 * ------------------------------------------------------------------ */

export function libraryStorageMode(): LibraryStorageMode {
  return typeof indexedDB === 'undefined' ? 'localStorage' : 'indexedDB';
}

function openLibraryDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(LIBRARY_DB_NAME, LIBRARY_DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LIBRARY_STORE)) db.createObjectStore(LIBRARY_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

/** The whole library is one record: saves are atomic, reads are one call. */
export async function writeProjectsToIndexedDb(projects: SavedProject[]): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite');
      tx.objectStore(LIBRARY_STORE).put(projects, LIBRARY_RECORD);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function readProjectsFromIndexedDb(): Promise<SavedProject[] | null> {
  const db = await openLibraryDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIBRARY_STORE, 'readonly');
      const request = tx.objectStore(LIBRARY_STORE).get(LIBRARY_RECORD);
      request.onsuccess = () => {
        db.close();
        const value = request.result as SavedProject[] | undefined;
        resolve(Array.isArray(value) ? value.filter(isValidEntry) : null);
      };
      request.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/**
 * Open the full library: IndexedDB first, merged with the boot mirror, so an
 * entry saved by an older tab or the pre-3.4 build is never dropped.
 */
export async function hydrateProjects(): Promise<SavedProject[] | null> {
  const mirror = loadProjects();
  const stored = await readProjectsFromIndexedDb();
  if (stored === null && mirror.length === 0) return null;
  const merged = mergeSavedProjects(mirror, stored ?? []);
  if (stored !== null && merged.length !== stored.length) void writeProjectsToIndexedDb(merged);
  return merged;
}

/* ------------------------------------------------------------------ *
 * `.pulsedeck.json` import / export
 * ------------------------------------------------------------------ */

export interface ProjectFileEnvelope {
  kind: typeof PROJECT_FILE_KIND;
  version: typeof PROJECT_FILE_VERSION;
  savedAt: string;
  title: string;
  persona: PersonaId;
  entry: SavedProject;
}

export function serializeProjectFile(entry: SavedProject): string {
  const envelope: ProjectFileEnvelope = {
    kind: PROJECT_FILE_KIND,
    version: PROJECT_FILE_VERSION,
    savedAt: new Date(entry.savedAt).toISOString(),
    title: entry.name,
    persona: entry.persona,
    entry,
  };
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

/** Accepts this app's envelope or a bare `SavedProject`; anything else is null. */
export function parseProjectFile(raw: string, now = Date.now()): SavedProject | null {
  const parsed = parse<Record<string, unknown>>(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const candidate =
    parsed.entry && typeof parsed.entry === 'object'
      ? (parsed.entry as SavedProject)
      : (parsed as unknown as SavedProject);

  if (!isValidEntry(candidate)) return null;

  const stamp = Number(candidate.savedAt);
  return {
    ...candidate,
    id: typeof candidate.id === 'string' && candidate.id ? candidate.id : newProjectId(),
    name:
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim().slice(0, 48)
        : 'Imported project',
    savedAt: Number.isFinite(stamp) ? stamp : now,
    persona: candidate.persona ?? candidate.universal?.metadata.persona ?? 'phonk',
  };
}

export function saveSession(session: SavedSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // A full quota must never break the studio; autosave is best-effort.
  }
}

export function loadSession(): SavedSession | null {
  const session = parse<SavedSession>(localStorage.getItem(SESSION_KEY));
  if (!session) return null;
  if (!session.universal && !Array.isArray(session.project?.tracks?.drums)) return null;
  return session;
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

/** "just now", "4 min ago", "yesterday 18:02" — honest local timestamps. */
export function formatWhen(stamp: number, now = Date.now()): string {
  const delta = Math.max(0, now - stamp);
  if (delta < 45_000) return 'just now';
  if (delta < 3_600_000) return `${Math.round(delta / 60_000)} min ago`;
  if (delta < 86_400_000) return `${Math.round(delta / 3_600_000)} h ago`;
  const date = new Date(stamp);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
