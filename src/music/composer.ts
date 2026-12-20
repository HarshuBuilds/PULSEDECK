import { sectionTransformPlan } from './arrangement';
import { applySectionVariation } from '../agent/arrangementAction';
/**
 * PulseDeck — structured song composer (v2.1).
 *
 * An agent should not have to invent 300 note events to ask for "a smoky jazz
 * quartet". It sends a `SongBrief`; this module turns that intent into a valid
 * schema-2 song using curated ensembles, real theory and scale-locked
 * generation. Every choice is deterministic from the seed and every clamp is
 * reported in `warnings`, so a tool result never hides a substitution.
 *
 * What it is: a template + generative arranger over PulseDeck's own catalogue.
 * What it is not: a model that composes from scratch.
 */

import { getInstrument } from '../audio/instrumentCatalog';
import { SCALES, keyTonic } from './scales';
import type { ScaleMode, ScaleRoot } from '../types/studio';
import { seedFrom, createRng, type Rng } from './random';
import { degreeToMidiTheory, snapToScale, theoryForLegacyScale } from './theory';
import { voiceLeadChord } from './voiceLeading';
import { ENSEMBLE_IDS, GENRE_ENSEMBLES, applyEnsemble, type EnsembleId } from './genreEnsembles';
import { buildArrangementAutomation, recipeForStyle, refineComposedProject } from './patternSearch';
import { colourChord } from './harmony/progressions';
import { turnaround } from './rhythm/grooves';
import { createMotif, developMotif, motifPlan, phraseMotif } from './melody/phrase';
import { PERSONA_IDS, SCALE_TONIC, migrateProject, projectToLegacy } from '../state/migrations';
import { addTrackChannel } from '../state/universalProject';
import { STARTER_PRESETS } from './presets';
import {
  TICKS_PER_STEP,
  TICKS_PER_QUARTER,
  drumVoiceForPitch,
  dynamicChannels,
  ticksPerBar,
  type NoteEvent,
  type TimeSignature,
  type UniversalProject,
  type UniversalSection,
} from '../types/universal';
import {
  TRACK_IDS,
  type PersonaId,
  type ScaleName,
  type SongProject,
  type StepEvent,
} from '../types/studio';

export const MOODS = ['dark', 'warm', 'bright', 'energetic', 'calm'] as const;
export type Mood = (typeof MOODS)[number];

/** Style aliases an agent may say out loud instead of the internal ensemble id. */
export const STYLE_ALIASES: Record<string, EnsembleId> = {
  jazz: 'jazz_quartet',
  jazz_quartet: 'jazz_quartet',
  jazzclub: 'jazz_quartet',
  orchestral: 'romantic_orchestra',
  classical: 'romantic_orchestra',
  romantic_orchestra: 'romantic_orchestra',
  cinematic: 'romantic_orchestra',
  opera: 'opera_house',
  opera_house: 'opera_house',
  ballad: 'acoustic_ballad',
  acoustic: 'acoustic_ballad',
  acoustic_ballad: 'acoustic_ballad',
  lofi: 'lofi_den',
  lofi_den: 'lofi_den',
  phonk: 'phonk_rig',
  phonk_rig: 'phonk_rig',
  trap: 'trap_night',
  trap_night: 'trap_night',
  rock: 'rock_band',
  rock_band: 'rock_band',
  metal: 'metal_stack',
  metal_stack: 'metal_stack',
  pop: 'pop_stage',
  pop_stage: 'pop_stage',
  house: 'house_club',
  house_club: 'house_club',
  blues: 'blues_hall',
  blues_hall: 'blues_hall',
  world: 'world_ensemble',
  world_ensemble: 'world_ensemble',
  indian: 'world_ensemble',
};

/**
 * Map each ensemble style onto one of the 6 shipped UI skins (`PersonaId`).
 * `rock_band` and `metal_stack` use the dark/red-accent `'phonk'` skin because
 * `PersonaId` is strictly a 6-skin UI/deck theme; the true genre style is
 * preserved separately in `project.metadata.style`.
 */
export const STYLE_PERSONA: Record<EnsembleId, PersonaId> = {
  jazz_quartet: 'jazz',
  romantic_orchestra: 'orchestral',
  opera_house: 'orchestral',
  acoustic_ballad: 'lofi',
  phonk_rig: 'phonk',
  rock_band: 'phonk',
  world_ensemble: 'world',
  lofi_den: 'lofi',
  trap_night: 'phonk',
  metal_stack: 'phonk',
  pop_stage: 'synthwave',
  house_club: 'synthwave',
  blues_hall: 'jazz',
};

export interface SongBrief {
  title?: string;
  /** Ensemble id or a plain-language alias ("jazz", "lofi", "classical"). */
  style?: string;
  mood?: string;
  bpm?: number;
  timeSignature?: TimeSignature;
  /** Scale id or key alias ("F", "F minor", "dorian"). */
  scale?: string;
  key?: string;
  bars?: number;
  /** Section plan, e.g. ["intro", "theme", "solo", "outro"]. */
  structure?: string[] | Array<{ name: string; bars?: number }>;
  /** Extra catalog instruments to add (beyond the ensemble's own parts). */
  instruments?: string[];
  /** Add a generated lead line on this instrument. */
  lead?: { instrumentId?: string; density?: number } | false;
  seed?: number;
  persona?: PersonaId;
  /** Run rule-scored pattern refinement + v2.6 phrase/energy/humanize pass. */
  evolve?: boolean;
  /** Enable automatic transition FX (risers, crashes, impacts) & bar fills. */
  transitions?: boolean;
  /** v3.18 — vary repeated sections (answer/invert/octave/thin) instead of tiling. */
  arrangementVariation?: boolean;
}

export interface ComposerWarning {
  field: string;
  message: string;
}

export interface ComposeResult {
  project: UniversalProject;
  legacy: SongProject;
  style: EnsembleId;
  seed: number;
  warnings: ComposerWarning[];
  summary: {
    title: string;
    style: string;
    persona: PersonaId;
    bpm: number;
    timeSignature: TimeSignature;
    scale: ScaleName;
    key: string;
    bars: number;
    durationSec: number;
    notesPerBar: number;
    sections: SectionStats[];
    tracks: Array<{ name: string; instrumentId: string; role: string; notes: number }>;
  };
}

