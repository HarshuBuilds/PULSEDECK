/**
 * PulseDeck v3.18 — master FX rack DSP (Phase 5).
 *
 * One shared builder for live playback (`AudioEngine`) and offline export
 * (`wavExporter`), so the rack sounds the same in the browser and the WAV.
 * Units run in series: chorus → phaser → tremolo → lofi. An empty or fully
 * bypassed rack is never built at all, so legacy renders stay byte-identical.
 *
 * All modulation is deterministic (oscillators start at phase 0) and the lo-fi
 * crackle bed is seeded, so a seeded export repeats byte-for-byte.
 */

import {
  hasActiveMasterFx,
  normalizeFxRack,
  type FxUnit,
  type MasterFxRack,
} from '../types/universal';
import { createRng } from '../music/random';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** PoC head/tail gain of the FX chain. */
export interface MasterFxChain {
  input: GainNode;
  output: GainNode;
  dispose(): void;
}

/**
 * Soft-clip transfer curve used by the lo-fi unit. At `drive` 1 it saturates
 * hard; the output always stays inside [−1, 1].
 */
export function createLofiCurve(drive: number): Float32Array<ArrayBuffer> {
  const amount = clamp(drive, 0, 1);
  const samples = 1024;
  const curve = new Float32Array(samples);
  const knee = 1 + amount * 6;
  const norm = Math.tanh(knee);
  for (let index = 0; index < samples; index += 1) {
    const x = (index / (samples - 1)) * 2 - 1;
    curve[index] = Math.tanh(x * knee) / norm;
  }
  return curve;
}

/** Deterministic 2-second crackle buffer (values in [−1, 1]) for a seed. */
export function crackleSamples(seed: number, sampleRate: number, seconds = 2): Float32Array<ArrayBuffer> {
  const frames = Math.max(1, Math.round(sampleRate * seconds));
  const rng = createRng(seed >>> 0);
  const data = new Float32Array(new ArrayBuffer(frames * 4));
  // Mostly quiet surface noise with occasional brighter pops.
  let previous = 0;
  for (let index = 0; index < frames; index += 1) {
    const white = rng() * 2 - 1;
    const click = rng() < 0.0007 ? (rng() * 2 - 1) * 1.6 : 0;
    const sample = (white - previous * 0.65) * 0.6 + click;
    previous = white;
    data[index] = clamp(sample, -1, 1);
  }
  return data;
}

interface UnitParts {
  input: GainNode;
  output: GainNode;
  dispose(): void;
}

function collectNodes(nodes: AudioNode[], disposers: Array<() => void>): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  for (const stop of disposers) {
    try {
      stop();
    } catch {
      // Already stopped / disposed.
    }
  }
}

function buildChorus(ctx: BaseAudioContext, unit: FxUnit): UnitParts {
  const params = unit.params;
  const input = ctx.createGain();
  const output = ctx.createGain();
  const nodes: AudioNode[] = [input, output];
  const stops: Array<() => void> = [];

  const mix = clamp(params.mix ?? 0.35, 0, 1);
  const rate = clamp(params.rateHz ?? 0.55, 0.05, 8);
  const depth = clamp(params.depth ?? 0.55, 0, 1);
  const voiceCount = clamp(Math.round(params.voices ?? 3), 2, 3);
  const stereoPhase = clamp(params.stereoPhase ?? 90, 0, 180);

  const dry = ctx.createGain();
  dry.gain.value = 1 - mix;
  input.connect(dry).connect(output);
  nodes.push(dry);

  const wet = ctx.createGain();
  wet.gain.value = mix;
  wet.connect(output);
  nodes.push(wet);

  const spreads = voiceCount === 2 ? [-0.75, 0.75] : [-0.85, 0, 0.85];
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = rate;
  nodes.push(lfo);
  stops.push(() => lfo.stop());

  for (let index = 0; index < voiceCount; index += 1) {
    const delay = ctx.createDelay(0.08);
    const baseDelay = 0.012 + index * 0.0045 + (stereoPhase / 180) * 0.003 * (index % 2 === 0 ? 1 : -1);
    delay.delayTime.value = Math.max(0.002, baseDelay);
    const mod = ctx.createGain();
    mod.gain.value = 0.0015 + depth * 0.0045;
    lfo.connect(mod).connect(delay.delayTime);
    const pan = ctx.createStereoPanner();
    pan.pan.value = spreads[index] ?? 0;
    input.connect(delay).connect(pan).connect(wet);
    nodes.push(delay, mod, pan);
  }

  const started = ctx.currentTime;
  lfo.start(started);
  return {
    input,
    output,
    dispose: () => collectNodes(nodes, stops),
  };
}

function buildPhaser(ctx: BaseAudioContext, unit: FxUnit): UnitParts {
  const params = unit.params;
  const input = ctx.createGain();
  const output = ctx.createGain();
  const nodes: AudioNode[] = [input, output];
  const stops: Array<() => void> = [];

  const mix = clamp(params.mix ?? 0.5, 0, 1);
  const rate = clamp(params.rateHz ?? 0.35, 0.05, 8);
  const depth = clamp(params.depth ?? 0.7, 0, 1);
  const feedback = clamp(params.feedback ?? 0.35, 0, 0.9);
  const stages = clamp(Math.round(params.stages ?? 4), 2, 8);
  const maxHz = ctx.sampleRate * 0.45;

  const dry = ctx.createGain();
  dry.gain.value = 1 - mix;
  input.connect(dry).connect(output);
  nodes.push(dry);

  const wet = ctx.createGain();
  wet.gain.value = mix;
  wet.connect(output);
  nodes.push(wet);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = rate;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = depth * 650;
  lfo.connect(lfoDepth);
  nodes.push(lfo, lfoDepth);
  stops.push(() => lfo.stop());

  const filters: BiquadFilterNode[] = [];
  let current: AudioNode = input;
  for (let stage = 0; stage < stages; stage += 1) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'allpass';
    filter.frequency.value = Math.min(maxHz, 420 + stage * 140 + depth * 200);
    filter.Q.value = 0.7;
    lfoDepth.connect(filter.frequency);
    current.connect(filter);
    current = filter;
    filters.push(filter);
    nodes.push(filter);
  }

  // Feedback from the last all-pass stage back into the first.
  if (feedback > 0.001) {
    const fb = ctx.createGain();
    fb.gain.value = feedback;
    current.connect(fb).connect(filters[0]!);
    nodes.push(fb);
  }
  current.connect(wet);

  lfo.start(ctx.currentTime);
  return { input, output, dispose: () => collectNodes(nodes, stops) };
}

