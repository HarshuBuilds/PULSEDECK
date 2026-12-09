/**
 * PulseDeck v3.3 — stage choreography, custom avatars and video capture.
 *
 * What these checks prove, in this process:
 *
 *   • one director reads the block's energy and its transition cue and picks a
 *     shot, a light temperature, a strobe rate and a dance intensity;
 *   • a block's authored energy round-trips through the document, and is
 *     derived from filter/drive/cast when the document predates v3.3;
 *   • a custom `.vrm` is validated and kept by the avatar library, and a file
 *     that is not a glTF binary is refused with a readable reason;
 *   • the recorder names its file and refuses where `MediaRecorder` is absent
 *     (this process has no browser, so that refusal is the honest result);
 *   • the three play-along tiers change density and hit windows, and a saved
 *     run only replaces a best field when it is better.
 */

import {
  AvatarLibrary,
  MAX_AVATAR_BYTES,
  avatarIdFromFilename,
  avatarLabelFromFilename,
  isVrmBytes,
} from '../src/stage/avatarLibrary';
import {
  cueForSectionName,
  directorPaint,
  kelvinToRgb,
  sectionEnergy,
  shotFraming,
  stageDirector,
  strobeLevel,
} from '../src/stage/stageDirector';
import {
  StageRecorder,
  pickRecorderMime,
  recorderFilename,
  recorderSupported,
} from '../src/stage/stageRecorder';
import {
  RHYTHM_DIFFICULTIES,
  buildRhythmBarChart,
  chartGapFor,
  hitSfxFor,
  hitWindowsFor,
  judgeHitDelta,
} from '../src/game/rhythmChart';
import {
  RhythmScoreboard,
  formatAccuracy,
  formatScore,
  mergeRhythmRun,
  rhythmSongKey,
  type RhythmBest,
} from '../src/game/rhythmScores';
import { composeSong } from '../src/music/composer';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { syncUniversalFromLegacy } from '../src/state/universalProject';
import { dynamicChannels } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

/** Every `.vrm` is a glTF binary: 12-byte header, magic first. */
function glbHeader(bytes = 64): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes, true);
  return buffer;
}

function messageOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

async function asyncMessageOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

/* ================================================================== *\
 * Stage director
\* ================================================================== */

test('[V3.3] the stage director picks shot, light and strobe from energy and cue', () => {
  const drop = stageDirector({ energy: 0.6, cue: 'drop', playing: true });
  equal(drop.shot, 'dropWide', 'a drop cuts to the wide shot');
  equal(drop.shotLabel, 'DROP WIDE', 'the wide shot is labelled');
  equal(drop.danceIntensity, 3, 'a drop is full dance');
  ok(drop.strobeHz > 0, 'a drop strobes');
  ok(drop.temperatureK >= 5600, `a drop is a cool light, got ${drop.temperatureK}K`);

  const impact = stageDirector({ energy: 0.2, cue: 'impact', playing: true });
  equal(impact.shot, 'booth', 'an impact holds the booth close');
  equal(impact.strobeHz, 0, 'an impact does not strobe');
  equal(impact.temperatureK, 3300, 'an impact is a warm light');

  const riser = stageDirector({ energy: 0.55, cue: 'riser', playing: true });
  equal(riser.shot, 'crowdOrbit', 'a build orbits the crowd');

  const idle = stageDirector({ energy: 0.95, cue: 'drop', playing: false });
  equal(idle.shot, 'hero', 'a stopped stage returns to the hero shot');
  equal(idle.strobeHz, 0, 'a stopped stage never strobes');
  equal(idle.danceIntensity, 1, 'a stopped stage idles');
  equal(idle.temperatureK, 3000, 'a stopped stage keeps a warm key light');

  const loud = stageDirector({ energy: 0.9, cue: 'none', playing: true });
  const quiet = stageDirector({ energy: 0.1, cue: 'none', playing: true });
  equal(loud.shot, 'dropWide', 'a loud block goes wide without a cue');
  equal(quiet.shot, 'hero', 'a quiet block keeps the hero shot');
  ok(loud.temperatureK > quiet.temperatureK, 'energy warms the key light');
  equal(quiet.strobeHz, 0, 'a quiet block does not strobe');
  ok(loud.danceIntensity > quiet.danceIntensity, 'energy raises the dance intensity');
  ok(loud.bloom > quiet.bloom, 'energy raises the bloom');

  equal(cueForSectionName('DROP 2'), 'drop', 'DROP is a drop cue');
  equal(cueForSectionName('build up'), 'riser', 'BUILD is a riser cue');
  equal(cueForSectionName('Intro'), 'impact', 'INTRO is an impact cue');
  equal(cueForSectionName('Verse'), 'none', 'a plain section has no cue');

  equal(strobeLevel(0, 8), 1, 'the strobe is on at its zero point');
  equal(strobeLevel(0.1, 8), 0, 'the strobe is off half a cycle later');
  equal(strobeLevel(0.4, 0), 0, 'a zero rate never flashes');

  const warm = kelvinToRgb(3000);
  const cool = kelvinToRgb(7500);
  ok(warm.r > warm.b, 'a warm light is red-heavy');
  ok(cool.b > cool.r, 'a cool light is blue-heavy');
  ok(cool.g > 0.5 && warm.g > 0.5, 'both temperatures stay visible');
});

