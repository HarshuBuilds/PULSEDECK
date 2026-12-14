/**
 * PulseDeck v3.10 — real-browser proof for the two surfaces unit tests cannot
 * reach:
 *
 *   1. AudioWorklet path. The polyBLEP lead and the lookahead limiter exist as
 *      worklet DSP with native fallbacks; this suite loads both real worklet
 *      modules in Chromium and asserts the non-fallback branch actually runs:
 *        • `PolyBlepVoice.prepare()` sets `usesWorklet`, and its triggered note
 *          produces audible output through an analyser (not silence);
 *        • the limiter worklet, rendered offline with a +12 dB source, holds
 *          the −1.0 dBTP ceiling and still passes signal;
 *        • a real `AudioEngine` with the `saw` lead reports
 *          `{ lead: 'worklet', limiter: 'worklet' }`, plays above silence and
 *          leaves the master peak under the ceiling.
 *
 *   2. The v3.10 tracker controls. `LaneEditor` per-step ratchet / probability
 *      / micro-timing / pad strum and the `PianoRoll` selection toggles are
 *      rendered at 375 px and 1440 px, must fit the viewport, and must change
 *      the stored step data in a way that survives the autosaved session and a
 *      reload.
 *
 * Run directly (`node tests/e2e/worklets-and-tracker.mjs`) or from `npm test`.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { ensureBrowserDeps } from '../../scripts/browser-libs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const midiFixture = join(root, 'tests', 'fixtures', 'midi', 'import-groove.mid');

if (!existsSync(midiFixture)) throw new Error('run `node scripts/fixtures-followups.mjs` first');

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

const server = await createServer({
  root,
  logLevel: 'error',
  server: {
    host: '127.0.0.1',
    port: 5202,
    strictPort: false,
    watch: { ignored: ['**/.tmp/**', '**/.cache/**'] },
  },
});
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (!url) throw new Error('vite did not report a local URL');
console.log(`e2e-worklets-and-tracker · ${url}`);

const browser = await chromium.launch({
  args: [
    '--use-gl=swiftshader',
    '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
  ],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(message.text());
});

/** Every value of one key anywhere in the autosaved session JSON. */
const storedValues = (key) =>
  page.evaluate((wanted) => {
    const raw = window.localStorage.getItem('pulsedeck.session.v1');
    if (!raw) return [];
    const seen = [];
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const entry of node) walk(entry);
        return;
      }
      for (const [name, value] of Object.entries(node)) {
        if (name === wanted && typeof value === 'number') seen.push(value);
        else walk(value);
      }
    };
    walk(JSON.parse(raw));
    return seen;
  }, key);

/** The Ghost panel is a fixed right-hand sheet that covers the deck at 375 px. */
const closeGhost = async () => {
  const toggle = page.locator('button[title^="Ghost Producer panel"]').first();
  if ((await toggle.count()) === 0) return;
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') return;
  await toggle.evaluate((node) => node.click());
  await page.waitForTimeout(200);
};

const noOverflow = () =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );

const withinViewport = (selector) =>
  page.evaluate((source) => {
    const node = document.querySelector(source);
    if (!node) return { ok: false, detail: 'missing' };
    const box = node.getBoundingClientRect();
    return {
      ok: box.width > 0 && box.height > 0 && box.left >= -1 && box.right <= window.innerWidth + 1,
      detail: `${box.left.toFixed(0)}…${box.right.toFixed(0)} of ${window.innerWidth}`,
      width: Math.round(box.width),
      height: Math.round(box.height),
    };
  }, selector);

