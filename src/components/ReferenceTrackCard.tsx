import { useRef, useState } from 'react';
import { Lock, Upload } from 'lucide-react';
import {
  analyzeReference,
  REFERENCE_MATCH_MIN_CONFIDENCE,
  referenceMatchGate,
  type ReferenceAnalysis,
} from '../audio/referenceAnalysis';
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

  const rows = analysis
    ? [
        {
          label: 'Tempo',
          value: analysis.bpm > 0 ? `${analysis.bpm} BPM` : 'no pulse',
          low: analysis.tempoConfidence < REFERENCE_MATCH_MIN_CONFIDENCE,
        },
        {
          label: 'Key',
          value: analysis.keyLabel,
          low: analysis.keyConfidence < REFERENCE_MATCH_MIN_CONFIDENCE,
        },
        { label: 'Length', value: `${analysis.durationSec}s`, low: false },
        { label: 'Peak', value: `${Math.round(analysis.peak * 100)}%`, low: false },
      ]
    : [];
  const gate = analysis ? referenceMatchGate(analysis) : null;

  return (
    <section
      aria-label="Reference track"
      className="deck-skin pd-panel p-lg"
    >
      <div className="flex flex-wrap items-center gap-sm">
        <h2 className="pd-head">Reference track</h2>
        <span className="pd-num">
          {analysis
            ? `${analysis.bpm > 0 ? analysis.bpm : '—'} BPM · ${analysis.keyLabel} · ${analysis.durationSec}s`
            : 'no file loaded'}
        </span>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="pd-btn pd-btn-secondary ml-auto"
        >
          <Upload size={13} />
          {busy ? 'Reading…' : 'Load audio'}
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
        <p role="alert" className="mt-md rounded-control border border-danger px-md py-sm text-body text-danger">
          {error} Nothing was read — load the file again, or try a WAV.
        </p>
      ) : analysis ? (
        <>
          <div className="mt-md grid grid-cols-2 gap-x-lg sm:grid-cols-4">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex items-baseline justify-between gap-xs border-b border-hairline py-xs"
              >
                <span className="flex items-center gap-xs text-sm text-ink-2">
                  {row.low ? <span className="pd-lamp pd-lamp-warn" aria-hidden /> : null}
                  {row.label}
                </span>
                <span className="pd-num-lg">{row.value}</span>
              </div>
            ))}
          </div>

          <div
            className="mt-md flex h-8 items-end gap-xs rounded-control border border-hairline bg-surface-well p-xs"
            aria-label="Reference energy shape"
          >
            {analysis.energyCurve.map((value, index) => (
              <span
                key={index}
                className="flex-1 rounded-tag"
                style={{ height: `${Math.max(10, value * 100)}%`, background: `${accent}bb` }}
              />
            ))}
          </div>

          <div className="mt-md flex flex-wrap items-center gap-md">
            <p className="min-w-0 flex-1 text-sm leading-snug text-ink-3">
              {fileName} · estimated in this tab. A low-confidence value means the song has little
              pulse or an ambiguous key.
            </p>
            {onApply ? (
              gate?.allowed && analysis.bpm > 0 ? (
                <button
                  type="button"
                  onClick={() => onApply(analysis.bpm, analysis.key)}
                  className="pd-btn pd-btn-secondary"
                >
                  Match tempo &amp; key
                </button>
              ) : (
                <span role="status" className="flex items-center gap-xs text-sm text-warn">
                  <Lock size={12} aria-hidden />
                  {gate?.message}
                </span>
              )
            ) : null}
          </div>
        </>
      ) : (
        <p className="mt-sm text-sm leading-snug text-ink-2">
          Load an audio file to estimate its tempo, key and energy shape. Nothing is uploaded.
        </p>
      )}
    </section>
  );
}
