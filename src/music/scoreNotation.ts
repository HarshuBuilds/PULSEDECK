/**
 * PulseDeck — expressive score notation (agentic Phase 2).
 *
 * One compact, validated string per part:
 *
 *   notes   "C4:2 D4 E4! F4? | G4> A4:2 Bb4:2~ C5:3 . . . ."
 *   drums   "k - h k | s - h k! | h h h h | s - h -"
 *   chords  "Cmaj9 | Am7 | F#m7b5 | G/B"
 *
 * Pure and deterministic (no DOM / Web Audio). Every token maps to the same
 * `NoteEvent` fields the rest of PulseDeck uses, so a parsed line is exactly a
 * hand-built event array — and mistakes report the bar, token index and column.
 */

import { voiceLeadChord, type ChordQuality } from './theory';
import { SCALES } from './scales';
import type { ScaleName } from '../types/studio';
import {
  DRUM_MIDI,
  TICKS_PER_STEP,
  createNoteEvent,
  ticksPerBar,
  type DrumVoice,
  type NoteEvent,
  type NoteExpression,
  type TimeSignature,
} from '../types/universal';

export const NOTATION_MAX_LENGTH = 4000;
export const NOTATION_MAX_TOKENS = 512;
export const NOTATION_ACCENT = 1.15;
export const NOTATION_GHOST = 0.34;

export interface NotationError {
  message: string;
  /** 1-based bar the token sits in. */
  bar: number;
  /** 0-based token index in the line. */
  tokenIndex: number;
  /** Character offset in the input string. */
  column: number;
  token: string;
}

export interface NotationEvent {
  tick: number;
  pitch: number[];
  velocity: number[];
  durationTicks: number;
  glide?: boolean;
  expression?: NoteExpression;
}

export interface NotationResult {
  events: NotationEvent[];
  errors: NotationError[];
  warnings: string[];
  /** Number of bars the parsed line spans (rounded up). */
  bars: number;
  totalTicks: number;
  ticksPerBar: number;
}

export interface NotationOptions {
  meter?: TimeSignature;
  /** Base velocity before accent/ghost modifiers. Default 0.8. */
  velocity?: number;
}

