/**
 * PulseDeck v3.5 — delete undo brings the song file back.
 *
 * The Projects panel can delete a row and its `.pulsedeck/songs` file in one
 * click, so the delete must be reversible. This suite drives the real hook
 * (`useStudioDeck`) in jsdom and keeps a real songs directory on disk behind a
 * small HTTP stub, then proves the whole path:
 *
 *   save → sync → the file exists → delete → the file is gone →
 *   undo → the file is back, with the same id, title and document.
 *
 * If the undo stops writing the file, `existsSync` fails, so the check catches
 * the regression the panel promises to prevent.
 *
 * The stub answers only `/api/library`; the library client, the row bookkeeping
 * and the undo are the real code the app runs.
 */

import { installJsdomGlobals } from './jsdomSetup';
import { equal, ok, run, test } from './harness';
import type * as StudioDeckModule from '../src/hooks/useStudioDeck';

type Deck = ReturnType<typeof StudioDeckModule.useStudioDeck>;

/* The suite compiles to CommonJS with no @types/node, so node built-ins are
 * loaded through `require`, the same way `ui.test.ts` declares `process`. */
declare const require: (id: string) => Record<string, any>;
declare const process: { exitCode?: number; stdout: { write(text: string): void } };

function slug(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

/** A real songs directory behind a stub that speaks the `/api/library` routes. */
function installDiskRoute() {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');

  const home: string = fs.mkdtempSync(path.join(os.tmpdir(), 'pulsedeck-undo-'));
  const songs: string = path.join(home, 'songs');
  fs.mkdirSync(songs, { recursive: true });
  const calls: Array<{ method: string; url: string }> = [];

  const readSongs = () =>
    (fs.readdirSync(songs) as string[])
      .filter((file) => file.endsWith('.json'))
      .map((file) => {
        const filePath = path.join(songs, file);
        const envelope = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return {
          path: filePath,
          id: envelope.id,
          title: envelope.title,
          bpm: envelope.project?.musical?.bpm ?? 120,
          timeSignature: envelope.project?.musical?.timeSignature ?? '4/4',
          bars: 8,
          tracks: 1,
          savedAt: envelope.savedAt ?? null,
          persona: envelope.persona ?? 'phonk',
          seed: null,
          project: envelope.project,
        };
      });

  (globalThis as unknown as { fetch: unknown }).fetch = async (
    input: unknown,
    init: { method?: string; body?: string } = {},
  ) => {
    const url = new URL(String(input), 'http://pulsedeck.test');
    const method = String(init.method ?? 'GET').toUpperCase();
    calls.push({ method, url: `${url.pathname}${url.search}` });
    const reply = (status: number, body: unknown) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    });

    if (url.pathname === '/api/library' && method === 'GET') {
      return reply(200, { ok: true, songs: readSongs() });
    }

    if (url.pathname === '/api/library' && method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}')) as {
        projects?: Array<Record<string, any>>;
      };
      const written: Array<{ path: string }> = [];
      for (const entry of body.projects ?? []) {
        const document = entry.universal ?? entry.project;
        const target: string = entry.diskPath ?? path.join(songs, `${slug(String(entry.name))}.json`);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(
          target,
          `${JSON.stringify(
            {
              kind: 'pulsedeck/song',
              version: 2,
              savedAt: new Date().toISOString(),
              id: entry.id,
              title: document?.title ?? entry.name,
              persona: entry.persona ?? 'phonk',
              project: document,
            },
            null,
            2,
          )}\n`,
          'utf8',
        );
        written.push({ path: target });
      }
      return reply(200, { ok: true, written });
    }

    if (url.pathname === '/api/library' && method === 'DELETE') {
      const target = String(url.searchParams.get('path') ?? '');
      if (target && fs.existsSync(target)) fs.unlinkSync(target);
      return reply(200, { ok: true, removed: target });
    }

    return reply(404, { ok: false, error: 'not found' });
  };

  return { fs, home, songs, calls };
}

test('[V3.5] delete undo writes the deleted song file back to disk', async () => {
  const disk = installDiskRoute();

  const { JSDOM: Dom } = await import('jsdom');
  const dom = new Dom('<!doctype html><html><body></body></html>', {
    url: 'http://localhost:4400/',
    pretendToBeVisual: true,
  });
  installJsdomGlobals(dom.window);

  const [{ act, createElement }, { createRoot }, { useStudioDeck }] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../src/hooks/useStudioDeck'),
  ]);

  let deck!: Deck;
  const Probe = (): null => {
    deck = useStudioDeck();
    return null;
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(createElement(Probe));
      await Promise.resolve();
    });

    // Save a project, then sync twice: the first write creates the file and
    // the second folds it back, which teaches the row its disk path.
    await act(async () => {
      deck.saveProject('UNDO SONG');
    });
    await act(async () => {
      await deck.syncLibrary();
    });
    await act(async () => {
      await deck.syncLibrary();
    });

    const saved = deck.projects.find((entry) => entry.name === 'UNDO SONG');
    ok(saved, 'the saved project is in the library');
    ok(saved?.diskPath, 'the sync stores the disk path on the row');
    const id = String(saved?.id);
    const file = String(saved?.diskPath);
    ok(disk.fs.existsSync(file), 'the synced song file exists in .pulsedeck/songs');

    const deletedDocument = saved?.universal;
    ok(deletedDocument, 'the row carries its canonical document');

    // Delete: the row and its file must both go.
    await act(async () => {
      await deck.deleteProject(id);
    });
    equal(disk.fs.existsSync(file), false, 'the delete removes the song file');
    equal(
      deck.projects.some((entry) => entry.id === id),
      false,
      'the delete removes the row from the library',
    );
    equal(deck.deletedProject?.id, id, 'the deleted row is kept for the undo');
    ok(
      disk.calls.some((call) => call.method === 'DELETE' && call.url.includes(encodeURIComponent(file))),
      'the delete asked the disk route for that exact path',
    );

    // Undo: the file must come back with the same content.
    await act(async () => {
      await deck.restoreDeletedProject();
    });
    ok(disk.fs.existsSync(file), 'undo writes the song file back to disk');

    const restored = JSON.parse(disk.fs.readFileSync(file, 'utf8'));
    equal(restored.id, id, 'the restored file keeps the library id');
    equal(restored.title, 'UNDO SONG', 'the restored file keeps the project title');
    equal(
      restored.project,
      deletedDocument,
      'the restored file holds the same document that was deleted',
    );
    ok(
      deck.projects.some((entry) => entry.id === id),
      'undo puts the row back in the library',
    );
    equal(deck.deletedProject, null, 'the undo is consumed, so it cannot run twice');
  } finally {
    await act(async () => {
      root.unmount();
    });
    disk.fs.rmSync(disk.home, { recursive: true, force: true });
  }
});

void run();
