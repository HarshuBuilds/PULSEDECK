/**
 * PulseDeck — SongScript (v2.3, P1).
 *
 * A SongScript is the structured, human-readable plan between an agent's
 * analysis and a rendered song: form, harmony, cast, parts, patterns, mix and
 * seed. `validateSongScript` turns untrusted JSON into a legal script with
 * explicit warnings; `compileSongScript` turns that script into one continuous,
 * through-composed project using PulseDeck's own theory and instruments.
 *
 * Design rules:
 *   • one bar of behavior is a pattern, not a pile of absolute notes;
 *   • every pitched part derives from the chord grid;
 *   • sections are cast lists, so arrangement is data;
 *   • identical script + seed = identical project;
 *   • nothing is silently substituted — every clamp is reported.
 */

import { getInstrument } from '../audio/instrumentCatalog';
import {
  ACOUSTIC_SPACES,
  TICKS_PER_STEP,
  TICKS_PER_QUARTER,
  TRACK_ROLES,
  drumVoiceForPitch,
  ticksPerBar,
  type AcousticSpaceId,
  type NoteEvent,
  type NoteExpression,
  type TimeSignature,
  type TrackRole,
  type UniversalProject,
  type UniversalSection,
} from '../types/universal';
import type { GrooveTemplateId, PersonaId, ScaleName } from '../types/studio';
import { migrateProject } from '../state/migrations';
import { applyReferenceGuide, type ReferenceGuide } from './referenceGuide';
import { addTrackChannel } from '../state/universalProject';
import { GENRE_ENSEMBLES, type EnsembleId } from './genreEnsembles';
import {
  buildChord,
  degreeToMidiTheory,
  diatonicChord,
  snapToScale,
  theoryForLegacyScale,
  voiceLeadChord,
  type ChordQuality,
} from './theory';
import { colourChord, type ProgressionDefinition } from './harmony/progressions';
import {
  chordDegreeInScale,
  firstNotationError,
  parseChordSymbol,
  parseDrumPattern,
  parseNoteLine,
  type NotationResult,
  type ParsedChord,
} from './scoreNotation';
import { getGroove, turnaround } from './rhythm/grooves';
import {
  createMotif,
  developMotif,
  motifPlan,
  phrasePlan,
  type Motif,
  type MotifTransform,
  type PhraseBar,
  phraseMotif,
} from './melody/phrase';
import { SCALES, keyTonic } from './scales';
import { bellJitter, createRng, partRng, seedFrom, type Rng } from './random';
import {
  SECTION_VARIATIONS,
  answerPhrase,
  varyBassline,
  varyDrums,
  varyLane,
  type SectionVariation,
} from './arrangement';
import {
  STYLE_ALIASES,
  STYLE_PERSONA,
  createSilentProject,
  resolveScaleName,
  sectionStats,
  type SectionStats,
} from './composer';
import {
  buildArrangementAutomation,
  grooveTemplateForStyle,
  recipeForStyle,
  refineComposedProject,
} from './patternSearch';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
const integer = (value: unknown, fallback: number): number =>
  Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback;

export class ScriptError extends Error {}

export type ScriptPattern =
  | 'kick_snare'
  | 'four_on_floor'
  | 'breakbeat'
  | 'shuffle'
  | 'root'
  | 'eighths'
  | 'walking'
  | 'comp'
  | 'pad'
  | 'arp'
  | 'power'
  | 'strum'
  | 'sustain'
  | 'lead'
  | 'counter';

export interface ScriptPart {
  /** Stable id used by section casts. */
  id: string;
  name?: string;
  role: TrackRole;
  instrumentId: string;
  pattern?: ScriptPattern;
  /** Register shift in octaves, −2…2. */
  octave?: number;
  /** 0.1…1: probability/density of non-essential notes. */
  density?: number;
  volume?: number;
  pan?: number;
  reverbSend?: number;
  /** Agentic v2 — compact score notation for this part (absolute pitches / drum alphabet). */
  score?: string;
  /** Agentic v2 — response phrase; alternates with `score` every two bars. */
  answer?: string;
}

export interface ScriptSection {
  name: string;
  bars: number;
  /** 0…1 — shapes velocity, density, filter and drive. */
  energy?: number;
  /** Part ids audible here; omitted = every part. */
  parts?: string[];
  /** Optional section-specific chord degrees. */
  progression?: number[];
  /** Why this section exists — read by agents and the template audit. */
  why?: string;
  /** v3.18 — variation transform applied to this section's parts. */
  variation?: SectionVariation;
  /** v3.18 — shorthand for variation: 'answer' (call-and-response from the previous section). */
  answer?: boolean;
}

export interface ScriptHarmony {
  /** Diatonic scale degrees, one chord per entry. Default [0, 5, 3, 4]. */
  progression?: number[];
  /** Chord changes per bar: 1, 2 or 4. Default 1. */
  chordsPerBar?: number;
  /** v3.8 — alias for `chordsPerBar` (1 or 2 chords per bar). */
  harmonicRhythm?: 1 | 2;
  /** Add the diatonic seventh. Default false. */
  seventh?: boolean;
  /** v3.8 — hold this scale degree in the bass under every chord. */
  slashBassDegree?: number;
  /** v3.8 — voice a borrowed (major) colour, e.g. a II chord. */
  borrowed?: boolean;
  /** Exact scale degrees that take the borrowed major quality. */
  borrowedDegrees?: number[];
  /** Agentic v2 — chord symbols per bar, e.g. ["Cmaj9", "Am7", "F#m7b5", "G/B"]. */
  chords?: string[];
}

export interface ScriptMix {
  space?: AcousticSpaceId;
  filterHz?: number;
  drive?: number;
  sidechain?: number;
  swing?: number;
  transitions?: boolean;
}

export interface SongScript {
  id?: string;
  title: string;
  /** Optional ensemble alias used for persona/acoustics/swing defaults. */
  style?: string;
  bpm?: number;
  meter?: TimeSignature;
  key?: string;
  seed?: number;
  form: ScriptSection[];
  harmony?: ScriptHarmony;
  parts: ScriptPart[];
  mix?: ScriptMix;
  /** 0…1 timing/velocity humanisation. Default 0.35. */
  humanize?: number;
  /** Free-text intent, preserved for the agent and the user. */
  notes?: string;
  /** Agentic Phase 3 — performance randomness model; absent = legacy. */
  performance?: 'legacy' | 'v2';
  /** Agentic Phase 9 — optional local reference guide built from user-owned MIDI. */
  reference?: ReferenceGuide;
}

export interface ScriptWarning {
  field: string;
  message: string;
}

export interface ScriptSummary {
  title: string;
  style: string | null;
  persona: PersonaId;
  bpm: number;
  timeSignature: TimeSignature;
  scale: ScaleName;
  key: string;
  bars: number;
  durationSec: number;
  notes: number;
  notesPerBar: number;
  sections: SectionStats[];
  tracks: Array<{ name: string; instrumentId: string; role: string; notes: number }>;
}

export interface CompileScriptResult {
  project: UniversalProject;
  script: SongScript;
  seed: number;
  warnings: ScriptWarning[];
  summary: ScriptSummary;
}

const PATTERNS: readonly ScriptPattern[] = [
  'kick_snare',
  'four_on_floor',
  'breakbeat',
  'shuffle',
  'root',
  'eighths',
  'walking',
  'comp',
  'pad',
  'arp',
  'power',
  'strum',
  'sustain',
  'lead',
  'counter',
];

const DEFAULT_PATTERN: Record<TrackRole, ScriptPattern> = {
  drums: 'kick_snare',
  bass: 'root',
  keys: 'comp',
  melody: 'lead',
  strings: 'sustain',
  brass: 'sustain',
  choir: 'sustain',
  pads: 'pad',
  guitars: 'power',
  world: 'sustain',
  percussion: 'kick_snare',
  woodwinds: 'sustain',
  synth: 'arp',
};

const normalizePartId = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');

const SEVENTH: Partial<Record<ChordQuality, ChordQuality>> = {
  major: 'major7',
  minor: 'minor7',
  diminished: 'diminished7',
  augmented: 'augmented',
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, max);
}

function degrees(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value) || value.length === 0) return fallback;
  const next = value
    .map((entry) => clamp(integer(entry, 0), -7, 7))
    .slice(0, 16);
  return next.length > 0 ? next : fallback;
}

function defaultsForRole(role: TrackRole): { pattern: ScriptPattern; octave: number } {
  // Theory roots are written around F3 (53); bass players sit an octave lower.
  return { pattern: DEFAULT_PATTERN[role], octave: role === 'bass' ? -1 : 0 };
}

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

