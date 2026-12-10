/**
 * PulseDeck — pure note editing operations (v1.4) + piano-roll ergonomics (v3.2).
 *
 * The melody strip and piano roll both write through these functions, so a
 * chord, a duration change and a quantise behave identically wherever they are
 * invoked (human control, agent or test). Notes stay inside the channel loop
 * and are always sorted by tick.
 *
 * v3.2 adds the editing surface a piano roll is expected to have: selectable
 * grids (including triplets), marquee selection, copy/paste, transposition,
 * velocity ramps and one-click chord-progression stamping.
 */

import {
  TICKS_PER_QUARTER,
  TICKS_PER_STEP,
  newNoteEventId,
  sortNoteEvents,
  type NoteEvent,
} from '../types/universal';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0.01, 1);

export function snapTick(tick: number, stepTicks = TICKS_PER_STEP): number {
  return Math.max(0, Math.round(tick / stepTicks) * stepTicks);
}

export function maxTick(notes: NoteEvent[]): number {
  return notes.reduce(
    (max, note) => Math.max(max, note.tick + Math.max(TICKS_PER_STEP, note.durationTicks)),
    0,
  );
}

function uniqueId(notes: NoteEvent[], tick: number, pitch: number): string {
  const base = `note-${tick}-${pitch}`;
  let id = base;
  let index = 2;
  while (notes.some((note) => note.id === id)) {
    id = `${base}-${index}`;
    index += 1;
  }
  return id;
}

function sortNotes(notes: NoteEvent[]): NoteEvent[] {
  return [...notes].sort((a, b) => a.tick - b.tick || (a.pitch[0] ?? 0) - (b.pitch[0] ?? 0));
}

function sanitize(notes: NoteEvent[]): NoteEvent[] {
  return sortNotes(
    notes
      .filter((note) => note.pitch.length > 0)
      .map((note) => {
        // Pitch and velocity are parallel arrays: dedupe and sort them as pairs
        // so a chord keeps each note's own loudness.
        const byPitch = new Map<number, number>();
        note.pitch.forEach((value, index) => {
          const pitch = Math.round(value);
          const velocity = clamp(note.velocity[index] ?? note.velocity[0] ?? 0.8, 0.01, 1);
          if (!byPitch.has(pitch)) byPitch.set(pitch, velocity);
        });
        const sorted = [...byPitch.entries()].sort((a, b) => a[0] - b[0]);
        return {
          ...note,
          tick: Math.max(0, Math.round(note.tick)),
          pitch: sorted.map(([pitch]) => pitch),
          velocity: sorted.map(([, velocity]) => velocity),
          durationTicks: Math.max(TICKS_PER_STEP, Math.round(note.durationTicks)),
        };
      }),
  );
}

/** Append a pitch together with its velocity, keeping both arrays aligned. */
function addPitchPair(note: NoteEvent, pitch: number, velocity?: number): NoteEvent {
  const rounded = Math.round(pitch);
  if (note.pitch.includes(rounded)) return note;
  return {
    ...note,
    pitch: [...note.pitch, rounded],
    velocity: [
      ...note.velocity,
      clamp(velocity ?? note.velocity[0] ?? 0.8, 0.01, 1),
    ],
  };
}

/** Remove one pitch and its matching velocity from the same index. */
function removePitchPair(note: NoteEvent, pitch: number): NoteEvent {
  const index = note.pitch.indexOf(pitch);
  if (index < 0) return note;
  return {
    ...note,
    pitch: note.pitch.filter((_, at) => at !== index),
    velocity: note.velocity.filter((_, at) => at !== index),
  };
}

/** Add or remove one pitch at a tick. Clicking an existing note removes it. */
export function toggleNoteAt(
  notes: NoteEvent[],
  tick: number,
  pitch: number,
  options: { durationTicks?: number; velocity?: number } = {},
): NoteEvent[] {
  const at = snapTick(tick);
  const existing = notes.find(
    (note) => note.tick === at && note.pitch.includes(Math.round(pitch)),
  );
  if (existing) {
    return sanitize(
      notes
        .map((note) =>
          note.id === existing.id ? removePitchPair(note, Math.round(pitch)) : note,
        )
        .filter((note) => note.pitch.length > 0),
    );
  }

  const carrier = notes.find((note) => note.tick === at);
  if (carrier) {
    return sanitize(
      notes.map((note) =>
        note.id === carrier.id
          ? addPitchPair(note, pitch, options.velocity)
          : note,
      ),
    );
  }

  return sanitize([
    ...notes,
    {
      id: uniqueId(notes, at, Math.round(pitch)),
      tick: at,
      pitch: [Math.round(pitch)],
      velocity: [clamp(options.velocity ?? 0.8, 0.01, 1)],
      durationTicks: Math.max(TICKS_PER_STEP, Math.round(options.durationTicks ?? TICKS_PER_STEP)),
    },
  ]);
}

