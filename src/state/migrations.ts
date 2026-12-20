/**
 * PulseDeck — project schema migration (1.0 → 1.1 / schema 2).
 *
 * 1.0 documents are plain `SongProject` JSON: four fixed lanes of 16 steps,
 * implicit 4/4, no version marker. 1.1 documents are `UniversalProject` with
 * dynamic channels, polyphonic tick-based notes and explicit musical settings.
 *
 * `migrateProject()` accepts either shape — plus the wrappers PulseDeck already
 * writes in saved projects, sessions and export files — and always returns a
 * valid schema-2 document. `projectToLegacy()` projects a schema-2 document back
 * onto the four-lane deck, so every 1.0 screen, engine path and export keeps
 * working without knowing the new model exists.
 *
 * The conversion is lossless for 1.0 lanes:
 *
 *   lane pattern  → channel.steps (verbatim, 16 slots)
 *   lane length   → channel.loopTicks (steps × 240)
 *   volume / pan  → channel.volume / channel.pan
 *   sections      → activeTrackIds (lane channels get stable ids)
 *
 * The generated `channel.notes` are a musical view of the same pattern. They are
 * what new tracks and later milestones read; the 1.0 deck continues to read the
 * untouched step projection.
 */

import { SCALES, degreeToMidi } from '../music/scales';
import { STARTER_PRESETS } from '../music/presets';
import { hasAutomation, normalizeAutomation } from '../audio/automation';
import { isShowPresetId } from '../stage/showPresets';
import type {
  ChannelMix,
  PersonaId,
  ScaleName,
  SongProject,
  SongSection,
  StepEvent,
  TrackId,
} from '../types/studio';
import { TRACK_IDS, type GrooveTemplateId } from '../types/studio';
import { isGrooveTemplateId } from '../music/groove';
import {
  ACOUSTIC_SPACES,
  DEFAULT_ACOUSTIC_SPACE,
  DEFAULT_LOOP_TICKS,
  DEFAULT_TIME_SIGNATURE,
  INSTRUMENT_CATEGORIES,
  PROJECT_SCHEMA_VERSION,
  TICKS_PER_STEP,
  TRACK_ROLES,
  channelLoopSteps,
  channelStripOf,
  createNoteEvent,
  normalizeFxRack,
  normalizeSpatialConfig,
  normalizeVoicePolish,
  drumMidiForVelocity,
  meterLabel,
  normalizeNoteEvents,
  type AcousticSpaceId,
  type ChannelBackend,
  type ChannelStrip,
  type ChannelVoice,
  type InstrumentCategory,
  type InstrumentSettings,
  type NoteEvent,
  type NoteExpression,
  type PitchClass,
  type TimeSignature,
  type TrackChannel,
  type TrackRole,
  type UniversalProject,
  type UniversalSection,
} from '../types/universal';

const STEPS_PER_BAR = 16;
const MAX_SECTIONS = 8;
const MAX_BARS = 64;
const DEFAULT_CHANNEL_VOLUME = 1;
const DEFAULT_CHANNEL_PAN = 0;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

const clamp01 = (value: number): number => clamp(value, 0, 1);

