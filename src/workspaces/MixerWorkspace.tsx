import { useEffect, useRef, useState } from 'react';
import { Headphones, Lock, LockOpen, SlidersHorizontal, VolumeX } from 'lucide-react';
import type { AudioEngine, TrackMixState } from '../audio/AudioEngine';
import { LevelMeter } from '../components/LevelMeter';
import { LoudnessMeter } from '../components/LoudnessMeter';
import { MicRecorderCard } from '../components/MicRecorderCard';
import {
  TRACK_IDS,
  type ChannelMix,
  type ChannelState,
  type StudioLocks,
  type TrackId,
} from '../types/studio';
import { channelStripOf, type ChannelStrip, type TrackChannel } from '../types/universal';
import { getInstrument } from '../audio/instrumentCatalog';
import { describeStrip } from '../audio/channelStrip';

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
}: MixerWorkspaceProps) {
  return (
    <section aria-label="Mixer" className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={13} style={{ color: accent }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Mixer</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          4 channels · pan · master
        </span>
        <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          {playing ? 'meters live' : 'meters idle · press play'}
        </span>
      </div>

      <div className="mt-2.5 space-y-2">
        <LoudnessMeter engine={engine} accent={accent} playing={playing} />
        <MicRecorderCard accent={accent} />
      </div>

      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        {TRACK_IDS.map((trackId) => {
          const meta = STRIP_META[trackId];
          const channel = channels[trackId];
          const laneMix = mix[trackId];
          return (
            <article
              key={trackId}
              className="rounded-lg border border-white/[0.07] bg-deck-950/60 p-2"
              style={laneMix.muted ? { opacity: 0.62 } : undefined}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="min-w-0">
                  <p className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
                    {meta.code}
                  </p>
                  <h3 className="truncate text-[10px] font-semibold tracking-[0.1em] text-ink">
                    {meta.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleTrackLock(trackId)}
                  aria-pressed={locks.tracks[trackId]}
                  aria-label={`Toggle agent lock for ${meta.name}`}
                  className="flex h-5 w-5 items-center justify-center rounded border"
                  style={{
                    borderColor: locks.tracks[trackId]
                      ? 'rgba(216,163,74,0.5)'
                      : 'rgba(255,255,255,0.1)',
                    color: locks.tracks[trackId] ? 'var(--color-warn)' : '#71717a',
                  }}
                >
                  {locks.tracks[trackId] ? <Lock size={8} /> : <LockOpen size={8} />}
                </button>
              </div>

              <div className="mt-2">
                <LevelMeter engine={engine} trackId={trackId} playing={playing} accent={meta.color} />
              </div>

              <label className="mt-2 block" title="Channel fader">
                <span className="flex items-baseline justify-between font-mono text-[7px] uppercase tracking-[0.1em]">
                  <span className="text-muted">Fader</span>
                  <span className="tabular-nums text-ink">{Math.round(channel.volume * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={Math.round(channel.volume * 100)}
                  onChange={(event) =>
                    onChannelChange(trackId, { volume: Number(event.target.value) / 100 })
                  }
                  aria-label={`${meta.name} volume`}
                  className="mt-0.5 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/15"
                  style={{ accentColor: meta.color }}
                />
              </label>

              <label className="mt-1.5 block" title="Stereo pan">
                <span className="flex items-baseline justify-between font-mono text-[7px] uppercase tracking-[0.1em]">
                  <span className="text-muted">Pan</span>
                  <span className="tabular-nums text-ink">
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
                  aria-label={`${meta.name} pan`}
                  className="mt-0.5 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/15"
                  style={{ accentColor: meta.color }}
                />
              </label>

              <div className="mt-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onMixChange(trackId, { muted: !laneMix.muted })}
                  aria-pressed={laneMix.muted}
                  className={`flex flex-1 items-center justify-center gap-1 rounded border py-1 font-mono text-[7px] uppercase tracking-[0.1em] ${
                    laneMix.muted
                      ? 'border-red-400/60 bg-red-500/15 text-red-300'
                      : 'border-white/10 text-muted'
                  }`}
                >
                  <VolumeX size={8} />
                  Mute
                </button>
                <button
                  type="button"
                  onClick={() => onMixChange(trackId, { soloed: !laneMix.soloed })}
                  aria-pressed={laneMix.soloed}
                  className={`flex flex-1 items-center justify-center gap-1 rounded border py-1 font-mono text-[7px] uppercase tracking-[0.1em] ${
                    laneMix.soloed
                      ? 'border-amber-300/60 bg-amber-300/15 text-amber-200'
                      : 'border-white/10 text-muted'
                  }`}
                >
                  <Headphones size={8} />
                  Solo
                </button>
              </div>

              <p className="mt-2 border-t border-white/[0.06] pt-1 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
                Inserts: none · lane → fader → pan → master
              </p>
            </article>
          );
        })}

        <MasterStrip engine={engine} playing={playing} accent={accent} />
      </div>

      <div className="mt-3 rounded-lg border border-white/[0.07] bg-deck-950/50 p-2.5">
        <p className="font-mono text-[7px] uppercase tracking-[0.16em] text-muted">
          Master effects · the actual graph
        </p>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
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
                className="h-0.5 w-full cursor-pointer appearance-none rounded-full bg-white/15"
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
                className="h-0.5 w-full cursor-pointer appearance-none rounded-full bg-white/15"
                style={{ accentColor: accent }}
              />
            }
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2" title="808 drive applied before the master bus">
            <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              808 drive
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(drive * 100)}
              onChange={(event) => onDrive(Number(event.target.value) / 100)}
              aria-label="808 drive"
              className="h-0.5 w-28 cursor-pointer appearance-none rounded-full bg-white/15 sm:w-40"
              style={{ accentColor: accent }}
            />
            <span className="w-8 font-mono text-[7px] tabular-nums text-ink">
              {Math.round(drive * 100)}%
            </span>
          </label>
          <span className="font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
            Legacy lanes keep their 1.0 chain · dynamic channels carry the v3.2 strip
            (EQ · HPF · drive · delay), rendered by the same graph offline.
          </span>
        </div>
      </div>

      {dynamicChannels.length > 0 ? (
        <div className="mt-3 border-t border-white/[0.07] pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink">
              Dynamic channels · {dynamicChannels.length}
            </h3>
            <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
              fader · pan · reverb send · EQ · drive · mute / solo
            </span>
          </div>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {dynamicChannels.map((channel) => {
              const instrument = getInstrument(channel.instrumentId);
              const strip = channelStripOf(channel);
              const backend = engine.getChannelBackend(channel.id);
              return (
                <article
                  key={channel.id}
                  className="rounded-lg border border-white/[0.07] bg-deck-950/60 p-2"
                  style={channel.mute ? { opacity: 0.62 } : undefined}
                >
                  <div className="flex items-start gap-1.5">
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate text-[12px] font-semibold tracking-[0.08em] text-ink">
                        {channel.name}
                      </h4>
                      {instrument?.name &&
                      instrument.name.toLowerCase() !== channel.name.toLowerCase() ? (
                        <p className="truncate font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
                          {instrument.name}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDynamicRemove?.(channel.id)}
                      className="rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase text-muted hover:border-red-400/40 hover:text-red-300"
                      aria-label={`Remove ${channel.name}`}
                    >
                      Remove
                    </button>
                  </div>

                  <label className="mt-1.5 block" title={`${channel.name} fader`}>
                    <span className="flex items-baseline justify-between font-mono text-[9px] uppercase tracking-[0.08em]">
                      <span className="text-muted">Fader</span>
                      <span className="tabular-nums text-ink">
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
                      className="h-1 w-full accent-current"
                      style={{ color: accent }}
                      aria-label={`${channel.name} volume`}
                    />
                  </label>

                  <div className="mt-1 grid grid-cols-2 gap-1.5">
                    <label title={`${channel.name} pan`}>
                      <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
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
                        className="h-1 w-full accent-current"
                        style={{ color: accent }}
                        aria-label={`${channel.name} pan`}
                      />
                    </label>
                    <label title={`${channel.name} reverb send`}>
                      <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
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
                        className="h-1 w-full accent-current"
                        style={{ color: accent }}
                        aria-label={`${channel.name} reverb send`}
                      />
                    </label>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1 border-t border-white/[0.06] pt-1">
                    <span
                      className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em]"
                      style={{ color: backend === 'SMPLR' ? '#65c98b' : '#a1a1aa' }}
                      title={`Backend · ${backend}`}
                    >
                      {backend}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[9px] uppercase tracking-[0.06em] text-muted"
                      title={`Processing · ${describeStrip(strip)}`}
                    >
                      Chain · {describeStrip(strip)}
                    </span>
                    {onDynamicRetry && backend !== 'SMPLR' && instrument?.backend === 'sampled' ? (
                      <button
                        type="button"
                        onClick={() => onDynamicRetry(channel.id)}
                        className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[8px] uppercase text-muted hover:border-white/30 hover:text-ink"
                        aria-label={`Retry samples for ${channel.name}`}
                      >
                        Retry
                      </button>
                    ) : null}
                  </div>

                  {onDynamicStrip ? (
                    <div className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1.5">
                      {(
                        [
                          ['lowDb', 'LOW', -18, 18],
                          ['midDb', 'MID', -18, 18],
                          ['highDb', 'HIGH', -18, 18],
                        ] as const
                      ).map(([key, label, min, max]) => (
                        <label key={key} title={`${channel.name} ${label} EQ`}>
                          <span className="block font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                            {label} {strip[key] > 0 ? '+' : ''}
                            {strip[key]} dB
                          </span>
                          <input
                            type="range"
                            min={min}
                            max={max}
                            value={strip[key]}
                            onChange={(event) =>
                              onDynamicStrip(channel.id, { [key]: Number(event.target.value) })
                            }
                            className="h-1 w-full accent-current"
                            style={{ color: accent }}
                            aria-label={`${channel.name} ${label} EQ`}
                          />
                        </label>
                      ))}
                      <label title={`${channel.name} drive`}>
                        <span className="block font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                          Drive {Math.round(strip.drive * 100)}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(strip.drive * 100)}
                          onChange={(event) =>
                            onDynamicStrip(channel.id, { drive: Number(event.target.value) / 100 })
                          }
                          className="h-1 w-full accent-current"
                          style={{ color: accent }}
                          aria-label={`${channel.name} drive`}
                        />
                      </label>
                      <label title={`${channel.name} high-pass`}>
                        <span className="block font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                          HPF{' '}
                          {strip.hpfHz === 0 ? 'off' : `${Math.round(strip.hpfHz)} Hz`}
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
                          className="h-1 w-full accent-current"
                          style={{ color: accent }}
                          aria-label={`${channel.name} high-pass`}
                        />
                      </label>
                      <label title={`${channel.name} delay send`}>
                        <span className="block font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                          Delay {Math.round(strip.delaySend * 100)}%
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
                          className="h-1 w-full accent-current"
                          style={{ color: accent }}
                          aria-label={`${channel.name} delay send`}
                        />
                      </label>
                    </div>
                  ) : null}

                  <div className="mt-1 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onDynamicMix?.(channel.id, { mute: !channel.mute })}
                      aria-pressed={channel.mute}
                      className="flex-1 rounded border px-2 py-1 font-mono text-[9px] uppercase"
                      style={{
                        borderColor: channel.mute ? 'rgba(239,68,68,0.45)' : 'rgba(255,255,255,0.1)',
                        color: channel.mute ? '#fca5a5' : '#a1a1aa',
                      }}
                    >
                      Mute
                    </button>
                    <button
                      type="button"
                      onClick={() => onDynamicMix?.(channel.id, { solo: !channel.solo })}
                      aria-pressed={channel.solo}
                      className="flex-1 rounded border px-2 py-1 font-mono text-[9px] uppercase"
                      style={{
                        borderColor: channel.solo ? `${accent}88` : 'rgba(255,255,255,0.1)',
                        color: channel.solo ? accent : '#a1a1aa',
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
    <div className="rounded border border-white/[0.06] bg-white/[0.015] px-2 py-1.5">
      <p className="flex items-center justify-between font-mono text-[7px] uppercase tracking-[0.1em]">
        <span className="text-ink">{label}</span>
        <span className="text-muted">{fixed ? 'fixed' : 'live'}</span>
      </p>
      <p className="mt-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">{detail}</p>
      {control ? <div className="mt-1">{control}</div> : null}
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
  const [peak, setPeak] = useState(0);
  const leftRef = useRef<HTMLSpanElement | null>(null);
  const rightRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 55) return;
      last = now;

      const [left, right] = playing ? engine.getMasterLevels() : [-60, -60];
      const percent = (db: number) => `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;
      if (leftRef.current) leftRef.current.style.width = percent(left);
      if (rightRef.current) rightRef.current.style.width = percent(right);
      setPeak(playing ? engine.getMasterPeak() : 0);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, playing]);

  return (
    <article
      className="rounded-lg border p-2"
      style={{ borderColor: `${accent}44`, background: `${accent}0b` }}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">OUT</p>
          <h3 className="text-[10px] font-semibold tracking-[0.1em] text-ink">MASTER</h3>
        </div>
        <span
          className="rounded border px-1 py-0.5 font-mono text-[6px] uppercase tracking-[0.1em]"
          style={{
            borderColor: peak >= 0.999 ? 'rgba(216,163,74,0.6)' : 'rgba(255,255,255,0.12)',
            color: peak >= 0.999 ? 'var(--color-warn)' : 'var(--color-muted)',
          }}
        >
          {peak >= 0.999 ? 'clip' : 'clean'}
        </span>
      </div>

      <div className="mt-2 space-y-1">
        {(['L', 'R'] as const).map((channel) => (
          <div key={channel} className="flex items-center gap-1">
            <span className="font-mono text-[6px] text-muted">{channel}</span>
            <span className="relative block h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
              <span
                ref={channel === 'L' ? leftRef : rightRef}
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: '0%', background: accent, transition: 'width 60ms linear' }}
              />
            </span>
          </div>
        ))}
      </div>

      <label className="mt-2 block" title="Master fader">
        <span className="flex items-baseline justify-between font-mono text-[7px] uppercase tracking-[0.1em]">
          <span className="text-muted">Out</span>
          <span className="tabular-nums text-ink">{Math.round(volume * 100)}%</span>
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
          aria-label="Master volume"
          className="mt-0.5 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/15"
          style={{ accentColor: accent }}
        />
      </label>

      <p className="mt-2 border-t border-white/[0.06] pt-1 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
        Peak {peak > 0 ? `${(20 * Math.log10(peak)).toFixed(1)} dB` : '—'} · true stereo
      </p>
    </article>
  );
}
