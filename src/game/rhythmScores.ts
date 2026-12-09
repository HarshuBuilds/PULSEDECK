/**
 * PulseDeck v3.3 — per-song rhythm scores.
 *
 * A run is stored per song and per difficulty, and only better runs replace it:
 * the best score, the best combo and the best accuracy each keep their own high
 * water mark, so a clean short run is not lost to a sloppy long one. Storage is
 * `localStorage` when it exists and an in-memory map otherwise.
 */

export type RhythmDifficultyId = 'chill' | 'club' | 'master';

export interface RhythmRun {
  score: number;
  bestCombo: number;
  /** 0–100. */
  accuracy: number;
  difficulty: RhythmDifficultyId;
  at: number;
}

export interface RhythmBest extends RhythmRun {
  plays: number;
}

interface ScoreStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'pulsedeck-rhythm-scores';

function memoryStore(): ScoreStore {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

function defaultStore(): ScoreStore {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch {
    // Private mode throws on access.
  }
  return memoryStore();
}

/** `Night Tape` @ 120 BPM in A minor → `night-tape|120|a_minor`. */
export function rhythmSongKey(project: {
  title: string;
  bpm: number;
  scale: string;
}): string {
  const slug =
    (project.title || 'song')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'song';
  return `${slug}|${Math.round(project.bpm)}|${project.scale.toLowerCase()}`;
}

/** Keep the best of each field, and count the play. */
export function mergeRhythmRun(previous: RhythmBest | null, run: RhythmRun): RhythmBest {
  if (!previous) {
    return {
      score: Math.max(0, Math.round(run.score)),
      bestCombo: Math.max(0, Math.round(run.bestCombo)),
      accuracy: Math.max(0, Math.min(100, Math.round(run.accuracy))),
      difficulty: run.difficulty,
      at: run.at,
      plays: 1,
    };
  }
  const better = run.score > previous.score;
  return {
    score: Math.max(previous.score, Math.round(run.score)),
    bestCombo: Math.max(previous.bestCombo, Math.round(run.bestCombo)),
    accuracy: Math.max(previous.accuracy, Math.min(100, Math.round(run.accuracy))),
    difficulty: run.difficulty,
    at: better ? run.at : previous.at,
    plays: previous.plays + 1,
  };
}

/** `12345` → `12,345`, without depending on the visitor's locale. */
export function formatScore(score: number): string {
  const value = Math.max(0, Math.round(score));
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** `92` → `92%`; a run with no judged note reads `—`. */
export function formatAccuracy(accuracy: number | null): string {
  if (accuracy === null || !Number.isFinite(accuracy)) return '—';
  return `${Math.max(0, Math.min(100, Math.round(accuracy)))}%`;
}

export interface StoredScores {
  [songAndDifficulty: string]: RhythmBest;
}

export function scoreEntryKey(songKey: string, difficulty: RhythmDifficultyId): string {
  return `${songKey}::${difficulty}`;
}

export class RhythmScoreboard {
  private readonly store: ScoreStore;

  constructor(store: ScoreStore = defaultStore()) {
    this.store = store;
  }

  read(): StoredScores {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object') return {};
      const scores: StoredScores = {};
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue;
        const entry = value as Partial<RhythmBest>;
        if (typeof entry.score !== 'number') continue;
        scores[key] = {
          score: Math.max(0, Math.round(entry.score)),
          bestCombo: Math.max(0, Math.round(entry.bestCombo ?? 0)),
          accuracy: Math.max(0, Math.min(100, Math.round(entry.accuracy ?? 0))),
          difficulty:
            entry.difficulty === 'chill' || entry.difficulty === 'master' ? entry.difficulty : 'club',
          at: typeof entry.at === 'number' ? entry.at : 0,
          plays: Math.max(1, Math.round(entry.plays ?? 1)),
        };
      }
      return scores;
    } catch {
      return {};
    }
  }

  best(songKey: string, difficulty: RhythmDifficultyId): RhythmBest | null {
    return this.read()[scoreEntryKey(songKey, difficulty)] ?? null;
  }

  /** Store one finished run and return the resulting best for that entry. */
  submit(songKey: string, run: RhythmRun): RhythmBest {
    const all = this.read();
    const key = scoreEntryKey(songKey, run.difficulty);
    const next = mergeRhythmRun(all[key] ?? null, run);
    all[key] = next;
    try {
      this.store.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      // Storage full or blocked: the run still shows for this session.
    }
    return next;
  }

  clear(): void {
    try {
      this.store.setItem(STORAGE_KEY, '{}');
    } catch {
      // Nothing to clear.
    }
  }
}
