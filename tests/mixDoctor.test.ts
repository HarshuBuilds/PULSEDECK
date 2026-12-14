/**
 * PulseDeck v3.13 — Mix Doctor checks.
 *
 * What these prove, with no browser and no Web Audio:
 *
 *   • the Goertzel probe reads a known sine at the right level;
 *   • the fault rules find hum, mud and sibilance on synthetic takes and stay
 *     silent on silence;
 *   • the EQ transfer curve matches the strip's real ranges (a flat strip is
 *     0 dB, a low shelf cuts the low end, a high shelf lifts the top);
 *   • a fix patch moves the fault the right way and the verdict says so.
 */

import {
  analyzeMixFaults,
  eqTransferDbAt,
  faultFixPatch,
  faultVerdict,
  fixMoveDb,
  goertzelDb,
  masterFaultSuspect,
} from '../src/audio/mixDoctor';
import { NEUTRAL_CHANNEL_STRIP } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

const SAMPLE_RATE = 48_000;

function tone(hz: number, amplitude: number, seconds = 0.5): Float32Array {
  const frames = Math.round(SAMPLE_RATE * seconds);
  const data = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    data[index] = Math.sin((2 * Math.PI * hz * index) / SAMPLE_RATE) * amplitude;
  }
  return data;
}

function mix(...parts: Float32Array[]): Float32Array {
  const frames = Math.min(...parts.map((part) => part.length));
  const data = new Float32Array(frames);
  for (const part of parts) {
    for (let index = 0; index < frames; index += 1) data[index] += part[index] ?? 0;
  }
  return data;
}

test('[V3.13] Goertzel reads a full-scale tone near 0 dBFS', () => {
  const db = goertzelDb(tone(1000, 1), SAMPLE_RATE, 1000);
  ok(Math.abs(db) < 1.5, `expected about 0 dB, got ${db.toFixed(2)}`);

  const quiet = goertzelDb(tone(1000, 0.1), SAMPLE_RATE, 1000);
  ok(quiet < -15 && quiet > -26, `expected about -20 dB, got ${quiet.toFixed(2)}`);
});

test('[V3.13] Silence reports no mix faults', () => {
  equal(analyzeMixFaults(new Float32Array(SAMPLE_RATE), SAMPLE_RATE), [], 'silence is clean');
  equal(analyzeMixFaults(null, SAMPLE_RATE), [], 'no buffer is clean');
});

test('[V3.13] A 60 Hz mains tone flags HUM', () => {
  const pins = analyzeMixFaults(mix(tone(60, 0.2), tone(1000, 0.03)), SAMPLE_RATE);
  ok(pins.length > 0, 'expected at least one pin');
  equal(pins[0]?.kind, 'hum', 'first pin is hum');
  equal(pins[0]?.hz, 60, 'hum pin sits at 60 Hz');
  ok(pins.length <= 3, 'never more than three pins');
});

test('[V3.13] A 180 Hz buildup flags MUD and 6.5 kHz flags ESS', () => {
  const mud = analyzeMixFaults(mix(tone(180, 0.25), tone(1000, 0.02)), SAMPLE_RATE);
  ok(
    mud.some((pin) => pin.kind === 'mud' && pin.hz === 180),
    'expected a 180 Hz mud pin',
  );

  const ess = analyzeMixFaults(mix(tone(6500, 0.2), tone(500, 0.05)), SAMPLE_RATE);
  ok(
    ess.some((pin) => pin.kind === 'sibilance' && pin.hz === 6500),
    'expected a 6.5 kHz sibilance pin',
  );
});

test('[V3.13] The neutral strip is flat across the spectrum', () => {
  for (const hz of [60, 180, 1200, 5000, 12_000]) {
    const db = eqTransferDbAt(NEUTRAL_CHANNEL_STRIP, hz, SAMPLE_RATE);
    ok(Math.abs(db) < 0.01, `neutral strip at ${hz} Hz should be 0 dB, got ${db.toFixed(3)}`);
  }
});

