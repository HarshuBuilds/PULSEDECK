/**
 * PulseDeck — studio data model.
 *
 * This file is the single source of truth for every structure that crosses a
 * boundary: the UI, the Web Audio engine (v0.2), the local agent bridge (v0.4)
 * and the Sonic DNA engine (v0.5). Nothing else may redefine a song, a step, a
 * section, a taste profile or an agent command.
 */

import type { ChannelCompressor, FxUnit, NoteEvent, TrackRole, UniversalProject } from './universal';

/** The twelve chromatic roots the studio can compose in. */
export type ScaleRoot =
  | 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

/** The eight modes every root supports. */
export type ScaleMode =
  | 'major'
  | 'minor'
  | 'dorian'
  | 'phrygian'
  | 'mixolydian'
  | 'harmonic_minor'
  | 'minor_pentatonic'
  | 'bhairav';

/**
 * Every legal key is `root_mode` over the twelve roots and eight modes. The
 * four 1.0 ids (D_phrygian, F_minor, A_dorian, C_minor_pentatonic) are members
 * of this union, so old documents and code keep type-checking unchanged.
 */
export type ScaleName = `${ScaleRoot}_${ScaleMode}`;

/** Hardware skin + sound character the studio adapts toward. */
export type PersonaId =
  | 'phonk'
  | 'lofi'
  | 'synthwave'
  | 'jazz'
  | 'orchestral'
  | 'world';

/** The four instrument lanes of the deck, in physical order. */
export type TrackId = 'drums' | 'bass808' | 'hook' | 'pad';

/** Dedicated workspaces of the studio shell (v1.1). */
export type WorkspaceId = 'studio' | 'mixer' | 'library' | 'dna' | 'bridge' | 'projects';

/** Per-lane channel state owned by the mixer. */
export interface ChannelState {
  /** Linear fader gain, 0–1.5. */
  volume: number;
  /** -1 hard left … 1 hard right. */
  pan: number;
}

export type ChannelMix = Record<TrackId, ChannelState>;

/** v3.18 — validated partial strip update used by `set_channel_strip`. */
export interface ChannelStripPatch {
  lowDb?: number;
  midDb?: number;
  highDb?: number;
  hpfHz?: number;
  lpfHz?: number;
  delaySend?: number;
  drive?: number;
  /** Compressor patch; `null` removes the compressor. */
  compressor?: Partial<ChannelCompressor> | null;
}

/** Lockable gateways the human can close to the agent. */
export interface StudioLocks {
  /** Per-lane pattern + instrument writes. */
  tracks: Record<TrackId, boolean>;
  /** Arrangement rewrites. */
  arrangement: boolean;
  /** Macro automation writes. */
  macros: Record<'drive' | 'sidechain' | 'swing' | 'filter', boolean>;
  /**
   * v3.18 — mix locks: per-channel strip ids and the master FX rack. Optional so
   * older persisted lock objects load unchanged.
   */
  mix?: {
    strips?: Record<string, boolean>;
    fx?: boolean;
    spatial?: boolean;
  };
}

export function createEmptyLocks(): StudioLocks {
  return {
    tracks: { drums: false, bass808: false, hook: false, pad: false },
    arrangement: false,
    macros: { drive: false, sidechain: false, swing: false, filter: false },
    mix: { strips: {}, fx: false, spatial: false },
  };
}

/** Stable lane order used by the mixer, the arranger and every agent payload. */
export const TRACK_IDS = ['drums', 'bass808', 'hook', 'pad'] as const satisfies readonly TrackId[];

/**
 * A 16th-note slot on one lane. Every lane always carries exactly 16 of these,
 * active or not, so indices and `StepEvent.step` can never drift apart.
 *
 * The drums lane packs kick, clap and hats into one voice stack: velocity is
 * the contract (`< 0.5` ghost hat, `0.5–0.75` clap/snare body, `> 0.75` kick),
 * and `accent` marks open hats and heavy downbeats.
 */
export interface StepEvent {
  /** Zero-based position inside the 16-step bar. */
  step: number;
  /** Whether the voice fires on this step. */
  active: boolean;
  /** Scale degree for melodic lanes (0 = root, negatives drop into sub-bass octaves). */
  degree?: number;
  /** 0–1 hit strength; drives gain, hat decay and accent behaviour. */
  velocity: number;
  /** Legato portamento into this step (Titan 808 signature). */
  glide?: boolean;
  /** Note gate in 16th steps (1 = one step). Extends the 808 body decay. */
  length?: number;
  /** Downbeat / open-hat emphasis. */
  accent?: boolean;
  /** v3.10 — micro-timing nudge, −0.5…+0.5 of a 16th step. */
  microOffset?: number;
  /** v3.10 — deterministic trigger chance, 0…1 (default 1). */
  probability?: number;
  /** v3.10 — sub-step retriggers (default 1). */
  ratchet?: 1 | 2 | 3 | 4;
  /** v3.10 — velocity slope across a ratchet. */
  ratchetSlope?: 'flat' | 'up' | 'down';
  /** v3.10 — chord strum per voice, 0–35 ms. */
  strumMs?: number;
}

