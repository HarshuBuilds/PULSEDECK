/**
 * PulseDeck — agentic Phase 7: spatial / 8D core, presets, action and
 * byte-identical off behaviour.
 */

import {
  SPATIAL_PRESETS,
  normalizeSpatialConfig,
  spatialOf,
  type SpatialConfig,
  type UniversalProject,
} from '../src/types/universal';
import {
  orbitAzimuthAt,
  processSpatialBlock,
  spatialItdSamples,
  spatialOrbitPhase,
  stageOrbitPhase,
} from '../src/audio/spatialCore';
import { normalizeAction } from '../src/agent/actions';
import { applyActions, createSession } from '../src/agent/session';
import { migrateProject } from '../src/state/migrations';
import { renderUniversalExport } from '../src/audio/wavExporter';
import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { equal, notEqual, ok, run, test } from './harness';

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

const SAMPLE_RATE = 44100;

function sine(frames: number, hz: number): Float32Array<ArrayBuffer> {
  const data = new Float32Array(new ArrayBuffer(frames * 4));
  for (let index = 0; index < frames; index += 1) {
    data[index] = Math.sin((2 * Math.PI * hz * index) / SAMPLE_RATE) * 0.6;
  }
  return data;
}

function rms(data: Float32Array | readonly number[]): number {
  let sum = 0;
  for (let index = 0; index < data.length; index += 1) sum += Number(data[index] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, data.length));
}

const baseConfig: SpatialConfig = {
  mode: 'spatial',
  azimuthDeg: 0,
  width: 1,
  depth: 0,
  crossfeed: 0,
  orbitRateHz: 0,
  orbitPattern: 'circle',
  bassMono: 0,
  syncToStage: false,
};

test('[V3.23] spatial presets and normaliser clamp and stay neutral when off', () => {
  equal(spatialOf({}), null, 'absent spatial is off');
  equal(spatialOf({ spatial: { ...baseConfig, mode: 'off' } }), null, 'mode off is inactive');
  equal(normalizeSpatialConfig({ azimuthDeg: 999, width: 99, depth: -5, crossfeed: 9, orbitRateHz: 50, bassMono: 9999, mode: 'spatial' })!.azimuthDeg, 90, 'azimuth clamps');
  const clamped = normalizeSpatialConfig({ azimuthDeg: 10, width: 99, depth: -5, crossfeed: 9, orbitRateHz: 50, bassMono: 9999, mode: 'hall' })!;
  equal(clamped.width, 2, 'width clamps to 2');
  equal(clamped.depth, 0, 'depth clamps low');
  equal(clamped.crossfeed, 1, 'crossfeed clamps');
  equal(clamped.orbitRateHz, 2, 'orbit rate clamps');
  equal(clamped.bassMono, 400, 'bass mono clamps');
  ok(SPATIAL_PRESETS['spatial-3d'] && SPATIAL_PRESETS['concert-hall-3d'] && SPATIAL_PRESETS['audiophile-crossfeed'] && SPATIAL_PRESETS['orbit-8d'], 'all presets exist');
  equal(SPATIAL_PRESETS['off']!.mode, 'off', 'off preset is off');
});

