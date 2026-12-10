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

import { INSTRUMENT_CATALOG, channelDefaultsFor, getInstrument } from '../audio/instrumentCatalog';
import { addTrackChannel, updateTrackChannel } from '../state/universalProject';
import { transposeNotesInRange } from './noteEditing';
import type { UniversalProject } from '../types/universal';
import {
  favoriteGenres,
  favoriteInstruments,
  type AdaptivePreferences,
} from '../dna/adaptivePreferences';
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

/* ------------------------------------------------------------------ *
 * v3.9 — multi-instrument casting from natural language
 * ------------------------------------------------------------------ */

/**
 * Generic family words that every other instrument shares. They are useful as
 * search tags, but a prompt must not cast five basses because it said "bass".
 */
const GENERIC_ALIASES = new Set([
  'bass', 'piano', 'drums', 'strings', 'organ', 'brass', 'choir', 'pad', 'pads',
  'lead', 'solo', 'horn', 'sax', 'synth', 'kit', 'mallet', 'pluck', 'harp',
  'bells', 'vocal', 'voices', 'flute', 'upright', 'electric', 'acoustic',
  'keyboard', 'percussion', 'zither', 'lute', 'warm', 'bright', 'soft',
  // Genre words are aliases on many instruments; they are not a cast.
  'phonk', 'trap', 'lofi', 'jazz', 'rock', 'classical', 'world', 'pop',
  'house', 'metal', 'electronic', 'opera', 'blues', 'baroque', 'romantic',
]);

/** Every catalog instrument a prompt names, with where it appeared. */
function instrumentMentions(prompt: string): Array<{
  instrumentId: string;
  index: number;
  afterLead: boolean;
  excluded: boolean;
}> {
  const lower = prompt.toLowerCase().replace(/[-_]+/g, ' ');
  const found: Array<{
    instrumentId: string;
    index: number;
    length: number;
    afterLead: boolean;
    excluded: boolean;
  }> = [];

  for (const definition of INSTRUMENT_CATALOG) {
    const names = [
      { name: definition.name, alias: false },
      { name: definition.instrumentId.replace(/_/g, ' '), alias: false },
      ...(definition.aliases ?? []).map((alias) => ({ name: alias, alias: true })),
    ];
    for (const { name, alias } of names) {
      // A one-word family or genre alias is too vague to cast a track from.
      const normalised = name.toLowerCase();
      if (alias && GENERIC_ALIASES.has(normalised)) continue;
      const pattern = wordPattern(normalised);
      const match = pattern.exec(lower);
      if (!match) continue;
      // The pattern captures the character before the word, so step past it.
      const index = match.index + (match[1]?.length ?? 0);
      const before = lower.slice(Math.max(0, index - 24), index);
      const after = lower.slice(index + normalised.length, index + normalised.length + 24);
      if (found.some((entry) => entry.instrumentId === definition.instrumentId)) break;
      found.push({
        instrumentId: definition.instrumentId,
        index,
        length: normalised.length,
        afterLead:
          /\blead\s+(on\s+|with\s+)?$/.test(before) ||
          /^\s*(?:as\s+the\s+)?(lead|solo)\b/.test(after),
        // "with cello and trumpet" casts both; "without cello" excludes one.
        excluded: /\b(without|no|except|minus)\s+(a |an |the )?$/.test(before),
      });
      break;
    }
  }

  // Prefer the longest name at a position ("upright bass" beats "upright"),
  // and drop any mention that overlaps a stronger one.
  found.sort((a, b) => a.index - b.index || b.length - a.length);
  const kept: typeof found = [];
  for (const entry of found) {
    const end = entry.index + entry.length;
    const overlaps = kept.some((other) => entry.index < other.index + other.length && other.index < end);
    if (!overlaps) kept.push(entry);
  }
  return kept.map(({ instrumentId, index, afterLead, excluded }) => ({
    instrumentId,
    index,
    afterLead,
    excluded,
  }));
}

/**
 * A prompt can name several instruments ("lofi with rhodes, upright bass and
 * flute lead"). The lead is the one next to "lead" (or the only mention); the
 * rest are cast as extra tracks. "Without cello" excludes cello.
 */
