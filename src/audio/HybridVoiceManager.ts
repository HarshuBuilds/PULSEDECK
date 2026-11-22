/**
 * PulseDeck v1.2 — hybrid voice manager.
 *
 * Chooses the backend for every channel and hides both from the sequencer:
 *
 *   sampled instrument + soundfont  → smplr (cached; loads lazily)
 *   sampled instrument, not ready   → local generated sample pack (instant, offline)
 *   procedural instrument           → existing 1.0 DSP voices
 *
 * Live playback and the offline exporter use the same class, so a project sounds
 * the same in the browser and in the WAV.
 */

import type { Smplr } from 'smplr';
import type { TrackChannel } from '../types/universal';
import { getInstrument } from './instrumentCatalog';
import type { InstrumentDefinition } from '../types/instruments';
import { LocalSamplerVoice } from './samplerVoice';
import { SmplrLoader } from './smplrLoader';
import { AtmosPad } from './voices/atmosPad';
import { MetallicHook } from './voices/metallicHook';
import { Titan808, DEFAULT_TITAN_PARAMS } from './voices/titan808';
import { drumVoiceForPitch } from '../types/universal';
import { DRUM_BANDS, playDrumStep } from './voices/drums';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

export interface HybridNote {
  pitches: number[];
  velocities: number[];
  time: number;
  durationSec: number;
  gateSteps: number;
}

