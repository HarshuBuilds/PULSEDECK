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
  ticksPerBar,
  type NoteEvent,
  type TrackChannel,
  type UniversalProject,
  type UniversalSection,
} from '../../types/universal';
import { spectralClash } from '../patternSearch';
import { laneRepeatSimilarity } from '../arrangement';
import type { SongScript } from '../script';
import { evaluateReferenceGuide } from '../referenceGuide';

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
  /** v3.18 — adjacent 4-bar repeat similarity per lane (0…1). */
  repeatSimilarity?: number;
  /** v3.18 — guide alignment/coverage when the script carries a reference guide. */
  reference?: { alignment: number; coverage: number; pass: boolean };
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
    repeatSimilarity: projectRepeatSimilarity(project, barTicks),
    ...(script.reference
      ? (() => {
          const evaluated = evaluateReferenceGuide(project, script.reference!);
          return {
            reference: {
              alignment: evaluated.alignment,
              coverage: evaluated.coverage,
              pass: evaluated.pass,
            },
          };
        })()
      : {}),
  };
}

/** Average adjacent 4-bar repeat similarity over the sounding lanes. */
function projectRepeatSimilarity(project: UniversalProject, barTicks: number): number {
  const lanes = project.tracks.filter(
    (channel) => !channel.legacyTrackId && channel.notes.length > 0,
  );
  let sum = 0;
  let counted = 0;
  for (const lane of lanes) {
    const value = laneRepeatSimilarity(lane.notes, barTicks, 4);
    if (value > 0) {
      sum += value;
      counted += 1;
    }
  }
  return counted > 0 ? Math.round((sum / counted) * 1000) / 1000 : 0;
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
  maxRepeatSimilarity: 0.95,
  minReferenceAlignment: 0.5,
  minReferenceCoverage: 0.5,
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
  if (typeof audit.repeatSimilarity === 'number') {
    check(
      'repeatSimilarity',
      audit.repeatSimilarity <= TEMPLATE_GATES.maxRepeatSimilarity,
      audit.repeatSimilarity,
      '≤0.95',
    );
  }
  if (audit.reference) {
    check(
      'referenceAlignment',
      audit.reference.alignment >= TEMPLATE_GATES.minReferenceAlignment,
      audit.reference.alignment,
      '≥0.50',
    );
    check(
      'referenceCoverage',
      audit.reference.coverage >= TEMPLATE_GATES.minReferenceCoverage,
      audit.reference.coverage,
      '≥0.50',
    );
  }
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
  /** v3.18 — adjacent 4-bar repeat similarity across sounding lanes (0…1). */
  repeatSimilarity: number;
}

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Notes sounding inside `[startTick, endTick)`, unfolding short loops when needed. */
function notesInWindow(channel: TrackChannel, startTick: number, endTick: number): NoteEvent[] {
  const loop = channel.loopTicks;
  if (loop <= 0 || loop >= endTick) {
    return channel.notes.filter((note) => note.tick >= startTick && note.tick < endTick);
  }
  const windowNotes: NoteEvent[] = [];
  const firstRep = Math.floor(startTick / loop) * loop;
  for (let rep = firstRep; rep < endTick; rep += loop) {
    for (const note of channel.notes) {
      const tick = rep + (note.tick % loop);
      if (tick >= startTick && tick < endTick) {
        windowNotes.push(tick === note.tick ? note : { ...note, tick });
      }
    }
  }
  return windowNotes;
}

/** Average MIDI pitch across every note and chord tone in a section slice. */
function meanMidiPitch(notes: readonly NoteEvent[]): number {
  let sum = 0;
  let count = 0;
  for (const note of notes) {
    for (const pitch of note.pitch) {
      sum += pitch;
      count += 1;
    }
  }
  return count > 0 ? sum / count : 60;
}

