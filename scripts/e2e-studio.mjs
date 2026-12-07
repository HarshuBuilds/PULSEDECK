/**
 * PulseDeck v3.0 — real-browser studio check.
 *
 * Boots the Vite dev server and drives a real Chromium (Playwright) through the
 * studio: mount → add a dynamic instrument → undo → redo, asserting the rack
 * after every step. This is the browser half of the v3.0 exit criteria; the
 * jsdom suite (`tests/ui.test.ts`) covers the same round-trip without a browser.
 *
 * Run by `npm test` (after the unit suites) and directly:
 *   node scripts/e2e-studio.mjs
 * Set PULSEDECK_E2E_URL to drive an already-running origin instead of booting
 * one, e.g. PULSEDECK_E2E_URL=https://<preview-host>/ node scripts/e2e-studio.mjs
 */

import { existsSync } from 'node:fs';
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
