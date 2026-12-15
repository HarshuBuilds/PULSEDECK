/**
 * PulseDeck v3.10 — the undo/redo stack, split out of `useStudioDeck`.
 *
 * Each entry carries both the four-lane projection and the canonical schema-2
 * document, so undo restores dynamic tracks and notes as well as the deck.
 * The stack is pure state: the caller applies each entry to the engine, which
 * keeps this hook small and testable.
 */

import { useCallback, useRef, useState } from 'react';
import type { SongProject } from '../types/studio';
import type { UniversalProject } from '../types/universal';

export interface HistoryEntry {
  value: SongProject;
  universal: UniversalProject;
  label: string;
}

export interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

function cloneProject(project: SongProject): SongProject {
  return {
    ...project,
    tracks: {
      drums: project.tracks.drums.map((event) => ({ ...event })),
      bass808: project.tracks.bass808.map((event) => ({ ...event })),
      hook: project.tracks.hook.map((event) => ({ ...event })),
      pad: project.tracks.pad.map((event) => ({ ...event })),
    },
    sections: project.sections.map((section) => ({ ...section, activeTracks: [...section.activeTracks] })),
  };
}

export interface DeckHistory {
  history: HistoryState;
  record: (
    label: string,
    legacy: SongProject,
    universal: UniversalProject,
    coalesceKey?: string,
  ) => void;
  clear: () => void;
  takeUndo: (present: SongProject, presentUniversal: UniversalProject) => HistoryEntry | null;
  takeRedo: (present: SongProject, presentUniversal: UniversalProject) => HistoryEntry | null;
}

export function useDeckHistory(coalesceMs = 900): DeckHistory {
  const [history, setHistory] = useState<HistoryState>({ past: [], future: [] });
  const historyRef = useRef(history);
  historyRef.current = history;
  const coalesce = useRef({ key: '', at: 0 });

  // Stable callbacks: consumers pass `record` into useCallback chains that feed
  // the agent bridge effect, so a fresh identity per render reconnects SSE.
  const record = useCallback<DeckHistory['record']>(
    (label, legacy, universal, coalesceKey) => {
      const now = performance.now();
      const merge =
        Boolean(coalesceKey) &&
        coalesce.current.key === coalesceKey &&
        now - coalesce.current.at < coalesceMs;

      if (!merge) {
        setHistory((current) => ({
          past: [...current.past.slice(-79), { value: cloneProject(legacy), universal, label }],
          future: [],
        }));
      } else {
        setHistory((current) => ({ ...current, future: [] }));
      }
      coalesce.current = { key: coalesceKey ?? '', at: now };
    },
    [coalesceMs],
  );

  const clear = useCallback(() => {
    setHistory({ past: [], future: [] });
    coalesce.current = { key: '', at: 0 };
  }, []);

  const takeUndo = useCallback<DeckHistory['takeUndo']>((present, presentUniversal) => {
    const current = historyRef.current;
    const entry = current.past[current.past.length - 1];
    if (!entry) return null;
    setHistory({
      past: current.past.slice(0, -1),
      future: [
        { value: cloneProject(present), universal: presentUniversal, label: entry.label },
        ...current.future,
      ].slice(0, 80),
    });
    return entry;
  }, []);

  const takeRedo = useCallback<DeckHistory['takeRedo']>((present, presentUniversal) => {
    const current = historyRef.current;
    const entry = current.future[0];
    if (!entry) return null;
    setHistory({
      past: [
        ...current.past,
        { value: cloneProject(present), universal: presentUniversal, label: entry.label },
      ],
      future: current.future.slice(1),
    });
    return entry;
  }, []);

  return { history, record, clear, takeUndo, takeRedo };
}
