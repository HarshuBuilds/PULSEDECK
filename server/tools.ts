/**
 * PulseDeck — agent tool implementations (v2.1).
 *
 * One function per capability, returning plain serialisable objects. The CLI
 * and the MCP server are both thin adapters over this file, so a tool call and
 * a terminal command always do exactly the same thing.
 */

import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeAudioMetrics, type AudioMetrics } from '../src/audio/audioMetrics';
import {
  auditAudio,
  noteAudibility,
  type AudioAuditSummary,
  type ChannelStem,
  type NoteAudibilityInput,
} from '../src/audio/audioAudit';
import { computeLevelMatch, describeLevelMatch, type LevelMatchResult } from '../src/audio/levelMatch';
import { catalogSummary, getInstrument, rankInstruments } from '../src/audio/instrumentCatalog';
import {
  analyzeProject,
  auditFailures,
  buildRecommendations,
  type AuditRecommendation,
} from '../src/music/analysis/analyze';
import { autoRepairProject } from '../src/music/repair';
import { applyReferenceGuide, buildReferenceGuideFromMidi, evaluateReferenceGuide } from '../src/music/referenceGuide';
import { transcribeWavToGuide } from '../src/audio/referenceTranscription';
import {
  editNotesAt,
  humanizeNotesInRange,
  thinNotesInRange,
  transposeNotesInRange,
} from '../src/music/noteEditing';
import {
  MOODS,
  SONG_BRIEF_SCHEMA,
  availableStyles,
  composeSong,
  projectSongTicks,
  resolveScaleName,
  retuneProject,
  sectionStats,
  syncSongLoops,
  type SectionStats,
  type SongBrief,
} from '../src/music/composer';
import { SCALES } from '../src/music/scales';
import {
  EXAMPLE_SCRIPT,
  SONG_SCRIPT_SCHEMA,
  compileSongScript,
  validateSongScript,
} from '../src/music/script';
import { scriptGuidePayload } from '../src/music/scriptGuide';
import { GENRE_TEMPLATES } from '../src/music/recipes';
import { describeChannels } from '../src/agent/session';
import { normalizeAction } from '../src/agent/actions';
import { applyChannelStripPatch, applyFxAction } from '../src/agent/mixAction';
import { applySpatialAction } from '../src/agent/spatialAction';
import { parseFxIntent } from '../src/agent/fxIntent';
import { mixInfoFor } from './mixInfo';
import { migrateProject } from '../src/state/migrations';
import { addTrackChannel, removeTrackChannel, updateTrackChannel } from '../src/state/universalProject';
import {
  ACOUSTIC_SPACES,
  TICKS_PER_QUARTER,
  TICKS_PER_STEP,
  channelStripOf,
  ticksPerBar,
  type AcousticSpaceId,
  type TimeSignature,
  type UniversalProject,
} from '../src/types/universal';
import type { ScaleName, TrackId } from '../src/types/studio';
import { renderUniversalExport } from '../src/audio/wavExporter';
import {
  analyzeMixFaults,
  faultFixPatch,
  faultVerdict,
  fixMoveDb,
  type MixFaultPin,
} from '../src/audio/mixDoctor';
import {
  decodeWavSamples,
  installOfflineContext,
  renderProjectToFiles,
  type RenderResult,
  type WavSamples,
} from './render';
import {
  listSongFiles,
  loadSongFile,
  saveSongFile,
  songPath,
  type SongFileMeta,
} from './songFiles';

export interface ToolWarning {
  field: string;
  message: string;
}

export interface SongSummary {
  title: string;
  bpm: number;
  timeSignature: TimeSignature;
  scale: ScaleName;
  key: string;
  bars: number;
  durationSec: number;
  acoustics: string;
  persona: string;
  sectionCount: number;
  notesPerBar: number;
  sections: SectionStats[];
  channels: Array<{ id: string; name: string; instrumentId: string; role: string; notes: number }>;
  notes: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => String(entry)).filter(Boolean);
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return [];
}

export function summarizeProject(project: UniversalProject): SongSummary {
  const bars = project.sections.reduce((sum, section) => sum + section.bars, 0);
  const beatSec = 60 / Math.max(1, project.musical.bpm);
  const beatsPerBar = (project.musical.timeSignature === '3/4' ? 3 : project.musical.timeSignature === '6/8' ? 3 : 4);
  const summary: SongSummary = {
    title: project.title,
    bpm: project.musical.bpm,
    timeSignature: project.musical.timeSignature,
    scale: project.musical.scale,
    key: SCALES[project.musical.scale].rootLabel,
    bars,
    durationSec: Number((bars * beatsPerBar * beatSec).toFixed(3)),
    acoustics: project.acoustics.id,
    persona: project.metadata.persona,
    sectionCount: project.sections.length,
    notesPerBar: Number(
      (project.tracks.reduce((sum, channel) => sum + channel.notes.length, 0) / Math.max(1, bars)).toFixed(2),
    ),
    sections: sectionStats(project),
    channels: project.tracks.map((channel) => ({
      id: channel.id,
      name: channel.name,
      instrumentId: channel.instrumentId,
      role: channel.role,
      notes: channel.notes.length,
    })),
    notes: project.tracks.reduce((sum, channel) => sum + channel.notes.length, 0),
  };
  return summary;
}

/* ------------------------------------------------------------------ *
 * Discover
 * ------------------------------------------------------------------ */

export function stylesTool(): Record<string, unknown> {
  return {
    ok: true,
    toolchain: '2.1.0',
    styles: availableStyles(),
    scales: Object.values(SCALES).map((scale) => ({
      id: scale.id,
      label: scale.label,
      root: scale.rootLabel,
    })),
    moods: MOODS,
    meters: ['4/4', '3/4', '6/8'],
    brief: SONG_BRIEF_SCHEMA,
    script: SONG_SCRIPT_SCHEMA,
    scriptExample: EXAMPLE_SCRIPT,
  };
}

export function instrumentsTool(args: Record<string, unknown> = {}): Record<string, unknown> {
  const query = asString(args.query)?.toLowerCase();
  const category = asString(args.category)?.toLowerCase();
  const genre = asString(args.genre)?.toLowerCase();
  const limit = Math.max(1, Math.min(200, Math.round(asNumber(args.limit) ?? 200)));

  // v3.9 — alias/tag ranked search: "warm rhodes", "fiddle", "sub bass".
  const instruments = rankInstruments(query ?? '', {
    genre: genre ? (genre as never) : undefined,
    limit: 200,
  })
    .filter((match) => !category || match.instrument.category === category)
    .slice(0, limit)
    .map((match) => ({
      instrumentId: match.instrument.instrumentId,
      name: match.instrument.name,
      category: match.instrument.category,
      role: match.instrument.role,
      genres: match.instrument.genres,
      aliases: match.instrument.aliases ?? [],
      tags: match.instrument.tags ?? [],
      noteRange: match.instrument.noteRange,
      backend: match.instrument.backend,
      matched: match.matched,
    }));

  return { ok: true, summary: catalogSummary(), count: instruments.length, instruments };
}

/* ------------------------------------------------------------------ *
 * Compose
 * ------------------------------------------------------------------ */

