/**
 * PulseDeck 2.0 — headless UI mount suite.
 *
 * Mounts the real App in jsdom, not a mock. It walks all six personas and all
 * three meters, visits every workspace, and exercises the vault, notation,
 * ensembles, dynamic mixer faders, export dialog and the Cmd/Ctrl+K palette.
 * The assertion is only that
 * the real UI renders and responds; it never replaces app logic with a stub.
 *
 * Browser audio is deliberately not started: no transport button is pressed.
 * Audio output therefore remains outside this check.
 */

import { installJsdomGlobals } from './jsdomSetup';
import { GENRE_ENSEMBLES, ENSEMBLE_IDS } from '../src/music/genreEnsembles';
import { STARTER_PRESETS } from '../src/music/presets';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { PERSONA_IDS, PERSONA_LABELS, SKINS, createDefaultDna } from '../src/dna/sonicDna';
import type { PersonaId } from '../src/types/studio';
import type { TimeSignature } from '../src/types/universal';

declare const process: {
  exitCode?: number;
  stdout: { write(text: string): void };
};

const errors: string[] = [];
const originalError = console.error;
console.error = (...args: unknown[]) => {
  const message = args
    .map((value) => (value instanceof Error ? value.message : String(value)))
    .join(' ');
  errors.push(message);
};

function fail(message: string): never {
  throw new Error(message);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

async function main(): Promise<void> {
  const { JSDOM: Dom } = await import('jsdom');
  const dom = new Dom('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost:4400/',
    pretendToBeVisual: true,
  });
  const win = dom.window;
  installJsdomGlobals(win);

  const [{ act, createElement }, { createRoot }, appModule] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../src/App'),
  ]);
  const App = appModule.default;

  let checked = 0;

  for (const persona of PERSONA_IDS) {
    for (const meter of ['4/4', '3/4', '6/8'] as TimeSignature[]) {
      const container = document.createElement('div');
      document.body.appendChild(container);
      seed(persona, meter);

      const root = createRoot(container);
      await act(async () => {
        root.render(createElement(App));
        await Promise.resolve();
      });

      const label = `${persona}/${meter}`;
      const shell = document.querySelector('[data-persona]');
      assert(shell, `${label}: app shell did not render`);
      assert(
        shell.getAttribute('data-persona') === persona,
        `${label}: skin is ${shell.getAttribute('data-persona')}, expected ${persona}`,
      );
      expectText(SKINS[persona].name, label);
      expectText('Instrument rack', label);
      expectText('Orchestration', label);
      expectText('Export master', label);
      assert(document.querySelector('section[aria-label="Instrument tracks"]'), `${label}: legacy track mixer missing`);
      assertMeter(meter, label);
      assertTopBarMeter(meter, label);
      assert(
        document.querySelector('section[aria-label="Prompt composer"]'),
        `${label}: prompt composer missing from the studio`,
      );
      assert(
        document.querySelector('section[aria-label="Song audit"]'),
        `${label}: song audit badge missing from the studio`,
      );

      for (const [workspace, selector] of [
        ['Mixer', 'section[aria-label="Mixer"]'],
        ['Sound library', 'section[aria-label="Sound library"]'],
        ['Sonic DNA', 'section[aria-label="Sonic DNA"]'],
        ['Agent bridge', 'section[aria-label="Agent bridge"]'],
        ['Projects', 'section[aria-label="Projects"]'],
        ['Studio', 'section[aria-label="Ensembles, meter and acoustic space"]'],
      ] as const) {
        await openWorkspace(workspace, act);
        assert(document.querySelector(selector), `${label}: ${workspace} did not render`);
      }

      await openWorkspace('Sonic DNA', act);
      for (const other of PERSONA_IDS) {
        expectText(PERSONA_LABELS[other], label);
      }
      expectText('Learned choices', label);

      await act(async () => {
        root.unmount();
      });
      container.remove();
      checked += 1;
    }
  }

  await notationMeterWalk(act, createElement, createRoot, App);
  await featureWalk(act, createElement, createRoot, App);
  await paletteWalk(act, createElement, createRoot, App);

  assert(errors.length === 0, `console.error output during mount:\n${errors.join('\n')}`);
  process.stdout.write(
    `  ✓ UI mounted ${checked} times (${PERSONA_IDS.length} personas × 3 meters)\n`,
  );
  process.stdout.write('  ✓ vault, piano roll, ensembles, dynamic mixer and export rendered\n');
  process.stdout.write('  ✓ five workspaces rendered for every persona/meter\n');
}

