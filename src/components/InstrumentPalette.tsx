import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Command, CornerDownLeft, Headphones, Search, Sparkles, X } from 'lucide-react';
import { getInstrument, rankInstruments } from '../audio/instrumentCatalog';
import type { SampleLoadState } from '../audio/smplrLoader';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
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
  commands = [],
  onClose,
  onAudition,
  onChoose,
}: InstrumentPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastAuditioned = useRef<string | null>(null);

  useModalFocusTrap(open, dialogRef);

  const commandOnly = query.trim().startsWith('>');

  const instrumentResults = useMemo(() => {
    if (commandOnly) return [];
    const ranked = rankInstruments(query, { limit: 40 }).map((match) => match.instrument);
    if (query.trim() !== '') return ranked;
    const favouriteDefs = favorites
      .map((id) => getInstrument(id))
      .filter((instrument): instrument is NonNullable<typeof instrument> => Boolean(instrument));
    const seen = new Set(favouriteDefs.map((instrument) => instrument.instrumentId));
    return [...favouriteDefs, ...ranked.filter((instrument) => !seen.has(instrument.instrumentId))];
  }, [query, favorites, commandOnly]);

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

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-3 pt-[10vh] backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick instrument palette"
        className="deck-skin deck-panel w-full max-w-xl overflow-hidden rounded-2xl border border-white/[0.14] bg-deck-950/98 shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3">
          <Search size={16} style={{ color: accent }} />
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
                : 'Add instrument ("rhodes", "808") or run command (">mixer")'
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
            {commandOnly
              ? 'Studio commands'
              : mode === 'swap'
                ? `Swap voice${targetName ? ` · ${targetName}` : ''}`
                : 'Palette · > commands'}
          </span>
          <span className="font-mono text-[10px] text-muted">
            {flatItems.length} match{flatItems.length === 1 ? '' : 'es'}
          </span>
          <span className="ml-auto flex items-center gap-1.5 font-mono text-[10px] text-muted">
            <CornerDownLeft size={10} /> run
            <span className="text-white/20">·</span>
            ↑↓ browse
          </span>
        </div>

        <ul role="listbox" aria-label="Matching instruments" className="deck-scroll max-h-[48vh] overflow-y-auto p-2">
          {flatItems.length === 0 ? (
            <li className="px-4 py-8 text-center text-[12px] text-muted">
              No instrument or command matches “{query}”.
            </li>
          ) : (
            <>
              {instrumentResults.map((instrument, index) => {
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
              })}

              {commandResults.length > 0 ? (
                <>
                  <li
                    role="presentation"
                    className="mt-1.5 border-t border-white/[0.07] px-3 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted"
                  >
                    Studio commands
                  </li>
                  {commandResults.map((command, offset) => {
                    const index = instrumentResults.length + offset;
                    const selected = index === active;
                    return (
                      <li key={command.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onMouseEnter={() => setActive(index)}
                          onClick={() => activateItem({ kind: 'command', command })}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors"
                          style={{ backgroundColor: selected ? `${accent}1e` : 'transparent' }}
                        >
                          <Command size={13} style={{ color: selected ? accent : 'var(--color-muted)' }} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-ink">
                              {command.label}
                            </span>
                            <span className="block truncate font-mono text-[10px] text-muted">
                              {command.group} · {command.hint}
                            </span>
                          </span>
                          {command.shortcut ? (
                            <kbd className="rounded border border-white/[0.12] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-muted">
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

        <div className="flex items-center gap-2.5 border-t border-white/[0.08] bg-deck-900/60 px-4 py-2.5">
          <span className="font-mono text-[10px] text-muted">
            Cmd/Ctrl+K toggles this palette · ↑↓ browse · Enter chooses
          </span>
          <button
            type="button"
            onClick={() => activateItem(chosen)}
            disabled={!chosen}
            className="ml-auto h-7 rounded-lg px-3 text-[12px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ backgroundColor: accent }}
          >
            {chosen?.kind === 'command' ? 'Run' : mode === 'swap' ? 'Swap' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  );
}