/** Turn untrusted JSON into a legal SongScript, or throw a readable error. */
export function validateSongScript(raw: unknown): { script: SongScript; warnings: ScriptWarning[] } {
  if (!isRecord(raw)) throw new ScriptError('A SongScript must be a JSON object.');
  const warnings: ScriptWarning[] = [];

  const title = text(raw.title, 48) ?? 'UNTITLED SCRIPT';
  const bpmRaw = raw.bpm === undefined ? 110 : Number(raw.bpm);
  const bpm = clamp(Math.round(Number.isFinite(bpmRaw) ? bpmRaw : 110), 60, 200);
  if (Number.isFinite(bpmRaw) && bpm !== Math.round(bpmRaw)) {
    warnings.push({ field: 'bpm', message: `Tempo clamped to ${bpm} BPM (60–200).` });
  }

  const meter: TimeSignature =
    raw.meter === '3/4' || raw.meter === '6/8' || raw.meter === '4/4' ? raw.meter : '4/4';
  if (raw.meter !== undefined && meter !== raw.meter) {
    warnings.push({ field: 'meter', message: 'Unknown meter — using 4/4.' });
  }

  let scale: ScaleName = 'F_minor';
  if (raw.key !== undefined) {
    const resolved = resolveScaleName(String(raw.key));
    if (resolved) scale = resolved;
    else warnings.push({ field: 'key', message: `Unknown key "${String(raw.key)}" — using F minor.` });
  }

  let style: EnsembleId | null = null;
  if (raw.style !== undefined) {
    const key = String(raw.style).trim().toLowerCase().replace(/[\s-]+/g, '_');
    const alias = (STYLE_ALIASES as Record<string, EnsembleId>)[key];
    const direct = (Object.keys(GENRE_ENSEMBLES) as string[]).includes(key)
      ? (key as EnsembleId)
      : undefined;
    style = alias ?? direct ?? null;
    if (!style) {
      warnings.push({ field: 'style', message: `Unknown style "${String(raw.style)}" — no ensemble defaults applied.` });
    }
  }
  const ensemble = style ? GENRE_ENSEMBLES[style] : undefined;

  if (!Array.isArray(raw.parts) || raw.parts.length === 0) {
    throw new ScriptError('A SongScript needs a non-empty "parts" array.');
  }
  if (raw.parts.length > 16) {
    warnings.push({ field: 'parts', message: 'Only the first 16 parts are used.' });
  }

  const seen = new Set<string>();
  const parts: ScriptPart[] = [];
  raw.parts.slice(0, 16).forEach((entry, index) => {
    if (!isRecord(entry)) throw new ScriptError(`Part ${index + 1} must be an object.`);

    const instrumentId = text(entry.instrumentId, 48);
    const instrument = instrumentId ? getInstrument(instrumentId) : undefined;
    if (!instrument) {
      throw new ScriptError(`Part ${index + 1}: unknown instrumentId "${String(entry.instrumentId)}".`);
    }

    const roleRaw = text(entry.role, 24) as TrackRole | undefined;
    const role =
      roleRaw && (TRACK_ROLES as readonly string[]).includes(roleRaw) ? roleRaw : instrument.role;
    if (roleRaw && !(TRACK_ROLES as readonly string[]).includes(roleRaw)) {
      warnings.push({ field: `parts.${index}.role`, message: `Unknown role "${roleRaw}" — using ${role}.` });
    }

    const id = normalizePartId(text(entry.id, 32) ?? `part-${index + 1}`);
    if (seen.has(id)) throw new ScriptError(`Duplicate part id "${id}".`);
    seen.add(id);

    const defaults = defaultsForRole(role);
    const patternRaw = text(entry.pattern, 24) as ScriptPattern | undefined;
    let pattern = defaults.pattern;
    if (patternRaw) {
      if (PATTERNS.includes(patternRaw)) pattern = patternRaw;
      else warnings.push({ field: `parts.${index}.pattern`, message: `Unknown pattern "${patternRaw}" — using ${pattern}.` });
    }

    const isDrumPart =
      role === 'drums' ||
      role === 'percussion' ||
      instrument.category === 'drums' ||
      /kit|drum|perc/i.test(instrument.instrumentId);
    const parsePartLine = (value: unknown, field: string): string | undefined => {
      if (value === undefined) return undefined;
      if (typeof value !== 'string') {
        throw new ScriptError(`Part ${id}: ${field} must be a string of notation tokens.`);
      }
      const parsed = isDrumPart
        ? parseDrumPattern(value, { meter })
        : parseNoteLine(value, { meter });
      const firstError = firstNotationError(parsed);
      if (firstError) {
        throw new ScriptError(`Part ${id} ${field}: ${firstError}`);
      }
      if (parsed.bars === 0 && parsed.events.length === 0) {
        warnings.push({ field: `parts.${index}.${field}`, message: `Part ${id} ${field} is empty.` });
      }
      for (const warning of parsed.warnings) {
        warnings.push({ field: `parts.${index}.${field}`, message: `Part ${id} ${field}: ${warning}` });
      }
      return value.slice(0, 4000);
    };
    const score = parsePartLine(entry.score, 'score');
    const answer = parsePartLine(entry.answer, 'answer');

    parts.push({
      id,
      name: text(entry.name, 24),
      role,
      instrumentId: instrument.instrumentId,
      pattern,
      octave: clamp(integer(entry.octave, defaults.octave), -2, 2),
      density: clamp(Number(entry.density ?? 0.7), 0.1, 1),
      volume: clamp(Number(entry.volume ?? 0.85), 0, 1),
      pan: clamp(Number(entry.pan ?? instrument.defaultPan), -1, 1),
      reverbSend: clamp(Number(entry.reverbSend ?? instrument.reverbSend), 0, 1),
      ...(score !== undefined ? { score } : {}),
      ...(answer !== undefined ? { answer } : {}),
    });
  });

  if (!Array.isArray(raw.form) || raw.form.length === 0) {
    throw new ScriptError('A SongScript needs a non-empty "form" array.');
  }
  if (raw.form.length > 16) {
    warnings.push({ field: 'form', message: 'Only the first 16 sections are used.' });
  }

  const partIds = new Set(parts.map((part) => part.id));
  let form: ScriptSection[] = raw.form.slice(0, 16).map((entry, index) => {
    if (!isRecord(entry)) throw new ScriptError(`Section ${index + 1} must be an object.`);

    const cast = Array.isArray(entry.parts)
      ? entry.parts
          .map((id) => text(id, 32))
          .filter((id): id is string => Boolean(id))
          .map(normalizePartId)
          .filter((id) => {
            if (partIds.has(id)) return true;
            warnings.push({ field: `form.${index}.parts`, message: `Unknown part "${id}" in section cast — ignored.` });
            return false;
          })
      : undefined;

    const variationRaw = entry.variation;
    let variation: SectionVariation | undefined;
    if (variationRaw !== undefined) {
      if (
        typeof variationRaw === 'string' &&
        (SECTION_VARIATIONS as readonly string[]).includes(variationRaw)
      ) {
        variation = variationRaw as SectionVariation;
      } else if (variationRaw !== 'repeat') {
        warnings.push({
          field: `form.${index}.variation`,
          message: `Unknown variation \"${String(variationRaw)}\" — using repeat.`,
        });
      }
    } else if (entry.answer === true) {
      variation = 'answer';
    }

    return {
      name: (text(entry.name, 24) ?? `SECTION ${index + 1}`).toUpperCase(),
      bars: clamp(integer(entry.bars, 8), 1, 64),
      energy: clamp(Number(entry.energy ?? (index === 0 ? 0.55 : 0.85)), 0, 1),
      parts: cast && cast.length > 0 ? [...new Set(cast)] : undefined,
      progression:
        entry.progression === undefined ? undefined : degrees(entry.progression, [0, 5, 3, 4]),
      why: text(entry.why, 160),
      ...(variation ? { variation } : {}),
      ...(entry.answer === true ? { answer: true } : {}),
    };
  });

  if (form.some((section) => !section.parts)) {
    // omitted cast means everyone; keep it that way instead of leaking ids.
    form = form.map((section) => ({ ...section, parts: section.parts ?? parts.map((part) => part.id) }));
  }

  let total = form.reduce((sum, section) => sum + section.bars, 0);
  if (total > 256) {
    const reduce = total - 256;
    const last = form[form.length - 1]!;
    if (last.bars - reduce < 1) {
      throw new ScriptError('The form is longer than 256 bars; shorten it before compiling.');
    }
    form[form.length - 1] = { ...last, bars: last.bars - reduce };
    total = 256;
    warnings.push({ field: 'form', message: 'Form shortened to the 256-bar ceiling.' });
  }

  const harmonyRaw = isRecord(raw.harmony) ? raw.harmony : {};
  const rhythmRaw = harmonyRaw.chordsPerBar ?? harmonyRaw.harmonicRhythm;
  const chordsPerBar = [1, 2, 4].includes(integer(rhythmRaw, 1))
    ? integer(rhythmRaw, 1)
    : 1;
  if (rhythmRaw !== undefined && ![1, 2, 4].includes(integer(rhythmRaw, 1))) {
    warnings.push({ field: 'harmony.chordsPerBar', message: 'chordsPerBar / harmonicRhythm must be 1, 2 or 4 — using 1.' });
  }
  const slashRaw = harmonyRaw.slashBassDegree;
  const slashBassDegree =
    slashRaw !== undefined && Number.isFinite(Number(slashRaw))
      ? Math.max(0, Math.min(13, Math.round(Number(slashRaw))))
      : undefined;
  if (slashRaw !== undefined && slashBassDegree === undefined) {
    warnings.push({ field: 'harmony.slashBassDegree', message: 'slashBassDegree must be a scale degree — ignored.' });
  }
  const borrowedRaw = harmonyRaw.borrowedDegrees;
  const borrowedDegrees = Array.isArray(borrowedRaw)
    ? [...new Set(degrees(borrowedRaw, []))]
    : harmonyRaw.borrowed === true
      ? [1]
      : [];
  if (borrowedRaw !== undefined && !Array.isArray(borrowedRaw)) {
    warnings.push({ field: 'harmony.borrowedDegrees', message: 'borrowedDegrees must be an array — ignored.' });
  }

  // Agentic v2 — authored chord symbols per bar.
  let chords: string[] | undefined;
  if (harmonyRaw.chords !== undefined) {
    if (!Array.isArray(harmonyRaw.chords)) {
      throw new ScriptError('harmony.chords must be an array of chord symbols.');
    }
    const parsedChords: string[] = [];
    harmonyRaw.chords.slice(0, 32).forEach((entry, barIndex) => {
      if (typeof entry !== 'string') {
        throw new ScriptError(`harmony.chords bar ${barIndex + 1}: expected a chord symbol string.`);
      }
      const chord = parseChordSymbol(entry);
      if (!chord) {
        throw new ScriptError(
          `harmony.chords bar ${barIndex + 1}: unknown chord symbol "${entry}" (try Cmaj9, Bm7, F#m7b5, G/B).`,
        );
      }
      parsedChords.push(chord.symbol);
    });
    if (parsedChords.length > 0) chords = parsedChords;
    if (harmonyRaw.chords.length > 32) {
      warnings.push({ field: 'harmony.chords', message: 'Only the first 32 chord symbols are used.' });
    }
  }

  let performance: 'legacy' | 'v2' | undefined;
  if (raw.performance !== undefined) {
    if (raw.performance === 'v2' || raw.performance === 'legacy') {
      performance = raw.performance;
    } else {
      warnings.push({ field: 'performance', message: 'performance must be "legacy" or "v2" — using legacy.' });
    }
  }

  const mixRaw = isRecord(raw.mix) ? raw.mix : {};
  const spaceRaw = text(mixRaw.space, 24) as AcousticSpaceId | undefined;
  const space =
    spaceRaw && spaceRaw in ACOUSTIC_SPACES ? spaceRaw : ensemble?.acoustics ?? 'studio';
  if (spaceRaw && !(spaceRaw in ACOUSTIC_SPACES)) {
    warnings.push({ field: 'mix.space', message: `Unknown space "${spaceRaw}" — using ${space}.` });
  }

  const script: SongScript = {
    id: text(raw.id, 48),
    title: title.toUpperCase(),
    style: style ?? undefined,
    bpm,
    meter,
    key: scale,
    seed: Number.isFinite(Number(raw.seed)) ? Math.round(Number(raw.seed)) : undefined,
    form,
    harmony: {
      progression: degrees(harmonyRaw.progression, [0, 5, 3, 4]),
      chordsPerBar,
      seventh: harmonyRaw.seventh === true,
      ...(slashBassDegree !== undefined ? { slashBassDegree } : {}),
      ...(borrowedDegrees.length > 0 ? { borrowedDegrees } : {}),
      ...(chords !== undefined ? { chords } : {}),
    },
    parts,
    mix: {
      space,
      filterHz: clamp(Number(mixRaw.filterHz ?? 14_000), 60, 18_000),
      drive: clamp(Number(mixRaw.drive ?? 0.35), 0, 1),
      sidechain: clamp(Number(mixRaw.sidechain ?? 0.3), 0, 1),
      swing: clamp(Number(mixRaw.swing ?? ensemble?.swing ?? 0), 0, 1),
      ...(mixRaw.transitions !== undefined ? { transitions: mixRaw.transitions !== false } : {}),
    },
    humanize: clamp(Number(raw.humanize ?? 0.35), 0, 1),
    notes: text(raw.notes, 500),
    ...(performance !== undefined ? { performance } : {}),
    ...(isRecord(raw.reference) && Array.isArray(raw.reference.melody)
      ? { reference: raw.reference as unknown as ReferenceGuide }
      : {}),
  };

  return { script, warnings };
}

