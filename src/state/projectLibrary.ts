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
const TRASH_KEY = 'pulsedeck.trash.v1';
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
  /** v3.6 — kept at the top of the list, above the chosen sort. */
  pinned?: boolean;
  /** v3.6 — a snapshot saved before an agent session, not a normal project. */
  restorePoint?: boolean;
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
  if (typeof localStorage === 'undefined') return [];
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

/* ------------------------------------------------------------------ *
 * v3.6 — the library record, its trash and the saved view
 * ------------------------------------------------------------------ */

export interface TrashEntry {
  entry: SavedProject;
  deletedAt: number;
}

/** How many deleted rows stay recoverable, and for how long. */
export const TRASH_LIMIT = 12;
export const TRASH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** How many tombstone entries stay in the library record. */
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOMBSTONE_LIMIT = 256;

export interface LibraryRecord {
  projects: SavedProject[];
  trash: TrashEntry[];
  /** v3.15 — per-id purge timestamps so stale tabs/records cannot resurrect purged trash. */
  purgedIds?: Record<string, number>;
  /** v3.15 — per-id restore timestamps so stale trash entries cannot hide restored rows. */
  restoredAt?: Record<string, number>;
}

export type ProjectSort = 'newest' | 'oldest' | 'name';

export interface ProjectView {
  query: string;
  sort: ProjectSort;
}

const VIEW_KEY = 'pulsedeck.projects.view';
const LIBRARY_CHANNEL = 'pulsedeck.library';

function sanitizeTimestampMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id === 'string' && id && typeof value === 'number' && Number.isFinite(value)) {
      result[id] = value;
    }
  }
  return result;
}

function mergeTimestampMaps(
  first: Record<string, number> | undefined,
  second: Record<string, number> | undefined,
  now: number,
): Record<string, number> {
  const combined: Record<string, number> = {};
  for (const map of [first, second]) {
    if (!map) continue;
    for (const [id, stamp] of Object.entries(map)) {
      if (!id || !Number.isFinite(stamp)) continue;
      if (now - stamp >= TOMBSTONE_TTL_MS) continue;
      const prev = combined[id];
      if (prev === undefined || stamp > prev) combined[id] = stamp;
    }
  }
  const entries = Object.entries(combined)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOMBSTONE_LIMIT);
  return Object.fromEntries(entries);
}

/** Newest deletion per id, then drop expired and old entries. */
export function pruneTrash(trash: TrashEntry[], now = Date.now()): TrashEntry[] {
  const byId = new Map<string, TrashEntry>();
  for (const item of trash) {
    if (!item || !isValidEntry(item.entry) || !Number.isFinite(item.deletedAt)) continue;
    const known = byId.get(item.entry.id);
    if (!known || item.deletedAt > known.deletedAt) byId.set(item.entry.id, item);
  }
  return [...byId.values()]
    .filter((item) => now - item.deletedAt < TRASH_TTL_MS)
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, TRASH_LIMIT);
}

/**
 * Fold two library records into one, so two open tabs cannot undo each other.
 * A row saved or restored after its deletion survives; a deleted or purged id
 * never comes back from a stale tab.
 */
export function mergeLibrary(
  stored: LibraryRecord,
  next: LibraryRecord,
  now = Date.now(),
): LibraryRecord {
  const purgedIds = mergeTimestampMaps(stored.purgedIds, next.purgedIds, now);
  const restoredAt = mergeTimestampMaps(stored.restoredAt, next.restoredAt, now);

  const mergedProjects = mergeSavedProjects(stored.projects ?? [], next.projects ?? []);
  const newestSaveAt = new Map(mergedProjects.map((entry) => [entry.id, entry.savedAt] as const));

  const trash = pruneTrash([...(stored.trash ?? []), ...(next.trash ?? [])], now).filter((item) => {
    const id = item.entry.id;
    const purged = purgedIds[id];
    if (purged !== undefined && purged >= item.deletedAt) return false;
    const restored = restoredAt[id];
    if (restored !== undefined && restored >= item.deletedAt) return false;
    const savedAt = newestSaveAt.get(id);
    if (savedAt !== undefined && savedAt > item.deletedAt) return false;
    return true;
  });

  const deletedAt = new Map(trash.map((item) => [item.entry.id, item.deletedAt] as const));
  const projects = mergedProjects.filter((entry) => {
    const delAt = deletedAt.get(entry.id);
    const purgeAt = purgedIds[entry.id];
    const restoreAt = restoredAt[entry.id];
    const survivesDelete =
      delAt === undefined ||
      entry.savedAt > delAt ||
      (restoreAt !== undefined && restoreAt >= delAt);
    const survivesPurge =
      purgeAt === undefined ||
      entry.savedAt > purgeAt ||
      (restoreAt !== undefined && restoreAt > purgeAt);
    return survivesDelete && survivesPurge;
  });

  return {
    projects,
    trash,
    ...(Object.keys(purgedIds).length > 0 ? { purgedIds } : {}),
    ...(Object.keys(restoredAt).length > 0 ? { restoredAt } : {}),
  };
}

