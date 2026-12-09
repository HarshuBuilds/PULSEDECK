/**
 * PulseDeck — 6-Lane Play-Along Chart & Judge Logic (adapted from Sudo Sequencer `rhythm.js`).
 *
 * Pure TypeScript (no DOM / Canvas / AudioContext) so chart generation,
 * scale-aware lane labeling, and timing windows can be unit tested directly.
 */

import { getSwingOffsetSec, noteFallsOnStep, stepDurationSec } from '../music/groove';
import { degreeToNoteName, getScale } from '../music/scales';
import { DRUM_BANDS } from '../audio/voices/drums';
import {
  trackLength,
  type ScaleName,
  type SongProject,
} from '../types/studio';
import {
  channelLoopSteps,
  type TrackChannel,
} from '../types/universal';

export const RHYTHM_KEYS = ['s', 'd', 'f', 'j', 'k', 'l'] as const;
export const RHYTHM_LANE_COLORS = [
  '#ff5470',
  '#ffb03a',
  '#ffe45e',
  '#3ff0d0',
  '#3aa0ff',
  '#ff4fd8',
] as const;

export const HIT_WINDOWS = {
  perfect: 0.07,
  great: 0.13,
  good: 0.2,
} as const;

export const HIT_POINTS = {
  perfect: 300,
  great: 200,
  good: 100,
} as const;

/**
 * v3.3 difficulty tiers. The tier changes how dense the chart is, how wide the
 * hit windows are and how much a hit is worth — never the song itself.
 */
export type RhythmDifficulty = 'chill' | 'club' | 'master';

export interface RhythmDifficultySpec {
  id: RhythmDifficulty;
  label: string;
  /** Chart one note at most every N sixteenth steps. */
  stepGap: number;
  /** Hit windows are multiplied by this (wider is kinder). */
  windowScale: number;
  /** Score multiplier on top of the combo tier. */
  scoreMultiplier: number;
  blurb: string;
}

export const RHYTHM_DIFFICULTIES: Record<RhythmDifficulty, RhythmDifficultySpec> = {
  chill: { id: 'chill', label: 'Chill', stepGap: 4, windowScale: 1.35, scoreMultiplier: 1, blurb: 'quarter notes' },
  club: { id: 'club', label: 'Club', stepGap: 2, windowScale: 1, scoreMultiplier: 1.25, blurb: 'eighth notes' },
  master: { id: 'master', label: 'Master', stepGap: 1, windowScale: 0.75, scoreMultiplier: 1.5, blurb: 'sixteenth notes' },
};

export const RHYTHM_DIFFICULTY_ORDER: readonly RhythmDifficulty[] = ['chill', 'club', 'master'];

/** Hit windows after the difficulty scale. */
export function hitWindowsFor(difficulty: RhythmDifficulty = 'club'): {
  perfect: number;
  great: number;
  good: number;
} {
  const scale = RHYTHM_DIFFICULTIES[difficulty]?.windowScale ?? 1;
  return {
    perfect: HIT_WINDOWS.perfect * scale,
    great: HIT_WINDOWS.great * scale,
    good: HIT_WINDOWS.good * scale,
  };
}

/** One short Web Audio SFX per judgement, read by `AudioEngine.playHitSfx`. */
export const HIT_SFX: Record<HitGrade | 'miss', { hz: number; decaySec: number; gain: number }> = {
  perfect: { hz: 1760, decaySec: 0.09, gain: 0.18 },
  great: { hz: 1320, decaySec: 0.08, gain: 0.15 },
  good: { hz: 990, decaySec: 0.07, gain: 0.12 },
  miss: { hz: 220, decaySec: 0.12, gain: 0.1 },
};

/** The SFX spec for one judgement. */
export function hitSfxFor(grade: HitGrade | 'miss'): { hz: number; decaySec: number; gain: number } {
  return HIT_SFX[grade] ?? HIT_SFX.good;
}

export const COMBO_TIERS = [
  { at: 10, name: 'ON FIRE' },
  { at: 25, name: 'UNSTOPPABLE' },
  { at: 50, name: 'FEVER' },
  { at: 100, name: 'LEGENDARY' },
] as const;

export type HitGrade = 'perfect' | 'great' | 'good';

export interface ChartedNote {
  id: string;
  timeSec: number;
  lane: number;
  source: 'hook' | 'melody' | 'bass' | 'pad' | 'kick';
  step: number;
}

export function tierForCombo(combo: number): number {
  let tier = 0;
  for (let i = 0; i < COMBO_TIERS.length; i += 1) {
    if (combo >= COMBO_TIERS[i]!.at) tier = i + 1;
  }
  return tier;
}

export function judgeHitDelta(
  absDeltaSec: number,
  difficulty: RhythmDifficulty = 'club',
): HitGrade | null {
  const windows = hitWindowsFor(difficulty);
  if (absDeltaSec <= windows.perfect) return 'perfect';
  if (absDeltaSec <= windows.great) return 'great';
  if (absDeltaSec <= windows.good) return 'good';
  return null;
}

/**
 * Chart spacing for a tempo and tier. Club keeps the shipped rule (quarter
 * notes from 118 BPM, eighths below), Chill is twice as sparse and Master
 * charts every sixteenth.
 */
