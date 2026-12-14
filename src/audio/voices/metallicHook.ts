/**
 * LEAD HOOK — one lane, three characters.
 *
 *   cowbell  the classic dual-square metallic pluck at an exact 1 : 1.4815
 *            frequency ratio through a resonant band-pass (Q = 4.5)
 *   fm       a softer FM bell / electric-piano tone for dusty lo-fi hooks
 *   saw      a detuned sawtooth lead for the neon synthwave arpeggio
 *
 * v3.10: velocity now shapes timbre, not just level (filter peak, band-pass
 * centre, FM index), notes honour their gate length, and `bendSemitones` /
 * `vibratoDepth` / `glideFromHz` add real melodic expression. Every mode is
 * still built from native oscillators and filters only.
 */

const COWBELL_RATIO = 1.4815;
const VIBRATO_HZ = 5.5;
const GLIDE_SEC = 0.09;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Target pitch after a bend, in Hz. */
export function bendTarget(hz: number, bendSemitones = 0): number {
  return hz * 2 ** (clamp(bendSemitones, -2, 2) / 12);
}

/** Filter peak multiplier for a velocity (soft notes stay dark). */
export function velocityBrightness(velocity: number): number {
  return 0.45 + clamp01(velocity) * 1.1;
}

export type HookVoice = 'cowbell' | 'fm' | 'saw';

export interface HookTrigger {
  time: number;
  frequency: number;
  velocity: number;
  mode: HookVoice;
  accent?: boolean;
  /** v3.10 — sounding length; `saw` uses it as its gate. */
  durationSec?: number;
  /** v3.10 — pitch bend in semitones, −2 … 2. */
  bendSemitones?: number;
  /** v3.10 — 0–1 vibrato depth. */
  vibratoDepth?: number;
  /** v3.10 — portamento start frequency. */
  glideFromHz?: number;
}

export class MetallicHook {
  private readonly ctx: BaseAudioContext;
  private readonly output: GainNode;

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = 1.4;
    this.output.connect(destination);
  }

  trigger(trigger: HookTrigger): void {
    switch (trigger.mode) {
      case 'fm':
        this.playFmBell(trigger);
        break;
      case 'saw':
        this.playSawLead(trigger);
        break;
      default:
        this.playCowbell(trigger);
        break;
    }
  }

  /** Ramp an oscillator into its bent pitch, optionally gliding from the last note. */
  private tuneOscillator(
    osc: OscillatorNode,
    trigger: HookTrigger,
    stopAt: number,
    ratio = 1,
  ): number {
    const target = bendTarget(trigger.frequency, trigger.bendSemitones) * ratio;
    const from =
      trigger.glideFromHz && trigger.glideFromHz > 0
        ? bendTarget(trigger.glideFromHz, trigger.bendSemitones) * ratio
        : target;
    osc.frequency.setValueAtTime(from, trigger.time);
    if (Math.abs(from - target) > 0.01) {
      osc.frequency.exponentialRampToValueAtTime(target, trigger.time + GLIDE_SEC);
    }
    this.addVibrato(osc, trigger, stopAt);
    return target;
  }

  private addVibrato(osc: OscillatorNode, trigger: HookTrigger, stopAt: number): void {
    const depth = clamp01(trigger.vibratoDepth ?? 0);
    if (depth <= 0) return;
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = VIBRATO_HZ;
    const amount = this.ctx.createGain();
    // 45 cents at full depth keeps the pitch readable.
    amount.gain.value = depth * 45;
    lfo.connect(amount).connect(osc.detune);
    lfo.start(trigger.time);
    lfo.stop(stopAt);
  }

  private playCowbell(trigger: HookTrigger): void {
    const { time } = trigger;
    const velocity = clamp01(trigger.velocity);
    const level = velocity * (trigger.accent ? 1 : 0.86);
    const decay = trigger.accent ? 0.26 : 0.2;

    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    // Velocity moves the resonance up a little and adds bite.
    band.frequency.value = Math.min(
      3400,
      Math.max(400, trigger.frequency * 1.18 * (0.9 + velocity * 0.28)),
    );
    band.Q.value = 4.5 + velocity * 1.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 1.1), time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    const stopAt = time + decay + 0.05;
    for (const [ratio, weight] of [
      [1, 0.5],
      [COWBELL_RATIO, 0.42],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      this.tuneOscillator(osc, trigger, stopAt, ratio);

      const oscGain = this.ctx.createGain();
      // The inharmonic partial carries the velocity edge.
      oscGain.gain.value = ratio === 1 ? weight : weight * (0.7 + velocity * 0.5);

      osc.connect(oscGain).connect(band);
      osc.start(time);
      osc.stop(stopAt);
    }

    band.connect(gain).connect(this.output);
  }

  private playFmBell(trigger: HookTrigger): void {
    const { time } = trigger;
    const velocity = clamp01(trigger.velocity);
    const level = velocity * (trigger.accent ? 1 : 0.85);
    const decay = trigger.accent ? 1.1 : 0.85;
    const stopAt = time + decay + 0.05;

    const carrier = this.ctx.createOscillator();
    carrier.type = 'sine';
    const carrierHz = this.tuneOscillator(carrier, trigger, stopAt);

    const modulator = this.ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(carrierHz * 2, time);

    // Soft hits stay bell-soft; hard hits grow upper sidebands. The plan pins
    // the index curve at 0.38 + v * 0.92.
    const index = this.ctx.createGain();
    const peakIndex = 0.38 + velocity * 0.92;
    index.gain.setValueAtTime(carrierHz * peakIndex, time);
    index.gain.exponentialRampToValueAtTime(Math.max(1, carrierHz * 0.35), time + 0.45);
    modulator.connect(index).connect(carrier.frequency);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.43), time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    carrier.connect(gain).connect(this.output);
    carrier.start(time);
    carrier.stop(stopAt);
    modulator.start(time);
    modulator.stop(stopAt);
  }

  private playSawLead(trigger: HookTrigger): void {
    const { time } = trigger;
    const velocity = clamp01(trigger.velocity);
    const level = velocity * (trigger.accent ? 1 : 0.88);
    // v3.10 — the note's gate now sets the length instead of a fixed decay.
    const decay = clamp(
      trigger.durationSec ?? (trigger.accent ? 0.45 : 0.32),
      0.08,
      1.6,
    );

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 5.5;
    const brightness = velocityBrightness(velocity);
    filter.frequency.setValueAtTime(
      Math.min(10_500, trigger.frequency * 8 * brightness),
      time,
    );
    filter.frequency.exponentialRampToValueAtTime(
      Math.min(2600, trigger.frequency * 2.4),
      time + Math.min(0.22, decay * 0.7),
    );

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.32), time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    const stopAt = time + decay + 0.05;
    for (const detune of [-7, 7]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      this.tuneOscillator(osc, trigger, stopAt);
      osc.detune.setValueAtTime(detune, time);

      const oscGain = this.ctx.createGain();
      oscGain.gain.value = 0.5;

      osc.connect(oscGain).connect(filter);
      osc.start(time);
      osc.stop(stopAt);
    }

    filter.connect(gain).connect(this.output);
  }
}
