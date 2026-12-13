import { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import { kWeight } from '../audio/loudness';

export interface LoudnessMeterProps {
  engine: AudioEngine;
  accent: string;
  playing: boolean;
}

/**
 * v3.10 — short-term loudness while the song plays.
 *
 * The export path already measures integrated LUFS. This reads the live master
 * analyser, applies the same K-weighting and shows a short-term estimate plus
 * peak/headroom, so a mix decision does not wait for a bounce.
 */
export function LoudnessMeter({ engine, accent, playing }: LoudnessMeterProps) {
  const [lufs, setLufs] = useState<number | null>(null);
  const [peak, setPeak] = useState(0);

  useEffect(() => {
    if (!playing) {
      setLufs(null);
      setPeak(0);
      return;
    }
    const timer = window.setInterval(() => {
      const wave = engine.getWaveform();
      const sampleRate = engine.getAudioContext()?.sampleRate ?? 44100;
      setPeak(engine.getMasterPeak());
      if (!wave || wave.length === 0) {
        setLufs(null);
        return;
      }
      const weighted = kWeight([wave], sampleRate)[0] ?? wave;
      let sum = 0;
      for (const sample of weighted) sum += sample * sample;
      const mean = sum / weighted.length;
      setLufs(mean > 1e-9 ? Math.max(-70, -0.691 + 10 * Math.log10(mean)) : -70);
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
        {lufs === null ? '—' : `${lufs.toFixed(1)} LUFS`}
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
