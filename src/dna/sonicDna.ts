/**
 * PulseDeck — Sonic DNA engine (v0.5).
 *
 * The deck watches how it is actually used and slowly becomes that studio:
 *
 *   playback  → BPM gravity (listen-time-weighted average tempo)
 *   macros    → macro bias (drive/pump vs swing/warmth vs wide pads)
 *   🔥 Keep   → explicit training (+12 points, motif memory)
 *              ↓
 *   scores → dominant persona + confidence → hardware skin, visualizer,
 *            macro labels and the `GET /agent` profile every agent reads.
 *
 * Everything in this file is pure (plus guarded localStorage helpers), so the
 * browser and the local bridge always compute the same profile from the same
 * numbers. Learning never invents taste: it only folds in what was observed.
 */

import { KEY_IDS } from '../music/scales';
import {
  TRACK_IDS,
  type DnaSignals,
  type LockedPattern,
  type PersonaId,
  type ScaleName,
  type SonicDNA,
  type StepEvent,
  type TrackId,
} from '../types/studio';

/** Stable persona order used by every score readout. */
export const PERSONA_IDS = [
  'phonk',
  'lofi',
  'synthwave',
  'jazz',
  'orchestral',
  'world',
] as const satisfies readonly PersonaId[];

/** Human names of the six studio characters. */
export const PERSONA_LABELS: Record<PersonaId, string> = {
  phonk: 'Redline Phonk',
  lofi: 'Warm Sampler',
  synthwave: 'Cyber-Analog',
  jazz: 'Blue Note',
  orchestral: 'Maestro',
  world: 'Global Voyager',
};

/** Plain-English production guidance the agent bridge hands to any LLM. */
export const PERSONA_GUIDANCE: Record<PersonaId, string> = {
  phonk:
    'Dark, aggressive phonk: 130–150 BPM, D Phrygian, sparse menacing drums, a heavily driven 808 that glides between sub-bass degrees, and hard kick sidechain.',
  lofi:
    'Dusty lo-fi: 80–95 BPM, warm low-pass filter, swung 16ths, mellow FM keys and soft wide pads with a relaxed, humanised groove.',
  synthwave:
    'Neon synthwave: 110–125 BPM, A Dorian, sawtooth lead hooks, wide bright pads and moderate analogue drive with a steady four-on-the-floor pulse.',
  jazz:
    'Late-night jazz: 110–130 BPM swung, Dorian colour, walking upright bass, Rhodes comping and a breathy sax lead with restrained drive.',
  orchestral:
    'Romantic orchestral: 68–88 BPM, F minor or D minor, sustained strings, horns, choir and timpani; dynamic expression over drum aggression.',
  world:
    'Global fusion: 92–108 BPM, modal or pentatonic colour, sitar/koto/pan flute over hand percussion, spacious reverb and no heavy drive.',
};

/** The scale each character reaches for by default. */
export const PERSONA_SCALE: Record<PersonaId, ScaleName> = {
  phonk: 'D_phrygian',
  lofi: 'F_minor',
  synthwave: 'A_dorian',
  jazz: 'A_dorian',
  orchestral: 'F_minor',
  world: 'C_minor_pentatonic',
};

/** Macro knobs, in physical order on the rack. */
export type MacroKey = 'drive' | 'sidechain' | 'swing' | 'filter';

/** Stage rendering style each persona asks for. */
export type StageStyle = 'shockwave' | 'tape' | 'grid';

/**
 * v3.14 — appearance-only variant of a persona skin (item 10). A variant
 * swaps the accent and chassis text without touching taste scores, DNA
 * guidance, the stage drawer, or the macro labels: the deck follows the
 * learned persona exactly as before, only the hardware finish changes.
 * Variants are previewed/pinned from the skin picker, persisted locally,
 * and never written into a saved song.
 */
export type SkinVariantId =
  | 'studio-dark'
  | 'winamp-98'
  | 'te-silver'
  | 'vintage-tape';

export interface SkinVariant {
  id: SkinVariantId;
  /** Persona finish this variant re-colours. */
  persona: PersonaId;
  name: string;
  short: string;
  accent: string;
  accentAlt: string;
  chassis: string;
}