export async function composeTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const brief: SongBrief = {
    title: asString(args.title),
    style: asString(args.style),
    mood: asString(args.mood),
    bpm: asNumber(args.bpm),
    timeSignature: asTimeSignature(args.timeSignature ?? args.meter),
    scale: asString(args.scale),
    key: asString(args.key),
    bars: asNumber(args.bars),
    structure: structureList(args.structure),
    instruments: asList(args.instruments ?? args.instrument),
    lead: (() => {
      const lead = args.lead;
      // `false` and the CLI string 'false' both disable the lead.
      if (lead === false || lead === 'false') return false;
      if (typeof lead === 'string') {
        return lead.trim().toLowerCase() === 'false'
          ? false
          : { instrumentId: lead, density: asNumber(args.density) };
      }
      // MCP callers pass the schema object `{ instrumentId, density }`.
      if (isRecord(lead)) {
        const instrumentId = asString(lead.instrumentId) ?? asString(lead.id);
        if (!instrumentId) return undefined;
        return {
          instrumentId,
          density: asNumber(lead.density) ?? asNumber(args.density),
        };
      }
      return undefined;
    })(),
    seed: asNumber(args.seed),
    persona: asString(args.persona) as SongBrief['persona'],
  };

  const result = composeSong(brief);
  let project = result.project;
  let repairs: string[] = [];
  if (args.autoRepair === true) {
    const repaired = autoRepairProject(project, result.style, result.seed);
    project = repaired.project;
    repairs = repaired.repairs;
  }
  // v3.18 — optional user-owned MIDI or WAV reference guide (local file only).
  let referenceReport: Record<string, unknown> | undefined;
  const referencePath = typeof args.reference === 'string' && args.reference.trim() !== '' ? args.reference : null;
  const referenceAudioPath =
    typeof args.referenceAudio === 'string' && args.referenceAudio.trim() !== '' ? args.referenceAudio : null;
  if (referencePath || referenceAudioPath) {
    const sourceName = referenceAudioPath ?? referencePath!;
    const bytes = await readFile(sourceName);
    const guide = referenceAudioPath
      ? transcribeWavToGuide(bytes, { sourceName })
      : buildReferenceGuideFromMidi(bytes, sourceName);
    const before = evaluateReferenceGuide(project, guide);
    const applied = applyReferenceGuide(project, guide);
    project = applied.project;
    referenceReport = {
      source: sourceName,
      kind: referenceAudioPath ? 'audio' : 'midi',
      bpm: guide.bpm,
      bars: guide.bars,
      melodyNotes: guide.melody.length,
      chordRoots: guide.chordRoots.length,
      channelId: applied.channelId,
      before: { alignment: before.alignment, coverage: before.coverage, pass: before.pass },
      after: applied.evaluation,
      ...(referenceAudioPath
        ? { caveat: 'Audio transcription is approximate (monophonic autocorrelation); check the result.' }
        : {}),
    };
  }
  const path = songPath(asString(args.out) ?? project.title);
  const saved = await saveSongFile(project, {
    path,
    brief,
    seed: result.seed,
    persona: project.metadata.persona,
  });

  const response: Record<string, unknown> = {
    ok: true,
    path: saved.path,
    style: result.style,
    seed: result.seed,
    summary:
      args.autoRepair === true
        ? summaryFor(project, result.summary as Record<string, unknown>)
        : result.summary,
    warnings: result.warnings,
    ...(referenceReport ? { reference: referenceReport } : {}),
    ...(args.autoRepair === true
      ? { repairs, audit: analyzeProject(project) }
      : {}),
  };

  if (args.render === true) {
    response.render = await renderProjectToFiles(project, {
      name: project.title,
      seed: result.seed,
    });
  }

  return response;
}

function asTimeSignature(value: unknown): TimeSignature | undefined {
  return value === '4/4' || value === '3/4' || value === '6/8' ? value : undefined;
}

function structureList(value: unknown): string[] | undefined {
  const list = asList(value);
  return list.length > 0 ? list : undefined;
}

/* ------------------------------------------------------------------ *
 * Inspect / list
 * ------------------------------------------------------------------ */

export async function inspectTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const target = asString(args.song ?? args.path);
  if (!target) throw new Error('inspect needs a song path (or a title from the library).');
  const loaded = await loadSongFile(target);
  return {
    ok: true,
    path: loaded.path,
    file: loaded.meta,
    summary: summarizeProject(loaded.project),
    channels: describeChannels(loaded.project),
    warnings: [],
  };
}

export async function listTool(): Promise<Record<string, unknown>> {
  const songs = await listSongFiles();
  return { ok: true, count: songs.length, songs: songs as SongFileMeta[] };
}

export async function loadTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return inspectTool(args);
}

/* ------------------------------------------------------------------ *
 * Audit (v3.7)
 * ------------------------------------------------------------------ */

/**
 * Measure the open song the same way the studio audit badge and the template
 * gate do, then return machine-readable repair recommendations. `audio: true`
 * also renders a WAV and reports peak/RMS/clipping, so an agent can close the
 * mix loop as well as the theory loop.
 */
export async function auditTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const target = asString(args.song ?? args.path);
  if (!target) throw new Error('audit needs a song path (or a title from the library).');
  const loaded = await loadSongFile(target);
  const audit = analyzeProject(loaded.project);
  const failures = auditFailures(audit);
  const recommendations: AuditRecommendation[] = buildRecommendations(audit, loaded.project);

  const response: Record<string, unknown> = {
    ok: true,
    path: loaded.path,
    title: loaded.project.title,
    bars: audit.bars,
    audit,
    failures,
    pass: failures.length === 0 && audit.clash <= 0.45,
    recommendations,
    summary: summarizeProject(loaded.project),
  };

  if (args.audio === true) {
    const tempDir = await mkdtemp(join(tmpdir(), 'pulsedeck-audit-'));
    try {
      const render = await renderProjectToFiles(loaded.project, {
        outDir: tempDir,
        name: loaded.project.title,
        seed: loaded.meta.seed,
        beats: false,
      });
      response.render = render;
      response.audio = {
        peak: render.analysis.peak,
        rms: render.analysis.rms,
        clipping: render.analysis.peak >= 0.99,
        quiet: render.analysis.rms < 0.02,
        headroomDb: Number((20 * Math.log10(Math.max(1e-6, 1 - render.analysis.peak))).toFixed(2)),
      };
      const ears = await audioAuditForProject(loaded.project, { seed: loaded.meta.seed });
      response.audioAudit = ears.summary;
      response.audioRecommendations = ears.recommendations;
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }

  return response;
}

/* ------------------------------------------------------------------ *
 * Improve (v3.10)
 * ------------------------------------------------------------------ */

/**
 * Audit, repair and save a song in one call. Agents no longer need to chain
 * load → audit → hand edits → save; the bounded repair pass runs first and the
 * response reports exactly what changed, before and after.
 */
export async function improveTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const target = asString(args.song ?? args.path);
  if (!target) throw new Error('improve needs a song path (or a title from the library).');
  const loaded = await loadSongFile(target);
  const before = analyzeProject(loaded.project);
  const failuresBefore = auditFailures(before);
  const style = asString(args.style) ?? 'house_club';
  const seed = asNumber(args.seed) ?? loaded.meta.seed ?? 1;

  const repaired = autoRepairProject(loaded.project, style, seed);
  const attempted = analyzeProject(repaired.project);
  const attemptedFailures = auditFailures(attempted);
  const passBefore = failuresBefore.length === 0 && before.clash <= 0.45;
  const passAttempted = attemptedFailures.length === 0 && attempted.clash <= 0.45;
  // Never save a regression: keep the loaded song when the repair pass adds
  // gate failures or breaks a song that already passed every gate.
  const regressed =
    (passBefore && !passAttempted) || attemptedFailures.length > failuresBefore.length;
  const finalProject = regressed ? loaded.project : repaired.project;
  const after = regressed ? before : attempted;
  const failuresAfter = regressed ? failuresBefore : attemptedFailures;
  const saved = await saveSongFile(finalProject, {
    path: loaded.path,
    id: loaded.meta.id,
    brief: loaded.meta.brief,
    seed: loaded.meta.seed,
    persona: finalProject.metadata.persona,
  });

  return {
    ok: true,
    path: saved.path,
    title: finalProject.title,
    repairs: regressed ? [] : repaired.repairs,
    attemptedRepairs: repaired.repairs,
    keptOriginal: regressed,
    ...(regressed
      ? { rejected: { audit: attempted, failures: attemptedFailures, repairs: repaired.repairs } }
      : {}),
    before: { audit: before, failures: failuresBefore },
    after: { audit: after, failures: failuresAfter },
    pass: failuresAfter.length === 0 && after.clash <= 0.45,
    recommendations: buildRecommendations(after, finalProject),
    summary: summarizeProject(finalProject),
  };
}

