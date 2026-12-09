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
function authHeaders(token?: string): Record<string, string> {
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
export function mergeDiskLibrary(
  browser: SavedProject[],
  songs: DiskSong[],
  now = Date.now(),
): { projects: SavedProject[]; imported: number } {
  const known = new Set(browser.map((entry) => entry.id));
  // A row that already points at a file keeps its id even if the file's own id
  // drifted, so a re-sync can never add a second row for the same song.
  const idByPath = new Map(
    browser
      .filter((entry) => Boolean(entry.diskPath))
      .map((entry) => [entry.diskPath as string, entry.id] as const),
  );
  const fromDisk = songs
    .map((song) => {
      const row = savedProjectFromDiskSong(song, now);
      if (!row) return null;
      const target = idByPath.get(song.path);
      return target ? { ...row, id: target } : row;
    })
    .filter((entry): entry is SavedProject => entry !== null);
  const imported = fromDisk.filter((entry) => !known.has(entry.id)).length;
  return { projects: mergeSavedProjects(browser, fromDisk), imported };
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
      headers: authHeaders(token),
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

export async function pushLibraryToDisk(
  projects: SavedProject[],
  token?: string,
): Promise<{ ok: boolean; written: string[]; error?: string; unauthorized?: boolean }> {
  try {
    const response = await fetch('/api/library', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(token) },
      body: buildDiskPayload(projects),
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; written?: Array<{ path: string }>; error?: string }
      | null;
    if (!response.ok || !payload || payload.ok === false) {
      return {
        ok: false,
        written: [],
        unauthorized: response.status === 401,
        error: payload?.error ?? `Disk library answered ${response.status}.`,
      };
    }
    return {
      ok: true,
      written: (payload.written ?? []).map((entry) => entry.path),
    };
  } catch (error) {
    return { ok: false, written: [], error: bridgeError(error) };
  }
}

/** Pull disk songs, merge them, then push the browser-only entries back. */
export async function syncLibraryWithDisk(
  projects: SavedProject[],
  token?: string,
): Promise<{
  state: DiskSyncState;
  projects: SavedProject[];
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
    };
  }

  const { projects: merged, imported } = mergeDiskLibrary(projects, listing.songs);
  const pushed = await pushLibraryToDisk(merged, token);
  // Count after the write: a written file may be new or overwritten in place.
  const onDisk = new Set(listing.songs.map((song) => song.path));
  for (const path of pushed.written) onDisk.add(path);
  const diskCount = onDisk.size;
  if (!pushed.ok) {
    return {
      state: {
        status: 'error',
        message: `${imported} new from disk · push failed: ${pushed.error ?? 'unknown error'}`,
        diskCount,
        syncedAt: Date.now(),
        needsToken: pushed.unauthorized,
      },
      projects: merged,
    };
  }

  return {
    state: {
      status: 'synced',
      message: `${imported} new from disk · ${pushed.written.length} written to .pulsedeck/songs`,
      diskCount,
      syncedAt: Date.now(),
    },
    projects: merged,
  };
}

/**
 * Delete the disk file behind a library row, so the next sync cannot bring a
 * deleted project back. A file that is already gone counts as removed.
 */
export async function deleteDiskProject(
  path: string,
  token?: string,
): Promise<{ ok: boolean; error?: string; unauthorized?: boolean }> {
  try {
    const response = await fetch(`/api/library?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; error?: string }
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
    return { ok: true };
  } catch (error) {
    return { ok: false, error: bridgeError(error) };
  }
}