/**
 * Variant finishes adapted from the Racksmith skin catalogue (its own code
 * is unlicensed, so only the finish ideas are taken, written fresh here).
 * The `--skin-variant` CSS variables in `index.css` carry the full surface
 * tokens; these fields carry the accent the app paints with directly.
 */
export const SKIN_VARIANTS: SkinVariant[] = [
  {
    id: 'studio-dark',
    persona: 'phonk',
    name: 'Studio Dark',
    short: 'Studio Dark finish',
    accent: '#FF7A1A',
    accentAlt: '#3A3F4E',
    chassis: 'graphite #13141A faceplate, orange LEDs, neutral studio finish',
  },
  {
    id: 'winamp-98',
    persona: 'synthwave',
    name: 'Winamp ’98',
    short: 'Winamp ’98 finish',
    accent: '#00FF41',
    accentAlt: '#7A5CFF',
    chassis: 'dark blue-grey #2A2D3E shell, green LCD readout, purple trim',
  },
  {
    id: 'te-silver',
    persona: 'jazz',
    name: 'TE Silver',
    short: 'TE Silver finish',
    accent: '#FF5A00',
    accentAlt: '#B9BDC4',
    chassis: 'brushed silver #D8DADE faceplate, orange legends, machined detail',
  },
  {
    id: 'vintage-tape',
    persona: 'lofi',
    name: 'Vintage Tape',
    short: 'Vintage Tape finish',
    accent: '#C89B5A',
    accentAlt: '#6B4A2E',
    chassis: 'aged tape-deck walnut and cream, warm amber lamps',
  },
];

/** Variant lookup by id; unknown ids return null so callers fall back. */
export function skinVariantById(id: string | null | undefined): SkinVariant | null {
  if (!id) return null;
  return SKIN_VARIANTS.find((variant) => variant.id === id) ?? null;
}

/** Variants offered for one persona, in catalogue order. */
export function skinVariantsForPersona(persona: PersonaId): SkinVariant[] {
  return SKIN_VARIANTS.filter((variant) => variant.persona === persona);
}

/**
 * The skin the UI paints with. A variant overrides only the finish fields
 * (name, short, accent, accentAlt, chassis); visualizer style, macro labels
 * and hints always come from the persona skin. The returned `id` stays the
 * persona id, so stage drawers, DNA and saved songs are unaffected.
 */
export function effectiveSkin(
  persona: PersonaId,
  variantId: SkinVariantId | null | undefined,
): SkinConfig {
  const base = SKINS[persona];
  const variant = variantId ? skinVariantById(variantId) : null;
  if (!variant || variant.persona !== persona) return base;
  return {
    ...base,
    name: variant.name,
    short: variant.short,
    accent: variant.accent,
    accentAlt: variant.accentAlt,
    chassis: variant.chassis,
  };
}

/** Local storage key for the pinned finish (device-only, like the DNA). */
export const SKIN_VARIANT_STORAGE_KEY = 'pulsedeck.skin-variant.v1';

/** Read the pinned variant id back, tolerating junk storage. Never throws. */
export function loadSkinVariantId(
  storage?: Pick<Storage, 'getItem'> | null,
): SkinVariantId | null {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(SKIN_VARIANT_STORAGE_KEY);
    return raw ? skinVariantById(raw)?.id ?? null : null;
  } catch {
    return null;
  }
}

/** Persist the pinned variant (null clears it). Reports storage failure. */
export function saveSkinVariantId(
  variantId: SkinVariantId | null,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null,
): boolean {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return false;
    if (variantId === null) store.removeItem(SKIN_VARIANT_STORAGE_KEY);
    else store.setItem(SKIN_VARIANT_STORAGE_KEY, variantId);
    return true;
  } catch {
    return false;
  }
}

/** One complete hardware skin: palette, labels and visualizer character. */
export interface SkinConfig {
  id: PersonaId;
  /** Full deck name, e.g. "Redline Carbon Deck". */
  name: string;
  /** Short DNA label used by the status pill and the bridge. */
  short: string;
  accent: string;
  /** Secondary LED / phosphor colour used by the stage. */
  accentAlt: string;
  /** One line describing the physical finish. */
  chassis: string;
  visualizer: StageStyle;
  visualizerLabel: string;
  /** Macro labels the rack prints once this skin is active. */
  macroLabels: Record<MacroKey, string>;
  macroHints: Record<MacroKey, string>;
}