export function chartGapFor(bpm: number, difficulty: RhythmDifficulty = 'club'): number {
  const base = bpm >= 118 ? 4 : 2;
  if (difficulty === 'chill') return Math.min(8, base * 2);
  if (difficulty === 'master') return 1;
  return base;
}

/** First 6 pitch-class labels of the active scale for the 6 keys (S D F J K L). */
export function scaleLaneLabels(scale: ScaleName): string[] {
  const len = Math.max(1, getScale(scale).intervals.length);
  return Array.from({ length: 6 }, (_, index) => {
    const degree = index % len;
    return degreeToNoteName(scale, degree).replace(/-?\d+$/, '');
  });
}

function pitchToLane(midi: number, scale: ScaleName): number {
  const def = getScale(scale);
  const pc = ((Math.round(midi) - def.rootMidi) % 12 + 12) % 12;
  let bestIdx = 0;
  let bestDist = 99;
  for (let i = 0; i < def.intervals.length; i += 1) {
    const d = Math.abs((def.intervals[i] ?? 0) - pc);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return ((bestIdx % 6) + 6) % 6;
}

/**
 * Chart one bar of PulseDeck music into playable 6-lane notes aligned to the
 * exact swung audio timestamps. Thinned to quarter-note or eighth-note steps
 * depending on tempo so hands can follow comfortably.
 */
export function buildRhythmBarChart(options: {
  project: SongProject;
  dynamicChannels: readonly TrackChannel[];
  sectionIndex: number;
  barInSong: number;
  barStartSec: number;
  barSteps: number;
  dynamicSectionIds?: readonly (readonly string[])[];
  /** v3.3 — chart density. Defaults to the shipped `club` tier. */
  difficulty?: RhythmDifficulty;
}): ChartedNote[] {
  const {
    project,
    dynamicChannels,
    sectionIndex,
    barInSong,
    barStartSec,
    barSteps,
    dynamicSectionIds,
    difficulty = 'club',
  } = options;

  const section = project.sections[sectionIndex];
  if (!section) return [];

  const stepSec = stepDurationSec(project.bpm);
  const gap = chartGapFor(project.bpm, difficulty);
  const scaleLen = Math.max(1, getScale(project.scale).intervals.length);
  const activeLegacy = new Set(section.activeTracks);
  const cast = dynamicSectionIds?.[sectionIndex];
  const activeDynamic = dynamicChannels.filter(
    (ch) => !ch.mute && (!cast || cast.includes(ch.id)),
  );

  const notes: ChartedNote[] = [];

  for (let stepInBar = 0; stepInBar < barSteps; stepInBar += 1) {
    if (stepInBar % gap !== 0) continue;

    const swing = getSwingOffsetSec(stepInBar, project.bpm, project.swing);
    const timeSec = barStartSec + stepInBar * stepSec + swing;
    const stepInSong = barInSong * barSteps + stepInBar;

    let lane = -1;
    let source: ChartedNote['source'] = 'kick';

    const hookEvent = activeLegacy.has('hook')
      ? project.tracks.hook[stepInBar % trackLength(project, 'hook')]
      : undefined;

    if (hookEvent?.active) {
      lane = ((Math.round(hookEvent.degree ?? 0) % 6) + 6) % 6;
      source = 'hook';
    } else {
      // Check dynamic melodic/lead/keys/arp channels
      for (const ch of activeDynamic) {
        if (ch.role === 'drums' || ch.category === 'drums') continue;
        const loopSteps = channelLoopSteps(ch);
        const match = ch.notes.find((n) => noteFallsOnStep(n.tick, loopSteps, stepInSong));
        if (match && match.pitch.length > 0) {
          lane = pitchToLane(match.pitch[0]!, project.scale);
          source = 'melody';
          break;
        }
      }
    }

    if (lane < 0 && activeLegacy.has('bass808')) {
      const bassEvent = project.tracks.bass808[stepInBar % trackLength(project, 'bass808')];
      if (bassEvent?.active) {
        lane = ((((bassEvent.degree ?? 0) % scaleLen) + scaleLen) % scaleLen) % 6;
        source = 'bass';
      }
    }

    if (lane < 0 && activeLegacy.has('pad')) {
      const padEvent = project.tracks.pad[stepInBar % trackLength(project, 'pad')];
      if (padEvent?.active) {
        lane = ((((padEvent.degree ?? 0) % scaleLen) + scaleLen) % scaleLen) % 6;
        source = 'pad';
      }
    }

    if (lane < 0 && activeLegacy.has('drums')) {
      const drumEvent = project.tracks.drums[stepInBar % trackLength(project, 'drums')];
      if (drumEvent?.active && drumEvent.velocity > DRUM_BANDS.clapMax) {
        lane = Math.floor(stepInBar / 4) % 2 === 1 ? 5 : 0;
        source = 'kick';
      }
    }

    if (lane < 0) continue;

    notes.push({
      id: `${barInSong}:${stepInBar}:${lane}`,
      timeSec,
      lane,
      source,
      step: stepInBar,
    });
  }

  return notes;
}
