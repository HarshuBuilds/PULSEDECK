import { useEffect, useRef, useState } from 'react';
import {
  Dices,
  Flame,
  Headphones,
  Lock,
  LockOpen,
  MoreHorizontal,
  Sparkles,
  Trash2,
  VolumeX,
} from 'lucide-react';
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
import { CHANNEL_HUE, LevelMeter, hueForTrack } from './LevelMeter';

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

/** A quiet 28px icon toggle: the console's whole vocabulary for a state switch. */
const toggleClass = (on: boolean, tone: 'danger' | 'live' | 'warn' | 'neutral'): string => {
  const base =
    'flex h-8 w-8 items-center justify-center rounded-control border transition-colors duration-150';
  if (!on) {
    return `${base} border-hairline text-ink-2 hover:border-hairline hover:bg-surface-raised hover:text-ink-1`;
  }
  if (tone === 'danger') return `${base} border-danger/60 bg-danger/10 text-danger`;
  if (tone === 'live') return `${base} border-live/60 bg-live/10 text-live`;
  if (tone === 'warn') return `${base} border-warn/60 bg-warn/10 text-warn`;
  return `${base} border-hairline bg-surface-raised text-ink-1`;
};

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
  playing,
  liveStep,
  activeSection,
  mix,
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
  const [menuFor, setMenuFor] = useState<TrackId | null>(null);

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

  useEffect(() => {
    if (menuFor === null) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      setMenuFor(null);
    };
    window.addEventListener('keydown', close);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', close);
      window.removeEventListener('pointerdown', close);
    };
  }, [menuFor]);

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
    <section aria-label="Instrument tracks" className="deck-skin pd-panel min-w-0 p-4">
      <header className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="pd-head text-ink-1">Instrument tracks</h2>
        <p className="pd-hint hidden sm:block">
          Click or drag pads · alt-drag sets velocity · keys 1–4 mute
        </p>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <span
            className={`pd-lamp ${isPlaying ? 'pd-lamp-live' : ''}`}
            aria-hidden
          />
          <span className="pd-hint">
            {isPlaying ? `Live · ${activeSection?.name ?? '—'}` : 'Press play to audition edits'}
          </span>
        </span>
      </header>

      <div className="grid gap-3 md:grid-cols-2">
        {TRACK_IDS.map((trackId) => {
          const meta = TRACK_META[trackId];
          const steps = tracks[trackId];
          const laneMix = mix[trackId];
          const hue = hueForTrack(trackId);
          const hueValue = CHANNEL_HUE[hue];
          const inSection = activeSection?.activeTracks.includes(trackId) ?? true;
          const liveStepForLane = activeStep % Math.max(1, lengths[trackId]);
          const hits = steps.filter((event) => event.active).length;
          const keptNow = kept === trackId;
          const isSelected = selected === trackId;
          const locked = locks[trackId];
          const flashSteps = flash && flash.trackId === trackId ? new Set(flash.steps) : null;
          const menuOpen = menuFor === trackId;

          return (
            <article
              key={trackId}
              data-agent-target={`track-${trackId}`}
              data-selected={isSelected || undefined}
              className={`relative rounded-card border bg-surface-panel p-3 transition-colors duration-150 ${
                keptNow
                  ? 'border-warn'
                  : isSelected
                    ? 'border-accent'
                    : 'border-hairline'
              }`}
            >
              <header className="flex items-center gap-2">
                <span
                  className="pd-lamp shrink-0"
                  style={{ background: hueValue }}
                  aria-hidden
                />
                <h3 className="pd-head min-w-0 flex-1 text-ink-1">{meta.name}</h3>
                <span className="pd-num shrink-0 text-ink-2">{hits} hits</span>
              </header>

              <p className="text-body mt-0.5 text-ink-2">{meta.voice}</p>

              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <button
                  type="button"
                  onClick={() => onCycleLength(trackId)}
                  aria-label={`${meta.name} pattern length, ${lengths[trackId]} steps`}
                  title="Pattern length — click to cycle 16 → 8 → 4 → 2 → 1 steps; the lane loops inside the bar"
                  className="pd-num -ml-1 min-h-8 rounded-tag px-1 text-ink-1 transition-colors duration-150 hover:bg-surface-raised"
                >
                  {lengths[trackId]} steps
                </button>
                {laneMix.muted ? (
                  <span className="pd-hint text-danger">muted</span>
                ) : !inSection ? (
                  <span className="pd-hint text-warn">section mute</span>
                ) : laneMix.soloed ? (
                  <span className="pd-hint text-live">solo</span>
                ) : null}
                {locked ? <span className="pd-hint text-warn">agent locked</span> : null}
                {flashSteps ? <span className="pd-hint text-warn">agent edited</span> : null}
              </div>

              <div className="mt-1.5">
                <LevelMeter
                  engine={engine}
                  trackId={trackId}
                  playing={isPlaying}
                  hue={hue}
                  showValue
                />
              </div>

              <div className="mt-2 grid grid-cols-8 gap-1">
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
                  const beatEdge = event.step % 4 === 0 && event.step % 8 !== 0;
                  const beyondLoop = event.step >= lengths[trackId];
                  const fillPercent = Math.round(62 + Math.min(1, event.velocity) * 30);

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
                      className={`relative flex h-8 select-none items-center justify-center rounded-control border text-sm font-semibold leading-none transition-colors duration-75 ${
                        active
                          ? 'border-transparent text-surface-page'
                          : 'border-hairline bg-surface-well text-ink-3 hover:border-hairline hover:text-ink-1'
                      } ${live ? 'outline outline-1 -outline-offset-1 outline-ink-1' : ''} ${
                        flashed ? 'outline outline-1 -outline-offset-1 outline-warn' : ''
                      } ${beyondLoop ? 'opacity-45' : ''}`}
                      style={
                        active
                          ? {
                              background: `color-mix(in oklab, ${hueValue} ${fillPercent}%, var(--surface-well))`,
                            }
                          : undefined
                      }
                    >
                      {beatEdge ? (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-y-1.5 -left-1 w-px bg-hairline"
                        />
                      ) : null}
                      <span className="pointer-events-none">{glyph}</span>
                    </button>
                  );
                })}
              </div>

              <footer className="mt-2.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onMixChange(trackId, { muted: !laneMix.muted })}
                  aria-pressed={laneMix.muted}
                  aria-label={`Mute ${meta.name}`}
                  title="Mute this track"
                  className={toggleClass(laneMix.muted, 'danger')}
                >
                  <VolumeX size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => onMixChange(trackId, { soloed: !laneMix.soloed })}
                  aria-pressed={laneMix.soloed}
                  aria-label={`Solo ${meta.name}`}
                  title="Solo this track"
                  className={toggleClass(laneMix.soloed, 'live')}
                >
                  <Headphones size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLock(trackId)}
                  aria-pressed={locked}
                  aria-label={locked ? `Unlock ${meta.name} for the agent` : `Lock ${meta.name} from the agent`}
                  title={locked ? 'Locked: agents cannot rewrite this instrument' : 'Lock from agent edits'}
                  className={toggleClass(locked, 'warn')}
                >
                  {locked ? <Lock size={15} /> : <LockOpen size={15} />}
                </button>

                <span className="ml-auto flex items-center gap-1">
                  <span className="relative">
                    <button
                      type="button"
                      onClick={() => setMenuFor(menuOpen ? null : trackId)}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      aria-label={`More actions for ${meta.name}`}
                      title="Generate, keep or clear this pattern"
                      className={toggleClass(menuOpen, 'neutral')}
                    >
                      <MoreHorizontal size={15} />
                    </button>
                    {menuOpen ? (
                      <div
                        role="menu"
                        aria-label={`${meta.name} pattern actions`}
                        className="pd-float absolute bottom-full right-0 z-20 mb-1 w-44 p-1"
                        onPointerDown={(event) => event.stopPropagation()}
                      >
                        <MenuItem
                          icon={<Dices size={15} />}
                          label="Mutate"
                          onSelect={() => {
                            setMenuFor(null);
                            onMutate(trackId);
                          }}
                        />
                        {onEvolve ? (
                          <MenuItem
                            icon={<Sparkles size={15} />}
                            label="Evolve"
                            onSelect={() => {
                              setMenuFor(null);
                              onEvolve(trackId);
                            }}
                          />
                        ) : null}
                        <MenuItem
                          icon={<Flame size={15} />}
                          label={keptNow ? 'Kept' : 'Keep as taste'}
                          onSelect={() => {
                            setMenuFor(null);
                            flashKeep(trackId);
                          }}
                        />
                        <MenuItem
                          icon={<Trash2 size={15} />}
                          label="Clear steps"
                          danger
                          onSelect={() => {
                            setMenuFor(null);
                            onClear(trackId);
                          }}
                        />
                      </div>
                    ) : null}
                  </span>

                  <button
                    type="button"
                    onClick={() => onOpenEditor(trackId)}
                    title={`Open the ${meta.name} instrument editor`}
                    className="pd-btn pd-btn-ghost h-8 px-2.5"
                  >
                    Edit
                  </button>
                </span>
              </footer>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function MenuItem({
  icon,
  label,
  onSelect,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onSelect: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={`flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-body transition-colors duration-150 hover:bg-surface-raised ${
        danger ? 'text-danger' : 'text-ink-1'
      }`}
    >
      <span className="text-ink-2" aria-hidden>
        {icon}
      </span>
      {label}
    </button>
  );
}
