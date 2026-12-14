/**
 * PulseDeck v3.14 — export cast contract.
 *
 * What these prove, with no browser:
 *
 *   • `renderSongExport` refuses dynamic channels without a section cast, so a
 *     caller can never silently bounce a channel the arrangement muted;
 *   • a cast with the wrong section count is refused for the same reason;
 *   • the document wrapper (`renderUniversalExport`) still renders, because it
 *     derives the cast from the document itself.
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { composeSong } from '../src/music/composer';
import { STARTER_PRESETS } from '../src/music/presets';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { sectionActivity } from '../src/audio/sectionCasting';
import { renderSongExport, renderUniversalExport } from '../src/audio/wavExporter';
import { dynamicChannels } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

test('[V3.14] dynamic channels without a cast are refused', async () => {
  const composed = composeSong({ style: 'jazz', bars: 4, seed: 31 }).project;
  const channels = dynamicChannels(composed);
  ok(channels.length > 0, 'the composed song carries dynamic channels');

  let refused = '';
  try {
    await renderSongExport(projectToLegacy(composed), {
      seed: 7,
      headless: true,
      dynamicChannels: channels,
    });
  } catch (cause) {
    refused = cause instanceof Error ? cause.message : String(cause);
  }
  ok(refused.includes('sectionActivity'), `expected a cast refusal, got: ${refused}`);
});

test('[V3.14] a cast with the wrong section count is refused', async () => {
  const composed = composeSong({ style: 'jazz', bars: 4, seed: 31 }).project;
  const channels = dynamicChannels(composed);

  let refused = '';
  try {
    await renderSongExport(projectToLegacy(composed), {
      seed: 7,
      headless: true,
      dynamicChannels: channels,
      sectionActivity: [],
    });
  } catch (cause) {
    refused = cause instanceof Error ? cause.message : String(cause);
  }
  ok(refused.includes('rows'), `expected a row-count refusal, got: ${refused}`);
});

test('[V3.14] the document wrapper derives the cast and renders', async () => {
  (globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
    EngineOfflineAudioContext;

  const universal = migrateProject(STARTER_PRESETS[0]!.project).project;
  const explicit = await renderSongExport(projectToLegacy(universal), {
    persona: universal.metadata.persona,
    seed: 3,
    headless: true,
    timeSignature: universal.musical.timeSignature,
    dynamicChannels: dynamicChannels(universal),
    sectionActivity: sectionActivity(universal),
  });
  const native = await renderUniversalExport(universal, { seed: 3, headless: true });

  const [a, b] = [
    new Uint8Array(await native.wav.arrayBuffer()),
    new Uint8Array(await explicit.wav.arrayBuffer()),
  ];
  equal(b.length, a.length, 'both exports have the same byte length');
  equal(native.beats.drops.length, universal.sections.length, 'one drop cue per block');
  ok(native.durationSec > 0, 'the wrapper export reports a musical length');
});

void run();
