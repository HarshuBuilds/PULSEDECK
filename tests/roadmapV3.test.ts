/**
 * PulseDeck v3.0–v3.1 — roadmap checks.
 *
 * v3.0 unifies the section-casting contract and lets the renderer take the
 * canonical document, so live playback and every export share one truth.
 * v3.1 makes the composer reachable from the studio (plain-English briefs) and
 * exposes the song audit that used to exist only in the CLI.
 *
 * The export parity check renders two real bounces through the pure-JS
 * `web-audio-engine` backend and compares them byte for byte.
 */

import { readFileSync } from 'node:fs';
import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { ChannelRack } from '../src/audio/channelRack';
import { LegacyLaneUnit } from '../src/audio/legacyLanes';
import { DEFAULT_TITAN_PARAMS } from '../src/audio/voices/titan808';
import { SmplrLoader } from '../src/audio/smplrLoader';
import { STYLE_ALIASES } from '../src/music/composer';
import { GENRE_TEMPLATES } from '../src/music/recipes';
import { GENRE_ENSEMBLES, ENSEMBLE_IDS } from '../src/music/genreEnsembles';
import { compileSongScript } from '../src/music/script';
import { audibleDynamicIds, sectionActivity } from '../src/audio/sectionCasting';
import { renderSongExport, renderUniversalExport } from '../src/audio/wavExporter';
import { INSTRUMENT_CATALOG, getInstrument } from '../src/audio/instrumentCatalog';
import { LIVE_AUDIT_GATES, analyzeProject } from '../src/music/analysis/analyze';
import { composeSong } from '../src/music/composer';
import { briefFromPrompt, composeFromPrompt } from '../src/music/promptComposer';
import { projectToLegacy } from '../src/state/migrations';
import { updateTrackChannel } from '../src/state/universalProject';
import { dynamicChannels } from '../src/types/universal';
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

/* ================================================================== *
 * V3.0 — state & audio engine unification
 * ================================================================== */

test('[V3.0] live playback and export read one section-casting contract', () => {
  const project = composeSong({ style: 'jazz', bars: 12, seed: 21 }).project;
  const casts = sectionActivity(project);

  equal(casts.length, project.sections.length, 'one cast per arrangement block');
  equal(casts[0], [...project.sections[0]!.activeTrackIds], 'the cast mirrors the document');

  const channels = dynamicChannels(project);
  ok(channels.length > 0, 'a composed song has dynamic channels');
  equal(
    audibleDynamicIds(channels, undefined).length,
    channels.filter((channel) => !channel.mute).length,
    'without a cast every unmuted channel is audible',
  );

  const narrow = audibleDynamicIds(channels, casts[0]!);
  ok(
    narrow.every((id) => casts[0]!.includes(id)),
    'a cast can only narrow the audible set',
  );
  equal(audibleDynamicIds(channels, []), [], 'an empty cast silences the dynamic rack');

  const mutedId = channels[0]!.id;
  const muted = updateTrackChannel(project, mutedId, { mute: true });
  equal(
    audibleDynamicIds(dynamicChannels(muted), [mutedId]).includes(mutedId),
    false,
    'mute outranks a cast',
  );
});

test('[V3.0] the document export matches the explicit-cast export byte for byte', async () => {
  const project = composeSong({ style: 'jazz', bars: 8, seed: 31 }).project;
  const channels = dynamicChannels(project);

  const explicit = await renderSongExport(projectToLegacy(project), {
    persona: project.metadata.persona,
    seed: 7,
    headless: true,
    timeSignature: project.musical.timeSignature,
    dynamicChannels: channels,
    sectionActivity: sectionActivity(project),
    automation: project.automation,
    acoustics: project.acoustics,
  });
  const native = await renderUniversalExport(project, { seed: 7, headless: true });

  const [a, b] = [await bytesOf(native.wav), await bytesOf(explicit.wav)];
  equal(b.length, a.length, 'both exports have the same byte length');
  equal(checksum(b), checksum(a), 'both exports are sample-identical');
  ok(deepEqual(native.beats, explicit.beats), 'both exports share the 60 fps beat grid');
  ok(native.durationSec > 0, 'the export reports a musical length');
  ok(native.beats.drops.length === project.sections.length, 'one drop cue per block');
});