function seed(persona: PersonaId, meter: TimeSignature): void {
  localStorage.clear();
  const doc = migrateProject(STARTER_PRESETS[0].project, {
    now: 1_700_000_000_000,
    persona,
  }).project;
  doc.musical.timeSignature = meter;
  doc.metadata.persona = persona;
  localStorage.setItem(
    'pulsedeck.session.v1',
    JSON.stringify({
      savedAt: Date.now(),
      persona,
      project: projectToLegacy(doc),
      universal: doc,
      schemaVersion: 2,
    }),
  );

  const dna = createDefaultDna(1_700_000_000_000);
  dna.scores = Object.fromEntries(
    PERSONA_IDS.map((id) => [id, id === persona ? 90 : 2]),
  ) as typeof dna.scores;
  dna.preferredScale = 'D_phrygian';
  localStorage.setItem('pulsedeck.sonicdna.v1', JSON.stringify(dna));
}

async function openWorkspace(
  label: string,
  act: (callback: () => Promise<void>) => Promise<void>,
): Promise<void> {
  const nav = document.querySelector('nav[aria-label="Workspaces"]');
  assert(nav, 'workspace navigation missing');
  const button = Array.from(nav.querySelectorAll('button')).find(
    (entry) => entry.textContent?.trim() === label,
  );
  assert(button, `workspace tab "${label}" missing`);
  await act(async () => {
    button.dispatchEvent(winMouseEvent('click', { bubbles: true }));
    await Promise.resolve();
  });
}

function winMouseEvent(type: string, init: MouseEventInit): MouseEvent {
  // React dispatches on the event type; a jsdom Event is enough for a click.
  return new Event(type, {
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
  }) as unknown as MouseEvent;
}

async function click(
  element: Element,
  act: (callback: () => Promise<void>) => Promise<void>,
): Promise<void> {
  await act(async () => {
    element.dispatchEvent(winMouseEvent('click', { bubbles: true }));
    await Promise.resolve();
  });
}

