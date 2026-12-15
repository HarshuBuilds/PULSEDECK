import { useEffect, useRef, useState } from 'react';
import { Timer, Volume2 } from 'lucide-react';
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
  accent,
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
      className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2">
          <Timer size={15} style={{ color: accent }} />
          <h2 className="text-[13px] font-semibold tracking-tight text-ink">Practice</h2>
          <span className="font-mono text-[11px] tabular-nums text-muted">
            {liveBpm} bpm · {liveStepsPerBar} steps/bar
          </span>
        </div>

        <p className="hidden text-[12px] text-muted lg:block">
          Click follows transport; count-in starts after four beats.
        </p>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMetronome((value) => !value)}
            aria-pressed={metronome}
            className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium transition-colors"
            style={{
              borderColor: metronome ? `${accent}88` : 'rgba(255,255,255,0.12)',
              backgroundColor: metronome ? `${accent}18` : 'rgba(255,255,255,0.03)',
              color: metronome ? accent : 'var(--color-ink)',
            }}
          >
            <Volume2 size={13} /> Metronome {metronome ? 'on' : 'off'}
          </button>
          <button
            type="button"
            onClick={() => setCounting(livePlaying ? 0 : 1)}
            disabled={livePlaying || counting > 0}
            className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.06] disabled:opacity-40"
          >
            {counting > 0 ? `Count-in ${counting}/4` : 'Count-in 1 bar'}
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted lg:hidden">
        The click follows the transport. The count-in starts the song after four beats.
      </p>
    </section>
  );
}
