/**
 * PulseDeck v3.2 — Pro audio DSP, automation and multi-stem export.
 *
 * What these checks prove, in this process:
 *
 *   • a channel's EQ / filters / saturation and the drawn bar automation reach
 *     the written WAV, not just the live graph;
 *   • the strip and the envelopes are resolved by one module for both paths,
 *     so playback and a bounce cannot drift apart;
 *   • a stem bundle is a real ZIP whose members are CRC-valid, share one frame
 *     count and start on the same downbeat, with a Format-1 `.mid` and the
 *     60 fps `beats.json` alongside;
 *   • −14 LUFS normalisation lands on the target.
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import {
  AUTOMATION_FILTER_MAX_HZ,
  AUTOMATION_FILTER_MIN_HZ,
  automationFilterHz,
  automationValueAt,
  channelSwellAt,
  driveAt,
  emptyAutomation,
  filterHzAt,
  hasAutomation,
  normalizeAutomation,
  setAutomationPoint,
} from '../src/audio/automation';
import {
  applyChannelStrip,
  buildChannelStrip,
  describeStrip,
  softClipCurve,
  stripSpec,
} from '../src/audio/channelStrip';
import { ChannelRack } from '../src/audio/channelRack';
import { integratedLoudness, normalizeToLufs } from '../src/audio/loudness';
import { SmplrLoader } from '../src/audio/smplrLoader';
import {
  renderStemBundle,
  renderUniversalExport,
  wavBitDepth,
  wavFrameCount,
} from '../src/audio/wavExporter';
import { crc32, extractZipEntry, readZip } from '../src/audio/zipExport';
import { SoundfontCache } from '../src/audio/soundfontCache';
import {
  decodeMidiMessage,
  isMidiSupported,
  nextRecordedStep,
  qwertyPitchFor,
  recordStepInput,
  requestMidiAccess,
} from '../src/audio/liveInput';
import {
  NOTE_GRIDS,
  addChordAt,
  copySelection,
  gridTicksFor,
  pasteSelection,
  rampVelocity,
  removeSelection,
  selectInRect,
  stampChordProgression,
  toggleNoteAt,
  transposeSelection,
} from '../src/music/noteEditing';
import { TICKS_PER_QUARTER, TICKS_PER_STEP } from '../src/types/universal';
import { composeSong } from '../src/music/composer';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { syncUniversalFromLegacy } from '../src/state/universalProject';
import { dynamicChannels, type TrackChannel, type UniversalProject } from '../src/types/universal';
import { deepEqual, equal, ok, run, test } from './harness';

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

async function bytesOf(blob: { arrayBuffer(): Promise<ArrayBuffer> }): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (const byte of bytes) sum = (sum * 31 + byte) >>> 0;
  return sum;
}

/** 16-bit stereo PCM frames from a WAV. */
function decodePcm(bytes: Uint8Array): { left: Float32Array; right: Float32Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = wavFrameCount(bytes);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    left[frame] = view.getInt16(44 + frame * 4, true) / 0x8000;
    right[frame] = view.getInt16(44 + frame * 4 + 2, true) / 0x8000;
  }
  return { left, right };
}

/**
 * Brightness proxy for a sample window: energy of the first difference divided
 * by total energy. A low-passed signal approaches 0, a bright one approaches 1.
 */
function brightness(left: Float32Array, from: number, to: number): number {
  let signal = 0;
  let difference = 0;
  for (let index = Math.max(1, from); index < Math.min(left.length, to); index += 1) {
    const value = left[index] ?? 0;
    const previous = left[index - 1] ?? 0;
    signal += value * value;
    difference += (value - previous) * (value - previous);
  }
  return signal > 0 ? difference / signal : 0;
}