const SCALE_ALIASES: Record<string, ScaleName> = {
  d: 'D_phrygian',
  d_phrygian: 'D_phrygian',
  dphrygian: 'D_phrygian',
  phrygian: 'D_phrygian',
  f: 'F_minor',
  f_minor: 'F_minor',
  fminor: 'F_minor',
  minor: 'F_minor',
  a: 'A_dorian',
  a_dorian: 'A_dorian',
  adorian: 'A_dorian',
  dorian: 'A_dorian',
  c: 'C_minor_pentatonic',
  c_minor_pentatonic: 'C_minor_pentatonic',
  cminorpentatonic: 'C_minor_pentatonic',
  pentatonic: 'C_minor_pentatonic',
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/** An empty four-lane deck: every lane silent, all four in the timeline. */
export function createSilentProject(): SongProject {
  const source = STARTER_PRESETS[0]!.project;
  const tracks = {} as SongProject['tracks'];
  for (const trackId of TRACK_IDS) {
    tracks[trackId] = source.tracks[trackId].map((event): StepEvent => ({
      step: event.step,
      active: false,
      velocity: 0,
    }));
  }
  return {
    ...source,
    title: 'UNTITLED',
    tracks,
    sections: source.sections.map((section) => ({
      ...section,
      activeTracks: [...TRACK_IDS],
    })),
  };
}

function resolveStyle(raw: string | undefined, warnings: ComposerWarning[]): EnsembleId {
  if (!raw) return 'jazz_quartet';
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const direct = (ENSEMBLE_IDS as string[]).includes(key) ? (key as EnsembleId) : undefined;
  if (direct) return direct;
  const alias = STYLE_ALIASES[key];
  if (alias) return alias;
  warnings.push({
    field: 'style',
    message: `Unknown style "${raw}" — composing a jazz quartet instead. Known: ${ENSEMBLE_IDS.join(', ')}.`,
  });
  return 'jazz_quartet';
}

const ROOT_ALIASES: Record<string, ScaleRoot> = {
  c: 'C',
  'c#': 'C#',
  db: 'C#',
  d: 'D',
  'd#': 'D#',
  eb: 'D#',
  e: 'E',
  f: 'F',
  'f#': 'F#',
  gb: 'F#',
  g: 'G',
  'g#': 'G#',
  ab: 'G#',
  a: 'A',
  'a#': 'A#',
  bb: 'A#',
  b: 'B',
};

const MODE_ALIASES: Record<string, ScaleMode> = {
  major: 'major',
  maj: 'major',
  ionian: 'major',
  minor: 'minor',
  min: 'minor',
  aeolian: 'minor',
  natural_minor: 'minor',
  dorian: 'dorian',
  phrygian: 'phrygian',
  mixolydian: 'mixolydian',
  harmonic_minor: 'harmonic_minor',
  harmonicminor: 'harmonic_minor',
  pentatonic: 'minor_pentatonic',
  minor_pentatonic: 'minor_pentatonic',
  bhairav: 'bhairav',
};

/** Where a bare mode word points when the caller names no root. */
const MODE_ANCHORS: Record<ScaleMode, ScaleRoot> = {
  major: 'C',
  minor: 'F',
  dorian: 'A',
  phrygian: 'D',
  mixolydian: 'G',
  harmonic_minor: 'A',
  minor_pentatonic: 'C',
  bhairav: 'D',
};

/** Resolve a key/scale the way a human or an agent would say it. */
export function resolveScaleName(raw: string): ScaleName | undefined {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9#_]+/g, '')
    .replace(/^_+|_+$/g, '');
  if (!key) return undefined;

  // An exact id ("a_minor", "f#_dorian") wins over the legacy aliases.
  if ((SCALES as Record<string, unknown>)[key]) return key as ScaleName;

  const legacy = SCALE_ALIASES[key];
  if (legacy) return legacy;

  const tokens = key.split('_').filter(Boolean);
  const compact = tokens.join('');
  const rootToken = tokens.find((token) => ROOT_ALIASES[token]);
  const modeToken = tokens.find((token) => MODE_ALIASES[token]);
  // "harmonic minor" and "minor pentatonic" are two words for one mode.
  const compoundMode: ScaleMode | undefined = compact.includes('harmonicminor')
    ? 'harmonic_minor'
    : compact.includes('pentatonic')
      ? 'minor_pentatonic'
      : undefined;
  const mode: ScaleMode | undefined =
    compoundMode ?? (modeToken ? MODE_ALIASES[modeToken] : undefined);

  if (rootToken) {
    const root = ROOT_ALIASES[rootToken]!;
    const chosen = mode ?? (root === 'C' ? 'minor_pentatonic' : 'minor');
    const id = `${root}_${chosen}` as ScaleName;
    return (SCALES as Record<string, unknown>)[id] ? id : undefined;
  }

  if (mode) {
    const id = `${MODE_ANCHORS[mode]}_${mode}` as ScaleName;
    return (SCALES as Record<string, unknown>)[id] ? id : undefined;
  }

  return undefined;
}

function resolveScale(
  brief: SongBrief,
  fallback: ScaleName,
  warnings: ComposerWarning[],
): ScaleName {
  const raw = (brief.scale ?? brief.key ?? '').toString();
  if (!raw.trim()) return fallback;
  const match = resolveScaleName(raw);
  if (match) return match;
  warnings.push({
    field: 'scale',
    message: `Unknown key/scale "${raw}" — keeping ${fallback}. Use any of the 96 root_mode keys or an alias like "A minor".`,
  });
  return fallback;
}

/** Spread `total` bars across the ensemble's section shapes, each at least 1. */
function rescaleSections(
  sections: UniversalSection[],
  total: number,
  warnings: ComposerWarning[],
): UniversalSection[] {
  const wanted = clamp(Math.round(total), 1, 256);
  let kept = [...sections];
  if (wanted < kept.length) {
    warnings.push({
      field: 'bars',
      message: `${wanted} bars cannot fit ${kept.length} sections — keeping the first ${wanted}.`,
    });
    kept = kept.slice(0, wanted);
  }

  const weights = kept.map((section) => Math.max(1, section.bars));
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  let remaining = wanted;

  return kept.map((section, index) => {
    const isLast = index === kept.length - 1;
    const bars = isLast
      ? Math.max(1, remaining)
      : Math.max(1, Math.min(wanted - (kept.length - index - 1), Math.round((wanted * weights[index]!) / weightSum)));
    remaining -= bars;
    return { ...section, bars };
  });
}

function structureSections(
  structure: NonNullable<SongBrief['structure']>,
  total: number,
  template: UniversalProject,
): UniversalSection[] {
  const entries = structure.map((entry, index) =>
    typeof entry === 'string'
      ? { name: entry, bars: undefined as number | undefined, index }
      : { name: entry.name, bars: entry.bars, index },
  );
  const weights = entries.map((entry) => Math.max(1, entry.bars ?? 1));
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  let remaining = total;

  return entries.map((entry, index) => {
    const isLast = index === entries.length - 1;
    const bars = isLast
      ? Math.max(1, remaining)
      : Math.max(1, Math.round((total * weights[index]!) / weightSum));
    remaining -= bars;
    const source = template.sections[index % Math.max(1, template.sections.length)];
    return {
      id: `compose-section-${index + 1}`,
      name: entry.name.toUpperCase().slice(0, 24),
      bars,
      activeTrackIds: [...(source?.activeTrackIds ?? [])],
      filterTargetHz: index === 0 ? 6000 : 18_000,
      driveTarget: index === 0 ? 0.35 : 0.6,
    };
  });
}

/* ------------------------------------------------------------------ *
 * Lead generation
 * ------------------------------------------------------------------ */

function snapPitchToChordTones(
  pitch: number,
  chordPcs: readonly number[],
  min: number,
  max: number,
): number {
  if (chordPcs.length === 0) return clamp(pitch, min, max);
  const pcSet = new Set(chordPcs.map((p) => ((p % 12) + 12) % 12));
  if (pcSet.has(((pitch % 12) + 12) % 12)) return clamp(pitch, min, max);
  let best = clamp(pitch, min, max);
  let bestDist = Infinity;
  for (let delta = -6; delta <= 6; delta += 1) {
    const candidate = pitch + delta;
    if (candidate < min || candidate > max) continue;
    if (pcSet.has(((candidate % 12) + 12) % 12) && Math.abs(delta) < bestDist) {
      bestDist = Math.abs(delta);
      best = candidate;
    }
  }
  return best;
}

function activeChordPitchClassesByBar(project: UniversalProject): Map<number, number[]> {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const harmonicRoles = new Set(['pads', 'keys', 'strings', 'choir', 'guitars']);
  const byBar = new Map<number, number[]>();
  for (const channel of project.tracks) {
    if (channel.legacyTrackId || !harmonicRoles.has(channel.role)) continue;
    for (const note of channel.notes) {
      if (note.pitch.length < 2) continue;
      const bar = Math.floor(note.tick / barTicks);
      if (!byBar.has(bar)) {
        byBar.set(
          bar,
          note.pitch.map((p) => ((p % 12) + 12) % 12),
        );
      }
    }
  }
  return byBar;
}

/**
 * One generated lead line for the whole song — not a loop.
 *
 * Each section gets its own motif, centres cleanly inside the instrument's
 * playable range, aligns strong beats with active chord tones + 16th-note
 * anticipations, and carries expressive vibrato/articulation.
 */
function generatedLead(
  project: UniversalProject,
  instrumentId: string,
  density: number,
  rng: Rng,
  /** First section that actually carries the lead (0 = from the top). */
  fromSection = 0,
): NoteEvent[] {
  const instrument = getInstrument(instrumentId);
  const [min, max] = instrument?.noteRange ?? [48, 84];
  const theory = theoryForLegacyScale(project.musical.scale);
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const stepsPerBarHere = Math.round(barTicks / TICKS_PER_STEP);
  const beatStep = Math.max(2, Math.round(stepsPerBarHere / 4));
  const lastSection = project.sections.length - 1;
  const notes: NoteEvent[] = [];
  const perSection: number[] = project.sections.map(() => 0);
  const chordPcsByBar = activeChordPitchClassesByBar(project);
  const fallbackTonicChord = [
    degreeToMidiTheory(theory.rootMidi, theory.scale, 0) % 12,
    degreeToMidiTheory(theory.rootMidi, theory.scale, 2) % 12,
    degreeToMidiTheory(theory.rootMidi, theory.scale, 4) % 12,
  ];

  // Center register on the instrument's sweet spot instead of hardcoded +12/+24.
  const centre = (min + max) / 2 - 4;
  const rootPc = ((theory.rootMidi % 12) + 12) % 12;
  let leadRoot = Math.round((centre - rootPc) / 12) * 12 + rootPc;
  while (leadRoot < min + 4 && leadRoot + 12 <= max - 7) leadRoot += 12;
  while (leadRoot > max - 7 && leadRoot - 12 >= min + 4) leadRoot -= 12;
  leadRoot = clamp(leadRoot, min, max);

  // v3.8 — one seed motif, developed across the form, instead of unrelated bars.
  const motif = createMotif(Math.floor(rng() * 1_000_000));
  const development = motifPlan(project.sections.length, Math.floor(rng() * 1_000_000));

  let barCursor = 0;
  project.sections.forEach((section, sectionIndex) => {
    if (sectionIndex < fromSection) {
      barCursor += section.bars;
      return;
    }

    const isFirst = sectionIndex === 0;
    const isLast = sectionIndex === lastSection;
    const weight = isFirst ? 0.55 : isLast ? 0.85 : 1;
    // Development: repeat the seed, sequence, invert, vary rhythm or lift it.
    const sectionMotif = developMotif(
      motif,
      isLast ? 'octave_lift' : development[sectionIndex] ?? 'repeat',
    );

    for (let bar = 0; bar < section.bars; bar += 1) {
      const absoluteBar = barCursor + bar;
      const barStart = absoluteBar * barTicks;

      // One bar of air at the top of a middle section, sometimes.
      if (!isFirst && !isLast && bar === 0 && rng() < 0.18) continue;

      const cell = phraseMotif(sectionMotif, bar);
      const barChordPcs = chordPcsByBar.get(absoluteBar) ?? fallbackTonicChord;
      const barOccupied = new Set<number>();

      for (let slot = 0; slot < stepsPerBarHere; slot += beatStep) {
        const strong = slot % (beatStep * 2) === 0;
        const chance = density * weight * (strong ? 1 : 0.5);
        if (rng() > chance) continue;

        const motifIndex = (slot / beatStep) % cell.degrees.length;
        const degree = cell.degrees[motifIndex] ?? 0;
        const gate = cell.rhythms[motifIndex] ?? 1;
        const midi = degreeToMidiTheory(leadRoot, theory.scale, degree);
        let snapped = snapToScale(leadRoot, theory.scale, midi);
        if (strong) {
          snapped = snapPitchToChordTones(snapped, barChordPcs, min, max);
        }

        // Occasional 16th-note anticipation before a strong mid-bar beat (strictly inside the bar).
        const anticipate =
          strong && slot > 0 && rng() < 0.25 && !barOccupied.has(slot - 1);
        const targetStep = anticipate ? slot - 1 : slot;
        barOccupied.add(targetStep);

        const vel = Number(
          clamp(
            (isFirst ? 0.5 : isLast ? 0.66 : 0.6) + Math.round(rng() * 16) / 100,
            0.05,
            1,
          ).toFixed(2),
        );
        const durationTicks =
          TICKS_PER_STEP * Math.max(1, Math.min(4, gate + (rng() < 0.22 ? 1 : 0)));
        const expression: NoteEvent['expression'] = {};
        if (durationTicks >= TICKS_PER_QUARTER) expression.vibratoDepth = 0.28;
        if (strong && vel >= 0.62) expression.articulation = 'accent';
        else if (durationTicks <= TICKS_PER_STEP && rng() < 0.35) {
          expression.articulation = 'staccato';
        }

        notes.push({
          id: `lead-${instrumentId}-${sectionIndex}-${bar}-${slot}`,
          tick: barStart + targetStep * TICKS_PER_STEP,
          pitch: [clamp(snapped, min, max)],
          velocity: [vel],
          durationTicks,
          ...(Object.keys(expression).length > 0 ? { expression } : {}),
        });
        perSection[sectionIndex] = (perSection[sectionIndex] ?? 0) + 1;
      }
    }

    barCursor += section.bars;
  });

  // A lead must be present in every section it is arranged into, even when
  // random rests consumed one; land on the root at the section downbeat.
  barCursor = 0;
  project.sections.forEach((section, sectionIndex) => {
    if (sectionIndex >= fromSection && sectionIndex > 0 && (perSection[sectionIndex] ?? 0) === 0) {
      const root = clamp(leadRoot, min, max);
      notes.push({
        id: `lead-${instrumentId}-${sectionIndex}-anchor`,
        tick: barCursor * barTicks,
        pitch: [root],
        velocity: [0.58],
        durationTicks: TICKS_PER_QUARTER,
        expression: { articulation: 'accent', vibratoDepth: 0.25 },
      });
    }
    barCursor += section.bars;
  });

  return notes.sort((a, b) => a.tick - b.tick);
}

/* ------------------------------------------------------------------ *
 * Through-composition (v2.2)
 * ------------------------------------------------------------------ */

export interface SectionStats {
  name: string;
  bars: number;
  startBar: number;
  notes: number;
  notesPerBar: number;
  /** Channel names arranged into this section. */
  parts: string[];
}

/** Note and part counts per section — the evidence that form is real. */
export function sectionStats(project: UniversalProject): SectionStats[] {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  let startBar = 0;

  return project.sections.map((section) => {
    const startTick = startBar * barTicks;
    const endTick = startTick + section.bars * barTicks;
    const active = new Set(section.activeTrackIds);
    const parts = project.tracks.filter((channel) => active.has(channel.id)).map((channel) => channel.name);
    let notes = 0;

    for (const channel of project.tracks) {
      if (!active.has(channel.id)) continue;
      for (const note of channel.notes) {
        if (note.tick >= startTick && note.tick < endTick) notes += 1;
      }
    }

    const stats: SectionStats = {
      name: section.name,
      bars: section.bars,
      startBar,
      notes,
      notesPerBar: Number((notes / Math.max(1, section.bars)).toFixed(2)),
      parts,
    };
    startBar += section.bars;
    return stats;
  });
}

/** Musical length of a project in ticks (all sections, current meter). */
export function projectSongTicks(project: UniversalProject): number {
  const bars = project.sections.reduce((sum, section) => sum + section.bars, 0);
  return bars * ticksPerBar(project.musical.timeSignature);
}

/**
 * Keep through-composed songs coherent after a section or meter edit.
 *
 * Composed channels carry `loopTicks = song length`. If an edit makes the song
 * longer, leaving the old loop length would replay the old song inside the new
 * bars. Extending the loop is the honest half of the fix; the warning says the
 * added bars still need music, because a patch operation cannot invent it.
 */
export function syncSongLoops(
  project: UniversalProject,
  previousSongTicks: number,
  warnings: Array<{ field: string; message: string }> = [],
): UniversalProject {
  const nextSongTicks = projectSongTicks(project);
  if (nextSongTicks === previousSongTicks) return project;

  if (nextSongTicks > previousSongTicks) {
    warnings.push({
      field: 'sections',
      message:
        'Song length increased — existing parts stop at the old ending and the added bars are silent until the song is recomposed or notes are added.',
    });
  }

  return {
    ...project,
    tracks: project.tracks.map((channel) =>
      !channel.legacyTrackId && channel.notes.length > 0 && channel.loopTicks >= previousSongTicks
        ? { ...channel, loopTicks: nextSongTicks }
        : channel,
    ),
  };
}

/** Bars a tick belongs to, clamped to the song. */
function sectionIndexAt(project: UniversalProject, tick: number): number {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  let start = 0;
  for (let index = 0; index < project.sections.length; index += 1) {
    const bars = project.sections[index]!.bars;
    if (tick < (start + bars) * barTicks) return index;
    start += bars;
  }
  return Math.max(0, project.sections.length - 1);
}

/**
 * Turn the ensemble's short loops into one continuous performance.
 *
 * Every channel is expanded to the full song length (`loopTicks = song`), so
 * the renderer schedules each bar from its absolute tick instead of tiling the
 * first loop. Expansion is not a plain copy:
 *
 *   • notes outside a section's cast are omitted, so the arrangement breathes;
 *   • each later pass is humanised by a few ms of tick jitter and velocity
 *     drift, and a small seeded chance removes an off-beat note;
 *   • the first section sits back, the last lifts;
 *   • kit channels trade the last beat of multi-bar sections for a turnaround.
 */
function throughCompose(project: UniversalProject, rng: Rng, style: EnsembleId): UniversalProject {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const { groove } = recipeForStyle(style);
  const songBars = project.sections.reduce((sum, section) => sum + section.bars, 0);
  const songTicks = songBars * barTicks;
  const lastSection = project.sections.length - 1;
  const isTrapOrPhonk = style === 'phonk_rig' || style === 'trap_night';

  const tracks = project.tracks.map((channel) => {
    if (channel.legacyTrackId) return channel;
    if (channel.notes.length === 0) {
      return { ...channel, loopTicks: Math.max(channel.loopTicks, songTicks) };
    }

    const loopTicks = Math.max(barTicks, channel.loopTicks || barTicks);
    const passes = Math.ceil(songTicks / loopTicks);
    const expanded: NoteEvent[] = [];
    const isDrum = channel.role === 'drums' || channel.category === 'drums';
    const isStrummedChord =
      (channel.role === 'guitars' || channel.instrumentId === 'rhodes') &&
      channel.notes.some((n) => n.pitch.length > 1);

    for (let pass = 0; pass < passes; pass += 1) {
      for (const note of channel.notes) {
        const tick = note.tick + pass * loopTicks;
        if (tick < 0 || tick >= songTicks) continue;

        const sectionIndex = sectionIndexAt(project, tick);
        const section = project.sections[sectionIndex];
        if (!section?.activeTrackIds.includes(channel.id)) continue;

        // Later passes shed an occasional off-beat note; downbeats stay put.
        const onBeat = note.tick % TICKS_PER_QUARTER === 0;
        if (pass > 0 && !onBeat && rng() < 0.1) continue;

        const lift = sectionIndex === 0 ? -0.05 : sectionIndex === lastSection ? 0.05 : 0;
        const jitter = (rng() - 0.5) * 0.04;
        // Keep `note.tick` strictly on the step grid; store micro-timing in `expression.microOffset`.
        const microOffset = !isDrum
          ? Number(((rng() - 0.5) * 0.08).toFixed(3))
          : 0;
        const expression: NoteEvent['expression'] = { ...(note.expression ?? {}) };
        if (Math.abs(microOffset) >= 0.005) expression.microOffset = microOffset;
        if (isStrummedChord && note.pitch.length > 1 && expression.strumMs === undefined) {
          expression.strumMs = channel.instrumentId === 'rhodes' ? 16 : 20;
        }
        if (isTrapOrPhonk && isDrum && drumVoiceForPitch(note.pitch[0] ?? 42) === 'closedHat') {
          const stepInBar = Math.round((tick % barTicks) / TICKS_PER_STEP);
          if (stepInBar === 14 || stepInBar === 6) {
            expression.ratchet = stepInBar === 14 ? 3 : 2;
            expression.ratchetSlope = 'up';
            expression.probability = 0.85;
          } else if (stepInBar % 2 === 1) {
            expression.probability = 0.82;
          }
        }

        expanded.push({
          ...note,
          id: `${note.id}-p${pass}`,
          tick,
          velocity: note.velocity.map((value) =>
            Number(clamp(value + lift + jitter, 0.05, 1).toFixed(2)),
          ),
          ...(Object.keys(expression).length > 0 ? { expression } : {}),
        });
      }
    }

    // Section transitions: a groove-specific fill and a crash impact on
    // section entry, on kit channels only. Deterministic, and live/offline use
    // the same event list, so the WAV matches playback.
    if (channel.role === 'drums' && /kit|drum/.test(channel.instrumentId)) {
      const kitPitches = channel.notes.flatMap((note) => note.pitch);
      const snarePitch = kitPitches.find((pitch) => drumVoiceForPitch(pitch) === 'snare') ?? 38;
      const crashPitch = kitPitches.includes(49) ? 49 : snarePitch;
      const occupied = new Set(expanded.map((note) => note.tick));

      // A crash/impact lands on every section entry after the intro.
      let entryBar = 0;
      for (let sectionIndex = 0; sectionIndex < project.sections.length; sectionIndex += 1) {
        const section = project.sections[sectionIndex]!;
        if (sectionIndex > 0 && section.activeTrackIds.includes(channel.id)) {
          const tick = entryBar * barTicks;
          if (!occupied.has(tick)) {
            occupied.add(tick);
            expanded.push({
              id: `crash-${sectionIndex}-${channel.id}`,
              tick,
              pitch: [crashPitch],
              velocity: [sectionIndex === lastSection ? 0.44 : 0.68],
              durationTicks: TICKS_PER_STEP * 2,
            });
          }
        }
        entryBar += section.bars;
        if (section.bars < 2 || !section.activeTrackIds.includes(channel.id)) continue;

        const end = entryBar * barTicks;
        const fillStart = end - TICKS_PER_QUARTER;
        // Replace rather than double jittered backbeats. Keep the kick pulse.
        const kicks = new Set<number>();
        for (let i = expanded.length - 1; i >= 0; i--) {
          const note = expanded[i]!;
          const grid = Math.round(note.tick / TICKS_PER_STEP) * TICKS_PER_STEP;
          if (grid < fillStart || grid >= end) continue;
          if (drumVoiceForPitch(note.pitch[0]!) === 'kick') kicks.add(grid);
          else expanded.splice(i, 1);
        }
        turnaround(groove, sectionIndex).forEach((pitch, hit) => {
          const tick = fillStart + hit * TICKS_PER_STEP;
          if (!pitch || (pitch === 36 && kicks.has(tick))) return;
          expanded.push({
            id: `fill-${sectionIndex}-${hit}-${channel.id}`,
            tick,
            pitch: [pitch === 38 ? snarePitch : pitch],
            velocity: [(groove.swing > 0 ? 0.34 : 0.54) + hit * 0.08],
            durationTicks: TICKS_PER_STEP,
          });
        });
      }
    }

    return {
      ...channel,
      notes: expanded.sort((a, b) => a.tick - b.tick),
      loopTicks: songTicks,
    };
  });

  return { ...project, tracks };
}

/* ------------------------------------------------------------------ *
 * Compose
 * ------------------------------------------------------------------ */

export function composeSong(brief: SongBrief = {}): ComposeResult {
  const warnings: ComposerWarning[] = [];
  const style = resolveStyle(brief.style, warnings);
  const ensemble = GENRE_ENSEMBLES[style];
  const seed = brief.seed ?? seedFrom(`${brief.title ?? style}:${brief.mood ?? 'neutral'}`);
  const rng = createRng(seed);

  // 1. Start from a silent deck, then install the curated ensemble. An unknown
  //    persona must never reach metadata: `SKINS[persona]` is dereferenced by
  //    the library/projects workspaces without a fallback.
  const requestedPersona = brief.persona;
  const personaValid =
    requestedPersona === undefined || (PERSONA_IDS as readonly string[]).includes(requestedPersona);
  if (!personaValid) {
    warnings.push({
      field: 'persona',
      message: `Unknown persona "${requestedPersona}" — using ${STYLE_PERSONA[style]} instead.`,
    });
  }
  const persona = personaValid ? requestedPersona ?? STYLE_PERSONA[style] : STYLE_PERSONA[style];

  let project = migrateProject(createSilentProject(), {
    persona,
    source: 'composer',
  }).project;
  project = applyEnsemble(project, style, 'replace').project;

  // 2. Musical overrides, with explicit warnings instead of silent clamping.
  const bpm = clamp(Math.round(brief.bpm ?? ensemble.bpm), 60, 200);
  if (brief.bpm !== undefined && bpm !== Math.round(brief.bpm)) {
    warnings.push({ field: 'bpm', message: `Tempo clamped to ${bpm} BPM (60–200).` });
  }
  const timeSignature = brief.timeSignature ?? ensemble.timeSignature;
  const scale = resolveScale(brief, ensemble.scale, warnings);

  const totalBars = brief.bars ?? ensemble.sections.reduce((sum, section) => sum + section.bars, 0);
  const sections = brief.structure
    ? structureSections(brief.structure, clamp(Math.round(totalBars), 1, 256), project)
    : rescaleSections(project.sections, totalBars, warnings);

  const channelIds = dynamicChannels(project).map((channel) => channel.id);
  const styleRecipe = recipeForStyle(style);
  project = {
    ...project,
    title: (brief.title ?? ensemble.name).toUpperCase().slice(0, 48),
    musical: {
      ...project.musical,
      bpm,
      timeSignature,
      scale,
      key: keyTonic(scale),
      swing: ensemble.swing,
      grooveTemplate: styleRecipe.grooveTemplate,
      humanize: styleRecipe.humanize,
    },
    sections: sections.map((section) => {
      // Respect the ensemble's cast list: an intro may be guitar/bass/kit while
      // the chorus adds organ. This is what creates arrangement contrast.
      const cast = section.activeTrackIds.filter((id) => channelIds.includes(id));
      return {
        ...section,
        activeTrackIds: cast.length > 0 ? cast : [...channelIds],
      };
    }),
    metadata: {
      ...project.metadata,
      persona,
      style,
      updatedAt: Date.now(),
    },
  };

  // 3. Key change: transpose ensemble pitches to the new root, then snap them
  //    to the target scale. Drums keep their mapping pitches untouched.
  if (scale !== ensemble.scale) {
    project = transposeToScale(project, scale, ensemble.scale, warnings);
  }

  // 4. Mood shapes the master and the mix, never the notes.
  project = applyMood(project, brief.mood, warnings);

  // 5. Through-compose: expand the ensemble loops across the whole form, honour
  //    each section's cast, humanise repeats and add transition fills.
  project = throughCompose(project, rng, style);

  // 6. Extra catalog instruments requested by name.
  for (const raw of brief.instruments ?? []) {
    const instrument = getInstrument(raw.trim());
    if (!instrument) {
      warnings.push({ field: 'instruments', message: `Unknown instrument "${raw}" — skipped.` });
      continue;
    }
    project = addTrackChannel(project, {
      role: instrument.role,
      name: instrument.name,
      instrumentId: instrument.instrumentId,
    });
  }

  // 7. Optional generated lead line, written across the whole form.
  if (brief.lead) {
    const instrumentId = brief.lead.instrumentId ?? 'tenor_sax';
    const instrument = getInstrument(instrumentId);
    if (!instrument) {
      warnings.push({ field: 'lead', message: `Unknown lead instrument "${instrumentId}" — skipped.` });
    } else {
      const density = clamp(brief.lead.density ?? 0.55, 0.1, 1);
      const notes = generatedLead(
        project,
        instrument.instrumentId,
        density,
        rng,
        project.sections.length > 1 ? 1 : 0,
      );
      const before = new Set(project.tracks.map((channel) => channel.id));
      const songTicks = project.sections.reduce((sum, section) => sum + section.bars, 0) * ticksPerBar(timeSignature);
      project = addTrackChannel(project, {
        role: 'melody',
        name: `${instrument.name} LEAD`,
        instrumentId: instrument.instrumentId,
        notes,
        loopTicks: Math.max(ticksPerBar(timeSignature), songTicks),
      });
      const lead = project.tracks.find((channel) => !before.has(channel.id));
      if (lead) {
        project = {
          ...project,
          sections: project.sections.map((section, index) => ({
            ...section,
            // The lead enters after the first section, so the arrangement has
            // somewhere to go. A one-section song still hears it.
            activeTrackIds:
              index === 0 && project.sections.length > 1
                ? section.activeTrackIds.filter((id) => id !== lead.id)
                : [...new Set([...section.activeTrackIds, lead.id])],
          })),
        };
      }
    }
  }

  // 8. Rule-scored refinement & the v2.6 progression/groove/phrase/energy/
  //    humanize pass. v3.1 runs it by default: the harmony, groove, phrase and
  //    energy libraries are part of composition, not an opt-in extra. Pass
  //    `evolve: false` for the raw template.
  if (brief.evolve !== false) {
    project = refineComposedProject(project, style, seed);
    project = developBass(project, style);
  }

  // 8b. v3.10 — clause: consecutive chords in a harmonic channel are re-voiced
  //     with the nearest inversion, so progressions glide instead of jumping
  //     from root position to root position.
  project = voiceLeadHarmony(project, brief.evolve === false ? undefined : style);

  // 9. Final validation: every note must sit inside its instrument's range.
  project = clampToInstrumentRanges(project, warnings);

  // 9b. v3.18 — optional arrangement variation: transform repeated sections
  //     with a deterministic plan picked from section energy.
  if (brief.arrangementVariation === true && project.sections.length > 1) {
    const plan = sectionTransformPlan(
      project.sections.map((section) => section.energy ?? 0.7),
    );
    plan.forEach((variation, index) => {
      if (index === 0 || variation === 'repeat') return;
      project = applySectionVariation(project, { sectionIndex: index, variation }).project;
    });
  }

  // 10. A deterministic identity, so two identical compose calls produce the
  //    same document rather than two different timestamped ids.
  const transitionsEnabled = brief.transitions ?? true;
  project = {
    ...project,
    id: `song-${seed.toString(36)}-${style}`,
    performance: 'v2',
    master: {
      ...project.master,
      ...(transitionsEnabled ? { transitions: true } : { transitions: false }),
    },
    automation: buildArrangementAutomation(project.sections),
    metadata: { ...project.metadata, updatedAt: project.metadata.createdAt },
  };

  const legacy = projectToLegacy(project);
  const bars = project.sections.reduce((sum, section) => sum + section.bars, 0);
  const secondsPerBar = (ticksPerBar(timeSignature) / TICKS_PER_QUARTER) * (60 / bpm);
  const stats = sectionStats(project);
  const totalNotes = stats.reduce((sum, section) => sum + section.notes, 0);

  return {
    project,
    legacy,
    style,
    seed,
    warnings,
    summary: {
      title: project.title,
      style: ensemble.name,
      persona: project.metadata.persona,
      bpm,
      timeSignature,
      scale,
      key: SCALES[scale].rootLabel,
      bars,
      durationSec: Number((bars * secondsPerBar).toFixed(3)),
      notesPerBar: Number((totalNotes / Math.max(1, bars)).toFixed(2)),
      sections: stats,
      tracks: project.tracks.map((channel) => ({
        name: channel.name,
        instrumentId: channel.instrumentId,
        role: channel.role,
        notes: channel.notes.length,
      })),
    },
  };
}

/* ------------------------------------------------------------------ *
 * Post-processing helpers
 * ------------------------------------------------------------------ */

function transposeToScale(
  project: UniversalProject,
  target: ScaleName,
  source: ScaleName,
  warnings: ComposerWarning[],
): UniversalProject {
  const shift = ((((SCALES[target].rootMidi - SCALES[source].rootMidi) % 12) + 12) % 12);
  const theory = theoryForLegacyScale(target);
  let changed = 0;

  const tracks = project.tracks.map((channel) => {
    if (channel.legacyTrackId || channel.category === 'drums' || channel.role === 'drums') {
      return channel;
    }
    const instrument = getInstrument(channel.instrumentId);
    const [min, max] = instrument?.noteRange ?? [24, 108];
    return {
      ...channel,
      notes: channel.notes.map((note) => {
        const pitch = note.pitch.map((value) => {
          const moved = snapToScale(theory.rootMidi, theory.scale, value + shift);
          return clamp(moved, min, max);
        });
        changed += 1;
        return { ...note, pitch };
      }),
    };
  });

  if (changed > 0) {
    warnings.push({
      field: 'scale',
      message: `Transposed ${changed} ensemble notes to ${SCALES[target].label} and snapped them to the scale.`,
    });
  }

  return { ...project, tracks };
}

function applyMood(
  project: UniversalProject,
  moodRaw: string | undefined,
  warnings: ComposerWarning[],
): UniversalProject {
  if (!moodRaw) return project;
  const mood = moodRaw.trim().toLowerCase() as Mood;
  if (!MOODS.includes(mood)) {
    warnings.push({
      field: 'mood',
      message: `Unknown mood "${moodRaw}" — leaving the mix neutral. Known: ${MOODS.join(', ')}.`,
    });
    return project;
  }

  const presets: Record<Mood, { filter: number; drive: number; sidechain: number; swing: number }> = {
    dark: { filter: 6500, drive: 0.55, sidechain: 0.5, swing: 0.12 },
    warm: { filter: 8800, drive: 0.32, sidechain: 0.4, swing: 0.24 },
    bright: { filter: 16_500, drive: 0.3, sidechain: 0.35, swing: 0.05 },
    energetic: { filter: 14_000, drive: 0.6, sidechain: 0.62, swing: 0.08 },
    calm: { filter: 7200, drive: 0.2, sidechain: 0.32, swing: 0.18 },
  };
  const preset = presets[mood];

  return {
    ...project,
    master: {
      ...project.master,
      filterHz: preset.filter,
      drive: preset.drive,
      sidechain: preset.sidechain,
    },
    musical: { ...project.musical, swing: preset.swing },
  };
}

/** Work from the performed kick ticks and written bass anchors, after humanization. */
function developBass(project: UniversalProject, style: EnsembleId): UniversalProject {
  const { groove } = recipeForStyle(style);
  const { rootMidi, scale } = theoryForLegacyScale(project.musical.scale);
  const step = TICKS_PER_STEP;
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const grid = (note: NoteEvent) => Math.round(note.tick / step) * step;
  const kicks = new Map<number, number>();
  for (const track of project.tracks) {
    if (track.role !== 'drums' || !/kit|drum/.test(track.instrumentId)) continue;
    for (const note of track.notes) {
      if (drumVoiceForPitch(note.pitch[0]!) === 'kick') kicks.set(grid(note), note.tick);
    }
  }

  const tracks = project.tracks.map(channel => {
    if (channel.legacyTrackId || channel.role !== 'bass' || !channel.notes.length) return channel;
    const isSynthBass = channel.instrumentId === 'titan_808' || channel.instrumentId === 'acid_303';
    const [low, high] = getInstrument(channel.instrumentId)?.noteRange ?? [24, 60];
    const events = new Map(channel.notes.map(note => [grid(note), { ...note }]));
    const anchors = new Map<number, NoteEvent>();
    for (const [tick, note] of events) {
      const bar = Math.floor(tick / barTicks);
      if (!anchors.has(bar)) anchors.set(bar, note);
    }
    for (const [bar, anchor] of anchors) {
      const start = bar * barTicks;
      const root = anchor.pitch[0]!;
      const accent = bar % 2 ? root + 12 : snapToScale(rootMidi - 24, scale, root + 7);
      const pitch = accent <= high ? accent : accent - 12;
      const insert = (tick: number, value: number, strength: number, glide = false) => {
        events.set(tick, {
          id: `bass-${channel.id}-${tick}`,
          tick,
          pitch: [value],
          velocity: [anchor.velocity[0]! * strength],
          durationTicks: 2 * step,
          ...(glide ? { glide: true } : {}),
        });
      };
      // Answer the first syncopated kick, or lift an existing weak beat.
      let answered = false;
      for (let tick = start; tick < start + barTicks; tick += step) {
        const kick = groove.bassLock ? kicks.get(tick) : undefined;
        if (kick === undefined) continue;
        if (!answered && tick % TICKS_PER_QUARTER !== 0) {
          insert(tick, pitch, 0.85, isSynthBass && Math.abs(pitch - root) >= 7);
          answered = true;
        }
        const note = events.get(tick);
        if (note) note.tick = kick;
      }
      if (!answered) {
        const tick = grid(anchor) + TICKS_PER_QUARTER;
        if (tick < start + barTicks - step) {
          insert(tick, pitch, 0.78, isSynthBass && Math.abs(pitch - root) >= 7);
        }
      }
      // Approach the actual next downbeat from below; never bridge a rest.
      const next = events.get(start + barTicks);
      if (next && bar % 2 === 1) {
        const target = next.pitch[0]!;
        const below = snapToScale(rootMidi - 24, scale, target - 1);
        const pickup = below < target ? below : snapToScale(rootMidi - 24, scale, target - 2);
        if (pickup >= low && pickup < target) {
          insert(start + barTicks - step, pickup, 0.65);
          if (isSynthBass) next.glide = true;
        }
      }
    }
    const notes = [...events.values()].sort((a, b) => a.tick - b.tick);
    // Work backwards so a slightly early downbeat still leaves a full pickup.
    let end = channel.loopTicks;
    for (let i = notes.length - 1; i >= 0; i--) {
      const note = notes[i]!;
      note.tick = Math.min(note.tick, end - step);
      note.durationTicks = Math.min(note.durationTicks, end - note.tick);
      if (isSynthBass && i > 0 && Math.abs(note.pitch[0]! - notes[i - 1]!.pitch[0]!) >= 7) {
        note.glide = true;
      }
      end = note.tick;
    }
    return { ...channel, notes };
  });
  return { ...project, tracks };
}

/** Roles whose notes are chords and therefore benefit from voice leading. */
const HARMONIC_ROLES: ReadonlySet<string> = new Set(['pads', 'keys', 'strings', 'choir', 'synth']);

/**
 * Re-voice each successive chord in a harmonic channel with `voiceLeadChord`,
 * inside a register one octave either side of where the part was written. The
 * style supplies chord colour before the inversion and octave search.
 */
function voiceLeadHarmony(project: UniversalProject, style?: EnsembleId): UniversalProject {
  const progression = style && recipeForStyle(style).progression;
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const { rootMidi, scale } = theoryForLegacyScale(project.musical.scale);
  const inKey = (pitch: number) => snapToScale(rootMidi, scale, pitch) === pitch;
  let changed = false;
  const tracks = project.tracks.map((channel) => {
    if (!HARMONIC_ROLES.has(channel.role)) return channel;

    const order = channel.notes
      .map((note, index) => ({ note, index }))
      .sort((a, b) => a.note.tick - b.note.tick || a.index - b.index);
    const notes = [...channel.notes];
    let previous: number[] | null = null;
    let touched = false;

    for (const { note, index } of order) {
      if (note.pitch.length < 3) continue;
      // Add colour after refinement, which thins dense source chords to triads.
      const bar = Math.floor(Math.round(note.tick / TICKS_PER_STEP) * TICKS_PER_STEP / barTicks);
      const chord = progression ? colourChord(note.pitch, progression, bar, inKey) : note.pitch;
      const range = getInstrument(channel.instrumentId)?.noteRange;
      const low = Math.max(range?.[0] ?? 0, Math.min(...note.pitch) - 12);
      const high = Math.min(range?.[1] ?? 127, Math.max(...note.pitch) + 12);
      const voiced = voiceLeadChord(previous, chord, [low, high]);
      if (voiced.length !== chord.length || !chord.every(p => voiced.some(v => (p - v) % 12 === 0))) continue;
      previous = voiced;
      if (voiced.length === note.pitch.length && voiced.every((value, position) => value === note.pitch[position])) continue;
      const velocity = voiced.map(value => {
        const source = chord.findIndex(p => (p - value) % 12 === 0);
        return note.velocity[source] ?? note.velocity[0]! * 0.8;
      });
      notes[index] = { ...note, pitch: voiced, velocity };
      touched = true;
    }

    if (!touched) return channel;
    changed = true;
    return { ...channel, notes };
  });

  return changed ? { ...project, tracks } : project;
}

function clampToInstrumentRanges(
  project: UniversalProject,
  warnings: ComposerWarning[],
): UniversalProject {
  let clamped = 0;
  const tracks = project.tracks.map((channel) => {
    // Timpani and tuned percussion are pitched, so every catalog instrument is
    // clamped to its declared range — including drums.
    const instrument = getInstrument(channel.instrumentId);
    if (!instrument) return channel;
    const [min, max] = instrument.noteRange;
    return {
      ...channel,
      notes: channel.notes.map((note) => {
        const pitch = note.pitch.map((value) => {
          const next = clamp(value, min, max);
          if (next !== value) clamped += 1;
          return next;
        });
        return { ...note, pitch };
      }),
    };
  });

  if (clamped > 0) {
    warnings.push({
      field: 'range',
      message: `Moved ${clamped} notes inside their instrument's playable range.`,
    });
  }

  return { ...project, tracks };
}

/**
 * Retune an existing song to another key: transpose by root distance, then snap
 * every pitched note into the target scale. Drums keep their mapping pitches.
 */
export function retuneProject(
  project: UniversalProject,
  target: ScaleName,
): { project: UniversalProject; warnings: ComposerWarning[] } {
  const warnings: ComposerWarning[] = [];
  if (project.musical.scale === target) return { project, warnings };
  const transposed = transposeToScale(project, target, project.musical.scale, warnings);
  return {
    project: {
      ...transposed,
      musical: {
        ...transposed.musical,
        scale: target,
        key: SCALE_TONIC[target] ?? transposed.musical.key,
      },
    },
    warnings,
  };
}

/** Every style the composer can be asked for, in catalogue order. */
export function availableStyles(): Array<{ style: EnsembleId; name: string; aliases: string[] }> {
  return ENSEMBLE_IDS.map((id) => ({
    style: id,
    name: GENRE_ENSEMBLES[id].name,
    aliases: Object.keys(STYLE_ALIASES).filter((alias) => STYLE_ALIASES[alias] === id),
  }));
}

/** Used by tools to tell an agent what a valid brief looks like. */
export const SONG_BRIEF_SCHEMA = {
  title: 'optional string',
  style: ENSEMBLE_IDS,
  styleAliases: Object.keys(STYLE_ALIASES),
  mood: MOODS,
  bpm: 'number 60–200',
  timeSignature: ['4/4', '3/4', '6/8'],
  scale: ['D_phrygian', 'F_minor', 'A_dorian', 'C_minor_pentatonic'],
  key: 'any of the 96 root_mode keys (12 roots × 8 modes) or an alias like "A minor"',
  bars: 'number 1–256 (spread across sections)',
  structure: 'string[] e.g. ["intro","theme","solo","theme","outro"]',
  instruments: 'extra catalog instrument ids',
  lead: '{ instrumentId?, density 0.1–1 } or false',
  seed: 'number — identical seed + brief = identical song',
} as const;
