/**
 * PulseDeck — Rule-Scored Pattern Search & Spectral Masking Engine.
 *
 * Adapted from Sudo Sequencer `genome.js` (`evalPat`, `round`, `clash`,
 * `vlDist`, `evenness`, `sync`, `ANSWER`, `ROOM`) and wired into PulseDeck's
 * v2.6 harmony, groove, phrase, energy and humanization libraries.
 */

import { generateEuclidean } from './groove';
import { createRng, type Rng } from './random';
import { getScale } from './scales';
import { getProgression, type ProgressionDefinition } from './harmony/progressions';
import { getGroove, type GrooveDefinition } from './rhythm/grooves';
import { phrasePlan, type PhraseBar } from './melody/phrase';
import { energyArc, type EnergyShape } from './arrangement/energy';
import { humanizeFor, jitter } from './humanize';
import { getInstrument } from '../audio/instrumentCatalog';
import { DRUM_BANDS } from '../audio/voices/drums';
import {
  TRACK_IDS,
  type GrooveTemplateId,
  type ScaleName,
  type SongProject,
  type StepEvent,
  type TrackId,
} from '../types/studio';
import {
  TICKS_PER_STEP,
  createNoteEvent,
  ticksPerBar,
  type ArrangementAutomation,
  type NoteEvent,
  type TrackChannel,
  type TrackRole,
  type UniversalProject,
  type UniversalSection,
} from '../types/universal';

/** 6-band spectral energy weights: [Sub, Bass, LowMid, Mid, High, Air]. */
export type SpectralProfile = readonly [number, number, number, number, number, number];

export const ROLE_SPECTRAL_PROFILES: Record<TrackRole | TrackId, SpectralProfile> = {
  drums: [0.95, 0.45, 0.2, 0.35, 0.28, 0.18],
  percussion: [0.05, 0.1, 0.35, 0.42, 0.3, 0.12],
  bass808: [0.6, 0.72, 0.28, 0.08, 0.02, 0],
  bass: [0.55, 0.7, 0.32, 0.1, 0.02, 0],
  keys: [0, 0.08, 0.38, 0.4, 0.18, 0.04],
  chords: [0, 0.08, 0.36, 0.35, 0.14, 0.02],
  guitars: [0, 0.1, 0.34, 0.44, 0.22, 0.04],
  hook: [0, 0.02, 0.15, 0.36, 0.3, 0.08],
  melody: [0, 0.02, 0.15, 0.36, 0.28, 0.06],
  woodwinds: [0, 0.01, 0.18, 0.42, 0.24, 0.08],
  brass: [0, 0.12, 0.38, 0.4, 0.18, 0.04],
  strings: [0, 0.06, 0.28, 0.36, 0.22, 0.08],
  choir: [0, 0.04, 0.25, 0.4, 0.18, 0.06],
  pad: [0, 0.06, 0.24, 0.24, 0.08, 0.02],
  pads: [0, 0.06, 0.24, 0.24, 0.08, 0.02],
  synth: [0.04, 0.14, 0.3, 0.38, 0.26, 0.08],
  world: [0.02, 0.08, 0.24, 0.38, 0.26, 0.08],
} as Record<TrackRole | TrackId, SpectralProfile>;

const METRICAL_16 = [5, 1, 2, 1, 3, 1, 2, 1, 4, 1, 2, 1, 3, 1, 2, 1] as const;
const METRICAL_12 = [5, 1, 2, 3, 1, 2, 4, 1, 2, 3, 1, 2] as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const near = (x: number, target: number, width: number): number => {
  const d = (x - target) / Math.max(1e-6, width / 2);
  return 1 / (1 + d * d);
};

function metricalWeights(stepCount: number): readonly number[] {
  if (stepCount === 12) return METRICAL_12;
  if (stepCount === 16) return METRICAL_16;
  return Array.from({ length: stepCount }, (_, i) => METRICAL_16[i % 16]!);
}

/** Uniformity of hit spacing around the bar loop (0..1). */
export function patternEvenness(active: readonly boolean[]): number {
  const n = active.length;
  const pos: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (active[i]) pos.push(i);
  }
  const k = pos.length;
  if (k < 2) return k === 1 ? 1 : 0;
  const ideal = n / k;
  let delta = 0;
  for (let i = 0; i < k; i += 1) {
    const ioi = ((pos[(i + 1) % k]! - pos[i]! + n) % n) || n;
    delta += Math.abs(ioi - ideal);
  }
  return clamp01(1 - delta / k / ideal);
}