/** Pinned rows first, then the chosen order. */
export function sortProjects(projects: SavedProject[], sort: ProjectSort): SavedProject[] {
  const sorted = [...projects];
  if (sort === 'oldest') sorted.sort((a, b) => a.savedAt - b.savedAt);
  else if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
  else sorted.sort((a, b) => b.savedAt - a.savedAt);
  return [...sorted.filter((entry) => entry.pinned), ...sorted.filter((entry) => !entry.pinned)];
}

/** Search and sort survive a reload; a fresh library starts unfiltered. */
export function loadProjectView(): ProjectView {
  const raw =
    typeof localStorage === 'undefined'
      ? null
      : parse<{ query?: unknown; sort?: unknown }>(localStorage.getItem(VIEW_KEY));
  const sort = raw?.sort === 'oldest' || raw?.sort === 'name' ? raw.sort : 'newest';
  return { query: typeof raw?.query === 'string' ? raw.query : '', sort };
}

export function saveProjectView(view: ProjectView): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // A full quota must never break a keystroke in the search field.
  }
}

/** One channel per page, so a send is not lost by closing it at once. */
let sharedChannel: BroadcastChannel | null | undefined;

function libraryChannel(): BroadcastChannel | null {
  if (sharedChannel !== undefined) return sharedChannel;
  sharedChannel = null;
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return sharedChannel;
  // jsdom ships a BroadcastChannel whose MessageEvent node rejects, so tests
  // run without cross-tab messages instead of crashing on one.
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '')) return sharedChannel;
  try {
    sharedChannel = new BroadcastChannel(LIBRARY_CHANNEL);
  } catch {
    sharedChannel = null;
  }
  return sharedChannel;
}

export type LibraryChangeSource = 'local' | 'remote';
export interface LibraryUpdate {
  record: LibraryRecord;
  revision: number;
}

/** Listeners in this page: a channel never delivers a message back to itself. */
const localListeners = new Set<
  (source: LibraryChangeSource, update?: LibraryUpdate) => void
>();
let libraryRevision = 0;

/** The latest local library write revision; a consumer can ignore older notices. */
export function currentLibraryRevision(): number {
  return libraryRevision;
}

function beginLibraryChange(): number {
  libraryRevision += 1;
  return libraryRevision;
}

/** Tell this page and the other tabs that the library moved. */
function notifyLibrary(record?: LibraryRecord, revision = libraryRevision): void {
  const update = record ? { record, revision } : undefined;
  for (const listener of localListeners) listener('local', update);
  libraryChannel()?.postMessage({ type: 'library' });
}

/**
 * Ask to be told when the library is written here or in another tab. A local
 * notice carries the merged record and its revision, so a page that already
 * applied a newer local edit can skip an older write instead of re-hydrating
 * asynchronously and overwriting the newer state.
 */
export function subscribeLibrary(
  onChange: (source: LibraryChangeSource, update?: LibraryUpdate) => void,
): () => void {
  localListeners.add(onChange);
  const channel = libraryChannel();
  if (!channel) return () => localListeners.delete(onChange);
  const listener = () => onChange('remote');
  channel.addEventListener('message', listener);
  return () => {
    localListeners.delete(onChange);
    channel.removeEventListener('message', listener);
  };
}

function writeMirror(projects: SavedProject[]): void {
  if (typeof localStorage === 'undefined') return;
  for (const limit of MIRROR_LIMITS) {
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects.slice(0, limit)));
      return;
    } catch {
      // Quota exceeded: keep fewer entries. IndexedDB keeps the full library.
    }
  }
}

interface LocalTrashState {
  trash: TrashEntry[];
  purgedIds?: Record<string, number>;
  restoredAt?: Record<string, number>;
}