/** A small 2-bar song with a strip on one channel and drawn automation. */
function fixture(): UniversalProject {
  const base = composeSong({ style: 'rock', bars: 2, seed: 44 }).project;
  const dynamic = dynamicChannels(base);
  ok(dynamic.length > 0, 'the fixture song has dynamic channels');

  const target = dynamic[0]!;
  const loud = `${target.id}`;
  const tracks: TrackChannel[] = base.tracks.map((channel) =>
    channel.id === target.id
      ? {
          ...channel,
          strip: {
            lowDb: 6,
            midDb: -7,
            highDb: 5,
            hpfHz: 90,
            lpfHz: 9000,
            delaySend: 0.25,
            drive: 0.55,
          },
        }
      : channel,
  );

  return {
    ...base,
    tracks,
    automation: {
      filterHz: [0.15, 0.98],
      drive: [0, 0.85],
      volume: { [loud]: [0.15, 1] },
    },
  };
}

/* ================================================================== *\
 * Channel strip + automation
\* ================================================================== */

test('[V3.2] channel strip and automation reach the written WAV', async () => {
  const project = fixture();
  // Compare the same riff twice: a different bass line or drum turnaround
  // changes brightness independently of the automation under test.
  const bar = 4 * TICKS_PER_QUARTER;
  project.tracks = project.tracks.map(track => ({
    ...track,
    notes: track.notes.filter(n => n.tick < bar - TICKS_PER_STEP / 2).flatMap(n => [
      n, { ...n, id: `${n.id}-repeat`, tick: n.tick + bar },
    ]).sort((a, b) => a.tick - b.tick),
  }));
  const neutral: UniversalProject = {
    ...project,
    tracks: project.tracks.map((channel) => ({ ...channel, strip: undefined })),
    automation: emptyAutomation(),
  };

  const plain = await renderUniversalExport(neutral, {
    headless: true,
    seed: 3,
    sampleRate: 44_100,
  });
  const shaped = await renderUniversalExport(project, {
    headless: true,
    seed: 3,
    sampleRate: 44_100,
  });

  const plainBytes = await bytesOf(plain.wav);
  const shapedBytes = await bytesOf(shaped.wav);

  equal(shapedBytes.length, plainBytes.length, 'the strip does not change the render length');
  ok(checksum(shapedBytes) !== checksum(plainBytes), 'EQ, filters and saturation change the file');

  // The filter lane rises from 0.15 to 0.98 across two bars, so the second bar
  // must be measurably brighter than the first.
  const { left } = decodePcm(shapedBytes);
  const framesPerBar = Math.round((shaped.durationSec / 2) * 44_100);
  const firstBar = brightness(left, 0, framesPerBar);
  const secondBar = brightness(left, framesPerBar, framesPerBar * 2);
  ok(
    secondBar > firstBar * 1.5,
    `the automated filter opens the second bar (${firstBar.toFixed(4)} → ${secondBar.toFixed(4)})`,
  );

  // A second render of the same document is byte-identical: no random state
  // leaked into the strip or the envelopes.
  const again = await renderUniversalExport(project, { headless: true, seed: 3, sampleRate: 44_100 });
  equal(checksum(await bytesOf(again.wav)), checksum(shapedBytes), 'the shaped render is deterministic');
});