export interface ToNoteEventOptions {
  idPrefix?: string;
  /** Loop length used to wrap ticks; defaults to the parsed length. */
  loopTicks?: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const PITCH_CLASS: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/** Parse one scientific pitch name (`C4`, `F#3`, `Bb5`) to MIDI, or null. */
export function parsePitchName(token: string): number | null {
  const match = /^([A-Ga-g])([#b♯♭]?)(-?\d{1,2})$/.exec(token.trim());
  if (!match) return null;
  const letter = match[1]!.toUpperCase();
  const accidental = match[2] ?? '';
  const octave = Number(match[3]);
  if (!Number.isFinite(octave) || octave < -1 || octave > 9) return null;
  const offset = accidental === '#' || accidental === '♯' ? 1 : accidental === 'b' || accidental === '♭' ? -1 : 0;
  const midi = (octave + 1) * 12 + (PITCH_CLASS[letter] ?? 0) + offset;
  if (midi < 0 || midi > 127) return null;
  return midi;
}

interface TokenSpan {
  token: string;
  index: number;
  column: number;
}

function tokenize(line: string): TokenSpan[] {
  const tokens: TokenSpan[] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    tokens.push({ token: match[0], index: tokens.length, column: match.index });
  }
  return tokens;
}

function errorAt(
  errors: NotationError[],
  message: string,
  bar: number,
  span: TokenSpan,
): void {
  errors.push({
    message: `Bar ${bar}, token ${span.index + 1} "${span.token}" (col ${span.column + 1}): ${message}`,
    bar,
    tokenIndex: span.index,
    column: span.column,
    token: span.token,
  });
}

function parsePitchList(raw: string, errors: NotationError[], bar: number, span: TokenSpan): number[] | null {
  const parts = raw.split('+');
  if (parts.length === 0 || parts.length > 8) {
    errorAt(errors, 'a chord may carry 1–8 pitches separated by "+".', bar, span);
    return null;
  }
  const pitches: number[] = [];
  for (const part of parts) {
    const midi = parsePitchName(part);
    if (midi === null) {
      errorAt(errors, `"${part}" is not a pitch name like C4, F#3 or Bb5.`, bar, span);
      return null;
    }
    if (!pitches.includes(midi)) pitches.push(midi);
  }
  return pitches;
}

interface ParsedModifiers {
  base: string;
  accent: boolean;
  ghost: boolean;
  legato: boolean;
  ornament: boolean;
  tie: boolean;
  holdSteps: number | null;
  error?: string;
}

function parseModifiers(token: string): ParsedModifiers {
  const result: ParsedModifiers = {
    base: token,
    accent: false,
    ghost: false,
    legato: false,
    ornament: false,
    tie: false,
    holdSteps: null,
  };

  let rest = token;
  // Modifiers are suffix flags and an optional `:N` hold, in any order.
  for (let guard = 0; guard < 12 && rest.length > 0; guard += 1) {
    const hold = /:(\d{1,3})$/.exec(rest);
    if (hold) {
      const steps = Number(hold[1]);
      if (!Number.isFinite(steps) || steps < 1 || steps > 64) {
        result.error = 'hold length must be 1–64 steps.';
        return result;
      }
      result.holdSteps = steps;
      rest = rest.slice(0, hold.index);
      continue;
    }
    const last = rest[rest.length - 1];
    if (last === '!') {
      result.accent = true;
      rest = rest.slice(0, -1);
      continue;
    }
    if (last === '?') {
      result.ghost = true;
      rest = rest.slice(0, -1);
      continue;
    }
    if (last === '>') {
      result.legato = true;
      rest = rest.slice(0, -1);
      continue;
    }
    if (last === '/') {
      result.ornament = true;
      rest = rest.slice(0, -1);
      continue;
    }
    if (last === '~') {
      result.tie = true;
      rest = rest.slice(0, -1);
      continue;
    }
    break;
  }

  if (result.accent && result.ghost) {
    result.error = 'accent "!" and ghost "?" cannot both apply to one token.';
  }
  result.base = rest;
  return result;
}

/**
 * Parse a note line into `NotationEvent`s.
 *
 * Tokens (whitespace separated, `|` closes a bar):
 *   C4 / F#3 / Bb5   pitch           |  . or _    rest
 *   C5+E5            dyad/chord      |  ~         sustain previous note (+1 step)
 *   :N               hold N steps    |  /         32nd ornament (half a step)
 *   !  accent (×1.15)  ?  ghost (×0.34)  >  legato/glide into next note
 */
export function parseNoteLine(input: string, options: NotationOptions = {}): NotationResult {
  const meter = options.meter ?? '4/4';
  const ticksPerBarValue = ticksPerBar(meter);
  const baseVelocity = clamp(options.velocity ?? 0.8, 0.05, 1);
  const errors: NotationError[] = [];
  const warnings: string[] = [];
  const events: NotationEvent[] = [];
  const line = typeof input === 'string' ? input : '';
  const source = line.length > NOTATION_MAX_LENGTH ? line.slice(0, NOTATION_MAX_LENGTH) : line;
  if (line.length > NOTATION_MAX_LENGTH) {
    warnings.push(`Line clipped to ${NOTATION_MAX_LENGTH} characters.`);
  }

  const spans = tokenize(source).slice(0, NOTATION_MAX_TOKENS);
  if (tokenize(source).length > NOTATION_MAX_TOKENS) {
    warnings.push(`Only the first ${NOTATION_MAX_TOKENS} tokens were parsed.`);
  }

  let cursor = 0;
  let pendingLegato = false;
  let lastPitched: NotationEvent | null = null;

  for (const span of spans) {
    const bar = Math.floor(cursor / ticksPerBarValue) + 1;
    const token = span.token;

    if (token === '|') {
      const boundary = Math.ceil((cursor + 1) / ticksPerBarValue) * ticksPerBarValue;
      if (cursor % ticksPerBarValue !== 0) {
        warnings.push(`Bar ${bar}: pad to the bar line (${(boundary - cursor) / TICKS_PER_STEP} step(s)).`);
        cursor = boundary;
      }
      pendingLegato = false;
      continue;
    }

    const mods = parseModifiers(token);
    if (mods.error) {
      errorAt(errors, mods.error, bar, span);
      continue;
    }
    const base = mods.base;

    if (base === '~') {
      const steps = mods.holdSteps ?? 1;
      const addTicks = steps * TICKS_PER_STEP;
      if (!lastPitched || lastPitched.tick + lastPitched.durationTicks !== cursor) {
        warnings.push(`Bar ${bar}: "~" has no note to sustain — skipped.`);
        cursor += addTicks;
        continue;
      }
      lastPitched.durationTicks += addTicks;
      cursor += addTicks;
      continue;
    }

    let durationTicks = (mods.holdSteps ?? 1) * TICKS_PER_STEP;
    if (mods.ornament) durationTicks = Math.max(1, Math.round(durationTicks / 2));
    if (mods.tie) durationTicks += TICKS_PER_STEP;

    if (cursor >= ticksPerBarValue * 256) {
      errorAt(errors, 'score exceeds 256 bars.', bar, span);
      break;
    }
    if (Math.floor(cursor / ticksPerBarValue) + 1 !== bar) {
      errorAt(errors, 'token crosses a bar line — split it with "|".', bar, span);
    }
    if (Math.floor((cursor + durationTicks - 1) / ticksPerBarValue) + 1 > bar) {
      errorAt(errors, 'token overflows the bar — shorten the hold or add "|".', bar, span);
    }

    if (base === '.' || base === '_') {
      cursor += durationTicks;
      pendingLegato = false;
      lastPitched = null;
      continue;
    }

    const pitches = parsePitchList(base, errors, bar, span);
    if (!pitches) {
      cursor += durationTicks;
      continue;
    }

    let velocity = baseVelocity;
    if (mods.accent) velocity *= NOTATION_ACCENT;
    if (mods.ghost) velocity *= NOTATION_GHOST;
    velocity = Number(clamp(velocity, 0.05, 1).toFixed(3));

    const expression: NoteExpression = {};
    if (mods.accent) expression.articulation = 'accent';
    if (mods.ghost) expression.articulation = 'ghost';
    if (pendingLegato && !expression.articulation) expression.articulation = 'legato';

    const event: NotationEvent = {
      tick: cursor,
      pitch: pitches,
      velocity: pitches.map(() => velocity),
      durationTicks,
      ...(pendingLegato ? { glide: true } : {}),
      ...(Object.keys(expression).length > 0 ? { expression } : {}),
    };
    events.push(event);
    lastPitched = event;
    cursor += durationTicks;
    pendingLegato = mods.legato;
  }

  if (pendingLegato) {
    warnings.push('Trailing legato ">" has no next note.');
  }

  return {
    events,
    errors,
    warnings,
    bars: cursor > 0 ? Math.ceil(cursor / ticksPerBarValue) : 0,
    totalTicks: cursor,
    ticksPerBar: ticksPerBarValue,
  };
}

/* ------------------------------------------------------------------ *
 * Drum alphabet
 * ------------------------------------------------------------------ */

/**
 * Documented PulseDeck drum alphabet. Every letter is one 16th step:
 *   k kick · r rim · s snare · t tom · h closed hat · o open hat ·
 *   c crash · y ride · - or . rest
 * Suffix `!` accents and `?` ghosts the hit; `|` closes the bar.
 */
export const DRUM_ALPHABET: Record<string, DrumVoice> = {
  k: 'kick',
  r: 'rim',
  s: 'snare',
  t: 'tom',
  h: 'closedHat',
  o: 'openHat',
  c: 'crash',
  y: 'ride',
};

const DRUM_KEYS: Record<string, string> = {
  k: 'k',
  r: 'r',
  s: 's',
  t: 't',
  h: 'h',
  o: 'o',
  c: 'c',
  y: 'y',
};
const DRUM_LEGEND = Object.keys(DRUM_ALPHABET).join(', ');

/** Parse a compact drum pattern string into drum `NoteEvent`s. */
export function parseDrumPattern(input: string, options: NotationOptions = {}): NotationResult {
  const meter = options.meter ?? '4/4';
  const barTicks = ticksPerBar(meter);
  const baseVelocity = clamp(options.velocity ?? 0.8, 0.05, 1);
  const errors: NotationError[] = [];
  const warnings: string[] = [];
  const events: NotationEvent[] = [];
  const source = typeof input === 'string' ? input : '';
  const line = source.length > NOTATION_MAX_LENGTH ? source.slice(0, NOTATION_MAX_LENGTH) : source;

  let cursor = 0;
  let tokenIndex = 0;
  for (let column = 0; column < line.length; column += 1) {
    const ch = line[column]!;
    if (/\s/.test(ch)) continue;
    const span: TokenSpan = { token: ch, index: tokenIndex, column };
    const bar = Math.floor(cursor / barTicks) + 1;

    if (ch === '|') {
      const boundary = Math.ceil((cursor + 1) / barTicks) * barTicks;
      if (cursor % barTicks !== 0) {
        warnings.push(`Bar ${bar}: pad to the bar line.`);
        cursor = boundary;
      }
      tokenIndex += 1;
      continue;
    }

    let accent = false;
    let ghost = false;
    let symbol = ch;
    // Look ahead for one modifier (`!` or `?`) attached to this step.
    const next = line[column + 1];
    if (next === '!' || next === '?') {
      if (next === '!') accent = true;
      else ghost = true;
      column += 1;
    }

    if (symbol === '-' || symbol === '.') {
      cursor += TICKS_PER_STEP;
      tokenIndex += 1;
      continue;
    }
    const voice = DRUM_ALPHABET[symbol] ?? DRUM_ALPHABET[DRUM_KEYS[symbol] ?? ''];
    if (!voice) {
      errorAt(errors, `unknown drum symbol "${symbol}" — use ${DRUM_LEGEND}, - or .`, bar, span);
      cursor += TICKS_PER_STEP;
      tokenIndex += 1;
      continue;
    }
    if (accent && ghost) {
      errorAt(errors, 'accent "!" and ghost "?" cannot both apply.', bar, span);
    }
    if (cursor >= barTicks * 256) {
      errorAt(errors, 'pattern exceeds 256 bars.', bar, span);
      break;
    }
    let velocity = baseVelocity;
    if (accent) velocity *= NOTATION_ACCENT;
    if (ghost) velocity *= NOTATION_GHOST;
    velocity = Number(clamp(velocity, 0.05, 1).toFixed(3));
    const expression: NoteExpression = {};
    if (accent) expression.articulation = 'accent';
    if (ghost) expression.articulation = 'ghost';
    events.push({
      tick: cursor,
      pitch: [DRUM_MIDI[voice]],
      velocity: [velocity],
      durationTicks: Math.round(TICKS_PER_STEP * 0.85),
      ...(Object.keys(expression).length > 0 ? { expression } : {}),
    });
    cursor += TICKS_PER_STEP;
    tokenIndex += 1;
  }

  return {
    events,
    errors,
    warnings,
    bars: cursor > 0 ? Math.ceil(cursor / barTicks) : 0,
    totalTicks: cursor,
    ticksPerBar: barTicks,
  };
}

/* ------------------------------------------------------------------ *
 * Chord symbols
 * ------------------------------------------------------------------ */

export type NotationChordQuality = ChordQuality | 'half_diminished' | 'major6' | 'minor6' | 'dominant9';

interface SymbolQualityDefinition {
  quality: NotationChordQuality;
  intervals: number[];
}

/** Suffix → intervals; longer suffixes are matched first. */
const CHORD_SUFFIXES: Array<[string, SymbolQualityDefinition]> = [
  ['min7b5', { quality: 'half_diminished', intervals: [0, 3, 6, 10] }],
  ['maj9', { quality: 'major9', intervals: [0, 4, 7, 11, 14] }],
  ['maj7', { quality: 'major7', intervals: [0, 4, 7, 11] }],
  ['min7', { quality: 'minor7', intervals: [0, 3, 7, 10] }],
  ['min9', { quality: 'minor9', intervals: [0, 3, 7, 10, 14] }],
  ['min6', { quality: 'minor6', intervals: [0, 3, 7, 9] }],
  ['dim7', { quality: 'diminished7', intervals: [0, 3, 6, 9] }],
  ['sus2', { quality: 'sus2', intervals: [0, 2, 7] }],
  ['sus4', { quality: 'sus4', intervals: [0, 5, 7] }],
  ['add9', { quality: 'add9', intervals: [0, 4, 7, 14] }],
  ['m7b5', { quality: 'half_diminished', intervals: [0, 3, 6, 10] }],
  ['maj', { quality: 'major', intervals: [0, 4, 7] }],
  ['min', { quality: 'minor', intervals: [0, 3, 7] }],
  ['dim', { quality: 'diminished', intervals: [0, 3, 6] }],
  ['aug', { quality: 'augmented', intervals: [0, 4, 8] }],
  ['M7', { quality: 'major7', intervals: [0, 4, 7, 11] }],
  ['m9', { quality: 'minor9', intervals: [0, 3, 7, 10, 14] }],
  ['m7', { quality: 'minor7', intervals: [0, 3, 7, 10] }],
  ['m6', { quality: 'minor6', intervals: [0, 3, 7, 9] }],
  ['9', { quality: 'dominant9', intervals: [0, 4, 7, 10, 14] }],
  ['7', { quality: 'dominant7', intervals: [0, 4, 7, 10] }],
  ['6', { quality: 'major6', intervals: [0, 4, 7, 9] }],
  ['5', { quality: 'power', intervals: [0, 7, 12] }],
  ['+', { quality: 'augmented', intervals: [0, 4, 8] }],
  ['m', { quality: 'minor', intervals: [0, 3, 7] }],
  ['', { quality: 'major', intervals: [0, 4, 7] }],
];

const PC_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

function pitchClassOf(letter: string, accidental: string): number | null {
  const base = PITCH_CLASS[letter.toUpperCase()];
  if (base === undefined) return null;
  const shift = accidental === '#' || accidental === '♯' ? 1 : accidental === 'b' || accidental === '♭' ? -1 : 0;
  return ((base + shift) % 12 + 12) % 12;
}

export interface ParsedChord {
  symbol: string;
  /** 0 = C … 11 = B. */
  rootPc: number;
  rootName: string;
  quality: NotationChordQuality;
  intervals: number[];
  /** Bass pitch class (same as root unless a slash bass was given). */
  bassPc: number;
  bassName: string;
  /** 0 for root position, else the inversion index (1-based). */
  inversion: number;
  hasSlashBass: boolean;
}

/** Parse a chord symbol (`Cmaj9`, `Bm7`, `F#m7b5`, `G/B`) or return null. */
export function parseChordSymbol(symbol: string): ParsedChord | null {
  const text = symbol.trim();
  if (!text || text.length > 24) return null;
  const rootMatch = /^([A-Ga-g])([#b♯♭]?)(.*)$/.exec(text);
  if (!rootMatch) return null;
  const rootPc = pitchClassOf(rootMatch[1]!, rootMatch[2] ?? '');
  if (rootPc === null) return null;
  let suffix = rootMatch[3] ?? '';
  let bassPc = rootPc;
  let bassName = PC_NAMES[rootPc]!;
  let hasSlashBass = false;

  const slash = suffix.lastIndexOf('/');
  if (slash >= 0) {
    const bassText = suffix.slice(slash + 1);
    suffix = suffix.slice(0, slash);
    const bassMatch = /^([A-Ga-g])([#b♯♭]?)$/.exec(bassText);
    if (!bassMatch) return null;
    const parsedBass = pitchClassOf(bassMatch[1]!, bassMatch[2] ?? '');
    if (parsedBass === null) return null;
    bassPc = parsedBass;
    bassName = PC_NAMES[bassPc]!;
    hasSlashBass = true;
  }

  // Match longest-first; the empty suffix (major) is the last table entry.
  for (const [token, definition] of CHORD_SUFFIXES) {
    if (suffix === token) {
      const intervals = definition.intervals.slice();
      let inversion = 0;
      if (hasSlashBass && bassPc !== rootPc) {
        const pcs = intervals.map((interval) => (((rootPc + interval) % 12) + 12) % 12);
        const index = pcs.indexOf(bassPc);
        inversion = index > 0 ? index : 0;
      }
      return {
        symbol: text,
        rootPc,
        rootName: PC_NAMES[rootPc]!,
        quality: definition.quality,
        intervals,
        bassPc,
        bassName,
        inversion,
        hasSlashBass,
      };
    }
  }
  return null;
}

/** MIDI root for a chord symbol in the given octave (C4 = 60 by default). */
export function chordSymbolRootMidi(chord: ParsedChord, octave = 4): number {
  return (octave + 1) * 12 + chord.rootPc;
}

/**
 * Realise a parsed chord as MIDI notes: close voicing from `rootMidi` (or the
 * root's octave), with the slash bass placed below when requested.
 */
export function chordSymbolNotes(
  chord: ParsedChord,
  options: { octave?: number; rootMidi?: number; includeBass?: boolean } = {},
): number[] {
  const rootMidi =
    options.rootMidi ?? chordSymbolRootMidi(chord, options.octave ?? 4);
  const notes = chord.intervals.map((interval) => rootMidi + interval);
  if (chord.hasSlashBass) {
    // Slash voicing: the bass note sits below the chord's root-position tones.
    if (options.includeBass !== false) {
      let bass = (options.octave ?? 4) * 12 + chord.bassPc;
      while (bass >= Math.min(...notes)) bass -= 12;
      notes.unshift(bass);
    }
  } else {
    const inversion = chord.inversion % Math.max(1, notes.length);
    // Apply the inversion: lift the lowest tones an octave.
    for (let turn = 0; turn < inversion; turn += 1) {
      const first = notes.shift();
      if (first !== undefined) notes.push(first + 12);
    }
  }
  return [...new Set(notes)].sort((a, b) => a - b);
}

/** Voice-led realisation relative to a previous chord, inside a register. */
export function voiceLeadChordSymbol(
  chord: ParsedChord,
  previous: readonly number[],
  range: [number, number],
): number[] {
  const pitchClasses = chord.intervals.map((interval) => (chord.rootPc + interval) % 12);
  const voiced = voiceLeadChord([...previous], pitchClasses, range);
  if (chord.hasSlashBass && voiced.length > 0) {
    const bass = chord.bassPc;
    const hasBass = voiced.some((note) => ((note % 12) + 12) % 12 === bass);
    if (!hasBass) {
      voiced[0] = (Math.floor(voiced[0]! / 12) * 12) + bass;
    }
  }
  return voiced;
}

/**
 * Best scale degree (0–13) for a chord root inside a PulseDeck scale, or null
 * when the root is outside the scale. Used to map `harmony.chords` onto the
 * existing degree-based chord engine.
 */
export function chordDegreeInScale(symbol: ParsedChord, scale: ScaleName): number | null {
  const definition = SCALES[scale];
  if (!definition) return null;
  const rootPc = ((definition.rootMidi % 12) + 12) % 12;
  for (let degree = 0; degree < definition.intervals.length; degree += 1) {
    if (((rootPc + definition.intervals[degree]!) % 12) === symbol.rootPc) return degree;
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Result helpers + fit checks
 * ------------------------------------------------------------------ */

/** Convert parsed tokens into canonical PulseDeck `NoteEvent`s. */
export function notationToNoteEvents(
  result: NotationResult,
  options: ToNoteEventOptions = {},
): NoteEvent[] {
  const loopTicks = options.loopTicks ?? Math.max(1, result.totalTicks || result.ticksPerBar);
  const prefix = options.idPrefix ?? 'score';
  return result.events.map((event, index) =>
    createNoteEvent(
      {
        tick: event.tick,
        pitch: event.pitch,
        velocity: event.velocity,
        durationTicks: event.durationTicks,
        glide: event.glide,
        expression: event.expression,
      },
      { loopTicks, idPrefix: `${prefix}-${index}` },
    ),
  );
}

/** First error as a readable single line (for SongScript validation). */
export function firstNotationError(result: NotationResult): string | null {
  return result.errors[0]?.message ?? null;
}

export interface FitReport {
  ok: boolean;
  /** Bars the notation actually spans. */
  bars: number;
  /** Bars requested by the caller / section. */
  expectedBars: number;
  warnings: string[];
  errors: string[];
}

/**
 * Check a parsed line fits the bars it will be placed in. A line shorter than
 * the section tiles; a line longer than the section does not fit.
 */
export function validateScoreFit(result: NotationResult, expectedBars: number): FitReport {
  const warnings = [...result.warnings];
  const errors = result.errors.map((entry) => entry.message);
  const expected = Math.max(0, Math.round(expectedBars));
  if (result.bars > expected && expected > 0) {
    errors.push(
      `Score spans ${result.bars} bar(s) but the target holds ${expected} bar(s).`,
    );
  } else if (result.bars < expected && expected > 0 && result.bars > 0) {
    warnings.push(
      `Score spans ${result.bars} bar(s) in a ${expected}-bar target — it will tile.`,
    );
  }
  return {
    ok: errors.length === 0,
    bars: result.bars,
    expectedBars: expected,
    warnings,
    errors,
  };
}

/** Serialisable cheat sheet for docs, guides and ACTION_SCHEMA. */
export const NOTATION_CHEATSHEET = {
  notes: 'C4 D4 E4 F4 | G4 A4 B4 C5 — whitespace-separated tokens, "|" closes a bar',
  rests: '. or _ (one 16th step)',
  chords: 'C5+E5 plays a dyad; up to 8 pitches joined by "+"',
  sustain: '~ extends the previous note by one step (or :N steps)',
  accent: '! ×1.15 velocity (articulation "accent")',
  ghost: '? ×0.34 velocity (articulation "ghost")',
  legato: '> glides/legatos into the next note',
  ornament: '/ halves the token into a 32nd-note sub-step',
  hold: ':N holds N 16th steps (1–64)',
  drums: 'one letter per 16th: k kick, r rim, s snare, t tom, h closed hat, o open hat, c crash, y ride, -/· rest; suffix ! or ?',
  chordSymbols: 'Cmaj9, Bm7, F#m7b5, G/B, Csus4, Adim7, E5, Dadd9 — root + quality + optional /bass',
} as const;
