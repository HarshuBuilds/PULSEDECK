/**
 * PulseDeck v3.15 — state, library trash/sync, migration, and channel fixes.
 */

import { STARTER_PRESETS } from '../src/music/presets';
import {
  mergeDiskLibrary,
  pushLibraryToDisk,
  selectChangedProjects,
  syncLibraryWithDisk,
  type DiskSong,
} from '../src/state/librarySync';
import {
  migrateProject,
  noteEventsToSteps,
  stepsToNoteEvents,
} from '../src/state/migrations';
import {
  hydrateLibrary,
  persistProjects,
  purgeTrashInLibrary,
  restoreFromTrashInLibrary,
  subscribeLibrary,
  type SavedProject,
  type TrashEntry,
} from '../src/state/projectLibrary';
import {
  syncUniversalFromLegacy,
  updateTrackChannel,
} from '../src/state/universalProject';
import { PROJECT_SCHEMA_VERSION, TICKS_PER_STEP, type UniversalProject } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

const NOW = 1_700_000_000_000;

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
const doc = migrateProject(source, { now: NOW, persona: 'phonk' }).project;

function makeEntry(id: string, savedAt = NOW, name = `SONG ${id}`): SavedProject {
  return {
    id,
    name,
    savedAt,
    persona: 'phonk',
    project: source,
    universal: doc,
    schemaVersion: PROJECT_SCHEMA_VERSION,
  };
}

