import { useEffect, useRef } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { CHANNEL_HUE, formatMeterDb, type ChannelHue } from './LevelMeter';

/**
 * v3.14 — per-strip meter for a dynamic channel (item 9).
 *
 * The Racksmith pattern: every strip shows its own level, not just the four
 * core lanes. This polls the channel's post-strip analyser through
 * `engine.getChannelLevelDb`, so the meter shows what the EQ/drive chain
 * actually sends — the same signal the Mix Doctor scans. It reuses the
 * `LevelMeter` well/fill/peak shape and stays silent when stopped.
 */

const FLOOR = -54;

export function ChannelLevelMeter({
  engine,
  channelId,
  channelName,
  playing,
  hue = 'aux',
  showValue = false,
}: {
  engine: AudioEngine;
  channelId: string;
  channelName: string;
  playing: boolean;
  hue?: ChannelHue;
  showValue?: boolean;
}) {
  const meterRef = useRef<HTMLSpanElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const peakRef = useRef<HTMLSpanElement | null>(null);
  const valueRef = useRef<HTMLSpanElement | null>(null);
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

      const raw = playing ? engine.getChannelLevelDb(channelId) : FLOOR;
      const db = Math.max(FLOOR, Math.min(0, raw));
      const percent = Math.max(0, Math.min(100, ((db - FLOOR) / -FLOOR) * 100));
      bar.style.width = `${percent}%`;
      meterRef.current?.setAttribute('aria-valuenow', String(Math.round(db)));
      meterRef.current?.setAttribute(
        'aria-valuetext',
        db > FLOOR ? `${db.toFixed(1)} dB` : `${FLOOR} dB`,
      );
      if (valueRef.current) valueRef.current.textContent = formatMeterDb(db);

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
  }, [engine, channelId, playing]);

  return (
    <span className="flex w-full items-center gap-2">
      <span
        ref={meterRef}
        className="pd-well relative block h-2 flex-1 overflow-hidden rounded-tag"
        role="meter"
        aria-label={`${channelName} level`}
        aria-valuemin={FLOOR}
        aria-valuemax={0}
        aria-valuenow={FLOOR}
        aria-valuetext={`${FLOOR} dB`}
      >
        <span
          ref={fillRef}
          className="absolute inset-y-0 left-0"
          style={{
            width: '0%',
            background: CHANNEL_HUE[hue],
            transition: 'width 60ms linear',
          }}
        />
        <span
          ref={peakRef}
          className="absolute inset-y-0 w-px bg-ink-1"
          style={{ left: '0%', opacity: 0 }}
        />
      </span>
      {showValue ? (
        <span ref={valueRef} className="pd-num w-11 shrink-0 text-right text-ink-1">
          —
        </span>
      ) : null}
    </span>
  );
}