function findButton(text: string, root: ParentNode = document): HTMLButtonElement | null {
  return (
    Array.from(root.querySelectorAll('button')).find((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim().includes(text),
    ) ?? null
  );
}

function expectText(text: string, label: string): void {
  assert(document.body.textContent?.includes(text), `${label}: expected text "${text}"`);
}

function assertMeter(meter: TimeSignature, label: string): void {
  const section = document.querySelector('section[aria-label="Ensembles, meter and acoustic space"]');
  assert(section, `${label}: meter controls missing`);
  const pressed = Array.from(section.querySelectorAll('button')).filter(
    (button) => button.getAttribute('aria-pressed') === 'true',
  );
  assert(
    pressed.some((button) => button.textContent?.trim() === meter),
    `${label}: ${meter} is not the pressed meter`,
  );
}

function assertTopBarMeter(meter: TimeSignature, label: string): void {
  const chip = document.querySelector('[aria-label="Time signature"]');
  assert(chip, `${label}: top-bar meter missing`);
  assert(
    chip.textContent?.includes(meter),
    `${label}: top bar reads "${chip.textContent?.trim()}", expected ${meter}`,
  );
  const steps = meter === '4/4' ? 16 : 12;
  const title = chip.getAttribute('title') ?? '';
  assert(
    title.includes(meter) && title.includes(String(steps)),
    `${label}: top-bar tooltip does not describe ${meter} (${steps} steps): "${title}"`,
  );
}

async function featureWalk(
  act: (callback: () => Promise<void>) => Promise<void>,
  createElement: typeof import('react').createElement,
  createRoot: typeof import('react-dom/client').createRoot,
  App: typeof import('../src/App').default,
): Promise<void> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  seed('phonk', '4/4');
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(App));
    await Promise.resolve();
  });

  // v1.3 — vault opens, searches and adds a real catalog instrument.
  const addInstrument = findButton('Add instrument');
  assert(addInstrument, 'feature: Add instrument button missing');
  await click(addInstrument, act);
  const vault = document.querySelector('section[aria-label="Instrument vault"]');
  assert(vault, 'feature: vault did not open');
  expectText('Grand Piano', 'feature/vault');
  const search = vault.querySelector('input[aria-label="Search instruments"]');
  assert(search, 'feature: vault search missing');
  const addGrand = vault.querySelector('button[aria-label="Add Grand Piano"]');
  assert(addGrand, 'feature: Grand Piano add control missing');
  await click(addGrand, act);
  assert(!document.querySelector('section[aria-label="Instrument vault"]'), 'feature: vault did not close');
  expectText('GRAND PIANO', 'feature/rack');
  expectText('Melody', 'feature/melody strip');

  // v3.0 — undo/redo covers dynamic tracks, not only the four-lane projection.
  const undoButton = document.querySelector('button[aria-label="Undo"]');
  assert(undoButton, 'feature: undo control missing');
  await click(undoButton, act);
  assert(
    !document.body.textContent?.includes('GRAND PIANO'),
    'feature: undo did not remove the added dynamic track',
  );
  const redoButton = document.querySelector('button[aria-label="Redo"]');
  assert(redoButton, 'feature: redo control missing');
  await click(redoButton, act);
  expectText('GRAND PIANO', 'feature/redo');

  // v1.4 — notation opens and edits a chord.
  const pianoRollButton = findButton('Piano roll');
  assert(pianoRollButton, 'feature: piano roll button missing');
  await click(pianoRollButton, act);
  const roll = document.querySelector('section[aria-label="Piano roll"]');
  assert(roll, 'feature: piano roll did not open');
  expectText('Scale-locked rows', 'feature/piano roll');
  const chordButton = findButton('Diatonic chord', roll);
  assert(chordButton, 'feature: diatonic chord control missing');
  await click(chordButton, act);
  expectText('1 notes', 'feature/piano roll note count');
  expectText('Quantise 1/16', 'feature/piano roll quantise');
  const closeRoll = roll.querySelector('button[aria-label="Close piano roll"]');
  assert(closeRoll, 'feature: piano roll close missing');
  await click(closeRoll, act);
  assert(!document.querySelector('section[aria-label="Piano roll"]'), 'feature: piano roll did not close');

  // v1.5 — ensemble installs real tracks and changes the meter.
  const orchestra = Array.from(document.querySelectorAll('article')).find((article) =>
    article.textContent?.includes('Romantic Orchestra'),
  );
  assert(orchestra, 'feature: Romantic Orchestra card missing');
  const addEnsemble = findButton('Add', orchestra as HTMLElement);
  assert(addEnsemble, 'feature: ensemble Add missing');
  await click(addEnsemble, act);
  expectText('WALTZ PIANO', 'feature/ensemble');
  assertMeter('3/4', 'feature/ensemble');
  for (const id of ENSEMBLE_IDS) {
    expectText(GENRE_ENSEMBLES[id].name, 'feature/ensemble list');
  }

  // v1.8 — dynamic mixer strip responds to a fader change.
  await openWorkspace('Mixer', act);
  expectText('Dynamic channels', 'feature/mixer');
  const fader = document.querySelector('input[aria-label="WALTZ PIANO volume"]');
  assert(fader instanceof window.HTMLInputElement, 'feature: dynamic fader missing');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(fader, '40');
    fader.dispatchEvent(new window.Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  assert(fader.value === '40', `feature: fader did not respond (value ${fader.value})`);

  // Export panel still opens from the top bar.
  const exportButton = findButton('Export master');
  assert(exportButton, 'feature: export button missing');
  await click(exportButton, act);
  const exportDialog = document.querySelector('[aria-label="Export"]');
  assert(exportDialog, 'feature: export dialog did not open');
  const closeExport = exportDialog.querySelector('button[aria-label="Close export dialog"]');
  assert(closeExport, 'feature: export close missing');
  await click(closeExport, act);
  assert(!document.querySelector('[aria-label="Export"]'), 'feature: export dialog did not close');

  // v1.6 — persona controls switch and release the deck skin.
  await openWorkspace('Sonic DNA', act);
  expectText('Learned choices', 'feature/persona');
  const blueNote = findButton('Blue Note');
  assert(blueNote, 'feature: persona preview control missing');
  await click(blueNote, act);
  assert(
    document.querySelector('[data-persona]')?.getAttribute('data-persona') === 'jazz',
    'feature: persona preview did not switch the deck skin',
  );
  const followDna = findButton('Follow DNA');
  assert(followDna, 'feature: Follow DNA control missing');
  await click(followDna, act);
  assert(
    document.querySelector('[data-persona]')?.getAttribute('data-persona') === 'phonk',
    'feature: persona preview did not release the deck skin',
  );

  await act(async () => {
    root.unmount();
  });
  container.remove();
}

