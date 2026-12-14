import { useEffect, useRef, useState } from 'react';
import { Gauge } from 'lucide-react';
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
 */
export function LoudnessMeter({ engine, accent, playing }: LoudnessMeterProps) {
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

  const headroom = peak > 0 ? 20 * Math.log10(Math.max(1e-6, 1 - peak)) : null;
  const clipping = peak >= 0.99;
  const quiet = lufs !== null && lufs < -30;

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-white/[0.08] bg-deck-950/70 px-3.5 py-2.5">
      <Gauge size={14} style={{ color: accent }} />
      <span className="text-[12px] font-medium text-muted">Live loudness</span>
      <span
        className="font-mono text-[13px] font-semibold tabular-nums"
        style={{ color: quiet ? 'var(--color-warn)' : 'var(--color-ink)' }}
      >
        {lufs === null || !Number.isFinite(lufs) ? '—' : `${lufs.toFixed(1)} LUFS`}
      </span>
      <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
        short-term
      </span>
      <span
        className={`ml-auto font-mono text-[11px] tabular-nums ${
          clipping ? 'font-semibold text-[color:var(--color-warn)]' : 'text-muted'
        }`}
      >
        {clipping
          ? 'CLIP'
          : headroom === null
            ? 'peak —'
            : `peak ${(peak * 100).toFixed(0)}% · ${headroom.toFixed(1)} dB headroom`}
      </span>
    </div>
  );
}
