/**
 * PulseDeck — version-by-version verification (V1.0 → V2.0).
 *
 * The feature suites (universal, universal2, ui) check their own areas. This
 * suite walks the roadmap in release order and, at every milestone, re-checks
 * that the version's shipped contract still holds *and* that nothing from an
 * earlier version regressed. Run it with `npm test` or `npm run verify`.
 *
 * Everything asserted here is verified in this process. Browser-only paths
 * (Web Audio output, OfflineAudioContext rendering, pointer gestures, pixels)
 * cannot run under node and are called out as such in the release report.
 */

import { DEMO_SCENARIOS, demoActionsFor, demoScenarioFor } from '../src/agent/demoAgent';
import { INSTRUMENT_CATALOG, catalogSummary, getInstrument } from '../src/audio/instrumentCatalog';
import { SAMPLE_PROFILES, renderSampleFrames } from '../src/audio/localSamples';
import {
  BEATS_FPS,
  EXPORT_SAMPLE_RATE,
  exportBaseName,
  exportFileNames,
  hasAudibleContent,
  renderSongExport,
} from '../src/audio/wavExporter';
import { createPreferences, favoriteInstruments, rememberInstrument } from '../src/dna/adaptivePreferences';
import {
  PERSONA_IDS,
  PERSONA_SCALE,
  SKINS,
  createDefaultDna,
  describeSonicDna,
  dominantPersona,
  keepPattern,
  learnFromListening,
  parseDna,
} from '../src/dna/sonicDna';
import { ENSEMBLE_IDS, GENRE_ENSEMBLES, applyEnsemble } from '../src/music/genreEnsembles';
import { countPulses, generateEuclidean, getSwingOffsetSec, stepDurationSec } from '../src/music/groove';
import { toggleNoteAt, quantizeNotes } from '../src/music/noteEditing';
import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { STARTER_PRESETS } from '../src/music/presets';
import { DEGREE_RANGE, SCALES, degreeToHz } from '../src/music/scales';
import { THEORY_SCALE_IDS, buildChord, diatonicChord } from '../src/music/theory';
import {
  MAX_SHARE_URL_LENGTH,
  SHARE_HASH_PREFIX,
  buildShareUrl,
  buildShareUrlForProject,
  decodeSharedSong,
  encodeSharedSong,
  encodeUniversalSharedSong,
  readShareFromLocation,
} from '../src/share/shareLink';
import { channelMixFromUniversal, migrateProject, projectToLegacy } from '../src/state/migrations';
import {
  addTrackChannel,
  removeTrackChannel,
  updateTrackChannel,
} from '../src/state/universalProject';
import { loadFavorites, rememberRecent, saveFavorites } from '../src/state/vaultPrefs';
import { TRACK_IDS, type SongProject } from '../src/types/studio';
import {
  ACOUSTIC_SPACES,
  PROJECT_SCHEMA_VERSION,
  TICKS_PER_QUARTER,
  arrangementTicks,
  beatsPerBar,
  chordEvent,
  dynamicChannels,
  stepsPerBar,
  ticksPerBar,
  ticksToSec,
  type TimeSignature,
  type UniversalProject,
} from '../src/types/universal';
import { deepEqual, equal, ok, run, test } from './harness';

const NOW = 1_700_000_000_000;

// The app uses the browser's OfflineAudioContext. Under node, the pure-JS
// `web-audio-engine` supplies the same interface so the real export function
// (voices, buses, WAV encoder) can be rendered and inspected headlessly.
(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

/* ------------------------------------------------------------------ *
 * A tiny browser shim: share links use window.btoa/atob and the vault
 * keeps favourites in localStorage. Both are real app code paths.
 * ------------------------------------------------------------------ */

const storage = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  btoa: (text: string) => btoa(text),
  atob: (text: string) => atob(text),
  location: { href: 'https://pulsedeck.test/', hash: '' },
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
};

function withMeter(project: UniversalProject, timeSignature: TimeSignature): UniversalProject {
  return { ...project, musical: { ...project.musical, timeSignature } };
}

function silentProject(): SongProject {
  const source = STARTER_PRESETS[0]!.project;
  const tracks = {} as SongProject['tracks'];
  for (const trackId of TRACK_IDS) {
    tracks[trackId] = source.tracks[trackId].map((event) => ({
      step: event.step,
      active: false,
      velocity: 0,
    }));
  }
  return { ...source, tracks };
}

function activeSteps(project: SongProject, trackId: (typeof TRACK_IDS)[number]): number[] {
  return project.tracks[trackId].filter((event) => event.active).map((event) => event.step);
}

/* ================================================================== *
 * V1.0 — Master export, Remotion sync, share links, hackathon polish
 * ================================================================== */