/* ------------------------------------------------------------------ *
 * Compilation
 * ------------------------------------------------------------------ */

interface Chord {
  degree: number;
  bass: number;
  root: number;
  quality: ChordQuality;
  notes: number[];
}

interface Context {
  script: SongScript;
  style: EnsembleId | null;
  progressionDef: ProgressionDefinition;
  theory: ReturnType<typeof theoryForLegacyScale>;
  meter: TimeSignature;
  barTicks: number;
  stepsPerBar: number;
  songTicks: number;
  chordsPerBar: number;
  progression: number[];
  seventh: boolean;
  /** v3.8 — optional pedal bass degree and the previous voicing per part. */
  slashBassDegree?: number;
  /** v3.8 — degrees that take a borrowed major quality. */
  borrowedDegrees: number[];
  /** v3.8 — one seed motif, a development plan and the phrase map. */
  motif: Motif;
  development: MotifTransform[];
  phrases: PhraseBar[];
  voicing: Map<string, number[]>;
  rng: Rng;
  warnings: ScriptWarning[];
  /** Agentic v2 — parsed chord symbols per bar, when authored. */
  chordSymbols: ParsedChord[];
  /** Agentic v2 — parsed score/answer lines per part. */
  partLines: Map<string, { score?: NotationResult; answer?: NotationResult }>;
}

function chordFromSymbol(context: Context, symbol: ParsedChord): Chord {
  const keyPc = ((context.theory.rootMidi % 12) + 12) % 12;
  const root = 60 + symbol.rootPc;
  const notes = symbol.intervals.map((interval) => root + interval);
  const bass = context.theory.rootMidi + (((symbol.bassPc - keyPc) % 12 + 12) % 12);
  const degree = chordDegreeInScale(symbol, context.script.key as ScaleName) ?? 0;
  const known = (Object.keys(SEVENTH) as string[]).includes(symbol.quality) ||
    ['major', 'minor', 'diminished', 'augmented', 'major7', 'minor7', 'dominant7', 'minor9', 'major9', 'diminished7', 'sus2', 'sus4', 'add9', 'power'].includes(symbol.quality);
  return {
    degree,
    bass,
    root,
    quality: known ? (symbol.quality as ChordQuality) : 'major',
    notes,
  };
}

function chordAt(
  context: Context,
  globalBar: number,
  section?: ScriptSection,
  segment = 0,
): Chord {
  if (context.chordSymbols.length > 0) {
    const index = (globalBar * Math.max(1, context.chordsPerBar) + segment) % context.chordSymbols.length;
    return chordFromSymbol(context, context.chordSymbols[index]!);
  }
  const progression = section?.progression ?? context.progression;
  const index = (globalBar * context.chordsPerBar + segment) % progression.length;
  const degree = progression[index] ?? 0;
  const triad = diatonicChord(context.theory.rootMidi, context.theory.scale, degree);
  const borrowed = context.borrowedDegrees.includes(degree);
  const quality = borrowed
    ? context.seventh
      ? 'major7'
      : 'major'
    : context.seventh
      ? SEVENTH[triad.quality] ?? triad.quality
      : triad.quality;
  const root = degreeToMidiTheory(context.theory.rootMidi + 12, context.theory.scale, degree);
  // v3.8 — a slash/pedal bass keeps the root motion while one degree anchors.
  const bass =
    context.slashBassDegree !== undefined
      ? degreeToMidiTheory(context.theory.rootMidi, context.theory.scale, context.slashBassDegree)
      : triad.root;
  return { degree, bass, root, quality, notes: buildChord(root, quality) };
}

function partOctave(part: ScriptPart): number {
  return Math.round(part.octave ?? (part.role === 'bass' ? -1 : 0)) * 12;
}

function foldToRange(midi: number, min: number, max: number): number {
  let next = midi;
  while (next < min) next += 12;
  while (next > max) next -= 12;
  return clamp(next, min, max);
}