const finiteOr = (value: unknown, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const CHANNEL_VOICES: readonly ChannelVoice[] = ['titan808', 'cowbell', 'fm', 'saw', 'pad', 'drums'];
const PITCH_CLASSES: readonly PitchClass[] = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

function parseCategory(value: unknown, fallback: InstrumentCategory): InstrumentCategory {
  return typeof value === 'string' && (INSTRUMENT_CATEGORIES as readonly string[]).includes(value)
    ? (value as InstrumentCategory)
    : fallback;
}

function parseRole(value: unknown, fallback: TrackRole): TrackRole {
  return typeof value === 'string' && (TRACK_ROLES as readonly string[]).includes(value)
    ? (value as TrackRole)
    : fallback;
}

function parseVoice(value: unknown, fallback: ChannelVoice): ChannelVoice {
  return typeof value === 'string' && (CHANNEL_VOICES as readonly string[]).includes(value)
    ? (value as ChannelVoice)
    : fallback;
}

function parsePitchClass(value: unknown, fallback: PitchClass): PitchClass {
  return typeof value === 'string' && (PITCH_CLASSES as readonly string[]).includes(value)
    ? (value as PitchClass)
    : fallback;
}

/** Every legal key: 12 roots × 8 modes. Must track `SCALES`, not the 1.0 set. */
const SCALE_IDS: readonly ScaleName[] = Object.keys(SCALES) as ScaleName[];

// Six shipped personas. 1.0 documents only used the first three; the newer
// ones must survive schema-2 reloads and shared documents unchanged.
export const PERSONA_IDS: readonly PersonaId[] = [
  'phonk',
  'lofi',
  'synthwave',
  'jazz',
  'orchestral',
  'world',
];

/** Tonic implied by every legal key. */
export const SCALE_TONIC: Record<ScaleName, PitchClass> = Object.fromEntries(
  (Object.keys(SCALES) as ScaleName[]).map((id) => [id, id.split('_')[0] as PitchClass]),
) as Record<ScaleName, PitchClass>;

/** 1.0 lane → v2 channel identity. Names and instruments stay recognisable. */
export interface LegacyLaneDefinition {
  name: string;
  instrumentId: string;
  category: InstrumentCategory;
  role: TrackRole;
  order: number;
  settings: InstrumentSettings;
}

export const LEGACY_LANE_DEFINITIONS: Record<TrackId, LegacyLaneDefinition> = {
  drums: {
    name: 'KICK & PERC',
    instrumentId: 'trap_drums',
    category: 'drums',
    role: 'drums',
    order: 0,
    settings: { backend: 'procedural', voice: 'drums' },
  },
  bass808: {
    name: 'TITAN 808',
    instrumentId: 'titan_808',
    category: 'bass',
    role: 'bass',
    order: 1,
    settings: { backend: 'procedural', voice: 'titan808' },
  },
  hook: {
    name: 'LEAD HOOK',
    instrumentId: 'metallic_hook',
    category: 'melody',
    role: 'melody',
    order: 2,
    settings: { backend: 'procedural', voice: 'cowbell' },
  },
  pad: {
    name: 'ATMOS PAD',
    instrumentId: 'atmos_pad',
    category: 'pads',
    role: 'pads',
    order: 3,
    settings: { backend: 'procedural', voice: 'pad' },
  },
};

export const LEGACY_CHANNEL_IDS: Record<TrackId, string> = {
  drums: 'channel-drums',
  bass808: 'channel-bass808',
  hook: 'channel-hook',
  pad: 'channel-pad',
};

export interface MigrationOptions {
  persona?: PersonaId;
  /** Injectable clock keeps migration deterministic in tests. */
  now?: number;
  source?: string;
}

export interface MigrationResult {
  project: UniversalProject;
  /** True when a 1.0 (or version-less) document was upgraded. */
  migrated: boolean;
  /** 0 = unrecognised/defaulted, 1 = 1.0, 2 = current. */
  fromVersion: number;
  warnings: string[];
}

/* ------------------------------------------------------------------ *
 * Normalisation helpers
 * ------------------------------------------------------------------ */

function emptySteps(): StepEvent[] {
  return Array.from({ length: STEPS_PER_BAR }, (_, step) => ({
    step,
    active: false,
    velocity: 0,
  }));
}

/** Coerce one 1.0 lane into exactly sixteen legal slots. */
export function normalizeLegacySteps(input: unknown): StepEvent[] {
  const steps = emptySteps();
  if (!Array.isArray(input)) return steps;

  for (const raw of input.slice(0, 64)) {
    if (!isRecord(raw)) continue;
    const index = Math.round(Number(raw.step));
    if (!Number.isFinite(index) || index < 0 || index >= STEPS_PER_BAR) continue;

    const event: StepEvent = {
      step: index,
      active: raw.active === true,
      velocity: clamp01(Number(raw.velocity ?? 0)),
    };
    const degree = Math.round(Number(raw.degree));
    if (Number.isFinite(degree)) event.degree = clamp(degree, -14, 14);
    if (raw.glide === true) event.glide = true;
    if (raw.accent === true) event.accent = true;
    const length = Math.round(Number(raw.length));
    if (Number.isFinite(length) && length > 1) {
      event.length = Math.min(STEPS_PER_BAR, Math.max(1, length));
    }
    // v3.10 — tracker columns survive both directions of the projection. Only
    // non-default values are written, so older documents stay byte-identical.
    const microOffset = Number(raw.microOffset);
    if (Number.isFinite(microOffset) && microOffset !== 0) {
      event.microOffset = clamp(microOffset, -0.5, 0.5);
    }
    const probability = Number(raw.probability);
    if (Number.isFinite(probability) && probability < 1) {
      event.probability = clamp01(probability);
    }
    const ratchet = Math.round(Number(raw.ratchet));
    if (Number.isFinite(ratchet) && ratchet > 1) {
      event.ratchet = Math.min(4, Math.max(2, ratchet)) as 2 | 3 | 4;
    }
    if (raw.ratchetSlope === 'up' || raw.ratchetSlope === 'down') {
      event.ratchetSlope = raw.ratchetSlope;
    }
    const strumMs = Number(raw.strumMs);
    if (Number.isFinite(strumMs) && strumMs > 0) {
      event.strumMs = clamp(strumMs, 0, 60);
    }
    steps[index] = event;
  }

  return steps;
}

function parseScale(value: unknown, fallback: ScaleName): ScaleName {
  return typeof value === 'string' && (SCALE_IDS as readonly string[]).includes(value)
    ? (value as ScaleName)
    : fallback;
}

function parsePersona(value: unknown, fallback: PersonaId): PersonaId {
  return typeof value === 'string' && (PERSONA_IDS as readonly string[]).includes(value)
    ? (value as PersonaId)
    : fallback;
}

function parseTimeSignature(value: unknown): TimeSignature {
  return value === '4/4' || value === '3/4' || value === '6/8' ? value : DEFAULT_TIME_SIGNATURE;
}

function parseAcoustics(value: unknown, fallback: AcousticSpaceId): AcousticSpaceId {
  if (typeof value === 'string' && value in ACOUSTIC_SPACES) return value as AcousticSpaceId;
  if (isRecord(value) && typeof value.id === 'string' && value.id in ACOUSTIC_SPACES) {
    return value.id as AcousticSpaceId;
  }
  return fallback;
}

function normalizeTitle(value: unknown): string {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, 48)
    : 'UNTITLED SESSION';
}

