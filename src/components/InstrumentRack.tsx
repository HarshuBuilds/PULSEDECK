import { useState } from 'react';
import { ChevronDown, Headphones, Pencil, Plus, Trash2, VolumeX } from 'lucide-react';
import type { TrackChannel } from '../types/universal';
import type { SampleLoadState } from '../audio/smplrLoader';
import { INSTRUMENT_CATALOG, getInstrument } from '../audio/instrumentCatalog';

interface InstrumentRackProps {
  channels: TrackChannel[];
  accent: string;
  selectedId: string | null;
  getStatus: (instrumentId: string) => SampleLoadState;
  onSelect: (channelId: string) => void;
  onAdd: () => void;
  onSwap: (channelId: string) => void;
  onRemove: (channelId: string) => void;
  onEdit: (channelId: string) => void;
  onMix: (
    channelId: string,
    patch: { volume?: number; pan?: number; mute?: boolean; solo?: boolean },
  ) => void;
  onAudition: (channelId: string) => void;
  /** v3.9 — one-click role-filtered swap without opening the full vault. */
  onQuickSwap?: (channelId: string, instrumentId: string) => void;
  favorites?: string[];
  /**
   * Optional: add one catalog instrument straight from the empty state's
   * suggestions. Falls back to opening the vault when a caller does not pass it.
   */
  onAddInstrument?: (instrumentId: string) => void;
}

type LampTone = 'live' | 'warn' | 'neutral';

function loadState(
  instrumentId: string,
  status: SampleLoadState,
): { label: string; tone: LampTone } {
  const instrument = getInstrument(instrumentId);
  if (instrument?.backend === 'procedural') return { label: 'DSP voice', tone: 'neutral' };
  if (status.status === 'ready') return { label: 'Samples cached', tone: 'live' };
  if (status.status === 'loading') {
    return {
      label:
        status.total > 0
          ? `Loading ${Math.round((status.loaded / status.total) * 100)}%`
          : 'Loading samples',
      tone: 'neutral',
    };
  }
  if (status.status === 'failed') return { label: 'Local pack only', tone: 'warn' };
  return { label: 'Local pack ready', tone: 'neutral' };
}

const LAMP_TONE: Record<LampTone, string> = {
  live: 'pd-lamp-live',
  warn: 'pd-lamp-warn',
  neutral: '',
};

/** The fastest ways in, chosen from the catalog for a first-run rack. */
const SUGGESTED_IDS = ['bright_piano', 'string_ensemble', 'sitar', 'cello'];

/**
 * v1.3 — instrument rack for every dynamic track. The four 1.0 lanes keep their
 * own hardware mixer; this is where the universal catalog becomes playable.
 */