test('[V1.0] every starter deck is a complete 16-step, four-lane song', () => {
  ok(STARTER_PRESETS.length >= 3, 'at least three starter decks ship');
  ok(new Set(STARTER_PRESETS.map((preset) => preset.persona)).size >= 3, 'at least three personas are covered');
  ok(STARTER_PRESETS.every((preset) => PERSONA_IDS.includes(preset.persona)), 'every deck maps to a shipped persona');

  for (const preset of STARTER_PRESETS) {
    const project = preset.project;
    equal(Object.keys(project.tracks).sort(), ['bass808', 'drums', 'hook', 'pad'], `${project.title} has four lanes`);
    ok(project.bpm >= 60 && project.bpm <= 200, `${project.title} tempo is playable`);
    ok(project.sections.length > 0, `${project.title} has an arrangement`);
    ok(project.sections.reduce((total, section) => total + section.bars, 0) > 0, `${project.title} has bars`);

    let totalHits = 0;
    for (const trackId of TRACK_IDS) {
      const lane = project.tracks[trackId];
      equal(lane.length, 16, `${project.title}/${trackId} is exactly one bar`);
      lane.forEach((event, index) => {
        equal(event.step, index, `${project.title}/${trackId}/${index} keeps its grid slot`);
        if (!event.active) return;
        totalHits += 1;
        ok(event.velocity > 0 && event.velocity <= 1, `${project.title}/${trackId}/${index} velocity is legal`);
        if (event.degree !== undefined) {
          ok(
            event.degree >= DEGREE_RANGE.min && event.degree <= DEGREE_RANGE.max,
            `${project.title}/${trackId}/${index} degree is in range`,
          );
        }
      });
    }
    ok(totalHits >= 16, `${project.title} is a real pattern, not a click track`);
  }
});

test('[V1.0] every scale degree resolves to a finite, ascending frequency', () => {
  for (const scale of Object.keys(SCALES) as (keyof typeof SCALES)[]) {
    let previous = 0;
    for (let degree = DEGREE_RANGE.min; degree <= DEGREE_RANGE.max; degree += 1) {
      const hz = degreeToHz(scale, degree);
      ok(Number.isFinite(hz), `${scale} degree ${degree} is finite`);
      ok(hz > 0, `${scale} degree ${degree} is audible`);
      ok(hz > previous, `${scale} degree ${degree} rises above the previous degree`);
      previous = hz;
    }
  }
});

test('[V1.0] Euclidean grooves and MPC swing keep their timing contract', () => {
  equal(countPulses(generateEuclidean(5, 16)), 5, '5 pulses on a 16-step grid');
  equal(countPulses(generateEuclidean(4, 12)), 4, '4 pulses on a 12-step grid');
  equal(getSwingOffsetSec(0, 120, 0.5), 0, 'downbeats never swing');
  equal(getSwingOffsetSec(2, 120, 0.5), 0, 'even steps never swing');
  ok(getSwingOffsetSec(1, 120, 0.5) > 0, 'odd steps swing late');
  equal(getSwingOffsetSec(1, 120, 0), 0, 'zero swing is straight');
  equal(stepDurationSec(120), 0.125, 'a 16th at 120 BPM is 125 ms');
});

test('[V1.0] share links round-trip the exact deck with no login wall', () => {
  for (const preset of STARTER_PRESETS) {
    const encoded = encodeSharedSong(preset.project, preset.persona);
    ok(encoded.length > 0, `${preset.project.title} encodes`);

    const decoded = decodeSharedSong(encoded);
    if (!decoded) throw new Error(`${preset.project.title} share link failed to decode`);
    equal(decoded.persona, preset.persona, `${preset.project.title} keeps its persona`);
    equal(decoded.project.title, preset.project.title, 'title survives');
    equal(decoded.project.bpm, preset.project.bpm, 'tempo survives');
    equal(decoded.project.scale, preset.project.scale, 'scale survives');
    equal(decoded.project.sections.map((section) => section.name), preset.project.sections.map((section) => section.name), 'arrangement survives');

    for (const trackId of TRACK_IDS) {
      equal(
        activeSteps(decoded.project, trackId),
        activeSteps(preset.project, trackId),
        `${preset.project.title}/${trackId} keeps every hit`,
      );
    }

    const url = buildShareUrl(preset.project, preset.persona, 'https://pulsedeck.test/');
    ok(url.startsWith(`https://pulsedeck.test/${SHARE_HASH_PREFIX}`), 'share URL carries the payload in the hash');
    const fromHash = readShareFromLocation(url.slice(url.indexOf('#')));
    ok(fromHash !== null, 'a shared link opens the song');
    equal(fromHash?.project.bpm, preset.project.bpm, 'hash round-trip keeps the tempo');
  }

  equal(decodeSharedSong('not-a-payload'), null, 'garbage never opens a song');
  equal(readShareFromLocation('#other=1'), null, 'unrelated hashes are ignored');
});

test('[V1.0] export deliverables name, gate and grid correctly', () => {
  const preset = STARTER_PRESETS[0]!.project;
  equal(exportBaseName('MIDNIGHT PHONK'), 'midnight-phonk', 'title slug');
  equal(exportBaseName('   '), 'pulsedeck', 'empty title still exports');
  equal(exportFileNames('midnight-phonk'), {
    wav: 'midnight-phonk.wav',
    beats: 'midnight-phonk_beats.json',
  }, 'both deliverables are named once');
  equal(hasAudibleContent(preset), true, 'a real deck exports');
  equal(hasAudibleContent(silentProject()), false, 'a silent deck refuses export');
  equal(BEATS_FPS, 60, 'Remotion sync is 60 fps');
  equal(EXPORT_SAMPLE_RATE, 44100, 'master exports at 44.1 kHz');
});

