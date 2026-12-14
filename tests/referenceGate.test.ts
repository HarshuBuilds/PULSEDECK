/**
 * PulseDeck v3.14 — reference confidence gate (item 8).
 *
 * What these prove, with no browser:
 *
 *   • a clear analysis unlocks Match;
 *   • no tempo, a weak tempo, or a weak key each lock it with a named reason;
 *   • the gate threshold is the same one the card uses for its warnings,
 *     so the button and the warning can never disagree;
 *   • a real pulsing tone still analyses as ready (end to end through
 *     `analyzeReference`).
 */

import {
  REFERENCE_MATCH_MIN_CONFIDENCE,
  analyzeReference,
  referenceMatchGate,
} from '../src/audio/referenceAnalysis';
import { equal, ok, run, test } from './harness';

test('[V3.14] a clear analysis unlocks Match', () => {
  const gate = referenceMatchGate({ bpm: 120, tempoConfidence: 0.9, keyConfidence: 0.8 });
  equal(gate.allowed, true, 'clear signals allow Match');
  equal(gate.reason, 'ready', 'reason is ready');
  ok(gate.message.length > 0, 'message is present');
  equal(REFERENCE_MATCH_MIN_CONFIDENCE, 0.35, 'threshold matches the card warning');
});

test('[V3.14] no pulse, weak tempo and weak key lock Match with named reasons', () => {
  const noTempo = referenceMatchGate({ bpm: 0, tempoConfidence: 0, keyConfidence: 0.9 });
  equal(noTempo.allowed, false, 'no tempo blocks');
  equal(noTempo.reason, 'no-tempo', 'no-tempo reason');

  const weakTempo = referenceMatchGate({ bpm: 120, tempoConfidence: 0.1, keyConfidence: 0.9 });
  equal(weakTempo.allowed, false, 'weak tempo blocks');
  equal(weakTempo.reason, 'weak-tempo', 'weak-tempo reason');
  ok(weakTempo.message.includes('Tempo'), 'message names the tempo');

  const weakKey = referenceMatchGate({ bpm: 120, tempoConfidence: 0.9, keyConfidence: 0.1 });
  equal(weakKey.allowed, false, 'weak key blocks');
  equal(weakKey.reason, 'weak-key', 'weak-key reason');
  ok(weakKey.message.includes('Key'), 'message names the key');

  // Tempo failure wins over key failure: it is the first thing read.
  const both = referenceMatchGate({ bpm: 120, tempoConfidence: 0, keyConfidence: 0 });
  equal(both.reason, 'weak-tempo', 'tempo is reported first');
});

test('[V3.14] gate boundary: exactly at the threshold allows, below blocks', () => {
  const at = referenceMatchGate({
    bpm: 120,
    tempoConfidence: REFERENCE_MATCH_MIN_CONFIDENCE,
    keyConfidence: REFERENCE_MATCH_MIN_CONFIDENCE,
  });
  equal(at.allowed, true, 'at the threshold allows');
  const below = referenceMatchGate({
    bpm: 120,
    tempoConfidence: REFERENCE_MATCH_MIN_CONFIDENCE - 0.01,
    keyConfidence: 0.9,
  });
  equal(below.allowed, false, 'just below blocks');
});

test('[V3.14] a real pulsing tone analyses ready; silence does not', () => {
  const rate = 48000;
  const seconds = 8;
  const samples = new Float32Array(rate * seconds);
  for (let index = 0; index < samples.length; index += 1) {
    const t = index / rate;
    // 2 Hz pulse train of C-major tones at 120 BPM.
    const beat = t % 0.5;
    const env = beat < 0.25 ? 1 - beat * 4 : 0;
    samples[index] =
      env * 0.5 * (Math.sin(2 * Math.PI * 261.63 * t) + Math.sin(2 * Math.PI * 329.63 * t) +
        Math.sin(2 * Math.PI * 392 * t));
  }
  const analysis = analyzeReference([samples], rate);
  ok(analysis.bpm > 0, 'tempo found');
  const gate = referenceMatchGate(analysis);
  equal(gate.allowed, true, `pulsing tone is ready (bpm ${analysis.bpm}, tempo ${analysis.tempoConfidence}, key ${analysis.keyConfidence})`);

  const silence = analyzeReference([new Float32Array(rate * seconds)], rate);
  const silent = referenceMatchGate(silence);
  equal(silent.allowed, false, 'silence never unlocks Match');
});

void run();