export const SKINS: Record<PersonaId, SkinConfig> = {
  phonk: {
    id: 'phonk',
    name: 'Redline Carbon',
    short: 'Phonk / Bass DNA',
    accent: '#FF4500',
    accentAlt: '#C1121F',
    chassis: 'matte obsidian #0C0D10, international orange LEDs',
    visualizer: 'shockwave',
    visualizerLabel: 'radial bass shockwave',
    macroLabels: {
      drive: '808 Drive',
      sidechain: 'Pump',
      swing: 'Grit',
      filter: 'Cut',
    },
    macroHints: {
      drive: 'Asymmetric tanh',
      sidechain: 'Kick-driven duck',
      swing: 'MPC 16th feel',
      filter: 'Master low-pass',
    },
  },
  lofi: {
    id: 'lofi',
    name: 'Warm Sampler',
    short: 'Lo-Fi / Tape DNA',
    accent: '#E89B2D',
    accentAlt: '#EDE8DF',
    chassis: 'brushed cream #EDE8DF faceplate, anodized aluminum #2A2825',
    visualizer: 'tape',
    visualizerLabel: 'circular vinyl scope',
    macroLabels: {
      drive: 'Tape Warmth',
      sidechain: 'Duck',
      swing: 'MPC Swing',
      filter: 'Low-Pass',
    },
    macroHints: {
      drive: 'Tape saturation',
      sidechain: 'Kick duck',
      swing: 'Swung 16ths',
      filter: 'Warm cut',
    },
  },
  synthwave: {
    id: 'synthwave',
    name: 'Cyber-Analog',
    short: 'Synthwave / Neon DNA',
    accent: '#00E5FF',
    accentAlt: '#FF2BD1',
    chassis: 'deep midnight #090B1A, cyan phosphor CRT',
    visualizer: 'grid',
    visualizerLabel: 'CRT perspective grid',
    macroLabels: {
      drive: 'Analog Drive',
      sidechain: 'Pulse',
      swing: 'Groove',
      filter: 'Resonance',
    },
    macroHints: {
      drive: 'Saw saturation',
      sidechain: 'Pulse duck',
      swing: '16th groove',
      filter: 'Bright cut',
    },
  },
  jazz: {
    id: 'jazz',
    name: 'Blue Note',
    short: 'Jazz / Club DNA',
    accent: '#5B8DEF',
    accentAlt: '#F2C14E',
    chassis: 'midnight blue #0B1226, brushed brass and amber keys',
    visualizer: 'tape',
    visualizerLabel: 'spinning club vinyl',
    macroLabels: {
      drive: 'Amp Sag',
      sidechain: 'Comp',
      swing: 'Swing',
      filter: 'Tone',
    },
    macroHints: {
      drive: 'Tube amp sag',
      sidechain: 'Bus compression',
      swing: 'Triplet feel',
      filter: 'Dark tone',
    },
  },
  orchestral: {
    id: 'orchestral',
    name: 'Maestro',
    short: 'Orchestral / Score DNA',
    accent: '#D4AF37',
    accentAlt: '#F3EDE1',
    chassis: 'concert black #0E0C0A, gold leaf and ivory score paper',
    visualizer: 'grid',
    visualizerLabel: 'score grid and baton arc',
    macroLabels: {
      drive: 'Expression',
      sidechain: 'Balance',
      swing: 'Rubato',
      filter: 'Air',
    },
    macroHints: {
      drive: 'Dynamic swells',
      sidechain: 'Section balance',
      swing: 'Tempo rubato',
      filter: 'Hall air',
    },
  },
  world: {
    id: 'world',
    name: 'Global Voyager',
    short: 'World / Modal DNA',
    accent: '#27C093',
    accentAlt: '#F97316',
    chassis: 'deep jade #08120F, brass inlay and woven texture',
    visualizer: 'shockwave',
    visualizerLabel: 'modal resonance rings',
    macroLabels: {
      drive: 'Resonance',
      sidechain: 'Space',
      swing: 'Lilt',
      filter: 'Air',
    },
    macroHints: {
      drive: 'Sympathetic resonance',
      sidechain: 'Room depth',
      swing: 'Hand-played lilt',
      filter: 'Open air',
    },
  },
};