export function InstrumentRack({
  channels,
  accent,
  selectedId,
  getStatus,
  onSelect,
  onAdd,
  onSwap,
  onRemove,
  onEdit,
  onMix,
  onAudition,
  onQuickSwap,
  favorites = [],
  onAddInstrument,
}: InstrumentRackProps) {
  const [quickSwap, setQuickSwap] = useState<string | null>(null);
  const empty = channels.length === 0;
  const suggestions = SUGGESTED_IDS.map((id) => getInstrument(id)).filter(
    (entry): entry is NonNullable<ReturnType<typeof getInstrument>> => Boolean(entry),
  );

  const addSuggested = (instrumentId: string) => {
    if (onAddInstrument) onAddInstrument(instrumentId);
    else onAdd();
  };

  return (
    <section aria-label="Instrument rack" className="pd-panel p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="pd-head">Instrument rack</h2>
        {empty ? (
          <span className="pd-hint">Nothing layered yet</span>
        ) : (
          <p className="pd-hint flex items-baseline gap-1.5">
            <span className="pd-num text-ink-1">{channels.length}</span>
            <span>{channels.length === 1 ? 'track' : 'tracks'} over the core lanes</span>
          </p>
        )}
        {empty ? null : (
          <button
            type="button"
            onClick={onAdd}
            className="pd-btn pd-btn-secondary ml-auto h-8 px-3"
          >
            <Plus size={14} aria-hidden />
            Add instrument
          </button>
        )}
      </header>

      {empty ? (
        <div className="pd-well mt-3 p-4">
          <p className="pd-body max-w-[62ch] text-ink-1">
            The four core lanes are playing. Layer a piano, a string section, or a sitar on top and
            it joins the arrangement right away.
          </p>
          {onAddInstrument ? null : (
            <p className="pd-body mt-1 text-ink-2">
              The picker opens with every catalog voice: {suggestions.map((entry) => entry.name).join(', ')}.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={onAdd} className="pd-btn pd-btn-primary">
              <Plus size={14} aria-hidden />
              Add instrument
            </button>
            {onAddInstrument
              ? suggestions.map((entry) => (
                  <button
                    key={entry.instrumentId}
                    type="button"
                    onClick={() => addSuggested(entry.instrumentId)}
                    aria-label={`Add ${entry.name}`}
                    className="pd-btn pd-btn-secondary h-8"
                  >
                    <span>{entry.name}</span>
                    <span className="pd-hint capitalize">{entry.category}</span>
                  </button>
                ))
              : null}
          </div>
        </div>
      ) : (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {channels.map((channel) => {
            const instrument = getInstrument(channel.instrumentId);
            const status = getStatus(channel.instrumentId);
            const state = loadState(channel.instrumentId, status);
            const selected = channel.id === selectedId;
            const swaps = [
              ...new Set([
                ...favorites
                  .map((id) => getInstrument(id))
                  .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
                  .filter((entry) => entry.role === channel.role),
                ...INSTRUMENT_CATALOG.filter(
                  (entry) => entry.role === channel.role && entry.instrumentId !== channel.instrumentId,
                ),
              ]),
            ]
              .filter((entry) => entry.instrumentId !== channel.instrumentId)
              .slice(0, 6);

            return (
              <article
                key={channel.id}
                className="group rounded-card border border-hairline bg-surface-raised/40 p-3 transition-colors hover:border-ink-3/40"
                style={selected ? { borderColor: accent } : undefined}
              >
                <button
                  type="button"
                  onClick={() => onSelect(channel.id)}
                  aria-pressed={selected}
                  className="flex w-full items-start gap-2.5 text-left"
                >
                  <span
                    aria-hidden
                    className={`pd-lamp mt-2 ${channel.mute ? '' : LAMP_TONE[state.tone]}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate pd-head text-[15px]">{channel.name}</span>
                    <span className="mt-0.5 flex items-baseline gap-1.5">
                      <span className="truncate pd-hint text-ink-2">
                        {instrument?.name ?? channel.instrumentId}
                      </span>
                      <span aria-hidden className="pd-hint text-ink-3">
                        ·
                      </span>
                      <span className="shrink-0 pd-hint text-ink-3">{state.label}</span>
                    </span>
                  </span>
                </button>

                <div className="mt-2.5 flex items-center gap-2 border-t border-hairline pt-2.5">
                  <span aria-hidden className="pd-hint text-ink-3">
                    Vol
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={Math.round(channel.volume * 100)}
                    onChange={(event) =>
                      onMix(channel.id, { volume: Number(event.target.value) / 100 })
                    }
                    className="accent-current h-6 min-w-0 flex-1"
                    style={{ color: accent }}
                    aria-label={`${channel.name} volume`}
                  />
                  <span className="pd-num w-9 text-right text-ink-1">
                    {Math.round(channel.volume * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onMix(channel.id, { mute: !channel.mute })}
                    aria-pressed={channel.mute}
                    aria-label={`Mute ${channel.name}`}
                    className={`flex h-7 w-7 items-center justify-center rounded-control border transition-colors ${
                      channel.mute
                        ? 'border-danger/60 bg-danger/10 text-danger'
                        : 'border-hairline text-ink-2 hover:text-ink-1'
                    }`}
                  >
                    <VolumeX size={13} aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMix(channel.id, { solo: !channel.solo })}
                    aria-pressed={channel.solo}
                    aria-label={`Solo ${channel.name}`}
                    className={`flex h-7 w-7 items-center justify-center rounded-control border text-sm font-semibold transition-colors ${
                      channel.solo
                        ? 'border-ink-1/70 bg-ink-1/10 text-ink-1'
                        : 'border-hairline text-ink-2 hover:text-ink-1'
                    }`}
                  >
                    S
                  </button>
                </div>

                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onAudition(channel.id)}
                    className="pd-btn pd-btn-ghost h-8 px-2"
                    aria-label={`Audition ${channel.name}`}
                    title="Audition this channel's instrument"
                  >
                    <Headphones size={13} aria-hidden />
                    Audition
                  </button>
                  <div className="ml-auto flex items-center gap-1 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() =>
                        onQuickSwap
                          ? setQuickSwap((current) => (current === channel.id ? null : channel.id))
                          : onSwap(channel.id)
                      }
                      className="pd-btn pd-btn-ghost h-8 px-2"
                      aria-expanded={quickSwap === channel.id}
                    >
                      Swap
                      <ChevronDown size={13} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEdit(channel.id)}
                      className="pd-btn pd-btn-ghost h-8 px-2"
                    >
                      <Pencil size={13} aria-hidden />
                      Notes
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(channel.id)}
                      className="pd-btn pd-btn-ghost h-8 px-2 text-ink-3 hover:bg-danger/10 hover:text-danger"
                      aria-label={`Remove ${channel.name}`}
                    >
                      <Trash2 size={13} aria-hidden />
                    </button>
                  </div>
                </div>

                {quickSwap === channel.id ? (
                  <div className="pd-float mt-2 p-1">
                    <p className="px-2 pb-1 pt-1 pd-hint text-ink-3">Same role, one click</p>
                    {swaps.map((entry) => (
                      <button
                        key={entry.instrumentId}
                        type="button"
                        onClick={() => {
                          onQuickSwap?.(channel.id, entry.instrumentId);
                          setQuickSwap(null);
                        }}
                        className="flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-body text-ink-1 transition-colors hover:bg-surface-raised"
                      >
                        <span aria-hidden className="pd-lamp pd-lamp-live" />
                        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                        <span className="pd-hint capitalize text-ink-3">{entry.category}</span>
                      </button>
                    ))}
                    {swaps.length === 0 ? (
                      <p className="px-2 py-1.5 pd-hint text-ink-3">
                        No other instrument shares this role.
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSwap(null);
                        onSwap(channel.id);
                      }}
                      className="mt-1 flex h-8 w-full items-center rounded-control px-2 text-left pd-hint text-ink-2 transition-colors hover:bg-surface-raised hover:text-ink-1"
                    >
                      Open the full vault
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {empty ? null : (
        <p className="mt-3 pd-body text-ink-2">
          Hover a track for swap, notes and remove. Volume and mute stay in reach on touch.
        </p>
      )}
    </section>
  );
}
