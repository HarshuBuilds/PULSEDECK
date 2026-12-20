/**
 * PulseDeck v1.1 — Universal Song Architecture (schema version 2).
 *
 * This is the canonical song document for every project PulseDeck saves from
 * 1.1 onward. The 1.0 model (`SongProject` in `studio.ts`) is not replaced: it
 * stays the live four-lane deck projection so every shipped studio feature,
 * pattern, engine nuance and export path keeps working byte-for-byte. A 1.0
 * project migrates into this document losslessly, and `projectToLegacy()`
 * projects it back for the deck.
 *
 * What changed in 1.1:
 *
 *   • fixed four lanes        → dynamic `TrackChannel[]` (no architectural cap)
 *   • monophonic step degree  → polyphonic `NoteEvent` chords
 *   • one-step note gates     → sustained, variable-duration notes in ticks
 *   • implicit 4/4            → explicit musical configuration (meter, key,
 *                               scale, tempo, swing) and acoustic space
 *   • no schema marker        → `schemaVersion: 2` + migration metadata
 *
 * Timing is tempo-independent: one quarter note is always 960 ticks, so a
 * project sounds the same at 86 and 174 BPM and a note's length never depends
 * on the transport. 16th-note grids remain 240 ticks, which is exactly the 1.0
 * step grid — that is what lets the migration be lossless.
 */

import type { GrooveTemplateId, PersonaId, ScaleName, StepEvent, TrackId } from './studio';

/* ------------------------------------------------------------------ *
 * Schema + musical timing
 * ------------------------------------------------------------------ */

/** Bumped only by a breaking change to the document below. */
export const PROJECT_SCHEMA_VERSION = 2 as const;

/** Ticks per quarter note. Tempo-independent by design. */
export const TICKS_PER_QUARTER = 960;
/** One 16th note — the granularity of the 1.0 step sequencer. */
export const TICKS_PER_STEP = TICKS_PER_QUARTER / 4;
/** The 1.0 deck's sixteen-step bar, in ticks. */
export const DEFAULT_LOOP_TICKS = TICKS_PER_STEP * 16;

/** Supported meters. The model is extensible by construction. */
export type TimeSignature = '4/4' | '3/4' | '6/8';

export const TIME_SIGNATURES: readonly TimeSignature[] = ['4/4', '3/4', '6/8'];

export const DEFAULT_TIME_SIGNATURE: TimeSignature = '4/4';

/** Meter as a numerator/denominator pair, so more meters need no new type. */
export interface Meter {
  numerator: number;
  denominator: number;
}

export function meterOf(signature: TimeSignature | Meter): Meter {
  if (typeof signature !== 'string') {
    return {
      numerator: Math.max(1, Math.round(signature.numerator)),
      denominator: Math.max(1, Math.round(signature.denominator)),
    };
  }

  const [numerator, denominator] = signature.split('/').map(Number);
  return {
    numerator: Number.isFinite(numerator) ? Math.max(1, Math.round(numerator)) : 4,
    denominator: Number.isFinite(denominator) ? Math.max(1, Math.round(denominator)) : 4,
  };
}

/** Whole bar length in ticks — 3840 for 4/4, 2880 for 3/4 and 6/8. */
export function ticksPerBar(signature: TimeSignature | Meter): number {
  const meter = meterOf(signature);
  return Math.round(meter.numerator * 4 * (TICKS_PER_QUARTER / meter.denominator));
}

/** Sixteenth-note steps in one bar: 16 for 4/4, 12 for 3/4 and 6/8. */
export function stepsPerBar(signature: TimeSignature | Meter): number {
  return Math.max(1, Math.round(ticksPerBar(signature) / TICKS_PER_STEP));
}

/** Quarter-note beats in one bar (compound meters count their beat as written). */
export function beatsPerBar(signature: TimeSignature | Meter): number {
  const meter = meterOf(signature);
  return (meter.numerator * 4) / meter.denominator;
}

/** Musical bar length at a tempo, in seconds. */
export function barDurationSec(signature: TimeSignature | Meter, bpm: number): number {
  return (beatsPerBar(signature) * 60) / Math.max(1, bpm);
}

/** Ticks → seconds at a tempo. */
export function ticksToSec(ticks: number, bpm: number): number {
  return (ticks / TICKS_PER_QUARTER) * (60 / Math.max(1, bpm));
}

/** Seconds → ticks at a tempo (rounded to the tick grid). */
export function secToTicks(seconds: number, bpm: number): number {
  return Math.round((seconds * Math.max(1, bpm) * TICKS_PER_QUARTER) / 60);
}

/** The eight-ish meters we understand by name, else `${n}/${d}`. */
export function meterLabel(signature: TimeSignature | Meter): string {
  const meter = meterOf(signature);
  return `${meter.numerator}/${meter.denominator}`;
}

/* ------------------------------------------------------------------ *
 * Musical configuration
 * ------------------------------------------------------------------ */

export type PitchClass = 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

export interface MusicalConfig {
  bpm: number;
  timeSignature: TimeSignature;
  /** Tonic the scale is rooted on — derived from `scale` for 1.0 projects. */
  key: PitchClass;
  scale: ScaleName;
  /** 0 = straight 16ths, 1 = full triplet shuffle. */
  swing: number;
  /** v3.10 — selected groove pocket; absent means straight. */
  grooveTemplate?: GrooveTemplateId;
  /** v3.10 — seeded timing/velocity humanisation, 0–1. */
  humanize?: number;
}

/* ------------------------------------------------------------------ *
 * Polyphonic note events
 * ------------------------------------------------------------------ */

