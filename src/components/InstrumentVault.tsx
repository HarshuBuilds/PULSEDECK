import { useEffect, useMemo, useRef, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import {
  Check,
  Clock3,
  Headphones,
  Loader2,
  Play,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import {
  INSTRUMENT_CATALOG,
  catalogSummary,
  rankInstruments,
} from '../audio/instrumentCatalog';
import type { SampleLoadState } from '../audio/smplrLoader';
import type { InstrumentDefinition } from '../types/instruments';
import { GENRE_IDS, GENRE_LABELS, type GenreId } from '../types/instruments';
import {
  INSTRUMENT_CATEGORIES,
  type InstrumentCategory,
} from '../types/universal';

const CATEGORY_LABELS: Record<InstrumentCategory, string> = {
  drums: 'Drums',
  bass: 'Bass',
  keys: 'Keys',
  melody: 'Melody',
  strings: 'Strings',
  brass: 'Brass',
  choir: 'Choir',
  pads: 'Pads',
  guitars: 'Guitars',
  world: 'World',
  electronic: 'Electronic',
};

export type VaultMode = 'add' | 'swap';

interface InstrumentVaultProps {
  open: boolean;
  mode: VaultMode;
  targetName?: string;
  accent: string;
  favorites: string[];
  recents: string[];
  getStatus: (instrumentId: string) => SampleLoadState;
  onClose: () => void;
  onToggleFavorite: (instrumentId: string) => void;
  onAudition: (instrumentId: string) => void;
  onChoose: (instrumentId: string) => void;
}

function StatusBadge({
  instrument,
  status,
}: {
  instrument: InstrumentDefinition;
  status: SampleLoadState;
}) {
  if (instrument.backend === 'procedural') {
    return (
      <span className="rounded-md border border-white/[0.1] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">
        DSP
      </span>
    );
  }
  if (status.status === 'loading') {
    return (
      <span className="flex items-center gap-1 rounded-md border border-amber-300/30 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-200">
        <Loader2 size={10} className="animate-spin" />
        {status.total > 0 ? `${Math.round((status.loaded / status.total) * 100)}%` : 'load'}
      </span>
    );
  }
  if (status.status === 'failed') {
    return (
      <span
        className="rounded-md border border-orange-300/30 bg-orange-400/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-orange-200"
        title={status.error}
      >
        local
      </span>
    );
  }
  if (status.status === 'ready') {
    return (
      <span className="rounded-md border border-emerald-300/30 bg-emerald-400/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-200">
        samples
      </span>
    );
  }
  return (
    <span className="rounded-md border border-white/[0.1] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">
      sampled
    </span>
  );
}

export function InstrumentVault({
  open,
  mode,
  targetName,
  accent,
  favorites,
  recents,
  getStatus,
  onClose,
  onToggleFavorite,
  onAudition,
  onChoose,
}: InstrumentVaultProps) {
  const [search, setSearch] = useState('');
  const [genre, setGenre] = useState<GenreId | 'all'>('all');
  const [category, setCategory] = useState<InstrumentCategory | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const summary = useMemo(() => catalogSummary(), []);
  const dialogRef = useRef<HTMLElement | null>(null);
  useModalFocusTrap(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const needle = search.trim();
    // v3.9 — rank across name, id, alias, tag and genre, not a raw substring.
    const base = needle === ''
      ? INSTRUMENT_CATALOG
      : rankInstruments(needle, { limit: 200 }).map((match) => match.instrument);
    return base.filter((instrument) => {
      if (favoritesOnly && !favorites.includes(instrument.instrumentId)) return false;
      if (genre !== 'all' && !instrument.genres.includes(genre)) return false;
      if (category !== 'all' && instrument.category !== category) return false;
      return true;
    });
  }, [search, genre, category, favoritesOnly, favorites]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Instrument vault"
        className="deck-skin deck-panel flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-white/[0.12] bg-deck-950 shadow-2xl sm:h-[86vh] sm:rounded-2xl"
      >
        <header className="flex items-center gap-3 border-b border-white/[0.08] px-5 py-3.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1]"
            style={{ color: accent, background: `${accent}16` }}
          >
            <Headphones size={16} />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Instrument vault · {mode === 'swap' ? 'swap voice' : 'add track'}
            </p>
            <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink">
              {mode === 'swap' && targetName ? `Replace ${targetName}` : 'Choose an instrument'}
            </h2>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden font-mono text-[11px] text-muted sm:inline">
              {summary.total} validated · {summary.sampled} sampled · {summary.procedural} DSP
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] text-muted transition-colors hover:border-white/25 hover:text-ink"
              aria-label="Close instrument vault"
            >
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="border-b border-white/[0.08] bg-deck-900/50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-white/[0.12] bg-deck-950 px-3 focus-within:border-white/30">
              <Search size={14} className="text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search piano, sax, sitar, jazz…"
                className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-muted/70"
                aria-label="Search instruments"
              />
            </label>

            <label className="flex items-center gap-2 text-[12px] text-muted">
              <SlidersHorizontal size={13} />
              <select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as InstrumentCategory | 'all')
                }
                className="h-10 rounded-lg border border-white/[0.12] bg-deck-950 px-2.5 text-[12px] text-ink outline-none focus:border-white/30"
                aria-label="Filter by category"
              >
                <option value="all">All families</option>
                {INSTRUMENT_CATEGORIES.map((id) => (
                  <option key={id} value={id}>
                    {CATEGORY_LABELS[id]}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => setFavoritesOnly((value) => !value)}
              aria-pressed={favoritesOnly}
              className="flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium transition-colors"
              style={{
                borderColor: favoritesOnly ? `${accent}88` : 'rgba(255,255,255,0.12)',
                backgroundColor: favoritesOnly ? `${accent}18` : 'rgba(255,255,255,0.03)',
                color: favoritesOnly ? accent : 'var(--color-ink)',
              }}
            >
              <Star size={13} fill={favoritesOnly ? 'currentColor' : 'none'} /> Favourites
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setGenre('all')}
              className="h-7 rounded-md border px-2.5 text-[11px] font-medium transition-colors"
              style={{
                borderColor: genre === 'all' ? `${accent}88` : 'rgba(255,255,255,0.1)',
                backgroundColor: genre === 'all' ? `${accent}18` : 'transparent',
                color: genre === 'all' ? accent : 'var(--color-muted)',
              }}
            >
              All genres
            </button>
            {GENRE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setGenre(id)}
                className="h-7 rounded-md border px-2.5 text-[11px] font-medium transition-colors"
                style={{
                  borderColor: genre === id ? `${accent}88` : 'rgba(255,255,255,0.1)',
                  backgroundColor: genre === id ? `${accent}18` : 'transparent',
                  color: genre === id ? accent : 'var(--color-muted)',
                }}
              >
                {GENRE_LABELS[id]}
              </button>
            ))}
          </div>
        </div>

        <div className="deck-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {search.trim() === '' && genre === 'all' && category === 'all' && !favoritesOnly && recents.length > 0 ? (
            <div className="mb-4">
              <p className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                <Clock3 size={11} /> Recently used
              </p>
              <div className="flex flex-wrap gap-2">
                {recents
                  .map((id) => INSTRUMENT_CATALOG.find((instrument) => instrument.instrumentId === id))
                  .filter((instrument): instrument is InstrumentDefinition => Boolean(instrument))
                  .map((instrument) => (
                    <button
                      key={instrument.instrumentId}
                      type="button"
                      onClick={() => onChoose(instrument.instrumentId)}
                      className="rounded-lg border border-white/[0.12] bg-deck-900 px-3 py-1.5 text-[12px] font-medium text-ink transition-colors hover:border-white/30"
                    >
                      {instrument.name}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-[13px] text-muted">
                No instrument matches that filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setGenre('all');
                  setCategory('all');
                  setFavoritesOnly(false);
                }}
                className="mt-3 h-8 rounded-lg border border-white/[0.14] px-3.5 text-[12px] font-medium text-ink transition-colors hover:border-white/30"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((instrument) => {
                const status = getStatus(instrument.instrumentId);
                const favorite = favorites.includes(instrument.instrumentId);
                return (
                  <article
                    key={instrument.instrumentId}
                    className="flex flex-col rounded-xl border border-white/[0.08] bg-deck-900/80 p-3.5 transition-colors hover:border-white/20"
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[13px] font-semibold text-ink">
                          {instrument.name}
                        </h3>
                        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                          {CATEGORY_LABELS[instrument.category]} · {instrument.role}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(instrument.instrumentId)}
                        aria-pressed={favorite}
                        aria-label={`${favorite ? 'Remove' : 'Add'} ${instrument.name} ${favorite ? 'from' : 'to'} favourites`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] transition-colors hover:border-white/25"
                        style={{ color: favorite ? '#f2c14e' : 'var(--color-muted)' }}
                      >
                        <Star size={12} fill={favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <p className="mt-2 line-clamp-2 min-h-[2.6em] text-[12px] leading-snug text-muted">
                      {instrument.description || `${instrument.name} from the PulseDeck catalog.`}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <StatusBadge instrument={instrument} status={status} />
                      {instrument.genres.slice(0, 2).map((id) => (
                        <span
                          key={id}
                          className="rounded-md border border-white/[0.07] bg-white/[0.02] px-1.5 py-0.5 font-mono text-[10px] text-muted"
                        >
                          {GENRE_LABELS[id]}
                        </span>
                      ))}
                    </div>

                    <div className="mt-3 flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onAudition(instrument.instrumentId)}
                        className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.03] text-[12px] font-medium text-ink transition-colors hover:border-white/30 hover:bg-white/[0.07]"
                        aria-label={`Audition ${instrument.name}`}
                      >
                        <Play size={11} /> Audition
                      </button>
                      <button
                        type="button"
                        onClick={() => onChoose(instrument.instrumentId)}
                        className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold text-black transition-opacity hover:opacity-90"
                        style={{ backgroundColor: accent }}
                        aria-label={`${mode === 'swap' ? 'Swap to' : 'Add'} ${instrument.name}`}
                      >
                        <Check size={12} /> {mode === 'swap' ? 'Swap' : 'Add'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <footer
          data-dialog-footer="true"
          className="border-t border-white/[0.08] bg-deck-900/70 px-5 py-2.5 text-[11px] text-muted"
        >
          Every instrument has a local voice; sampled presets upgrade once cached. Audition uses the live master chain.
        </footer>
      </section>
    </div>
  );
}
