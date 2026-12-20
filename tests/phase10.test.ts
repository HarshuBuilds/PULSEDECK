/**
 * PulseDeck — agentic Phase 10: mic cleanup, natural-language FX intents,
 * show direction presets and per-channel spatial placement.
 */

import {
  NEUTRAL_MIC_CLEANUP,
  cleanupTake,
  isNeutralMicCleanup,
  normalizeMicCleanup,
  processMicCleanupBlock,
} from '../src/audio/micCleanup';
import { parseFxIntent } from '../src/agent/fxIntent';
import { normalizeAction, ActionError } from '../src/agent/actions';
import { applyActions, createSession } from '../src/agent/session';
import { mixTool } from '../server/tools';
import {
  SHOW_PRESET_IDS,
  SHOW_PRESETS,
  applyShowPreset,
} from '../src/stage/showPresets';
import { stageDirector } from '../src/stage/stageDirector';
import { channelPanFor } from '../src/audio/channelPlacement';
import { migrateProject } from '../src/state/migrations';
import type { UniversalProject } from '../src/types/universal';
import { equal, notEqual, ok, run, test } from './harness';

const SAMPLE_RATE = 44100;

function tone(frames: number, hz: number, amplitude: number): Float32Array<ArrayBuffer> {
  const data = new Float32Array(new ArrayBuffer(frames * 4));
  for (let index = 0; index < frames; index += 1) {
    data[index] = Math.sin((2 * Math.PI * hz * index) / SAMPLE_RATE) * amplitude;
  }
  return data;
}

function rms(data: Float32Array): number {
  let sum = 0;
  for (const value of data) sum += value * value;
  return Math.sqrt(sum / Math.max(1, data.length));
}