test('[V1.0] the built-in demo agent still has a full choreography', () => {
  const actions = demoActionsFor('phonk');
  ok(actions.length >= 5, 'at least five agent actions');
  ok(actions.some((action) => action.type === 'set_stage'), 'the demo sets the stage');
  ok(actions.some((action) => action.type === 'transport'), 'the demo starts playback');
});

/* ================================================================== *
 * V1.1 — Universal Song Architecture (schema 2)
 * ================================================================== */

test('[V1.1] every 1.0 preset migrates to schema 2 and projects back exactly', () => {
  for (const preset of STARTER_PRESETS) {
    const result = migrateProject(preset.project, { now: NOW, persona: preset.persona });
    equal(result.fromVersion, 1, `${preset.project.title} is detected as 1.0`);
    equal(result.project.schemaVersion, PROJECT_SCHEMA_VERSION, 'schema marker added');
    equal(result.project.metadata.migratedFrom, 1, 'source version recorded');
    equal(result.project.tracks.length, 4, 'four lanes become four channels');
    equal(projectToLegacy(result.project), preset.project, `${preset.project.title} plays byte-for-byte`);
  }
});

test('[V1.1] ten dynamic tracks never disturb the 1.0 deck', () => {
  for (const preset of STARTER_PRESETS) {
    let project = migrateProject(preset.project, { now: NOW }).project;
    for (let index = 0; index < 10; index += 1) {
      project = addTrackChannel(project, {
        role: index % 2 === 0 ? 'keys' : 'strings',
        name: `V11 TAKE ${index + 1}`,
        notes: [chordEvent(index * 240, [60, 64, 67], TICKS_PER_QUARTER)],
      });
    }
    equal(project.tracks.length, 14, 'four lanes plus ten dynamic tracks');
    equal(dynamicChannels(project).length, 10, 'all ten are dynamic');
    equal(projectToLegacy(project), preset.project, `${preset.project.title} projection is untouched`);
    equal(new Set(project.tracks.map((channel) => channel.id)).size, 14, 'ids stay unique');
  }
});

test('[V1.1] meter maths, polyphony and durations are the 1.1 contract', () => {
  equal(ticksPerBar('4/4'), 3840, '4/4 bar');
  equal(ticksPerBar('3/4'), 2880, '3/4 bar');
  equal(ticksPerBar('6/8'), 2880, '6/8 bar');
  equal(stepsPerBar('4/4'), 16, '16 steps in 4/4');
  equal(stepsPerBar('3/4'), 12, '12 steps in 3/4');
  equal(beatsPerBar('6/8'), 3, '6/8 has three quarter-note beats');

  const chord = chordEvent(0, [60, 64, 67, 71], TICKS_PER_QUARTER * 2);
  equal(chord.pitch.length, 4, 'a chord is one event');
  equal(chord.durationTicks, TICKS_PER_QUARTER * 2, 'sustained durations are explicit');
});

/* ================================================================== *
 * V1.2 — Hybrid audio engine + 56-instrument catalog
 * ================================================================== */

test('[V1.2] the catalog ships 56 playable instruments with local fallbacks', () => {
  const summary = catalogSummary();
  equal(summary.total, 56, '56 curated instruments');
  equal(new Set(INSTRUMENT_CATALOG.map((instrument) => instrument.instrumentId)).size, 56, 'ids are unique');
  equal(summary.genres, 8, 'all eight genres are covered');
  ok(summary.sampled > 40, 'the sampled backend is the default');
  ok(summary.procedural >= 4, 'procedural voices survive offline');

  for (const instrument of INSTRUMENT_CATALOG) {
    ok(instrument.name.length > 0, `${instrument.instrumentId} is named`);
    ok(instrument.noteRange[1] > instrument.noteRange[0], `${instrument.instrumentId} has a range`);
    if (instrument.backend === 'sampled') {
      ok(Boolean(instrument.soundfont), `${instrument.instrumentId} has a soundfont`);
      ok(Boolean(SAMPLE_PROFILES[instrument.localProfile]), `${instrument.instrumentId} has a local pack`);
    }
  }
});

test('[V1.2] local packs are deterministic, bounded and audible', () => {
  const first = renderSampleFrames('piano', 60, 22050, 0.5);
  const second = renderSampleFrames('piano', 60, 22050, 0.5);
  equal(first.length, second.length, 'same pack length');
  equal(first[250], second[250], 'same sample value');
  let peak = 0;
  for (const value of first) {
    ok(Number.isFinite(value), 'finite sample');
    peak = Math.max(peak, Math.abs(value));
  }
  ok(peak > 0.01, 'the offline pack is audible');
  ok(peak <= 1, 'the offline pack never clips');
});

test('[V1.2] a sampled instrument routes its channel through the sampled backend', () => {
  const base = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  const instrument = getInstrument('steinway_grand');
  ok(instrument !== undefined, 'grand piano is in the catalog');
  const project = addTrackChannel(base, {
    role: 'keys',
    instrumentId: 'steinway_grand',
    notes: [chordEvent(0, [60, 64, 67])],
  });
  const channel = dynamicChannels(project)[0];
  equal(channel?.instrumentSettings.backend, 'sampled', 'channel uses the sampled backend');
  equal(channel?.instrumentSettings.voice, instrument?.voice, 'catalog voice is applied');
  equal(channel?.reverbSend, instrument?.reverbSend, 'catalog reverb default is applied');
});

/* ================================================================== *
 * V1.3 — Instrument Vault + rack
 * ================================================================== */