/** Minimal synchronous-callback in-memory IndexedDB shim to test real IDB transactions. */
function installMemoryIndexedDb(initialRecord: unknown = null) {
  let stored = initialRecord;
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    close: () => undefined,
    transaction: (_storeName: string, _mode: string) => {
      const tx: Record<string, any> = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: () => {
            const req: Record<string, any> = { result: stored, onsuccess: null, onerror: null };
            queueMicrotask(() => {
              req.onsuccess?.();
              queueMicrotask(() => tx.oncomplete?.());
            });
            return req;
          },
          put: (value: unknown) => {
            stored = JSON.parse(JSON.stringify(value));
            const req: Record<string, any> = { result: undefined, onsuccess: null, onerror: null };
            queueMicrotask(() => {
              req.onsuccess?.();
              tx.oncomplete?.();
            });
            return req;
          },
        }),
      };
      return tx;
    },
  };

  (globalThis as unknown as { indexedDB: unknown }).indexedDB = {
    open: () => {
      const req: Record<string, any> = {
        result: fakeDb,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {
    getStored: () => stored,
    uninstall: () => {
      delete (globalThis as unknown as { indexedDB?: unknown }).indexedDB;
    },
  };
}

test('[V3.15] localStorage fallback persists trash and notifies subscribers', async () => {
  storage.clear();
  const baseNow = Date.now();
  let notifications = 0;
  let lastSource = '';
  const unsub = subscribeLibrary((source) => {
    notifications += 1;
    lastSource = source;
  });

  try {
    const a = makeEntry('local-a', baseNow);
    const b = makeEntry('local-b', baseNow + 10);
    const trashB: TrashEntry = { entry: b, deletedAt: baseNow + 20 };

    persistProjects([a], [trashB]);
    const hydrated = await hydrateLibrary();
    equal(hydrated.projects.length, 1, 'only active project survives');
    equal(hydrated.trash.length, 1, 'trash survives in localStorage-only mode');
    equal(hydrated.trash[0]?.entry.id, 'local-b', 'deleted id stays in trash');
    ok(notifications >= 1, 'localStorage fallback still calls notifyLibrary()');
    equal(lastSource, 'local', 'local writes are reported with the local source');

    // Explicit purge clears trash and prevents resurrection.
    persistProjects([a], []);
    const afterPurge = await hydrateLibrary();
    equal(afterPurge.trash.length, 0, 'purged trash does not resurrect on reload');
  } finally {
    unsub();
  }
});

test('[V3.15] IndexedDB purge and restore prevent resurrection across reloads and stale tabs', async () => {
  storage.clear();
  const baseNow = Date.now();
  const idb = installMemoryIndexedDb(null);
  try {
    const a = makeEntry('idb-a', baseNow);
    const b = makeEntry('idb-b', baseNow + 10);
    const c = makeEntry('idb-c', baseNow + 20);
    const trashB: TrashEntry = { entry: b, deletedAt: baseNow + 30 };
    const trashC: TrashEntry = { entry: c, deletedAt: baseNow + 40 };

    persistProjects([a], [trashB, trashC]);
    let hydrated = await hydrateLibrary();
    equal(hydrated.projects.map((p) => p.id), ['idb-a'], 'deleted entries stay out of projects');
    equal(hydrated.trash.length, 2, 'both deletions are in IndexedDB trash');

    // Restore idb-b via serialized helper and verify stale trash cannot re-hide it.
    await restoreFromTrashInLibrary('idb-b', baseNow + 50);
    hydrated = await hydrateLibrary();
    ok(hydrated.projects.some((p) => p.id === 'idb-b'), 'restored entry returns to active library');
    ok(!hydrated.trash.some((t) => t.entry.id === 'idb-b'), 'restored entry leaves trash');

    // Purge idb-c and verify a stale tab write cannot resurrect it.
    await purgeTrashInLibrary(['idb-c'], baseNow + 60);
    persistProjects([a, makeEntry('idb-b', baseNow + 50), c]); // stale tab still holds c!
    hydrated = await hydrateLibrary();
    equal(hydrated.trash.length, 0, 'purged entry stays out of trash');
    ok(!hydrated.projects.some((p) => p.id === 'idb-c'), 'purged entry cannot resurrect from stale tab');

    // Also test persistProjects(projects, []) purge path directly.
    persistProjects([a], [{ entry: makeEntry('idb-d', baseNow + 70), deletedAt: baseNow + 80 }]);
    await hydrateLibrary();
    persistProjects([a], []);
    const afterEmptyTrash = await hydrateLibrary();
    equal(afterEmptyTrash.trash.length, 0, 'persistProjects(projects, []) purges trash cleanly');
  } finally {
    idb.uninstall();
  }
});

test('[V3.15] syncLibraryWithDisk maps diskPath by id even when earlier batch entries are skipped', async () => {
  const rowA = makeEntry('row-a', NOW, 'Alpha');
  const rowB = makeEntry('row-b', NOW + 10, 'Beta');
  const rowC = makeEntry('row-c', NOW + 20, 'Gamma');

  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: RequestInit) => {
    if (url === '/api/library?full=1') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, songs: [] }),
      };
    }
    if (url === '/api/library' && init?.method === 'POST') {
      // Simulate server skipping row-a and writing row-b & row-c!
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          written: [
            { id: 'row-b', path: '/songs/beta.json' },
            { id: 'row-c', path: '/songs/gamma.json' },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ ok: false }) };
  };

  const pushed = await pushLibraryToDisk([rowA, rowB]);
  equal(pushed.written[0]?.id, 'row-b', 'pushLibraryToDisk preserves id on written entries');

  const synced = await syncLibraryWithDisk([rowA, rowB, rowC]);
  const mappedA = synced.projects.find((p) => p.id === 'row-a');
  const mappedB = synced.projects.find((p) => p.id === 'row-b');
  const mappedC = synced.projects.find((p) => p.id === 'row-c');
  equal(mappedA?.diskPath, undefined, 'skipped row-a does not steal row-b diskPath');
  equal(mappedB?.diskPath, '/songs/beta.json', 'row-b gets its own diskPath');
  equal(mappedC?.diskPath, '/songs/gamma.json', 'row-c gets its own diskPath');
});