function parseSections(value: unknown, channelIds: string[]): UniversalSection[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [
      {
        id: 'section-1',
        name: 'SECTION 1',
        bars: 4,
        activeTrackIds: [...channelIds],
        filterTargetHz: 12000,
        driveTarget: 0.5,
      },
    ];
  }

  const sections: UniversalSection[] = [];
  for (const raw of value.slice(0, MAX_SECTIONS)) {
    if (!isRecord(raw)) continue;
    const index = sections.length;
    const active = Array.isArray(raw.activeTrackIds)
      ? raw.activeTrackIds.filter(
          (id): id is string => typeof id === 'string' && channelIds.includes(id),
        )
      : Array.isArray(raw.activeTracks)
        ? (raw.activeTracks
            .map((id) => (typeof id === 'string' && id in LEGACY_CHANNEL_IDS
              ? LEGACY_CHANNEL_IDS[id as TrackId]
              : null))
            .filter((id): id is string => id !== null && channelIds.includes(id)))
        : [...channelIds];

    sections.push({
      id:
        typeof raw.id === 'string' && raw.id.trim() !== ''
          ? raw.id.trim().slice(0, 32)
          : `section-${index + 1}`,
      name:
        typeof raw.name === 'string' && raw.name.trim() !== ''
          ? raw.name.trim().slice(0, 24).toUpperCase()
          : `SECTION ${index + 1}`,
      bars: Math.round(clamp(finiteOr(raw.bars, 4), 1, MAX_BARS)),
      activeTrackIds: active,
      filterTargetHz: clamp(finiteOr(raw.filterTargetHz, 12000), 60, 18000),
      driveTarget: clamp01(finiteOr(raw.driveTarget, 0.5)),
      ...(Number.isFinite(Number(raw.energy)) ? { energy: clamp01(Number(raw.energy)) } : {}),
    });
  }

  if (sections.length === 0) {
    return [
      {
        id: 'section-1',
        name: 'SECTION 1',
        bars: 4,
        activeTrackIds: [...channelIds],
        filterTargetHz: 12000,
        driveTarget: 0.5,
      },
    ];
  }
  return sections;
}

/* ------------------------------------------------------------------ *
 * 1.0 lane → polyphonic events
 * ------------------------------------------------------------------ */

/** Steps until the next active slot — how long a pad chord is held. */
export function stepsUntilNextHit(
  pattern: StepEvent[],
  currentStep: number,
  length = STEPS_PER_BAR,
): number {
  for (let offset = 1; offset <= length; offset += 1) {
    if (pattern[(currentStep + offset) % length]?.active) return offset;
  }
  return 4;
}

function buildStepExpression(event: StepEvent, includeAccent: boolean): NoteExpression | undefined {
  const expression: NoteExpression = {};
  if (includeAccent && event.accent) expression.articulation = 'accent';
  if (typeof event.probability === 'number' && Number.isFinite(event.probability) && event.probability < 1) {
    expression.probability = clamp01(event.probability);
  }
  if (typeof event.ratchet === 'number' && Number.isFinite(event.ratchet) && event.ratchet > 1) {
    expression.ratchet = Math.min(4, Math.max(2, Math.round(event.ratchet))) as 2 | 3 | 4;
  }
  if (event.ratchetSlope === 'up' || event.ratchetSlope === 'down') {
    expression.ratchetSlope = event.ratchetSlope;
  }
  if (typeof event.strumMs === 'number' && Number.isFinite(event.strumMs) && event.strumMs > 0) {
    expression.strumMs = clamp(event.strumMs, 0, 60);
  }
  return Object.keys(expression).length > 0 ? expression : undefined;
}

/**
 * The polyphonic musical view of a 1.0 step lane. Bass/hook carry one pitch per
 * event; the pad lane carries a triad (or a seventh when accented), and every
 * event keeps the lane's real gate length so a sustained part stays sustained.
 */
