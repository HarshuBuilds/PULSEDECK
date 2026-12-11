/**
 * Rebuild the small binary fixtures used by the v3.10 follow-up checks.
 *
 *   node scripts/fixtures-followups.mjs
 *
 * `tests/fixtures/midi/import-groove.mid` is a real Format-1 MIDI file (two
 * note tracks, 120 BPM, 4/4). `tests/fixtures/audio/reference-c-major.wav` is a
 * real 8-second 120 BPM C-major pattern used to exercise the reference analyser.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const midiDir = join(root, 'tests', 'fixtures', 'midi');
const audioDir = join(root, 'tests', 'fixtures', 'audio');
mkdirSync(midiDir, { recursive: true });
mkdirSync(audioDir, { recursive: true });

function vlq(value) {
  const out = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) {
    out.unshift((rest & 0x7f) | 0x80);
    rest >>= 7;
  }
  return out;
}

function chunk(body) {
  const length = body.length;
  return [
    0x4d, 0x54, 0x72, 0x6b,
    (length >> 24) & 0xff, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff,
    ...body,
  ];
}

function ascii(text) {
  return [...text].map((character) => character.charCodeAt(0) & 0x7f);
}

const PPQ = 480;
const tempo = 500_000; // 120 BPM

const conductor = [
  0x00, 0xff, 0x51, 0x03,
  (tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff,
  0x00, 0xff, 0x58, 0x04, 4, 2, 24, 8,
  0x00, 0xff, 0x2f, 0x00,
];

const bass = [];
bass.push(0x00, 0xff, 0x03, ...vlq(8), ...ascii('SUB BASS'));
bass.push(0x00, 0xc1, 38);
for (const [index, pitch] of [40, 40, 43, 45].entries()) {
  bass.push(...vlq(index === 0 ? 0 : 80), 0x91, pitch, 100);
  bass.push(...vlq(400), 0x81, pitch, 64);
}
bass.push(0x00, 0xff, 0x2f, 0x00);

const chords = [];
chords.push(0x00, 0xff, 0x03, ...vlq(6), ...ascii('CHORDS'));
chords.push(0x00, 0xc2, 4);
const writeChord = (at, notes, length) => {
  chords.push(...vlq(at), 0x92, notes[0], 90, 0x00, 0x92, notes[1], 80, 0x00, 0x92, notes[2], 80);
  notes.forEach((note, index) => {
    chords.push(...vlq(index === 0 ? length : 0), 0x82, note, 0);
  });
};
writeChord(0, [60, 64, 67], 900);
writeChord(60, [57, 60, 64], 900);
chords.push(0x00, 0xff, 0x2f, 0x00);

const midi = [
  0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6,
  0, 1, 0, 3,
  (PPQ >> 8) & 0xff, PPQ & 0xff,
  ...chunk(conductor),
  ...chunk(bass),
  ...chunk(chords),
];
writeFileSync(join(midiDir, 'import-groove.mid'), Buffer.from(midi));

const sampleRate = 22_050;
const seconds = 8;
const samples = new Float32Array(sampleRate * seconds);
const addTone = (start, hz, gain, lengthSec) => {
  const startIndex = Math.floor(start * sampleRate);
  const count = Math.floor(lengthSec * sampleRate);
  for (let index = 0; index < count; index += 1) {
    const at = startIndex + index;
    if (at >= samples.length) break;
    const decay = Math.exp(-index / (sampleRate * 0.16));
    samples[at] += Math.sin((2 * Math.PI * hz * index) / sampleRate) * gain * decay;
  }
};

const beat = 0.5;
for (let index = 0; index * beat < seconds; index += 1) {
  const at = index * beat;
  // C-major tones on every beat, with a click to mark the pulse.
  addTone(at, 261.63, 0.16, 0.42);
  addTone(at, 329.63, 0.14, 0.42);
  addTone(at, 392.0, 0.14, 0.42);
  addTone(at, 130.81, 0.12, 0.3);
  addTone(at, 880, 0.2, 0.05);
}

const pcm = Buffer.alloc(44 + samples.length * 2);
pcm.write('RIFF', 0);
pcm.writeUInt32LE(36 + samples.length * 2, 4);
pcm.write('WAVE', 8);
pcm.write('fmt ', 12);
pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20);
pcm.writeUInt16LE(1, 22);
pcm.writeUInt32LE(sampleRate, 24);
pcm.writeUInt32LE(sampleRate * 2, 28);
pcm.writeUInt16LE(2, 32);
pcm.writeUInt16LE(16, 34);
pcm.write('data', 36);
pcm.writeUInt32LE(samples.length * 2, 40);
for (let index = 0; index < samples.length; index += 1) {
  const value = Math.max(-1, Math.min(1, samples[index]));
  pcm.writeInt16LE(Math.round(value * 0x7fff), 44 + index * 2);
}
writeFileSync(join(audioDir, 'reference-c-major.wav'), pcm);

console.log(`fixtures · ${join(midiDir, 'import-groove.mid')}`);
console.log(`fixtures · ${join(audioDir, 'reference-c-major.wav')}`);
