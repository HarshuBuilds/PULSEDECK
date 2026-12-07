/**
 * PulseDeck v3.0 — the four shipped 1.0 lanes, owned by the rack.
 *
 * The procedural voices (kick/clap/hat, Titan 808, Metallic Hook, Atmos Pad)
 * used to be instantiated and triggered inside `AudioEngine`. They live here
 * instead, and `ChannelRack` holds this unit: the rack dispatches the legacy
 * lanes that the deck projects, on the same 16th-note grid, with the same
 * section cast and the same live macros as the dynamic channels.
 *
 * The engine still decides *what* to play (pattern, swing, section, transition
 * fill); this unit owns *how* it sounds.
 */

import { degreeToHz } from '../music/scales';
import type { StepEvent } from '../types/studio';
import { DRUM_BANDS, playDrumStep } from './voices/drums';
import { AtmosPad, chordHz } from './voices/atmosPad';
import { MetallicHook, type HookVoice } from './voices/metallicHook';
import { Titan808, type Titan808Params } from './voices/titan808';
import type { ScaleName } from '../types/studio';

export interface LegacyLaneRouting {
  drums: AudioNode;
  bass808: AudioNode;
  hook: AudioNode;
  pad: AudioNode;
}

export interface LegacyLaneOptions {
  scale: ScaleName;
  drive: number;
  bassParams: Titan808Params;
  hookVoice: HookVoice;
  /** 16-point 808 cutoff curve, 0–1 per step. */
  automation?: number[] | null;
}

/** One 16th of the four shipped lanes, already cast and swung by the engine. */
export interface LegacyLaneStep {
  time: number;
  stepSeconds: number;
  /** Loop-local 808 step, used for the cutoff automation curve. */
  bassStep: number;
  drums?: StepEvent;
  bass?: StepEvent;
  hook?: StepEvent;
  pad?: StepEvent;
  /** How long the pad chord should ring, in 16ths. */
  padHoldSteps?: number;
  /** Automation point for this step (falls back to the curve). */
  automationPoint?: number;
}

export class LegacyLaneUnit {
  private readonly ctx: BaseAudioContext;
  private readonly drumBus: AudioNode;
  private readonly titan: Titan808;
  private readonly hook: MetallicHook;
  private readonly pad: AtmosPad;
  private scale: ScaleName;
  private hookVoice: HookVoice;
  private automation: number[] | null;
  /** Last 808 note, for the portamento glide the lane books. */
  private lastBassHz: number | null = null;

  constructor(ctx: BaseAudioContext, routing: LegacyLaneRouting, options: LegacyLaneOptions) {
    this.ctx = ctx;
    this.drumBus = routing.drums;
    this.titan = new Titan808(ctx, routing.bass808, options.drive);
    this.titan.setParams(options.bassParams);
    this.hook = new MetallicHook(ctx, routing.hook);
    this.pad = new AtmosPad(ctx, routing.pad);
    this.scale = options.scale;
    this.hookVoice = options.hookVoice;
    this.automation = options.automation ?? null;
  }

  setDrive(value: number, time?: number): void {
    this.titan.setDrive(value, time);
  }

  setBassParams(params: Titan808Params): void {
    this.titan.setParams(params);
  }

  setHookVoice(voice: HookVoice): void {
    this.hookVoice = voice;
  }

  setScale(scale: ScaleName): void {
    this.scale = scale;
  }

  setAutomation(points: number[] | null): void {
    this.automation = points && points.length > 0 ? points.slice(0, 16) : null;
  }

  /** A new key, deck or section invalidates the glide source note. */
  resetGlide(): void {
    this.lastBassHz = null;
  }

  /**
   * Fire one 16th of the four lanes. Returns true when the kick landed hard
   * enough to duck the sidechain bus, exactly as the engine did before.
   */
  trigger(step: LegacyLaneStep): boolean {
    let kick = false;

    if (step.drums?.active) {
      playDrumStep(this.ctx, this.drumBus, step.time, step.drums);
      kick = step.drums.velocity > DRUM_BANDS.clapMax;
    }

    if (step.bass?.active) {
      const hz = degreeToHz(this.scale, step.bass.degree ?? 0);
      if (this.automation) {
        const point = step.automationPoint ?? this.automation[step.bassStep] ?? 0.5;
        this.titan.setParams({ lowpassHz: 160 + point * 3200 }, step.time);
      }
      this.titan.trigger({
        time: step.time,
        frequency: hz,
        velocity: step.bass.velocity,
        glideFromHz: step.bass.glide ? this.lastBassHz ?? undefined : undefined,
        accent: step.bass.accent,
        gate: step.bass.length ?? 1,
      });
      this.lastBassHz = hz;
    }

    if (step.hook?.active) {
      this.hook.trigger({
        time: step.time,
        frequency: degreeToHz(this.scale, step.hook.degree ?? 7),
        velocity: step.hook.velocity,
        mode: this.hookVoice,
        accent: step.hook.accent,
      });
    }

    if (step.pad?.active) {
      this.pad.trigger({
        time: step.time,
        frequencies: chordHz(this.scale, step.pad.degree ?? 0, step.pad.accent ? 4 : 3),
        velocity: step.pad.velocity,
        durationSec: Math.max(0.02, (step.padHoldSteps ?? 2) * step.stepSeconds),
      });
    }

    return kick;
  }
}
