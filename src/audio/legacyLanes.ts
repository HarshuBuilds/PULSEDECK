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
import { PolyBlepVoice } from './voices/polyblepVoice';
import { Titan808, type Titan808Params } from './voices/titan808';
import { voiceLeadChord } from '../music/voiceLeading';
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

/** Comfortable register for the pad's voice-led chords. */
const PAD_REGISTER: [number, number] = [50, 84];

export class LegacyLaneUnit {
  private readonly ctx: BaseAudioContext;
  private readonly drumBus: AudioNode;
  private readonly titan: Titan808;
  private readonly hook: MetallicHook;
  /** v3.10 — anti-aliased worklet lead, created only for the `saw` voice. */
  private polyblep: PolyBlepVoice | null = null;
  private readonly hookBus: AudioNode;
  private readonly pad: AtmosPad;
  private scale: ScaleName;
  private hookVoice: HookVoice;
  private automation: number[] | null;
  /** Last 808 note, for the portamento glide the lane books. */
  private lastBassHz: number | null = null;
  /** v3.10 — last pad voicing, so the next chord moves as little as possible. */
  private lastPadMidi: number[] | null = null;

  constructor(ctx: BaseAudioContext, routing: LegacyLaneRouting, options: LegacyLaneOptions) {
    this.ctx = ctx;
    this.drumBus = routing.drums;
    this.titan = new Titan808(ctx, routing.bass808, options.drive);
    this.titan.setParams(options.bassParams);
    this.hook = new MetallicHook(ctx, routing.hook);
    this.hookBus = routing.hook;
    this.pad = new AtmosPad(ctx, routing.pad);
    this.scale = options.scale;
    this.hookVoice = options.hookVoice;
    this.automation = options.automation ?? null;
    if (this.hookVoice === 'saw') this.ensurePolyBlep();
  }

  /** True when the `saw` lead is actually running on its AudioWorklet. */
  get leadUsesWorklet(): boolean {
    return this.hookVoice === 'saw' && this.polyblep?.usesWorklet === true;
  }

  private ensurePolyBlep(): PolyBlepVoice {
    if (!this.polyblep) {
      this.polyblep = new PolyBlepVoice(this.ctx, this.hookBus);
      void this.polyblep.prepare();
    }
    return this.polyblep;
  }

  setDrive(value: number, time?: number): void {
    this.titan.setDrive(value, time);
  }

  setBassParams(params: Titan808Params): void {
    this.titan.setParams(params);
  }

  setHookVoice(voice: HookVoice): void {
    this.hookVoice = voice;
    if (voice === 'saw') this.ensurePolyBlep();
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
    this.lastPadMidi = null;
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
      const hookHz = degreeToHz(this.scale, step.hook.degree ?? 7);
      if (this.hookVoice === 'saw') {
        // v3.10 — the saw lead runs the PolyBLEP worklet when the host has one
        // and the native saw everywhere else (offline render, old browsers).
        this.ensurePolyBlep().trigger({
          time: step.time,
          frequency: hookHz,
          velocity: step.hook.velocity,
          durationSec: Math.max(0.02, (step.hook.length ?? 1) * step.stepSeconds),
          accent: step.hook.accent,
        });
      } else {
        this.hook.trigger({
          time: step.time,
          frequency: hookHz,
          velocity: step.hook.velocity,
          mode: this.hookVoice,
          accent: step.hook.accent,
        });
      }
    }

    if (step.pad?.active) {
      const voices: 3 | 4 = step.pad.accent ? 4 : 3;
      // v3.10 — nearest-inversion voice leading keeps the progression smooth.
      const base = chordHz(this.scale, step.pad.degree ?? 0, voices);
      const pitchClasses = base.map((hz) => Math.round(69 + 12 * Math.log2(hz / 440)));
      const led = voiceLeadChord(this.lastPadMidi, pitchClasses, PAD_REGISTER);
      this.lastPadMidi = led;
      this.pad.trigger({
        time: step.time,
        frequencies: led.map((midi) => 440 * 2 ** ((midi - 69) / 12)),
        velocity: step.pad.velocity,
        durationSec: Math.max(0.02, (step.padHoldSteps ?? 2) * step.stepSeconds),
      });
    }

    return kick;
  }
}
