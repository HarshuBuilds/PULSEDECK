import { useState } from 'react';
import {
  ChevronDown,
  Headphones,
  Lock,
  LockOpen,
  ScanLine,
  SlidersHorizontal,
  VolumeX,
} from 'lucide-react';
import type { AudioEngine, TrackMixState } from '../audio/AudioEngine';
import { ChannelLevelMeter } from '../components/ChannelLevelMeter';
import { CHANNEL_HUE, LevelMeter, hueForRole, hueForTrack, type ChannelHue } from '../components/LevelMeter';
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

/** Channel names are silkscreened legends on the console face — caps are earned. */
const STRIP_META: Record<TrackId, { code: string; name: string; voice: string }> = {
  drums: { code: '01', name: 'KICK & PERC', voice: 'Kick · clap · hats' },
  bass808: { code: '02', name: 'TITAN 808', voice: 'Sub · glide · drive' },
  hook: { code: '03', name: 'LEAD HOOK', voice: 'Cowbell · FM · saw' },
  pad: { code: '04', name: 'ATMOS PAD', voice: 'Triads · tape air' },
};

/** Engineers read dB, not percent. */
const gainToDb = (gain: number): string => {
  if (gain <= 0.0001) return '−∞';
  const db = 20 * Math.log10(gain);
  return Math.abs(db) < 0.05 ? '0.0' : `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(1)}`;
};

const panLabel = (pan: number): string => {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount === 0) return 'C';
  return `${pan < 0 ? 'L' : 'R'}${amount}`;
};

/**
 * A console fader: a recessed track with an ink fill and a real 24px cap on a
 * 36px travel. The input keeps native keyboard and screen-reader behaviour.
 */
function Fader({
  value,
  min,
  max,
  step = 1,
  ariaLabel,
  title,
  onChange,
  onReset,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  ariaLabel: string;
  title: string;
  onChange: (value: number) => void;
  onReset: () => void;
}) {
  const percent = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return (
    <span className="relative flex h-9 items-center">
      <span
        aria-hidden
        className="pd-well pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-tag"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-tag bg-ink-3/70"
        style={{ width: `${percent}%` }}
      />
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onDoubleClick={onReset}
        aria-label={ariaLabel}
        title={title}
        className="relative h-9 w-full appearance-none bg-transparent [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-tag [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-hairline [&::-moz-range-thumb]:bg-surface-raised [&::-moz-range-track]:h-9 [&::-moz-range-track]:bg-transparent [&::-webkit-slider-runnable-track]:h-9 [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-tag [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-hairline [&::-webkit-slider-thumb]:bg-surface-raised"
      />
    </span>
  );
}

