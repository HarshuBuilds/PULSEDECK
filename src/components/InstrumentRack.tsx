import { useState } from 'react';
import { ChevronDown, Headphones, Music4, Pencil, Plus, Trash2, VolumeX } from 'lucide-react';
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
}

function statusLabel(instrumentId: string, status: SampleLoadState): string {
  const instrument = getInstrument(instrumentId);
  if (instrument?.backend === 'procedural') return 'DSP voice';
  if (status.status === 'ready') return 'Samples cached';
  if (status.status === 'loading') {
    return status.total > 0
      ? `Loading ${Math.round((status.loaded / status.total) * 100)}%`
      : 'Loading samples';
  }
  if (status.status === 'failed') return 'Local pack (offline safe)';
  return 'Local pack ready';
}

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
}: InstrumentRackProps) {
  const [quickSwap, setQuickSwap] = useState<string | null>(null);

  return (
    <section
      aria-label="Instrument rack"
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Headphones size={13} style={{ color: accent }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Instrument rack</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          {channels.length} dynamic {channels.length === 1 ? 'track' : 'tracks'} · hybrid sampler
        </span>
        <button
          type="button"
          onClick={onAdd}
          className="ml-auto flex items-center gap-1 rounded border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-black"
          style={{ backgroundColor: accent, borderColor: accent }}
        >
          <Plus size={10} /> Add instrument
        </button>
      </div>

      {channels.length === 0 ? (
        <div className="mt-2 rounded-lg border border-dashed border-white/10 px-3 py-4 text-center">
          <Music4 size={16} className="mx-auto text-muted" />
          <p className="mt-1 font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            Four lanes are playing. Add a piano, strings, sitar or any catalog instrument.
          </p>
        </div>
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {channels.map((channel) => {
            const instrument = getInstrument(channel.instrumentId);
            const status = getStatus(channel.instrumentId);
            const selected = channel.id === selectedId;
            return (
              <article
                key={channel.id}
                className="rounded-lg border bg-deck-950/60 p-2"
                style={{ borderColor: selected ? `${accent}88` : 'rgba(255,255,255,0.07)' }}
              >
                <button
                  type="button"
                  onClick={() => onSelect(channel.id)}
                  className="flex w-full items-start gap-1.5 text-left"
                  aria-pressed={selected}
                >
                  <span
                    className="mt-0.5 h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: channel.mute ? '#52525b' : accent }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[10px] font-semibold tracking-wide text-ink">
                      {channel.name}
                    </span>
                    <span className="block truncate font-mono text-[7px] uppercase tracking-[0.1em] text-muted">
                      {instrument?.name ?? channel.instrumentId} · {statusLabel(channel.instrumentId, status)}
                    </span>
                  </span>
                </button>

                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onAudition(channel.id)}
                    className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-ink hover:border-white/25"
                    aria-label={`Audition ${channel.name}`}
                    title="Audition this channel's instrument"
                  >
                    <Headphones size={8} /> Audition
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickSwap
                        ? setQuickSwap((current) => (current === channel.id ? null : channel.id))
                        : onSwap(channel.id)
                    }
                    className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-ink hover:border-white/25"
                    aria-expanded={quickSwap === channel.id}
                  >
                    Swap <ChevronDown size={7} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(channel.id)}
                    className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-ink hover:border-white/25"
                  >
                    <Pencil size={8} /> Notes
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(channel.id)}
                    className="ml-auto flex h-5 w-5 items-center justify-center rounded border border-white/10 text-muted hover:border-red-400/40 hover:text-red-300"
                    aria-label={`Remove ${channel.name}`}
                  >
                    <Trash2 size={9} />
                  </button>
                </div>

                {quickSwap === channel.id ? (
                  <div className="mt-1.5 rounded-md border border-white/10 bg-black/40 p-1">
                    <p className="px-1 pb-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
                      Same role · one click
                    </p>
                    {[...new Set([
                      ...favorites
                        .map((id) => getInstrument(id))
                        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
                        .filter((entry) => entry.role === channel.role),
                      ...INSTRUMENT_CATALOG.filter(
                        (entry) => entry.role === channel.role && entry.instrumentId !== channel.instrumentId,
                      ),
                    ])]
                      .filter((entry) => entry.instrumentId !== channel.instrumentId)
                      .slice(0, 6)
                      .map((entry) => (
                        <button
                          key={entry.instrumentId}
                          type="button"
                          onClick={() => {
                            onQuickSwap?.(channel.id, entry.instrumentId);
                            setQuickSwap(null);
                          }}
                          className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left font-mono text-[7px] uppercase tracking-[0.08em] text-ink hover:bg-white/10"
                        >
                          <span className="h-1 w-1 rounded-full" style={{ backgroundColor: accent }} />
                          <span className="truncate">{entry.name}</span>
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSwap(null);
                        onSwap(channel.id);
                      }}
                      className="mt-1 w-full rounded border border-white/10 px-1 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-muted hover:border-white/25"
                    >
                      Full vault…
                    </button>
                  </div>
                ) : null}

                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={Math.round(channel.volume * 100)}
                    onChange={(event) =>
                      onMix(channel.id, { volume: Number(event.target.value) / 100 })
                    }
                    className="h-1 min-w-0 flex-1 accent-current"
                    style={{ color: accent }}
                    aria-label={`${channel.name} volume`}
                  />
                  <span className="w-7 text-right font-mono text-[7px] tabular-nums text-muted">
                    {Math.round(channel.volume * 100)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onMix(channel.id, { mute: !channel.mute })}
                    aria-pressed={channel.mute}
                    aria-label={`Mute ${channel.name}`}
                    className="flex h-5 w-5 items-center justify-center rounded border"
                    style={{
                      borderColor: channel.mute ? 'rgba(239,68,68,0.45)' : 'rgba(255,255,255,0.1)',
                      color: channel.mute ? '#fca5a5' : '#71717a',
                    }}
                  >
                    <VolumeX size={8} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMix(channel.id, { solo: !channel.solo })}
                    aria-pressed={channel.solo}
                    aria-label={`Solo ${channel.name}`}
                    className="flex h-5 items-center justify-center rounded border px-1 font-mono text-[7px]"
                    style={{
                      borderColor: channel.solo ? `${accent}88` : 'rgba(255,255,255,0.1)',
                      color: channel.solo ? accent : '#71717a',
                    }}
                  >
                    S
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
