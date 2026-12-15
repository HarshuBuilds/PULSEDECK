/**
 * PulseDeck — Transition FX & Dynamic Bar Fills (adapted from Sudo Sequencer).
 *
 * Synthesizes deterministic risers, crashes, downlifts and sub impacts using
 * pure Web Audio nodes (compatible with both live AudioContext and headless
 * OfflineAudioContext). Also provides pure section/bar cue planning so live
 * playback (`AudioEngine`) and offline export (`wavExporter`) stay identical.
 */

import type { SongSection, StepEvent } from '../../types/studio';

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Two seconds of deterministic white noise, cached per audio context. */
function seededNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;

  const frames = Math.max(1, Math.round(ctx.sampleRate * 2));
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x51a7b3c9;

  for (let index = 0; index < frames; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[index] = (seed / 0xffffffff) * 2 - 1;
  }

  noiseCache.set(ctx, buffer);
  return buffer;
}

function noiseSource(ctx: BaseAudioContext, durationSec: number): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = seededNoiseBuffer(ctx);
  source.loop = true;
  source.loopStart = 0;
  source.loopEnd = Math.min(2, source.buffer.duration);
  void durationSec;
  return source;
}

export function triggerCrash(
  ctx: BaseAudioContext,
  destination: AudioNode,
  time: number,
  velocity = 0.2,
): void {
  const peak = Math.max(0.02, Math.min(0.6, velocity));
  const dur = 1.5;
  const source = noiseSource(ctx, dur + 0.2);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 4500;
  hp.Q.value = 0.7;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(peak, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

  source.connect(hp).connect(gain).connect(destination);
  source.start(time);
  source.stop(time + dur + 0.08);
}

export function triggerRiser(
  ctx: BaseAudioContext,
  destination: AudioNode,
  time: number,
  durationSec: number,
  rootHz = 220,
  velocity = 0.18,
): void {
  const dur = Math.max(0.4, durationSec);
  const peak = Math.max(0.02, Math.min(0.5, velocity));

  const noise = noiseSource(ctx, dur + 0.1);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.4;
  filter.frequency.setValueAtTime(300, time);
  filter.frequency.exponentialRampToValueAtTime(9000, time + dur);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, time);
  noiseGain.gain.linearRampToValueAtTime(peak, time + dur);
  noiseGain.gain.linearRampToValueAtTime(0.0001, time + dur + 0.05);

  noise.connect(filter).connect(noiseGain).connect(destination);
  noise.start(time);
  noise.stop(time + dur + 0.08);

  const lowHz = Math.max(55, Math.min(440, rootHz));
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(lowHz, time);
  osc.frequency.exponentialRampToValueAtTime(lowHz * 4, time + dur);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.0001, time);
  oscGain.gain.linearRampToValueAtTime(peak * 0.28, time + dur);
  oscGain.gain.linearRampToValueAtTime(0.0001, time + dur + 0.05);

  osc.connect(oscGain).connect(destination);
  osc.start(time);
  osc.stop(time + dur + 0.08);
}

