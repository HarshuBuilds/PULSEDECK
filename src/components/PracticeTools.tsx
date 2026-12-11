import { useEffect, useRef, useState } from 'react';
import { Timer, Volume2 } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';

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
  const [metronome, setMetronome] = useState(false);
  const [counting, setCounting] = useState(0);
  const lastBarRef = useRef(-1);

  useEffect(() => {
    if (!playing || !metronome) {
      lastBarRef.current = -1;
      return;
    }
    if (step % Math.max(1, stepsPerBar) !== 0) return;
    const bar = Math.floor(step / Math.max(1, stepsPerBar));
    if (bar === lastBarRef.current) return;
    lastBarRef.current = bar;
    engine.playUiClick('pad');
  }, [engine, metronome, playing, step, stepsPerBar]);

  useEffect(() => {
    if (counting <= 0) return;
    if (counting > 4) {
      setCounting(0);
      onToggleTransport();
      return;
    }
    engine.playUiClick(counting === 1 ? 'pad' : 'toggle');
    const beatMs = (60 / Math.max(30, bpm)) * 1000;
    const timer = window.setTimeout(() => setCounting((value) => value + 1), beatMs);
    return () => window.clearTimeout(timer);
  }, [bpm, counting, engine, onToggleTransport]);

  return (
    <section
      aria-label="Practice tools"
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Timer size={12} style={{ color: accent }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">Practice</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.1em] text-muted">
          {bpm} bpm · {stepsPerBar} steps/bar
        </span>
        <button
          type="button"
          onClick={() => setMetronome((value) => !value)}
          aria-pressed={metronome}
          className="ml-auto flex items-center gap-1 rounded border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.08em]"
          style={{
            borderColor: metronome ? `${accent}88` : 'rgba(255,255,255,0.12)',
            color: metronome ? accent : '#a1a1aa',
          }}
        >
          <Volume2 size={9} /> Metronome {metronome ? 'on' : 'off'}
        </button>
        <button
          type="button"
          onClick={() => setCounting(playing ? 0 : 1)}
          disabled={playing || counting > 0}
          className="rounded border border-white/10 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.08em] text-muted disabled:opacity-35"
        >
          {counting > 0 ? `Count-in ${counting}/4` : 'Count-in 1 bar'}
        </button>
      </div>
      <p className="mt-1 font-mono text-[8px] leading-relaxed tracking-[0.03em] text-muted">
        The click follows the transport. The count-in starts the song after four beats.
      </p>
    </section>
  );
}