function starterProject(): UniversalProject {
  return migrateProject(
    {
      schemaVersion: 2,
      id: 'phase10',
      title: 'PHASE 10',
      musical: { bpm: 110, timeSignature: '4/4', key: 'C', scale: 'C_minor', swing: 0 },
      tracks: [
        {
          id: 'channel-lead',
          name: 'LEAD',
          instrumentId: 'rhodes',
          category: 'keys',
          role: 'melody',
          volume: 0.85,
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
      sections: [{ id: 's1', name: 'A', bars: 1, activeTrackIds: ['channel-lead'], filterTargetHz: 18000, driveTarget: 0 }],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;
}

test('[V3.26] mic cleanup: neutral pass-through, gate, de-esser and auto-gain', () => {
  equal(isNeutralMicCleanup(NEUTRAL_MIC_CLEANUP), true, 'defaults are neutral');
  const clamps = normalizeMicCleanup({ gateThresholdDb: 99, deEssHz: 10, deEssAmount: 9, targetRmsDb: 100, maxGainDb: 999 });
  equal(clamps.gateThresholdDb, 0, 'gate threshold clamps');
  equal(clamps.deEssHz, 2000, 'de-ess frequency clamps');
  equal(clamps.deEssAmount, 1, 'de-ess amount clamps');
  equal(clamps.targetRmsDb, -6, 'target clamps');
  equal(clamps.maxGainDb, 24, 'max gain clamps');

  const input = tone(4096, 440, 0.4);
  const neutral = processMicCleanupBlock(input, SAMPLE_RATE, null);
  equal(Array.from(neutral), Array.from(input), 'neutral cleanup is bit-exact');
  const dirty = new Float32Array([NaN, Infinity, 0.25, -Infinity]);
  ok(Array.from(cleanupTake(dirty, SAMPLE_RATE, null)).every(Number.isFinite), 'non-finite samples are sanitised');

  // Gate: quiet signal below threshold is silenced, loud signal passes.
  const quiet = tone(8192, 440, 0.002); // about -54 dBFS
  const gatedQuiet = processMicCleanupBlock(quiet, SAMPLE_RATE, { gateThresholdDb: -30 });
  ok(rms(gatedQuiet) < rms(quiet) * 0.25, 'quiet signal is gated down');
  const loud = tone(8192, 440, 0.5);
  const gatedLoud = processMicCleanupBlock(loud, SAMPLE_RATE, { gateThresholdDb: -30 });
  ok(rms(gatedLoud) > rms(loud) * 0.75, 'loud signal passes the gate');

  // De-esser: high band loses more energy than the low band.
  const low = tone(8192, 300, 0.4);
  const high = tone(8192, 9000, 0.4);
  const cleanLow = processMicCleanupBlock(low, SAMPLE_RATE, { deEssHz: 5000, deEssAmount: 0.9 });
  const cleanHigh = processMicCleanupBlock(high, SAMPLE_RATE, { deEssHz: 5000, deEssAmount: 0.9 });
  const lowChange = Math.abs(rms(cleanLow) - rms(low)) / rms(low);
  const highChange = Math.abs(rms(cleanHigh) - rms(high)) / rms(high);
  ok(highChange > lowChange * 3, 'de-esser reduces the high band much more than the low band');

  // Auto-gain lifts a quiet take toward the target and respects maxGainDb.
  const quietMaster = tone(8192, 440, 0.02);
  const boosted = processMicCleanupBlock(quietMaster, SAMPLE_RATE, { autoGain: true, targetRmsDb: -18, maxGainDb: 6 });
  const gainDb = 20 * Math.log10(rms(boosted) / rms(quietMaster));
  ok(Math.abs(gainDb - 6) < 0.5, `auto-gain caps at maxGainDb (got ${gainDb.toFixed(2)} dB)`);
  const loudMaster = tone(8192, 440, 0.5);
  const untouched = processMicCleanupBlock(loudMaster, SAMPLE_RATE, { autoGain: true, targetRmsDb: -30, maxGainDb: 12 });
  ok(rms(untouched) <= rms(loudMaster) + 1e-6, 'auto-gain never boosts a loud take above target');

  const again = processMicCleanupBlock(quietMaster, SAMPLE_RATE, { autoGain: true, targetRmsDb: -18, maxGainDb: 6 });
  equal(Array.from(again), Array.from(boosted), 'cleanup is deterministic');
});

test('[V3.26] natural-language FX intents produce validated actions and mixTool edits', async () => {
  const chorus = parseFxIntent('add a stereo chorus');
  equal(chorus.length, 1, 'chorus phrase produces one action');
  const chorusAction = normalizeAction(chorus[0]);
  ok(chorusAction.type === 'set_fx' && chorusAction.op === 'set', 'chorus maps to set_fx set');
  if (chorusAction.type === 'set_fx') {
    equal(chorusAction.units?.[0]?.type, 'chorus', 'unit is chorus');
    equal(chorusAction.units?.[0]?.params.stereoPhase, 180, 'stereo phrase sets stereo phase');
  }

  const phaser = normalizeAction(parseFxIntent('add a phaser')[0]);
  ok(phaser.type === 'set_fx' && phaser.units?.[0]?.type === 'phaser', 'phaser phrase maps to phaser');
  const lofi = normalizeAction(parseFxIntent('add tape lofi')[0]);
  ok(lofi.type === 'set_fx' && lofi.preset === 'tape-lofi', 'tape lofi phrase uses the preset');
  const spatial = normalizeAction(parseFxIntent('turn on orbit 8d')[0]);
  ok(spatial.type === 'set_spatial' && spatial.preset === 'orbit-8d', 'orbit 8d maps to spatial preset');
  const clearFx = normalizeAction(parseFxIntent('clear effects')[0]);
  ok(clearFx.type === 'set_fx' && clearFx.op === 'clear', 'clear effects maps to set_fx clear');
  const clearSpace = normalizeAction(parseFxIntent('turn off spatial')[0]);
  ok(clearSpace.type === 'set_spatial' && clearSpace.clear === true, 'turn off spatial maps to clear');
  equal(parseFxIntent('make it sound nice').length, 0, 'an unknown phrase returns no actions');
  equal(parseFxIntent('').length, 0, 'empty text returns no actions');

  const viaMix = await mixTool({ project: starterProject(), op: 'intent', text: 'add a stereo chorus' });
  equal(viaMix.ok, true, 'mixTool intent succeeds');
  const mix = viaMix.mix as { masterFx: { units: Array<{ type: string }> } };
  equal(mix.masterFx.units[0]?.type, 'chorus', 'intent lands on the mix rack');
  equal(viaMix.path, undefined, 'project snapshot intent is not saved to disk');

  let threw = false;
  try {
    await mixTool({ project: starterProject(), op: 'intent', text: 'make it sound nice' });
  } catch (error) {
    threw = error instanceof Error && error.message.includes('No FX or spatial intent');
  }
  ok(threw, 'unrecognised intent gives a clear error');
});

test('[V3.26] direct_show cues show presets, persists and overlays stage direction', () => {
  ok(SHOW_PRESET_IDS.length >= 6, 'several show presets exist');
  const direction = stageDirector({ energy: 0.3, cue: 'none', playing: true });
  const drop = applyShowPreset(direction, 'drop');
  equal(drop.shot, SHOW_PRESETS.drop.shot, 'preset sets the shot');
  equal(drop.shotLabel, 'DROP', 'preset sets the label');
  equal(drop.strobeHz, SHOW_PRESETS.drop.strobeHz, 'preset sets the strobe');
  equal(drop.danceIntensity, 3, 'preset sets dance intensity');
  equal(JSON.stringify(applyShowPreset(direction, 'drop')), JSON.stringify(drop), 'overlay is deterministic');
  equal(direction.shot, stageDirector({ energy: 0.3, cue: 'none', playing: true }).shot, 'overlay does not mutate input');

  const action = normalizeAction({ type: 'direct_show', preset: 'orbit' });
  ok(action.type === 'direct_show' && action.preset === 'orbit', 'valid show action passes');
  let rejected = 0;
  for (const bad of [{ type: 'direct_show' }, { type: 'direct_show', preset: 'laser' }]) {
    try {
      normalizeAction(bad);
    } catch (error) {
      if (error instanceof ActionError) rejected += 1;
    }
  }
  equal(rejected, 2, 'invalid show presets are rejected');

  const session = createSession();
  applyActions(session, [{ type: 'load_project', project: starterProject() }, { type: 'direct_show', preset: 'finale' }]);
  equal(session.universal.show?.preset, 'finale', 'show cue lands on the project');
  const migrated = migrateProject(JSON.parse(JSON.stringify(session.universal)), { source: 'test' }).project;
  equal(migrated.show?.preset, 'finale', 'show cue survives save/load');
});

test('[V3.26] per-channel spatial placement maps azimuth to pan and survives migration', () => {
  equal(channelPanFor({ pan: -0.2 }), -0.2, 'without placement the channel pan is used');
  equal(channelPanFor({ pan: 0, spatialPlacement: { azimuthDeg: 0, depth: 0.5 } }), 0, 'center placement stays center');
  const right = channelPanFor({ pan: 0, spatialPlacement: { azimuthDeg: 90, depth: 0 } });
  const left = channelPanFor({ pan: 0, spatialPlacement: { azimuthDeg: -90, depth: 0 } });
  ok(right > 0.7 && left < -0.7, 'hard right and left placements pan fully');
  const deeper = channelPanFor({ pan: 0, spatialPlacement: { azimuthDeg: 45, depth: 1 } });
  const shallow = channelPanFor({ pan: 0, spatialPlacement: { azimuthDeg: 45, depth: 0 } });
  ok(deeper > shallow, 'depth pushes the image slightly wider');

  const project = starterProject();
  const placed: UniversalProject = {
    ...project,
    tracks: project.tracks.map((track) =>
      track.id === 'channel-lead' ? { ...track, spatialPlacement: { azimuthDeg: 45, depth: 0.5 } } : track,
    ),
  };
  const migrated = migrateProject(JSON.parse(JSON.stringify(placed)), { source: 'test' }).project;
  equal(migrated.tracks[0]!.spatialPlacement?.azimuthDeg, 45, 'placement azimuth survives save/load');
  equal(migrated.tracks[0]!.spatialPlacement?.depth, 0.5, 'placement depth survives save/load');
  const clamped = migrateProject(
    { ...placed, tracks: [{ ...placed.tracks[0]!, spatialPlacement: { azimuthDeg: 999, depth: 9 } }] },
    { source: 'test' },
  ).project;
  equal(clamped.tracks[0]!.spatialPlacement?.azimuthDeg, 90, 'placement azimuth clamps');
  equal(clamped.tracks[0]!.spatialPlacement?.depth, 1, 'placement depth clamps');
  notEqual(
    JSON.stringify(placed.tracks[0]!.spatialPlacement),
    JSON.stringify(project.tracks[0]!.spatialPlacement),
    'placement is an additive optional field',
  );
});

void run();
