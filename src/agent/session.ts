/**
 * PulseDeck — one session state machine for every agent surface (v2.1).
 *
 * The browser bridge, the CLI and the MCP server all hold a `SessionState` and
 * apply validated actions with `applyAction`. Keeping this in one pure module
 * means an action accepted over HTTP is byte-for-byte the action the command
 * line applies — the parity is structural, not a promise.
 */

import { getInstrument } from '../audio/instrumentCatalog';
import { createDefaultDna } from '../dna/sonicDna';
import { applyEnsemble, type EnsembleId } from '../music/genreEnsembles';
import { STARTER_PRESETS } from '../music/presets';
import { migrateProject, projectToLegacy } from '../state/migrations';
import {
  addTrackChannel,
  removeTrackChannel,
  syncUniversalFromLegacy,
  updateTrackChannel,
} from '../state/universalProject';
import { ACOUSTIC_SPACES } from '../types/universal';
import type { TrackChannel, UniversalProject } from '../types/universal';
import type {
  AgentAction,
  LockedPattern,
  PersonaId,
  ScaleName,
  SonicDNA,
  SongProject,
  TrackId,
} from '../types/studio';
import { TRACK_IDS } from '../types/studio';
import {
  ActionError,
  MAX_ACTIONS_PER_REQUEST,
  isRecord,
  normalizeAction,
  numberIn,
  parsePersona,
  parseScale,
  parseSteps,
  textIn,
} from './actions';
import {
  basslineFromDegrees,
  drumPatternFromEuclidean,
  hookFromDegrees,
  padFromDegrees,
  sanitizeSections,
} from './actionDispatcher';
import { applyWriteNotation } from './notationAction';
import { applySectionVariation } from './arrangementAction';
import { applyChannelStripPatch, applyFxAction } from './mixAction';
import { applySpatialAction } from './spatialAction';

export interface SessionState {
  project: SongProject;
  /** Canonical schema-2 song, including dynamic tracks. */
  universal: UniversalProject;
  dna: SonicDNA;
  /** Recently applied actions, newest last (the handbook shows the last few). */
  history: AgentAction[];
  seq: number;
  /** Monotonic project revision, bumped whenever the document changes. */
  revision: number;
}

export function cloneProject(project: SongProject): SongProject {
  return {
    ...project,
    tracks: {
      drums: project.tracks.drums.map((event) => ({ ...event })),
      bass808: project.tracks.bass808.map((event) => ({ ...event })),
      hook: project.tracks.hook.map((event) => ({ ...event })),
      pad: project.tracks.pad.map((event) => ({ ...event })),
    },
    sections: project.sections.map((section) => ({
      ...section,
      activeTracks: [...section.activeTracks],
    })),
  };
}

export interface SessionOptions {
  project?: SongProject;
  persona?: PersonaId;
  dna?: SonicDNA;
  source?: string;
}

/** A fresh session mirrors the studio's own boot state. */
export function createSession(options: SessionOptions = {}): SessionState {
  const legacy = cloneProject(options.project ?? STARTER_PRESETS[0]!.project);
  const persona = options.persona ?? 'phonk';
  return {
    project: legacy,
    universal: migrateProject(legacy, { persona, source: options.source ?? 'agent-session' }).project,
    dna: options.dna ?? createDefaultDna(),
    history: [],
    seq: 0,
    revision: 0,
  };
}

/* ------------------------------------------------------------------ *
 * Apply
 * ------------------------------------------------------------------ */

