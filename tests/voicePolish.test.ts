/**
 * PulseDeck — agentic Phase 6: pure DSP cores (ladder, Karplus-Strong,
 * saturation, room glue) and optional voice polish settings.
 */

import {
  createLadderState,
  ladderCoefficient,
  ladderGainDb,
  processLadderBlock,
  processLadderSample,
} from '../src/audio/dsp/ladder';
import {
  centsOff,
  estimatePitchHz,
  renderKarplusStrong,
} from '../src/audio/dsp/karplusStrong';
import {
  fdnRoomImpulse,
  saturationCurve,
  softClipSample,
} from '../src/audio/dsp/saturation';
import { normalizeVoicePolish, voicePolishOf } from '../src/types/universal';
import { migrateProject } from '../src/state/migrations';
import { equal, notEqual, ok, run, test } from './harness';

test('[V3.22] ladder filter is stable, attenuates highs and keeps lows', () => {
  const low = ladderGainDb(120, 1800, 0.2, 44100);
  const high = ladderGainDb(9000, 1800, 0.2, 44100);
  ok(low > -6, 'low frequencies pass close to unity');
  ok(high < low - 18, 'high frequencies are strongly attenuated (24 dB/oct fallback)');
  const slopeLow = ladderGainDb(1000, 1800, 0, 44100);
  const slopeHigh = ladderGainDb(4000, 1800, 0, 44100);
  ok(slopeLow - slopeHigh > 18, 'two octaves above cutoff drop by > 18 dB');

  const block = processLadderBlock(
    Float32Array.from({ length: 512 }, (_, index) => Math.sin((index / 8) * Math.PI)),
    44100,
    { cutoffHz: 1800, resonance: 0.95, drive: 3 },
  );
  ok(block.every((value) => Number.isFinite(value)), 'high resonance and drive never produce NaN');
  ok(block.every((value) => Math.abs(value) < 2), 'output stays bounded');

  const state = createLadderState();
  const coeff = ladderCoefficient(1800, 44100);
  ok(coeff > 0 && coeff < 1, 'coefficient is in (0,1)');
  equal(processLadderSample(state, Number.NaN, coeff, 0.2), 0, 'non-finite input becomes 0');
  equal(Number.isFinite(state.s4), true, 'state stays finite');
});

test('[V3.22] Karplus-Strong pluck is tuned, deterministic and decays', () => {
  const sampleRate = 44100;
  const a3 = renderKarplusStrong(220, { seconds: 0.8, sampleRate, seed: 3 });
  const measured = estimatePitchHz(a3, sampleRate, 80, 600);
  ok(Math.abs(centsOff(measured, 220)) < 15, `A3 tuning is within 15 cents (measured ${measured.toFixed(2)} Hz)`);

  const e4 = renderKarplusStrong(329.63, { seconds: 0.8, sampleRate, seed: 3 });
  const measuredE = estimatePitchHz(e4, sampleRate, 100, 800);
  ok(Math.abs(centsOff(measuredE, 329.63)) < 15, `E4 tuning is within 15 cents (measured ${measuredE.toFixed(2)} Hz)`);

  const again = renderKarplusStrong(220, { seconds: 0.8, sampleRate, seed: 3 });
  equal(Array.from(a3), Array.from(again), 'same seed renders identical pluck');
  const other = renderKarplusStrong(220, { seconds: 0.8, sampleRate, seed: 4 });
  notEqual(Array.from(a3), Array.from(other), 'different seed changes the excitation');
  ok(a3.every((value) => Number.isFinite(value) && Math.abs(value) <= 1), 'pluck stays bounded');

  const head = a3.slice(0, 2000).reduce((sum, value) => sum + Math.abs(value), 0);
  const tail = a3.slice(a3.length - 2000).reduce((sum, value) => sum + Math.abs(value), 0);
  ok(tail < head, 'pluck decays over time');
});

test('[V3.22] saturation and room glue are bounded and deterministic', () => {
  equal(softClipSample(0.4, 0), 0.4, 'zero drive is linear');
  ok(softClipSample(0.4, 0.8) > 0.4, 'drive lifts low-level signal');
  for (const drive of [0, 0.25, 0.6, 1]) {
    for (let x = -2; x <= 2; x += 0.25) {
      const y = softClipSample(x, drive);
      ok(Number.isFinite(y) && Math.abs(y) <= 1.0001, 'soft clip stays inside [-1,1]');
    }
    const curve = saturationCurve(drive);
    ok(curve.length === 1024 && curve.every((v) => Number.isFinite(v)), 'curve is finite');
  }

  const silent = fdnRoomImpulse(0, 44100, 7);
  ok(silent.every((value) => value === 0), 'zero decay is silent');
  const roomA = fdnRoomImpulse(0.6, 44100, 7);
  const roomB = fdnRoomImpulse(0.6, 44100, 7);
  equal(Array.from(roomA), Array.from(roomB), 'same seed gives identical room tail');
  notEqual(Array.from(roomA), Array.from(fdnRoomImpulse(0.6, 44100, 8)), 'different seed differs');
  ok(roomA.every((value) => Number.isFinite(value) && Math.abs(value) <= 1), 'room tail stays bounded');
  const energyHead = roomA.slice(0, 1000).reduce((sum, v) => sum + Math.abs(v), 0);
  const energyTail = roomA.slice(-1000).reduce((sum, v) => sum + Math.abs(v), 0);
  ok(energyTail < energyHead, 'room tail decays');
});

test('[V3.22] voice polish settings default neutral, clamp, and survive migration', () => {
  equal(voicePolishOf(undefined), null, 'missing settings are neutral');
  equal(normalizeVoicePolish({}), undefined, 'empty polish is undefined');
  equal(normalizeVoicePolish({ ladder: false, saturation: 0, roomGlue: 0 }), undefined, 'off settings stay neutral');

  const active = normalizeVoicePolish({
    ladder: true,
    ladderCutoffHz: 99999,
    ladderResonance: -3,
    saturation: 5,
    roomGlue: 99,
    seed: 4.7,
  })!;
  equal(active.ladderCutoffHz, 12000, 'cutoff clamps to 12 kHz');
  equal(active.ladderResonance, 0, 'resonance clamps low');
  equal(active.saturation, 1, 'saturation clamps to 1');
  equal(active.roomGlue, 1.5, 'room glue clamps to 1.5 s');
  equal(active.seed, 5, 'seed is rounded');

  const karplus = voicePolishOf({ polish: { karplus: true } });
  equal(karplus?.karplus, true, 'karplus flag survives');
  equal(karplus?.ladderCutoffHz, 1800, 'neutral defaults fill in');

  const project = migrateProject(
    {
      schemaVersion: 2,
      id: 'polish-test',
      title: 'POLISH',
      musical: { bpm: 120, timeSignature: '4/4', key: 'C', scale: 'C_minor', swing: 0 },
      tracks: [
        {
          id: 'ch',
          name: 'PLUCK',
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
          instrumentSettings: {
            backend: 'procedural',
            voice: 'pad',
            polish: { karplus: true, ladder: true, saturation: 0.4, roomGlue: 0.3 },
          },
          order: 0,
        },
      ],
      sections: [
        { id: 's1', name: 'A', bars: 4, activeTrackIds: ['ch'], filterTargetHz: 18000, driveTarget: 0 },
      ],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;
  const polish = project.tracks[0]!.instrumentSettings.polish;
  equal(polish?.karplus, true, 'karplus survives migration');
  equal(polish?.ladder, true, 'ladder survives migration');
  equal(polish?.saturation, 0.4, 'saturation survives migration');
});

void run();