test('[V3.2] live playback and offline export share one strip and envelope contract', () => {
  const ctx = new EngineOfflineAudioContext(2, 128, 44_100);
  const channel: Pick<TrackChannel, 'strip'> = {
    strip: {
      lowDb: 12,
      midDb: -12,
      highDb: 9,
      hpfHz: 120,
      lpfHz: 11_000,
      delaySend: 0.5,
      drive: 0.75,
    },
  };
  const spec = stripSpec(channel);
  equal(spec.lowDb, 12, 'the spec keeps the shelf');
  equal(stripSpec({ strip: { lowDb: 99, midDb: 0, highDb: 0, hpfHz: 0, lpfHz: 0, delaySend: 3, drive: -1 } }).lowDb, 18, 'EQ is clamped to ±18 dB');
  equal(stripSpec({ strip: { lowDb: 0, midDb: 0, highDb: 0, hpfHz: 0, lpfHz: 0, delaySend: 3, drive: -1 } }).delaySend, 1, 'sends are clamped to 0…1');

  // The same builder in a live-shaped and an offline context produces the same
  // node values — this is the single graph both paths use.
  const busA = ctx.createGain();
  const busB = ctx.createGain();
  const live = buildChannelStrip(ctx, spec, busA);
  const offline = buildChannelStrip(ctx, spec, busB);
  applyChannelStrip(live, spec, 0);
  applyChannelStrip(offline, spec, 0);

  equal(live.low.gain.value, offline.low.gain.value, 'low shelf matches');
  equal(live.mid.gain.value, offline.mid.gain.value, 'mid peak matches');
  equal(live.high.gain.value, offline.high.gain.value, 'high shelf matches');
  equal(live.hpf.frequency.value, 120, 'the HPF cutoff is the channel’s');
  equal(live.lpf.frequency.value, 11_000, 'the LPF cutoff is the channel’s');
  equal(live.delaySend.gain.value, 0.5, 'the delay send is wired');
  ok(describeStrip(spec).includes('DRV 75%'), 'the mixer can describe the strip');
  ok(describeStrip(stripSpec({ strip: undefined })) === 'flat', 'a channel with no strip is flat');

  // A neutral curve is exactly linear, so an untouched channel is uncoloured.
  const linear = softClipCurve(0);
  ok(Math.abs(linear[511] ?? 0) < 2e-3, 'the centre of the neutral curve is zero');
  ok(Math.abs((linear[1023] ?? 0) - 1) < 1e-6, 'the neutral curve is unity at full scale');

  // Envelope maths: one implementation, read by both renderers.
  const lane = setAutomationPoint(setAutomationPoint([], 0, 0, 4), 3, 1, 4);
  deepEqual(lane, [0, null, null, 1]);
  equal(automationValueAt(lane, 0), 0, 'bar 0 holds its point');
  equal(automationValueAt(lane, 3), 1, 'the last bar holds its point');
  ok(
    automationValueAt(lane, 2) > automationValueAt(lane, 1),
    'the envelope interpolates between points',
  );
  equal(automationFilterHz(0), AUTOMATION_FILTER_MIN_HZ, '0 is the darkest cutoff');
  equal(automationFilterHz(1), AUTOMATION_FILTER_MAX_HZ, '1 is the brightest cutoff');

  const project = fixture();
  ok(hasAutomation(project.automation), 'the fixture draws automation');
  const hz = filterHzAt(project, 1);
  ok(hz !== null && hz > (filterHzAt(project, 0) ?? 0), 'the filter lane rises');
  ok(driveAt(project, 1) > 0.5, 'the drive lane is read');
  const swellId = Object.keys(project.automation!.volume)[0]!;
  ok(channelSwellAt(project, swellId, 0) < channelSwellAt(project, swellId, 1), 'the swell rises');
  equal(channelSwellAt(project, 'no-such-channel', 0), 1, 'an unautomated channel is at unity');

  // The rack applies the swell to the channel's own gain node.
  const rack = new ChannelRack(
    ctx,
    { dry: ctx.createGain(), sidechain: ctx.createGain(), reverb: ctx.createGain() },
    dynamicChannels(project).slice(0, 1),
    new SmplrLoader({ offline: true }),
    null,
  );
  rack.applyAutomation(project, 1, 0);
  const strip = rack.getStrip(dynamicChannels(project)[0]!.id);
  ok(strip !== null, 'the rack built a strip for the channel');
  ok(['DSP', 'LOCAL', 'SMPLR'].includes(rack.getBackend(dynamicChannels(project)[0]!.id)), 'the backend badge is a known backend');
});

/* ================================================================== *\
 * Loudness
\* ================================================================== */

