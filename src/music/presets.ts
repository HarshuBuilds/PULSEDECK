import type { PersonaId, SongProject, StepEvent } from '../types/studio';

/** A starter deck entry: the persona a song belongs to, plus the song itself. */
export interface StarterPreset {
  persona: PersonaId;
  project: SongProject;
}

const STEPS_PER_BAR = 16;

interface Hit {
  step: number;
  velocity?: number;
  degree?: number;
  glide?: boolean;
  accent?: boolean;
}

/**
 * Expand sparse musical hits into a dense 16-step lane. Steps that are not
 * listed become inactive slots, which keeps every lane exactly 16 long — the
 * invariant the sequencer and the agent bridge both rely on.
 */
function lane(hits: Hit[]): StepEvent[] {
  const byStep = new Map(hits.map((hit) => [hit.step, hit]));

  return Array.from({ length: STEPS_PER_BAR }, (_, step) => {
    const hit = byStep.get(step);
    if (!hit) return { step, active: false, velocity: 0 };

    const event: StepEvent = { step, active: true, velocity: hit.velocity ?? 0.8 };
    if (hit.degree !== undefined) event.degree = hit.degree;
    if (hit.glide) event.glide = true;
    if (hit.accent) event.accent = true;
    return event;
  });
}

/**
 * Three complete, playable 16-step starter tracks, each arranged across
 * Intro → Main Drop → Break → Outro with its own filter/drive targets.
 *
 * Patterns are written as music, not filler: every melodic degree is
 * diatonic to the project scale, so the theory table can resolve all of them.
 */
