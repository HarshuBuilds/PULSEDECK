/**
 * v3.10 — real-browser checks for the four follow-up surfaces that need audio
 * hardware or browser codecs:
 *
 *   • MIDI import      — the committed .mid fixture imports through Projects
 *                        and its named tracks appear in the instrument rack.
 *   • Reference track  — the generated C-major WAV produces a sane BPM, key and
 *                        non-empty energy shape, and "Match" changes the deck.
 *   • Mic take         — Chromium's fake microphone records a take, the take is
 *                        listed with a player, and its decoded duration is real.
 *   • Opus export      — the browser encoder turns a real WAV into a WebM/Opus
 *                        blob that decodes back to non-zero audio.
 *
 * Run directly (`npm run e2e:followups`) or from `npm test`.
 */

import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { ensureBrowserDeps } from '../../scripts/browser-libs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const midiFixture = join(root, 'tests', 'fixtures', 'midi', 'import-groove.mid');
const wavFixture = join(root, 'tests', 'fixtures', 'audio', 'reference-c-major.wav');
const work = join(root, '.tmp', 'followups-e2e');
mkdirSync(work, { recursive: true });

if (!existsSync(midiFixture) || !existsSync(wavFixture)) {
  throw new Error('run `node scripts/fixtures-followups.mjs` first');
}

const deps = await ensureBrowserDeps();
if (!deps.ok) throw new Error(`browser dependencies unavailable: ${deps.error ?? 'unknown error'}`);

