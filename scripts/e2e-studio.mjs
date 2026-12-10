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
 * v3.3 adds the stage director, a real `.vrm` upload, the stage video recorder
 * and the play-along tiers with saved scores. Each part is driven through the
 * mounted app: the 3D stage must show a directed shot; the committed
 * `tests/fixtures/stage/fixture.vrm` (a real VRM 1.0, rebuilt by
 * `node scripts/stage-fixture-vrm.mjs`) must upload through `+ VRM`, load as a
 * drawn model that replaces the silhouette DJ, become a selectable chip,
 * survive a reload from IndexedDB and be removable for good; a
 * recording made while the transport runs must carry both a video and an audio
 * codec; and a played run must be in `localStorage` and still shown after a
 * reload.
 *
 * Run by `npm test` (after the unit suites) and directly:
 *   node scripts/e2e-studio.mjs
 * Set PULSEDECK_E2E_URL to drive an already-running origin instead of booting
 * one, e.g. PULSEDECK_E2E_URL=https://<preview-host>/ node scripts/e2e-studio.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { ensureBrowserDeps } from './browser-libs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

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
if (!url) {
  server = await createServer({
    root,
    logLevel: 'error',
    server: {
      host: '127.0.0.1',
      port: 5199,
      strictPort: false,
      watch: { ignored: ['**/.tmp/**', '**/.cache/**'] },
    },
  });
  await server.listen();
  url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error('vite did not report a local URL');
  console.log(`e2e-studio · ${url}`);
}