export function stepsToNoteEvents(
  trackId: TrackId,
  steps: StepEvent[],
  scale: ScaleName,
  loopSteps = STEPS_PER_BAR,
): NoteEvent[] {
  const events: NoteEvent[] = [];
  const length = Math.max(1, Math.min(STEPS_PER_BAR, Math.round(loopSteps)));
  const loopTicks = length * TICKS_PER_STEP;

  for (let step = 0; step < length; step += 1) {
    const event = steps[step];
    if (!event?.active) continue;

    const microOffset =
      typeof event.microOffset === 'number' && Number.isFinite(event.microOffset) && event.microOffset !== 0
        ? clamp(event.microOffset, -0.5, 0.5)
        : 0;
    const microTicks = microOffset !== 0 ? Math.round(microOffset * TICKS_PER_STEP) : 0;
    const tick = step * TICKS_PER_STEP + microTicks;
    const id = `legacy-${trackId}-${step}`;

    if (trackId === 'drums') {
      const expression = buildStepExpression(event, false);
      events.push(
        createNoteEvent(
          {
            id,
            tick,
            pitch: drumMidiForVelocity(event.velocity, event.accent),
            velocity: event.velocity,
            durationTicks: TICKS_PER_STEP,
            ...(expression ? { expression } : {}),
          },
          { loopTicks },
        ),
      );
      continue;
    }

    const root = event.degree ?? (trackId === 'hook' ? 7 : 0);

    if (trackId === 'pad') {
      const voices = event.accent ? 4 : 3;
      const pitches = Array.from({ length: voices }, (_, index) =>
        degreeToMidi(scale, root + index * 2),
      );
      const hold = event.length ?? stepsUntilNextHit(steps, step, length);
      const expression = buildStepExpression(event, false);
      events.push(
        createNoteEvent(
          {
            id,
            tick,
            pitch: pitches,
            velocity: event.velocity,
            durationTicks: hold * TICKS_PER_STEP,
            ...(expression ? { expression } : {}),
          },
          { loopTicks },
        ),
      );
      continue;
    }

    const gate = Math.max(1, Math.round(event.length ?? 1));
    const expression = buildStepExpression(event, true);
    const note = createNoteEvent(
      {
        id,
        tick,
        pitch: degreeToMidi(scale, root),
        velocity: event.velocity,
        durationTicks: gate * TICKS_PER_STEP,
        glide: event.glide === true,
        ...(expression ? { expression } : {}),
      },
      { loopTicks },
    );
    events.push(note);
  }

  return events;
}

/** Closest scale degree for a MIDI note — used when projecting notes back. */
export function midiToDegree(scale: ScaleName, midi: number): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let degree = -14; degree <= 14; degree += 1) {
    const distance = Math.abs(degreeToMidi(scale, degree) - midi);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = degree;
    }
  }
  return best;
}

/**
 * Quantise a dynamic channel's notes onto the 1.0 sixteen-step grid. This is a
 * compatibility projection only (used by the legacy share/step views): the
 * canonical content stays in `channel.notes`.
 */
export function noteEventsToSteps(
  events: NoteEvent[],
  scale: ScaleName,
  role: TrackRole,
  loopSteps = STEPS_PER_BAR,
): StepEvent[] {
  const steps = emptySteps();
  const length = Math.max(1, Math.min(STEPS_PER_BAR, Math.round(loopSteps)));
  const loopTicks = length * TICKS_PER_STEP;

  for (const event of events) {
    const index = Math.round(event.tick / TICKS_PER_STEP) % length;
    if (!Number.isFinite(index) || index < 0 || index >= STEPS_PER_BAR) continue;
    if (steps[index]?.active) continue;

    const velocity = event.velocity.length > 0
      ? event.velocity.reduce((sum, value) => sum + value, 0) / event.velocity.length
      : 0.8;

    const step: StepEvent = {
      step: index,
      active: true,
      velocity: clamp01(velocity),
    };

    if (role === 'drums') {
      if (event.pitch.some((pitch) => pitch >= 46)) step.accent = true;
    } else {
      step.degree = midiToDegree(scale, Math.min(...event.pitch));
      if (event.pitch.length > 1 || event.expression?.articulation === 'accent') step.accent = true;
      if (event.glide) step.glide = true;
      const gate = Math.max(1, Math.round(event.durationTicks / TICKS_PER_STEP));
      if (gate > 1) step.length = Math.min(STEPS_PER_BAR, gate);
    }

    let deltaTicks = event.tick - index * TICKS_PER_STEP;
    if (deltaTicks > loopTicks / 2) deltaTicks -= loopTicks;
    if (deltaTicks < -loopTicks / 2) deltaTicks += loopTicks;
    if (deltaTicks !== 0) {
      const microOffset = clamp(deltaTicks / TICKS_PER_STEP, -0.5, 0.5);
      if (microOffset !== 0) step.microOffset = Number(microOffset.toFixed(4));
    }

    const expr = event.expression;
    if (expr) {
      if (typeof expr.probability === 'number' && Number.isFinite(expr.probability) && expr.probability < 1) {
        step.probability = clamp01(expr.probability);
      }
      if (typeof expr.ratchet === 'number' && Number.isFinite(expr.ratchet) && expr.ratchet > 1) {
        step.ratchet = Math.min(4, Math.max(2, Math.round(expr.ratchet))) as 2 | 3 | 4;
      }
      if (expr.ratchetSlope === 'up' || expr.ratchetSlope === 'down') {
        step.ratchetSlope = expr.ratchetSlope;
      }
      if (typeof expr.strumMs === 'number' && Number.isFinite(expr.strumMs) && expr.strumMs > 0) {
        step.strumMs = clamp(expr.strumMs, 0, 60);
      }
    }

    steps[index] = step;
  }

  return steps;
}

function buildLegacyChannel(
  trackId: TrackId,
  steps: StepEvent[],
  loopSteps: number,
  scale: ScaleName,
): TrackChannel {
  const lane = LEGACY_LANE_DEFINITIONS[trackId];
  return {
    id: LEGACY_CHANNEL_IDS[trackId],
    name: lane.name,
    instrumentId: lane.instrumentId,
    category: lane.category,
    role: lane.role,
    volume: DEFAULT_CHANNEL_VOLUME,
    pan: DEFAULT_CHANNEL_PAN,
    reverbSend: 0,
    sidechainAmount: 1,
    mute: false,
    solo: false,
    notes: stepsToNoteEvents(trackId, steps, scale, loopSteps),
    steps: steps.map((event) => ({ ...event })),
    loopTicks: loopSteps * TICKS_PER_STEP,
    instrumentSettings: { ...lane.settings },
    order: lane.order,
    legacyTrackId: trackId,
  };
}