/** Where the profile lives between sessions. */
export const DNA_STORAGE_KEY = 'pulsedeck.sonicdna.v1';

/** A tempo must be held this long before it counts as BPM gravity. */
export const BPM_LISTEN_THRESHOLD_SEC = 10;

/** Explicit 🔥 Keep training. */
export const KEEP_BONUS = 12;

/** How many reference motifs are kept for the agent. */
export const LOCKED_PATTERN_CAP = 8;

/** How hard one listening fold pulls the scores toward the observation. */
const LEARN_RATE = 0.28;

/** How hard one fold moves a macro bias reading. */
const BIAS_RATE = 0.28;

const FILTER_MIN_HZ = 60;
const FILTER_MAX_HZ = 18000;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

const clampScore = (value: number): number => Math.round(clamp(value, 0, 100));

/** Normalised 0–1 position of a cutoff inside the deck's usable range. */
function filterNorm(filterHz: number): number {
  const hz = clamp(filterHz, FILTER_MIN_HZ, FILTER_MAX_HZ);
  return Math.log(hz / FILTER_MIN_HZ) / Math.log(FILTER_MAX_HZ / FILTER_MIN_HZ);
}

/** Gaussian closeness of a tempo to a genre's centre. */
function bell(value: number, center: number, width: number): number {
  const distance = value - center;
  return Math.exp(-(distance * distance) / (2 * width * width));
}

/** A brand-new profile: phonk-leaning, which matches the loaded starter deck. */
export function createDefaultDna(now = Date.now()): SonicDNA {
  return {
    scores: { phonk: 58, lofi: 24, synthwave: 18, jazz: 0, orchestral: 0, world: 0 },
    favoriteBpmRange: { min: 122, max: 146 },
    preferredScale: 'D_phrygian',
    lockedPatterns: [],
    signals: {
      bpmAverage: 134,
      bpmWeight: 0,
      macroBias: { drive: 0.34, sidechain: 0.48, swing: 0.18, filterHz: 12000, padWidth: 0.25 },
      keeps: 0,
    },
    updatedAt: now,
  };
}

/** Total affinity mass, used to turn raw scores into a confidence share. */
export function totalScore(dna: SonicDNA): number {
  return PERSONA_IDS.reduce((total, persona) => total + (dna.scores[persona] ?? 0), 0);
}

/** Highest-scoring persona plus its share of the profile, 0–100. */
export function dominantPersona(dna: SonicDNA): {
  persona: PersonaId;
  label: string;
  confidence: number;
} {
  let persona: PersonaId = 'phonk';
  for (const candidate of PERSONA_IDS) {
    if ((dna.scores[candidate] ?? 0) > (dna.scores[persona] ?? 0)) persona = candidate;
  }

  const total = totalScore(dna);
  const confidence = total > 0 ? Math.round(((dna.scores[persona] ?? 0) / total) * 100) : 0;

  return { persona, label: PERSONA_LABELS[persona], confidence };
}

/**
 * How strongly the observed signals point at each persona, 0–1 each. This is
 * the target the scores are pulled toward; tempo dominates, macros refine.
 *
 * `bpm` is the tempo being listened to right now. The long BPM gravity is what
 * the favourite range is built from, but a persona should react to the tempo
 * on the deck today — otherwise a long session would lag behind every change.
 */
export function personaAffinity(
  signals: DnaSignals,
  bpm = signals.bpmWeight > 0 ? signals.bpmAverage : 134,
): Record<PersonaId, number> {
  const { drive, sidechain, swing, filterHz, padWidth } = signals.macroBias;
  const warmth = 1 - filterNorm(filterHz);

  return {
    phonk: 0.62 * bell(bpm, 138, 18) + 0.2 * clamp01(drive) + 0.18 * clamp01(sidechain),
    lofi: 0.6 * bell(bpm, 86, 9) + 0.22 * clamp01(swing) + 0.18 * clamp01(warmth),
    synthwave:
      0.56 * bell(bpm, 116, 13) +
      0.12 * (1 - clamp01(drive)) +
      0.1 * (1 - clamp01(sidechain)) +
      0.1 * (1 - clamp01(swing)) +
      0.12 * clamp01(padWidth),
    jazz:
      0.55 * bell(bpm, 120, 14) +
      0.22 * clamp01(swing) +
      0.13 * (1 - clamp01(sidechain)) +
      0.1 * (1 - clamp01(drive)),
    orchestral:
      0.5 * bell(bpm, 78, 12) +
      0.24 * (1 - clamp01(drive)) +
      0.14 * (1 - clamp01(sidechain)) +
      0.12 * clamp01(padWidth),
    world:
      0.48 * bell(bpm, 100, 16) +
      0.2 * clamp01(swing) +
      0.16 * clamp01(padWidth) +
      0.16 * (1 - clamp01(drive)),
  };
}

