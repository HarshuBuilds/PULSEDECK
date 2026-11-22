/**
 * v2.0 — share links through the real App.
 *
 * The pure share suite proves encoding/decoding. This suite mounts the actual
 * App in jsdom and proves the user-visible paths:
 *
 *   1. a full schema-2 link boots a dynamic, 3/4, jazz/hall song intact;
 *   2. an oversized song, loaded from a session, shares through the real Share
 *      button and produces a warned, within-budget, loadable four-lane link;
 *   3. a legacy v1 four-lane link still boots the deck unchanged.
 *
 * Every check is tagged `[V2.0]`, so the verifier's 2.0 line is fed by these
 * results rather than a lump total.
 */

import { installJsdomGlobals } from './jsdomSetup';
import { STARTER_PRESETS } from '../src/music/presets';
import { GENRE_ENSEMBLES, applyEnsemble } from '../src/music/genreEnsembles';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import {
  addTrackChannel,
  dynamicChannels,
  updateTrackChannel,
} from '../src/state/universalProject';
import {
  MAX_SHARE_URL_LENGTH,
  SHARE_HASH_PREFIX,
  buildShareUrlForProject,
  decodeSharedSong,
  encodeSharedSong,
  encodeUniversalSharedSong,
  readShareFromLocation,
} from '../src/share/shareLink';
import {
  ACOUSTIC_SPACES,
  TICKS_PER_QUARTER,
  chordEvent,
  type UniversalProject,
} from '../src/types/universal';
import { deepEqual, equal, ok, run, test } from './harness';

declare const process: { exitCode?: number; stdout: { write(text: string): void } };

const NOW = 1_700_000_000_000;
const BASE = 'http://localhost:4400/';
const errors: string[] = [];
const originalError = console.error;
console.error = (...args: unknown[]) => {
  errors.push(args.map((value) => (value instanceof Error ? value.message : String(value))).join(' '));
};

type Runtime = Awaited<ReturnType<typeof loadRuntime>>;

async function loadRuntime() {
  const { JSDOM: Dom } = await import('jsdom');
  const dom = new Dom('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: BASE,
    pretendToBeVisual: true,
  });
  installJsdomGlobals(dom.window);

  const [react, reactDom, appModule] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../src/App'),
  ]);

  return { dom, win: dom.window, react, reactDom, App: appModule.default };
}

const runtimePromise = loadRuntime();

interface Mounted {
  root: { unmount(): void };
  container: HTMLElement;
}

async function mount(rt: Runtime, options: { hash?: string; session?: unknown } = {}): Promise<Mounted> {
  const { win } = rt;
  win.history.replaceState(null, '', BASE);
  win.localStorage.clear();
  if (options.hash) win.history.replaceState(null, '', `${BASE}${options.hash}`);
  if (options.session) {
    win.localStorage.setItem('pulsedeck.session.v1', JSON.stringify(options.session));
  }

  const container = win.document.createElement('div');
  win.document.body.appendChild(container);
  const root = rt.reactDom.createRoot(container);
  await rt.react.act(async () => {
    root.render(rt.react.createElement(rt.App));
    await Promise.resolve();
  });
  return { root, container };
}

async function unmount(rt: Runtime, mounted: Mounted): Promise<void> {
  await rt.react.act(async () => {
    mounted.root.unmount();
  });
  mounted.container.remove();
  rt.win.history.replaceState(null, '', BASE);
}

function expectAppText(text: string, label: string): void {
  ok(
    (globalThis as unknown as { document: Document }).document.body.textContent?.includes(text),
    `${label}: expected App text "${text}"`,
  );
}

function activePersona(): string | null {
  return (
    (globalThis as unknown as { document: Document }).document
      .querySelector('[data-persona]')
      ?.getAttribute('data-persona') ?? null
  );
}

/** The dynamic 3/4 jazz/hall song used by both the pure and App-level proofs. */
function sharedSongFixture(): UniversalProject {
  let song = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW, persona: 'phonk' }).project;
  song = applyEnsemble(song, 'jazz_quartet', 'add').project;
  song = { ...song, musical: { ...song.musical, timeSignature: '3/4' } };
  song = {
    ...song,
    acoustics: ACOUSTIC_SPACES.hall,
    metadata: { ...song.metadata, persona: 'jazz' },
  };
  song = addTrackChannel(song, {
    role: 'strings',
    instrumentId: 'cello',
    name: 'SHARE CELLO',
    notes: [chordEvent(0, [60, 64, 67, 71], TICKS_PER_QUARTER * 2)],
  });
  song = updateTrackChannel(song, dynamicChannels(song)[0]!.id, { volume: 0.66, pan: -0.4 });
  return song;
}

test('[V2.0] a full share link boots a dynamic 3/4 jazz song in the real App', async () => {
  const rt = await runtimePromise;
  const song = sharedSongFixture();
  const share = buildShareUrlForProject(song, BASE);
  ok(share.url.length <= MAX_SHARE_URL_LENGTH, 'normal link is within budget');
  process.stdout.write(
    `    MEASURE normal: document URL ${share.url.length} chars (payload ${share.payloadChars}; budget ${MAX_SHARE_URL_LENGTH})\n`,
  );

  const mounted = await mount(rt, { hash: share.url.slice(share.url.indexOf('#')) });
  try {
    equal(activePersona(), 'jazz', 'non-phonk persona boots from the link');
    expectAppText('SHARE CELLO', 'dynamic tracks');
    expectAppText(GENRE_ENSEMBLES.jazz_quartet.name, 'ensemble');

    const ensembles = (globalThis as unknown as { document: Document }).document.querySelector(
      'section[aria-label="Ensembles, meter and acoustic space"]',
    );
    ok(ensembles, 'meter controls rendered');
    const pressed = Array.from(ensembles!.querySelectorAll('button')).filter(
      (button) => button.getAttribute('aria-pressed') === 'true',
    );
    ok(pressed.some((button) => button.textContent?.trim() === '3/4'), 'non-4/4 meter is active');

    const decoded = readShareFromLocation(
      (globalThis as unknown as { window: Window }).window.location.hash,
    );
    ok(decoded, 'booted link decodes');
    equal(decoded!.lossless, true, 'App boot used a lossless link');
    equal(deepEqual(decoded!.universal, song), true, 'App boot document is byte-identical');
  } finally {
    await unmount(rt, mounted);
  }
});

