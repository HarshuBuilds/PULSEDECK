/**
 * PulseDeck v3.2 — per-channel mix strip.
 *
 * One builder, used by both audio paths:
 *
 *   in → HPF → low shelf → mid peak → high shelf → LPF → drive pre → saturator → out
 *                                                        └→ delay send (shared bus)
 *
 * `ChannelRack` (live playback) and `renderSongExport` (offline WAV) call
 * `buildChannelStrip`, so a channel's EQ, filters, send and saturation are the
 * same graph in the browser and in the file. Nothing here touches `window`, so
 * it also runs in the headless renderer.
 */

import {
  NEUTRAL_CHANNEL_STRIP,
  channelStripOf,
  type ChannelStrip,
  type TrackChannel,
  type TrackRole,
} from '../types/universal';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

/** Bypass frequencies: a 20 Hz HPF and a 20 kHz LPF are audibly neutral. */
const HPF_BYPASS_HZ = 20;
const LPF_BYPASS_HZ = 20_000;

/** The three EQ sections every strip builds, shared with `mixDoctor.ts`. */
export const STRIP_LOW_HZ = 180;
export const STRIP_MID_HZ = 1200;
export const STRIP_HIGH_HZ = 5000;
export const STRIP_MID_Q = 0.9;
export const STRIP_CUT_Q = 0.7;

export interface StripGraph {
  input: GainNode;
  output: GainNode;
  hpf: BiquadFilterNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  lpf: BiquadFilterNode;
  drivePre: GainNode;
  shaper: WaveShaperNode;
  delaySend: GainNode;
  /** Last drive amount baked into `shaper.curve`. */
  curveDrive: number;
  /** Highest frequency this context can carry (just under Nyquist). */
  maxHz: number;
}

/** Filter frequencies must stay below Nyquist or a low-rate render is silent. */
function nyquistLimit(sampleRate: number): number {
  return Math.max(100, sampleRate * 0.49);
}

/** Strip request for a channel, with every value defaulted and clamped. */
export function stripSpec(channel: Pick<TrackChannel, 'strip'> | undefined): ChannelStrip {
  return channelStripOf(channel);
}

/**
 * v3.10 — frequency-pocket defaults for a new channel. Bass and drums keep the
 * whole low end; everything else is high-passed out of the way of the kick.
 */
export const ROLE_HPF_HZ: Record<TrackRole, number> = {
  drums: 0,
  bass: 0,
  keys: 115,
  pads: 115,
  strings: 115,
  choir: 115,
  melody: 150,
  guitars: 150,
  brass: 150,
  woodwinds: 150,
  synth: 150,
  world: 150,
  percussion: 280,
};

/** A new channel's starting strip: neutral, with its role's high-pass. */
export function defaultStripForRole(role: TrackRole): ChannelStrip {
  return { ...NEUTRAL_CHANNEL_STRIP, hpfHz: ROLE_HPF_HZ[role] ?? 0 };
}

/**
 * Soft saturation curve. At amount 0 it is exactly linear (so a neutral strip
 * cannot colour the signal); as it rises the tanh knee tightens.
 */
export function softClipCurve(amount: number): Float32Array<ArrayBuffer> {
  const drive = clamp01(amount);
  const samples = 1024;
  const curve = new Float32Array(samples);
  const knee = 1 + drive * 3;
  const norm = Math.tanh(knee);

  for (let index = 0; index < samples; index += 1) {
    const x = (index / (samples - 1)) * 2 - 1;
    curve[index] = drive === 0 ? x : x * (1 - drive) + (Math.tanh(x * knee) / norm) * drive;
  }
  return curve;
}

/**
 * Build a channel's strip in any context — a live `AudioContext` or an
 * `OfflineAudioContext`. `delayBus` is optional: a context without the shared
 * delay simply drops the send.
 */