/** One observation of what the studio is doing right now. */
export interface DnaSample {
  bpm: number;
  drive: number;
  sidechain: number;
  swing: number;
  filterHz: number;
  /** 0–1 share of active pad steps that fire as 4-note chords. */
  padWidth: number;
}

/**
 * Fold one observation into the profile.
 *
 * `heardSeconds` is the time the user actually listened at this tempo: it
 * weights the BPM gravity and only exists once a tempo clears the threshold.
 * Macro bias always folds a little, so moving a knob is felt immediately.
 */
export function learnFromListening(
  dna: SonicDNA,
  sample: DnaSample,
  heardSeconds = 0,
  now = Date.now(),
): SonicDNA {
  const signals = dna.signals;
  const weight = Math.max(0, Math.round(heardSeconds));
  const total = signals.bpmWeight + weight;
  const bpmAverage =
    weight > 0 && total > 0
      ? (signals.bpmAverage * signals.bpmWeight + clamp(sample.bpm, 60, 200) * weight) / total
      : signals.bpmAverage;

  const bias = signals.macroBias;
  const nextSignals: DnaSignals = {
    bpmAverage,
    bpmWeight: total,
    macroBias: {
      drive: bias.drive + (clamp01(sample.drive) - bias.drive) * BIAS_RATE,
      sidechain: bias.sidechain + (clamp01(sample.sidechain) - bias.sidechain) * BIAS_RATE,
      swing: bias.swing + (clamp01(sample.swing) - bias.swing) * BIAS_RATE,
      filterHz:
        bias.filterHz +
        (clamp(sample.filterHz, FILTER_MIN_HZ, FILTER_MAX_HZ) - bias.filterHz) * BIAS_RATE,
      padWidth: bias.padWidth + (clamp01(sample.padWidth) - bias.padWidth) * BIAS_RATE,
    },
    keeps: signals.keeps,
  };

  const affinity = personaAffinity(nextSignals, sample.bpm);
  const affinityTotal = PERSONA_IDS.reduce((total, persona) => total + affinity[persona], 0);
  const mass = affinityTotal > 0 ? affinityTotal : 1;

  const scores = {} as Record<PersonaId, number>;
  for (const persona of PERSONA_IDS) {
    const target = (affinity[persona] / mass) * 100;
    scores[persona] = clampScore((dna.scores[persona] ?? 0) + (target - (dna.scores[persona] ?? 0)) * LEARN_RATE);
  }

  // The gravity only rewrites the BPM range once it has real evidence behind it.
  const favoriteBpmRange =
    nextSignals.bpmWeight >= BPM_LISTEN_THRESHOLD_SEC * 2
      ? {
          min: Math.max(60, Math.round(bpmAverage - 8)),
          max: Math.min(200, Math.round(bpmAverage + 8)),
        }
      : dna.favoriteBpmRange;

  return { ...dna, scores, signals: nextSignals, favoriteBpmRange, updatedAt: now };
}

/** 🔥 Keep: explicit training plus a reference motif the agent can borrow. */
export function keepPattern(
  dna: SonicDNA,
  input: { trackId: TrackId; pattern: StepEvent[]; persona?: PersonaId },
  now = Date.now(),
): SonicDNA {
  const persona = input.persona ?? dominantPersona(dna).persona;
  const motif: LockedPattern = {
    id: `motif-${now.toString(36)}-${input.trackId}`,
    trackId: input.trackId,
    persona,
    pattern: input.pattern.slice(0, 16).map((event) => ({ ...event })),
    lockedAt: now,
  };

  return {
    ...dna,
    scores: {
      ...dna.scores,
      [persona]: clampScore((dna.scores[persona] ?? 0) + KEEP_BONUS),
    },
    lockedPatterns: [motif, ...dna.lockedPatterns].slice(0, LOCKED_PATTERN_CAP),
    signals: { ...dna.signals, keeps: dna.signals.keeps + 1 },
    updatedAt: now,
  };
}