function buildTremolo(ctx: BaseAudioContext, unit: FxUnit): UnitParts {
  const params = unit.params;
  const input = ctx.createGain();
  const output = ctx.createGain();
  const nodes: AudioNode[] = [input, output];
  const stops: Array<() => void> = [];

  const mix = clamp(params.mix ?? 1, 0, 1);
  const rate = clamp(params.rateHz ?? 4.5, 0.1, 20);
  const depth = clamp(params.depth ?? 0.6, 0, 1);
  const stereo = clamp(params.stereo ?? 1, 0, 1);

  const dry = ctx.createGain();
  dry.gain.value = 1 - mix;
  input.connect(dry).connect(output);
  nodes.push(dry);

  const wet = ctx.createGain();
  wet.gain.value = mix;
  wet.connect(output);
  nodes.push(wet);

  const vca = ctx.createGain();
  vca.gain.value = Math.max(0.001, 1 - depth * 0.5);
  const panner = ctx.createStereoPanner();
  panner.pan.value = 0;
  input.connect(vca).connect(panner).connect(wet);
  nodes.push(vca, panner);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = rate;
  nodes.push(lfo);
  stops.push(() => lfo.stop());

  const ampDepth = ctx.createGain();
  ampDepth.gain.value = depth * 0.5;
  lfo.connect(ampDepth).connect(vca.gain);
  nodes.push(ampDepth);

  const panDepth = ctx.createGain();
  panDepth.gain.value = stereo * 0.9;
  lfo.connect(panDepth).connect(panner.pan);
  nodes.push(panDepth);

  lfo.start(ctx.currentTime);
  return { input, output, dispose: () => collectNodes(nodes, stops) };
}

function buildLofi(ctx: BaseAudioContext, unit: FxUnit, seed: number, index: number): UnitParts {
  const params = unit.params;
  const input = ctx.createGain();
  const output = ctx.createGain();
  const nodes: AudioNode[] = [input, output];
  const stops: Array<() => void> = [];

  const mix = clamp(params.mix ?? 1, 0, 1);
  const toneHz = clamp(params.toneHz ?? 3400, 200, 20000);
  const drive = clamp(params.drive ?? 0.35, 0, 1);
  const crackle = clamp(params.crackle ?? 0.15, 0, 1);
  const maxHz = Math.max(100, ctx.sampleRate * 0.49);

  const dry = ctx.createGain();
  dry.gain.value = 1 - mix;
  input.connect(dry).connect(output);
  nodes.push(dry);

  const wet = ctx.createGain();
  wet.gain.value = mix;
  wet.connect(output);
  nodes.push(wet);

  const preGain = ctx.createGain();
  preGain.gain.value = 1 + drive * 1.4;
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '2x';
  shaper.curve = createLofiCurve(drive);
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = Math.min(toneHz, maxHz);
  tone.Q.value = 0.7;
  input.connect(preGain).connect(shaper).connect(tone).connect(wet);
  nodes.push(preGain, shaper, tone);

  if (crackle > 0.001) {
    const frames = Math.max(1, Math.round(ctx.sampleRate * 2));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    buffer.copyToChannel(crackleSamples(seed + index * 7919, ctx.sampleRate, 2), 0);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const crackleGain = ctx.createGain();
    crackleGain.gain.value = crackle * 0.12;
    noise.connect(crackleGain).connect(wet);
    stops.push(() => noise.stop());
    nodes.push(noise, crackleGain);
    noise.start(0);
  }

  return { input, output, dispose: () => collectNodes(nodes, stops) };
}

/**
 * Build a serial master FX chain. The caller connects its source to `input`
 * and `output` to the next master stage. Call `dispose()` to tear it down.
 */
export function buildMasterFxChain(
  ctx: BaseAudioContext,
  rawRack: MasterFxRack | null | undefined,
  _bpm = 120,
  seed = 1,
): MasterFxChain {
  const rack = normalizeFxRack(rawRack);
  const input = ctx.createGain();
  const output = ctx.createGain();
  const parts: UnitParts[] = [];
  let cursor: AudioNode = input;
  rack.units.forEach((unit, index) => {
    if (unit.bypass) return;
    const part =
      unit.type === 'chorus'
        ? buildChorus(ctx, unit)
        : unit.type === 'phaser'
          ? buildPhaser(ctx, unit)
          : unit.type === 'tremolo'
            ? buildTremolo(ctx, unit)
            : buildLofi(ctx, unit, seed, index);
    cursor.connect(part.input);
    cursor = part.output;
    parts.push(part);
  });
  cursor.connect(output);
  return {
    input,
    output,
    dispose: () => {
      for (const part of parts) part.dispose();
      collectNodes([input, output], []);
    },
  };
}

/** True only when the rack has at least one active unit (bypass short-circuit). */
export function shouldBuildMasterFx(rawRack: MasterFxRack | null | undefined): boolean {
  return hasActiveMasterFx(normalizeFxRack(rawRack));
}