/** Insert a chord as one polyphonic event at a tick. */
export function addChordAt(
  notes: NoteEvent[],
  tick: number,
  pitches: number[],
  options: { durationTicks?: number; velocity?: number; gridTicks?: number } = {},
): NoteEvent[] {
  const at = snapTick(tick, options.gridTicks);
  const clean = [...new Set(pitches.map((pitch) => Math.round(pitch)))].sort((a, b) => a - b);
  if (clean.length === 0) return notes;

  const carrier = notes.find((note) => note.tick === at);
  if (carrier) {
    return sanitize(
      notes.map((note) =>
        note.id === carrier.id
          ? clean.reduce(
              (next, value) => addPitchPair(next, value, options.velocity),
              note,
            )
          : note,
      ),
    );
  }

  return sanitize([
    ...notes,
    {
      id: uniqueId(notes, at, clean[0] ?? 60),
      tick: at,
      pitch: clean,
      velocity: clean.map(() => clamp(options.velocity ?? 0.7, 0.01, 1)),
      durationTicks: Math.max(TICKS_PER_STEP, Math.round(options.durationTicks ?? TICKS_PER_STEP * 2)),
    },
  ]);
}

export function removePitch(notes: NoteEvent[], eventId: string, pitch: number): NoteEvent[] {
  return sanitize(
    notes
      .map((note) => (note.id === eventId ? removePitchPair(note, pitch) : note))
      .filter((note) => note.pitch.length > 0),
  );
}

export function removeEvent(notes: NoteEvent[], eventId: string): NoteEvent[] {
  return notes.filter((note) => note.id !== eventId);
}

export function setEventDuration(
  notes: NoteEvent[],
  eventId: string,
  durationTicks: number,
  loopTicks?: number,
): NoteEvent[] {
  return sanitize(
    notes.map((note) =>
      note.id === eventId
        ? {
            ...note,
            durationTicks: Math.max(
              TICKS_PER_STEP,
              loopTicks
                ? Math.min(loopTicks, Math.round(durationTicks))
                : Math.round(durationTicks),
            ),
          }
        : note,
    ),
  );
}

export function setEventVelocity(
  notes: NoteEvent[],
  eventId: string,
  velocity: number,
): NoteEvent[] {
  return sanitize(
    notes.map((note) =>
      note.id === eventId ? { ...note, velocity: note.velocity.map(() => clamp(velocity, 0.01, 1)) } : note,
    ),
  );
}

/** Move an event to a new tick, preserving its pitches. */
export function moveEvent(notes: NoteEvent[], eventId: string, tick: number): NoteEvent[] {
  return sanitize(
    notes.map((note) => (note.id === eventId ? { ...note, tick: snapTick(tick) } : note)),
  );
}

/** Quantise every start (and optionally length) to the 16th grid. */
export function quantizeNotes(notes: NoteEvent[], stepTicks = TICKS_PER_STEP): NoteEvent[] {
  return sanitize(
    notes.map((note) => ({
      ...note,
      tick: snapTick(note.tick, stepTicks),
      durationTicks: Math.max(
        TICKS_PER_STEP,
        Math.round(note.durationTicks / stepTicks) * stepTicks,
      ),
    })),
  );
}

/** Does this pitch sound at this tick? */
export function hasPitchAt(notes: NoteEvent[], tick: number, pitch: number): boolean {
  return notes.some((note) => note.tick === tick && note.pitch.includes(pitch));
}

/** Click-to-edit helper for a quantised grid. */
export function gridTick(step: number, stepTicks = TICKS_PER_STEP): number {
  return Math.max(0, Math.round(step)) * stepTicks;
}

