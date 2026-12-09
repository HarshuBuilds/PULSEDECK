/**
 * PulseDeck v3.4 — library on IndexedDB, disk sync and bridge security facts.
 *
 * What these checks prove, in this process:
 *
 *   • the library no longer stops at 24 entries, and a pre-3.4 `localStorage`
 *     list migrates into the uncapped store;
 *   • merging the boot mirror with the stored library keeps the newest copy of
 *     every id, so a stale tab cannot undo a save;
 *   • a `.pulsedeck.json` file round-trips, and a foreign JSON file is refused
 *     instead of being half-imported;
 *   • a disk song becomes one stable library row, and re-syncing does not clone
 *     it;
 *   • the sync payload carries the canonical document and no secret.
 *
 * IndexedDB itself is absent under node, so these cases exercise the same
 * functions the browser calls and report the fallback honestly:
 * `libraryStorageMode()` must say `localStorage` here.
 */

import { STARTER_PRESETS } from '../src/music/presets';
import {
  PROJECT_FILE_KIND,
  PROJECT_FILE_VERSION,
  hydrateProjects,
  libraryStorageMode,
  loadProjects,
  mergeSavedProjects,
  parseProjectFile,
  persistProjects,
  serializeProjectFile,
  type SavedProject,
} from '../src/state/projectLibrary';
import {
  buildDiskPayload,
  deleteDiskProject,
  diskProjectId,
  mergeDiskLibrary,
  savedProjectFromDiskSong,
  syncLibraryWithDisk,
  type DiskSong,
} from '../src/state/librarySync';
import { migrateProject } from '../src/state/migrations';
import { PROJECT_SCHEMA_VERSION } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

const NOW = 1_700_000_000_000;

/* A browser shim for the boot mirror. IndexedDB is intentionally absent. */
const storage = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    storage.set(key, value);
  },
  removeItem: (key: string) => {
    storage.delete(key);
  },
};

const source = STARTER_PRESETS[0]!.project;
const document = migrateProject(source, { now: NOW, persona: 'phonk' }).project;

function entry(id: string, savedAt = NOW, name = `TAKE ${id}`): SavedProject {
  return {
    id,
    name,
    savedAt,
    persona: 'phonk',
    project: source,
    universal: document,
    schemaVersion: PROJECT_SCHEMA_VERSION,
  };
}

test('[V3.4] the project library holds more than the old 24-entry cap', () => {
  const many = Array.from({ length: 40 }, (_, index) => entry(`proj-${index}`, NOW + index));
  persistProjects(many);
  const loaded = loadProjects();
  equal(loaded.length, 40, 'all forty projects survive a save');
  equal(loaded[0]?.id, 'proj-39', 'newest project leads the list');
  ok(
    loaded.every((item) => item.universal?.schemaVersion === PROJECT_SCHEMA_VERSION),
    'every entry keeps its canonical document',
  );
});

test('[V3.4] a pre-3.4 localStorage library migrates without losing an entry', () => {
  storage.clear();
  const legacy = Array.from({ length: 24 }, (_, index) => entry(`legacy-${index}`, NOW - index));
  storage.set('pulsedeck.projects.v1', JSON.stringify(legacy));
  equal(loadProjects().length, 24, 'the legacy list loads');
  persistProjects(legacy);
  equal(storage.has('pulsedeck.projects.v2'), true, 'the new mirror key is written');
  equal(loadProjects().length, 24, 'the migrated library reads back');
});

test('[V3.4] a stale mirror never overwrites a newer saved copy', () => {
  const older = [entry('a', NOW), entry('b', NOW + 5)];
  const newer = [entry('a', NOW + 40, 'NEWER A'), entry('c', NOW + 1)];
  const merged = mergeSavedProjects(older, newer);
  equal(merged.length, 3, 'ids are unioned');
  equal(merged.find((item) => item.id === 'a')?.name, 'NEWER A', 'the newest copy of an id wins');
  equal(merged[0]?.id, 'a', 'the list stays newest first');
});

test('[V3.4] hydration reports the storage mode and returns the mirror', async () => {
  equal(libraryStorageMode(), 'localStorage', 'node has no IndexedDB, so the mirror is the store');
  storage.clear();
  persistProjects([entry('mirror-1'), entry('mirror-2', NOW + 2)]);
  const hydrated = await hydrateProjects();
  equal(hydrated?.length, 2, 'hydrate returns both saved projects');
  equal(hydrated?.[0]?.id, 'mirror-2', 'hydrate keeps the newest first');
});

