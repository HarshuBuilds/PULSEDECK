/**
 * PulseDeck v2.7 — song audit (P2 metrics, P3 template gate).
 *
 * Measures a compiled song against the roadmap's quality gates: duration,
 * notes, note density, melody coverage, section energy contrast, silent bars
 * after the intro, range safety, and part count. Pure and deterministic.
 */

import { getInstrument } from '../../audio/instrumentCatalog';
import {
  TICKS_PER_QUARTER,
  TICKS_PER_STEP,
  channelLoopSteps,
  ticksPerBar,
  type TrackChannel,
  type UniversalProject,
} from '../../types/universal';
import { spectralClash } from '../patternSearch';
import type { SongScript } from '../script';

export interface SongAudit {
  bars: number;
  seconds: number;
  /** Pitched note events (drums and percussion are counted separately). */
  notes: number;
  /** Drum/percussion hits, gated separately from musical notes. */
  drumHits: number;
  notesPerBar: number;
  /** Fraction of song bars that contain at least one melody-role note. */
  melodyCoverage: number;
  /** Highest minus lowest section energy. */
  energyDelta: number;
  /** Bars after the first section with no notes at all. */
  silentBars: number;
  /** Number of sounding, non-legacy parts. */
  parts: number;
  /** Notes outside their instrument's playable range. */
  outOfRange: number;
}

export function auditTemplate(script: SongScript, project: UniversalProject): SongAudit {
  const bars = script.form.reduce((sum, section) => sum + section.bars, 0);
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const totalTicks = bars * barTicks;
  const seconds = (totalTicks / TICKS_PER_QUARTER) * (60 / project.musical.bpm);

  const sounding = project.tracks.filter(
    (channel) => !channel.legacyTrackId && channel.notes.length > 0,
  );
  let notes = 0;
  let drumHits = 0;
  for (const channel of sounding) {
    if (channel.role === 'drums' || channel.role === 'percussion') drumHits += channel.notes.length;
    else notes += channel.notes.length;
  }

  const barHasNotes = new Array<boolean>(Math.max(1, bars)).fill(false);
  const barHasMelody = new Array<boolean>(Math.max(1, bars)).fill(false);
  let outOfRange = 0;

  for (const channel of sounding) {
    const range = getInstrument(channel.instrumentId)?.noteRange;
    const pitched = channel.role !== 'drums' && channel.role !== 'percussion';
    for (const event of channel.notes) {
      const bar = Math.min(bars - 1, Math.max(0, Math.floor(event.tick / barTicks)));
      barHasNotes[bar] = true;
      if (channel.role === 'melody') barHasMelody[bar] = true;
      if (pitched && range && event.pitch.some((pitch) => pitch < range[0] || pitch > range[1])) {
        outOfRange += 1;
      }
    }
  }

  const introBars = script.form[0]?.bars ?? 0;
  const silentBars = barHasNotes
    .slice(introBars)
    .reduce((count, present) => count + (present ? 0 : 1), 0);

  const energies = script.form.map((section) => section.energy ?? 0.6);
  const energyDelta = energies.length
    ? Math.round((Math.max(...energies) - Math.min(...energies)) * 100) / 100
    : 0;

  return {
    bars,
    seconds: Math.round(seconds * 10) / 10,
    notes,
    drumHits,
    notesPerBar: Math.round((notes / Math.max(1, bars)) * 100) / 100,
    melodyCoverage: Math.round((barHasMelody.filter(Boolean).length / Math.max(1, bars)) * 100) / 100,
    energyDelta,
    silentBars,
    parts: sounding.length,
    outOfRange,
  };
}

/** The roadmap's P3 acceptance thresholds. */
export const TEMPLATE_GATES = {
  minSeconds: 60,
  maxSeconds: 120,
  minNotes: 200,
  maxNotes: 600,
  minMelodyCoverage: 0.7,
  minEnergyDelta: 0.2,
  maxSilentBars: 0,
  maxOutOfRange: 0,
} as const;

export interface GateFailure {
  gate: string;
  actual: number;
  limit: string;
}

