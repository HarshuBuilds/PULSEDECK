/**
 * PulseDeck — validated agent action pipeline (v2.1).
 *
 * Every surface that accepts an agent instruction (the HTTP bridge, the CLI and
 * the MCP server) funnels through `normalizeAction`. That is the whole safety
 * story: an agent may only send the documented intents, numbers are clamped to
 * musical ranges, harmonics are resolved through the scale table, and unknown
 * fields are dropped rather than trusted.
 *
 * This module is pure and browser-safe (no `vite`, no `node:` imports) so the
 * same validation runs in the studio, in tests and in a headless process.
 */

import { sanitizeSections } from './actionDispatcher';
import { migrateProject } from '../state/migrations';
import {
  firstNotationError,
  parseChordSymbol,
  parseDrumPattern,
  parseNoteLine,
  NOTATION_MAX_LENGTH,
} from '../music/scoreNotation';
import { getInstrument } from '../audio/instrumentCatalog';
import { ENSEMBLE_IDS, getEnsemble } from '../music/genreEnsembles';
import { SCALES } from '../music/scales';
import {
  ACOUSTIC_SPACES,
  FX_PRESETS,
  FX_UNIT_TYPES,
  MAX_MASTER_FX_UNITS,
  SPATIAL_PRESETS,
  normalizeSpatialConfig,
  TIME_SIGNATURES,
  TRACK_ROLES,
  normalizeFxUnit,
  normalizeNoteEvents,
  type FxUnit,
  type FxUnitType,
  type TrackRole,
} from '../types/universal';
import { isShowPresetId, SHOW_PRESET_IDS } from '../stage/showPresets';
import {
  TRACK_IDS,
  type AgentAction,
  type NarrationTone,
  type PersonaId,
  type ScaleName,
  type SongSection,
  type StepEvent,
  type TrackId,
} from '../types/studio';

/** A rejected instruction, with a message written for an agent to read. */
export class ActionError extends Error {}

export const SCALE_IDS = Object.keys(SCALES) as ScaleName[];
export const PERSONA_IDS: PersonaId[] = [
  'phonk',
  'lofi',
  'synthwave',
  'jazz',
  'orchestral',
  'world',
];
export const TRACK_ID_SET: readonly string[] = TRACK_IDS;
export const MAX_ACTIONS_PER_REQUEST = 32;

export type ActionOf<T extends AgentAction['type']> = Extract<AgentAction, { type: T }>;

/* ------------------------------------------------------------------ *
 * Field validators
 * ------------------------------------------------------------------ */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function numberIn(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

export function textIn(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, max);
}

function noteOf(raw: Record<string, unknown>): string | undefined {
  return textIn(raw.note, 160);
}

export function parseScale(value: unknown): ScaleName | undefined {
  return typeof value === 'string' && SCALE_IDS.includes(value as ScaleName)
    ? (value as ScaleName)
    : undefined;
}

export function parsePersona(value: unknown): PersonaId | undefined {
  return typeof value === 'string' && PERSONA_IDS.includes(value as PersonaId)
    ? (value as PersonaId)
    : undefined;
}

/** Accept a sparse or dense pattern and return a valid 16-step lane. */
export function parseSteps(value: unknown): StepEvent[] | undefined {
  if (!Array.isArray(value)) return undefined;

  const steps: StepEvent[] = Array.from({ length: 16 }, (_, step) => ({
    step,
    active: false,
    velocity: 0,
  }));

  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const index = Math.round(Number(entry.step));
    if (!Number.isFinite(index) || index < 0 || index > 15) continue;

    const event: StepEvent = {
      step: index,
      active: entry.active === true,
      velocity: numberIn(entry.velocity, 0, 1) ?? 0.8,
    };
    const degree = numberIn(entry.degree, -14, 14);
    if (degree !== undefined) event.degree = Math.round(degree);
    if (entry.glide === true) event.glide = true;
    if (entry.accent === true) event.accent = true;
    steps[index] = event;
  }

  return steps;
}

function parseNoteEvents(value: unknown): ReturnType<typeof normalizeNoteEvents> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const notes = normalizeNoteEvents(value.slice(0, 64), { idPrefix: 'agent' });
  return notes.length > 0 ? notes : undefined;
}

function parseTrackRole(value: unknown): TrackRole | undefined {
  return typeof value === 'string' && (TRACK_ROLES as readonly string[]).includes(value)
    ? (value as TrackRole)
    : undefined;
}

