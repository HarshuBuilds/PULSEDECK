/**
 * PulseDeck — agentic Phase 5: mix FX rack, per-channel compressor and the
 * set_channel_strip / set_fx actions.
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import {
  FX_PRESETS,
  channelStripOf,
  compressorOf,
  hasActiveMasterFx,
  isNeutralStrip,
  masterFxOf,
  normalizeCompressor,
  normalizeFxRack,
  normalizeFxUnit,
  type UniversalProject,
} from '../src/types/universal';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { normalizeAction, ActionError } from '../src/agent/actions';
import { applyActions, createSession } from '../src/agent/session';
import { applyChannelStripPatch, applyFxAction } from '../src/agent/mixAction';
import { buildMasterFxChain, crackleSamples, createLofiCurve } from '../src/audio/masterFx';
import { buildChannelStrip, disposeChannelStrip, stripSpec } from '../src/audio/channelStrip';
import { equal, notEqual, ok, run, test } from './harness';

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

function starterProject(): UniversalProject {
  return migrateProject(
    {
      schemaVersion: 2,
      id: 'mix-test',
      title: 'MIX TEST',
      musical: { bpm: 120, timeSignature: '4/4', key: 'C', scale: 'C_minor', swing: 0 },
      tracks: [
        {
          id: 'channel-lead',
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
      sections: [
        { id: 's1', name: 'A', bars: 4, activeTrackIds: ['channel-lead'], filterTargetHz: 18000, driveTarget: 0 },
      ],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;
}

test('[V3.21] compressor and FX normalisers clamp to legal ranges and stay neutral by default', () => {
  const neutral = channelStripOf(undefined);
  equal(isNeutralStrip(neutral), true, 'neutral strip stays neutral');
  equal(compressorOf(neutral), null, 'no compressor by default');

  const comp = normalizeCompressor({
    thresholdDb: -999,
    ratio: 99,
    attackMs: 0,
    releaseMs: 99999,
    makeupDb: 50,
  })!;
  equal(comp.thresholdDb, -60, 'threshold clamps to -60 dB');
  equal(comp.ratio, 20, 'ratio clamps to 20');
  equal(comp.attackMs, 0.1, 'attack clamps to 0.1 ms');
  equal(comp.releaseMs, 2000, 'release clamps to 2000 ms');
  equal(comp.makeupDb, 24, 'makeup clamps to +24 dB');
  equal(comp.enabled, true, 'a compressor object is enabled unless disabled');

  const strip = channelStripOf({ strip: { lowDb: 99, compressor: comp } as never });
  equal(strip.lowDb, 18, 'strip EQ clamps');
  ok(strip.compressor !== undefined, 'compressor survives channelStripOf');
  equal(isNeutralStrip(strip), false, 'an active compressor makes the strip non-neutral');
  equal(isNeutralStrip({ ...neutral, compressor: { ...comp, enabled: false } }), true, 'disabled compressor is neutral');
  equal(compressorOf({ ...neutral, compressor: { ...comp, ratio: 1 } }), null, 'ratio 1 means no compression');

  const rack = normalizeFxRack({
    units: [
      { type: 'chorus', params: { rateHz: 999, depth: -5, mix: 2, voices: 10, stereoPhase: 999 } },
      { type: 'nonsense' },
      { type: 'lofi', bypass: true, params: { toneHz: 5, drive: 9, crackle: -1, mix: 3 } },
    ],
  });
  equal(rack.units.length, 2, 'unknown unit types are dropped');
  equal(rack.units[0]!.params.rateHz, 8, 'chorus rate clamps');
  equal(rack.units[0]!.params.depth, 0, 'chorus depth clamps');
  equal(rack.units[0]!.params.mix, 1, 'chorus mix clamps');
  equal(rack.units[0]!.params.voices, 3, 'chorus voices clamp');
  equal(rack.units[0]!.params.stereoPhase, 180, 'stereo phase clamps');
  equal(rack.units[1]!.bypass, true, 'bypass survives');
  equal(rack.units[1]!.params.toneHz, 200, 'lofi tone clamps low');
  equal(rack.units[1]!.params.crackle, 0, 'lofi crackle clamps low');

  equal(hasActiveMasterFx({ units: [] }), false, 'empty rack is inactive');
  equal(hasActiveMasterFx({ units: [{ ...normalizeFxUnit('lofi', {}), bypass: true }] }), false, 'fully bypassed rack is inactive');
  equal(hasActiveMasterFx({ units: [normalizeFxUnit('lofi', {})] }), true, 'active unit makes the rack active');

  ok(FX_PRESETS['wide-chorus'] !== undefined, 'wide chorus preset exists');
  ok(FX_PRESETS['classic-phaser'] !== undefined, 'classic phaser preset exists');
  ok(FX_PRESETS['stereo-autopan'] !== undefined, 'stereo autopan preset exists');
  ok(FX_PRESETS['tape-lofi'] !== undefined, 'tape lofi preset exists');
  equal(masterFxOf(starterProject()).units.length, 0, 'projects default to an empty rack');
});

test('[V3.21] lo-fi curve and seeded crackle are bounded and deterministic', () => {
  const curve = createLofiCurve(0.6);
  ok(curve.every((value) => Number.isFinite(value) && Math.abs(value) <= 1.0001), 'curve stays in [-1,1]');
  ok(curve[0]! < -0.7 && curve[curve.length - 1]! > 0.7, 'curve spans the full range');
  const a = crackleSamples(42, 8000, 0.25);
  const b = crackleSamples(42, 8000, 0.25);
  const c = crackleSamples(43, 8000, 0.25);
  equal(Array.from(a), Array.from(b), 'same seed gives identical crackle');
  notEqual(Array.from(a), Array.from(c), 'different seeds differ');
  ok(a.every((value) => Number.isFinite(value) && Math.abs(value) <= 1), 'crackle stays bounded');
});

test('[V3.21] set_channel_strip and set_fx validate, apply and survive migration', () => {
  const strip = normalizeAction({
    type: 'set_channel_strip',
    trackId: 'channel-lead',
    strip: {
      lowDb: 99,
      hpfHz: 50000,
      compressor: { thresholdDb: -120, ratio: 99, makeupDb: 99 },
    },
  }) as { strip: { lowDb?: number; hpfHz?: number; compressor?: { thresholdDb: number; ratio: number; makeupDb: number } } };
  equal(strip.strip.lowDb, 18, 'strip EQ clamps in the action');
  equal(strip.strip.hpfHz, 20000, 'HPF clamps in the action');
  equal(strip.strip.compressor?.thresholdDb, -60, 'compressor threshold clamps');
  equal(strip.strip.compressor?.ratio, 20, 'compressor ratio clamps');
  equal(strip.strip.compressor?.makeupDb, 24, 'compressor makeup clamps');

  const preset = normalizeAction({ type: 'set_fx', preset: 'tape-lofi' }) as {
    op: string;
    preset?: string;
  };
  equal(preset.op, 'preset', 'preset op is inferred');
  equal(preset.preset, 'tape-lofi', 'preset id kept');

  let rejected = 0;
  for (const bad of [
    { type: 'set_fx', preset: 'nope' },
    { type: 'set_fx', op: 'set', units: [{ type: 'flanger' }] },
    { type: 'set_fx', op: 'bypass', index: 0 },
    { type: 'set_channel_strip', trackId: 'x', strip: {} },
  ]) {
    try {
      normalizeAction(bad);
    } catch (error) {
      if (error instanceof ActionError) rejected += 1;
    }
  }
  equal(rejected, 4, 'invalid mix actions are rejected');

  const session = createSession();
  applyActions(session, [{ type: 'load_project', project: starterProject() }]);
  applyActions(session, [
    { type: 'set_channel_strip', trackId: 'channel-lead', strip: { lowDb: -3, compressor: { thresholdDb: -24, ratio: 4 } } },
    { type: 'set_fx', preset: 'wide-chorus' },
  ]);
  const lead = session.universal.tracks.find((track) => track.id === 'channel-lead')!;
  equal(lead.strip?.lowDb, -3, 'strip edit lands on the channel');
  equal(lead.strip?.compressor?.thresholdDb, -24, 'compressor threshold lands');
  equal(lead.strip?.compressor?.enabled, true, 'compressor is enabled');
  equal(session.universal.masterFx?.units[0]?.type, 'chorus', 'preset lands on the master rack');

  applyActions(session, [{ type: 'set_fx', op: 'bypass', index: 0, bypass: true }]);
  equal(session.universal.masterFx?.units[0]?.bypass, true, 'bypass action toggles the unit');
  applyActions(session, [{ type: 'set_fx', op: 'clear' }]);
  equal(session.universal.masterFx, undefined, 'clear removes the rack');

  applyActions(session, [{ type: 'set_fx', op: 'preset', preset: 'classic-phaser' }]);
  const roundtrip = migrateProject(JSON.parse(JSON.stringify(session.universal)), { source: 'test' }).project;
  equal(roundtrip.masterFx?.units[0]?.type, 'phaser', 'master FX survives save/load');
  equal(roundtrip.tracks.find((track) => track.id === 'channel-lead')?.strip?.compressor?.ratio, 4, 'compressor survives save/load');
  const legacy = projectToLegacy(roundtrip);
  equal(legacy.tracks.drums.length, 16, 'legacy projection still builds');

  const removed = applyChannelStripPatch(
    session.universal,
    'channel-lead',
    { compressor: null },
  );
  equal(removed.strip.compressor, undefined, 'compressor: null removes the compressor');
  let threw = false;
  try {
    applyChannelStripPatch(session.universal, 'missing', { drive: 0.5 });
  } catch {
    threw = true;
  }
  ok(threw, 'unknown channel throws');
  threw = false;
  try {
    applyFxAction(session.universal, { type: 'set_fx', op: 'bypass', index: 3, bypass: true });
  } catch {
    threw = true;
  }
  ok(threw, 'out-of-range bypass index throws');
});

test('[V3.21] bypassed FX and disabled compressor preserve the dry signal', async () => {
  const sampleRate = 44100;
  const frames = 4096;
  const render = async (rack: ReturnType<typeof normalizeFxRack>) => {
    const ctx = new EngineOfflineAudioContext(2, frames, sampleRate);
    const osc = ctx.createOscillator();
    osc.frequency.value = 440;
    const chain = buildMasterFxChain(ctx as unknown as BaseAudioContext, rack, 120, 7);
    osc.connect(chain.input as unknown as AudioNode);
    chain.output.connect(ctx.destination);
    osc.start(0);
    return (await (ctx as unknown as OfflineAudioContext).startRendering()).getChannelData(0);
  };
  const dry = await render({ units: [] });
  const bypassed = await render({
    units: [{ ...normalizeFxUnit('tremolo', {}), bypass: true }],
  });
  const wet = await render({
    units: [normalizeFxUnit('lofi', { drive: 0.7, toneHz: 1200, crackle: 0, mix: 1 })],
  });
  equal(Array.from(dry), Array.from(bypassed), 'all-bypassed chain is bit-identical to dry');
  let delta = 0;
  for (let index = 0; index < frames; index += 1) {
    delta += Math.abs((dry[index] ?? 0) - (wet[index] ?? 0));
  }
  ok(delta > 0.01, 'an active lo-fi unit changes the signal');

  // Compressor active vs bypassed: the strip builder must add the dynamics node only when enabled.
  const ctx = new EngineOfflineAudioContext(2, 128, sampleRate);
  const neutralGraph = buildChannelStrip(
    ctx as unknown as BaseAudioContext,
    stripSpec(undefined),
    null,
  );
  equal(neutralGraph.compressorEnabled, false, 'neutral strip has no compressor in the path');
  disposeChannelStrip(neutralGraph);

  const compStrip = channelStripOf({
    strip: {
      lowDb: 0,
      midDb: 0,
      highDb: 0,
      hpfHz: 0,
      lpfHz: 0,
      delaySend: 0,
      drive: 0,
      compressor: { enabled: true, thresholdDb: -24, ratio: 4, attackMs: 10, releaseMs: 120, makeupDb: 3 },
    },
  });
  const compGraph = buildChannelStrip(
    new EngineOfflineAudioContext(2, 128, sampleRate) as unknown as BaseAudioContext,
    compStrip,
    null,
  );
  equal(compGraph.compressorEnabled, true, 'active compressor is inserted');
  ok(Math.abs(compGraph.compMakeup.gain.value - 10 ** (3 / 20)) < 1e-6, 'makeup gain applied');
  disposeChannelStrip(compGraph);
});

void run();