/* ------------------------------------------------------------------ *
 * Ears & Fair A/B (agentic Phase 1)
 * ------------------------------------------------------------------ */

/** Deterministic JSON with sorted keys, so snapshot hashes survive key order. */
function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const entry = value[key];
      if (entry !== undefined) out[key] = stableValue(entry);
    }
    return out;
  }
  return value;
}

/** Short stable hash of a project document — what `measure` reports it measured. */
export function projectSnapshotHash(project: UniversalProject): string {
  return createHash('sha256')
    .update(JSON.stringify(stableValue(project)))
    .digest('hex')
    .slice(0, 16);
}

interface RenderSamplesOptions {
  seed?: number;
  onlyChannelIds?: readonly string[] | null;
  onlyLegacyLane?: TrackId | null;
  normalizeLufs?: number | null;
  dryStem?: boolean;
  tailSec?: number;
}

/** Render offline (no file writes) and decode to PCM for measurement. */
async function renderSamples(
  project: UniversalProject,
  options: RenderSamplesOptions = {},
): Promise<{ samples: WavSamples; wavBytes: Uint8Array }> {
  installOfflineContext();
  const result = await renderUniversalExport(project, {
    seed: options.seed,
    headless: true,
    onlyChannelIds: options.onlyChannelIds,
    onlyLegacyLane: options.onlyLegacyLane,
    normalizeLufs: options.normalizeLufs ?? null,
    dryStem: options.dryStem,
    tailSec: options.tailSec,
  });
  const wavBytes = new Uint8Array(await result.wav.arrayBuffer());
  return { samples: decodeWavSamples(wavBytes), wavBytes };
}

/** First bar offset the exporter places audio at (its START_OFFSET_SEC). */
const RENDER_LEAD_IN_SEC = 0.03;

interface RenderedChannelStem extends ChannelStem {
  samples: Float32Array;
  channelId: string;
  name: string;
  role: string;
}

function writtenNoteSeconds(
  project: UniversalProject,
  bars: number,
): Map<string, NoteAudibilityInput[]> {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const songTicks = bars * barTicks;
  const bpm = Math.max(1, project.musical.bpm);
  const out = new Map<string, NoteAudibilityInput[]>();
  let budget = 320;

  for (const channel of project.tracks) {
    if (channel.legacyTrackId || channel.mute || channel.notes.length === 0) continue;
    const list: NoteAudibilityInput[] = [];
    const loop = Math.max(1, channel.loopTicks || songTicks);
    const reps = Math.max(1, Math.ceil(songTicks / loop));
    for (let rep = 0; rep < reps && budget > 0; rep += 1) {
      for (const note of channel.notes) {
        if (budget <= 0) break;
        const tick = rep * loop + note.tick;
        if (tick >= songTicks) continue;
        // Sample a chord's notes (up to two voices) so a dense pad stays cheap.
        for (const pitch of note.pitch.slice(0, 2)) {
          if (budget <= 0) break;
          budget -= 1;
          list.push({
            id: `${channel.id}:${note.id}:${rep}`,
            channelId: channel.id,
            pitch,
            startSec: RENDER_LEAD_IN_SEC + (tick / TICKS_PER_QUARTER) * (60 / bpm),
            durationSec: Math.max(0.08, (note.durationTicks / TICKS_PER_QUARTER) * (60 / bpm)),
          });
        }
      }
    }
    out.set(channel.id, list);
  }
  return out;
}

/** Run the audio-level "ears" over a project snapshot. No file writes. */
export async function audioAuditForProject(
  project: UniversalProject,
  options: { seed?: number; stems?: boolean } = {},
): Promise<{
  summary: AudioAuditSummary;
  recommendations: Array<{ action: string; reason: string; channelId?: string }>;
  sampleRate: number;
  bars: number;
}> {
  const seed =
    options.seed ?? project.variationSeed ?? (project.title ? project.title.length + 1 : 1);
  const bars = Math.max(1, project.sections.reduce((sum, section) => sum + section.bars, 0));
  const barTicks = ticksPerBar(project.musical.timeSignature);
  const barSec = (barTicks / TICKS_PER_QUARTER) * (60 / Math.max(1, project.musical.bpm));
  const master = await renderSamples(project, { seed });
  const mix = master.samples.mono;
  const sampleRate = master.samples.sampleRate;

  const channelIds = project.tracks
    .filter((channel) => !channel.legacyTrackId && !channel.mute && channel.notes.length > 0)
    .map((channel) => channel.id);

  const stems: RenderedChannelStem[] = [];
  if (options.stems !== false) {
    for (const channelId of channelIds.slice(0, 8)) {
      const channel = project.tracks.find((entry) => entry.id === channelId)!;
      const rendered = await renderSamples(project, {
        seed,
        onlyChannelIds: [channelId],
        onlyLegacyLane: null,
      });
      stems.push({
        channelId,
        name: channel.name,
        role: channel.role,
        samples: rendered.samples.mono,
      });
    }
  }

  const hook =
    stems.find((stem) => stem.role === 'melody') ??
    stems.find((stem) => stem.role !== 'drums' && stem.role !== 'percussion') ??
    null;

  const base = auditAudio({
    mix,
    sampleRate,
    barSec,
    bars,
    offsetSec: RENDER_LEAD_IN_SEC,
    hookStem: hook?.samples ?? null,
    stems: stems.map(({ channelId, name, samples: stemSamples }) => ({
      channelId,
      name,
      samples: stemSamples,
    })),
  });

  // Per-channel note audibility against that channel's own stem.
  const written = writtenNoteSeconds(project, bars);
  const notes = [];
  for (const stem of stems) {
    const list = written.get(stem.channelId);
    if (!list || list.length === 0) continue;
    notes.push(...noteAudibility(list, stem.samples, mix, sampleRate));
  }
  const summary: AudioAuditSummary = {
    ...base,
    notes,
    inaudibleNotes: notes.filter((note) => !note.heard).length,
  };

  const recommendations: Array<{ action: string; reason: string; channelId?: string }> = [];
  if (summary.silentBars.length > 0) {
    recommendations.push({
      action: 'fill_silent_bars',
      reason: `Audio is silent in bar(s) ${summary.silentBars
        .slice(0, 6)
        .map((entry) => entry.bar + 1)
        .join(', ')}.`,
    });
  }
  if (hook && summary.hookPresenceDb < -18) {
    recommendations.push({
      action: 'raise_hook',
      channelId: hook.channelId,
      reason: `Hook (${hook.name}) sits at ${summary.hookPresenceDb} dB against the mix — lift it or thin the backing.`,
    });
  }
  for (const pair of summary.maskingPairs.slice(0, 3)) {
    const a = stems.find((stem) => stem.channelId === pair.a)?.name ?? pair.a;
    const b = stems.find((stem) => stem.channelId === pair.b)?.name ?? pair.b;
    recommendations.push({
      action: 'reduce_masking',
      channelId: pair.b,
      reason: `${a} and ${b} mask each other (${Math.round(pair.similarity * 100)}% band overlap at ${pair.overlapHz.join('/')} Hz).`,
    });
  }
  for (const note of notes.filter((entry) => !entry.heard).slice(0, 4)) {
    recommendations.push({
      action: 'renotate',
      ...(note.channelId ? { channelId: note.channelId } : {}),
      reason: `Note ${note.pitch} at ${note.startSec}s is ${note.status} (stem ${note.stemDb} dB, mix ${note.mixDb} dB).`,
    });
  }

  return { summary, recommendations, sampleRate, bars };
}

/** Serialisable pin row for measurement reports. */
function pinRow(pin: MixFaultPin): Record<string, unknown> {
  return {
    id: pin.id,
    kind: pin.kind,
    hz: pin.hz,
    label: pin.label,
    severity: pin.severity,
    fixDeltaDb: pin.fixDeltaDb,
    patchPrompt: pin.patchPrompt,
    fixPatch: faultFixPatch(pin),
  };
}