/** Mirror one validated action onto the session's authoritative state. */
export function applyAction(state: SessionState, action: AgentAction): void {
  const project = state.project;

  switch (action.type) {
    case 'set_stage':
      if (action.bpm !== undefined) project.bpm = action.bpm;
      if (action.scale) project.scale = action.scale;
      if (action.title) project.title = action.title.toUpperCase();
      if (action.swing !== undefined) project.swing = action.swing;
      break;

    case 'sculpt_drums':
      project.tracks.drums =
        action.pattern ??
        drumPatternFromEuclidean(action.euclidean?.pulses ?? 6, action.humanize ?? 0.15);
      break;

    case 'lay_bassline':
      project.tracks.bass808 =
        action.pattern ?? basslineFromDegrees(action.degrees ?? [0, -1, 0, 3, 0, -1], action.glideEvery ?? 0);
      break;

    case 'add_hook':
      project.tracks.hook = action.pattern ?? hookFromDegrees(action.degrees ?? [7, 10, 8, 12]);
      break;

    case 'add_pad':
      project.tracks.pad =
        action.pattern ?? padFromDegrees(action.degrees ?? [0, 2, 4], action.voices ?? 3);
      break;

    case 'set_macros':
      if (action.drive !== undefined) project.drive = action.drive;
      if (action.sidechain !== undefined) project.sidechain = action.sidechain;
      if (action.swing !== undefined) project.swing = action.swing;
      if (action.filterHz !== undefined) project.filterHz = action.filterHz;
      break;

    case 'add_track': {
      const next = addTrackChannel(state.universal, {
        role: action.role,
        name: action.name,
        instrumentId: action.instrumentId,
        notes: action.notes,
      });
      state.universal = next;
      state.project = projectToLegacy(next);
      break;
    }

    case 'remove_track': {
      state.universal = removeTrackChannel(state.universal, action.trackId);
      state.project = projectToLegacy(state.universal);
      break;
    }

    case 'add_instrument': {
      const definition = getInstrument(action.instrumentId);
      if (!definition) break;
      const next = addTrackChannel(state.universal, {
        role: definition.role,
        name: action.name ?? definition.name,
        instrumentId: definition.instrumentId,
        notes: action.notes,
      });
      state.universal = next;
      state.project = projectToLegacy(next);
      break;
    }

    case 'swap_instrument': {
      const definition = getInstrument(action.instrumentId);
      if (!definition) break;
      if (!state.universal.tracks.some((channel) => channel.id === action.trackId)) break;
      const next = updateTrackChannel(state.universal, action.trackId, {
        instrumentId: definition.instrumentId,
        category: definition.category,
        role: definition.role,
        reverbSend: definition.reverbSend,
        sidechainAmount: definition.sidechainAmount,
        instrumentSettings: { backend: definition.backend, voice: definition.voice },
      });
      state.universal = next;
      state.project = projectToLegacy(next);
      break;
    }

    case 'load_ensemble': {
      const result = applyEnsemble(
        state.universal,
        action.ensembleId as EnsembleId,
        action.mode ?? 'add',
      );
      state.universal = result.project;
      state.project = projectToLegacy(result.project);
      break;
    }

    case 'set_meter':
      state.universal = {
        ...state.universal,
        musical: { ...state.universal.musical, timeSignature: action.timeSignature },
      };
      break;

    case 'set_acoustics':
      state.universal = {
        ...state.universal,
        acoustics: { ...ACOUSTIC_SPACES[action.space] },
      };
      break;

    case 'write_notation': {
      const result = applyWriteNotation(state.universal, {
        trackId: action.trackId,
        score: action.score,
        kind: action.kind,
        startBar: action.startBar,
        bars: action.bars,
        replace: action.replace,
      });
      state.universal = result.project;
      state.project = projectToLegacy(result.project);
      break;
    }

    case 'set_channel_strip': {
      const result = applyChannelStripPatch(state.universal, action.trackId, action.strip);
      state.universal = result.project;
      state.project = projectToLegacy(result.project);
      break;
    }

    case 'set_fx': {
      const result = applyFxAction(state.universal, action);
      state.universal = result.project;
      state.project = projectToLegacy(result.project);
      break;
    }

    case 'set_spatial': {
      const result = applySpatialAction(state.universal, action);
      state.universal = result.project;
      state.project = projectToLegacy(result.project);
      break;
    }

    case 'direct_show': {
      state.universal = { ...state.universal, show: { preset: action.preset } };
      state.project = projectToLegacy(state.universal);
      break;
    }

    case 'develop_section':
    case 'add_response': {
      const variation = action.type === 'add_response' ? 'answer' : action.variation;
      const result = applySectionVariation(state.universal, {
        sectionIndex: action.sectionIndex,
        variation,
        trackId: action.trackId,
      });
      state.universal = result.project;
      state.project = projectToLegacy(result.project);
      break;
    }

    case 'arrange_timeline':
      project.sections = sanitizeSections(action.sections);
      break;

    case 'load_project':
      state.universal = action.project;
      state.project = projectToLegacy(action.project);
      break;

    case 'transport':
    case 'narrate':
      break;
  }
}

export interface ApplyResult {
  applied: string[];
  count: number;
}

