import type { PersonaId } from '../types/studio';
import type { UniversalProject } from '../types/universal';
import { projectToLegacy } from './migrations';
import { mergeSavedProjects, type SavedProject } from './projectLibrary';

/**
 * PulseDeck — two-way library sync with `.pulsedeck/songs/` (v3.4).
 *
 * The browser library lives in IndexedDB; the CLI and MCP servers read and
 * write song files on disk. `/api/library` is the one HTTP contract between
 * them: `GET` lists the disk songs (with their documents when `?full=1`),
 * `POST` writes browser entries to the songs directory.
 *
 * The merge is pure and stays here, so a sync cannot invent duplicates: a disk
 * song is keyed by its title slug, and `mergeSavedProjects` keeps the newest
 * copy of an id.
 */

export interface DiskSongMeta {
  path: string;
  id?: string;
  title: string;
  bpm: number;
  timeSignature: string;
  bars: number;
  tracks: number;
  savedAt: string | null;
  persona: string;
  seed: number | null;
}

export interface DiskSong extends DiskSongMeta {
  project?: UniversalProject;
}

export interface DiskLibraryListing {
  ok: boolean;
  home?: string;
  songs: DiskSong[];
  error?: string;
  /** The server asked for a token that this tab does not have yet. */
  unauthorized?: boolean;
}

export interface DiskSyncResult {
  ok: boolean;
  imported: number;
  pushed: number;
  diskCount: number;
  message: string;
}

/** A song that differs on this browser and on disk, so the sync had to choose. */
export interface DiskConflict {
  id: string;
  name: string;
  browserSavedAt: number;
  diskSavedAt: number;
  winner: 'browser' | 'disk';
}

/** The server refuses a larger library, so the push goes out in batches. */
export const MAX_PUSH_BATCH = 200;

export interface DiskSyncState {
  status: 'idle' | 'syncing' | 'synced' | 'error' | 'unavailable';
  message: string;
  diskCount: number;
  /** When the last sync finished, so the panel can show an honest time. */
  syncedAt?: number;
  /** The server refused the call for a missing token, so the panel asks for one. */
  needsToken?: boolean;
}

const TOKEN_HEADER = 'x-pulsedeck-token';

/** A token lives in this tab's memory only; it is never written to storage. */
export function bridgeAuthHeaders(token?: string): Record<string, string> {
  const clean = token?.trim();
  return clean ? { [TOKEN_HEADER]: clean } : {};
}

function slug(text: string): string {
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'project';
}

/**
 * Stable id for a song that arrived from disk, so re-syncing never clones it.
 *
 * A file written by this app carries its project id; keeping that id lets the
 * merge fold the disk copy into the row it came from. Only a file without an
 * id falls back to the title slug.
 */
export function diskProjectId(meta: Pick<DiskSongMeta, 'id' | 'title'>): string {
  const stated = meta.id?.trim();
  if (stated) return stated;
  return `disk-${slug(meta.title)}`;
}

export function savedProjectFromDiskSong(meta: DiskSong, now = Date.now()): SavedProject | null {
  if (!meta.project) return null;
  const saved = meta.savedAt ? Date.parse(meta.savedAt) : Number.NaN;
  return {
    id: diskProjectId(meta),
    name: meta.title.slice(0, 48),
    savedAt: Number.isFinite(saved) ? saved : now,
    persona: (meta.persona as PersonaId) ?? 'phonk',
    project: projectToLegacy(meta.project),
    channels: undefined,
    universal: meta.project,
    schemaVersion: meta.project.schemaVersion,
    diskPath: meta.path,
  };
}

/**
 * Merge a disk listing into the browser library.
 *
 * Returns the merged list and how many disk songs were not already present.
 */
