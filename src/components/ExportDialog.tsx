import { useEffect, useState } from 'react';
import { Check, Download, FileJson, Layers, Music4, X } from 'lucide-react';

export interface ExportOptions {
  name: string;
  includeBeats: boolean;
  includeProject: boolean;
  includeMidi: boolean;
  /** v3.2 — PCM depth of the WAV master. */
  bitDepth: 16 | 24;
  /** v3.2 — normalise the master to this LUFS target (`null` = leave it). */
  normalizeLufs: number | null;
  /** v3.2 — render per-channel stems into one ZIP instead of loose files. */
  includeStems: boolean;
}

export interface ExportDialogProps {
  open: boolean;
  accent: string;
  baseName: string;
  exporting: boolean;
  lastResult: { name: string; renderMs: number; kicks: number } | null;
  error: string | null;
  onClose: () => void;
  onExport: (options: ExportOptions) => void;
  onExportMidi?: (name: string) => void;
  /** v3.2 — the stem bundle is rendered by the same exporter, separately. */
  onExportStems?: (options: ExportOptions) => void;
}

/**
 * Export dialog. Only formats the engine actually renders are offered: the
 * mastered WAV, the Remotion beats.json beat map, and the native project JSON.
 */
export function ExportDialog({
  open,
  accent,
  baseName,
  exporting,
  lastResult,
  error,
  onClose,
  onExport,
  onExportMidi,
  onExportStems,
}: ExportDialogProps) {
  const [name, setName] = useState(baseName);
  const [includeBeats, setIncludeBeats] = useState(true);
  const [includeProject, setIncludeProject] = useState(false);
  const [includeMidi, setIncludeMidi] = useState(false);
  const [bitDepth, setBitDepth] = useState<16 | 24>(16);
  const [normalize, setNormalize] = useState(false);
  const [includeStems, setIncludeStems] = useState(false);

  useEffect(() => {
    if (open) setName(baseName);
  }, [open, baseName]);

  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !exporting) onClose();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open, exporting, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        className="deck-skin w-full max-w-[440px] overflow-hidden rounded-xl border border-white/10 bg-deck-900 shadow-2xl"
      >
        <header className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-2">
          <Download size={13} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.22em] text-ink">Export</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Close export dialog"
            className="ml-auto text-muted hover:text-ink disabled:opacity-35"
          >
            <X size={13} />
          </button>
        </header>

        <div className="space-y-2.5 p-3">
          <label className="block">
            <span className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
              File name
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
              aria-label="Export file name"
              className="mt-0.5 w-full rounded border border-white/10 bg-deck-950 px-2 py-1.5 font-mono text-[10px] text-ink outline-none focus:border-white/25"
            />
          </label>

          <div className="rounded-lg border border-white/[0.07] bg-deck-950/60 px-2 py-1.5">
            <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
              <Music4 size={10} style={{ color: accent }} />
              WAV master
              <span className="ml-auto rounded bg-white/[0.06] px-1 font-mono text-[6px] text-muted">
                always
              </span>
            </p>
            <p className="mt-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
              44.1 kHz · {bitDepth}-bit · stereo · strip → tape soft-clip → DJ filter → limiter
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {([16, 24] as const).map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setBitDepth(depth)}
                  aria-pressed={bitDepth === depth}
                  className="rounded border px-1.5 py-0.5 font-mono text-[6px] uppercase tracking-[0.08em]"
                  style={{
                    borderColor: bitDepth === depth ? `${accent}77` : 'rgba(255,255,255,0.1)',
                    color: bitDepth === depth ? accent : '#a1a1aa',
                  }}
                >
                  {depth}-bit
                </button>
              ))}
              <button
                type="button"
                onClick={() => setNormalize((value) => !value)}
                aria-pressed={normalize}
                className="rounded border px-1.5 py-0.5 font-mono text-[6px] uppercase tracking-[0.08em]"
                style={{
                  borderColor: normalize ? `${accent}77` : 'rgba(255,255,255,0.1)',
                  color: normalize ? accent : '#a1a1aa',
                }}
              >
                −14 LUFS
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIncludeStems((value) => !value)}
            aria-pressed={includeStems}
            className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left"
            style={{
              borderColor: includeStems ? `${accent}55` : 'rgba(255,255,255,0.08)',
              background: includeStems ? `${accent}0d` : 'transparent',
            }}
          >
            <Layers size={11} style={{ color: includeStems ? accent : '#71717a' }} />
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Stem bundle · .zip
              </span>
              <span className="block font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                dry channel stems + master + beats.json + .mid + manifest, on one bar grid
              </span>
            </span>
            <span
              className="flex h-4 w-4 items-center justify-center rounded border"
              style={{
                borderColor: includeStems ? accent : 'rgba(255,255,255,0.15)',
                background: includeStems ? accent : 'transparent',
                color: '#0b0b0e',
              }}
            >
              {includeStems ? <Check size={9} strokeWidth={3} /> : null}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIncludeBeats((value) => !value)}
            aria-pressed={includeBeats}
            className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left"
            style={{
              borderColor: includeBeats ? `${accent}55` : 'rgba(255,255,255,0.08)',
              background: includeBeats ? `${accent}0d` : 'transparent',
            }}
          >
            <FileJson size={11} style={{ color: includeBeats ? accent : '#71717a' }} />
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Remotion beats.json
              </span>
              <span className="block font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                60 fps kicks, snares, section drops and frame-synced timings
              </span>
            </span>
            <span
              className="flex h-4 w-4 items-center justify-center rounded border"
              style={{
                borderColor: includeBeats ? accent : 'rgba(255,255,255,0.15)',
                background: includeBeats ? accent : 'transparent',
                color: '#0b0b0e',
              }}
            >
              {includeBeats ? <Check size={9} strokeWidth={3} /> : null}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIncludeProject((value) => !value)}
            aria-pressed={includeProject}
            className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left"
            style={{
              borderColor: includeProject ? `${accent}55` : 'rgba(255,255,255,0.08)',
              background: includeProject ? `${accent}0d` : 'transparent',
            }}
          >
            <FileJson size={11} style={{ color: includeProject ? accent : '#71717a' }} />
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Project file · .json
              </span>
              <span className="block font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                every track, note, meter, space and persona — re-openable in Projects
              </span>
            </span>
            <span
              className="flex h-4 w-4 items-center justify-center rounded border"
              style={{
                borderColor: includeProject ? accent : 'rgba(255,255,255,0.15)',
                background: includeProject ? accent : 'transparent',
                color: '#0b0b0e',
              }}
            >
              {includeProject ? <Check size={9} strokeWidth={3} /> : null}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIncludeMidi((value) => !value)}
            aria-pressed={includeMidi}
            className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left"
            style={{
              borderColor: includeMidi ? `${accent}55` : 'rgba(255,255,255,0.08)',
              background: includeMidi ? `${accent}0d` : 'transparent',
            }}
          >
            <Music4 size={11} style={{ color: includeMidi ? accent : '#71717a' }} />
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Standard MIDI · .mid
              </span>
              <span className="block font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                multi-track 960 PPQ MIDI with tempo, meter, markers &amp; GM programs
              </span>
            </span>
            <span
              className="flex h-4 w-4 items-center justify-center rounded border"
              style={{
                borderColor: includeMidi ? accent : 'rgba(255,255,255,0.15)',
                background: includeMidi ? accent : 'transparent',
                color: '#0b0b0e',
              }}
            >
              {includeMidi ? <Check size={9} strokeWidth={3} /> : null}
            </span>
          </button>

          <p className="font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
            Destination: your browser&apos;s download folder.
            {includeStems
              ? ' Stem mode renders the ZIP (master included) instead of loose files.'
              : ' Tick Stem bundle to get per-channel stems.'}
          </p>

          {error ? (
            <p
              className="rounded border px-2 py-1 font-mono text-[7px] uppercase tracking-[0.08em]"
              style={{ borderColor: 'rgba(216,163,74,0.4)', color: 'var(--color-warn)' }}
            >
              {error}
            </p>
          ) : null}

          {lastResult ? (
            <p className="font-mono text-[6px] uppercase tracking-[0.08em]" style={{ color: 'var(--color-ok)' }}>
              ✓ {lastResult.name} · {lastResult.kicks} kicks ·{' '}
              {(lastResult.renderMs / 1000).toFixed(2)}s render
            </p>
          ) : null}
        </div>

        <footer className="flex items-center gap-2 border-t border-white/[0.07] px-3 py-2">
          <span className="font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
            {exporting ? 'Rendering offline…' : 'Renders faster than realtime'}
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="ml-auto rounded border border-white/10 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted hover:text-ink disabled:opacity-35"
          >
            Cancel
          </button>
          {onExportStems ? (
            <button
              type="button"
              onClick={() =>
                onExportStems({
                  name: (name.trim() || baseName).slice(0, 48),
                  includeBeats,
                  includeProject,
                  includeMidi,
                  bitDepth,
                  normalizeLufs: normalize ? -14 : null,
                  includeStems: true,
                })
              }
              disabled={exporting}
              className="rounded border border-white/10 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
            >
              Stems
            </button>
          ) : null}
          {onExportMidi ? (
            <button
              type="button"
              onClick={() => onExportMidi((name.trim() || baseName).slice(0, 48))}
              disabled={exporting}
              className="rounded border border-white/10 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
            >
              .mid only
            </button>
          ) : null}
          <button
            type="button"
            onClick={() =>
              onExport({
                name: (name.trim() || baseName).slice(0, 48),
                includeBeats,
                includeProject,
                includeMidi,
                bitDepth,
                normalizeLufs: normalize ? -14 : null,
                includeStems,
              })
            }
            disabled={exporting}
            className="flex items-center gap-1 rounded border px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em]"
            style={{
              borderColor: `${accent}88`,
              background: `${accent}1a`,
              color: accent,
            }}
          >
            <Download size={10} />
            {exporting ? 'Rendering' : 'Render & download'}
          </button>
        </footer>
      </div>
    </div>
  );
}