function parseDegrees(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const degrees = value
    .map((entry) => numberIn(entry, -14, 14))
    .filter((entry): entry is number => entry !== undefined)
    .map((entry) => Math.round(entry))
    .slice(0, 32);
  return degrees.length > 0 ? degrees : undefined;
}

function parseSections(value: unknown): SongSection[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;

  const sections: SongSection[] = [];
  value.slice(0, 8).forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const activeTracks = Array.isArray(entry.activeTracks)
      ? entry.activeTracks.filter(
          (trackId): trackId is TrackId =>
            typeof trackId === 'string' && TRACK_ID_SET.includes(trackId),
        )
      : [...TRACK_IDS];

    sections.push({
      id: textIn(entry.id, 32) ?? `section-${index + 1}`,
      name: (textIn(entry.name, 24) ?? `SECTION ${index + 1}`).toUpperCase(),
      bars: Math.round(numberIn(entry.bars, 1, 64) ?? 4),
      activeTracks,
      filterTargetHz: numberIn(entry.filterTargetHz, 60, 18000) ?? 12000,
      driveTarget: numberIn(entry.driveTarget, 0, 1) ?? 0.6,
    });
  });

  return sections.length > 0 ? sections : undefined;
}

const TONES: NarrationTone[] = ['info', 'action', 'success', 'warn'];

/* ------------------------------------------------------------------ *
 * The one normalizer
 * ------------------------------------------------------------------ */

