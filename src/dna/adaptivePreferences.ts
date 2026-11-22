/**
 * PulseDeck v1.6 — adaptive preference memory.
 *
 * Sonic DNA scores the six personas; this module remembers the more concrete
 * creative choices: instruments auditioned/added, genres loaded and which
 * macros the user actually moves. It is deliberately transparent — the studio
 * can show exactly what it has learned, and the agent handshake reads the same
 * data. Stored locally; never uploaded.
 */

import type { GenreId } from '../types/instruments';

export const PREFERENCES_KEY = 'pulsedeck.preferences.v1';
export const MAX_FAVORITE_INSTRUMENTS = 12;

export interface AdaptivePreferences {
  instruments: Record<string, number>;
  genres: Record<string, number>;
  macroUses: Record<'drive' | 'sidechain' | 'swing' | 'filter', number>;
  lastInstrument: string | null;
  updatedAt: number;
}

export function createPreferences(now = Date.now()): AdaptivePreferences {
  return {
    instruments: {},
    genres: {},
    macroUses: { drive: 0, sidechain: 0, swing: 0, filter: 0 },
    lastInstrument: null,
    updatedAt: now,
  };
}

const decay = (value: number): number => Math.round(value * 0.96 * 100) / 100;

export function rememberInstrument(
  preferences: AdaptivePreferences,
  instrumentId: string,
  now = Date.now(),
): AdaptivePreferences {
  const instruments: Record<string, number> = {};
  for (const [id, count] of Object.entries(preferences.instruments)) {
    const next = decay(count);
    if (next > 0.2) instruments[id] = next;
  }
  instruments[instrumentId] = (instruments[instrumentId] ?? 0) + 1;

  return {
    ...preferences,
    instruments,
    lastInstrument: instrumentId,
    updatedAt: now,
  };
}

export function rememberGenre(
  preferences: AdaptivePreferences,
  genre: GenreId,
  now = Date.now(),
): AdaptivePreferences {
  return {
    ...preferences,
    genres: { ...preferences.genres, [genre]: (preferences.genres[genre] ?? 0) + 1 },
    updatedAt: now,
  };
}

export function rememberMacro(
  preferences: AdaptivePreferences,
  macro: keyof AdaptivePreferences['macroUses'],
  now = Date.now(),
): AdaptivePreferences {
  return {
    ...preferences,
    macroUses: {
      ...preferences.macroUses,
      [macro]: (preferences.macroUses[macro] ?? 0) + 1,
    },
    updatedAt: now,
  };
}

/** Most-used instruments, strongest first. */
export function favoriteInstruments(
  preferences: AdaptivePreferences,
  limit = 6,
): Array<{ instrumentId: string; score: number }> {
  return Object.entries(preferences.instruments)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([instrumentId, score]) => ({ instrumentId, score: Math.round(score * 10) / 10 }));
}

export function favoriteGenres(preferences: AdaptivePreferences): GenreId[] {
  return (Object.entries(preferences.genres) as Array<[GenreId, number]>)
    .sort((a, b) => b[1] - a[1])
    .map(([genre]) => genre);
}

/** Plain-English receipt shown in the DNA workspace and the agent handbook. */
export function describePreferences(preferences: AdaptivePreferences): string[] {
  const lines: string[] = [];
  const instruments = favoriteInstruments(preferences, 3);
  if (instruments.length > 0) {
    lines.push(`Favourite instruments: ${instruments.map((entry) => entry.instrumentId).join(', ')}.`);
  }
  const genres = favoriteGenres(preferences);
  if (genres.length > 0) lines.push(`Most-loaded genres: ${genres.slice(0, 3).join(', ')}.`);
  const macros = Object.entries(preferences.macroUses)
    .filter((entry) => entry[1] > 0)
    .sort((a, b) => b[1] - a[1]);
  if (macros.length > 0) {
    lines.push(`Most-used macros: ${macros.map(([macro, count]) => `${macro} ×${count}`).join(', ')}.`);
  }
  return lines;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parsePreferences(raw: unknown, now = Date.now()): AdaptivePreferences {
  const fallback = createPreferences(now);
  if (!isRecord(raw)) return fallback;

  const instruments: Record<string, number> = {};
  if (isRecord(raw.instruments)) {
    for (const [id, value] of Object.entries(raw.instruments)) {
      const count = Number(value);
      if (Number.isFinite(count) && count > 0) instruments[id.slice(0, 48)] = count;
    }
  }

  const genres: Record<string, number> = {};
  if (isRecord(raw.genres)) {
    for (const [id, value] of Object.entries(raw.genres)) {
      const count = Number(value);
      if (Number.isFinite(count) && count > 0) genres[id] = count;
    }
  }

  const macrosRaw = isRecord(raw.macroUses) ? raw.macroUses : {};
  const macro = (key: 'drive' | 'sidechain' | 'swing' | 'filter'): number => {
    const value = Number(macrosRaw[key]);
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  };

  return {
    instruments,
    genres: genres as Record<string, number>,
    macroUses: {
      drive: macro('drive'),
      sidechain: macro('sidechain'),
      swing: macro('swing'),
      filter: macro('filter'),
    },
    lastInstrument:
      typeof raw.lastInstrument === 'string' ? raw.lastInstrument.slice(0, 48) : null,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : now,
  };
}

export function loadPreferences(now = Date.now()): AdaptivePreferences {
  if (typeof window === 'undefined') return createPreferences(now);
  try {
    const raw = window.localStorage.getItem(PREFERENCES_KEY);
    return raw ? parsePreferences(JSON.parse(raw), now) : createPreferences(now);
  } catch {
    return createPreferences(now);
  }
}

export function savePreferences(preferences: AdaptivePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // Private mode keeps it in memory for this session.
  }
}

export function clearPreferences(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PREFERENCES_KEY);
  } catch {
    // Nothing to clear.
  }
}
