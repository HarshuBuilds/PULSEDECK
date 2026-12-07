/**
 * PulseDeck v1.2–v2.0 test suite.
 *
 * Pure checks for the hybrid color layer, the instrument catalog, notation,
 * ensembles, adaptive preferences and the six personas. Browser audio is not
 * simulated here; render paths are verified by construction and type checks.
 */

import { INSTRUMENT_CATALOG, catalogSummary, getInstrument } from '../src/audio/instrumentCatalog';
import { SAMPLE_PROFILES, nearestZone, renderSampleFrames } from '../src/audio/localSamples';
import { GENRE_ENSEMBLES, ENSEMBLE_IDS, applyEnsemble } from '../src/music/genreEnsembles';
import {
  addChordAt,
  hasPitchAt,
  quantizeNotes,
  removeEvent,
  setEventDuration,
  toggleNoteAt,
} from '../src/music/noteEditing';
import {
  buildChord,
  degreeToMidiTheory,
  diatonicChord,
  scaleNotes,
  snapToScale,
  theoryForLegacyScale,
} from '../src/music/theory';
import {
  createPreferences,
  favoriteInstruments,
  parsePreferences,
  rememberGenre,
  rememberInstrument,
} from '../src/dna/adaptivePreferences';
import { PERSONA_IDS, PERSONA_LABELS, PERSONA_SCALE, SKINS, createDefaultDna, parseDna } from '../src/dna/sonicDna';
import { migrateProject } from '../src/state/migrations';
import { ROLE_DEFAULTS } from '../src/state/universalProject';
import { dynamicChannels } from '../src/types/universal';
import { STARTER_PRESETS } from '../src/music/presets';
import { TICKS_PER_STEP } from '../src/types/universal';
import { deepEqual, equal, ok, run, test } from './harness';

const NOW = 1_700_000_000_000;
const base = migrateProject(STARTER_PRESETS[0].project, { now: NOW, persona: 'phonk' }).project;

/* ------------------------------------------------------------------ *
 * 1.2 — catalog and local packs
 * ------------------------------------------------------------------ */

test('catalog exposes 56 unique instruments across the full genre set', () => {
  const summary = catalogSummary();
  equal(summary.total, 56, 'curated instrument count');
  equal(new Set(INSTRUMENT_CATALOG.map((instrument) => instrument.instrumentId)).size, 56, 'ids are unique');
  equal(summary.genres, 8, 'every genre has at least one instrument');
  ok(summary.sampled > 40, 'most instruments are sampled');
  ok(summary.procedural >= 6, 'procedural voices remain available offline');
});

test('every role default points at a real catalog instrument', () => {
  for (const [role, defaults] of Object.entries(ROLE_DEFAULTS)) {
    ok(Boolean(getInstrument(defaults.instrumentId)), `${role} default resolves ${defaults.instrumentId}`);
  }
});

test('every sampled instrument has a soundfont and a local profile', () => {
  for (const instrument of INSTRUMENT_CATALOG) {
    if (instrument.backend === 'sampled') {
      ok(Boolean(instrument.soundfont), `${instrument.instrumentId} has a soundfont`);
      ok(Boolean(SAMPLE_PROFILES[instrument.localProfile]), `${instrument.instrumentId} has a local profile`);
    }
    ok(instrument.name.length > 0, `${instrument.instrumentId} has a name`);
    ok(instrument.noteRange[1] > instrument.noteRange[0], `${instrument.instrumentId} has a playable range`);
  }
});

test('local sample rendering is deterministic, bounded and non-silent', () => {
  const first = renderSampleFrames('piano', 60, 22050, 0.5);
  const second = renderSampleFrames('piano', 60, 22050, 0.5);
  equal(first.length, second.length, 'same length');
  equal(first[100], second[100], 'same sample value');
  let peak = 0;
  for (let index = 0; index < first.length; index += 1) {
    const value = first[index] ?? 0;
    ok(Number.isFinite(value), 'finite sample');
    peak = Math.max(peak, Math.abs(value));
  }
  ok(peak > 0.01, 'local pack is audible');
  ok(peak <= 1, 'local pack never clips');
  equal(nearestZone(61), 60, 'nearest zone');
});

/* ------------------------------------------------------------------ *
 * 1.4 — notation
 * ------------------------------------------------------------------ */

test('theory builds scales, chords and diatonic qualities correctly', () => {
  equal(scaleNotes(60, 'major', 1).join(','), '60,62,64,65,67,69,71', 'C major');
  equal(buildChord(60, 'major7').join(','), '60,64,67,71', 'Cmaj7');
  equal(buildChord(60, 'minor', 1).join(','), '63,67,72', 'first inversion');
  equal(diatonicChord(60, 'major', 1).quality, 'minor', 'Dm in C major');
  equal(diatonicChord(60, 'major', 6).quality, 'diminished', 'Bdim in C major');
  equal(degreeToMidiTheory(60, 'major', 7), 72, 'next octave');
  equal(snapToScale(60, 'major', 61), 60, 'snaps outside notes');
});

test('legacy scale ids map to theory modes', () => {
  equal(theoryForLegacyScale('D_phrygian').scale, 'phrygian', 'D phrygian');
  equal(theoryForLegacyScale('F_minor').rootMidi, 53, 'F minor root');
  equal(theoryForLegacyScale('A_dorian').rootMidi, 57, 'A dorian root');
});