/** Turn any agent payload into a legal, fully-typed AgentAction. */
export function normalizeAction(raw: unknown): AgentAction {
  if (!isRecord(raw)) {
    throw new ActionError('Each action must be a JSON object with a "type" field.');
  }

  switch (raw.type) {
    case 'set_stage': {
      const action: ActionOf<'set_stage'> = { type: 'set_stage' };
      const bpm = numberIn(raw.bpm, 60, 200);
      const scale = parseScale(raw.scale);
      const title = textIn(raw.title, 48);
      const swing = numberIn(raw.swing, 0, 1);
      const persona = parsePersona(raw.persona);
      const note = noteOf(raw);
      if (bpm !== undefined) action.bpm = Math.round(bpm);
      if (scale) action.scale = scale;
      if (title) action.title = title;
      if (swing !== undefined) action.swing = swing;
      if (persona) action.persona = persona;
      if (note) action.note = note;
      return action;
    }

    case 'sculpt_drums': {
      const pattern = parseSteps(raw.pattern);
      const euclidean = isRecord(raw.euclidean)
        ? {
            pulses: Math.round(numberIn(raw.euclidean.pulses, 1, 16) ?? 6),
            steps: Math.round(numberIn(raw.euclidean.steps, 1, 64) ?? 16),
          }
        : undefined;
      if (!pattern && !euclidean) {
        throw new ActionError('sculpt_drums needs a "pattern" or an "euclidean" grid.');
      }
      const action: ActionOf<'sculpt_drums'> = { type: 'sculpt_drums' };
      if (pattern) action.pattern = pattern;
      if (euclidean) action.euclidean = euclidean;
      const humanize = numberIn(raw.humanize, 0, 1);
      const note = noteOf(raw);
      if (humanize !== undefined) action.humanize = humanize;
      if (note) action.note = note;
      return action;
    }

    case 'lay_bassline': {
      const pattern = parseSteps(raw.pattern);
      const degrees = parseDegrees(raw.degrees);
      if (!pattern && !degrees) {
        throw new ActionError('lay_bassline needs a "pattern" or "degrees" array.');
      }
      const action: ActionOf<'lay_bassline'> = { type: 'lay_bassline' };
      if (pattern) action.pattern = pattern;
      if (degrees) action.degrees = degrees;
      const glideEvery = numberIn(raw.glideEvery, 0, 32);
      const note = noteOf(raw);
      if (glideEvery !== undefined) action.glideEvery = Math.round(glideEvery);
      if (note) action.note = note;
      return action;
    }

    case 'add_hook': {
      const pattern = parseSteps(raw.pattern);
      const degrees = parseDegrees(raw.degrees);
      if (!pattern && !degrees) {
        throw new ActionError('add_hook needs a "pattern" or "degrees" array.');
      }
      const action: ActionOf<'add_hook'> = { type: 'add_hook' };
      if (pattern) action.pattern = pattern;
      if (degrees) action.degrees = degrees;
      if (raw.voice === 'cowbell' || raw.voice === 'fm' || raw.voice === 'saw') {
        action.voice = raw.voice;
      }
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'add_pad': {
      const pattern = parseSteps(raw.pattern);
      const degrees = parseDegrees(raw.degrees);
      if (!pattern && !degrees) {
        throw new ActionError('add_pad needs a "pattern" or "degrees" array.');
      }
      const action: ActionOf<'add_pad'> = { type: 'add_pad' };
      if (pattern) action.pattern = pattern;
      if (degrees) action.degrees = degrees;
      if (raw.voices === 4 || raw.voices === 3) action.voices = raw.voices;
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'set_macros': {
      const drive = numberIn(raw.drive, 0, 1);
      const sidechain = numberIn(raw.sidechain, 0, 1);
      const swing = numberIn(raw.swing, 0, 1);
      const filterHz = numberIn(raw.filterHz, 60, 18000);
      if (
        drive === undefined &&
        sidechain === undefined &&
        swing === undefined &&
        filterHz === undefined
      ) {
        throw new ActionError('set_macros needs at least one of drive, sidechain, swing, filterHz.');
      }
      const action: ActionOf<'set_macros'> = { type: 'set_macros' };
      if (drive !== undefined) action.drive = drive;
      if (sidechain !== undefined) action.sidechain = sidechain;
      if (swing !== undefined) action.swing = swing;
      if (filterHz !== undefined) action.filterHz = filterHz;
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'add_track': {
      const role = parseTrackRole(raw.role);
      if (!role) {
        throw new ActionError(`add_track.role must be one of: ${TRACK_ROLES.join(', ')}.`);
      }
      const action: ActionOf<'add_track'> = { type: 'add_track', role };
      const name = textIn(raw.name, 24);
      const instrumentId = textIn(raw.instrumentId, 48);
      const notes = parseNoteEvents(raw.notes);
      const note = noteOf(raw);
      if (name) action.name = name;
      if (instrumentId) action.instrumentId = instrumentId;
      if (notes) action.notes = notes;
      if (note) action.note = note;
      return action;
    }

    case 'remove_track': {
      const trackId = textIn(raw.trackId, 64);
      if (!trackId) throw new ActionError('remove_track needs a "trackId" (a channel id).');
      const action: ActionOf<'remove_track'> = { type: 'remove_track', trackId };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'add_instrument': {
      const instrumentId = textIn(raw.instrumentId, 48);
      const definition = instrumentId ? getInstrument(instrumentId) : undefined;
      if (!definition) {
        throw new ActionError('add_instrument needs a valid catalog "instrumentId".');
      }
      const action: ActionOf<'add_instrument'> = {
        type: 'add_instrument',
        instrumentId: definition.instrumentId,
      };
      const name = textIn(raw.name, 24);
      const notes = parseNoteEvents(raw.notes);
      const note = noteOf(raw);
      if (name) action.name = name;
      if (notes) action.notes = notes;
      if (note) action.note = note;
      return action;
    }

    case 'swap_instrument': {
      const trackId = textIn(raw.trackId, 64);
      const instrumentId = textIn(raw.instrumentId, 48);
      const definition = instrumentId ? getInstrument(instrumentId) : undefined;
      if (!trackId) throw new ActionError('swap_instrument needs a "trackId".');
      if (!definition) {
        throw new ActionError('swap_instrument needs a valid catalog "instrumentId".');
      }
      const action: ActionOf<'swap_instrument'> = {
        type: 'swap_instrument',
        trackId,
        instrumentId: definition.instrumentId,
      };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'load_ensemble': {
      const ensemble = typeof raw.ensembleId === 'string' ? getEnsemble(raw.ensembleId) : undefined;
      if (!ensemble) {
        throw new ActionError(`load_ensemble needs one of: ${ENSEMBLE_IDS.join(', ')}.`);
      }
      const action: ActionOf<'load_ensemble'> = {
        type: 'load_ensemble',
        ensembleId: ensemble.id,
        mode: raw.mode === 'replace' ? 'replace' : 'add',
      };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'set_meter': {
      if (
        typeof raw.timeSignature !== 'string' ||
        !(TIME_SIGNATURES as readonly string[]).includes(raw.timeSignature)
      ) {
        throw new ActionError(`set_meter needs one of: ${TIME_SIGNATURES.join(', ')}.`);
      }
      const action: ActionOf<'set_meter'> = {
        type: 'set_meter',
        timeSignature: raw.timeSignature as '4/4' | '3/4' | '6/8',
      };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'set_acoustics': {
      if (typeof raw.space !== 'string' || !(raw.space in ACOUSTIC_SPACES)) {
        throw new ActionError(`set_acoustics needs one of: ${Object.keys(ACOUSTIC_SPACES).join(', ')}.`);
      }
      const action: ActionOf<'set_acoustics'> = {
        type: 'set_acoustics',
        space: raw.space as keyof typeof ACOUSTIC_SPACES,
      };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'set_spatial': {
      const action: ActionOf<'set_spatial'> = { type: 'set_spatial' };
      const hasParams =
        raw.mode !== undefined ||
        raw.azimuthDeg !== undefined ||
        raw.width !== undefined ||
        raw.depth !== undefined ||
        raw.crossfeed !== undefined ||
        raw.orbitRateHz !== undefined ||
        raw.orbitPattern !== undefined ||
        raw.bassMono !== undefined ||
        raw.syncToStage !== undefined;
      if (raw.clear === true) {
        action.clear = true;
      } else if (typeof raw.preset === 'string') {
        if (!(raw.preset in SPATIAL_PRESETS)) {
          throw new ActionError(
            `Unknown spatial preset "${raw.preset}". Known: ${Object.keys(SPATIAL_PRESETS).join(', ')}.`,
          );
        }
        action.preset = raw.preset;
        if (hasParams) {
          const parsed = normalizeSpatialConfig({ ...SPATIAL_PRESETS[raw.preset], ...raw });
          if (parsed) {
            action.mode = parsed.mode;
            action.azimuthDeg = parsed.azimuthDeg;
            action.width = parsed.width;
            action.depth = parsed.depth;
            action.crossfeed = parsed.crossfeed;
            action.orbitRateHz = parsed.orbitRateHz;
            action.orbitPattern = parsed.orbitPattern;
            action.bassMono = parsed.bassMono;
            action.syncToStage = parsed.syncToStage;
          }
          delete action.preset;
        }
      } else if (hasParams) {
        const mode = raw.mode;
        if (
          mode !== undefined &&
          mode !== 'off' &&
          mode !== 'spatial' &&
          mode !== 'hall' &&
          mode !== 'crossfeed' &&
          mode !== 'orbit'
        ) {
          throw new ActionError('set_spatial.mode must be off, spatial, hall, crossfeed or orbit.');
        }
        const pattern = raw.orbitPattern;
        if (
          pattern !== undefined &&
          pattern !== 'circle' &&
          pattern !== 'figure8' &&
          pattern !== 'pendulum' &&
          pattern !== 'spiral'
        ) {
          throw new ActionError('set_spatial.orbitPattern must be circle, figure8, pendulum or spiral.');
        }
        const num = (key: string, min: number, max: number): number | undefined => {
          const value = raw[key];
          if (value === undefined) return undefined;
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new ActionError(`set_spatial.${key} must be a finite number.`);
          }
          return Math.min(max, Math.max(min, value));
        };
        const parsed = normalizeSpatialConfig({
          mode: mode ?? 'spatial',
          ...(raw.azimuthDeg !== undefined ? { azimuthDeg: raw.azimuthDeg } : {}),
          ...(raw.width !== undefined ? { width: raw.width } : {}),
          ...(raw.depth !== undefined ? { depth: raw.depth } : {}),
          ...(raw.crossfeed !== undefined ? { crossfeed: raw.crossfeed } : {}),
          ...(raw.orbitRateHz !== undefined ? { orbitRateHz: raw.orbitRateHz } : {}),
          ...(raw.orbitPattern !== undefined ? { orbitPattern: raw.orbitPattern } : {}),
          ...(raw.bassMono !== undefined ? { bassMono: raw.bassMono } : {}),
          syncToStage: raw.syncToStage === true,
        });
        if (!parsed) throw new ActionError('set_spatial received invalid parameters.');
        if (mode !== undefined) action.mode = parsed.mode;
        action.azimuthDeg = num('azimuthDeg', -90, 90) ?? parsed.azimuthDeg;
        action.width = num('width', 0, 2) ?? parsed.width;
        action.depth = num('depth', 0, 1) ?? parsed.depth;
        action.crossfeed = num('crossfeed', 0, 1) ?? parsed.crossfeed;
        action.orbitRateHz = num('orbitRateHz', 0, 2) ?? parsed.orbitRateHz;
        action.orbitPattern = parsed.orbitPattern;
        action.bassMono = num('bassMono', 0, 400) ?? parsed.bassMono;
        if (raw.syncToStage !== undefined) action.syncToStage = raw.syncToStage === true;
      } else {
        throw new ActionError('set_spatial needs clear, a preset or mode/parameter fields.');
      }
      if (raw.note !== undefined) action.note = String(raw.note);
      return action as ActionOf<'set_spatial'>;
    }

    case 'direct_show': {
      if (typeof raw.preset !== 'string' || !isShowPresetId(raw.preset)) {
        throw new ActionError(`direct_show.preset must be one of ${SHOW_PRESET_IDS.join(', ')}.`);
      }
      const action: ActionOf<'direct_show'> = { type: 'direct_show', preset: raw.preset };
      if (raw.note !== undefined) action.note = String(raw.note);
      return action as ActionOf<'direct_show'>;
    }

    case 'write_notation': {
      const trackId = textIn(raw.trackId, 64);
      if (!trackId) throw new ActionError('write_notation needs a "trackId" (a channel id).');
      if (typeof raw.score !== 'string' || raw.score.trim() === '') {
        throw new ActionError('write_notation needs a non-empty "score" string.');
      }
      if (raw.score.length > NOTATION_MAX_LENGTH) {
        throw new ActionError(`write_notation.score is limited to ${NOTATION_MAX_LENGTH} characters.`);
      }
      const kind =
        raw.kind === 'notes' || raw.kind === 'drums' || raw.kind === 'chords'
          ? raw.kind
          : undefined;
      if (raw.kind !== undefined && kind === undefined) {
        throw new ActionError('write_notation.kind must be notes, drums or chords.');
      }
      // Validate tokens now so a bad notation string never reaches a studio.
      if (kind === 'chords') {
        const tokens = raw.score.split(/\s+/).filter((token) => token && token !== '|');
        tokens.forEach((token, index) => {
          if (!parseChordSymbol(token)) {
            throw new ActionError(
              `write_notation bar ${index + 1}: unknown chord symbol "${token}".`,
            );
          }
        });
      } else if (kind === 'drums') {
        const parsed = parseDrumPattern(raw.score);
        const firstError = firstNotationError(parsed);
        if (firstError) throw new ActionError(`write_notation: ${firstError}`);
      } else if (kind === 'notes') {
        const parsed = parseNoteLine(raw.score);
        const firstError = firstNotationError(parsed);
        if (firstError) throw new ActionError(`write_notation: ${firstError}`);
      } else {
        // Kind omitted: accept either a note line or a drum alphabet grid.
        const parsedNotes = parseNoteLine(raw.score);
        const parsedDrums = parseDrumPattern(raw.score);
        if (firstNotationError(parsedNotes) && firstNotationError(parsedDrums)) {
          throw new ActionError(`write_notation: ${firstNotationError(parsedNotes)}`);
        }
      }
      const action: ActionOf<'write_notation'> = {
        type: 'write_notation',
        trackId,
        score: raw.score.trim(),
      };
      if (kind) action.kind = kind;
      const startBar = numberIn(raw.startBar, 0, 255);
      const bars = numberIn(raw.bars, 1, 256);
      if (startBar !== undefined) action.startBar = Math.round(startBar);
      if (bars !== undefined) action.bars = Math.round(bars);
      if (raw.replace === false) action.replace = false;
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'set_channel_strip': {
      const trackId = textIn(raw.trackId, 64);
      if (!trackId) throw new ActionError('set_channel_strip needs a \"trackId\" (a channel id).');
      if (!isRecord(raw.strip)) {
        throw new ActionError('set_channel_strip needs a \"strip\" object of fields to change.');
      }
      const source = raw.strip;
      const strip: NonNullable<ActionOf<'set_channel_strip'>['strip']> = {};
      const eq = (key: 'lowDb' | 'midDb' | 'highDb'): void => {
        const value = numberIn(source[key], -18, 18);
        if (value !== undefined) strip[key] = value;
      };
      eq('lowDb'); eq('midDb'); eq('highDb');
      const hpf = numberIn(source.hpfHz, 0, 20000);
      if (hpf !== undefined) strip.hpfHz = hpf;
      const lpf = numberIn(source.lpfHz, 0, 20000);
      if (lpf !== undefined) strip.lpfHz = lpf;
      const delay = numberIn(source.delaySend, 0, 1);
      if (delay !== undefined) strip.delaySend = delay;
      const drive = numberIn(source.drive, 0, 1);
      if (drive !== undefined) strip.drive = drive;
      if (source.compressor === null) {
        strip.compressor = null;
      } else if (source.compressor !== undefined) {
        if (!isRecord(source.compressor)) {
          throw new ActionError('set_channel_strip.compressor must be an object or null.');
        }
        const compRaw = source.compressor;
        const compressor: NonNullable<Exclude<typeof strip.compressor, null | undefined>> = {};
        if (typeof compRaw.enabled === 'boolean') compressor.enabled = compRaw.enabled;
        const threshold = numberIn(compRaw.thresholdDb, -60, 0);
        if (threshold !== undefined) compressor.thresholdDb = threshold;
        const ratio = numberIn(compRaw.ratio, 1, 20);
        if (ratio !== undefined) compressor.ratio = ratio;
        const attack = numberIn(compRaw.attackMs, 0.1, 200);
        if (attack !== undefined) compressor.attackMs = attack;
        const release = numberIn(compRaw.releaseMs, 5, 2000);
        if (release !== undefined) compressor.releaseMs = release;
        const makeup = numberIn(compRaw.makeupDb, -12, 24);
        if (makeup !== undefined) compressor.makeupDb = makeup;
        if (Object.keys(compressor).length === 0) {
          throw new ActionError('set_channel_strip.compressor needs at least one setting.');
        }
        strip.compressor = compressor;
      }
      if (Object.keys(strip).length === 0) {
        throw new ActionError('set_channel_strip.strip needs at least one field to change.');
      }
      const action: ActionOf<'set_channel_strip'> = {
        type: 'set_channel_strip',
        trackId,
        strip,
      };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'set_fx': {
      const hasPreset = typeof raw.preset === 'string';
      const inferred: ActionOf<'set_fx'>['op'] =
        raw.clear === true
          ? 'clear'
          : hasPreset
            ? 'preset'
            : raw.bypass !== undefined && raw.units === undefined
              ? 'bypass'
              : 'set';
      const op = raw.op === undefined ? inferred : raw.op;
      if (op !== 'set' && op !== 'clear' && op !== 'bypass' && op !== 'preset') {
        throw new ActionError('set_fx.op must be set, clear, bypass or preset.');
      }
      const action: ActionOf<'set_fx'> = { type: 'set_fx', op };
      if (op === 'preset') {
        if (!hasPreset) throw new ActionError('set_fx preset needs a \"preset\" id.');
        const preset = String(raw.preset);
        if (!(preset in FX_PRESETS)) {
          throw new ActionError(
            `Unknown FX preset \"${preset}\". Known: ${Object.keys(FX_PRESETS).join(', ')}.`,
          );
        }
        action.preset = preset;
      } else if (op === 'set') {
        if (!Array.isArray(raw.units) || raw.units.length === 0) {
          throw new ActionError('set_fx with op \"set\" needs a non-empty \"units\" array.');
        }
        if (raw.units.length > MAX_MASTER_FX_UNITS) {
          throw new ActionError(`set_fx accepts at most ${MAX_MASTER_FX_UNITS} units.`);
        }
        const units: FxUnit[] = [];
        raw.units.forEach((entry, index) => {
          if (!isRecord(entry)) {
            throw new ActionError(`set_fx.units[${index}] must be an object.`);
          }
          const type = entry.type;
          if (typeof type !== 'string' || !(FX_UNIT_TYPES as readonly string[]).includes(type)) {
            throw new ActionError(
              `set_fx.units[${index}].type must be one of ${FX_UNIT_TYPES.join(', ')}.`,
            );
          }
          units.push(normalizeFxUnit(type as FxUnitType, entry.params, entry.bypass === true));
        });
        action.units = units;
      } else if (op === 'bypass') {
        const index = numberIn(raw.index, 0, MAX_MASTER_FX_UNITS - 1);
        if (index === undefined) {
          throw new ActionError('set_fx bypass needs an "index" (0–7).');
        }
        if (typeof raw.bypass !== 'boolean') {
          throw new ActionError('set_fx bypass needs a boolean "bypass".');
        }
        action.index = Math.round(index);
        action.bypass = raw.bypass;
      }
      if (raw.units !== undefined && op !== 'set') {
        throw new ActionError('set_fx.units is only valid with op "set".');
      }
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'develop_section': {
      const sectionIndex = Math.round(numberIn(raw.sectionIndex, 0, 63) ?? 0);
      const validVariations = ['repeat', 'answer', 'invert', 'octave', 'displace', 'thin'] as const;
      const variation = validVariations.includes(raw.variation as (typeof validVariations)[number])
        ? (raw.variation as (typeof validVariations)[number])
        : 'answer';
      if (raw.variation !== undefined && variation !== raw.variation) {
        throw new ActionError(
          `develop_section.variation must be one of ${validVariations.join(', ')}.`,
        );
      }
      const action: ActionOf<'develop_section'> = {
        type: 'develop_section',
        sectionIndex,
        variation,
      };
      const trackId = textIn(raw.trackId, 64);
      if (trackId) action.trackId = trackId;
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'add_response': {
      const sectionIndex = Math.round(numberIn(raw.sectionIndex, 0, 63) ?? 0);
      const action: ActionOf<'add_response'> = { type: 'add_response', sectionIndex };
      const trackId = textIn(raw.trackId, 64);
      if (trackId) action.trackId = trackId;
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'arrange_timeline': {
      const sections = parseSections(raw.sections);
      if (!sections) {
        throw new ActionError('arrange_timeline needs a non-empty "sections" array.');
      }
      const action: ActionOf<'arrange_timeline'> = {
        type: 'arrange_timeline',
        sections: sanitizeSections(sections),
      };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'load_project': {
      if (!isRecord(raw.project)) {
        throw new ActionError('load_project needs a schema-2 "project" object.');
      }
      const project = migrateProject(raw.project, { source: 'agent-load' }).project;
      const action: ActionOf<'load_project'> = { type: 'load_project', project };
      const note = noteOf(raw);
      if (note) action.note = note;
      return action;
    }

    case 'transport': {
      if (
        raw.command !== 'play' &&
        raw.command !== 'pause' &&
        raw.command !== 'stop' &&
        raw.command !== 'jump'
      ) {
        throw new ActionError('transport.command must be play, pause, stop or jump.');
      }
      const action: ActionOf<'transport'> = { type: 'transport', command: raw.command };
      const sectionId = textIn(raw.sectionId, 32);
      const note = noteOf(raw);
      if (sectionId) action.sectionId = sectionId;
      if (note) action.note = note;
      return action;
    }

    case 'narrate': {
      const message = textIn(raw.message, 180);
      if (!message) throw new ActionError('narrate needs a "message".');
      const action: ActionOf<'narrate'> = { type: 'narrate', message };
      if (typeof raw.tone === 'string' && TONES.includes(raw.tone as NarrationTone)) {
        action.tone = raw.tone as NarrationTone;
      }
      return action;
    }

    default:
      throw new ActionError(
        `Unknown action type "${String(raw.type)}". Valid types: set_stage, sculpt_drums, lay_bassline, add_hook, add_pad, set_macros, add_track, remove_track, add_instrument, swap_instrument, load_ensemble, set_meter, set_acoustics, write_notation, set_channel_strip, set_fx, set_spatial, direct_show, develop_section, add_response, arrange_timeline, load_project, transport, narrate.`,
      );
  }
}

/* ------------------------------------------------------------------ *
 * Machine-readable schema (handbook, MCP tools, docs)
 * ------------------------------------------------------------------ */

export const ACTION_SCHEMA = {
  set_stage: {
    bpm: 'number 60–200',
    scale: SCALE_IDS,
    title: 'string (max 48)',
    swing: 'number 0–1',
    persona: PERSONA_IDS,
    note: 'optional plain-English narration',
  },
  sculpt_drums: {
    euclidean: '{ pulses: 1–16, steps: 16 }',
    pattern: 'StepEvent[16] — { step, active, velocity, accent }',
    humanize: 'number 0–1',
    note: 'optional',
  },
  lay_bassline: {
    degrees: 'number[] — scale degrees, 0 = root, negatives drop octaves, range −14…14',
    glideEvery: 'integer — portamento every Nth hit',
    pattern: 'StepEvent[16] with glide flags',
    note: 'optional',
  },
  add_hook: {
    degrees: 'number[] — usually 7–14 for the upper octave',
    voice: ['cowbell', 'fm', 'saw'],
    pattern: 'StepEvent[16]',
    note: 'optional',
  },
  add_pad: {
    degrees: 'number[] — chord roots, 3 or 4 voices',
    voices: [3, 4],
    pattern: 'StepEvent[16]',
    note: 'optional',
  },
  set_macros: {
    drive: 'number 0–1 (808 tanh drive)',
    sidechain: 'number 0–1 (kick duck depth)',
    swing: 'number 0–1 (MPC 16th shuffle)',
    filterHz: 'number 60–18000 (master low-pass)',
    note: 'optional',
  },
  add_track: {
    role: TRACK_ROLES,
    name: 'optional label (max 24)',
    instrumentId: 'optional PulseDeck instrument id',
    notes: 'NoteEvent[] — { tick, pitch[], velocity[], durationTicks, glide?, expression? }; one event may be a chord',
    note: 'optional',
  },
  remove_track: {
    trackId: 'stable channel id from now.channels',
    note: 'optional',
  },
  add_instrument: {
    instrumentId: 'catalog id — see GET /agent/instruments',
    name: 'optional label (max 24)',
    notes: 'optional NoteEvent[] for the new track',
    note: 'optional',
  },
  swap_instrument: {
    trackId: 'stable channel id',
    instrumentId: 'catalog id',
    note: 'optional',
  },
  load_ensemble: {
    ensembleId: ENSEMBLE_IDS,
    mode: ['add', 'replace'],
    note: 'optional',
  },
  set_meter: {
    timeSignature: TIME_SIGNATURES,
    note: 'optional',
  },
  set_acoustics: {
    space: Object.keys(ACOUSTIC_SPACES),
    note: 'optional',
  },
  write_notation: {
    trackId: 'a dynamic channel id from now.channels',
    score: 'compact notation string (max 4000 chars): notes "C4:2 D4 E4! | G4> A4" or drums "k - h k | s - h k" or chords "Cmaj9 Am7"',
    kind: ['notes', 'drums', 'chords'],
    startBar: 'integer 0–255 (default 0)',
    bars: 'integer 1–256 (default: parsed line length; tiles to fill)',
    replace: 'boolean (default true; false appends)',
    note: 'optional',
  },
  set_channel_strip: {
    trackId: 'a channel id from now.channels',
    strip: {
      lowDb: '−18…18 dB (optional)',
      midDb: '−18…18 dB (optional)',
      highDb: '−18…18 dB (optional)',
      hpfHz: '0 (bypass) or 20…20000 Hz (optional)',
      lpfHz: '0 (bypass) or 20…20000 Hz (optional)',
      delaySend: '0…1 (optional)',
      drive: '0…1 (optional)',
      compressor: {
        enabled: 'boolean (optional)',
        thresholdDb: '−60…0 (optional)',
        ratio: '1…20 (optional)',
        attackMs: '0.1…200 (optional)',
        releaseMs: '5…2000 (optional)',
        makeupDb: '−12…24 (optional)',
        remove: 'send compressor: null to remove it',
      },
    },
    note: 'optional',
  },
  set_fx: {
    op: ['set', 'clear', 'bypass', 'preset'],
    preset: Object.keys(FX_PRESETS),
    units: 'FxUnit[] — { type: chorus|phaser|tremolo|lofi, bypass?, params? } (op set)',
    index: 'integer 0–7 (op bypass)',
    bypass: 'boolean (op bypass)',
    note: 'optional',
  },
  direct_show: {
    preset: SHOW_PRESET_IDS,
    note: 'optional',
  },
  set_spatial: {
    clear: 'true removes the spatial stage',
    preset: Object.keys(SPATIAL_PRESETS),
    mode: ['off', 'spatial', 'hall', 'crossfeed', 'orbit'],
    azimuthDeg: '−90…90',
    width: '0…2',
    depth: '0…1',
    crossfeed: '0…1',
    orbitRateHz: '0…2',
    orbitPattern: ['circle', 'figure8', 'pendulum', 'spiral'],
    bassMono: '0…400 Hz',
    syncToStage: 'boolean',
    note: 'optional',
  },
  develop_section: {
    sectionIndex: 'integer 0–63 — index into the project sections',
    variation: ['repeat', 'answer', 'invert', 'octave', 'displace', 'thin'],
    trackId: 'optional channel id; omitted = every cast channel in the section',
    note: 'optional',
  },
  add_response: {
    sectionIndex: 'integer 0–63 — target section; answers the previous section call',
    trackId: 'optional channel id',
    note: 'optional',
  },
  arrange_timeline: {
    sections: 'SongSection[] — { id, name, bars 1–64, activeTracks, filterTargetHz, driveTarget }',
    note: 'optional',
  },
  load_project: {
    project: 'a complete schema-2 UniversalProject (tracks, sections, musical)',
    note: 'optional',
  },
  transport: {
    command: ['play', 'pause', 'stop', 'jump'],
    sectionId: 'required for jump — a section id from the current timeline',
    note: 'optional',
  },
  narrate: {
    message: 'string (max 180) — shown as a stage pill',
    tone: ['info', 'action', 'success', 'warn'],
  },
} as const;