function readLocalTrashState(): LocalTrashState {
  if (typeof localStorage === 'undefined') return { trash: [] };
  const raw = parse<Partial<LocalTrashState>>(localStorage.getItem(TRASH_KEY));
  if (!raw || typeof raw !== 'object') return { trash: [] };
  const purgedIds = sanitizeTimestampMap(raw.purgedIds);
  const restoredAt = sanitizeTimestampMap(raw.restoredAt);
  return {
    trash: Array.isArray(raw.trash) ? raw.trash.filter((item) => isValidEntry(item?.entry)) : [],
    ...(Object.keys(purgedIds).length > 0 ? { purgedIds } : {}),
    ...(Object.keys(restoredAt).length > 0 ? { restoredAt } : {}),
  };
}

function writeLocalTrashState(record: LibraryRecord): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: LocalTrashState = {
      trash: record.trash,
      ...(record.purgedIds && Object.keys(record.purgedIds).length > 0
        ? { purgedIds: record.purgedIds }
        : {}),
      ...(record.restoredAt && Object.keys(record.restoredAt).length > 0
        ? { restoredAt: record.restoredAt }
        : {}),
    };
    localStorage.setItem(TRASH_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded: trash mirror is best-effort.
  }
}

function readLocalLibraryRecord(): LibraryRecord {
  const localTrash = readLocalTrashState();
  return {
    projects: loadProjects(),
    trash: localTrash.trash,
    ...(localTrash.purgedIds ? { purgedIds: localTrash.purgedIds } : {}),
    ...(localTrash.restoredAt ? { restoredAt: localTrash.restoredAt } : {}),
  };
}

/** Trash ids this tab has already observed, so another tab's new deletion isn't purged blindly. */
const knownTrashIds = new Set<string>();

function rememberTrash(trash: TrashEntry[]): void {
  knownTrashIds.clear();
  for (const item of trash) knownTrashIds.add(item.entry.id);
}

/** In-process FIFO queue serializing IndexedDB/localStorage library read-modify-write cycles. */
let libraryQueue: Promise<void> = Promise.resolve();

