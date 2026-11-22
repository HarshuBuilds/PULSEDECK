/**
 * PulseDeck v2.7 — song audit (P2 metrics, P3 template gate).
 *
 * Measures a compiled song against the roadmap's quality gates: duration,
 * notes, note density, melody coverage, section energy contrast, silent bars
 * after the intro, range safety, and part count. Pure and deterministic.
 */

import { getInstrument } from '../../audio/instrumentCatalog';
import { TICKS_PER_QUARTER, ticksPerBar, type UniversalProject } from '../../types/universal';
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