/** Return every failed template gate (empty = pass). */
export function auditFailures(audit: SongAudit): GateFailure[] {
  const failures: GateFailure[] = [];
  const check = (gate: string, ok: boolean, actual: number, limit: string): void => {
    if (!ok) failures.push({ gate, actual, limit });
  };
  check('duration', audit.seconds >= TEMPLATE_GATES.minSeconds && audit.seconds <= TEMPLATE_GATES.maxSeconds, audit.seconds, '60–120 s');
  check('notes', audit.notes >= TEMPLATE_GATES.minNotes && audit.notes <= TEMPLATE_GATES.maxNotes, audit.notes, '200–600');
  check('melodyCoverage', audit.melodyCoverage >= TEMPLATE_GATES.minMelodyCoverage, audit.melodyCoverage, '≥0.70');
  check('energyDelta', audit.energyDelta >= TEMPLATE_GATES.minEnergyDelta, audit.energyDelta, '≥0.20');
  check('silentBars', audit.silentBars <= TEMPLATE_GATES.maxSilentBars, audit.silentBars, '0');
  check('outOfRange', audit.outOfRange <= TEMPLATE_GATES.maxOutOfRange, audit.outOfRange, '0');
  return failures;
}

/* ------------------------------------------------------------------ *
 * v3.1 — live audit for the open studio document
 * ------------------------------------------------------------------ */

export interface ProjectAudit extends SongAudit {
  /** Average 6-band masking between sounding channels (0 = clear, 1 = muddy). */
  clash: number;
  /** Per-section energy: cast density blended with the block's drive target. */
  energy: number[];
}

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** 16th-step velocity map for a channel, folded into `steps` cells. */
function channelStrengths(channel: TrackChannel, steps: number): number[] {
  const strengths = new Array<number>(steps).fill(0);
  const loop = Math.max(1, channelLoopSteps(channel));
  for (const note of channel.notes) {
    const cell = Math.floor(note.tick / TICKS_PER_STEP) % loop % steps;
    const velocity = Math.max(...note.velocity.map(clamp01));
    strengths[cell] = Math.max(strengths[cell] ?? 0, velocity);
  }
  return strengths;
}

/**
 * Audit the document the studio is actually holding — no SongScript needed, so
 * the UI can show live health after any edit. Uses the same measurements as
 * `auditTemplate()` and adds 6-band spectral clash plus per-section energy.
 */
export function analyzeProject(project: UniversalProject): ProjectAudit {
  const bars = Math.max(1, project.sections.reduce((sum, section) => sum + section.bars, 0));
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const seconds = (bars * barTicks / TICKS_PER_QUARTER) * (60 / project.musical.bpm);

  const sounding = project.tracks.filter(
    (channel) => !channel.legacyTrackId && channel.notes.length > 0,
  );
  let notes = 0;
  let drumHits = 0;
  for (const channel of sounding) {
    if (channel.role === 'drums' || channel.role === 'percussion') drumHits += channel.notes.length;
    else notes += channel.notes.length;
  }

  const barHasNotes = new Array<boolean>(bars).fill(false);
  const barHasMelody = new Array<boolean>(bars).fill(false);
  let outOfRange = 0;

  for (const channel of sounding) {
    const range = getInstrument(channel.instrumentId)?.noteRange;
    const pitched = channel.role !== 'drums' && channel.role !== 'percussion';
    for (const event of channel.notes) {
      const bar = Math.min(bars - 1, Math.max(0, Math.floor(event.tick / barTicks)));
      barHasNotes[bar] = true;
      if (channel.role === 'melody') barHasMelody[bar] = true;
      if (pitched && range && event.pitch.some((pitch) => pitch < range[0] || pitch > range[1])) {
        outOfRange += 1;
      }
    }
  }

  const introBars = project.sections[0]?.bars ?? 0;
  const silentBars = barHasNotes
    .slice(introBars)
    .reduce((count, present) => count + (present ? 0 : 1), 0);

  const soundingIds = new Set(sounding.map((channel) => channel.id));
  const energy = project.sections.map((section) => {
    // An authored block energy wins; only derive one when the document has none.
    if (typeof section.energy === 'number') return round(clamp01(section.energy), 2);
    const cast = section.activeTrackIds.filter((id) => soundingIds.has(id)).length;
    const density = sounding.length > 0 ? cast / sounding.length : 0;
    return round(clamp01(density * 0.65 + clamp01(section.driveTarget) * 0.35), 2);
  });
  const energyDelta = energy.length
    ? round(Math.max(...energy) - Math.min(...energy), 2)
    : 0;

  const stepCount = Math.max(1, Math.round(barTicks / TICKS_PER_STEP));
  const pitched = sounding.filter(
    (channel) => channel.role !== 'drums' && channel.role !== 'percussion',
  );
  let clashSum = 0;
  let clashCount = 0;
  for (const channel of pitched) {
    const others = pitched
      .filter((other) => other.id !== channel.id)
      .map((other) => ({ role: other.role, strengths: channelStrengths(other, stepCount) }));
    if (others.length === 0) continue;
    clashSum += spectralClash(channel.role, channelStrengths(channel, stepCount), others);
    clashCount += 1;
  }

  return {
    bars,
    seconds: round(seconds, 1),
    notes,
    drumHits,
    notesPerBar: round(notes / bars, 2),
    melodyCoverage: round(barHasMelody.filter(Boolean).length / bars, 2),
    energyDelta,
    silentBars,
    parts: sounding.length,
    outOfRange,
    clash: clashCount > 0 ? round(clashSum / clashCount, 3) : 0,
    energy,
  };
}