// WebGL needs the software rasteriser in a headless cloud VM.
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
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

  // --- v3.3 the 2D canvas follows the director -----------------------
  // The 2D stage has no camera, so the director paints: the shot frames the
  // picture, the block sets the bloom, and the strobe flashes the frame. This
  // reads the canvas itself, so a badge alone cannot pass the check.
  const stageElement = page.locator('[data-agent-target="stage"]');
  check(
    (await stageElement.getAttribute('data-stage-mode')) === '2d',
    'the stage starts on the 2D canvas',
  );

  // Frame-by-frame mean brightness of the 2D canvas, sampled in the page.
  const lumaSeries = (durationMs) =>
    page.evaluate(
      (duration) =>
        new Promise((resolve) => {
          const canvas = document.querySelector('[data-agent-target="stage"] canvas');
          if (!(canvas instanceof HTMLCanvasElement)) return resolve([]);
          const context = canvas.getContext('2d');
          if (!context) return resolve([]);
          const values = [];
          const end = performance.now() + duration;
          const sample = () => {
            const { width, height } = canvas;
            const { data } = context.getImageData(0, 0, width, height);
            let sum = 0;
            let count = 0;
            for (let index = 0; index < data.length; index += 4 * 101) {
              sum += (data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0);
              count += 1;
            }
            values.push(count > 0 ? sum / count / 3 : 0);
            if (performance.now() < end) requestAnimationFrame(sample);
            else resolve(values);
          };
          requestAnimationFrame(sample);
        }),
      durationMs,
    );
  const spread = (values) =>
    values.length > 1 ? Math.max(...values) - Math.min(...values) : 0;

  const transport = page.locator('button[data-agent-target="transport"]');
  if ((await transport.getAttribute('aria-label')) === 'Pause') await transport.click();
  await page.waitForTimeout(500);
  const stoppedShot = await stageElement.getAttribute('data-stage-shot');
  const stoppedStrobe = Number(await stageElement.getAttribute('data-stage-strobe'));
  const stoppedSpread = spread(await lumaSeries(700));

  await transport.click();
  // Wait for the arrangement to reach a block the director strobes.
  let playingShot = null;
  let playingStrobe = 0;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    playingShot = await stageElement.getAttribute('data-stage-shot');
    playingStrobe = Number((await stageElement.getAttribute('data-stage-strobe')) ?? 0);
    if (playingStrobe > 0) break;
    await page.waitForTimeout(300);
  }
  const playingBloom = Number(await stageElement.getAttribute('data-stage-bloom'));
  const playingSpread = spread(await lumaSeries(900));
  await transport.click();

  check(
    stoppedShot === 'hero' && stoppedStrobe === 0,
    'a stopped 2D stage holds the director hero shot with no strobe',
    `${stoppedShot} · ${stoppedStrobe}Hz`,
  );
  check(
    playingStrobe > 0 && playingShot !== null && playingShot !== 'hero',
    'the director cuts the shot and starts a strobe on the 2D canvas',
    `${playingShot} · ${playingStrobe}Hz · bloom ${playingBloom}`,
  );
  console.log(
    `    · 2D canvas brightness spread: ${playingSpread.toFixed(1)} playing (${playingStrobe}Hz strobe) vs ${stoppedSpread.toFixed(1)} stopped`,
  );
  check(
    playingSpread > stoppedSpread + 4 && playingSpread > 6,
    'the 2D canvas flashes with the director strobe',
    `playing ${playingSpread.toFixed(1)} vs stopped ${stoppedSpread.toFixed(1)}`,
  );
  check(
    playingBloom > 0 && playingBloom <= 1,
    'the director sets the 2D bloom from the block energy',
    String(playingBloom),
  );
  await page.waitForTimeout(300);

  // --- v3.3 stage direction, custom avatar --------------------------
  await page.click('button[title="Toggle 3D Club Stage (Three.js + VRM DJ)"]');
  await page.waitForSelector('canvas[aria-label="3D club stage"]', { timeout: 30_000 });
  await page.waitForTimeout(3000);
  const director = page.locator('[data-agent-target="stage"] span[title^="Stage director"]');
  const directed = (await director.textContent().catch(() => null)) ?? '';
  check(
    /(HERO|BOOTH CLOSE|CROWD ORBIT|DROP WIDE) · \d\.\dk/.test(directed),
    'the 3D stage shows the directed shot and light temperature',
    directed,
  );

  // The committed fixture is a real VRM 1.0: a humanoid rig of box parts and a
  // `VRMC_vrm` meta block. It must load as a model, not fall back to the
  // silhouette, so the check reads the live scene through the canvas attributes.
  const mount3d = async () => {
    await page.click('button[title="Toggle 3D Club Stage (Three.js + VRM DJ)"]');
    await page.waitForSelector('canvas[aria-label="3D club stage"]', { timeout: 30_000 });
  };
  const reloadStudio = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-agent-target="stage"]', { timeout: 45_000 });
  };
  const fixtureVrm = join(root, 'tests', 'fixtures', 'stage', 'fixture.vrm');
  await page.setInputFiles('input[aria-label="Add a custom VRM avatar"]', fixtureVrm);

  const customChip = page.locator('button[title^="Custom avatar · FIXTURE"]');
  await customChip.waitFor({ state: 'visible', timeout: 20_000 });
  check(true, 'the + VRM control turns an uploaded fixture into an avatar chip');

  await customChip.click();
  const stageCanvas = page.locator('canvas[aria-label="3D club stage"]');
  const vrmLoaded = await page
    .waitForFunction(
      () =>
        /VRM ready/i.test(
          document
            .querySelector('canvas[aria-label="3D club stage"]')
            ?.getAttribute('data-vrm-status') ?? '',
        ),
      undefined,
      { timeout: 30_000 },
    )
    .then(() => true)
    .catch(() => false);
  const vrmStatus = (await stageCanvas.getAttribute('data-vrm-status')) ?? '';
  const vrmMeshes = Number((await stageCanvas.getAttribute('data-vrm-meshes')) ?? 0);
  const vrmHeight = Number((await stageCanvas.getAttribute('data-vrm-height')) ?? 0);
  check(
    vrmLoaded && /FIXTURE · VRM ready/.test(vrmStatus) && vrmMeshes >= 5,
    'the uploaded .vrm loads as a real model instead of the silhouette',
    `${vrmStatus} · ${vrmMeshes} meshes`,
  );
  check(
    vrmHeight > 1.5 && vrmHeight < 2,
    'the loaded model is placed on the stage at the DJ height',
    `${vrmHeight}m`,
  );
  check(
    (await customChip.getAttribute('aria-pressed')) === 'true' &&
      !/offline/i.test(vrmStatus),
    'the selected custom avatar is the active one and the silhouette is gone',
  );

  // The upload lives in IndexedDB, so a fresh page must still show it.
  await reloadStudio();
  await mount3d();
  const reloadedChip = page.locator('button[title^="Custom avatar · FIXTURE"]');
  await reloadedChip
    .waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => check(true, 'the custom avatar survives a reload from IndexedDB'))
    .catch((error) =>
      check(false, 'the custom avatar survives a reload from IndexedDB', error.message),
    );
  await reloadedChip.click();
  check(
    (await reloadedChip.getAttribute('aria-pressed')) === 'true',
    'the reloaded custom avatar is selectable',
  );

  await page.click('button[aria-label="Remove FIXTURE"]');
  await page
    .waitForFunction(() => !document.querySelector('button[title^="Custom avatar"]'), undefined, {
      timeout: 10_000,
    })
    .then(() => check(true, 'a custom avatar can be removed again'))
    .catch((error) => check(false, 'a custom avatar can be removed again', error.message));

  await reloadStudio();
  await mount3d();
  check(
    (await page.locator('button[title^="Custom avatar"]').count()) === 0,
    'the removed avatar stays gone after a reload',
  );

  await page.click('button[title="Toggle 3D Club Stage (Three.js + VRM DJ)"]');
  await page.waitForTimeout(400);

  // --- v3.3 stage recorder ------------------------------------------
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

  // --- v3.3 play-along run and saved score ---------------------------
  await page.locator('button[title^="Play Along"]').click();
  await page.waitForSelector('[aria-label="Play-along rhythm game"]', { timeout: 10_000 });
  await difficulty.locator('button', { hasText: 'Club' }).click();
  await page.click('button[aria-label="Play"]');
  await page.waitForTimeout(1500);

  // Recorded on a running stage: the file must carry both codecs.
  const audioDownload = page.waitForEvent('download', { timeout: 45_000 });
  await recordButton.click();
  await page.waitForTimeout(2200);
  await recordButton.click();
  const audioFile = await audioDownload;
  const audioPath = await audioFile.path();
  const audioBytes = audioPath ? readFileSync(audioPath) : Buffer.alloc(0);
  check(
    audioBytes.includes('A_OPUS') &&
      (audioBytes.includes('V_VP9') || audioBytes.includes('V_VP8')),
    'a recording of the running stage carries the video and the master audio',
    `${audioBytes.length} bytes · opus=${audioBytes.includes('A_OPUS')}`,
  );

  // Play a real run: spam the six keys over a few bars, then stop.
  const runStart = Date.now();
  while (Date.now() - runStart < 8000) {
    for (const key of ['s', 'd', 'f', 'j', 'k', 'l']) await page.keyboard.press(key);
    await page.waitForTimeout(30);
  }
  await page.click('button[aria-label="Stop"]');
  await page.waitForTimeout(800);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('pulsedeck-rhythm-scores') || '{}'),
  );
  const savedRuns = Object.values(saved);
  check(
    savedRuns.length > 0 && savedRuns.every((run) => typeof run.score === 'number' && run.plays >= 1),
    'a finished play-along run is saved for the song',
    JSON.stringify(savedRuns.slice(0, 2)).slice(0, 160),
  );

  // The saved best must be read back by a fresh page.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-agent-target="stage"]', { timeout: 45_000 });
  await page.locator('button[title^="Play Along"]').click();
  await page.waitForSelector('[aria-label="Play-along rhythm game"]', { timeout: 10_000 });
  const storedKeys = await page.evaluate(() =>
    Object.keys(JSON.parse(localStorage.getItem('pulsedeck-rhythm-scores') || '{}')),
  );
  // The panel mounts with the restored document, which arrives a tick after the
  // first paint: wait until its song key is one the score was saved against.
  await page
    .waitForFunction(
      (keys) => {
        const panel = document.querySelector('[aria-label="Play-along rhythm game"]');
        const key = panel?.getAttribute('data-song-key');
        return Boolean(key) && keys.some((entry) => entry.startsWith(`${key}::`));
      },
      storedKeys,
      { timeout: 15_000 },
    )
    .catch(() => undefined);
  const reloadedGame =
    (await page.locator('[aria-label="Play-along rhythm game"]').textContent()) ?? '';
  const panelKey = await page
    .locator('[aria-label="Play-along rhythm game"]')
    .getAttribute('data-song-key');
  check(
    /BEST [\d,]+ · \d+%/.test(reloadedGame),
    'the saved best is shown again after a reload',
    `${reloadedGame.replace(/\s+/g, ' ').slice(0, 80)} · panel=${panelKey} · keys=${storedKeys.join(',')}`,
  );

  // v3.9 — the quick palette opens by keyboard, searches and adds a track.
  // Runs last so the extra track cannot change earlier mixer counts.
  await page.keyboard.press('Control+k');
  await page.waitForSelector('[role="dialog"][aria-label="Quick instrument palette"]', {
    timeout: 10_000,
  });
  check(true, 'Cmd/Ctrl+K opens the instrument palette');
  await page.fill('input[aria-label="Search instruments"]', 'cello');
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => !document.querySelector('[role="dialog"][aria-label="Quick instrument palette"]'),
  );
  await page.waitForFunction(() => /Added Cello/i.test(document.body.textContent ?? ''), {
    timeout: 10_000,
  });
  check(true, 'palette search + Enter adds the instrument track');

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
