/**
 * PulseDeck — on-disk song library (v2.1).
 *
 * The studio keeps projects in localStorage; an agent needs files it can read,
 * diff and re-render. A song file is a thin envelope around the canonical
 * schema-2 document, plus the brief and seed that produced it, so a compose is
 * reproducible.
 *
 * Everything funnels through `migrateProject`, so a 1.0 JSON, a schema-2 song,
 * or a song written by an older tool all load.
 */

import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { exportBaseName } from '../src/audio/wavExporter';
import { seedFrom } from '../src/music/random';
import { migrateProject } from '../src/state/migrations';
import type { PersonaId } from '../src/types/studio';
import {
  PROJECT_SCHEMA_VERSION,
  type UniversalProject,
} from '../src/types/universal';

export const SONG_FILE_KIND = 'pulsedeck/song';

export interface SongFileEnvelope {
  kind: typeof SONG_FILE_KIND;
  version: typeof PROJECT_SCHEMA_VERSION;
  savedAt: string;
  /** v3.4 — library id, so a browser entry and its disk copy stay one row. */
  id?: string;
  title: string;
  persona: PersonaId;
  /** Brief that produced the song, when it came from the composer. */
  brief?: unknown;
  seed?: number;
  project: UniversalProject;
}

export interface SongFileMeta {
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

export function pulseHome(): string {
  return resolve(process.env.PULSEDECK_HOME ?? '.pulsedeck');
}

export function songsDir(): string {
  return resolve(pulseHome(), 'songs');
}

export function rendersDir(): string {
  return resolve(pulseHome(), 'renders');
}

/** Resolve a CLI path: a `.json` path is honoured, a bare name gets a slug. */
export function songPath(pathOrName = 'song.json'): string {
  if (pathOrName.toLowerCase().endsWith('.json')) return resolve(pathOrName);
  return resolve(songsDir(), `${exportBaseName(pathOrName)}.json`);
}

function unwrap(raw: unknown): { project: unknown; envelope: Partial<SongFileEnvelope> } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { project: raw, envelope: {} };
  }
  const record = raw as Record<string, unknown>;
  const nested = record.project ?? record.universal ?? record.song;
  return {
    project: nested ?? raw,
    envelope: nested ? (record as Partial<SongFileEnvelope>) : {},
  };
}

export interface SaveSongOptions {
  /** Target file; defaults to `.pulsedeck/songs/<title>.json`. */
  path?: string;
  /** Library id written into the envelope (v3.4). */
  id?: string;
  brief?: unknown;
  seed?: number;
  persona?: PersonaId;
}

export async function saveSongFile(
  project: UniversalProject,
  options: SaveSongOptions = {},
): Promise<{ path: string; envelope: SongFileEnvelope }> {
  const path = options.path
    ? options.path.toLowerCase().endsWith('.json')
      ? resolve(options.path)
      : resolve(options.path, `${exportBaseName(project.title)}.json`)
    : songPath(project.title);

  const envelope: SongFileEnvelope = {
    kind: SONG_FILE_KIND,
    version: PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    id: options.id,
    title: project.title,
    persona: options.persona ?? project.metadata.persona,
    brief: options.brief,
    seed: options.seed ?? seedFrom(`${project.title}:${project.metadata.persona}`),
    project,
  };

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
  return { path, envelope };
}

export interface LoadedSong {
  path: string;
  project: UniversalProject;
  meta: Partial<SongFileEnvelope>;
}

export async function loadSongFile(pathOrName: string): Promise<LoadedSong> {
  const path = songPath(pathOrName);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new Error(`Song file not found: ${path}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`Song file is not valid JSON: ${path}`);
  }

  const { project, envelope } = unwrap(raw);
  const migrated = migrateProject(project, { source: 'song-file' });

  return {
    path,
    project: migrated.project,
    meta: envelope,
  };
}

function metaFor(
  path: string,
  project: UniversalProject,
  savedAt: string | null,
  seed: number | null,
  id?: string,
): SongFileMeta {
  return {
    path,
    id,
    title: project.title,
    bpm: project.musical.bpm,
    timeSignature: project.musical.timeSignature,
    bars: project.sections.reduce((sum, section) => sum + section.bars, 0),
    tracks: project.tracks.length,
    savedAt,
    persona: project.metadata.persona,
    seed,
  };
}

/** List `.pulsedeck/songs/*.json` with enough detail to choose one. */
export async function listSongFiles(directory = songsDir()): Promise<SongFileMeta[]> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return [];
  }

  const files = names.filter((name) => name.toLowerCase().endsWith('.json')).sort();
  const entries: SongFileMeta[] = [];

  for (const name of files) {
    const path = join(directory, name);
    try {
      const loaded = await loadSongFile(path);
      const info = await stat(path);
      entries.push(
        metaFor(
          path,
          loaded.project,
          // Conflict resolution must follow the saved stamp, not a copy's mtime.
          loaded.meta.savedAt ?? info.mtime.toISOString(),
          loaded.meta.seed ?? null,
          loaded.meta.id,
        ),
      );
    } catch {
      // A broken file must not hide the rest of the library.
    }
  }

  return entries;
}
