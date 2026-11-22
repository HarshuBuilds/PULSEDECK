/**
 * v1.1 — Universal Song Architecture test suite.
 *
 * Covers every 1.1 completion criterion that can be verified without a browser:
 * lossless 1.0 migration, dynamic track add/remove, polyphonic events, variable
 * durations, time-signature data, save/session unwrapping and 1.0 playback
 * projection.
 */

import {
  barDurationSec,
  chordEvent,
  createNoteEvent,
  dynamicChannels,
  isChannelAudible,
  isChordEvent,
  noteEventEndTick,
  stepsPerBar,
  ticksPerBar,
  TICKS_PER_QUARTER,
  TICKS_PER_STEP,
  PROJECT_SCHEMA_VERSION,
  ACOUSTIC_SPACES,
  type UniversalProject,
} from '../src/types/universal';
import {
  channelMixFromUniversal,
  detectProjectVersion,
  migrateProject,
  projectToLegacy,
  SCALE_TONIC,
} from '../src/state/migrations';
import {
  addTrackChannel,
  addNoteToChannel,
  createTrackChannel,
  duplicateTrackChannel,
  removeTrackChannel,
  syncUniversalFromLegacy,
  updateTrackChannel,
} from '../src/state/universalProject';
import { STARTER_PRESETS } from '../src/music/presets';
import { deepEqual, equal, ok, run, test, throws } from './harness';
import {
  V1_EXPORT_DOCUMENT,
  V1_LOFI_FIXTURE,
  V1_PHONK_FIXTURE,
} from './fixtures/v1-projects';

const NOW = 1_700_000_000_000;

/* ------------------------------------------------------------------ *
 * 1.1.1 — audit fixtures and lossless migration
 * ------------------------------------------------------------------ */

test('1.0 fixture migrates to schema 2 and keeps every four-lane field', () => {
  const result = migrateProject(V1_PHONK_FIXTURE, { now: NOW, persona: 'phonk' });
  const project = result.project;

  equal(result.fromVersion, 1, 'fixture should be detected as a 1.0 document');
  equal(result.migrated, true, 'fixture should be migrated');
  equal(project.schemaVersion, PROJECT_SCHEMA_VERSION, 'document carries schema 2');
  equal(project.title, V1_PHONK_FIXTURE.title, 'title preserved');
  equal(project.musical.bpm, 134, 'tempo preserved');
  equal(project.musical.scale, 'D_phrygian', 'scale preserved');
  equal(project.musical.key, 'D', 'key derived from the scale');
  equal(project.musical.swing, 0.52, 'swing preserved');
  equal(project.master.drive, 0.72, '808 drive preserved');
  equal(project.master.sidechain, 0.62, 'sidechain preserved');
  equal(project.master.filterHz, 11000, 'master filter preserved');
  equal(project.metadata.migratedFrom, 1, 'metadata records the source version');
  equal(project.variationSeed, 3, 'variation seed preserved');
  equal(project.tracks.length, 4, 'four 1.0 lanes become four channels');
  equal(project.tracks.map((channel) => channel.legacyTrackId), ['drums', 'bass808', 'hook', 'pad'], 'lane identities preserved');
});

test('1.0 patterns, arrangement and track lengths project back byte-for-byte', () => {
  for (const fixture of [V1_PHONK_FIXTURE, V1_LOFI_FIXTURE]) {
    const migrated = migrateProject(fixture, { now: NOW }).project;
    const legacy = projectToLegacy(migrated);
    equal(legacy, fixture as never, `round-trip of "${fixture.title}" must be lossless`);
  }
});

test('all shipped starter decks survive the 1.0 → 2 → 1.0 round trip', () => {
  for (const preset of STARTER_PRESETS) {
    const migrated = migrateProject(preset.project, { now: NOW, persona: preset.persona }).project;
    equal(projectToLegacy(migrated), preset.project, `${preset.project.title} must play unchanged`);
    equal(migrated.metadata.persona, preset.persona, `${preset.project.title} keeps its persona`);
  }
});

test('1.0 section activity maps to stable channel ids', () => {
  const migrated = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  equal(migrated.sections.length, 4, 'all four sections migrate');
  equal(migrated.sections[1]?.activeTrackIds.length, 4, 'the drop admits all four channels');
  ok(
    migrated.sections[0]?.activeTrackIds.includes('channel-pad'),
    'intro admits the pad channel by id',
  );
});