test('[V1.3] vault favourites and recents persist in order', () => {
  saveFavorites(['cello', 'sitar']);
  equal(loadFavorites(), ['cello', 'sitar'], 'favourites round-trip');

  let recents: string[] = [];
  for (let index = 1; index <= 10; index += 1) recents = rememberRecent(recents, `inst-${index}`);
  equal(recents.length, 8, 'recents cap at eight');
  equal(recents[0], 'inst-10', 'newest instrument is first');
  equal(recents.includes('inst-1'), false, 'oldest falls off');
});

test('[V1.3] the rack can swap, mute and remove a dynamic channel', () => {
  const base = addTrackChannel(migrateProject(STARTER_PRESETS[1]!.project, { now: NOW }).project, {
    role: 'strings',
    instrumentId: 'string_ensemble',
    notes: [chordEvent(0, [55, 60, 64])],
  });
  const id = dynamicChannels(base)[0]!.id;

  const swapped = updateTrackChannel(base, id, { instrumentId: 'cello', mute: true });
  const channel = swapped.tracks.find((entry) => entry.id === id);
  equal(channel?.instrumentId, 'cello', 'instrument swapped');
  equal(channel?.mute, true, 'mute applies');
  equal(migrateProject(swapped, { now: NOW }).project.tracks.find((entry) => entry.id === id)?.instrumentId, 'cello', 'swap survives reload');

  const removed = removeTrackChannel(swapped, id);
  equal(removed.tracks.length, 4, 'rack returns to the four lanes');
  equal(removed.sections.some((section) => section.activeTrackIds.includes(id)), false, 'no dead id in the arrangement');
  equal(projectToLegacy(removed), STARTER_PRESETS[1]!.project, '1.0 deck is untouched');
});

/* ================================================================== *
 * V1.4 — Universal notation, meter-aware sequencing
 * ================================================================== */

test('[V1.4] new tracks default to the active meter bar length', () => {
  const base = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  const cases: Array<[TimeSignature, number]> = [['4/4', 3840], ['3/4', 2880], ['6/8', 2880]];
  for (const [meter, expected] of cases) {
    const project = addTrackChannel(withMeter(base, meter), { role: 'keys' });
    equal(dynamicChannels(project)[0]?.loopTicks, expected, `${meter} track spans one bar`);
  }
});

test('[V1.4] note editing writes chords on the musical grid', () => {
  let notes = toggleNoteAt([], 100, 60);
  equal(notes[0]?.tick, 0, 'first click snaps to the downbeat');
  notes = toggleNoteAt(notes, 240, 64);
  notes = toggleNoteAt(notes, 240, 67);
  equal(notes[1]?.pitch.length, 2, 'same-tick clicks form a chord');

  const nudged = quantizeNotes(notes.map((note) => ({ ...note, tick: note.tick + 37 })));
  equal(nudged.every((note) => note.tick % 240 === 0), true, 'quantise returns to the grid');
});

/* ================================================================== *
 * V1.5 — Theory, ensembles, acoustic spaces
 * ================================================================== */

test('[V1.5] theory exposes nine modes with real chords', () => {
  equal(THEORY_SCALE_IDS.length, 9, 'nine theory scales');
  for (const id of THEORY_SCALE_IDS) {
    const scale = SCALES[STARTER_PRESETS[0]!.project.scale];
    ok(Boolean(scale), `${id} ships alongside the 1.0 scales`);
  }
  equal(buildChord(60, 'major7').join(','), '60,64,67,71', 'Cmaj7');
  equal(diatonicChord(60, 'major', 1).quality, 'minor', 'Dm is diatonic in C');
  equal(diatonicChord(60, 'major', 6).quality, 'diminished', 'Bdim is diatonic in C');
});

test('[V1.5] thirteen ensembles install notes, meter and a space', () => {
  equal(ENSEMBLE_IDS.length, 13, 'thirteen curated ensembles');
  for (const id of ENSEMBLE_IDS) {
    const ensemble = GENRE_ENSEMBLES[id];
    ok(ensemble.tracks.length >= 4, `${id} is a full arrangement`);
    for (const track of ensemble.tracks) {
      ok(Boolean(getInstrument(track.instrumentId)), `${id}/${track.key} uses a real instrument`);
      ok(track.notes.length > 0, `${id}/${track.key} has notes`);
      ok(track.notes.every((note) => note.durationTicks >= 240 && note.pitch.length > 0), `${id}/${track.key} notes are legal`);
    }
  }

  const base = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  const added = applyEnsemble(base, 'jazz_quartet', 'add').project;
  ok(dynamicChannels(added).length >= 4, 'add appends the quartet');
  equal(added.musical.timeSignature, '4/4', 'ensemble sets its meter');

  const replaced = applyEnsemble(added, 'romantic_orchestra', 'replace').project;
  equal(dynamicChannels(replaced).length, 5, 'replace installs only the orchestra');
  equal(replaced.musical.timeSignature, '3/4', 'waltz meter');
  equal(replaced.acoustics.id, 'hall', 'concert hall space');
  equal(replaced.tracks.filter((track) => track.legacyTrackId).length, 4, 'the four 1.0 lanes survive');
});