test('[V3.3] the 2D stage paints the same direction as the 3D camera', () => {
  const booth = shotFraming('booth');
  const orbit = shotFraming('crowdOrbit');
  const wide = shotFraming('dropWide');
  const hero = shotFraming('hero');
  equal(hero.scale, 1, 'the hero shot shows the whole frame');
  ok(booth.scale > orbit.scale, 'the booth close is tighter than the crowd orbit');
  ok(orbit.scale > wide.scale, 'the crowd orbit is tighter than the wide shot');
  ok(wide.scale > 1, 'every shot covers the frame, so no edge is left empty');
  equal(hero.orbit, 0, 'the hero shot holds still');
  ok(orbit.orbit > 0 && orbit.driftX > 0, 'only the crowd orbit sweeps sideways');

  const drop = stageDirector({ energy: 0.8, cue: 'drop', playing: true });
  const still = directorPaint(drop, 0, 'reduced');
  equal(still.flash, 0, 'reduced motion never flashes the canvas');
  ok(still.bloom > 0, 'reduced motion still gets the bloom');
  equal(still.driftX, 0, 'reduced motion never sweeps the frame');

  // A strobe is on for the first half of every cycle and dark for the rest.
  const halfCycle = 0.5 / drop.strobeHz;
  const on = directorPaint(drop, halfCycle * 0.1, 'full');
  const off = directorPaint(drop, halfCycle * 1.02, 'full');
  equal(on.flash, 1, 'the canvas flashes on the strobe half-cycle');
  equal(off.flash, 0, 'the canvas is dark on the other half-cycle');
  ok(on.scale === shotFraming('dropWide').scale, 'the flash keeps the directed framing');

  const orbitPaint = directorPaint(
    stageDirector({ energy: 0.55, cue: 'riser', playing: true }),
    0.9,
    'full',
  );
  ok(Math.abs(orbitPaint.driftX) <= shotFraming('crowdOrbit').driftX, 'the sweep stays on screen');
});

test('[V3.3] block energy is authored when present and derived when not', () => {
  equal(
    sectionEnergy({ energy: 0.93, filterTargetHz: 400, driveTarget: 0, activeTrackIds: [] }),
    0.93,
    'an authored energy wins over the derived value',
  );
  const bright = sectionEnergy({
    filterTargetHz: 18_000,
    driveTarget: 1,
    activeTrackIds: ['a', 'b', 'c', 'd', 'e', 'f'],
  });
  const dark = sectionEnergy({ filterTargetHz: 300, driveTarget: 0, activeTrackIds: ['a'] });
  ok(dark > 0 && dark < 0.25, `a dark, narrow block is quiet, got ${dark}`);
  ok(bright > 0.9, `a bright, wide block is loud, got ${bright}`);
  ok(bright > dark, 'the derivation keeps its order');

  const project = composeSong({ style: 'house', bars: 16, seed: 3 }).project;
  const document = JSON.parse(JSON.stringify(project)) as typeof project;
  document.sections[0]!.energy = 0.93;
  document.sections[1]!.energy = 5;

  const loaded = migrateProject(document, { source: 'test' }).project;
  equal(loaded.sections[0]!.energy, 0.93, 'an authored energy survives a reload');
  equal(loaded.sections[1]!.energy, 1, 'an out-of-range energy is clamped');

  const legacy = projectToLegacy(loaded);
  equal(legacy.sections[0]!.energy, 0.93, 'the 1.0 projection carries the energy');

  const synced = syncUniversalFromLegacy(loaded, legacy, {});
  equal(synced.sections[0]!.energy, 0.93, 'a deck sync keeps the energy');
});