test('migration accepts exported 1.0 documents and saved/session wrappers', () => {
  const exported = migrateProject(V1_EXPORT_DOCUMENT, { now: NOW });
  equal(exported.project.metadata.persona, 'lofi', 'persona travels with the export wrapper');
  equal(exported.project.musical.bpm, 134, 'project inside the wrapper migrated');

  const session = migrateProject(
    {
      savedAt: NOW,
      persona: 'synthwave',
      project: V1_LOFI_FIXTURE,
      channels: { drums: { volume: 0.5, pan: -0.3 } },
    },
    { now: NOW },
  );
  equal(session.project.title, V1_LOFI_FIXTURE.title, 'saved session project migrated');
  equal(session.project.metadata.persona, 'synthwave', 'saved session persona preserved');
});

test('migration is idempotent for schema-2 documents', () => {
  const once = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const twice = migrateProject(once, { now: NOW + 5000 }).project;
  equal(JSON.stringify(twice), JSON.stringify(once), 'migrating an already-migrated project changes nothing');
  equal(detectProjectVersion(once), 2, 'detector reads schema 2');
  equal(detectProjectVersion(V1_PHONK_FIXTURE), 1, 'detector reads 1.0');
  equal(detectProjectVersion(null), 0, 'detector rejects garbage');
});

test('unreadable documents fall back to a valid playable project', () => {
  for (const bad of [null, 42, 'nope', {}, { tracks: 'x' }, []]) {
    const result = migrateProject(bad, { now: NOW });
    equal(result.project.schemaVersion, 2, 'fallback is schema 2');
    equal(result.project.tracks.length, 4, 'fallback still has the four lanes');
    equal(projectToLegacy(result.project).sections.length > 0, true, 'fallback has an arrangement');
  }
});

/* ------------------------------------------------------------------ *
 * 1.1.2 — dynamic tracks
 * ------------------------------------------------------------------ */

test('tracks can be added dynamically without touching the four 1.0 lanes', () => {
  const base = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const next = addTrackChannel(base, {
    role: 'strings',
    name: 'string section',
    notes: [chordEvent(0, [60, 64, 67, 71], TICKS_PER_QUARTER * 2)],
  });

  equal(next.tracks.length, 5, 'a fifth track exists');
  const added = dynamicChannels(next)[0];
  ok(added, 'the new track is a dynamic channel');
  equal(added?.name, 'STRING SECTION', 'name is normalised');
  equal(added?.role, 'strings', 'role stored');
  equal(added?.instrumentId, 'string_ensemble', 'role defaults supply a PulseDeck instrument id');
  equal(added?.notes[0]?.pitch, [60, 64, 67, 71], 'the chord is stored on the new track');
  equal(added?.loopTicks, TICKS_PER_STEP * 16, 'new tracks default to one bar');
  equal(next.sections[1]?.activeTrackIds.includes(added?.id ?? ''), true, 'added track is audible in the drop');
  equal(projectToLegacy(next).tracks.drums, base.tracks[0]?.steps, '1.0 lanes untouched');
});

test('removed tracks disappear from the song and the arrangement', () => {
  const base = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const added = addTrackChannel(base, { role: 'choir' });
  const id = dynamicChannels(added)[0]?.id ?? '';
  const removed = removeTrackChannel(added, id);

  equal(removed.tracks.length, base.tracks.length, 'track count returns to four');
  equal(removed.sections.some((section) => section.activeTrackIds.includes(id)), false, 'no section keeps the dead id');
  equal(projectToLegacy(removed), V1_PHONK_FIXTURE as never, '1.0 projection is unchanged');
});

test('at least ten tracks can play together and the abuse guard still exists', () => {
  let project = migrateProject(V1_LOFI_FIXTURE, { now: NOW }).project;
  for (let index = 0; index < 10; index += 1) {
    project = addTrackChannel(project, {
      role: index % 2 === 0 ? 'keys' : 'melody',
      name: `TAKE ${index + 1}`,
      notes: [createNoteEvent({ tick: index * TICKS_PER_STEP, pitch: 60 + index, durationTicks: TICKS_PER_STEP * 2 })],
    });
  }
  equal(project.tracks.length, 14, 'four lane tracks plus ten dynamic tracks');
  equal(new Set(project.tracks.map((channel) => channel.id)).size, 14, 'every channel id is unique');
  const addedIds = dynamicChannels(project).map((channel) => channel.id);
  equal(addedIds.length, 10, 'ten dynamic tracks exist');
  equal(
    project.sections.every((section) => addedIds.every((id) => section.activeTrackIds.includes(id))),
    true,
    'every added track is arranged in every section',
  );

  let full = project;
  while (full.tracks.length < 64) {
    full = addTrackChannel(full, { role: 'world' });
  }
  throws(
    () => addTrackChannel(full, { role: 'world' }),
    'adding past the architectural guard throws instead of corrupting the song',
  );
});