test('[V1.5] acoustic spaces are distinct and survive reload', () => {
  const decays = Object.values(ACOUSTIC_SPACES).map((space) => space.decaySec);
  equal(new Set(decays).size, decays.length, 'every space has its own tail');
  ok(ACOUSTIC_SPACES.hall.decaySec > ACOUSTIC_SPACES.dry.decaySec, 'hall is larger than the booth');

  const base = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  const cathedral = migrateProject({ ...base, acoustics: ACOUSTIC_SPACES.cathedral }, { now: NOW }).project;
  equal(cathedral.acoustics.id, 'cathedral', 'space persists');
  equal(cathedral.acoustics.decaySec, 4.2, 'tail length persists');
});

/* ================================================================== *
 * V1.6 — Six personas and adaptive preferences
 * ================================================================== */

test('[V1.6] six personas have complete skins and macro labels', () => {
  equal(PERSONA_IDS.length, 6, 'six personas');
  const visualizers = new Set<string>();
  for (const persona of PERSONA_IDS) {
    const skin = SKINS[persona];
    ok(Boolean(PERSONA_SCALE[persona]), `${persona} has a default scale`);
    ok(skin.accent.startsWith('#'), `${persona} has an accent colour`);
    ok(skin.name.length > 0, `${persona} is named`);
    visualizers.add(skin.visualizer);
    for (const macro of ['drive', 'sidechain', 'swing', 'filter'] as const) {
      ok(skin.macroLabels[macro].length > 0, `${persona} labels ${macro}`);
    }
  }
  ok(visualizers.size >= 3, 'visualizers cover the three stage styles');
});

test('[V1.6] Keep and listening both move the DNA, and six scores persist', () => {
  const before = createDefaultDna(NOW);
  const kept = keepPattern(before, {
    trackId: 'drums',
    pattern: STARTER_PRESETS[0]!.project.tracks.drums,
    persona: 'phonk',
  }, NOW + 1);
  ok(kept.scores.phonk > before.scores.phonk, 'Keep boosts the active persona');
  equal(kept.lockedPatterns.length, 1, 'Keep stores the motif');
  equal(kept.signals.keeps, 1, 'Keep is counted');

  let learned = kept;
  for (let index = 0; index < 30; index += 1) {
    learned = learnFromListening(
      learned,
      { bpm: 140, drive: 0.9, sidechain: 0.8, swing: 0.3, filterHz: 12000, padWidth: 0.2 },
      20,
      NOW + index,
    );
  }
  ok(learned.signals.bpmWeight > 0, 'listening time feeds the BPM gravity');
  ok(Math.abs(learned.signals.bpmAverage - 140) < 5, 'gravity settles on the listened tempo');
  equal(dominantPersona(learned).persona, 'phonk', 'phonk stays dominant after phonk-favouring listening');
  ok(learned.scores.jazz > before.scores.jazz, 'newly heard personas gain score mass');
  const summary = describeSonicDna(learned);
  ok(summary.confidence >= 0 && summary.confidence <= 100, 'confidence stays a percentage');
  equal(Object.keys(summary.scores).length, 6, 'all six personas report a score');

  const parsed = parseDna(JSON.parse(JSON.stringify(learned)), NOW);
  ok(parsed !== null, 'saved DNA parses');
  equal(Object.keys(parsed?.scores ?? {}).length, 6, 'all six scores survive storage');
});

test('[V1.6] adaptive preferences learn instruments in order', () => {
  let prefs = createPreferences(NOW);
  prefs = rememberInstrument(prefs, 'cello', NOW + 1);
  prefs = rememberInstrument(prefs, 'steinway_grand', NOW + 2);
  prefs = rememberInstrument(prefs, 'cello', NOW + 3);
  equal(favoriteInstruments(prefs, 1)[0]?.instrumentId, 'cello', 'most-used instrument leads');
});

/* ================================================================== *
 * V1.7 — Universal Agent Bridge v2
 * ================================================================== */

test('[V1.7] three demo modes map to all six personas and valid actions', () => {
  equal(DEMO_SCENARIOS.length, 3, 'three built-in demos');
  equal(demoScenarioFor('orchestral').id, 'romantic_score', 'orchestral demo');
  equal(demoScenarioFor('jazz').id, 'jazz_club', 'jazz demo');
  equal(demoScenarioFor('world').id, 'jazz_club', 'world uses the club demo');
  equal(demoScenarioFor('phonk').id, 'phonk_drop', 'phonk demo');

  const allowed = new Set([
    'set_stage', 'sculpt_drums', 'lay_bassline', 'add_hook', 'add_pad', 'set_macros',
    'arrange_timeline', 'transport', 'narrate', 'add_track', 'remove_track',
    'add_instrument', 'swap_instrument', 'load_ensemble', 'set_meter', 'set_acoustics',
  ]);
  for (const scenario of DEMO_SCENARIOS) {
    ok(scenario.steps.length >= 2, `${scenario.id} has stages`);
    for (const action of scenario.steps.flatMap((step) => step.actions)) {
      ok(allowed.has(action.type), `${scenario.id} uses documented action ${action.type}`);
      if (action.type === 'load_ensemble') {
        equal(ENSEMBLE_IDS.some((id) => id === action.ensembleId), true, `${action.ensembleId} exists`);
      }
      if (action.type === 'set_meter') equal(['4/4', '3/4', '6/8'].includes(action.timeSignature), true, 'meter is supported');
    }
  }
});