/** Deterministic JSON with sorted object keys so key insertion order never triggers rewrites. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    return encoded === undefined ? 'null' : encoded;
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) =>
        item === undefined || typeof item === 'function' || typeof item === 'symbol'
          ? 'null'
          : canonicalJson(item),
      )
      .join(',')}]`;
  }
  const maybeToJson = value as { toJSON?: unknown };
  if (typeof maybeToJson.toJSON === 'function') {
    return canonicalJson((maybeToJson.toJSON as () => unknown)());
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(
      ([, v]) => v !== undefined && typeof v !== 'function' && typeof v !== 'symbol',
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
  return `{${entries.join(',')}}`;
}

function buildIdByPath(browser: SavedProject[]): Map<string, string> {
  return new Map(
    browser
      .filter((entry) => Boolean(entry.diskPath))
      .map((entry) => [entry.diskPath as string, entry.id] as const),
  );
}

/** A stable signature of a song document, to tell "same song" from "changed song". */
function documentKey(project: UniversalProject | undefined, fallback: SavedProject): string {
  if (project) {
    try {
      // Compare the whole document, not just the four 1.0 lanes, so dynamic
      // tracks, meter, strips and automation reach disk. `updatedAt` is
      // volatile; a save that changes nothing else must look unchanged.
      return canonicalJson({ ...project, metadata: { ...project.metadata, updatedAt: 0 } });
    } catch {
      // A document that cannot be serialised is compared by its row instead.
    }
  }
  return canonicalJson(fallback.project);
}

/**
 * Songs that exist on both sides with different content. The merge keeps the
 * newer copy, and this names it, so a sync never loses an edit silently.
 */
function findDiskConflicts(
  browser: SavedProject[],
  songs: DiskSong[],
  idByPath: Map<string, string> = buildIdByPath(browser),
): DiskConflict[] {
  const byId = new Map(browser.map((entry) => [entry.id, entry] as const));
  const conflicts: DiskConflict[] = [];
  for (const song of songs) {
    if (!song.project) continue;
    const id = idByPath.get(song.path) ?? diskProjectId(song);
    const row = byId.get(id);
    if (!row) continue;
    if (documentKey(song.project, row) === documentKey(row.universal, row)) continue;
    const diskSavedAt = song.savedAt ? Date.parse(song.savedAt) : Number.NaN;
    const diskWins = Number.isFinite(diskSavedAt) && diskSavedAt > row.savedAt;
    conflicts.push({
      id,
      name: row.name,
      browserSavedAt: row.savedAt,
      diskSavedAt: Number.isFinite(diskSavedAt) ? diskSavedAt : row.savedAt,
      winner: diskWins ? 'disk' : 'browser',
    });
  }
  return conflicts;
}

/**
 * Only the rows a push can change: new rows, rows with no disk copy yet, and
 * rows whose document differs from the file. Unchanged rows are left alone, so
 * a sync does not rewrite every file and its timestamp.
 */
export function selectChangedProjects(
  projects: SavedProject[],
  songs: DiskSong[],
): SavedProject[] {
  const diskById = new Map(songs.map((song) => [diskProjectId(song), song] as const));
  const diskByPath = new Map(
    songs.filter((song) => song.path).map((song) => [song.path, song] as const),
  );
  return projects.filter((entry) => {
    const song = diskById.get(entry.id) ?? (entry.diskPath ? diskByPath.get(entry.diskPath) : undefined);
    if (!song) return true;
    if (!song.project) return true;
    return documentKey(song.project, entry) !== documentKey(entry.universal, entry);
  });
}

/** Cut a long push into the batches the server accepts. */
export function chunkProjects<T>(items: T[], size = MAX_PUSH_BATCH): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

