import { useEffect, useState, type ReactNode } from 'react';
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
      className="flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left"
      style={{
        borderColor: checked ? `${accent}66` : 'rgba(255,255,255,0.1)',
        background: checked ? `${accent}12` : 'transparent',
      }}
    >
      <span className="shrink-0" style={{ color: checked ? accent : '#71717a' }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-ink">
          {label}
        </span>
        <span className="mt-0.5 block font-mono text-[9px] leading-snug tracking-[0.04em] text-muted">
          {hint}
        </span>
      </span>
      <span
        className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border"
        style={{
          borderColor: checked ? accent : 'rgba(255,255,255,0.2)',
          background: checked ? accent : 'transparent',
          color: '#0b0b0e',
        }}
      >
        {checked ? <Check size={11} strokeWidth={3} /> : null}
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
    background: active ? `${accent}1f` : 'transparent',
    color: active ? accent : '#a1a1aa',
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        className="deck-skin flex max-h-[92vh] w-full max-w-[480px] flex-col overflow-hidden rounded-xl border border-white/10 bg-deck-900 shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.07] px-3 py-2.5">
          <Download size={14} style={{ color: accent }} />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.22em] text-ink">Export</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Close export dialog"
            className="ml-auto text-muted hover:text-ink disabled:opacity-35"
          >
            <X size={15} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
          <label className="block">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
              File name
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
              aria-label="Export file name"
              className="mt-1 w-full rounded border border-white/10 bg-deck-950 px-2 py-1.5 font-mono text-[12px] text-ink outline-none focus:border-white/25"
            />
          </label>

          <div className="rounded-lg border border-white/[0.08] bg-deck-950/60 px-2.5 py-2">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-ink">
              <Music4 size={12} style={{ color: accent }} />
              WAV master
              <span className="ml-auto rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[8px] text-muted">
                always
              </span>
            </p>
            <p className="mt-1 font-mono text-[9px] uppercase leading-snug tracking-[0.06em] text-muted">
              44.1 kHz · {bitDepth}-bit · stereo · strip → tape soft-clip → DJ filter → limiter
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
                PCM depth
              </span>
              {([16, 24] as const).map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setBitDepth(depth)}
                  aria-pressed={bitDepth === depth}
                  className="rounded border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.08em]"
                  style={chip(bitDepth === depth)}
                >
                  {depth}-bit
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-white/[0.08] bg-deck-950/60 px-2.5 py-2">
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink">
              Loudness target
            </p>
            <p className="mt-1 font-mono text-[9px] leading-snug tracking-[0.04em] text-muted">
              Off keeps the mastered level. On normalises the master to −14 LUFS.
            </p>
            <div
              role="group"
              aria-label="Loudness target"
              className="mt-2 flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => setNormalize(false)}
                aria-pressed={!normalize}
                className="rounded border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.08em]"
                style={chip(!normalize)}
              >
                Off
              </button>
              <button
                type="button"
                onClick={() => setNormalize(true)}
                aria-pressed={normalize}
                className="rounded border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.08em]"
                style={chip(normalize)}
              >
                −14 LUFS
              </button>
            </div>
          </div>

          <OptionRow
            label="Include stems in this export"
            hint="dry channel stems + master + beats.json + .mid + manifest, on one bar grid"
            checked={includeStems}
            accent={accent}
            icon={<Layers size={12} />}
            ariaLabel="Include stems in this export"
            onToggle={() => setIncludeStems((value) => !value)}
          />

          <OptionRow
            label="Remotion beats.json"
            hint="60 fps kicks, snares, section drops and frame-synced timings"
            checked={includeBeats}
            accent={accent}
            icon={<FileJson size={12} />}
            ariaLabel="Include Remotion beats.json"
            onToggle={() => setIncludeBeats((value) => !value)}
          />

          <OptionRow
            label="Project file · .json"
            hint="every track, note, meter, space and persona — re-openable in Projects"
            checked={includeProject}
            accent={accent}
            icon={<FileJson size={12} />}
            ariaLabel="Include project file"
            onToggle={() => setIncludeProject((value) => !value)}
          />

          <OptionRow
            label="Standard MIDI · .mid"
            hint="multi-track 960 PPQ MIDI with tempo, meter, markers & GM programs"
            checked={includeMidi}
            accent={accent}
            icon={<Music4 size={12} />}
            ariaLabel="Include standard MIDI"
            onToggle={() => setIncludeMidi((value) => !value)}
          />

          <p className="font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-muted">
            Destination: your browser&apos;s download folder.
            {includeStems
              ? ' The render is the stem bundle (.zip), master included.'
              : ' Tick “Include stems” to add the stem bundle.'}
          </p>

          {error ? (
            <p
              className="rounded border px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.06em]"
              style={{ borderColor: 'rgba(216,163,74,0.4)', color: 'var(--color-warn)' }}
            >
              {error}
            </p>
          ) : null}

          {lastResult ? (
            <p
              className="font-mono text-[9px] uppercase tracking-[0.06em]"
              style={{ color: 'var(--color-ok)' }}
            >
              ✓ {lastResult.name} · {lastResult.kicks} kicks ·{' '}
              {(lastResult.renderMs / 1000).toFixed(2)}s render
            </p>
          ) : null}
        </div>

        <footer className="shrink-0 border-t border-white/[0.07] px-3 py-2">
          <p className="font-mono text-[9px] uppercase tracking-[0.06em] text-muted">
            {compressing
              ? 'Encoding the small file in real time…'
              : exporting
                ? 'Rendering offline…'
                : 'Renders faster than realtime'}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              className="rounded border border-white/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted hover:text-ink disabled:opacity-35"
            >
              Cancel
            </button>
            {onExportStems ? (
              <button
                type="button"
                onClick={() => onExportStems(options(true))}
                disabled={exporting}
                title="Render the stem bundle (.zip) only, with the options above"
                className="rounded border border-white/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
              >
                Stems only
              </button>
            ) : null}
            {onExportMidi ? (
              <button
                type="button"
                onClick={() => onExportMidi((name.trim() || baseName).slice(0, 48))}
                disabled={exporting || compressing}
                className="rounded border border-white/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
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
                className="rounded border border-white/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
              >
                {compressing ? 'Encoding…' : 'Small Opus'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onExport(options(includeStems))}
              disabled={exporting || compressing}
              className="flex items-center gap-1.5 rounded border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em]"
              style={{
                borderColor: `${accent}88`,
                background: `${accent}1a`,
                color: accent,
              }}
            >
              <Download size={12} />
              {exporting ? 'Rendering' : 'Render & download'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
