/**
 * PulseDeck v3.10 — phase 2 of the music/tracker quality plan.
 *
 * What these checks prove, in this process:
 *
 *   • a chord keeps one velocity per pitch, strums on a per-voice offset, and
 *     `staccato` / `accent` reshape the gate and the level;
 *   • velocity reaches timbre, not just gain (filter brightness, FM index);
 *   • the local sample packs survive phase 2: harmonic-dependent decay, a real
 *     Karplus-Strong pluck at the right pitch, and a loop splice that does not
 *     step when it wraps.
 */

import {
  NOTE_LOUDNESS_EXPONENT,
  noteLevel,
  resolveNote,
  strumOffset,
} from '../src/audio/HybridVoiceManager';
import {
  LOOP_END_RATIO,
  LOOP_START_RATIO,
  loopWindowOf,
  renderKarplusStrong,
  renderSampleFrames,
} from '../src/audio/localSamples';
import { padBrightness } from '../src/audio/voices/atmosPad';
import { velocityBrightness } from '../src/audio/voices/metallicHook';
import { drumMicroVariation, HAT_CLUSTER_HZ } from '../src/audio/voices/drums';
import { equal, ok, run, test } from './harness';

function rms(data: Float32Array, from = 0, to = data.length): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += (data[index] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

function peak(data: Float32Array): number {
  let max = 0;
  for (const value of data) max = Math.max(max, Math.abs(value));
  return max;
}

/** Brightness proxy: energy of the first difference over total energy. */
function brightness(data: Float32Array, from: number, to: number): number {
  let signal = 0;
  let difference = 0;
  for (let index = Math.max(1, from); index < Math.min(data.length, to); index += 1) {
    const value = data[index] ?? 0;
    const previous = data[index - 1] ?? 0;
    signal += value * value;
    difference += (value - previous) ** 2;
  }
  return signal > 0 ? difference / signal : 0;
}

function chord(overrides: Record<string, unknown> = {}) {
  return {
    pitches: [60, 64, 67, 71],
    velocities: [0.2, 0.4, 0.6, 0.9],
    time: 1,
    durationSec: 0.4,
    gateSteps: 1,
    ...overrides,
  };
}

/* ================================================================== *
 * Note expression
 * ================================================================== */

test('[V3.10] every chord tone keeps its own velocity', () => {
  const resolved = resolveNote(chord());
  equal(resolved.voices.length, 4, 'one voice per pitch');
  equal(resolved.voices.map((voice) => voice.pitch), [60, 64, 67, 71], 'pitches stay in order');
  const levels = resolved.voices.map((voice) => voice.velocity);
  ok(levels[0]! < levels[1]!, 'softest tone stays soft');
  ok(levels[3]! > levels[2]!, 'hardest tone stays hard');
  equal(
    Math.abs(levels[3]! - 0.9 ** NOTE_LOUDNESS_EXPONENT) < 1e-9,
    true,
    'velocity follows the v^1.5 curve',
  );
});

test('[V3.10] chord strum staggers the voices and sits inside 0–35 ms', () => {
  const resolved = resolveNote(chord({ strumSec: 0.012 }));
  equal(resolved.voices[0]!.time, 1, 'first voice lands on the beat');
  equal(Math.abs(resolved.voices[2]!.time - 1.024) < 1e-9, true, 'third voice is 24 ms late');
  equal(strumOffset(1, 1), 0.035, 'strum is clamped to 35 ms per voice');
  equal(strumOffset(2, 0), 0, 'no strum means no offset');
});

test('[V3.10] staccato shortens the gate and accent lifts level and timbre', () => {
  const staccato = resolveNote(
    chord({ expression: { articulation: 'staccato', gain: 0.8 } }),
  );
  ok(Math.abs(staccato.durationSec - 0.18) < 1e-9, 'staccato holds 45% of the gate');
  equal(
    Math.abs(staccato.voices[3]!.velocity - 0.9 ** NOTE_LOUDNESS_EXPONENT * 0.8) < 1e-9,
    true,
    'the gain trim scales every voice',
  );

  const accent = resolveNote(chord({ expression: { articulation: 'accent' } }));
  equal(accent.accent, true, 'accent is reported to the voice');
  ok(accent.voices[3]!.velocity > 0.9 ** NOTE_LOUDNESS_EXPONENT, 'accent boosts the level');
  ok(noteLevel(0.5) < noteLevel(0.5, 1, true), 'accent helper matches');
});

test('[V3.10] velocity maps to timbre, not just loudness', () => {
  ok(velocityBrightness(0.2) < velocityBrightness(0.9), 'harder hits open the filter further');
  equal(velocityBrightness(0) > 0.4, true, 'even a ghost note keeps some body');
  const softPad = padBrightness(0.2);
  const hardPad = padBrightness(0.9);
  ok(hardPad.openHz > softPad.openHz, 'pad opens brighter on a hard chord');
  ok(hardPad.settleHz > softPad.settleHz, 'pad settles brighter too');

  for (const time of [0, 0.5, 1.25, 2.75]) {
    const variation = drumMicroVariation(time, 1);
    ok(variation >= 0.97 && variation <= 1.03, `hit ${time}s varies within ±3%`);
  }
  equal(HAT_CLUSTER_HZ.length, 6, 'six inharmonic hat partials');
});

/* ================================================================== *
 * Local samples
 * ================================================================== */

test('[V3.10] upper harmonics decay faster than the fundamental', () => {
  const frames = renderSampleFrames('piano', 60, 44_100, 1.6);
  const early = brightness(frames, 4_410, 8_820);
  const late = brightness(frames, 48_510, 57_500);
  ok(early > late * 1.5, `piano darkens as it rings (${early.toFixed(4)} → ${late.toFixed(4)})`);
});

test('[V3.10] Karplus-Strong pluck is non-silent, bounded and in tune', () => {
  const frames = renderKarplusStrong(57, 44_100, 1.2);
  ok(rms(frames, 1_000) > 0.01, 'the pluck rings');
  ok(peak(frames) <= 1, 'the pluck is bounded');

  // Pitch from autocorrelation over a settled window (zero crossings count
  // every harmonic, which would read far too high).
  const from = 2_205;
  const to = 22_050;
  let bestLag = 0;
  let bestScore = -Infinity;
  for (let lag = 60; lag <= 500; lag += 1) {
    let score = 0;
    for (let index = from; index + lag < to; index += 1) {
      score += (frames[index] ?? 0) * (frames[index + lag] ?? 0);
    }
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  const hz = 44_100 / Math.max(1, bestLag);
  ok(Math.abs(hz - 220) < 6, `A3 pluck measures ${hz.toFixed(1)} Hz (lag ${bestLag})`);

  const guitar = renderSampleFrames('guitar', 57, 44_100);
  ok(rms(guitar) > 0.01, 'the guitar pack uses the pluck renderer');
  ok(peak(guitar) <= 0.95, 'the pack is normalised');
});

test('[V3.10] loopable packs splice on zero crossings with no step', () => {
  const frames = renderSampleFrames('strings', 60, 44_100);
  const loop = loopWindowOf(frames);
  const ratioStart = loop.start / frames.length;
  const ratioEnd = loop.end / frames.length;
  ok(Math.abs(ratioStart - LOOP_START_RATIO) < 0.03, 'loop start near 40%');
  ok(Math.abs(ratioEnd - LOOP_END_RATIO) < 0.03, 'loop end near 85%');

  const before = frames[loop.start - 1] ?? 0;
  const atStart = frames[loop.start] ?? 0;
  ok(before < 0 && atStart >= 0, 'loop start is an upward zero crossing');

  // After the splice the material just before `end` equals the material just
  // before `start`, so wrapping continues the waveform.
  const length = Math.min(Math.floor((loop.end - loop.start) * 0.1), loop.start - 1, 2048);
  const step = Math.abs(
    (frames[loop.end - 1] ?? 0) - (frames[loop.start - 1] ?? 0),
  );
  ok(length >= 8, 'a real crossfade window exists');
  ok(step < peak(frames) * 0.08, `wrap step is tiny (${step.toFixed(5)})`);
});

void run();
