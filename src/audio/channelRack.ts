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
  type ChannelStrip,
  type TrackChannel,
} from '../types/universal';
import type { GrooveTemplateId } from '../types/studio';
import { noteFallsOnStep } from '../music/groove';
import { expandTrackerEvent, strumSecOf } from '../music/trackerExpression';
import { channelSwellAt } from './automation';
import {
  applyChannelStrip,
  buildChannelStrip,
  disposeChannelStrip,
  stripSpec,
  type StripGraph,
} from './channelStrip';
import { ChannelInstrument } from './HybridVoiceManager';
import { buildVoicePolishChain, type VoicePolishChain } from './voices/voicePolishChain';
import { voicePolishOf } from '../types/universal';
import { channelPanFor } from './channelPlacement';
import { computeSidechainReleaseSec } from './fxBuses';
import { getInstrument } from './instrumentCatalog';
import { createVelvetReverbImpulse } from './reverbImpulse';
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
  /** v3.18 — optional voice polish chain (ladder/saturation/room glue). */
  polish: VoicePolishChain | null;
  /** v3.13 — post-strip FFT tap for the Mix Doctor spectrum. */
  analyser: AnalyserNode;
  /** Monitor-only level trim for A/B loudness matching (1 = none). */
  previewTrim: GainNode;
  /** v3.2 — automation swell at the bar being scheduled (1 = none). */
  swell: number;
  /** Admitted by the section cast for the step being scheduled. */
  sectionAudible: boolean;
  /**
   * v3.14 — Mix Doctor A/B preview: a strip-sound override applied only to
   * the audio graph. `null` plays the saved strip. The analyser sits after
   * the strip, so a preview also changes what a scan hears.
   */
  stripPreview: ChannelStrip | null;
  /** Trim (dB) applied to the preview playback path only. */
  stripPreviewTrimDb: number;
  /** Final mute/solo/section verdict, so ducking never lifts a silent channel. */
  audible: boolean;
  /** Per-channel sidechain envelope bookkeeping, so overlapping ducks never snap or leak across channels. */
  duckUntil: number;
  lastDuckDepth: number;
}

/**
 * Convolution tail with pre-delay, early reflections and a filtered velvet
 * late tail. Kept under the old name so existing imports keep working; the
 * builder itself lives in `reverbImpulse.ts` and is shared with the exporter.
 */
export function createReverbImpulse(
  ctx: BaseAudioContext,
  decaySec: number,
  damping = 0.4,
  _random?: () => number,
): AudioBuffer {
  return createVelvetReverbImpulse(ctx, { decaySec, damping, seed: 7 });
}

