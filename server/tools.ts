/**
 * PulseDeck — agent tool implementations (v2.1).
 *
 * One function per capability, returning plain serialisable objects. The CLI
 * and the MCP server are both thin adapters over this file, so a tool call and
 * a terminal command always do exactly the same thing.
 */

import { INSTRUMENT_CATALOG, catalogSummary, getInstrument } from '../src/audio/instrumentCatalog';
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
import { addTrackChannel, removeTrackChannel, updateTrackChannel } from '../src/state/universalProject';
import {
  ACOUSTIC_SPACES,
  type AcousticSpaceId,
  type TimeSignature,
  type UniversalProject,
} from '../src/types/universal';
import type { ScaleName } from '../src/types/studio';
import { renderProjectToFiles, type RenderResult } from './render';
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

  const instruments = INSTRUMENT_CATALOG.filter((instrument) => {
    if (category && instrument.category !== category) return false;
    if (genre && !instrument.genres.includes(genre as never)) return false;
    if (query) {
      const haystack = `${instrument.instrumentId} ${instrument.name} ${instrument.description}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  })
    .slice(0, limit)
    .map((instrument) => ({
      instrumentId: instrument.instrumentId,
      name: instrument.name,
      category: instrument.category,
      role: instrument.role,
      genres: instrument.genres,
      noteRange: instrument.noteRange,
      backend: instrument.backend,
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
  const path = songPath(asString(args.out) ?? result.project.title);
  const saved = await saveSongFile(result.project, {
    path,
    brief,
    seed: result.seed,
    persona: result.project.metadata.persona,
  });

  const response: Record<string, unknown> = {
    ok: true,
    path: saved.path,
    style: result.style,
    seed: result.seed,
    summary: result.summary,
    warnings: result.warnings,
  };

  if (args.render === true) {
    response.render = await renderProjectToFiles(result.project, {
      name: result.project.title,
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
 * Edit
 * ------------------------------------------------------------------ */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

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
  const path = songPath(asString(args.out) ?? result.project.title);
  const saved = await saveSongFile(result.project, {
    path,
    brief: { script: result.script },
    seed: result.seed,
    persona: result.project.metadata.persona,
  });

  const response: Record<string, unknown> = {
    ok: true,
    path: saved.path,
    seed: result.seed,
    summary: result.summary,
    warnings: result.warnings,
    script: result.script,
  };

  if (args.render === true) {
    response.render = await renderProjectToFiles(result.project, {
      name: result.project.title,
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
  });

  return {
    ok: true,
    song: loaded.path,
    ...result,
  };
}


