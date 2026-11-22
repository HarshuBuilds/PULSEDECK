import { useEffect, useRef, useState } from 'react';
import { Activity, ShieldCheck, TriangleAlert, Volume2 } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';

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
  const [levels, setLevels] = useState<[number, number]>([FLOOR, FLOOR]);
  const [peak, setPeak] = useState(FLOOR);
  const [clipped, setClipped] = useState(false);
  const [volume, setVolume] = useState(() => engine.getMasterVolume());
  const hold = useRef({ value: FLOOR, at: 0 });
  const clipHold = useRef(0);

  useEffect(() => {
    let frame = 0;
    let last = 0;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;

      if (!playing) {
        setLevels([FLOOR, FLOOR]);
        if (now - clipHold.current > 900) setPeak(FLOOR);
        return;
      }

      const [left, right] = engine.getMasterLevels();
      setLevels([left, right]);

      const linear = engine.getMasterPeak();
      const db = linear > 0 ? 20 * Math.log10(linear) : FLOOR;
      if (db >= hold.current.value) {
        hold.current.value = db;
        hold.current.at = now;
      } else if (now - hold.current.at > 1100) {
        hold.current.value = Math.max(FLOOR, hold.current.value - 0.5);
      }
      setPeak(hold.current.value);

      if (linear >= 0.999) {
        setClipped(true);
        clipHold.current = now;
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, playing]);

  return (
    <section
      aria-label="Master output"
      className="deck-skin sticky bottom-0 z-30 mt-3 rounded-xl border border-white/[0.07] bg-deck-900/95 px-3 py-2 backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5">
          <Volume2 size={12} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.22em] text-ink">Master</h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">Out</span>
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
            aria-label="Master volume"
            title={`Master volume ${Math.round(volume * 100)}%`}
            className="h-1 w-24 cursor-pointer appearance-none rounded-full bg-white/10 accent-[var(--accent)] sm:w-32"
            style={{ accentColor: accent }}
          />
          <span className="w-9 font-mono text-[8px] tabular-nums text-muted">
            {Math.round(volume * 100)}%
          </span>
        </div>

        <div className="flex items-end gap-1.5">
          {(['L', 'R'] as const).map((channel, index) => {
            const db = levels[index] ?? FLOOR;
            return (
              <div key={channel} className="flex items-center gap-1">
                <span className="font-mono text-[7px] text-muted">{channel}</span>
                <span className="relative block h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.08] sm:w-28">
                  <span
                    className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-75"
                    style={{
                      width: `${toPercent(db)}%`,
                      background:
                        db > -1
                          ? 'var(--color-warn)'
                          : `linear-gradient(90deg, ${accent}, ${accent}bb)`,
                    }}
                  />
                </span>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">Peak</span>
          <span className="w-11 font-mono text-[8px] tabular-nums text-ink">
            {peak > FLOOR ? `${peak.toFixed(1)} dB` : '—'}
          </span>
          {clipped ? (
            <button
              type="button"
              onClick={() => setClipped(false)}
              title="Master clipped — click to clear"
              className="flex items-center gap-1 rounded border border-[color:var(--color-warn)]/50 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em]"
              style={{ color: 'var(--color-warn)' }}
            >
              <TriangleAlert size={9} />
              Clip
            </button>
          ) : (
            <span className="flex items-center gap-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              <ShieldCheck size={9} style={{ color: 'var(--color-ok)' }} />
              Clean
            </span>
          )}
        </div>

        <div className="hidden items-center gap-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted md:flex">
          <Activity size={9} />
          Tape → filter → limiter
        </div>

        <div className="ml-auto flex items-center gap-3 font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
          <span className="flex items-center gap-1">
            <span
              className="h-1 w-1 rounded-full"
              style={{
                background: playing ? accent : 'rgba(255,255,255,0.22)',
                boxShadow: playing ? `0 0 7px ${accent}` : undefined,
              }}
            />
            {playing ? `${sectionName} · ${bar}/${sectionBars}` : 'Standby'}
          </span>
          <span className="hidden sm:inline">
            {bridgeStatus === 'online'
              ? 'bridge live'
              : bridgeStatus === 'hosted'
                ? 'static build'
                : bridgeStatus === 'connecting'
                  ? 'bridge linking'
                  : 'bridge offline'}
          </span>
        </div>
      </div>
    </section>
  );
}
