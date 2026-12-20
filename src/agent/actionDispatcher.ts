/**
 * PulseDeck — Agent action dispatcher (v0.4).
 *
 * Two jobs, both browser-only:
 *
 *  1. Translate an AgentAction into the tiny musical primitives the deck
 *     understands (a 16-step lane, an arrangement, a macro target). The local
 *     bridge reuses these exact builders, so an action applied over HTTP and an
 *     action applied by the in-browser demo agent can never diverge.
 *
 *  2. Pace actions so a burst of six agent commands is *watchable*: roughly one
 *     every 900 ms, each one feeding the Ghost Cursor and the narration pills.
 */

import { generateEuclidean } from '../music/groove';
import { SCALES } from '../music/scales';
import {
  TRACK_IDS,
  type AgentAction,
  type NarrationTone,
  type SongSection,
  type StepEvent,
  type TrackId,
} from '../types/studio';

/** Every lane is exactly one bar of 16 sixteenth-notes. */
export const STEP_COUNT = 16;

/** Default breathing room between two queued agent actions. */
export const ACTION_PACE_MS = 900;

/** Element ids the Ghost Cursor can glide to (`data-agent-target`). */
export type AgentTarget =
  | `knob-${'drive' | 'sidechain' | 'swing' | 'filter'}`
  | `track-${TrackId}`
  | `section-${number}`
  | `channel-${string}`
  | 'fx-rack'
  | 'space'
  | 'transport'
  | 'stage';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

const TRACK_ID_SET: readonly string[] = TRACK_IDS;

/** Scale degrees the engine can voice without ever leaving the key. */
export function clampDegree(degree: number): number {
  return clamp(Math.round(degree), -14, 14);
}

/** A completely silent bar. */
export function emptySteps(): StepEvent[] {
  return Array.from({ length: STEP_COUNT }, (_, step) => ({ step, active: false, velocity: 0 }));
}

/**
 * Coerce any agent-supplied pattern into a valid 16-step lane. Out-of-range
 * steps are dropped, velocities clamped, degrees snapped into the key range,
 * so a bad payload can never corrupt the deck.
 */
export function normalizeSteps(input: StepEvent[] | undefined): StepEvent[] {
  const steps = emptySteps();
  if (!input) return steps;

  for (const raw of input) {
    const index = Math.round(Number(raw.step));
    if (!Number.isFinite(index) || index < 0 || index >= STEP_COUNT) continue;

    const event: StepEvent = {
      step: index,
      active: Boolean(raw.active),
      velocity: Number.isFinite(raw.velocity) ? clamp01(raw.velocity) : 0.8,
    };
    if (Number.isFinite(raw.degree)) event.degree = clampDegree(raw.degree as number);
    if (raw.glide) event.glide = true;
    if (raw.accent) event.accent = true;
    // Gate length is real 808 state (it extends the body); never normalise it away.
    const length = Math.round(Number(raw.length ?? 1));
    if (Number.isFinite(length) && length > 1) {
      event.length = Math.min(STEP_COUNT, Math.max(1, length));
    }
    steps[index] = event;
  }

  return steps;
}

/** Force an arrangement into legal blocks (1–8 sections, 1–64 bars each). */
export function sanitizeSections(input: SongSection[]): SongSection[] {
  return input.slice(0, 8).map((section, index) => {
    const fallbackId = `section-${index + 1}`;
    const id = typeof section.id === 'string' && section.id.trim() !== '' ? section.id.trim() : fallbackId;
    const name =
      typeof section.name === 'string' && section.name.trim() !== ''
        ? section.name.trim().toUpperCase()
        : `SECTION ${index + 1}`;
    const activeTracks = Array.isArray(section.activeTracks)
      ? (section.activeTracks.filter((trackId) => TRACK_ID_SET.includes(trackId)) as TrackId[])
      : [...TRACK_IDS];

    return {
      id: id.slice(0, 32),
      name: name.slice(0, 24),
      bars: clamp(Math.round(Number(section.bars) || 4), 1, 64),
      activeTracks,
      filterTargetHz: clamp(Number(section.filterTargetHz) || 12000, 60, 18000),
      driveTarget: clamp01(Number(section.driveTarget) || 0),
    };
  });
}