/* ================================================================== *\
 * v3.7 — surgical tick-range edits (agent `editTool` operations)
\* ================================================================== */

const inWindow = (tick: number, from: number, to: number): boolean => {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  return tick >= start && tick < end;
};

/** Transpose every note that starts inside a tick window. */
export function transposeNotesInRange(
  notes: NoteEvent[],
  fromTick: number,
  toTick: number,
  semitones: number,
): NoteEvent[] {
  const shift = Math.round(semitones);
  if (shift === 0) return notes;
  return sanitize(
    notes.map((note) => {
      if (!inWindow(note.tick, fromTick, toTick)) return note;
      const pairs = note.pitch.map((value, index) => ({
        pitch: clamp(Math.round(value) + shift, 0, 127),
        velocity: note.velocity[index] ?? note.velocity[0] ?? 0.8,
      }));
      const byPitch = new Map<number, number>();
      for (const pair of pairs) if (!byPitch.has(pair.pitch)) byPitch.set(pair.pitch, pair.velocity);
      const ordered = [...byPitch.entries()].sort((a, b) => a[0] - b[0]);
      return { ...note, pitch: ordered.map(([pitch]) => pitch), velocity: ordered.map(([, v]) => v) };
    }),
  );
}

/** Shift note starts inside a tick window, wrapping them into the channel loop. */
export function shiftNotesInRange(
  notes: NoteEvent[],
  fromTick: number,
  toTick: number,
  deltaTicks: number,
  loopTicks = TICKS_PER_QUARTER * 16,
): NoteEvent[] {
  const delta = Math.round(deltaTicks);
  const loop = Math.max(TICKS_PER_STEP, Math.round(loopTicks));
  if (delta === 0) return notes;
  return sanitize(
    notes.map((note) =>
      inWindow(note.tick, fromTick, toTick)
        ? { ...note, tick: (((note.tick + delta) % loop) + loop) % loop }
        : note,
    ),
  );
}

/** Move note starts by a bounded, seeded amount for a human feel. */
export function humanizeNotesInRange(
  notes: NoteEvent[],
  fromTick: number,
  toTick: number,
  amountTicks: number,
  seed = 1,
): NoteEvent[] {
  const amount = Math.max(0, Math.min(TICKS_PER_STEP, Math.round(amountTicks)));
  if (amount === 0) return notes;
  return sanitize(
    notes.map((note, index) => {
      if (!inWindow(note.tick, fromTick, toTick)) return note;
      // A tiny deterministic LCG: no Math.random, so the edit is repeatable.
      const noise = Math.abs(Math.sin((seed + index * 131 + note.tick) * 12.9898)) % 1;
      const offset = Math.round((noise * 2 - 1) * amount);
      return { ...note, tick: Math.max(0, note.tick + offset) };
    }),
  );
}

/** Set one velocity on notes inside a window (0.01–1). */
export function setVelocityInRange(
  notes: NoteEvent[],
  fromTick: number,
  toTick: number,
  velocity: number,
): NoteEvent[] {
  const value = clamp01(velocity);
  return notes.map((note) =>
    inWindow(note.tick, fromTick, toTick)
      ? { ...note, velocity: note.velocity.map(() => value) }
      : note,
  );
}

/**
 * Remove notes in a window. `keepRatio` keeps a deterministic share of the
 * off-beat events (1 = remove every off-beat note, 0 = keep everything).
 */
export function thinNotesInRange(
  notes: NoteEvent[],
  fromTick: number,
  toTick: number,
  barTicks: number,
  keepRatio = 0.5,
  seed = 1,
): NoteEvent[] {
  const keep = clamp(keepRatio, 0, 1);
  let seen = 0;
  return sanitize(
    notes.filter((note) => {
      if (!inWindow(note.tick, fromTick, toTick)) return true;
      if (note.tick % barTicks === 0) return true;
      seen += 1;
      const noise = Math.abs(Math.sin((seed + seen * 97) * 7.13)) % 1;
      return noise >= keep;
    }),
  );
}

/**
 * v3.7 — add / remove / shift notes through one bar-local API. `bar` and `step`
 * are 0-based; a step defaults to the 16th grid.
 */
