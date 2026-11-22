/**
 * PulseDeck v1.2 — local sample voice.
 *
 * Plays the generated PCM packs with real pitch-shifted AudioBufferSources,
 * zone selection, a velocity-sensitive filter and a note-length envelope. It is
 * the always-available backend and the offline-render fallback.
 */

import type { InstrumentDefinition } from '../types/instruments';
import type { ChannelVoice } from '../types/universal';
import { SAMPLE_PROFILES, nearestZone, renderSampleFrames } from './localSamples';

interface CachedPack {
  buffer: AudioBuffer;
  hz: number;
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

  const pack = { buffer, hz: 440 * 2 ** ((zone - 69) / 12) };
  cache.set(key, pack);
  return pack;
}

export interface SampledNote {
  midi: number;
  velocity: number;
  time: number;
  durationSec: number;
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

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(
      16000,
      Math.max(400, config.brightnessHz * (0.55 + note.velocity * 0.7) * (targetHz / 261.63) ** 0.35),
    );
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
      // Hold the note for its full musical duration, then release.
      source.loop = true;
      source.loopStart = pack.buffer.duration * 0.4;
      source.loopEnd = Math.max(source.loopStart + 0.05, pack.buffer.duration * 0.85);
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
