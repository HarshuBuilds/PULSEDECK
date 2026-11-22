/**
 * PulseDeck v1.4 — pure note editing operations.
 *
 * The melody strip and piano roll both write through these functions, so a
 * chord, a duration change and a quantise behave identically wherever they are
 * invoked (human control, agent or test). Notes stay inside the channel loop
 * and are always sorted by tick.
 */

import { TICKS_PER_STEP, type NoteEvent } from '../types/universal';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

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
      .map((note) => ({
        ...note,
        tick: Math.max(0, Math.round(note.tick)),
        pitch: [...new Set(note.pitch.map((pitch) => Math.round(pitch)))].sort((a, b) => a - b),
        velocity: note.velocity.map((value) => clamp(value, 0.01, 1)),
        durationTicks: Math.max(TICKS_PER_STEP, Math.round(note.durationTicks)),
      })),
  );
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
          note.id === existing.id
            ? { ...note, pitch: note.pitch.filter((value) => value !== Math.round(pitch)) }
            : note,
        )
        .filter((note) => note.pitch.length > 0),
    );
  }

  const carrier = notes.find((note) => note.tick === at);
  if (carrier) {
    return sanitize(
      notes.map((note) =>
        note.id === carrier.id
          ? { ...note, pitch: [...note.pitch, Math.round(pitch)] }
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
  options: { durationTicks?: number; velocity?: number } = {},
): NoteEvent[] {
  const at = snapTick(tick);
  const clean = [...new Set(pitches.map((pitch) => Math.round(pitch)))].sort((a, b) => a - b);
  if (clean.length === 0) return notes;

  const carrier = notes.find((note) => note.tick === at);
  if (carrier) {
    return sanitize(
      notes.map((note) =>
        note.id === carrier.id
          ? { ...note, pitch: [...new Set([...note.pitch, ...clean])].sort((a, b) => a - b) }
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
      .map((note) =>
        note.id === eventId
          ? { ...note, pitch: note.pitch.filter((value) => value !== pitch) }
          : note,
      )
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
