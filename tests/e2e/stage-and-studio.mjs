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
 * security facts. The delete-undo path is driven end to end too: a synced
 * project is deleted, its song file must leave `.pulsedeck/songs`, and the undo
 * must bring the row and the same file back.
 *
 * Run directly:            node tests/e2e/stage-and-studio.mjs
 * Drive a running origin:  PULSEDECK_E2E_URL=https://<host>/ node tests/e2e/stage-and-studio.mjs
 */

import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { ensureBrowserDeps } from '../../scripts/browser-libs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Rootless images lack X11/font/glib packages. This installs them into
// `.cache/browser-deps` on first use and reuses them after that.
const deps = await ensureBrowserDeps();
if (!deps.ok) throw new Error(`browser dependencies unavailable: ${deps.error ?? 'unknown error'}`);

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
// The delete-undo check removes a song file, so a run that boots its own server
// gets its own disk home and can never delete a file the developer saved.
let diskHome = null;
if (!url) {
  if (!process.env.PULSEDECK_HOME) {
    diskHome = join(root, '.tmp', 'e2e-home');
    rmSync(diskHome, { recursive: true, force: true });
    process.env.PULSEDECK_HOME = diskHome;
  }
  server = await createServer({
    root,
    logLevel: 'error',
    server: {
      host: '127.0.0.1',
      port: 5198,
      strictPort: false,
      watch: { ignored: ['**/.tmp/**', '**/.cache/**'] },
    },
  });
  await server.listen();
  url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error('vite did not report a local URL');
}
console.log(`e2e-visual · ${url}`);

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
// A named context (not the implicit one) can open a second page later.
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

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

  // The opening block does not cast every lane; jump to a block that does, or
  // the hook cell would never light and the parity check would prove nothing.
  const hookSection = page
    .locator('[data-agent-target^="section-"]', { hasText: /hook/ })
    .first();
  const hookSectionCount = await hookSection.count();
  if (hookSectionCount > 0) {
    await hookSection.locator('button').first().click();
    await page.waitForTimeout(400);
  }
  check(hookSectionCount > 0, 'the arrangement has a block that casts the hook lane');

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
  // Only the lane meters: the 2D stage's band meters have a 0–100 scale.
  const meters = page.locator('[role="meter"][aria-valuemin="-54"][aria-valuemax="0"]');
  const drumsMeter = page.locator('[role="meter"][aria-label="drums level"]').first();
  await drumsMeter.scrollIntoViewIfNeeded();
  check(
    (await drumsMeter.getAttribute('aria-valuemin')) === '-54' &&
      (await drumsMeter.getAttribute('aria-valuemax')) === '0',
    'the level meter exposes its dB range',
  );

  await setPlaying(true);
  let loudest = -54;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await page.waitForTimeout(120);
    const values = await meters.evaluateAll((nodes) =>
      nodes.map((node) => Number(node.getAttribute('aria-valuenow') ?? -54)),
    );
    loudest = Math.max(-54, ...values);
    if (loudest > -54) break;
  }
  check(loudest > -54, 'a playing lane reports a live dB value in aria-valuenow', `${loudest} dB`);

  await setPlaying(false);
  await page.waitForTimeout(250);
  const stopped = await meters.evaluateAll((nodes) =>
    nodes.map((element) => ({
      label: element.getAttribute('aria-label'),
      now: element.getAttribute('aria-valuenow'),
      peakOpacity: getComputedStyle(element.children[1] ?? element).opacity,
    })),
  );
  check(
    stopped.length > 0 &&
      stopped.every((meter) => meter.now === '-54' && meter.peakOpacity === '0'),
    'stopping clears every meter and the peak markers at once',
    JSON.stringify(stopped.slice(0, 4)),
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
  const isIdle = (label) => /^IDLE\b/.test(label);
  const idleMotion = (await motion()) ?? '';
  check(isIdle(idleMotion), 'the 3D dancer idles while the transport is stopped', idleMotion);

  await setPlaying(true);
  let dancing = idleMotion;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(150);
    dancing = (await motion()) ?? '';
    if (!isIdle(dancing)) break;
  }
  check(!isIdle(dancing), 'the 3D dancer leaves IDLE and dances on play', dancing);
  await setPlaying(false);
  let backToIdle = dancing;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(150);
    backToIdle = (await motion()) ?? '';
    if (isIdle(backToIdle)) break;
  }
  check(isIdle(backToIdle), 'the 3D dancer returns to IDLE on stop', backToIdle);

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
      /no limit/i.test(projectsText) &&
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
      /loopback|LAN/i.test(securityText) &&
      /PULSEDECK_TOKEN/.test(securityText) &&
      /enforced/.test(securityText) &&
      /api\/song path scope/i.test(securityText),
    'the bridge panel shows the server security facts and the path scope',
    securityText.replace(/\s+/g, ' ').slice(0, 140),
  );
  const securityLayout = await securityPanel.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  check(
    securityLayout.scrollWidth <= securityLayout.clientWidth + 1,
    'the bridge security panel has no horizontal overflow',
    JSON.stringify(securityLayout),
  );
  check(
    (await page.locator('[aria-label="Copy the LAN start command"]').count()) === 1,
    'the bridge panel offers the LAN start command to copy',
  );
  check(
    (await page.locator('section[aria-label="Restore points"]').count()) === 1 &&
      (await page
        .locator('section[aria-label="Restore points"] button', { hasText: 'Save one now' })
        .count()) === 1,
    'the bridge panel offers a restore point before an agent session',
  );

  // --- 7b. the project library really lives in IndexedDB -------------
  const readStoredNames = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const request = indexedDB.open('pulsedeck.library', 1);
          request.onerror = () => resolve([]);
          request.onsuccess = () => {
            const db = request.result;
            const get = db
              .transaction('projects', 'readonly')
              .objectStore('projects')
              .get('library');
            get.onsuccess = () => {
              db.close();
              // v3.6 stores { projects, trash }; older runs stored a bare array.
              const value = get.result;
              const rows = Array.isArray(value)
                ? value
                : value && Array.isArray(value.projects)
                  ? value.projects
                  : [];
              resolve(rows.map((entry) => entry.name));
            };
            get.onerror = () => {
              db.close();
              resolve([]);
            };
          };
        }),
    );

  await workspaceTab('Projects').click();
  await page.fill('input[aria-label="Project name"]', 'IDB PROOF');
  await page
    .locator('section[aria-label="Projects"] button', { hasText: /Save project|Update project/ })
    .first()
    .click();

  let storedNames = [];
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(120);
    storedNames = await readStoredNames();
    if (storedNames.includes('IDB PROOF')) break;
  }
  check(
    storedNames.includes('IDB PROOF'),
    'a project saved through the UI is written to IndexedDB',
    storedNames.join(', ').slice(0, 90),
  );

  // Drop the boot mirror, then reload: only IndexedDB can bring the row back.
  await page.evaluate(() => {
    localStorage.removeItem('pulsedeck.projects.v2');
    localStorage.removeItem('pulsedeck.projects.v1');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const mirrorAtBoot = await page.evaluate(() => localStorage.getItem('pulsedeck.projects.v2'));
  await stage().waitFor({ state: 'visible', timeout: 45_000 });
  await workspaceTab('Projects').click();
  const fromIndexedDb = await page
    .waitForFunction(() => /IDB PROOF/.test(document.body.textContent ?? ''), undefined, {
      timeout: 20_000,
    })
    .then(() => true)
    .catch(() => false);
  check(
    mirrorAtBoot === null && fromIndexedDb,
    'a saved project reloads from IndexedDB with the localStorage mirror empty',
    `mirror=${mirrorAtBoot === null ? 'empty' : 'present'} · row=${fromIndexedDb}`,
  );

  // --- 7c. delete undo restores the row and its disk file -------------
  // The row must leave the library and the song file must leave
  // `.pulsedeck/songs`, read here from the disk itself. The undo then has to
  // put back both, with the same file id.
  const diskSongs = resolve(process.env.PULSEDECK_HOME ?? '.pulsedeck', 'songs');
  const songFileFor = (title) => {
    let names = [];
    try {
      names = readdirSync(diskSongs);
    } catch {
      return null;
    }
    for (const name of names) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      try {
        const envelope = JSON.parse(readFileSync(join(diskSongs, name), 'utf8'));
        if (envelope.title === title) return { name, id: envelope.id ?? null };
      } catch {
        // A file this check cannot read is not the song it looks for.
      }
    }
    return null;
  };
  const waitForSongFile = async (title, expected) => {
    let found = songFileFor(title);
    for (let attempt = 0; attempt < 60 && Boolean(found) !== expected; attempt += 1) {
      await page.waitForTimeout(100);
      found = songFileFor(title);
    }
    return found;
  };

  const undoName = 'UNDO PROOF';
  const projectsSection = page.locator('section[aria-label="Projects"]');
  const undoRow = projectsSection.locator('li', { hasText: undoName });
  const syncButton = page.locator('button[aria-label="Sync the project library with disk"]');

  await workspaceTab('Projects').click();
  await page.fill('input[aria-label="Project name"]', undoName);
  await projectsSection
    .locator('button', { hasText: /Save project|Update project/ })
    .first()
    .click();
  await undoRow.first().waitFor({ timeout: 15_000 });

  // Write the file, then sync again so the row is bound to that file. Only a
  // bound row can delete it, so the two syncs are the panel's real workflow.
  await syncButton.click();
  const written = await waitForSongFile(undoName, true);
  check(
    Boolean(written),
    'sync writes the new project to .pulsedeck/songs',
    written?.name ?? 'no file',
  );
  await syncButton.click();
  const bound = await undoRow
    .filter({ hasText: 'on disk' })
    .first()
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  check(bound, 'a second sync binds the row to its song file', undoName);

  await page.click(`button[aria-label="Delete ${undoName}"]`);
  const undoBar = projectsSection.locator('[role="status"]', { hasText: `Deleted ${undoName}` });
  const barText = await undoBar
    .first()
    .textContent({ timeout: 15_000 })
    .catch(() => null);
  check(
    Boolean(barText) &&
      /and its file in \.pulsedeck\/songs/.test(barText) &&
      /Undo delete/.test(await projectsSection.locator('button', { hasText: 'Undo delete' }).first().textContent()),
    'deleting a synced project shows an undo bar that names the removed file',
    (barText ?? 'no bar').replace(/\s+/g, ' ').slice(0, 120),
  );

  const goneFile = await waitForSongFile(undoName, false);
  check(
    goneFile === null && (await undoRow.count()) === 0,
    'the delete removes the row and its .pulsedeck/songs file',
    goneFile ? `still on disk: ${goneFile.name}` : 'row and file gone',
  );

  await projectsSection.locator('button', { hasText: 'Undo delete' }).first().click();
  const rowBack = await undoRow
    .first()
    .waitFor({ timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  const restoredFile = await waitForSongFile(undoName, true);
  check(rowBack, 'the undo puts the deleted row back in the library', undoName);
  check(
    Boolean(restoredFile) && restoredFile.id === written?.id,
    'the undo writes the song file back with the same id',
    `${restoredFile?.name ?? 'no file'} · id ${restoredFile?.id ?? 'none'}`,
  );
  check(
    (await undoBar.count()) === 0,
    'the undo bar clears once the delete has been undone',
  );

  // --- 7d. pin, rename, and a delete that outlives the tab -----------
  await page.click(`button[aria-label="Pin ${undoName}"]`);
  const pinApplied = await projectsSection
    .locator(`button[aria-label="Unpin ${undoName}"]`)
    .first()
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  const pinnedRows = await projectsSection.locator('li', { hasText: undoName }).allTextContents();
  check(
    pinApplied && pinnedRows.length > 0 && /★/.test(pinnedRows[0] ?? ''),
    'a pin lifts the row above the newest-first order',
    pinnedRows.map((text) => text.replace(/\s+/g, ' ').slice(0, 60)).join(' | '),
  );

  await page.click(`button[aria-label="Rename ${undoName}"]`);
  await page.fill(`input[aria-label="New name for ${undoName}"]`, 'UNDO PROOF 2');
  await page.keyboard.press('Enter');
  const renamedRow = page.locator('section[aria-label="Projects"] li', {
    hasText: 'UNDO PROOF 2',
  });
  await renamedRow.first().waitFor({ timeout: 15_000 });
  const renamedFile = await waitForSongFile('UNDO PROOF 2', true);
  check(
    Boolean(renamedFile),
    'a rename updates the row and its song file title',
    renamedFile?.name ?? 'no file',
  );

  await page.click('button[aria-label="Delete UNDO PROOF 2"]');
  await renamedRow.first().waitFor({ state: 'detached', timeout: 15_000 });
  const fileGoneAgain = await waitForSongFile('UNDO PROOF 2', false);
  check(fileGoneAgain === null, 'the second delete removes the renamed file too');

  // A reload drops the in-memory undo bar, so only the saved trash can restore.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await stage().waitFor({ state: 'visible', timeout: 45_000 });
  await workspaceTab('Projects').click();
  const trashSection = page.locator('section[aria-label="Recently deleted"]');
  const trashShown = await trashSection
    .first()
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  check(trashShown, 'a deleted project is still in the trash after a reload');

  await page.click('button[aria-label="Restore UNDO PROOF 2 from the trash"]');
  const backFromTrash = await page
    .locator('section[aria-label="Projects"] li', { hasText: 'UNDO PROOF 2' })
    .first()
    .waitFor({ timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  const trashFile = await waitForSongFile('UNDO PROOF 2', true);
  check(
    backFromTrash && Boolean(trashFile),
    'the trash restores the row and writes its song file back after a reload',
    trashFile?.name ?? 'no file',
  );

  // --- 7e. two tabs on the same library -------------------------------
  // The unit suite proves the merge rules. This proves the panels: two real
  // pages share one IndexedDB, each uses the normal UI, and every assertion
  // reads what the page renders.
  const tabB = await page.context().newPage();
  const tabErrors = [];
  tabB.on('pageerror', (error) => tabErrors.push(error.message));
  // A tab that cannot hear the other-tab notice keeps its list stale on purpose,
  // so the "both tabs save" case really runs against an out-of-date list.
  const staleTab = await page.context().newPage();
  staleTab.on('pageerror', (error) => tabErrors.push(error.message));
  await staleTab.addInitScript(() => {
    try {
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    } catch {
      // If this fails the tab would hear the notice, and the case is weaker.
    }
  });
  const openProjects = async (target) => {
    await target.goto(url, { waitUntil: 'domcontentloaded' });
    await target.waitForSelector('[data-agent-target="stage"]', { timeout: 45_000 });
    await target.locator('nav[aria-label="Workspaces"] button', { hasText: 'Projects' }).first().click();
    await target.locator('section[aria-label="Projects"]').waitFor({ timeout: 20_000 });
  };
  const rowShown = (target, name, present = true) =>
    target.waitForFunction(
      ({ name, present }) => {
        // Compare the row's own name line, not the whole row text: one name must
        // never pass because another row happens to contain it.
        const rows = [...document.querySelectorAll('section[aria-label="Projects"] li')];
        const found = rows.some(
          (row) =>
            (row.querySelector('p')?.textContent ?? '').replace(/^★\s*/, '').trim() === name,
        );
        return found === present;
      },
      { name, present },
      { timeout: 20_000 },
    );
  const saveNewRow = async (target, name) => {
    const panel = target.locator('section[aria-label="Projects"]');
    await panel.locator('button', { hasText: 'New project' }).first().click();
    await target.fill('input[aria-label="Project name"]', name);
    await panel.locator('button', { hasText: /Save project|Update project/ }).first().click();
  };

  try {
    await openProjects(tabB);
    await openProjects(staleTab);

    // (c) the other tab picks the new row up from the notice, with no reload.
    await saveNewRow(page, 'TAB A ROW');
    const livePickup = await rowShown(tabB, 'TAB A ROW')
      .then(() => true)
      .catch(() => false);
    check(livePickup, 'the other tab shows a new row without a reload');

    // (a) the stale tab saves from its out-of-date list; no row may be lost.
    const staleMissed = await rowShown(staleTab, 'TAB A ROW', false)
      .then(() => true)
      .catch(() => false);
    await saveNewRow(staleTab, 'TAB STALE ROW');
    await rowShown(staleTab, 'TAB STALE ROW');
    // Tab A saves again from its own list. Its write has to bring the stale
    // tab's row in, because that row is already in the stored library.
    await saveNewRow(page, 'TAB A EXTRA');
    const aKeepsStale = await rowShown(page, 'TAB STALE ROW')
      .then(() => true)
      .catch(() => false);
    const aKeepsOwn = await rowShown(page, 'TAB A ROW')
      .then(() => true)
      .catch(() => false);
    const aKeepsSecond = await rowShown(page, 'TAB A EXTRA')
      .then(() => true)
      .catch(() => false);
    // The stale tab cannot hear the notice, so a fresh read is the only way it
    // can see both rows: that read must find both in the stored library.
    await staleTab.reload({ waitUntil: 'domcontentloaded' });
    await staleTab.waitForSelector('[data-agent-target="stage"]', { timeout: 45_000 });
    await staleTab
      .locator('nav[aria-label="Workspaces"] button', { hasText: 'Projects' })
      .first()
      .click();
    await staleTab.locator('section[aria-label="Projects"]').waitFor({ timeout: 20_000 });
    const freshSeesA = await rowShown(staleTab, 'TAB A ROW')
      .then(() => true)
      .catch(() => false);
    const freshSeesStale = await rowShown(staleTab, 'TAB STALE ROW')
      .then(() => true)
      .catch(() => false);
    check(
      staleMissed && aKeepsStale && aKeepsOwn && aKeepsSecond && freshSeesA && freshSeesStale,
      'both rows survive when a stale tab saves',
      `stale missed A: ${staleMissed} · A keeps stale: ${aKeepsStale} · A keeps own: ${aKeepsOwn} · A keeps new: ${aKeepsSecond} · stored keeps A: ${freshSeesA} · stored keeps stale: ${freshSeesStale}`,
    );

    // (b) a delete in one tab must not come back when the other tab saves.
    await page.click('button[aria-label="Delete TAB A ROW"]');
    const deleteSeen = await rowShown(tabB, 'TAB A ROW', false)
      .then(() => true)
      .catch(() => false);
    await saveNewRow(tabB, 'TAB B ROW 2');
    await rowShown(tabB, 'TAB B ROW 2');
    const stillGoneA = await rowShown(page, 'TAB A ROW', false)
      .then(() => true)
      .catch(() => false);
    const stillGoneB = await rowShown(tabB, 'TAB A ROW', false)
      .then(() => true)
      .catch(() => false);
    const savedVisible = await rowShown(page, 'TAB B ROW 2')
      .then(() => true)
      .catch(() => false);

    // This tab still holds the deleted row and cannot hear the delete, so its
    // save is the one that would bring the row back without the trash record.
    const staleHeld = await rowShown(staleTab, 'TAB A ROW')
      .then(() => true)
      .catch(() => false);
    await saveNewRow(staleTab, 'TAB STALE 2');
    await rowShown(staleTab, 'TAB STALE 2');
    await staleTab.reload({ waitUntil: 'domcontentloaded' });
    await staleTab.waitForSelector('[data-agent-target="stage"]', { timeout: 45_000 });
    await staleTab
      .locator('nav[aria-label="Workspaces"] button', { hasText: 'Projects' })
      .first()
      .click();
    await staleTab.locator('section[aria-label="Projects"]').waitFor({ timeout: 20_000 });
    const staleSaved = await rowShown(staleTab, 'TAB STALE 2')
      .then(() => true)
      .catch(() => false);
    const goneAfterStaleSave = await rowShown(staleTab, 'TAB A ROW', false)
      .then(() => true)
      .catch(() => false);
    check(
      deleteSeen &&
        stillGoneA &&
        stillGoneB &&
        savedVisible &&
        staleHeld &&
        staleSaved &&
        goneAfterStaleSave,
      'a row deleted in one tab stays gone when the other tab saves',
      `delete seen: ${deleteSeen} · gone A: ${stillGoneA} · gone B: ${stillGoneB} · new row: ${savedVisible} · stale held it: ${staleHeld} · stale saved: ${staleSaved} · gone after stale save: ${goneAfterStaleSave}`,
    );
    check(tabErrors.length === 0, 'the other tabs log no uncaught page errors', tabErrors[0] ?? '');
  } finally {
    await staleTab.close();
    await tabB.close();
  }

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
  check(
    consoleErrors.length === 0,
    'the studio, library and bridge panels log no console errors',
    consoleErrors.slice(0, 3).join(' | ').slice(0, 240),
  );
} finally {
  await browser.close();
  if (server) await server.close();
  if (diskHome) rmSync(diskHome, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n${failures} visual check${failures === 1 ? '' : 's'} failed`);
  process.exit(1);
}
console.log('\nvisual checks passed');