test('[V3.15] findDiskConflicts catches path-matched conflicts and documentKey ignores key order', () => {
  const browserRow = { ...makeEntry('row-path', NOW, 'Path Song'), diskPath: '/songs/path-song.json' };
  const changedDoc = migrateProject({ ...source, bpm: source.bpm + 10 }, { now: NOW }).project;
  const driftedSong: DiskSong = {
    path: '/songs/path-song.json',
    id: 'drifted-id-on-disk',
    title: 'Path Song',
    bpm: changedDoc.musical.bpm,
    timeSignature: changedDoc.musical.timeSignature,
    bars: 8,
    tracks: changedDoc.tracks.length,
    savedAt: new Date(NOW + 5000).toISOString(),
    persona: 'phonk',
    seed: 1,
    project: changedDoc,
  };

  const merged = mergeDiskLibrary([browserRow], [driftedSong], NOW + 6000);
  equal(merged.conflicts.length, 1, 'path-matched row with drifted id still reports conflict');
  equal(merged.conflicts[0]?.id, 'row-path', 'conflict reports browser row id');
  equal(merged.conflicts[0]?.winner, 'disk', 'newer disk timestamp wins');

  // Reorder keys on UniversalProject and ensure selectChangedProjects sees zero diff.
  const reordered: UniversalProject = {
    metadata: {
      source: doc.metadata.source,
      migratedFrom: doc.metadata.migratedFrom,
      persona: doc.metadata.persona,
      updatedAt: NOW + 9999,
      createdAt: doc.metadata.createdAt,
    },
    master: {
      filterHz: doc.master.filterHz,
      sidechain: doc.master.sidechain,
      drive: doc.master.drive,
    },
    acoustics: doc.acoustics,
    sections: doc.sections,
    tracks: doc.tracks,
    musical: {
      swing: doc.musical.swing,
      scale: doc.musical.scale,
      key: doc.musical.key,
      timeSignature: doc.musical.timeSignature,
      bpm: doc.musical.bpm,
    },
    title: doc.title,
    id: doc.id,
    schemaVersion: doc.schemaVersion,
  };

  const matchingSong: DiskSong = {
    path: '/songs/path-song.json',
    id: 'row-path',
    title: doc.title,
    bpm: doc.musical.bpm,
    timeSignature: doc.musical.timeSignature,
    bars: 8,
    tracks: doc.tracks.length,
    savedAt: new Date(NOW).toISOString(),
    persona: 'phonk',
    seed: 1,
    project: reordered,
  };
  equal(
    selectChangedProjects([browserRow], [matchingSong]).length,
    0,
    'key-order differences do not trigger spurious disk rewrites',
  );
});

