/**
 * PulseDeck v3.10 — Standard MIDI File import.
 *
 * Reads Format 0/1 MIDI files into PulseDeck note events. The parser is pure
 * TypeScript (no DOM, no AudioContext), so the browser, the CLI and a test all
 * use the same decoding. Notes are paired from note-on/note-off pairs, scaled
 * from the file's PPQ to PulseDeck's 960-tick grid, and grouped by MIDI channel
 * (channel 10 / index 9 is drums).
 */

import {
  TICKS_PER_QUARTER,
  ticksPerBar,
  type NoteEvent,
  type TrackRole,
  type UniversalProject,
} from '../types/universal';
import { addTrackChannel } from '../state/universalProject';

export interface ImportedMidiNote {
  tick: number;
  pitch: number;
  velocity: number;
  durationTicks: number;
}

export interface ImportedMidiTrack {
  /** MIDI channel 0–15 (9 = drums). */
  channel: number;
  name: string;
  program: number;
  notes: ImportedMidiNote[];
}

export interface ParsedMidi {
  format: number;
  ppq: number;
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  tracks: ImportedMidiTrack[];
  /** Last tick found in the file, on PulseDeck's grid. */
  endTick: number;
}

const textDecoder = (): TextDecoder | null =>
  typeof TextDecoder === 'undefined' ? null : new TextDecoder('utf-8');

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let text = '';
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(bytes[start + index] ?? 0);
  }
  return text;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

/** Variable-length quantity, the MIDI delta-time encoding. */
export function readVlq(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let cursor = offset;
  for (let count = 0; count < 4; count += 1) {
    const byte = bytes[cursor] ?? 0;
    cursor += 1;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) break;
  }
  return { value, next: cursor };
}

interface PendingNote {
  tick: number;
  velocity: number;
}

interface WorkingTrack {
  channel: number;
  name: string;
  program: number;
  notes: ImportedMidiNote[];
}

/**
 * Parse a Standard MIDI File. Throws a readable error for a missing header or
 * a file with no tracks; malformed events inside a track are skipped.
 */
export function parseMidiFile(input: Uint8Array | ArrayBuffer): ParsedMidi {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 14 || readAscii(bytes, 0, 4) !== 'MThd') {
    throw new Error('That file is not a Standard MIDI File (no MThd header).');
  }

  const headerLength = readU32(bytes, 4);
  const format = readU16(bytes, 8);
  const trackCount = readU16(bytes, 10);
  const division = readU16(bytes, 12);
  if (division & 0x8000) {
    throw new Error('SMPTE-timed MIDI files are not supported; export a PPQ file.');
  }
  const ppq = Math.max(1, division);
  const scale = TICKS_PER_QUARTER / ppq;

  let bpm = 120;
  let timeSignature = { numerator: 4, denominator: 4 };

  const tracks: ImportedMidiTrack[] = [];
  let cursor = 8 + headerLength;
  let trackIndex = 0;
  let endTick = 0;

  while (cursor + 8 <= bytes.length && trackIndex < Math.max(trackCount, 1)) {
    if (readAscii(bytes, cursor, 4) !== 'MTrk') {
      // Skip unknown chunks rather than guessing their layout.
      const length = readU32(bytes, cursor + 4);
      cursor += 8 + length;
      continue;
    }
    const length = readU32(bytes, cursor + 4);
    const end = Math.min(bytes.length, cursor + 8 + length);
    let at = cursor + 8;
    let tick = 0;
    let runningStatus = 0;
    const pending = new Map<number, PendingNote>();

    const working: WorkingTrack = {
      channel: 0,
      name: `MIDI ${trackIndex + 1}`,
      program: 0,
      notes: [],
    };

    while (at < end) {
      const delta = readVlq(bytes, at);
      at = delta.next;
      tick += delta.value;

      let status = bytes[at] ?? 0;
      if (status < 0x80) {
        status = runningStatus;
      } else {
        at += 1;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        const type = bytes[at] ?? 0;
        at += 1;
        const meta = readVlq(bytes, at);
        at = meta.next;
        const dataStart = at;
        at += meta.value;

        if (type === 0x51 && meta.value >= 3) {
          const micros =
            ((bytes[dataStart] ?? 0) << 16) |
            ((bytes[dataStart + 1] ?? 0) << 8) |
            (bytes[dataStart + 2] ?? 0);
          if (micros > 0) bpm = Math.round((60_000_000 / micros) * 10) / 10;
        } else if (type === 0x58 && meta.value >= 2) {
          const numerator = bytes[dataStart] ?? 4;
          const denominator = 2 ** (bytes[dataStart + 1] ?? 2);
          if (numerator > 0) timeSignature = { numerator, denominator };
        } else if (type === 0x03 && meta.value > 0) {
          const decoder = textDecoder();
          const label = decoder
            ? decoder.decode(bytes.subarray(dataStart, dataStart + meta.value))
            : readAscii(bytes, dataStart, Math.min(24, meta.value));
          if (label.trim()) working.name = label.trim().slice(0, 40);
        }
        if (type === 0x2f) break;
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        const sysex = readVlq(bytes, at);
        at = sysex.next + sysex.value;
        continue;
      }

      const command = status & 0xf0;
      const channel = status & 0x0f;
      working.channel = channel;

      if (command === 0xc0) {
        working.program = bytes[at] ?? 0;
        at += 1;
        continue;
      }
      if (command === 0xd0) {
        at += 1;
        continue;
      }

      const data1 = bytes[at] ?? 0;
      const data2 = bytes[at + 1] ?? 0;
      at += 2;

      if (command === 0x90 && data2 > 0) {
        pending.set(data1, { tick, velocity: data2 / 127 });
      } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
        const started = pending.get(data1);
        if (!started) continue;
        pending.delete(data1);
        const noteTick = Math.round(started.tick * scale);
        const length = Math.max(1, Math.round((tick - started.tick) * scale));
        working.notes.push({
          tick: noteTick,
          pitch: data1,
          velocity: Math.max(0.05, Math.min(1, started.velocity)),
          durationTicks: length,
        });
        endTick = Math.max(endTick, noteTick + length);
      }
    }

    if (working.notes.length > 0) {
      working.notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
      tracks.push(working);
    }
    cursor = end;
    trackIndex += 1;
  }

  if (tracks.length === 0) {
    throw new Error('That MIDI file has no notes to import.');
  }
  return { format, ppq, bpm, timeSignature, tracks, endTick };
}