/** Witek-inspired syncopation score: weak hits before stronger silent beats. */
export function patternSyncopation(active: readonly boolean[]): number {
  const n = active.length;
  if (n === 0) return 0;
  const w = metricalWeights(n);
  let score = 0;
  for (let i = 0; i < n; i += 1) {
    if (!active[i]) continue;
    let j = (i + 1) % n;
    let maxRestWeight = 0;
    while (!active[j] && j !== i) {
      maxRestWeight = Math.max(maxRestWeight, w[j] ?? 1);
      j = (j + 1) % n;
    }
    const wi = w[i] ?? 1;
    if (maxRestWeight > wi) score += maxRestWeight - wi;
  }
  return score;
}

/** Tymoczko voice-leading distance: average closest semitone distance between two chords. */
export function voiceLeadingDistance(chordA: readonly number[], chordB: readonly number[]): number {
  if (chordA.length === 0 || chordB.length === 0) return 0;
  let total = 0;
  for (const a of chordA) {
    let best = 99;
    for (const b of chordB) best = Math.min(best, Math.abs(a - b));
    total += best;
  }
  for (const b of chordB) {
    let best = 99;
    for (const a of chordA) best = Math.min(best, Math.abs(a - b));
    total += best;
  }
  return total / (chordA.length + chordB.length);
}

/** Plomp & Levelt 6-band spectral overlap across simultaneous steps (0 = clear, 1 = masked). */
export function spectralClash(
  role: TrackRole | TrackId,
  stepStrengths: readonly number[],
  others: ReadonlyArray<{ role: TrackRole | TrackId; strengths: readonly number[] }>,
): number {
  const me = ROLE_SPECTRAL_PROFILES[role] ?? ROLE_SPECTRAL_PROFILES.synth;
  const totalBands = me.reduce((s, x) => s + x, 0);
  if (totalBands <= 0) return 0;

  let overlap = 0;
  let weight = 0;
  const len = stepStrengths.length;

  for (let s = 0; s < len; s += 1) {
    const v = stepStrengths[s] ?? 0;
    if (v <= 0) continue;
    weight += v;
    for (let b = 0; b < 6; b += 1) {
      let otherEnergy = 0;
      for (const other of others) {
        const u = other.strengths[s % other.strengths.length] ?? 0;
        if (u > 0) {
          const prof = ROLE_SPECTRAL_PROFILES[other.role] ?? ROLE_SPECTRAL_PROFILES.synth;
          otherEnergy += u * prof[b]!;
        }
      }
      overlap += Math.min(v * me[b]!, otherEnergy);
    }
  }

  return weight > 0 ? clamp01(overlap / (weight * totalBands)) : 0;
}

export interface RuleBreakdown {
  name: string;
  score: number;
  weight: number;
  why: string;
}

export interface PatternSearchResult {
  steps: StepEvent[];
  score: number;
  rules: RuleBreakdown[];
}

function stepStrengthsFromLane(steps: readonly StepEvent[], len = 16): number[] {
  return Array.from({ length: len }, (_, i) => {
    const ev = steps[i % steps.length];
    return ev?.active ? clamp01(ev.velocity || 0.75) : 0;
  });
}

