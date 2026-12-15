import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Download, FileJson, Layers, Music4, X } from 'lucide-react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';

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
  /** v3.10 — small Opus/WebM file, encoded in real time. */
  onExportCompressed?: () => void;
  compressing?: boolean;
}

interface OptionRowProps {
  label: string;
  hint: string;
  checked: boolean;
  accent: string;
  icon: ReactNode;
  ariaLabel: string;
  onToggle: () => void;
}

/**
 * One full-width format toggle. The whole row is the hit target and the box on
 * the right shows the state, so a tick and its label are never far apart.
 */
function OptionRow({ label, hint, checked, accent, icon, ariaLabel, onToggle }: OptionRowProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      aria-label={ariaLabel}
      className="flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors hover:border-white/25"
      style={{
        borderColor: checked ? `${accent}77` : 'rgba(255,255,255,0.1)',
        background: checked ? `${accent}14` : 'rgba(255,255,255,0.02)',
      }}
    >
      <span className="shrink-0" style={{ color: checked ? accent : 'var(--color-muted)' }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold text-ink">{label}</span>
        <span className="mt-0.5 block text-[11px] leading-snug text-muted">{hint}</span>
      </span>
      <span
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors"
        style={{
          borderColor: checked ? accent : 'rgba(255,255,255,0.22)',
          background: checked ? accent : 'transparent',
          color: '#0b0b0e',
        }}
      >
        {checked ? <Check size={12} strokeWidth={3} /> : null}
      </span>
    </button>
  );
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
  onExportCompressed,
  compressing = false,
}: ExportDialogProps) {
  const [name, setName] = useState(baseName);
  const [includeBeats, setIncludeBeats] = useState(true);
  const [includeProject, setIncludeProject] = useState(false);
  const [includeMidi, setIncludeMidi] = useState(false);
  const [bitDepth, setBitDepth] = useState<16 | 24>(16);
  const [normalize, setNormalize] = useState(false);
  const [includeStems, setIncludeStems] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(open, dialogRef);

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

  const chip = (active: boolean) => ({
    borderColor: active ? `${accent}88` : 'rgba(255,255,255,0.14)',
    background: active ? `${accent}20` : 'rgba(255,255,255,0.03)',
    color: active ? accent : 'var(--color-muted)',
  });
  const options = (stems: boolean): ExportOptions => ({
    name: (name.trim() || baseName).slice(0, 48),
    includeBeats,
    includeProject,
    includeMidi,
    bitDepth,
    normalizeLufs: normalize ? -14 : null,
    includeStems: stems,
  });

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        className="deck-skin deck-panel flex max-h-[92vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-deck-900 shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-2.5 border-b border-white/[0.08] px-4 py-3.5">
          <Download size={16} style={{ color: accent }} />
          <h2 className="text-[15px] font-semibold text-ink">Export</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Close export dialog"
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] text-muted transition-colors hover:border-white/25 hover:text-ink disabled:opacity-35"
          >
            <X size={15} />
          </button>
        </header>

        <div className="deck-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <label className="block">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
              File name
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
              aria-label="Export file name"
              className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.12] bg-deck-950 px-3 font-mono text-[13px] text-ink outline-none transition-colors focus:border-white/30"
            />
          </label>

          <div className="rounded-xl border border-white/[0.08] bg-deck-950/70 p-3">
            <p className="flex items-center gap-2 text-[12px] font-semibold text-ink">
              <Music4 size={14} style={{ color: accent }} />
              WAV master
              <span className="ml-auto rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] uppercase text-muted">
                always
              </span>
            </p>
            <p className="mt-1 font-mono text-[11px] leading-snug text-muted">
              44.1 kHz · {bitDepth}-bit · stereo · strip → tape soft-clip → DJ filter → limiter
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                PCM depth
              </span>
              {([16, 24] as const).map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setBitDepth(depth)}
                  aria-pressed={bitDepth === depth}
                  className="h-7 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors"
                  style={chip(bitDepth === depth)}
                >
                  {depth}-bit
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-deck-950/70 p-3">
            <p className="text-[12px] font-semibold text-ink">Loudness target</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted">
              Off keeps the mastered level. On normalises the master to −14 LUFS.
            </p>
            <div
              role="group"
              aria-label="Loudness target"
              className="mt-2.5 flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                onClick={() => setNormalize(false)}
                aria-pressed={!normalize}
                className="h-7 rounded-md border px-3 font-mono text-[11px] font-medium transition-colors"
                style={chip(!normalize)}
              >
                Off
              </button>
              <button
                type="button"
                onClick={() => setNormalize(true)}
                aria-pressed={normalize}
                className="h-7 rounded-md border px-3 font-mono text-[11px] font-medium transition-colors"
                style={chip(normalize)}
              >
                −14 LUFS
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <OptionRow
              label="Include stems in this export"
              hint="Dry channel stems + master + beats.json + .mid + manifest, on one bar grid"
              checked={includeStems}
              accent={accent}
              icon={<Layers size={15} />}
              ariaLabel="Include stems in this export"
              onToggle={() => setIncludeStems((value) => !value)}
            />

            <OptionRow
              label="Remotion beats.json"
              hint="60 fps kicks, snares, section drops and frame-synced timings"
              checked={includeBeats}
              accent={accent}
              icon={<FileJson size={15} />}
              ariaLabel="Include Remotion beats.json"
              onToggle={() => setIncludeBeats((value) => !value)}
            />

            <OptionRow
              label="Project file · .json"
              hint="Every track, note, meter, space and persona — re-openable in Projects"
              checked={includeProject}
              accent={accent}
              icon={<FileJson size={15} />}
              ariaLabel="Include project file"
              onToggle={() => setIncludeProject((value) => !value)}
            />

            <OptionRow
              label="Standard MIDI · .mid"
              hint="Multi-track 960 PPQ MIDI with tempo, meter, markers & GM programs"
              checked={includeMidi}
              accent={accent}
              icon={<Music4 size={15} />}
              ariaLabel="Include standard MIDI"
              onToggle={() => setIncludeMidi((value) => !value)}
            />
          </div>

          <p className="text-[11px] leading-relaxed text-muted">
            Destination: your browser&apos;s download folder.
            {includeStems
              ? ' The render is the stem bundle (.zip), master included.'
              : ' Tick “Include stems” to add the stem bundle.'}
          </p>

          {error ? (
            <p
              className="rounded-lg border px-3 py-2 text-[12px]"
              style={{
                borderColor: 'rgba(229,176,79,0.45)',
                background: 'rgba(229,176,79,0.08)',
                color: 'var(--color-warn)',
              }}
            >
              {error}
            </p>
          ) : null}

          {lastResult ? (
            <p
              className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 font-mono text-[11px]"
              style={{ color: 'var(--color-ok)' }}
            >
              ✓ {lastResult.name} · {lastResult.kicks} kicks ·{' '}
              {(lastResult.renderMs / 1000).toFixed(2)}s render
            </p>
          ) : null}
        </div>

        <footer
          data-dialog-footer="true"
          className="shrink-0 border-t border-white/[0.08] bg-deck-950/60 px-4 py-3"
        >
          <p className="font-mono text-[10px] text-muted">
            {compressing
              ? 'Encoding the small file in real time…'
              : exporting
                ? 'Rendering offline…'
                : 'Renders faster than realtime'}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              className="mr-auto h-8 rounded-lg border border-white/[0.12] px-3 text-[12px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink disabled:opacity-35"
            >
              Cancel
            </button>
            {onExportStems ? (
              <button
                type="button"
                onClick={() => onExportStems(options(true))}
                disabled={exporting}
                title="Render the stem bundle (.zip) only, with the options above"
                className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07] disabled:opacity-35"
              >
                Stems only
              </button>
            ) : null}
            {onExportMidi ? (
              <button
                type="button"
                onClick={() => onExportMidi((name.trim() || baseName).slice(0, 48))}
                disabled={exporting || compressing}
                className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07] disabled:opacity-35"
              >
                .mid only
              </button>
            ) : null}
            {onExportCompressed ? (
              <button
                type="button"
                onClick={onExportCompressed}
                disabled={exporting || compressing}
                title="Encode a small Opus/WebM file from the same master"
                className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07] disabled:opacity-35"
              >
                {compressing ? 'Encoding…' : 'Small Opus'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onExport(options(includeStems))}
              disabled={exporting || compressing}
              className="flex h-8 items-center gap-1.5 rounded-lg border px-3.5 text-[12px] font-semibold text-black shadow-sm transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{
                borderColor: accent,
                background: accent,
              }}
            >
              <Download size={13} />
              {exporting ? 'Rendering' : 'Render & download'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