export const STARTER_PRESETS: StarterPreset[] = [
  {
    persona: 'phonk',
    project: {
      title: 'MIDNIGHT PHONK',
      bpm: 134,
      scale: 'D_phrygian',
      swing: 0.52,
      sidechain: 0.62,
      drive: 0.72,
      filterHz: 11000,
      tracks: {
        // velocity: < 0.5 ghost hat · 0.5–0.75 clap · > 0.75 kick
        drums: lane([
          { step: 0, velocity: 1, accent: true },
          { step: 2, velocity: 0.34 },
          { step: 3, velocity: 0.84 },
          { step: 4, velocity: 0.62 },
          { step: 6, velocity: 0.9 },
          { step: 7, velocity: 0.46, accent: true },
          { step: 8, velocity: 0.96, accent: true },
          { step: 10, velocity: 0.38 },
          { step: 11, velocity: 0.8 },
          { step: 12, velocity: 0.68, accent: true },
          { step: 13, velocity: 0.5 },
          { step: 14, velocity: 0.86 },
          { step: 15, velocity: 0.36 },
        ]),
        // Degrees are D Phrygian: 0 = D2, -1 = C2, 2 = F2, 3 = G2.
        bass808: lane([
          { step: 0, degree: 0, velocity: 0.95, accent: true },
          { step: 1, degree: -1, velocity: 0.58, glide: true },
          { step: 3, degree: 0, velocity: 0.78 },
          { step: 6, degree: 3, velocity: 0.82 },
          { step: 8, degree: 0, velocity: 0.94, accent: true },
          { step: 9, degree: -1, velocity: 0.54, glide: true },
          { step: 11, degree: 2, velocity: 0.7 },
          { step: 14, degree: 3, velocity: 0.76 },
        ]),
        // Metallic cowbell hook: D3 · G3 · Eb3 · Bb3 · C3.
        hook: lane([
          { step: 2, degree: 7, velocity: 0.72 },
          { step: 5, degree: 10, velocity: 0.62 },
          { step: 7, degree: 8, velocity: 0.58 },
          { step: 10, degree: 12, velocity: 0.7 },
          { step: 13, degree: 10, velocity: 0.6 },
          { step: 15, degree: 6, velocity: 0.5 },
        ]),
        // Pad roots: D, then F and G colours.
        pad: lane([
          { step: 0, degree: 0, velocity: 0.78 },
          { step: 6, degree: 2, velocity: 0.52 },
          { step: 8, degree: 3, velocity: 0.7 },
          { step: 14, degree: 0, velocity: 0.48 },
        ]),
      },
      sections: [
        {
          id: 'intro',
          name: 'INTRO',
          bars: 4,
          activeTracks: ['pad'],
          filterTargetHz: 900,
          driveTarget: 0.35,
        },
        {
          id: 'drop',
          name: 'MAIN DROP',
          bars: 8,
          activeTracks: ['drums', 'bass808', 'hook', 'pad'],
          filterTargetHz: 8500,
          driveTarget: 0.72,
        },
        {
          id: 'break',
          name: 'BREAK',
          bars: 4,
          activeTracks: ['hook', 'pad'],
          filterTargetHz: 3200,
          driveTarget: 0.45,
        },
        {
          id: 'outro',
          name: 'OUTRO',
          bars: 4,
          activeTracks: ['drums', 'pad'],
          filterTargetHz: 1800,
          driveTarget: 0.5,
        },
      ],
    },
  },
  {
    persona: 'lofi',
    project: {
      title: 'DUSTY TAPE LOOP',
      bpm: 86,
      scale: 'F_minor',
      swing: 0.62,
      sidechain: 0.35,
      drive: 0.28,
      filterHz: 4200,
      tracks: {
        // Boom-bap backbeat, brushed ghost hats, no four-on-the-floor.
        drums: lane([
          { step: 0, velocity: 0.94, accent: true },
          { step: 3, velocity: 0.28 },
          { step: 4, velocity: 0.6 },
          { step: 7, velocity: 0.84 },
          { step: 8, velocity: 0.3 },
          { step: 10, velocity: 0.8 },
          { step: 11, velocity: 0.26 },
          { step: 12, velocity: 0.66, accent: true },
          { step: 14, velocity: 0.32 },
          { step: 15, velocity: 0.24 },
        ]),
        // F minor: 0 = F2, -1 = Eb2, 2 = Ab2.
        bass808: lane([
          { step: 0, degree: 0, velocity: 0.86, accent: true },
          { step: 3, degree: 0, velocity: 0.58 },
          { step: 6, degree: -1, velocity: 0.62 },
          { step: 8, degree: 2, velocity: 0.7 },
          { step: 12, degree: 0, velocity: 0.84, accent: true },
          { step: 14, degree: 0, velocity: 0.52 },
        ]),
        // FM bell: F3 · Ab3 · C4 · Bb3.
        hook: lane([
          { step: 2, degree: 7, velocity: 0.6 },
          { step: 4, degree: 9, velocity: 0.48 },
          { step: 6, degree: 11, velocity: 0.56 },
          { step: 9, degree: 10, velocity: 0.46 },
          { step: 12, degree: 7, velocity: 0.58 },
          { step: 14, degree: 9, velocity: 0.42 },
        ]),
        pad: lane([
          { step: 0, degree: 0, velocity: 0.7 },
          { step: 8, degree: 3, velocity: 0.58 },
        ]),
      },
      sections: [
        {
          id: 'intro',
          name: 'INTRO',
          bars: 4,
          activeTracks: ['pad'],
          filterTargetHz: 1200,
          driveTarget: 0.2,
        },
        {
          id: 'drop',
          name: 'MAIN DROP',
          bars: 8,
          activeTracks: ['drums', 'bass808', 'hook', 'pad'],
          filterTargetHz: 4200,
          driveTarget: 0.3,
        },
        {
          id: 'break',
          name: 'BREAK',
          bars: 4,
          activeTracks: ['hook', 'pad'],
          filterTargetHz: 2600,
          driveTarget: 0.25,
        },
        {
          id: 'outro',
          name: 'OUTRO',
          bars: 4,
          activeTracks: ['drums', 'pad'],
          filterTargetHz: 1600,
          driveTarget: 0.22,
        },
      ],
    },
  },
  {
    persona: 'synthwave',
    project: {
      title: 'NEON HIGHWAY',
      bpm: 120,
      scale: 'A_dorian',
      swing: 0.5,
      sidechain: 0.5,
      drive: 0.45,
      filterHz: 14000,
      tracks: {
        // Four-on-the-floor with off-beat open hats.
        drums: lane([
          { step: 0, velocity: 1, accent: true },
          { step: 2, velocity: 0.44 },
          { step: 4, velocity: 0.7 },
          { step: 6, velocity: 0.48 },
          { step: 8, velocity: 0.95, accent: true },
          { step: 10, velocity: 0.46 },
          { step: 12, velocity: 0.72, accent: true },
          { step: 14, velocity: 0.52, accent: true },
          { step: 15, velocity: 0.3 },
        ]),
        // A Dorian octave pulse: 0 = A2, 2 = C3, 3 = D3, 4 = E3.
        bass808: lane([
          { step: 0, degree: 0, velocity: 0.9, accent: true },
          { step: 2, degree: 0, velocity: 0.58 },
          { step: 4, degree: 4, velocity: 0.7 },
          { step: 6, degree: 0, velocity: 0.58 },
          { step: 8, degree: 0, velocity: 0.88 },
          { step: 10, degree: 4, velocity: 0.64 },
          { step: 12, degree: 2, velocity: 0.7 },
          { step: 14, degree: 4, velocity: 0.6 },
          { step: 15, degree: 0, velocity: 0.5, glide: true },
        ]),
        // Saw lead arpeggio: A3 · C4 · E4 · F#4 · A4.
        hook: lane([
          { step: 0, degree: 7, velocity: 0.7, accent: true },
          { step: 2, degree: 9, velocity: 0.6 },
          { step: 3, degree: 11, velocity: 0.54 },
          { step: 4, degree: 12, velocity: 0.66 },
          { step: 6, degree: 11, velocity: 0.56 },
          { step: 8, degree: 9, velocity: 0.6 },
          { step: 10, degree: 7, velocity: 0.62 },
          { step: 12, degree: 14, velocity: 0.68 },
          { step: 14, degree: 12, velocity: 0.58 },
          { step: 15, degree: 11, velocity: 0.48 },
        ]),
        pad: lane([
          { step: 0, degree: 0, velocity: 0.74 },
          { step: 8, degree: 3, velocity: 0.64 },
          { step: 14, degree: 4, velocity: 0.5 },
        ]),
      },
      sections: [
        {
          id: 'intro',
          name: 'INTRO',
          bars: 4,
          activeTracks: ['pad', 'hook'],
          filterTargetHz: 1600,
          driveTarget: 0.4,
        },
        {
          id: 'drop',
          name: 'MAIN DROP',
          bars: 8,
          activeTracks: ['drums', 'bass808', 'hook', 'pad'],
          filterTargetHz: 12000,
          driveTarget: 0.5,
        },
        {
          id: 'break',
          name: 'BREAK',
          bars: 4,
          activeTracks: ['pad'],
          filterTargetHz: 5200,
          driveTarget: 0.45,
        },
        {
          id: 'outro',
          name: 'OUTRO',
          bars: 4,
          activeTracks: ['pad', 'hook'],
          filterTargetHz: 3000,
          driveTarget: 0.42,
        },
      ],
    },
  },
  {
    // Hard Trap shares the Redline Carbon skin: the genre differs musically,
    // not cosmetically, so it is a deck rather than a fourth persona.
    persona: 'phonk',
    project: {
      title: 'HARD TRAP',
      bpm: 140,
      scale: 'C_minor_pentatonic',
      swing: 0.5,
      sidechain: 0.74,
      drive: 0.86,
      filterHz: 9000,
      tracks: {
        // Sparse, violent trap drums: kick on 1 and the "and" of 3.
        drums: lane([
          { step: 0, velocity: 1, accent: true },
          { step: 3, velocity: 0.3 },
          { step: 6, velocity: 0.62 },
          { step: 8, velocity: 0.96, accent: true },
          { step: 10, velocity: 0.66 },
          { step: 11, velocity: 0.3 },
          { step: 14, velocity: 0.58 },
          { step: 15, velocity: 0.34 },
        ]),
        // C minor pentatonic sub with long slides.
        bass808: lane([
          { step: 0, degree: 0, velocity: 0.98, accent: true },
          { step: 3, degree: 0, velocity: 0.7, glide: true },
          { step: 6, degree: -1, velocity: 0.8, glide: true },
          { step: 8, degree: 0, velocity: 0.92 },
          { step: 11, degree: 3, velocity: 0.72, glide: true },
          { step: 14, degree: 2, velocity: 0.66 },
          { step: 15, degree: 0, velocity: 0.6, glide: true },
        ]),
        hook: lane([
          { step: 2, degree: 7, velocity: 0.62 },
          { step: 5, degree: 10, velocity: 0.56 },
          { step: 9, degree: 12, velocity: 0.6, accent: true },
          { step: 12, degree: 10, velocity: 0.52 },
          { step: 15, degree: 7, velocity: 0.48 },
        ]),
        pad: lane([
          { step: 0, degree: 0, velocity: 0.58 },
          { step: 8, degree: 4, velocity: 0.5 },
        ]),
      },
      sections: [
        {
          id: 'intro',
          name: 'INTRO',
          bars: 4,
          activeTracks: ['bass808', 'pad'],
          filterTargetHz: 1200,
          driveTarget: 0.6,
        },
        {
          id: 'drop',
          name: 'MAIN DROP',
          bars: 8,
          activeTracks: ['drums', 'bass808', 'hook', 'pad'],
          filterTargetHz: 10000,
          driveTarget: 0.88,
        },
        {
          id: 'break',
          name: 'BREAK',
          bars: 4,
          activeTracks: ['pad'],
          filterTargetHz: 2400,
          driveTarget: 0.55,
        },
        {
          id: 'outro',
          name: 'OUTRO',
          bars: 4,
          activeTracks: ['bass808', 'pad'],
          filterTargetHz: 1800,
          driveTarget: 0.5,
        },
      ],
    },
  },
];

/** Look a starter track up by persona (the preset loader uses this in v0.3). */
export function getPreset(persona: PersonaId): SongProject | undefined {
  return STARTER_PRESETS.find((entry) => entry.persona === persona)?.project;
}
