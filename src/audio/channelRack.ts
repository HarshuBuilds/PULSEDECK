/**
 * PulseDeck v1.2 — dynamic channel rack.
 *
 * Owns routing for every track beyond the four shipped lanes and delegates the
 * actual voice to `ChannelInstrument`, which selects smplr samples, the local
 * sample pack, or the procedural DSP voices. Routing is unchanged from 1.1:
 *
 *   voice(s) → gain → pan ─┬→ sidechain bus (pitched)
 *                          ├→ tape bus (drums)
 *                          └→ reverb send → convolution bus
 */

import {
  TICKS_PER_STEP,
  channelLoopSteps,
  type ArrangementAutomation,
  type ChannelBackend,
  type TrackChannel,
} from '../types/universal';
import { noteFallsOnStep } from '../music/groove';
import { channelSwellAt } from './automation';
import {
  applyChannelStrip,
  buildChannelStrip,
  disposeChannelStrip,
  stripSpec,
  type StripGraph,
} from './channelStrip';
import { ChannelInstrument } from './HybridVoiceManager';
import { getInstrument } from './instrumentCatalog';
import type { LegacyLaneStep, LegacyLaneUnit } from './legacyLanes';
import type { SampleLoadState, SmplrLoader } from './smplrLoader';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

export interface RackRouting {
  dry: AudioNode;
  sidechain: AudioNode;
  reverb: AudioNode;
  /** v3.2 — shared delay bus for per-channel `delaySend`. */
  delay?: AudioNode | null;
}

interface ChannelNodes {
  channel: TrackChannel;
  gain: GainNode;
  pan: StereoPannerNode;
  send: GainNode;
  instrument: ChannelInstrument;
  /** v3.2 — EQ / filters / saturation / delay send for this channel. */
  strip: StripGraph;
  /** v3.2 — automation swell at the bar being scheduled (1 = none). */
  swell: number;
  /** Admitted by the section cast for the step being scheduled. */
  sectionAudible: boolean;
  /** Final mute/solo/section verdict, so ducking never lifts a silent channel. */
  audible: boolean;
}

/** Noise-shaped convolution tail with exponential decay and damping. */
export function createReverbImpulse(
  ctx: BaseAudioContext,
  decaySec: number,
  damping = 0.4,
  random: () => number = Math.random,
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * Math.max(0.15, decaySec)));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let previous = 0;
    for (let index = 0; index < length; index += 1) {
      const decay = Math.exp((-3.2 * index) / length);
      const noise = random() * 2 - 1;
      previous = previous + (1 - damping) * (noise - previous);
      data[index] = previous * decay;
    }
  }

  return buffer;
}

export class ChannelRack {
  private readonly ctx: BaseAudioContext;
  private readonly routing: RackRouting;
  private readonly loader: SmplrLoader;
  private readonly onKick: ((time: number) => void) | null;
  private nodes: ChannelNodes[] = [];
  /** v3.0 — the four shipped lanes' procedural DSP, held by the rack. */
  private legacy: LegacyLaneUnit | null = null;

  constructor(
    ctx: BaseAudioContext,
    routing: RackRouting,
    channels: TrackChannel[],
    loader: SmplrLoader,
    onKick: ((time: number) => void) | null = null,
  ) {
    this.ctx = ctx;
    this.routing = routing;
    this.loader = loader;
    this.onKick = onKick;
    this.setChannels(channels);
  }

  setChannels(channels: TrackChannel[]): void {
    for (const entry of this.nodes) {
      entry.instrument.dispose();
      disposeChannelStrip(entry.strip);
      try {
        entry.send.disconnect();
        entry.pan.disconnect();
        entry.gain.disconnect();
      } catch {
        // Never connected / already torn down.
      }
    }
    this.nodes = channels.map((channel) => this.buildChannel(channel));
  }

  get size(): number {
    return this.nodes.length;
  }

  /**
   * v3.0 — install the legacy-lane DSP. `AudioEngine` builds the unit, the rack
   * owns it and dispatches its steps, so the four shipped lanes and the dynamic
   * channels share one scheduling surface.
   */
  attachLegacyLanes(unit: LegacyLaneUnit | null): void {
    this.legacy = unit;
  }