/**
 * v3.7 — one machine-readable repair suggestion. `action` is the editTool op an
 * agent can send back, so an audit is actionable without prose parsing.
 */
export interface AuditRecommendation {
  action:
    | 'fill_silent_bars'
    | 'clamp_range'
    | 'widen_energy'
    | 'add_melody'
    | 'shift_octave'
    | 'pan_spread'
    | 'thin_part';
  trackId?: string;
  delta?: number;
  reason: string;
}

/** Turn a `ProjectAudit` into ordered, machine-readable repair suggestions. */
export function buildRecommendations(
  audit: ProjectAudit,
  project?: UniversalProject,
): AuditRecommendation[] {
  const recommendations: AuditRecommendation[] = [];

  if (audit.silentBars > 0) {
    recommendations.push({
      action: 'fill_silent_bars',
      reason: `${audit.silentBars} bar(s) after the intro have no notes.`,
    });
  }

  if (audit.outOfRange > 0 && project) {
    for (const channel of project.tracks) {
      const range = getInstrument(channel.instrumentId)?.noteRange;
      if (!range) continue;
      const bad = channel.notes.filter((note) =>
        note.pitch.some((pitch) => pitch < range[0] || pitch > range[1]),
      ).length;
      if (bad === 0) continue;
      const low = channel.notes.some((note) => note.pitch.some((pitch) => pitch < range[0]));
      recommendations.push({
        action: 'clamp_range',
        trackId: channel.id,
        delta: low ? 12 : -12,
        reason: `${bad} note(s) in ${channel.name} sit outside ${range[0]}–${range[1]}.`,
      });
    }
  }

  if (audit.energyDelta < 0.2) {
    recommendations.push({
      action: 'widen_energy',
      reason: `Section energy contrast is ${audit.energyDelta}; raise it above 0.20.`,
    });
  }

  if (audit.melodyCoverage < 0.5) {
    recommendations.push({
      action: 'add_melody',
      reason: `Melody covers ${Math.round(audit.melodyCoverage * 100)}% of bars; add a lead line.`,
    });
  }

  if (audit.clash > 0.45) {
    recommendations.push({
      action: 'pan_spread',
      reason: `6-band masking is ${audit.clash}; spread non-bass parts left and right.`,
    });
    if (project) {
      for (const channel of project.tracks) {
        if (channel.legacyTrackId || channel.notes.length === 0) continue;
        if (channel.role === 'bass' || channel.role === 'drums') continue;
        recommendations.push({
          action: 'shift_octave',
          trackId: channel.id,
          delta: 12,
          reason: `midrange clash ${audit.clash}; lift ${channel.name} an octave.`,
        });
      }
    }
  }

  return recommendations;
}

/** Studio-side thresholds for the live audit badge (template gates are stricter). */
export const LIVE_AUDIT_GATES = {
  minMelodyCoverage: 0.5,
  minEnergyDelta: 0.15,
  maxClash: 0.45,
  maxOutOfRange: 0,
  maxSilentBars: 0,
} as const;
