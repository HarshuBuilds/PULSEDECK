import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, CornerDownLeft, Headphones, Search, Sparkles, X } from 'lucide-react';
import { getInstrument, rankInstruments } from '../audio/instrumentCatalog';
import type { SampleLoadState } from '../audio/smplrLoader';
import type { VaultMode } from './InstrumentVault';

interface InstrumentPaletteProps {
  open: boolean;
  mode: VaultMode;
  targetName?: string;
  accent: string;
  favorites: string[];
  getStatus: (instrumentId: string) => SampleLoadState;
  onClose: () => void;
  onAudition: (instrumentId: string) => void;
  onChoose: (instrumentId: string) => void;
}

function statusText(instrumentId: string, status: SampleLoadState): string {
  const instrument = getInstrument(instrumentId);
  if (instrument?.backend === 'procedural') return 'DSP';
  if (status.status === 'ready') return 'cached';
  if (status.status === 'loading') return 'loading';
  if (status.status === 'failed') return 'local pack';
  return 'local';
}

/**
 * v3.9 — Cmd/Ctrl+K quick instrument palette. Fuzzy search across name, id,
 * alias, tag and genre, arrow-key navigation, auto-audition of the highlighted
 * row, and Enter to add (or swap the selected track) without opening the full
 * 56-instrument vault.
 */
export function InstrumentPalette({
  open,
  mode,
  targetName,
  accent,
  favorites,
  getStatus,
  onClose,
  onAudition,
  onChoose,
}: InstrumentPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastAuditioned = useRef<string | null>(null);

  const results = useMemo(() => {
    const ranked = rankInstruments(query, { limit: 40 }).map((match) => match.instrument);
    if (query.trim() !== '') return ranked;
    // An empty box starts with the user's favourites, then the whole catalog.
    const favouriteDefs = favorites
      .map((id) => getInstrument(id))
      .filter((instrument): instrument is NonNullable<typeof instrument> => Boolean(instrument));
    const seen = new Set(favouriteDefs.map((instrument) => instrument.instrumentId));
    return [...favouriteDefs, ...ranked.filter((instrument) => !seen.has(instrument.instrumentId))];
  }, [query, favorites]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    lastAuditioned.current = null;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const highlighted = results[Math.min(active, results.length - 1)];
    if (!highlighted || highlighted.instrumentId === lastAuditioned.current) return;
    lastAuditioned.current = highlighted.instrumentId;
    // Auto-audition follows the highlight, but only after the list settles.
    const timer = window.setTimeout(() => onAudition(highlighted.instrumentId), 180);
    return () => window.clearTimeout(timer);
  }, [active, results, open, onAudition]);

  if (!open) return null;

  const chosen = results[Math.min(active, Math.max(0, results.length - 1))];

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => Math.min(Math.max(0, results.length - 1), current + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
      return;
    }
    if (event.key === 'Enter' && chosen) {
      event.preventDefault();
      onChoose(chosen.instrumentId);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-3 pt-[10vh] backdrop-blur-sm">
      <div
        role="dialog"
        aria-label="Quick instrument palette"
        className="deck-skin deck-panel w-full max-w-xl overflow-hidden rounded-2xl border border-white/[0.14] bg-deck-950/98 shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3">
          <Search size={16} style={{ color: accent }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={
              mode === 'swap'
                ? `Swap${targetName ? ` ${targetName}` : ' track'} — try "rhodes" or "808"`
                : 'Add an instrument — try "rhodes" or "808"'
            }
            aria-label="Search instruments"
            className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted/65"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.12] text-muted transition-colors hover:border-white/25 hover:text-ink"
            aria-label="Close instrument palette"
          >
            <X size={13} />
          </button>
        </div>

        <div className="flex items-center gap-2.5 border-b border-white/[0.06] bg-deck-900/50 px-4 py-1.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            {mode === 'swap' ? `Swap voice${targetName ? ` · ${targetName}` : ''}` : 'Add track'}
          </span>
          <span className="font-mono text-[10px] text-muted">
            {results.length} match{results.length === 1 ? '' : 'es'}
          </span>
          <span className="ml-auto flex items-center gap-1.5 font-mono text-[10px] text-muted">
            <CornerDownLeft size={10} /> add
            <span className="text-white/20">·</span>
            ↑↓ browse
          </span>
        </div>

        <ul role="listbox" aria-label="Matching instruments" className="deck-scroll max-h-[48vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <li className="px-4 py-8 text-center text-[12px] text-muted">
              No instrument matches “{query}”.
            </li>
          ) : (
            results.map((instrument, index) => {
              const selected = index === active;
              const status = getStatus(instrument.instrumentId);
              return (
                <li key={instrument.instrumentId}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => onChoose(instrument.instrumentId)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors"
                    style={{ backgroundColor: selected ? `${accent}1e` : 'transparent' }}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: selected ? accent : 'rgba(255,255,255,0.18)' }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">
                        {instrument.name}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-muted">
                        {instrument.category} · {(instrument.aliases ?? []).slice(0, 3).join(', ') || instrument.instrumentId}
                      </span>
                    </span>
                    {favorites.includes(instrument.instrumentId) ? (
                      <Sparkles size={12} style={{ color: accent }} />
                    ) : null}
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">
                      {statusText(instrument.instrumentId, status)}
                    </span>
                    <span className="flex w-5 justify-center">
                      {selected ? (
                        <Headphones size={13} style={{ color: accent }} />
                      ) : (
                        <Check size={13} className="text-transparent" />
                      )}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex items-center gap-2.5 border-t border-white/[0.08] bg-deck-900/60 px-4 py-2.5">
          <span className="font-mono text-[10px] text-muted">
            Cmd/Ctrl+K toggles this palette · ↑↓ browse · Enter chooses
          </span>
          <button
            type="button"
            onClick={() => chosen && onChoose(chosen.instrumentId)}
            disabled={!chosen}
            className="ml-auto h-7 rounded-lg px-3 text-[12px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ backgroundColor: accent }}
          >
            {mode === 'swap' ? 'Swap' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  );
}