function metricsOf(samples: WavSamples): AudioMetrics {
  return analyzeAudioMetrics(samples.channels, samples.sampleRate);
}

/** Options for `measureProject` (used by the bridge over an open snapshot). */
export interface MeasureProjectOptions {
  seed?: number;
  /** Render at this LUFS target too and report the pre/post numbers. */
  normalizeLufs?: number | null;
  /** Include the audio "ears" (stems + note audibility). */
  audio?: boolean;
  /** Measure one channel stem + propose its Mix Doctor fix with matched trim. */
  channelId?: string;
  /** Project revision from the bridge, echoed back so callers know what was measured. */
  revision?: number;
  /** Path echoed for convenience when measuring a library file. */
  path?: string;
}

/**
 * Measure a project snapshot offline: objective metrics on the final exported
 * buffer, Mix Doctor pins, an optional loudness-matched trim for a proposed
 * strip fix, and optional audio-level "ears". Never writes files and never
 * mutates the project.
 *
 * `wavExporter` does not normalise unless a LUFS target is requested; when one
 * is, `metrics` are the final post-normalisation/post-limiter buffer and
 * `preNormalization` reports the raw master for comparison.
 */
export async function measureProject(
  project: UniversalProject,
  options: MeasureProjectOptions = {},
): Promise<Record<string, unknown>> {
  const seed = options.seed ?? project.variationSeed ?? 1;
  const raw = await renderSamples(project, { seed });
  const rawMetrics = metricsOf(raw.samples);
  const rawPins = analyzeMixFaults(raw.samples.mono, raw.samples.sampleRate);

  let finalMetrics = rawMetrics;
  let preNormalization: AudioMetrics | undefined;
  let normalizeTarget: number | undefined;
  if (typeof options.normalizeLufs === 'number' && Number.isFinite(options.normalizeLufs)) {
    normalizeTarget = options.normalizeLufs;
    const normalized = await renderSamples(project, { seed, normalizeLufs: normalizeTarget });
    finalMetrics = metricsOf(normalized.samples);
    preNormalization = rawMetrics;
  }

  const report: Record<string, unknown> = {
    ok: true,
    title: project.title,
    ...(options.path ? { path: options.path } : {}),
    snapshotHash: projectSnapshotHash(project),
    ...(options.revision !== undefined ? { projectRevision: options.revision } : {}),
    seed,
    method: 'offline canonical render (same voices, strips and master chain as export)',
    metrics: finalMetrics,
    ...(preNormalization
      ? { preNormalization, normalizeLufs: normalizeTarget }
      : {}),
    pins: rawPins.map(pinRow),
    bars: project.sections.reduce((sum, section) => sum + section.bars, 0),
    durationSec: rawMetrics.durationSec,
  };

  // Optional proposed strip fix on one channel, with a loudness-matched trim
  // for its A/B preview (monitor side only — the project is not changed).
  if (options.channelId) {
    const channel = project.tracks.find((entry) => entry.id === options.channelId);
    if (!channel) throw new Error(`measure: no channel with id ${options.channelId}.`);
    const stem = await renderSamples(project, {
      seed,
      onlyChannelIds: [channel.id],
      onlyLegacyLane: null,
    });
    const stemPins = analyzeMixFaults(stem.samples.mono, stem.samples.sampleRate);
    const before = channelStripOf(channel);
    const merged = { ...before };
    for (const pin of stemPins) Object.assign(merged, faultFixPatch(pin));
    const proposed = {
      ...project,
      tracks: project.tracks.map((entry) =>
        entry.id === channel.id ? { ...entry, strip: merged } : entry,
      ),
    };
    const after = await renderSamples(proposed, { seed });
    const beforeLufs = rawMetrics.integratedLufs;
    const afterLufs = metricsOf(after.samples).integratedLufs;
    const match: LevelMatchResult = computeLevelMatch(afterLufs, beforeLufs);
    report.proposedFix = {
      channelId: channel.id,
      name: channel.name,
      strip: merged,
      stemPins: stemPins.map(pinRow),
      stemMetrics: analyzeAudioMetrics(stem.samples.channels, stem.samples.sampleRate),
      afterMetrics: metricsOf(after.samples),
      levelMatch: {
        ...match,
        label: describeLevelMatch(match),
        monitorSide: 'proposed fix preview',
      },
    };
  }

  if (options.audio === true) {
    const audio = await audioAuditForProject(project, { seed });
    report.audio = audio.summary;
    report.audioRecommendations = audio.recommendations;
    report.audioSampleRate = audio.sampleRate;
  }

  return report;
}

/** CLI / MCP entry: measure a saved song file or a posted project snapshot. */
export async function measureTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const snapshot = isRecord(args.project) ? args.project : undefined;
  let project: UniversalProject;
  let path: string | undefined;
  if (snapshot) {
    const normalized = migrateProject(snapshot, { source: 'measure' }).project;
    project = normalized;
  } else {
    const target = asString(args.song ?? args.path);
    if (!target) throw new Error('measure needs a "song" path or a "project" snapshot.');
    const loaded = await loadSongFile(target);
    project = loaded.project;
    path = loaded.path;
  }
  return measureProject(project, {
    seed: asNumber(args.seed),
    normalizeLufs: asNumber(args.normalizeLufs ?? args.targetLufs),
    audio: args.audio === true || args.stems === true,
    channelId: asString(args.channelId ?? args.channel),
    revision: asNumber(args.revision),
    path,
  });
}

/* ------------------------------------------------------------------ *
 * Mix rack info / edits (v3.18, Phase 5)
 * ------------------------------------------------------------------ */

/**
 * Read mix capabilities and the current rack for a song or project snapshot,
 * or apply one validated `set_channel_strip` / `set_fx` edit. Edits on a saved
 * song are written back to the same file; project snapshots are returned only.
 */
export async function mixTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const snapshot = isRecord(args.project) ? args.project : undefined;
  let project: UniversalProject;
  let loadedPath: string | undefined;
  let meta: { id?: string; brief?: unknown; seed?: number } = {};
  if (snapshot) {
    project = migrateProject(snapshot, { source: 'mix-tool' }).project;
  } else {
    const target = asString(args.song ?? args.path);
    if (!target) throw new Error('mix needs a "song" path or a "project" snapshot.');
    const loaded = await loadSongFile(target);
    project = loaded.project;
    loadedPath = loaded.path;
    meta = { id: loaded.meta.id, brief: loaded.meta.brief, seed: loaded.meta.seed };
  }

  let applied: Record<string, unknown> | undefined;
  const op = asString(args.op);
  if (op === 'intent') {
    const text = asString(args.text ?? args.prompt ?? args.intent) ?? '';
    const intents = parseFxIntent(text).map((entry) => normalizeAction(entry));
    if (intents.length === 0) {
      throw new Error(
        `No FX or spatial intent found in "${text}". Try "add a stereo chorus", "add a phaser", "tape lofi", "orbit 8d" or "clear fx".`,
      );
    }
    const results: Array<Record<string, unknown>> = [];
    for (const action of intents) {
      if (action.type === 'set_fx') {
        const result = applyFxAction(project, action);
        project = result.project;
        results.push({ type: action.type, op: action.op, rack: result.rack });
      } else if (action.type === 'set_spatial') {
        const result = applySpatialAction(project, action);
        project = result.project;
        results.push({ type: action.type, spatial: result.spatial });
      }
    }
    applied = { type: 'intent', text, actions: results };
    if (loadedPath) {
      const saved = await saveSongFile(project, {
        path: loadedPath,
        id: meta.id,
        brief: meta.brief,
        seed: meta.seed,
        persona: project.metadata.persona,
      });
      loadedPath = saved.path;
    }
  } else if (op === 'set_strip' || op === 'set_fx' || op === 'set_spatial') {
    const raw =
      op === 'set_strip'
        ? {
            type: 'set_channel_strip',
            trackId: asString(args.trackId ?? args.channelId),
            strip: isRecord(args.strip) ? args.strip : {},
          }
        : op === 'set_fx'
          ? { type: 'set_fx', ...(isRecord(args.fx) ? args.fx : { preset: asString(args.preset) }) }
          : { type: 'set_spatial', ...(isRecord(args.spatial) ? args.spatial : args) };
    const action = normalizeAction(raw);
    if (action.type === 'set_channel_strip') {
      const result = applyChannelStripPatch(project, action.trackId, action.strip);
      project = result.project;
      applied = { type: action.type, trackId: result.channelId, strip: result.strip };
    } else if (action.type === 'set_fx') {
      const result = applyFxAction(project, action);
      project = result.project;
      applied = { type: action.type, op: action.op, rack: result.rack };
    } else if (action.type === 'set_spatial') {
      const result = applySpatialAction(project, action);
      project = result.project;
      applied = { type: action.type, spatial: result.spatial };
    }
    if (loadedPath) {
      const saved = await saveSongFile(project, {
        path: loadedPath,
        id: meta.id,
        brief: meta.brief,
        seed: meta.seed,
        persona: project.metadata.persona,
      });
      loadedPath = saved.path;
    }
  } else if (op && op !== 'info') {
    throw new Error('mix.op must be info, set_strip, set_fx, set_spatial or intent.');
  }

  return {
    ok: true,
    ...(loadedPath ? { path: loadedPath } : {}),
    title: project.title,
    ...(applied ? { applied } : {}),
    mix: mixInfoFor(project),
    ...(snapshot ? { project } : {}),
  };
}

