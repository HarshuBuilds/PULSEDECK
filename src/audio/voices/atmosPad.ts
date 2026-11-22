/**
 * ATMOS PAD — detuned polyphonic chord bed.
 *
 * Chords are built from scale degrees only (`degreeToHz`), so a pad can never
 * be out of key: a triad is degrees `root, root+2, root+4`, a seventh adds
 * `root+6`. Voices are sawtooth pairs detuned ±7 cents, fed through a gentle
 * low-pass and a short stereo delay pair for chorus width.
 */

import { degreeToHz } from '../../music/scales';
import type { ScaleName } from '../../types/studio';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Chord tones for a root degree, expressed in Hz. */
export function chordHz(scale: ScaleName, rootDegree: number, voices: 3 | 4 = 3): number[] {
  return Array.from({ length: voices }, (_, index) => degreeToHz(scale, rootDegree + index * 2));
}

export interface PadTrigger {
  time: number;
  frequencies: number[];
  velocity: number;
  /** How long the chord is held before its release, in seconds. */
  durationSec: number;
}

export class AtmosPad {
  private readonly ctx: BaseAudioContext;
  private readonly filter: BiquadFilterNode;
  private readonly output: GainNode;

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 2400;
    this.filter.Q.value = 0.4;

    this.output = ctx.createGain();
    this.output.gain.value = 1.55;
    this.output.connect(destination);

    const dry = ctx.createGain();
    dry.gain.value = 0.82;
    this.filter.connect(dry).connect(this.output);

    // Two short, panned delay taps with a little cross-feed = chorus feel.
    const left = ctx.createDelay(0.5);
    left.delayTime.value = 0.019;
    const right = ctx.createDelay(0.5);
    right.delayTime.value = 0.029;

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

    this.filter.connect(left).connect(leftGain).connect(panLeft).connect(this.output);
    this.filter.connect(right).connect(rightGain).connect(panRight).connect(this.output);
    left.connect(feedback).connect(right);
  }

  trigger({ time, frequencies, velocity, durationSec }: PadTrigger): void {
    if (frequencies.length === 0) return;

    const level = clamp01(velocity);
    const attack = 0.2;
    const release = 0.9;
    const hold = Math.max(0.12, durationSec);
    const stopAt = time + hold + release + 0.1;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.42), time + attack);
    env.gain.setValueAtTime(Math.max(0.0002, level * 0.42), time + hold);
    env.gain.exponentialRampToValueAtTime(0.0001, time + hold + release);
    env.connect(this.filter);

    this.filter.frequency.setValueAtTime(2600, time);
    this.filter.frequency.linearRampToValueAtTime(1900, time + hold + release);

    const perVoice = 0.5 / frequencies.length;

    for (const frequency of frequencies) {
      for (const detune of [-7, 7]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(frequency, time);
        osc.detune.setValueAtTime(detune, time);

        const voiceGain = this.ctx.createGain();
        voiceGain.gain.value = perVoice;

        osc.connect(voiceGain).connect(env);
        osc.start(time);
        osc.stop(stopAt);
      }
    }
  }
}
