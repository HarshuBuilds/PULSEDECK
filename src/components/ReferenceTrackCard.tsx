import { useRef, useState } from 'react';
import { AudioWaveform, Upload } from 'lucide-react';
import { analyzeReference, type ReferenceAnalysis } from '../audio/referenceAnalysis';
import type { ScaleName } from '../types/studio';

export interface ReferenceTrackCardProps {
  accent: string;
  onApply?: (bpm: number, key: ScaleName) => void;
}

/**
 * v3.10 — drop in a reference song and read its tempo, key and energy shape.
 *
 * Decoding and analysis happen in this tab. The card shows confidence and says
 * it is an estimate: tempo and key detection are suggestions, not facts.
 */
export function ReferenceTrackCard({ accent, onApply }: ReferenceTrackCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [analysis, setAnalysis] = useState<ReferenceAnalysis | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    setAnalysis(null);
    setFileName(file.name);
    let context: AudioContext | null = null;
    try {
      const data = await file.arrayBuffer();
      const AudioCtor =
        (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
        (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) throw new Error('This browser cannot decode audio files.');
      context = new AudioCtor();
      const buffer = await context.decodeAudioData(data.slice(0));
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
        buffer.getChannelData(index),
      );
      setAnalysis(analyzeReference(channels, buffer.sampleRate));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The audio file could not be read.');
    } finally {
      if (context) void context.close();
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Reference track"
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <AudioWaveform size={13} style={{ color: accent }} />
        <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink">Reference track</h2>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="ml-auto flex items-center gap-1.5 rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink disabled:opacity-40"
        >
          <Upload size={10} /> {busy ? 'Reading…' : 'Load audio'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*"
          aria-label="Load a reference audio file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void read(file);
          }}
        />
      </div>

      {error ? (
        <p role="status" className="mt-2 font-mono text-[9px] leading-relaxed text-[color:var(--color-warn)]">
          {error}
        </p>
      ) : analysis ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {[
              ['tempo', analysis.bpm > 0 ? `${analysis.bpm} BPM` : 'no pulse', analysis.tempoConfidence],
              ['key', analysis.keyLabel, analysis.keyConfidence],
              ['length', `${analysis.durationSec}s`, 1],
              ['peak', `${Math.round(analysis.peak * 100)}%`, 1],
            ].map(([label, value, confidence]) => (
              <div key={String(label)} className="rounded-md border border-white/[0.06] bg-black/20 px-1.5 py-1">
                <p className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">{label}</p>
                <p className="font-mono text-[11px] text-ink">{value}</p>
                {Number(confidence) < 0.35 ? (
                  <p className="font-mono text-[7px] uppercase tracking-[0.08em] text-[color:var(--color-warn)]">low confidence</p>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex h-4 items-end gap-0.5" aria-label="Reference energy shape">
            {analysis.energyCurve.map((value, index) => (
              <span
                key={index}
                className="flex-1 rounded-sm bg-white/25"
                style={{ height: `${Math.max(6, value * 100)}%`, background: `${accent}aa` }}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 font-mono text-[8px] leading-relaxed tracking-[0.03em] text-muted">
              {fileName} · local estimate. Low confidence means the song has little pulse or a
              ambiguous key.
            </p>
            {onApply && analysis.bpm > 0 ? (
              <button
                type="button"
                onClick={() => onApply(analysis.bpm, analysis.key)}
                className="rounded border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.08em]"
                style={{ borderColor: `${accent}66`, color: accent }}
              >
                Match tempo & key
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p className="mt-2 font-mono text-[9px] leading-relaxed tracking-[0.03em] text-muted">
          Load an audio file to estimate its tempo, key and energy shape. Nothing is uploaded.
        </p>
      )}
    </section>
  );
}