export class ChannelRack {
  private readonly ctx: BaseAudioContext;
  private readonly routing: RackRouting;
  private readonly loader: SmplrLoader;
  private readonly onKick: ((time: number) => void) | null;
  private nodes: ChannelNodes[] = [];
  /** v3.0 — the four shipped lanes' procedural DSP, held by the rack. */
  private legacy: LegacyLaneUnit | null = null;
  /** v3.10 — tempo that the sidechain recovery and delay follow. */
  private bpm = 120;
  /** v3.10 — groove pocket, humanise amount and seed for tracker expansion. */
  private grooveTemplate: GrooveTemplateId | null = null;
  private humanize = 0;
  private songSeed = 1;
  /** v3.18 — performance model for tracker expansion. */
  private performance: 'legacy' | 'v2' = 'legacy';
  /** Steps in a bar, from the project meter. */
  private stepsPerBar = 16;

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
      entry.polish?.dispose();
      try {
        entry.analyser.disconnect();
        entry.previewTrim.disconnect();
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

  /** v3.10 — keep the duck recovery in time with the project tempo. */
  setBpm(bpm: number): void {
    this.bpm = clamp(bpm, 60, 200);
  }

  /**
   * v3.10 — the deterministic expression context: same groove, humanise and
   * seed for live playback and the offline bounce.
   */
  setExpressionContext(context: {
    grooveTemplate?: GrooveTemplateId | null;
    humanize?: number;
    seed?: number;
    stepsPerBar?: number;
    performance?: 'legacy' | 'v2';
  }): void {
    this.grooveTemplate = context.grooveTemplate ?? null;
    this.humanize = clamp01(context.humanize ?? 0);
    this.songSeed = Math.max(1, Math.round(context.seed ?? 1));
    this.performance = context.performance === 'v2' ? 'v2' : 'legacy';
    if (context.stepsPerBar) this.stepsPerBar = Math.max(1, Math.round(context.stepsPerBar));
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
    pan.pan.value = channelPanFor(channel);

    const send = this.ctx.createGain();
    send.gain.value = channel.reverbSend;

    // v3.13 — the Mix Doctor reads the channel after EQ and drive, so its
    // spectrum shows what the channel really sends. An analyser passes audio
    // through unchanged, so it sits in series and costs one node.
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.75;

    // A/B loudness matching trims the monitor side only; unity when idle.
    const previewTrim = this.ctx.createGain();
    previewTrim.gain.value = 1;

    gain.connect(strip.input);
    strip.output.connect(previewTrim).connect(analyser).connect(pan);
    pan.connect(channel.role === 'drums' ? this.routing.dry : this.routing.sidechain);
    pan.connect(send);
    send.connect(this.routing.reverb);

    // v3.18 — optional voice polish before the channel gain. Absent polish leaves
    // the destination as the plain gain, so legacy renders stay byte-identical.
    const polishSettings = voicePolishOf(channel.instrumentSettings);
    const polish = polishSettings
      ? buildVoicePolishChain(this.ctx, gain, polishSettings)
      : null;
    const instrument = new ChannelInstrument(
      this.ctx,
      polish ? polish.input : gain,
      channel,
      this.loader,
      this.onKick,
    );
    return {
      channel,
      gain,
      pan,
      send,
      instrument,
      strip,
      polish,
      analyser,
      previewTrim,
      swell: 1,
      sectionAudible: true,
      audible: !channel.mute,
      stripPreview: null,
      stripPreviewTrimDb: 0,
      duckUntil: 0,
      lastDuckDepth: 1,
    };
  }

  /** v3.2 — the strip graph for a channel, so the mixer can describe it. */
  getStrip(channelId: string): StripGraph | null {
    return this.nodes.find((entry) => entry.channel.id === channelId)?.strip ?? null;
  }

  /** v3.13 — post-strip analyser for the Mix Doctor. */
  getAnalyser(channelId: string): AnalyserNode | null {
    return this.nodes.find((entry) => entry.channel.id === channelId)?.analyser ?? null;
  }

  /**
   * v3.14 — A/B preview, live only. `spec` null restores the saved strip;
   * a neutral spec plays the raw channel. The saved project never changes.
   */
  setStripPreview(channelId: string, spec: ChannelStrip | null, trimDb = 0): void {
    const entry = this.nodes.find((node) => node.channel.id === channelId);
    if (!entry) return;
    entry.stripPreview = spec;
    // Never mutate the saved strip: the trim lives on the monitor gain only.
    entry.stripPreviewTrimDb = spec ? clamp(trimDb, -24, 12) : 0;
    const now = this.ctx.currentTime;
    applyChannelStrip(entry.strip, spec ?? stripSpec(entry.channel), now);
    entry.previewTrim.gain.setTargetAtTime(10 ** (entry.stripPreviewTrimDb / 20), now, 0.02);
  }

  /** Current live preview for a channel, if any. */
  getStripPreview(channelId: string): ChannelStrip | null {
    return this.nodes.find((entry) => entry.channel.id === channelId)?.stripPreview ?? null;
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
      applyChannelStrip(entry.strip, entry.stripPreview ?? stripSpec(next), now);
      entry.previewTrim.gain.setTargetAtTime(
        10 ** ((entry.stripPreview ? entry.stripPreviewTrimDb : 0) / 20),
        now,
        0.02,
      );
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
    const release = computeSidechainReleaseSec(this.bpm);

    for (const entry of this.nodes) {
      if (!entry.audible) continue;
      const amount = clamp01(entry.channel.sidechainAmount);
      const depth = 1 - projectDepth * amount * 0.85;
      if (depth >= 0.999) continue;

      const gain = entry.gain.gain;
      const level = entry.channel.volume * entry.swell;
      // A duck that lands before the previous recovery ends must resume from
      // this channel's own parked depth, never jump back to unity or borrow another channel's depth.
      const parked = time < entry.duckUntil;
      const from = parked ? entry.lastDuckDepth * level : level;
      gain.cancelScheduledValues(time);
      gain.setValueAtTime(from, time);
      gain.linearRampToValueAtTime(depth * level, time + 0.004);
      // Exponential recovery: breathes with the groove instead of a linear step.
      gain.setTargetAtTime(level, time + 0.004, release / 3);
      entry.duckUntil = time + release;
      entry.lastDuckDepth = depth;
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
      const stepInBar = stepInSong % this.stepsPerBar;
      const barIndex = Math.floor(stepInSong / this.stepsPerBar);

      for (const note of entry.channel.notes) {
        if (!noteFallsOnStep(note.tick, loopSteps, stepInSong)) continue;

        // v3.10 — groove, micro-timing, probability and ratchets expand here,
        // identically for playback and export.
        const expanded = expandTrackerEvent(
          {
            microOffset: note.expression?.microOffset,
            probability: note.expression?.probability,
            ratchet: note.expression?.ratchet,
            ratchetSlope: note.expression?.ratchetSlope,
          },
          {
            songSeed: this.songSeed,
            barIndex,
            stepInBar,
            trackId: entry.channel.id,
            stepSeconds,
            groove: this.grooveTemplate,
            humanize: this.humanize,
            performance: this.performance,
          },
        );
        if (!expanded.fires) continue;

        const fraction = (note.tick % TICKS_PER_STEP) / TICKS_PER_STEP;
        const gateSteps = Math.max(1, note.durationTicks / TICKS_PER_STEP);
        const hits = expanded.triggers.length;

        for (const trigger of expanded.triggers) {
          entry.instrument.trigger({
            pitches: note.pitch,
            velocities: note.velocity.map((value) => clamp01(value * trigger.velocityScale)),
            time: hitTime + fraction * stepSeconds + trigger.timeOffsetSec,
            durationSec: Math.max(0.02, (gateSteps * stepSeconds) / hits),
            gateSteps: gateSteps / hits,
            glide: note.glide,
            expression: note.expression,
            strumSec: strumSecOf(note.expression?.strumMs),
          });
        }
      }
    }
  }
}