/* ================================================================== *\
 * Custom avatars
\* ================================================================== */

test('[V3.3] custom VRM avatars are validated and stored', async () => {
  const library = new AvatarLibrary('test-avatars');
  equal(library.available, false, 'node has no IndexedDB, so the library keeps memory');

  equal(isVrmBytes(glbHeader()), true, 'a glTF binary header is a VRM');
  equal(isVrmBytes(new ArrayBuffer(16)), false, 'random bytes are not a VRM');
  equal(isVrmBytes(new ArrayBuffer(0)), false, 'an empty file is not a VRM');
  equal(avatarLabelFromFilename('my dj.vrm'), 'MY DJ', 'the file name becomes a chip label');
  equal(avatarLabelFromFilename('---.vrm'), 'CUSTOM VRM', 'an empty name falls back');

  const bytes = glbHeader(256);
  const id = avatarIdFromFilename('My DJ.vrm', bytes);
  ok(id.startsWith('custom-my-dj-'), `the id is stable and readable, got ${id}`);
  equal(avatarIdFromFilename('My DJ.vrm', bytes), id, 'the same bytes get the same id');

  const record = await library.add('My DJ.vrm', bytes);
  equal(record.label, 'MY DJ', 'the stored record keeps its label');
  equal((await library.list()).length, 1, 'the avatar is listed');
  equal((await library.get(record.id))?.bytes.byteLength, 256, 'the bytes come back whole');

  await library.remove(record.id);
  equal((await library.list()).length, 0, 'a removed avatar is gone');
  equal(await library.get(record.id), null, 'the removed bytes are gone');

  ok(/empty/i.test(await asyncMessageOf(() => library.add('x.vrm', new ArrayBuffer(0)))), 'an empty file is refused with a reason');
  ok(
    /not a \.vrm/i.test(await asyncMessageOf(() => library.add('x.vrm', new ArrayBuffer(32)))),
    'a non-VRM file is refused with a reason',
  );
  ok(
    /24 MB/.test(
      await asyncMessageOf(() => library.add('big.vrm', glbHeader(MAX_AVATAR_BYTES + 1))),
    ),
    'an oversized avatar is refused with a reason',
  );
});

/* ================================================================== *\
 * Video capture
\* ================================================================== */

test('[V3.3] the stage recorder names its file and refuses cleanly without MediaRecorder', async () => {
  equal(pickRecorderMime(() => false), null, 'no encoder means no mime');
  equal(pickRecorderMime((mime) => mime === 'video/webm'), 'video/webm', 'the plain container is a fallback');
  equal(
    pickRecorderMime(() => true),
    'video/webm;codecs=vp9,opus',
    'the best codec the browser reports is used first',
  );
  equal(
    recorderFilename('Night Tape', new Date(2026, 11, 9, 14, 5)),
    'pulsedeck-stage-night-tape-20261209-1405.webm',
    'the file name carries the song and the minute',
  );
  equal(
    recorderFilename('   ', new Date(2026, 0, 1, 9, 0)),
    'pulsedeck-stage-stage-20260101-0900.webm',
    'an empty title still gives a safe name',
  );

  equal(recorderSupported(), false, 'node has no MediaRecorder');
  ok(
    /MediaRecorder/.test(messageOf(() => new StageRecorder().start({ canvas: {} as unknown as HTMLCanvasElement }))),
    'starting without MediaRecorder explains why it cannot run',
  );
  ok(
    /No stage recording/.test(await asyncMessageOf(() => new StageRecorder().stop())),
    'stopping an idle recorder is a clear error, not a crash',
  );
});

/* ================================================================== *\
 * Play-along
\* ================================================================== */