test('[V3.23] AudTato invariants: off passthrough, ILD, ITD, crossfeed and sanitisation', () => {
  const frames = 2048;
  const tone = sine(frames, 440);
  const off = processSpatialBlock(tone, tone, SAMPLE_RATE, { ...baseConfig, mode: 'off' });
  equal(Array.from(off.left), Array.from(tone), 'off left is bit-exact');
  equal(Array.from(off.right), Array.from(tone), 'off right is bit-exact');

  const right = processSpatialBlock(tone, tone, SAMPLE_RATE, { ...baseConfig, azimuthDeg: 90 });
  const leftRms = rms(right.left.slice(400));
  const rightRms = rms(right.right.slice(400));
  ok(rightRms > leftRms * 2, 'source at +90° is much louder on the right (ILD)');

  const itd = spatialItdSamples(90, SAMPLE_RATE);
  ok(itd > 28 && itd < 34, `90° ITD is about 31 samples (got ${itd.toFixed(2)})`);
  const impulseL = new Float32Array(new ArrayBuffer(frames * 4));
  const impulseR = new Float32Array(new ArrayBuffer(frames * 4));
  impulseL[100] = 1;
  impulseR[100] = 1;
  const delayed = processSpatialBlock(impulseL, impulseR, SAMPLE_RATE, { ...baseConfig, azimuthDeg: 75 });
  const itd75 = spatialItdSamples(75, SAMPLE_RATE);
  let peakL = 0;
  let peakR = 0;
  for (let index = 0; index < frames; index += 1) {
    if ((delayed.left[index] ?? 0) > (delayed.left[peakL] ?? 0)) peakL = index;
    if ((delayed.right[index] ?? 0) > (delayed.right[peakR] ?? 0)) peakR = index;
  }
  const measuredItd = peakL - peakR;
  ok(measuredItd > 0, 'far-ear peak is delayed relative to near ear');
  ok(Math.abs(measuredItd - Math.round(itd75)) <= 3, `far-ear delay matches ITD at 75° (got ${measuredItd}, expected ${itd75.toFixed(1)})`);

  const inputEnergy = rms(tone);
  const crossed = processSpatialBlock(tone, sine(frames, 660), SAMPLE_RATE, {
    ...baseConfig,
    mode: 'crossfeed',
    crossfeed: 0.35,
  });
  const outEnergy = Math.sqrt((rms(crossed.left) ** 2 + rms(crossed.right) ** 2) / 2);
  const inEnergy = Math.sqrt((inputEnergy ** 2 + rms(sine(frames, 660)) ** 2) / 2);
  ok(Math.abs(outEnergy - inEnergy) / inEnergy < 0.15, 'crossfeed roughly preserves level');

  const dirtyL = new Float32Array([NaN, Infinity, -Infinity, 0.5, 0.2]);
  const dirtyR = new Float32Array([Infinity, 0.2, NaN, -Infinity, 0.4]);
  const clean = processSpatialBlock(dirtyL, dirtyR, SAMPLE_RATE, { ...baseConfig, depth: 0.4, crossfeed: 0.2 });
  ok(Array.from(clean.left).every(Number.isFinite), 'non-finite left sanitised');
  ok(Array.from(clean.right).every(Number.isFinite), 'non-finite right sanitised');
});

test('[V3.23] orbit sweeps both sides and stage-sync phase matches musical time', () => {
  const orbit: SpatialConfig = {
    ...baseConfig,
    mode: 'orbit',
    orbitRateHz: 1,
    width: 1,
    azimuthDeg: 0,
    syncToStage: true,
  };
  // 120 bpm: 0.5 beat = 0.25 s (quarter cycle, +90°), 1.5 beats = 0.75 s (−90°).
  ok(orbitAzimuthAt(orbit, 0.5, 120) > 80, 'orbit swings right');
  ok(orbitAzimuthAt(orbit, 1.5, 120) < -80, 'orbit swings left');
  equal(spatialOrbitPhase(2, 120, 0.5), stageOrbitPhase(1, 0.5), 'stage and audio phases are equal at the same musical time');
  const synced = orbitAzimuthAt(orbit, 0, 120, stageOrbitPhase(0.25, 1));
  ok(synced > 80, 'synced stage phase drives the audible orbit');

  for (const pattern of ['circle', 'figure8', 'pendulum', 'spiral'] as const) {
    const config = { ...orbit, orbitPattern: pattern };
    const values = [0.25, 0.75, 1.25, 1.75].map((beats) => orbitAzimuthAt(config, beats, 120));
    ok(values.some((value) => value > 10) && values.some((value) => value < -10), `${pattern} pattern sweeps both sides`);
    ok(values.every((value) => value >= -90 && value <= 90), `${pattern} azimuth stays bounded`);
  }

  const frames = 8192;
  const tone = sine(frames, 330);
  const wide = processSpatialBlock(tone, tone, SAMPLE_RATE, { ...baseConfig, width: 1.8 });
  const narrow = processSpatialBlock(tone, sine(frames, 660), SAMPLE_RATE, { ...baseConfig, width: 1.8 });
  equal(Array.from(wide.left), Array.from(tone), 'mono input stays equal power at center');
  notEqual(Array.from(narrow.left), Array.from(narrow.right), 'width changes stereo image');
});