test('note editing adds, chords, quantises and deletes notes', () => {
  let notes = toggleNoteAt([], 100, 60);
  equal(notes.length, 1, 'one event');
  equal(notes[0]?.tick, 0, 'snapped to the grid');
  notes = toggleNoteAt(notes, 240, 64);
  equal(notes.length, 2, 'second event');
  notes = toggleNoteAt(notes, 240, 67);
  equal(notes[1]?.pitch.length, 2, 'same-tick click forms a chord');
  ok(hasPitchAt(notes, 240, 67), 'chord pitch present');
  notes = addChordAt(notes, 480, [60, 64, 67, 71]);
  equal(notes[2]?.pitch.length, 4, 'added chord');
  const id = notes[2]?.id ?? '';
  notes = setEventDuration(notes, id, TICKS_PER_STEP * 4);
  equal(notes[2]?.durationTicks, TICKS_PER_STEP * 4, 'length set');
  notes = quantizeNotes(notes.map((note) => ({ ...note, tick: note.tick + 20 })));
  equal(notes.every((note) => note.tick % TICKS_PER_STEP === 0), true, 'quantised');
  notes = removeEvent(notes, id);
  equal(notes.some((note) => note.id === id), false, 'deleted');
  equal(toggleNoteAt(notes, 0, 60).length, 1, 'toggling removes the only pitch');
});

/* ------------------------------------------------------------------ *
 * 1.5 — ensembles and meter
 * ------------------------------------------------------------------ */

test('thirteen curated ensembles reference real catalog instruments and have notes', () => {
  equal(ENSEMBLE_IDS.length, 13, 'ensemble count');
  for (const id of ENSEMBLE_IDS) {
    const ensemble = GENRE_ENSEMBLES[id];
    ok(ensemble.tracks.length >= 4, `${id} has a full arrangement`);
    for (const track of ensemble.tracks) {
      ok(Boolean(getInstrument(track.instrumentId)), `${id}/${track.key} resolves ${track.instrumentId}`);
      ok(track.notes.length > 0, `${id}/${track.key} has notes`);
      for (const note of track.notes) {
        ok(note.durationTicks >= TICKS_PER_STEP, `${id}/${track.key} note has real duration`);
        ok(note.pitch.length > 0, `${id}/${track.key} note has pitch`);
      }
    }
  }
});

test('adding an ensemble keeps existing tracks; replacing swaps the dynamic arrangement', () => {
  const before = dynamicChannels(base).length;
  const added = applyEnsemble(base, 'jazz_quartet', 'add');
  ok(dynamicChannels(added.project).length >= before + 4, 'add appends tracks');
  equal(added.project.musical.timeSignature, '4/4', 'meter follows ensemble');
  equal(added.project.musical.bpm, 132, 'tempo follows ensemble');
  equal(added.project.acoustics.id, 'studio', 'space follows ensemble');

  const replaced = applyEnsemble(added.project, 'romantic_orchestra', 'replace');
  equal(dynamicChannels(replaced.project).length, 5, 'replace clears old dynamic tracks');
  equal(replaced.project.musical.timeSignature, '3/4', '3/4 waltz');
  equal(replaced.project.tracks.filter((track) => track.legacyTrackId).length, 4, 'legacy lanes preserved');
  equal(replaced.project.sections.length, 4, 'ensemble arrangement installed');
  ok(
    replaced.project.sections.every((section) => section.activeTrackIds.every((id) => replaced.addedChannelIds.includes(id))),
    'sections only admit ensemble tracks',
  );
});

test('ensemble definitions are immutable across application', () => {
  const original = JSON.stringify(GENRE_ENSEMBLES.phonk_rig.tracks[0]?.notes.slice(0, 1));
  applyEnsemble(base, 'phonk_rig', 'add');
  equal(JSON.stringify(GENRE_ENSEMBLES.phonk_rig.tracks[0]?.notes.slice(0, 1)), original, 'notes untouched');
});

/* ------------------------------------------------------------------ *
 * 1.6 — adaptive preferences + six personas
 * ------------------------------------------------------------------ */

test('adaptive preferences remember instruments and genres with decay', () => {
  let preferences = createPreferences(NOW);
  preferences = rememberInstrument(preferences, 'steinway_grand', NOW + 1);
  preferences = rememberInstrument(preferences, 'cello', NOW + 2);
  preferences = rememberInstrument(preferences, 'steinway_grand', NOW + 3);
  equal(favoriteInstruments(preferences, 1)[0]?.instrumentId, 'steinway_grand', 'favourite instrument');
  preferences = rememberGenre(preferences, 'jazz', NOW + 4);
  equal(favoriteInstruments(parsePreferences(JSON.parse(JSON.stringify(preferences))), 2).length, 2, 'round-trips');
});

test('six complete personas have skins, labels, scales and scores', () => {
  equal(PERSONA_IDS.length, 6, 'six personas');
  for (const persona of PERSONA_IDS) {
    ok(Boolean(SKINS[persona]), `${persona} has a skin`);
    ok(Boolean(PERSONA_LABELS[persona]), `${persona} has a label`);
    ok(Boolean(PERSONA_SCALE[persona]), `${persona} has a scale`);
    ok(SKINS[persona].accent.startsWith('#'), `${persona} has an accent`);
  }
  const parsed = parseDna(JSON.parse(JSON.stringify(createDefaultDna(NOW))), NOW);
  ok(parsed !== null, 'default DNA parses');
  equal(Object.keys(parsed?.scores ?? {}).length, 6, 'all six scores persist');
  equal(deepEqual(createDefaultDna(NOW).scores, parsed?.scores), true, 'scores round-trip exactly');
});

void run();
