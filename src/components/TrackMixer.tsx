import { useEffect, useRef, useState } from 'react';
import { Dices, Flame, Headphones, Lock, LockOpen, SlidersHorizontal, Sparkles, VolumeX } from 'lucide-react';
import type { AudioEngine, TrackMixState } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';
import { generateEuclidean } from '../music/groove';
import { degreeToNoteName, getScale } from '../music/scales';
import {
  TRACK_IDS,
  type ChannelMix,
  type ChannelState,
  type ScaleName,
  type SongSection,
  type StepEvent,
  type TrackId,
} from '../types/studio';
import { LevelMeter } from './LevelMeter';

interface TrackMeta {
  code: string;
  name: string;
  voice: string;
}

const TRACK_META: Record<TrackId, TrackMeta> = {
  drums: { code: '01', name: 'KICK & PERC', voice: 'Kick · Clap · Hats' },
  bass808: { code: '02', name: 'TITAN 808', voice: 'Sub · Glide · Drive' },
  hook: { code: '03', name: 'LEAD HOOK', voice: 'Cowbell · FM · Saw' },
  pad: { code: '04', name: 'ATMOS PAD', voice: 'Triads · Tape air' },
};

const DEGREE_MOTIF: Record<Exclude<TrackId, 'drums'>, number[]> = {
  bass808: [0, -1, 0, 3, 0, -1, 2, 3],
  hook: [7, 10, 8, 12, 10, 6, 8, 10],
  pad: [0, 2, 3, 4],
};

const emptyLane = (): StepEvent[] =>
  Array.from({ length: 16 }, (_, step) => ({ step, active: false, velocity: 0 }));

function defaultVelocity(trackId: TrackId, step: number): number {
  if (trackId !== 'drums') return trackId === 'pad' ? 0.62 : 0.78;
  if (step % 4 === 0) return 0.95;
  if (step % 4 === 3) return 0.62;
  if (step % 2 === 0) return 0.34;
  return 0.28;
}

function defaultDegree(trackId: Exclude<TrackId, 'drums'>, step: number): number {
  const motif = DEGREE_MOTIF[trackId];
  return motif[step % motif.length] ?? 0;
}

/** Deterministic PRNG so a generated variation can be reproduced from its seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const value = copy[index] as T;
    copy[index] = copy[swap] as T;
    copy[swap] = value;
  }
  return copy;
}

/** A fresh, musically safe variation for one lane. Degrees always stay in key. */
export function mutatePattern(trackId: TrackId, scale: ScaleName, seed = 1): StepEvent[] {
  const random = mulberry32(seed);
  const steps = emptyLane();
  const size = getScale(scale).intervals.length;

  if (trackId === 'drums') {
    generateEuclidean(6 + Math.floor(random() * 4), 16, Math.floor(random() * 4)).forEach(
      (on, step) => {
        if (!on) return;
        steps[step] = {
          step,
          active: true,
          velocity: 0.22 + random() * 0.18,
          accent: step === 14 || random() < 0.1,
        };
      },
    );
    generateEuclidean(2 + Math.floor(random() * 2), 16, 1 + Math.floor(random() * 3)).forEach(
      (on, step) => {
        if (!on) return;
        steps[step] = { step, active: true, velocity: 0.55 + random() * 0.14 };
      },
    );
    generateEuclidean(3 + Math.floor(random() * 3), 16, Math.floor(random() * 4)).forEach(
      (on, step) => {
        if (!on) return;
        steps[step] = {
          step,
          active: true,
          velocity: 0.86 + random() * 0.12,
          accent: step === 0,
        };
      },
    );
    steps[0] = { step: 0, active: true, velocity: 0.96, accent: true };
    return steps;
  }

  if (trackId === 'bass808') {
    const roots = [0, -1, 0, 2, Math.min(size - 1, 3), 0];
    const active: number[] = [];
    generateEuclidean(4 + Math.floor(random() * 3), 16, Math.floor(random() * 4)).forEach(
      (on, step) => {
        if (on) active.push(step);
      },
    );

    active.forEach((step, index) => {
      steps[step] = {
        step,
        active: true,
        degree: index === 0 ? 0 : (roots[index % roots.length] ?? 0) + (random() < 0.18 ? -size : 0),
        velocity: 0.62 + random() * 0.3,
        glide: index > 0 && random() < 0.45,
        accent: step % 8 === 0,
      };
    });
    if (!steps.some((event) => event.active)) {
      steps[0] = { step: 0, active: true, degree: 0, velocity: 0.9, accent: true };
    }
    return steps;
  }

  if (trackId === 'hook') {
    const degrees = Array.from({ length: size }, (_, index) => size + index);
    let noteIndex = 0;
    generateEuclidean(5 + Math.floor(random() * 3), 16, Math.floor(random() * 4)).forEach(
      (on, step) => {
        if (!on) return;
        steps[step] = {
          step,
          active: true,
          degree: degrees[(noteIndex * 2 + step) % degrees.length] ?? size,
          velocity: 0.5 + random() * 0.28,
          accent: step % 8 === 0,
        };
        noteIndex += 1;
      },
    );
    return steps;
  }

  const positions = shuffle([0, 6, 8, 14], random)
    .slice(0, 2 + Math.floor(random() * 2))
    .sort((left, right) => left - right);
  const padDegrees = [0, 2, Math.min(size - 1, 3), Math.min(size - 1, 4)];

  positions.forEach((step, index) => {
    steps[step] = {
      step,
      active: true,
      degree: padDegrees[index % padDegrees.length] ?? 0,
      velocity: 0.5 + random() * 0.25,
      accent: random() < 0.3,
    };
  });
  if (!steps.some((event) => event.active)) {
    steps[0] = { step: 0, active: true, degree: 0, velocity: 0.7 };
  }
  return steps;
}