function evaluateLaneCandidate(
  trackId: TrackId,
  candidate: readonly StepEvent[],
  project: SongProject,
): { total: number; rules: RuleBreakdown[] } {
  const active = candidate.map((ev) => ev.active);
  const hits = active.filter(Boolean).length;
  const strengths = stepStrengthsFromLane(candidate, 16);

  const others = TRACK_IDS.filter((id) => id !== trackId).map((id) => ({
    role: id as TrackRole | TrackId,
    strengths: stepStrengthsFromLane(project.tracks[id], 16),
  }));

  const mixClearance = 1 - spectralClash(trackId, strengths, others);
  const rules: RuleBreakdown[] = [];

  if (trackId === 'drums') {
    const kicks = candidate.filter((e) => e.active && e.velocity > DRUM_BANDS.clapMax);
    const claps = candidate.filter(
      (e) => e.active && e.velocity >= DRUM_BANDS.hatMax && e.velocity <= DRUM_BANDS.clapMax,
    );
    const backbeat = ((candidate[4]?.active && candidate[4].velocity >= DRUM_BANDS.hatMax ? 1 : 0) +
      (candidate[12]?.active && candidate[12].velocity >= DRUM_BANDS.hatMax ? 1 : 0)) / 2;
    const kickDownbeat = candidate[0]?.active && candidate[0].velocity > DRUM_BANDS.clapMax ? 1 : 0;

    rules.push(
      { name: 'Downbeat anchor', score: kickDownbeat, weight: 3.5, why: 'Kick anchors beat 1.' },
      { name: 'Backbeat snare/clap', score: backbeat, weight: 3.0, why: 'Claps answer on beats 2 and 4.' },
      { name: 'Evenness', score: patternEvenness(active), weight: 2.0, why: 'Evenly spaced rhythmic pulse.' },
      { name: 'Kick/hat balance', score: near(kicks.length, 4, 3) * 0.6 + near(claps.length, 2, 2) * 0.4, weight: 2.0, why: 'Balanced kick and clap density.' },
      { name: 'Clear mix', score: mixClearance, weight: 1.5, why: '6-band spectral clearance with melodic lanes.' },
    );
  } else if (trackId === 'bass808') {
    const drumSteps = project.tracks.drums;
    let kickHits = 0;
    let kickClashes = 0;
    for (let i = 0; i < 16; i += 1) {
      if (!active[i]) continue;
      if (drumSteps[i]?.active && drumSteps[i]!.velocity > DRUM_BANDS.clapMax) {
        kickClashes += 1;
      }
      kickHits += 1;
    }
    const kickRoom = kickHits > 0 ? 1 - kickClashes / kickHits : 0;
    const roots = candidate.filter((e) => e.active && (((e.degree ?? 0) % 7) + 7) % 7 === 0).length;
    const rootShare = hits > 0 ? near(roots / hits, 0.65, 0.4) : 0;

    rules.push(
      { name: 'Leaves room for kick', score: kickRoom, weight: 3.0, why: 'Avoids sub-bass collision with kick transients.' },
      { name: 'Root anchoring', score: rootShare, weight: 2.5, why: 'Tonic/octave notes ground the harmony.' },
      { name: 'Groove syncopation', score: hits > 0 ? near(patternSyncopation(active), 6, 5) : 0, weight: 2.0, why: 'Target syncopated push and pull.' },
      { name: 'Note density', score: near(hits, 6, 4), weight: 2.0, why: 'Right density for an 808 groove.' },
      { name: 'Clear mix', score: mixClearance, weight: 2.0, why: '6-band spectral clearance.' },
    );
  } else if (trackId === 'hook') {
    const padSteps = project.tracks.pad;
    let overlapPad = 0;
    for (let i = 0; i < 16; i += 1) {
      if (active[i] && padSteps[i]?.active) overlapPad += 1;
    }
    const callReply = hits > 0 ? 1 - overlapPad / hits : 0;
    const activeDegs = candidate.filter((e) => e.active).map((e) => e.degree ?? 7);
    let stepSum = 0;
    for (let i = 1; i < activeDegs.length; i += 1) {
      stepSum += Math.abs(activeDegs[i]! - activeDegs[i - 1]!);
    }
    const smoothLine = activeDegs.length > 1 ? near(stepSum / (activeDegs.length - 1), 1.8, 2.2) : 0.5;

    rules.push(
      { name: 'Answers the chords', score: callReply, weight: 2.5, why: 'Plays in the gaps between pad hits.' },
      { name: 'Small melodic steps', score: smoothLine, weight: 2.5, why: 'Stepwise contour feels singable.' },
      { name: 'Push and pull', score: hits > 0 ? near(patternSyncopation(active), 5, 4) : 0, weight: 2.0, why: 'Moderate rhythmic lift.' },
      { name: 'Note density', score: near(hits, 6, 4), weight: 1.5, why: 'Balanced hook density.' },
      { name: 'Clear mix', score: mixClearance, weight: 2.0, why: '6-band spectral clearance.' },
    );
  } else {
    const startsOnBeat1 = candidate[0]?.active ? 1 : 0;
    rules.push(
      { name: 'Starts with bar', score: startsOnBeat1, weight: 2.5, why: 'Chord enters on beat 1.' },
      { name: 'Even chord pulse', score: patternEvenness(active), weight: 2.0, why: 'Even spacing leaves room for melody.' },
      { name: 'Chord density', score: near(hits, 3, 2), weight: 2.0, why: '2–4 harmonic changes per bar.' },
      { name: 'Clear mix', score: mixClearance, weight: 2.0, why: '6-band spectral clearance.' },
    );
  }

  let weighted = 0;
  let totalWeight = 0;
  for (const r of rules) {
    const s = clamp01(r.score);
    weighted += s * r.weight;
    totalWeight += r.weight;
  }

  return {
    total: totalWeight > 0 ? weighted / totalWeight : 0,
    rules,
  };
}

