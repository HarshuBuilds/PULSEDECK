/**
 * PulseDeck v3.18 — Karplus-Strong plucked-string voice (Phase 6).
 *
 * Renders the pluck with the pure core (`dsp/karplusStrong.ts`) and plays it
 * as an AudioBufferSourceNode, so live playback and offline export produce the
 * same deterministic buffer for the same seed.
 */

import { renderKarplusStrong } from '../dsp/karplusStrong';

export interface KarplusTrigger {
  time: number;
  frequency: number;
  velocity: number;
  durationSec: number;
  accent?: boolean;
  bendSemitones?: number;
  seed?: number;
}

export class KarplusVoice {
  private readonly ctx: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly seed: number;

  constructor(ctx: BaseAudioContext, destination: AudioNode, seed = 1) {
    this.ctx = ctx;
    this.destination = destination;
    this.seed = seed;
  }

  trigger(trigger: KarplusTrigger): void {
    const bend = 2 ** (Math.min(2, Math.max(-2, trigger.bendSemitones ?? 0)) / 12);
    const hz = Math.max(20, trigger.frequency * bend);
    const seconds = Math.max(0.25, trigger.durationSec + 0.8);
    const data = renderKarplusStrong(hz, {
      seconds,
      sampleRate: this.ctx.sampleRate,
      seed: (this.seed + Math.round(trigger.time * 1000)) >>> 0,
    });
    const buffer = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    const level = Math.min(1, Math.max(0, trigger.velocity)) * (trigger.accent ? 1.12 : 0.95);
    gain.gain.value = Math.max(0.0001, level * 0.9);
    source.connect(gain).connect(this.destination);
    source.start(trigger.time);
  }
}
