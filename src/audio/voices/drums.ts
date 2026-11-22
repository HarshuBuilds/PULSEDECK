/**
 * Drum voices for PulseDeck.
 *
 * One 16-step `drums` lane packs three instruments, selected by velocity (see
 * the lane contract in `types/studio.ts`):
 *
 *   velocity > 0.75   → kick   (150 → 42 Hz sine drop + 12 ms HP click)
 *   0.50 – 0.75       → clap   (3 staggered noise bursts over an 185 Hz body)
 *   velocity < 0.50   → hat    (8.5 kHz HP noise, accent = open hat)
 *
 * Every voice is synthesised from scratch — no samples, no assets, no
 * dependencies. Noise is a deterministic in-memory buffer, so playback is
 * reproducible and nothing has to be fetched at runtime.
 */

import type { StepEvent } from '../../types/studio';

/** Velocity thresholds shared with the lane convention in `types/studio.ts`. */
export const DRUM_BANDS = {
  /** Anything at or below this is a hi-hat. */
  hatMax: 0.5,
  /** Anything above this is a kick. */
  clapMax: 0.75,
} as const;

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One second of seeded white noise, reused by every percussive voice. */
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;

  const frames = Math.max(1, Math.round(ctx.sampleRate));
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x9e3779b1;

  for (let i = 0; i < frames; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }

  noiseCache.set(ctx, buffer);
  return buffer;
}

function noiseSource(ctx: BaseAudioContext): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  return source;
}

export interface DrumTrigger {
  /** Audio-clock time, in seconds. */
  time: number;
  /** 0–1 hit strength. */
  velocity: number;
  accent?: boolean;
}

/**
 * Kick: tight sine pitch drop from 150 Hz to 42 Hz across 45 ms, layered with
 * a 12 ms high-passed click transient so it still cuts through on phone
 * speakers.
 */
export function triggerKick(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));

  const out = ctx.createGain();
  out.gain.value = 0.95;
  out.connect(destination);

  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(150, time);
  body.frequency.exponentialRampToValueAtTime(42, time + 0.045);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.exponentialRampToValueAtTime(velocity, time + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
  body.connect(bodyGain).connect(out);
  body.start(time);
  body.stop(time + 0.36);

  const click = noiseSource(ctx);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 2600;
  highpass.Q.value = 0.7;

  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(Math.max(0.0002, velocity * 0.55), time);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.012);

  click.connect(highpass).connect(clickGain).connect(out);
  click.start(time);
  click.stop(time + 0.02);
}

/**
 * Clap / snare: three band-passed noise micro-bursts staggered 14 ms apart for
 * the hand-clap spread, sitting on a short 185 Hz triangle punch body.
 */
export function triggerClap(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));

  const out = ctx.createGain();
  out.gain.value = 1.9;
  out.connect(destination);

  for (let burst = 0; burst < 3; burst += 1) {
    const start = time + burst * 0.014;
    const source = noiseSource(ctx);

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1150 + burst * 190;
    band.Q.value = 1.15;

    const gain = ctx.createGain();
    const peak = velocity * (burst === 0 ? 0.5 : 0.34);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.03 + burst * 0.006);

    source.connect(band).connect(gain).connect(out);
    source.start(start);
    source.stop(start + 0.07);
  }

  const body = ctx.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(185, time);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.exponentialRampToValueAtTime(velocity * 0.32, time + 0.002);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

  body.connect(bodyGain).connect(out);
  body.start(time);
  body.stop(time + 0.13);
}

/**
 * Hi-hat: noise through an 8.5 kHz high-pass with a velocity-sensitive decay
 * (30 ms closed, 160 ms open) and a touch of filter-frequency randomisation so
 * repeated hits never sound identical.
 */
export function triggerHat(
  ctx: BaseAudioContext,
  destination: AudioNode,
  trigger: DrumTrigger,
  open = false,
): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.02, trigger.velocity));
  const decay = open ? 0.16 : 0.03;

  const out = ctx.createGain();
  out.gain.value = 1.65;
  out.connect(destination);

  const source = noiseSource(ctx);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 8500 * (0.94 + Math.random() * 0.12);
  highpass.Q.value = 0.7;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, velocity * (trigger.accent ? 0.46 : 0.36)),
    time + 0.001,
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

  source.connect(highpass).connect(gain).connect(out);
  source.start(time);
  source.stop(time + decay + 0.04);
}

/** Fire whichever drum voice a lane step asks for. */
export function playDrumStep(
  ctx: BaseAudioContext,
  destination: AudioNode,
  time: number,
  event: StepEvent,
): void {
  if (!event.active) return;

  const trigger: DrumTrigger = {
    time,
    velocity: event.velocity,
    accent: event.accent,
  };

  if (event.velocity > DRUM_BANDS.clapMax) {
    triggerKick(ctx, destination, trigger);
    return;
  }

  if (event.velocity >= DRUM_BANDS.hatMax) {
    triggerClap(ctx, destination, trigger);
    return;
  }

  triggerHat(ctx, destination, trigger, Boolean(event.accent));
}