test('channel volume, pan and sends are clamped and patchable', () => {
  const base = addTrackChannel(migrateProject(V1_LOFI_FIXTURE, { now: NOW }).project, {
    role: 'guitars',
  });
  const id = dynamicChannels(base)[0]?.id ?? '';
  const patched = updateTrackChannel(base, id, {
    volume: 9,
    pan: -5,
    reverbSend: 3,
    sidechainAmount: -1,
    mute: true,
  });
  const channel = patched.tracks.find((entry) => entry.id === id);
  equal(channel?.volume, 1.5, 'volume clamps to the fader ceiling');
  equal(channel?.pan, -1, 'pan clamps hard left');
  equal(channel?.reverbSend, 1, 'send clamps to 100%');
  equal(channel?.sidechainAmount, 0, 'sidechain clamps to zero');
  equal(channel?.mute, true, 'mute applies');
});

test('duplicating a track copies its content but not its arrangement slot', () => {
  const base = addTrackChannel(migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project, {
    role: 'brass',
    notes: [chordEvent(0, [55, 59, 62])],
  });
  const copied = duplicateTrackChannel(base, dynamicChannels(base)[0]?.id ?? '');
  equal(copied.tracks.length, 6, 'duplicate adds one channel');
  const copies = dynamicChannels(copied).filter((channel) => channel.name.includes('COPY'));
  equal(copies.length, 1, 'the copy is labelled');
  equal(copies[0]?.notes[0]?.pitch, [55, 59, 62], 'the chord travels with the copy');
});

/* ------------------------------------------------------------------ *
 * 1.1.3 — polyphony and durations
 * ------------------------------------------------------------------ */

test('one event can carry a four-note chord', () => {
  const chord = chordEvent(0, [60, 64, 67, 71], TICKS_PER_QUARTER, [0.9, 0.8, 0.7, 0.6]);
  equal(chord.pitch, [60, 64, 67, 71], 'C4 E4 G4 B4 in one event');
  equal(chord.velocity, [0.9, 0.8, 0.7, 0.6], 'per-note velocities preserved');
  equal(isChordEvent(chord), true, 'recognised as a chord');
  equal(chord.durationTicks, TICKS_PER_QUARTER, 'quarter-note duration');
});

test('note events normalise pitches, velocities and durations', () => {
  const event = createNoteEvent({
    tick: -240,
    pitch: [60, 60, 64.4, 200],
    velocity: 0.5,
    durationTicks: 0,
  });
  equal(event.tick, 3600, 'negative ticks wrap into the loop');
  equal(event.pitch, [60, 64, 127], 'pitches round, dedupe and clamp');
  equal(event.velocity, [0.5, 0.5, 0.5], 'one velocity per pitch');
  equal(event.durationTicks, TICKS_PER_STEP, 'durations never fall below a 16th');
  const long = createNoteEvent({ pitch: 48, durationTicks: TICKS_PER_QUARTER * 100 });
  equal(long.durationTicks, TICKS_PER_QUARTER * 64, 'durations clamp at 64 quarters');
});

test('migrated pad steps become sustained chords, not triggers', () => {
  const migrated = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const pad = migrated.tracks.find((channel) => channel.legacyTrackId === 'pad');
  const chord = pad?.notes.find((note) => note.tick === 0);
  ok(chord, 'the first pad chord exists');
  equal(chord?.pitch.length, 3, 'a plain pad hit is a triad');
  equal(noteEventEndTick(chord!) > (chord?.tick ?? 0) + TICKS_PER_STEP, true, 'the pad chord sustains beyond one step');
  const accented = pad?.notes.find((note) => note.tick === TICKS_PER_STEP * 6);
  equal(accented?.pitch.length, 4, 'an accented pad hit is a seventh chord');
});

test('gate lengths migrate to real note durations', () => {
  const migrated = migrateProject(V1_LOFI_FIXTURE, { now: NOW }).project;
  const bass = migrated.tracks.find((channel) => channel.legacyTrackId === 'bass808');
  const held = bass?.notes.find((note) => note.tick === 0);
  equal(held?.durationTicks, TICKS_PER_STEP * 3, 'a three-step 808 gate becomes three steps of duration');
  const glided = bass?.notes.find((note) => note.tick === TICKS_PER_STEP * 12);
  equal(glided?.glide, true, 'portamento flags travel with the event');
});