/**
 * Normalize and apply one action, a bare array, or `{ actions: [...] }`.
 * The canonical schema-2 document is re-synced after every legacy edit, exactly
 * as the 1.0 bridge has always done.
 */
export function applyActions(
  state: SessionState,
  incoming: unknown[],
  onApplied?: (action: AgentAction, seq: number) => void,
): ApplyResult {
  if (incoming.length === 0) throw new ActionError('No actions were supplied.');
  if (incoming.length > MAX_ACTIONS_PER_REQUEST) {
    throw new ActionError(`A batch may contain at most ${MAX_ACTIONS_PER_REQUEST} actions.`);
  }

  const applied: string[] = [];
  for (const raw of incoming) {
    const action = normalizeAction(raw);
    applyAction(state, action);
    state.universal = syncUniversalFromLegacy(state.universal, state.project);
    state.history.push(action);
    if (state.history.length > 40) state.history.shift();
    state.seq += 1;
    state.revision += 1;
    applied.push(action.type);
    onApplied?.(action, state.seq);
  }

  return { applied, count: applied.length };
}

/** Coerce an HTTP/MCP body into the action array the pipeline expects. */
export function actionsFromBody(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (isRecord(body) && Array.isArray(body.actions)) return body.actions;
  return [body];
}

/* ------------------------------------------------------------------ *
 * Browser sync payloads (/agent/dna)
 * ------------------------------------------------------------------ */

function normalizeLockedPattern(raw: unknown): LockedPattern | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.trackId !== 'string' || !TRACK_IDS.includes(raw.trackId as TrackId)) return null;

  return {
    id: textIn(raw.id, 64) ?? `motif-${Date.now()}`,
    trackId: raw.trackId as TrackId,
    persona: parsePersona(raw.persona) ?? 'phonk',
    pattern: parseSteps(raw.pattern) ?? [],
    lockedAt: numberIn(raw.lockedAt, 0, Number.MAX_SAFE_INTEGER) ?? Date.now(),
  };
}