/** Pitched orchestral kettle-drum hits using the bar's chord root & fifth. */
function emitTimpaniBar(
  context: Context,
  part: ScriptPart,
  chord: Chord,
  globalBar: number,
  barStart: number,
  section: ScriptSection,
  emit: (tick: number, pitches: number[], velocity: number, durationTicks: number) => void,
  velocity: (base: number) => number,
): void {
  const { meter, barTicks } = context;
  const beat = TICKS_PER_QUARTER;
  const shift = partOctave(part);
  const energy = section.energy ?? 0.8;
  const density = part.density ?? 0.7;
  const [minNote, maxNote] = getInstrument(part.instrumentId)?.noteRange ?? [36, 57];

  const root = foldToRange(chord.bass + shift, minNote, Math.min(maxNote, minNote + 11));
  const fifthInterval = (chord.notes[2] ?? chord.root + 7) - chord.root;
  const fifth = foldToRange(root + fifthInterval, minNote, maxNote);

  // Strong downbeat tonic on beat 1.
  emit(barStart, [root], velocity(0.78), Math.round(beat * 0.75));

  // Cadence / dominant accent on the secondary pulse or turnaround.
  const accentBeat = meter === '6/8' ? 1.5 : meter === '3/4' ? 2 : globalBar % 4 === 3 ? 3 : 2;
  const accentTick = barStart + Math.round(accentBeat * beat);
  if (
    accentTick < barStart + barTicks &&
    (globalBar % 2 === 1 || energy >= 0.78) &&
    context.rng() < 0.35 + density * 0.65
  ) {
    emit(accentTick, [fifth], velocity(0.62), Math.round(beat * 0.6));
  }

  // Optional soft crescendo roll into the next bar at high section energy.
  if (energy >= 0.8 && (globalBar % 2 === 1 || energy >= 0.9) && context.rng() < density * 0.75) {
    const rollSteps = meter === '4/4' ? 4 : 3;
    for (let step = 0; step < rollSteps; step += 1) {
      const tick = barStart + barTicks - (rollSteps - step) * TICKS_PER_STEP;
      if (tick <= accentTick) continue;
      emit(tick, [fifth], velocity(0.28 + step * 0.08), Math.round(TICKS_PER_STEP * 0.85));
    }
  }
}

interface EmitOptions {
  glide?: boolean;
  expression?: NoteExpression;
  velocities?: number[];
}

type PartEmitter = (
  tick: number,
  pitches: number[],
  velocity: number,
  durationTicks: number,
  options?: EmitOptions,
) => void;

function snapToChordTone(
  pitch: number,
  chordPitches: readonly number[],
  min: number,
  max: number,
): number {
  if (chordPitches.length === 0) return clamp(pitch, min, max);
  const pcs = new Set(chordPitches.map((p) => ((p % 12) + 12) % 12));
  if (pcs.has(((pitch % 12) + 12) % 12)) return clamp(pitch, min, max);
  let best = clamp(pitch, min, max);
  let bestDist = Infinity;
  for (let delta = -6; delta <= 6; delta += 1) {
    const candidate = pitch + delta;
    if (candidate < min || candidate > max) continue;
    if (pcs.has(((candidate % 12) + 12) % 12) && Math.abs(delta) < bestDist) {
      bestDist = Math.abs(delta);
      best = candidate;
    }
  }
  return best;
}