/* ------------------------------------------------------------------ *
 * Mix Doctor (v3.14)
 * ------------------------------------------------------------------ */

/** Apply a Mix Doctor fix patch to one channel's strip, in place. */
function applyFixToChannel(project: UniversalProject, channelId: string, patch: Partial<ReturnType<typeof channelStripOf>>): boolean {
  const channel = project.tracks.find((entry) => entry.id === channelId);
  if (!channel) return false;
  channel.strip = { ...channelStripOf(channel), ...patch };
  return true;
}

/**
 * Render the saved song the same way the headless bounce does, then run the
 * Mix Doctor fault scan over the result. The browser panel scans a live tap;
 * an agent has no live tap, so it renders first and scans the WAV — the same
 * voices, the same strips, the same rules. `master` always runs; when
 * `channelId` is given (or `fix: true`), that channel is also rendered on its
 * own stem and scanned, and its pins carry the strip patch that answers them.
 *
 * With `fix: true` the patches are applied to the saved song and the song is
 * re-rendered, so the response reports before/after pins and the verdict of
 * each fix against the strip the render actually used.
 */
export async function mixDoctorTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const target = asString(args.song ?? args.path);
  if (!target) throw new Error('mix-doctor needs a song path (or a title from the library).');
  const loaded = await loadSongFile(target);
  const seed = asNumber(args.seed) ?? loaded.meta.seed ?? 1;
  const wantFix = args.fix === true;
  const requestedChannel = asString(args.channelId);

  const renderMono = async (project: UniversalProject, stem?: { onlyChannelIds?: string[] | null; onlyLegacyLane?: TrackId | null }) => {
    installOfflineContext();
    const result = await renderUniversalExport(project, {
      seed,
      headless: true,
      onlyChannelIds: stem?.onlyChannelIds,
      onlyLegacyLane: stem?.onlyLegacyLane,
    });
    const bytes = new Uint8Array(await result.wav.arrayBuffer());
    return decodeWavSamples(bytes);
  };

  const master = await renderMono(loaded.project);
  const masterPins = analyzeMixFaults(master.mono, master.sampleRate);

  const channelIds = requestedChannel
    ? [requestedChannel]
    : wantFix
      ? loaded.project.tracks.filter((channel) => channel.notes.length > 0 && !channel.mute).map((channel) => channel.id)
      : [];
  const channels: Array<Record<string, unknown>> = [];
  const applied: Array<Record<string, unknown>> = [];

  for (const channelId of channelIds) {
    const channel = loaded.project.tracks.find((entry) => entry.id === channelId);
    if (!channel) throw new Error(`mix-doctor: no channel with id ${channelId}.`);
    const stem = await renderMono(loaded.project, { onlyChannelIds: [channelId], onlyLegacyLane: null });
    const pins = analyzeMixFaults(stem.mono, stem.sampleRate);
    const before = channelStripOf(channel);
    const patches = pins.map((pin) => {
      const patch = faultFixPatch(pin);
      const moveDb = fixMoveDb(before, { ...before, ...patch }, pin.hz, stem.sampleRate);
      return { pin, patch, moveDb, verdict: faultVerdict(pin, moveDb) };
    });
    channels.push({
      id: channel.id,
      name: channel.name,
      pins: pins.map((pin) => describePin(pin)),
      fixes: patches.map((entry) => ({
        pinId: entry.pin.id,
        patch: entry.patch,
        moveDb: Number(entry.moveDb.toFixed(2)),
        verdict: entry.verdict,
      })),
    });

    if (wantFix && pins.length > 0) {
      const merged = { ...before };
      for (const entry of patches) Object.assign(merged, entry.patch);
      if (applyFixToChannel(loaded.project, channelId, merged)) {
        applied.push({ channelId, name: channel.name, pins: pins.map((pin) => pin.id) });
      }
    }
  }

  let after: Record<string, unknown> | undefined;
  if (wantFix && applied.length > 0) {
    const saved = await saveSongFile(loaded.project, {
      path: loaded.path,
      id: loaded.meta.id,
      brief: loaded.meta.brief,
      seed: loaded.meta.seed,
      persona: loaded.project.metadata.persona,
    });
    const reRender = await renderMono(loaded.project);
    const afterPins = analyzeMixFaults(reRender.mono, reRender.sampleRate);
    after = {
      path: saved.path,
      masterPins: afterPins.map((pin) => describePin(pin)),
      summary: summarizeProject(loaded.project),
    };
  }

  return {
    ok: true,
    path: loaded.path,
    title: loaded.project.title,
    method: 'rendered WAV scan (same voices, strips and rules as the live panel)',
    master: {
      pins: masterPins.map((pin) => describePin(pin)),
      sampleRate: master.sampleRate,
      durationSec: Number((master.mono.length / master.sampleRate).toFixed(3)),
    },
    channels,
    applied,
    ...(after ? { after } : {}),
    summary: summarizeProject(loaded.project),
  };
}

/** Serialisable pin shape; the patch and move need the channel's own strip. */
function describePin(pin: MixFaultPin): Record<string, unknown> {
  return {
    id: pin.id,
    kind: pin.kind,
    hz: pin.hz,
    label: pin.label,
    severity: pin.severity,
    fixDeltaDb: pin.fixDeltaDb,
    patchPrompt: pin.patchPrompt,
    fixPatch: faultFixPatch(pin),
  };
}

/* ------------------------------------------------------------------ *
 * Edit
 * ------------------------------------------------------------------ */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/** Rebuild the composer-shaped summary after a repair changed the project. */
function summaryFor(project: UniversalProject, base: Record<string, unknown>): Record<string, unknown> {
  const bars = Math.max(1, project.sections.reduce((sum, section) => sum + section.bars, 0));
  const stats = sectionStats(project);
  const notes = stats.reduce((sum, section) => sum + section.notes, 0);
  const secondsPerBar =
    (ticksPerBar(project.musical.timeSignature) / TICKS_PER_QUARTER) * (60 / project.musical.bpm);
  return {
    ...base,
    title: project.title,
    bpm: project.musical.bpm,
    timeSignature: project.musical.timeSignature,
    scale: project.musical.scale,
    key: SCALES[project.musical.scale].rootLabel,
    bars,
    durationSec: Number((bars * secondsPerBar).toFixed(3)),
    notesPerBar: Number((notes / bars).toFixed(2)),
    sections: stats,
    tracks: project.tracks.map((channel) => ({
      name: channel.name,
      instrumentId: channel.instrumentId,
      role: channel.role,
      notes: channel.notes.length,
    })),
  };
}