test('[V3.0] App.tsx stays a workspace shell under 600 lines', () => {
  const source = readFileSync('src/App.tsx', 'utf8');
  const lines = source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
  ok(lines < 600, `src/App.tsx is ${lines} lines (roadmap budget 600)`);
  ok(
    source.includes("from './hooks/useStudioDeck'"),
    'App.tsx renders from its hook module',
  );
});

test('[V3.0] ChannelRack owns the legacy-lane DSP and dispatches its steps', () => {
  const ctx = new EngineOfflineAudioContext(2, 44_100, 44_100);
  const rack = new ChannelRack(
    ctx,
    {
      dry: ctx.createGain(),
      sidechain: ctx.createGain(),
      reverb: ctx.createGain(),
    },
    [],
    new SmplrLoader({ offline: true }),
    null,
  );

  const unit = new LegacyLaneUnit(
    ctx,
    {
      drums: ctx.createGain(),
      bass808: ctx.createGain(),
      hook: ctx.createGain(),
      pad: ctx.createGain(),
    },
    {
      scale: 'D_phrygian',
      drive: 0.4,
      bassParams: DEFAULT_TITAN_PARAMS,
      hookVoice: 'cowbell',
    },
  );

  equal(rack.legacyLanes, null, 'the rack starts with no legacy unit');
  rack.attachLegacyLanes(unit);
  equal(rack.legacyLanes, unit, 'the rack holds the legacy-lane DSP');

  const loud = rack.triggerLegacy({
    time: 0.1,
    stepSeconds: 0.1,
    bassStep: 0,
    drums: { step: 0, active: true, velocity: 0.9 },
  });
  equal(loud, true, 'a hard kick asks the sidechain to duck');

  const soft = rack.triggerLegacy({
    time: 0.2,
    stepSeconds: 0.1,
    bassStep: 1,
    drums: { step: 1, active: true, velocity: 0.3 },
  });
  equal(soft, false, 'a quiet hit does not duck');

  rack.attachLegacyLanes(null);
  equal(rack.legacyLanes, null, 'the rack can release the legacy unit');
});

/* ================================================================== *
 * V3.1 — composition engine & studio workflows
 * ================================================================== */

test('[V3.1] a plain-English brief parses into a structured song brief', () => {
  const brief = briefFromPrompt('dark phonk 140 bpm 24 bars F minor');
  equal(brief.style, 'phonk_rig', 'style alias resolves');
  equal(brief.bpm, 140, 'tempo parsed');
  equal(brief.bars, 24, 'length parsed');
  equal(brief.mood, 'dark', 'mood parsed');
  ok((brief.scale ?? '').toLowerCase().startsWith('f'), `key parsed (${brief.scale})`);
  equal(briefFromPrompt('smoky jazz quartet 132 bpm A dorian').style, 'jazz_quartet', 'ensemble name resolves');
  equal(briefFromPrompt('warm lo-fi 86 bpm').style, 'lofi_den', 'hyphenated alias resolves');

  const leadInstrument =
    INSTRUMENT_CATALOG.find((entry) => entry.name.toLowerCase().includes('trumpet')) ??
    INSTRUMENT_CATALOG[0]!;
  const withLead = briefFromPrompt(`${leadInstrument.name} lead on a rock track`);
  const lead = withLead.lead === false ? undefined : withLead.lead;
  equal(lead?.instrumentId, leadInstrument.instrumentId, 'lead instrument resolves');
  ok(getInstrument(leadInstrument.instrumentId), 'the parsed lead is a real catalog instrument');

  const sparse = briefFromPrompt('something completely unreadable');
  equal(sparse.bpm, undefined, 'unreadable details are left out, not guessed');
  ok(typeof sparse.seed === 'number', 'the brief is seed-stable');
});

test('[V3.1] composeFromPrompt composes the same song twice', () => {
  const prompt = 'warm lo-fi 86 bpm 8 bars A dorian';
  const first = composeFromPrompt(prompt);
  const second = composeFromPrompt(prompt);

  equal(first.summary.bpm, second.summary.bpm, 'tempo is stable');
  equal(first.summary.bars, second.summary.bars, 'length is stable');
  equal(
    first.project.tracks.map((track) => `${track.id}:${track.notes.length}`),
    second.project.tracks.map((track) => `${track.id}:${track.notes.length}`),
    'the same parts and note counts',
  );
  equal(
    first.project.tracks.map((track) => track.notes.map((note) => note.tick).join(',')),
    second.project.tracks.map((track) => track.notes.map((note) => note.tick).join(',')),
    'the same note positions',
  );
  ok(first.project.tracks.length > 1, 'a composed song has several parts');
  ok(
    first.project.tracks.every((track) => track.notes.every((note) => note.durationTicks >= 240)),
    'every note carries a real duration',
  );
});