test('[V3.3] the play-along tiers change chart density and hit windows', () => {
  equal(chartGapFor(120, 'chill'), 8, 'chill charts every eighth sixteenth');
  equal(chartGapFor(120, 'club'), 4, 'club keeps the shipped rule');
  equal(chartGapFor(120, 'master'), 1, 'master charts every sixteenth');
  equal(chartGapFor(90, 'chill'), 4, 'a slow club chart is still doubled for chill');

  ok(hitWindowsFor('chill').good > hitWindowsFor('club').good, 'chill is more forgiving');
  ok(hitWindowsFor('master').good < hitWindowsFor('club').good, 'master is stricter');
  equal(judgeHitDelta(0.169, 'club'), 'good', 'club judges the shipped window');
  equal(judgeHitDelta(0.169, 'chill'), 'great', 'chill promotes the same hit');
  equal(judgeHitDelta(0.169, 'master'), null, 'master rejects the same hit');
  equal(RHYTHM_DIFFICULTIES.master.scoreMultiplier, 1.5, 'master is worth more');

  const composed = composeSong({ style: 'house', bars: 8, seed: 12 }).project;
  const project = projectToLegacy(composed);
  const channels = dynamicChannels(composed);
  const chartFor = (difficulty: 'chill' | 'club' | 'master') =>
    buildRhythmBarChart({
      project,
      dynamicChannels: channels,
      sectionIndex: 0,
      barInSong: 0,
      barStartSec: 0,
      barSteps: 16,
      difficulty,
    });
  const chill = chartFor('chill');
  const club = chartFor('club');
  const master = chartFor('master');
  ok(club.length > 0, 'the club chart has notes to hit');
  ok(chill.length <= club.length, `chill is not denser than club (${chill.length} ≤ ${club.length})`);
  ok(club.length <= master.length, `master is not sparser than club (${club.length} ≤ ${master.length})`);
  ok(
    master.every((note) => note.lane >= 0 && note.lane < 6),
    'every charted note lands on a playable lane',
  );

  ok(hitSfxFor('perfect').hz > hitSfxFor('good').hz, 'a better hit is a higher SFX');
  ok(hitSfxFor('miss').hz < hitSfxFor('good').hz, 'a miss is the lowest SFX');
  ok(hitSfxFor('miss').decaySec > hitSfxFor('perfect').decaySec, 'a miss rings a touch longer');
});

test('[V3.3] per-song rhythm scores keep the best run', () => {
  const cells = new Map<string, string>();
  const board = new RhythmScoreboard({
    getItem: (key) => cells.get(key) ?? null,
    setItem: (key, value) => {
      cells.set(key, value);
    },
  });

  const key = rhythmSongKey({ title: 'Night Tape', bpm: 120, scale: 'A_minor' });
  equal(key, 'night-tape|120|a_minor', 'a song has a stable key');
  equal(board.best(key, 'club'), null, 'no run has been played yet');

  const first = board.submit(key, {
    score: 1200,
    bestCombo: 10,
    accuracy: 80,
    difficulty: 'club',
    at: 1,
  });
  equal(first.plays, 1, 'the first run counts once');

  const second = board.submit(key, {
    score: 900,
    bestCombo: 14,
    accuracy: 91,
    difficulty: 'club',
    at: 2,
  });
  equal(second.score, 1200, 'a lower score does not replace the best score');
  equal(second.bestCombo, 14, 'a better combo is kept');
  equal(second.accuracy, 91, 'a better accuracy is kept');
  equal(second.plays, 2, 'both runs are counted');
  equal(board.best(key, 'club')?.score, 1200, 'the best survives a re-read');
  equal(board.best(key, 'master'), null, 'each tier keeps its own best');

  const separate = board.submit(key, {
    score: 500,
    bestCombo: 3,
    accuracy: 50,
    difficulty: 'master',
    at: 3,
  });
  equal(separate.score, 500, 'another tier starts from its own run');
  equal(board.best(key, 'club')?.score, 1200, 'and leaves the club best alone');

  const merged = mergeRhythmRun(null, {
    score: -20,
    bestCombo: -1,
    accuracy: 140,
    difficulty: 'chill',
    at: 4,
  });
  ok(merged.score === 0 && merged.bestCombo === 0 && merged.accuracy === 100, 'untrusted values are clamped');

  const stored = JSON.parse(cells.get('pulsedeck-rhythm-scores') ?? '{}') as Record<string, RhythmBest>;
  ok(Object.keys(stored).length === 2, 'two entries are on disk');
  equal(formatScore(12345), '12,345', 'scores are grouped');
  equal(formatAccuracy(null), '—', 'an unjudged run has no accuracy');
  equal(formatAccuracy(92.6), '93%', 'accuracy is rounded');

  board.clear();
  equal(board.best(key, 'club'), null, 'clearing removes the stored scores');
});

void run();
