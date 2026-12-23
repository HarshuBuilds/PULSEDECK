import { useEffect, useRef, useState } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';

export interface PracticeToolsProps {
  engine: AudioEngine;
  accent: string;
  playing: boolean;
  bpm: number;
  step: number;
  stepsPerBar: number;
  onToggleTransport: () => void;
}

/**
 * v3.10 — metronome and a one-bar count-in for practice.
 *
 * The click rides the deck's own clock: it fires on the first step of each bar
 * while the transport runs, so it never drifts from the song. The count-in only
 * works while stopped and starts the transport after four beats.
 */
export function PracticeTools({
  engine,
  playing,
  bpm,
  step,
  stepsPerBar,
  onToggleTransport,
}: PracticeToolsProps) {
  const playhead = useEnginePlayhead(engine);
  const livePlaying = playhead.playing || playing;
  const liveStep = playhead.step >= 0 ? playhead.step : step;
  const liveBpm = playhead.bpm || bpm;
  const liveStepsPerBar = playhead.stepsPerBar || stepsPerBar;

  const [metronome, setMetronome] = useState(false);
  const [counting, setCounting] = useState(0);
  const lastBarRef = useRef(-1);

  useEffect(() => {
    if (!livePlaying || !metronome) {
      lastBarRef.current = -1;
      return;
    }
    if (liveStep % Math.max(1, liveStepsPerBar) !== 0) return;
    const bar = Math.floor(liveStep / Math.max(1, liveStepsPerBar));
    if (bar === lastBarRef.current) return;
    lastBarRef.current = bar;
    engine.playUiClick('pad');
  }, [engine, metronome, livePlaying, liveStep, liveStepsPerBar]);

  useEffect(() => {
    if (counting <= 0) return;
    if (counting > 4) {
      setCounting(0);
      onToggleTransport();
      return;
    }
    engine.playUiClick(counting === 1 ? 'pad' : 'toggle');
    const beatMs = (60 / Math.max(30, liveBpm)) * 1000;
    const timer = window.setTimeout(() => setCounting((value) => value + 1), beatMs);
    return () => window.clearTimeout(timer);
  }, [liveBpm, counting, engine, onToggleTransport]);

  return (
    <section
      aria-label="Practice tools"
      className="deck-skin pd-panel flex flex-wrap items-center gap-md px-lg py-md"
    >
      <h2 className="text-body font-semibold text-ink-1">Practice</h2>
      <span className="pd-num">
        {liveBpm} BPM · {liveStepsPerBar} steps a bar
      </span>
      <p className="min-w-0 flex-1 text-body leading-snug text-ink-2">
        {counting > 0
          ? `Count-in, ${counting} of 4 beats, then the song starts.`
          : 'The click follows the transport, and the count-in starts the song after four beats.'}
      </p>
      <div className="flex items-center gap-sm">
        <button
          type="button"
          onClick={() => setMetronome((value) => !value)}
          aria-pressed={metronome}
          className="pd-btn pd-btn-ghost"
        >
          <span className={`pd-lamp ${metronome ? 'pd-lamp-live' : ''}`} aria-hidden />
          <span className={metronome ? 'font-medium text-accent-soft' : undefined}>
            Metronome {metronome ? 'on' : 'off'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setCounting(livePlaying ? 0 : 1)}
          disabled={livePlaying || counting > 0}
          className="pd-btn pd-btn-secondary"
        >
          {counting > 0 ? `Count-in ${counting}/4` : 'Count-in 1 bar'}
        </button>
      </div>
    </section>
  );
}