export function editNotesAt(
  notes: NoteEvent[],
  args: {
    mode: 'add' | 'remove' | 'shift';
    barTicks: number;
    bar: number;
    step?: number;
    pitch?: number;
    deltaSteps?: number;
    gridTicks?: number;
  },
): NoteEvent[] {
  const grid = Math.max(1, Math.round(args.gridTicks ?? TICKS_PER_STEP));
  const tick = args.bar * args.barTicks + Math.max(0, Math.round(args.step ?? 0)) * grid;

  if (args.mode === 'add') {
    if (args.pitch === undefined) return notes;
    return toggleNoteAt(notes, tick, args.pitch, { durationTicks: grid });
  }
  if (args.mode === 'remove') {
    return notes.filter(
      (note) =>
        !(
          note.tick === tick &&
          (args.pitch === undefined || note.pitch.includes(Math.round(args.pitch)))
        ),
    );
  }
  const delta = Math.round((args.deltaSteps ?? 1) * grid);
  return shiftNotesInRange(notes, tick, tick + grid, delta, Math.max(tick + grid, args.barTicks * 16));
}

/* ================================================================== *\
 * v3.2 — piano-roll ergonomics
\* ================================================================== */

/** A selectable rhythmic grid; triplets are exact thirds of a beat. */
export interface NoteGridOption {
  id: string;
  label: string;
  ticks: number;
  triplet?: boolean;
}

export const NOTE_GRIDS: readonly NoteGridOption[] = [
  { id: '1/4', label: '1/4', ticks: TICKS_PER_QUARTER },
  { id: '1/8', label: '1/8', ticks: TICKS_PER_QUARTER / 2 },
  { id: '1/16', label: '1/16', ticks: TICKS_PER_STEP },
  { id: '1/32', label: '1/32', ticks: TICKS_PER_STEP / 2 },
  { id: '1/8t', label: '1/8T', ticks: Math.round(TICKS_PER_QUARTER / 3), triplet: true },
  { id: '1/16t', label: '1/16T', ticks: Math.round(TICKS_PER_STEP / 3), triplet: true },
];

export function gridTicksFor(id: string): number {
  return NOTE_GRIDS.find((grid) => grid.id === id)?.ticks ?? TICKS_PER_STEP;
}

/** Snap to an arbitrary grid, not just the 16th. */
export function snapTickTo(tick: number, ticks: number): number {
  const grid = Math.max(1, ticks);
  return Math.max(0, Math.round(tick / grid) * grid);
}

/** A rectangle dragged across the piano roll, in musical coordinates. */
export interface NoteRect {
  fromTick: number;
  toTick: number;
  lowPitch: number;
  highPitch: number;
}

/** Ids of the events the marquee touches (any pitch inside the box). */
export function selectInRect(notes: NoteEvent[], rect: NoteRect): string[] {
  const from = Math.min(rect.fromTick, rect.toTick);
  const to = Math.max(rect.fromTick, rect.toTick);
  const low = Math.min(rect.lowPitch, rect.highPitch);
  const high = Math.max(rect.lowPitch, rect.highPitch);

  return notes
    .filter(
      (note) =>
        note.tick >= from &&
        note.tick <= to &&
        note.pitch.some((pitch) => pitch >= low && pitch <= high),
    )
    .map((note) => note.id);
}

/** A detached selection: ticks are relative to the earliest copied note. */
export interface NoteClipboard {
  notes: NoteEvent[];
  anchorTick: number;
  spanTicks: number;
}

export function copySelection(notes: NoteEvent[], ids: readonly string[]): NoteClipboard {
  const picked = notes.filter((note) => ids.includes(note.id));
  if (picked.length === 0) return { notes: [], anchorTick: 0, spanTicks: 0 };
  const anchorTick = Math.min(...picked.map((note) => note.tick));
  const end = Math.max(...picked.map((note) => note.tick + note.durationTicks));
  return {
    notes: picked.map((note) => ({ ...note, tick: note.tick - anchorTick, pitch: [...note.pitch] })),
    anchorTick,
    spanTicks: end - anchorTick,
  };
}

/**
 * Paste a clipboard at a tick. New ids are minted per event, so a paste never
 * aliases the original, and every tick wraps into the channel loop.
 */
