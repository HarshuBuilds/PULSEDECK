/**
 * Drum voices for PulseDeck.
 *
 * One 16-step `drums` lane packs three instruments, selected by velocity (see
 * the lane contract in `types/studio.ts`):
 *
 *   velocity > 0.75   → kick   (two-stage sine drop + velocity-bright click)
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

// Cache a single persistent shaper per (context, destination) so hits allocate zero WaveShaperNodes.
const drumCurve = drumSaturationCurve();
const shaperCache = new WeakMap<BaseAudioContext, WeakMap<AudioNode, WaveShaperNode>>();
const hatClusterCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function saturationInput(ctx: BaseAudioContext, destination: AudioNode): WaveShaperNode {
  let byDestination = shaperCache.get(ctx);
  if (!byDestination) {
    byDestination = new WeakMap<AudioNode, WaveShaperNode>();
    shaperCache.set(ctx, byDestination);
  }
  let shaper = byDestination.get(destination);
  if (!shaper) {
    shaper = ctx.createWaveShaper();
    shaper.oversample = '2x';
    shaper.curve = drumCurve;
    const out = ctx.createGain();
    out.gain.value = 0.945;
    shaper.connect(out).connect(destination);
    byDestination.set(destination, shaper);
  }
  return shaper;
}

/** Pre-rendered 6-oscillator 808/909 inharmonic metallic cluster, cached per context. */
export function hatClusterBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = hatClusterCache.get(ctx);
  if (cached) return cached;

  const frames = Math.max(1, Math.round(ctx.sampleRate));
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const sr = ctx.sampleRate;

  for (let i = 0; i < frames; i += 1) {
    const t = i / sr;
    let sample = 0;
    for (const baseHz of HAT_CLUSTER_HZ) {
      const phase = (t * baseHz) % 1;
      sample += (phase < 0.5 ? 1 : -1) * 0.16;
    }
    data[i] = sample;
  }

  hatClusterCache.set(ctx, buffer);
  return buffer;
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
 * A fast beater sweep settles into a phase-continuous 44 Hz sub tail.
 */
export function triggerKick(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));

  const shaper = saturationInput(ctx, destination);
  const sum = ctx.createGain();
  sum.connect(shaper);

  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(155 + 65 * velocity, time);
  body.frequency.exponentialRampToValueAtTime(83, time + 0.012);
  body.frequency.exponentialRampToValueAtTime(44, time + 0.052);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.linearRampToValueAtTime(velocity * 0.92, time + 0.0015);
  bodyGain.gain.exponentialRampToValueAtTime(velocity * 0.29, time + 0.09);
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
  clickGain.gain.setValueAtTime(0, time);
  clickGain.gain.linearRampToValueAtTime(velocity * 0.38, time + 0.0004);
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

  const sum = ctx.createGain();
  sum.connect(saturationInput(ctx, destination));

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

  // Snare wires outlast the staggered claps. Offset the noise so the attacks
  // don't reinforce the same samples in the first burst.
  const wires = noiseSource(ctx);
  const snap = ctx.createBiquadFilter();
  snap.type = 'bandpass';
  snap.frequency.value = Math.min(ctx.sampleRate * 0.42, (3900 + 2200 * velocity) * variation);
  snap.Q.value = 0.8;
  const wireGain = ctx.createGain();
  wireGain.gain.setValueAtTime(0, time);
  wireGain.gain.linearRampToValueAtTime(velocity * 0.55, time + 0.001);
  wireGain.gain.exponentialRampToValueAtTime(velocity * 0.12, time + 0.04);
  wireGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);
  wires.connect(snap).connect(wireGain).connect(sum);
  wires.start(time, 0.25);
  wires.stop(time + 0.17);

  // Dual tuned shell, with a short pitch drop on each.
  for (const [shellHz, weight] of [
    [182, 0.54],
    [328, 0.24],
  ] as const) {
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(shellHz * 1.22 * variation, time);
    body.frequency.exponentialRampToValueAtTime(shellHz * variation, time + 0.018);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, time);
    bodyGain.gain.linearRampToValueAtTime(velocity * weight, time + 0.001);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);

    body.connect(bodyGain).connect(sum);
    body.start(time);
    body.stop(time + 0.19);
  }
}

/**
 * Hi-hat: the six inharmonic square partials of a 808/909 cymbal through a
 * moving band-pass and high-pass, plus a thin noise sheen.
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
  // Use the full expressive range inside the lane's lower velocity band.
  const strike = Math.min(1, velocity / DRUM_BANDS.hatMax);
  const decay = open ? 0.14 + 0.16 * strike : 0.028 + 0.042 * strike;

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
  band.frequency.value = Math.min(ctx.sampleRate * 0.45, (7600 + 3000 * strike) * variation);
  band.Q.value = 1.3;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = Math.min(
    ctx.sampleRate * 0.4,
    (5700 + 2200 * strike) * variation,
  );
  highpass.Q.value = 0.7;

  band.connect(highpass).connect(gain).connect(out);

  const stopAt = time + decay + 0.04;
  const cluster = ctx.createBufferSource();
  cluster.buffer = hatClusterBuffer(ctx);
  cluster.loop = true;
  cluster.playbackRate.value = variation;
  cluster.connect(band);
  cluster.start(time);
  cluster.stop(stopAt);

  // Noise sheen on top of the metallic cluster.
  const source = noiseSource(ctx);
  const sheen = ctx.createGain();
  sheen.gain.value = 0.08 + 0.16 * strike;
  source.connect(sheen).connect(band);
  source.start(time);
  source.stop(stopAt);

  if (open) trackOpenHat(ctx, { gain, endAt: stopAt });
}

/**
 * Rimshot / cross-stick: tight woody click + resonant band-pass transient.
 */