/** v3.10 — curated groove pockets, shared by playback and export. */
export type GrooveTemplateId =
  | 'straight'
  | 'mpc54'
  | 'mpc58'
  | 'mpc62'
  | 'dilla_pocket'
  | 'triplet_bounce';

/** One arrangement block. `bars` counts 4/4 bars of 16 sixteenth-notes. */
export interface SongSection {
  id: string;
  name: string;
  bars: number;
  activeTracks: TrackId[];
  /** Filter cutoff the deck sweeps toward for this block, in Hz. */
  filterTargetHz: number;
  /** 808 drive the deck sweeps toward for this block, 0–1. */
  driveTarget: number;
  /** v3.3 — authored block energy, 0–1 (read by the stage director). */
  energy?: number;
}

/** A complete song the studio can load, play, score and export. */
export interface SongProject {
  title: string;
  bpm: number;
  scale: ScaleName;
  /** 0 = straight 16ths, 1 = full triplet shuffle. */
  swing: number;
  /** Sidechain duck depth, 0–1. */
  sidechain: number;
  /** 808 waveshaper drive, 0–1. */
  drive: number;
  /** Master DJ filter cutoff, in Hz. */
  filterHz: number;
  tracks: Record<TrackId, StepEvent[]>;
  sections: SongSection[];
  /** Per-lane loop length in 16th steps (1–16); missing means the full bar. */
  trackLengths?: Partial<Record<TrackId, number>>;
  /** Seed of the last generated variation, kept so it can be reproduced. */
  variationSeed?: number;
  /** Optional automatic transition FX (risers, crashes, impacts) & bar fills. */
  transitions?: boolean;
  /** v3.10 — selected groove pocket; absent means straight. */
  grooveTemplate?: GrooveTemplateId;
  /** v3.10 — seeded timing/velocity humanisation, 0–1. */
  humanize?: number;
  /** v3.18 — performance model; missing/legacy keeps old renders byte-identical. */
  performance?: 'legacy' | 'v2';
}

/** The grid every lane is edited on. */
export const PATTERN_STEPS = 16;

/** Loop length actually played for a lane (folded into the 16-step grid). */
export function trackLength(
  project: Pick<SongProject, 'trackLengths'>,
  trackId: TrackId,
): number {
  const raw = project.trackLengths?.[trackId] ?? PATTERN_STEPS;
  return Math.min(PATTERN_STEPS, Math.max(1, Math.round(raw)));
}

/** A pattern the user explicitly loved, kept as memory for future mutations. */
export interface LockedPattern {
  id: string;
  trackId: TrackId;
  persona: PersonaId;
  pattern: StepEvent[];
  lockedAt: number;
}

/**
 * Behavioural signals the v0.5 engine learns from. Every number here is an
 * observation, never a guess: the browser folds them in while the user listens.
 */
export interface DnaSignals {
  /** Listen-time-weighted average tempo — the "BPM gravity". */
  bpmAverage: number;
  /** Seconds of playback folded into the average; 0 means no gravity yet. */
  bpmWeight: number;
  /** Smoothed macro positions and pad width the listener actually sits on. */
  macroBias: {
    drive: number;
    sidechain: number;
    swing: number;
    /** Master low-pass cutoff, in Hz. */
    filterHz: number;
    /** Share of active pad steps that fire as 4-note chords, 0–1. */
    padWidth: number;
  };
  /** Explicit 🔥 Keep taps, including motifs that fell off the memory cap. */
  keeps: number;
}

/** Weighted taste profile persisted in localStorage and mirrored to /agent/dna. */
export interface SonicDNA {
  /** Persona affinity, 0–100. */
  scores: Record<PersonaId, number>;
  /** Tempos the user actually stays on. */
  favoriteBpmRange: { min: number; max: number };
  preferredScale: ScaleName;
  /** Pattern memory captured with the 🔥 Keep button. */
  lockedPatterns: LockedPattern[];
  /** v0.5 — the behavioural evidence behind the scores. */
  signals: DnaSignals;
  updatedAt: number;
}

export type NarrationTone = 'info' | 'action' | 'success' | 'warn';

/**
 * Every command an agent may send to POST /agent/action. Each variant is a
 * small, validated intent — never arbitrary code and never a raw buffer.
 */
