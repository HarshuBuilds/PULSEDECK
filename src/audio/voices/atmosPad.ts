/**
 * ATMOS PAD — detuned polyphonic chord bed.
 *
 * Chords are built from scale degrees only (`degreeToHz`), so a pad can never
 * be out of key: a triad is degrees `root, root+2, root+4`, a seventh adds
 * `root+6`. Voices are sawtooth pairs detuned ±7 cents.
 *
 * v3.10 upgrades:
 *   • every chord gets its own low-pass, so overlapping chords never hijack
 *     each other's filter envelope;
 *   • the chorus delay lines are modulated by opposite-phase 0.26 Hz LFOs, so
 *     the width moves instead of sitting in a static comb;
 *   • velocity opens the filter (soft chords are darker), and bends/vibrato
 *     carry melodic expression.
 */

import { velocityCutoffHz } from '../velocityTimbre';
import { degreeToHz } from '../../music/scales';
import type { ScaleName } from '../../types/studio';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

const CHORUS_LFO_HZ = 0.26;
const CHORUS_LFO_DEPTH_SEC = 0.0022;
const CHORUS_LEFT_SEC = 0.018;
const CHORUS_RIGHT_SEC = 0.026;
const VIBRATO_HZ = 5.5;

/** Chord tones for a root degree, expressed in Hz. */
export function chordHz(scale: ScaleName, rootDegree: number, voices: 3 | 4 = 3): number[] {
  return Array.from({ length: voices }, (_, index) => degreeToHz(scale, rootDegree + index * 2));
}

/** Filter opening for a velocity: soft chords sit darker than loud ones. */
export function padBrightness(level: number): { openHz: number; settleHz: number } {
  const amount = clamp01(level);
  return {
    openHz: velocityCutoffHz(amount, 1400, 1800),
    settleHz: velocityCutoffHz(amount, 900, 950),
  };
}

export interface PadTrigger {
  time: number;
  frequencies: number[];
  velocity: number;
  /** How long the chord is held before its release, in seconds. */
  durationSec: number;
  /** v3.10 — pitch bend in semitones, −2 … 2. */
  bendSemitones?: number;
  /** v3.10 — 0–1 vibrato depth on every voice. */
  vibratoDepth?: number;
}

export class AtmosPad {
  private readonly ctx: BaseAudioContext;
  private readonly output: GainNode;
  /** Shared entry to the chorus network; each chord reaches this through its own filter. */
  private readonly chorusIn: GainNode;
  private readonly chorusLfos: OscillatorNode[] = [];
  private readonly nodes: AudioNode[] = [];

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.output = ctx.createGain();
    this.output.gain.value = 1.55;
    this.output.connect(destination);

    this.chorusIn = ctx.createGain();
    this.chorusIn.gain.value = 1;

    const dry = ctx.createGain();
    dry.gain.value = 0.82;
    this.chorusIn.connect(dry).connect(this.output);

    // Two short, panned delay taps, both gently modulated, = a moving chorus.
    const left = ctx.createDelay(0.5);
    left.delayTime.value = CHORUS_LEFT_SEC;
    const right = ctx.createDelay(0.5);
    right.delayTime.value = CHORUS_RIGHT_SEC;

    const leftGain = ctx.createGain();
    leftGain.gain.value = 0.3;
    const rightGain = ctx.createGain();
    rightGain.gain.value = 0.28;

    const panLeft = ctx.createStereoPanner();
    panLeft.pan.value = -0.72;
    const panRight = ctx.createStereoPanner();
    panRight.pan.value = 0.72;

    const feedback = ctx.createGain();
    feedback.gain.value = 0.22;

    this.chorusIn.connect(left).connect(leftGain).connect(panLeft).connect(this.output);
    this.chorusIn.connect(right).connect(rightGain).connect(panRight).connect(this.output);
    left.connect(feedback).connect(right);

    this.nodes.push(
      this.output,
      this.chorusIn,
      dry,
      left,
      right,
      leftGain,
      rightGain,
      panLeft,
      panRight,
      feedback,
    );

    // Opposite-phase LFOs on the two delay times.
    this.modulate(left.delayTime, CHORUS_LFO_DEPTH_SEC);
    this.modulate(right.delayTime, -CHORUS_LFO_DEPTH_SEC);
  }

  private modulate(param: AudioParam, depthSec: number): void {
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = CHORUS_LFO_HZ;
    const amount = this.ctx.createGain();
    amount.gain.value = depthSec;
    lfo.connect(amount).connect(param);
    lfo.start();
    this.chorusLfos.push(lfo);
    this.nodes.push(amount);
  }

  /** Stop chorus LFOs and disconnect internal chorus graph nodes. */
  dispose(): void {
    for (const lfo of this.chorusLfos) {
      try {
        lfo.stop();
      } catch {
        // Already stopped or never started.
      }
      try {
        lfo.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.chorusLfos.length = 0;
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.nodes.length = 0;
  }

  trigger({
    time,
    frequencies,
    velocity,
    durationSec,
    bendSemitones = 0,
    vibratoDepth = 0,
  }: PadTrigger): void {
    if (frequencies.length === 0) return;

    const level = clamp01(velocity);
    const attack = 0.2;
    const release = 0.9;
    const hold = Math.max(0.12, durationSec);
    const stopAt = time + hold + release + 0.1;

    // One filter per chord: a new chord can never snap an older one's envelope.
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.4;
    const brightness = padBrightness(level);
    filter.frequency.setValueAtTime(brightness.openHz, time);
    filter.frequency.linearRampToValueAtTime(brightness.settleHz, time + hold + release);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.42), time + attack);
    env.gain.setValueAtTime(Math.max(0.0002, level * 0.42), time + hold);
    env.gain.exponentialRampToValueAtTime(0.0001, time + hold + release);

    filter.connect(env).connect(this.chorusIn);

    const bend = 2 ** (clamp(bendSemitones, -2, 2) / 12);
    const vibrato = clamp01(vibratoDepth);
    const perVoice = 0.5 / frequencies.length;

    for (const frequency of frequencies) {
      for (const detune of [-7, 7]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(frequency * bend, time);
        osc.detune.setValueAtTime(detune, time);

        if (vibrato > 0) {
          const lfo = this.ctx.createOscillator();
          lfo.type = 'sine';
          lfo.frequency.value = VIBRATO_HZ;
          const amount = this.ctx.createGain();
          amount.gain.value = vibrato * 30;
          lfo.connect(amount).connect(osc.detune);
          lfo.start(time);
          lfo.stop(stopAt);
        }

        const voiceGain = this.ctx.createGain();
        voiceGain.gain.value = perVoice;

        osc.connect(voiceGain).connect(filter);
        osc.start(time);
        osc.stop(stopAt);
      }
    }
  }
}