/* ------------------------------------------------------------------ *
 * Detection
 * ------------------------------------------------------------------ */

function looksLikeLegacyProject(value: unknown): value is SongProject {
  if (!isRecord(value) || !isRecord(value.tracks)) return false;
  const tracks = value.tracks;
  return TRACK_IDS.every((trackId) => Array.isArray(tracks[trackId]));
}

function looksLikeUniversalProject(value: unknown): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    typeof value.schemaVersion === 'number' &&
    value.schemaVersion >= PROJECT_SCHEMA_VERSION &&
    Array.isArray(value.tracks)
  );
}

/** Unwrap the documents PulseDeck already stores in libraries and exports. */
function unwrap(value: unknown, depth = 0): unknown {
  if (depth > 4 || !isRecord(value)) return value;
  if (isRecord(value.universal)) return unwrap(value.universal, depth + 1);
  if (isRecord(value.project)) return unwrap(value.project, depth + 1);
  if (isRecord(value.song)) return unwrap(value.song, depth + 1);
  if (isRecord(value.data) && isRecord(value.data.project)) {
    return unwrap(value.data.project, depth + 1);
  }
  return value;
}

function personaFrom(value: unknown): PersonaId | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.persona === 'string' && (PERSONA_IDS as readonly string[]).includes(value.persona)) {
    return value.persona as PersonaId;
  }
  if (isRecord(value.metadata) && typeof value.metadata.persona === 'string') {
    const persona = value.metadata.persona;
    if ((PERSONA_IDS as readonly string[]).includes(persona)) return persona as PersonaId;
  }
  return undefined;
}

/* ------------------------------------------------------------------ *
 * 1.0 → 2
 * ------------------------------------------------------------------ */

function migrateLegacyProject(
  legacy: SongProject,
  options: MigrationOptions,
  now: number,
): UniversalProject {
  const scale = parseScale(legacy.scale, 'D_phrygian');
  const bpm = Math.round(clamp(Number(legacy.bpm), 60, 200));
  const sectionsValue = Array.isArray(legacy.sections) ? legacy.sections : [];
  const channelIds = TRACK_IDS.map((trackId) => LEGACY_CHANNEL_IDS[trackId]);

  const channels = TRACK_IDS.map((trackId) => {
    const steps = normalizeLegacySteps(legacy.tracks[trackId]);
    const loopSteps = Math.min(
      STEPS_PER_BAR,
      Math.max(1, Math.round(Number(legacy.trackLengths?.[trackId] ?? STEPS_PER_BAR))),
    );
    const channel = buildLegacyChannel(trackId, steps, loopSteps, scale);
    return channel;
  });

  const sections: UniversalSection[] = sectionsValue.length > 0
    ? sectionsValue.slice(0, MAX_SECTIONS).map((section, index) => ({
        id:
          typeof section.id === 'string' && section.id.trim() !== ''
            ? section.id.trim().slice(0, 32)
            : `section-${index + 1}`,
        name:
          typeof section.name === 'string' && section.name.trim() !== ''
            ? section.name.trim().slice(0, 24).toUpperCase()
            : `SECTION ${index + 1}`,
        bars: Math.round(clamp(Number(section.bars), 1, MAX_BARS)),
        activeTrackIds: Array.isArray(section.activeTracks)
          ? section.activeTracks
              .map((trackId) => LEGACY_CHANNEL_IDS[trackId as TrackId])
              .filter((id): id is string => typeof id === 'string' && channelIds.includes(id))
          : [...channelIds],
        filterTargetHz: clamp(Number(section.filterTargetHz), 60, 18000),
        driveTarget: clamp01(Number(section.driveTarget)),
        ...(Number.isFinite(Number(section.energy)) ? { energy: clamp01(Number(section.energy)) } : {}),
      }))
    : parseSections(undefined, channelIds);

  const project: UniversalProject = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: `project-${now.toString(36)}`,
    title: normalizeTitle(legacy.title),
    musical: {
      bpm,
      timeSignature: DEFAULT_TIME_SIGNATURE,
      key: SCALE_TONIC[scale],
      scale,
      swing: clamp01(Number(legacy.swing)),
      ...(isGrooveTemplateId(legacy.grooveTemplate)
        ? { grooveTemplate: legacy.grooveTemplate }
        : {}),
      ...(Number.isFinite(Number(legacy.humanize))
        ? { humanize: clamp01(Number(legacy.humanize)) }
        : {}),
    },
    tracks: channels,
    sections,
    acoustics: ACOUSTIC_SPACES[DEFAULT_ACOUSTIC_SPACE],
    master: {
      drive: clamp01(Number(legacy.drive)),
      sidechain: clamp01(Number(legacy.sidechain)),
      filterHz: clamp(Number(legacy.filterHz), 60, 18000),
      ...(legacy.transitions === true ? { transitions: true } : {}),
    },
    metadata: {
      createdAt: now,
      updatedAt: now,
      persona: options.persona ?? 'phonk',
      migratedFrom: 1,
      source: options.source ?? 'pulse-project',
    },
  };

  if (typeof legacy.variationSeed === 'number' && Number.isFinite(legacy.variationSeed)) {
    project.variationSeed = Math.max(0, Math.round(legacy.variationSeed));
  }

  return project;
}