/** Tick window of one section, so a surgical op can address it by id. */
function sectionWindow(
  project: UniversalProject,
  sectionId: string | undefined,
): { sectionId: string; startTick: number; endTick: number } | undefined {
  if (!sectionId) return undefined;
  const barTicks = ticksPerBar(project.musical.timeSignature);
  let cursor = 0;
  for (const section of project.sections) {
    const startTick = cursor * barTicks;
    cursor += section.bars;
    if (section.id === sectionId) {
      return { sectionId, startTick, endTick: cursor * barTicks };
    }
  }
  return undefined;
}

export async function editTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const target = asString(args.song ?? args.path);
  if (!target) throw new Error('edit needs a song path.');
  if (!Array.isArray(args.operations) || args.operations.length === 0) {
    throw new Error('edit needs a non-empty "operations" array.');
  }

  const loaded = await loadSongFile(target);
  let project = loaded.project;
  const beforeSongTicks = projectSongTicks(project);
  const applied: string[] = [];
  const warnings: ToolWarning[] = [];

  for (const raw of args.operations) {
    if (!isRecord(raw)) {
      warnings.push({ field: 'operations', message: 'Skipped a non-object operation.' });
      continue;
    }
    const op = String(raw.op ?? raw.type ?? '');

    switch (op) {
      case 'set_bpm': {
        const bpm = Math.round(clamp(asNumber(raw.bpm) ?? project.musical.bpm, 60, 200));
        project = { ...project, musical: { ...project.musical, bpm } };
        applied.push(op);
        break;
      }
      case 'set_meter': {
        const meter = asTimeSignature(raw.timeSignature ?? raw.meter);
        if (!meter) {
          warnings.push({ field: op, message: 'timeSignature must be 4/4, 3/4 or 6/8.' });
          break;
        }
        project = { ...project, musical: { ...project.musical, timeSignature: meter } };
        applied.push(op);
        break;
      }
      case 'set_key': {
        const scale = resolveScaleName(String(raw.key ?? raw.scale ?? ''));
        if (!scale) {
          warnings.push({ field: op, message: 'key must be one of the 96 root_mode keys (12 roots × 8 modes), e.g. A_minor.' });
          break;
        }
        const result = retuneProject(project, scale);
        project = result.project;
        warnings.push(...result.warnings);
        applied.push(op);
        break;
      }
      case 'set_title': {
        const title = asString(raw.title);
        if (!title) {
          warnings.push({ field: op, message: 'title is required.' });
          break;
        }
        project = { ...project, title: title.toUpperCase().slice(0, 48) };
        applied.push(op);
        break;
      }
      case 'set_space': {
        const space = String(raw.space ?? '') as AcousticSpaceId;
        if (!(space in ACOUSTIC_SPACES)) {
          warnings.push({ field: op, message: `space must be one of: ${Object.keys(ACOUSTIC_SPACES).join(', ')}.` });
          break;
        }
        project = { ...project, acoustics: { ...ACOUSTIC_SPACES[space] } };
        applied.push(op);
        break;
      }
      case 'add_instrument': {
        const instrumentId = asString(raw.instrumentId);
        const instrument = instrumentId ? getInstrument(instrumentId) : undefined;
        if (!instrument) {
          warnings.push({ field: op, message: `Unknown instrument "${String(raw.instrumentId)}".` });
          break;
        }
        project = addTrackChannel(project, {
          role: instrument.role,
          name: asString(raw.name) ?? instrument.name,
          instrumentId: instrument.instrumentId,
        });
        applied.push(op);
        break;
      }
      case 'swap_instrument': {
        const trackId = asString(raw.trackId);
        const instrumentId = asString(raw.instrumentId);
        const instrument = instrumentId ? getInstrument(instrumentId) : undefined;
        if (!trackId || !instrument) {
          warnings.push({ field: op, message: 'swap_instrument needs a valid trackId and instrumentId.' });
          break;
        }
        project = updateTrackChannel(project, trackId, {
          instrumentId: instrument.instrumentId,
          category: instrument.category,
          role: instrument.role,
          reverbSend: instrument.reverbSend,
          sidechainAmount: instrument.sidechainAmount,
          instrumentSettings: { backend: instrument.backend, voice: instrument.voice },
        });
        applied.push(op);
        break;
      }
      case 'mute_track': {
        const trackId = asString(raw.trackId);
        if (!trackId) {
          warnings.push({ field: op, message: 'mute_track needs a trackId.' });
          break;
        }
        project = updateTrackChannel(project, trackId, { mute: raw.mute !== false });
        applied.push(op);
        break;
      }
      case 'remove_track': {
        const trackId = asString(raw.trackId);
        if (!trackId) {
          warnings.push({ field: op, message: 'remove_track needs a trackId.' });
          break;
        }
        project = removeTrackChannel(project, trackId);
        applied.push(op);
        break;
      }
      case 'add_section': {
        const name = asString(raw.name);
        if (!name) {
          warnings.push({ field: op, message: 'add_section needs a name.' });
          break;
        }
        const bars = Math.round(clamp(asNumber(raw.bars) ?? 4, 1, 64));
        project = {
          ...project,
          sections: [
            ...project.sections,
            {
              id: `section-${project.sections.length + 1}`,
              name: name.toUpperCase().slice(0, 24),
              bars,
              // Every channel, including the four 1.0 lanes: mapping a cast back
              // through `legacyTrackId` must not produce a silent section.
              activeTrackIds: project.tracks.map((channel) => channel.id),
              filterTargetHz: 18_000,
              driveTarget: 0.6,
            },
          ],
        };
        applied.push(op);
        break;
      }
      case 'set_section_bars': {
        const sectionId = asString(raw.sectionId);
        const bars = Math.round(clamp(asNumber(raw.bars) ?? 4, 1, 64));
        if (!project.sections.some((section) => section.id === sectionId)) {
          warnings.push({ field: op, message: `No section with id "${sectionId}" to resize.` });
          break;
        }
        project = {
          ...project,
          sections: project.sections.map((section) =>
            section.id === sectionId ? { ...section, bars } : section,
          ),
        };
        applied.push(op);
        break;
      }

      /* ---------------- v3.7 surgical operations ---------------- */

      case 'transpose_section': {
        const window = sectionWindow(project, asString(raw.sectionId));
        const semitones = Math.round(clamp(asNumber(raw.semitones ?? raw.delta) ?? 0, -24, 24));
        if (!window || semitones === 0) {
          warnings.push({
            field: op,
            message: 'transpose_section needs a valid sectionId and a non-zero semitone delta.',
          });
          break;
        }
        project = {
          ...project,
          tracks: project.tracks.map((channel) => {
            if (channel.legacyTrackId || channel.notes.length === 0) return channel;
            if (channel.role === 'drums' || channel.category === 'drums' || channel.role === 'percussion') {
              return channel;
            }
            return {
              ...channel,
              notes: transposeNotesInRange(channel.notes, window.startTick, window.endTick, semitones),
            };
          }),
        };
        applied.push(op);
        break;
      }

      case 'set_section_energy': {
        const sectionId = asString(raw.sectionId);
        const energy = clamp(asNumber(raw.energy) ?? 0.6, 0, 1);
        if (!project.sections.some((section) => section.id === sectionId)) {
          warnings.push({ field: op, message: `No section with id "${sectionId}" to update.` });
          break;
        }
        project = {
          ...project,
          sections: project.sections.map((section) =>
            section.id === sectionId
              ? {
                  ...section,
                  energy: Number(energy.toFixed(2)),
                  filterTargetHz: Math.round(2800 + energy * 13500),
                  driveTarget: Number((0.18 + energy * 0.55).toFixed(2)),
                }
              : section,
          ),
        };
        applied.push(op);
        break;
      }

      case 'regenerate_part': {
        const trackId = asString(raw.trackId);
        const channel = trackId ? project.tracks.find((entry) => entry.id === trackId) : undefined;
        if (!channel) {
          warnings.push({ field: op, message: 'regenerate_part needs a valid trackId.' });
          break;
        }
        const seed = asNumber(raw.seed) ?? channel.notes.length * 17 + 3;
        const regenerated = channel.notes.map((note, index) => {
          const noise = Math.abs(Math.sin((seed + index * 71) * 9.73)) % 1;
          // Re-voice the chord: rotate its tones and vary the gate, keep the beat.
          const rotated = note.pitch.length > 1
            ? [...note.pitch.slice(1), note.pitch[0]! + 12]
            : note.pitch;
          return {
            ...note,
            id: `regen-${channel.id}-${index}`,
            pitch: [...rotated].sort((a, b) => a - b),
            velocity: note.velocity.map((value) =>
              Number(clamp(value * (0.85 + noise * 0.3), 0.05, 1).toFixed(2)),
            ),
            durationTicks: Math.max(TICKS_PER_STEP, Math.round(note.durationTicks * (noise < 0.5 ? 0.5 : 1))),
          };
        });
        project = updateTrackChannel(project, channel.id, { notes: regenerated });
        applied.push(op);
        break;
      }

      case 'humanize_track': {
        const trackId = asString(raw.trackId);
        const amount = clamp(asNumber(raw.amount) ?? 0.25, 0, 1);
        const channel = trackId ? project.tracks.find((entry) => entry.id === trackId) : undefined;
        if (!channel) {
          warnings.push({ field: op, message: 'humanize_track needs a valid trackId.' });
          break;
        }
        const ticks = Math.round(TICKS_PER_STEP * 0.3 * amount);
        project = updateTrackChannel(project, channel.id, {
          notes: humanizeNotesInRange(
            channel.notes,
            0,
            Math.max(1, channel.loopTicks),
            ticks,
            Math.round(asNumber(raw.seed) ?? 1),
          ),
        });
        applied.push(op);
        break;
      }

      case 'set_track_mix': {
        const trackId = asString(raw.trackId);
        const channel = trackId ? project.tracks.find((entry) => entry.id === trackId) : undefined;
        if (!channel) {
          warnings.push({ field: op, message: 'set_track_mix needs a valid trackId.' });
          break;
        }
        const strip = channel.strip;
        const patch: Record<string, unknown> = {};
        const volume = asNumber(raw.volume);
        const pan = asNumber(raw.pan);
        const reverbSend = asNumber(raw.reverbSend);
        const sidechainAmount = asNumber(raw.sidechainAmount);
        if (volume !== undefined) patch.volume = clamp(volume, 0, 1.5);
        if (pan !== undefined) patch.pan = clamp(pan, -1, 1);
        if (reverbSend !== undefined) patch.reverbSend = clamp(reverbSend, 0, 1);
        if (sidechainAmount !== undefined) patch.sidechainAmount = clamp(sidechainAmount, 0, 1);

        const eqKeys = ['eqLowDb', 'eqMidDb', 'eqHighDb', 'hpfHz', 'lpfHz', 'delaySend', 'drive'] as const;
        const hasEq = eqKeys.some((key) => asNumber(raw[key]) !== undefined);
        if (hasEq) {
          patch.strip = {
            lowDb: clamp(asNumber(raw.eqLowDb) ?? strip?.lowDb ?? 0, -18, 18),
            midDb: clamp(asNumber(raw.eqMidDb) ?? strip?.midDb ?? 0, -18, 18),
            highDb: clamp(asNumber(raw.eqHighDb) ?? strip?.highDb ?? 0, -18, 18),
            hpfHz: clamp(asNumber(raw.hpfHz) ?? strip?.hpfHz ?? 0, 0, 1200),
            lpfHz: clamp(asNumber(raw.lpfHz) ?? strip?.lpfHz ?? 0, 0, 20_000),
            delaySend: clamp(asNumber(raw.delaySend) ?? strip?.delaySend ?? 0, 0, 1),
            drive: clamp(asNumber(raw.drive) ?? strip?.drive ?? 0, 0, 1),
          };
        }
        if (Object.keys(patch).length === 0) {
          warnings.push({ field: op, message: 'set_track_mix needs at least one mix value.' });
          break;
        }
        project = updateTrackChannel(project, channel.id, patch as never);
        applied.push(op);
        break;
      }

      case 'edit_notes': {
        const trackId = asString(raw.trackId);
        const mode = raw.mode === 'add' || raw.mode === 'remove' || raw.mode === 'shift' ? raw.mode : undefined;
        if (!mode) {
          warnings.push({ field: op, message: 'edit_notes.mode must be add, remove or shift.' });
          break;
        }
        const targets = project.tracks.filter(
          (entry) => !entry.legacyTrackId && (trackId ? entry.id === trackId : true),
        );
        if (targets.length === 0) {
          warnings.push({ field: op, message: 'edit_notes needs a valid trackId (or dynamic tracks).' });
          break;
        }
        const barTicks = ticksPerBar(project.musical.timeSignature);
        project = {
          ...project,
          tracks: project.tracks.map((channel) => {
            if (!targets.some((entry) => entry.id === channel.id)) return channel;
            return {
              ...channel,
              notes: editNotesAt(channel.notes, {
                mode,
                barTicks,
                bar: Math.max(0, Math.round(asNumber(raw.bar) ?? 0)),
                step: Math.round(asNumber(raw.step) ?? 0),
                pitch: asNumber(raw.pitch),
                deltaSteps: Math.round(asNumber(raw.deltaSteps) ?? 1),
                gridTicks: TICKS_PER_STEP,
              }),
            };
          }),
        };
        applied.push(op);
        break;
      }

      case 'thin_notes': {
        const trackId = asString(raw.trackId);
        const channel = trackId ? project.tracks.find((entry) => entry.id === trackId) : undefined;
        if (!channel) {
          warnings.push({ field: op, message: 'thin_notes needs a valid trackId.' });
          break;
        }
        const barTicks = ticksPerBar(project.musical.timeSignature);
        project = updateTrackChannel(project, channel.id, {
          notes: thinNotesInRange(
            channel.notes,
            0,
            Math.max(1, channel.loopTicks),
            barTicks,
            clamp(asNumber(raw.keepRatio) ?? 0.5, 0, 1),
            Math.round(asNumber(raw.seed) ?? 1),
          ),
        });
        applied.push(op);
        break;
      }

      default:
        warnings.push({ field: 'operations', message: `Unknown operation "${op}" — skipped.` });
    }
  }

  project = syncSongLoops(project, beforeSongTicks, warnings);

  const saved = await saveSongFile(project, {
    path: loaded.path,
    // Keep the project id, so the browser row and the file stay one song.
    id: loaded.meta.id,
    brief: loaded.meta.brief,
    seed: loaded.meta.seed,
    persona: project.metadata.persona,
  });

  return {
    ok: true,
    path: saved.path,
    applied,
    warnings,
    summary: summarizeProject(project),
  };
}