function buildRandomCandidate(trackId: TrackId, scale: ScaleName, rng: Rng): StepEvent[] {
  const scaleLen = getScale(scale).intervals.length;
  const steps: StepEvent[] = Array.from({ length: 16 }, (_, step) => ({
    step,
    active: false,
    velocity: 0,
  }));

  if (trackId === 'drums') {
    generateEuclidean(5 + Math.floor(rng() * 5), 16, Math.floor(rng() * 4)).forEach((on, step) => {
      if (on) steps[step] = { step, active: true, velocity: 0.25 + rng() * 0.18, accent: step === 14 };
    });
    const kicks = generateEuclidean(3 + Math.floor(rng() * 3), 16, Math.floor(rng() * 2));
    kicks.forEach((on, step) => {
      if (on) steps[step] = { step, active: true, velocity: 0.85 + rng() * 0.13, accent: step === 0 };
    });
    steps[0] = { step: 0, active: true, velocity: 0.95, accent: true };
    if (rng() < 0.85) steps[4] = { step: 4, active: true, velocity: 0.68 };
    if (rng() < 0.85) steps[12] = { step: 12, active: true, velocity: 0.68 };
    return steps;
  }

  if (trackId === 'bass808') {
    const pulses = 4 + Math.floor(rng() * 5);
    generateEuclidean(pulses, 16, Math.floor(rng() * 4)).forEach((on, step) => {
      if (!on) return;
      const degPool = [0, 0, -scaleLen, 2, 4];
      steps[step] = {
        step,
        active: true,
        degree: degPool[Math.floor(rng() * degPool.length)] ?? 0,
        velocity: 0.68 + rng() * 0.26,
        glide: step > 0 && rng() < 0.35,
        accent: step % 8 === 0,
      };
    });
    return steps;
  }

  if (trackId === 'hook') {
    const pulses = 4 + Math.floor(rng() * 5);
    let deg = scaleLen;
    generateEuclidean(pulses, 16, Math.floor(rng() * 4)).forEach((on, step) => {
      if (!on) return;
      deg = Math.max(scaleLen - 2, Math.min(scaleLen * 2, deg + Math.floor(rng() * 5) - 2));
      steps[step] = {
        step,
        active: true,
        degree: deg,
        velocity: 0.56 + rng() * 0.28,
        accent: step % 8 === 0,
      };
    });
    return steps;
  }

  // Pad
  const chordStarts = [0, 8];
  if (rng() < 0.5) chordStarts.push(4);
  if (rng() < 0.4) chordStarts.push(12);
  const roots = [0, 3, 4, 5];
  for (const s of chordStarts) {
    steps[s] = {
      step: s,
      active: true,
      degree: s === 0 ? 0 : roots[Math.floor(rng() * roots.length)] ?? 0,
      velocity: 0.6,
      accent: rng() < 0.35,
    };
  }
  return steps;
}

function mutateCandidate(source: readonly StepEvent[], trackId: TrackId, scale: ScaleName, rng: Rng): StepEvent[] {
  const next = source.map((ev) => ({ ...ev }));
  const scaleLen = getScale(scale).intervals.length;
  const idx = Math.floor(rng() * 16);
  const slot = next[idx]!;
  const roll = rng();

  if (roll < 0.45) {
    // Toggle hit
    if (slot.active) {
      next[idx] = { step: idx, active: false, velocity: 0 };
    } else {
      next[idx] = {
        step: idx,
        active: true,
        velocity:
          trackId === 'drums'
            ? (idx % 4 === 0 ? 0.92 : idx === 4 || idx === 12 ? 0.66 : 0.34)
            : trackId === 'pad'
              ? 0.62
              : 0.78,
        degree:
          trackId === 'drums'
            ? undefined
            : trackId === 'bass808'
              ? (idx === 0 ? 0 : [0, 2, 4, -scaleLen][Math.floor(rng() * 4)] ?? 0)
              : trackId === 'hook'
                ? scaleLen + Math.floor(rng() * scaleLen)
                : [0, 3, 4, 5][Math.floor(rng() * 4)] ?? 0,
      };
    }
  } else if (roll < 0.8 && trackId !== 'drums') {
    // Nudge degree inside scale
    const activeSlots = next.filter((e) => e.active);
    if (activeSlots.length > 0) {
      const target = activeSlots[Math.floor(rng() * activeSlots.length)]!;
      const delta = rng() < 0.5 ? -1 : 1;
      target.degree = Math.max(-scaleLen, Math.min(scaleLen * 2, (target.degree ?? 0) + delta));
    }
  } else {
    // Shift one hit to adjacent slot
    const onIndices = next.map((e, i) => (e.active ? i : -1)).filter((i) => i >= 0);
    if (onIndices.length > 0) {
      const from = onIndices[Math.floor(rng() * onIndices.length)]!;
      const to = (from + (rng() < 0.5 ? 1 : 15)) % 16;
      if (!next[to]!.active) {
        next[to] = { ...next[from]!, step: to };
        next[from] = { step: from, active: false, velocity: 0 };
      }
    }
  }

  return next;
}

