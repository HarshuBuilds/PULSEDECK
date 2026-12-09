/**
 * PulseDeck v3.0 — real-browser studio check.
 *
 * Boots the Vite dev server and drives a real Chromium (Playwright) through the
 * studio: mount → add a dynamic instrument → undo → redo, asserting the rack
 * after every step. This is the browser half of the v3.0 exit criteria; the
 * jsdom suite (`tests/ui.test.ts`) covers the same round-trip without a browser.
 *
 * v3.2 adds the controls that only exist in a real pointer: a marquee drag in
 * the piano roll (which must select, not draw), the export dialog's 24-bit /
 * −14 LUFS / stems options, and a dynamic channel's mixer strip.
 *
 * v3.3 adds the play-along difficulty tiers, the saved best line and the stage
 * video recorder — the recorder is driven for real, and the file that lands is
 * checked for the EBML header a WebM must carry.
 *
 * Run by `npm test` (after the unit suites) and directly:
 *   node scripts/e2e-studio.mjs
 * Set PULSEDECK_E2E_URL to drive an already-running origin instead of booting
 * one, e.g. PULSEDECK_E2E_URL=https://<preview-host>/ node scripts/e2e-studio.mjs
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Rootless cloud VMs ship without X11/font/glib packages. When a sysroot was
// extracted next to the workspace, point the loader at it before Chromium runs.
const sysroot = join(homedir(), 'browser-libs');
if (existsSync(sysroot)) {
  process.env.LD_LIBRARY_PATH = [
    join(sysroot, 'usr', 'lib', 'x86_64-linux-gnu'),
    join(sysroot, 'lib', 'x86_64-linux-gnu'),
    process.env.LD_LIBRARY_PATH ?? '',
  ].join(':');
  const fonts = join(sysroot, 'usr', 'share', 'fonts');
  if (existsSync(fonts)) process.env.XDG_DATA_DIRS = `${join(sysroot, 'usr', 'share')}:${process.env.XDG_DATA_DIRS ?? ''}`;
}

let failures = 0;
function check(condition, label, detail = '') {
  if (condition) {
    console.log(`  ✓ ${label}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

let server = null;
let url = process.env.PULSEDECK_E2E_URL;
if (!url) {
  server = await createServer({
    root,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 5199, strictPort: false },
  });
  await server.listen();
  url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error('vite did not report a local URL');
  console.log(`e2e-studio · ${url}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(message.text());
});

try {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  check(Boolean(response?.ok()), 'the studio document is served', String(response?.status()));

  const addInstrument = page.locator('section[aria-label="Instrument rack"] button', {
    hasText: 'Add instrument',
  });
  await addInstrument.waitFor({ state: 'visible', timeout: 45_000 });
  check(true, 'the studio mounts in a real browser');

  const rackHasGrandPiano = () =>
    /grand piano/i.test(
      document.querySelector('section[aria-label="Instrument rack"]')?.textContent ?? '',
    );

  await addInstrument.click();
  await page.waitForSelector('section[aria-label="Instrument vault"]', { timeout: 15_000 });
  await page.fill('input[aria-label="Search instruments"]', 'grand');
  await page.click('button[aria-label="Add Grand Piano"]', { timeout: 15_000 });
  await page.waitForFunction(() => !document.querySelector('section[aria-label="Instrument vault"]'));
  await page.waitForFunction(`(${rackHasGrandPiano.toString()})()`);
  check(true, 'adding a dynamic track shows it in the rack');

  await page.click('button[aria-label="Undo"]');
  await page.waitForFunction(`!(${rackHasGrandPiano.toString()})()`);
  check(true, 'undo removes the added dynamic track');

  await page.click('button[aria-label="Redo"]');
  await page.waitForFunction(`(${rackHasGrandPiano.toString()})()`);
  check(true, 'redo restores the added dynamic track');

  // --- v3.2 controls -------------------------------------------------
  const rollText = async () =>
    (await page.locator('section[aria-label="Piano roll"]').textContent()) ?? '';
  const cell = (step, pitch) => `button[data-step="${step}"][data-pitch="${pitch}"]`;

  await page
    .locator('section[aria-label="Instrument rack"] button', { hasText: 'Notes' })
    .first()
    .click();
  await page.waitForSelector('section[aria-label="Piano roll"]', { timeout: 10_000 });
  check(
    (await page.locator('select[aria-label="Note grid"]').count()) === 1 &&
      (await page.locator('section[aria-label="Piano roll"] button', { hasText: 'Record' }).count()) >
        0,
    'the piano roll offers grids and step recording',
  );

  await page.locator(cell(0, 60)).click();
  await page.waitForFunction(
    () => /1 notes/.test(document.querySelector('section[aria-label="Piano roll"]')?.textContent ?? ''),
    undefined,
    { timeout: 10_000 },
  );
  check(true, 'a click still draws a note');

  // Ends on an empty cell on purpose: the old bug drew a note at the release
  // cell, so a note count that stays at 1 is what proves the drag selected.
  const dragFrom = page.locator(cell(0, 72));
  const dragTo = page.locator(cell(2, 60));
  await dragFrom.scrollIntoViewIfNeeded();
  await dragTo.scrollIntoViewIfNeeded();
  const start = await dragFrom.boundingBox();
  const end = await dragTo.boundingBox();
  const centre = (box) => [box.x + box.width / 2, box.y + box.height / 2];
  const [startX, startY] = centre(start);
  const [endX, endY] = centre(end);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 6, startY + 6, { steps: 2 });
  await page.mouse.move(endX, endY, { steps: 12 });
  const liveCount = await rollText();
  check(
    /1 notes in box/.test(liveCount.replace(/\s+/g, ' ')),
    'the marquee shows a live note count while dragging',
    liveCount.replace(/\s+/g, ' ').slice(0, 120),
  );
  await page.mouse.up();
  await page.waitForTimeout(120);
  const dragged = await rollText();
  check(
    /^\D*1 note/.test(dragged.replace(/\s+/g, ' ')) && /Delete 1/.test(dragged),
    'a marquee drag selects the rectangle without drawing a note',
    dragged.replace(/\s+/g, ' ').slice(0, 140),
  );
  await page.click('button[aria-label="Close piano roll"]');

  await page.click('[data-agent-target="export"]');
  await page.waitForSelector('[aria-label="Export"]', { timeout: 10_000 });
  const exportControl = (text) => page.locator('[aria-label="Export"] button', { hasText: text });
  const loudnessTarget = page.locator('[aria-label="Loudness target"] button', { hasText: '−14 LUFS' });
  await exportControl('24-bit').click();
  await loudnessTarget.click();
  check(
    (await exportControl('24-bit').getAttribute('aria-pressed')) === 'true' &&
      (await loudnessTarget.getAttribute('aria-pressed')) === 'true' &&
      (await page.locator('[aria-label="Loudness target"]').count()) === 1 &&
      (await exportControl('Stems only').count()) > 0 &&
      (await page.locator('[aria-label="Include stems in this export"]').count()) === 1,
    'the export dialog offers 24-bit, a −14 LUFS target and stems',
  );
  await page.click('button[aria-label="Close export dialog"]');

  await page.click('button[title^="Four lanes"]');
  await page.waitForSelector('section[aria-label="Mixer"]', { timeout: 10_000 });
  const mixerText = (await page.locator('section[aria-label="Mixer"]').textContent()) ?? '';
  check(
    (await page.locator('input[aria-label$="high-pass"]').count()) === 1 &&
      (await page.locator('input[aria-label$="EQ"]').count()) === 3 &&
      /SMPLR|LOCAL|DSP/.test(mixerText),
    'the mixer shows the dynamic strip controls and a sample backend',
  );

  // --- v3.3 controls -------------------------------------------------
  await page.click('button[title^="Stage, arrangement"]');
  await page.waitForSelector('[data-agent-target="stage"]', { timeout: 10_000 });
  await page.locator('button[title^="Play Along"]').click();
  await page.waitForSelector('[aria-label="Play-along rhythm game"]', { timeout: 10_000 });
  const difficulty = page.locator('[role="group"][aria-label="Play-along difficulty"]');
  await difficulty.locator('button', { hasText: 'Master' }).click();
  const gameText = (await page.locator('[aria-label="Play-along rhythm game"]').textContent()) ?? '';
  check(
    (await difficulty.locator('button', { hasText: 'Master' }).getAttribute('aria-pressed')) ===
      'true' && /BEST/.test(gameText),
    'the play-along offers difficulty tiers and a saved best line',
  );
  await page.click('button[aria-label="Close play-along game"]');

  const recordButton = page.locator('button[aria-label="Record stage video"]');
  check(
    (await recordButton.count()) === 1 && (await recordButton.isEnabled()),
    'the stage offers a video recorder',
  );
  const downloadPromise = page.waitForEvent('download', { timeout: 45_000 });
  await recordButton.click();
  await page.waitForTimeout(1500);
  await recordButton.click();
  const download = await downloadPromise;
  const recorded = await download.path();
  const header = recorded ? readFileSync(recorded).subarray(0, 4) : Buffer.alloc(0);
  check(
    download.suggestedFilename().endsWith('.webm') &&
      header.equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
    'the recorder writes a WebM file with a real EBML header',
    `${download.suggestedFilename()} · ${header.toString('hex')}`,
  );

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  if (server) await server.close();
}

if (failures > 0) {
  console.error(`\n${failures} browser check${failures === 1 ? '' : 's'} failed`);
  process.exit(1);
}
console.log('\nbrowser checks passed');