/** The role an imported MIDI channel should become. */
export function roleForMidiTrack(track: ImportedMidiTrack): TrackRole {
  if (track.channel === 9) return 'drums';
  const average =
    track.notes.reduce((sum, note) => sum + note.pitch, 0) / Math.max(1, track.notes.length);
  if (average < 45) return 'bass';
  const name = track.name.toLowerCase();
  if (/drum|kit|perc/.test(name)) return 'drums';
  if (/bass/.test(name)) return 'bass';
  if (/pad|string|choir|atmos/.test(name)) return 'pads';
  if (/lead|solo|melody|hook/.test(name)) return 'melody';
  return 'keys';
}

function notesForChannel(track: ImportedMidiTrack, loopTicks: number): NoteEvent[] {
  return track.notes.map((note, index) => ({
    id: `midi-${track.channel}-${index}`,
    tick: Math.max(0, Math.round(note.tick)),
    pitch: [Math.max(0, Math.min(127, Math.round(note.pitch)))],
    velocity: [note.velocity],
    durationTicks: Math.max(1, Math.round(note.durationTicks)),
    ...(note.tick >= loopTicks ? {} : {}),
  }));
}

export interface MidiImportResult {
  project: UniversalProject;
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  imported: { name: string; role: TrackRole; notes: number }[];
}

/**
 * Add every parsed MIDI track to the project as a dynamic channel. The caller
 * decides whether to apply the file's tempo and meter.
 */
export function importMidiIntoProject(
  project: UniversalProject,
  parsed: ParsedMidi,
): MidiImportResult {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const bars = Math.max(1, Math.ceil(parsed.endTick / barTicks));
  const loopTicks = barTicks * bars;

  let next = project;
  const imported: MidiImportResult['imported'] = [];

  parsed.tracks.forEach((track, index) => {
    const role = roleForMidiTrack(track);
    const notes = notesForChannel(track, loopTicks);
    if (notes.length === 0) return;
    next = addTrackChannel(next, {
      role,
      name: (track.name || `MIDI ${index + 1}`).slice(0, 24),
      notes,
      loopTicks,
      id: `midi-${track.channel}-${index + 1}`,
    });
    imported.push({ name: track.name, role, notes: notes.length });
  });

  if (imported.length === 0) throw new Error('That MIDI file has no notes to import.');
  return { project: next, bpm: parsed.bpm, timeSignature: parsed.timeSignature, imported };
}