/** Kicks on an even Euclidean grid; accents stay on the downbeats. */
export function drumPatternFromEuclidean(pulses: number, humanize = 0.15): StepEvent[] {
  const grid = generateEuclidean(clamp(Math.round(pulses), 1, STEP_COUNT), STEP_COUNT, 0);
  const jitter = clamp01(humanize) * 0.12;
  const steps = emptySteps();

  grid.forEach((on, step) => {
    if (!on) return;
    const accent = step % 4 === 0;
    const base = accent ? 0.96 : step % 2 === 0 ? 0.62 : 0.42;
    const velocity = clamp01(base + (Math.random() * 2 - 1) * jitter);
    steps[step] = { step, active: true, velocity, accent };
  });

  // A track with no downbeat never reads as a beat, so guarantee one.
  if (!steps[0]?.active) {
    steps[0] = { step: 0, active: true, velocity: 0.96, accent: true };
  }

  return steps;
}

/** Deterministic syncopation tables — musical first, surprising second. */
const BASS_POSITIONS = [0, 3, 6, 8, 11, 14, 2, 5, 9, 12, 4, 7, 10, 13, 15, 1];
const HOOK_POSITIONS = [2, 4, 7, 10, 12, 14, 0, 5, 8, 11, 3, 6, 9, 13, 15, 1];

/** Build a gliding 808 line from scale degrees. */
export function basslineFromDegrees(degrees: number[], glideEvery = 0): StepEvent[] {
  const steps = emptySteps();
  const notes = degrees.length > 0 ? degrees : [0, -1, 0, 3, 0, -1];
  const stride = Math.max(0, Math.round(glideEvery));

  notes.slice(0, STEP_COUNT).forEach((degree, index) => {
    const step = BASS_POSITIONS[index] ?? index;
    const event: StepEvent = {
      step,
      active: true,
      degree: clampDegree(degree),
      velocity: index === 0 ? 0.94 : 0.72 + (index % 3) * 0.08,
    };
    if (stride > 0 && index > 0 && index % stride === 0) event.glide = true;
    if (step % 8 === 0) event.accent = true;
    steps[step] = event;
  });

  return steps;
}

/** Build a lead hook in the upper octave of the scale. */
export function hookFromDegrees(degrees: number[]): StepEvent[] {
  const steps = emptySteps();
  const notes = degrees.length > 0 ? degrees : [7, 10, 8, 12];

  notes.slice(0, STEP_COUNT).forEach((degree, index) => {
    const step = HOOK_POSITIONS[index] ?? index;
    const event: StepEvent = {
      step,
      active: true,
      degree: clampDegree(degree),
      velocity: 0.56 + (index % 2) * 0.18,
    };
    if (step % 8 === 0) event.accent = true;
    steps[step] = event;
  });

  return steps;
}

/** Build sustained pad chord roots (`accent` asks the voice for a 7th). */
export function padFromDegrees(degrees: number[], voices: 3 | 4 = 3): StepEvent[] {
  const steps = emptySteps();
  const roots = degrees.length > 0 ? degrees : [0, 2, 4];
  const positions = [0, 6, 8, 14];

  positions.forEach((step, index) => {
    const event: StepEvent = {
      step,
      active: true,
      degree: clampDegree(roots[index % roots.length] ?? 0),
      velocity: 0.56 + (index % 2) * 0.1,
    };
    if (voices === 4) event.accent = true;
    steps[step] = event;
  });

  return steps;
}

const scaleLabel = (scale: keyof typeof SCALES): string => SCALES[scale].label;