function enqueueLibraryOp<T>(task: () => Promise<T>): Promise<T> {
  const next = libraryQueue.then(task, task);
  libraryQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function buildNextRecordWithTrashIntent(
  stored: LibraryRecord,
  projects: SavedProject[],
  trash: TrashEntry[] | undefined,
  now: number,
): LibraryRecord {
  if (trash === undefined) {
    return { projects, trash: [] };
  }

  const nextTrashIds = new Set(trash.map((item) => item.entry.id));
  const nextProjectIds = new Set(projects.map((entry) => entry.id));
  const purgedIds: Record<string, number> = {};
  const restoredAt: Record<string, number> = {};

  for (const item of stored.trash ?? []) {
    const id = item.entry.id;
    if (nextTrashIds.has(id)) continue;
    if (nextProjectIds.has(id)) {
      restoredAt[id] = Math.max(restoredAt[id] ?? 0, now, item.deletedAt);
    } else if (trash.length === 0 || knownTrashIds.has(id)) {
      purgedIds[id] = Math.max(purgedIds[id] ?? 0, now, item.deletedAt);
    }
  }

  return {
    projects,
    trash,
    ...(Object.keys(purgedIds).length > 0 ? { purgedIds } : {}),
    ...(Object.keys(restoredAt).length > 0 ? { restoredAt } : {}),
  };
}

function recordsDiffer(a: LibraryRecord | null, b: LibraryRecord): boolean {
  if (!a) return b.projects.length > 0 || b.trash.length > 0;
  if (a.projects.length !== b.projects.length || a.trash.length !== b.trash.length) return true;
  for (let i = 0; i < a.projects.length; i += 1) {
    if (a.projects[i]?.id !== b.projects[i]?.id || a.projects[i]?.savedAt !== b.projects[i]?.savedAt) {
      return true;
    }
  }
  for (let i = 0; i < a.trash.length; i += 1) {
    if (
      a.trash[i]?.entry.id !== b.trash[i]?.entry.id ||
      a.trash[i]?.deletedAt !== b.trash[i]?.deletedAt
    ) {
      return true;
    }
  }
  const sameMap = (m1?: Record<string, number>, m2?: Record<string, number>) => {
    const k1 = Object.keys(m1 ?? {});
    const k2 = Object.keys(m2 ?? {});
    if (k1.length !== k2.length) return false;
    return k1.every((k) => m1?.[k] === m2?.[k]);
  };
  return !sameMap(a.purgedIds, b.purgedIds) || !sameMap(a.restoredAt, b.restoredAt);
}

/**
 * Sync the boot mirror and hand the whole library to IndexedDB.
 *
 * The IndexedDB write is asynchronous and best-effort: a private-mode refusal
 * must never block a save that the mirror already accepted.
 */
/** Save the list. A caller that changed the trash passes it in to own it. */
export function persistProjects(projects: SavedProject[], trash?: TrashEntry[]): void {
  const revision = beginLibraryChange();
  if (typeof indexedDB === 'undefined') {
    const now = Date.now();
    const stored = readLocalLibraryRecord();
    const intent = buildNextRecordWithTrashIntent(stored, projects, trash, now);
    const merged = mergeLibrary(stored, intent, now);
    rememberTrash(merged.trash);
    writeMirror(merged.projects);
    writeLocalTrashState(merged);
    notifyLibrary(merged, revision);
    return;
  }
  writeMirror(projects);
  void writeMergedLibrary(projects, trash, revision);
}

/** Read one stored value as a library record; older runs stored a plain array. */
function parseLibraryValue(value: unknown): LibraryRecord | null {
  if (Array.isArray(value)) return { projects: value.filter(isValidEntry), trash: [] };
  if (value && typeof value === 'object') {
    const record = value as Partial<LibraryRecord>;
    const purgedIds = sanitizeTimestampMap(record.purgedIds);
    const restoredAt = sanitizeTimestampMap(record.restoredAt);
    return {
      projects: Array.isArray(record.projects) ? record.projects.filter(isValidEntry) : [],
      trash: Array.isArray(record.trash)
        ? record.trash.filter((item) => isValidEntry(item?.entry))
        : [],
      ...(Object.keys(purgedIds).length > 0 ? { purgedIds } : {}),
      ...(Object.keys(restoredAt).length > 0 ? { restoredAt } : {}),
    };
  }
  return null;
}

async function runLibraryTransaction(
  updater: (stored: LibraryRecord | null, now: number) => { next: LibraryRecord; write: boolean },
): Promise<LibraryRecord> {
  return enqueueLibraryOp(async () => {
    const now = Date.now();
    const db = await openLibraryDb();
    if (!db) {
      const localStored = readLocalLibraryRecord();
      const { next, write } = updater(localStored, now);
      rememberTrash(next.trash);
      if (write) {
        writeMirror(next.projects);
        writeLocalTrashState(next);
      }
      return next;
    }

    let result: LibraryRecord = { projects: [], trash: [] };
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(LIBRARY_STORE, 'readwrite');
        const store = tx.objectStore(LIBRARY_STORE);
        const read = store.get(LIBRARY_RECORD);
        read.onsuccess = () => {
          const stored = parseLibraryValue(read.result);
          const { next, write } = updater(stored, now);
          result = next;
          if (write) store.put(next, LIBRARY_RECORD);
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        const finish = () => {
          db.close();
          resolve();
        };
        tx.onerror = finish;
        tx.onabort = finish;
      } catch {
        db.close();
        resolve();
      }
    });
    rememberTrash(result.trash);
    return result;
  });
}

/**
 * Merge with what the store holds, then write, inside one readwrite
 * transaction. IndexedDB serializes those across tabs, so two saves at the
 * same moment still land as one record with both rows. A tab that loaded an
 * old list cannot drop rows another tab saved, and a deletion survives
 * because the deleted id is in the trash.
 */
async function writeMergedLibrary(
  projects: SavedProject[],
  trash: TrashEntry[] | undefined,
  revision: number,
): Promise<void> {
  const merged = await runLibraryTransaction((stored, now) => {
    const base = stored ?? { projects: [], trash: [] };
    const intent = buildNextRecordWithTrashIntent(base, projects, trash, now);
    const next = mergeLibrary(base, intent, now);
    return { next, write: true };
  });
  writeMirror(merged.projects);
  writeLocalTrashState(merged);
  notifyLibrary(merged, revision);
}

