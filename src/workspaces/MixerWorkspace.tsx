import { useEffect, useRef, useState } from 'react';
import { Headphones, Lock, LockOpen, SlidersHorizontal, VolumeX } from 'lucide-react';
import type { AudioEngine, TrackMixState } from '../audio/AudioEngine';
import { ChannelLevelMeter } from '../components/ChannelLevelMeter';
import { LevelMeter } from '../components/LevelMeter';
import { LoudnessMeter } from '../components/LoudnessMeter';
import { MicRecorderCard } from '../components/MicRecorderCard';
import { MixDoctorPanel } from '../components/MixDoctorPanel';
import {
  TRACK_IDS,
  type ChannelMix,
  type ChannelState,
  type StudioLocks,
  type TrackId,
} from '../types/studio';
import {
  FX_PRESET_LIST,
  SPATIAL_PRESET_LIST,
  NEUTRAL_COMPRESSOR,
  channelStripOf,
  type ChannelStrip,
  type MasterFxRack,
  type SpatialConfig,
  type TrackChannel,
} from '../types/universal';
import { getInstrument } from '../audio/instrumentCatalog';
import {
  BUILTIN_STRIP_PRESETS,
  describeStrip,
  loadUserStripPresets,
  makeStripPreset,
  presetsForRole,
  saveUserStripPresets,
  type StripPreset,
} from '../audio/channelStrip';

export interface MixerWorkspaceProps {
  engine: AudioEngine;
  playing: boolean;
  accent: string;
  mix: Record<TrackId, TrackMixState>;
  channels: ChannelMix;
  locks: StudioLocks;
  drive: number;
  sidechain: number;
  filterHz: number;
  onMixChange: (trackId: TrackId, patch: Partial<TrackMixState>) => void;
  onChannelChange: (trackId: TrackId, patch: Partial<ChannelState>) => void;
  onToggleTrackLock: (trackId: TrackId) => void;
  onDrive: (value: number) => void;
  onSidechain: (value: number) => void;
  onFilter: (hz: number) => void;
  /** v1.8 — every dynamic channel is a first-class mixer strip. */
  dynamicChannels?: TrackChannel[];
  onDynamicMix?: (
    channelId: string,
    patch: Partial<Pick<TrackChannel, 'volume' | 'pan' | 'reverbSend' | 'mute' | 'solo'>>,
  ) => void;
  onDynamicRemove?: (channelId: string) => void;
  /** v3.2 — per-channel EQ / filters / send / drive. */
  onDynamicStrip?: (channelId: string, patch: Partial<ChannelStrip>) => void;
  /** v3.2 — retry a failed soundfont load for one channel. */
  onDynamicRetry?: (channelId: string) => void;
  /** v3.18 — master FX rack and its live change handler. */
  masterFx?: MasterFxRack;
  onMasterFx?: (rack: MasterFxRack) => void;
  /** v3.18 — spatial / 8D stage and its change handler. */
  spatial?: SpatialConfig | null;
  onSpatial?: (config: SpatialConfig | null) => void;
}

const STRIP_META: Record<TrackId, { code: string; name: string; color: string }> = {
  drums: { code: '01', name: 'KICK & PERC', color: '#f05a24' },
  bass808: { code: '02', name: 'TITAN 808', color: '#ff783d' },
  hook: { code: '03', name: 'LEAD HOOK', color: '#d8a34a' },
  pad: { code: '04', name: 'ATMOS PAD', color: '#65c98b' },
};

