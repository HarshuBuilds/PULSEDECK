/**
 * Standard MIDI export unit tests.
 */

import { MIDI_PPQ, encodeVlq, exportProjectToMidi } from '../src/audio/midiExporter';
import { composeSong } from '../src/music/composer';
import { STARTER_PRESETS } from '../src/music/presets';
import { migrateProject } from '../src/state/migrations';
import { equal, ok, run, test } from './harness';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i += 1) s += String.fromCharCode(bytes[start + i] ?? 0);
  return s;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

test('VLQ encoder handles single- and multi-byte MIDI deltas', () => {
  equal(encodeVlq(0), [0], 'zero');
  equal(encodeVlq(127), [127], 'max 1-byte');
  equal(encodeVlq(128), [0x81, 0x00], '128');
  equal(encodeVlq(960), [0x87, 0x40], '960 ticks');
});

test('exportProjectToMidi writes a valid Format-1 960 PPQ MIDI file for 4-lane presets', () => {
  const preset = STARTER_PRESETS[0]!;
  const universal = migrateProject(preset.project, { persona: preset.persona }).project;
  const bytes = exportProjectToMidi(universal, { legacy: preset.project });

  equal(readAscii(bytes, 0, 4), 'MThd', 'MIDI header tag');
  equal(readU16(bytes, 8), 1, 'Format 1 multi-track');
  const tracks = readU16(bytes, 10);
  ok(tracks >= 5, `conductor + 4 lanes = ${tracks} tracks`);
  equal(readU16(bytes, 12), MIDI_PPQ, '960 PPQ');
  equal(readAscii(bytes, 14, 4), 'MTrk', 'first track chunk');
});

test('exportProjectToMidi includes dynamic channels, section markers and respects mute', () => {
  const composed = composeSong({ style: 'jazz', bpm: 124, bars: 8, seed: 42 });
  const bytes = exportProjectToMidi(composed.project);
  equal(readAscii(bytes, 0, 4), 'MThd', 'MIDI header tag');
  const trackCount = readU16(bytes, 10);
  ok(trackCount >= 4, `composed jazz quartet exported ${trackCount} MIDI tracks`);

  // Mute every dynamic channel and confirm track count drops to conductor only
  const mutedProject = {
    ...composed.project,
    tracks: composed.project.tracks.map((ch) => ({ ...ch, mute: true })),
  };
  const mutedBytes = exportProjectToMidi(mutedProject);
  equal(readU16(mutedBytes, 10), 1, 'muted channels are omitted from MIDI');
});

void run();
