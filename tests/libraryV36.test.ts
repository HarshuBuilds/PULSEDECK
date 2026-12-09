/**
 * PulseDeck v3.6 — the library that survives two tabs, a reload and a conflict.
 *
 * What these checks prove, in this process:
 *
 *   • two tabs cannot drop each other's rows: a write merges with the store,
 *     and a deleted id stays deleted instead of coming back from a stale tab;
 *   • the trash keeps the newest deletions for a week, newest first, at most
 *     TRASH_LIMIT rows, and a row saved after its deletion is not hidden;
 *   • a song that differs on this browser and on disk is reported as a
 *     conflict with the copy the sync kept;
 *   • a sync pushes only the rows whose document changed, and splits a long
 *     push into batches the server accepts;
 *   • pinned rows lead every sort, and the search and sort survive a reload;
 *   • a disk delete carries the project id and reports the file it removed,
 *     so a renamed file is found and the row keeps the right path.
 */

import { STARTER_PRESETS } from '../src/music/presets';
import {
  TRASH_LIMIT,
  TRASH_TTL_MS,
  loadProjectView,
  mergeLibrary,
  pruneTrash,
  saveProjectView,
  sortProjects,
  type SavedProject,
  type TrashEntry,
} from '../src/state/projectLibrary';
import {
  chunkProjects,
  deleteDiskProject,
  mergeDiskLibrary,
  selectChangedProjects,
  type DiskSong,
} from '../src/state/librarySync';
import { migrateProject } from '../src/state/migrations';
import { PROJECT_SCHEMA_VERSION } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

/* A browser shim for the saved view; IndexedDB is absent under node. */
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

function trashItem(id: string, deletedAt: number, savedAt = NOW): TrashEntry {
  return { entry: entry(id, savedAt), deletedAt };
}

function song(
  id: string,
  project: typeof document,
  savedAt = new Date(NOW).toISOString(),
): DiskSong {
  return {
    path: `/songs/${id}.json`,
    id,
    title: project.title,
    bpm: project.musical.bpm,
    timeSignature: project.musical.timeSignature,
    bars: project.sections.reduce((sum, section) => sum + section.bars, 0),
    tracks: project.tracks.length,
    savedAt,
    persona: 'phonk',
    seed: 4,
    project,
  };
}

test('[V3.6] a write merges with the store, so one tab cannot drop another tab\'s row', () => {
  const stored = { projects: [entry('tab-a'), entry('tab-b', NOW + 10)], trash: [] };
  const stale = { projects: [entry('tab-a')], trash: [] };
  const merged = mergeLibrary(stored, stale, NOW + 20);
  equal(merged.projects.length, 2, 'the row the stale tab never saw survives');
  ok(
    merged.projects.some((row) => row.id === 'tab-b'),
    'the newer row from the other tab is kept',
  );
});

test('[V3.6] a deleted id stays deleted, and a row saved after it survives', () => {
  const stored = { projects: [entry('gone')], trash: [] };
  const deleting = { projects: [] as SavedProject[], trash: [trashItem('gone', NOW + 5)] };
  const merged = mergeLibrary(stored, deleting, NOW + 10);
  equal(merged.projects.length, 0, 'a stale tab cannot bring the deleted row back');
  equal(merged.trash[0]?.entry.id, 'gone', 'the trash remembers what was deleted');

  // The undo saves the row again after the deletion: it must not stay hidden.
  const restored = { projects: [entry('gone', NOW + 20)], trash: [] as TrashEntry[] };
  const afterUndo = mergeLibrary(merged, restored, NOW + 30);
  equal(afterUndo.projects.length, 1, 'a row saved after its deletion is visible again');
  equal(afterUndo.projects[0]?.savedAt, NOW + 20, 'the newer copy is the one kept');
});