/** A 28px console key. Nothing on this surface is smaller. */
const keyClass = (on: boolean, tone: 'danger' | 'live' | 'warn'): string => {
  const base =
    'flex h-8 w-8 items-center justify-center rounded-control border transition-colors duration-150';
  if (!on) {
    return `${base} border-hairline text-ink-2 hover:bg-surface-raised hover:text-ink-1`;
  }
  if (tone === 'danger') return `${base} border-danger/60 bg-danger/10 text-danger`;
  if (tone === 'live') return `${base} border-live/60 bg-live/10 text-live`;
  return `${base} border-warn/60 bg-warn/10 text-warn`;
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
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [fxOpen, setFxOpen] = useState(false);

  const activeFx = masterFx ? masterFx.units.filter((unit) => !unit.bypass).length : 0;
  const fxChain = masterFx
    ? ['Tape', ...masterFx.units.map((unit) => unit.type), 'Limiter'].join(' → ')
    : 'Tape → Filter → Limiter';

  return (
    <section aria-label="Mixer" className="space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="pd-title text-ink-1">Mixer</h2>
          <p className="pd-body text-ink-2 mt-1">
            Four core lanes into one master bus. Faders and meters read in dB.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <span className="flex items-center gap-2">
            <span className={`pd-lamp ${playing ? 'pd-lamp-live' : ''}`} aria-hidden />
            <span className="text-body text-ink-1">{playing ? 'Playing' : 'Idle'}</span>
          </span>
          <span className="pd-num text-ink-2">{TRACK_IDS.length + dynamicChannels.length} lanes</span>
        </div>
      </header>

      <div className="pd-panel p-3 sm:p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="pd-head text-ink-1">Channel strips</h3>
          <p className="pd-body text-ink-2">
            {playing ? 'Meters live on the post-fader tap' : 'Press play to read the meters'}
          </p>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {TRACK_IDS.map((trackId) => (
            <CoreStrip
              key={trackId}
              trackId={trackId}
              channel={channels[trackId]}
              laneMix={mix[trackId]}
              locked={locks.tracks[trackId]}
              playing={playing}
              engine={engine}
              onChannelChange={onChannelChange}
              onMixChange={onMixChange}
              onToggleTrackLock={onToggleTrackLock}
            />
          ))}

          {dynamicChannels.length > 0 ? (
            <p className="col-span-full mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-hairline pt-3">
              <span className="pd-body font-semibold text-ink-1">Dynamic channels</span>
              <span className="pd-num">{dynamicChannels.length}</span>
              <span className="text-body text-ink-2">
                layered players on the same master bus as the four core lanes
              </span>
            </p>
          ) : null}

          {dynamicChannels.map((channel) => (
            <DynamicStrip
              key={channel.id}
              channel={channel}
              engine={engine}
              playing={playing}
              onMix={onDynamicMix}
              onRemove={onDynamicRemove}
              onStrip={onDynamicStrip}
              onRetry={onDynamicRetry}
              userStripPresets={userStripPresets}
              onApplyPreset={(preset) => onDynamicStrip?.(channel.id, preset)}
              savingStripFor={savingStripFor}
              stripNameDraft={stripNameDraft}
              onStripNameDraft={setStripNameDraft}
              onStartSave={() => {
                setSavingStripFor(channel.id);
                setStripNameDraft(`${channel.name} strip`);
              }}
              onCancelSave={() => setSavingStripFor(null)}
              onSaveStrip={() => {
                const name = stripNameDraft.trim();
                if (!name) return;
                const next = [
                  ...userStripPresets,
                  makeStripPreset(name, channelStripOf(channel), channel.role),
                ].slice(-24);
                setUserStripPresets(next);
                saveUserStripPresets(next);
                setSavingStripFor(null);
                setStripNameDraft('');
              }}
            />
          ))}
        </div>
      </div>

      <div className="pd-panel overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 pt-3 sm:px-4">
          <h3 className="pd-head text-ink-1">Master utilities</h3>
          <p className="pd-body text-ink-2">Settings, not features — each stays a row until you open it.</p>
        </div>

        <ul className="mt-2 divide-y divide-hairline">
          {onDynamicStrip ? (
            <li>
              <div className="flex h-10 items-center gap-3 px-3 sm:px-4">
                <span className="pd-body shrink-0 text-ink-1">Mix Doctor</span>
                <span className="pd-body min-w-0 truncate text-ink-2">
                  {dynamicChannels.length > 0
                    ? `${dynamicChannels.length} channel${dynamicChannels.length === 1 ? '' : 's'} plus the master bus`
                    : 'Find mud, masking and headroom faults'}
                </span>
                <button
                  type="button"
                  onClick={() => setDoctorOpen((open) => !open)}
                  aria-expanded={doctorOpen}
                  className="pd-btn pd-btn-secondary ml-auto h-8 shrink-0"
                >
                  <ScanLine size={16} />
                  {doctorOpen ? 'Hide Mix Doctor' : 'Open Mix Doctor'}
                </button>
              </div>
              {doctorOpen ? (
                <div className="px-3 pb-3 sm:px-4">
                  <MixDoctorPanel
                    engine={engine}
                    playing={playing}
                    accent={accent}
                    channels={dynamicChannels}
                    onStrip={onDynamicStrip}
                  />
                </div>
              ) : null}
            </li>
          ) : null}

          {onSpatial ? (
            <li className="flex h-10 items-center gap-3 px-3 sm:px-4">
              <span className="pd-body shrink-0 text-ink-1">Space</span>
              <span className="pd-num hidden shrink-0 text-ink-2 sm:inline">
                {spatial ? `${spatial.orbitRateHz.toFixed(2)} Hz` : '—'}
              </span>
              <select
                aria-label="Space mode"
                value={
                  spatial
                    ? SPATIAL_PRESET_LIST.find((preset) => preset.id === spatial.preset)?.id ??
                      'custom'
                    : 'off'
                }
                onChange={(event) => {
                  const next = SPATIAL_PRESET_LIST.find(
                    (preset) => preset.id === event.target.value,
                  );
                  onSpatial(next ? next.config : null);
                }}
                title="Acoustic space applied to the master bus"
                className="ml-auto h-8 min-w-0 max-w-48 rounded-control border border-hairline bg-surface-raised px-2 text-body text-ink-1"
              >
                <option value="off">Off</option>
                {SPATIAL_PRESET_LIST.map((preset) => (
                  <option key={preset.id} value={preset.id} title={preset.detail}>
                    {preset.name}
                  </option>
                ))}
                {spatial && !SPATIAL_PRESET_LIST.some((preset) => preset.id === spatial.preset) ? (
                  <option value="custom">Custom</option>
                ) : null}
              </select>
            </li>
          ) : null}

          {masterFx && onMasterFx ? (
            <li>
              <div className="flex h-10 items-center gap-3 px-3 sm:px-4">
                <span className="pd-body shrink-0 text-ink-1">Master FX rack</span>
                <span className="flex shrink-0 items-baseline gap-1.5">
                  <span className="pd-num text-ink-1">{activeFx}</span>
                  <span className="text-body text-ink-2">active</span>
                </span>
                <span className="text-body hidden min-w-0 truncate sm:inline text-ink-2">{fxChain}</span>
                <button
                  type="button"
                  onClick={() => setFxOpen((open) => !open)}
                  aria-expanded={fxOpen}
                  aria-label="Master FX rack settings"
                  title={fxOpen ? 'Hide the rack' : 'Open the rack'}
                  className="pd-btn pd-btn-ghost ml-auto h-8 min-w-8 shrink-0 px-1.5"
                >
                  <ChevronDown
                    size={16}
                    className={`transition-transform duration-150 ${fxOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
              {fxOpen ? (
                <div className="space-y-3 px-3 pb-3 sm:px-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {FX_PRESET_LIST.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.detail}
                        onClick={() =>
                          onMasterFx({ units: preset.rack.units.map((unit) => ({ ...unit })) })
                        }
                        className="pd-btn pd-btn-secondary h-8 px-2.5 text-sm"
                      >
                        {preset.name}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => onMasterFx({ units: [] })}
                      className="pd-btn pd-btn-ghost h-8 px-2.5 text-sm"
                    >
                      Clear
                    </button>
                  </div>

                  {masterFx.units.length > 0 ? (
                    <ul className="divide-y divide-hairline rounded-control border border-hairline">
                      {masterFx.units.map((unit, index) => (
                        <li key={`${unit.type}-${index}`} className="flex items-center gap-3 px-2.5 py-2">
                          <span className="pd-body shrink-0 text-ink-1">{unit.type}</span>
                          <span className="pd-num min-w-0 flex-1 truncate text-ink-2">
                            {Object.entries(unit.params)
                              .map(
                                ([key, value]) =>
                                  `${key} ${typeof value === 'number' ? Number(value.toFixed(2)) : value}`,
                              )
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
                            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-sm transition-colors duration-150 ${
                              unit.bypass
                                ? 'border-warn/60 text-warn'
                                : 'border-hairline text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                            }`}
                          >
                            {unit.bypass ? (
                              <span className="pd-lamp pd-lamp-warn" aria-hidden />
                            ) : null}
                            {unit.bypass ? 'Bypassed' : 'Bypass'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onMasterFx({
                                units: masterFx.units.filter((_, position) => position !== index),
                              })
                            }
                            className="pd-btn pd-btn-ghost h-8 shrink-0 px-2.5 text-sm"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="rounded-control border border-hairline bg-surface-well px-3 py-3">
                      <p className="pd-body text-ink-1">The rack is empty.</p>
                      <p className="pd-body mt-1 text-ink-2">
                        Pick a preset above, or ask the agent for one. Tape, filter and the limiter
                        stay on regardless.
                      </p>
                    </div>
                  )}

                  <div className="rounded-control border border-hairline px-3 py-2">
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal size={16} className="shrink-0 text-ink-2" aria-hidden />
                      <span className="text-body text-ink-2">Master chain</span>
                    </div>
                    <MacroRow
                      label="DJ low-pass"
                      value={
                        filterHz >= 1000
                          ? `${(filterHz / 1000).toFixed(2)} kHz`
                          : `${Math.round(filterHz)} Hz`
                      }
                    >
                      <Fader
                        value={Math.round((Math.log(filterHz / 60) / Math.log(18000 / 60)) * 100)}
                        min={0}
                        max={100}
                        ariaLabel="Master low-pass cutoff"
                        title="Master low-pass cutoff · double-click to open"
                        onChange={(next) => onFilter(60 * (18000 / 60) ** (next / 100))}
                        onReset={() => onFilter(18000)}
                      />
                    </MacroRow>
                    <MacroRow label="Sidechain pump" value={`${Math.round(sidechain * 100)} %`}>
                      <Fader
                        value={Math.round(sidechain * 100)}
                        min={0}
                        max={100}
                        ariaLabel="Sidechain depth"
                        title="Sidechain depth · double-click to reset"
                        onChange={(next) => onSidechain(next / 100)}
                        onReset={() => onSidechain(0)}
                      />
                    </MacroRow>
                    <MacroRow label="808 drive" value={`${Math.round(drive * 100)} %`}>
                      <Fader
                        value={Math.round(drive * 100)}
                        min={0}
                        max={100}
                        ariaLabel="808 drive"
                        title="808 drive applied before the master bus · double-click to reset"
                        onChange={(next) => onDrive(next / 100)}
                        onReset={() => onDrive(0)}
                      />
                    </MacroRow>
                  </div>
                </div>
              ) : null}
            </li>
          ) : null}

          <li className="px-3 sm:px-4">
            <LoudnessMeter engine={engine} accent={accent} playing={playing} />
          </li>

          <li className="px-2 py-2 sm:px-3">
            <MicRecorderCard accent={accent} />
          </li>
        </ul>
      </div>
    </section>
  );
}

