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
import type { NoteExpression, TrackChannel } from '../types/universal';
import { getInstrument } from './instrumentCatalog';
import type { InstrumentDefinition } from '../types/instruments';
import { LocalSamplerVoice } from './samplerVoice';
import { SmplrLoader } from './smplrLoader';
import { Acid303Voice } from './voices/acid303';
import { AtmosPad } from './voices/atmosPad';
import { MetallicHook } from './voices/metallicHook';
import { PolyBlepVoice } from './voices/polyblepVoice';
import { Titan808, DEFAULT_TITAN_PARAMS } from './voices/titan808';
import { drumVoiceForPitch } from '../types/universal';
import { articulationShape } from '../music/articulation';
import { KarplusVoice } from './voices/karplusVoice';
import { voicePolishOf } from '../types/universal';
import {
  DRUM_BANDS,
  playDrumStep,
  triggerCrash as triggerKitCrash,
  triggerHat,
  triggerRide,
  triggerRim,
  triggerTom,
} from './voices/drums';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

export interface HybridNote {
  pitches: number[];
  velocities: number[];
  time: number;
  durationSec: number;
  gateSteps: number;
  /** v3.10 — portamento from the channel's previous pitch. */
  glide?: boolean;
  /** v3.10 — articulation, bend, vibrato and gain trim. */
  expression?: NoteExpression;
  /** v3.10 — chord strum per voice, in seconds (0–0.035). */
  strumSec?: number;
}

/** Perceptual loudness curve for note velocity (v^1.5). */
export const NOTE_LOUDNESS_EXPONENT = 1.5;

/** One pitch of a chord after expression and velocity have been applied. */
export interface PitchedTrigger {
  pitch: number;
  time: number;
  velocity: number;
}

/** Map a raw velocity to the level the voices actually play at. */
export function noteLevel(velocity: number, gainTrim = 1, accent = false): number {
  const shaped = clamp01(velocity) ** NOTE_LOUDNESS_EXPONENT * clamp(gainTrim, 0, 1.5);
  return clamp01(shaped * (accent ? 1.15 : 1));
}

/** Strum offset for voice `index` of a chord. */
export function strumOffset(index: number, strumSec: number | undefined): number {
  return index * clamp(strumSec ?? 0, 0, 0.035);
}

/** A note after expression, velocity and strum have been resolved. */
export interface ResolvedNote {
  voices: PitchedTrigger[];
  durationSec: number;
  bendSemitones: number;
  vibratoDepth: number;
  accent: boolean;
}

/**
 * Pure resolver for one chord event: every pitch keeps its own velocity, a
 * strum staggers the voices, `staccato` shortens the gate and `accent` lifts
 * both level and timbre. Shared by every backend.
 */
export function resolveNote(note: HybridNote): ResolvedNote {
  const expression = note.expression;
  const shape = articulationShape(expression?.articulation);
  const accent = expression?.articulation === 'accent';
  const gainTrim = clamp(expression?.gain ?? 1, 0, 1.5);
  const bendSemitones = clamp(expression?.bendSemitones ?? 0, -2, 2);
  const vibratoDepth = clamp01(expression?.vibratoDepth ?? 0);
  const durationSec = Math.max(0.02, note.durationSec * shape.durationScale);

  const voices: PitchedTrigger[] = note.pitches.map((pitch, index) => ({
    pitch,
    time: note.time + strumOffset(index, note.strumSec),
    velocity: clamp01(
      noteLevel(note.velocities[index] ?? 0.8, gainTrim, false) * shape.velocityScale,
    ),
  }));

  return { voices, durationSec, bendSemitones, vibratoDepth, accent };
}