/** 16th-step energy envelope for one channel within a single section. */
function sectionStepStrengths(
  notes: readonly NoteEvent[],
  startTick: number,
  sectionSteps: number,
): number[] {
  const strengths = new Array<number>(sectionSteps).fill(0);
  for (const note of notes) {
    const startStep = Math.floor((note.tick - startTick) / TICKS_PER_STEP);
    const velocity = Math.max(...note.velocity.map(clamp01));
    const spanSteps = Math.max(1, Math.min(16, Math.round(note.durationTicks / TICKS_PER_STEP)));
    for (let offset = 0; offset < spanSteps; offset += 1) {
      const step = startStep + offset;
      if (step < 0 || step >= sectionSteps) continue;
      const value = offset === 0 ? velocity : velocity * 0.55;
      if (value > (strengths[step] ?? 0)) strengths[step] = value;
    }
  }
  return strengths;
}

/** Stereo pan and octave/register separation attenuate pairwise masking. */
function pairAttenuation(
  panA: number,
  meanPitchA: number,
  panB: number,
  meanPitchB: number,
): number {
  const panSep = Math.min(1, Math.abs(panA - panB));
  const panFactor = 1 - 0.5 * panSep;
  const semitones = Math.abs(meanPitchA - meanPitchB);
  const registerFactor = 1 / (1 + (semitones / 10) ** 2);
  return panFactor * registerFactor;
}

/** Compute 6-band spectral clash within one section across its active pitched channels. */
function sectionSpectralClash(
  pitched: readonly TrackChannel[],
  section: UniversalSection,
  startTick: number,
  barTicks: number,
  stepCount: number,
): number {
  if (section.bars <= 0) return 0;
  const endTick = startTick + section.bars * barTicks;
  const sectionSteps = Math.max(1, section.bars * stepCount);
  const cast = section.activeTrackIds.length > 0 ? new Set(section.activeTrackIds) : null;

  const active: Array<{ channel: TrackChannel; meanPitch: number; strengths: number[] }> = [];
  for (const channel of pitched) {
    if (cast && !cast.has(channel.id)) continue;
    const notes = notesInWindow(channel, startTick, endTick);
    if (notes.length === 0) continue;
    active.push({
      channel,
      meanPitch: meanMidiPitch(notes),
      strengths: sectionStepStrengths(notes, startTick, sectionSteps),
    });
  }

  if (active.length < 2) return 0;

  let total = 0;
  for (const item of active) {
    let maxPair = 0;
    let pairSum = 0;
    for (const other of active) {
      if (other.channel.id === item.channel.id) continue;
      const atten = pairAttenuation(
        item.channel.pan,
        item.meanPitch,
        other.channel.pan,
        other.meanPitch,
      );
      const clash = spectralClash(item.channel.role, item.strengths, [
        { role: other.channel.role, strengths: other.strengths.map((s) => s * atten) },
      ]);
      if (clash > maxPair) maxPair = clash;
      pairSum += clash;
    }
    const avgPair = pairSum / (active.length - 1);
    total += maxPair * 0.25 + avgPair * 0.75;
  }

  return total / active.length;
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
  let barCursor = 0;
  let weightedClash = 0;
  let clashBars = 0;
  for (const section of project.sections) {
    const startTick = barCursor * barTicks;
    barCursor += section.bars;
    if (section.bars <= 0) continue;
    weightedClash += sectionSpectralClash(pitched, section, startTick, barTicks, stepCount) * section.bars;
    clashBars += section.bars;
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
    clash: clashBars > 0 ? round(weightedClash / clashBars, 3) : 0,
    energy,
    repeatSimilarity: projectRepeatSimilarity(project, barTicks),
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
    | 'thin_part'
    | 'vary_sections';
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

  if (audit.repeatSimilarity > LIVE_AUDIT_GATES.maxRepeatSimilarity) {
    recommendations.push({
      action: 'vary_sections',
      reason: `Adjacent 4-bar windows repeat at ${Math.round(audit.repeatSimilarity * 100)}%; add answer/variation transforms.`,
    });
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
        if (
          channel.role === 'bass' ||
          channel.role === 'drums' ||
          channel.role === 'percussion' ||
          channel.category === 'drums'
        ) {
          continue;
        }
        const range = getInstrument(channel.instrumentId)?.noteRange;
        if (range) {
          let maxNote = -Infinity;
          for (const note of channel.notes) {
            for (const pitch of note.pitch) {
              if (pitch > maxNote) maxNote = pitch;
            }
          }
          if (maxNote === -Infinity || range[1] - maxNote < 12) continue;
        }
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
  maxRepeatSimilarity: 0.95,
} as const;
