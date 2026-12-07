/**
 * PulseDeck v3.2 — live input: Web MIDI and QWERTY step recording.
 *
 * Two deliberately small surfaces:
 *
 *   • `requestMidiAccess` binds every attached MIDI input (note on/off) and
 *     reports an honest status — unsupported, denied, or connected with the
 *     device names — instead of failing silently;
 *   • `attachQwertyInput` turns the keyboard into an octave of notes that
 *     `recordStepInput` writes into the active channel on the selected grid.
 *
 * Neither module imports React or touches the audio graph, so the same code
 * runs in the piano roll, in a test and in a headless process.
 */

import { gridTicksFor } from '../music/noteEditing';
import {
  MIN_NOTE_TICKS,
  createNoteEvent,
  noteEventEndTick,
  sortNoteEvents,
  type NoteEvent,
} from '../types/universal';

export type LiveInputSource = 'midi' | 'qwerty';

export interface LiveInputStatus {
  source: LiveInputSource;
  state: 'idle' | 'connected' | 'unsupported' | 'denied' | 'error';
  label: string;
  inputs: string[];
  error?: string;
}

export interface LiveNote {
  pitch: number;
  velocity: number;
  on: boolean;
  source: LiveInputSource;
}

export type LiveNoteHandler = (note: LiveNote) => void;

/** QWERTY → semitone offset from the base octave (the classic DAW lower row). */
export const QWERTY_SEMITONES: Record<string, number> = {
  z: 0,
  s: 1,
  x: 2,
  d: 3,
  c: 4,
  v: 5,
  g: 6,
  b: 7,
  h: 8,
  n: 9,
  j: 10,
  m: 11,
  ',': 12,
  l: 13,
  '.': 14,
  ';': 15,
  '/': 16,
};

export const QWERTY_BASE_MIDI = 60;
export const MAX_OCTAVE_SHIFT = 4;

/** MIDI pitch for a key press, or null when the key is not a note. */
export function qwertyPitchFor(key: string, octaveShift = 0): number | null {
  const offset = QWERTY_SEMITONES[key.toLowerCase()];
  if (offset === undefined) return null;
  const shift = Math.max(-MAX_OCTAVE_SHIFT, Math.min(MAX_OCTAVE_SHIFT, Math.round(octaveShift)));
  return Math.max(0, Math.min(127, QWERTY_BASE_MIDI + offset + shift * 12));
}

interface KeyEventLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  target?: EventTarget | null;
}

export interface QwertyOptions {
  /** Where to listen; defaults to the window when one exists. */
  target?: EventTarget | null;
  octaveShift?: number;
  /** Velocity for a key press, 0…1. */
  velocity?: number;
}

function isTypingTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  const tag = (element.tagName ?? '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || element.isContentEditable === true;
}

/**
 * Turn the keyboard into an octave (or two) of notes. Returns a detach
 * function; typing in a field never plays or records a note.
 */
export function attachQwertyInput(handler: LiveNoteHandler, options: QwertyOptions = {}): () => void {
  const target: EventTarget | null =
    options.target ?? (typeof window === 'undefined' ? null : window);
  if (!target || typeof (target as EventTarget & { addEventListener?: unknown }).addEventListener !== 'function') {
    return () => undefined;
  }

  const octaveShift = options.octaveShift ?? 0;
  const velocity = Math.max(0.05, Math.min(1, options.velocity ?? 0.8));

  const onKeyDown = (event: Event) => {
    const key = event as unknown as KeyEventLike;
    if (key.metaKey || key.ctrlKey || key.altKey || key.repeat) return;
    if (isTypingTarget(key.target)) return;
    const pitch = qwertyPitchFor(key.key, octaveShift);
    if (pitch === null) return;
    event.preventDefault();
    handler({ pitch, velocity, on: true, source: 'qwerty' });
    handler({ pitch, velocity: 0, on: false, source: 'qwerty' });
  };

  target.addEventListener('keydown', onKeyDown as EventListener);
  return () => target.removeEventListener('keydown', onKeyDown as EventListener);
}

/* ------------------------------------------------------------------ *\
 * Web MIDI
\* ------------------------------------------------------------------ */

interface MidiMessageLike {
  data: ArrayLike<number> | null;
}

interface MidiInputLike {
  id?: string;
  name?: string | null;
  state?: string;
  onmidimessage: ((event: MidiMessageLike) => void) | null;
}

interface MidiAccessLike {
  inputs: Map<string, MidiInputLike>;
  onstatechange: ((event: unknown) => void) | null;
}

type MidiRequester = () => Promise<MidiAccessLike>;

function midiRequester(): MidiRequester | null {
  if (typeof navigator === 'undefined') return null;
  const candidate = (navigator as unknown as { requestMIDIAccess?: unknown }).requestMIDIAccess;
  return typeof candidate === 'function' ? (candidate as MidiRequester) : null;
}