export class ChannelInstrument {
  private readonly ctx: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly loader: SmplrLoader;
  private readonly onKick: ((time: number) => void) | null;
  private channel: TrackChannel;
  private instrument: InstrumentDefinition | undefined;
  private titan: Titan808 | null = null;
  private acid: Acid303Voice | null = null;
  private hook: MetallicHook | null = null;
  /** v3.10 — PolyBLEP worklet lead, with the native saw as its fallback. */
  private polyblep: PolyBlepVoice | null = null;
  private karplus: KarplusVoice | null = null;
  private pad: AtmosPad | null = null;
  private local: LocalSamplerVoice | null = null;
  private smplr: Smplr | null = null;
  private prepareTask: Promise<void> | null = null;
  private disposed = false;
  /** v3.10 — last pitch this channel played, for monophonic glide. */
  private lastHz: number | null = null;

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
    const polish = voicePolishOf(channel.instrumentSettings);
    if (channel.instrumentId === 'acid_303') {
      this.acid = new Acid303Voice(this.ctx, this.destination);
    } else if (polish?.karplus === true && voice !== 'drums') {
      // v3.18 — optional Karplus-Strong pluck voice for procedural channels.
      this.karplus = new KarplusVoice(this.ctx, this.destination, polish.seed ?? 1);
    } else if (voice === 'titan808') {
      this.titan = new Titan808(this.ctx, this.destination, 0.5, 'none');
      this.titan.setParams({ ...DEFAULT_TITAN_PARAMS }, 0);
    } else if (voice === 'pad') {
      this.pad = new AtmosPad(this.ctx, this.destination);
    } else if (voice === 'saw') {
      // v3.10 — the anti-aliased worklet lead, with the native saw fallback.
      this.polyblep = new PolyBlepVoice(this.ctx, this.destination);
      void this.polyblep.prepare();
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

    const { voices, durationSec, bendSemitones, vibratoDepth, accent } = resolveNote(note);

    const sampler = this.smplr;
    if (sampler) {
      let fellBack = false;
      for (const voice of voices) {
        try {
          sampler.start({
            note: voice.pitch,
            velocity: Math.round(voice.velocity * 127),
            time: voice.time,
            duration: durationSec,
          });
        } catch {
          // A disposed sampler hands the chord to the local pack below; doing it
          // here as well would play every voice twice.
          this.smplr = null;
          fellBack = true;
          break;
        }
      }
      if (!fellBack) return;
    }

    const glide = note.glide === true || articulationShape(note.expression?.articulation).glide;
    if (this.local) {
      for (const voice of voices) {
        const hz = 440 * 2 ** ((voice.pitch - 69) / 12);
        const glideFromHz =
          glide && this.lastHz !== null && this.lastHz > 0 ? this.lastHz : undefined;
        this.local.trigger({
          midi: voice.pitch,
          velocity: voice.velocity,
          time: voice.time,
          durationSec,
          bendSemitones,
          vibratoDepth,
          glideFromHz,
          accent,
        });
        this.lastHz = hz;
      }
      return;
    }

    this.triggerProcedural(note, voices, durationSec, bendSemitones, vibratoDepth, accent);
  }

