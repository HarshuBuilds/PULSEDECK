/**
 * PulseDeck v3.7 — bounded, deterministic song auto-repair.
 *
 * An agent should not have to guess how to make a failing song pass an audit.
 * `autoRepairProject` runs the standard refinement pass, then a small set of
 * deterministic repairs — fill silent post-intro bars, fold out-of-range notes,
 * widen section energy contrast — and reports exactly what it changed. Nothing
 * here is random: the same project and seed always produce the same repair.
 */

import { getInstrument } from '../audio/instrumentCatalog';
import {
  TICKS_PER_STEP,
  ticksPerBar,
  type NoteEvent,
  type TrackChannel,
  type UniversalProject,
  type UniversalSection,
} from '../types/universal';
import { analyzeProject, type ProjectAudit } from './analysis/analyze';
import { refineComposedProject } from './patternSearch';

export interface RepairResult {
  project: UniversalProject;
  /** Human-readable, ordered list of every repair applied. */
  repairs: string[];
  audit: ProjectAudit;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

const sortNotes = (notes: NoteEvent[]): NoteEvent[] =>
  [...notes].sort((a, b) => a.tick - b.tick || (a.pitch[0] ?? 0) - (b.pitch[0] ?? 0));

/** Fold one pitch into the instrument range, octaves first, then hard clamp. */
function foldPitch(pitch: number, range: [number, number]): number {
  let value = Math.round(pitch);
  while (value < range[0]) value += 12;
  while (value > range[1]) value -= 12;
  return clamp(value, range[0], range[1]);
}

/** Clamp and octave-fold every chord tone into its instrument's range. */
function clampRanges(project: UniversalProject, repairs: string[]): UniversalProject {
  let changed = 0;
  const tracks = project.tracks.map((channel) => {
    const range = getInstrument(channel.instrumentId)?.noteRange;
    if (!range || channel.notes.length === 0) return channel;
    const notes = channel.notes.map((note) => {
      const pairs = note.pitch.map((pitch, index) => {
        const next = foldPitch(pitch, range);
        if (next !== pitch) changed += 1;
        return { pitch: next, velocity: note.velocity[index] ?? note.velocity[0] ?? 0.8 };
      });
      const byPitch = new Map<number, number>();
      for (const pair of pairs) if (!byPitch.has(pair.pitch)) byPitch.set(pair.pitch, pair.velocity);
      const ordered = [...byPitch.entries()].sort((a, b) => a[0] - b[0]);
      return {
        ...note,
        pitch: ordered.map(([pitch]) => pitch),
        velocity: ordered.map(([, velocity]) => velocity),
      };
    });
    return { ...channel, notes };
  });
  if (changed > 0) repairs.push(`clamped ${changed} out-of-range note(s) into their instrument ranges`);
  return { ...project, tracks };
}

/** Copy up to 8 quietest/lowest notes from `sourceBar` of `channel` into `targetBar`. */
function copyBarNotes(
  channel: TrackChannel,
  sourceBar: number,
  targetBar: number,
  barTicks: number,
  range: [number, number] | undefined,
): NoteEvent[] {
  const sourceNotes = channel.notes
    .filter((note) => Math.floor(note.tick / barTicks) === sourceBar)
    .sort((a, b) => (a.pitch[0] ?? 0) - (b.pitch[0] ?? 0))
    .slice(0, 8);
  if (sourceNotes.length === 0) return [];
  const shift = (targetBar - sourceBar) * barTicks;
  return sourceNotes.map((note) => ({
    ...note,
    id: `${note.id}-fill-${targetBar}`,
    tick: note.tick + shift,
    pitch: range ? note.pitch.map((pitch) => foldPitch(pitch, range)) : [...note.pitch],
    velocity: note.velocity.map((velocity) => Number(clamp(velocity * 0.85, 0.05, 1).toFixed(2))),
  }));
}

/**
 * Fill a silent post-intro bar by copying the nearest earlier sounding bar of
 * the same channel, respecting each section's `activeTrackIds` cast so
 * intentionally resting instruments are never injected back into a section.
 * Only if an entire post-intro bar has zero sounding notes across the whole
 * mix after cast-aware filling does a minimal fallback fill that bar.
 */
function fillSilentBars(project: UniversalProject, repairs: string[]): UniversalProject {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const songBars = project.sections.reduce((sum, section) => sum + section.bars, 0);
  const introBars = project.sections[0]?.bars ?? 0;
  if (songBars <= introBars) return project;

  const sectionByBar: UniversalSection[] = [];
  for (const section of project.sections) {
    for (let i = 0; i < section.bars; i += 1) {
      sectionByBar.push(section);
    }
  }

  const mixSoundingBars = new Set<number>();
  const channelData = project.tracks.map((channel) => {
    const sounding = new Set(
      channel.notes.map((note) => Math.floor(note.tick / barTicks)),
    );
    if (!channel.legacyTrackId && channel.notes.length > 0) {
      for (const bar of sounding) {
        const sec = sectionByBar[bar];
        if (!sec || sec.activeTrackIds.length === 0 || sec.activeTrackIds.includes(channel.id)) {
          mixSoundingBars.add(bar);
        }
      }
    }
    return {
      channel,
      range: getInstrument(channel.instrumentId)?.noteRange,
      sounding,
      additions: [] as NoteEvent[],
    };
  });

  let filled = 0;

  // Pass 1: fill silent post-intro bars for channels that belong in the section cast.
  for (const entry of channelData) {
    const { channel, range, sounding, additions } = entry;
    if (channel.legacyTrackId || channel.notes.length === 0) continue;

    for (let bar = introBars; bar < songBars; bar += 1) {
      if (sounding.has(bar)) continue;
      const sec = sectionByBar[bar];
      if (sec && sec.activeTrackIds.length > 0 && !sec.activeTrackIds.includes(channel.id)) {
        continue;
      }
      let source = bar - 1;
      while (source >= 0 && !sounding.has(source)) source -= 1;
      if (source < 0) continue;
      const copied = copyBarNotes(channel, source, bar, barTicks, range);
      if (copied.length === 0) continue;
      additions.push(...copied);
      mixSoundingBars.add(bar);
      filled += 1;
    }
  }

  // Pass 2: if any post-intro bar still has zero sounding notes across the entire mix,
  // fill one active-cast channel (looking forward if needed) or fallback to an earlier channel.
  for (let bar = introBars; bar < songBars; bar += 1) {
    if (mixSoundingBars.has(bar)) continue;
    const sec = sectionByBar[bar];
    const hasCast = (sec?.activeTrackIds.length ?? 0) > 0;
    let recovered = false;

    for (const entry of channelData) {
      const { channel, range, sounding, additions } = entry;
      if (channel.legacyTrackId || channel.notes.length === 0) continue;
      if (hasCast && !sec!.activeTrackIds.includes(channel.id)) continue;
      let source = bar + 1;
      while (source < songBars && !sounding.has(source)) source += 1;
      if (source >= songBars) continue;
      const copied = copyBarNotes(channel, source, bar, barTicks, range);
      if (copied.length === 0) continue;
      additions.push(...copied);
      mixSoundingBars.add(bar);
      filled += 1;
      recovered = true;
      break;
    }

    if (recovered) continue;

    for (const entry of channelData) {
      const { channel, range, sounding, additions } = entry;
      if (channel.legacyTrackId || channel.notes.length === 0) continue;
      let source = bar - 1;
      while (source >= 0 && !sounding.has(source)) source -= 1;
      if (source < 0) {
        source = bar + 1;
        while (source < songBars && !sounding.has(source)) source += 1;
        if (source >= songBars) continue;
      }
      const copied = copyBarNotes(channel, source, bar, barTicks, range);
      if (copied.length === 0) continue;
      additions.push(...copied);
      mixSoundingBars.add(bar);
      filled += 1;
      break;
    }
  }

  const tracks = channelData.map(({ channel, additions }) =>
    additions.length === 0
      ? channel
      : { ...channel, notes: sortNotes([...channel.notes, ...additions]) },
  );

  if (filled > 0) repairs.push(`filled ${filled} silent post-intro bar(s) from neighbouring bars`);
  return { ...project, tracks };
}

/** Widen section energy when the form is too flat to carry a listener. */
function widenEnergy(project: UniversalProject, audit: ProjectAudit, repairs: string[]): UniversalProject {
  if (audit.energyDelta >= 0.2) return project;
  const last = project.sections.length - 1;
  const sections = project.sections.map((section, index) => {
    const energy = index === 0 ? 0.35 : index === last ? 0.85 : 0.6;
    return { ...section, energy };
  });
  if (sections.length < 2) return project;
  // Keep the filter and drive targets consistent with the new energy.
  const shaped = sections.map((section) => ({
    ...section,
    filterTargetHz: Math.round(2800 + (section.energy ?? 0.6) * 13500),
    driveTarget: Number((0.18 + (section.energy ?? 0.6) * 0.55).toFixed(2)),
  }));
  repairs.push(`widened section energy contrast from ${audit.energyDelta} to 0.50`);
  return { ...project, sections: shaped };
}

/** Balance a muddled mix without deleting notes: pan spread and a gentle HPF. */
function orchestrateClash(project: UniversalProject, audit: ProjectAudit, repairs: string[]): UniversalProject {
  if (audit.clash <= 0.5) return project;
  let panned = 0;
  let filtered = 0;
  let index = 0;
  const tracks: TrackChannel[] = project.tracks.map((channel) => {
    if (channel.legacyTrackId || channel.notes.length === 0) return channel;
    if (channel.role === 'bass' || channel.role === 'drums') return channel;
    index += 1;
    const pan = channel.pan === 0 ? (index % 2 === 1 ? -0.3 : 0.3) : channel.pan;
    if (pan !== channel.pan) panned += 1;
    const strip = channel.strip;
    const hpfHz = Math.max(strip?.hpfHz ?? 0, 160);
    const nextStrip =
      strip && strip.hpfHz >= hpfHz
        ? strip
        : {
            lowDb: strip?.lowDb ?? 0,
            midDb: strip?.midDb ?? 0,
            highDb: strip?.highDb ?? 0,
            hpfHz,
            lpfHz: strip?.lpfHz ?? 0,
            delaySend: strip?.delaySend ?? 0,
            drive: strip?.drive ?? 0,
          };
    if (!strip || strip.hpfHz < hpfHz) filtered += 1;
    return { ...channel, pan, strip: nextStrip };
  });
  if (panned > 0) repairs.push(`spread ${panned} part(s) across the stereo field`);
  if (filtered > 0) repairs.push(`high-passed ${filtered} non-bass part(s) at 160 Hz`);
  return { ...project, tracks };
}

/**
 * Run the standard refinement pass and every safe deterministic repair.
 * `refine: false` skips the motif/humanize pass (used by tests that only want
 * the audit fixes).
 */
export function autoRepairProject(
  project: UniversalProject,
  styleId = 'house_club',
  seed = 1,
  options: { refine?: boolean } = {},
): RepairResult {
  const repairs: string[] = [];
  let next = options.refine === false ? project : refineComposedProject(project, styleId, seed);
  if (options.refine !== false) repairs.push('ran the phrase, energy, humanize and masking refinement pass');

  next = fillSilentBars(next, repairs);
  next = clampRanges(next, repairs);
  let audit = analyzeProject(next);
  next = widenEnergy(next, audit, repairs);
  next = orchestrateClash(next, audit, repairs);
  audit = analyzeProject(next);

  return { project: next, repairs, audit };
}

/** Bar length in ticks — re-exported so tools and tests agree on the grid. */
export const repairBarTicks = ticksPerBar;
/** The smallest edit an agent can make on the tick grid. */
export const REPAIR_STEP_TICKS = TICKS_PER_STEP;
