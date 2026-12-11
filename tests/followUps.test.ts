/**
 * v3.10 follow-ups — MIDI import, named versions, reference analysis and the
 * compressed-export naming rules. All pure functions, no browser needed.
 */

import { readFileSync } from 'node:fs';
import { importMidiIntoProject, parseMidiFile } from '../src/audio/midiImporter';
import { analyzeReference } from '../src/audio/referenceAnalysis';
import { compressedExtension, compressedFileName } from '../src/audio/compressedExport';
import { deleteVersion, listVersions, saveVersion } from '../src/state/versions';
import { STARTER_PRESETS } from '../src/music/presets';
import { migrateProject } from '../src/state/migrations';
import { TICKS_PER_QUARTER } from '../src/types/universal';
import { equal, ok, throws, run, test } from './harness';

/** Build a tiny Format-1 MIDI file with one note. */
function buildMidi(bpm = 120): Uint8Array {
  const bytes: number[] = [];
  const push = (...values: number[]): void => {
    for (const value of values) bytes.push(value);
  };
  const vlq = (value: number): number[] => {
    const out = [value & 0x7f];
    let rest = value >> 7;
    while (rest > 0) {
      out.unshift((rest & 0x7f) | 0x80);
      rest >>= 7;
    }
    return out;
  };
  const chunk = (body: number[]): void => {
    push(0x4d, 0x54, 0x72, 0x6b);
    const length = body.length;
    push((length >> 24) & 0xff, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff, ...body);
  };

  push(0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0x01, 0xe0); // 480 PPQ

  const micros = Math.round(60_000_000 / bpm);
  chunk([
    0x00, 0xff, 0x51, 0x03,
    (micros >> 16) & 0xff, (micros >> 8) & 0xff, micros & 0xff,
    0x00, 0xff, 0x58, 0x04, 4, 2, 24, 8,
    0x00, 0xff, 0x2f, 0x00,
  ]);

  const noteTrack: number[] = [];
  const name = [...'BASS LINE'].map((character) => character.charCodeAt(0));
  noteTrack.push(0x00, 0xff, 0x03, name.length, ...name);
  noteTrack.push(0x00, 0xc0, 33); // finger bass
  noteTrack.push(0x00, 0x90, 40, 100);
  noteTrack.push(...vlq(480), 0x80, 40, 64);
  noteTrack.push(0x00, 0xff, 0x2f, 0x00);
  chunk(noteTrack);

  return Uint8Array.from(bytes);
}

test('MIDI import reads tempo, meter and note lengths', () => {
  const parsed = parseMidiFile(buildMidi(120));
  equal(parsed.bpm, 120, 'tempo from the conductor track');
  equal(parsed.ppq, 480, 'PPQ read from the header');
  equal(parsed.timeSignature.numerator, 4, 'meter numerator');
  equal(parsed.tracks.length, 1, 'one note track');
  const note = parsed.tracks[0]!.notes[0]!;
  equal(note.pitch, 40, 'note pitch');
  equal(note.durationTicks, TICKS_PER_QUARTER, 'one MIDI quarter scales to one deck quarter');
  equal(parsed.tracks[0]!.name, 'BASS LINE', 'track name');
});

test('MIDI import adds dynamic channels to the open project', () => {
  const preset = STARTER_PRESETS[0]!;
  const project = migrateProject(preset.project, { persona: preset.persona }).project;
  const before = project.tracks.length;
  const result = importMidiIntoProject(project, parseMidiFile(buildMidi(90)));
  equal(result.project.tracks.length, before + 1, 'one imported channel');
  const channel = result.project.tracks[result.project.tracks.length - 1]!;
  equal(channel.role, 'bass', 'low average pitch imports as a bass');
  equal(channel.notes.length, 1, 'one note lands on the channel');
  equal(result.bpm, 90, 'the file tempo is reported');
});

test('MIDI import refuses a file without notes', () => {
  throws(() => importMidiIntoProject(
    migrateProject(STARTER_PRESETS[0]!.project, { persona: 'phonk' }).project,
    { format: 1, ppq: 960, bpm: 120, timeSignature: { numerator: 4, denominator: 4 }, tracks: [], endTick: 0 },
  ), 'empty MIDI import throws');
});

interface MemoryStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** Read the committed mono 16-bit WAV fixture into Float32 PCM. */
function readWavFixture(path: string): { samples: Float32Array; sampleRate: number } {
  const bytes = readFileSync(path);
  const sampleRate = bytes.readUInt32LE(24);
  const dataStart = bytes.indexOf(Buffer.from('data')) + 8;
  const frames = (bytes.length - dataStart) / 2;
  const samples = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    samples[index] = bytes.readInt16LE(dataStart + index * 2) / 0x8000;
  }
  return { samples, sampleRate };
}