export function isMidiSupported(): boolean {
  return midiRequester() !== null;
}

/** Decode one MIDI packet into note events (channel pressure is ignored). */
export function decodeMidiMessage(data: ArrayLike<number>): LiveNote | null {
  if (!data || data.length < 3) return null;
  const status = (data[0] ?? 0) & 0xf0;
  const pitch = data[1] ?? 0;
  const velocity = data[2] ?? 0;
  if (status !== 0x90 && status !== 0x80) return null;
  const on = status === 0x90 && velocity > 0;
  return {
    pitch,
    velocity: on ? Math.max(0.05, velocity / 127) : 0,
    on,
    source: 'midi',
  };
}

export interface MidiConnection {
  status: LiveInputStatus;
  disconnect: () => void;
}

/**
 * Ask for MIDI access and bind every input. A browser without Web MIDI returns
 * `unsupported` rather than throwing; a denied prompt returns `denied`.
 */
export async function requestMidiAccess(handler: LiveNoteHandler): Promise<MidiConnection> {
  const request = midiRequester();
  if (!request) {
    return {
      status: {
        source: 'midi',
        state: 'unsupported',
        label: 'Web MIDI unavailable',
        inputs: [],
      },
      disconnect: () => undefined,
    };
  }

  let access: MidiAccessLike;
  try {
    access = await request();
  } catch (error) {
    const denied =
      typeof error === 'object' &&
      error !== null &&
      ((error as { name?: string }).name === 'SecurityError' ||
        (error as { name?: string }).name === 'NotAllowedError');
    return {
      status: {
        source: 'midi',
        state: denied ? 'denied' : 'error',
        label: denied ? 'MIDI permission denied' : 'MIDI could not start',
        inputs: [],
        error: error instanceof Error ? error.message : undefined,
      },
      disconnect: () => undefined,
    };
  }

  const bind = (input: MidiInputLike): void => {
    input.onmidimessage = (event: MidiMessageLike) => {
      const note = decodeMidiMessage(event.data ?? []);
      if (note) handler(note);
    };
  };

  const inputs = [...access.inputs.values()];
  for (const input of inputs) bind(input);

  const onStateChange = (): void => {
    for (const input of access.inputs.values()) bind(input);
  };
  access.onstatechange = onStateChange;

  return {
    status: {
      source: 'midi',
      state: 'connected',
      label:
        inputs.length > 0
          ? `${inputs.length} MIDI input${inputs.length === 1 ? '' : 's'}`
          : 'MIDI ready · no devices',
      inputs: inputs.map((input) => (input.name ?? input.id ?? 'MIDI input').slice(0, 40)),
    },
    disconnect: () => {
      access.onstatechange = null;
      for (const input of access.inputs.values()) input.onmidimessage = null;
    },
  };
}

/* ------------------------------------------------------------------ *\
 * Step recording
\* ------------------------------------------------------------------ */

export interface StepRecordOptions {
  pitch: number;
  /** Step cursor, in grid cells. */
  step: number;
  /** Grid id from `NOTE_GRIDS` (`1/8`, `1/16`, `1/32`, `1/8t`, …). */
  grid: string;
  velocity?: number;
  loopTicks: number;
  /** How many grid cells the note holds; defaults to one. */
  length?: number;
}

/**
 * Write one played note into the active channel at the step cursor. Reuses the
 * piano roll's chord merge, so a second note on the same cell becomes a real
 * chord instead of overwriting the first.
 */
export function recordStepInput(notes: NoteEvent[], options: StepRecordOptions): NoteEvent[] {
  const gridTicks = Math.max(1, gridTicksFor(options.grid));
  const loop = Math.max(MIN_NOTE_TICKS, Math.round(options.loopTicks));
  const at = Math.max(0, Math.round(options.step)) * gridTicks;
  const pitch = Math.max(0, Math.min(127, Math.round(options.pitch)));

  // A held cell records once: hitting the same key twice must not stack two
  // identical events on one tick.
  const exists = notes.some(
    (note) => note.tick === at && note.pitch.includes(pitch) && noteEventEndTick(note) > at,
  );
  if (exists) return notes;

  return sortNoteEvents([
    ...notes,
    createNoteEvent(
      {
        tick: at,
        pitch: [pitch],
        velocity: [options.velocity ?? 0.8],
        durationTicks: gridTicks * Math.max(1, options.length ?? 1),
      },
      { loopTicks: loop, idPrefix: 'live' },
    ),
  ]);
}

/** The step cursor a note should land on, wrapping inside the channel loop. */
export function nextRecordedStep(step: number, loopTicks: number, gridTicks: number): number {
  const cells = Math.max(1, Math.floor(loopTicks / Math.max(1, gridTicks)));
  return ((Math.round(step) % cells) + cells) % cells;
}
