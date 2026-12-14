/**
 * PulseDeck — PolyBLEP synth worklet (v3.10).
 *
 * Eight pre-allocated voices, no allocation inside `process()`, PolyBLEP
 * saw/square oscillators, a per-voice resonant low-pass and velocity-to-filter
 * mapping. Silent voices sleep below −60 dB so an idle lead costs nothing.
 *
 * Messages: { type: 'note', time, frequency, velocity, durationSec,
 *             bendSemitones, vibratoDepth, glideFromHz, accent }
 */

const VOICE_COUNT = 8;
const SLEEP_LEVEL = 0.001;

function polyBlep(t, dt) {
  if (dt <= 0) return 0;
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** PolyBLEP pulse/square: two residuals, one per edge. */
function polyBlepPulse(t, dt, width) {
  const pulse = t < width ? 1 : -1;
  return pulse + polyBlep(t, dt) - polyBlep((t - width + 1) % 1, dt);
}

class PolyBlepSynth extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = [];
    for (let index = 0; index < VOICE_COUNT; index += 1) {
      this.voices.push({
        active: false,
        phase: 0,
        frequency: 440,
        targetHz: 440,
        glideRate: 1,
        velocity: 0,
        envelope: 0,
        decay: 0.9995,
        cutoff: 1800,
        filterState: 0,
        vibratoPhase: 0,
        vibratoDepth: 0,
        bend: 1,
        shape: 0,
        width: 0.5,
      });
    }
    this.port.onmessage = (event) => this.handle(event.data);
  }

  handle(message) {
    if (!message || message.type !== 'note') return;

    let voice = this.voices.find((candidate) => !candidate.active);
    if (!voice) {
      // Steal the quietest voice rather than refusing the note.
      voice = this.voices.reduce((quietest, candidate) =>
        candidate.envelope < quietest.envelope ? candidate : quietest,
      );
    }

    const frequency = clamp(Number(message.frequency) || 440, 20, 12000);
    voice.active = true;
    voice.frequency = Number(message.glideFromHz) > 0 ? Number(message.glideFromHz) : frequency;
    voice.targetHz = frequency;
    voice.glideRate = 0.0004;
    voice.velocity = clamp(Number(message.velocity) || 0.8, 0, 1);
    voice.bend = 2 ** (clamp(Number(message.bendSemitones) || 0, -2, 2) / 12);
    voice.vibratoDepth = clamp(Number(message.vibratoDepth) || 0, 0, 1);
    voice.vibratoPhase = 0;
    // 0 = saw, 1 = square, 2 = pulse at `pulseWidth`.
    voice.shape = message.shape === 'square' ? 1 : message.shape === 'pulse' ? 2 : 0;
    voice.width = clamp(Number(message.pulseWidth) || 0.5, 0.05, 0.95);
    // Full level at the transient; `decay` then walks the gate down to sleep.
    voice.envelope = 1;
    const duration = clamp(Number(message.durationSec) || 0.2, 0.02, 8);
    // Exponential decay that reaches the sleep threshold at the note's gate.
    voice.decay = Math.exp(Math.log(SLEEP_LEVEL) / (duration * sampleRate));
    voice.phase = 0;
    voice.filterState = 0;
    // Velocity opens the filter: soft notes stay dark, hard notes bark.
    voice.cutoff = clamp(400 + voice.velocity ** 1.4 * 7200, 300, 12000);
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output.length > 1 ? output[1] : output[0];

    for (let index = 0; index < left.length; index += 1) left[index] = 0;

    for (const voice of this.voices) {
      if (!voice.active) continue;

      for (let index = 0; index < left.length; index += 1) {
        // Portamento toward the target pitch.
        if (voice.frequency !== voice.targetHz) {
          voice.frequency += (voice.targetHz - voice.frequency) * voice.glideRate;
          if (Math.abs(voice.targetHz - voice.frequency) < 0.01) {
            voice.frequency = voice.targetHz;
          }
        }

        let vibrato = 1;
        if (voice.vibratoDepth > 0) {
          voice.vibratoPhase += (2 * Math.PI * 5.5) / sampleRate;
          vibrato = 1 + Math.sin(voice.vibratoPhase) * voice.vibratoDepth * 0.026;
        }

        const hz = clamp(voice.frequency * voice.bend * vibrato, 10, sampleRate * 0.45);
        const dt = hz / sampleRate;
        const wave =
          voice.shape === 0
            ? 2 * voice.phase - 1 - polyBlep(voice.phase, dt)
            : polyBlepPulse(voice.phase, dt, voice.shape === 1 ? 0.5 : voice.width);

        // One-pole resonant-ish low-pass.
        const coefficient = clamp((2 * Math.PI * voice.cutoff) / sampleRate, 0.001, 1);
        voice.filterState += coefficient * (wave - voice.filterState);

        voice.envelope *= voice.decay;
        left[index] += voice.filterState * voice.envelope * voice.velocity * 0.9;
        right[index] = left[index];

        voice.phase += dt;
        if (voice.phase >= 1) voice.phase -= 1;
      }

      if (voice.envelope <= SLEEP_LEVEL) {
        voice.active = false;
        voice.envelope = 0;
      }
    }

    return true;
  }
}

registerProcessor('pulse-polyblep-synth', PolyBlepSynth);
