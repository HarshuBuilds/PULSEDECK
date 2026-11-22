/**
 * PulseDeck v1.3 — vault favourites and recents, kept per device.
 *
 * These are UI shortcuts, not musical data: they never enter a project file or
 * the agent bridge, and a denied localStorage simply leaves them in memory.
 */

const FAVORITES_KEY = 'pulsedeck.vault.favorites.v1';
const RECENTS_KEY = 'pulsedeck.vault.recents.v1';
const RECENTS_LIMIT = 8;

function readList(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === 'string')
      .slice(0, 48);
  } catch {
    return [];
  }
}

function writeList(key: string, values: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(values));
  } catch {
    // Private mode: the in-memory state is still correct for this session.
  }
}

export function loadFavorites(): string[] {
  return readList(FAVORITES_KEY);
}

export function saveFavorites(ids: string[]): void {
  writeList(FAVORITES_KEY, ids);
}

export function loadRecents(): string[] {
  return readList(RECENTS_KEY);
}

export function rememberRecent(ids: string[], instrumentId: string): string[] {
  const next = [instrumentId, ...ids.filter((id) => id !== instrumentId)].slice(0, RECENTS_LIMIT);
  writeList(RECENTS_KEY, next);
  return next;
}
