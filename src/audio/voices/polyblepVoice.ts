/**
 * PulseDeck v3.10 — PolyBLEP anti-aliased synth voice (phase 4).
 *
 * A naive saw or pulse steps at every wrap, which folds broadband energy back
 * down the spectrum as harsh aliasing. PolyBLEP subtracts the polynomial
 * residual around each discontinuity, removing most of it for ~8 FLOPs.
 *
 * The live engine uses the pre-allocated `AudioWorkletProcessor` in
 * `public/worklets/polyblep-synth.js` when the browser supports it, and falls
 * back to the native `MetallicHook` saw lead everywhere else (offline render,
 * headless tests, old browsers), so playback never breaks.
 */

import { MetallicHook, type HookTrigger } from './metallicHook';

const WORKLET_URL = '/worklets/polyblep-synth.js';
const WORKLET_NAME = 'pulse-polyblep-synth';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Two-sample polynomial residual that smooths a phase discontinuity. */
export function polyBlep(t: number, dt: number): number {
  if (dt <= 0) return 0;
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** Naive saw for comparison in tests and for the fallback estimate. */
export function naiveSaw(phase: number): number {
  return 2 * phase - 1;
}

/** PolyBLEP saw sample at a normalised phase. */
export function polyBlepSaw(phase: number, dt: number): number {
  return naiveSaw(phase) - polyBlep(phase, dt);
}

/** PolyBLEP pulse/square sample at a normalised phase. */
export function polyBlepSquare(phase: number, dt: number, width = 0.5): number {
  const pulse = phase < width ? 1 : -1;
  return pulse + polyBlep(phase, dt) - polyBlep((phase - width + 1) % 1, dt);
}

/**
 * Render a PolyBLEP waveform offline. Pure and allocation-light, so the
 * aliasing test can compare it with the naive version directly.
 */
export function renderPolyBlep(
  hz: number,
  frames: number,
  sampleRate: number,
  shape: 'saw' | 'square' = 'saw',
): Float32Array {
  const data = new Float32Array(frames);
  const dt = clamp(hz / sampleRate, 0, 0.45);
  let phase = 0;
  for (let index = 0; index < frames; index += 1) {
    data[index] = shape === 'saw' ? polyBlepSaw(phase, dt) : polyBlepSquare(phase, dt);
    phase += dt;
    if (phase >= 1) phase -= 1;
  }
  return data;
}

export interface PolyBlepTrigger {
  time: number;
  frequency: number;
  velocity: number;
  durationSec: number;
  bendSemitones?: number;
  vibratoDepth?: number;
  accent?: boolean;
  glideFromHz?: number;
  /** Worklet oscillator shape; the `saw` hook voice leaves this at `saw`. */
  shape?: 'saw' | 'square' | 'pulse';
  /** Duty cycle of the `pulse` shape (0.05–0.95). */
  pulseWidth?: number;
}

/**
 * Live PolyBLEP voice. Triggers the worklet when it is ready and hands the
 * same note to the native saw fallback otherwise.
 */
export class PolyBlepVoice {
  private readonly ctx: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly fallback: MetallicHook;
  private node: AudioWorkletNode | null = null;
  private prepareTask: Promise<void> | null = null;

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.destination = destination;
    this.fallback = new MetallicHook(ctx, destination);
  }

  get usesWorklet(): boolean {
    return this.node !== null;
  }

  /** Load the worklet once; a failure keeps the native fallback forever. */
  prepare(): Promise<void> {
    if (this.node) return Promise.resolve();
    if (this.prepareTask) return this.prepareTask;

    const ctx = this.ctx as AudioContext & {
      audioWorklet?: { addModule(url: string): Promise<void> };
    };
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return Promise.resolve();

    this.prepareTask = ctx.audioWorklet
      .addModule(WORKLET_URL)
      .then(() => {
        const node = new AudioWorkletNode(ctx, WORKLET_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        node.connect(this.destination);
        this.node = node;
      })
      .catch(() => undefined)
      .finally(() => {
        this.prepareTask = null;
      });
    return this.prepareTask;
  }

  trigger(trigger: PolyBlepTrigger): void {
    if (this.node) {
      this.node.port.postMessage({
        type: 'note',
        time: trigger.time,
        frequency: trigger.frequency,
        velocity: trigger.velocity,
        durationSec: trigger.durationSec,
        bendSemitones: trigger.bendSemitones ?? 0,
        vibratoDepth: trigger.vibratoDepth ?? 0,
        glideFromHz: trigger.glideFromHz ?? 0,
        accent: trigger.accent === true,
        shape: trigger.shape ?? 'saw',
        pulseWidth: trigger.pulseWidth ?? 0.5,
      });
      return;
    }

    // Fallback: the native saw lead, which already honours every field.
    const hook: HookTrigger = {
      time: trigger.time,
      frequency: trigger.frequency,
      velocity: trigger.velocity,
      mode: 'saw',
      accent: trigger.accent,
      durationSec: trigger.durationSec,
      bendSemitones: trigger.bendSemitones,
      vibratoDepth: trigger.vibratoDepth,
      glideFromHz: trigger.glideFromHz,
    };
    this.fallback.trigger(hook);
  }

  dispose(): void {
    try {
      this.node?.disconnect();
    } catch {
      // Already disconnected.
    }
    this.node = null;
  }
}