test('[V3.4] a .pulsedeck.json file round-trips and foreign JSON is refused', () => {
  const original = entry('file-1', NOW, 'FILE ONE');
  const text = serializeProjectFile(original);
  const envelope = JSON.parse(text) as Record<string, unknown>;
  equal(envelope.kind, PROJECT_FILE_KIND, 'the file names its kind');
  equal(envelope.version, PROJECT_FILE_VERSION, 'the file names its version');

  const parsed = parseProjectFile(text);
  if (!parsed) throw new Error('the exported file did not import');
  equal(parsed.id, 'file-1', 'the id survives');
  equal(parsed.name, 'FILE ONE', 'the name survives');
  equal(parsed.universal?.tracks.length, document.tracks.length, 'every channel survives');

  equal(parseProjectFile('{"hello":"world"}'), null, 'a foreign object is refused');
  equal(parseProjectFile('not json'), null, 'invalid JSON is refused');
  equal(
    parseProjectFile(JSON.stringify({ entry: { id: 4, name: 'x', savedAt: 'nope' } })),
    null,
    'a half-valid entry is refused',
  );
});

test('[V3.4] a disk song becomes one stable library row and does not clone', () => {
  const meta: DiskSong = {
    path: '/tmp/songs/night-drive.json',
    id: 'disk-night-drive',
    title: 'Night Drive',
    bpm: 128,
    timeSignature: '4/4',
    bars: 16,
    tracks: document.tracks.length,
    savedAt: new Date(NOW).toISOString(),
    persona: 'phonk',
    seed: 4,
    project: document,
  };

  equal(diskProjectId(meta), 'disk-night-drive', 'a tagged disk id is kept');
  equal(diskProjectId({ title: 'Night Drive' }), 'disk-night-drive', 'a bare title gets a stable id');

  const row = savedProjectFromDiskSong(meta, NOW);
  if (!row) throw new Error('a disk song with a document must convert');
  equal(row.id, 'disk-night-drive', 'the row is keyed by the disk id');
  equal(row.project.title, source.title, 'the 1.0 projection is derived');
  equal(row.universal?.schemaVersion, PROJECT_SCHEMA_VERSION, 'the canonical document travels');
  equal(row.diskPath, meta.path, 'the row remembers its disk file so a sync writes it back in place');

  const twice = mergeDiskLibrary([row], [meta], NOW);
  equal(twice.imported, 0, 'a second sync imports nothing new');
  equal(twice.projects.length, 1, 're-syncing does not clone the row');

  // A file that this app wrote carries its project id. The merge must fold that
  // file back into the row it came from, not add a second row with the same name.
  equal(
    diskProjectId({ id: 'proj-live', title: 'Live' }),
    'proj-live',
    'a file that names its project keeps that id',
  );
  const savedRow = { ...entry('proj-live'), diskPath: '/tmp/songs/live.json' };
  const savedSong: DiskSong = {
    ...meta,
    id: 'proj-live',
    path: '/tmp/songs/live.json',
    title: 'Live',
    savedAt: new Date(NOW + 60_000).toISOString(),
  };
  const folded = mergeDiskLibrary([savedRow], [savedSong], NOW);
  equal(folded.projects.length, 1, 'the disk copy folds into the saved project');
  equal(folded.imported, 0, 'a saved project is not imported a second time');
  equal(folded.projects[0]?.id, 'proj-live', 'the row keeps its own id');
  equal(folded.projects[0]?.diskPath, savedSong.path, 'the row learns its disk file');

  // A renamed file still maps by the path the row already remembers.
  const renamed = mergeDiskLibrary(
    [{ ...savedRow, diskPath: '/tmp/songs/live.json' }],
    [{ ...savedSong, id: 'some-other-id' }],
    NOW,
  );
  equal(renamed.projects.length, 1, 'a changed file id does not clone the row');
  equal(renamed.projects[0]?.id, 'proj-live', 'the remembered path wins over a drifted id');

  const first = mergeDiskLibrary([], [meta], NOW);
  equal(first.imported, 1, 'the first sync imports the song');
  equal(savedProjectFromDiskSong({ ...meta, project: undefined }, NOW), null, 'a song without a document is skipped');
});

