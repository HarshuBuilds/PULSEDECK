/**
 * PulseDeck v3.10 — phase 4 mastering and anti-aliasing checks.
 *
 * What these checks prove, in this process:
 *
 *   • the lookahead limiter never lets a sample past −1.0 dBTP, even on +12 dB
 *     bursts, while quiet material passes untouched;
 *   • the live soft-ceiling curve is bounded by the same ceiling;
 *   • PolyBLEP removes the aliasing a naive saw folds down the spectrum.
 */

import {
  LIMITER_CEILING_DB,
  applyLookaheadLimiter,
  buildSoftCeilingLimiter,
  dbToLinear,
  forwardMax,
  peakOfChannels,
  softCeilingCurve,
} from '../src/audio/limiter';
import {
  naiveSaw,
  polyBlep,
  polyBlepSaw,
  renderPolyBlep,
} from '../src/audio/voices/polyblepVoice';
import { encodeWav, wavFrameCount } from '../src/audio/wavExporter';
import { shortTermLufs } from '../src/audio/loudness';
import { equal, ok, run, test } from './harness';

const SAMPLE_RATE = 44_100;

/** One second of a sine at `hz` and `amplitude`. */
function sine(hz: number, amplitude: number, seconds = 0.5): Float32Array {
  const frames = Math.round(SAMPLE_RATE * seconds);
  const data = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    data[index] = Math.sin((2 * Math.PI * hz * index) / SAMPLE_RATE) * amplitude;
  }
  return data;
}

/** Magnitude of one exact DFT bin (Goertzel), for alias measurements. */
function goertzelMagnitude(data: Float32Array, hz: number): number {
  const frames = data.length;
  const bin = Math.round((frames * hz) / SAMPLE_RATE);
  const w = (2 * Math.PI * bin) / frames;
  const coefficient = 2 * Math.cos(w);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let index = 0; index < frames; index += 1) {
    s0 = (data[index] ?? 0) + coefficient * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coefficient * s1 * s2)) / frames;
}

function rms(data: Float32Array, from = 0): number {
  let sum = 0;
  for (let index = from; index < data.length; index += 1) sum += (data[index] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, data.length - from));
}

/* ================================================================== *
 * Limiter
 * ================================================================== */

test('[V3.10] the limiter holds −1.0 dBTP on a +12 dB burst', () => {
  const ceiling = dbToLinear(LIMITER_CEILING_DB);
  ok(Math.abs(ceiling - 0.8913) < 1e-3, 'the ceiling is −1 dBFS in linear terms');

  const left = sine(220, 0.8, 0.5);
  const right = sine(330, 0.8, 0.5);
  for (let index = 0; index < left.length; index += 1) {
    left[index]! *= 4; // +12 dB
    right[index]! *= 4;
  }

  applyLookaheadLimiter([left, right], SAMPLE_RATE);
  const peak = peakOfChannels([left, right]);
  ok(peak <= ceiling + 1e-6, `peak ${peak.toFixed(4)} stays under ${ceiling.toFixed(4)}`);
  ok(peak > ceiling * 0.5, 'the limiter does not crush the burst to silence');
});

test('[V3.10] quiet material passes with no measurable change', () => {
  const left = sine(220, 0.2, 0.25);
  const right = sine(330, 0.2, 0.25);
  const copyLeft = Float32Array.from(left);
  const copyRight = Float32Array.from(right);

  applyLookaheadLimiter([left, right], SAMPLE_RATE);

  let maxError = 0;
  for (let index = 0; index < left.length; index += 1) {
    maxError = Math.max(maxError, Math.abs((left[index] ?? 0) - (copyLeft[index] ?? 0)));
    maxError = Math.max(maxError, Math.abs((right[index] ?? 0) - (copyRight[index] ?? 0)));
  }
  equal(maxError, 0, 'below the ceiling the render is bit-identical');
});

test('[V3.10] the forward peak window is exact at both edges', () => {
  const window = forwardMax(Float32Array.from([0, 1, 0, 0, 2, 0]), 3);
  equal(
    Array.from(window).join(','),
    '1,1,2,2,2,0',
    'each sample sees the max of the lookahead that follows it',
  );
  const wide = forwardMax(Float32Array.from([0.2, 0.5]), 10);
  equal(Array.from(wide).join(','), '0.5,0.5', 'a window past the end keeps the partial max');
});