/** Permanently purge all (or selected) entries from the persisted trash. */
export async function purgeTrashInLibrary(
  ids?: readonly string[],
  nowOverride?: number,
): Promise<LibraryRecord> {
  const revision = beginLibraryChange();
  const idFilter = ids ? new Set(ids) : null;
  const merged = await runLibraryTransaction((stored, clockNow) => {
    const now = nowOverride ?? clockNow;
    const base = stored ?? { projects: [], trash: [] };
    const purgedIds: Record<string, number> = { ...(base.purgedIds ?? {}) };
    const remainingTrash: TrashEntry[] = [];
    for (const item of base.trash) {
      if (!idFilter || idFilter.has(item.entry.id)) {
        purgedIds[item.entry.id] = Math.max(purgedIds[item.entry.id] ?? 0, now, item.deletedAt);
      } else {
        remainingTrash.push(item);
      }
    }
    const next = mergeLibrary(
      { ...base, trash: remainingTrash, purgedIds },
      { projects: [], trash: [] },
      now,
    );
    return { next, write: true };
  });
  writeMirror(merged.projects);
  writeLocalTrashState(merged);
  notifyLibrary(merged, revision);
  return merged;
}

/** Restore one entry from the persisted trash back into the active library. */
export async function restoreFromTrashInLibrary(
  id: string,
  nowOverride?: number,
): Promise<LibraryRecord> {
  const revision = beginLibraryChange();
  const merged = await runLibraryTransaction((stored, clockNow) => {
    const now = nowOverride ?? clockNow;
    const base = stored ?? { projects: [], trash: [] };
    const target = base.trash.find((item) => item.entry.id === id);
    if (!target) {
      return { next: mergeLibrary(base, { projects: [], trash: [] }, now), write: false };
    }
    const restoredStamp = Math.max(now, target.deletedAt + 1);
    const restoredEntry: SavedProject = { ...target.entry, savedAt: restoredStamp };
    const next = mergeLibrary(
      base,
      {
        projects: [restoredEntry],
        trash: [],
        restoredAt: { [id]: restoredStamp },
      },
      now,
    );
    return { next, write: true };
  });
  writeMirror(merged.projects);
  writeLocalTrashState(merged);
  notifyLibrary(merged, revision);
  return merged;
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

/** One atomic record holds both the library and its trash. */
export async function writeLibraryRecord(record: LibraryRecord): Promise<boolean> {
  return enqueueLibraryOp(async () => {
    const db = await openLibraryDb();
    if (!db) {
      writeMirror(record.projects);
      writeLocalTrashState(record);
      rememberTrash(record.trash);
      return false;
    }
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(LIBRARY_STORE, 'readwrite');
        tx.objectStore(LIBRARY_STORE).put(record, LIBRARY_RECORD);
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
    if (ok) {
      rememberTrash(record.trash);
      writeMirror(record.projects);
      writeLocalTrashState(record);
    }
    return ok;
  });
}

/** Read the record; a pre-3.6 array is read as a library with no trash. */
export async function readLibraryRecord(): Promise<LibraryRecord | null> {
  return enqueueLibraryOp(async () => {
    const db = await openLibraryDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(LIBRARY_STORE, 'readonly');
        const request = tx.objectStore(LIBRARY_STORE).get(LIBRARY_RECORD);
        request.onsuccess = () => {
          db.close();
          const parsed = parseLibraryValue(request.result);
          if (parsed) rememberTrash(parsed.trash);
          resolve(parsed);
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
  });
}

/**
 * Open the full library: IndexedDB first, merged with the boot mirror, so an
 * entry saved by an older tab or the pre-3.4 build is never dropped.
 */
export async function hydrateLibrary(): Promise<LibraryRecord> {
  const merged = await runLibraryTransaction((stored, now) => {
    const mirror = { projects: loadProjects(), trash: [] };
    const next = mergeLibrary(mirror, stored ?? { projects: [], trash: [] }, now);
    return { next, write: recordsDiffer(stored, next) };
  });
  if (
    merged.projects.length > 0 ||
    merged.trash.length > 0 ||
    loadProjects().length > 0 ||
    (merged.purgedIds && Object.keys(merged.purgedIds).length > 0)
  ) {
    writeMirror(merged.projects);
    writeLocalTrashState(merged);
  }
  return merged;
}

export async function hydrateProjects(): Promise<SavedProject[] | null> {
  const record = await hydrateLibrary();
  if (record.projects.length === 0 && record.trash.length === 0 && loadProjects().length === 0) {
    return null;
  }
  return record.projects;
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