export function pasteSelection(
  notes: NoteEvent[],
  clipboard: NoteClipboard,
  atTick: number,
  loopTicks = TICKS_PER_QUARTER * 16,
  gridTicks = TICKS_PER_STEP,
): NoteEvent[] {
  if (clipboard.notes.length === 0) return notes;
  const base = snapTickTo(Math.max(0, atTick), gridTicks);
  const loop = Math.max(TICKS_PER_STEP, Math.round(loopTicks));

  const pasted = clipboard.notes.map((note) => ({
    ...note,
    id: newNoteEventId('paste'),
    tick: (((base + note.tick) % loop) + loop) % loop,
    pitch: [...note.pitch],
    velocity: [...note.velocity],
  }));

  return sortNoteEvents([...notes, ...pasted]);
}

/** Shift selected events by semitones (pitch stays inside 0…127). */
export function transposeSelection(
  notes: NoteEvent[],
  ids: readonly string[],
  semitones: number,
): NoteEvent[] {
  const shift = Math.round(semitones);
  if (shift === 0) return notes;

  return notes.map((note) => {
    if (!ids.includes(note.id)) return note;
    const pitch = note.pitch.map((value) => clamp(value + shift, 0, 127));
    const moved = [...new Set(pitch)].sort((a, b) => a - b);
    const velocity = moved.map((value) => {
      const index = pitch.indexOf(value);
      return note.velocity[index] ?? note.velocity[0] ?? 0.8;
    });
    return { ...note, pitch: moved, velocity };
  });
}

/**
 * Ramp velocities across the selection in time order: a drag from `from` to
 * `to` turns a flat line of notes into a crescendo or a fade.
 */
export function rampVelocity(
  notes: NoteEvent[],
  ids: readonly string[],
  from = 0.35,
  to = 1,
): NoteEvent[] {
  const ordered = notes
    .filter((note) => ids.includes(note.id))
    .sort((a, b) => a.tick - b.tick || (a.pitch[0] ?? 0) - (b.pitch[0] ?? 0));
  if (ordered.length === 0) return notes;

  const start = clamp01(from);
  const end = clamp01(to);
  const step = ordered.length > 1 ? (end - start) / (ordered.length - 1) : 0;
  const velocityFor = new Map<string, number>();
  ordered.forEach((note, index) => {
    velocityFor.set(note.id, clamp01(start + step * index));
  });

  return notes.map((note) => {
    const velocity = velocityFor.get(note.id);
    return velocity === undefined ? note : { ...note, velocity: note.velocity.map(() => velocity) };
  });
}

export interface StampOptions {
  startTick: number;
  /** One pitch array per chord, in performance order. */
  chords: number[][];
  chordTicks?: number;
  velocity?: number;
  loopTicks?: number;
}

/**
 * Stamp a whole progression: each chord becomes one polyphonic event, snapped
 * to the 16th, with a contiguous gate length.
 */
export function stampChordProgression(notes: NoteEvent[], options: StampOptions): NoteEvent[] {
  const loop = Math.max(TICKS_PER_STEP, Math.round(options.loopTicks ?? TICKS_PER_QUARTER * 16));
  const chordTicks = Math.max(TICKS_PER_STEP, Math.round(options.chordTicks ?? TICKS_PER_QUARTER));
  const velocity = clamp01(options.velocity ?? 0.72);
  const start = snapTickTo(options.startTick, TICKS_PER_STEP);

  const stamped = options.chords
    .filter((chord) => chord.length > 0)
    .map((chord, index) => {
      const pitches = [...new Set(chord.map((pitch) => clamp(Math.round(pitch), 0, 127)))].sort(
        (a, b) => a - b,
      );
      const tick = start + index * chordTicks;
      return {
        id: newNoteEventId('stamp'),
        tick: ((tick % loop) + loop) % loop,
        pitch: pitches,
        velocity: pitches.map(() => velocity),
        durationTicks: Math.max(TICKS_PER_STEP, Math.min(chordTicks, loop)),
      } satisfies NoteEvent;
    });

  return sortNoteEvents([...notes, ...stamped]);
}

/** Undo one pasted/stamped batch by id — used by the piano roll's Delete. */
export function removeSelection(notes: NoteEvent[], ids: readonly string[]): NoteEvent[] {
  return notes.filter((note) => !ids.includes(note.id));
}