export class ChannelInstrument {
  private readonly ctx: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly loader: SmplrLoader;
  private readonly onKick: ((time: number) => void) | null;
  private channel: TrackChannel;
  private instrument: InstrumentDefinition | undefined;
  private titan: Titan808 | null = null;
  private hook: MetallicHook | null = null;
  private pad: AtmosPad | null = null;
  private local: LocalSamplerVoice | null = null;
  private smplr: Smplr | null = null;
  private prepareTask: Promise<void> | null = null;
  private disposed = false;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    channel: TrackChannel,
    loader: SmplrLoader,
    onKick: ((time: number) => void) | null = null,
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.loader = loader;
    this.onKick = onKick;
    this.channel = channel;
    this.build(channel);
  }

  get status(): string {
    if (!this.instrument) return 'procedural';
    if (this.instrument.backend === 'procedural') return 'procedural';
    if (this.smplr) return 'smplr';
    return this.loader.getStatus(this.instrument.instrumentId).status;
  }

  get instrumentId(): string {
    return this.channel.instrumentId;
  }

  private build(channel: TrackChannel): void {
    this.channel = channel;
    this.instrument = getInstrument(channel.instrumentId);
    const sampled =
      this.instrument?.backend === 'sampled' || channel.instrumentSettings.backend === 'sampled';

    if (sampled && this.instrument) {
      this.local = new LocalSamplerVoice(this.ctx, this.destination, this.instrument);
      // Start the higher-quality load in the background; playback stays instant.
      void this.prepare();
      return;
    }

    const voice = channel.instrumentSettings.voice;
    if (voice === 'titan808') {
      this.titan = new Titan808(this.ctx, this.destination, 0.5, 'none');
      this.titan.setParams({ ...DEFAULT_TITAN_PARAMS }, 0);
    } else if (voice === 'pad') {
      this.pad = new AtmosPad(this.ctx, this.destination);
    } else if (voice !== 'drums') {
      this.hook = new MetallicHook(this.ctx, this.destination);
    }
  }

  /** Swap the instrument while keeping the channel's routing and notes. */
  setChannel(channel: TrackChannel): void {
    const changed =
      channel.instrumentId !== this.channel.instrumentId ||
      channel.instrumentSettings.backend !== this.channel.instrumentSettings.backend ||
      channel.instrumentSettings.voice !== this.channel.instrumentSettings.voice;
    this.channel = channel;
    if (!changed) return;
    this.teardownVoices();
    this.build(channel);
  }

  /** Await the sampled backend (used by export and the instrument vault). */
  prepare(): Promise<void> {
    if (!this.instrument || this.instrument.backend !== 'sampled') return Promise.resolve();
    if (this.smplr) return Promise.resolve();
    if (this.prepareTask) return this.prepareTask;

    this.prepareTask = this.loader
      .load(this.ctx, this.instrument)
      .then((sampler) => {
        if (!this.disposed) this.smplr = sampler;
      })
      .catch(() => undefined)
      .finally(() => {
        this.prepareTask = null;
      });
    return this.prepareTask;
  }

  trigger(note: HybridNote): void {
    if (this.disposed || note.pitches.length === 0) return;
    const level =
      note.velocities.length > 0
        ? clamp01(
            note.velocities.reduce((sum, value) => sum + value, 0) / note.velocities.length,
          )
        : 0.8;

    const sampler = this.smplr;
    if (sampler) {
      for (const pitch of note.pitches) {
        try {
          sampler.start({
            note: pitch,
            velocity: Math.round(clamp01(level) * 127),
            time: note.time,
            duration: note.durationSec,
          });
        } catch {
          // A disposed sampler falls back to the local pack for this note.
          this.smplr = null;
          this.local?.trigger({ midi: pitch, velocity: level, time: note.time, durationSec: note.durationSec });
        }
      }
      return;
    }

    if (this.local) {
      for (const pitch of note.pitches) {
        this.local.trigger({
          midi: pitch,
          velocity: level,
          time: note.time,
          durationSec: note.durationSec,
        });
      }
      return;
    }

    this.triggerProcedural(note, level);
  }

  private triggerProcedural(note: HybridNote, level: number): void {
    if (this.pad) {
      this.pad.trigger({
        time: note.time,
        frequencies: note.pitches.map((pitch) => 440 * 2 ** ((pitch - 69) / 12)),
        velocity: level,
        durationSec: note.durationSec,
      });
      return;
    }

    if (this.titan) {
      this.titan.trigger({
        time: note.time,
        frequency: 440 * 2 ** ((Math.min(...note.pitches) - 69) / 12),
        velocity: level,
        accent: note.pitches.length > 1,
        gate: clamp(note.gateSteps, 0.5, 8),
      });
      return;
    }

    if (this.hook) {
      const voice = this.channel.instrumentSettings.voice;
      for (const pitch of note.pitches) {
        this.hook.trigger({
          time: note.time,
          frequency: 440 * 2 ** ((pitch - 69) / 12),
          velocity: level,
          mode: voice === 'saw' ? 'saw' : voice === 'fm' ? 'fm' : 'cowbell',
          accent: note.pitches.length > 1,
        });
      }
      return;
    }

    // Procedural drum stack: MIDI note selects kick / clap / hat.
    for (const pitch of note.pitches) {
      const voice = drumVoiceForPitch(pitch);
      if (voice === 'kick') {
        playDrumStep(this.ctx, this.destination, note.time, {
          step: 0,
          active: true,
          velocity: Math.max(DRUM_BANDS.clapMax + 0.01, level),
          accent: true,
        });
        this.onKick?.(note.time);
      } else if (voice === 'snare') {
        playDrumStep(this.ctx, this.destination, note.time, {
          step: 0,
          active: true,
          velocity: clamp(level, DRUM_BANDS.hatMax, DRUM_BANDS.clapMax),
        });
      } else {
        playDrumStep(this.ctx, this.destination, note.time, {
          step: 0,
          active: true,
          velocity: Math.min(DRUM_BANDS.hatMax - 0.01, level),
          accent: voice === 'openHat',
        });
      }
    }
  }

  private teardownVoices(): void {
    this.titan = null;
    this.hook = null;
    this.pad = null;
    this.local = null;
    if (this.smplr) {
      try {
        this.smplr.dispose();
      } catch {
        // Already disposed.
      }
      this.smplr = null;
    }
    this.prepareTask = null;
  }

  dispose(): void {
    this.disposed = true;
    this.teardownVoices();
  }
}
