import { useRef, useState } from 'react';
import { AudioWaveform, Lock, Upload } from 'lucide-react';
import { analyzeReference, REFERENCE_MATCH_MIN_CONFIDENCE, referenceMatchGate, type ReferenceAnalysis } from '../audio/referenceAnalysis';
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
      className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <AudioWaveform size={15} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">Reference track</h2>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07] disabled:opacity-40"
        >
          <Upload size={12} /> {busy ? 'Reading…' : 'Load audio'}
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
        <p role="status" className="mt-2.5 text-[12px] leading-relaxed text-[color:var(--color-warn)]">
          {error}
        </p>
      ) : analysis ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Tempo', analysis.bpm > 0 ? `${analysis.bpm} BPM` : 'no pulse', analysis.tempoConfidence],
              ['Key', analysis.keyLabel, analysis.keyConfidence],
              ['Length', `${analysis.durationSec}s`, 1],
              ['Peak', `${Math.round(analysis.peak * 100)}%`, 1],
            ].map(([label, value, confidence]) => (
              <div
                key={String(label)}
                className="rounded-lg border border-white/[0.07] bg-deck-950/65 px-3 py-2"
              >
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">{label}</p>
                <p className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-ink">{value}</p>
                {Number(confidence) < REFERENCE_MATCH_MIN_CONFIDENCE ? (
                  <p className="mt-0.5 font-mono text-[9px] uppercase text-[color:var(--color-warn)]">
                    low confidence
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex h-6 items-end gap-1 rounded-lg bg-deck-950/50 p-1.5" aria-label="Reference energy shape">
            {analysis.energyCurve.map((value, index) => (
              <span
                key={index}
                className="flex-1 rounded-sm"
                style={{ height: `${Math.max(10, value * 100)}%`, background: `${accent}bb` }}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-muted">
              {fileName} · local estimate. Low confidence means the song has little pulse or an
              ambiguous key.
            </p>
            {onApply ? (
              referenceMatchGate(analysis).allowed && analysis.bpm > 0 ? (
                <button
                  type="button"
                  onClick={() => onApply(analysis.bpm, analysis.key)}
                  className="h-8 rounded-lg border px-3 text-[12px] font-semibold transition-colors hover:opacity-90"
                  style={{
                    borderColor: `${accent}88`,
                    backgroundColor: `${accent}1a`,
                    color: accent,
                  }}
                >
                  Match tempo & key
                </button>
              ) : (
                <span
                  role="status"
                  title={referenceMatchGate(analysis).message}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-white/[0.15] px-3 text-[12px] font-medium text-muted"
                >
                  <Lock size={12} aria-hidden />
                  {referenceMatchGate(analysis).message}
                </span>
              )
            ) : null}
          </div>
        </>
      ) : (
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Load an audio file to estimate its tempo, key, and energy shape. Nothing is uploaded.
        </p>
      )}
    </section>
  );
}