test('[V2.0] an oversized song shares a warned, within-budget, loadable fallback from the App', async () => {
  const rt = await runtimePromise;

  let huge = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW, persona: 'jazz' }).project;
  for (let index = 0; index < 20; index += 1) {
    huge = addTrackChannel(huge, {
      role: 'keys',
      name: `SHARE WALL ${index + 1}`,
      notes: Array.from({ length: 60 }, (_, note) =>
        chordEvent(note * 240, [60, 64, 67], 240),
      ),
    });
  }

  const fullUrl = `${BASE}${SHARE_HASH_PREFIX}${encodeUniversalSharedSong(huge)}`;
  ok(fullUrl.length > MAX_SHARE_URL_LENGTH, 'fixture really exceeds the budget');
  process.stdout.write(
    `    MEASURE oversized: full document URL ${fullUrl.length} chars (budget ${MAX_SHARE_URL_LENGTH})\n`,
  );

  const mounted = await mount(rt, {
    session: {
      savedAt: Date.now(),
      persona: 'jazz',
      project: projectToLegacy(huge),
      universal: huge,
      schemaVersion: 2,
    },
  });
  let fallbackHash = '';

  try {
    const doc = (globalThis as unknown as { document: Document }).document;
    const shareButton = doc.querySelector('button[data-agent-target="share"]');
    ok(shareButton, 'Share button rendered');
    Object.defineProperty(rt.win.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => undefined },
    });
    await rt.react.act(async () => {
      shareButton!.dispatchEvent(new rt.win.Event('click', { bubbles: true }));
      await new Promise((resolve) => rt.win.setTimeout(resolve, 0));
    });

    ok(doc.body.textContent?.includes('link budget'), 'the fallback warning is surfaced in the UI');
    ok(doc.body.textContent?.includes('four core lanes'), 'the warning states what is dropped');
    equal(
      shareButton!.textContent?.replace(/\s+/g, ' ').trim(),
      '4 lanes',
      'the share button reports the four-lane copy',
    );

    const fallbackUrl = rt.win.location.href;
    ok(fallbackUrl.includes(SHARE_HASH_PREFIX), 'App wrote a share payload to the URL');
    const fallbackLength = fallbackUrl.length;
    process.stdout.write(
      `    MEASURE oversized fallback: URL ${fallbackLength} chars (payload ${fallbackUrl.length - BASE.length - SHARE_HASH_PREFIX.length})\n`,
    );
    ok(fallbackLength <= MAX_SHARE_URL_LENGTH, 'fallback URL stays inside the budget');
    fallbackHash = fallbackUrl.slice(fallbackUrl.indexOf('#'));

    const fallback = decodeSharedSong(fallbackHash.slice(SHARE_HASH_PREFIX.length));
    ok(fallback, 'fallback link decodes');
    equal(fallback!.lossless, false, 'fallback is honestly reported as four-lane');
    equal(deepEqual(fallback!.project.tracks, projectToLegacy(huge).tracks), true, 'all four lane patterns intact');
    equal(fallback!.project.sections.length, huge.sections.length, 'arrangement blocks intact');
    const hits = Object.values(fallback!.project.tracks).reduce(
      (total, lane) => total + lane.filter((event) => event.active).length,
      0,
    );
    ok(hits > 0, `fallback loads a usable song (${hits} hits)`);
  } finally {
    await unmount(rt, mounted);
  }

  // The emitted fallback must also load from a cold boot, not only decode.
  const coldBoot = await mount(rt, { hash: fallbackHash });
  try {
    equal(activePersona(), 'jazz', 'fallback link boots the song persona');
    expectAppText(huge.title, 'fallback copy boots the song');
    expectAppText('KICK & PERC', 'fallback copy renders the four-lane deck');
  } finally {
    await unmount(rt, coldBoot);
  }
});

test('[V2.0] a legacy v1 four-lane link still boots the deck unchanged', async () => {
  const rt = await runtimePromise;
  const preset = STARTER_PRESETS.find((entry) => entry.persona === 'synthwave') ?? STARTER_PRESETS[0]!;
  const payload = encodeSharedSong(preset.project, preset.persona);

  const mounted = await mount(rt, { hash: SHARE_HASH_PREFIX + payload });
  try {
    expectAppText(preset.project.title, 'legacy title');
    equal(activePersona(), preset.persona, 'legacy persona boots');
    expectAppText('KICK & PERC', 'legacy deck');
  } finally {
    await unmount(rt, mounted);
  }
});

test('[V2.0] the share App mounts emit no console errors', () => {
  equal(errors.length, 0, `console.error during App mounts:\n${errors.join('\n')}`);
});

void run().then(() => {
  console.error = originalError;
});
