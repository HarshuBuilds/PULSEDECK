/**
 * Drum voices for PulseDeck.
 *
 * One 16-step `drums` lane packs three instruments, selected by velocity (see
 * the lane contract in `types/studio.ts`):
 *
 *   velocity > 0.75   → kick   (150 → 42 Hz sine drop + velocity-bright click)
 *   0.50 – 0.75       → clap   (3 staggered noise bursts over dual shells)
 *   velocity < 0.50   → hat    (6-oscillator metallic cluster + noise sheen)
 *
 * v3.10 upgrades: the hats use the classic 808/909 inharmonic square cluster
 * (205.3, 304.4, 368, 522.9, 540, 800 Hz) rather than plain white noise, a
 * closed hat chokes a ringing open hat, the kick and snare share a warm
 * soft-clipper, and velocity moves brightness and decay so repeated hits never
 * sound machine-gunned. Every voice is synthesised — no samples, no assets.
 */

import type { StepEvent } from '../../types/studio';

/** Velocity thresholds shared with the lane convention in `types/studio.ts`. */
export const DRUM_BANDS = {
  /** Anything at or below this is a hi-hat. */
  hatMax: 0.5,
  /** Anything above this is a kick. */
  clapMax: 0.75,
} as const;

/** The six inharmonic square ratios of a classic 808/909 cymbal. */
export const HAT_CLUSTER_HZ = [205.3, 304.4, 368, 522.9, 540, 800] as const;

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const shaperCache = new WeakMap<BaseAudioContext, WaveShaperNode>();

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

/** Warm soft-clip curve shared by the kick and snare glue. */
export function drumSaturationCurve(): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const norm = Math.tanh(1.4);
  for (let index = 0; index < samples; index += 1) {
    const x = (index / (samples - 1)) * 2 - 1;
    curve[index] = Math.tanh(x * 1.4) / norm;
  }
  return curve;
}

/** A warm soft-clipper for one hit, so kick and snare stay analog-punchy. */
function saturationNode(ctx: BaseAudioContext): WaveShaperNode {
  const cached = shaperCache.get(ctx);
  if (cached) return cached;
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '2x';
  shaper.curve = drumSaturationCurve();
  shaperCache.set(ctx, shaper);
  return shaper;
}

/**
 * Deterministic ±3% variation from the hit time, so consecutive hits differ
 * slightly without breaking offline/live parity.
 */
export function drumMicroVariation(time: number, salt = 0): number {
  const seed = Math.floor(Math.abs(time) * 1000) * 31 + salt * 977;
  const hashed = Math.imul(seed ^ 0x9e3779b9, 2654435761) >>> 0;
  return 0.97 + (hashed % 61) / 1000;
}

export interface DrumTrigger {
  /** Audio-clock time, in seconds. */
  time: number;
  /** 0–1 hit strength. */
  velocity: number;
  accent?: boolean;
}

/** One ringing open hi-hat, tracked so a closed hat can choke it. */
interface ActiveHat {
  gain: GainNode;
  endAt: number;
}

/** v3.10 — choke group: per context, the open hats still ringing. */
const openHats = new WeakMap<BaseAudioContext, Set<ActiveHat>>();

/**
 * Choke every ringing open hi-hat at `time` (10 ms ramp). A closed or pedal
 * hat calls this, exactly like a 909's closed-hat choke group.
 */
export function chokeOpenHats(ctx: BaseAudioContext, time: number): void {
  const hats = openHats.get(ctx);
  if (!hats || hats.size === 0) return;

  for (const hat of hats) {
    if (hat.endAt <= time) continue;
    try {
      hat.gain.gain.cancelScheduledValues(time);
      hat.gain.gain.setTargetAtTime(0.0001, time, 0.0033);
      hat.endAt = time + 0.012;
    } catch {
      // Already torn down.
    }
  }
  hats.clear();
}

/** Register a ringing open hat for a later choke. */
function trackOpenHat(ctx: BaseAudioContext, hat: ActiveHat): void {
  let hats = openHats.get(ctx);
  if (!hats) {
    hats = new Set<ActiveHat>();
    openHats.set(ctx, hats);
  }
  hats.add(hat);
}

/**
 * Kick: tight sine pitch drop from 150 Hz to 42 Hz across 45 ms, a
 * velocity-bright high-passed click, and a shared soft-clipper for weight.
 */
