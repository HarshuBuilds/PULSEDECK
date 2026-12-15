import { useEffect, useRef, useState } from 'react';
import { Activity, ShieldCheck, TriangleAlert, Volume2 } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';

export interface MasterOutputProps {
  engine: AudioEngine;
  playing: boolean;
  sectionName: string;
  bar: number;
  sectionBars: number;
  accent: string;
  bridgeStatus: 'connecting' | 'online' | 'offline' | 'hosted';
}

const FLOOR = -60;

const toPercent = (db: number): number =>
  Math.max(0, Math.min(100, ((db - FLOOR) / -FLOOR) * 100));

/**
 * Compact master section. Every value here is read from the live graph: two
 * analyser taps on the real L/R split plus a peak hold on the master buffer.
 */
export function MasterOutput({
  engine,
  playing,
  sectionName,
  bar,
  sectionBars,
  accent,
  bridgeStatus,
}: MasterOutputProps) {
  const playhead = useEnginePlayhead(engine);
  const livePlaying = playhead.playing || playing;
  const liveSectionName = playhead.sectionName || sectionName;
  const liveBar = playhead.bar || bar;
  const liveSectionBars = playhead.sectionBars || sectionBars;

  const [clipped, setClipped] = useState(false);
  const [volume, setVolume] = useState(() => engine.getMasterVolume());
  const leftBarRef = useRef<HTMLSpanElement | null>(null);
  const rightBarRef = useRef<HTMLSpanElement | null>(null);
  const peakTextRef = useRef<HTMLSpanElement | null>(null);
  const hold = useRef({ value: FLOOR, at: 0 });
  const clipHold = useRef(0);

  useEffect(() => {
    const applyBars = (leftDb: number, rightDb: number, peakDb: number) => {
      if (leftBarRef.current) {
        leftBarRef.current.style.width = `${toPercent(leftDb)}%`;
        leftBarRef.current.style.background =
          leftDb > -1 ? 'var(--color-warn)' : `linear-gradient(90deg, ${accent}, ${accent}cc)`;
      }
      if (rightBarRef.current) {
        rightBarRef.current.style.width = `${toPercent(rightDb)}%`;
        rightBarRef.current.style.background =
          rightDb > -1 ? 'var(--color-warn)' : `linear-gradient(90deg, ${accent}, ${accent}cc)`;
      }
      if (peakTextRef.current) {
        peakTextRef.current.textContent = peakDb > FLOOR ? `${peakDb.toFixed(1)} dB` : '—';
      }
    };

    if (!livePlaying) {
      hold.current = { value: FLOOR, at: 0 };
      applyBars(FLOOR, FLOOR, FLOOR);
      return;
    }

    let frame = 0;
    let last = 0;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;

      const [left, right] = engine.getMasterLevels();
      const linear = engine.getMasterPeak();
      const db = linear > 0 ? 20 * Math.log10(linear) : FLOOR;
      if (db >= hold.current.value) {
        hold.current.value = db;
        hold.current.at = now;
      } else if (now - hold.current.at > 1100) {
        hold.current.value = Math.max(FLOOR, hold.current.value - 0.5);
      }

      applyBars(left, right, hold.current.value);

      if (linear >= 0.999) {
        setClipped(true);
        clipHold.current = now;
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, livePlaying, accent]);

  return (
    <section
      aria-label="Master output"
      className="deck-skin deck-panel sticky bottom-2 z-30 mt-4 rounded-xl border border-white/[0.09] bg-deck-900/95 px-4 py-2.5 backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-2">
          <Volume2 size={14} style={{ color: accent }} />
          <h2 className="text-[12px] font-semibold tracking-wide text-ink">Master</h2>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-medium text-muted">Out</span>
          <input
            type="range"
            min={0}
            max={150}
            step={1}
            value={Math.round(volume * 100)}
            onChange={(event) => {
              const next = Number(event.target.value) / 100;
              setVolume(next);
              engine.setMasterVolume(next);
            }}
            onDoubleClick={() => {
              setVolume(1);
              engine.setMasterVolume(1);
            }}
            aria-label="Master volume"
            title={`Master volume ${Math.round(volume * 100)}% · double-click to reset`}
            className="w-24 sm:w-32"
            style={{ accentColor: accent }}
          />
          <span className="w-10 font-mono text-[12px] font-medium tabular-nums text-ink">
            {Math.round(volume * 100)}%
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {(['L', 'R'] as const).map((channel) => (
            <div key={channel} className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] font-semibold text-muted">{channel}</span>
              <span className="relative block h-2 w-20 overflow-hidden rounded-full bg-white/[0.08] sm:w-28">
                <span
                  ref={channel === 'L' ? leftBarRef : rightBarRef}
                  className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-75"
                  style={{
                    width: '0%',
                    background: `linear-gradient(90deg, ${accent}, ${accent}cc)`,
                  }}
                />
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-muted">Peak</span>
          <span ref={peakTextRef} className="w-14 font-mono text-[12px] tabular-nums text-ink">
            —
          </span>
          {clipped ? (
            <button
              type="button"
              onClick={() => setClipped(false)}
              title="Master clipped — click to clear"
              className="flex items-center gap-1 rounded-md border border-[color:var(--color-warn)]/50 px-2 py-0.5 text-[11px] font-semibold"
              style={{ color: 'var(--color-warn)' }}
            >
              <TriangleAlert size={11} />
              Clip
            </button>
          ) : (
            <span className="flex items-center gap-1 text-[11px] font-medium text-muted">
              <ShieldCheck size={12} style={{ color: 'var(--color-ok)' }} />
              Clean
            </span>
          )}
        </div>

        <div className="hidden items-center gap-1.5 text-[11px] text-muted lg:flex">
          <Activity size={12} />
          Tape → Filter → Limiter
        </div>

        <div className="ml-auto flex items-center gap-3 text-[11px] font-medium text-muted">
          <span className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: livePlaying ? accent : 'rgba(255,255,255,0.25)',
                boxShadow: livePlaying ? `0 0 7px ${accent}` : undefined,
              }}
            />
            <span className="font-mono tabular-nums">
              {livePlaying ? `${liveSectionName} · ${liveBar}/${liveSectionBars}` : 'Standby'}
            </span>
          </span>
          <span className="hidden sm:inline">
            {bridgeStatus === 'online'
              ? 'Bridge live'
              : bridgeStatus === 'hosted'
                ? 'Static build'
                : bridgeStatus === 'connecting'
                  ? 'Bridge linking'
                  : 'Bridge offline'}
          </span>
        </div>
      </div>
    </section>
  );
}
