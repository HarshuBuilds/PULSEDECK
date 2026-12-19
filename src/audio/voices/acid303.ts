/**
 * ACID 303 — resonant saw/square acid filter-envelope bass voice.
 *
 * Monophonic voice stealing + exponential portamento glide + resonant
 * low-pass filter envelope + diode-style soft saturation, giving `acid_303`
 * its own squelching character instead of aliasing `Titan808`.
 */

import { velocityCutoffHz } from '../velocityTimbre';

const MIN_HZ = 20;
const GLIDE_SEC = 0.075;
const VIBRATO_HZ = 5.5;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

const acidDriveCache = new Map<number, Float32Array<ArrayBuffer>>();

function createAcidCurve(drive = 0.55): Float32Array<ArrayBuffer> {
  const key = Math.round(clamp01(drive) * 10);
  const cached = acidDriveCache.get(key);
  if (cached) return cached;

  const samples = 1024;
  const curve = new Float32Array(samples);
  const amount = 1.6 + (key / 10) * 3.4;
  const norm = Math.tanh(amount);
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    // Slight asymmetry for classic diode warmth.
    curve[i] = Math.tanh((x + 0.08 * x * x) * amount) / norm;
  }
  acidDriveCache.set(key, curve);
  return curve;
}

export interface Acid303Trigger {
  time: number;
  frequency: number;
  velocity: number;
  durationSec: number;
  glideFromHz?: number;
  accent?: boolean;
  bendSemitones?: number;
  vibratoDepth?: number;
  waveform?: 'sawtooth' | 'square';
}

export class Acid303Voice {
  private readonly ctx: BaseAudioContext;
  private readonly shaper: WaveShaperNode;
  private readonly output: GainNode;
  private activeBody: { gain: GainNode; oscs: OscillatorNode[] } | null = null;

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';
    this.shaper.curve = createAcidCurve(0.55);

    this.output = ctx.createGain();
    this.output.gain.value = 0.72;

    this.shaper.connect(this.output).connect(destination);
  }

  private stealActive(time: number): void {
    const active = this.activeBody;
    if (!active) return;
    try {
      active.gain.gain.cancelScheduledValues(time);
      active.gain.gain.setTargetAtTime(0.0001, time, 0.002);
    } catch {
      // Headless backends without scheduled cancels still stop the oscillators below.
    }
    for (const osc of active.oscs) {
      try {
        osc.stop(time + 0.008);
      } catch {
        // Already stopped.
      }
    }
    this.activeBody = null;
  }

  trigger(trigger: Acid303Trigger): void {
    const { time } = trigger;
    const velocity = clamp01(trigger.velocity);
    const accent = trigger.accent === true;
    const bend = 2 ** (clamp(trigger.bendSemitones ?? 0, -2, 2) / 12);
    const targetHz = Math.max(MIN_HZ, trigger.frequency * bend);
    const fromHz =
      trigger.glideFromHz && trigger.glideFromHz > 0
        ? Math.max(MIN_HZ, trigger.glideFromHz * bend)
        : targetHz;
    const hold = clamp(trigger.durationSec, 0.04, 2.0);
    const release = 0.045;
    const stopAt = time + hold + release + 0.02;

    this.stealActive(time);

    const osc = this.ctx.createOscillator();
    osc.type = trigger.waveform ?? (accent ? 'square' : 'sawtooth');
    osc.frequency.setValueAtTime(fromHz, time);
    if (Math.abs(fromHz - targetHz) > 0.05) {
      osc.frequency.exponentialRampToValueAtTime(targetHz, time + GLIDE_SEC);
    }

    const oscs: OscillatorNode[] = [osc];
    const vibrato = clamp01(trigger.vibratoDepth ?? 0);
    if (vibrato > 0) {
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = VIBRATO_HZ;
      const depth = this.ctx.createGain();
      depth.gain.value = vibrato * 30;
      lfo.connect(depth).connect(osc.detune);
      lfo.start(time);
      lfo.stop(stopAt);
      oscs.push(lfo);
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = accent ? 11.5 : 7.5;
    const baseCutoff = velocityCutoffHz(velocity, 220, 260);
    const peakCutoff = Math.min(
      this.ctx.sampleRate * 0.44,
      velocityCutoffHz(velocity, 1320, 2060) + (accent ? 2600 : 0),
    );
    filter.frequency.setValueAtTime(peakCutoff, time);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(120, baseCutoff),
      time + (accent ? 0.19 : 0.14),
    );

    const env = this.ctx.createGain();
    const peakGain = Math.max(0.0002, (0.38 + velocity * 0.45) * (accent ? 1.2 : 1));
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peakGain, time + 0.003);
    env.gain.setValueAtTime(peakGain * 0.85, time + hold);
    env.gain.exponentialRampToValueAtTime(0.0001, time + hold + release);

    osc.connect(filter).connect(env).connect(this.shaper);
    osc.start(time);
    osc.stop(stopAt);

    this.activeBody = { gain: env, oscs };
  }

  dispose(): void {
    this.stealActive(this.ctx.currentTime);
    try {
      this.shaper.disconnect();
      this.output.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}