/* ------------------------------------------------------------------ *
 * 2 → 2 (sanitise whatever a browser/localStorage/agent handed us)
 * ------------------------------------------------------------------ */

function sanitizeUniversalProject(
  raw: Record<string, unknown>,
  options: MigrationOptions,
  now: number,
): UniversalProject {
  const musicalRaw = isRecord(raw.musical) ? raw.musical : {};
  const masterRaw = isRecord(raw.master) ? raw.master : {};
  const metadataRaw = isRecord(raw.metadata) ? raw.metadata : {};
  const scale = parseScale(musicalRaw.scale ?? raw.scale, 'D_phrygian');

  const rawTracks = Array.isArray(raw.tracks) ? raw.tracks : [];
  const tracks: TrackChannel[] = [];

  rawTracks.slice(0, 64).forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const legacyTrackId =
      typeof entry.legacyTrackId === 'string' &&
      (TRACK_IDS as readonly string[]).includes(entry.legacyTrackId)
        ? (entry.legacyTrackId as TrackId)
        : undefined;
    const lane = legacyTrackId ? LEGACY_LANE_DEFINITIONS[legacyTrackId] : null;

    const loopTicks = Math.max(
      TICKS_PER_STEP,
      Math.round(finiteOr(entry.loopTicks, DEFAULT_LOOP_TICKS)) || DEFAULT_LOOP_TICKS,
    );
    // Dynamic channels carry `steps: []` by design (their content is in
    // `notes`). Only normalise to sixteen slots when the channel actually has a
    // 1.0 step projection, otherwise reload would invent 16 empty slots and
    // change the document.
    const stepsInput =
      Array.isArray(entry.steps) && (entry.steps.length > 0 || legacyTrackId)
        ? normalizeLegacySteps(entry.steps)
        : null;
    const notes = Array.isArray(entry.notes)
      ? normalizeNoteEvents(entry.notes, { loopTicks, idPrefix: 'note' })
      : stepsInput
        ? stepsToNoteEvents(legacyTrackId ?? 'drums', stepsInput, scale, Math.round(loopTicks / TICKS_PER_STEP))
        : [];

    const settingsRaw = isRecord(entry.instrumentSettings) ? entry.instrumentSettings : {};
    const id =
      typeof entry.id === 'string' && entry.id.trim() !== ''
        ? entry.id.trim().slice(0, 64)
        : `channel-${index + 1}`;

    const strip = channelStripOf({
      strip: isRecord(entry.strip) ? (entry.strip as unknown as ChannelStrip) : undefined,
    });
    const hasStrip =
      strip.lowDb !== 0 ||
      strip.midDb !== 0 ||
      strip.highDb !== 0 ||
      strip.hpfHz > 0 ||
      strip.lpfHz > 0 ||
      strip.delaySend > 0 ||
      strip.drive > 0 ||
      strip.compressor !== undefined;
    const backend: ChannelBackend | undefined =
      entry.backend === 'SMPLR' || entry.backend === 'LOCAL' || entry.backend === 'DSP'
        ? entry.backend
        : undefined;

    tracks.push({
      id,
      name:
        typeof entry.name === 'string' && entry.name.trim() !== ''
          ? entry.name.trim().slice(0, 24).toUpperCase()
          : lane?.name ?? `TRACK ${index + 1}`,
      instrumentId:
        typeof entry.instrumentId === 'string' && entry.instrumentId.trim() !== ''
          ? entry.instrumentId.trim().slice(0, 48)
          : lane?.instrumentId ?? 'atmos_pad',
      category: parseCategory(entry.category, lane?.category ?? 'pads'),
      role: parseRole(entry.role, lane?.role ?? 'melody'),
      volume: clamp(finiteOr(entry.volume, 1), 0, 1.5),
      pan: clamp(finiteOr(entry.pan, 0), -1, 1),
      ...(isRecord(entry.spatialPlacement)
        ? {
            spatialPlacement: {
              azimuthDeg: clamp(finiteOr((entry.spatialPlacement as Record<string, unknown>).azimuthDeg, 0), -90, 90),
              depth: clamp01(finiteOr((entry.spatialPlacement as Record<string, unknown>).depth, 0)),
            },
          }
        : {}),
      reverbSend: clamp01(finiteOr(entry.reverbSend, 0)),
      sidechainAmount: clamp01(finiteOr(entry.sidechainAmount, 1)),
      mute: entry.mute === true,
      solo: entry.solo === true,
      notes,
      steps: stepsInput ?? [],
      loopTicks,
      instrumentSettings: {
        backend: settingsRaw.backend === 'sampled' ? 'sampled' : 'procedural',
        voice: parseVoice(settingsRaw.voice, lane?.settings.voice ?? 'pad'),
        ...(normalizeVoicePolish(settingsRaw.polish)
          ? { polish: normalizeVoicePolish(settingsRaw.polish) }
          : {}),
        ...(isRecord(settingsRaw.params)
          ? {
              params: Object.fromEntries(
                Object.entries(settingsRaw.params).filter(
                  (entry): entry is [string, string | number | boolean] =>
                    typeof entry[1] === 'string' ||
                    typeof entry[1] === 'number' ||
                    typeof entry[1] === 'boolean',
                ),
              ),
            }
          : {}),
      },
      order: Math.round(finiteOr(entry.order, index)),
      ...(legacyTrackId ? { legacyTrackId } : {}),
      ...(hasStrip ? { strip } : {}),
      ...(backend ? { backend } : {}),
    });
  });

  // A document with no usable tracks still has to open: fall back to the
  // shipped starter deck, then continue as a normal schema-2 project.
  if (tracks.length === 0) {
    const fallback = migrateLegacyProject(STARTER_PRESETS[0].project, options, now);
    return fallback;
  }

  const channelIds = tracks.map((channel) => channel.id);
  const acousticsId = parseAcoustics(raw.acoustics, DEFAULT_ACOUSTIC_SPACE);
  const automation = normalizeAutomation(raw.automation);
  const masterFx = normalizeFxRack(raw.masterFx);
  const spatial = normalizeSpatialConfig(raw.spatial);

  const project: UniversalProject = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id:
      typeof raw.id === 'string' && raw.id.trim() !== ''
        ? raw.id.trim().slice(0, 64)
        : `project-${now.toString(36)}`,
    title: normalizeTitle(raw.title),
    musical: {
      bpm: Math.round(clamp(finiteOr(musicalRaw.bpm ?? raw.bpm, 120), 60, 200)),
      timeSignature: parseTimeSignature(musicalRaw.timeSignature ?? raw.timeSignature),
      key: parsePitchClass(musicalRaw.key ?? raw.key, SCALE_TONIC[scale]),
      scale,
      swing: clamp01(finiteOr(musicalRaw.swing ?? raw.swing, 0)),
      // v3.10 — groove pocket and humanise survive a save/load round trip.
      ...(isGrooveTemplateId(musicalRaw.grooveTemplate ?? raw.grooveTemplate)
        ? { grooveTemplate: (musicalRaw.grooveTemplate ?? raw.grooveTemplate) as GrooveTemplateId }
        : {}),
      ...(Number.isFinite(Number(musicalRaw.humanize ?? raw.humanize))
        ? { humanize: clamp01(Number(musicalRaw.humanize ?? raw.humanize)) }
        : {}),
    },
    tracks,
    sections: parseSections(raw.sections, channelIds),
    acoustics: ACOUSTIC_SPACES[acousticsId],
    master: {
      drive: clamp01(finiteOr(masterRaw.drive ?? raw.drive, 0)),
      sidechain: clamp01(finiteOr(masterRaw.sidechain ?? raw.sidechain, 0)),
      filterHz: clamp(finiteOr(masterRaw.filterHz ?? raw.filterHz, 18000), 60, 18000),
      ...(masterRaw.transitions === true || raw.transitions === true ? { transitions: true } : {}),
    },
    ...(hasAutomation(automation) ? { automation } : {}),
    ...(masterFx.units.length > 0 ? { masterFx } : {}),
    ...(spatial ? { spatial } : {}),
    ...(isRecord(raw.show) && isShowPresetId(raw.show.preset) ? { show: { preset: raw.show.preset } } : {}),
    ...(raw.performance === 'v2' || raw.performance === 'legacy'
      ? { performance: raw.performance }
      : {}),
    metadata: {
      createdAt: Math.round(finiteOr(metadataRaw.createdAt, now)),
      updatedAt: Math.round(finiteOr(metadataRaw.updatedAt, now)),
      persona: parsePersona(metadataRaw.persona, options.persona ?? 'phonk'),
      ...(typeof metadataRaw.style === 'string' && metadataRaw.style.trim() !== ''
        ? { style: metadataRaw.style.trim().slice(0, 48) }
        : {}),
      migratedFrom:
        metadataRaw.migratedFrom === 1 || metadataRaw.migratedFrom === 2
          ? (metadataRaw.migratedFrom as number)
          : null,
      source:
        typeof metadataRaw.source === 'string'
          ? metadataRaw.source.slice(0, 48)
          : options.source ?? 'pulse-project',
    },
  };

  const seed = Number(raw.variationSeed);
  if (Number.isFinite(seed) && seed >= 0) project.variationSeed = Math.round(seed);

  return project;
}