export function MixerWorkspace({
  engine,
  playing,
  accent,
  mix,
  channels,
  locks,
  drive,
  sidechain,
  filterHz,
  onMixChange,
  onChannelChange,
  onToggleTrackLock,
  onDrive,
  onSidechain,
  onFilter,
  dynamicChannels = [],
  onDynamicMix,
  onDynamicRemove,
  onDynamicStrip,
  onDynamicRetry,
  masterFx,
  onMasterFx,
  spatial,
  onSpatial,
}: MixerWorkspaceProps) {
  const [userStripPresets, setUserStripPresets] = useState<StripPreset[]>(() =>
    loadUserStripPresets(),
  );
  const [savingStripFor, setSavingStripFor] = useState<string | null>(null);
  const [stripNameDraft, setStripNameDraft] = useState('');
  return (
    <section
      aria-label="Mixer"
      className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <SlidersHorizontal size={15} style={{ color: accent }} />
        <h2 className="text-[14px] font-semibold tracking-tight text-ink">Mixer</h2>
        <span className="font-mono text-[11px] text-muted">
          4 core channels · pan · master bus
        </span>
        <span className="ml-auto font-mono text-[11px] text-muted">
          {playing ? 'meters live' : 'meters idle · press play'}
        </span>
      </div>

      <div className="mt-3 space-y-2.5">
        {onDynamicStrip ? (
          <MixDoctorPanel
            engine={engine}
            playing={playing}
            accent={accent}
            channels={dynamicChannels}
            onStrip={onDynamicStrip}
          />
        ) : null}
        {onSpatial ? (
          <div className="rounded-xl border border-white/[0.08] bg-deck-950/60 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                Space · {spatial ? `${spatial.mode}${spatial.orbitRateHz > 0 ? ` · orbit ${spatial.orbitRateHz} Hz` : ''}` : 'off'}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSpatial(null)}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    !spatial
                      ? 'border-emerald-300/50 bg-emerald-300/10 text-emerald-200'
                      : 'border-white/[0.12] text-muted hover:border-white/30 hover:text-ink'
                  }`}
                >
                  Off
                </button>
                {SPATIAL_PRESET_LIST.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.detail}
                    onClick={() => onSpatial(preset.config)}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      spatial?.preset === preset.id
                        ? 'border-emerald-300/50 bg-emerald-300/10 text-emerald-200'
                        : 'border-white/[0.12] text-muted hover:border-white/30 hover:text-ink'
                    }`}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
        {masterFx && onMasterFx ? (
          <div className="rounded-xl border border-white/[0.08] bg-deck-950/60 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                Master FX rack · {masterFx.units.filter((unit) => !unit.bypass).length} active
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {FX_PRESET_LIST.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.detail}
                    onClick={() => onMasterFx({ units: preset.rack.units.map((unit) => ({ ...unit })) })}
                    className="rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-white/30 hover:text-ink"
                  >
                    {preset.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onMasterFx({ units: [] })}
                  className="rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-white/30 hover:text-ink"
                >
                  Clear
                </button>
              </div>
            </div>
            {masterFx.units.length > 0 ? (
              <div className="mt-2 space-y-1.5">
                {masterFx.units.map((unit, index) => (
                  <div key={`${unit.type}-${index}`} className="flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-1.5">
                    <span className="font-mono text-[11px] font-semibold text-ink">{unit.type}</span>
                    <span className="font-mono text-[10px] text-muted">
                      {Object.entries(unit.params)
                        .map(([key, value]) => `${key} ${typeof value === 'number' ? Number(value.toFixed(2)) : value}`)
                        .join(' · ')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onMasterFx({
                          units: masterFx.units.map((entry, position) =>
                            position === index ? { ...entry, bypass: !entry.bypass } : entry,
                          ),
                        })
                      }
                      aria-pressed={unit.bypass}
                      className={`ml-auto rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        unit.bypass
                          ? 'border-amber-300/50 bg-amber-300/10 text-amber-200'
                          : 'border-white/[0.12] text-muted hover:border-white/30 hover:text-ink'
                      }`}
                    >
                      {unit.bypass ? 'Bypassed' : 'Bypass'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onMasterFx({ units: masterFx.units.filter((_, position) => position !== index) })
                      }
                      className="rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-red-400/50 hover:text-red-300"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 font-mono text-[10px] text-muted">
                Rack empty · pick a preset above or ask the agent to set one.
              </p>
            )}
          </div>
        ) : null}
        <LoudnessMeter engine={engine} accent={accent} playing={playing} />
        <MicRecorderCard accent={accent} />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {TRACK_IDS.map((trackId) => {
          const meta = STRIP_META[trackId];
          const channel = channels[trackId];
          const laneMix = mix[trackId];
          return (
            <article
              key={trackId}
              className="flex flex-col rounded-xl border border-white/[0.08] bg-deck-950/70 p-3.5 transition-opacity"
              style={laneMix.muted ? { opacity: 0.62 } : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                    CH {meta.code}
                  </p>
                  <h3 className="truncate text-[13px] font-semibold tracking-tight text-ink">
                    {meta.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleTrackLock(trackId)}
                  aria-pressed={locks.tracks[trackId]}
                  aria-label={`Toggle agent lock for ${meta.name}`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors"
                  style={{
                    borderColor: locks.tracks[trackId]
                      ? 'rgba(229,176,79,0.5)'
                      : 'rgba(255,255,255,0.1)',
                    backgroundColor: locks.tracks[trackId]
                      ? 'rgba(229,176,79,0.12)'
                      : 'transparent',
                    color: locks.tracks[trackId] ? 'var(--color-warn)' : 'var(--color-muted)',
                  }}
                >
                  {locks.tracks[trackId] ? <Lock size={12} /> : <LockOpen size={12} />}
                </button>
              </div>

              <div className="mt-3">
                <LevelMeter engine={engine} trackId={trackId} playing={playing} accent={meta.color} />
              </div>

              <label className="mt-3 block" title="Channel fader">
                <span className="flex items-baseline justify-between text-[11px]">
                  <span className="text-muted">Fader</span>
                  <span className="font-mono tabular-nums text-ink">
                    {Math.round(channel.volume * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={Math.round(channel.volume * 100)}
                  onChange={(event) =>
                    onChannelChange(trackId, { volume: Number(event.target.value) / 100 })
                  }
                  onDoubleClick={() => onChannelChange(trackId, { volume: 1 })}
                  aria-label={`${meta.name} volume`}
                  title="Double-click to reset to 100%"
                  className="mt-1.5 w-full"
                  style={{ accentColor: meta.color }}
                />
              </label>

              <label className="mt-2.5 block" title="Stereo pan">
                <span className="flex items-baseline justify-between text-[11px]">
                  <span className="text-muted">Pan</span>
                  <span className="font-mono tabular-nums text-ink">
                    {channel.pan === 0
                      ? 'C'
                      : channel.pan < 0
                        ? `L${Math.round(Math.abs(channel.pan) * 100)}`
                        : `R${Math.round(channel.pan * 100)}`}
                  </span>
                </span>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={Math.round(channel.pan * 100)}
                  onChange={(event) =>
                    onChannelChange(trackId, { pan: Number(event.target.value) / 100 })
                  }
                  onDoubleClick={() => onChannelChange(trackId, { pan: 0 })}
                  aria-label={`${meta.name} pan`}
                  title="Double-click to center pan"
                  className="mt-1.5 w-full"
                  style={{ accentColor: meta.color }}
                />
              </label>

              <div className="mt-3 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onMixChange(trackId, { muted: !laneMix.muted })}
                  aria-pressed={laneMix.muted}
                  className={`flex h-7 flex-1 items-center justify-center gap-1 rounded-md border text-[11px] font-medium transition-colors ${
                    laneMix.muted
                      ? 'border-red-400/60 bg-red-500/15 text-red-300'
                      : 'border-white/[0.12] bg-white/[0.02] text-muted hover:border-white/25 hover:text-ink'
                  }`}
                >
                  <VolumeX size={11} />
                  Mute
                </button>
                <button
                  type="button"
                  onClick={() => onMixChange(trackId, { soloed: !laneMix.soloed })}
                  aria-pressed={laneMix.soloed}
                  className={`flex h-7 flex-1 items-center justify-center gap-1 rounded-md border text-[11px] font-medium transition-colors ${
                    laneMix.soloed
                      ? 'border-amber-300/60 bg-amber-300/15 text-amber-200'
                      : 'border-white/[0.12] bg-white/[0.02] text-muted hover:border-white/25 hover:text-ink'
                  }`}
                >
                  <Headphones size={11} />
                  Solo
                </button>
              </div>

              <p className="mt-auto border-t border-white/[0.07] pt-2.5 font-mono text-[10px] leading-relaxed text-muted">
                lane → fader → pan → master
              </p>
            </article>
          );
        })}

        <MasterStrip engine={engine} playing={playing} accent={accent} />
      </div>

      <div className="mt-4 rounded-xl border border-white/[0.08] bg-deck-950/60 p-3.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          Master effects · live audio graph
        </p>
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <EffectRow
            label="Tape soft-clip"
            detail="tanh curve · 4× oversampled"
            fixed
          />
          <EffectRow
            label="DJ low-pass"
            detail={`${filterHz >= 1000 ? `${(filterHz / 1000).toFixed(2)} kHz` : `${Math.round(filterHz)} Hz`} · 12 dB/oct`}
            control={
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(
                  (Math.log(filterHz / 60) / Math.log(18000 / 60)) * 100,
                )}
                onChange={(event) =>
                  onFilter(60 * (18000 / 60) ** (Number(event.target.value) / 100))
                }
                aria-label="Master low-pass cutoff"
                className="w-full"
                style={{ accentColor: accent }}
              />
            }
          />
          <EffectRow
            label="Bus limiter"
            detail="compressor · −12 dB · 6:1"
            fixed
          />
          <EffectRow
            label="Sidechain pump"
            detail={`${Math.round(sidechain * 100)}% duck`}
            control={
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(sidechain * 100)}
                onChange={(event) => onSidechain(Number(event.target.value) / 100)}
                aria-label="Sidechain depth"
                className="w-full"
                style={{ accentColor: accent }}
              />
            }
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-white/[0.07] pt-3">
          <label className="flex items-center gap-2.5" title="808 drive applied before the master bus">
            <span className="text-[12px] font-medium text-muted">808 drive</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(drive * 100)}
              onChange={(event) => onDrive(Number(event.target.value) / 100)}
              aria-label="808 drive"
              className="w-32 sm:w-44"
              style={{ accentColor: accent }}
            />
            <span className="w-9 font-mono text-[11px] tabular-nums text-ink">
              {Math.round(drive * 100)}%
            </span>
          </label>
          <span className="text-[11px] leading-relaxed text-muted">
            Core lanes keep their hardware chain; dynamic channels carry EQ, HPF, drive &amp; delay rendered by the same graph offline.
          </span>
        </div>
      </div>

      {dynamicChannels.length > 0 ? (
        <div className="mt-4 border-t border-white/[0.08] pt-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-[13px] font-semibold tracking-tight text-ink">
              Dynamic channels · {dynamicChannels.length}
            </h3>
            <span className="font-mono text-[11px] text-muted">
              fader · pan · reverb send · EQ · drive · mute / solo
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {dynamicChannels.map((channel) => {
              const instrument = getInstrument(channel.instrumentId);
              const strip = channelStripOf(channel);
              const backend = engine.getChannelBackend(channel.id);
              return (
                <article
                  key={channel.id}
                  className="rounded-xl border border-white/[0.08] bg-deck-950/70 p-3.5"
                  style={channel.mute ? { opacity: 0.62 } : undefined}
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate text-[13px] font-semibold text-ink">
                        {channel.name}
                      </h4>
                      {instrument?.name &&
                      instrument.name.toLowerCase() !== channel.name.toLowerCase() ? (
                        <p className="truncate font-mono text-[10px] text-muted">
                          {instrument.name}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDynamicRemove?.(channel.id)}
                      className="h-7 rounded-md border border-white/[0.12] px-2 text-[11px] font-medium text-muted transition-colors hover:border-red-400/40 hover:text-red-300"
                      aria-label={`Remove ${channel.name}`}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="mt-2.5">
                    <ChannelLevelMeter
                      engine={engine}
                      channelId={channel.id}
                      channelName={channel.name}
                      playing={playing}
                      accent={accent}
                    />
                  </div>

                  <label className="mt-2.5 block" title={`${channel.name} fader`}>
                    <span className="flex items-baseline justify-between text-[11px]">
                      <span className="text-muted">Fader</span>
                      <span className="font-mono tabular-nums text-ink">
                        {Math.round(channel.volume * 100)}%
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      value={Math.round(channel.volume * 100)}
                      onChange={(event) =>
                        onDynamicMix?.(channel.id, {
                          volume: Number(event.target.value) / 100,
                        })
                      }
                      onDoubleClick={() => onDynamicMix?.(channel.id, { volume: 1 })}
                      className="mt-1.5 w-full accent-current"
                      style={{ color: accent }}
                      aria-label={`${channel.name} volume`}
                      title="Double-click to reset to 100%"
                    />
                  </label>

                  <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                    <label title={`${channel.name} pan`}>
                      <span className="block font-mono text-[10px] text-muted">
                        {channel.pan === 0
                          ? 'Pan centre'
                          : `Pan ${channel.pan < 0 ? 'L' : 'R'}${Math.round(
                              Math.abs(channel.pan) * 100,
                            )}%`}
                      </span>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        value={Math.round(channel.pan * 100)}
                        onChange={(event) =>
                          onDynamicMix?.(channel.id, {
                            pan: Number(event.target.value) / 100,
                          })
                        }
                        onDoubleClick={() => onDynamicMix?.(channel.id, { pan: 0 })}
                        className="mt-1 w-full accent-current"
                        style={{ color: accent }}
                        aria-label={`${channel.name} pan`}
                        title="Double-click to center pan"
                      />
                    </label>
                    <label title={`${channel.name} reverb send`}>
                      <span className="block font-mono text-[10px] text-muted">
                        Send {Math.round(channel.reverbSend * 100)}%
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(channel.reverbSend * 100)}
                        onChange={(event) =>
                          onDynamicMix?.(channel.id, {
                            reverbSend: Number(event.target.value) / 100,
                          })
                        }
                        className="mt-1 w-full accent-current"
                        style={{ color: accent }}
                        aria-label={`${channel.name} reverb send`}
                      />
                    </label>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-2">
                    <span
                      className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] uppercase"
                      style={{ color: backend === 'SMPLR' ? '#5cd68d' : 'var(--color-muted)' }}
                      title={`Backend · ${backend}`}
                    >
                      {backend}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted"
                      title={`Processing · ${describeStrip(strip)}`}
                    >
                      Chain · {describeStrip(strip)}
                    </span>
                    {onDynamicRetry && backend !== 'SMPLR' && instrument?.backend === 'sampled' ? (
                      <button
                        type="button"
                        onClick={() => onDynamicRetry(channel.id)}
                        className="rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-white/30 hover:text-ink"
                        aria-label={`Retry samples for ${channel.name}`}
                      >
                        Retry
                      </button>
                    ) : null}
                  </div>

                  {onDynamicStrip ? (
                    <div className="mt-2.5 grid grid-cols-3 gap-x-2.5 gap-y-2">
                      {(
                        [
                          ['lowDb', 'LOW', -18, 18],
                          ['midDb', 'MID', -18, 18],
                          ['highDb', 'HIGH', -18, 18],
                        ] as const
                      ).map(([key, label, min, max]) => (
                        <label key={key} title={`${channel.name} ${label} EQ`}>
                          <span className="block font-mono text-[10px] tabular-nums text-muted">
                            {label} {strip[key] > 0 ? '+' : ''}
                            {strip[key]}
                          </span>
                          <input
                            type="range"
                            min={min}
                            max={max}
                            value={strip[key]}
                            onChange={(event) =>
                              onDynamicStrip(channel.id, { [key]: Number(event.target.value) })
                            }
                            className="mt-1 w-full accent-current"
                            style={{ color: accent }}
                            aria-label={`${channel.name} ${label} EQ`}
                          />
                        </label>
                      ))}
                      <label title={`${channel.name} drive`}>
                        <span className="block font-mono text-[10px] tabular-nums text-muted">
                          Drv {Math.round(strip.drive * 100)}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(strip.drive * 100)}
                          onChange={(event) =>
                            onDynamicStrip(channel.id, { drive: Number(event.target.value) / 100 })
                          }
                          className="mt-1 w-full accent-current"
                          style={{ color: accent }}
                          aria-label={`${channel.name} drive`}
                        />
                      </label>
                      <label title={`${channel.name} high-pass`}>
                        <span className="block font-mono text-[10px] tabular-nums text-muted">
                          HPF {strip.hpfHz === 0 ? 'off' : `${Math.round(strip.hpfHz)}`}
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={800}
                          step={20}
                          value={strip.hpfHz}
                          onChange={(event) =>
                            onDynamicStrip(channel.id, { hpfHz: Number(event.target.value) })
                          }
                          className="mt-1 w-full accent-current"
                          style={{ color: accent }}
                          aria-label={`${channel.name} high-pass`}
                        />
                      </label>
                      <label title={`${channel.name} delay send`}>
                        <span className="block font-mono text-[10px] tabular-nums text-muted">
                          Dly {Math.round(strip.delaySend * 100)}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(strip.delaySend * 100)}
                          onChange={(event) =>
                            onDynamicStrip(channel.id, {
                              delaySend: Number(event.target.value) / 100,
                            })
                          }
                          className="mt-1 w-full accent-current"
                          style={{ color: accent }}
                          aria-label={`${channel.name} delay send`}
                        />
                      </label>
                      {(() => {
                        const comp = strip.compressor ?? NEUTRAL_COMPRESSOR;
                        const active = comp.enabled !== false && comp.ratio > 1;
                        const update = (patch: Partial<typeof comp>): void => {
                          onDynamicStrip(channel.id, {
                            compressor: { ...comp, ...patch },
                          });
                        };
                        return (
                          <>
                            <label title={`${channel.name} compressor`}>
                              <span className="block font-mono text-[10px] tabular-nums text-muted">
                                Comp {active ? `${comp.ratio}:1` : 'off'}
                              </span>
                              <input
                                type="range"
                                min={1}
                                max={12}
                                step={0.5}
                                value={comp.ratio}
                                onChange={(event) => update({ ratio: Number(event.target.value), enabled: true })}
                                className="mt-1 w-full accent-current"
                                style={{ color: accent }}
                                aria-label={`${channel.name} compressor ratio`}
                              />
                            </label>
                            <label title={`${channel.name} compressor threshold`}>
                              <span className="block font-mono text-[10px] tabular-nums text-muted">
                                Thr {Math.round(comp.thresholdDb)} dB
                              </span>
                              <input
                                type="range"
                                min={-60}
                                max={0}
                                value={Math.round(comp.thresholdDb)}
                                onChange={(event) => update({ thresholdDb: Number(event.target.value), enabled: true })}
                                className="mt-1 w-full accent-current"
                                style={{ color: accent }}
                                aria-label={`${channel.name} compressor threshold`}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => update({ enabled: !active })}
                              aria-pressed={active}
                              className={`mt-1 h-6 self-end rounded-md border px-2 text-[10px] font-medium transition-colors ${
                                active
                                  ? 'border-emerald-300/50 bg-emerald-300/10 text-emerald-200'
                                  : 'border-white/[0.12] text-muted hover:border-white/30 hover:text-ink'
                              }`}
                            >
                              {active ? 'Comp on' : 'Enable comp'}
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  ) : null}

                  {onDynamicStrip ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-2">
                      <span className="font-mono text-[10px] uppercase text-muted">Preset</span>
                      {presetsForRole(
                        [...BUILTIN_STRIP_PRESETS, ...userStripPresets],
                        channel.role,
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={`${preset.name} · ${preset.detail}`}
                          onClick={() => onDynamicStrip(channel.id, preset.strip)}
                          className="rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-white/30 hover:text-ink"
                          aria-label={`Apply ${preset.name} strip preset to ${channel.name}`}
                        >
                          {preset.name}
                        </button>
                      ))}
                      {savingStripFor === channel.id ? (
                        <form
                          className="flex w-full items-center gap-1 pt-1"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const name = stripNameDraft.trim();
                            if (!name) return;
                            const next = [
                              ...userStripPresets,
                              makeStripPreset(name, strip, channel.role),
                            ].slice(-24);
                            setUserStripPresets(next);
                            saveUserStripPresets(next);
                            setSavingStripFor(null);
                            setStripNameDraft('');
                          }}
                        >
                          <input
                            autoFocus
                            value={stripNameDraft}
                            maxLength={32}
                            onChange={(event) => setStripNameDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') {
                                event.preventDefault();
                                setSavingStripFor(null);
                              }
                            }}
                            placeholder="Preset name…"
                            aria-label={`Preset name for ${channel.name}`}
                            className="min-w-0 flex-1 rounded-md border border-white/15 bg-deck-950 px-2 py-0.5 text-[11px] text-ink outline-none focus:border-white/30"
                          />
                          <button
                            type="submit"
                            className="rounded-md border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-white/30"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setSavingStripFor(null)}
                            className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-muted hover:text-ink"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSavingStripFor(channel.id);
                            setStripNameDraft(`${channel.name} strip`);
                          }}
                          className="rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-white/30 hover:text-ink"
                          aria-label={`Save ${channel.name} strip as a preset`}
                        >
                          Save strip
                        </button>
                      )}
                    </div>
                  ) : null}

                  <div className="mt-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDynamicMix?.(channel.id, { mute: !channel.mute })}
                      aria-pressed={channel.mute}
                      className="h-7 flex-1 rounded-md border text-[11px] font-medium transition-colors"
                      style={{
                        borderColor: channel.mute ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.12)',
                        backgroundColor: channel.mute ? 'rgba(239,68,68,0.14)' : 'transparent',
                        color: channel.mute ? '#fca5a5' : 'var(--color-muted)',
                      }}
                    >
                      Mute
                    </button>
                    <button
                      type="button"
                      onClick={() => onDynamicMix?.(channel.id, { solo: !channel.solo })}
                      aria-pressed={channel.solo}
                      className="h-7 flex-1 rounded-md border text-[11px] font-medium transition-colors"
                      style={{
                        borderColor: channel.solo ? `${accent}88` : 'rgba(255,255,255,0.12)',
                        backgroundColor: channel.solo ? `${accent}18` : 'transparent',
                        color: channel.solo ? accent : 'var(--color-muted)',
                      }}
                    >
                      Solo
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function EffectRow({
  label,
  detail,
  fixed,
  control,
}: {
  label: string;
  detail: string;
  fixed?: boolean;
  control?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
      <p className="flex items-center justify-between text-[12px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="font-mono text-[10px] uppercase text-muted">
          {fixed ? 'fixed' : 'live'}
        </span>
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted">{detail}</p>
      {control ? <div className="mt-2">{control}</div> : null}
    </div>
  );
}

function MasterStrip({
  engine,
  playing,
  accent,
}: {
  engine: AudioEngine;
  playing: boolean;
  accent: string;
}) {
  const [volume, setVolume] = useState(() => engine.getMasterVolume());
  const leftRef = useRef<HTMLSpanElement | null>(null);
  const rightRef = useRef<HTMLSpanElement | null>(null);
  const peakTextRef = useRef<HTMLParagraphElement | null>(null);
  const clipBadgeRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const apply = (leftDb: number, rightDb: number, peakLinear: number) => {
      const percent = (db: number) => `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;
      if (leftRef.current) leftRef.current.style.width = percent(leftDb);
      if (rightRef.current) rightRef.current.style.width = percent(rightDb);
      if (peakTextRef.current) {
        peakTextRef.current.textContent = `Peak ${
          peakLinear > 0 ? `${(20 * Math.log10(peakLinear)).toFixed(1)} dB` : '—'
        } · true stereo`;
      }
      if (clipBadgeRef.current) {
        const isClip = peakLinear >= 0.999;
        clipBadgeRef.current.textContent = isClip ? 'clip' : 'clean';
        clipBadgeRef.current.style.borderColor = isClip
          ? 'rgba(229,176,79,0.65)'
          : 'rgba(255,255,255,0.14)';
        clipBadgeRef.current.style.color = isClip ? 'var(--color-warn)' : 'var(--color-muted)';
      }
    };

    if (!playing) {
      apply(-60, -60, 0);
      return;
    }

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 55) return;
      last = now;

      const [left, right] = engine.getMasterLevels();
      apply(left, right, engine.getMasterPeak());
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, playing]);

  return (
    <article
      className="flex flex-col rounded-xl border p-3.5"
      style={{ borderColor: `${accent}55`, background: `${accent}10` }}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">OUT</p>
          <h3 className="text-[13px] font-semibold tracking-tight text-ink">MASTER</h3>
        </div>
        <span
          ref={clipBadgeRef}
          className="rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase"
          style={{
            borderColor: 'rgba(255,255,255,0.14)',
            color: 'var(--color-muted)',
          }}
        >
          clean
        </span>
      </div>

      <div className="mt-3 space-y-1.5">
        {(['L', 'R'] as const).map((channel) => (
          <div key={channel} className="flex items-center gap-2">
            <span className="w-3 font-mono text-[10px] text-muted">{channel}</span>
            <span className="relative block h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
              <span
                ref={channel === 'L' ? leftRef : rightRef}
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: '0%', background: accent, transition: 'width 60ms linear' }}
              />
            </span>
          </div>
        ))}
      </div>

      <label className="mt-3 block" title="Master fader">
        <span className="flex items-baseline justify-between text-[11px]">
          <span className="text-muted">Output</span>
          <span className="font-mono tabular-nums text-ink">{Math.round(volume * 100)}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={150}
          value={Math.round(volume * 100)}
          onChange={(event) => {
            const next = Number(event.target.value) / 100;
            setVolume(next);
            engine.setMasterVolume(next);
          }}
          onDoubleClick={() => {
            setVolume(1);
            engine.setMasterVolume(1);
          }}
          aria-label="Master volume"
          title="Double-click to reset to 100%"
          className="mt-1.5 w-full"
          style={{ accentColor: accent }}
        />
      </label>

      <p
        ref={peakTextRef}
        className="mt-auto border-t border-white/[0.07] pt-2.5 font-mono text-[10px] text-muted"
      >
        Peak — · true stereo
      </p>
    </article>
  );
}
