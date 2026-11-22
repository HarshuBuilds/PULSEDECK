/**
 * LEAD HOOK — one lane, three characters.
 *
 *   cowbell  the classic dual-square metallic pluck at an exact 1 : 1.4815
 *            frequency ratio through a resonant band-pass (Q = 4.5)
 *   fm       a softer FM bell / electric-piano tone for dusty lo-fi hooks
 *   saw      a detuned sawtooth lead for the neon synthwave arpeggio
 *
 * Every mode is built from native oscillators and filters only.
 */

const COWBELL_RATIO = 1.4815;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export type HookVoice = 'cowbell' | 'fm' | 'saw';

export interface HookTrigger {
  time: number;
  frequency: number;
  velocity: number;
  mode: HookVoice;
  accent?: boolean;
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

  private playCowbell({ time, frequency, velocity, accent }: HookTrigger): void {
    const level = clamp01(velocity) * (accent ? 1 : 0.86);
    const decay = accent ? 0.26 : 0.2;

    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = Math.min(3200, Math.max(420, frequency * 1.18));
    band.Q.value = 4.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 1.1), time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    for (const [ratio, weight] of [
      [1, 0.5],
      [COWBELL_RATIO, 0.42],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(frequency * ratio, time);

      const oscGain = this.ctx.createGain();
      oscGain.gain.value = weight;

      osc.connect(oscGain).connect(band);
      osc.start(time);
      osc.stop(time + decay + 0.05);
    }

    band.connect(gain).connect(this.output);
  }

  private playFmBell({ time, frequency, velocity, accent }: HookTrigger): void {
    const level = clamp01(velocity) * (accent ? 1 : 0.85);
    const decay = accent ? 1.1 : 0.85;

    const carrier = this.ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(frequency, time);

    const modulator = this.ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(frequency * 2, time);

    const index = this.ctx.createGain();
    index.gain.setValueAtTime(frequency * 2.6, time);
    index.gain.exponentialRampToValueAtTime(Math.max(1, frequency * 0.35), time + 0.45);
    modulator.connect(index).connect(carrier.frequency);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.43), time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    carrier.connect(gain).connect(this.output);
    carrier.start(time);
    carrier.stop(time + decay + 0.05);
    modulator.start(time);
    modulator.stop(time + decay + 0.05);
  }

  private playSawLead({ time, frequency, velocity, accent }: HookTrigger): void {
    const level = clamp01(velocity) * (accent ? 1 : 0.88);
    const decay = accent ? 0.45 : 0.32;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 5.5;
    filter.frequency.setValueAtTime(Math.min(9000, frequency * 8), time);
    filter.frequency.exponentialRampToValueAtTime(Math.min(2400, frequency * 2.4), time + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.32), time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    for (const detune of [-7, 7]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(frequency, time);
      osc.detune.setValueAtTime(detune, time);

      const oscGain = this.ctx.createGain();
      oscGain.gain.value = 0.5;

      osc.connect(oscGain).connect(filter);
      osc.start(time);
      osc.stop(time + decay + 0.05);
    }

    filter.connect(gain).connect(this.output);
  }
}