export function mergeDiskLibrary(
  browser: SavedProject[],
  songs: DiskSong[],
  now = Date.now(),
): { projects: SavedProject[]; imported: number; conflicts: DiskConflict[] } {
  const known = new Set(browser.map((entry) => entry.id));
  // A row that already points at a file keeps its id even if the file's own id
  // drifted, so a re-sync can never add a second row for the same song.
  const idByPath = buildIdByPath(browser);
  const fromDisk = songs
    .map((song) => {
      const row = savedProjectFromDiskSong(song, now);
      if (!row) return null;
      const target = idByPath.get(song.path);
      return target ? { ...row, id: target } : row;
    })
    .filter((entry): entry is SavedProject => entry !== null);
  const imported = fromDisk.filter((entry) => !known.has(entry.id)).length;
  return {
    projects: mergeSavedProjects(browser, fromDisk),
    imported,
    conflicts: findDiskConflicts(browser, songs, idByPath),
  };
}

/** Only the fields the disk route needs; the payload never carries a token. */
export function buildDiskPayload(projects: SavedProject[]): string {
  return JSON.stringify({
    projects: projects.map((entry) => ({
      id: entry.id,
      name: entry.name,
      persona: entry.persona,
      savedAt: entry.savedAt,
      schemaVersion: entry.schemaVersion,
      universal: entry.universal,
      project: entry.project,
      channels: entry.channels,
      diskPath: entry.diskPath,
    })),
  });
}

function bridgeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Disk sync failed.';
}

export async function fetchDiskLibrary(token?: string): Promise<DiskLibraryListing> {
  try {
    const response = await fetch('/api/library?full=1', {
      cache: 'no-store',
      headers: bridgeAuthHeaders(token),
    });
    if (!response.ok) {
      return {
        ok: false,
        songs: [],
        unauthorized: response.status === 401,
        error:
          response.status === 401
            ? 'This server asks for the bridge token. Paste it below and sync again.'
            : response.status === 404
              ? 'No disk bridge on this origin — run `npm run serve`.'
              : `Disk library answered ${response.status}.`,
      };
    }
    const payload = (await response.json()) as {
      ok?: boolean;
      songs?: DiskSong[];
      home?: string;
    };
    return {
      ok: payload.ok !== false,
      songs: Array.isArray(payload.songs) ? payload.songs : [],
      home: payload.home,
    };
  } catch (error) {
    return { ok: false, songs: [], error: bridgeError(error) };
  }
}

export interface WrittenDiskProject {
  id: string | null;
  path: string;
}

export async function pushLibraryToDisk(
  projects: SavedProject[],
  token?: string,
): Promise<{ ok: boolean; written: WrittenDiskProject[]; error?: string; unauthorized?: boolean }> {
  try {
    const response = await fetch('/api/library', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...bridgeAuthHeaders(token) },
      body: buildDiskPayload(projects),
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; written?: Array<{ id?: unknown; path?: unknown }>; error?: string }
      | null;
    if (!response.ok || !payload || payload.ok === false) {
      return {
        ok: false,
        written: [],
        unauthorized: response.status === 401,
        error: payload?.error ?? `Disk library answered ${response.status}.`,
      };
    }
    const written: WrittenDiskProject[] = (Array.isArray(payload.written) ? payload.written : [])
      .filter((entry): entry is { id?: unknown; path: string } =>
        Boolean(entry && typeof entry.path === 'string' && entry.path.trim() !== ''),
      )
      .map((entry) => ({
        id: typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id : null,
        path: entry.path,
      }));
    return {
      ok: true,
      written,
    };
  } catch (error) {
    return { ok: false, written: [], error: bridgeError(error) };
  }
}

function fileSlugOf(filePath: string): string {
  const base = filePath.split(/[/\\]/).pop() ?? '';
  return base.replace(/\.json$/i, '').toLowerCase();
}

