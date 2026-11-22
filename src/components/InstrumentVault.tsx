import { useEffect, useMemo, useState } from 'react';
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
      <span className="rounded border border-white/10 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-muted">
        DSP
      </span>
    );
  }
  if (status.status === 'loading') {
    return (
      <span className="flex items-center gap-0.5 rounded border border-amber-300/25 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-amber-200">
        <Loader2 size={7} className="animate-spin" />
        {status.total > 0 ? `${Math.round((status.loaded / status.total) * 100)}%` : 'load'}
      </span>
    );
  }
  if (status.status === 'failed') {
    return (
      <span
        className="rounded border border-orange-300/25 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-orange-200"
        title={status.error}
      >
        local
      </span>
    );
  }
  if (status.status === 'ready') {
    return (
      <span className="rounded border border-emerald-300/25 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-emerald-200">
        samples
      </span>
    );
  }
  return (
    <span className="rounded border border-white/10 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-muted">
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

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return INSTRUMENT_CATALOG.filter((instrument) => {
      if (favoritesOnly && !favorites.includes(instrument.instrumentId)) return false;
      if (genre !== 'all' && !instrument.genres.includes(genre)) return false;
      if (category !== 'all' && instrument.category !== category) return false;
      if (!needle) return true;
      return (
        instrument.name.toLowerCase().includes(needle) ||
        instrument.description.toLowerCase().includes(needle) ||
        instrument.instrumentId.includes(needle) ||
        instrument.genres.some((id) => GENRE_LABELS[id].toLowerCase().includes(needle))
      );
    });
  }, [search, genre, category, favoritesOnly, favorites]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-5">
      <section
        aria-label="Instrument vault"
        className="deck-skin flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-deck-950 shadow-2xl sm:h-[86vh] sm:rounded-2xl"
      >
        <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <Headphones size={15} style={{ color: accent }} />
          <div className="min-w-0">
            <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-muted">
              Instrument vault · {mode === 'swap' ? 'swap voice' : 'add track'}
            </p>
            <h2 className="truncate text-sm font-semibold tracking-wide text-ink">
              {mode === 'swap' && targetName ? `Replace ${targetName}` : 'Choose an instrument'}
            </h2>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden font-mono text-[8px] uppercase tracking-[0.14em] text-muted sm:inline">
              {summary.total} validated · {summary.sampled} sampled · {summary.procedural} DSP
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded border border-white/10 text-muted hover:text-ink"
              aria-label="Close instrument vault"
            >
              <X size={14} />
            </button>
          </div>
        </header>

        <div className="border-b border-white/10 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-[180px] flex-1 items-center gap-1.5 rounded border border-white/10 bg-deck-900 px-2 py-1.5">
              <Search size={11} className="text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search piano, sax, sitar, jazz…"
                className="w-full bg-transparent text-[11px] text-ink outline-none placeholder:text-muted/70"
                aria-label="Search instruments"
              />
            </label>

            <label className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-[0.12em] text-muted">
              <SlidersHorizontal size={10} />
              <select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as InstrumentCategory | 'all')
                }
                className="rounded border border-white/10 bg-deck-900 px-1.5 py-1 text-[9px] text-ink"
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
              className="flex items-center gap-1 rounded border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em]"
              style={{
                borderColor: favoritesOnly ? accent : 'rgba(255,255,255,0.1)',
                color: favoritesOnly ? accent : '#a1a1aa',
              }}
            >
              <Star size={9} /> Favourites
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setGenre('all')}
              className="rounded border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em]"
              style={{
                borderColor: genre === 'all' ? accent : 'rgba(255,255,255,0.1)',
                color: genre === 'all' ? accent : '#a1a1aa',
              }}
            >
              All genres
            </button>
            {GENRE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setGenre(id)}
                className="rounded border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em]"
                style={{
                  borderColor: genre === id ? accent : 'rgba(255,255,255,0.1)',
                  color: genre === id ? accent : '#a1a1aa',
                }}
              >
                {GENRE_LABELS[id]}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {search.trim() === '' && genre === 'all' && category === 'all' && !favoritesOnly && recents.length > 0 ? (
            <div className="mb-3">
              <p className="mb-1.5 flex items-center gap-1 font-mono text-[8px] uppercase tracking-[0.18em] text-muted">
                <Clock3 size={9} /> Recently used
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recents
                  .map((id) => INSTRUMENT_CATALOG.find((instrument) => instrument.instrumentId === id))
                  .filter((instrument): instrument is InstrumentDefinition => Boolean(instrument))
                  .map((instrument) => (
                    <button
                      key={instrument.instrumentId}
                      type="button"
                      onClick={() => onChoose(instrument.instrumentId)}
                      className="rounded-full border border-white/10 px-2 py-1 text-[9px] text-ink hover:border-white/30"
                    >
                      {instrument.name}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <div className="py-12 text-center">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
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
                className="mt-2 rounded border border-white/15 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-ink"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((instrument) => {
                const status = getStatus(instrument.instrumentId);
                const favorite = favorites.includes(instrument.instrumentId);
                return (
                  <article
                    key={instrument.instrumentId}
                    className="flex flex-col rounded-lg border border-white/[0.08] bg-deck-900/70 p-2.5 transition-colors hover:border-white/20"
                  >
                    <div className="flex items-start gap-1.5">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[11px] font-semibold tracking-wide text-ink">
                          {instrument.name}
                        </h3>
                        <p className="mt-0.5 font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
                          {CATEGORY_LABELS[instrument.category]} · {instrument.role}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(instrument.instrumentId)}
                        aria-pressed={favorite}
                        aria-label={`${favorite ? 'Remove' : 'Add'} ${instrument.name} ${favorite ? 'from' : 'to'} favourites`}
                        className="flex h-5 w-5 items-center justify-center rounded border border-white/10"
                        style={{ color: favorite ? '#f2c14e' : '#71717a' }}
                      >
                        <Star size={9} fill={favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <p className="mt-1.5 line-clamp-2 min-h-[2.2em] text-[9px] leading-snug text-muted">
                      {instrument.description || `${instrument.name} from the PulseDeck catalog.`}
                    </p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <StatusBadge instrument={instrument} status={status} />
                      {instrument.genres.slice(0, 2).map((id) => (
                        <span
                          key={id}
                          className="rounded border border-white/[0.06] px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.08em] text-muted"
                        >
                          {GENRE_LABELS[id]}
                        </span>
                      ))}
                    </div>

                    <div className="mt-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onAudition(instrument.instrumentId)}
                        className="flex flex-1 items-center justify-center gap-1 rounded border border-white/15 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-ink hover:border-white/30"
                        aria-label={`Audition ${instrument.name}`}
                      >
                        <Play size={9} /> Audition
                      </button>
                      <button
                        type="button"
                        onClick={() => onChoose(instrument.instrumentId)}
                        className="flex flex-1 items-center justify-center gap-1 rounded py-1 font-mono text-[8px] font-semibold uppercase tracking-[0.12em] text-black"
                        style={{ backgroundColor: accent }}
                        aria-label={`${mode === 'swap' ? 'Swap to' : 'Add'} ${instrument.name}`}
                      >
                        <Check size={9} /> {mode === 'swap' ? 'Swap' : 'Add'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <footer className="border-t border-white/10 px-4 py-2 font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          Every instrument has a local voice; sampled presets upgrade once cached. Audition uses the live master chain.
        </footer>
      </section>
    </div>
  );
}