export type AgentAction =
  | {
      type: 'set_stage';
      bpm?: number;
      scale?: ScaleName;
      title?: string;
      swing?: number;
      persona?: PersonaId;
      note?: string;
    }
  | {
      type: 'sculpt_drums';
      pattern?: StepEvent[];
      euclidean?: { pulses: number; steps: number };
      humanize?: number;
      note?: string;
    }
  | {
      type: 'lay_bassline';
      pattern?: StepEvent[];
      degrees?: number[];
      glideEvery?: number;
      note?: string;
    }
  | {
      type: 'add_hook';
      pattern?: StepEvent[];
      degrees?: number[];
      voice?: 'cowbell' | 'fm' | 'saw';
      note?: string;
    }
  | {
      type: 'add_pad';
      pattern?: StepEvent[];
      degrees?: number[];
      voices?: 3 | 4;
      note?: string;
    }
  | {
      type: 'set_macros';
      drive?: number;
      sidechain?: number;
      swing?: number;
      filterHz?: number;
      note?: string;
    }
  | {
      /** v1.1 — add a dynamic track to the universal song (audible immediately). */
      type: 'add_track';
      role: TrackRole;
      name?: string;
      instrumentId?: string;
      /** Optional polyphonic content: one event may carry a full chord. */
      notes?: NoteEvent[];
      note?: string;
    }
  | {
      /** v1.1 — remove a dynamic track by its stable channel id. */
      type: 'remove_track';
      trackId: string;
      note?: string;
    }
  | {
      /** v1.7 — add a catalog instrument as a new universal track. */
      type: 'add_instrument';
      instrumentId: string;
      name?: string;
      notes?: NoteEvent[];
      note?: string;
    }
  | {
      /** v1.7 — change the voice of one track without touching its notes. */
      type: 'swap_instrument';
      trackId: string;
      instrumentId: string;
      note?: string;
    }
  | {
      /** v1.7 — load a curated ensemble, additive or replacing. */
      type: 'load_ensemble';
      ensembleId: string;
      mode?: 'add' | 'replace';
      note?: string;
    }
  | {
      /** v1.7 — set the project meter (4/4, 3/4, 6/8). */
      type: 'set_meter';
      timeSignature: '4/4' | '3/4' | '6/8';
      note?: string;
    }
  | {
      /** v1.7 — choose an acoustic space. */
      type: 'set_acoustics';
      space: 'dry' | 'studio' | 'room' | 'hall' | 'plate' | 'cathedral';
      note?: string;
    }
  | {
      /** Agentic Phase 5 — update one channel's mix strip (EQ, filters, drive, compressor). */
      type: 'set_channel_strip';
      trackId: string;
      strip: ChannelStripPatch;
      note?: string;
    }
  | {
      /** Agentic Phase 5 — set, clear or bypass the serial master FX rack. */
      type: 'set_fx';
      op: 'set' | 'clear' | 'bypass' | 'preset';
      preset?: string;
      units?: FxUnit[];
      index?: number;
      bypass?: boolean;
      note?: string;
    }
  | {
      /** Agentic Phase 7 — set the spatial / 8D master stage. */
      type: 'set_spatial';
      clear?: boolean;
      preset?: string;
      mode?: 'off' | 'spatial' | 'hall' | 'crossfeed' | 'orbit';
      azimuthDeg?: number;
      width?: number;
      depth?: number;
      crossfeed?: number;
      orbitRateHz?: number;
      orbitPattern?: 'circle' | 'figure8' | 'pendulum' | 'spiral';
      bassMono?: number;
      syncToStage?: boolean;
      note?: string;
    }
  | {
      /** Agentic Phase 10 — cue a stage show preset (camera + light + orbit). */
      type: 'direct_show';
      preset: 'opening' | 'hero' | 'booth' | 'orbit' | 'build' | 'drop' | 'finale';
      note?: string;
    }
  | {
      /** Agentic Phase 2 — write a compact score line, drum pattern or chord line onto a channel. */
      type: 'write_notation';
      trackId: string;
      score: string;
      kind?: 'notes' | 'drums' | 'chords';
      startBar?: number;
      bars?: number;
      replace?: boolean;
      note?: string;
    }
  | {
      /** Agentic Phase 4 — vary/develop one section (answer, invert, octave, displace, thin). */
      type: 'develop_section';
      sectionIndex: number;
      variation: 'repeat' | 'answer' | 'invert' | 'octave' | 'displace' | 'thin';
      trackId?: string;
      note?: string;
    }
  | {
      /** Agentic Phase 4 — add a call-and-response answer section from the previous section. */
      type: 'add_response';
      sectionIndex: number;
      trackId?: string;
      note?: string;
    }
  | { type: 'arrange_timeline'; sections: SongSection[]; note?: string }
  | {
      /** v3.7 — replace the open document from a validated schema-2 project. */
      type: 'load_project';
      project: UniversalProject;
      note?: string;
    }
  | {
      type: 'transport';
      command: 'play' | 'pause' | 'stop' | 'jump';
      sectionId?: string;
      note?: string;
    }
  | { type: 'narrate'; message: string; tone?: NarrationTone };