function drumGlyph(event: StepEvent): string {
  if (!event.active) return '·';
  if (event.velocity > 0.75) return 'K';
  if (event.velocity >= 0.5) return 'C';
  return event.accent ? 'O' : 'H';
}

export interface TrackMixerProps {
  tracks: Record<TrackId, StepEvent[]>;
  scale: ScaleName;
  accent: string;
  playing: boolean;
  liveStep: number;
  activeSection: SongSection | undefined;
  mix: Record<TrackId, TrackMixState>;
  channels: ChannelMix;
  engine: AudioEngine;
  locks: Record<TrackId, boolean>;
  /** Played loop length per lane, in 16th steps. */
  lengths: Record<TrackId, number>;
  selected: TrackId | null;
  /** Steps the agent just rewrote, so only those pads animate. */
  flash: { trackId: TrackId; steps: number[]; at: number } | null;
  onStepEdit: (trackId: TrackId, step: number, patch: Partial<StepEvent>) => void;
  /** Seeded variation, generated by the app so history and the seed stay in sync. */
  onMutate: (trackId: TrackId) => void;
  /** Rule-scored genetic search variation across 6 spectral bands. */
  onEvolve?: (trackId: TrackId) => void;
  onCycleLength: (trackId: TrackId) => void;
  onMixChange: (trackId: TrackId, patch: Partial<TrackMixState>) => void;
  onChannelChange: (trackId: TrackId, patch: Partial<ChannelState>) => void;
  onKeep: (trackId: TrackId) => void;
  onSelect: (trackId: TrackId) => void;
  onToggleLock: (trackId: TrackId) => void;
  onOpenEditor: (trackId: TrackId) => void;
  onClear: (trackId: TrackId) => void;
}

