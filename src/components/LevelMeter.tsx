import { useEffect, useRef } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import type { TrackId } from '../types/studio';

const FLOOR = -54;

/** The five console hues. A channel hue is identity: lamp, meter fill, spine. */
export type ChannelHue = 'drums' | 'bass' | 'hook' | 'pad' | 'aux';

export const CHANNEL_HUE: Record<ChannelHue, string> = {
  drums: 'var(--ch-drums)',
  bass: 'var(--ch-bass)',
  hook: 'var(--ch-hook)',
  pad: 'var(--ch-pad)',
  aux: 'var(--ch-aux)',
};

export const hueForTrack = (trackId: TrackId): ChannelHue =>
  trackId === 'drums'
    ? 'drums'
    : trackId === 'bass808'
      ? 'bass'
      : trackId === 'hook'
        ? 'hook'
        : 'pad';

export const hueForRole = (role: string): ChannelHue => {
  if (role === 'drums') return 'drums';
  if (role === 'bass') return 'bass';
  if (role === 'melody') return 'hook';
  if (role === 'keys') return 'pad';
  return 'aux';
};

/** A measured level in dBFS, or an em dash when the tap is at the floor. */
export const formatMeterDb = (db: number): string =>
  db <= FLOOR + 0.05 ? '—' : db.toFixed(1);

/**
 * A real RMS meter for one lane, polled from that lane's own analyser node.
 *
 * The track is a well; the fill is the channel's hue; the peak hold is a 1px
 * ink marker. `showValue` adds the labelled dB reading every meter deserves.
 * A lane whose tap reports below the meter's own floor reads as silence
 * instead of printing a number the meter cannot show.
 */
export function LevelMeter({
  engine,
  trackId,
  playing,
  hue,
  compact = false,
  showValue = false,
}: {
  engine: AudioEngine;
  trackId: TrackId;
  playing: boolean;
  hue?: ChannelHue;
  compact?: boolean;
  showValue?: boolean;
}) {
  const meterRef = useRef<HTMLSpanElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const peakRef = useRef<HTMLSpanElement | null>(null);
  const valueRef = useRef<HTMLSpanElement | null>(null);
  const hold = useRef({ db: FLOOR, at: 0 });
  const colour = CHANNEL_HUE[hue ?? hueForTrack(trackId)];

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

      const raw = playing ? engine.getTrackLevelDb(trackId) : FLOOR;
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
  }, [engine, trackId, playing]);

  return (
    <span className="flex w-full items-center gap-2">
      <span
        ref={meterRef}
        className={`pd-well relative block flex-1 overflow-hidden rounded-tag ${
          compact ? 'h-1' : 'h-2'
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
          className="absolute inset-y-0 left-0"
          style={{ width: '0%', background: colour, transition: 'width 60ms linear' }}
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