/**
 * Run a deterministic seeded hill-climbing / genetic search over candidate
 * 16-step patterns for one lane, returning the best scoring pattern + rule breakdown.
 */
export function evolveLanePattern(
  project: SongProject,
  trackId: TrackId,
  seed = 1,
): PatternSearchResult {
  const rng = createRng(seed >>> 0);
  let best = buildRandomCandidate(trackId, project.scale, rng);
  let bestEval = evaluateLaneCandidate(trackId, best, project);

  // Seed population + 24 iterative mutation/hill-climb rounds
  for (let i = 0; i < 8; i += 1) {
    const seedCand = buildRandomCandidate(trackId, project.scale, rng);
    const ev = evaluateLaneCandidate(trackId, seedCand, project);
    if (ev.total > bestEval.total) {
      best = seedCand;
      bestEval = ev;
    }
  }

  for (let iter = 0; iter < 24; iter += 1) {
    const cand = mutateCandidate(best, trackId, project.scale, rng);
    const ev = evaluateLaneCandidate(trackId, cand, project);
    if (ev.total > bestEval.total) {
      best = cand;
      bestEval = ev;
    }
  }

  return {
    steps: best,
    score: Number(bestEval.total.toFixed(3)),
    rules: bestEval.rules,
  };
}

/** Genre-to-v2.6-recipe mapping so `composeSong({ evolve: true })` wires all P2 libraries. */
export interface StyleRecipeMapping {
  progressionId: string;
  grooveId: string;
  energyShape: EnergyShape;
}

const STYLE_RECIPE_MAP: Record<string, StyleRecipeMapping> = {
  jazz_quartet: { progressionId: 'ii_v_i', grooveId: 'swing_ride', energyShape: 'arch' },
  romantic_orchestra: { progressionId: 'cinematic_climb', grooveId: 'brushed_shuffle', energyShape: 'rise' },
  opera_house: { progressionId: 'opera_cadence', grooveId: 'brushed_shuffle', energyShape: 'arch' },
  acoustic_ballad: { progressionId: 'pop_axis', grooveId: 'boom_bap', energyShape: 'verse_chorus' },
  phonk_rig: { progressionId: 'andalusian', grooveId: 'trap_rolls', energyShape: 'wave' },
  rock_band: { progressionId: 'rock_open', grooveId: 'backbeat', energyShape: 'verse_chorus' },
  world_ensemble: { progressionId: 'raga_cell', grooveId: 'tabla_pulse', energyShape: 'wave' },
  // v3.6 — all 13 ensembles map to a recipe, so no style silently gets house.
  lofi_den: { progressionId: 'pop_axis', grooveId: 'boom_bap', energyShape: 'wave' },
  trap_night: { progressionId: 'modal_vamp', grooveId: 'trap_rolls', energyShape: 'verse_chorus' },
  metal_stack: { progressionId: 'rock_open', grooveId: 'double_kick', energyShape: 'verse_chorus' },
  pop_stage: { progressionId: 'pop_axis', grooveId: 'four_floor', energyShape: 'verse_chorus' },
  house_club: { progressionId: 'house_loop', grooveId: 'four_floor', energyShape: 'rise' },
  blues_hall: { progressionId: 'blues_twelve', grooveId: 'swing_ride', energyShape: 'arch' },
};

export const STYLE_GROOVE_TEMPLATE: Record<string, GrooveTemplateId> = {
  jazz_quartet: 'triplet_bounce',
  jazz: 'triplet_bounce',
  blues_hall: 'triplet_bounce',
  blues: 'triplet_bounce',
  lofi_den: 'dilla_pocket',
  lofi: 'dilla_pocket',
  acoustic_ballad: 'dilla_pocket',
  ballad: 'dilla_pocket',
  phonk_rig: 'mpc54',
  phonk: 'mpc54',
  trap_night: 'mpc54',
  trap: 'mpc54',
  house_club: 'mpc54',
  house: 'mpc54',
  romantic_orchestra: 'mpc54',
  orchestral: 'mpc54',
  opera_house: 'mpc58',
  opera: 'mpc58',
  world_ensemble: 'mpc54',
  world: 'mpc54',
  rock_band: 'straight',
  rock: 'straight',
  metal_stack: 'straight',
  metal: 'straight',
  pop_stage: 'straight',
  pop: 'straight',
};

export function grooveTemplateForStyle(styleId: string): GrooveTemplateId {
  return STYLE_GROOVE_TEMPLATE[styleId] ?? 'straight';
}

