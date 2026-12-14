/**
 * PulseDeck v3.14 — per-strip meters (item 9).
 *
 * What these prove, with no browser:
 *
 *   • `rmsDbOf` reads known signals correctly (full-scale sine ≈ −3 dB,
 *     half-scale sine ≈ −9 dB, silence at the −100 floor);
 *   • `analyserRmsDb` reuses a correctly sized caller buffer and replaces
 *     a wrong-sized one;
 *   • the meter floor matches the engine's silent reading, so a stopped
 *     strip draws an empty bar.
 */

import { analyserRmsDb, rmsDbOf } from '../src/audio/loudness';
import { equal, ok, run, test } from './harness';

function sine(amplitude: number, length = 2048, hz = 440, rate = 48000): Float32Array {
  const samples = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    samples[index] = Math.sin((2 * Math.PI * hz * index) / rate) * amplitude;
  }
  return samples;
}

test('[V3.14] rmsDbOf reads known levels', () => {
  const full = rmsDbOf(sine(1));
  ok(Math.abs(full - -3.01) < 0.1, `full-scale sine reads about -3 dB, got ${full}`);
  const half = rmsDbOf(sine(0.5));
  ok(Math.abs(half - -9.03) < 0.1, `half-scale sine reads about -9 dB, got ${half}`);
  equal(rmsDbOf(new Float32Array(512)), -100, 'silence floors at -100');
  equal(rmsDbOf(new Float32Array(0)), -100, 'empty frame floors at -100');
  ok(rmsDbOf(sine(0.25)) < half, 'quieter is lower');
});

test('[V3.14] analyserRmsDb reuses a right-sized buffer and replaces a wrong one', () => {
  const data = sine(0.5, 1024);
  let calls = 0;
  const analyser = {
    fftSize: 1024,
    getFloatTimeDomainData(target: Float32Array) {
      calls += 1;
      target.set(data);
    },
  };
  const reused = new Float32Array(1024);
  const first = analyserRmsDb(analyser, reused);
  ok(Math.abs(first - -9.03) < 0.1, `reused buffer reads the frame, got ${first}`);
  ok(reused !== data, 'caller buffer is written in place');
  equal(calls, 1, 'one frame read');

  const wrong = new Float32Array(256);
  const second = analyserRmsDb(analyser, wrong);
  ok(Math.abs(second - -9.03) < 0.1, `wrong-sized buffer falls back to a fresh frame, got ${second}`);
  equal(calls, 2, 'second frame read');

  const none = analyserRmsDb(analyser);
  ok(Math.abs(none - -9.03) < 0.1, `no buffer still reads, got ${none}`);
});

test('[V3.14] a silent strip reads the same floor the meter draws empty', () => {
  const quiet = {
    fftSize: 2048,
    getFloatTimeDomainData(target: Float32Array) {
      target.fill(0);
    },
  };
  equal(analyserRmsDb(quiet), -100, 'silent strip is at the floor');
});

void run();