export interface NoteExpression {
  /** Free-form articulation tag (`accent`, `staccato`, …) for later engines. */
  articulation?: string;
  /** Pitch bend in semitones, -2 … 2. */
  bendSemitones?: number;
  /** Vibrato depth 0–1. */
  vibratoDepth?: number;
  /** Per-event gain trim 0–1.5. */
  gain?: number;
  /** v3.10 — deterministic trigger chance, 0…1 (default 1). */
  probability?: number;
  /** v3.10 — sub-step retriggers inside the step window (default 1). */
  ratchet?: 1 | 2 | 3 | 4;
  /** v3.10 — velocity slope across a ratchet. */
  ratchetSlope?: 'flat' | 'up' | 'down';
  /** v3.10 — chord strum per voice, in milliseconds (0–35). */
  strumMs?: number;
  /** v3.10 — micro-timing nudge inside the 16th step, −0.5…+0.5. */
  microOffset?: number;
}

/**
 * One musical event. `pitch` is an array so a chord is a single event:
 *
 *   { tick: 0, pitch: [60, 64, 67, 71], velocity: [.8,.8,.8,.8],
 *     durationTicks: 1920 }
 *
 * plays C4-E4-G4-B4 together and holds the chord for two quarter notes. A
 * sustained cello or choir note simply carries a long `durationTicks`; nothing
 * about the event decays like a drum trigger.
 */
export interface NoteEvent {
  /** Stable id, unique within its channel. */
  id: string;
  /** Musical start inside the channel loop, in ticks. */
  tick: number;
  /** MIDI notes sounding together. */
  pitch: number[];
  /** One 0–1 velocity per pitch (same order as `pitch`). */
  velocity: number[];
  /** Sounding length in ticks, at least one 16th. */
  durationTicks: number;
  /** Portamento into this event (bass signature). */
  glide?: boolean;
  expression?: NoteExpression;
}

export const DEFAULT_NOTE_VELOCITY = 0.8;
export const MIN_NOTE_TICKS = TICKS_PER_STEP;
export const MAX_NOTE_TICKS = TICKS_PER_QUARTER * 64;

let eventSequence = 0;

