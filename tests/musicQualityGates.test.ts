/**
 * PulseDeck — Phase 10 optional: music-quality CI gates.
 *
 * Renders a real composed fixture headlessly, decodes the WAV back to PCM and
 * asserts musical/audio quality thresholds via `analyzeAudioMetrics`. Run in CI
 * with `npm run quality:ci` (also part of `npm test -- --unit-only`).
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { analyzeAudioMetrics } from '../src/audio/audioMetrics';
import { renderUniversalExport } from '../src/audio/wavExporter';
import { decodeWav } from '../src/audio/wavDecoder';
import { composeSong } from '../src/music/composer';
import { equal, ok as okRaw, run, test } from './harness';

const eq = <T,>(actual: T, expected: T, message = 'values are equal'): void =>
  equal(actual, expected, message);
const ok = (value: unknown, message = 'expected a truthy value'): void => okRaw(value, message);

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

test('[QUALITY] composed 4-bar house render passes loudness, peak, clipping and stereo gates', async () => {
  const composed = composeSong({ style: 'house', bars: 4, seed: 3 }).project;
  const rendered = await renderUniversalExport(composed, { seed: 7, headless: true });
  const bytes = new Uint8Array(await rendered.wav.arrayBuffer());
  ok(bytes.length > 100_000, 'WAV export contains a full arrangement');
  const decoded = decodeWav(bytes);
  ok(decoded.channels.length >= 1);
  const metrics = analyzeAudioMetrics(decoded.channels, decoded.sampleRate);

  eq(metrics.silence, false, 'render is audible');
  ok(metrics.durationSec >= 3, `duration ${metrics.durationSec}s should cover multiple bars`);
  eq(metrics.clippingSamples, 0, 'master limiter prevents clipped samples');
  ok(metrics.peakDb <= -0.05, `sample peak ${metrics.peakDb} dBFS stays below 0 dBFS`);
  ok(metrics.peakDb >= -24, `sample peak ${metrics.peakDb} dBFS is not overly quiet`);
  ok(
    metrics.integratedLufs !== null && metrics.integratedLufs > -32 && metrics.integratedLufs < -4,
    `integrated loudness ${metrics.integratedLufs} LUFS is in the musical window`,
  );
  ok(metrics.rmsDb > -40 && metrics.rmsDb < -6, `RMS ${metrics.rmsDb} dBFS is healthy`);
  ok(
    metrics.stereoCorrelation > -0.35 && metrics.stereoCorrelation <= 1,
    `stereo correlation ${metrics.stereoCorrelation} avoids phase cancellation`,
  );
  ok(metrics.stereoWidth >= 0 && metrics.stereoWidth <= 2);
  ok(metrics.crestFactorDb > 0 && metrics.crestFactorDb < 30, `crest factor ${metrics.crestFactorDb} dB is musical`);
});

test('[QUALITY] composition is deterministic for the same brief and seed', () => {
  const first = composeSong({ style: 'house', bars: 4, seed: 3 }).project;
  const second = composeSong({ style: 'house', bars: 4, seed: 3 }).project;
  eq(
    JSON.stringify(first.tracks.map((track) => track.notes)),
    JSON.stringify(second.tracks.map((track) => track.notes)),
    'same seed yields identical notes',
  );
  ok(
    first.tracks.filter((track) => track.notes.length > 0).length >= 2,
    'the composition carries melody/rhythm material across multiple tracks',
  );
});

void run();