export function recipeForStyle(styleId: string): {
  progression: ProgressionDefinition;
  groove: GrooveDefinition;
  grooveTemplate: GrooveTemplateId;
  energyShape: EnergyShape;
  humanize: number;
} {
  const mapped = STYLE_RECIPE_MAP[styleId] ?? {
    progressionId: 'house_loop',
    grooveId: 'four_floor',
    energyShape: 'rise' as EnergyShape,
  };
  return {
    progression: getProgression(mapped.progressionId),
    groove: getGroove(mapped.grooveId),
    grooveTemplate: grooveTemplateForStyle(styleId),
    energyShape: mapped.energyShape,
    humanize: humanizeFor(styleId),
  };
}

function hzToAutomationNorm(hz: number): number {
  const clamped = Math.max(120, Math.min(18_000, hz));
  return clamp01(Math.log(clamped / 120) / Math.log(18_000 / 120));
}

/**
 * Generate per-bar filter and drive automation curves from section roles and energy:
 * build/rise sections sweep the filter and drive up into drops, while breaks stay warm.
 */
export function buildArrangementAutomation(
  sections: readonly Pick<UniversalSection, 'name' | 'bars' | 'filterTargetHz' | 'driveTarget'>[],
): ArrangementAutomation {
  const filterHz: (number | null)[] = [];
  const drive: (number | null)[] = [];

  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index]!;
    const bars = Math.max(1, section.bars);
    const clean = section.name.trim().toLowerCase();
    const nextClean = sections[index + 1]?.name.trim().toLowerCase() ?? '';
    const isBuild = /build|rise|pre/.test(clean);
    const nextIsDrop = /drop|peak|chorus|climax|shout|finale|hook/.test(nextClean);
    const baseFilter = Math.max(0.55, hzToAutomationNorm(section.filterTargetHz));
    const baseDrive = clamp01(section.driveTarget);

    for (let bar = 0; bar < bars; bar += 1) {
      const progress = bars > 1 ? bar / (bars - 1) : 1;
      if (isBuild || (nextIsDrop && bars >= 2 && !/drop|peak|chorus|climax|shout|finale|hook/.test(clean))) {
        const startFilter = Math.max(0.48, baseFilter - 0.24);
        const endFilter = Math.min(0.98, Math.max(baseFilter, 0.92));
        const startDrive = Math.max(0.15, baseDrive * 0.72);
        const endDrive = Math.min(0.88, baseDrive + 0.16);
        filterHz.push(Number((startFilter + (endFilter - startFilter) * progress).toFixed(3)));
        drive.push(Number((startDrive + (endDrive - startDrive) * progress).toFixed(3)));
      } else {
        filterHz.push(Number(baseFilter.toFixed(3)));
        drive.push(Number(baseDrive.toFixed(3)));
      }
    }
  }

  return { filterHz, drive, volume: {} };
}

/**
 * Apply v2.6 phrase phrasing, energy arcs, bounded humanization and 6-band
 * spectral clash thinning across dynamic channels of a composed `UniversalProject`.
 */
