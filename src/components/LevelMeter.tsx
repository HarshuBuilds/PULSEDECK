import { useEffect, useRef } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import type { TrackId } from '../types/studio';

const FLOOR = -54;

/** A real RMS meter for one lane, polled from that lane's own analyser node. */
export function LevelMeter({
  engine,
  trackId,
  playing,
  accent,
  compact = false,
}: {
  engine: AudioEngine;
  trackId: TrackId;
  playing: boolean;
  accent: string;
  compact?: boolean;
}) {
  const meterRef = useRef<HTMLSpanElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const peakRef = useRef<HTMLSpanElement | null>(null);
  const hold = useRef({ db: FLOOR, at: 0 });

  useEffect(() => {
    let frame = 0;
    let last = 0;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 55) return;
      last = now;

      const bar = fillRef.current;
      const peak = peakRef.current;
      if (!bar) return;

      const db = playing ? engine.getTrackLevelDb(trackId) : FLOOR;
      const percent = Math.max(0, Math.min(100, ((db - FLOOR) / -FLOOR) * 100));
      bar.style.width = `${percent}%`;
      meterRef.current?.setAttribute('aria-valuenow', String(Math.round(db)));

      if (!playing) hold.current = { db: FLOOR, at: now };
      if (db >= hold.current.db) {
        hold.current.db = db;
        hold.current.at = now;
      } else if (now - hold.current.at > 900) {
        hold.current.db = Math.max(FLOOR, hold.current.db - 0.8);
      }
      if (peak) {
        peak.style.left = `${Math.max(0, Math.min(99, ((hold.current.db - FLOOR) / -FLOOR) * 100))}%`;
        peak.style.opacity = hold.current.db > FLOOR ? '0.9' : '0';
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, trackId, playing]);

  return (
    <span
      ref={meterRef}
      className={`relative block overflow-hidden rounded-full bg-white/[0.07] ${
        compact ? 'h-1 w-full' : 'h-1.5 w-full'
      }`}
      role="meter"
      aria-label={`${trackId} level`}
      aria-valuemin={FLOOR}
      aria-valuemax={0}
      aria-valuenow={FLOOR}
      aria-valuetext={`${FLOOR} dB`}
    >
      <span
        ref={fillRef}
        className="absolute inset-y-0 left-0 rounded-full"
        style={{
          width: '0%',
          background: `linear-gradient(90deg, ${accent}, ${accent}aa)`,
          transition: 'width 60ms linear',
        }}
      />
      <span
        ref={peakRef}
        className="absolute inset-y-0 w-px bg-white/70"
        style={{ left: '0%', opacity: 0 }}
      />
    </span>
  );
}