test('a real MIDI file imports with the expected tracks and notes', () => {
  const raw = new Uint8Array(readFileSync('tests/fixtures/midi/import-groove.mid'));
  const parsed = parseMidiFile(raw);
  equal(parsed.bpm, 120, 'fixture tempo');
  equal(parsed.timeSignature.numerator, 4, 'fixture meter');
  equal(parsed.tracks.length, 2, 'two note tracks');

  const bass = parsed.tracks.find((track) => track.name === 'SUB BASS');
  ok(bass, 'bass track is present');
  equal(bass!.notes.length, 4, 'four bass notes');
  equal(bass!.notes[0]!.pitch, 40, 'first bass pitch is E2');
  equal(bass!.notes[0]!.tick, 0, 'first bass note starts the bar');
  equal(bass!.notes[1]!.tick, 960, 'second bass note is one quarter later');

  const chords = parsed.tracks.find((track) => track.name === 'CHORDS');
  ok(chords, 'chord track is present');
  equal(chords!.notes.length, 6, 'two three-note chords');
  equal(chords!.notes.filter((note) => note.tick === 0).length, 3, 'C major chord on beat one');
  equal(chords!.notes.filter((note) => note.tick === 1920).length, 3, 'A minor chord on beat two');

  const project = migrateProject(STARTER_PRESETS[0]!.project, { persona: 'phonk' }).project;
  const result = importMidiIntoProject(project, parsed);
  equal(result.project.tracks.length, project.tracks.length + 2, 'both tracks are added');
  const names = result.project.tracks.map((channel) => channel.name);
  ok(names.includes('SUB BASS'), 'bass channel keeps its MIDI name');
  ok(names.includes('CHORDS'), 'chord channel keeps its MIDI name');
});

test('a real WAV fixture gives sane reference BPM, key and energy', () => {
  const { samples, sampleRate } = readWavFixture('tests/fixtures/audio/reference-c-major.wav');
  const analysis = analyzeReference(samples, sampleRate);
  ok(Math.abs(analysis.bpm - 120) <= 4, `estimated ${analysis.bpm} BPM from the WAV`);
  ok(analysis.tempoConfidence > 0.1, 'tempo confidence is usable');
  ok(
    analysis.key === 'C_major' || analysis.key === 'A_minor',
    `key estimate is C major or its relative minor, got ${analysis.key}`,
  );
  ok(analysis.keyConfidence > 0, 'key confidence is positive');
  ok(analysis.peak > 0.2, 'peak is measurable');
  ok(analysis.energyCurve.some((value) => value > 0.1), 'energy shape is not empty');
  ok(analysis.durationSec > 7, 'fixture length is read from the audio');
});

const memoryStorage = (): MemoryStorage => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
};

test('named versions save, list, replace and delete', () => {
  const store = memoryStorage();
  const project = migrateProject(STARTER_PRESETS[0]!.project, { persona: 'phonk' }).project;
  equal(listVersions(store).length, 0, 'empty at first');
  saveVersion(project, 'First mix', store, 1_000);
  const second = saveVersion(project, 'Second mix', store, 2_000);
  equal(second.length, 2, 'two versions');
  equal(second[0]!.name, 'Second mix', 'newest first');
  equal(second[0]!.bpm, project.musical.bpm, 'version keeps the tempo');
  ok(second[0]!.bars >= 1, 'version records the bar count');

  const replaced = saveVersion(project, 'Second mix', store, 3_000);
  equal(replaced.length, 2, 'same name replaces instead of duplicating');
  const afterDelete = deleteVersion(replaced[0]!.id, store);
  equal(afterDelete.length, 1, 'delete removes one version');
  equal(afterDelete[0]!.name, 'First mix', 'the other version stays');
});

/** A short decaying burst at each beat. */
function clickTrack(bpm: number, seconds: number, sampleRate: number): Float32Array {
  const samples = new Float32Array(Math.floor(seconds * sampleRate));
  const period = (60 / bpm) * sampleRate;
  for (let beat = 0; beat * period < samples.length; beat += 1) {
    const start = Math.floor(beat * period);
    for (let index = 0; index < 700; index += 1) {
      const at = start + index;
      if (at >= samples.length) break;
      samples[at] = Math.sin((2 * Math.PI * 880 * index) / sampleRate) * Math.exp(-index / 90) * 0.9;
    }
  }
  return samples;
}

test('reference analysis finds a steady 120 BPM click', () => {
  const samples = clickTrack(120, 10, 22050);
  const result = analyzeReference(samples, 22050);
  ok(Math.abs(result.bpm - 120) <= 4, `estimated ${result.bpm} BPM`);
  ok(result.tempoConfidence > 0.1, 'tempo confidence is reported');
  ok(result.peak > 0.5, 'peak is measured');
  equal(result.energyCurve.length, 8, 'eight energy slices');
});

test('reference analysis returns a key and handles silence', () => {
  const sampleRate = 22050;
  const samples = new Float32Array(sampleRate * 4);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] =
      0.2 * Math.sin((2 * Math.PI * 261.63 * index) / sampleRate) +
      0.2 * Math.sin((2 * Math.PI * 329.63 * index) / sampleRate) +
      0.2 * Math.sin((2 * Math.PI * 392 * index) / sampleRate);
  }
  const chord = analyzeReference(samples, sampleRate);
  ok(/^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)_(major|minor)$/.test(chord.key), 'key is on the deck grid');
  ok(chord.keyConfidence > 0, 'key confidence is positive');

  const silence = analyzeReference(new Float32Array(sampleRate), sampleRate);
  equal(silence.bpm, 0, 'silence has no tempo');
  equal(silence.peak, 0, 'silence has no peak');
});

test('compressed export names the encoder container', () => {
  equal(compressedExtension('audio/webm;codecs=opus'), 'webm', 'WebM');
  equal(compressedExtension('audio/ogg;codecs=opus'), 'ogg', 'Ogg');
  equal(compressedFileName('night-drive', 'audio/webm;codecs=opus'), 'night-drive.webm', 'file name');
});

void run();