test('[V3.23] set_spatial validates, applies, clears and survives migration', () => {
  const preset = normalizeAction({ type: 'set_spatial', preset: 'orbit-8d' });
  equal(preset.type === 'set_spatial' && preset.preset, 'orbit-8d', 'preset action passes through');
  const clamped = normalizeAction({ type: 'set_spatial', azimuthDeg: 500, width: -2, bassMono: 9999 });
  equal(clamped.type === 'set_spatial' && clamped.azimuthDeg, 90, 'azimuth clamps in action');
  equal(clamped.type === 'set_spatial' && clamped.width, 0, 'width clamps in action');
  equal(clamped.type === 'set_spatial' && clamped.bassMono, 400, 'bass mono clamps in action');
  let rejected = 0;
  for (const bad of [
    { type: 'set_spatial' },
    { type: 'set_spatial', preset: 'nope' },
    { type: 'set_spatial', mode: 'warp' },
    { type: 'set_spatial', orbitPattern: 'spiral-out' },
    { type: 'set_spatial', width: 'wide' },
  ]) {
    try {
      normalizeAction(bad);
    } catch {
      rejected += 1;
    }
  }
  equal(rejected, 5, 'invalid spatial actions are rejected');

  const project: UniversalProject = migrateProject(
    {
      schemaVersion: 2,
      id: 'spatial-test',
      title: 'SPATIAL TEST',
      musical: { bpm: 120, timeSignature: '4/4', key: 'C', scale: 'C_minor', swing: 0 },
      tracks: [
        {
          id: 'ch',
          name: 'LEAD',
          instrumentId: 'rhodes',
          category: 'keys',
          role: 'melody',
          volume: 1,
          pan: 0,
          reverbSend: 0.2,
          sidechainAmount: 0,
          mute: false,
          solo: false,
          notes: [],
          steps: [],
          loopTicks: 3840,
          instrumentSettings: { backend: 'procedural', voice: 'pad' },
          order: 0,
        },
      ],
      sections: [{ id: 's1', name: 'A', bars: 1, activeTrackIds: ['ch'], filterTargetHz: 18000, driveTarget: 0 }],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;

  const session = createSession();
  applyActions(session, [{ type: 'load_project', project }]);
  applyActions(session, [{ type: 'set_spatial', preset: 'orbit-8d' }]);
  equal(session.universal.spatial?.preset, 'orbit-8d', 'preset lands on project');
  equal(session.universal.spatial?.syncToStage, true, 'orbit preset syncs to stage');
  applyActions(session, [{ type: 'set_spatial', azimuthDeg: -45, orbitRateHz: 0.5 }]);
  equal(session.universal.spatial?.azimuthDeg, -45, 'param patch updates azimuth');
  equal(session.universal.spatial?.mode, 'orbit', 'param patch keeps existing mode');

  const migrated = migrateProject(JSON.parse(JSON.stringify(session.universal)), { source: 'test' }).project;
  equal(migrated.spatial?.azimuthDeg, -45, 'spatial survives save/load');
  equal(migrated.spatial?.mode, 'orbit', 'spatial mode survives save/load');

  applyActions(session, [{ type: 'set_spatial', clear: true }]);
  equal(session.universal.spatial, undefined, 'clear removes spatial');
});

test('[V3.23] spatial off keeps export bytes identical', async () => {
  const base: UniversalProject = migrateProject(
    {
      schemaVersion: 2,
      id: 'spatial-export',
      title: 'EXPORT TEST',
      musical: { bpm: 110, timeSignature: '4/4', key: 'C', scale: 'C_minor', swing: 0 },
      tracks: [
        {
          id: 'ch',
          name: 'LEAD',
          instrumentId: 'rhodes',
          category: 'keys',
          role: 'melody',
          volume: 0.8,
          pan: 0,
          reverbSend: 0.2,
          sidechainAmount: 0,
          mute: false,
          solo: false,
          notes: [
            { id: 'n1', tick: 0, duration: 480, pitch: [60], velocity: [0.8] },
            { id: 'n2', tick: 960, duration: 480, pitch: [64], velocity: [0.8] },
          ],
          steps: [],
          loopTicks: 3840,
          instrumentSettings: { backend: 'procedural', voice: 'pad' },
          order: 0,
        },
      ],
      sections: [{ id: 's1', name: 'A', bars: 1, activeTrackIds: ['ch'], filterTargetHz: 18000, driveTarget: 0 }],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;
  const options = { seed: 9, headless: true, transitions: false, normalizeLufs: null, dryStem: false };
  const bytesOf = async (project: UniversalProject): Promise<Uint8Array> => {
    const rendered = await renderUniversalExport(project, options as never);
    return new Uint8Array(await rendered.wav.arrayBuffer());
  };
  const without = await bytesOf(base);
  const offProject: UniversalProject = { ...base, spatial: { ...baseConfig, mode: 'off' } };
  const withOff = await bytesOf(offProject);
  equal(withOff.length, without.length, 'off spatial keeps export length');
  let same = true;
  for (let index = 0; index < without.length; index += 1) {
    if (without[index] !== withOff[index]) {
      same = false;
      break;
    }
  }
  ok(same, 'off spatial keeps the WAV bytes identical');

  const active: UniversalProject = {
    ...base,
    spatial: { ...baseConfig, mode: 'spatial', depth: 0.5, width: 1.5, crossfeed: 0.15 },
  };
  const withSpatial = await bytesOf(active);
  ok(withSpatial.length === without.length, 'active spatial keeps export length');
  let differs = false;
  for (let index = 0; index < without.length; index += 1) {
    if (without[index] !== withSpatial[index]) {
      differs = true;
      break;
    }
  }
  ok(differs, 'active spatial changes the rendered audio');
});

void run();