/** Everything an agent needs to know about the listener, in one readable block. */
export function describeSonicDna(dna: SonicDNA): {
  persona: PersonaId;
  label: string;
  confidence: number;
  verdict: string;
  guidance: string;
  favoriteBpmRange: { min: number; max: number };
  preferredScale: ScaleName;
  scores: Record<PersonaId, number>;
  bpmGravity: { averageBpm: number; listenedSec: number } | null;
  macroBias: { drive: number; sidechain: number; swing: number; filterHz: number; padWidth: number };
  keeps: number;
  lockedMotifs: number;
  skin: {
    id: PersonaId;
    name: string;
    accent: string;
    visualizer: StageStyle;
    visualizerLabel: string;
    macroLabels: Record<MacroKey, string>;
  };
  motifs: Array<{ id: string; trackId: TrackId; persona: PersonaId; hits: number; lockedAt: number }>;
} {
  const dominant = dominantPersona(dna);
  const skin = SKINS[dominant.persona];
  const { macroBias, bpmAverage, bpmWeight } = dna.signals;

  return {
    persona: dominant.persona,
    label: dominant.label,
    confidence: dominant.confidence,
    verdict: `${skin.short} · ${dominant.confidence}%`,
    guidance: `${PERSONA_GUIDANCE[dominant.persona]} The studio is dressed as the ${skin.name} deck (${skin.macroLabels.drive} / ${skin.macroLabels.sidechain} / ${skin.macroLabels.swing} / ${skin.macroLabels.filter}); stay near ${dna.favoriteBpmRange.min}–${dna.favoriteBpmRange.max} BPM and compose in ${dna.preferredScale.replace(/_/g, ' ')} unless the user asks otherwise.`,
    favoriteBpmRange: dna.favoriteBpmRange,
    preferredScale: dna.preferredScale,
    scores: dna.scores,
    bpmGravity:
      bpmWeight > 0 ? { averageBpm: Math.round(bpmAverage), listenedSec: Math.round(bpmWeight) } : null,
    macroBias: {
      drive: Math.round(macroBias.drive * 100) / 100,
      sidechain: Math.round(macroBias.sidechain * 100) / 100,
      swing: Math.round(macroBias.swing * 100) / 100,
      filterHz: Math.round(macroBias.filterHz),
      padWidth: Math.round(macroBias.padWidth * 100) / 100,
    },
    keeps: dna.signals.keeps,
    lockedMotifs: dna.lockedPatterns.length,
    skin: {
      id: skin.id,
      name: skin.name,
      accent: skin.accent,
      visualizer: skin.visualizer,
      visualizerLabel: skin.visualizerLabel,
      macroLabels: skin.macroLabels,
    },
    motifs: dna.lockedPatterns.slice(0, 4).map((motif) => ({
      id: motif.id,
      trackId: motif.trackId,
      persona: motif.persona,
      hits: motif.pattern.filter((event) => event.active).length,
      lockedAt: motif.lockedAt,
    })),
  };
}