/** Where the Ghost Cursor should glide for this action. */
export function targetForAction(
  action: AgentAction,
  sections: SongSection[] = [],
): AgentTarget | null {
  switch (action.type) {
    case 'set_stage':
      return 'transport';
    case 'sculpt_drums':
      return 'track-drums';
    case 'lay_bassline':
      return 'track-bass808';
    case 'add_hook':
      return 'track-hook';
    case 'add_pad':
      return 'track-pad';
    case 'set_macros': {
      if (action.drive !== undefined) return 'knob-drive';
      if (action.filterHz !== undefined) return 'knob-filter';
      if (action.sidechain !== undefined) return 'knob-sidechain';
      if (action.swing !== undefined) return 'knob-swing';
      return 'knob-drive';
    }
    case 'add_track':
    case 'remove_track':
    case 'add_instrument':
    case 'swap_instrument':
    case 'load_ensemble':
    case 'set_meter':
    case 'set_acoustics':
      // Dynamic tracks have no fixed pad in the shipped four-lane deck, so the
      // Ghost Cursor narrates from the stage instead of pointing at a lane.
      return 'stage';
    case 'write_notation':
      return `channel-${action.trackId}`;
    case 'set_channel_strip':
      return `channel-${action.trackId}`;
    case 'set_fx':
      return 'fx-rack';
    case 'set_spatial':
      return 'space';
    case 'direct_show':
      return 'stage';
    case 'develop_section':
    case 'add_response':
      return `section-${action.sectionIndex}`;
    case 'arrange_timeline':
      return 'section-0';
    case 'load_project':
      return 'stage';
    case 'transport': {
      if (action.command !== 'jump') return 'transport';
      const index = sections.findIndex((section) => section.id === action.sectionId);
      return `section-${index >= 0 ? index : 0}`;
    }
    case 'narrate':
      return 'stage';
  }
}

/** Plain-English narration + the short label shown on the cursor. */
export function describeAction(action: AgentAction): {
  message: string;
  tone: NarrationTone;
  label: string;
} {
  switch (action.type) {
    case 'set_stage': {
      const bpm = action.bpm ? `${action.bpm} BPM` : 'the tempo';
      const scale = action.scale ? scaleLabel(action.scale) : 'the current key';
      return {
        message: action.note ?? `🤖 Locking ${scale} at ${bpm}`,
        tone: 'action',
        label: 'STAGE',
      };
    }
    case 'sculpt_drums':
      return {
        message: action.note ?? '🥁 Sculpting a fresh kick and perc pattern',
        tone: 'action',
        label: 'DRUMS',
      };
    case 'lay_bassline':
      return {
        message: action.note ?? '🔊 Sculpting a gliding 808 bassline',
        tone: 'action',
        label: '808',
      };
    case 'add_hook':
      return {
        message: action.note ?? '🎹 Writing the metallic lead hook',
        tone: 'action',
        label: 'HOOK',
      };
    case 'add_pad':
      return {
        message: action.note ?? '🌫️ Spreading wide atmos pad chords',
        tone: 'action',
        label: 'PAD',
      };
    case 'set_macros':
      return {
        message: action.note ?? '🎛️ Riding the macro rack into place',
        tone: 'action',
        label: 'MACROS',
      };
    case 'add_track':
      return {
        message:
          action.note ??
          `🎼 Added a ${action.role} track to the universal song`,
        tone: 'success',
        label: 'TRACK',
      };
    case 'remove_track':
      return {
        message: action.note ?? `🗑 Removed track ${action.trackId}`,
        tone: 'warn',
        label: 'TRACK',
      };
    case 'add_instrument':
      return {
        message: action.note ?? `🎹 Adding ${action.instrumentId} to the rack`,
        tone: 'success',
        label: 'RACK',
      };
    case 'swap_instrument':
      return {
        message: action.note ?? `🔁 Swapping ${action.trackId} to ${action.instrumentId}`,
        tone: 'action',
        label: 'SWAP',
      };
    case 'load_ensemble':
      return {
        message: action.note ?? `🎼 Loading the ${action.ensembleId.replace(/_/g, ' ')} ensemble`,
        tone: 'action',
        label: 'ENSEMBLE',
      };
    case 'set_meter':
      return {
        message: action.note ?? `🎚 Setting the meter to ${action.timeSignature}`,
        tone: 'action',
        label: 'METER',
      };
    case 'set_acoustics':
      return {
        message: action.note ?? `🏛 Setting the acoustic space to ${action.space}`,
        tone: 'action',
        label: 'SPACE',
      };
    case 'write_notation':
      return {
        message: action.note ?? `✍️ Writing ${action.kind ?? 'notes'} onto ${action.trackId}`,
        tone: 'action',
        label: 'SCORE',
      };
    case 'set_channel_strip':
      return {
        message: action.note ?? `🎚 Updating ${action.trackId}'s mix strip`,
        tone: 'action',
        label: 'STRIP',
      };
    case 'set_fx':
      return {
        message:
          action.note ??
          (action.op === 'preset' && action.preset
            ? `✨ Loading the ${action.preset} FX preset`
            : action.op === 'clear'
              ? '✨ Clearing the master FX rack'
              : action.op === 'bypass'
                ? `✨ ${action.bypass ? 'Bypassing' : 'Enabling'} FX unit ${(action.index ?? 0) + 1}`
                : '✨ Rebuilding the master FX rack'),
        tone: 'action',
        label: 'FX',
      };
    case 'direct_show':
      return {
        message: action.note ?? `🎬 Cueing the ${action.preset} stage show`,
        tone: 'action',
        label: 'SHOW',
      };
    case 'set_spatial':
      return {
        message:
          action.note ??
          (action.clear
            ? '🌌 Turning the spatial stage off'
            : action.preset
              ? `🌌 Loading the ${action.preset} spatial preset`
              : `🌌 Setting spatial stage to ${action.mode ?? 'spatial'}`),
        tone: 'action',
        label: 'SPACE',
      };
    case 'develop_section':
      return {
        message: action.note ?? `🧬 Developing section ${action.sectionIndex + 1} (${action.variation})`,
        tone: 'action',
        label: 'DEVELOP',
      };
    case 'add_response':
      return {
        message: action.note ?? `💬 Answering section ${Math.max(0, action.sectionIndex)} with a response`,
        tone: 'action',
        label: 'RESPONSE',
      };
    case 'arrange_timeline': {
      const bars = action.sections.reduce((total, section) => total + section.bars, 0);
      return {
        message: action.note ?? `🎬 Arranging a ${bars}-bar drop timeline`,
        tone: 'action',
        label: 'ARRANGE',
      };
    }
    case 'load_project':
      return {
        message: action.note ?? `📥 Loading ${action.project.title} into the studio`,
        tone: 'success',
        label: 'LOAD',
      };
    case 'transport':
      return {
        message:
          action.note ??
          (action.command === 'play'
            ? '▶️ Rolling the transport'
            : action.command === 'jump'
              ? `🎬 Jumping to ${action.sectionId ?? 'the drop'}`
              : '⏹️ Stopping the transport'),
        tone: action.command === 'play' ? 'success' : 'info',
        label: 'TRANSPORT',
      };
    case 'narrate':
      return { message: action.message, tone: action.tone ?? 'info', label: 'AGENT' };
  }
}