function MacroRow({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-body text-ink-1">{label}</span>
        <span className="pd-num text-ink-1">{value}</span>
      </div>
      {children}
    </div>
  );
}

function CoreStrip({
  trackId,
  channel,
  laneMix,
  locked,
  playing,
  engine,
  onChannelChange,
  onMixChange,
  onToggleTrackLock,
}: {
  trackId: TrackId;
  channel: ChannelState;
  laneMix: TrackMixState;
  locked: boolean;
  playing: boolean;
  engine: AudioEngine;
  onChannelChange: (trackId: TrackId, patch: Partial<ChannelState>) => void;
  onMixChange: (trackId: TrackId, patch: Partial<TrackMixState>) => void;
  onToggleTrackLock: (trackId: TrackId) => void;
}) {
  const meta = STRIP_META[trackId];
  const hue = hueForTrack(trackId);

  return (
    <article
      className="rounded-card border border-hairline bg-surface-raised p-3 transition-opacity duration-150"
      style={laneMix.muted ? { opacity: 0.62 } : undefined}
    >
      <div className="flex items-center gap-2">
        <span className="pd-lamp shrink-0" style={{ background: CHANNEL_HUE[hue] }} aria-hidden />
        <h4 className="pd-head min-w-0 flex-1 text-ink-1">{meta.name}</h4>
        <button
          type="button"
          onClick={() => onToggleTrackLock(trackId)}
          aria-pressed={locked}
          aria-label={`Toggle agent lock for ${meta.name}`}
          title={locked ? 'Locked: agents cannot rewrite this lane' : 'Lock from agent edits'}
          className={keyClass(locked, 'warn')}
        >
          {locked ? <Lock size={15} /> : <LockOpen size={15} />}
        </button>
      </div>

      <p className="text-body mt-0.5 text-ink-2">{meta.voice}</p>

      <div className="mt-2">
        <LevelMeter engine={engine} trackId={trackId} playing={playing} hue={hue} showValue />
      </div>

      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="text-body shrink-0 text-ink-1">Fader</span>
        <span className="pd-num-lg text-ink-1">
          {gainToDb(channel.volume)}
          <span className="pd-num ml-1 text-ink-2">dB</span>
        </span>
      </div>
      <Fader
        value={Math.round(channel.volume * 100)}
        min={0}
        max={150}
        ariaLabel={`${meta.name} volume`}
        title="Channel fader · double-click to reset to 0 dB"
        onChange={(next) => onChannelChange(trackId, { volume: next / 100 })}
        onReset={() => onChannelChange(trackId, { volume: 1 })}
      />

      <div className="mt-0.5 flex items-baseline justify-between gap-2">
        <span className="text-body shrink-0 text-ink-1">Pan</span>
        <span className="pd-num text-ink-1">
          {channel.pan === 0 ? 'Centre' : panLabel(channel.pan)}
        </span>
      </div>
      <Fader
        value={Math.round(channel.pan * 100)}
        min={-100}
        max={100}
        ariaLabel={`${meta.name} pan`}
        title="Stereo pan · double-click to centre"
        onChange={(next) => onChannelChange(trackId, { pan: next / 100 })}
        onReset={() => onChannelChange(trackId, { pan: 0 })}
      />

      <div className="mt-1 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onMixChange(trackId, { muted: !laneMix.muted })}
          aria-pressed={laneMix.muted}
          aria-label={`Mute ${meta.name}`}
          title="Mute this lane"
          className={keyClass(laneMix.muted, 'danger')}
        >
          <VolumeX size={15} />
        </button>
        <button
          type="button"
          onClick={() => onMixChange(trackId, { soloed: !laneMix.soloed })}
          aria-pressed={laneMix.soloed}
          aria-label={`Solo ${meta.name}`}
          title="Solo this lane"
          className={keyClass(laneMix.soloed, 'live')}
        >
          <Headphones size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            onChannelChange(trackId, { volume: 1, pan: 0 });
            onMixChange(trackId, { muted: false, soloed: false });
          }}
          title="Back to 0 dB, centred, unmuted"
          className="pd-btn pd-btn-ghost ml-auto h-8 px-2.5 text-sm"
        >
          Reset
        </button>
      </div>
    </article>
  );
}