/* ------------------------------------------------------------------ *
 * Persistence
 * ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberIn(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

function isPersona(value: unknown): value is PersonaId {
  return typeof value === 'string' && (PERSONA_IDS as readonly string[]).includes(value);
}

function isScale(value: unknown): value is ScaleName {
  return typeof value === 'string' && (KEY_IDS as readonly string[]).includes(value);
}

function parseSteps(value: unknown): StepEvent[] {
  const steps: StepEvent[] = Array.from({ length: 16 }, (_, step) => ({
    step,
    active: false,
    velocity: 0,
  }));
  if (!Array.isArray(value)) return steps;

  for (const entry of value.slice(0, 16)) {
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

function parseLockedPattern(raw: unknown): LockedPattern | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.trackId !== 'string' || !(TRACK_IDS as readonly string[]).includes(raw.trackId)) {
    return null;
  }

  return {
    id: typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id.slice(0, 64) : `motif-${Date.now()}`,
    trackId: raw.trackId as TrackId,
    persona: isPersona(raw.persona) ? raw.persona : 'phonk',
    pattern: parseSteps(raw.pattern),
    lockedAt: numberIn(raw.lockedAt, 0, Number.MAX_SAFE_INTEGER) ?? Date.now(),
  };
}

/** Validate and repair anything that came back from storage. */
export function parseDna(raw: unknown, now = Date.now()): SonicDNA | null {
  if (!isRecord(raw)) return null;

  const fallback = createDefaultDna(now);
  const scoresRaw = isRecord(raw.scores) ? raw.scores : {};
  const range = isRecord(raw.favoriteBpmRange) ? raw.favoriteBpmRange : {};
  const signalsRaw = isRecord(raw.signals) ? raw.signals : {};
  const biasRaw = isRecord(signalsRaw.macroBias) ? signalsRaw.macroBias : {};

  const min = Math.round(numberIn(range.min, 40, 220) ?? fallback.favoriteBpmRange.min);
  const max = Math.round(numberIn(range.max, 40, 220) ?? fallback.favoriteBpmRange.max);

  return {
    scores: {
      phonk: clampScore(numberIn(scoresRaw.phonk, 0, 100) ?? fallback.scores.phonk),
      lofi: clampScore(numberIn(scoresRaw.lofi, 0, 100) ?? fallback.scores.lofi),
      synthwave: clampScore(numberIn(scoresRaw.synthwave, 0, 100) ?? fallback.scores.synthwave),
      jazz: clampScore(numberIn(scoresRaw.jazz, 0, 100) ?? fallback.scores.jazz),
      orchestral: clampScore(numberIn(scoresRaw.orchestral, 0, 100) ?? fallback.scores.orchestral),
      world: clampScore(numberIn(scoresRaw.world, 0, 100) ?? fallback.scores.world),
    },
    favoriteBpmRange: { min: Math.min(min, max), max: Math.max(min, max) },
    preferredScale: isScale(raw.preferredScale) ? raw.preferredScale : fallback.preferredScale,
    lockedPatterns: Array.isArray(raw.lockedPatterns)
      ? raw.lockedPatterns
          .slice(0, LOCKED_PATTERN_CAP)
          .map(parseLockedPattern)
          .filter((motif): motif is LockedPattern => motif !== null)
      : [],
    signals: {
      bpmAverage: numberIn(signalsRaw.bpmAverage, 40, 220) ?? fallback.signals.bpmAverage,
      bpmWeight: Math.round(numberIn(signalsRaw.bpmWeight, 0, 10_000_000) ?? 0),
      macroBias: {
        drive: numberIn(biasRaw.drive, 0, 1) ?? fallback.signals.macroBias.drive,
        sidechain: numberIn(biasRaw.sidechain, 0, 1) ?? fallback.signals.macroBias.sidechain,
        swing: numberIn(biasRaw.swing, 0, 1) ?? fallback.signals.macroBias.swing,
        filterHz: numberIn(biasRaw.filterHz, FILTER_MIN_HZ, FILTER_MAX_HZ) ?? fallback.signals.macroBias.filterHz,
        padWidth: numberIn(biasRaw.padWidth, 0, 1) ?? fallback.signals.macroBias.padWidth,
      },
      keeps: Math.round(numberIn(signalsRaw.keeps, 0, 1_000_000) ?? 0),
    },
    updatedAt: numberIn(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? now,
  };
}

/** Restore the profile from this device, repairing anything malformed. */
export function loadDna(now = Date.now()): SonicDNA {
  if (typeof window === 'undefined') return createDefaultDna(now);

  try {
    const raw = window.localStorage.getItem(DNA_STORAGE_KEY);
    if (!raw) return createDefaultDna(now);
    return parseDna(JSON.parse(raw), now) ?? createDefaultDna(now);
  } catch {
    return createDefaultDna(now);
  }
}

/** Persist the profile on this device (private mode simply keeps it in memory). */
export function saveDna(dna: SonicDNA): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DNA_STORAGE_KEY, JSON.stringify(dna));
  } catch {
    // Storage denied — learning still works for this session.
  }
}

/** Drop the stored profile so the next load starts from a clean baseline. */
export function clearStoredDna(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DNA_STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