/** Pull disk songs, merge them, then push the browser-only entries back. */
export async function syncLibraryWithDisk(
  projects: SavedProject[],
  token?: string,
): Promise<{
  state: DiskSyncState;
  projects: SavedProject[];
  conflicts: DiskConflict[];
}> {
  const listing = await fetchDiskLibrary(token);
  if (!listing.ok) {
    return {
      state: {
        status: 'unavailable',
        message: listing.error ?? 'No disk library.',
        diskCount: 0,
        needsToken: listing.unauthorized,
      },
      projects,
      conflicts: [],
    };
  }

  const { projects: merged, imported, conflicts } = mergeDiskLibrary(projects, listing.songs);
  const changed = selectChangedProjects(merged, listing.songs);
  const written: WrittenDiskProject[] = [];
  // Map written paths by entry id (with path/title slug fallback when a
  // legacy bridge omits id) — never by positional batch index, because a
  // partially skipped batch shifts later indices.
  const pathById = new Map<string, string>();
  let pushError: string | undefined;
  let unauthorized = false;
  for (const batch of chunkProjects(changed)) {
    const pushed = await pushLibraryToDisk(batch, token);
    if (!pushed.ok) {
      pushError = pushed.error ?? 'unknown error';
      unauthorized = Boolean(pushed.unauthorized);
      break;
    }
    for (const item of pushed.written) {
      if (item.id) {
        pathById.set(item.id, item.path);
        continue;
      }
      const byExistingPath = batch.find(
        (entry) => entry.diskPath === item.path && !pathById.has(entry.id),
      );
      if (byExistingPath) {
        pathById.set(byExistingPath.id, item.path);
        continue;
      }
      const targetSlug = fileSlugOf(item.path);
      const bySlug = batch.find((entry) => {
        if (pathById.has(entry.id)) return false;
        const title = entry.universal?.title ?? entry.project.title;
        return slug(entry.name) === targetSlug || slug(title) === targetSlug;
      });
      if (bySlug) {
        pathById.set(bySlug.id, item.path);
      }
    }
    written.push(...pushed.written);
  }
  const withPaths = merged.map((entry) => {
    const diskPath = pathById.get(entry.id);
    return diskPath && diskPath !== entry.diskPath ? { ...entry, diskPath } : entry;
  });
  // Count after the write: a written file may be new or overwritten in place.
  const onDisk = new Set(listing.songs.map((song) => song.path));
  for (const item of written) onDisk.add(item.path);
  const diskCount = onDisk.size;
  const conflictNote = conflicts.length
    ? ` · ${conflicts.length} changed on both sides (newest kept: ${conflicts
        .map((conflict) => conflict.name)
        .slice(0, 3)
        .join(', ')})`
    : '';
  if (pushError !== undefined) {
    return {
      state: {
        status: 'error',
        message: `${imported} new from disk · push failed: ${pushError}${conflictNote}`,
        diskCount,
        syncedAt: Date.now(),
        needsToken: unauthorized,
      },
      projects: withPaths,
      conflicts,
    };
  }

  return {
    state: {
      status: 'synced',
      message: `${imported} new from disk · ${written.length} written to .pulsedeck/songs${conflictNote}`,
      diskCount,
      syncedAt: Date.now(),
    },
    projects: withPaths,
    conflicts,
  };
}

/**
 * Delete the disk file behind a library row, so the next sync cannot bring a
 * deleted project back. A file that is already gone counts as removed.
 */
export async function deleteDiskProject(
  path: string,
  token?: string,
  id?: string,
): Promise<{ ok: boolean; error?: string; unauthorized?: boolean; removedPath?: string }> {
  try {
    const query = `path=${encodeURIComponent(path)}${id ? `&id=${encodeURIComponent(id)}` : ''}`;
    const response = await fetch(`/api/library?${query}`, {
      method: 'DELETE',
      headers: bridgeAuthHeaders(token),
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; error?: string; removed?: string }
      | null;
    if (!response.ok || (payload && payload.ok === false)) {
      return {
        ok: false,
        unauthorized: response.status === 401,
        error:
          response.status === 401
            ? 'The server asks for a token that this tab does not have.'
            : (payload?.error ?? `Disk library answered ${response.status}.`),
      };
    }
    return { ok: true, removedPath: payload?.removed };
  } catch (error) {
    return { ok: false, error: bridgeError(error) };
  }
}
