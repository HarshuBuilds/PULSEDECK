/**
 * PulseDeck — agentic Phase 1: audio metrics, level-matched A/B, audio ears
 * and the measure tool. Pure math runs on synthetic tones; the measure tool
 * runs a real headless render of a small composed project.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeAudioMetrics } from '../src/audio/audioMetrics';
import {
  computeLevelMatch,
  describeLevelMatch,
  LEVEL_MATCH_MAX_DB,
  LEVEL_MATCH_MIN_DB,
  trimGain,
} from '../src/audio/levelMatch';
import {
  audioRepeatSimilarity,
  detectSilentBars,
  findMaskingPairs,
  noteAudibility,
  stemPresenceDb,
  toneLevelDb,
} from '../src/audio/audioAudit';
import { composeSong } from '../src/music/composer';
import { measureTool, projectSnapshotHash } from '../server/tools';
import { saveSongFile } from '../server/songFiles';
import { equal, ok, run, test } from './harness';

const SR = 48_000;

function sine(freq: number, seconds: number, amplitude = 1, phase = 0): Float32Array {
  const frames = Math.round(seconds * SR);
  const data = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    data[index] = Math.sin((2 * Math.PI * freq * index) / SR + phase) * amplitude;
  }
  return data;
}

function noise(seconds: number, amplitude: number, seed = 1): Float32Array {
  const frames = Math.round(seconds * SR);
  const data = new Float32Array(frames);
  let state = seed >>> 0;
  for (let index = 0; index < frames; index += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[index] = ((state / 4294967296) * 2 - 1) * amplitude;
  }
  return data;
}

test('[V3.18] metrics read peak, rms, headroom, crest and clipping from PCM', () => {
  const tone = sine(1000, 0.5, 0.5);
  const metrics = analyzeAudioMetrics([tone, tone], SR);
  ok(Math.abs(metrics.samplePeak - 0.5) < 0.01, 'sample peak is 0.5');
  ok(metrics.peakDb < -5 && metrics.peakDb > -7, 'peak dBFS near -6');
  ok(metrics.rmsDb < metrics.peakDb, 'RMS is below the peak');
  ok(metrics.crestFactorDb > 0, 'crest factor is positive');
  ok(metrics.headroomDb > 5, 'headroom reports the space to 0 dBFS');
  equal(metrics.clippingSamples, 0, 'clean tone does not clip');
  equal(metrics.stereoCorrelation, 1, 'identical channels correlate at +1');
  equal(metrics.stereoWidth, 0, 'identical channels have zero width');
  ok(metrics.integratedLufs !== null, 'integrated loudness is finite');
  equal(metrics.silence, false, 'audio is not silent');

  const clipped = new Float32Array(1000).fill(1.2);
  const hot = analyzeAudioMetrics([clipped], SR);
  ok(hot.clippingSamples >= 1000, 'over-unity samples count as clipping');
  ok(hot.headroomDb === 0, 'headroom bottoms out at zero');

  const silent = analyzeAudioMetrics([new Float32Array(1000)], SR);
  equal(silent.silence, true, 'empty signal reports silence');
  equal(silent.integratedLufs, null, 'silence loudness is null rather than -Infinity');
});

test('[V3.18] stereo correlation and width react to out-of-phase content', () => {
  const left = sine(440, 0.5, 0.5);
  const right = new Float32Array(left.length).map((_, index) => -left[index]!);
  const inverted = analyzeAudioMetrics([left, right], SR);
  ok(inverted.stereoCorrelation < -0.99, 'inverted channels correlate at -1');
  ok(inverted.stereoWidth > 0.5, 'side energy reads as width');

  const quietRight = new Float32Array(left.length).map((_, index) => left[index]! * 0.3);
  const wide = analyzeAudioMetrics([left, quietRight], SR);
  ok(wide.stereoCorrelation > 0.9, 'mostly-identical channels stay highly correlated');
  ok(wide.stereoWidth > 0 && wide.stereoWidth < inverted.stereoWidth, 'narrower than fully out of phase');
});

test('[V3.18] level match trims the monitor side, clamps and skips silence', () => {
  const match = computeLevelMatch(-18, -14);
  equal(match.matched, true, 'two loud renders match');
  equal(match.trimDb, 4, 'source is lifted to the target');
  equal(match.clamped, false, '4 dB is inside the clamp');
  ok(Math.abs(trimGain(6) - 1.995) < 0.01, 'trim gain converts dB to linear');

  const clamped = computeLevelMatch(-60 + 10, 12);
  equal(clamped.matched, true, 'extreme loudness still matches');
  equal(clamped.trimDb, LEVEL_MATCH_MAX_DB, 'trim clamps at +12');
  equal(clamped.clamped, true, 'clamp is reported');

  const low = computeLevelMatch(0, -80);
  equal(low.matched, false, 'silent side skips matching');
  equal(low.trimDb, 0, 'unmatched trim is zero');

  const floor = computeLevelMatch(-70, -20);
  equal(floor.matched, false, 'below-floor side skips matching');
  equal(floor.reason, 'below-floor', 'reason names the floor guard');

  const silent = computeLevelMatch(null, -14);
  equal(silent.matched, false, 'null loudness skips matching');
  equal(describeLevelMatch(clamped), 'Matched +12.0 dB', 'label shows the matched trim');
  equal(describeLevelMatch(silent), 'Raw (no match)', 'label says raw when skipped');
  equal(LEVEL_MATCH_MIN_DB, -24, 'min clamp constant is -24');
});

test('[V3.18] tone detection finds A440 and note audibility flags detuned/masked notes', () => {
  const tone = sine(440, 0.5, 0.5);
  ok(toneLevelDb(tone, SR, 440) > -10, 'A440 reads near its amplitude');
  ok(toneLevelDb(tone, SR, 660) < -30, 'an unrelated pitch stays quiet');

  const cleanMix = sine(440, 0.5, 0.25);
  const audible = noteAudibility(
    [{ id: 'a4', pitch: 69, startSec: 0, durationSec: 0.4 }],
    tone,
    cleanMix,
    SR,
  );
  equal(audible[0]!.heard, true, 'A440 is heard in a clean mix');
  equal(audible[0]!.status, 'audible', 'status is audible');

  const detunedStem = sine(415.3, 0.5, 0.5);
  const detuned = noteAudibility(
    [{ pitch: 69, startSec: 0, durationSec: 0.4 }],
    detunedStem,
    detunedStem,
    SR,
  );
  equal(detuned[0]!.heard, false, 'a detuned render is not heard as the written pitch');
  equal(detuned[0]!.status, 'detuned', 'status names the detune');

  const loudNoise = noise(0.5, 0.6, 7);
  const masked = noteAudibility(
    [{ pitch: 69, startSec: 0, durationSec: 0.4 }],
    tone,
    loudNoise,
    SR,
  );
  equal(masked[0]!.heard, false, 'a note buried in noise is flagged');
  equal(masked[0]!.status, 'masked', 'status names masking');
});

test('[V3.18] stems, silent bars and repeat similarity measure the render', () => {
  const a = sine(220, 0.5, 0.4);
  const b = noise(0.5, 0.2, 3);
  const presence = stemPresenceDb(a, a, SR);
  ok(Math.abs(presence) < 0.1, 'a stem equal to the mix reads about 0 dB');
  const pairs = findMaskingPairs(
    [
      { channelId: 'a', samples: a },
      { channelId: 'b', samples: a },
      { channelId: 'c', samples: b },
    ],
    SR,
  );
  ok(pairs.some((pair) => pair.a === 'a' && pair.b === 'b'), 'identical stems mask each other');

  const bars = 4;
  const barSec = 0.25;
  const pattern = new Float32Array(Math.round(bars * barSec * SR));
  const firstBar = sine(440, barSec, 0.4);
  pattern.set(firstBar, 0);
  pattern.set(firstBar, Math.round(2 * barSec * SR));
  const silent = detectSilentBars(pattern, SR, barSec, bars);
  ok(silent.some((bar) => bar.bar === 1), 'empty bar 2 is reported silent');
  ok(!silent.some((bar) => bar.bar === 0), 'sounding bar 1 is not silent');

  const tiled = new Float32Array(Math.round(4 * barSec * SR));
  for (let bar = 0; bar < 4; bar += 1) tiled.set(firstBar, Math.round(bar * barSec * SR));
  const tiledSimilarity = audioRepeatSimilarity(tiled, SR, barSec, 4);
  const varied = new Float32Array(Math.round(4 * barSec * SR));
  varied.set(firstBar, 0);
  varied.set(sine(880, barSec, 0.4), Math.round(barSec * SR));
  varied.set(firstBar, Math.round(2 * barSec * SR));
  varied.set(sine(220, barSec, 0.4), Math.round(3 * barSec * SR));
  const variedSimilarity = audioRepeatSimilarity(varied, SR, barSec, 4);
  ok(tiledSimilarity > 0.95, 'tiled bars look identical');
  ok(variedSimilarity < tiledSimilarity, 'varied bars are less similar');
});

test('[V3.18] measure tool is deterministic, non-mutating and returns a snapshot hash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pulsedeck-measure-'));
  try {
    const project = composeSong({ style: 'jazz', bars: 4, seed: 31 }).project;
    project.tracks = project.tracks.map((channel) => ({ ...channel }));
    const before = JSON.stringify(project);
    ok(/^[0-9a-f]{16}$/.test(projectSnapshotHash(project)), 'snapshot hash is a 16-hex digest');

    const report = (await measureTool({ project, seed: 31 })) as {
      ok: boolean;
      snapshotHash: string;
      metrics: { integratedLufs: number | null; samplePeak: number; stereoWidth: number };
      pins: unknown[];
    };
    equal(report.ok, true, 'measure succeeds');
    ok(/^[0-9a-f]{16}$/.test(report.snapshotHash), 'report carries the measured snapshot hash');
    ok(report.metrics.integratedLufs !== null, 'metrics include integrated loudness');
    ok(report.metrics.samplePeak > 0, 'metrics include a real peak');
    ok(Array.isArray(report.pins), 'Mix Doctor pins are listed');
    equal(JSON.stringify(project), before, 'measuring does not mutate the project');

    const again = (await measureTool({ project, seed: 31 })) as typeof report;
    equal(again.snapshotHash, report.snapshotHash, 'snapshot hash is deterministic');
    equal(again.metrics.integratedLufs, report.metrics.integratedLufs, 'metrics are deterministic');
    equal(again.metrics.samplePeak, report.metrics.samplePeak, 'peak is deterministic');

    const saved = await saveSongFile(project, {
      id: 'measure-fixture',
      seed: 31,
      path: join(dir, 'measure.json'),
    });
    const viaPath = (await measureTool({ song: saved.path, seed: 31 })) as typeof report;
    equal(viaPath.metrics.integratedLufs, report.metrics.integratedLufs, 'parity across inputs');
    equal(viaPath.metrics.samplePeak, report.metrics.samplePeak, 'peak parity across inputs');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

void run();