test('[V3.6] the trash keeps a week of deletions, newest first, at most the limit', () => {
  const many = Array.from({ length: TRASH_LIMIT + 3 }, (_, index) =>
    trashItem(`old-${index}`, NOW - index * 1000),
  );
  const expired = trashItem('expired', NOW - TRASH_TTL_MS - DAY);
  const pruned = pruneTrash([...many, expired], NOW);
  equal(pruned.length, TRASH_LIMIT, 'the trash stops at its limit');
  equal(pruned[0]?.entry.id, 'old-0', 'the newest deletion leads');
  ok(!pruned.some((item) => item.entry.id === 'expired'), 'a deletion older than a week is gone');

  // The same song deleted twice is one entry, with the latest time.
  const twice = pruneTrash([trashItem('again', NOW - 500), trashItem('again', NOW)], NOW);
  equal(twice.length, 1, 'a second delete does not add a second entry');
  equal(twice[0]?.deletedAt, NOW, 'the latest deletion wins');
});

test('[V3.6] a song that differs on both sides is reported as a conflict', () => {
  const changed = migrateProject({ ...source, bpm: source.bpm + 8 }, { now: NOW }).project;
  const row = entry('dupe', NOW);
  const same = mergeDiskLibrary([row], [song('dupe', document)]).conflicts;
  equal(same.length, 0, 'the same document on both sides is not a conflict');

  // Disk mtime is newer, so the merge keeps the disk copy.
  const conflicted = mergeDiskLibrary(
    [row],
    [song('dupe', changed, new Date(NOW + 60_000).toISOString())],
  ).conflicts;
  equal(conflicted.length, 1, 'different documents with the same id are a conflict');
  equal(conflicted[0]?.winner, 'disk', 'the newer disk copy is named as the winner');
  equal(conflicted[0]?.name, row.name, 'the conflict names the song');

  // Browser saved later: the browser copy is the one the merge keeps.
  const browserWins = mergeDiskLibrary([entry('dupe', NOW + 120_000)], [song('dupe', changed)])
    .conflicts;
  equal(browserWins[0]?.winner, 'browser', 'a newer browser row wins the merge');
});

test('[V3.6] a sync pushes only the rows whose document changed', () => {
  const row = entry('same', NOW);
  const unchanged = selectChangedProjects([row], [song('same', document)]);
  equal(unchanged.length, 0, 'an identical file is not written again');

  const changed = migrateProject({ ...source, bpm: source.bpm + 4 }, { now: NOW }).project;
  const changedRows = selectChangedProjects([row], [song('same', changed)]);
  equal(changedRows.length, 1, 'a changed document is pushed');

  const fresh = entry('fresh', NOW);
  equal(selectChangedProjects([fresh], []).length, 1, 'a row with no file is pushed');

  const batches = chunkProjects(Array.from({ length: 450 }, (_, index) => index), 200);
  equal(
    batches.map((batch) => batch.length).join('/'),
    '200/200/50',
    'a long push is split into server-sized batches',
  );
});

test('[V3.6] pinned rows lead every sort and the view survives a reload', () => {
  const old = { ...entry('old', NOW - 5000), pinned: true };
  const newer = entry('newer', NOW + 5000);
  equal(sortProjects([newer, old], 'newest')[0]?.id, 'old', 'a pin leads newest first');
  equal(sortProjects([newer, old], 'oldest')[0]?.id, 'old', 'a pin leads oldest first');
  equal(sortProjects([newer, old], 'name')[0]?.id, 'old', 'a pin leads name A–Z');

  saveProjectView({ query: 'phonk', sort: 'name' });
  const view = loadProjectView();
  equal(view.query, 'phonk', 'the search text is kept');
  equal(view.sort, 'name', 'the sort is kept');
});

test('[V3.6] a disk delete carries the id and reports the file it removed', async () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  (globalThis as unknown as { fetch: unknown }).fetch = (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true, removed: '/songs/renamed.json' }),
    });
  };

  const removed = await deleteDiskProject('/songs/old-name.json', 'tok', 'proj-9');
  equal(removed.ok, true, 'the delete succeeds');
  equal(removed.removedPath, '/songs/renamed.json', 'the bridge reports the file it removed');
  ok(calls[0]?.url.includes('id=proj-9'), 'the project id rides with the path');
  ok(calls[0]?.url.includes(encodeURIComponent('/songs/old-name.json')), 'the path stays encoded');
});

void run();