function DynamicStrip({
  channel,
  engine,
  playing,
  onMix,
  onRemove,
  onStrip,
  onRetry,
  userStripPresets,
  onApplyPreset,
  savingStripFor,
  stripNameDraft,
  onStripNameDraft,
  onStartSave,
  onCancelSave,
  onSaveStrip,
}: {
  channel: TrackChannel;
  engine: AudioEngine;
  playing: boolean;
  onMix?: (
    channelId: string,
    patch: Partial<Pick<TrackChannel, 'volume' | 'pan' | 'reverbSend' | 'mute' | 'solo'>>,
  ) => void;
  onRemove?: (channelId: string) => void;
  onStrip?: (channelId: string, patch: Partial<ChannelStrip>) => void;
  onRetry?: (channelId: string) => void;
  userStripPresets: StripPreset[];
  onApplyPreset: (patch: Partial<ChannelStrip>) => void;
  savingStripFor: string | null;
  stripNameDraft: string;
  onStripNameDraft: (value: string) => void;
  onStartSave: () => void;
  onCancelSave: () => void;
  onSaveStrip: () => void;
}) {
  const instrument = getInstrument(channel.instrumentId);
  const strip = channelStripOf(channel);
  const backend = engine.getChannelBackend(channel.id);
  const hue: ChannelHue = hueForRole(channel.role);
  const comp = strip.compressor ?? NEUTRAL_COMPRESSOR;
  const compActive = comp.enabled !== false && comp.ratio > 1;
  const updateComp = (patch: Partial<typeof comp>): void => {
    onStrip?.(channel.id, { compressor: { ...comp, ...patch } });
  };
  const presets = presetsForRole([...BUILTIN_STRIP_PRESETS, ...userStripPresets], channel.role);

  return (
    <article
      className="rounded-card border border-hairline bg-surface-raised p-3 transition-opacity duration-150"
      style={channel.mute ? { opacity: 0.62 } : undefined}
    >
      <div className="flex items-center gap-2">
        <span className="pd-lamp shrink-0" style={{ background: CHANNEL_HUE[hue] }} aria-hidden />
        <h4 className="pd-head min-w-0 flex-1 truncate text-ink-1">{channel.name}</h4>
        <span
          className="shrink-0 rounded-tag border border-hairline px-1.5 py-0.5 text-label text-ink-2"
          title={`Backend · ${backend}`}
        >
          {backend}
        </span>
      </div>

      <p className="text-body mt-0.5 truncate text-ink-2">
        {instrument?.name && instrument.name.toLowerCase() !== channel.name.toLowerCase()
          ? instrument.name
          : channel.role}
      </p>

      <div className="mt-2">
        <ChannelLevelMeter
          engine={engine}
          channelId={channel.id}
          channelName={channel.name}
          playing={playing}
          hue={hue}
          showValue
        />
      </div>

      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="text-body shrink-0 text-ink-1">Fader</span>
        <span className="pd-num-lg text-ink-1">
          {gainToDb(channel.volume)}
          <span className="pd-num ml-1 text-ink-2">dB</span>
        </span>
      </div>
      <Fader
        value={Math.round(channel.volume * 100)}
        min={0}
        max={150}
        ariaLabel={`${channel.name} volume`}
        title="Channel fader · double-click to reset to 0 dB"
        onChange={(next) => onMix?.(channel.id, { volume: next / 100 })}
        onReset={() => onMix?.(channel.id, { volume: 1 })}
      />

      <div className="mt-0.5 flex items-baseline justify-between gap-2">
        <span className="text-body shrink-0 text-ink-1">Pan</span>
        <span className="pd-num text-ink-1">
          {channel.pan === 0 ? 'Centre' : panLabel(channel.pan)}
        </span>
      </div>
      <Fader
        value={Math.round(channel.pan * 100)}
        min={-100}
        max={100}
        ariaLabel={`${channel.name} pan`}
        title="Stereo pan · double-click to centre"
        onChange={(next) => onMix?.(channel.id, { pan: next / 100 })}
        onReset={() => onMix?.(channel.id, { pan: 0 })}
      />

      <div className="mt-0.5 flex items-baseline justify-between gap-2">
        <span className="text-body shrink-0 text-ink-1">Send</span>
        <span className="pd-num text-ink-1">
          {Math.round(channel.reverbSend * 100)}
          <span className="ml-1 text-ink-2">%</span>
        </span>
      </div>
      <Fader
        value={Math.round(channel.reverbSend * 100)}
        min={0}
        max={100}
        ariaLabel={`${channel.name} reverb send`}
        title="Reverb send · double-click to close"
        onChange={(next) => onMix?.(channel.id, { reverbSend: next / 100 })}
        onReset={() => onMix?.(channel.id, { reverbSend: 0 })}
      />

      <div className="mt-1 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onMix?.(channel.id, { mute: !channel.mute })}
          aria-pressed={channel.mute}
          aria-label={`Mute ${channel.name}`}
          title="Mute this channel"
          className={keyClass(channel.mute, 'danger')}
        >
          <VolumeX size={15} />
        </button>
        <button
          type="button"
          onClick={() => onMix?.(channel.id, { solo: !channel.solo })}
          aria-pressed={channel.solo}
          aria-label={`Solo ${channel.name}`}
          title="Solo this channel"
          className={keyClass(channel.solo, 'live')}
        >
          <Headphones size={15} />
        </button>
        {onRemove ? (
          <button
            type="button"
            onClick={() => onRemove(channel.id)}
            aria-label={`Remove ${channel.name}`}
            className="pd-btn pd-btn-ghost ml-auto h-8 px-2.5 text-sm"
          >
            Remove
          </button>
        ) : null}
      </div>

      {onStrip ? (
        <details className="mt-2 border-t border-hairline pt-2">
          <summary className="pd-btn pd-btn-ghost h-8 cursor-pointer list-none px-1.5 text-sm text-ink-2">
            Processing · EQ, filter, drive
          </summary>
          <div className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1.5">
            {(
              [
                ['lowDb', 'LOW', -18, 18],
                ['midDb', 'MID', -18, 18],
                ['highDb', 'HIGH', -18, 18],
              ] as const
            ).map(([key, label, min, max]) => (
              <label key={key} className="block" title={`${channel.name} ${label} EQ`}>
                <span className="flex items-baseline justify-between gap-1">
                  <span className="text-body text-ink-1">{label}</span>
                  <span className="pd-num text-ink-1">
                    {strip[key] > 0 ? '+' : ''}
                    {strip[key]}
                  </span>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={strip[key]}
                  onChange={(event) =>
                    onStrip(channel.id, { [key]: Number(event.target.value) })
                  }
                  className="mt-1 h-6 w-full accent-ink-2"
                  aria-label={`${channel.name} ${label} EQ`}
                />
              </label>
            ))}
            <label className="block" title={`${channel.name} drive`}>
              <span className="flex items-baseline justify-between gap-1">
                <span className="text-body text-ink-1">Drive</span>
                <span className="pd-num text-ink-1">{Math.round(strip.drive * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(strip.drive * 100)}
                onChange={(event) =>
                  onStrip(channel.id, { drive: Number(event.target.value) / 100 })
                }
                className="mt-1 h-6 w-full accent-ink-2"
                aria-label={`${channel.name} drive`}
              />
            </label>
            <label className="block" title={`${channel.name} high-pass`}>
              <span className="flex items-baseline justify-between gap-1">
                <span className="text-body text-ink-1">HPF</span>
                <span className="pd-num text-ink-1">
                  {strip.hpfHz === 0 ? 'off' : `${Math.round(strip.hpfHz)}`}
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={800}
                step={20}
                value={strip.hpfHz}
                onChange={(event) => onStrip(channel.id, { hpfHz: Number(event.target.value) })}
                className="mt-1 h-6 w-full accent-ink-2"
                aria-label={`${channel.name} high-pass`}
              />
            </label>
            <label className="block" title={`${channel.name} delay send`}>
              <span className="flex items-baseline justify-between gap-1">
                <span className="text-body text-ink-1">Delay</span>
                <span className="pd-num text-ink-1">{Math.round(strip.delaySend * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(strip.delaySend * 100)}
                onChange={(event) =>
                  onStrip(channel.id, { delaySend: Number(event.target.value) / 100 })
                }
                className="mt-1 h-6 w-full accent-ink-2"
                aria-label={`${channel.name} delay send`}
              />
            </label>
            <label className="block" title={`${channel.name} compressor`}>
              <span className="flex items-baseline justify-between gap-1">
                <span className="text-body text-ink-1">Comp</span>
                <span className="pd-num text-ink-1">{compActive ? `${comp.ratio}:1` : 'off'}</span>
              </span>
              <input
                type="range"
                min={1}
                max={12}
                step={0.5}
                value={comp.ratio}
                onChange={(event) =>
                  updateComp({ ratio: Number(event.target.value), enabled: true })
                }
                className="mt-1 h-6 w-full accent-ink-2"
                aria-label={`${channel.name} compressor ratio`}
              />
            </label>
            <label className="block" title={`${channel.name} compressor threshold`}>
              <span className="flex items-baseline justify-between gap-1">
                <span className="text-body text-ink-1">Thresh</span>
                <span className="pd-num text-ink-1">{Math.round(comp.thresholdDb)} dB</span>
              </span>
              <input
                type="range"
                min={-60}
                max={0}
                value={Math.round(comp.thresholdDb)}
                onChange={(event) =>
                  updateComp({ thresholdDb: Number(event.target.value), enabled: true })
                }
                className="mt-1 h-6 w-full accent-ink-2"
                aria-label={`${channel.name} compressor threshold`}
              />
            </label>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateComp({ enabled: !compActive })}
              aria-pressed={compActive}
              className={`flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-sm transition-colors duration-150 ${
                compActive
                  ? 'border-hairline text-ink-1'
                  : 'border-hairline text-ink-2 hover:bg-surface-raised hover:text-ink-1'
              }`}
            >
              <span
                className={`pd-lamp ${compActive ? 'pd-lamp-live' : ''}`}
                aria-hidden
              />
              {compActive ? 'Compressor on' : 'Enable compressor'}
            </button>
            <span className="text-body min-w-0 truncate text-ink-2" title={`Processing · ${describeStrip(strip)}`}>
              {describeStrip(strip)}
            </span>
            {onRetry && backend !== 'SMPLR' && instrument?.backend === 'sampled' ? (
              <button
                type="button"
                onClick={() => onRetry(channel.id)}
                aria-label={`Retry samples for ${channel.name}`}
                className="pd-btn pd-btn-ghost h-8 px-2.5 text-sm"
              >
                Retry samples
              </button>
            ) : null}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-body text-ink-2">Preset</span>
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={`${preset.name} · ${preset.detail}`}
                onClick={() => onApplyPreset(preset.strip)}
                aria-label={`Apply ${preset.name} strip preset to ${channel.name}`}
                className="pd-btn pd-btn-secondary h-8 px-2.5 text-sm"
              >
                {preset.name}
              </button>
            ))}
            {savingStripFor === channel.id ? (
              <form
                className="flex w-full items-center gap-1.5 pt-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  onSaveStrip();
                }}
              >
                <input
                  autoFocus
                  value={stripNameDraft}
                  maxLength={32}
                  onChange={(event) => onStripNameDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      onCancelSave();
                    }
                  }}
                  placeholder="Preset name…"
                  aria-label={`Preset name for ${channel.name}`}
                  className="pd-well h-8 min-w-0 flex-1 rounded-control px-2 text-body text-ink-1 outline-none"
                />
                <button type="submit" className="pd-btn pd-btn-secondary h-8 px-2.5 text-sm">
                  Save
                </button>
                <button
                  type="button"
                  onClick={onCancelSave}
                  className="pd-btn pd-btn-ghost h-8 px-2.5 text-sm"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={onStartSave}
                aria-label={`Save ${channel.name} strip as a preset`}
                className="pd-btn pd-btn-ghost h-8 px-2.5 text-sm"
              >
                Save strip
              </button>
            )}
          </div>
        </details>
      ) : null}
    </article>
  );
}