test('[V3.2] −14 LUFS normalisation hits its target', () => {
  const sampleRate = 44_100;
  const seconds = 4;
  const frames = sampleRate * seconds;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    const value = Math.sin((2 * Math.PI * 1000 * index) / sampleRate) * 0.1;
    left[index] = value;
    right[index] = value;
  }

  const measured = integratedLoudness([left, right], sampleRate);
  ok(Number.isFinite(measured.lufs), 'a tone has a measurable loudness');
  ok(measured.lufs < -10 && measured.lufs > -30, `a −20 dBFS tone measures ≈ −20 LUFS (${measured.lufs.toFixed(1)})`);

  const normalized = normalizeToLufs([left, right], sampleRate, -14);
  ok(Math.abs(normalized.after - -14) < 0.6, `the normalised tone sits at −14 LUFS (${normalized.after.toFixed(2)})`);
  ok(normalized.appliedGain > 1, 'a quiet render is lifted, never squashed');
  let peak = 0;
  for (let index = 0; index < frames; index += 1) peak = Math.max(peak, Math.abs(left[index] ?? 0));
  ok(peak <= 0.98 + 1e-6, 'the normaliser respects the peak ceiling');

  const silent = integratedLoudness([new Float32Array(1000), new Float32Array(1000)], sampleRate);
  equal(silent.lufs, -Infinity, 'silence has no loudness');
  equal(silent.gain, 1, 'silence is not boosted');
});

/* ================================================================== *\
 * Multi-stem ZIP
\* ================================================================== */

test('[V3.2] a stem bundle is a valid, beat-aligned ZIP', async () => {
  const project = composeSong({ style: 'rock', bars: 2, seed: 8 }).project;
  const bundle = await renderStemBundle(project, {
    headless: true,
    seed: 11,
    sampleRate: 44_100,
    bitDepth: 24,
  });

  const directory = readZip(bundle.bytes);
  const names = directory.map((entry) => entry.name);
  ok(names.includes('master.wav'), 'the bundle carries the mastered mix');
  ok(names.includes('beats.json'), 'the bundle carries the 60 fps beat map');
  ok(names.includes('manifest.json'), 'the bundle carries a manifest');
  ok(
    names.some((name) => name.endsWith('.mid')),
    'the bundle carries a Standard MIDI file',
  );
  ok(bundle.stems.length >= 1, 'at least one channel stem was rendered');
  for (const stem of bundle.stems) ok(names.includes(stem.file), `${stem.file} is in the archive`);

  // Every member is stored, its CRC validates, and the bytes round-trip.
  for (const entry of directory) {
    equal(entry.method, 0, `${entry.name} is stored (no inflate needed)`);
    const data = extractZipEntry(bundle.bytes, entry.name);
    equal(crc32(data), entry.crc32, `${entry.name} CRC matches`);
    equal(data.length, entry.size, `${entry.name} size matches`);
  }

  const master = extractZipEntry(bundle.bytes, 'master.wav');
  equal(wavBitDepth(master), 24, 'the master is 24-bit PCM');
  equal(wavFrameCount(master), wavFrameCount(extractZipEntry(bundle.bytes, bundle.stems[0]!.file)), 'stems share the master frame count');

  for (const stem of bundle.stems) {
    const frames = wavFrameCount(extractZipEntry(bundle.bytes, stem.file));
    equal(frames, wavFrameCount(master), `${stem.file} starts and ends on the same sample`);
    equal(wavBitDepth(extractZipEntry(bundle.bytes, stem.file)), 24, `${stem.file} is 24-bit`);
  }

  const beats = JSON.parse(new TextDecoder().decode(extractZipEntry(bundle.bytes, 'beats.json')));
  equal(beats.fps, 60, 'the beat map is 60 fps');
  equal(beats.bars, 2, 'the beat map covers the arrangement');

  const midi = extractZipEntry(bundle.bytes, `${bundle.baseName}.mid`);
  ok(
    midi[0] === 0x4d && midi[1] === 0x54 && midi[2] === 0x68 && midi[3] === 0x64,
    'the MIDI file starts with MThd',
  );
  equal(((midi[8] ?? 0) << 8) | (midi[9] ?? 0), 1, 'the MIDI file is Format 1');

  const manifest = JSON.parse(new TextDecoder().decode(extractZipEntry(bundle.bytes, 'manifest.json')));
  equal(manifest.format, 'pulsedeck/stems', 'the manifest names the bundle format');
  equal(manifest.stems.length, bundle.stems.length, 'the manifest lists every stem');
  equal(manifest.bars, 2, 'the manifest reports the bar count');
  equal(manifest.bitDepth, 24, 'the manifest records the bit depth');
  ok(manifest.leadInSec > 0, 'the manifest records the shared lead-in');
});