/** One bar of one part, derived from the chord grid. */
function generatePartBar(
  context: Context,
  part: ScriptPart,
  chord: Chord,
  globalBar: number,
  barStart: number,
  section: ScriptSection,
  emit: PartEmitter,
  isSectionEntry = false,
): void {
  const { meter, barTicks, stepsPerBar } = context;
  const beat = TICKS_PER_QUARTER;
  const eighth = TICKS_PER_STEP * 2;
  const segmentCount = Math.max(1, context.chordsPerBar);
  const segmentTicks = Math.max(1, Math.round(barTicks / segmentCount));
  const segmentOf = (tick: number): number =>
    Math.min(segmentCount - 1, Math.max(0, Math.floor(tick / segmentTicks)));
  // The bar's harmony, with one entry per chord change (1, 2 or 4 per bar).
  const chords = Array.from({ length: segmentCount }, (_, index) =>
    index === 0 ? chord : chordAt(context, globalBar, section, index),
  );
  const energy = section.energy ?? 0.8;
  const density = part.density ?? 0.7;
  const shift = partOctave(part);
  const velocity = (base: number): number =>
    Number(clamp(base + (energy - 0.7) * 0.22 + (context.rng() - 0.5) * 0.05, 0.05, 1).toFixed(2));
  const pattern = part.pattern ?? DEFAULT_PATTERN[part.role];
  const isSynthBass = part.instrumentId === 'titan_808' || part.instrumentId === 'acid_303';
  const isTrapOrPhonk =
    context.style === 'phonk_rig' ||
    context.style === 'trap_night' ||
    part.instrumentId === 'trap_drums';
  const instrumentRange = getInstrument(part.instrumentId)?.noteRange ?? [24, 108];
  const inKey = (pitch: number): boolean =>
    snapToScale(context.theory.rootMidi, context.theory.scale, pitch) === pitch;

  const voiceChord = (target: Chord, barSlot: number): number[] => {
    const raw = target.notes.map((note) => note + shift);
    const isBorrowed = context.borrowedDegrees.includes(target.degree);
    const coloured = isBorrowed
      ? raw
      : colourChord(raw, context.progressionDef, barSlot, inKey);
    const pitchClasses = coloured.map((note) => ((note % 12) + 12) % 12);
    const voiceRange: [number, number] = [
      Math.max(instrumentRange[0], Math.max(24, target.root + shift - 12)),
      Math.min(instrumentRange[1], Math.min(108, target.root + shift + 24)),
    ];
    const voiced = voiceLeadChord(context.voicing.get(part.id) ?? [], pitchClasses, voiceRange);
    if (voiced.length > 0) context.voicing.set(part.id, voiced);
    return voiced.length > 0 ? voiced : coloured;
  };

  const chordNotes = voiceChord(chord, globalBar);

  switch (pattern) {
    case 'kick_snare':
    case 'four_on_floor':
    case 'breakbeat':
    case 'shuffle': {
      if (part.instrumentId === 'timpani') {
        emitTimpaniBar(context, part, chord, globalBar, barStart, section, emit, velocity);
        break;
      }
      const isSixEight = meter === '6/8';
      const four = stepsPerBar >= 16;

      // Section entry crash cymbal on downbeat (excluding intro bar 0).
      if (isSectionEntry && energy >= 0.45) {
        emit(barStart, [49], velocity(0.62), TICKS_PER_STEP * 2);
      }

      const kicks = isSixEight
        ? pattern === 'four_on_floor'
          ? [0, 1.5]
          : pattern === 'breakbeat'
            ? [0, 1, 2.5]
            : pattern === 'shuffle'
              ? [0, 1]
              : [0, 2.5]
        : pattern === 'four_on_floor'
          ? four
            ? [0, 1, 2, 3]
            : [0, 1, 2]
          : pattern === 'breakbeat'
            ? [0, 1.5, 2.75]
            : pattern === 'shuffle'
              ? [0, 2]
              : four
                ? [0, 2.5]
                : [0, 2];
      const snares = isSixEight ? [1.5] : four ? [1, 3] : [1];
      const occupiedPerc = new Set<number>();

      for (const beatIndex of kicks) {
        if (context.rng() < density * 0.15 && beatIndex !== 0) continue;
        const tick = Math.round(beatIndex * beat);
        if (tick < barTicks) {
          occupiedPerc.add(tick);
          emit(barStart + tick, [36], velocity(beatIndex === 0 ? 0.82 : 0.62), TICKS_PER_STEP);
        }
      }
      for (const beatIndex of snares) {
        const tick = Math.round(beatIndex * beat);
        if (tick < barTicks) {
          occupiedPerc.add(tick);
          emit(barStart + tick, [38], velocity(0.66), TICKS_PER_STEP);
        }
      }

      if (pattern === 'shuffle') {
        // Jazz / swing ride pattern + beat-2/4 hi-hat pedal chick.
        const rideBeats = isSixEight ? [0, 1.5] : four ? [0, 1, 2, 3] : [0, 1, 2];
        for (const beatIndex of rideBeats) {
          const tick = Math.round(beatIndex * beat);
          if (tick < barTicks) {
            emit(barStart + tick, [51], velocity(0.36), Math.round(beat * 0.65));
          }
          const skipTick = tick + eighth;
          if (skipTick < barTicks && context.rng() <= 0.4 + density * 0.6) {
            emit(
              barStart + skipTick,
              [51],
              velocity(0.25),
              Math.round(TICKS_PER_STEP * 1.2),
              { expression: { microOffset: 0.24 } },
            );
          }
        }
        const chickBeats = isSixEight ? [1.5] : four ? [1, 3] : [1];
        for (const beatIndex of chickBeats) {
          const tick = Math.round(beatIndex * beat);
          if (tick < barTicks) {
            emit(barStart + tick, [42], velocity(0.34), Math.round(TICKS_PER_STEP * 0.45));
          }
        }
      } else {
        const hatEvery = pattern === 'breakbeat' || isTrapOrPhonk ? TICKS_PER_STEP : eighth;
        const openHatTick = barTicks - eighth;
        for (let tick = 0; tick < barTicks; tick += hatEvery) {
          const sixteenthIndex = Math.round(tick / TICKS_PER_STEP);
          const essential = sixteenthIndex % 2 === 0;
          if (!essential && context.rng() > density) continue;

          // Open hat lift on upbeat before turnaround on alternating bars.
          const useOpenHat =
            tick === openHatTick &&
            density >= 0.45 &&
            (globalBar % 2 === 1 || pattern === 'breakbeat');
          const hatPitch = useOpenHat ? 46 : 42;
          const expr: NoteExpression = {};
          if (isTrapOrPhonk && !useOpenHat) {
            if (sixteenthIndex === 14 || sixteenthIndex === 6) {
              expr.ratchet = sixteenthIndex === 14 ? 3 : 2;
              expr.ratchetSlope = 'up';
              expr.probability = 0.85;
            } else if (!essential) {
              expr.probability = 0.82;
            }
          }
          emit(
            barStart + tick,
            [hatPitch],
            velocity(useOpenHat ? 0.34 : essential ? 0.28 : 0.17),
            Math.round(TICKS_PER_STEP * (useOpenHat ? 1.4 : 0.4)),
            Object.keys(expr).length > 0 ? { expression: expr } : undefined,
          );
        }
      }

      // Low-velocity snare ghost notes on off-beat 16ths when density permits.
      if (density >= 0.5 && stepsPerBar >= 12) {
        const ghostSlots = [7, 9, 15].filter((s) => s < stepsPerBar);
        for (const slot of ghostSlots) {
          const tick = slot * TICKS_PER_STEP;
          if (!occupiedPerc.has(tick) && context.rng() < density * 0.45) {
            emit(barStart + tick, [38], velocity(0.24), Math.round(TICKS_PER_STEP * 0.65));
          }
        }
      }
      break;
    }

    case 'root': {
      for (let index = 0; index < segmentCount; index += 1) {
        const pitch = chords[index]!.bass + shift;
        const prevPitch = index > 0 ? chords[index - 1]!.bass + shift : pitch;
        emit(
          barStart + index * segmentTicks,
          [pitch],
          velocity(0.76),
          Math.round(segmentTicks * 0.92),
          isSynthBass && Math.abs(pitch - prevPitch) >= 5 ? { glide: true } : undefined,
        );
      }
      break;
    }

    case 'eighths': {
      let prevPitch: number | null = null;
      for (let tick = 0; tick < barTicks; tick += eighth) {
        const strong = tick % beat === 0;
        if (!strong && context.rng() > density) continue;
        const root = chords[segmentOf(tick)]!.bass + shift;
        const isJump = tick >= barTicks - eighth;
        const pitch = isJump ? root + 7 : root;
        const shouldGlide =
          isSynthBass && prevPitch !== null && Math.abs(pitch - prevPitch) >= 5;
        emit(
          barStart + tick,
          [pitch],
          velocity(strong ? 0.72 : 0.56),
          Math.round(eighth * 0.7),
          shouldGlide ? { glide: true } : undefined,
        );
        prevPitch = pitch;
      }
      break;
    }

    case 'walking': {
      for (let beatIndex = 0; beatIndex < 4; beatIndex += 1) {
        const tick = beatIndex * beat;
        if (tick >= barTicks) continue;
        const current = chords[segmentOf(tick)]!;
        const root = current.bass + shift;
        const third = (current.notes[1] ?? current.root + 4) - current.root;
        const fifth = (current.notes[2] ?? current.root + 7) - current.root;
        const pitch = beatIndex === 0
          ? root
          : beatIndex === 1
            ? root + third
            : beatIndex === 2
              ? root + fifth
              : root + (context.rng() < 0.5 ? 1 : -1);
        emit(
          barStart + tick,
          [pitch],
          velocity(beatIndex === 0 ? 0.76 : 0.6),
          Math.round(beat * 0.8),
          isSynthBass && beatIndex === 3 ? { glide: true } : undefined,
        );
      }
      break;
    }

    case 'comp': {
      const strumExpr: NoteExpression | undefined =
        part.role === 'guitars' || part.instrumentId === 'rhodes'
          ? { strumMs: part.instrumentId === 'rhodes' ? 16 : 20 }
          : undefined;
      if (segmentCount > 1) {
        for (let index = 0; index < segmentCount; index += 1) {
          const voiced = index === 0 ? chordNotes : voiceChord(chords[index]!, globalBar + index);
          emit(
            barStart + index * segmentTicks,
            voiced,
            velocity(0.56),
            Math.round(segmentTicks * 0.9),
            strumExpr ? { expression: strumExpr } : undefined,
          );
        }
      } else {
        const compBeats = meter === '6/8' ? [0, 1.5] : barTicks >= 4 * beat ? [0, 2] : [0];
        const duration = meter === '6/8' ? Math.round(beat * 1.35) : Math.round(beat * 1.6);
        for (const beatIndex of compBeats) {
          const tick = barStart + Math.round(beatIndex * beat);
          if (tick >= barStart + barTicks) continue;
          emit(
            tick,
            chordNotes,
            velocity(0.56),
            duration,
            strumExpr ? { expression: strumExpr } : undefined,
          );
        }
      }
      break;
    }

    case 'pad':
    case 'sustain': {
      for (let index = 0; index < segmentCount; index += 1) {
        const voiced = index === 0 ? chordNotes : voiceChord(chords[index]!, globalBar + index);
        const notes =
          pattern === 'pad'
            ? voiced.slice(0, Math.min(4, voiced.length))
            : voiced;
        emit(
          barStart + index * segmentTicks,
          notes,
          velocity(0.4),
          Math.round(segmentTicks * 0.98),
        );
      }
      break;
    }

    case 'arp': {
      const order = phraseMotif({ degrees: [0, 1, 2, 3, 2, 1, 0, 2], rhythms: [] }, globalBar).degrees;
      for (let slot = 0; slot < stepsPerBar; slot += 1) {
        if (slot % 2 !== 0) continue;
        // Density thins non-downbeat arpeggio steps; the bar's first step stays.
        if (slot > 0 && context.rng() > density) continue;
        const tick = slot * TICKS_PER_STEP;
        const current = chords[segmentOf(tick)]!;
        const tones = [...current.notes.map((note) => note + shift), ...current.notes.map((note) => note + shift + 12)];
        const degree = order[(slot / 2) % order.length]!;
        const index = degree < 0 ? current.notes.length + degree : degree;
        const safeIndex = ((index % tones.length) + tones.length) % tones.length;
        emit(
          barStart + tick,
          [tones[safeIndex] ?? current.root + shift],
          velocity(slot % 8 === 0 ? 0.6 : 0.44),
          Math.round(TICKS_PER_STEP * 1.2),
        );
      }
      break;
    }

    case 'power': {
      const powerBeats = meter === '6/8' ? [0, 1.5] : barTicks >= 4 * beat ? [0, 2] : [0];
      for (const beatIndex of powerBeats) {
        const tick = Math.round(beatIndex * beat);
        if (tick >= barTicks) continue;
        const root = chords[segmentOf(tick)]!.bass + shift;
        emit(barStart + tick, [root, root + 7, root + 12], velocity(0.66), Math.round(beat * 1.2));
      }
      break;
    }

    case 'strum': {
      const strumBeats = meter === '6/8' ? [0.5, 2] : barTicks >= 4 * beat ? [1, 3] : [1];
      strumBeats.forEach((beatIndex, strokeIndex) => {
        const tick = Math.round(beatIndex * beat);
        if (tick >= barTicks) return;
        const segIndex = segmentOf(tick);
        const notes = segIndex === 0 ? chordNotes : voiceChord(chords[segIndex]!, globalBar + segIndex);
        const downstroke = strokeIndex % 2 === 0;
        const baseVel = velocity(downstroke ? 0.58 : 0.48);
        const velocities = notes.map((_, idx) => {
          const factor = downstroke
            ? 1 - idx * 0.04
            : 0.85 + (idx / Math.max(1, notes.length - 1)) * 0.15;
          return Number(clamp(baseVel * factor, 0.05, 1).toFixed(2));
        });
        emit(
          barStart + tick,
          notes,
          baseVel,
          Math.round(beat * 0.9),
          {
            velocities,
            expression: { strumMs: downstroke ? 16 : 22 },
          },
        );
      });
      break;
    }

    case 'lead':
    case 'counter': {
      const sectionIndex = Math.max(0, context.script.form.indexOf(section));
      const lastSection = context.script.form.length - 1;
      const development =
        sectionIndex === lastSection || energy >= 0.85
          ? 'octave_lift'
          : context.development[sectionIndex] ?? 'repeat';
      const motif = phraseMotif(developMotif(context.motif, development), globalBar);
      const [minPitch, maxPitch] = instrumentRange;
      const fit = (value: number): number => {
        let next = value;
        while (next > maxPitch) next -= 12;
        while (next < minPitch) next += 12;
        return Math.min(maxPitch, Math.max(minPitch, next));
      };

      if (pattern === 'counter') {
        // Call-and-response voice using rhythmic guide tones (3rd / 7th / 5th)
        // in lead gaps rather than a static root drone.
        const phraseRole = context.phrases[globalBar]?.role ?? 'statement';
        const third = chordNotes[1] ?? chord.notes[1] ?? chord.root + shift;
        const seventhOrFifth =
          chordNotes[3] ?? chordNotes[2] ?? chord.notes[2] ?? chord.root + shift;
        const anchor = chordNotes[0] ?? chord.root + shift;

        if (phraseRole === 'rest') {
          emit(
            barStart + Math.round(barTicks * 0.5),
            [fit(third)],
            velocity(0.38),
            Math.round(beat * 0.65),
            { expression: { vibratoDepth: 0.25 } },
          );
          emit(
            barStart + Math.round(barTicks * 0.75),
            [fit(seventhOrFifth)],
            velocity(0.34),
            Math.round(beat * 0.55),
          );
        } else if (phraseRole === 'response' || phraseRole === 'cadence') {
          emit(
            barStart + Math.round(barTicks * 0.375),
            [fit(third)],
            velocity(0.38),
            Math.round(beat * 0.85),
            { expression: { vibratoDepth: 0.25 } },
          );
          emit(
            barStart + Math.round(barTicks * 0.75),
            [fit(phraseRole === 'cadence' ? anchor : seventhOrFifth)],
            velocity(0.35),
            Math.round(beat * 0.75),
          );
        } else {
          emit(
            barStart,
            [fit(third)],
            velocity(0.4),
            Math.round(beat * 1.4),
            { expression: { vibratoDepth: 0.3 } },
          );
          if (barTicks >= 3 * beat) {
            emit(
              barStart + Math.round(barTicks * 0.625),
              [fit(seventhOrFifth)],
              velocity(0.33),
              Math.round(beat * 0.8),
            );
          }
        }
        break;
      }

      // Center lead octave inside the instrument's comfortable middle register.
      const centre = (minPitch + maxPitch) / 2 - 4 + shift;
      const rootPc = ((context.theory.rootMidi % 12) + 12) % 12;
      let leadRoot = Math.round((centre - rootPc) / 12) * 12 + rootPc;
      while (leadRoot < minPitch + 4 && leadRoot + 12 <= maxPitch - 7) leadRoot += 12;
      while (leadRoot > maxPitch - 7 && leadRoot - 12 >= minPitch + 4) leadRoot -= 12;
      leadRoot = clamp(leadRoot, minPitch, maxPitch);

      const slots = Math.max(4, Math.round(stepsPerBar / 2));
      const occupiedLead = new Set<number>();
      for (let slot = 0; slot < slots; slot += 1) {
        const strong = slot === 0 || slot === Math.floor(slots / 2);
        const chance = strong ? Math.max(0.5, density) : density * (0.55 + energy * 0.35);
        if (context.rng() > chance) continue;

        const motifIndex = slot % motif.degrees.length;
        const degree = motif.degrees[motifIndex] ?? 0;
        let pitch = snapToScale(
          leadRoot,
          context.theory.scale,
          degreeToMidiTheory(leadRoot, context.theory.scale, degree),
        );
        pitch = fit(pitch);

        const baseTick = slot * eighth;
        const activeChord = chords[segmentOf(baseTick)]!;
        if (strong) {
          pitch = snapToChordTone(pitch, activeChord.notes, minPitch, maxPitch);
        }

        // Occasional 16th-note anticipation before beat 3 inside the bar.
        const anticipate =
          strong &&
          slot > 0 &&
          energy >= 0.5 &&
          context.rng() < 0.28 &&
          !occupiedLead.has(baseTick - TICKS_PER_STEP);
        const noteTick = anticipate ? baseTick - TICKS_PER_STEP : baseTick;
        occupiedLead.add(noteTick);

        const gate = motif.rhythms[motifIndex] ?? 1;
        const durationTicks = Math.round(TICKS_PER_STEP * gate);
        const vel = velocity(strong ? 0.62 : 0.48);
        const expr: NoteExpression = {};
        if (durationTicks >= beat) expr.vibratoDepth = 0.28;
        if (strong && vel >= 0.6) expr.articulation = 'accent';
        else if (gate <= 1 && context.rng() < 0.35) expr.articulation = 'staccato';

        emit(
          barStart + noteTick,
          [pitch],
          vel,
          durationTicks,
          Object.keys(expr).length > 0 ? { expression: expr } : undefined,
        );
      }
      break;
    }

    default:
      break;
  }
}

