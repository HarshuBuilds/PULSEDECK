/**
 * PulseDeck v1.2 — local sample voice.
 *
 * Plays the generated PCM packs with real pitch-shifted AudioBufferSources,
 * zone selection, a velocity-sensitive filter and a note-length envelope. It is
 * the always-available backend and the offline-render fallback.
 */

import type { InstrumentDefinition } from '../types/instruments';
import type { ChannelVoice } from '../types/universal';
import {
  SAMPLE_PROFILES,
  loopWindowOf,
  nearestZone,
  renderSampleFrames,
} from './localSamples';

const VIBRATO_HZ = 5.5;

interface CachedPack {
  buffer: AudioBuffer;
  hz: number;
  /** Loop points snapped to upward zero crossings, in seconds. */
  loopStart: number;
  loopEnd: number;
}

const packCache = new WeakMap<BaseAudioContext, Map<string, CachedPack>>();

function cacheFor(ctx: BaseAudioContext): Map<string, CachedPack> {
  let cache = packCache.get(ctx);
  if (!cache) {
    cache = new Map();
    packCache.set(ctx, cache);
  }
  return cache;
}

/** Build (or reuse) the local sample buffer for the instrument + zone. */
export function localSampleBuffer(
  ctx: BaseAudioContext,
  instrument: InstrumentDefinition,
  midi: number,
): CachedPack {
  const zone = nearestZone(midi, instrument.noteRange);
  const key = `${instrument.instrumentId}:${zone}`;
  const cache = cacheFor(ctx);
  const cached = cache.get(key);
  if (cached) return cached;

  const frames = renderSampleFrames(instrument.localProfile, zone, ctx.sampleRate);
  const buffer = ctx.createBuffer(1, frames.length, ctx.sampleRate);
  buffer.getChannelData(0).set(frames);

  const loopable = SAMPLE_PROFILES[instrument.localProfile].loopable;
  const loop = loopable ? loopWindowOf(frames) : null;
  const pack = {
    buffer,
    hz: 440 * 2 ** ((zone - 69) / 12),
    loopStart: loop ? loop.start / ctx.sampleRate : 0,
    loopEnd: loop ? loop.end / ctx.sampleRate : 0,
  };
  cache.set(key, pack);
  return pack;
}

export interface SampledNote {
  midi: number;
  velocity: number;
  time: number;
  durationSec: number;
  /** v3.10 — pitch bend in semitones, −2 … 2. */
  bendSemitones?: number;
  /** v3.10 — 0–1 vibrato depth. */
  vibratoDepth?: number;
  /** v3.10 — portamento start pitch in Hz. */
  glideFromHz?: number;
  /** v3.10 — accent brightness boost. */
  accent?: boolean;
}

export class LocalSamplerVoice {
  private readonly ctx: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly instrument: InstrumentDefinition;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    instrument: InstrumentDefinition,
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.instrument = instrument;
  }

  trigger(note: SampledNote): void {
    const config = SAMPLE_PROFILES[this.instrument.localProfile];
    const pack = localSampleBuffer(this.ctx, this.instrument, note.midi);
    const targetHz = 440 * 2 ** ((note.midi - 69) / 12);
    const rate = Math.max(0.0625, Math.min(16, targetHz / pack.hz));

    const source = this.ctx.createBufferSource();
    source.buffer = pack.buffer;
    source.playbackRate.value = rate;

    // v3.10 — portamento glide + bend slide the playback rate into the target pitch.
    const bend = Math.min(2, Math.max(-2, note.bendSemitones ?? 0));
    const hasGlide = typeof note.glideFromHz === 'number' && note.glideFromHz > 0;
    const glideRate = hasGlide
      ? Math.max(0.0625, Math.min(16, note.glideFromHz! / pack.hz))
      : rate;
    if (hasGlide && Math.abs(glideRate - rate) > 0.001) {
      source.playbackRate.setValueAtTime(glideRate, note.time);
      source.playbackRate.exponentialRampToValueAtTime(rate, note.time + 0.08);
      if (bend !== 0) {
        source.playbackRate.exponentialRampToValueAtTime(
          Math.max(0.0625, Math.min(16, rate * 2 ** (bend / 12))),
          note.time + 0.16,
        );
      }
    } else if (bend !== 0) {
      source.playbackRate.setValueAtTime(rate, note.time);
      source.playbackRate.exponentialRampToValueAtTime(
        Math.max(0.0625, Math.min(16, rate * 2 ** (bend / 12))),
        note.time + 0.12,
      );
    }

    const vibrato = Math.min(1, Math.max(0, note.vibratoDepth ?? 0));
    if (vibrato > 0) {
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = VIBRATO_HZ;
      const amount = this.ctx.createGain();
      amount.gain.value = vibrato * 30;
      lfo.connect(amount).connect(source.detune);
      lfo.start(note.time);
      lfo.stop(note.time + note.durationSec + config.releaseSec + 0.1);
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const accentScale = note.accent ? 1.25 : 1;
    const cutoff = Math.min(
      16000,
      Math.max(
        400,
        config.brightnessHz *
          (0.55 + note.velocity * 0.7) *
          (targetHz / 261.63) ** 0.35 *
          accentScale,
      ),
    );
    // v3.10 — plucked and struck profiles open the filter briefly on attack.
    const plucked =
      this.instrument.localProfile === 'piano' ||
      this.instrument.localProfile === 'guitar' ||
      this.instrument.localProfile === 'mallet' ||
      this.instrument.localProfile === 'world';
    if (plucked && note.velocity > 0.2) {
      filter.frequency.setValueAtTime(Math.min(16000, cutoff * (1.2 + note.velocity * 0.9)), note.time);
      filter.frequency.exponentialRampToValueAtTime(cutoff, note.time + 0.045);
    } else {
      filter.frequency.value = cutoff;
    }
    filter.Q.value = 0.6;

    const gain = this.ctx.createGain();
    const level = Math.max(0.02, Math.min(1, note.velocity)) * 0.55;
    const attack = Math.max(0.001, config.attackSec);
    const hold = Math.max(0.03, note.durationSec);
    const release = Math.max(0.04, config.releaseSec);

    gain.gain.setValueAtTime(0.0001, note.time);
    gain.gain.exponentialRampToValueAtTime(level, note.time + attack);
    gain.gain.setTargetAtTime(level * Math.max(0.05, config.sustain), note.time + attack, 0.25);

    if (config.loopable) {
      // Hold the note for its full musical duration, then release. The loop
      // window comes from the zero-crossing splice built into the pack.
      source.loop = true;
      source.loopStart = pack.loopStart;
      source.loopEnd = Math.max(pack.loopStart + 0.05, pack.loopEnd);
      gain.gain.setValueAtTime(level * Math.max(0.05, config.sustain), note.time + hold);
      gain.gain.exponentialRampToValueAtTime(0.0001, note.time + hold + release);
      source.start(note.time);
      source.stop(note.time + hold + release + 0.02);
    } else {
      const sampleDuration = pack.buffer.duration / rate;
      const end = Math.min(note.time + hold + release, note.time + sampleDuration + 0.05);
      gain.gain.setValueAtTime(level * Math.max(0.02, config.sustain), Math.max(note.time + attack, end - release));
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      source.start(note.time);
      source.stop(end + 0.02);
    }

    source.connect(filter).connect(gain).connect(this.destination);
  }
}

/** Voice label used by the vault for the sampled backend. */
export const LOCAL_SAMPLER_VOICE: ChannelVoice = 'pad';