export function triggerDownlift(
  ctx: BaseAudioContext,
  destination: AudioNode,
  time: number,
  durationSec: number,
): void {
  const dur = Math.max(0.5, Math.min(4, durationSec));
  const noise = noiseSource(ctx, dur + 0.1);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.0;
  lp.frequency.setValueAtTime(9000, time);
  lp.frequency.exponentialRampToValueAtTime(200, time + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(0.16, time + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

  noise.connect(lp).connect(gain).connect(destination);
  noise.start(time);
  noise.stop(time + dur + 0.08);
}

export function triggerImpact(
  ctx: BaseAudioContext,
  destination: AudioNode,
  time: number,
  rootHz = 55,
): void {
  const baseHz = Math.max(32, Math.min(110, rootHz));
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(baseHz * 3, time);
  osc.frequency.exponentialRampToValueAtTime(baseHz * 0.75, time + 0.5);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(0.46, time + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 1.25);

  osc.connect(gain).connect(destination);
  osc.start(time);
  osc.stop(time + 1.35);
}

export type SectionRole = 'intro' | 'groove' | 'drop' | 'break' | 'build' | 'outro';

export function classifySection(name: string): SectionRole {
  const clean = name.trim().toLowerCase();
  if (/drop|peak|chorus|climax|shout|finale|hook/.test(clean)) return 'drop';
  if (/build|rise|pre/.test(clean)) return 'build';
  if (/break|bridge|quiet|interlude|coda/.test(clean)) return 'break';
  if (/outro|end/.test(clean)) return 'outro';
  if (/intro|open/.test(clean)) return 'intro';
  return 'groove';
}

export interface BarTransitionPlan {
  role: SectionRole;
  impact: boolean;
  crash: number;
  downlift: boolean;
  riser: boolean;
  fillKind: 0 | 1 | 2;
  gapFromStep: number;
}

/**
 * Pure bar-level transition & fill planner shared by live AudioEngine and
 * offline wavExporter so both sound identical.
 */
export function planBarTransition(
  sections: readonly Pick<SongSection, 'name' | 'bars' | 'activeTracks'>[],
  sectionIndex: number,
  barInSection: number,
  barSteps: number,
  hasDrumsOverride?: boolean,
): BarTransitionPlan {
  const section = sections[sectionIndex];
  if (!section) {
    return {
      role: 'groove',
      impact: false,
      crash: 0,
      downlift: false,
      riser: false,
      fillKind: 0,
      gapFromStep: barSteps,
    };
  }

  const role = classifySection(section.name);
  const nextSection = sections[(sectionIndex + 1) % Math.max(1, sections.length)];
  const nextRole = nextSection ? classifySection(nextSection.name) : 'groove';
  const isFirstBar = barInSection === 0;
  const isLastBar = barInSection >= Math.max(0, section.bars - 1);
  const hasDrums = hasDrumsOverride ?? section.activeTracks.includes('drums');

  const impact = isFirstBar && role === 'drop';
  const crash = !isFirstBar
    ? 0
    : role === 'drop'
      ? 0.2
      : role === 'break' || role === 'groove' || role === 'outro'
        ? 0.12
        : 0;
  const downlift = isFirstBar && role === 'break';

  // Riser fires across the final bar of a build or any pre-drop bar (when section >= 2 bars).
  const riser =
    isLastBar &&
    ((role === 'build') || (nextRole === 'drop' && role !== 'drop' && section.bars >= 2));

  const oneBasedBar = barInSection + 1;
  const fillKind: 0 | 1 | 2 = !hasDrums
    ? 0
    : oneBasedBar % 8 === 0
      ? 2
      : oneBasedBar % 4 === 0
        ? 1
        : 0;

  // One-beat pre-drop breath at the end of a build into a drop.
  const gapFromStep =
    role === 'build' && nextRole === 'drop' && isLastBar
      ? Math.max(1, barSteps - Math.max(2, Math.round(barSteps / 4)))
      : barSteps;

  return {
    role,
    impact,
    crash,
    downlift,
    riser,
    fillKind,
    gapFromStep,
  };
}

/**
 * Apply a bar-end drum fill or pre-drop gap to a single drum step without
 * mutating the source project pattern.
 */
export function resolveDrumStepWithFill(
  event: StepEvent | undefined,
  stepInBar: number,
  barSteps: number,
  fillKind: 0 | 1 | 2,
  gapFromStep: number,
): StepEvent | undefined {
  if (stepInBar >= gapFromStep) return undefined;

  if (fillKind === 2 && stepInBar >= Math.max(0, barSteps - 4)) {
    const offset = stepInBar - Math.max(0, barSteps - 4);
    const fillVel = Math.min(0.73, 0.54 + offset * 0.06);
    if (!event?.active || event.velocity < fillVel) {
      return {
        step: stepInBar,
        active: true,
        velocity: fillVel,
        accent: offset === 3,
      };
    }
  } else if (fillKind === 1 && stepInBar === barSteps - 1 && !event?.active) {
    return {
      step: stepInBar,
      active: true,
      velocity: 0.56,
    };
  }

  return event;
}