export function parsePromptInstruments(prompt: string): {
  lead?: string;
  extraInstruments: string[];
  excludeInstruments: string[];
} {
  const mentions = instrumentMentions(prompt);
  const excluded = mentions.filter((entry) => entry.excluded).map((entry) => entry.instrumentId);
  const usable = mentions.filter((entry) => !entry.excluded);
  if (usable.length === 0) return { extraInstruments: [], excludeInstruments: excluded };

  const named = usable.find((entry) => entry.afterLead);
  const lead = named?.instrumentId ?? (usable.length === 1 ? usable[0]!.instrumentId : undefined);
  const extra = usable
    .filter((entry) => entry.instrumentId !== lead)
    .map((entry) => entry.instrumentId);
  return {
    ...(lead ? { lead } : {}),
    extraInstruments: extra,
    excludeInstruments: excluded,
  };
}

/** Structured brief — only the parts the sentence actually stated. */
export function briefFromPrompt(
  prompt: string,
  overrides: Partial<SongBrief> = {},
  preferences?: AdaptivePreferences,
): SongBrief {
  const style = parseStyle(prompt);
  const mood = parseMood(prompt);
  const bpm = parseBpm(prompt);
  const bars = parseBars(prompt);
  const scale = parseKey(prompt);
  const parsed = parsePromptInstruments(prompt);
  const lead = parsed.lead ?? (parsed.extraInstruments.length === 0 ? parseLeadInstrument(prompt) : undefined);

  // v3.9 — taste memory only breaks a tie the prompt left open.
  const favouriteInstruments = preferences && parsed.extraInstruments.length === 0 && !lead
    ? favoriteInstruments(preferences, 2).map((entry) => entry.instrumentId)
    : [];
  const favouriteGenre = preferences && !style ? favoriteGenres(preferences)[0] : undefined;
  const genreStyle: Record<string, string> = {
    jazz: 'jazz',
    classical: 'classical',
    opera: 'opera',
    melodic: 'ballad',
    phonk: 'phonk',
    rock: 'rock',
    world: 'world',
    electronic: 'synthwave',
  };
  const tasteStyle = favouriteGenre ? genreStyle[favouriteGenre] : undefined;

  const extraInstruments = parsed.extraInstruments.filter(
    (id) => !favouriteInstruments.includes(id),
  );

  return {
    ...(style ? { style } : tasteStyle ? { style: tasteStyle } : {}),
    ...(mood ? { mood } : {}),
    ...(bpm !== undefined ? { bpm } : {}),
    ...(bars !== undefined ? { bars } : {}),
    ...(scale ? { scale } : {}),
    ...(lead ? { lead: { instrumentId: lead } } : {}),
    ...(extraInstruments.length > 0 || favouriteInstruments.length > 0
      ? { instruments: [...extraInstruments, ...favouriteInstruments] }
      : {}),
    seed: seedFrom(prompt.trim().toLowerCase()),
    ...overrides,
  };
}

/* ------------------------------------------------------------------ *
 * v3.8 — iterative in-studio edits (plan → apply, never wipe the song)
 * ------------------------------------------------------------------ */

const EDIT_VERBS =
  /^(make it|make the|add|bring in|layer|drop|remove|mute|swap|replace|change|transpose|take out|darker|brighter|faster|slower|speed|slow|set bpm|more energy|less energy)\b/i;

/** True when a prompt asks to change the open song rather than replace it. */
export function isEditPrompt(prompt: string): boolean {
  return EDIT_VERBS.test(prompt.trim()) || /\bmake it\b/i.test(prompt);
}