export interface DispatchHooks {
  /** Apply one action. `remaining` is how many actions are still waiting. */
  apply: (action: AgentAction, remaining: number) => void;
  onStart?: () => void;
  onIdle?: () => void;
}

/**
 * The visible queue. Actions arrive in bursts (one POST may carry several) and
 * leave one at a time, spaced `paceMs` apart, so the user can actually watch the
 * Ghost Producer move between the pads, knobs and section blocks.
 */
export class ActionDispatcher {
  private readonly hooks: DispatchHooks;
  private queue: AgentAction[] = [];
  private timer: number | null = null;
  private paceMs: number;

  constructor(hooks: DispatchHooks, paceMs = ACTION_PACE_MS) {
    this.hooks = hooks;
    this.paceMs = paceMs;
  }

  /** True while an action is being applied or still waiting its turn. */
  get busy(): boolean {
    return this.timer !== null || this.queue.length > 0;
  }

  /** Actions still queued behind the one being applied. */
  get remaining(): number {
    return this.queue.length;
  }

  enqueue(actions: AgentAction[], paceMs = this.paceMs): void {
    if (actions.length === 0) return;

    this.paceMs = paceMs;
    const wasIdle = !this.busy;
    this.queue.push(...actions);
    if (wasIdle) this.hooks.onStart?.();
    if (this.timer === null) this.schedule(0);
  }

  /** Drop everything still waiting (section changes, preset loads). */
  clear(): void {
    const hadWork = this.busy;
    this.queue = [];
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    if (hadWork) this.hooks.onIdle?.();
  }

  private schedule(delay: number): void {
    if (this.timer !== null) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.step();
    }, delay);
  }

  private step(): void {
    const action = this.queue.shift();
    if (!action) {
      this.hooks.onIdle?.();
      return;
    }

    this.hooks.apply(action, this.queue.length);

    if (this.queue.length > 0) {
      this.schedule(this.paceMs);
    } else {
      this.hooks.onIdle?.();
    }
  }
}
