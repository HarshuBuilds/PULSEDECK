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
      className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <Headphones size={15} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">Instrument rack</h2>
        <span className="font-mono text-[11px] text-muted">
          {channels.length} dynamic {channels.length === 1 ? 'track' : 'tracks'} · hybrid sampler
        </span>
        <button
          type="button"
          onClick={onAdd}
          className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-semibold text-black shadow-sm transition-opacity hover:opacity-90"
          style={{ backgroundColor: accent, borderColor: accent }}
        >
          <Plus size={14} /> Add instrument
        </button>
      </div>

      {channels.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-white/[0.12] bg-deck-950/40 px-4 py-6 text-center">
          <Music4 size={20} className="mx-auto text-muted/80" />
          <p className="mt-2 text-[12px] text-muted">
            Four core lanes are playing. Add a piano, strings, sitar, or any catalog instrument to layer more tracks.
          </p>
        </div>
      ) : (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {channels.map((channel) => {
            const instrument = getInstrument(channel.instrumentId);
            const status = getStatus(channel.instrumentId);
            const selected = channel.id === selectedId;
            return (
              <article
                key={channel.id}
                className="rounded-xl border bg-deck-950/70 p-3 transition-colors"
                style={{
                  borderColor: selected ? `${accent}88` : 'rgba(255,255,255,0.08)',
                  boxShadow: selected ? `0 0 0 1px ${accent}22` : undefined,
                }}
              >
                <button
                  type="button"
                  onClick={() => onSelect(channel.id)}
                  className="flex w-full items-start gap-2 text-left"
                  aria-pressed={selected}
                >
                  <span
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: channel.mute ? '#52525b' : accent }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-ink">
                      {channel.name}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[10px] text-muted">
                      {instrument?.name ?? channel.instrumentId} · {statusLabel(channel.instrumentId, status)}
                    </span>
                  </span>
                </button>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onAudition(channel.id)}
                    className="flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.06]"
                    aria-label={`Audition ${channel.name}`}
                    title="Audition this channel's instrument"
                  >
                    <Headphones size={11} /> Audition
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickSwap
                        ? setQuickSwap((current) => (current === channel.id ? null : channel.id))
                        : onSwap(channel.id)
                    }
                    className="flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.06]"
                    aria-expanded={quickSwap === channel.id}
                  >
                    Swap <ChevronDown size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(channel.id)}
                    className="flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.06]"
                  >
                    <Pencil size={11} /> Notes
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(channel.id)}
                    className="ml-auto flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] text-muted transition-colors hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300"
                    aria-label={`Remove ${channel.name}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                {quickSwap === channel.id ? (
                  <div className="mt-2 rounded-lg border border-white/[0.1] bg-deck-900/95 p-1.5 shadow-lg">
                    <p className="px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                      Same role · one click
                    </p>
                    <div className="space-y-0.5">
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
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] text-ink transition-colors hover:bg-white/[0.08]"
                          >
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
                            <span className="truncate">{entry.name}</span>
                          </button>
                        ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSwap(null);
                        onSwap(channel.id);
                      }}
                      className="mt-1.5 w-full rounded-md border border-white/[0.1] px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
                    >
                      Full vault…
                    </button>
                  </div>
                ) : null}

                <div className="mt-2.5 flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={Math.round(channel.volume * 100)}
                    onChange={(event) =>
                      onMix(channel.id, { volume: Number(event.target.value) / 100 })
                    }
                    className="min-w-0 flex-1 accent-current"
                    style={{ color: accent }}
                    aria-label={`${channel.name} volume`}
                  />
                  <span className="w-8 text-right font-mono text-[11px] tabular-nums text-muted">
                    {Math.round(channel.volume * 100)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onMix(channel.id, { mute: !channel.mute })}
                    aria-pressed={channel.mute}
                    aria-label={`Mute ${channel.name}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md border transition-colors"
                    style={{
                      borderColor: channel.mute ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.1)',
                      backgroundColor: channel.mute ? 'rgba(239,68,68,0.14)' : 'transparent',
                      color: channel.mute ? '#fca5a5' : 'var(--color-muted)',
                    }}
                  >
                    <VolumeX size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMix(channel.id, { solo: !channel.solo })}
                    aria-pressed={channel.solo}
                    aria-label={`Solo ${channel.name}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md border font-mono text-[11px] font-semibold transition-colors"
                    style={{
                      borderColor: channel.solo ? `${accent}88` : 'rgba(255,255,255,0.1)',
                      backgroundColor: channel.solo ? `${accent}18` : 'transparent',
                      color: channel.solo ? accent : 'var(--color-muted)',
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