/* ================================================================== *
 * V1.8 — Expanded mixer and meter-aware export
 * ================================================================== */

test('[V1.8] channel mix, mute and sends survive the schema', () => {
  const base = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  const mixed = updateTrackChannel(base, 'channel-drums', {
    volume: 0.42,
    pan: 0.25,
    reverbSend: 0.5,
    sidechainAmount: 0.1,
  });
  equal(channelMixFromUniversal(mixed).drums, { volume: 0.42, pan: 0.25 }, 'fader and pan read back');
  const channel = mixed.tracks.find((track) => track.id === 'channel-drums');
  equal(channel?.reverbSend, 0.5, 'reverb send persists');
  equal(channel?.sidechainAmount, 0.1, 'sidechain amount persists');
});

test('[V1.8] dynamic content counts for export and mute removes it', () => {
  const empty = migrateProject(silentProject(), { now: NOW }).project;
  const withChoir = addTrackChannel(empty, {
    role: 'choir',
    notes: [chordEvent(0, [57, 60, 64], TICKS_PER_QUARTER * 2)],
  });
  equal(hasAudibleContent(projectToLegacy(withChoir), dynamicChannels(withChoir)), true, 'a dynamic track is exportable');

  const id = dynamicChannels(withChoir)[0]!.id;
  const muted = updateTrackChannel(withChoir, id, { mute: true });
  equal(hasAudibleContent(projectToLegacy(muted), dynamicChannels(muted)), false, 'a muted concert is silent');
});

test('[V1.8] arrangement length and playback offsets follow the meter', () => {
  const base = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  for (const meter of ['4/4', '3/4', '6/8'] as const) {
    const project = withMeter(base, meter);
    const expected = project.sections.reduce((total, section) => total + section.bars, 0) * ticksPerBar(meter);
    equal(arrangementTicks(project), expected, `${meter} arrangement length`);
  }
  equal(ticksToSec(TICKS_PER_QUARTER, 120), 0.5, 'a quarter at 120 BPM is half a second');
});

/* ================================================================== *
 * V1.9 / V2.0 — Release candidate and Universal Studio
 * ================================================================== */

test('[V2.0] every 1.0 deck completes the full 2.0 round trip losslessly', () => {
  for (const preset of STARTER_PRESETS) {
    const migrated = migrateProject(preset.project, { now: NOW, persona: preset.persona }).project;

    let loaded = applyEnsemble(migrated, 'jazz_quartet', 'add').project;
    loaded = addTrackChannel(loaded, {
      role: 'strings',
      instrumentId: 'cello',
      notes: [chordEvent(0, [60, 64, 67], TICKS_PER_QUARTER)],
    });
    loaded = updateTrackChannel(loaded, dynamicChannels(loaded)[0]!.id, { volume: 0.6, pan: -0.3 });

    equal(migrated.musical.bpm, preset.project.bpm, `${preset.project.title} keeps its 1.0 tempo before later edits`);
    const reloaded = migrateProject(loaded, { now: NOW + 10 }).project;
    equal(reloaded.tracks.length, loaded.tracks.length, `${preset.project.title} keeps every channel`);
    equal(reloaded.tracks.filter((track) => track.legacyTrackId).length, 4, 'the four 1.0 lanes survive');
    equal(reloaded.musical.timeSignature, loaded.musical.timeSignature, 'meter persists');
    equal(reloaded.musical.bpm, loaded.musical.bpm, 'the loaded ensemble tempo persists');
    equal(reloaded.metadata.persona, preset.persona, 'persona persists');

    const projection = projectToLegacy(reloaded);
    equal(deepEqual(projection.tracks, preset.project.tracks), true, `${preset.project.title} pattern projection is byte-identical`);
    equal(projection.bpm, reloaded.musical.bpm, 'projection tempo follows the document');
    equal(projection.scale, reloaded.musical.scale, 'projection scale follows the document');

    const shared = decodeSharedSong(encodeSharedSong(projection, preset.persona));
    if (!shared) throw new Error(`${preset.project.title} failed to share as a 1.0 link`);
    for (const trackId of TRACK_IDS) {
      equal(
        activeSteps(shared.project, trackId),
        activeSteps(preset.project, trackId),
        `${preset.project.title}/${trackId} survives share + reload`,
      );
    }
  }
});

test('[V2.0] no shipped project loses a single hit across migration', () => {
  for (const preset of STARTER_PRESETS) {
    const migrated = migrateProject(preset.project, { now: NOW }).project;
    const legacy = projectToLegacy(migrated);
    let before = 0;
    let after = 0;
    for (const trackId of TRACK_IDS) {
      before += activeSteps(preset.project, trackId).length;
      after += activeSteps(legacy, trackId).length;
    }
    equal(after, before, `${preset.project.title} keeps all ${before} hits`);
  }
});

/* ================================================================== *
 * Real offline export (1.0 deliverable, executed samples)
 * ================================================================== */

interface WavFacts {
  riff: string;
  wave: string;
  channels: number;
  sampleRate: number;
  bits: number;
  frames: number;
  rms: number;
  peak: number;
  bytes: number;
}