/* ------------------------------------------------------------------ *
 * Public migration API
 * ------------------------------------------------------------------ */

/**
 * Migrate any PulseDeck project document — 1.0, schema 2, a saved-project or
 * session wrapper, an export payload, or plain garbage — into a schema-2
 * project. Never throws; unreadable input opens the starter deck instead.
 */
export function migrateProject(raw: unknown, options: MigrationOptions = {}): MigrationResult {
  const now = options.now ?? Date.now();
  const warnings: string[] = [];
  const value = unwrap(raw);
  const persona = options.persona ?? personaFrom(raw) ?? undefined;

  if (looksLikeUniversalProject(value)) {
    const version = Number(value.schemaVersion);
    if (version > PROJECT_SCHEMA_VERSION) {
      warnings.push(
        `Project schema ${version} is newer than PulseDeck's ${PROJECT_SCHEMA_VERSION}; opened with best-effort defaults.`,
      );
    }
    return {
      project: sanitizeUniversalProject(value, { ...options, persona }, now),
      migrated: false,
      fromVersion: version,
      warnings,
    };
  }

  if (looksLikeLegacyProject(value)) {
    return {
      project: migrateLegacyProject(value, { ...options, persona }, now),
      migrated: true,
      fromVersion: 1,
      warnings,
    };
  }

  // Also accept a raw universal document without a schema marker but with
  // channel-shaped tracks (e.g. an agent exporting a draft).
  if (isRecord(value) && Array.isArray(value.tracks) && value.tracks.some((entry) => isRecord(entry) && Array.isArray(entry.notes))) {
    warnings.push('Project had no schemaVersion; read as a draft schema-2 document.');
    return {
      project: sanitizeUniversalProject(
        { ...value, schemaVersion: PROJECT_SCHEMA_VERSION },
        { ...options, persona },
        now,
      ),
      migrated: true,
      fromVersion: 0,
      warnings,
    };
  }

  warnings.push('Unrecognised project document; opened the starter deck instead.');
  return {
    project: migrateLegacyProject(STARTER_PRESETS[0].project, { ...options, persona: persona ?? 'phonk' }, now),
    migrated: false,
    fromVersion: 0,
    warnings,
  };
}