/** Ids are unique per session and readable in saved JSON. */
export function newNoteEventId(prefix = 'ev'): string {
  eventSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${eventSequence.toString(36)}`;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(Number.isFinite(value) ? value : 0, 0, 1);

/** MIDI notes for the drum stack (`kick` through `ride`). */
export const DRUM_MIDI = {
  kick: 36,
  rim: 37,
  snare: 38,
  tom: 45,
  closedHat: 42,
  openHat: 46,
  crash: 49,
  ride: 51,
} as const;

export type DrumVoice = keyof typeof DRUM_MIDI;

/** The drum voice a note drives, chosen by MIDI note. */
export function drumVoiceForPitch(pitch: number): DrumVoice {
  if (pitch <= 36) return 'kick';
  if (pitch === 37) return 'rim';
  if (pitch <= 40) return 'snare';
  if (pitch === 42 || pitch === 44) return 'closedHat';
  if (pitch === 46) return 'openHat';
  if (pitch === 49 || pitch === 57) return 'crash';
  if (pitch === 51 || pitch === 53 || pitch === 59) return 'ride';
  if (
    pitch === 41 ||
    pitch === 43 ||
    pitch === 45 ||
    pitch === 47 ||
    pitch === 48 ||
    pitch === 50
  ) {
    return 'tom';
  }
  return 'closedHat';
}

/** 1.0 lane convention (velocity bands) → the drum note it represents. */
export function drumMidiForVelocity(velocity: number, accent = false): number {
  if (velocity > 0.75) return DRUM_MIDI.kick;
  if (velocity >= 0.5) return DRUM_MIDI.snare;
  return accent ? DRUM_MIDI.openHat : DRUM_MIDI.closedHat;
}

export interface NewNoteEventInput {
  tick?: number;
  pitch: number | number[];
  velocity?: number | number[];
  durationTicks?: number;
  glide?: boolean;
  expression?: NoteExpression;
  id?: string;
}

export interface NormaliseNoteOptions {
  /** Events wrap around this loop length, in ticks. */
  loopTicks?: number;
  /** Prefix for generated ids. */
  idPrefix?: string;
}

/**
 * Coerce anything note-shaped into a legal chord event. Pitches become rounded
 * MIDI notes (0–127), velocities are matched one-per-pitch, durations are
 * clamped to a 16th…64 quarters, and the tick is wrapped into the loop.
 */
export function createNoteEvent(
  input: NewNoteEventInput,
  options: NormaliseNoteOptions = {},
): NoteEvent {
  const loopTicks = Math.max(MIN_NOTE_TICKS, Math.round(options.loopTicks ?? DEFAULT_LOOP_TICKS));

  const rawPitches = Array.isArray(input.pitch) ? input.pitch : [input.pitch];
  const pitches: number[] = [];
  for (const raw of rawPitches) {
    const pitch = Math.round(Number(raw));
    if (!Number.isFinite(pitch)) continue;
    const clamped = clamp(pitch, 0, 127);
    if (!pitches.includes(clamped)) pitches.push(clamped);
  }
  if (pitches.length === 0) pitches.push(60);

  const rawVelocities = Array.isArray(input.velocity) ? input.velocity : [input.velocity ?? DEFAULT_NOTE_VELOCITY];
  const velocities = pitches.map((_, index) => {
    const value = rawVelocities[index] ?? rawVelocities[rawVelocities.length - 1];
    return clamp01(value ?? DEFAULT_NOTE_VELOCITY);
  });

  const tick = Math.round(Number(input.tick ?? 0));
  const wrappedTick = ((Number.isFinite(tick) ? tick : 0) % loopTicks + loopTicks) % loopTicks;
  const durationTicks = clamp(
    Math.round(Number(input.durationTicks ?? MIN_NOTE_TICKS)) || MIN_NOTE_TICKS,
    MIN_NOTE_TICKS,
    MAX_NOTE_TICKS,
  );

  const event: NoteEvent = {
    id: input.id && input.id.trim() !== '' ? input.id.slice(0, 64) : newNoteEventId(options.idPrefix),
    tick: wrappedTick,
    pitch: pitches,
    velocity: velocities,
    durationTicks,
  };
  if (input.glide) event.glide = true;
  if (input.expression) event.expression = { ...input.expression };

  return event;
}

/** A chord helper: `chordEvent(0, [60,64,67,71], 1920)`. */
export function chordEvent(
  tick: number,
  pitches: number[],
  durationTicks = MIN_NOTE_TICKS,
  velocity: number | number[] = DEFAULT_NOTE_VELOCITY,
): NoteEvent {
  return createNoteEvent({ tick, pitch: pitches, velocity, durationTicks });
}

/** True when one event carries more than one simultaneous pitch. */
export function isChordEvent(event: NoteEvent): boolean {
  return event.pitch.length > 1;
}

/** Last tick the event sounds on (exclusive end). */
export function noteEventEndTick(event: NoteEvent): number {
  return event.tick + Math.max(MIN_NOTE_TICKS, event.durationTicks);
}

/** Stable ordering: musical position, then lowest pitch, then id. */
export function sortNoteEvents(events: NoteEvent[]): NoteEvent[] {
  return [...events].sort(
    (a, b) =>
      a.tick - b.tick ||
      Math.min(...a.pitch) - Math.min(...b.pitch) ||
      a.id.localeCompare(b.id),
  );
}

/** Normalise an arbitrary event list, dropping duplicates by id. */
export function normalizeNoteEvents(
  input: readonly unknown[],
  options: NormaliseNoteOptions = {},
): NoteEvent[] {
  const events: NoteEvent[] = [];
  const seen = new Set<string>();

  for (const raw of input) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const pitch = record.pitch;
    if (!Array.isArray(pitch) && typeof pitch !== 'number') continue;

    const event = createNoteEvent(
      {
        tick: Number(record.tick ?? 0),
        pitch: pitch as number | number[],
        velocity: record.velocity as number | number[] | undefined,
        durationTicks: Number(record.durationTicks ?? MIN_NOTE_TICKS),
        glide: record.glide === true,
        expression:
          typeof record.expression === 'object' && record.expression !== null
            ? (record.expression as NoteExpression)
            : undefined,
        id: typeof record.id === 'string' ? record.id : undefined,
      },
      options,
    );

    let id = event.id;
    let suffix = 1;
    while (seen.has(id)) {
      suffix += 1;
      id = `${event.id}-${suffix}`;
    }
    seen.add(id);
    events.push({ ...event, id });
  }

  return sortNoteEvents(events);
}

/* ------------------------------------------------------------------ *
 * Instruments, channels and arrangement
 * ------------------------------------------------------------------ */

export type InstrumentCategory =
  | 'drums'
  | 'bass'
  | 'keys'
  | 'melody'
  | 'strings'
  | 'brass'
  | 'choir'
  | 'pads'
  | 'guitars'
  | 'world'
  | 'electronic';

export type TrackRole =
  | 'drums'
  | 'bass'
  | 'keys'
  | 'melody'
  | 'strings'
  | 'brass'
  | 'choir'
  | 'pads'
  | 'guitars'
  | 'world'
  | 'percussion'
  | 'woodwinds'
  | 'synth';

export const TRACK_ROLES: readonly TrackRole[] = [
  'drums',
  'bass',
  'keys',
  'melody',
  'strings',
  'brass',
  'choir',
  'pads',
  'guitars',
  'world',
  'percussion',
  'woodwinds',
  'synth',
];

export const INSTRUMENT_CATEGORIES: readonly InstrumentCategory[] = [
  'drums',
  'bass',
  'keys',
  'melody',
  'strings',
  'brass',
  'choir',
  'pads',
  'guitars',
  'world',
  'electronic',
];

/** 1.1 targets ten simultaneous tracks; the model itself only guards abuse. */
export const RECOMMENDED_TRACK_COUNT = 10;
export const MAX_TRACK_CHANNELS = 64;

/** Which low-level voice an instrument renders with until 1.2's sampler. */
export type ChannelVoice = 'titan808' | 'cowbell' | 'fm' | 'saw' | 'pad' | 'drums';

/** Audio backend, explicit so sampled instruments can arrive without a schema bump. */
export type AudioBackend = 'procedural' | 'sampled';

export interface InstrumentSettings {
  backend: AudioBackend;
  voice: ChannelVoice;
  /** Instrument-specific settings, kept generic on purpose for 1.2/1.3. */
  params?: Record<string, number | string | boolean>;
  /** v3.18 — optional voice polish (ladder, Karplus-Strong, saturation, glue). */
  polish?: VoicePolishSettings;
}

/**
 * v3.18 — optional per-instrument voice polish. Every feature defaults to off,
 * so a document without `polish` renders exactly like before.
 */
export interface VoicePolishSettings {
  /** 4-pole resonant ladder low-pass (native 24 dB/oct fallback offline). */
  ladder?: boolean;
  ladderCutoffHz?: number;
  ladderResonance?: number;
  /** Use the Karplus-Strong plucked-string voice instead of the stock voice. */
  karplus?: boolean;
  /** Soft-clip saturation amount, 0…1. */
  saturation?: number;
  /** Short FDN room glue decay in seconds, 0…1.5 (0 = off). */
  roomGlue?: number;
  /** Seeded crackle/room seed (defaults to 1). */
  seed?: number;
}

/** Clamp a partial polish spec; returns undefined when nothing is active. */
export function normalizeVoicePolish(raw: unknown): VoicePolishSettings | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const value = raw as Record<string, unknown>;
  const numeric = (key: string, fallback: number, min: number, max: number): number => {
    const n = Number(value[key]);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  const polish: VoicePolishSettings = {
    ...(value.ladder === true ? { ladder: true } : {}),
    ladderCutoffHz: numeric('ladderCutoffHz', 1800, 40, 12000),
    ladderResonance: numeric('ladderResonance', 0.25, 0, 0.95),
    ...(value.karplus === true ? { karplus: true } : {}),
    saturation: numeric('saturation', 0, 0, 1),
    roomGlue: numeric('roomGlue', 0, 0, 1.5),
    seed: Math.round(numeric('seed', 1, 0, 0xffffffff)),
  };
  const active =
    polish.ladder === true ||
    polish.karplus === true ||
    (polish.saturation ?? 0) > 0 ||
    (polish.roomGlue ?? 0) > 0;
  return active ? polish : undefined;
}

/** Active polish for a channel's settings, or null when neutral/absent. */
export function voicePolishOf(
  settings: Pick<InstrumentSettings, 'polish'> | null | undefined,
): VoicePolishSettings | null {
  return normalizeVoicePolish(settings?.polish) ?? null;
}

/**
 * v3.2 — one channel's mix strip. Every field is optional on the wire so a
 * 1.0/2.0 document loads unchanged; `channelStripOf` fills the neutral values.
 *
 * The graph is built once, by `audio/channelStrip.ts`, for the live rack *and*
 * the offline exporter, which is what makes playback and a bounce agree.
 */
export interface ChannelStrip {
  /** Low shelf at 180 Hz, −18 … +18 dB. */
  lowDb: number;
  /** Peak at 1.2 kHz, −18 … +18 dB. */
  midDb: number;
  /** High shelf at 5 kHz, −18 … +18 dB. */
  highDb: number;
  /** High-pass cutoff in Hz; 0 bypasses it. */
  hpfHz: number;
  /** Low-pass cutoff in Hz; 0 bypasses it. */
  lpfHz: number;
  /** Send into the shared delay bus, 0 … 1. */
  delaySend: number;
  /** Soft saturation amount, 0 … 1. */
  drive: number;
  /** v3.18 — optional per-channel compressor; absent = bypassed. */
  compressor?: ChannelCompressor;
}

/**
 * v3.18 — per-channel compressor. Optional on the strip: a missing object
 * leaves the channel's old graph untouched (byte-identical renders).
 */
export interface ChannelCompressor {
  /** False bypasses the compressor without deleting its settings. */
  enabled?: boolean;
  /** Threshold in dBFS, −60 … 0. */
  thresholdDb: number;
  /** Ratio, 1 … 20. */
  ratio: number;
  /** Attack in milliseconds, 0.1 … 200. */
  attackMs: number;
  /** Release in milliseconds, 5 … 2000. */
  releaseMs: number;
  /** Make-up gain in dB, −12 … +24. */
  makeupDb: number;
}

export const NEUTRAL_COMPRESSOR: ChannelCompressor = {
  enabled: false,
  thresholdDb: -18,
  ratio: 4,
  attackMs: 10,
  releaseMs: 120,
  makeupDb: 0,
};

/** Normalise a partial compressor spec into legal, clamped values. */
export function normalizeCompressor(raw: unknown): ChannelCompressor | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const value = raw as Record<string, unknown>;
  const number = (key: string, fallback: number, min: number, max: number): number => {
    const numeric = Number(value[key]);
    return clamp(Number.isFinite(numeric) ? numeric : fallback, min, max);
  };
  return {
    enabled: value.enabled !== false,
    thresholdDb: number('thresholdDb', NEUTRAL_COMPRESSOR.thresholdDb, -60, 0),
    ratio: number('ratio', NEUTRAL_COMPRESSOR.ratio, 1, 20),
    attackMs: number('attackMs', NEUTRAL_COMPRESSOR.attackMs, 0.1, 200),
    releaseMs: number('releaseMs', NEUTRAL_COMPRESSOR.releaseMs, 5, 2000),
    makeupDb: number('makeupDb', NEUTRAL_COMPRESSOR.makeupDb, -12, 24),
  };
}

/** Active compressor for a strip, or null when off/missing/ratio 1. */
export function compressorOf(strip: ChannelStrip | null | undefined): ChannelCompressor | null {
  const compressor = strip?.compressor;
  if (!compressor || compressor.enabled === false || compressor.ratio <= 1) return null;
  return compressor;
}

export function hasActiveCompressor(strip: ChannelStrip | null | undefined): boolean {
  return compressorOf(strip) !== null;
}

export const NEUTRAL_CHANNEL_STRIP: ChannelStrip = {
  lowDb: 0,
  midDb: 0,
  highDb: 0,
  hpfHz: 0,
  lpfHz: 0,
  delaySend: 0,
  drive: 0,
};

/** Readable per-channel strip with every value clamped to its legal range. */
export function channelStripOf(channel: Pick<TrackChannel, 'strip'> | undefined): ChannelStrip {
  const raw = channel?.strip;
  const eq = (value: unknown): number => clamp(Number(value) || 0, -18, 18);
  const cutoff = (value: unknown, max: number): number => {
    const numeric = Number(value) || 0;
    return numeric <= 0 ? 0 : clamp(numeric, 20, max);
  };
  const compressor = normalizeCompressor(raw?.compressor);
  return {
    lowDb: eq(raw?.lowDb),
    midDb: eq(raw?.midDb),
    highDb: eq(raw?.highDb),
    hpfHz: cutoff(raw?.hpfHz, 2000),
    lpfHz: cutoff(raw?.lpfHz, 20000),
    delaySend: clamp01(Number(raw?.delaySend) || 0),
    drive: clamp01(Number(raw?.drive) || 0),
    ...(compressor ? { compressor } : {}),
  };
}

/** True when the strip does nothing, so a render can skip its nodes. */
export function isNeutralStrip(strip: ChannelStrip): boolean {
  return (
    strip.lowDb === 0 &&
    strip.midDb === 0 &&
    strip.highDb === 0 &&
    strip.hpfHz === 0 &&
    strip.lpfHz === 0 &&
    strip.delaySend === 0 &&
    strip.drive === 0 &&
    !hasActiveCompressor(strip)
  );
}

/**
 * v3.2 — one automated value per arrangement bar, normalised 0…1. An empty lane
 * means "no automation"; a `null` point holds the previous value (a gap in a
 * drawn envelope).
 */
export type AutomationLane = (number | null)[];

/**
 * v3.2 — drawable bar/section automation: the master filter, the master drive
 * and per-channel volume swells. Values are 0…1 so a lane is a picture a user
 * can drag; `audio/automation.ts` maps them to Hz, gain and dB.
 */
export interface ArrangementAutomation {
  /** 0 → 120 Hz, 1 → 18 kHz, logarithmic. */
  filterHz: AutomationLane;
  /** 0 → unity, 1 → the tape bus's full soft-clip push. */
  drive: AutomationLane;
  /** Per-channel swell multipliers, keyed by channel id. */
  volume: Record<string, AutomationLane>;
}

export interface TrackChannel {
  /** Stable track id. Survives renames, reorders and reloads. */
  id: string;
  name: string;
  /** PulseDeck instrument id — independent of any third-party sampler name. */
  instrumentId: string;
  category: InstrumentCategory;
  role: TrackRole;
  /** Linear fader gain, 0–1.5. */
  volume: number;
  /** -1 hard left … 1 hard right. */
  pan: number;
  /** v3.18 — optional per-channel spatial placement (azimuth + depth). */
  spatialPlacement?: { azimuthDeg: number; depth: number };
  /** Reverb bus send, 0–1. */
  reverbSend: number;
  /** How much the kick duck affects this channel, 0–1. */
  sidechainAmount: number;
  mute: boolean;
  solo: boolean;
  /** Canonical polyphonic content. */
  notes: NoteEvent[];
  /**
   * The exact 1.0 sixteen-step projection. Present on channels migrated from a
   * 1.0 lane so the shipped deck and its agents keep their byte-identical
   * patterns; empty on tracks created in the new model.
   */
  steps: StepEvent[];
  /** Loop length, in ticks. The 1.0 default is one 16-step bar. */
  loopTicks: number;
  instrumentSettings: InstrumentSettings;
  /** Display/routing order, ascending. */
  order: number;
  /** Set when this channel is bound to one of the four 1.0 lanes. */
  legacyTrackId?: TrackId;
  /** v3.2 — per-channel EQ / filter / send / saturation strip. */
  strip?: ChannelStrip;
  /** v3.2 — SMPLR / LOCAL / DSP backend the last note actually used. */
  backend?: ChannelBackend;
}

/** Which engine rendered a channel's last note (shown in the mixer). */
export type ChannelBackend = 'SMPLR' | 'LOCAL' | 'DSP';

export interface UniversalSection {
  id: string;
  name: string;
  bars: number;
  /** Channel ids audible in this block — includes dynamic tracks by id. */
  activeTrackIds: string[];
  filterTargetHz: number;
  driveTarget: number;
  /**
   * v3.3 — authored block energy, 0–1. The stage director reads it to pick the
   * camera shot, the light temperature and the dance intensity. Documents that
   * predate v3.3 have no value; `sectionEnergy()` derives one from the block.
   */
  energy?: number;
}

export type AcousticSpaceId = 'dry' | 'studio' | 'room' | 'hall' | 'plate' | 'cathedral';

export interface AcousticSpace {
  id: AcousticSpaceId;
  name: string;
  /** Reverb tail in seconds. */
  decaySec: number;
  /** High-frequency damping, 0–1 (1 = darkest). */
  damping: number;
  preDelaySec: number;
  /** Stereo width, 0–1. */
  width: number;
}

export const ACOUSTIC_SPACES: Record<AcousticSpaceId, AcousticSpace> = {
  dry: { id: 'dry', name: 'Dry Booth', decaySec: 0.18, damping: 0.2, preDelaySec: 0, width: 0.2 },
  studio: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
  room: { id: 'room', name: 'Live Room', decaySec: 1.4, damping: 0.4, preDelaySec: 0.015, width: 0.7 },
  hall: { id: 'hall', name: 'Concert Hall', decaySec: 2.6, damping: 0.45, preDelaySec: 0.03, width: 0.9 },
  plate: { id: 'plate', name: 'Plate', decaySec: 1.8, damping: 0.25, preDelaySec: 0.005, width: 1 },
  cathedral: { id: 'cathedral', name: 'Cathedral', decaySec: 4.2, damping: 0.55, preDelaySec: 0.045, width: 1 },
};

export const DEFAULT_ACOUSTIC_SPACE: AcousticSpaceId = 'studio';

export interface MasterBusConfig {
  drive: number;
  sidechain: number;
  filterHz: number;
  /** Optional automatic transition FX (risers, crashes, impacts) & bar fills. */
  transitions?: boolean;
}

/* ------------------------------------------------------------------ *
 * v3.18 — master FX rack (Phase 5)
 * ------------------------------------------------------------------ */

export type FxUnitType = 'chorus' | 'phaser' | 'tremolo' | 'lofi';

export const FX_UNIT_TYPES: readonly FxUnitType[] = ['chorus', 'phaser', 'tremolo', 'lofi'] as const;

export interface FxUnitParams {
  /** LFO / modulation speed in Hz. */
  rateHz?: number;
  /** Modulation depth, 0…1 (or tone/sweep amount per unit). */
  depth?: number;
  /** Wet/dry mix, 0…1. */
  mix?: number;
  /** Chorus voices, 2 or 3. */
  voices?: number;
  /** Stereo LFO phase offset in degrees, 0…180. */
  stereoPhase?: number;
  /** Tremolo stereo autopan amount, 0…1. */
  stereo?: number;
  /** Phaser feedback, 0…0.9. */
  feedback?: number;
  /** Phaser all-pass stages, 2…8. */
  stages?: number;
  /** Lo-fi tone low-pass cutoff in Hz, 200…20000. */
  toneHz?: number;
  /** Lo-fi waveshaper drive, 0…1. */
  drive?: number;
  /** Lo-fi deterministic crackle amount, 0…1. */
  crackle?: number;
}

export interface FxUnit {
  type: FxUnitType;
  bypass: boolean;
  params: FxUnitParams;
}

export interface MasterFxRack {
  units: FxUnit[];
}

export const MAX_MASTER_FX_UNITS = 8;

export const FX_DEFAULTS: Record<FxUnitType, Required<FxUnitParams>> = {
  chorus: { rateHz: 0.55, depth: 0.55, mix: 0.35, voices: 3, stereoPhase: 90, stereo: 0, feedback: 0, stages: 4, toneHz: 6000, drive: 0.3, crackle: 0.1 },
  phaser: { rateHz: 0.35, depth: 0.7, mix: 0.5, voices: 3, stereoPhase: 90, stereo: 0, feedback: 0.35, stages: 4, toneHz: 6000, drive: 0.3, crackle: 0.1 },
  tremolo: { rateHz: 4.5, depth: 0.6, mix: 1, voices: 3, stereoPhase: 90, stereo: 1, feedback: 0, stages: 4, toneHz: 6000, drive: 0.3, crackle: 0.1 },
  lofi: { rateHz: 0.55, depth: 0.55, mix: 1, voices: 3, stereoPhase: 90, stereo: 0, feedback: 0, stages: 4, toneHz: 3400, drive: 0.35, crackle: 0.15 },
};

const fxClamp = (value: unknown, fallback: number, min: number, max: number): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? clamp(numeric, min, max) : fallback;
};

/** Normalise one FX unit's parameters to the legal range for its type. */
export function normalizeFxUnit(type: FxUnitType, rawParams: unknown, bypass = false): FxUnit {
  const raw = typeof rawParams === 'object' && rawParams !== null ? (rawParams as Record<string, unknown>) : {};
  const defaults = FX_DEFAULTS[type] ?? FX_DEFAULTS.chorus;
  let params: FxUnitParams;
  switch (type) {
    case 'chorus':
      params = {
        rateHz: fxClamp(raw.rateHz, defaults.rateHz, 0.05, 8),
        depth: fxClamp(raw.depth, defaults.depth, 0, 1),
        mix: fxClamp(raw.mix, defaults.mix, 0, 1),
        voices: Math.round(fxClamp(raw.voices, defaults.voices, 2, 3)),
        stereoPhase: fxClamp(raw.stereoPhase, defaults.stereoPhase, 0, 180),
      };
      break;
    case 'phaser':
      params = {
        rateHz: fxClamp(raw.rateHz, defaults.rateHz, 0.05, 8),
        depth: fxClamp(raw.depth, defaults.depth, 0, 1),
        feedback: fxClamp(raw.feedback, defaults.feedback, 0, 0.9),
        mix: fxClamp(raw.mix, defaults.mix, 0, 1),
        stages: Math.round(fxClamp(raw.stages, defaults.stages, 2, 8)),
      };
      break;
    case 'tremolo':
      params = {
        rateHz: fxClamp(raw.rateHz, defaults.rateHz, 0.1, 20),
        depth: fxClamp(raw.depth, defaults.depth, 0, 1),
        stereo: fxClamp(raw.stereo, defaults.stereo, 0, 1),
        mix: fxClamp(raw.mix, defaults.mix, 0, 1),
      };
      break;
    case 'lofi':
    default:
      params = {
        toneHz: fxClamp(raw.toneHz, defaults.toneHz, 200, 20000),
        drive: fxClamp(raw.drive, defaults.drive, 0, 1),
        crackle: fxClamp(raw.crackle, defaults.crackle, 0, 1),
        mix: fxClamp(raw.mix, defaults.mix, 0, 1),
      };
      break;
  }
  return { type, bypass: bypass === true, params };
}

/** Sanitise a rack or an array of units; unknown types are dropped. */
export function normalizeFxRack(raw: unknown): MasterFxRack {
  const source = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && raw !== null && Array.isArray((raw as { units?: unknown }).units)
      ? (raw as { units: unknown[] }).units
      : [];
  const units: FxUnit[] = [];
  for (const entry of source.slice(0, MAX_MASTER_FX_UNITS)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const type = record.type;
    if (typeof type !== 'string' || !(FX_UNIT_TYPES as readonly string[]).includes(type)) continue;
    units.push(normalizeFxUnit(type as FxUnitType, record.params, record.bypass === true));
  }
  return { units };
}

/** Read the project's rack with defaults; absent = empty. */
export function masterFxOf(project: Pick<UniversalProject, 'masterFx'> | null | undefined): MasterFxRack {
  return normalizeFxRack(project?.masterFx);
}

/** True when at least one unit is present and not bypassed. */
export function hasActiveMasterFx(rack: MasterFxRack | null | undefined): boolean {
  return Boolean(rack && rack.units.some((unit) => !unit.bypass));
}

export interface MasterFxPreset {
  id: string;
  name: string;
  detail: string;
  rack: MasterFxRack;
}

export const FX_PRESETS: Record<string, MasterFxPreset> = {
  'wide-chorus': {
    id: 'wide-chorus',
    name: 'Wide chorus',
    detail: 'three-voice stereo chorus',
    rack: { units: [normalizeFxUnit('chorus', { rateHz: 0.45, depth: 0.6, mix: 0.42, voices: 3, stereoPhase: 120 })] },
  },
  'classic-phaser': {
    id: 'classic-phaser',
    name: 'Classic phaser',
    detail: 'four-stage sweep with feedback',
    rack: { units: [normalizeFxUnit('phaser', { rateHz: 0.3, depth: 0.75, feedback: 0.4, mix: 0.5, stages: 4 })] },
  },
  'stereo-autopan': {
    id: 'stereo-autopan',
    name: 'Stereo autopan',
    detail: 'slow tremolo drifting left and right',
    rack: { units: [normalizeFxUnit('tremolo', { rateHz: 0.8, depth: 0.35, stereo: 1, mix: 1 })] },
  },
  'wobble-tremolo': {
    id: 'wobble-tremolo',
    name: 'Wobble tremolo',
    detail: 'fast amplitude pulse',
    rack: { units: [normalizeFxUnit('tremolo', { rateHz: 6, depth: 0.75, stereo: 0, mix: 1 })] },
  },
  'tape-lofi': {
    id: 'tape-lofi',
    name: 'Tape lo-fi',
    detail: 'dark tone, soft drive, seeded crackle',
    rack: { units: [normalizeFxUnit('lofi', { toneHz: 2800, drive: 0.45, crackle: 0.22, mix: 0.9 })] },
  },
};

export const FX_PRESET_LIST: readonly MasterFxPreset[] = Object.values(FX_PRESETS);

export interface ProjectMetadata {
  createdAt: number;
  updatedAt: number;
  persona: PersonaId;
  /** Ensemble/genre style id when composed or scripted (e.g. 'rock_band', 'metal_stack'). */
  style?: string;
  /** Document version the project was migrated *from*; null for new songs. */
  migratedFrom: number | null;
  source: string;
}

/** The canonical v1.1 song document. */
/* ------------------------------------------------------------------ *
 * v3.18 — Spatial / 8D master stage (Phase 7)
 * ------------------------------------------------------------------ */

export type SpatialMode = 'off' | 'spatial' | 'hall' | 'crossfeed' | 'orbit';
export type SpatialOrbitPattern = 'circle' | 'figure8' | 'pendulum' | 'spiral';

export interface SpatialConfig {
  mode: SpatialMode;
  /** Static azimuth in degrees, −90 (left) … +90 (right). */
  azimuthDeg: number;
  /** Stereo width 0…2 (1 = neutral). */
  width: number;
  /** Early-reflection / head-shadow depth 0…1. */
  depth: number;
  /** Crossfeed mix 0…1. */
  crossfeed: number;
  /** Orbit LFO rate in Hz (0 = static azimuth). */
  orbitRateHz: number;
  orbitPattern: SpatialOrbitPattern;
  /** Bass-mono crossover in Hz (0 = off, max 400). */
  bassMono: number;
  /** Preset id that last produced this config (informational). */
  preset?: string;
  /** Derive orbit phase from musical time so stage and audio orbit together. */
  syncToStage?: boolean;
}

export const NEUTRAL_SPATIAL: SpatialConfig = {
  mode: 'off',
  azimuthDeg: 0,
  width: 1,
  depth: 0,
  crossfeed: 0,
  orbitRateHz: 0,
  orbitPattern: 'circle',
  bassMono: 0,
  syncToStage: false,
};

export const SPATIAL_PRESETS: Record<string, SpatialConfig> = {
  off: { ...NEUTRAL_SPATIAL, preset: 'off' },
  'spatial-3d': {
    mode: 'spatial',
    azimuthDeg: -18,
    width: 1.25,
    depth: 0.5,
    crossfeed: 0.12,
    orbitRateHz: 0,
    orbitPattern: 'circle',
    bassMono: 120,
    preset: 'spatial-3d',
    syncToStage: false,
  },
  'concert-hall-3d': {
    mode: 'hall',
    azimuthDeg: 0,
    width: 1.5,
    depth: 0.8,
    crossfeed: 0.22,
    orbitRateHz: 0,
    orbitPattern: 'circle',
    bassMono: 160,
    preset: 'concert-hall-3d',
    syncToStage: false,
  },
  'audiophile-crossfeed': {
    mode: 'crossfeed',
    azimuthDeg: 0,
    width: 1,
    depth: 0.3,
    crossfeed: 0.35,
    orbitRateHz: 0,
    orbitPattern: 'circle',
    bassMono: 100,
    preset: 'audiophile-crossfeed',
    syncToStage: false,
  },
  'orbit-8d': {
    mode: 'orbit',
    azimuthDeg: 0,
    width: 1,
    depth: 0.45,
    crossfeed: 0.14,
    orbitRateHz: 0.12,
    orbitPattern: 'circle',
    bassMono: 110,
    preset: 'orbit-8d',
    syncToStage: true,
  },
};

export const SPATIAL_PRESET_LIST: { id: string; name: string; detail: string; config: SpatialConfig }[] = [
  { id: 'spatial-3d', name: 'Spatial 3D', detail: 'Open binaural stage with mild crossfeed', config: SPATIAL_PRESETS['spatial-3d']! },
  { id: 'concert-hall-3d', name: 'Concert Hall 3D', detail: 'Wide hall depth and early reflections', config: SPATIAL_PRESETS['concert-hall-3d']! },
  { id: 'audiophile-crossfeed', name: 'Audiophile Crossfeed', detail: 'Gentle speaker-like crossfeed', config: SPATIAL_PRESETS['audiophile-crossfeed']! },
  { id: 'orbit-8d', name: 'Orbit 8D', detail: 'Slow 8D orbit synced to stage orbit', config: SPATIAL_PRESETS['orbit-8d']! },
];

const SPATIAL_MODES: SpatialMode[] = ['off', 'spatial', 'hall', 'crossfeed', 'orbit'];
const SPATIAL_PATTERNS: SpatialOrbitPattern[] = ['circle', 'figure8', 'pendulum', 'spiral'];

/** Normalise a partial spatial config; clamps every field to legal ranges. */
export function normalizeSpatialConfig(raw: unknown): SpatialConfig | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const value = raw as Record<string, unknown>;
  const num = (key: string, fallback: number, min: number, max: number): number => {
    const n = Number(value[key]);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  const mode = SPATIAL_MODES.includes(value.mode as SpatialMode)
    ? (value.mode as SpatialMode)
    : 'spatial';
  const pattern = SPATIAL_PATTERNS.includes(value.orbitPattern as SpatialOrbitPattern)
    ? (value.orbitPattern as SpatialOrbitPattern)
    : 'circle';
  return {
    mode,
    azimuthDeg: num('azimuthDeg', 0, -90, 90),
    width: num('width', 1, 0, 2),
    depth: num('depth', 0.4, 0, 1),
    crossfeed: num('crossfeed', 0, 0, 1),
    orbitRateHz: num('orbitRateHz', 0, 0, 2),
    orbitPattern: pattern,
    bassMono: num('bassMono', 0, 0, 400),
    ...(typeof value.preset === 'string' ? { preset: value.preset.slice(0, 40) } : {}),
    ...(typeof value.syncToStage === 'boolean' ? { syncToStage: value.syncToStage } : {}),
  };
}

/** Active spatial config for a project, or null when off/absent. */
export function spatialOf(
  project: Pick<UniversalProject, 'spatial'> | { spatial?: SpatialConfig } | null | undefined,
): SpatialConfig | null {
  const config = normalizeSpatialConfig(project?.spatial);
  if (!config || config.mode === 'off') return null;
  return config;
}

export function isSpatialActive(project: Pick<UniversalProject, 'spatial'> | null | undefined): boolean {
  return spatialOf(project) !== null;
}

export interface UniversalProject {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  id: string;
  title: string;
  musical: MusicalConfig;
  tracks: TrackChannel[];
  sections: UniversalSection[];
  acoustics: AcousticSpace;
  master: MasterBusConfig;
  metadata: ProjectMetadata;
  /** 1.0 mutation seed, preserved so seeded variations keep reproducing. */
  variationSeed?: number;
  /** v3.2 — drawable filter / drive / volume automation over the bar grid. */
  automation?: ArrangementAutomation;
  /** v3.18 — performance model; absent/legacy keeps old renders byte-identical. */
  performance?: 'legacy' | 'v2';
  /** v3.18 — optional serial master FX rack (chorus/phaser/tremolo/lofi). */
  masterFx?: MasterFxRack;
  /** v3.18 — optional spatial / 8D master stage (post-FX, pre-limiter). */
  spatial?: SpatialConfig;
  /** v3.18 — last show preset cued by an agent (`direct_show`). */
  show?: { preset: string };
}

/* ------------------------------------------------------------------ *
 * Channel helpers
 * ------------------------------------------------------------------ */

/** Total musical length of the arrangement, in ticks. */
export function arrangementTicks(project: Pick<UniversalProject, 'sections' | 'musical'>): number {
  return project.sections.reduce(
    (total, section) => total + section.bars * ticksPerBar(project.musical.timeSignature),
    0,
  );
}

/** Absolute start tick of an arrangement block. */
export function sectionStartTick(
  project: Pick<UniversalProject, 'sections' | 'musical'>,
  index: number,
): number {
  const barTicks = ticksPerBar(project.musical.timeSignature);
  let cursor = 0;
  for (let i = 0; i < index && i < project.sections.length; i += 1) {
    cursor += (project.sections[i]?.bars ?? 0) * barTicks;
  }
  return cursor;
}

/** Loop length in 16th steps, for engines that think in steps. */
export function channelLoopSteps(channel: TrackChannel): number {
  return Math.max(1, Math.round(channel.loopTicks / TICKS_PER_STEP));
}

/** True when the channel should sound in this block (mute/solo/section aware). */
export function isChannelAudible(
  project: Pick<UniversalProject, 'tracks'>,
  channelId: string,
  sectionActiveTrackIds?: readonly string[],
): boolean {
  const channel = project.tracks.find((entry) => entry.id === channelId);
  if (!channel || channel.mute) return false;
  if (sectionActiveTrackIds && !sectionActiveTrackIds.includes(channelId)) return false;

  const soloed = project.tracks.some((entry) => entry.solo);
  return !soloed || channel.solo;
}

/** Tracks created in the new model (no 1.0 lane binding). */
export function dynamicChannels(project: UniversalProject): TrackChannel[] {
  return project.tracks.filter((channel) => !channel.legacyTrackId).sort((a, b) => a.order - b.order);
}

/** Highest tick any event starts on, inside a loop. */
export function channelContentTicks(channel: TrackChannel): number {
  return channel.notes.reduce((max, note) => Math.max(max, noteEventEndTick(note)), 0);
}