const findChannelFor = (project: UniversalProject, query: string): string | undefined => {
  const lower = query.toLowerCase().trim();
  // A role word is more specific than an alias that happens to contain it.
  if (/^(lead|melody)$/.test(lower)) {
    return project.tracks.find((channel) => channel.role === 'melody')?.id;
  }
  if (/^(bass|bassline)$/.test(lower)) {
    return project.tracks.find((channel) => channel.role === 'bass')?.id;
  }
  const byInstrument = project.tracks.find((channel) => {
    const definition = getInstrument(channel.instrumentId);
    const haystack = `${channel.instrumentId} ${definition?.name ?? ''} ${(definition?.aliases ?? []).join(' ')}`.toLowerCase();
    return haystack.includes(lower) || lower.includes(channel.instrumentId);
  });
  if (byInstrument) return byInstrument.id;
  if (/drums?|kit|percussion/.test(lower)) {
    return project.tracks.find((channel) => channel.role === 'drums')?.id;
  }
  if (/bass/.test(lower)) return project.tracks.find((channel) => channel.role === 'bass')?.id;
  if (/lead|melody/.test(lower)) return project.tracks.find((channel) => channel.role === 'melody')?.id;
  return undefined;
};

export interface PromptEditResult {
  project: UniversalProject;
  changes: string[];
}

/**
 * Apply a natural-language edit to the open project. Returns `null` when the
 * sentence is not an edit (the caller then composes a new song). Every change is
 * reported so the Ghost Producer panel can show a diff before it is kept.
 */