try {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  check(Boolean(response?.ok()), 'the studio document is served', String(response?.status()));
  await page.waitForSelector('section[aria-label="Instrument tracks"]', { timeout: 45_000 });
  await closeGhost();

  /* ---------------- 1a. polyBLEP voice worklet ---------------- */
  const lead = await page.evaluate(async () => {
    const { PolyBlepVoice } = await import('/src/audio/voices/polyblepVoice.ts');
    const ctx = new AudioContext();
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.connect(ctx.destination);

    const voice = new PolyBlepVoice(ctx, analyser);
    await voice.prepare();
    const usesWorklet = voice.usesWorklet;

    const data = new Float32Array(analyser.fftSize);
    let peak = 0;
    for (let round = 0; round < 14; round += 1) {
      voice.trigger({
        time: ctx.currentTime + 0.005,
        frequency: 130 + round * 24,
        velocity: 0.95,
        durationSec: 0.4,
      });
      await new Promise((resolve) => setTimeout(resolve, 70));
      analyser.getFloatTimeDomainData(data);
      for (const sample of data) peak = Math.max(peak, Math.abs(sample));
    }

    voice.dispose();
    await ctx.close();
    return { usesWorklet, peak, state: ctx.state };
  });
  check(lead.usesWorklet === true, 'PolyBlepVoice loads its AudioWorklet (not the native fallback)');
  check(lead.peak > 0.01, 'the worklet polyBLEP note is audible', `peak ${lead.peak.toFixed(4)}`);

  /* ---------------- 1a2. worklet oscillator shapes ---------------- */
  const shapes = await page.evaluate(async () => {
    const { PolyBlepVoice } = await import('/src/audio/voices/polyblepVoice.ts');
    const ctx = new AudioContext();
    await ctx.resume();

    // A square is flat-topped, so its mean absolute level sits close to its RMS;
    // a saw spends its time on the ramp, so the same ratio is much lower.
    const measure = async (shape) => {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.connect(ctx.destination);
      const voice = new PolyBlepVoice(ctx, analyser);
      await voice.prepare();
      voice.trigger({
        time: ctx.currentTime + 0.005,
        frequency: 220,
        velocity: 0.9,
        durationSec: 0.35,
        shape,
      });
      const data = new Float32Array(analyser.fftSize);
      let rms = 0;
      let flatness = 0;
      for (let round = 0; round < 4; round += 1) {
        await new Promise((resolve) => setTimeout(resolve, 55));
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        let meanAbs = 0;
        for (const sample of data) {
          sum += sample * sample;
          meanAbs += Math.abs(sample);
        }
        const frameRms = Math.sqrt(sum / data.length);
        // Read both numbers from the same frame, or the ratio is meaningless.
        if (frameRms > rms) {
          rms = frameRms;
          flatness = meanAbs / data.length / Math.max(1e-6, frameRms);
        }
      }
      const usesWorklet = voice.usesWorklet;
      voice.dispose();
      analyser.disconnect();
      return { rms, flatness, usesWorklet };
    };

    const saw = await measure('saw');
    const square = await measure('square');
    const pulse = await measure('pulse');
    await ctx.close();
    return { saw, square, pulse };
  });
  check(shapes.saw.usesWorklet && shapes.square.usesWorklet, 'every shape runs the worklet');
  check(shapes.square.rms > 0.005, 'the square shape is audible', `rms ${shapes.square.rms.toFixed(4)}`);
  check(shapes.pulse.rms > 0.005, 'the pulse shape is audible', `rms ${shapes.pulse.rms.toFixed(4)}`);
  check(
    shapes.square.flatness > shapes.saw.flatness + 0.1,
    'the square is flat-topped where the saw is a ramp',
    `saw ${shapes.saw.flatness.toFixed(2)} vs square ${shapes.square.flatness.toFixed(2)}`,
  );

  /* ---------------- 1b. limiter worklet ceiling ---------------- */
  const limiter = await page.evaluate(async () => {
    const { prepareLimiterWorklet, dbToLinear, LIMITER_CEILING_DB } = await import(
      '/src/audio/limiter.ts'
    );
    const sampleRate = 44_100;
    const frames = 44_100;
    const ctx = new OfflineAudioContext(2, frames, sampleRate);
    const node = await prepareLimiterWorklet(ctx);
    if (!node) return { available: false };

    // A +12 dB saw: 4× full scale, far above the ceiling.
    const buffer = ctx.createBuffer(2, frames, sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let index = 0; index < frames; index += 1) {
        data[index] = (((index % 100) / 100) * 2 - 1) * 4;
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(node);
    node.connect(ctx.destination);
    source.start();

    const rendered = await ctx.startRendering();
    const left = rendered.getChannelData(0);
    let peak = 0;
    let sum = 0;
    for (let index = 0; index < left.length; index += 1) {
      const value = left[index];
      peak = Math.max(peak, Math.abs(value));
      sum += value * value;
    }
    return {
      available: true,
      peak,
      rms: Math.sqrt(sum / left.length),
      ceiling: dbToLinear(LIMITER_CEILING_DB),
    };
  });
  check(limiter.available === true, 'the true-peak limiter worklet module loads');
  if (limiter.available) {
    check(
      limiter.peak <= limiter.ceiling * 1.001,
      'the limiter worklet holds −1.0 dBTP on a +12 dB source',
      `peak ${limiter.peak.toFixed(4)} vs ceiling ${limiter.ceiling.toFixed(4)}`,
    );
    check(
      limiter.peak > limiter.ceiling * 0.5 && limiter.rms > 0.2,
      'the limited worklet output is signal, not silence',
      `peak ${limiter.peak.toFixed(4)} · RMS ${limiter.rms.toFixed(4)}`,
    );
  }

  /* ---------------- 1c. the real engine graph ---------------- */
  const engine = await page.evaluate(async () => {
    const { AudioEngine } = await import('/src/audio/AudioEngine.ts');
    const { STARTER_PRESETS } = await import('/src/music/presets.ts');
    const preset = STARTER_PRESETS[0];
    const project = JSON.parse(JSON.stringify(preset.project));
    project.bpm = 120;
    project.tracks.hook = project.tracks.hook.map((step) => ({
      ...step,
      active: true,
      degree: 7,
      velocity: 0.9,
      length: 1,
    }));
    project.sections = project.sections.map((section, index) =>
      index === 0
        ? { ...section, activeTracks: ['drums', 'bass808', 'hook', 'pad'] }
        : section,
    );

    const instance = new AudioEngine(project, preset.persona);
    instance.setHookVoice('saw');
    await instance.start();
    await new Promise((resolve) => setTimeout(resolve, 1600));

    const paths = instance.getVoicePaths();
    let levelDb = -100;
    let peak = 0;
    for (let read = 0; read < 12; read += 1) {
      levelDb = Math.max(levelDb, instance.getLevelDb());
      peak = Math.max(peak, instance.getMasterPeak());
      await new Promise((resolve) => setTimeout(resolve, 70));
    }
    instance.stop();
    return { paths, levelDb, peak };
  });
  check(
    engine.paths.limiter === 'worklet',
    'the live engine runs the limiter AudioWorklet',
    JSON.stringify(engine.paths),
  );
  check(
    engine.paths.lead === 'worklet',
    'the live engine runs the polyBLEP lead AudioWorklet',
    JSON.stringify(engine.paths),
  );
  check(engine.levelDb > -50, 'the engine graph is audible with the worklet lead', `${engine.levelDb.toFixed(1)} dB`);
  check(
    engine.peak > 0.01 && engine.peak <= 0.9,
    'the engine master peak stays under the −1.0 dBTP ceiling',
    `peak ${engine.peak.toFixed(4)}`,
  );

  /* ---------------- 2a. LaneEditor at 375 px ---------------- */
  const laneSection = 'section[aria-label="Lead hook editor"]';
  await page.setViewportSize({ width: 375, height: 720 });
  await page.waitForTimeout(200);

  const openLane = async (name) => {
    const button = page.locator(`button[title="Open the ${name} instrument editor"]`).first();
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await page.waitForTimeout(250);
  };

  await openLane('LEAD HOOK');
  await page.locator(laneSection).waitFor({ state: 'visible', timeout: 10_000 });
  const laneVisible = await page.locator(laneSection).isVisible();
  check(laneVisible, 'the lane editor renders at 375 px');
  check(await noOverflow(), 'the studio has no horizontal overflow at 375 px with the lane editor');

  const ratchet = page.locator(`${laneSection} button[aria-label$="ratchet"]`).first();
  const probability = page.locator(`${laneSection} button[aria-label$="probability"]`).first();
  const earlier = page.locator(`${laneSection} button[aria-label$="earlier"]`).first();
  const later = page.locator(`${laneSection} button[aria-label$="later"]`).first();
  check((await ratchet.count()) > 0, 'per-step ratchet control exists');
  check((await probability.count()) > 0, 'per-step probability control exists');
  check((await later.count()) > 0, 'per-step micro-timing control exists');

  for (const [label, locator] of [
    ['ratchet', ratchet],
    ['probability', probability],
    ['micro-timing earlier', earlier],
    ['micro-timing later', later],
  ]) {
    const box = await locator.boundingBox();
    check(
      box !== null && box.width >= 24 && box.height >= 24,
      `${label} control is visible and at least a 24 px touch target at 375 px`,
      box ? `${box.width.toFixed(0)}×${box.height.toFixed(0)}` : 'no box',
    );
  }

  const micro = page.locator(`${laneSection} span[title="Micro-timing offset in 1/8 steps"]`).first();
  const before = {
    ratchet: (await ratchet.textContent())?.trim(),
    probability: (await probability.textContent())?.trim(),
    micro: (await micro.textContent())?.trim(),
  };
  await ratchet.click();
  await probability.click();
  await later.click();
  const after = {
    ratchet: (await ratchet.textContent())?.trim(),
    probability: (await probability.textContent())?.trim(),
    micro: (await micro.textContent())?.trim(),
  };
  check(before.ratchet === 'R1' && after.ratchet === 'R2', 'ratchet cycles 1x → 2x', `${before.ratchet} → ${after.ratchet}`);
  check(before.probability === '100%' && after.probability === '75%', 'probability cycles 100% → 75%', `${before.probability} → ${after.probability}`);
  check(before.micro === '0' && after.micro === '+1/8', 'the micro-timing readout shows the nudge', `${before.micro} → ${after.micro}`);

  await page.setViewportSize({ width: 1024, height: 800 });
  await page.waitForTimeout(200);
  check(await noOverflow(), 'the lane editor has no horizontal overflow at 1024 px');
  await page.setViewportSize({ width: 375, height: 720 });
  await page.waitForTimeout(200);

  /* ---------------- 2b. pad strum ---------------- */
  await page.locator(`${laneSection} button`).filter({ hasText: 'Close' }).first().click();
  await page.waitForTimeout(150);
  await openLane('ATMOS PAD');
  const padSection = 'section[aria-label="Atmos pad editor"]';
  await page.locator(padSection).waitFor({ state: 'visible', timeout: 10_000 });
  check(await noOverflow(), 'the pad editor has no horizontal overflow at 375 px');
  const strum = page.locator(`${padSection} button[aria-label$="chord strum"]`).first();
  const strumBefore = (await strum.textContent())?.trim();
  await strum.click();
  const strumAfter = (await strum.textContent())?.trim();
  check(strumBefore === 'str 0' && strumAfter === 'str 8', 'pad chord strum cycles 0 ms → 8 ms', `${strumBefore} → ${strumAfter}`);

  /* ---------------- 2c. groove + humanise ---------------- */
  const macro = page.locator('section[aria-label="Macro rack"]');
  const grooveSelect = macro.getByLabel('Groove template');
  const humanize = macro.getByLabel('Humanise amount');
  check(await grooveSelect.isVisible(), 'the groove selector is visible at 375 px');
  check(await humanize.isVisible(), 'the humanise slider is visible at 375 px');
  await grooveSelect.selectOption('mpc58');
  await humanize.evaluate((node) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(node, '40');
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(200);
  check((await grooveSelect.inputValue()) === 'mpc58', 'the groove selector reports MPC 58%');
  check((await humanize.inputValue()) === '40', 'the humanise slider reports 40%', await humanize.inputValue());

  /* ---------------- 2d. autosave round trip ---------------- */
  await page.waitForTimeout(1600);
  const storedRatchet = await storedValues('ratchet');
  const storedProbability = await storedValues('probability');
  const storedOffset = await storedValues('microOffset');
  const storedStrum = await storedValues('strumMs');
  check(storedRatchet.includes(2), 'the autosaved session stores ratchet 2', storedRatchet.join(','));
  check(storedProbability.includes(0.75), 'the autosaved session stores probability 0.75', storedProbability.join(','));
  check(storedOffset.includes(0.125), 'the autosaved session stores micro-timing +1/8 step', storedOffset.join(','));
  check(storedStrum.includes(8), 'the autosaved session stores pad strum 8 ms', storedStrum.join(','));
  const storedGroove = await page.evaluate(() => {
    const raw = window.localStorage.getItem('pulsedeck.session.v1');
    return raw ? raw.includes('"mpc58"') : false;
  });
  const storedHumanize = await storedValues('humanize');
  check(storedGroove, 'the autosaved session stores the MPC 58% groove');
  check(
    storedHumanize.some((value) => Math.abs(value - 0.4) < 1e-6),
    'the autosaved session stores 40% humanise',
    storedHumanize.join(','),
  );

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('section[aria-label="Instrument tracks"]', { timeout: 45_000 });
  await closeGhost();
  await openLane('LEAD HOOK');
  await page.locator(laneSection).waitFor({ state: 'visible', timeout: 10_000 });
  const reloadedRatchet = (await page.locator(`${laneSection} button[aria-label$="ratchet"]`).first().textContent())?.trim();
  const reloadedProbability = (await page.locator(`${laneSection} button[aria-label$="probability"]`).first().textContent())?.trim();
  check(reloadedRatchet === 'R2', 'ratchet survives reload', String(reloadedRatchet));
  check(reloadedProbability === '75%', 'probability survives reload', String(reloadedProbability));
  const reloadedGroove = await page
    .locator('section[aria-label="Macro rack"]')
    .getByLabel('Groove template')
    .inputValue();
  const reloadedHumanize = await page
    .locator('section[aria-label="Macro rack"]')
    .getByLabel('Humanise amount')
    .inputValue();
  check(reloadedGroove === 'mpc58', 'the groove survives reload', reloadedGroove);
  check(reloadedHumanize === '40', 'humanise survives reload', reloadedHumanize);

  /* ---------------- 2d. PianoRoll selection toggles ---------------- */
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(200);
  const tabs = (name) =>
    page.locator('nav button').filter({ hasText: new RegExp(`^${name}$`, 'i') }).first();

  await page.locator(`${laneSection} button`).filter({ hasText: 'Close' }).first().click();
  await tabs('Projects').click();
  await page.setInputFiles('input[aria-label="Import a Standard MIDI File"]', midiFixture);
  await page.waitForTimeout(700);
  await tabs('Studio').click();
  const rack = page.locator('section[aria-label="Instrument rack"]');
  await rack.waitFor({ state: 'visible', timeout: 20_000 });
  const editButtons = rack.getByRole('button', { name: 'Notes' });
  await editButtons.first().waitFor({ state: 'visible', timeout: 20_000 });
  await editButtons.first().click();
  const roll = page.locator('section[aria-label="Piano roll"]');
  await roll.waitFor({ state: 'visible', timeout: 15_000 });
  check(true, 'the piano roll opens from the instrument rack');

  // Imported notes sit off the 16th grid, so draw one on a grid cell and click
  // it again: the second click is the selection path a user takes.
  const empty = roll.locator('button[aria-pressed="false"]').nth(60);
  await empty.waitFor({ state: 'visible', timeout: 15_000 });
  const cellLabel = await empty.getAttribute('aria-label');
  const noteCell = roll.locator(`button[aria-label="${cellLabel}"]`);
  await noteCell.click();
  await page.waitForTimeout(200);
  await noteCell.click();
  await page.waitForTimeout(250);
  check(
    (await noteCell.getAttribute('aria-pressed')) === 'true',
    'a piano roll cell takes a note and can be selected',
    String(cellLabel),
  );

  const glide = roll.locator('button[aria-label="Toggle glide on the selection"]');
  const rollStrum = roll.locator('button[aria-label="Cycle chord strum on the selection"]');
  const rollProbability = roll.locator('button[aria-label="Cycle probability on the selection"]');
  const rollRatchet = roll.locator('button[aria-label="Cycle ratchet on the selection"]');
  for (const [label, locator] of [
    ['glide', glide],
    ['strum', rollStrum],
    ['probability', rollProbability],
    ['ratchet', rollRatchet],
  ]) {
    check((await locator.count()) > 0, `selection toggle "${label}" exists`);
  }

  const rollBox = await roll.boundingBox();
  check(
    rollBox !== null && rollBox.width <= 1440,
    'the piano roll fits the desktop viewport',
    rollBox ? `${rollBox.width.toFixed(0)}px` : 'no box',
  );
  check(await noOverflow(), 'the studio has no horizontal overflow at 1440 px with the piano roll');

  await glide.click();
  await rollStrum.click();
  await rollProbability.click();
  await rollRatchet.click();
  check((await glide.getAttribute('aria-pressed')) === 'true', 'glide toggle turns on');
  check((await rollStrum.textContent())?.trim() === 'Strum 8', 'strum toggle cycles 0 → 8 ms');
  check((await rollProbability.textContent())?.trim() === '75%', 'probability toggle cycles 100% → 75%');
  check((await rollRatchet.textContent())?.trim() === 'R2', 'ratchet toggle cycles 1x → 2x');

  await page.waitForTimeout(1600);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('section[aria-label="Instrument tracks"]', { timeout: 45_000 });
  await closeGhost();
  await page.locator('nav button').filter({ hasText: /^Studio$/i }).first().click();
  const rackAgain = page.locator('section[aria-label="Instrument rack"]');
  await rackAgain.waitFor({ state: 'visible', timeout: 20_000 });
  const editAgain = rackAgain.getByRole('button', { name: 'Notes' });
  await editAgain.first().waitFor({ state: 'visible', timeout: 20_000 });
  await editAgain.first().click();
  const rollAgain = page.locator('section[aria-label="Piano roll"]');
  await rollAgain.waitFor({ state: 'visible', timeout: 15_000 });
  await rollAgain.locator(`button[aria-label="${cellLabel}"]`).click();
  await page.waitForTimeout(250);
  const keptStrum = (await rollAgain.locator('button[aria-label="Cycle chord strum on the selection"]').textContent())?.trim();
  const keptProbability = (await rollAgain.locator('button[aria-label="Cycle probability on the selection"]').textContent())?.trim();
  const keptRatchet = (await rollAgain.locator('button[aria-label="Cycle ratchet on the selection"]').textContent())?.trim();
  check(keptStrum === 'Strum 8', 'piano roll strum survives reload', String(keptStrum));
  check(keptProbability === '75%', 'piano roll probability survives reload', String(keptProbability));
  check(keptRatchet === 'R2', 'piano roll ratchet survives reload', String(keptRatchet));

  /* ---------------- 2e. PianoRoll at 375 px ---------------- */
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 720 });
  await page.waitForTimeout(200);
  await editAgain.first().click();
  await rollAgain.waitFor({ state: 'visible', timeout: 15_000 });
  check(await noOverflow(), 'the studio has no horizontal overflow at 375 px with the piano roll');
  const narrowBox = await rollAgain.boundingBox();
  check(
    narrowBox !== null && narrowBox.width <= 375,
    'the piano roll fits 375 px without clipping',
    narrowBox ? `${narrowBox.width.toFixed(0)}px` : 'no box',
  );
  const toggleBox = await rollAgain
    .locator('button[aria-label="Cycle chord strum on the selection"]')
    .boundingBox();
  check(
    toggleBox !== null && toggleBox.x >= -1 && toggleBox.x + toggleBox.width <= 376,
    'the selection toggles stay inside 375 px',
    toggleBox ? `${toggleBox.x.toFixed(0)}…${(toggleBox.x + toggleBox.width).toFixed(0)}` : 'no box',
  );

  check(pageErrors.length === 0, 'no page errors during the run', pageErrors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await server.close();
}

if (failures > 0) {
  console.log(`\nworklet and tracker checks failed: ${failures}`);
  process.exit(1);
}
console.log('\nworklet and tracker checks passed');