test('[V3.4] the sync payload carries the canonical document and no secret', () => {
  const payload = buildDiskPayload([entry('sync-1', NOW, 'SYNC ONE')]);
  const parsed = JSON.parse(payload) as { projects: Array<Record<string, unknown>> };
  equal(parsed.projects.length, 1, 'one project is sent');
  equal(parsed.projects[0]?.id, 'sync-1', 'the id is sent');
  ok(parsed.projects[0]?.universal !== undefined, 'the canonical document is sent');
  ok(parsed.projects[0]?.project !== undefined, 'the 1.0 projection is sent');
  equal(
    buildDiskPayload([{ ...entry('sync-2'), diskPath: '/x/.pulsedeck/songs/a.json' }]).includes(
      '.pulsedeck/songs/a.json',
    ),
    true,
    'a disk-backed row carries its path for an in-place write',
  );
  ok(!/token/i.test(payload), 'the payload never carries a token');
});

/* ---- v3.5: the bridge token, a refused sync and the disk delete ---- */

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

/** Answer the next fetches in order and record what the client sent. */
function stubFetch(responses: Array<{ status: number; body: unknown }>): FetchCall[] {
  const calls: FetchCall[] = [];
  let index = 0;
  (globalThis as unknown as { fetch: unknown }).fetch = (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = responses[Math.min(index, responses.length - 1)]!;
    index += 1;
    return Promise.resolve({
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: () => Promise.resolve(next.body),
    });
  };
  return calls;
}

function tokenOf(call: FetchCall | undefined): unknown {
  return (call?.init?.headers as Record<string, string> | undefined)?.['x-pulsedeck-token'];
}

test('[V3.5] a token-protected bridge gets the token, and a 401 asks for one', async () => {
  const row = entry('tok-1', NOW, 'TOK ONE');

  // Without a token the read is refused: the panel must ask for one and must
  // not try to write a library the server just rejected.
  let calls = stubFetch([
    { status: 401, body: { ok: false, error: 'A valid x-pulsedeck-token header is required.' } },
  ]);
  const refused = await syncLibraryWithDisk([row]);
  equal(refused.state.needsToken, true, 'a 401 asks the panel for a token');
  equal(refused.state.status, 'unavailable', 'a refused read is reported as unavailable');
  equal(calls.length, 1, 'no push follows a refused read');
  equal(tokenOf(calls[0]), undefined, 'an empty token sends no header');

  // With a token it rides on the read and on the write, never in the body.
  calls = stubFetch([
    { status: 200, body: { ok: true, songs: [] } },
    { status: 200, body: { ok: true, written: [{ path: '/songs/tok-one.json' }] } },
  ]);
  const synced = await syncLibraryWithDisk([row], '  secret-value  ');
  equal(synced.state.status, 'synced', 'the sync completes with a valid token');
  equal(calls.length, 2, 'the read and the write both run');
  equal(tokenOf(calls[0]), 'secret-value', 'the trimmed token rides on the read');
  equal(tokenOf(calls[1]), 'secret-value', 'the trimmed token rides on the write');
  ok(!String(calls[1]?.init?.body).includes('secret-value'), 'the token never enters the payload');
});

test('[V3.5] a delete removes the disk file and a refused delete says so', async () => {
  const path = '/x/.pulsedeck/songs/a.json';
  const calls = stubFetch([{ status: 200, body: { ok: true, removed: path } }]);
  const removed = await deleteDiskProject(path, 'abc');
  equal(removed.ok, true, 'the disk file is deleted');
  equal(calls[0]?.init?.method, 'DELETE', 'the delete uses the DELETE method');
  ok(calls[0]?.url.includes(encodeURIComponent(path)), 'the path is sent encoded');
  equal(tokenOf(calls[0]), 'abc', 'the delete carries the token');

  stubFetch([{ status: 401, body: { ok: false, error: 'token' } }]);
  const refused = await deleteDiskProject(path);
  equal(refused.ok, false, 'a refused delete is not reported as a success');
  equal(refused.unauthorized, true, 'a 401 is marked so the panel can ask for a token');
});

void run();