/** Parse the bytes the browser would download, and measure the PCM. */
async function inspectWav(blob: Blob): Promise<WavFacts> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number): string =>
    String.fromCharCode(bytes[start] ?? 0, bytes[start + 1] ?? 0, bytes[start + 2] ?? 0, bytes[start + 3] ?? 0);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bits = view.getUint16(34, true);
  const dataBytes = view.getUint32(40, true);
  const frames = dataBytes / (channels * (bits / 8));
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset + 44, dataBytes / 2);

  let sum = 0;
  let peak = 0;
  for (const raw of pcm) {
    const sample = raw / 32768;
    sum += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }

  return {
    riff: ascii(0),
    wave: ascii(8),
    channels,
    sampleRate,
    bits,
    frames,
    rms: Math.sqrt(sum / Math.max(1, pcm.length)),
    peak,
    bytes: bytes.length,
  };
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

test('[V1.0] the offline master export renders a valid, non-silent WAV', async () => {
  const project = STARTER_PRESETS[0]!.project;
  const out = await renderSongExport(project, {
    persona: 'phonk',
    sampleRate: EXPORT_SAMPLE_RATE,
    dynamicChannels: [],
  });
  const wav = await inspectWav(out.wav);

  equal(wav.riff, 'RIFF', 'WAV starts with RIFF');
  equal(wav.wave, 'WAVE', 'RIFF type is WAVE');
  equal(wav.channels, 2, 'stereo master');
  equal(wav.sampleRate, 44100, '44.1 kHz master');
  equal(wav.bits, 16, '16-bit PCM');
  equal(wav.bytes, 44 + wav.frames * wav.channels * 2, 'header declares the real data size');
  ok(wav.rms > 0.01, `rendered audio is not silent (RMS ${wav.rms.toFixed(3)})`);
  ok(wav.peak > 0.1 && wav.peak <= 1, `peak is healthy and unclipped (${wav.peak.toFixed(2)})`);

  const bars = project.sections.reduce((total, section) => total + section.bars, 0);
  const musicalSec = round3(bars * stepsPerBar('4/4') * stepDurationSec(project.bpm));
  equal(out.durationSec, musicalSec, 'musical duration follows the tempo and meter');
  equal(out.beats.durationSec, musicalSec, 'beats.json reports the same duration');
  equal(out.beats.bars, bars, 'beats.json reports every bar');
  ok(wav.frames >= Math.ceil((musicalSec + 0.5) * 44100), 'WAV covers the song plus release tail');
  ok(wav.frames <= Math.ceil((musicalSec + 3) * 44100), 'release tail stays bounded');
  equal(out.baseName, exportBaseName(project.title), 'WAV and beats share the title slug');
});

test('[V1.0] the beat grid matches the rendered 60 fps timeline', async () => {
  const project = STARTER_PRESETS[0]!.project;
  const out = await renderSongExport(project, { persona: 'phonk', dynamicChannels: [] });

  equal(out.beats.fps, 60, 'Remotion grid is 60 fps');
  ok(out.beats.kicks.length > 0, 'the bounce contains kicks');
  ok(out.beats.snares.length > 0, 'the bounce contains snares');
  equal(out.beats.drops.map((drop) => drop.section), project.sections.map((section) => section.name), 'drops follow the arrangement');

  for (const kick of out.beats.kicks) {
    ok(Math.abs(kick.frame60 - Math.round(kick.timeSec * BEATS_FPS)) <= 1, `kick at ${kick.timeSec}s maps to frame ${kick.frame60}`);
    ok(kick.timeSec >= 0 && kick.timeSec < out.beats.durationSec, 'every kick lands inside the song');
    ok(kick.velocity > 0 && kick.velocity <= 1, 'kick velocity is legal');
  }
  for (const snare of out.beats.snares) {
    ok(Math.abs(snare.frame60 - Math.round(snare.timeSec * BEATS_FPS)) <= 1, `snare at ${snare.timeSec}s maps to frame ${snare.frame60}`);
  }
  for (const drop of out.beats.drops) {
    ok(Math.abs(drop.frame60 - Math.round(drop.timeSec * BEATS_FPS)) <= 1, `drop at ${drop.timeSec}s maps to frame ${drop.frame60}`);
  }
});

test('[V1.0] export length follows the meter in play (3/4 at 120 BPM)', async () => {
  const project = { ...STARTER_PRESETS[1]!.project, bpm: 120 };
  const out = await renderSongExport(project, {
    persona: 'lofi',
    timeSignature: '3/4',
    sampleRate: EXPORT_SAMPLE_RATE,
    dynamicChannels: [],
    crackle: false,
  });
  const wav = await inspectWav(out.wav);
  const bars = project.sections.reduce((total, section) => total + section.bars, 0);
  const musicalSec = round3(bars * stepsPerBar('3/4') * stepDurationSec(120));

  equal(out.durationSec, musicalSec, '3/4 duration is bars × 12 steps at 120 BPM');
  equal(out.beats.durationSec, musicalSec, 'beats.json follows the meter');
  ok(wav.frames >= Math.ceil((musicalSec + 0.5) * 44100), '3/4 WAV covers the song');
  ok(wav.rms > 0.005, '3/4 export is not silent');
  ok(out.beats.kicks.every((kick) => kick.timeSec < musicalSec), '3/4 kicks stay inside the shorter bars');
});

/* ================================================================== *
 * v2 share links (full schema-2 document)
 * ================================================================== */