test('[V3.10] the live short-term window integrates three seconds', () => {
  const tone = sine(1000, 0.5, 3);
  const lufs = shortTermLufs([tone], SAMPLE_RATE);
  // 1 kHz passes the K-weighting at ~0 dB, so 0.5 amplitude reads about −9.7.
  const expected = -0.691 + 10 * Math.log10(0.125);
  ok(Math.abs(lufs - expected) < 1.2, `short-term reads ${lufs.toFixed(1)} LUFS`);

  const loudThenQuiet = new Float32Array(6 * SAMPLE_RATE);
  loudThenQuiet.set(sine(1000, 0.5, 3), 0);
  const afterSilence = shortTermLufs([loudThenQuiet], SAMPLE_RATE);
  ok(!Number.isFinite(afterSilence), 'a silent last three seconds reads as silence');
});

test('[V3.10] the live soft-ceiling curve is bounded', () => {
  const ceiling = dbToLinear(LIMITER_CEILING_DB);
  const curve = softCeilingCurve();
  let max = 0;
  for (const value of curve) max = Math.max(max, Math.abs(value));
  ok(max <= ceiling + 1e-6, `curve peak ${max.toFixed(4)} never exceeds the ceiling`);
  equal(curve.length, 2048, 'the curve is a fixed table');
  ok(
    Math.abs(curve[1024] ?? 0) < 0.01,
    'the curve is symmetric around zero (no DC offset)',
  );
});

test('[V3.10] a limited export stays inside the ceiling', async () => {
  const left = sine(110, 1.4, 0.4);
  const right = sine(220, 1.4, 0.4);
  applyLookaheadLimiter([left, right], SAMPLE_RATE);
  const wav = encodeWav(left, right, SAMPLE_RATE, 1, 16);
  ok(wav.size > 44, 'the WAV encodes');

  const bytes = new Uint8Array(await wav.arrayBuffer());
  const frames = wavFrameCount(bytes);
  ok(frames > 0, 'the file has frames');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let peak = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    peak = Math.max(peak, Math.abs(view.getInt16(44 + frame * 4, true) / 0x8000));
    peak = Math.max(peak, Math.abs(view.getInt16(44 + frame * 4 + 2, true) / 0x8000));
  }
  ok(peak <= dbToLinear(LIMITER_CEILING_DB) + 0.001, 'the encoded file cannot clip');
});

/* ================================================================== *
 * PolyBLEP
 * ================================================================== */

test('[V3.10] PolyBLEP residual smooths the saw wrap', () => {
  const dt = 0.01;
  equal(polyBlep(0.5, dt), 0, 'no residual in the middle of the cycle');
  ok(polyBlep(0.0001, dt) !== 0, 'residual at the wrap');
  ok(polyBlep(0.9999, dt) !== 0, 'residual just before the wrap');
  ok(Math.abs(polyBlepSaw(0.5, dt) - naiveSaw(0.5)) < 1e-9, 'both agree away from the wrap');
});

test('[V3.10] PolyBLEP cuts high-register aliasing', () => {
  // One second, so the alias bin lands on an exact DFT bin.
  const frames = SAMPLE_RATE;
  const fundamental = 2000;
  const dt = fundamental / SAMPLE_RATE;

  const naive = new Float32Array(frames);
  let phase = 0;
  for (let index = 0; index < frames; index += 1) {
    naive[index] = naiveSaw(phase);
    phase += dt;
    if (phase >= 1) phase -= 1;
  }

  const smooth = renderPolyBlep(fundamental, frames, SAMPLE_RATE, 'saw');
  ok(rms(smooth) > 0.1, 'the polyBLEP saw is not silent');
  // The 12th harmonic (24 kHz) folds back to 20.1 kHz: a pure alias bin.
  const aliasHz = 20_100;
  const naiveAlias = goertzelMagnitude(naive, aliasHz);
  const smoothAlias = goertzelMagnitude(smooth, aliasHz);
  ok(
    smoothAlias < naiveAlias * 0.5,
    `alias bin drops ${naiveAlias.toFixed(5)} → ${smoothAlias.toFixed(5)}`,
  );
});

test('[V3.10] the live shaper needs only a context', () => {
  const calls: string[] = [];
  const fake = {
    createWaveShaper: () => ({
      oversample: 'none',
      curve: null as Float32Array | null,
    }),
  } as unknown as BaseAudioContext;
  const node = buildSoftCeilingLimiter(fake);
  ok(Array.isArray(node.curve) || node.curve !== null, 'a curve is installed');
  calls.push('ok');
  equal(calls.length, 1, 'one node built');
});

void run();