export function triggerRim(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));
  const variation = drumMicroVariation(time, 5);

  const sum = ctx.createGain();
  sum.connect(saturationInput(ctx, destination));

  const body = ctx.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(490 * variation, time);
  body.frequency.exponentialRampToValueAtTime(280 * variation, time + 0.012);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.linearRampToValueAtTime(velocity * 0.65, time + 0.001);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.024);
  body.connect(bodyGain).connect(sum);
  body.start(time);
  body.stop(time + 0.03);

  const click = noiseSource(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = Math.min(ctx.sampleRate * 0.42, (1750 + velocity * 500) * variation);
  bp.Q.value = 4.2;

  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.0001, time);
  clickGain.gain.linearRampToValueAtTime(velocity * 0.72, time + 0.0008);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.02);
  click.connect(bp).connect(clickGain).connect(sum);
  click.start(time);
  click.stop(time + 0.025);
}

/**
 * Tuned tom: MIDI pitch (41–50) maps to low/mid/high fundamental with pitch drop.
 */
export function triggerTom(
  ctx: BaseAudioContext,
  destination: AudioNode,
  trigger: DrumTrigger,
  pitch = 45,
): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));
  const variation = drumMicroVariation(time, 6);
  const baseHz = 78 * 2 ** ((Math.min(52, Math.max(40, pitch)) - 41) / 9) * variation;
  const decay = 0.24 + (1 - Math.min(1, (pitch - 41) / 12)) * 0.1;

  const sum = ctx.createGain();
  sum.connect(saturationInput(ctx, destination));

  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(baseHz * 1.55, time);
  body.frequency.exponentialRampToValueAtTime(baseHz, time + 0.045);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.linearRampToValueAtTime(velocity * 0.78, time + 0.002);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  body.connect(bodyGain).connect(sum);
  body.start(time);
  body.stop(time + decay + 0.03);

  const attack = noiseSource(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = Math.min(ctx.sampleRate * 0.42, baseHz * 4.5);
  bp.Q.value = 1.4;
  const attackGain = ctx.createGain();
  attackGain.gain.setValueAtTime(0.0001, time);
  attackGain.gain.linearRampToValueAtTime(velocity * 0.25, time + 0.001);
  attackGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.018);
  attack.connect(bp).connect(attackGain).connect(sum);
  attack.start(time);
  attack.stop(time + 0.024);
}

/**
 * Ride cymbal: metallic cluster + bell ping harmonic, long shimmer without hat choke.
 */
export function triggerRide(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.04, trigger.velocity));
  const variation = drumMicroVariation(time, 7);
  const decay = 0.46 + velocity * 0.22;
  const stopAt = time + decay + 0.05;

  const out = ctx.createGain();
  out.gain.value = 1.25;
  out.connect(destination);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(Math.max(0.0002, velocity * 0.34), time + 0.002);
  env.gain.exponentialRampToValueAtTime(0.0001, time + decay);

  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = Math.min(ctx.sampleRate * 0.44, (5400 + velocity * 1400) * variation);
  band.Q.value = 1.5;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = Math.min(ctx.sampleRate * 0.4, 3200 * variation);
  hp.Q.value = 0.7;

  band.connect(hp).connect(env).connect(out);

  const cluster = ctx.createBufferSource();
  cluster.buffer = hatClusterBuffer(ctx);
  cluster.loop = true;
  cluster.playbackRate.value = 1.06 * variation;
  cluster.connect(band);
  cluster.start(time);
  cluster.stop(stopAt);

  // Bell ping partial.
  const bell = ctx.createOscillator();
  bell.type = 'sine';
  bell.frequency.value = 2850 * variation;
  const bellGain = ctx.createGain();
  bellGain.gain.setValueAtTime(0.0001, time);
  bellGain.gain.linearRampToValueAtTime(velocity * 0.14, time + 0.0015);
  bellGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
  bell.connect(bellGain).connect(env);
  bell.start(time);
  bell.stop(time + 0.1);

  const sheen = noiseSource(ctx);
  const sheenGain = ctx.createGain();
  sheenGain.gain.value = 0.12 + 0.12 * velocity;
  sheen.connect(sheenGain).connect(band);
  sheen.start(time);
  sheen.stop(stopAt);
}

/**
 * Crash cymbal: wide metallic cluster + broad noise wash, long ~1.1 s decay.
 */
export function triggerCrash(ctx: BaseAudioContext, destination: AudioNode, trigger: DrumTrigger): void {
  const { time } = trigger;
  const velocity = Math.min(1, Math.max(0.05, trigger.velocity));
  const variation = drumMicroVariation(time, 8);
  const decay = 0.95 + velocity * 0.4;
  const stopAt = time + decay + 0.06;

  const out = ctx.createGain();
  out.gain.value = 1.25;
  out.connect(destination);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(Math.max(0.0002, velocity * 0.42), time + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, time + decay);

  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = Math.min(ctx.sampleRate * 0.44, (4400 + velocity * 1800) * variation);
  band.Q.value = 0.85;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = Math.min(ctx.sampleRate * 0.4, 2800 * variation);
  hp.Q.value = 0.65;

  band.connect(hp).connect(env).connect(out);

  const cluster = ctx.createBufferSource();
  cluster.buffer = hatClusterBuffer(ctx);
  cluster.loop = true;
  cluster.playbackRate.value = 0.88 * variation;
  cluster.connect(band);
  cluster.start(time);
  cluster.stop(stopAt);

  const wash = noiseSource(ctx);
  const washGain = ctx.createGain();
  washGain.gain.value = 0.35 + 0.25 * velocity;
  wash.connect(washGain).connect(band);
  wash.start(time);
  wash.stop(stopAt);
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