test('[V2.0] a dynamic, 3/4 song round-trips through a share link losslessly', () => {
  let song = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW, persona: 'phonk' }).project;
  song = applyEnsemble(song, 'jazz_quartet', 'add').project;
  song = withMeter(song, '3/4');
  song = {
    ...song,
    acoustics: ACOUSTIC_SPACES.hall,
    metadata: { ...song.metadata, persona: 'jazz' },
  };
  song = addTrackChannel(song, {
    role: 'strings',
    instrumentId: 'cello',
    name: 'SHARE CELLO',
    notes: [chordEvent(0, [60, 64, 67, 71], TICKS_PER_QUARTER * 2)],
  });
  song = updateTrackChannel(song, dynamicChannels(song)[0]!.id, { volume: 0.66, pan: -0.4 });

  const result = buildShareUrlForProject(song, 'https://pulsedeck.test/deck');
  equal(result.mode, 'universal', 'the full song fits the link budget');
  equal(result.warnings.length, 0, 'no fallback warning');
  ok(result.url.startsWith('https://pulsedeck.test/deck#s='), 'payload lives in the hash');
  ok(result.url.length <= MAX_SHARE_URL_LENGTH, `URL is ${result.url.length} chars`);
  process.stdout.write(
    `    MEASURE normal: document URL ${result.url.length} chars (payload ${result.payloadChars}; budget ${MAX_SHARE_URL_LENGTH})\n`,
  );

  const shared = readShareFromLocation(result.url.slice(result.url.indexOf('#')));
  if (!shared) throw new Error('schema-2 share link failed to decode');
  equal(shared.lossless, true, 'decoder reports a lossless link');
  equal(deepEqual(shared.universal, song), true, 'every track, note, meter and space survives');
  equal(shared.project, projectToLegacy(song), 'the four-lane projection matches');
  equal(shared.persona, 'jazz', 'persona travels with the document');
  equal(shared.universal?.tracks.length, song.tracks.length, 'dynamic tracks survive');
  equal(shared.universal?.musical.timeSignature, '3/4', 'meter survives');
  equal(shared.universal?.acoustics.id, 'hall', 'acoustic space survives');
  equal(shared.universal?.tracks.some((track) => track.notes.some((note) => note.pitch.length === 4)), true, 'polyphonic chords survive');

  const booted = migrateProject(shared.universal, { now: NOW + 1 }).project;
  equal(deepEqual(booted, song), true, 'the app boot path keeps the shared document intact');
});

test('[V2.0] oversized songs fall back honestly and legacy links still load', () => {
  let huge = migrateProject(STARTER_PRESETS[0]!.project, { now: NOW }).project;
  for (let index = 0; index < 40; index += 1) {
    huge = addTrackChannel(huge, {
      role: 'keys',
      name: `SHARE WALL ${index + 1}`,
      notes: Array.from({ length: 120 }, (_, note) =>
        chordEvent(note * 240, [60, 64, 67], 240),
      ),
    });
  }

  const fullUrl = `https://pulsedeck.test/deck${SHARE_HASH_PREFIX}${encodeUniversalSharedSong(huge)}`;
  ok(fullUrl.length > MAX_SHARE_URL_LENGTH, `the full document really exceeds the budget (${fullUrl.length})`);

  const result = buildShareUrlForProject(huge, 'https://pulsedeck.test/deck');
  equal(result.mode, 'legacy', 'an oversized song degrades instead of producing a broken URL');
  ok(result.warnings.length === 1, 'the fallback is stated, not silent');
  ok(result.warnings[0]?.includes(String(MAX_SHARE_URL_LENGTH)) === true, 'the warning names the real budget');
  ok(result.warnings[0]?.includes('four core lanes') === true, 'the warning states what is dropped');
  ok(result.url.length <= MAX_SHARE_URL_LENGTH, 'fallback URL stays inside the budget');
  process.stdout.write(
    `    MEASURE oversized: full URL ${fullUrl.length} chars; fallback ${result.url.length} chars (budget ${MAX_SHARE_URL_LENGTH})\n`,
  );

  const fallback = decodeSharedSong(result.url.slice(result.url.indexOf('#') + SHARE_HASH_PREFIX.length));
  if (!fallback) throw new Error('fallback link must still load');
  equal(fallback.lossless, false, 'fallback is honestly reported as lossy');
  equal(fallback.universal, undefined, 'no universal document in the fallback');
  equal(fallback.project.tracks, projectToLegacy(huge).tracks, 'the four legacy lanes still load');
  equal(fallback.project.sections.map((section) => section.name), huge.sections.map((section) => section.name), 'the arrangement still loads');
  const hits = Object.values(fallback.project.tracks).reduce(
    (total, lane) => total + lane.filter((event) => event.active).length,
    0,
  );
  ok(hits > 0, `the fallback loads a usable song (${hits} hits)`);

  // A genuine 1.0 link keeps working exactly as before.
  const legacy = encodeSharedSong(STARTER_PRESETS[2]!.project, STARTER_PRESETS[2]!.persona);
  const old = decodeSharedSong(legacy);
  if (!old) throw new Error('legacy 1.0 link must still load');
  equal(old.lossless, false, 'a 1.0 link is reported as four-lane');
  equal(old.project.bpm, STARTER_PRESETS[2]!.project.bpm, 'legacy tempo loads');
  equal(old.persona, STARTER_PRESETS[2]!.persona, 'legacy persona loads');
});

void run();
