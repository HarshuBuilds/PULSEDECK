/**
 * PulseDeck v3.18 — per-channel voice polish chain (Phase 6).
 *
 * Inserted between the voice and the channel gain only when `polish` has an
 * active feature. Uses native nodes so live playback and the headless offline
 * renderer share the same graph: a 24 dB/oct ladder-equivalent low-pass, a
 * soft-clip waveshaper and a short deterministic room convolver.
 */

import {
  fdnRoomImpulse,
  saturationCurve,
} from '../dsp/saturation';
import type { VoicePolishSettings } from '../../types/universal';

export interface VoicePolishChain {
  input: AudioNode;
  output: AudioNode;
  nodes: AudioNode[];
  dispose(): void;
}

/**
 * Build the polish chain feeding `destination`. The native ladder fallback is
 * fully deterministic; when AudioWorklet is available the same settings can be
 * mirrored by the ladder worklet wrapper.
 */
export function buildVoicePolishChain(
  ctx: BaseAudioContext,
  destination: AudioNode,
  polish: VoicePolishSettings,
): VoicePolishChain {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const nodes: AudioNode[] = [input, output];
  let cursor: AudioNode = input;
  const maxHz = Math.max(100, ctx.sampleRate * 0.45);

  if (polish.ladder === true) {
    const cutoff = Math.min(maxHz, Math.max(40, polish.ladderCutoffHz ?? 1800));
    const resonance = Math.min(0.95, Math.max(0, polish.ladderResonance ?? 0.25));
    // Two cascaded 12 dB/oct stages = 24 dB/oct, Q rises with resonance.
    for (let stage = 0; stage < 2; stage += 1) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      filter.Q.value = 0.707 + resonance * 9;
      cursor.connect(filter);
      cursor = filter;
      nodes.push(filter);
    }
  }

  const saturation = Math.min(1, Math.max(0, polish.saturation ?? 0));
  if (saturation > 0) {
    const shaper = ctx.createWaveShaper();
    shaper.oversample = '2x';
    shaper.curve = saturationCurve(saturation);
    cursor.connect(shaper);
    cursor = shaper;
    nodes.push(shaper);
  }

  if ((polish.roomGlue ?? 0) > 0) {
    // Dry path plus a short seeded room tail.
    const dry = ctx.createGain();
    dry.gain.value = 1;
    cursor.connect(dry);
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    const convolver = ctx.createConvolver();
    const frames = Math.max(1, Math.round(ctx.sampleRate * Math.min(1.5, polish.roomGlue ?? 0)));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    buffer.copyToChannel(
      fdnRoomImpulse(polish.roomGlue ?? 0, ctx.sampleRate, polish.seed ?? 1),
      0,
    );
    convolver.buffer = buffer;
    cursor.connect(wet).connect(convolver).connect(output);
    dry.connect(output);
    nodes.push(dry, wet, convolver);
    output.connect(destination);
    return {
      input,
      output,
      nodes,
      dispose: () => {
        for (const node of nodes) {
          try {
            node.disconnect();
          } catch {
            // Already disconnected.
          }
        }
      },
    };
  }

  cursor.connect(output);
  output.connect(destination);
  return {
    input,
    output,
    nodes,
    dispose: () => {
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          // Already disconnected.
        }
      }
    },
  };
}