/** Detect the schema of a document without migrating it. */
export function detectProjectVersion(raw: unknown): number {
  const value = unwrap(raw);
  if (looksLikeUniversalProject(value)) return Number(value.schemaVersion);
  if (looksLikeLegacyProject(value)) return 1;
  return 0;
}

/* ------------------------------------------------------------------ *
 * 2 → 1.0 deck projection
 * ------------------------------------------------------------------ */

function legacyLaneChannel(project: UniversalProject, trackId: TrackId): TrackChannel | undefined {
  return project.tracks.find((channel) => channel.legacyTrackId === trackId);
}

/**
 * Project a schema-2 document onto the shipped four-lane deck. Everything the
 * 1.0 engine, editor, mixer, exporter and bridge read is produced here; the
 * legacy lanes come back exactly as they were migrated.
 */
export function projectToLegacy(project: UniversalProject): SongProject {
  const lanes = {} as Record<TrackId, StepEvent[]>;
  const trackLengths: Partial<Record<TrackId, number>> = {};

  for (const trackId of TRACK_IDS) {
    const channel = legacyLaneChannel(project, trackId);
    const steps = channel ? channel.steps : [];
    const normalized = normalizeLegacySteps(steps);
    lanes[trackId] = normalized;

    const loopSteps = channel
      ? Math.min(STEPS_PER_BAR, Math.max(1, channelLoopSteps(channel)))
      : STEPS_PER_BAR;
    if (loopSteps !== STEPS_PER_BAR) trackLengths[trackId] = loopSteps;
  }

  const sections: SongSection[] = project.sections.map((section) => ({
    id: section.id,
    name: section.name,
    bars: section.bars,
    activeTracks: section.activeTrackIds
      .map((id) => project.tracks.find((channel) => channel.id === id)?.legacyTrackId)
      .filter((trackId): trackId is TrackId => trackId !== undefined),
    filterTargetHz: section.filterTargetHz,
    driveTarget: section.driveTarget,
    ...(typeof section.energy === 'number' ? { energy: section.energy } : {}),
  }));

  const legacy: SongProject = {
    title: project.title,
    bpm: project.musical.bpm,
    scale: project.musical.scale,
    swing: project.musical.swing,
    sidechain: project.master.sidechain,
    drive: project.master.drive,
    filterHz: project.master.filterHz,
    tracks: lanes,
    sections,
  };

  if (Object.keys(trackLengths).length > 0) legacy.trackLengths = trackLengths;
  if (typeof project.variationSeed === 'number') legacy.variationSeed = project.variationSeed;
  if (project.master.transitions === true) legacy.transitions = true;
  if (project.musical.grooveTemplate) legacy.grooveTemplate = project.musical.grooveTemplate;
  if (typeof project.musical.humanize === 'number') legacy.humanize = project.musical.humanize;
  if (project.performance) legacy.performance = project.performance;

  return legacy;
}

/** Per-lane mixer state carried by the 1.0 workspace, read from the channels. */
export function channelMixFromUniversal(project: UniversalProject): ChannelMix {
  const mix = {} as ChannelMix;
  for (const trackId of TRACK_IDS) {
    const channel = legacyLaneChannel(project, trackId);
    mix[trackId] = {
      volume: clamp(Number(channel?.volume ?? 1), 0, 1.5),
      pan: clamp(Number(channel?.pan ?? 0), -1, 1),
    };
  }
  return mix;
}

/** Readable summary for the bridge/UI: meter, key, tempo and track count. */
export function describeMusicalConfig(project: UniversalProject): string {
  return `${meterLabel(project.musical.timeSignature)} · ${project.musical.key} ${project.musical.scale.replace(/_/g, ' ')} · ${project.musical.bpm} BPM`;
}
