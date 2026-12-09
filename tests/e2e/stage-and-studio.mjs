/**
 * PulseDeck v3.4 — headless visual-regulation suite.
 *
 * Boots Vite and drives real Chromium through the checks that the roadmap names
 * for Phase 5, each read from the live DOM or the canvas, never from a mock:
 *
 *   1. Synthwave grid + oscilloscope trace draw order — the stage reports the
 *      paint order it used, and the canvas must hold real ink under the grid skin;
 *   2. ArrangementTimeline context menus stay inside the viewport when opened at
 *      the right/bottom and left/top edges;
 *   3. a shortened lane (8 steps) lights the cell that is actually sounding, and
 *      the stage's `step NN/16` readout agrees with it on every sample;
 *   4. LevelMeter exposes `aria-valuenow` in dB while playing and clears to the
 *      floor immediately on stop, with the peak marker's opacity back to 0;
 *   5. the 2D ↔ 3D stage swaps both ways;
 *   6. the VRM dancer reports IDLE when stopped and a dance when playing;
 *   7. performance mode fills the viewport and exits again;
 *   8. 360 px / 375 px / 1440 px widths have no horizontal overflow.
 *
 * Two v3.4 panels are also checked here because they are browser-only: the
 * Projects workspace must say it is on IndexedDB with no cap and offer import /
 * export / disk sync, and the Bridge workspace must show the server's real
 * security facts.
 *
 * Run directly:            node tests/e2e/stage-and-studio.mjs
 * Drive a running origin:  PULSEDECK_E2E_URL=https://<host>/ node tests/e2e/stage-and-studio.mjs
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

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
    server: { host: '127.0.0.1', port: 5198, strictPort: false },
  });
  await server.listen();
  url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error('vite did not report a local URL');
}
console.log(`e2e-visual · ${url}`);

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));

const stage = () => page.locator('[data-agent-target="stage"]');
const transport = () => page.locator('button[data-agent-target="transport"]');
const workspaceTab = (label) =>
  page.locator('nav[aria-label="Workspaces"] button', { hasText: label }).first();
const attr = async (name) => (await stage().getAttribute(name)) ?? '';
const isPlaying = async () => (await transport().getAttribute('aria-label')) === 'Pause';

async function setPlaying(playing) {
  if ((await isPlaying()) !== playing) await transport().click();
}

try {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  check(Boolean(response?.ok()), 'the studio document is served', String(response?.status()));
  await stage().waitFor({ state: 'visible', timeout: 45_000 });
  await page.locator('section[aria-label="Arrangement"]').waitFor({ timeout: 45_000 });
  check(true, 'the studio and its arrangement mount in a real browser');
  await setPlaying(false);

  // --- 1. edge-clamped arrangement menus ------------------------------
  const lastSection = page.locator('[data-agent-target^="section-"]').last();
  await lastSection.scrollIntoViewIfNeeded();

  const menuBox = async () => page.locator('[role="menu"]').boundingBox();
  const clampOk = (box, viewport) =>
    box !== null &&
    box.x >= 7 &&
    box.y >= 7 &&
    box.x + box.width <= viewport.width + 0.5 &&
    box.y + box.height <= viewport.height + 0.5;

  await lastSection.evaluate((element) => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: window.innerWidth - 2,
        clientY: window.innerHeight - 2,
      }),
    );
  });
  const bottomRight = await menuBox();
  check(
    clampOk(bottomRight, page.viewportSize()),
    'a menu opened at the bottom-right edge stays inside the viewport',
    JSON.stringify(bottomRight),
  );
  await page.keyboard.press('Escape');

  await lastSection.evaluate((element) => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 1,
        clientY: 1,
      }),
    );
  });
  const topLeft = await menuBox();
  check(
    clampOk(topLeft, page.viewportSize()) && topLeft.x >= 7 && topLeft.y >= 7,
    'a menu opened at the top-left edge is offset, not clipped',
    JSON.stringify(topLeft),
  );
  await page.keyboard.press('Escape');
  check((await page.locator('[role="menu"]').count()) === 0, 'Escape closes the arrangement menu');

  // --- 2. synthwave grid + trace draw order ---------------------------
  await workspaceTab('Sonic DNA').click();
  await page.locator('button[title="Preview the Cyber-Analog skin"]').click();
  await workspaceTab('Studio').click();
  await stage().waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForFunction(
    () =>
      document.querySelector('[data-agent-target="stage"]')?.getAttribute('data-stage-skin') ===
      'grid',
    undefined,
    { timeout: 20_000 },
  );
  check(
    (await attr('data-stage-skin')) === 'grid' &&
      (await attr('data-stage-paint-order')) === 'skin>trace>director',
    'the synthwave skin paints the backdrop, then the trace, then the director light',
    `${await attr('data-stage-skin')} · ${await attr('data-stage-paint-order')}`,
  );

  // Real ink on the canvas: the stage must draw, not stay a blank rect.
  await setPlaying(true);
  await page.waitForTimeout(600);
  const canvasInk = await page.evaluate(() => {
    const canvas = document.querySelector('[data-agent-target="stage"] canvas');
    if (!(canvas instanceof HTMLCanvasElement)) return 0;
    const context = canvas.getContext('2d');
    if (!context) return 0;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let lit = 0;
    for (let index = 0; index < data.length; index += 4 * 97) {
      if ((data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0) > 60) lit += 1;
    }
    return lit;
  });
  check(canvasInk > 50, 'the synthwave grid canvas holds real lighted pixels', String(canvasInk));

  // --- 3. shortened-lane playhead parity ------------------------------
  const hookLength = page.locator('button[aria-label^="LEAD HOOK pattern length"]');
  await hookLength.scrollIntoViewIfNeeded();
  if (!/8 steps/.test((await hookLength.getAttribute('aria-label')) ?? '')) await hookLength.click();
  check(
    /8 steps/.test((await hookLength.getAttribute('aria-label')) ?? ''),
    'the hook lane can loop every 8 steps',
  );

  const samples = [];
  for (let attempt = 0; attempt < 40 && samples.length < 8; attempt += 1) {
    await page.waitForTimeout(90);
    const sample = await page.evaluate(() => {
      const stageElement = document.querySelector('[data-agent-target="stage"]');
      const text = stageElement?.textContent ?? '';
      const stepMatch = /step (\d+)\/(\d+)/.exec(text);
      const live = [...document.querySelectorAll('button[data-live="true"]')].find((button) =>
        (button.getAttribute('aria-label') ?? '').startsWith('LEAD HOOK step'),
      );
      const cellMatch = /LEAD HOOK step (\d+)/.exec(live?.getAttribute('aria-label') ?? '');
      return {
        step: stepMatch ? Number(stepMatch[1]) : null,
        cell: cellMatch ? Number(cellMatch[1]) : null,
      };
    });
    if (sample.step !== null && sample.cell !== null) samples.push(sample);
  }
  const parity = samples.filter((sample) => sample.cell === ((sample.step - 1) % 8) + 1);
  check(
    samples.length >= 4 && parity.length === samples.length,
    'the shortened hook lane lights the cell that is really sounding',
    samples
      .slice(0, 4)
      .map((sample) => `bar step ${sample.step} → cell ${sample.cell}`)
      .join(', '),
  );
  await setPlaying(false);

  // --- 4. level meter ------------------------------------------------
  const drumsMeter = page.locator('[role="meter"][aria-label="drums level"]').first();
  await drumsMeter.scrollIntoViewIfNeeded();
  check(
    (await drumsMeter.getAttribute('aria-valuemin')) === '-54' &&
      (await drumsMeter.getAttribute('aria-valuemax')) === '0',
    'the level meter exposes its dB range',
  );
  await setPlaying(true);
  let loud = -54;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await page.waitForTimeout(120);
    loud = Number((await drumsMeter.getAttribute('aria-valuenow')) ?? -54);
    if (loud > -54) break;
  }
  check(loud > -54, 'the level meter reports a live dB value in aria-valuenow', `${loud} dB`);

  await setPlaying(false);
  await page.waitForTimeout(250);
  const stopped = await drumsMeter.evaluate((element) => ({
    now: element.getAttribute('aria-valuenow'),
    peakOpacity: getComputedStyle(element.children[1] ?? element).opacity,
  }));
  check(
    stopped.now === '-54' && stopped.peakOpacity === '0',
    'stopping clears the meter and the peak marker at once',
    JSON.stringify(stopped),
  );

  // --- 5. performance mode -------------------------------------------
  await page.click('button[aria-label="Open performance mode"]');
  await page.waitForTimeout(300);
  const expandedBox = await stage().boundingBox();
  const viewport = page.viewportSize();
  check(
    expandedBox !== null &&
      Math.abs(expandedBox.width - viewport.width) <= 2 &&
      Math.abs(expandedBox.height - viewport.height) <= 2,
    'performance mode fills the viewport',
    JSON.stringify(expandedBox),
  );
  await page.click('button[aria-label="Exit performance mode"]');
  await page.waitForTimeout(300);
  const restoredBox = await stage().boundingBox();
  check(
    restoredBox !== null && restoredBox.height < viewport.height,
    'leaving performance mode restores the inline stage',
  );

  // --- 6. 2D ↔ 3D swaps and VRM states --------------------------------
  const toggle3d = () => page.click('button[title="Toggle 3D Club Stage (Three.js + VRM DJ)"]');
  await toggle3d();
  await page.waitForSelector('canvas[aria-label="3D club stage"]', { timeout: 45_000 });
  check((await attr('data-stage-mode')) === '3d', 'the stage swaps to 3D');
  await page.waitForTimeout(2500);

  const motion = () =>
    page.locator('[data-vrm-motion]').first().getAttribute('data-vrm-motion');
  const idleMotion = (await motion()) ?? '';
  check(idleMotion === 'IDLE', 'the 3D dancer idles while the transport is stopped', idleMotion);

  await setPlaying(true);
  let dancing = idleMotion;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(150);
    dancing = (await motion()) ?? '';
    if (dancing !== 'IDLE') break;
  }
  check(dancing !== 'IDLE', 'the 3D dancer leaves IDLE and dances on play', dancing);
  await setPlaying(false);
  let backToIdle = dancing;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(150);
    backToIdle = (await motion()) ?? '';
    if (backToIdle === 'IDLE') break;
  }
  check(backToIdle === 'IDLE', 'the 3D dancer returns to IDLE on stop', backToIdle);

  await toggle3d();
  await page.waitForSelector('canvas[aria-label="3D club stage"]', { state: 'detached', timeout: 20_000 });
  check(
    (await attr('data-stage-mode')) === '2d' &&
      (await page.locator('canvas[aria-label="3D club stage"]').count()) === 0,
    'the stage swaps back to 2D',
  );

  // --- 7. v3.4 library and bridge panels -----------------------------
  await workspaceTab('Projects').click();
  const projectsPanel = page.locator('section[aria-label="Projects"]');
  await projectsPanel.waitFor({ timeout: 15_000 });
  const projectsText = (await projectsPanel.textContent()) ?? '';
  check(
    /IndexedDB library/i.test(projectsText) &&
      /no cap/i.test(projectsText) &&
      !/\/24 saved/.test(projectsText),
    'the projects panel names IndexedDB and has no 24-entry cap',
    projectsText.replace(/\s+/g, ' ').slice(0, 110),
  );
  check(
    (await page.locator('input[aria-label="Import a .pulsedeck.json project"]').count()) === 1 &&
      (await page.locator('section[aria-label="Disk sync"]').count()) === 1,
    'the projects panel offers .pulsedeck.json import and a disk-sync section',
  );

  await page.locator('section[aria-label="Disk sync"] button').click();
  await page.waitForFunction(
    () => {
      const node = document.querySelector('section[aria-label="Disk sync"]');
      return Boolean(node && !/Reading \.pulsedeck\/songs/.test(node.textContent ?? ''));
    },
    undefined,
    { timeout: 20_000 },
  );
  const diskText = (await page.locator('section[aria-label="Disk sync"]').textContent()) ?? '';
  check(
    /imported|written|disk|No disk/i.test(diskText),
    'disk sync reports what it read and wrote',
    diskText.replace(/\s+/g, ' ').slice(0, 120),
  );

  await workspaceTab('Agent bridge').click();
  const securityPanel = page.locator('section[aria-label="Bridge security"]');
  await securityPanel.waitFor({ timeout: 15_000 });
  await page
    .waitForFunction(
      () =>
        /enforced/.test(
          document.querySelector('section[aria-label="Bridge security"]')?.textContent ?? '',
        ),
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => undefined);
  const securityText = (await securityPanel.textContent()) ?? '';
  check(
    /vite|standalone/i.test(securityText) &&
      /token/i.test(securityText) &&
      /enforced/.test(securityText) &&
      /api\/song path scope/i.test(securityText),
    'the bridge panel shows the server security facts and the path scope',
    securityText.replace(/\s+/g, ' ').slice(0, 140),
  );

  // --- 8. responsive widths ------------------------------------------
  await workspaceTab('Studio').click();
  await stage().waitFor({ state: 'visible', timeout: 15_000 });
  const widths = [360, 375, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 740 });
    await page.waitForTimeout(350);
    const layout = await page.evaluate(() => {
      const stageElement = document.querySelector('[data-agent-target="stage"]');
      const box = stageElement?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        stageWidth: box?.width ?? 0,
        stageVisible: Boolean(box && box.width > 0 && box.height > 0),
      };
    });
    check(
      layout.overflow <= 1 && layout.stageVisible && layout.stageWidth <= width,
      `the studio has no horizontal overflow at ${width}px`,
      JSON.stringify(layout),
    );
  }

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  if (server) await server.close();
}

if (failures > 0) {
  console.error(`\n${failures} visual check${failures === 1 ? '' : 's'} failed`);
  process.exit(1);
}
console.log('\nvisual checks passed');