export function refineComposedProject(
  project: UniversalProject,
  styleId: string,
  seed: number,
): UniversalProject {
  const recipe = recipeForStyle(styleId);
  const totalBars = project.sections.reduce((sum, s) => sum + s.bars, 0);
  const phrases: PhraseBar[] = phrasePlan(totalBars, seed);
  const energies = energyArc(project.sections.length, recipe.energyShape);
  const barTicks = ticksPerBar(project.musical.timeSignature);

  // Shape section filter/drive targets along the v2.6 energy arc
  const sections = project.sections.map((section, idx) => {
    // An energy target authored by a SongScript wins over the generic arc.
    const e =
      typeof section.energy === 'number' ? clamp01(section.energy) : (energies[idx] ?? 0.65);
    return {
      ...section,
      filterTargetHz: Math.round(2800 + e * 13500),
      driveTarget: Number((0.18 + e * 0.55).toFixed(2)),
    };
  });

  // Refine melodic/lead/arp channels with phrase weights, bounded microOffset
  // (never shifting note.tick across step/bar boundaries), and 6-band clash checks.
  const tracks: TrackChannel[] = project.tracks.map((channel) => {
    if (channel.legacyTrackId || channel.notes.length === 0) return channel;

    const isLead = channel.role === 'melody' || channel.role === 'woodwinds';
    const isDrums = channel.role === 'drums' || channel.category === 'drums';
    const refined: NoteEvent[] = [];

    channel.notes.forEach((note, idx) => {
      const barIndex = Math.min(Math.max(0, phrases.length - 1), Math.floor(note.tick / barTicks));
      const phrase = phrases[barIndex];

      // On phrase 'rest' bars, thin non-downbeat lead notes to let the arrangement breathe
      if (isLead && phrase?.role === 'rest' && note.tick % barTicks !== 0 && idx % 2 === 1) {
        return;
      }

      const weight = isLead && phrase ? phrase.weight : 0.85;
      const microDelta = isDrums ? 0 : jitter(seed + idx * 17, 0.1 * recipe.humanize);
      const nextMicro = Number(
        Math.max(-0.4, Math.min(0.4, (note.expression?.microOffset ?? 0) + microDelta)).toFixed(3),
      );
      const nextExpression =
        Math.abs(nextMicro) >= 0.005 || note.expression
          ? {
              ...note.expression,
              ...(Math.abs(nextMicro) >= 0.005 ? { microOffset: nextMicro } : {}),
            }
          : undefined;

      refined.push(
        createNoteEvent(
          {
            ...note,
            velocity: note.velocity.map((v) => clamp01(v * (0.8 + weight * 0.25))),
            ...(nextExpression ? { expression: nextExpression } : {}),
          },
          { loopTicks: channel.loopTicks || barTicks, idPrefix: 'opt' },
        ),
      );
    });

    return {
      ...channel,
      notes:
        refined.length > 0
          ? [...refined].sort((a, b) => a.tick - b.tick || (a.pitch[0] ?? 0) - (b.pitch[0] ?? 0))
          : channel.notes,
    };
  });

  return {
    ...project,
    musical: {
      ...project.musical,
      // `0` is a deliberate straight-groove choice, not a missing value.
      swing: project.musical.swing ?? recipe.groove.swing,
      grooveTemplate: project.musical.grooveTemplate ?? recipe.grooveTemplate,
      humanize: project.musical.humanize ?? recipe.humanize,
    },
    sections,
    // Masking first, then the range clamp.
    tracks: thinMaskedParts(tracks, barTicks).map(clampChannelRange),
  };
}

/** Per-step strength of a part, for the 6-band masking check. */
function channelStrengths(channel: TrackChannel, barTicks: number, barSteps: number): number[] {
  const strengths = new Array<number>(barSteps).fill(0);
  for (const note of channel.notes) {
    const step = Math.floor((note.tick % barTicks) / TICKS_PER_STEP);
    if (step < 0 || step >= barSteps) continue;
    strengths[step] = Math.max(strengths[step]!, clamp01(note.velocity[0] ?? 0.8));
  }
  return strengths;
}

/**
 * 6-band masking pass (v3.8 orchestrated). A part that clashes above 0.5 is
 * first fixed without deleting anything: move it an octave into a freer
 * register, spread it across the stereo field, high-pass the low mud out of
 * non-bass parts, and thin dense chords to their three strongest tones. Only a
 * part that still clashes above 0.75 loses a small share of off-beat notes, and
 * never below 90% of its notes. Melody parts stay whole: they carry the
 * melody-coverage gate.
 */
