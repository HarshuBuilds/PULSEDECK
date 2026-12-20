/**
 * PulseDeck — validated `write_notation` action applier (Phase 2).
 *
 * Shared by the headless `SessionState` and the browser studio so both write
 * the exact same notes for the same action. Targets one dynamic channel over a
 * bar range, using either the note line, drum alphabet or chord symbols.
 */

import {
  firstNotationError,
  parseChordSymbol,
  parseDrumPattern,
  parseNoteLine,
  chordSymbolNotes,
  type NotationEvent,
} from '../music/scoreNotation';
import {
  TICKS_PER_STEP,
  arrangementTicks,
  createNoteEvent,
  ticksPerBar,
  type NoteEvent,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';

export type WriteNotationKind = 'notes' | 'drums' | 'chords';

export interface WriteNotationInput {
  trackId: string;
  score: string;
  kind?: WriteNotationKind;
  /** Zero-based bar to start writing at. Default 0. */
  startBar?: number;
  /** How many bars to fill (tiles the parsed line). Defaults to the line's length. */
  bars?: number;
  /** Replace existing notes inside the range. Default true. */
  replace?: boolean;
}

export interface WriteNotationResult {
  project: UniversalProject;
  track: TrackChannel;
  kind: WriteNotationKind;
  notesAdded: number;
  startBar: number;
  bars: number;
  startTick: number;
  endTick: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

function isDrumChannel(channel: TrackChannel): boolean {
  return (
    channel.role === 'drums' ||
    channel.role === 'percussion' ||
    channel.category === 'drums' ||
    /kit|drum|perc/i.test(channel.instrumentId)
  );
}

interface ParsedChordLine {
  events: NotationEvent[];
  bars: number;
  ticksPerBar: number;
}

function parseChordLine(score: string, meter: UniversalProject['musical']['timeSignature']): ParsedChordLine {
  const barTicks = ticksPerBar(meter);
  const tokens = score
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token !== '' && token !== '|');
  if (tokens.length === 0) throw new Error('Chord line is empty.');
  if (tokens.length > 64) throw new Error('Chord line is limited to 64 chord symbols.');
  const events: NotationEvent[] = [];
  tokens.forEach((token, barIndex) => {
    const chord = parseChordSymbol(token);
    if (!chord) {
      throw new Error(`Bar ${barIndex + 1}, chord ${barIndex + 1} "${token}": unknown chord symbol.`);
    }
    const pitches = chordSymbolNotes(chord, { octave: 4 });
    events.push({
      tick: barIndex * barTicks,
      pitch: pitches,
      velocity: pitches.map(() => 0.72),
      durationTicks: barTicks,
    });
  });
  return { events, bars: tokens.length, ticksPerBar: barTicks };
}

/** Apply one `write_notation` intent to a project, returning a new document. */
export function applyWriteNotation(
  project: UniversalProject,
  input: WriteNotationInput,
): WriteNotationResult {
  const channel = project.tracks.find((entry) => entry.id === input.trackId);
  if (!channel) throw new Error(`No track with id "${input.trackId}".`);
  if (channel.legacyTrackId) {
    throw new Error('write_notation targets dynamic channels (use a channel id from now.channels).');
  }

  const meter = project.musical.timeSignature;
  const barTicks = ticksPerBar(meter);
  const kind: WriteNotationKind = input.kind ?? (isDrumChannel(channel) ? 'drums' : 'notes');

  let sourceEvents: NotationEvent[];
  let scoreBars: number;
  if (kind === 'chords') {
    const parsed = parseChordLine(input.score, meter);
    sourceEvents = parsed.events;
    scoreBars = parsed.bars;
  } else if (kind === 'drums') {
    const parsed = parseDrumPattern(input.score, { meter });
    const firstError = firstNotationError(parsed);
    if (firstError) throw new Error(firstError);
    if (parsed.events.length === 0) throw new Error('Drum pattern produced no hits.');
    sourceEvents = parsed.events;
    scoreBars = Math.max(1, parsed.bars);
  } else {
    const parsed = parseNoteLine(input.score, { meter });
    const firstError = firstNotationError(parsed);
    if (firstError) throw new Error(firstError);
    if (parsed.events.length === 0) throw new Error('Score line produced no notes.');
    sourceEvents = parsed.events;
    scoreBars = Math.max(1, parsed.bars);
  }

  const startBar = clamp(input.startBar ?? 0, 0, 255);
  const spanBars = clamp(input.bars ?? scoreBars, 1, 256 - startBar);
  const startTick = startBar * barTicks;
  const endTick = (startBar + spanBars) * barTicks;
  const songTicks = Math.max(0, arrangementTicks(project));
  const loopTicks = Math.max(channel.loopTicks, songTicks, endTick, barTicks);

  const added: NoteEvent[] = [];
  for (let barOffset = 0; barOffset < spanBars; barOffset += 1) {
    const sourceBar = barOffset % scoreBars;
    const sourceStart = sourceBar * barTicks;
    const sourceEnd = sourceStart + barTicks;
    const targetStart = startTick + barOffset * barTicks;
    for (const event of sourceEvents) {
      if (event.tick < sourceStart || event.tick >= sourceEnd) continue;
      added.push(
        createNoteEvent(
          {
            tick: targetStart + (event.tick - sourceStart),
            pitch: event.pitch,
            velocity: event.velocity,
            durationTicks: Math.max(TICKS_PER_STEP, event.durationTicks),
            glide: event.glide,
            expression: event.expression,
          },
          { loopTicks, idPrefix: `notate-${channel.id.slice(0, 12)}` },
        ),
      );
    }
  }

  const replace = input.replace !== false;
  const kept = replace
    ? channel.notes.filter((note) => note.tick < startTick || note.tick >= endTick)
    : channel.notes;
  const notes = [...kept, ...added].sort(
    (a, b) => a.tick - b.tick || Math.min(...a.pitch) - Math.min(...b.pitch),
  );
  const nextChannel: TrackChannel = { ...channel, notes, loopTicks };
  const nextProject: UniversalProject = {
    ...project,
    tracks: project.tracks.map((entry) => (entry.id === channel.id ? nextChannel : entry)),
  };

  return {
    project: nextProject,
    track: nextChannel,
    kind,
    notesAdded: added.length,
    startBar,
    bars: spanBars,
    startTick,
    endTick,
  };
}
