/**
 * PulseDeck v3.14 — stage narration state (item 6, split from useStudioDeck).
 *
 * Owns the stage pills, the agent cursor highlight, the stage feedback line
 * and the agent flash timers. Pure timing/state: no project document, no
 * engine calls. `useStudioDeck` destructures the same names as before.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { StagePill } from '../components/VisualStage';
import type { NarrationTone, TrackId } from '../types/studio';

export interface AgentFlash {
  trackId: TrackId;
  steps: number[];
  at: number;
}

export function useStageNarration() {
  const [pills, setPills] = useState<StagePill[]>([]);
  const pillSeq = useRef(0);
  const pillTimers = useRef(new Set<number>());

  const [cursor, setCursor] = useState<{ target: string; label: string } | null>(null);
  const cursorTimer = useRef<number | null>(null);

  const [stageFeedback, setStageFeedback] = useState<string | null>(null);
  const feedbackTimer = useRef<number | null>(null);

  const [agentFlash, setAgentFlash] = useState<AgentFlash | null>(null);
  const flashTimer = useRef<number | null>(null);

  // Stable callbacks: the bridge effect depends on these, so a new identity
  // every render would close and reopen the SSE stream in a tight loop.
  const pushPill = useCallback((message: string, tone: NarrationTone = 'info') => {
    pillSeq.current += 1;
    const id = pillSeq.current;
    setPills((current) => [...current.slice(-2), { id, message, tone }]);

    const timer = window.setTimeout(() => {
      pillTimers.current.delete(timer);
      setPills((current) => current.filter((pill) => pill.id !== id));
    }, 4600);
    pillTimers.current.add(timer);
  }, []);

  const showFeedback = useCallback((message: string | null) => {
    setStageFeedback(message);
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    if (message) {
      feedbackTimer.current = window.setTimeout(() => setStageFeedback(null), 6000);
    }
  }, []);

  const showCursor = useCallback((target: string | null, label: string) => {
    if (!target) return;
    setCursor({ target, label });
    if (cursorTimer.current !== null) window.clearTimeout(cursorTimer.current);
    cursorTimer.current = window.setTimeout(() => setCursor(null), 1800);
  }, []);

  const flashTrack = useCallback(
    (trackId: TrackId, steps: Array<{ active: boolean; step: number }>) => {
      setAgentFlash({
        trackId,
        steps: steps.filter((event) => event.active).map((event) => event.step),
        at: Date.now(),
      });
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setAgentFlash(null), 1800);
    },
    [],
  );

  useEffect(
    () => () => {
      for (const timer of pillTimers.current) window.clearTimeout(timer);
      pillTimers.current.clear();
      if (cursorTimer.current !== null) window.clearTimeout(cursorTimer.current);
      if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  return {
    pills,
    cursor,
    stageFeedback,
    agentFlash,
    pushPill,
    showFeedback,
    showCursor,
    flashTrack,
  };
}