test('[V3.1] the live audit measures the open document', () => {
  const project = composeSong({ style: 'rock', bars: 16, seed: 3 }).project;
  const audit = analyzeProject(project);
  const bars = project.sections.reduce((sum, section) => sum + section.bars, 0);

  equal(audit.bars, bars, 'bars come from the arrangement');
  equal(audit.energy.length, project.sections.length, 'one energy reading per block');
  ok(audit.energy.every((energy) => energy >= 0 && energy <= 1), 'energy is normalised');
  ok(audit.energyDelta >= 0, 'contrast is a real delta');
  ok(audit.clash >= 0 && audit.clash <= 1, `clash stays in range (${audit.clash})`);
  ok(audit.melodyCoverage >= 0 && audit.melodyCoverage <= 1, 'coverage is a fraction');
  equal(
    audit.parts,
    project.tracks.filter((track) => !track.legacyTrackId && track.notes.length > 0).length,
    'parts count the sounding channels',
  );
  ok(LIVE_AUDIT_GATES.maxClash > 0 && LIVE_AUDIT_GATES.maxClash <= 1, 'studio thresholds are sane');

  const silent = analyzeProject({
    ...project,
    tracks: project.tracks.map((track) => ({ ...track, notes: [] })),
  });
  equal(silent.notes, 0, 'a silent document measures zero notes');
  ok(silent.silentBars > 0, 'silent bars are flagged');
});

test('[V3.1] all thirteen curated ensembles are real and reachable', () => {
  equal(ENSEMBLE_IDS.length, 13, 'thirteen curated ensembles');

  for (const id of ENSEMBLE_IDS) {
    const ensemble = GENRE_ENSEMBLES[id];
    ok(ensemble, `${id} is registered`);
    ok(ensemble.tracks.length >= 3, `${id} has at least three parts`);
    const instruments = new Set(ensemble.tracks.map((track) => track.instrumentId));
    equal(instruments.size, ensemble.tracks.length, `${id} parts use distinct instruments`);
  }

  // Every style alias resolves to one of the thirteen, and every ensemble is
  // reachable from at least one alias, so no genre is left without a band.
  const reachable = new Set<string>();
  for (const [alias, target] of Object.entries(STYLE_ALIASES)) {
    ok(GENRE_ENSEMBLES[target], `${alias} maps to a real ensemble`);
    reachable.add(target);
  }
  equal(reachable.size, 13, 'every ensemble is reachable from a style alias');

  // The thirteen shipped recipe templates all name a style that still resolves.
  for (const template of GENRE_TEMPLATES) {
    ok(STYLE_ALIASES[template.script.style ?? ''], `${template.id} style resolves to an ensemble`);
  }
});

test('[V3.1] the default composer body runs the v2.6 theory libraries', () => {
  const byDefault = composeSong({ style: 'house', bars: 8, seed: 12 }).project;
  const raw = composeSong({ style: 'house', bars: 8, seed: 12, evolve: false }).project;
  ok(
    JSON.stringify(byDefault.sections) !== JSON.stringify(raw.sections),
    'the default pass shapes section automation (energyArc)',
  );

  // A compiled SongScript runs the same pass, so its section targets sit on
  // the v2.6 energy curve (2800 Hz + energy × 13500 Hz) instead of the raw
  // template's flat values.
  const script = GENRE_TEMPLATES.find((entry) => entry.id === 'house_afterhours')?.script;
  ok(script, 'the house template exists');
  const compiled = compileSongScript(script!).project;
  ok(compiled.sections.length > 1, 'the script compiles several blocks');
  for (const section of compiled.sections) {
    ok(
      section.filterTargetHz >= 2800 && section.filterTargetHz <= 16_300,
      `script section filter stays on the energy curve (${section.filterTargetHz})`,
    );
  }
  ok(
    new Set(compiled.sections.map((section) => section.filterTargetHz)).size > 1,
    'the energy arc produces contrast between blocks',
  );
});

void run();
