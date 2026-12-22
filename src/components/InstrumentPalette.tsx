import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Command, CornerDownLeft, Loader2, Search, Star, X } from 'lucide-react';
import { getInstrument, rankInstruments } from '../audio/instrumentCatalog';
import type { SampleLoadState } from '../audio/smplrLoader';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { INSTRUMENT_CATEGORIES, type InstrumentCategory } from '../types/universal';
import type { VaultMode } from './InstrumentVault';

export interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  group: 'Workspace' | 'Transport' | 'Deck';
  shortcut?: string;
  keywords?: string[];
  perform: () => void;
}

export function filterPaletteCommands(
  commands: readonly PaletteCommand[],
  rawQuery: string,
): PaletteCommand[] {
  const trimmed = rawQuery.trim();
  const needle = (trimmed.startsWith('>') ? trimmed.slice(1) : trimmed).trim().toLowerCase();
  if (!needle) return [...commands];
  return commands.filter((command) => {
    const haystack = [
      command.label,
      command.hint,
      command.group,
      command.shortcut ?? '',
      ...(command.keywords ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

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

interface InstrumentPaletteProps {
  open: boolean;
  mode: VaultMode;
  targetName?: string;
  accent: string;
  favorites: string[];
  getStatus: (instrumentId: string) => SampleLoadState;
  commands?: PaletteCommand[];
  onClose: () => void;
  onAudition: (instrumentId: string) => void;
  onChoose: (instrumentId: string) => void;
}

type CategoryFilter = InstrumentCategory | 'all' | 'favorites';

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
  commands = [],
  onClose,
  onAudition,
  onChoose,
}: InstrumentPaletteProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [active, setActive] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastAuditioned = useRef<string | null>(null);

  useModalFocusTrap(open, dialogRef);

  const commandOnly = query.trim().startsWith('>');

  const instrumentResults = useMemo(() => {
    if (commandOnly) return [];
    const ranked = rankInstruments(query, { limit: 60 }).map((match) => match.instrument);
    const base =
      query.trim() === ''
        ? [...new Map(
            [
              ...favorites
                .map((id) => getInstrument(id))
                .filter((instrument): instrument is NonNullable<typeof instrument> => Boolean(instrument)),
              ...ranked,
            ].map((instrument) => [instrument.instrumentId, instrument]),
          ).values()]
        : ranked;
    return base.filter((instrument) => {
      if (filter === 'favorites') return favorites.includes(instrument.instrumentId);
      if (filter === 'all') return true;
      return instrument.category === filter;
    });
  }, [query, favorites, commandOnly, filter]);

  const commandResults = useMemo(() => {
    if (commands.length === 0) return [];
    const matched = filterPaletteCommands(commands, query);
    return query.trim() === '' ? matched.slice(0, 6) : matched;
  }, [commands, query]);

  const flatItems = useMemo(
    () => [
      ...instrumentResults.map((instrument) => ({ kind: 'instrument' as const, instrument })),
      ...commandResults.map((command) => ({ kind: 'command' as const, command })),
    ],
    [instrumentResults, commandResults],
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFilter('all');
    setActive(0);
    lastAuditioned.current = null;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const item = flatItems[Math.min(active, flatItems.length - 1)];
    if (!item || item.kind !== 'instrument') return;
    if (item.instrument.instrumentId === lastAuditioned.current) return;
    lastAuditioned.current = item.instrument.instrumentId;
    const timer = window.setTimeout(() => onAudition(item.instrument.instrumentId), 180);
    return () => window.clearTimeout(timer);
  }, [active, flatItems, open, onAudition]);

  if (!open) return null;

  const chosen = flatItems[Math.min(active, Math.max(0, flatItems.length - 1))];

  const activateItem = (item: (typeof flatItems)[number] | undefined) => {
    if (!item) return;
    if (item.kind === 'instrument') {
      onChoose(item.instrument.instrumentId);
    } else {
      onClose();
      item.command.perform();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => Math.min(Math.max(0, flatItems.length - 1), current + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
      return;
    }
    if (event.key === 'Enter' && chosen) {
      event.preventDefault();
      activateItem(chosen);
    }
  };

  const chips: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'favorites', label: 'Favourites' },
    ...INSTRUMENT_CATEGORIES.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-3 pt-[8vh] backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick instrument palette"
        className="pd-float flex max-h-[78vh] w-full max-w-2xl flex-col overflow-hidden"
      >
        <div className="flex h-11 shrink-0 items-center gap-3 border-b border-hairline px-4">
          <Search size={16} className="text-ink-3" aria-hidden />
          <input
            ref={inputRef}
            data-autofocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={
              mode === 'swap'
                ? `Swap${targetName ? ` ${targetName}` : ' track'} or type ">mixer", ">export"`
                : 'Add instrument ("rhodes", "808") or run a command (">mixer")'
            }
            aria-label="Search instruments"
            className="h-11 min-w-0 flex-1 bg-transparent text-body text-ink-1 outline-none placeholder:text-ink-3"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:border-ink-3/50 hover:text-ink-1"
            aria-label="Close instrument palette"
          >
            <X size={15} aria-hidden />
          </button>
        </div>

        <div
          role="group"
          aria-label="Filter by instrument family"
          className="deck-scroll flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-hairline px-3 py-1.5"
        >
          {chips.map((chip) => {
            const on = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setFilter(chip.id);
                  setActive(0);
                }}
                aria-pressed={on}
                className={`h-7 shrink-0 rounded-tag border px-2.5 text-sm transition-colors ${
                  on
                    ? 'border-ink-3/60 bg-surface-raised text-ink-1'
                    : 'border-transparent text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-2 px-4 py-1.5">
          <span className="pd-hint text-ink-2">
            {commandOnly ? 'Studio commands' : mode === 'swap' ? `Replace ${targetName ?? 'the track voice'}` : 'Add an instrument'}
          </span>
          <span className="ml-auto flex items-baseline gap-1.5 pd-hint text-ink-3">
            <span className="pd-num text-ink-2">{flatItems.length}</span>
            {flatItems.length === 1 ? 'match' : 'matches'}
          </span>
        </div>

        <ul
          role="listbox"
          aria-label="Matching instruments"
          className="deck-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-2"
        >
          {flatItems.length === 0 ? (
            <li className="p-2">
              <div className="pd-well flex flex-wrap items-center gap-3 p-4">
                <p className="pd-body min-w-0 flex-1">
                  Nothing in the catalog matches “{query.trim()}”. Try a family chip, or clear the
                  search.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                  }}
                  className="pd-btn pd-btn-secondary h-8"
                >
                  Clear the search
                </button>
              </div>
            </li>
          ) : (
            <>
              {instrumentResults.map((instrument, index) => {
                const selected = index === active;
                const status = getStatus(instrument.instrumentId);
                const loading = status.status === 'loading';
                return (
                  <li key={instrument.instrumentId} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      aria-busy={loading || undefined}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => onChoose(instrument.instrumentId)}
                      className={`flex h-10 w-full items-center gap-2.5 rounded-control border px-3 text-left transition-colors ${
                        selected ? 'bg-surface-raised' : 'border-transparent hover:bg-surface-raised/60'
                      }`}
                      style={{ borderColor: selected ? accent : undefined }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-semibold text-ink-1">
                          {instrument.name}
                        </span>
                        <span className="block truncate pd-hint text-ink-3">
                          {CATEGORY_LABELS[instrument.category]} · {instrument.role}
                        </span>
                      </span>
                      {favorites.includes(instrument.instrumentId) ? (
                        <Star size={13} className="shrink-0 text-ink-2" aria-hidden />
                      ) : null}
                      <span className="flex shrink-0 items-center gap-1.5 pd-hint text-ink-3">
                        {loading ? (
                          <Loader2 size={12} className="animate-spin text-warn" aria-hidden />
                        ) : null}
                        {loading ? 'Loading' : instrument.backend === 'procedural' ? 'DSP voice' : 'Local pack'}
                      </span>
                      <span className="w-9 shrink-0 text-right pd-hint text-ink-2">
                        {mode === 'swap' ? 'Swap' : 'Add'}
                      </span>
                    </button>
                  </li>
                );
              })}

              {commandResults.length > 0 ? (
                <>
                  <li role="presentation" className="mt-2 border-t border-hairline px-3 pb-1 pt-2">
                    <span className="pd-hint text-ink-3">Studio commands</span>
                  </li>
                  {commandResults.map((command, offset) => {
                    const index = instrumentResults.length + offset;
                    const selected = index === active;
                    return (
                      <li key={command.id} role="presentation">
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onMouseEnter={() => setActive(index)}
                          onClick={() => activateItem({ kind: 'command', command })}
                          className={`flex h-10 w-full items-center gap-2.5 rounded-control border px-3 text-left transition-colors ${
                            selected
                              ? 'bg-surface-raised'
                              : 'border-transparent hover:bg-surface-raised/60'
                          }`}
                          style={{ borderColor: selected ? accent : undefined }}
                        >
                          <Command size={14} className="shrink-0 text-ink-3" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-body font-semibold text-ink-1">
                              {command.label}
                            </span>
                            <span className="block truncate pd-hint text-ink-3">
                              {command.group} · {command.hint}
                            </span>
                          </span>
                          {command.shortcut ? (
                            <kbd className="shrink-0 rounded-tag border border-hairline bg-surface-well px-1.5 py-0.5 text-sm text-ink-2">
                              {command.shortcut}
                            </kbd>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </>
              ) : null}
            </>
          )}
        </ul>

        <div className="flex shrink-0 items-center gap-2 border-t border-hairline px-4 py-2">
          <p className="flex items-center gap-1.5 pd-hint text-ink-3">
            <CornerDownLeft size={12} aria-hidden />
            Cmd/Ctrl+K toggles this palette · ↑↓ browse · Enter chooses · Esc closes
          </p>
          <button
            type="button"
            onClick={() => activateItem(chosen)}
            disabled={!chosen}
            className="pd-btn pd-btn-primary ml-auto h-8"
          >
            {chosen?.kind === 'command' ? 'Run' : mode === 'swap' ? 'Swap' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  );
}