/* ------------------------------------------------------------------ *
 * SongScript (v2.3)
 * ------------------------------------------------------------------ */

function scriptPayload(args: Record<string, unknown>): unknown {
  return isRecord(args.script) ? args.script : args;
}

export function scriptGuideTool(): Record<string, unknown> {
  return scriptGuidePayload();
}

/** The 13 genre templates, with their section rationale and full script. */
export function templatesTool(args: Record<string, unknown> = {}): Record<string, unknown> {
  const id = asString(args.id);
  const matches = id ? GENRE_TEMPLATES.filter((template) => template.id === id) : GENRE_TEMPLATES;
  return {
    ok: true,
    count: matches.length,
    templates: matches.map((template) => ({
      id: template.id,
      name: template.name,
      family: template.family,
      signature: template.signature,
      title: template.script.title,
      key: template.script.key,
      bpm: template.script.bpm,
      meter: template.script.meter,
      bars: template.script.form.reduce((sum, section) => sum + section.bars, 0),
      sections: template.script.form.map((section) => ({
        name: section.name,
        bars: section.bars,
        energy: section.energy,
        why: section.why,
      })),
      script: template.script,
    })),
  };
}

export function validateScriptTool(args: Record<string, unknown> = {}): Record<string, unknown> {
  try {
    const { script, warnings } = validateSongScript(scriptPayload(args));
    return { ok: true, script, warnings, schema: SONG_SCRIPT_SCHEMA, example: EXAMPLE_SCRIPT };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      schema: SONG_SCRIPT_SCHEMA,
    };
  }
}