export function applyPromptEdits(
  prompt: string,
  project: UniversalProject,
): PromptEditResult | null {
  if (!isEditPrompt(prompt)) return null;
  const changes: string[] = [];
  let next = project;
  const lower = prompt.toLowerCase();

  // Tempo: absolute "120 bpm" or relative faster/slower.
  const absolute = /(\d{2,3})\s*bpm/.exec(lower);
  if (absolute) {
    const bpm = Math.min(200, Math.max(60, Number(absolute[1])));
    next = { ...next, musical: { ...next.musical, bpm } };
    changes.push(`tempo → ${bpm} BPM`);
  } else if (/\b(faster|speed it up|speed up)\b/.test(lower)) {
    const bpm = Math.min(200, next.musical.bpm + 8);
    next = { ...next, musical: { ...next.musical, bpm } };
    changes.push(`tempo → ${bpm} BPM`);
  } else if (/\b(slower|slow it down|slow down)\b/.test(lower)) {
    const bpm = Math.max(60, next.musical.bpm - 8);
    next = { ...next, musical: { ...next.musical, bpm } };
    changes.push(`tempo → ${bpm} BPM`);
  }

  // Tone: darker/brighter move the master filter.
  if (/\b(darker|darken)\b/.test(lower)) {
    const filterHz = Math.max(400, Math.round(next.master.filterHz * 0.7));
    next = { ...next, master: { ...next.master, filterHz } };
    changes.push(`master filter → ${filterHz} Hz`);
  } else if (/\b(brighter|brighten)\b/.test(lower)) {
    const filterHz = Math.min(18_000, Math.round(next.master.filterHz * 1.3));
    next = { ...next, master: { ...next.master, filterHz } };
    changes.push(`master filter → ${filterHz} Hz`);
  }

  // Swap the lead / a named part to another instrument.
  const swap = /(?:swap|replace|change|set)\s+(?:the\s+)?(?:lead|melody|bass|piano|keys|drums?)?\s*(?:part\s+)?(?:to|with|for)\s+([a-z0-9 #]+)/i.exec(prompt);
  if (swap) {
    const wanted = parsePromptInstruments(swap[1]!);
    const instrumentId = wanted.lead ?? wanted.extraInstruments[0];
    const definition = instrumentId ? getInstrument(instrumentId) : undefined;
    const channelId = findChannelFor(next, swap[0]!.toLowerCase().includes('bass') ? 'bass' : /lead|melody/.test(lower) ? 'lead' : (swap[1] ?? ''));
    if (definition && channelId) {
      const defaults = channelDefaultsFor(definition);
      const currentRole = next.tracks.find((channel) => channel.id === channelId)?.role ?? defaults.role;
      next = updateTrackChannel(next, channelId, {
        instrumentId: definition.instrumentId,
        category: defaults.category,
        // Keep the part's job: a rhodes lead stays the lead line.
        role: currentRole,
        reverbSend: defaults.reverbSend,
        sidechainAmount: defaults.sidechainAmount,
        instrumentSettings: defaults.settings,
      });
      changes.push(`voice → ${definition.name}`);
    }
  }

  // Add every instrument named after an add/layer/bring-in verb.
  if (/\b(add|bring in|layer|with)\b/i.test(prompt) && !swap) {
    const parsed = parsePromptInstruments(prompt);
    const additions = [parsed.lead, ...parsed.extraInstruments].filter(
      (id): id is string => Boolean(id) && !next.tracks.some((channel) => channel.instrumentId === id),
    );
    for (const instrumentId of additions) {
      const definition = getInstrument(instrumentId);
      if (!definition) continue;
      next = addTrackChannel(next, {
        role: definition.role,
        name: definition.name,
        instrumentId: definition.instrumentId,
      });
      changes.push(`added ${definition.name}`);
    }
  }

  // Mute or remove a named part.
  const removal = /\b(drop|remove|mute|take out)\s+(?:the\s+)?([a-z0-9 #]+)/i.exec(prompt);
  // "Drop drums in the intro" is a section-cast edit, not a track delete.
  const removalTargetsSection = Boolean(
    removal && /\b(intro|verse|chorus|bridge|outro|solo)\b/.test(removal[2]!.toLowerCase()),
  );
  if (removal && !removalTargetsSection) {
    const channelId = findChannelFor(next, removal[2]!);
    if (channelId) {
      const channel = next.tracks.find((entry) => entry.id === channelId);
      if (/\bmute\b/.test(lower)) {
        next = updateTrackChannel(next, channelId, { mute: true });
        changes.push(`muted ${channel?.name ?? channelId}`);
      } else {
        next = {
          ...next,
          tracks: next.tracks.filter((entry) => entry.id !== channelId),
          sections: next.sections.map((section) => ({
            ...section,
            activeTrackIds: section.activeTrackIds.filter((id) => id !== channelId),
          })),
        };
        changes.push(`removed ${channel?.name ?? channelId}`);
      }
    }
  }

  // Transpose everything up/down by semitones.
  const transpose = /\btranspose\s+(?:up|down)?\s*(\d+)\s*(?:semitones?|steps?)?/i.exec(prompt) ??
    /\b(up|down)\s+(\d+)\s*semitones?/i.exec(prompt);
  if (transpose) {
    const amount = Number(transpose[2] ?? transpose[1]) * (lower.includes('down') ? -1 : 1);
    if (Number.isFinite(amount) && amount !== 0) {
      next = {
        ...next,
        tracks: next.tracks.map((channel) =>
          channel.role === 'drums' || channel.category === 'drums'
            ? channel
            : { ...channel, notes: transposeNotesInRange(channel.notes, 0, Number.MAX_SAFE_INTEGER, amount) },
        ),
      };
      changes.push(`transposed ${amount > 0 ? '+' : ''}${amount} semitones`);
    }
  }

  // "Drop drums in the intro" (or any section named in the prompt).
  const sectionDrop = /\b(drop|remove|mute|take out)\b.*\b(intro|verse|chorus|bridge|outro|solo)\b/i.exec(prompt);
  if (sectionDrop) {
    const wanted = sectionDrop[2]!.toLowerCase();
    const section = next.sections.find((entry) => entry.name.toLowerCase().includes(wanted));
    if (section) {
      next = {
        ...next,
        sections: next.sections.map((entry) =>
          entry.id === section.id
            ? {
                ...entry,
                activeTrackIds: entry.activeTrackIds.filter((id) => {
                  const channel = next.tracks.find((track) => track.id === id);
                  return channel ? channel.role !== 'drums' && channel.category !== 'drums' : true;
                }),
              }
            : entry,
        ),
      };
      changes.push(`drums dropped from ${section.name}`);
    }
  }

  if (changes.length === 0) return null;
  return {
    project: { ...next, metadata: { ...next.metadata, updatedAt: Date.now() } },
    changes: [...new Set(changes)],
  };
}

/** Compose a full arrangement from a plain-English brief. */
export function composeFromPrompt(
  prompt: string,
  overrides: Partial<SongBrief> = {},
  preferences?: AdaptivePreferences,
): ComposeResult {
  return composeSong({ ...briefFromPrompt(prompt, overrides, preferences), evolve: true });
}