test('[V3.15] sanitizeUniversalProject uses sane defaults/enum guards and syncUniversalFromLegacy uses lane defaults', () => {
  const dirty = {
    schemaVersion: 2,
    title: 'DIRTY DOC',
    musical: { scale: 'D_phrygian', key: 'INVALID_KEY' },
    master: {},
    tracks: [
      {
        id: 'ch-1',
        name: 'Lead',
        category: 'bogus_category',
        role: 'bogus_role',
        order: 'not-a-number',
        volume: 'nan',
        pan: 'nan',
        instrumentSettings: { backend: 'procedural', voice: 'bogus_voice' },
        notes: [{ tick: 0, pitch: [60], velocity: [0.8], durationTicks: TICKS_PER_STEP }],
      },
    ],
  };

  const migrated = migrateProject(dirty, { now: NOW }).project;
  equal(migrated.musical.bpm, 120, 'missing bpm defaults to 120 instead of clamping NaN to 60');
  equal(migrated.master.filterHz, 18000, 'missing filterHz defaults to 18000 instead of 60');
  equal(migrated.musical.key, 'D', 'invalid key falls back to scale tonic');
  equal(migrated.tracks[0]?.category, 'pads', 'invalid category falls back to valid InstrumentCategory');
  equal(migrated.tracks[0]?.role, 'melody', 'invalid role falls back to valid TrackRole');
  equal(migrated.tracks[0]?.instrumentSettings.voice, 'pad', 'invalid voice falls back to valid ChannelVoice');
  equal(migrated.tracks[0]?.order, 0, 'non-finite order falls back to track index');
  equal(migrated.tracks[0]?.volume, 1, 'non-finite volume falls back to 1');
  equal(migrated.tracks[0]?.pan, 0, 'non-finite pan falls back to 0');

  // syncUniversalFromLegacy when base has no legacyTrackId channels
  const emptyBase: UniversalProject = { ...doc, tracks: [] };
  const synced = syncUniversalFromLegacy(emptyBase, source, { now: NOW + 1 });
  const bass = synced.tracks.find((t) => t.legacyTrackId === 'bass808');
  const hook = synced.tracks.find((t) => t.legacyTrackId === 'hook');
  const pad = synced.tracks.find((t) => t.legacyTrackId === 'pad');
  equal(bass?.instrumentId, 'titan_808', 'bass lane uses LEGACY_LANE_DEFINITIONS instead of trap_drums');
  equal(bass?.role, 'bass', 'bass lane uses bass role');
  equal(hook?.instrumentId, 'metallic_hook', 'hook lane uses metallic_hook');
  equal(hook?.role, 'melody', 'hook lane uses melody role');
  equal(pad?.instrumentId, 'atmos_pad', 'pad lane uses atmos_pad');
  equal(pad?.role, 'pads', 'pad lane uses pads role');
});

test('[V3.15] updateTrackChannel bumps updatedAt/wraps ticks and tracker expressions survive steps <-> notes', () => {
  const baseChannel = doc.tracks.find((t) => t.id === 'channel-hook')!;
  const withLateNote = updateTrackChannel(doc, baseChannel.id, {
    notes: [{ id: 'late', tick: 3600, pitch: [64], velocity: [0.8], durationTicks: TICKS_PER_STEP }],
    loopTicks: 3840,
  });
  const shrunk = updateTrackChannel(withLateNote, baseChannel.id, { loopTicks: 1920 });
  const shrunkChannel = shrunk.tracks.find((t) => t.id === baseChannel.id)!;
  ok(
    shrunk.metadata.updatedAt >= withLateNote.metadata.updatedAt,
    'updateTrackChannel bumps metadata.updatedAt',
  );
  ok(
    shrunkChannel.notes.every((n) => n.tick >= 0 && n.tick < 1920),
    'shrunk loopTicks wraps out-of-range note ticks without notes override',
  );

  // Tracker expression round-trip through stepsToNoteEvents -> noteEventsToSteps
  const steps = source.tracks.hook.map((step, index) =>
    index === 2
      ? {
          ...step,
          active: true,
          degree: 5,
          velocity: 0.85,
          microOffset: 0.25,
          probability: 0.6,
          ratchet: 3 as const,
          ratchetSlope: 'down' as const,
          strumMs: 15,
        }
      : index === 0
        ? {
            ...step,
            active: true,
            degree: 0,
            velocity: 0.9,
            microOffset: -0.25,
          }
        : { ...step, active: false, velocity: 0 },
  );
  const noteEvents = stepsToNoteEvents('hook', steps, source.scale, 16);
  const backSteps = noteEventsToSteps(noteEvents, source.scale, 'melody', 16);
  equal(backSteps[2]?.microOffset, 0.25, 'positive microOffset survives steps <-> notes');
  equal(backSteps[2]?.probability, 0.6, 'probability survives steps <-> notes');
  equal(backSteps[2]?.ratchet, 3, 'ratchet survives steps <-> notes');
  equal(backSteps[2]?.ratchetSlope, 'down', 'ratchetSlope survives steps <-> notes');
  equal(backSteps[2]?.strumMs, 15, 'strumMs survives steps <-> notes');
  equal(backSteps[0]?.microOffset, -0.25, 'negative wrap-around microOffset at step 0 survives');
});

void run();