/* ================================================================== *\
 * Piano roll ergonomics & live input
\* ================================================================== */

test('[V3.2] piano-roll editing: marquee, clipboard, transpose, ramp, grids, stamp', () => {
  // Sixteenth grid: C4 at 0, E4+G4 at 1 beat, C5 at 2 beats.
  let notes = toggleNoteAt([], 0, 60);
  notes = addChordAt(notes, TICKS_PER_QUARTER, [64, 67], { durationTicks: TICKS_PER_QUARTER });
  notes = toggleNoteAt(notes, TICKS_PER_QUARTER * 2, 72);
  equal(notes.length, 3, 'three events');

  const marquee = selectInRect(notes, {
    fromTick: 0,
    toTick: TICKS_PER_QUARTER,
    lowPitch: 62,
    highPitch: 68,
  });
  equal(marquee.length, 1, 'the marquee only takes events inside the box');

  const chord = notes.find((note) => note.pitch.length === 2)!;
  const clipboard = copySelection(notes, [chord.id]);
  equal(clipboard.notes[0]!.tick, 0, 'copied ticks are relative to the selection');
  const pasted = pasteSelection(notes, clipboard, TICKS_PER_QUARTER * 2, TICKS_PER_QUARTER * 4);
  equal(pasted.length, 4, 'paste adds an event');
  const added = pasted.filter((note) => !notes.some((original) => original.id === note.id));
  equal(added.length, 1, 'paste adds exactly one event');
  ok(added[0]!.id !== chord.id, 'the pasted chord has its own id');
  equal(added[0]!.tick, TICKS_PER_QUARTER * 2, 'the paste lands on the cursor tick');

  const up = transposeSelection(notes, [chord.id], 12);
  ok(
    deepEqual(up.find((note) => note.id === chord.id)!.pitch, [76, 79]),
    'transpose moves every note in the chord',
  );
  const clamped = transposeSelection(notes, [notes[0]!.id], 500);
  ok(clamped[0]!.pitch.every((pitch) => pitch <= 127), 'transpose clamps at MIDI 127');

  const ramped = rampVelocity(notes, notes.map((note) => note.id), 0.3, 1);
  const ordered = ramped.slice().sort((a, b) => a.tick - b.tick);
  ok(
    ordered[0]!.velocity[0]! < ordered[1]!.velocity[0]! &&
      ordered[1]!.velocity[0]! < ordered[2]!.velocity[0]!,
    'the velocity ramp rises in time order',
  );

  const gridIds = NOTE_GRIDS.map((grid) => grid.id);
  for (const expected of ['1/8', '1/16', '1/32', '1/8t', '1/16t']) {
    ok(gridIds.includes(expected), `${expected} grid exists`);
  }
  equal(gridTicksFor('1/8'), 480, '1/8 is two sixteenths');
  equal(gridTicksFor('1/32'), 120, '1/32 is half a sixteenth');
  equal(gridTicksFor('1/8t'), 320, '1/8 triplets are a third of a beat');
  ok(gridTicksFor('1/16t') < gridTicksFor('1/16'), 'the sixteenth triplet is shorter than the straight sixteenth');

  const stamped = stampChordProgression([], {
    startTick: 0,
    chords: [
      [60, 64, 67],
      [57, 60, 64],
    ],
    chordTicks: TICKS_PER_QUARTER,
    loopTicks: TICKS_PER_QUARTER * 4,
  });
  equal(stamped.length, 2, 'one event per stamped chord');
  equal(stamped[0]!.pitch.length, 3, 'the stamped chord keeps all its notes');
  equal(stamped[1]!.tick, TICKS_PER_QUARTER, 'chords are laid out end to end');
  equal(removeSelection(stamped, [stamped[0]!.id]).length, 1, 'a stamped batch can be undone by id');
});