/** Compile a validated-or-raw script into a complete through-composed project. */
export function compileSongScript(raw: unknown): CompileScriptResult {
  const { script, warnings } = validateSongScript(raw);
  const seed =
    script.seed ??
    seedFrom(`${script.title}:${script.key}:${script.form.map((section) => section.name).join(',')}`);
  const rng = createRng(seed);
  const performance: 'legacy' | 'v2' = script.performance ?? 'v2';
  const scale = (script.key ?? 'F_minor') as ScaleName;
  const theory = theoryForLegacyScale(scale);
  const meter = script.meter ?? '4/4';
  const barTicks = ticksPerBar(meter);
  const stepsPerBar = Math.round(barTicks / TICKS_PER_STEP);
  const songTicks = script.form.reduce((sum, section) => sum + section.bars, 0) * barTicks;
  const totalBars = Math.round(songTicks / barTicks);
  const style = script.style ? (STYLE_ALIASES[script.style] ?? (script.style as EnsembleId)) : null;
  const ensemble = style ? GENRE_ENSEMBLES[style] : undefined;
  const persona = style ? STYLE_PERSONA[style] ?? 'lofi' : 'lofi';
  const recipe = recipeForStyle(style ?? '');
  const grooveTemplate: GrooveTemplateId = style
    ? grooveTemplateForStyle(style)
    : (script.mix?.swing ?? 0) >= 0.2
      ? 'triplet_bounce'
      : 'straight';

  const context: Context = {
    script,
    style,
    progressionDef: {
      ...recipe.progression,
      seventh: script.harmony?.seventh === true,
    },
    theory,
    meter,
    barTicks,
    stepsPerBar,
    songTicks,
    chordsPerBar: script.harmony?.chordsPerBar ?? script.harmony?.harmonicRhythm ?? 1,
    progression: script.harmony?.progression ?? [0, 5, 3, 4],
    seventh: script.harmony?.seventh === true,
    ...(script.harmony?.slashBassDegree !== undefined
      ? { slashBassDegree: script.harmony.slashBassDegree }
      : {}),
    borrowedDegrees: script.harmony?.borrowedDegrees ?? [],
    motif: createMotif(seed >>> 0, { length: 5 }),
    development: motifPlan(script.form.length, seed + 1),
    phrases: phrasePlan(totalBars, seed + 2),
    voicing: new Map(),
    rng,
    warnings,
    chordSymbols: (script.harmony?.chords ?? [])
      .map((symbol) => parseChordSymbol(symbol))
      .filter((chord): chord is ParsedChord => chord !== null),
    partLines: new Map(
      script.parts.map((part) => {
        const instrument = getInstrument(part.instrumentId);
        const isDrum =
          part.role === 'drums' ||
          part.role === 'percussion' ||
          instrument?.category === 'drums' ||
          /kit|drum|perc/i.test(part.instrumentId);
        const parseLine = (value: string | undefined): NotationResult | undefined => {
          if (value === undefined) return undefined;
          const parsed = isDrum
            ? parseDrumPattern(value, { meter })
            : parseNoteLine(value, { meter });
          const firstError = firstNotationError(parsed);
          if (firstError) throw new ScriptError(`Part ${part.id}: ${firstError}`);
          return parsed;
        };
        return [
          part.id,
          {
            ...(part.score !== undefined ? { score: parseLine(part.score) } : {}),
            ...(part.answer !== undefined ? { answer: parseLine(part.answer) } : {}),
          },
        ];
      }),
    ),
  };

  let project = migrateProject(createSilentProject(), { persona, source: 'script' }).project;
  project = {
    ...project,
    title: script.title,
    musical: {
      ...project.musical,
      bpm: script.bpm ?? 110,
      timeSignature: meter,
      scale,
      key: keyTonic(scale),
      swing: script.mix?.swing ?? ensemble?.swing ?? 0,
      grooveTemplate,
      humanize: script.humanize ?? 0.35,
    },
    performance,
    acoustics: { ...ACOUSTIC_SPACES[script.mix?.space ?? ensemble?.acoustics ?? 'studio'] },
    master: {
      ...project.master,
      filterHz: script.mix?.filterHz ?? 14_000,
      drive: script.mix?.drive ?? 0.35,
      sidechain: script.mix?.sidechain ?? 0.3,
      transitions: script.mix?.transitions ?? true,
    },
  };

  // 1. Create the channels first so section casts can hold real channel ids.
  const channelByPart = new Map<string, string>();
  for (const part of script.parts) {
    const instrument = getInstrument(part.instrumentId)!;
    const before = new Set(project.tracks.map((channel) => channel.id));
    project = addTrackChannel(project, {
      role: part.role,
      name: part.name ?? instrument.name,
      instrumentId: instrument.instrumentId,
      volume: part.volume ?? 0.85,
      pan: part.pan ?? instrument.defaultPan,
      reverbSend: part.reverbSend ?? instrument.reverbSend,
      sidechainAmount: instrument.sidechainAmount,
    });
    const added = project.tracks.find((channel) => !before.has(channel.id));
    if (added) channelByPart.set(part.id, added.id);
  }

  // 2. Form → sections with real cast ids and energy automation.
  const partById = new Map(script.parts.map((part) => [part.id, part]));
  const sections: UniversalSection[] = script.form.map((section, index) => {
    const ids = (section.parts ?? script.parts.map((part) => part.id))
      .map((id) => channelByPart.get(id))
      .filter((id): id is string => Boolean(id));
    const energy = section.energy ?? 0.8;
    const built: UniversalSection = {
      id: `script-section-${index + 1}`,
      name: section.name,
      bars: section.bars,
      activeTrackIds: ids.length > 0 ? ids : [...channelByPart.values()],
      filterTargetHz: Math.round(4200 + energy * 12_000),
      driveTarget: Number((0.25 + energy * 0.35).toFixed(2)),
      // v3.3 — the block's authored energy is part of the document, so the
      // stage director does not have to guess it back from the filter.
      energy: Number(Math.max(0, Math.min(1, energy)).toFixed(2)),
    };
    return built;
  });

  // 3. Generate every part, bar by bar, only where its section cast admits it.
  const notesByPart = new Map<string, NoteEvent[]>();
  for (const part of script.parts) notesByPart.set(part.id, []);

  let barCursor = 0;
  script.form.forEach((section, sectionIndex) => {
    const cast = new Set(section.parts ?? script.parts.map((part) => part.id));
    for (let bar = 0; bar < section.bars; bar += 1) {
      const globalBar = barCursor + bar;
      const barStart = globalBar * barTicks;
      const chord = chordAt(context, globalBar, section);
      for (const part of script.parts) {
        if (!cast.has(part.id)) continue;
        // v3.18: in performance v2 every part rolls from its own stream, so
        // editing or reordering one part never perturbs another lane.
        if (performance === 'v2') context.rng = partRng(seed, part.id, globalBar);
        const list = notesByPart.get(part.id)!;
        const lines = context.partLines.get(part.id);
        if (lines && (lines.score || lines.answer)) {
          let line: NotationResult;
          let localBar: number;
          if (lines.score && lines.answer) {
            // Call-and-response: two bars of call, two bars of answer.
            const phraseBar = globalBar % 4;
            if (phraseBar < 2) {
              line = lines.score;
              localBar = phraseBar % Math.max(1, lines.score.bars);
            } else {
              line = lines.answer;
              localBar = (phraseBar - 2) % Math.max(1, lines.answer.bars);
            }
          } else if (lines.score) {
            line = lines.score;
            localBar = globalBar % Math.max(1, lines.score.bars);
          } else {
            line = lines.answer!;
            localBar = globalBar % Math.max(1, line.bars);
          }
          const lineBars = Math.max(1, line.bars);
          const longest = Math.max(lines.score?.bars ?? 0, lines.answer?.bars ?? 0);
          if (bar === 0 && longest > section.bars) {
            warnings.push({
              field: `parts.${part.id}`,
              message: `Score spans ${longest} bar(s) but section "${section.name}" holds ${section.bars} — extra bars are trimmed.`,
            });
          }
          const sourceBar = Math.min(lineBars - 1, localBar);
          const startTick = sourceBar * barTicks;
          const endTick = startTick + barTicks;
          for (const event of line.events) {
            if (event.tick < startTick || event.tick >= endTick) continue;
            list.push({
              id: `script-${part.id}-${sectionIndex}-${bar}-${list.length}`,
              tick: barStart + (event.tick - startTick),
              pitch: [...event.pitch],
              velocity: [...event.velocity],
              durationTicks: Math.max(TICKS_PER_STEP, Math.round(event.durationTicks)),
              ...(event.glide ? { glide: true } : {}),
              ...(event.expression ? { expression: { ...event.expression } } : {}),
            });
          }
          continue;
        }
        generatePartBar(
          context,
          part,
          chord,
          globalBar,
          barStart,
          section,
          (tick, pitches, vel, durationTicks, emitOptions) => {
            const velocities =
              emitOptions?.velocities && emitOptions.velocities.length === pitches.length
                ? emitOptions.velocities
                : pitches.map((_, index) => clamp(vel - index * 0.015, 0.05, 1));
            list.push({
              id: `script-${part.id}-${sectionIndex}-${bar}-${list.length}`,
              tick,
              pitch: [...pitches],
              velocity: velocities,
              durationTicks: Math.max(TICKS_PER_STEP, Math.round(durationTicks)),
              ...(emitOptions?.glide ? { glide: true } : {}),
              ...(emitOptions?.expression ? { expression: { ...emitOptions.expression } } : {}),
            });
          },
          sectionIndex > 0 && bar === 0,
        );
      }
    }
    barCursor += section.bars;
  });

  // 4. Groove-aware section-boundary turnaround fills on kit parts.
  script.form.slice(0, -1).forEach((section, sectionIndex) => {
    let startBar = 0;
    for (let index = 0; index < sectionIndex; index += 1) startBar += script.form[index]!.bars;
    const fillEnd = (startBar + section.bars) * barTicks;
    const fillStart = fillEnd - TICKS_PER_QUARTER;
    const cast = new Set(section.parts ?? script.parts.map((part) => part.id));
    for (const part of script.parts) {
      if (part.role !== 'drums' || !cast.has(part.id)) continue;
      if (!/kit|drum/i.test(part.instrumentId)) continue;
      const list = notesByPart.get(part.id)!;
      const groove = style
        ? recipe.groove
        : part.pattern === 'shuffle'
          ? getGroove('swing_ride')
          : part.pattern === 'four_on_floor'
            ? getGroove('four_floor')
            : part.pattern === 'breakbeat'
              ? getGroove('trap_rolls')
              : getGroove('backbeat');
      const kicks = new Set<number>();
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const note = list[i]!;
        const grid = Math.round(note.tick / TICKS_PER_STEP) * TICKS_PER_STEP;
        if (grid < fillStart || grid >= fillEnd) continue;
        if (drumVoiceForPitch(note.pitch[0] ?? 36) === 'kick') kicks.add(grid);
        else list.splice(i, 1);
      }
      turnaround(groove, sectionIndex).forEach((pitch, hit) => {
        const tick = fillStart + hit * TICKS_PER_STEP;
        if (!pitch || tick >= fillEnd || (pitch === 36 && kicks.has(tick))) return;
        list.push({
          id: `script-fill-${sectionIndex}-${hit}-${part.id}`,
          tick,
          pitch: [pitch],
          velocity: [Number(clamp((groove.swing > 0 ? 0.38 : 0.54) + hit * 0.08, 0.05, 1).toFixed(2))],
          durationTicks: Math.round(TICKS_PER_STEP * 0.8),
        });
      });
    }
  });

  // 4b. Section variation transforms (call/answer/invert/octave/displace/thin).
  let rangeCursor = 0;
  const sectionRanges = script.form.map((section) => {
    const range = { start: rangeCursor * barTicks, end: (rangeCursor + section.bars) * barTicks };
    rangeCursor += section.bars;
    return range;
  });
  script.form.forEach((section, sectionIndex) => {
    const variation: SectionVariation | undefined =
      section.answer === true ? 'answer' : section.variation;
    if (!variation || variation === 'repeat') return;
    const range = sectionRanges[sectionIndex]!;
    const previous = sectionRanges[sectionIndex - 1];
    const cast = new Set(section.parts ?? script.parts.map((part) => part.id));
    for (const part of script.parts) {
      if (!cast.has(part.id)) continue;
      const list = notesByPart.get(part.id)!;
      const inside = list.filter((note) => note.tick >= range.start && note.tick < range.end);
      if (inside.length === 0) continue;
      const isDrums = part.role === 'drums' || part.role === 'percussion';
      const isBass = part.role === 'bass';
      const instrument = getInstrument(part.instrumentId);
      const options = {
        scale,
        barTicks,
        startTick: range.start,
        spanTicks: Math.max(barTicks, range.end - range.start),
        range: instrument?.noteRange,
      };
      const prefix = `var-${part.id}-${sectionIndex}`;
      let transformed: NoteEvent[];
      if (variation === 'answer') {
        const previousNotes = previous
          ? list
              .filter((note) => note.tick >= previous.start && note.tick < previous.end)
              .map((note) => ({ ...note, tick: note.tick - previous.start + range.start }))
          : [];
        const source = previousNotes.length > 0 ? previousNotes : inside;
        transformed = isDrums
          ? varyDrums(source, { ...options, idPrefix: prefix })
          : isBass
            ? varyBassline(source, { ...options, degreeShift: 1, idPrefix: prefix })
            : answerPhrase(source, { ...options, degreeShift: 1, idPrefix: prefix });
      } else if (isDrums) {
        transformed = varyDrums(inside, { ...options, idPrefix: prefix });
      } else if (isBass && variation !== 'thin') {
        transformed = varyBassline(inside, { ...options, degreeShift: 2, idPrefix: prefix });
      } else {
        transformed = varyLane(inside, variation, { ...options, idPrefix: prefix });
      }
      notesByPart.set(part.id, [
        ...list.filter((note) => !(note.tick >= range.start && note.tick < range.end)),
        ...transformed,
      ]);
    }
  });

  // 5. Humanise via expression.microOffset (preserving step/bar grid), sort and clamp every part.
  const humanize = script.humanize ?? 0.35;
  const tracks = project.tracks.map((channel) => {
    const entry = [...channelByPart.entries()].find(([, id]) => id === channel.id);
    if (!entry) return channel;
    const part = partById.get(entry[0])!;
    const instrument = getInstrument(part.instrumentId)!;
    const [min, max] = instrument.noteRange;
    let clamped = 0;
    const notes = (notesByPart.get(part.id) ?? [])
      .map((note) => {
        const microDelta =
          part.role === 'drums'
            ? 0
            : performance === 'v2'
              ? bellJitter(seed, part.id, Math.floor(note.tick / barTicks), note.tick, 11) *
                humanize *
                0.05
              : (context.rng() - 0.5) * humanize * 0.1;
        const nextMicro = Number(
          clamp((note.expression?.microOffset ?? 0) + microDelta, -0.4, 0.4).toFixed(3),
        );
        const pitch = note.pitch.map((value) => {
          const next = clamp(value, min, max);
          if (next !== value) clamped += 1;
          return next;
        });
        const nextExpression: NoteExpression = {
          ...(note.expression ?? {}),
          ...(Math.abs(nextMicro) >= 0.005 ? { microOffset: nextMicro } : {}),
        };
        return {
          ...note,
          pitch,
          velocity: note.velocity.map((value, index) =>
            Number(
              clamp(
                value +
                  (performance === 'v2'
                    ? bellJitter(
                        seed,
                        part.id,
                        Math.floor(note.tick / barTicks),
                        note.tick,
                        20 + index,
                      ) * humanize * 0.04
                    : (context.rng() - 0.5) * humanize * 0.08),
                0.05,
                1,
              ).toFixed(2),
            ),
          ),
          ...(Object.keys(nextExpression).length > 0 ? { expression: nextExpression } : {}),
        };
      })
      .sort((a, b) => a.tick - b.tick);
    if (clamped > 0) {
      warnings.push({
        field: `parts.${part.id}`,
        message: `Moved ${clamped} notes inside ${instrument.name}'s playable range.`,
      });
    }
    return { ...channel, notes, loopTicks: Math.max(barTicks, songTicks) };
  });

  project = {
    ...project,
    performance,
    sections,
    tracks,
    automation: buildArrangementAutomation(sections),
    id: `song-script-${seed.toString(36)}-${(script.id ?? script.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
    metadata: {
      ...project.metadata,
      ...(style ? { style } : {}),
      updatedAt: project.metadata.createdAt,
    },
  };

  // v3.1 — SongScript compilation runs the same v2.6 progression/groove/phrase/
  // energy/humanize pass as `composeSong`, so a script and a brief share one
  // engine. The pass is seeded, so compilation stays deterministic.
  project = refineComposedProject(project, style ?? '', seed);
  if (script.reference) {
    project = applyReferenceGuide(project, script.reference).project;
  }

  const stats = sectionStats(project);
  const notes = stats.reduce((sum, section) => sum + section.notes, 0);
  const secondsPerBar = (barTicks / TICKS_PER_QUARTER) * (60 / (script.bpm ?? 110));

  return {
    project,
    script,
    seed,
    warnings,
    summary: {
      title: project.title,
      style: style ?? null,
      persona,
      bpm: script.bpm ?? 110,
      timeSignature: meter,
      scale,
      key: SCALES[scale].rootLabel,
      bars: totalBars,
      durationSec: Number((totalBars * secondsPerBar).toFixed(3)),
      notes,
      notesPerBar: Number((notes / Math.max(1, totalBars)).toFixed(2)),
      sections: stats,
      tracks: project.tracks
        .filter((channel) => !channel.legacyTrackId)
        .map((channel) => ({
          name: channel.name,
          instrumentId: channel.instrumentId,
          role: channel.role,
          notes: channel.notes.length,
        })),
    },
  };
}

/** Used by tools, docs and MCP discovery. */
export const SONG_SCRIPT_SCHEMA = {
  title: 'string (required)',
  style: 'optional ensemble alias: jazz, orchestral, opera, ballad, lofi, phonk, trap, rock, metal, pop, house, blues, world',
  bpm: 'number 60–200 (default 110)',
  meter: ['4/4', '3/4', '6/8'],
  key: 'any of the 96 keys (root_mode: 12 roots × 8 modes) or an alias like "A minor"',
  seed: 'number — same script + seed = identical project',
  form: 'ScriptSection[] — { name, bars 1–64, energy 0–1, parts?: partId[], progression?: degrees[], why?: string }',
  harmony: '{ progression: degrees[], chordsPerBar: 1|2|4 (or harmonicRhythm: 1|2), seventh: boolean, slashBassDegree: 0–13, borrowed: boolean, borrowedDegrees: degrees[] }',
  parts:
    'ScriptPart[] — { id, role, instrumentId, pattern, octave −2…2, density 0.1–1, volume, pan, reverbSend, score?, answer? }',
  notation:
    'optional part.score / part.answer — note line "C4:2 D4 E4! | G4> A4", drum grid "k - h k | s - h k", or harmony.chords ["Cmaj9", "Am7", "F#m7b5", "G/B"]',
  patterns: PATTERNS,
  mix: '{ space, filterHz, drive, sidechain, swing }',
  spaces: Object.keys(ACOUSTIC_SPACES),
  humanize: 'number 0–1 (default 0.35)',
  performance: ['legacy', 'v2'],
  notes: 'free-text intent',
} as const;

/** A complete, compilable example used by docs, tests and `deck script`. */
export const EXAMPLE_SCRIPT: SongScript = {
  id: 'rock-signal',
  title: 'SIGNAL FIRE',
  style: 'rock',
  bpm: 132,
  meter: '4/4',
  key: 'F',
  seed: 2027,
  notes: 'Driving rock with a verse that holds back, a chorus lift and a guitar solo.',
  harmony: { progression: [0, 5, 3, 4], chordsPerBar: 1, seventh: false },
  form: [
    { name: 'Verse', bars: 8, energy: 0.55, parts: ['guitar', 'bass', 'kit'] },
    { name: 'Chorus', bars: 8, energy: 0.9, parts: ['guitar', 'bass', 'organ', 'kit', 'lead'] },
    { name: 'Solo', bars: 8, energy: 0.8, parts: ['guitar', 'organ', 'kit', 'lead'] },
    { name: 'Outro', bars: 8, energy: 0.7, parts: ['guitar', 'bass', 'organ', 'kit'] },
  ],
  parts: [
    { id: 'guitar', name: 'RHYTHM GUITAR', role: 'guitars', instrumentId: 'distortion_guitar', pattern: 'power', octave: 0 },
    { id: 'bass', name: 'BASS', role: 'bass', instrumentId: 'pick_bass', pattern: 'eighths', octave: -1 },
    { id: 'organ', name: 'ORGAN', role: 'keys', instrumentId: 'rock_organ', pattern: 'comp', octave: 0 },
    { id: 'kit', name: 'DRUMS', role: 'drums', instrumentId: 'rock_kit', pattern: 'kick_snare', density: 0.85 },
    { id: 'lead', name: 'LEAD GUITAR', role: 'melody', instrumentId: 'distortion_guitar', pattern: 'lead', octave: 0, density: 0.7 },
  ],
  mix: { space: 'studio', filterHz: 14_000, drive: 0.5, sidechain: 0.25, swing: 0 },
  humanize: 0.4,
};