export function buildChannelStrip(
  ctx: BaseAudioContext,
  strip: ChannelStrip,
  delayBus: AudioNode | null = null,
): StripGraph {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const maxHz = nyquistLimit(ctx.sampleRate);

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = strip.hpfHz > 0 ? Math.min(strip.hpfHz, maxHz) : HPF_BYPASS_HZ;
  hpf.Q.value = STRIP_CUT_Q;

  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = STRIP_LOW_HZ;
  low.gain.value = strip.lowDb;

  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = STRIP_MID_HZ;
  mid.Q.value = STRIP_MID_Q;
  mid.gain.value = strip.midDb;

  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = STRIP_HIGH_HZ;
  high.gain.value = strip.highDb;

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value =
    strip.lpfHz > 0 ? Math.min(strip.lpfHz, maxHz) : Math.min(LPF_BYPASS_HZ, maxHz);
  lpf.Q.value = STRIP_CUT_Q;

  const drivePre = ctx.createGain();
  drivePre.gain.value = 1 + strip.drive * 1.6;

  const shaper = ctx.createWaveShaper();
  shaper.oversample = '2x';
  shaper.curve = softClipCurve(strip.drive);

  const delaySend = ctx.createGain();
  delaySend.gain.value = strip.delaySend;

  input.connect(hpf);
  hpf.connect(low);
  low.connect(mid);
  mid.connect(high);
  high.connect(lpf);
  lpf.connect(drivePre);
  drivePre.connect(shaper);
  shaper.connect(output);
  if (delayBus) output.connect(delaySend).connect(delayBus);

  return {
    input,
    output,
    hpf,
    low,
    mid,
    high,
    lpf,
    drivePre,
    shaper,
    delaySend,
    curveDrive: strip.drive,
    maxHz,
  };
}

/** Apply strip values to a built graph, ramped so live edits never click. */
export function applyChannelStrip(
  graph: StripGraph,
  strip: ChannelStrip,
  time: number,
  smoothing = 0.02,
): void {
  const set = (param: AudioParam, value: number): void => {
    param.setTargetAtTime(value, time, smoothing);
  };

  set(graph.hpf.frequency, strip.hpfHz > 0 ? Math.min(strip.hpfHz, graph.maxHz) : HPF_BYPASS_HZ);
  set(graph.low.gain, strip.lowDb);
  set(graph.mid.gain, strip.midDb);
  set(graph.high.gain, strip.highDb);
  set(
    graph.lpf.frequency,
    strip.lpfHz > 0 ? Math.min(strip.lpfHz, graph.maxHz) : Math.min(LPF_BYPASS_HZ, graph.maxHz),
  );
  set(graph.drivePre.gain, 1 + strip.drive * 1.6);
  set(graph.delaySend.gain, strip.delaySend);

  if (Math.abs(strip.drive - graph.curveDrive) > 1e-3) {
    graph.shaper.curve = softClipCurve(strip.drive);
    graph.curveDrive = strip.drive;
  }
}

/** Tear a strip down without throwing on an already-disconnected graph. */
export function disposeChannelStrip(graph: StripGraph): void {
  for (const node of [
    graph.input,
    graph.hpf,
    graph.low,
    graph.mid,
    graph.high,
    graph.lpf,
    graph.drivePre,
    graph.shaper,
    graph.output,
    graph.delaySend,
  ]) {
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}

/** Human-readable summary for the mixer: "+3 / 0 / −2 dB · HPF 90 · DRV 40%". */
export function describeStrip(strip: ChannelStrip): string {
  const parts: string[] = [];
  if (strip.lowDb !== 0 || strip.midDb !== 0 || strip.highDb !== 0) {
    parts.push(
      `${strip.lowDb > 0 ? '+' : ''}${strip.lowDb}/${strip.midDb > 0 ? '+' : ''}${strip.midDb}/${strip.highDb > 0 ? '+' : ''}${strip.highDb} dB`,
    );
  }
  if (strip.hpfHz > 0) parts.push(`HPF ${Math.round(strip.hpfHz)}`);
  if (strip.lpfHz > 0) parts.push(`LPF ${Math.round(strip.lpfHz)}`);
  if (strip.delaySend > 0) parts.push(`DLY ${Math.round(strip.delaySend * 100)}%`);
  if (strip.drive > 0) parts.push(`DRV ${Math.round(strip.drive * 100)}%`);
  return parts.length > 0 ? parts.join(' · ') : 'flat';
}