export async function compileScriptTool(
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const result = compileSongScript(scriptPayload(args));
  let project = result.project;
  let repairs: string[] = [];
  if (args.autoRepair === true) {
    const repaired = autoRepairProject(project, result.script.style ?? 'house_club', result.seed);
    project = repaired.project;
    repairs = repaired.repairs;
  }
  const path = songPath(asString(args.out) ?? project.title);
  const saved = await saveSongFile(project, {
    path,
    brief: { script: result.script },
    seed: result.seed,
    persona: project.metadata.persona,
  });

  const response: Record<string, unknown> = {
    ok: true,
    path: saved.path,
    seed: result.seed,
    summary:
      args.autoRepair === true
        ? summaryFor(project, result.summary as unknown as Record<string, unknown>)
        : result.summary,
    warnings: result.warnings,
    script: result.script,
    ...(args.autoRepair === true
      ? { repairs, audit: analyzeProject(project) }
      : {}),
  };

  if (args.render === true) {
    response.render = await renderProjectToFiles(project, {
      name: project.title,
      seed: result.seed,
    });
  }

  return response;
}

/* ------------------------------------------------------------------ *
 * Render
 * ------------------------------------------------------------------ */

export async function renderTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const target = asString(args.song ?? args.path);
  if (!target) throw new Error('render needs a song path.');
  const loaded = await loadSongFile(target);

  const result: RenderResult = await renderProjectToFiles(loaded.project, {
    outDir: asString(args.out),
    name: asString(args.name),
    seed: asNumber(args.seed) ?? loaded.meta.seed,
    beats: args.beats !== false,
    midi: args.midi === true,
    tailSec: asNumber(args.tailSec),
  });

  return {
    ok: true,
    song: loaded.path,
    ...result,
  };
}

interface BridgeFetchLike {
  (
    url: string,
    init?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ): Promise<{ ok: boolean; status?: number; json(): Promise<unknown> }>;
}


/* ------------------------------------------------------------------ *
 * Live closed-loop tools (v3.18, Phase 8)
 * ------------------------------------------------------------------ */

/** POST JSON to the open studio bridge; network failure returns a clear no-open-studio result. */
export async function bridgeRequest(
  path: string,
  body: unknown = {},
  options: { bridgeOrigin?: string; token?: string } = {},
): Promise<Record<string, unknown>> {
  const bridgeOrigin = options.bridgeOrigin ?? process.env.PULSEDECK_BRIDGE ?? 'http://localhost:4400';
  const fetchImpl = (globalThis as unknown as { fetch?: BridgeFetchLike }).fetch;
  if (!fetchImpl) return { ok: false, error: 'This runtime has no fetch.' };
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const token = (options.token ?? process.env.PULSEDECK_TOKEN)?.trim();
  if (token) headers['x-pulsedeck-token'] = token;
  try {
    const response = await fetchImpl(`${bridgeOrigin}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body ?? {}),
    });
    const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const ok = response.ok && parsed.ok !== false;
    if (!ok) {
      return {
        ...parsed,
        ok: false,
        status: response.status,
        error:
          typeof parsed.error === 'string'
            ? parsed.error
            : `Bridge rejected ${path} (HTTP ${response.status ?? 'error'}).`,
        bridge: bridgeOrigin,
      };
    }
    return { ...parsed, ok: true, bridge: bridgeOrigin };
  } catch {
    return {
      ok: false,
      error: `No open studio at ${bridgeOrigin}. Start the dev server (npm run dev), open the studio, then retry.`,
      reason: 'no open studio',
      bridge: bridgeOrigin,
    };
  }
}

/** pulsedeck_action — validated AgentActions to the open studio. */
export async function liveActionTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const incoming = args.actions !== undefined ? args.actions : args.action;
  if (incoming === undefined) {
    return { ok: false, error: 'pulsedeck_action needs an "action" object or an "actions" array.' };
  }
  const actions = Array.isArray(incoming) ? incoming : [incoming];
  if (actions.length === 0) {
    return { ok: false, error: 'pulsedeck_action received an empty actions array.' };
  }
  return bridgeRequest('/agent/action', { actions });
}

/** pulsedeck_preview — cloned apply + compact diff (+ optional measure); never mutates. */
export async function previewTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const incoming = args.actions !== undefined ? args.actions : args.action;
  if (incoming === undefined) {
    return { ok: false, error: 'pulsedeck_preview needs an "action" object or an "actions" array.' };
  }
  return bridgeRequest('/agent/preview', {
    actions: Array.isArray(incoming) ? incoming : [incoming],
    measure: args.measure === true,
    ...(args.seed !== undefined ? { seed: args.seed } : {}),
    ...(args.normalizeLufs !== undefined ? { normalizeLufs: args.normalizeLufs } : {}),
    ...(args.audio !== undefined ? { audio: args.audio === true } : {}),
    ...(args.channelId !== undefined ? { channelId: args.channelId } : {}),
  });
}

/** pulsedeck_measure (live) — measure the open studio's latest synced snapshot. */
export async function liveMeasureTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return bridgeRequest('/agent/measure', {
    ...(args.seed !== undefined ? { seed: args.seed } : {}),
    ...(args.normalizeLufs !== undefined ? { normalizeLufs: args.normalizeLufs } : {}),
    ...(args.audio !== undefined ? { audio: args.audio === true } : {}),
    ...(args.channelId !== undefined ? { channelId: args.channelId } : {}),
    ...(args.projectRevision !== undefined
      ? { projectRevision: args.projectRevision }
      : args.revision !== undefined
        ? { projectRevision: args.revision }
        : {}),
    ...(args.snapshotHash !== undefined ? { snapshotHash: args.snapshotHash } : {}),
  });
}

/** pulsedeck_revert — restore a snapshot seq through SSE, subject to current locks. */
export async function revertTool(args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  if (args.toSeq === undefined) {
    return { ok: false, error: 'pulsedeck_revert needs an integer "toSeq" (see the handbook snapshots list).' };
  }
  return bridgeRequest('/agent/revert', { toSeq: args.toSeq });
}

/**
 * Push a compiled or improved project into the open browser studio at
 * `PULSEDECK_BRIDGE`, forwarding `PULSEDECK_TOKEN` when configured.
 */
export async function pushProjectToBridge(
  project: UniversalProject,
  options: { bridgeOrigin?: string; token?: string } = {},
): Promise<Record<string, unknown>> {
  const bridgeOrigin = options.bridgeOrigin ?? process.env.PULSEDECK_BRIDGE ?? 'http://localhost:4400';
  const fetchImpl = (globalThis as unknown as { fetch?: BridgeFetchLike }).fetch;
  if (!fetchImpl) return { ok: false, reason: 'This runtime has no fetch — studio push skipped.' };

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const token = (options.token ?? process.env.PULSEDECK_TOKEN)?.trim();
  if (token) headers['x-pulsedeck-token'] = token;

  try {
    const response = await fetchImpl(`${bridgeOrigin}/agent/load`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ project, live: true }),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok && body.ok === true, ...body, bridge: bridgeOrigin };
  } catch {
    return {
      ok: false,
      reason: `No open studio at ${bridgeOrigin} — the song was still saved to disk.`,
      bridge: bridgeOrigin,
    };
  }
}


