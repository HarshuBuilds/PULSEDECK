/**
 * PulseDeck v3.1 — plain-English brief → complete song.
 *
 * The composer already owns music theory and the curated ensembles; this module
 * only turns a human sentence ("dark phonk 140 bpm 24 bars F minor with trumpet
 * lead") into the structured `SongBrief` it understands. Unreadable details are
 * left out rather than guessed, so the composer's own defaults and warnings
 * stay authoritative. Deterministic: the same prompt always composes the same
 * song.
 */

import { INSTRUMENT_CATALOG } from '../audio/instrumentCatalog';
import {
  MOODS,
  STYLE_ALIASES,
  composeSong,
  type ComposeResult,
  type Mood,
  type SongBrief,
} from './composer';
import { GENRE_ENSEMBLES } from './genreEnsembles';
import { seedFrom } from './random';

const MODE_WORDS = [
  'harmonic minor',
  'minor',
  'major',
  'dorian',
  'phrygian',
  'lydian',
  'mixolydian',
  'locrian',
  'aeolian',
  'ionian',
  'pentatonic',
];

const wordPattern = (word: string): RegExp =>
  new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}([^a-z]|$)`);

/** A style alias ("lofi", "orchestral") or an ensemble name ("Jazz Quartet"). */
export function parseStyle(prompt: string): string | undefined {
  const lower = prompt.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  // "lo-fi", "lo fi" and "lofi" all have to reach the same alias.
  const compact = lower.replace(/[^a-z0-9]/g, '');
  const aliases = Object.keys(STYLE_ALIASES).sort((a, b) => b.length - a.length);
  for (const alias of aliases) {
    if (wordPattern(alias.replace(/_/g, ' ')).test(lower)) return STYLE_ALIASES[alias];
    if (alias.length >= 4 && compact.includes(alias.replace(/_/g, ''))) return STYLE_ALIASES[alias];
  }
  for (const ensemble of Object.values(GENRE_ENSEMBLES)) {
    if (lower.includes(ensemble.name.toLowerCase())) return ensemble.id;
    if (wordPattern(ensemble.id.replace(/_/g, ' ')).test(lower)) return ensemble.id;
  }
  return undefined;
}

/** "dark", "warm", "bright", "energetic", "calm". */
export function parseMood(prompt: string): Mood | undefined {
  const lower = prompt.toLowerCase().replace(/[-_]+/g, ' ');
  return MOODS.find((mood) => wordPattern(mood).test(lower));
}

/** "24 bars" / "24 bar". */
export function parseBars(prompt: string): number | undefined {
  const match = /(\d{1,3})\s*[- ]?bars?\b/.exec(prompt.toLowerCase());
  return match ? Number(match[1]) : undefined;
}

/** "140 bpm". */
export function parseBpm(prompt: string): number | undefined {
  const match = /(\d{2,3})\s*bpm\b/.exec(prompt.toLowerCase());
  return match ? Number(match[1]) : undefined;
}

/** "F minor", "in a dorian", "C pentatonic" — the composer resolves it. */
export function parseKey(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  const modes = MODE_WORDS.join('|');
  const match = new RegExp(
    `(?:\\bin\\s+)?\\b([a-g])(?:\\s*(#|sharp|b|flat))?\\s*(${modes})\\b`,
  ).exec(lower);
  if (!match) return undefined;
  const accidental = match[2] === 'sharp' ? '#' : match[2] === 'flat' ? 'b' : (match[2] ?? '');
  return `${match[1]!.toUpperCase()}${accidental} ${match[3]}`;
}

/** A catalog instrument named in the prompt becomes the generated lead line. */
export function parseLeadInstrument(prompt: string): string | undefined {
  const lower = prompt.toLowerCase().replace(/[-_]+/g, ' ');
  for (const definition of INSTRUMENT_CATALOG) {
    if (wordPattern(definition.name.toLowerCase()).test(lower)) return definition.instrumentId;
    if (wordPattern(definition.instrumentId.replace(/_/g, ' ')).test(lower)) {
      return definition.instrumentId;
    }
  }
  return undefined;
}

/** Structured brief — only the parts the sentence actually stated. */
export function briefFromPrompt(prompt: string, overrides: Partial<SongBrief> = {}): SongBrief {
  const style = parseStyle(prompt);
  const mood = parseMood(prompt);
  const bpm = parseBpm(prompt);
  const bars = parseBars(prompt);
  const scale = parseKey(prompt);
  const lead = parseLeadInstrument(prompt);

  return {
    ...(style ? { style } : {}),
    ...(mood ? { mood } : {}),
    ...(bpm !== undefined ? { bpm } : {}),
    ...(bars !== undefined ? { bars } : {}),
    ...(scale ? { scale } : {}),
    ...(lead ? { lead: { instrumentId: lead } } : {}),
    seed: seedFrom(prompt.trim().toLowerCase()),
    ...overrides,
  };
}

/** Compose a full arrangement from a plain-English brief. */
export function composeFromPrompt(
  prompt: string,
  overrides: Partial<SongBrief> = {},
): ComposeResult {
  return composeSong({ ...briefFromPrompt(prompt, overrides), evolve: true });
}
