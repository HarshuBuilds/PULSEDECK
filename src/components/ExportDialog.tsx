import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, Download, Layers, Music4, X } from 'lucide-react';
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
  ariaLabel: string;
  onToggle: () => void;
}

/**
 * One line of "also write". The whole row is the hit target; the tick sits in a
 * bezel on the left so the state reads without a second colour.
 */
function OptionRow({ label, hint, checked, ariaLabel, onToggle }: OptionRowProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      aria-label={ariaLabel}
      className="flex w-full items-start gap-sm rounded-control px-sm py-sm text-left transition-colors hover:bg-surface-raised"
    >
      <span
        aria-hidden
        className={`mt-[1px] flex h-4 w-4 shrink-0 items-center justify-center rounded-tag border transition-colors ${
          checked ? 'border-accent-soft text-accent-soft' : 'border-hairline text-transparent'
        }`}
      >
        <Check size={11} strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium text-ink-1">{label}</span>
        <span className="pd-hint block">{hint}</span>
      </span>
    </button>
  );
}

type DeliveryFormat = 'wav' | 'stems' | 'opus';

interface FormatCard {
  id: DeliveryFormat;
  label: string;
  size: string;
  use: string;
  icon: ReactNode;
}

/**
 * Export dialog. Only formats the engine actually renders are offered: the
 * mastered WAV, the stem bundle, the small Opus file, the Remotion beats.json
 * beat map and the native project JSON.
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
  const [format, setFormat] = useState<DeliveryFormat>('wav');
  const titleId = useId();
  const nameId = useId();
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

  const busy = exporting || compressing;
  const options = (stems: boolean): ExportOptions => ({
    name: (name.trim() || baseName).slice(0, 48),
    includeBeats,
    includeProject,
    includeMidi,
    bitDepth,
    normalizeLufs: normalize ? -14 : null,
    includeStems: stems,
  });

  const wavMegabytesPerMinute = (44_100 * 2 * (bitDepth / 8) * 60) / 1_000_000;
  const formats: FormatCard[] = [
    {
      id: 'wav',
      label: 'WAV master',
      size: `${wavMegabytesPerMinute.toFixed(1)} MB per minute`,
      use: 'The mastered stereo file, ready to upload or master elsewhere.',
      icon: <Music4 size={15} />,
    },
    {
      id: 'stems',
      label: 'Stems bundle',
      size: 'One .zip',
      use: 'Stems only, one file per channel, plus the master, beats.json, the .mid and a manifest.',
      icon: <Layers size={15} />,
    },
    {
      id: 'opus',
      label: 'Small Opus',
      size: '≈ 0.7 MB per minute',
      use: 'A compressed file that plays in any browser, encoded in real time.',
      icon: <Download size={15} />,
    },
  ];
  const availableFormats = formats.filter(
    (card) =>
      card.id === 'wav' ||
      (card.id === 'stems' && Boolean(onExportStems)) ||
      (card.id === 'opus' && Boolean(onExportCompressed)),
  );
  const chosen = availableFormats.some((card) => card.id === format) ? format : 'wav';

  const runExport = () => {
    if (chosen === 'stems') {
      onExportStems?.(options(true));
      return;
    }
    if (chosen === 'opus') {
      onExportCompressed?.();
      return;
    }
    onExport(options(includeStems && Boolean(onExportStems)));
  };

  const primaryLabel =
    chosen === 'stems' ? 'Export stems' : chosen === 'opus' ? 'Export Opus' : 'Export WAV';

  const segment = (active: boolean) =>
    `pd-btn h-8 px-md ${active ? 'pd-btn-secondary' : 'pd-btn-ghost'}`;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !exporting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        aria-labelledby={titleId}
        className="pd-float deck-skin flex max-h-[92vh] w-full max-w-[560px] flex-col overflow-hidden"
      >
        <header className="flex shrink-0 items-center gap-sm border-b border-hairline px-lg py-md">
          <h2 id={titleId} className="pd-head">
            Export
          </h2>
          <p className="pd-hint hidden min-w-0 truncate sm:block">
            Rendered in this tab, nothing uploaded.
          </p>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Close export dialog"
            className="pd-btn pd-btn-ghost ml-auto h-8 w-8 px-0"
          >
            <X size={16} />
          </button>
        </header>

        <div className="deck-scroll min-h-0 flex-1 space-y-lg overflow-y-auto px-lg py-lg">
          <div>
            <label htmlFor={nameId} className="pd-hint block">
              File name
            </label>
            <input
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
              aria-label="Export file name"
              className="mt-xs h-9 w-full rounded-control border border-hairline bg-surface-well px-md text-body text-ink-1 transition-colors focus:border-accent"
            />
          </div>

          <div>
            <p className="mb-sm text-body font-semibold text-ink-1">Delivery</p>
            <div className="grid grid-cols-1 gap-sm sm:grid-cols-3">
              {availableFormats.map((card) => {
                const active = card.id === chosen;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setFormat(card.id);
                      setIncludeStems(card.id === 'stems');
                    }}
                    aria-pressed={active}
                    disabled={busy}
                    className={`flex flex-col items-start gap-xs rounded-card border bg-surface-raised p-md text-left transition-colors disabled:opacity-60 ${
                      active ? 'border-accent' : 'border-hairline hover:border-ink-3'
                    }`}
                    style={active ? { borderColor: accent } : undefined}
                  >
                    <span className="flex w-full items-center gap-xs text-ink-2">
                      {card.icon}
                      <span className="text-body font-semibold text-ink-1">{card.label}</span>
                    </span>
                    <span className="pd-num-lg block">{card.size}</span>
                    <span className="pd-hint block">{card.use}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-md rounded-card border border-hairline p-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div className="min-w-0">
                <p className="text-body text-ink-1">Sample depth</p>
                <p className="pd-hint">
                  16-bit plays everywhere; 24-bit keeps the quiet detail.
                </p>
              </div>
              <div role="group" aria-label="PCM depth" className="flex gap-xs">
                {([16, 24] as const).map((depth) => (
                  <button
                    key={depth}
                    type="button"
                    onClick={() => setBitDepth(depth)}
                    aria-pressed={bitDepth === depth}
                    className={segment(bitDepth === depth)}
                  >
                    {depth}-bit
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-sm border-t border-hairline pt-md">
              <div className="min-w-0">
                <p className="text-body text-ink-1">Loudness</p>
                <p className="pd-hint">
                  Off keeps the mastered level. On normalises the master to −14 LUFS.
                </p>
              </div>
              <div role="group" aria-label="Loudness target" className="flex gap-xs">
                <button
                  type="button"
                  onClick={() => setNormalize(false)}
                  aria-pressed={!normalize}
                  className={segment(!normalize)}
                >
                  Off
                </button>
                <button
                  type="button"
                  onClick={() => setNormalize(true)}
                  aria-pressed={normalize}
                  className={segment(normalize)}
                >
                  −14 LUFS
                </button>
              </div>
            </div>
          </div>

          <div>
            <p className="mb-xs text-body font-semibold text-ink-1">Also write</p>
            <OptionRow
              label="Include stems in this export"
              hint="Dry channel stems + master + beats.json + .mid + manifest, on one bar grid"
              checked={includeStems}
              ariaLabel="Include stems in this export"
              onToggle={() =>
                setIncludeStems((value) => {
                  const next = !value;
                  setFormat(next ? 'stems' : 'wav');
                  return next;
                })
              }
            />
            <OptionRow
              label="Remotion beats.json"
              hint="60 fps kicks, snares, section drops and frame-synced timings"
              checked={includeBeats}
              ariaLabel="Include Remotion beats.json"
              onToggle={() => setIncludeBeats((value) => !value)}
            />
            <OptionRow
              label="Project file · .json"
              hint="Every track, note, meter, space and persona — re-openable in Projects"
              checked={includeProject}
              ariaLabel="Include project file"
              onToggle={() => setIncludeProject((value) => !value)}
            />
            <OptionRow
              label="Standard MIDI · .mid"
              hint="Multi-track 960 PPQ MIDI with tempo, meter, markers & GM programs"
              checked={includeMidi}
              ariaLabel="Include standard MIDI"
              onToggle={() => setIncludeMidi((value) => !value)}
            />
            <p className="mt-xs px-sm pd-hint">
              Files land in your browser&apos;s download folder.
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-control border border-danger bg-surface-well px-md py-sm text-body text-danger"
            >
              {error} Nothing was written — try again, or export the small Opus file instead.
            </p>
          ) : null}

          {lastResult ? (
            <p
              role="status"
              className="rounded-control border border-hairline bg-surface-well px-md py-sm text-body text-ink-1"
            >
              <span className="text-live">Saved</span> {lastResult.name} ·{' '}
              <span className="pd-num">{lastResult.kicks} kicks</span> ·{' '}
              <span className="pd-num">{(lastResult.renderMs / 1000).toFixed(2)}s</span>
            </p>
          ) : null}
        </div>

        <footer
          data-dialog-footer="true"
          className="shrink-0 border-t border-hairline px-lg py-md"
        >
          <div role="status" aria-busy={busy} className="mb-sm flex items-center gap-sm">
            {busy ? (
              <>
                <span
                  role="progressbar"
                  aria-label="Export progress"
                  className="h-1 flex-1 overflow-hidden rounded-full bg-surface-well"
                >
                  <span className="block h-full w-1/3 animate-pulse rounded-full bg-accent-soft" />
                </span>
                <span className="pd-hint">
                  {compressing ? 'Encoding in real time…' : 'Rendering offline…'}
                </span>
              </>
            ) : (
              <span className="pd-hint">Renders faster than realtime.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-sm">
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              className="pd-btn pd-btn-ghost"
            >
              Cancel
            </button>
            {onExportMidi ? (
              <button
                type="button"
                onClick={() => onExportMidi((name.trim() || baseName).slice(0, 48))}
                disabled={busy}
                className="pd-btn pd-btn-ghost"
              >
                .mid only
              </button>
            ) : null}
            <button
              type="button"
              onClick={runExport}
              disabled={busy}
              className="pd-btn pd-btn-primary ml-auto"
            >
              <Download size={14} />
              {exporting ? 'Rendering' : primaryLabel}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