/** v3.9 — Cmd/Ctrl+K and its two alternate close paths on the real App. */
async function paletteWalk(
  act: (callback: () => Promise<void>) => Promise<void>,
  createElement: typeof import('react').createElement,
  createRoot: typeof import('react-dom/client').createRoot,
  App: typeof import('../src/App').default,
): Promise<void> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  seed('phonk', '4/4');
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(App));
    await Promise.resolve();
  });

  const palette = () => document.querySelector('[role="dialog"][aria-label="Quick instrument palette"]');
  const pressShortcut = async (target: EventTarget = window): Promise<void> => {
    await act(async () => {
      target.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'k',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
  };

  assert(!palette(), 'palette: open before the shortcut');
  await pressShortcut();
  assert(palette(), 'palette: Cmd/Ctrl+K did not open it');
  expectText('toggles this palette', 'palette/open');
  const search = palette()!.querySelector('input[aria-label="Search instruments"]');
  assert(search, 'palette: search field missing');

  // The real case: the search box has focus when the shortcut is pressed again.
  await pressShortcut(search);
  assert(!palette(), 'palette: a second Cmd/Ctrl+K did not close it');

  await pressShortcut();
  assert(palette(), 'palette: Cmd/Ctrl+K did not reopen it');
  const searchAgain = palette()!.querySelector('input[aria-label="Search instruments"]');
  assert(searchAgain, 'palette: search field missing after reopen');
  await act(async () => {
    searchAgain.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
  });
  assert(!palette(), 'palette: Escape did not close it');

  await pressShortcut();
  assert(palette(), 'palette: Cmd/Ctrl+K did not reopen it after Escape');
  const close = palette()!.querySelector('button[aria-label="Close instrument palette"]');
  assert(close, 'palette: close button missing');
  await click(close, act);
  assert(!palette(), 'palette: the close button did not close it');

  await act(async () => {
    root.unmount();
  });
  container.remove();
  process.stdout.write('  ✓ Cmd/Ctrl+K opens and closes the palette; Escape and the close button also close it\n');
}

async function notationMeterWalk(
  act: (callback: () => Promise<void>) => Promise<void>,
  createElement: typeof import('react').createElement,
  createRoot: typeof import('react-dom/client').createRoot,
  App: typeof import('../src/App').default,
): Promise<void> {
  for (const [meter, expectedSteps] of [
    ['4/4', 16],
    ['3/4', 12],
    ['6/8', 12],
  ] as const) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    seed('phonk', meter);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(App));
      await Promise.resolve();
    });

    const add = findButton('Add instrument');
    assert(add, `${meter}: add instrument missing`);
    await click(add, act);
    const addGrand = document.querySelector('button[aria-label="Add Grand Piano"]');
    assert(addGrand, `${meter}: vault add missing`);
    await click(addGrand, act);
    const rollButton = findButton('Piano roll');
    assert(rollButton, `${meter}: piano roll button missing`);
    await click(rollButton, act);
    const roll = document.querySelector('section[aria-label="Piano roll"]');
    assert(roll, `${meter}: piano roll missing`);
    const stepCells = Array.from(roll.querySelectorAll('button[aria-label^="D4 step "]'));
    assert(
      stepCells.length === expectedSteps,
      `${meter}: piano roll shows ${stepCells.length} steps, expected ${expectedSteps}`,
    );

    const close = roll.querySelector('button[aria-label="Close piano roll"]');
    assert(close, `${meter}: close missing`);
    await click(close, act);
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
  process.stdout.write('  ✓ piano roll follows 4/4, 3/4 and 6/8 meter lengths\n');
}

main().catch((error: unknown) => {
  console.error = originalError;
  process.stdout.write(`  ✗ UI mount suite failed\n`);
  process.stdout.write(`    ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