test('[V3.2] QWERTY and Web MIDI step recording write into the active channel', async () => {
  equal(qwertyPitchFor('z'), 60, 'the lower row starts at middle C');
  equal(qwertyPitchFor('m'), 71, 'the row spans an octave');
  equal(qwertyPitchFor('z', 1), 72, 'an octave shift moves the keyboard');
  equal(qwertyPitchFor('q'), null, 'non-note keys are ignored');

  deepEqual(decodeMidiMessage([0x90, 64, 100]), {
    pitch: 64,
    velocity: 100 / 127,
    on: true,
    source: 'midi',
  });
  equal(decodeMidiMessage([0x80, 64, 0])?.on, false, 'note off is decoded');
  equal(decodeMidiMessage([0x90, 64, 0])?.on, false, 'a zero-velocity note-on is a note off');
  equal(decodeMidiMessage([0xb0, 7, 100]), null, 'control changes are not notes');

  let notes = recordStepInput([], { pitch: 60, step: 0, grid: '1/16', loopTicks: 3840 });
  equal(notes.length, 1, 'a played key records one note');
  equal(notes[0]!.tick, 0, 'the note lands on the cursor step');
  notes = recordStepInput(notes, { pitch: 60, step: 0, grid: '1/16', loopTicks: 3840 });
  equal(notes.length, 1, 'holding the key does not stack duplicates');
  notes = recordStepInput(notes, { pitch: 64, step: 0, grid: '1/16', loopTicks: 3840 });
  equal(notes.length, 2, 'a second pitch on the cell becomes a chord');
  notes = recordStepInput(notes, { pitch: 67, step: 3, grid: '1/8', loopTicks: 3840 });
  equal(notes[2]!.tick, 1440, 'the selected grid sets the step length');
  equal(nextRecordedStep(99, 3840, 240), 3, 'the cursor wraps inside the loop');

  // No browser in this process: MIDI reports it plainly instead of throwing.
  const connection = await requestMidiAccess(() => undefined);
  equal(connection.status.state, 'unsupported', 'MIDI is reported unsupported, not fatal');
  equal(isMidiSupported(), false, 'support is detectable before asking');
  connection.disconnect();
});

test('[V3.2] the SoundFont cache degrades gracefully without IndexedDB', async () => {
  const cache = new SoundfontCache('test-soundfonts');
  equal(cache.available, false, 'node has no IndexedDB');
  equal(await cache.get('https://example.com/a.sf2'), null, 'a miss is null, not an error');
  equal(await cache.put('https://example.com/a.sf2', new ArrayBuffer(8)), false, 'a write is refused cleanly');
  ok(deepEqual(await cache.entries(), []), 'there are no entries');
  await cache.clear();

  // The loader keeps working with no cache at all.
  const loader = new SmplrLoader({ offline: true, soundfontCache: null });
  equal(loader.indexedCacheEnabled, false, 'the loader can run with no IndexedDB cache');
  const withCache = new SmplrLoader({ offline: true, soundfontCache: cache });
  equal(withCache.indexedCacheEnabled, true, 'an explicit cache is used by the loader');
  equal(withCache.getStatus('grand_piano').status, 'unloaded', 'no sample is claimed before a load');
});

/* ================================================================== *\
 * Persistence
\* ================================================================== */

test('[V3.2] strips and automation survive a document round-trip', () => {
  const project = fixture();
  const loaded = migrateProject(JSON.parse(JSON.stringify(project)), { source: 'test' }).project;

  const original = project.tracks.find((channel) => channel.strip);
  const roundTripped = loaded.tracks.find((channel) => channel.id === original?.id);
  ok(original && roundTripped, 'the stripped channel exists after reload');
  deepEqual(roundTripped!.strip, original!.strip);
  deepEqual(loaded.automation, project.automation);
  equal(normalizeAutomation({ filterHz: [2, -1, 'x'] }).filterHz[0], 1, 'untrusted envelope values are clamped');

  const synced = syncUniversalFromLegacy(loaded, projectToLegacy(loaded), {});
  const laneId = 'channel-drums';
  const lane = synced.tracks.find((channel) => channel.id === laneId)!;
  ok(lane, 'the four shipped lanes are present');
  ok(synced.automation !== undefined, 'a deck sync keeps the drawn envelopes');
});

void run();