export function TrackMixer({
  tracks,
  scale,
  accent,
  playing,
  liveStep,
  activeSection,
  mix,
  channels,
  engine,
  locks,
  lengths,
  selected,
  flash,
  onStepEdit,
  onMutate,
  onEvolve,
  onCycleLength,
  onMixChange,
  onChannelChange,
  onKeep,
  onSelect,
  onToggleLock,
  onOpenEditor,
  onClear,
}: TrackMixerProps) {
  const playhead = useEnginePlayhead(engine);
  const isPlaying = playhead.playing || playing;
  const activeStep = playhead.step >= 0 ? playhead.step : liveStep;
  const drag = useRef<{ trackId: TrackId; paint: boolean; seen: Set<number> } | null>(null);
  const velocity = useRef<{
    trackId: TrackId;
    step: number;
    startY: number;
    startVelocity: number;
  } | null>(null);
  const keepTimer = useRef<number | null>(null);
  const [kept, setKept] = useState<TrackId | null>(null);

  useEffect(() => {
    const endDrag = () => {
      drag.current = null;
      velocity.current = null;
    };
    const move = (event: PointerEvent) => {
      const state = velocity.current;
      if (!state) return;
      const next = Math.max(0.05, Math.min(1, state.startVelocity + (state.startY - event.clientY) / 90));
      onStepEdit(state.trackId, state.step, { velocity: next, active: true });
    };

    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    window.addEventListener('pointermove', move);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      window.removeEventListener('pointermove', move);
      if (keepTimer.current !== null) window.clearTimeout(keepTimer.current);
    };
  }, [onStepEdit]);

  const flashKeep = (trackId: TrackId) => {
    setKept(trackId);
    if (keepTimer.current !== null) window.clearTimeout(keepTimer.current);
    keepTimer.current = window.setTimeout(() => setKept(null), 1200);
    onKeep(trackId);
  };

  const paint = (trackId: TrackId, step: number, active: boolean, current: StepEvent) => {
    if (!active) {
      onStepEdit(trackId, step, { active: false });
      return;
    }

    const patch: Partial<StepEvent> = {
      active: true,
      velocity: current.velocity > 0 ? current.velocity : defaultVelocity(trackId, step),
      accent: current.accent ?? false,
    };
    if (trackId !== 'drums') {
      patch.degree = current.degree ?? defaultDegree(trackId, step);
    }
    onStepEdit(trackId, step, patch);
  };

  const toggleGlide = (event: StepEvent) => {
    onStepEdit('bass808', event.step, { glide: !event.glide });
  };

  const handleDown = (
    trackId: TrackId,
    step: number,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    const stepEvent = tracks[trackId][step];
    if (!stepEvent) return;

    if (event.altKey) {
      event.preventDefault();
      onSelect(trackId);
      velocity.current = {
        trackId,
        step,
        startY: event.clientY,
        startVelocity: stepEvent.velocity > 0 ? stepEvent.velocity : 0.7,
      };
      return;
    }

    if (event.button === 2 || (trackId === 'bass808' && event.shiftKey)) {
      event.preventDefault();
      toggleGlide(stepEvent);
      return;
    }
    if (event.button !== 0) return;

    onSelect(trackId);
    const next = !stepEvent.active;
    drag.current = { trackId, paint: next, seen: new Set([step]) };
    paint(trackId, step, next, stepEvent);
  };

  const handleEnter = (
    trackId: TrackId,
    step: number,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    const state = drag.current;
    if (!state || state.trackId !== trackId || state.seen.has(step) || event.buttons !== 1) return;

    state.seen.add(step);
    const stepEvent = tracks[trackId][step];
    if (!stepEvent || stepEvent.active === state.paint) return;
    paint(trackId, step, state.paint, stepEvent);
  };

  return (
    <section aria-label="Instrument tracks">
      <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">Instrument tracks</h2>
        <span className="hidden text-[11px] text-muted sm:inline">
          Click or drag pads · Alt-drag velocity · 1–4 mute · M mutate
        </span>
        <span className="ml-auto font-mono text-[11px] text-muted">
          {isPlaying ? `Live · ${activeSection?.name ?? '—'}` : 'Press Play to audition edits'}
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {TRACK_IDS.map((trackId) => {
          const meta = TRACK_META[trackId];
          const steps = tracks[trackId];
          const laneMix = mix[trackId];
          const channel = channels[trackId];
          const inSection = activeSection?.activeTracks.includes(trackId) ?? true;
          const liveStepForLane = activeStep % Math.max(1, lengths[trackId]);
          const hits = steps.filter((event) => event.active).length;
          const keptNow = kept === trackId;
          const isSelected = selected === trackId;
          const locked = locks[trackId];
          const flashSteps = flash && flash.trackId === trackId ? new Set(flash.steps) : null;

          return (
            <article
              key={trackId}
              data-agent-target={`track-${trackId}`}
              data-selected={isSelected || undefined}
              className="deck-skin deck-panel relative overflow-hidden rounded-2xl border bg-deck-900/80 p-3.5 transition-colors"
              style={{
                borderColor: keptNow
                  ? `${accent}99`
                  : isSelected
                    ? `${accent}70`
                    : 'rgba(255,255,255,0.08)',
                boxShadow: keptNow
                  ? `0 0 46px -20px ${accent}`
                  : isSelected
                    ? `inset 0 0 40px -30px ${accent}`
                    : undefined,
              }}
            >
              <header className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onOpenEditor(trackId)}
                  className="min-w-0 text-left"
                  title={`Open the ${meta.name} instrument editor`}
                >
                  <p className="flex items-center gap-1.5 font-mono text-[10px] text-muted">
                    <span>{meta.code}</span>
                    <span>·</span>
                    <span>{meta.voice}</span>
                    {isSelected ? (
                      <span style={{ color: accent }} aria-hidden>
                        ◆
                      </span>
                    ) : null}
                  </p>
                  <h3 className="mt-0.5 truncate text-[14px] font-bold tracking-wide text-ink">
                    {meta.name}
                  </h3>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleLock(trackId)}
                    aria-pressed={locked}
                    aria-label={locked ? `Unlock ${meta.name} for the agent` : `Lock ${meta.name} from the agent`}
                    title={
                      locked
                        ? 'Locked: agents cannot rewrite this instrument'
                        : 'Lock from agent edits'
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-lg border transition-colors"
                    style={{
                      borderColor: locked ? 'rgba(229,176,79,0.55)' : 'rgba(255,255,255,0.12)',
                      background: locked ? 'rgba(229,176,79,0.12)' : 'rgba(255,255,255,0.02)',
                      color: locked ? 'var(--color-warn)' : 'var(--color-muted)',
                    }}
                  >
                    {locked ? <Lock size={12} /> : <LockOpen size={12} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => onMixChange(trackId, { muted: !laneMix.muted })}
                    aria-pressed={laneMix.muted}
                    aria-label={`Mute ${meta.name}`}
                    title="Mute this track"
                    className={`flex h-7 items-center gap-1 rounded-lg border px-2 font-mono text-[11px] font-semibold transition-colors ${
                      laneMix.muted
                        ? 'border-red-400/60 bg-red-500/18 text-red-200'
                        : 'border-white/12 bg-white/[0.02] text-muted hover:border-white/25 hover:text-ink'
                    }`}
                  >
                    <VolumeX size={11} />
                    M
                  </button>

                  <button
                    type="button"
                    onClick={() => onMixChange(trackId, { soloed: !laneMix.soloed })}
                    aria-pressed={laneMix.soloed}
                    aria-label={`Solo ${meta.name}`}
                    title="Solo this track"
                    className={`flex h-7 items-center gap-1 rounded-lg border px-2 font-mono text-[11px] font-semibold transition-colors ${
                      laneMix.soloed
                        ? 'border-amber-300/60 bg-amber-300/18 text-amber-100'
                        : 'border-white/12 bg-white/[0.02] text-muted hover:border-white/25 hover:text-ink'
                    }`}
                  >
                    <Headphones size={11} />
                    S
                  </button>
                </div>
              </header>

              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-2" title="Channel volume">
                  <span className="w-7 shrink-0 font-mono text-[10px] font-medium text-muted">VOL</span>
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
                    className="min-w-0 flex-1"
                    style={{ accentColor: accent }}
                  />
                  <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">
                    {Math.round(channel.volume * 100)}%
                  </span>
                </label>
                <label className="flex items-center gap-2" title="Stereo pan · L → R">
                  <span className="w-7 shrink-0 font-mono text-[10px] font-medium text-muted">PAN</span>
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
                    className="min-w-0 flex-1"
                    style={{ accentColor: accent }}
                  />
                  <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">
                    {Math.round(channel.pan * 100) === 0
                      ? 'C'
                      : `${channel.pan < 0 ? 'L' : 'R'}${Math.abs(Math.round(channel.pan * 100))}`}
                  </span>
                </label>
              </div>

              <div className="mt-2">
                <LevelMeter engine={engine} trackId={trackId} playing={isPlaying} accent={accent} />
              </div>

              <div className="mt-2.5 grid grid-cols-8 gap-1 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
                {steps.map((event) => {
                  const active = event.active;
                  const live =
                    isPlaying && liveStepForLane === event.step && inSection && !laneMix.muted;
                  const flashed = flashSteps?.has(event.step) ?? false;
                  const note =
                    active && event.degree !== undefined ? degreeToNoteName(scale, event.degree) : null;
                  const glyph =
                    trackId === 'drums'
                      ? drumGlyph(event)
                      : `${note ?? (active ? '•' : '·')}${active && event.glide ? '↗' : ''}`;
                  const altGroup = Math.floor(event.step / 4) % 2 === 1;
                  const beyondLoop = event.step >= lengths[trackId];

                  return (
                    <button
                      key={event.step}
                      type="button"
                      data-live={live ? 'true' : undefined}
                      aria-pressed={active}
                      aria-label={`${meta.name} step ${event.step + 1}${active ? ' on' : ' off'}${
                        note ? `, ${note}` : ''
                      }${event.glide ? ', glide' : ''}`}
                      title={`Step ${event.step + 1}${note ? ` · ${note}` : ''}${
                        active ? ` · vel ${event.velocity.toFixed(2)}` : ' · rest'
                      }${event.glide ? ' · glide' : ''} · alt-drag sets velocity${
                        trackId === 'bass808' ? ' · shift-click toggles glide' : ''
                      }`}
                      onPointerDown={(pointerEvent) => handleDown(trackId, event.step, pointerEvent)}
                      onPointerEnter={(pointerEvent) => handleEnter(trackId, event.step, pointerEvent)}
                      onContextMenu={(contextEvent) => contextEvent.preventDefault()}
                      onClick={(clickEvent) => {
                        if (clickEvent.detail !== 0) return;
                        if (trackId === 'bass808' && clickEvent.shiftKey) toggleGlide(event);
                        else paint(trackId, event.step, !event.active, event);
                      }}
                      className={`relative flex h-11 select-none flex-col justify-between overflow-hidden rounded-md border px-0.5 py-1 text-left font-mono transition-colors duration-75 ${
                        active
                          ? 'border-white/20'
                          : altGroup
                            ? 'border-white/[0.07] bg-white/[0.03] hover:border-white/20'
                            : 'border-white/[0.05] bg-deck-950/60 hover:border-white/20'
                      } ${beyondLoop ? 'opacity-40' : ''}`}
                      style={{
                        ...(active
                          ? {
                              borderColor: `${accent}88`,
                              background: `linear-gradient(180deg, ${accent}38, ${accent}10)`,
                            }
                          : undefined),
                        ...(live
                          ? {
                              borderColor: accent,
                              boxShadow: `inset 0 0 16px -2px ${accent}`,
                              background: `${accent}3c`,
                            }
                          : undefined),
                        ...(flashed
                          ? {
                              borderColor: 'var(--color-warn)',
                              boxShadow: '0 0 12px -2px var(--color-warn)',
                            }
                          : undefined),
                      }}
                    >
                      <span className="flex w-full items-center justify-between leading-none">
                        <span className={`text-[8px] tabular-nums ${active ? 'text-zinc-200' : 'text-zinc-500'}`}>
                          {String(event.step + 1).padStart(2, '0')}
                        </span>
                        {active && event.accent ? (
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
                        ) : null}
                      </span>

                      <span
                        className="truncate text-[10px] font-semibold leading-none"
                        style={{ color: active ? '#ffffff' : 'rgba(255,255,255,0.22)' }}
                      >
                        {glyph}
                      </span>

                      <span
                        className="h-[3px] w-full rounded-full"
                        style={{
                          background: active ? accent : 'rgba(255,255,255,0.08)',
                          opacity: active ? 0.4 + 0.6 * event.velocity : 1,
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <footer className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted">
                  <span className="tabular-nums">{hits} hits</span>
                  <button
                    type="button"
                    onClick={() => onCycleLength(trackId)}
                    aria-label={`${meta.name} pattern length, ${lengths[trackId]} steps`}
                    title="Pattern length — click to cycle 16 → 8 → 4 → 2 → 1 steps; the lane loops inside the bar"
                    className="rounded-md border border-white/12 bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-medium text-ink transition-colors hover:border-white/30"
                  >
                    {lengths[trackId]} st
                  </button>
                  {laneMix.muted ? (
                    <span className="text-red-300">muted</span>
                  ) : !inSection ? (
                    <span className="text-[color:var(--color-warn)]">section mute</span>
                  ) : laneMix.soloed ? (
                    <span className="text-amber-200">solo</span>
                  ) : null}
                  {locked ? (
                    <span className="text-[color:var(--color-warn)]">agent locked</span>
                  ) : null}
                  {flashSteps ? <span className="text-amber-200">agent edited</span> : null}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onClear(trackId)}
                    className="h-7 rounded-lg border border-white/12 bg-white/[0.02] px-2 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
                    title="Clear every step on this lane"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => onMutate(trackId)}
                    className="flex h-7 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.02] px-2 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
                    title="Generate a fresh variation for this track"
                  >
                    <Dices size={11} />
                    Mutate
                  </button>
                  {onEvolve ? (
                    <button
                      type="button"
                      onClick={() => onEvolve(trackId)}
                      className="flex h-7 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.02] px-2 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
                      title="Rule-scored genetic search optimizing groove, harmony and 6-band mix clearance"
                    >
                      <Sparkles size={11} />
                      Evolve
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => flashKeep(trackId)}
                    className="flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors"
                    style={{
                      borderColor: keptNow ? `${accent}88` : 'rgba(255,255,255,0.12)',
                      background: keptNow ? `${accent}1c` : 'rgba(255,255,255,0.02)',
                      color: keptNow ? accent : 'var(--color-muted)',
                    }}
                    title="Keep this pattern as a taste preference"
                  >
                    <Flame size={11} />
                    {keptNow ? 'Kept' : 'Keep'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEditor(trackId)}
                    className="flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors"
                    style={{
                      borderColor: `${accent}66`,
                      background: `${accent}14`,
                      color: accent,
                    }}
                    title={`Open the ${meta.name} editor`}
                  >
                    <SlidersHorizontal size={11} />
                    Edit
                  </button>
                </div>
              </footer>
            </article>
          );
        })}
      </div>
    </section>
  );
}