test('dynamic chords survive reload and remain polyphonic', () => {
  const withChoir = addTrackChannel(migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project, {
    role: 'choir',
    notes: [chordEvent(0, [57, 60, 64, 69], TICKS_PER_QUARTER * 4)],
  });
  const reloaded = migrateProject(withChoir, { now: NOW }).project;
  const choir = reloaded.tracks.find((channel) => channel.role === 'choir' && !channel.legacyTrackId);
  equal(choir?.notes[0]?.pitch, [57, 60, 64, 69], 'four-note chord survives save + reload');
  equal(choir?.notes[0]?.durationTicks, TICKS_PER_QUARTER * 4, 'sustained duration survives reload');
});

test('adding a note keeps a channel polyphonic', () => {
  const base = addTrackChannel(migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project, {
    role: 'keys',
  });
  const id = dynamicChannels(base)[0]?.id ?? '';
  const withChord = addNoteToChannel(base, id, chordEvent(0, [60, 64, 67]));
  const channel = withChord.tracks.find((entry) => entry.id === id);
  equal(channel?.notes.length, 1, 'one chord event, not three notes');
  equal(channel?.notes[0]?.pitch.length, 3, 'all three pitches live in that event');
});

/* ------------------------------------------------------------------ *
 * 1.1.4 — musical configuration
 * ------------------------------------------------------------------ */

test('time-signature maths covers 4/4, 3/4 and 6/8 and stays extensible', () => {
  equal(ticksPerBar('4/4'), 3840, '4/4 is 16 sixteenths');
  equal(ticksPerBar('3/4'), 2880, '3/4 is 12 sixteenths');
  equal(ticksPerBar('6/8'), 2880, '6/8 is 12 sixteenths');
  equal(stepsPerBar('4/4'), 16, '4/4 step grid');
  equal(stepsPerBar('3/4'), 12, '3/4 step grid');
  equal(stepsPerBar('6/8'), 12, '6/8 step grid');
  equal(ticksPerBar({ numerator: 5, denominator: 4 }), 4800, 'an arbitrary meter needs no new type');
  equal(barDurationSec('4/4', 120), 2, '4/4 at 120 BPM is two seconds');
  equal(barDurationSec('3/4', 120), 1.5, '3/4 at 120 BPM is 1.5 seconds');
  equal(barDurationSec('6/8', 120), 1.5, '6/8 at 120 BPM is 1.5 seconds');
});

test('time signature lives in the project document and survives migration', () => {
  const base = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const waltz: UniversalProject = {
    ...base,
    musical: { ...base.musical, timeSignature: '3/4', key: 'D' },
    acoustics: ACOUSTIC_SPACES.hall,
  };
  const reloaded = migrateProject(waltz, { now: NOW }).project;
  equal(reloaded.musical.timeSignature, '3/4', 'meter preserved by schema 2');
  equal(reloaded.musical.key, 'D', 'key preserved');
  equal(reloaded.acoustics.id, 'hall', 'acoustic space preserved');
  equal(projectToLegacy(reloaded).sections.length, 4, '1.0 projection still renders the arrangement');
});

test('musical keys are derived from the four 1.0 scales', () => {
  equal(SCALE_TONIC.D_phrygian, 'D', 'D phrygian tonic');
  equal(SCALE_TONIC.F_minor, 'F', 'F minor tonic');
  equal(SCALE_TONIC.A_dorian, 'A', 'A dorian tonic');
  equal(SCALE_TONIC.C_minor_pentatonic, 'C', 'C minor pentatonic tonic');
});

/* ------------------------------------------------------------------ *
 * 1.1.5/1.1.6 — persistence, projection, audibility
 * ------------------------------------------------------------------ */