  private triggerProcedural(
    note: HybridNote,
    voices: PitchedTrigger[],
    durationSec: number,
    bendSemitones: number,
    vibratoDepth: number,
    accent: boolean,
  ): void {
    const glideWanted =
      note.glide === true || articulationShape(note.expression?.articulation).glide;
    if (this.karplus) {
      for (const voice of voices) {
        this.karplus.trigger({
          time: voice.time,
          frequency: 440 * 2 ** ((voice.pitch - 69) / 12),
          velocity: voice.velocity,
          durationSec,
          accent: accent || note.pitches.length > 1,
          bendSemitones,
        });
      }
      return;
    }
    if (this.pad) {
      const expression = { bendSemitones, vibratoDepth };
      if (note.strumSec && note.strumSec > 0) {
        // A strummed chord enters one voice at a time.
        for (const voice of voices) {
          this.pad.trigger({
            time: voice.time,
            frequencies: [440 * 2 ** ((voice.pitch - 69) / 12)],
            velocity: voice.velocity,
            durationSec,
            ...expression,
          });
        }
      } else {
        this.pad.trigger({
          time: note.time,
          frequencies: voices.map((voice) => 440 * 2 ** ((voice.pitch - 69) / 12)),
          velocity: voices.reduce((sum, voice) => sum + voice.velocity, 0) / voices.length,
          durationSec,
          ...expression,
        });
      }
      return;
    }

    if (this.acid) {
      const voice = voices[0]!;
      const hz = 440 * 2 ** ((voice.pitch - 69) / 12);
      const glideFromHz =
        glideWanted && this.lastHz !== null && this.lastHz > 0 ? this.lastHz : undefined;
      this.acid.trigger({
        time: note.time,
        frequency: hz,
        velocity: voice.velocity,
        durationSec,
        accent: accent || note.pitches.length > 1,
        glideFromHz,
        bendSemitones,
        vibratoDepth,
      });
      this.lastHz = hz;
      return;
    }

    if (this.titan) {
      const voice = voices[0]!;
      const hz = 440 * 2 ** ((voice.pitch - 69) / 12);
      const glideFromHz =
        glideWanted && this.lastHz !== null && this.lastHz > 0 ? this.lastHz : undefined;
      this.titan.trigger({
        time: note.time,
        frequency: hz,
        velocity: voice.velocity,
        accent: accent || note.pitches.length > 1,
        gate: clamp(note.gateSteps, 0.5, 8),
        glideFromHz,
        bendSemitones,
      });
      this.lastHz = hz;
      return;
    }

    if (this.polyblep) {
      for (const voice of voices) {
        const hz = 440 * 2 ** ((voice.pitch - 69) / 12);
        this.polyblep.trigger({
          time: voice.time,
          frequency: hz,
          velocity: voice.velocity,
          durationSec,
          accent: accent || note.pitches.length > 1,
          bendSemitones,
          vibratoDepth,
          glideFromHz:
            glideWanted && this.lastHz !== null && this.lastHz > 0 ? this.lastHz : undefined,
        });
        this.lastHz = hz;
      }
      return;
    }

    if (this.hook) {
      const mode = this.channel.instrumentSettings.voice;
      for (const voice of voices) {
        const hz = 440 * 2 ** ((voice.pitch - 69) / 12);
        const glideFromHz =
          glideWanted && this.lastHz !== null && this.lastHz > 0 ? this.lastHz : undefined;
        this.hook.trigger({
          time: voice.time,
          frequency: hz,
          velocity: voice.velocity,
          mode: mode === 'saw' ? 'saw' : mode === 'fm' ? 'fm' : 'cowbell',
          accent: accent || note.pitches.length > 1,
          durationSec,
          bendSemitones,
          vibratoDepth,
          glideFromHz,
        });
        this.lastHz = hz;
      }
      return;
    }

    // Procedural drum stack: MIDI note selects kick / rim / snare / tom / hat / crash / ride.
    for (const voice of voices) {
      const drum = drumVoiceForPitch(voice.pitch);
      const level = voice.velocity;
      if (drum === 'kick') {
        playDrumStep(this.ctx, this.destination, voice.time, {
          step: 0,
          active: true,
          velocity: Math.max(DRUM_BANDS.clapMax + 0.01, level),
          accent: true,
        });
        this.onKick?.(voice.time);
      } else if (drum === 'rim') {
        triggerRim(this.ctx, this.destination, { time: voice.time, velocity: level });
      } else if (drum === 'snare') {
        playDrumStep(this.ctx, this.destination, voice.time, {
          step: 0,
          active: true,
          velocity: clamp(level, DRUM_BANDS.hatMax, DRUM_BANDS.clapMax),
        });
      } else if (drum === 'tom') {
        triggerTom(this.ctx, this.destination, { time: voice.time, velocity: level }, voice.pitch);
      } else if (drum === 'ride') {
        triggerRide(this.ctx, this.destination, { time: voice.time, velocity: level });
      } else if (drum === 'crash') {
        triggerKitCrash(this.ctx, this.destination, { time: voice.time, velocity: level });
      } else {
        triggerHat(
          this.ctx,
          this.destination,
          { time: voice.time, velocity: Math.min(DRUM_BANDS.hatMax - 0.01, level), accent },
          drum === 'openHat',
        );
      }
    }
  }

  private teardownVoices(): void {
    this.titan = null;
    this.acid?.dispose();
    this.acid = null;
    this.hook = null;
    this.polyblep?.dispose();
    this.polyblep = null;
    this.karplus = null;
    this.pad?.dispose();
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
    this.lastHz = null;
  }

  dispose(): void {
    this.disposed = true;
    this.teardownVoices();
  }
}