export function normalizeDna(raw: unknown): SonicDNA {
  const fallback = createDefaultDna();
  if (!isRecord(raw)) return fallback;

  const scoresRaw = isRecord(raw.scores) ? raw.scores : {};
  const range = isRecord(raw.favoriteBpmRange) ? raw.favoriteBpmRange : {};
  const signalsRaw = isRecord(raw.signals) ? raw.signals : {};
  const biasRaw = isRecord(signalsRaw.macroBias) ? signalsRaw.macroBias : {};
  const min = Math.round(numberIn(range.min, 40, 220) ?? fallback.favoriteBpmRange.min);
  const max = Math.round(numberIn(range.max, 40, 220) ?? fallback.favoriteBpmRange.max);

  return {
    scores: {
      phonk: Math.round(numberIn(scoresRaw.phonk, 0, 100) ?? fallback.scores.phonk),
      lofi: Math.round(numberIn(scoresRaw.lofi, 0, 100) ?? fallback.scores.lofi),
      synthwave: Math.round(numberIn(scoresRaw.synthwave, 0, 100) ?? fallback.scores.synthwave),
      jazz: Math.round(numberIn(scoresRaw.jazz, 0, 100) ?? fallback.scores.jazz),
      orchestral: Math.round(
        numberIn(scoresRaw.orchestral, 0, 100) ?? fallback.scores.orchestral,
      ),
      world: Math.round(numberIn(scoresRaw.world, 0, 100) ?? fallback.scores.world),
    },
    favoriteBpmRange: { min: Math.min(min, max), max: Math.max(min, max) },
    preferredScale: parseScale(raw.preferredScale) ?? fallback.preferredScale,
    lockedPatterns: Array.isArray(raw.lockedPatterns)
      ? raw.lockedPatterns
          .slice(0, 32)
          .map(normalizeLockedPattern)
          .filter((motif): motif is LockedPattern => motif !== null)
      : [],
    signals: {
      bpmAverage: numberIn(signalsRaw.bpmAverage, 40, 220) ?? fallback.signals.bpmAverage,
      bpmWeight: Math.round(numberIn(signalsRaw.bpmWeight, 0, 10_000_000) ?? 0),
      macroBias: {
        drive: numberIn(biasRaw.drive, 0, 1) ?? fallback.signals.macroBias.drive,
        sidechain: numberIn(biasRaw.sidechain, 0, 1) ?? fallback.signals.macroBias.sidechain,
        swing: numberIn(biasRaw.swing, 0, 1) ?? fallback.signals.macroBias.swing,
        filterHz: numberIn(biasRaw.filterHz, 60, 18000) ?? fallback.signals.macroBias.filterHz,
        padWidth: numberIn(biasRaw.padWidth, 0, 1) ?? fallback.signals.macroBias.padWidth,
      },
      keeps: Math.round(numberIn(signalsRaw.keeps, 0, 1_000_000) ?? 0),
    },
    updatedAt: numberIn(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? Date.now(),
  };
}

/** Accept a 1.0 or schema-2 project from a browser/CLI and migrate it. */
export function normalizeUniversalProject(raw: unknown): UniversalProject | undefined {
  if (!isRecord(raw)) return undefined;
  if (!isRecord(raw.tracks) && !Array.isArray(raw.tracks)) return undefined;
  return migrateProject(raw, { source: 'tool-sync' }).project;
}

/* ------------------------------------------------------------------ *
 * Read models
 * ------------------------------------------------------------------ */

/** Channel rows the handbook and every tool exposes. */
export function describeChannels(project: UniversalProject): Record<string, unknown>[] {
  return project.tracks.map((channel: TrackChannel) => ({
    id: channel.id,
    name: channel.name,
    role: channel.role,
    instrumentId: channel.instrumentId,
    category: channel.category,
    legacyTrackId: channel.legacyTrackId ?? null,
    noteEvents: channel.notes.length,
    polyphonic: channel.notes.some((note) => note.pitch.length > 1),
    maxChordSize: channel.notes.reduce((max, note) => Math.max(max, note.pitch.length), 0),
    longestNoteTicks: channel.notes.reduce((max, note) => Math.max(max, note.durationTicks), 0),
    loopTicks: channel.loopTicks,
    volume: channel.volume,
    pan: channel.pan,
    reverbSend: channel.reverbSend,
    sidechainAmount: channel.sidechainAmount,
    mute: channel.mute,
    solo: channel.solo,
  }));
}

/** Everything an agent needs to understand the current song. */
export function describeSong(state: SessionState): Record<string, unknown> {
  const { project, universal } = state;
  const totalBars = project.sections.reduce((total, section) => total + section.bars, 0);

  return {
    title: project.title,
    bpm: project.bpm,
    scale: project.scale,
    key: universal.musical.key,
    timeSignature: universal.musical.timeSignature,
    trackCount: universal.tracks.length,
    acoustics: universal.acoustics.id,
    swing: project.swing,
    sidechain: project.sidechain,
    drive: project.drive,
    filterHz: project.filterHz,
    totalBars,
    durationSec: Number(
      (totalBars * 4 * (60 / Math.max(1, project.bpm))).toFixed(3),
    ),
    sections: project.sections.map((section, index) => ({
      index,
      id: section.id,
      name: section.name,
      bars: section.bars,
      activeTracks: section.activeTracks,
      filterTargetHz: section.filterTargetHz,
      driveTarget: section.driveTarget,
    })),
    tracks: Object.fromEntries(
      TRACK_IDS.map((trackId) => {
        const lane = project.tracks[trackId];
        return [
          trackId,
          {
            hits: lane.filter((event) => event.active).length,
            pattern: lane.map((event) => (event.active ? 'x' : '.')).join(''),
          },
        ];
      }),
    ),
    channels: describeChannels(universal),
    recentActions: state.history.slice(-6).map((action) => action.type),
  };
}

/** Persona/scale aliases an agent can ask for without knowing the enum. */
export const SCALE_ALIASES: Record<string, ScaleName> = {
  d: 'D_phrygian',
  d_phrygian: 'D_phrygian',
  dphrygian: 'D_phrygian',
  phrygian: 'D_phrygian',
  f: 'F_minor',
  f_minor: 'F_minor',
  fminor: 'F_minor',
  minor: 'F_minor',
  a: 'A_dorian',
  a_dorian: 'A_dorian',
  adorian: 'A_dorian',
  dorian: 'A_dorian',
  c: 'C_minor_pentatonic',
  c_minor_pentatonic: 'C_minor_pentatonic',
  cminorpentatonic: 'C_minor_pentatonic',
  pentatonic: 'C_minor_pentatonic',
};