export function triggerKick(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));

  const out = ctx.createGain();
  out.gain.value = 0.95;
  out.connect(destination);

  const shaper = saturationNode(ctx);
  const sum = ctx.createGain();
  sum.connect(shaper).connect(out);

  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(150, time);
  body.frequency.exponentialRampToValueAtTime(42, time + 0.045);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.exponentialRampToValueAtTime(velocity, time + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
  body.connect(bodyGain).connect(sum);
  body.start(time);
  body.stop(time + 0.36);

  const click = noiseSource(ctx);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  // Harder hits click brighter.
  highpass.frequency.value = 2600 * drumMicroVariation(time, 1) * (0.92 + velocity * 0.24);
  highpass.Q.value = 0.7;

  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(Math.max(0.0002, velocity * 0.55), time);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.012);

  click.connect(highpass).connect(clickGain).connect(sum);
  click.start(time);
  click.stop(time + 0.02);
}

/**
 * Clap / snare: three band-passed noise micro-bursts staggered 14 ms apart for
 * the hand-clap spread, over two tuned shell oscillators (182 + 328 Hz).
 */
export function triggerClap(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));
  const variation = drumMicroVariation(time, 2);

  const out = ctx.createGain();
  out.gain.value = 1.9;
  out.connect(destination);

  const sum = ctx.createGain();
  sum.connect(saturationNode(ctx)).connect(out);

  for (let burst = 0; burst < 3; burst += 1) {
    const start = time + burst * 0.014;
    const source = noiseSource(ctx);

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    // Velocity moves the bursts up for a snappier, brighter crack.
    band.frequency.value = (1150 + burst * 190) * variation * (0.92 + velocity * 0.32);
    band.Q.value = 1.15;

    const gain = ctx.createGain();
    const peak = velocity * (burst === 0 ? 0.5 : 0.34);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.03 + burst * 0.006);

    source.connect(band).connect(gain).connect(sum);
    source.start(start);
    source.stop(start + 0.07);
  }

  // Dual tuned shell, with a short pitch drop on each.
  for (const [shellHz, weight] of [
    [182, 0.32],
    [328, 0.18],
  ] as const) {
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(shellHz * variation, time);
    body.frequency.exponentialRampToValueAtTime(shellHz * 0.94 * variation, time + 0.06);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, time);
    bodyGain.gain.exponentialRampToValueAtTime(velocity * weight, time + 0.002);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

    body.connect(bodyGain).connect(sum);
    body.start(time);
    body.stop(time + 0.13);
  }
}

/**
 * Hi-hat: the six inharmonic square partials of a 808/909 cymbal through a
 * 9.5 kHz band-pass and a 7.5 kHz high-pass, plus a thin noise sheen. Decay is
 * velocity sensitive (30 ms closed, 160 ms open).
 */
export function triggerHat(
  ctx: BaseAudioContext,
  destination: AudioNode,
  trigger: DrumTrigger,
  open = false,
): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.02, trigger.velocity));
  const variation = drumMicroVariation(time, open ? 4 : 3);
  const decay = (open ? 0.16 : 0.03) * (0.85 + velocity * 0.3);

  // A closed hat silences a ringing open hat before it starts its own tail.
  if (!open) chokeOpenHats(ctx, time);

  const out = ctx.createGain();
  out.gain.value = 1.65;
  out.connect(destination);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, velocity * (trigger.accent ? 0.46 : 0.36)),
    time + 0.001,
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = Math.min(ctx.sampleRate * 0.45, 9500 * variation);
  band.Q.value = 1.3;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = Math.min(
    ctx.sampleRate * 0.4,
    7500 * (0.94 + velocity * 0.12) * variation,
  );
  highpass.Q.value = 0.7;

  band.connect(highpass).connect(gain).connect(out);

  const stopAt = time + decay + 0.04;
  for (const baseHz of HAT_CLUSTER_HZ) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = baseHz * variation;
    const weight = ctx.createGain();
    weight.gain.value = 0.16;
    osc.connect(weight).connect(band);
    osc.start(time);
    osc.stop(stopAt);
  }

  // Noise sheen on top of the metallic cluster.
  const source = noiseSource(ctx);
  const sheen = ctx.createGain();
  sheen.gain.value = 0.22 * velocity;
  source.connect(sheen).connect(band);
  source.start(time);
  source.stop(stopAt);

  if (open) trackOpenHat(ctx, { gain, endAt: stopAt });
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
