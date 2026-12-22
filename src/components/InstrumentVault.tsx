import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { Clock3, Headphones, Loader2, Play, Search, Star, X } from 'lucide-react';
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
  /**
   * Optional: catalog ids already playing in the project, so the shop can mark
   * them with an accent edge and a "Loaded" lamp.
   */
  loadedIds?: readonly string[];
}

type LampTone = '' | 'pd-lamp-live' | 'pd-lamp-warn';

function statusText(
  instrument: InstrumentDefinition,
  status: SampleLoadState,
): { label: string; tone: LampTone } {
  if (instrument.backend === 'procedural') return { label: 'DSP voice', tone: '' };
  if (status.status === 'ready') return { label: 'Samples cached', tone: 'pd-lamp-live' };
  if (status.status === 'loading') {
    return {
      label:
        status.total > 0
          ? `Loading ${Math.round((status.loaded / status.total) * 100)}%`
          : 'Loading samples',
      tone: 'pd-lamp-warn',
    };
  }
  if (status.status === 'failed') return { label: 'Local pack only', tone: 'pd-lamp-warn' };
  return { label: 'Local pack', tone: '' };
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
  loadedIds = [],
}: InstrumentVaultProps) {
  const [search, setSearch] = useState('');
  const [genre, setGenre] = useState<GenreId | 'all'>('all');
  const [category, setCategory] = useState<InstrumentCategory | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const summary = useMemo(() => catalogSummary(), []);
  const dialogRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  useModalFocusTrap(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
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

  const groups = useMemo(() => {
    const map = new Map<InstrumentCategory, InstrumentDefinition[]>();
    for (const instrument of filtered) {
      const list = map.get(instrument.category);
      if (list) list.push(instrument);
      else map.set(instrument.category, [instrument]);
    }
    return INSTRUMENT_CATEGORIES.filter((id) => map.has(id)).map((id) => ({
      id,
      items: map.get(id) ?? [],
    }));
  }, [filtered]);

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-vault-row]'),
    );
    if (rows.length === 0) return;
    event.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'ArrowDown'
        ? Math.min(rows.length - 1, at + 1)
        : Math.max(0, at <= 0 ? 0 : at - 1);
    rows[next]?.focus();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Instrument vault"
        className="pd-float flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-b-none sm:h-[86vh]"
      >
        <header className="flex items-center gap-3 border-b border-hairline px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate pd-head">
              {mode === 'swap' && targetName ? `Replace ${targetName}` : 'Instrument vault'}
            </h2>
            <p className="mt-0.5 truncate pd-hint text-ink-3">
              {mode === 'swap'
                ? 'Pick the voice that replaces this track. The part stays.'
                : 'Pick an instrument; it joins the arrangement as a new track.'}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden items-baseline gap-1.5 pd-hint text-ink-3 sm:flex">
              <span className="pd-num text-ink-2">{summary.total}</span>
              validated ·
              <span className="pd-num text-ink-2">{summary.sampled}</span>
              sampled ·
              <span className="pd-num text-ink-2">{summary.procedural}</span>
              DSP
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:border-ink-3/50 hover:text-ink-1"
              aria-label="Close instrument vault"
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        </header>

        <div className="border-b border-hairline px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-control border border-hairline bg-surface-well px-3 focus-within:border-accent-soft">
              <Search size={15} className="text-ink-3" aria-hidden />
              <input
                ref={searchRef}
                data-autofocus
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    dialogRef.current
                      ?.querySelector<HTMLButtonElement>('button[data-vault-row]')
                      ?.focus();
                  }
                }}
                placeholder="Search piano, sax, sitar, jazz…"
                className="h-11 w-full bg-transparent text-body text-ink-1 outline-none placeholder:text-ink-3"
                aria-label="Search instruments"
              />
            </label>

            <button
              type="button"
              onClick={() => setFavoritesOnly((value) => !value)}
              aria-pressed={favoritesOnly}
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-control border px-3 text-body transition-colors ${
                favoritesOnly
                  ? 'border-ink-3/60 bg-surface-raised text-ink-1'
                  : 'border-hairline text-ink-2 hover:text-ink-1'
              }`}
            >
              <Star size={14} fill={favoritesOnly ? 'currentColor' : 'none'} aria-hidden />
              Favourites
            </button>
          </div>

          <div
            role="group"
            aria-label="Filter by category"
            className="deck-scroll mt-2 flex items-center gap-1.5 overflow-x-auto"
          >
            {(['all', ...INSTRUMENT_CATEGORIES] as const).map((id) => {
              const on = category === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  aria-pressed={on}
                  className={`h-7 shrink-0 rounded-tag border px-2.5 text-sm transition-colors ${
                    on
                      ? 'border-ink-3/60 bg-surface-raised text-ink-1'
                      : 'border-transparent text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                  }`}
                >
                  {id === 'all' ? 'All families' : CATEGORY_LABELS[id]}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Filter by genre"
            className="deck-scroll mt-1.5 flex items-center gap-1.5 overflow-x-auto"
          >
            {(['all', ...GENRE_IDS] as const).map((id) => {
              const on = genre === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setGenre(id)}
                  aria-pressed={on}
                  className={`h-7 shrink-0 rounded-tag border px-2.5 text-sm transition-colors ${
                    on
                      ? 'border-ink-3/60 bg-surface-raised text-ink-1'
                      : 'border-transparent text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                  }`}
                >
                  {id === 'all' ? 'All genres' : GENRE_LABELS[id]}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="deck-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5"
          onKeyDown={moveFocus}
        >
          {search.trim() === '' && genre === 'all' && category === 'all' && !favoritesOnly && recents.length > 0 ? (
            <div className="mb-3">
              <p className="mb-1.5 flex items-center gap-1.5 pd-hint text-ink-3">
                <Clock3 size={13} aria-hidden />
                Recently used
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
                      className="pd-btn pd-btn-secondary h-8"
                    >
                      {instrument.name}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <div className="pd-well flex flex-wrap items-center gap-3 p-4">
              <p className="pd-body min-w-0 flex-1">
                No instrument matches these filters. Widen the family or clear the search to see the
                whole catalog again.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setGenre('all');
                  setCategory('all');
                  setFavoritesOnly(false);
                }}
                className="pd-btn pd-btn-primary h-8"
              >
                Reset filters
              </button>
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.id} className="mb-3 last:mb-0">
                <div className="flex items-baseline gap-2 px-1 pb-1">
                  <h3 className="text-body font-semibold text-ink-1">{CATEGORY_LABELS[group.id]}</h3>
                  <span className="pd-num text-ink-3">{group.items.length}</span>
                </div>
                <ul className="divide-y divide-hairline">
                  {group.items.map((instrument) => {
                    const status = getStatus(instrument.instrumentId);
                    const favourite = favorites.includes(instrument.instrumentId);
                    const loaded = loadedIds.includes(instrument.instrumentId);
                    const state = statusText(instrument, status);
                    const busy = status.status === 'loading';
                    return (
                      <li
                        key={instrument.instrumentId}
                        className="group flex min-h-10 items-center gap-2.5 rounded-control border px-2.5 transition-colors hover:bg-surface-raised/60"
                        style={{ borderColor: loaded ? accent : 'transparent' }}
                      >
                        <div className="min-w-0 flex-1 py-1">
                          <p className="truncate text-body font-semibold leading-tight text-ink-1">
                            {instrument.name}
                          </p>
                          <p className="flex items-center gap-1.5 truncate pd-hint leading-tight text-ink-3">
                            <span aria-hidden className={`pd-lamp ${state.tone}`} />
                            <span className="truncate">
                              {CATEGORY_LABELS[instrument.category]} · {state.label}
                            </span>
                            {busy ? (
                              <Loader2 size={11} className="animate-spin text-warn" aria-hidden />
                            ) : null}
                          </p>
                        </div>

                        {loaded ? (
                          <span className="flex shrink-0 items-center gap-1.5 pd-hint text-ink-2">
                            <span aria-hidden className="pd-lamp pd-lamp-live" />
                            Loaded
                          </span>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => onAudition(instrument.instrumentId)}
                          aria-label={`Audition ${instrument.name}`}
                          title="Audition on the master chain"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink-3 transition-opacity hover:bg-surface-raised hover:text-ink-1 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
                        >
                          <Headphones size={13} aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(instrument.instrumentId)}
                          aria-pressed={favourite}
                          aria-label={`${favourite ? 'Remove' : 'Add'} ${instrument.name} ${favourite ? 'from' : 'to'} favourites`}
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-control transition-colors hover:bg-surface-raised ${
                            favourite ? 'text-warn' : 'text-ink-3 hover:text-ink-1'
                          }`}
                        >
                          <Star size={13} fill={favourite ? 'currentColor' : 'none'} aria-hidden />
                        </button>
                        <button
                          type="button"
                          data-vault-row
                          onClick={() => onChoose(instrument.instrumentId)}
                          aria-label={`${mode === 'swap' ? 'Swap to' : 'Add'} ${instrument.name}`}
                          aria-busy={busy || undefined}
                          className="flex h-7 shrink-0 items-center gap-1 rounded-control border border-hairline px-2 text-sm text-ink-2 transition-colors hover:border-ink-3/50 hover:text-ink-1"
                        >
                          <Play size={11} aria-hidden />
                          {mode === 'swap' ? 'Swap' : 'Add'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>

        <footer
          data-dialog-footer="true"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-hairline px-4 py-2 pd-hint text-ink-3 sm:px-5"
        >
          <span>Every instrument has a local voice; sampled presets upgrade once cached.</span>
          <span className="ml-auto">↑↓ move · Enter chooses · Esc closes</span>
        </footer>
      </section>
    </div>
  );
}