  get legacyLanes(): LegacyLaneUnit | null {
    return this.legacy;
  }

  /** Fire one 16th of the legacy lanes; true when the kick should duck. */
  triggerLegacy(step: LegacyLaneStep): boolean {
    return this.legacy?.trigger(step) ?? false;
  }

  getChannelIds(): string[] {
    return this.nodes.map((entry) => entry.channel.id);
  }

  /** Instrument backend state for the vault and the rack UI. */
  getSampleState(instrumentId: string): SampleLoadState {
    return this.loader.getStatus(instrumentId);
  }

  subscribeSamples(listener: (state: SampleLoadState) => void): () => void {
    return this.loader.subscribe(listener);
  }

  /** Await sampled backends (export path). Bounded so export never hangs. */
  async preload(timeoutMs = 8000): Promise<void> {
    const pending = Promise.all(this.nodes.map((entry) => entry.instrument.prepare()));
    await Promise.race([
      pending,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  private buildChannel(channel: TrackChannel): ChannelNodes {
    const gain = this.ctx.createGain();
    gain.gain.value = channel.volume;

    // v3.2 — one strip builder for live and offline. The voice feeds the strip,
    // the strip feeds pan, and its delay send taps the shared bus.
    const strip = buildChannelStrip(this.ctx, stripSpec(channel), this.routing.delay ?? null);

    const pan = this.ctx.createStereoPanner();
    pan.pan.value = channel.pan;

    const send = this.ctx.createGain();
    send.gain.value = channel.reverbSend;

    gain.connect(strip.input);
    strip.output.connect(pan);
    pan.connect(channel.role === 'drums' ? this.routing.dry : this.routing.sidechain);
    pan.connect(send);
    send.connect(this.routing.reverb);

    const instrument = new ChannelInstrument(this.ctx, gain, channel, this.loader, this.onKick);
    return { channel, gain, pan, send, instrument, strip, swell: 1, sectionAudible: true, audible: !channel.mute };
  }

  /** v3.2 — the strip graph for a channel, so the mixer can describe it. */
  getStrip(channelId: string): StripGraph | null {
    return this.nodes.find((entry) => entry.channel.id === channelId)?.strip ?? null;
  }

  /**
   * v3.2 — retry a failed sample load for one channel from the mixer, without
   * rebuilding the rest of the rack.
   */
  async retryChannel(channelId: string): Promise<boolean> {
    const entry = this.nodes.find((node) => node.channel.id === channelId);
    if (!entry) return false;
    const instrument = getInstrument(entry.channel.instrumentId);
    if (!instrument) return false;
    await this.loader.retry(this.ctx, instrument);
    return true;
  }

  /** v3.2 — which backend the channel is actually rendering with. */
  getBackend(channelId: string): ChannelBackend {
    const entry = this.nodes.find((node) => node.channel.id === channelId);
    if (!entry) return 'DSP';
    const status = entry.instrument.status;
    if (status === 'smplr' || status === 'ready') return 'SMPLR';
    if (status === 'loading' || status === 'unloaded' || status === 'failed') {
      return entry.channel.instrumentSettings.backend === 'sampled' ? 'LOCAL' : 'DSP';
    }
    return entry.channel.instrumentSettings.backend === 'sampled' ? 'LOCAL' : 'DSP';
  }

  /**
   * v3.2 — apply the arrangement's drawn automation to one bar. Both the live
   * scheduler and the exporter call this, so a swell or a filter sweep lands at
   * the same bar in playback and in the file.
   */
  applyAutomation(
    source: { automation?: ArrangementAutomation },
    bar: number,
    time: number,
  ): void {
    const anySolo = this.nodes.some((entry) => entry.channel.solo);
    for (const entry of this.nodes) {
      const swell = channelSwellAt(source, entry.channel.id, bar);
      entry.swell = swell;
      entry.audible = this.audibleNow(entry.channel, anySolo, entry.sectionAudible);
      entry.gain.gain.setTargetAtTime(
        entry.audible ? entry.channel.volume * swell : 0,
        time,
        0.01,
      );
    }
  }

  /** One mute/solo/section verdict shared by every scheduling path. */
  private audibleNow(
    channel: TrackChannel,
    anySolo: boolean,
    sectionAudible: boolean,
  ): boolean {
    if (channel.mute || !sectionAudible) return false;
    return !anySolo || channel.solo;
  }

  applyMix(channels: TrackChannel[]): void {
    const anySolo = channels.some((channel) => channel.solo);
    for (const entry of this.nodes) {
      const next = channels.find((channel) => channel.id === entry.channel.id);
      if (!next) continue;
      entry.channel = next;
      entry.instrument.setChannel(next);
      const now = this.ctx.currentTime;
      const audible = this.audibleNow(next, anySolo, entry.sectionAudible);
      entry.audible = audible;
      // v3.2 — strip edits are live, ramped, and never rebuild the voice.
      applyChannelStrip(entry.strip, stripSpec(next), now);
      entry.gain.gain.setTargetAtTime(
        audible ? next.volume * entry.swell : 0,
        now,
        0.015,
      );
      entry.pan.pan.setTargetAtTime(next.pan, now, 0.02);
      entry.send.gain.setTargetAtTime(next.reverbSend, now, 0.05);
    }
  }

  silence(): void {
    const now = this.ctx.currentTime;
    for (const entry of this.nodes) {
      entry.gain.gain.cancelScheduledValues(now);
      entry.gain.gain.setTargetAtTime(0, now, 0.008);
    }
  }

  wake(activeIds?: readonly string[]): void {
    const now = this.ctx.currentTime;
    const anySolo = this.nodes.some((entry) => entry.channel.solo);
    for (const entry of this.nodes) {
      entry.gain.gain.cancelScheduledValues(now);
      if (activeIds) entry.sectionAudible = activeIds.includes(entry.channel.id);
      entry.audible = this.audibleNow(entry.channel, anySolo, entry.sectionAudible);
      entry.gain.gain.setTargetAtTime(
        entry.audible ? entry.channel.volume * entry.swell : 0,
        now,
        0.012,
      );
    }
  }

  duck(time: number, projectSidechain: number): void {
    const projectDepth = clamp01(projectSidechain);
    if (projectDepth <= 0) return;

    for (const entry of this.nodes) {
      if (!entry.audible) continue;
      const amount = clamp01(entry.channel.sidechainAmount);
      const depth = 1 - projectDepth * amount * 0.85;
      if (depth >= 0.999) continue;

      const gain = entry.gain.gain;
      const level = entry.channel.volume * entry.swell;
      gain.cancelScheduledValues(time);
      gain.setValueAtTime(level, time);
      gain.linearRampToValueAtTime(depth * level, time + 0.004);
      gain.linearRampToValueAtTime(level, time + 0.164);
    }
  }

  /**
   * Schedule one 16th step of the song. `stepInSong` is absolute (bar 0 step 0
   * is 0), not bar-local: a pattern may span several bars, so folding the step
   * into the bar would make every loop play only its first bar.
   */
  scheduleStep(
    stepInSong: number,
    hitTime: number,
    stepSeconds: number,
    activeIds: readonly string[],
  ): void {
    const anySolo = this.nodes.some((entry) => entry.channel.solo);
    for (const entry of this.nodes) {
      entry.sectionAudible = activeIds.includes(entry.channel.id);
      const audible = this.audibleNow(entry.channel, anySolo, entry.sectionAudible);
      entry.audible = audible;
      const now = this.ctx.currentTime;
      entry.gain.gain.setTargetAtTime(
        audible ? entry.channel.volume * entry.swell : 0,
        Math.max(now, hitTime - 0.005),
        0.012,
      );
      if (!audible) continue;

      const loopSteps = channelLoopSteps(entry.channel);

      for (const note of entry.channel.notes) {
        if (!noteFallsOnStep(note.tick, loopSteps, stepInSong)) continue;

        const fraction = (note.tick % TICKS_PER_STEP) / TICKS_PER_STEP;
        const gateSteps = Math.max(1, note.durationTicks / TICKS_PER_STEP);
        entry.instrument.trigger({
          pitches: note.pitch,
          velocities: note.velocity,
          time: hitTime + fraction * stepSeconds,
          durationSec: Math.max(0.02, gateSteps * stepSeconds),
          gateSteps,
        });
      }
    }
  }
}