test('deck edits sync back without losing dynamic tracks or the meter', () => {
  const base = addTrackChannel(
    {
      ...migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project,
      musical: { ...migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project.musical, timeSignature: '6/8' },
    },
    { role: 'strings', notes: [chordEvent(0, [60, 64, 67])] },
  );
  const editedLegacy = projectToLegacy(base);
  editedLegacy.bpm = 150;
  editedLegacy.scale = 'F_minor';
  editedLegacy.sections[0] = { ...editedLegacy.sections[0]!, name: 'NEW INTRO', bars: 2 };

  const synced = syncUniversalFromLegacy(base, editedLegacy, { now: NOW + 1 });
  equal(synced.musical.bpm, 150, 'tempo syncs');
  equal(synced.musical.scale, 'F_minor', 'scale syncs');
  equal(synced.musical.key, 'F', 'key follows the scale');
  equal(synced.musical.timeSignature, '6/8', 'meter is not flattened to 4/4');
  equal(synced.sections[0]?.name, 'NEW INTRO', 'section edits sync');
  equal(synced.tracks.length, 5, 'the dynamic strings track is preserved');
  equal(dynamicChannels(synced).length, 1, 'dynamic track is still dynamic');
  equal(synced.sections[1]?.activeTrackIds.includes(dynamicChannels(synced)[0]?.id ?? ''), true, 'the dynamic track stays arranged');
  equal(projectToLegacy(synced).bpm, 150, 'projection reflects the edit');
});

test('mixer channel state reads back from the universal channels', () => {
  const base = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const withMix = syncUniversalFromLegacy(base, projectToLegacy(base), {
    channels: {
      drums: { volume: 0.55, pan: -0.2 },
      bass808: { volume: 1.1, pan: 0 },
      hook: { volume: 0.8, pan: 0.3 },
      pad: { volume: 0.7, pan: 0 },
    },
    now: NOW,
  });
  const mix = channelMixFromUniversal(withMix);
  equal(mix.drums, { volume: 0.55, pan: -0.2 }, 'drum fader and pan persisted on the channel');
  equal(mix.hook, { volume: 0.8, pan: 0.3 }, 'hook fader and pan persisted');
});

test('mute, solo and section membership decide audibility', () => {
  const base = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const mute = updateTrackChannel(base, 'channel-hook', { mute: true });
  equal(isChannelAudible(mute, 'channel-hook', ['channel-hook']), false, 'mute silences a channel');
  equal(isChannelAudible(base, 'channel-hook', ['channel-pad']), false, 'a section can omit a channel');
  equal(isChannelAudible(base, 'channel-hook', ['channel-hook']), true, 'otherwise the channel is audible');

  const solo = updateTrackChannel(base, 'channel-hook', { solo: true });
  equal(isChannelAudible(solo, 'channel-pad', ['channel-pad']), false, 'solo mutes the others');
  equal(isChannelAudible(solo, 'channel-hook', ['channel-hook']), true, 'solo keeps itself');
});

test('stable track ids never change across edits, reload and duplicate', () => {
  const base = addTrackChannel(migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project, {
    role: 'world',
  });
  const id = dynamicChannels(base)[0]?.id ?? '';
  const renamed = updateTrackChannel(base, id, { name: 'SITAR' });
  equal(dynamicChannels(renamed)[0]?.id, id, 'rename keeps the id');
  const faded = updateTrackChannel(renamed, id, { volume: 0.4 });
  equal(dynamicChannels(faded)[0]?.id, id, 'fader move keeps the id');
  equal(dynamicChannels(migrateProject(faded, { now: NOW }).project)[0]?.id, id, 'reload keeps the id');
});

test('a channel created explicitly for a role reports its defaults', () => {
  const base = migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project;
  const channel = createTrackChannel(base, { role: 'bass' });
  equal(channel.category, 'bass', 'bass category');
  equal(channel.instrumentSettings.backend, 'procedural', 'procedural DSP until 1.2');
  equal(channel.instrumentSettings.voice, 'titan808', 'bass uses the 808 voice');
  equal(isChannelAudible({ tracks: [...base.tracks, channel] }, channel.id, [channel.id]), true, 'new channel is audible');
});

test('1.0 projection never emits anything but the four fixed lanes', () => {
  const base = addTrackChannel(addTrackChannel(migrateProject(V1_PHONK_FIXTURE, { now: NOW }).project, { role: 'choir' }), {
    role: 'brass',
  });
  const legacy = projectToLegacy(base);
  equal(Object.keys(legacy.tracks).sort(), ['bass808', 'drums', 'hook', 'pad'], 'projection keys');
  for (const key of Object.keys(legacy.tracks)) {
    equal(legacy.tracks[key as 'drums'].length, 16, `${key} stays a 16-step lane`);
  }
  equal(legacy, V1_PHONK_FIXTURE as never, 'dynamic tracks never leak into the four 1.0 lanes');
  equal(deepEqual(legacy.tracks.bass808, V1_PHONK_FIXTURE.tracks.bass808 as never), true, 'bass lane still exact');
});

void run();