let failures = 0;
function check(condition, label, detail = '') {
  if (condition) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const server = await createServer({
  root,
  logLevel: 'error',
  server: {
    host: '127.0.0.1',
    port: 5201,
    strictPort: false,
    watch: { ignored: ['**/.tmp/**', '**/.cache/**'] },
  },
});
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (!url) throw new Error('vite did not report a local URL');
console.log(`e2e-followups · ${url}`);

// A fake microphone keeps the test independent of the host's audio hardware.
const browser = await chromium.launch({
  args: [
    '--use-gl=swiftshader',
    '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${wavFixture}`,
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['microphone'], { origin: url });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(message.text());
});

const tabs = (name) =>
  page.locator('nav button').filter({ hasText: new RegExp(`^${name}$`, 'i') }).first();

try {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  check(Boolean(response?.ok()), 'studio document is served', String(response?.status()));
  await page.waitForSelector('section[aria-label="Instrument rack"]', { timeout: 45_000 });

  /* ---------------- MIDI import ---------------- */
  await tabs('projects').click();
  const midiInput = page.locator('input[aria-label="Import a Standard MIDI File"]');
  await midiInput.setInputFiles(midiFixture);
  await page.waitForTimeout(600);
  await tabs('studio').click();
  const rackText = () =>
    page.locator('section[aria-label="Instrument rack"]').textContent().then((text) => text ?? '');
  await page.waitForFunction(
    (source) => new RegExp(source).test(document.querySelector('section[aria-label="Instrument rack"]')?.textContent ?? ''),
    'SUB BASS',
    { timeout: 15_000 },
  );
  const importedRack = await rackText();
  check(/SUB BASS/i.test(importedRack), 'MIDI bass track appears in the rack');
  check(/CHORDS/i.test(importedRack), 'MIDI chord track appears in the rack');

  /* ---------------- reference track ---------------- */
  await tabs('projects').click();
  await page.setInputFiles('input[aria-label="Load a reference audio file"]', wavFixture);
  const referenceCard = page.locator('section[aria-label="Reference track"]');
  await page.waitForFunction(
    () => /BPM/.test(document.querySelector('section[aria-label="Reference track"]')?.textContent ?? ''),
    undefined,
    { timeout: 30_000 },
  );
  const referenceText = (await referenceCard.textContent()) ?? '';
  const bpmMatch = referenceText.match(/(\d+(?:\.\d+)?)\s*BPM/i);
  const bpm = bpmMatch ? Number(bpmMatch[1]) : 0;
  check(Math.abs(bpm - 120) <= 4, 'reference WAV estimates about 120 BPM', `${bpm} BPM`);
  check(/C major|A minor/i.test(referenceText), 'reference key is C major or A minor', referenceText.slice(0, 120));
  const energyBars = await referenceCard.locator('[aria-label="Reference energy shape"] span').count();
  check(energyBars === 8, 'reference energy shape has eight slices', `${energyBars}`);
  const matchButton = referenceCard.getByRole('button', { name: /Match tempo & key/i });
  if (await matchButton.count()) {
    await matchButton.click();
    await page.waitForTimeout(500);
    const tempoNow = await page
      .locator('[role="slider"][aria-label="Tempo"]')
      .first()
      .getAttribute('aria-valuenow');
    check(
      Math.abs(Number(tempoNow) - Math.round(bpm)) <= 1,
      'Match applies the estimated tempo to the deck',
      `deck ${tempoNow} BPM, estimate ${bpm} BPM`,
    );
  }

  /* ---------------- mic take ---------------- */
  await tabs('mixer').click();
  const mic = page.locator('section[aria-label="Microphone recorder"]');
  await mic.getByRole('button', { name: /^Record$/i }).click();
  await page.waitForTimeout(2200);
  const downloadPromise = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
  await mic.getByRole('button', { name: /Stop & save/i }).click();
  const takeList = mic.locator('ul[aria-label="Recorded takes"] li');
  await takeList.first().waitFor({ state: 'visible', timeout: 20_000 });
  const takeCount = await takeList.count();
  check(takeCount === 1, 'the take is listed after recording', `${takeCount} rows`);

  const takeAudio = mic.locator('audio[aria-label^="Play take"]').first();
  await takeAudio.waitFor({ state: 'attached', timeout: 10_000 });
  const decodedDuration = await takeAudio.evaluate(async (element) => {
    const audio = element;
    if (!Number.isFinite(audio.duration) || audio.duration === 0) {
      await new Promise((resolve) => {
        audio.addEventListener('loadedmetadata', resolve, { once: true });
        audio.load();
        setTimeout(resolve, 4000);
      });
    }
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    // Fall back to decoding the blob, which proves the take carries audio.
    const response = await fetch(audio.src);
    const buffer = await response.arrayBuffer();
    const ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(buffer);
    return decoded.duration;
  });
  check(decodedDuration > 0.5, 'the listed take is playable audio with a real duration', `${decodedDuration}s`);

  await mic.getByRole('button', { name: /Download take/i }).first().click();
  const download = await downloadPromise;
  if (download) {
    const saved = join(work, 'mic-take.webm');
    await download.saveAs(saved);
    const size = statSync(saved).size;
    check(size > 1000, 'the take downloads as a non-empty file', `${size} bytes`);
  } else {
    check(false, 'the take downloads as a non-empty file', 'no download event');
  }

  /* ---------------- compressed export ---------------- */
  const compressed = await page.evaluate(async () => {
    const { encodeCompressedFromWav } = await import('/src/audio/compressedExport.ts');
    const sampleRate = 16_000;
    const seconds = 0.9;
    const frames = Math.floor(sampleRate * seconds);
    const buffer = new ArrayBuffer(44 + frames * 2);
    const view = new DataView(buffer);
    const ascii = (offset, text) => {
      for (let index = 0; index < text.length; index += 1) {
        view.setUint8(offset + index, text.charCodeAt(index));
      }
    };
    ascii(0, 'RIFF');
    view.setUint32(4, 36 + frames * 2, true);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, 'data');
    view.setUint32(40, frames * 2, true);
    for (let index = 0; index < frames; index += 1) {
      const value = Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 0.5;
      view.setInt16(44 + index * 2, Math.round(value * 0x7fff), true);
    }
    const wav = new Blob([buffer], { type: 'audio/wav' });
    const encoded = await encodeCompressedFromWav(wav);
    const bytes = await encoded.blob.arrayBuffer();
    const ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(bytes.slice(0));
    await ctx.close();
    return { size: encoded.blob.size, type: encoded.blob.type, mime: encoded.mime, duration: decoded.duration };
  });
  check(compressed.size > 1000, 'compressed export produces a non-empty file', `${compressed.size} bytes`);
  check(/webm|ogg/i.test(compressed.mime), 'compressed export uses an Opus container', compressed.mime);
  check(compressed.duration > 0.5, 'the compressed file decodes to real audio', `${compressed.duration.toFixed(2)}s`);

  const relevantErrors = pageErrors.filter(
    (message) => !/favicon|ERR_INTERNET|AudioContext was not allowed/i.test(message),
  );
  check(relevantErrors.length === 0, 'no page errors during the follow-up run', relevantErrors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  await server.close();
}

console.log(failures === 0 ? '\nfollow-up browser checks passed' : `\n${failures} follow-up browser checks failed`);
if (failures > 0) process.exitCode = 1;
