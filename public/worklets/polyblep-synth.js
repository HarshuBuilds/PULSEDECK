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
const QUEUE_CAPACITY = 128;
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
        gain: 0,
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

    // Pre-allocated ring buffer for sample-accurate future note scheduling.
    this.queue = [];
    for (let index = 0; index < QUEUE_CAPACITY; index += 1) {
      this.queue.push({
        pending: false,
        time: 0,
        frequency: 440,
        glideFromHz: 0,
        velocity: 0.8,
        bendSemitones: 0,
        vibratoDepth: 0,
        shape: 'saw',
        pulseWidth: 0.5,
        durationSec: 0.2,
        accent: false,
      });
    }
    this.queueWrite = 0;
    this.pendingCount = 0;

    this.port.onmessage = (event) => this.handle(event.data);
  }

  activateNote(note) {
    let voice = this.voices.find((candidate) => !candidate.active);
    if (!voice) {
      // Steal the quietest voice rather than refusing the note.
      voice = this.voices.reduce((quietest, candidate) =>
        candidate.envelope < quietest.envelope ? candidate : quietest,
      );
    }

    const frequency = clamp(Number(note.frequency) || 440, 20, 12000);
    const accent = note.accent === true;
    voice.active = true;
    voice.frequency = Number(note.glideFromHz) > 0 ? Number(note.glideFromHz) : frequency;
    voice.targetHz = frequency;
    voice.glideRate = 0.0004;
    voice.velocity = clamp(Number(note.velocity) || 0.8, 0, 1);
    voice.gain = clamp(voice.velocity * (accent ? 1.15 : 1), 0, 1.25);
    voice.bend = 2 ** (clamp(Number(note.bendSemitones) || 0, -2, 2) / 12);
    voice.vibratoDepth = clamp(Number(note.vibratoDepth) || 0, 0, 1);
    voice.vibratoPhase = 0;
    // 0 = saw, 1 = square, 2 = pulse at `pulseWidth`.
    voice.shape = note.shape === 'square' ? 1 : note.shape === 'pulse' ? 2 : 0;
    voice.width = clamp(Number(note.pulseWidth) || 0.5, 0.05, 0.95);
    // Full level at the transient; `decay` then walks the gate down to sleep.
    voice.envelope = 1;
    const duration = clamp(Number(note.durationSec) || 0.2, 0.02, 8);
    // Exponential decay that reaches the sleep threshold at the note's gate.
    voice.decay = Math.exp(Math.log(SLEEP_LEVEL) / (duration * sampleRate));
    voice.phase = 0;
    voice.filterState = 0;
    // Velocity and accent open the filter: soft notes stay dark, accented notes bark.
    voice.cutoff = clamp((400 + voice.velocity ** 1.4 * 7200) * (accent ? 1.35 : 1), 300, 14000);
  }

  handle(message) {
    if (!message || message.type !== 'note') return;

    const noteTime = Number(message.time);
    const now = typeof currentTime === 'number' ? currentTime : 0;
    if (!Number.isFinite(noteTime) || noteTime <= now) {
      this.activateNote(message);
      return;
    }

    // Queue into an available pre-allocated slot (ring fallback if full).
    let slot = null;
    for (let offset = 0; offset < QUEUE_CAPACITY; offset += 1) {
      const index = (this.queueWrite + offset) % QUEUE_CAPACITY;
      if (!this.queue[index].pending) {
        slot = this.queue[index];
        this.queueWrite = (index + 1) % QUEUE_CAPACITY;
        break;
      }
    }
    if (!slot) {
      slot = this.queue[this.queueWrite];
      this.queueWrite = (this.queueWrite + 1) % QUEUE_CAPACITY;
    } else {
      this.pendingCount += 1;
    }

    slot.pending = true;
    slot.time = noteTime;
    slot.frequency = message.frequency;
    slot.glideFromHz = message.glideFromHz ?? 0;
    slot.velocity = message.velocity;
    slot.bendSemitones = message.bendSemitones ?? 0;
    slot.vibratoDepth = message.vibratoDepth ?? 0;
    slot.shape = message.shape ?? 'saw';
    slot.pulseWidth = message.pulseWidth ?? 0.5;
    slot.durationSec = message.durationSec ?? 0.2;
    slot.accent = message.accent === true;
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output.length > 1 ? output[1] : output[0];
    const now = typeof currentTime === 'number' ? currentTime : 0;

    for (let index = 0; index < left.length; index += 1) {
      if (this.pendingCount > 0) {
        const frameTime = now + index / sampleRate;
        for (let q = 0; q < QUEUE_CAPACITY; q += 1) {
          const slot = this.queue[q];
          if (slot.pending && frameTime >= slot.time) {
            slot.pending = false;
            this.pendingCount -= 1;
            this.activateNote(slot);
          }
        }
      }

      let sample = 0;
      for (let v = 0; v < VOICE_COUNT; v += 1) {
        const voice = this.voices[v];
        if (!voice.active) continue;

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

        // One-pole low-pass.
        const coefficient = clamp((2 * Math.PI * voice.cutoff) / sampleRate, 0.001, 1);
        voice.filterState += coefficient * (wave - voice.filterState);

        voice.envelope *= voice.decay;
        sample += voice.filterState * voice.envelope * voice.gain * 0.9;

        voice.phase += dt;
        if (voice.phase >= 1) voice.phase -= 1;

        if (voice.envelope <= SLEEP_LEVEL) {
          voice.active = false;
          voice.envelope = 0;
        }
      }

      left[index] = sample;
      if (right !== left) right[index] = sample;
    }

    return true;
  }
}

registerProcessor('pulse-polyblep-synth', PolyBlepSynth);
