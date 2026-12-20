/**
 * PulseDeck — Phase 10 optional: local audio reference transcription
 * (WAV decode → monophonic pitch tracking → ReferenceGuide) and contour
 * invariance under transposition.
 */

import {
  transcribePcmToGuide,
  transcribeWavToGuide,
} from '../src/audio/referenceTranscription';
import { decodeWav } from '../src/audio/wavDecoder';
import { guideContour, type ReferenceGuide } from '../src/music/referenceGuide';
import { equal, ok as okRaw, run, test } from './harness';

const eq = <T,>(actual: T, expected: T, message = 'values are equal'): void =>
  equal(actual, expected, message);
const ok = (value: unknown, message = 'expected a truthy value'): void => okRaw(value, message);

const SR = 22_050;

function encodeWavPcm16(samples: Float32Array, sampleRate = SR, channels = 1): Uint8Array {
  const bytesPerSample = 2;
  const dataLength = samples.length * bytesPerSample;
  const bytes = new Uint8Array(44 + dataLength);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample * channels, true);
  view.setUint16(32, bytesPerSample * channels, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLength, true);
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(44 + index * 2, Math.round(clamped * 32767), true);
  }
  return bytes;
}

function melodyPcm(freqs: number[], noteSec = 0.3, gapSec = 0.12, amplitude = 0.45): Float32Array {
  const noteFrames = Math.round(noteSec * SR);
  const gapFrames = Math.round(gapSec * SR);
  const total = freqs.length * (noteFrames + gapFrames);
  const out = new Float32Array(total);
  freqs.forEach((freq, noteIndex) => {
    const start = noteIndex * (noteFrames + gapFrames);
    for (let i = 0; i < noteFrames; i += 1) {
      const t = i / SR;
      const attack = Math.min(1, i / (0.01 * SR));
      const release = Math.min(1, (noteFrames - i) / (0.01 * SR));
      out[start + i] = Math.sin(2 * Math.PI * freq * t) * amplitude * attack * release;
    }
  });
  return out;
}

test('[REF-AUDIO] decodeWav decodes PCM16 mono/stereo and rejects non-WAV bytes', () => {
  const stereo = new Float32Array(200);
  for (let i = 0; i < 100; i += 1) {
    stereo[i * 2] = Math.sin(i * 0.1) * 0.5;
    stereo[i * 2 + 1] = Math.cos(i * 0.1) * 0.25;
  }
  const bytes = encodeWavPcm16(stereo, SR, 2);
  const decoded = decodeWav(bytes);
  eq(decoded.sampleRate, SR);
  eq(decoded.bitDepth, 16);
  eq(decoded.channels.length, 2);
  eq(decoded.channels[0]!.length, 100);
  ok(Math.abs((decoded.channels[0]![10] ?? 0) - (stereo[20] ?? 0)) < 0.001);
  ok(Math.abs((decoded.channels[1]![10] ?? 0) - (stereo[21] ?? 0)) < 0.001);
  let threw = false;
  try {
    decodeWav(new Uint8Array([1, 2, 3, 4]));
  } catch {
    threw = true;
  }
  ok(threw, 'non-WAV bytes are rejected with a clear error');
});

test('[REF-AUDIO] transcribes a synthetic sine melody into deterministic notes and chord roots', () => {
  const freqs = [261.63, 329.63, 392.0, 523.25];
  const pcm = melodyPcm(freqs);
  const guide = transcribePcmToGuide(pcm, SR, { bpm: 120, meter: '4/4', sourceName: 'sine-melody.wav' });
  eq(guide.sourceName, 'sine-melody.wav');
  eq(guide.bpm, 120);
  eq(guide.timeSignature, '4/4');
  eq(guide.ticksPerBar, 3840);
  ok(guide.melody.length >= 4, `expected at least 4 notes, got ${guide.melody.length}`);
  const expected = [60, 64, 67, 72];
  for (let i = 0; i < expected.length; i += 1) {
    const note = guide.melody[i]!;
    ok(
      Math.abs(note.pitch - expected[i]!) <= 1,
      `note ${i} expected ~${expected[i]}, got ${note.pitch}`,
    );
    ok(note.durationTicks > 0 && note.velocity > 0 && note.velocity <= 1);
  }
  for (let i = 1; i < guide.melody.length; i += 1) {
    ok(guide.melody[i]!.tick >= guide.melody[i - 1]!.tick, 'notes stay in tick order');
  }
  ok(guide.chordRoots.length >= 1, 'chord roots generated for voiced bars');
  ok(guide.bars >= 1 && guide.totalTicks === guide.bars * 3840);

  const again = transcribePcmToGuide(pcm, SR, { bpm: 120, meter: '4/4', sourceName: 'sine-melody.wav' });
  eq(JSON.stringify(again), JSON.stringify(guide), 'transcription is deterministic');

  const second = transcribePcmToGuide(melodyPcm(freqs), SR, { bpm: 120, meter: '4/4' });
  eq(JSON.stringify(second.melody), JSON.stringify(guide.melody));
});

test('[REF-AUDIO] WAV transcription preserves contour after transposition and ignores silence', () => {
  const base = transcribeWavToGuide(encodeWavPcm16(melodyPcm([261.63, 329.63, 392.0, 523.25])), {
    bpm: 120,
  });
  const shifted = transcribeWavToGuide(encodeWavPcm16(melodyPcm([293.66, 369.99, 440.0, 587.33])), {
    bpm: 120,
  });
  const baseContour = guideContour(base);
  const shiftedContour = guideContour(shifted);
  ok(baseContour.intervals.length === 3, `expected 4 notes (3 intervals), got ${baseContour.intervals.length}`);
  eq(JSON.stringify(shiftedContour.intervals), JSON.stringify(baseContour.intervals));

  const silence = transcribePcmToGuide(new Float32Array(SR), SR, { bpm: 120 });
  eq(silence.melody.length, 0);
  eq(silence.chordRoots.length, 0);
  ok(silence.bars >= 1);

  // Mono vs duplicated stereo produce the same guide.
  const mono = melodyPcm([261.63, 329.63]);
  const stereoGuide = transcribePcmToGuide([mono, mono], SR, { bpm: 120 });
  const monoGuide = transcribePcmToGuide(mono, SR, { bpm: 120 });
  eq(JSON.stringify(stereoGuide), JSON.stringify(monoGuide));

  const tiny = transcribePcmToGuide(new Float32Array(100), SR, { bpm: 120 });
  ok(tiny.melody.length === 0);
  ok(typeof (base as ReferenceGuide).bpm === 'number');
});

void run();