test('[V3.13] Shelf gains land where the strip puts them', () => {
  const cut = eqTransferDbAt({ ...NEUTRAL_CHANNEL_STRIP, lowDb: -6 }, 60, SAMPLE_RATE);
  ok(cut < -2, `a -6 dB low shelf must cut 60 Hz, got ${cut.toFixed(2)}`);

  const cut180 = eqTransferDbAt({ ...NEUTRAL_CHANNEL_STRIP, lowDb: -6 }, 180, SAMPLE_RATE);
  ok(cut180 < -1.5, `a -6 dB low shelf must cut 180 Hz, got ${cut180.toFixed(2)}`);

  const lift = eqTransferDbAt({ ...NEUTRAL_CHANNEL_STRIP, highDb: 6 }, 12_000, SAMPLE_RATE);
  ok(lift > 2, `a +6 dB high shelf must lift 12 kHz, got ${lift.toFixed(2)}`);

  const mid = eqTransferDbAt({ ...NEUTRAL_CHANNEL_STRIP, midDb: 6 }, 1200, SAMPLE_RATE);
  ok(mid > 5 && mid < 7, `a +6 dB mid peak must read about +6 dB, got ${mid.toFixed(2)}`);
});

test('[V3.13] The high-pass guard cuts the hum band', () => {
  const strip = { ...NEUTRAL_CHANNEL_STRIP, hpfHz: 95 };
  const at60 = eqTransferDbAt(strip, 60, SAMPLE_RATE);
  const at1000 = eqTransferDbAt(strip, 1000, SAMPLE_RATE);
  ok(at60 < -6, `a 95 Hz HPF must cut 60 Hz hard, got ${at60.toFixed(2)}`);
  ok(Math.abs(at1000) < 0.5, `a 95 Hz HPF must leave 1 kHz alone, got ${at1000.toFixed(2)}`);
});

test('[V3.13] Fix patches stay inside the strip range and move the fault', () => {
  const hum = faultFixPatch({ kind: 'hum', hz: 60 });
  equal(hum, { hpfHz: 95, lowDb: -2 }, 'hum fix guards the mains tone');
  const thin = faultFixPatch({ kind: 'thin', hz: 92 });
  equal(thin, { lowDb: 3 }, 'thin fix adds body');

  const before = NEUTRAL_CHANNEL_STRIP;
  const after = { ...before, ...faultFixPatch({ kind: 'mud', hz: 180 }) };
  const move = fixMoveDb(before, after, 180, SAMPLE_RATE);
  ok(move <= -1, `the mud fix must move 180 Hz down, got ${move.toFixed(2)}`);
  equal(faultVerdict({ fixDeltaDb: -3 }, move), 'resolved', 'a downward move resolves a cut');

  equal(faultVerdict({ fixDeltaDb: -3 }, 2), 'worsened', 'a boost worsens a cut');
  equal(faultVerdict({ fixDeltaDb: 3 }, -2), 'worsened', 'a cut worsens a boost');
  equal(faultVerdict({ fixDeltaDb: 3 }, 1.5), 'resolved', 'a lift resolves a boost');
  equal(faultVerdict({ fixDeltaDb: -3 }, -0.2), 'unresolved', 'a tiny move is unresolved');
});

test('[V3.14] A master fault names its likely worst channel', () => {
  const scan = (channelId: string, channelName: string, samples: Float32Array) => ({
    channelId,
    channelName,
    samples,
    sampleRate: SAMPLE_RATE,
  });
  const bass = scan('bass', 'Bass', mix(tone(180, 0.35), tone(1000, 0.02)));
  const keys = scan('keys', 'Keys', mix(tone(180, 0.12), tone(1000, 0.05)));
  const pads = scan('pads', 'Pads', mix(tone(500, 0.1), tone(1000, 0.05)));

  const suspect = masterFaultSuspect({ kind: 'mud', hz: 180 }, [keys, bass, pads]);
  ok(suspect !== null, 'a muddy master names a suspect');
  equal(suspect!.channelId, 'bass', 'the hottest channel wins, not the first');
  equal(suspect!.pin?.kind, 'mud', 'the suspect carries its own mud pin');
  ok(suspect!.levelDb > -30, `the level at 180 Hz is hot (${suspect!.levelDb.toFixed(1)} dBFS)`);

  const none = masterFaultSuspect({ kind: 'mud', hz: 180 }, [pads]);
  equal(none, null, 'no channel showing mud means no suspect');
});

void run();