export function thinMaskedParts(tracks: TrackChannel[], barTicks: number): TrackChannel[] {
  const barSteps = Math.max(1, Math.round(barTicks / TICKS_PER_STEP));
  const pitched = tracks.filter(
    (channel) =>
      !channel.legacyTrackId &&
      channel.notes.length > 0 &&
      channel.role !== 'drums' &&
      channel.category !== 'drums',
  );
  const strengths = new Map(
    pitched.map((channel) => [channel.id, channelStrengths(channel, barTicks, barSteps)]),
  );

  let panIndex = 0;
  let octaveShiftIndex = 0;
  return tracks.map((channel) => {
    const mine = strengths.get(channel.id);
    if (!mine || channel.role === 'melody') return channel;
    const others = pitched
      .filter((part) => part.id !== channel.id)
      .map((part) => ({ role: part.role, strengths: strengths.get(part.id)! }));
    if (others.length === 0) return channel;
    const clash = spectralClash(channel.role, mine, others);
    if (clash <= 0.5) return channel;

    const isLow = channel.role === 'bass' || channel.category === 'drums';

    // 1. Octave separation: alternate +12 / -12 across colliding inner parts
    //    so multiple dense tracks spread apart instead of moving into the same octave.
    let notes = channel.notes;
    if (!isLow) {
      const range = getInstrument(channel.instrumentId)?.noteRange;
      const average =
        channel.notes.reduce((sum, note) => sum + (note.pitch[0] ?? 60), 0) /
        Math.max(1, channel.notes.length);
      const preferred =
        octaveShiftIndex % 2 === 0 ? (average < 60 ? 12 : -12) : (average < 60 ? -12 : 12);
      const fallback = -preferred;
      const fits = (dir: number): boolean =>
        Boolean(
          range &&
            channel.notes.every((note) =>
              note.pitch.every((pitch) => pitch + dir >= range[0] && pitch + dir <= range[1]),
            ),
        );
      const direction = fits(preferred) ? preferred : fits(fallback) ? fallback : 0;
      if (direction !== 0) {
        octaveShiftIndex += 1;
        notes = channel.notes.map((note) => ({
          ...note,
          pitch: note.pitch.map((pitch) => pitch + direction),
        }));
      }
    }

    // 2. Pan spread: an inner part that still sits dead centre moves aside.
    panIndex += 1;
    const pan =
      isLow || channel.pan !== 0 ? channel.pan : panIndex % 2 === 1 ? -0.3 : 0.3;

    // 3. Gentle HPF on non-bass pitched parts, never below 160 Hz.
    const strip = channel.strip;
    const hpfHz = isLow ? strip?.hpfHz ?? 0 : Math.max(strip?.hpfHz ?? 0, 160);
    const nextStrip = strip
      ? { ...strip, hpfHz }
      : hpfHz > 0
        ? { lowDb: 0, midDb: 0, highDb: 0, hpfHz, lpfHz: 0, delaySend: 0, drive: 0 }
        : undefined;

    // 4. Chord thinning: drop the 5th first and preserve 3rd and 7th/9th guide tones.
    const dense = notes.some((note) => note.pitch.length > 3);
    if (dense) {
      notes = notes.map((note) => {
        if (note.pitch.length <= 3) return note;
        const pcs = new Set(note.pitch.map((pitch) => ((pitch % 12) + 12) % 12));
        const rootPc = [...pcs].find(
          (candidate) =>
            (pcs.has((candidate + 3) % 12) || pcs.has((candidate + 4) % 12)) &&
            (pcs.has((candidate + 7) % 12) ||
              pcs.has((candidate + 10) % 12) ||
              pcs.has((candidate + 11) % 12)),
        );
        const guidePriority = (pitch: number): number => {
          if (rootPc === undefined) return 1;
          const interval = (((pitch - rootPc) % 12) + 12) % 12;
          if (interval === 3 || interval === 4 || interval === 10 || interval === 11) return 4;
          if (interval === 2) return 3;
          if (interval === 0) return 2;
          if (interval === 7) return 0; // Drop the 5th first.
          return 1;
        };
        const pairs = note.pitch
          .map((pitch, index) => ({
            pitch,
            velocity: note.velocity[index] ?? 0.8,
            priority: guidePriority(pitch),
          }))
          .sort((a, b) => b.priority - a.priority || b.velocity - a.velocity)
          .slice(0, 3)
          .sort((a, b) => a.pitch - b.pitch);
        return {
          ...note,
          pitch: pairs.map((pair) => pair.pitch),
          velocity: pairs.map((pair) => pair.velocity),
        };
      });
    }

    // 5. Last resort: a small off-beat trim only for heavy residual clash.
    if (clash > 0.75) {
      const budget = Math.max(0, notes.length - Math.ceil(notes.length * 0.9));
      const droppable = notes.filter((note) => {
        const step = Math.floor((note.tick % barTicks) / TICKS_PER_STEP);
        return step % 2 === 1 && note.tick % barTicks !== 0;
      });
      const dropIds = new Set(
        droppable
          .filter((_, index) => index % 2 === 1)
          .slice(0, budget)
          .map((note) => note.id),
      );
      notes = notes.filter((note) => !dropIds.has(note.id));
    }

    return { ...channel, pan, ...(nextStrip ? { strip: nextStrip } : {}), notes };
  });
}

/** Clamp each chord tone into the instrument's range, without desyncing velocity. */
function clampChannelRange(channel: TrackChannel): TrackChannel {
  const range = getInstrument(channel.instrumentId)?.noteRange;
  if (!range || channel.notes.length === 0) return channel;
  let changed = false;
  const notes = channel.notes.map((note) => {
    const pairs = new Map<number, number>();
    note.pitch.forEach((value, index) => {
      const clamped = Math.max(range[0], Math.min(range[1], Math.round(value)));
      if (clamped !== value) changed = true;
      if (!pairs.has(clamped)) pairs.set(clamped, clamp01(note.velocity[index] ?? 0.8));
    });
    const sorted = [...pairs.entries()].sort((a, b) => a[0] - b[0]);
    return {
      ...note,
      pitch: sorted.map(([pitch]) => pitch),
      velocity: sorted.map(([, velocity]) => velocity),
    };
  });
  return changed ? { ...channel, notes } : channel;
}
