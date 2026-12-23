import { useEffect, useRef, useState } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { SHORT_TERM_SEC, shortTermLufs } from '../audio/loudness';

export interface LoudnessMeterProps {
  engine: AudioEngine;
  accent: string;
  playing: boolean;
}

/**
 * v3.10 — short-term loudness while the song plays.
 *
 * The export path already measures integrated LUFS. This keeps a rolling
 * `SHORT_TERM_SEC` (3 s) ring of the newest master-analyser frames and runs the
 * same K-weighted measurement over them, so the number holds still like a
 * mixer's loudness meter instead of jumping with one 46 ms frame. It also shows
 * peak and headroom, so a mix decision does not wait for a bounce.
 *
 * It is one 40px settings row, and when the transport is stopped it reads as a
 * deliberate rest rather than a broken value.
 */
export function LoudnessMeter({ engine, playing }: LoudnessMeterProps) {
  const [lufs, setLufs] = useState<number | null>(null);
  const [peak, setPeak] = useState(0);
  /** Pre-allocated 3 s ring of analyser samples, plus its write cursor. */
  const ring = useRef<Float32Array | null>(null);
  const cursor = useRef(0);
  const filled = useRef(0);

  useEffect(() => {
    if (!playing) {
      setLufs(null);
      setPeak(0);
      ring.current = null;
      cursor.current = 0;
      filled.current = 0;
      return;
    }

    const timer = window.setInterval(() => {
      const wave = engine.getWaveform();
      const sampleRate = engine.getAudioContext()?.sampleRate ?? 44_100;
      setPeak(engine.getMasterPeak());
      if (!wave || wave.length === 0) return;

      const size = Math.max(1, Math.round(SHORT_TERM_SEC * sampleRate));
      if (!ring.current || ring.current.length !== size) {
        ring.current = new Float32Array(size);
        cursor.current = 0;
        filled.current = 0;
      }

      const buffer = ring.current;
      let write = cursor.current;
      for (let index = 0; index < wave.length; index += 1) {
        buffer[write] = wave[index] ?? 0;
        write = (write + 1) % size;
      }
      cursor.current = write;
      filled.current = Math.min(size, filled.current + wave.length);

      // Oldest sample first, so the measurement reads a real timeline.
      const window = new Float32Array(filled.current);
      if (filled.current < size) {
        window.set(buffer.subarray(0, filled.current));
      } else {
        window.set(buffer.subarray(write));
        window.set(buffer.subarray(0, write), size - write);
      }
      setLufs(shortTermLufs([window], sampleRate));
    }, 300);

    return () => window.clearInterval(timer);
  }, [engine, playing]);

  const measured = lufs !== null && Number.isFinite(lufs);
  const peakDb = peak > 0 ? 20 * Math.log10(peak) : null;
  /** Positive while the bus has room left before the ceiling. */
  const headroom = peakDb === null ? null : -peakDb;
  const clipping = peak >= 0.99;
  const quiet = measured && (lufs as number) < -30;

  return (
    <div className="flex h-10 items-center gap-3">
      <span className="pd-body shrink-0 text-ink-1">Loudness</span>

      <span
        className={`pd-num-lg ${quiet ? 'text-warn' : 'text-ink-1'}`}
        aria-label="Short-term loudness"
      >
        {measured ? (lufs as number).toFixed(1) : '—'}
      </span>

      <span className="pd-hint min-w-0 truncate">
        {measured ? 'LUFS · short-term' : 'LUFS · press play to measure'}
      </span>

      <span className="pd-num ml-auto hidden shrink-0 items-center gap-2 sm:flex">
        {clipping ? (
          <span className="text-warn">clipping</span>
        ) : (
          <>
            <span className="text-ink-1">
              {peakDb === null ? '—' : `${peakDb.toFixed(1)} dB`}
            </span>
            <span className="text-ink-2">peak</span>
            <span className="text-ink-1">
              {headroom === null ? '—' : `${headroom.toFixed(1)} dB`}
            </span>
            <span className="text-ink-2">headroom</span>
          </>
        )}
      </span>
    </div>
  );
}
