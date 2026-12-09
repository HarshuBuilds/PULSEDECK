/**
 * PulseDeck v3.3 — section-driven stage director.
 *
 * One pure function decides what the stage does: which camera shot, how warm
 * the key light is, how fast the strobe runs and how hard the VRM dancer moves.
 * The two renderers (2D canvas and 3D club) and the tests read the same answer,
 * so the picture cannot drift from the arrangement.
 */

/** The four shots the roadmap asks for. */
export type StageShot = 'hero' | 'booth' | 'crowdOrbit' | 'dropWide';

/** Transition cue of the block that is playing now. */
export type StageCue = 'none' | 'impact' | 'riser' | 'drop';

export interface StageSectionLike {
  /** Authored block energy, 0–1. Older documents do not carry it. */
  energy?: number;
  filterTargetHz: number;
  driveTarget: number;
  activeTrackIds: readonly string[];
}

export interface StageDirectorInput {
  /** Block energy, 0–1. */
  energy: number;
  cue: StageCue;
  playing: boolean;
}

export interface StageDirection {
  shot: StageShot;
  /** The cue the decision used. */
  cue: StageCue;
  /** Short badge text, e.g. `CROWD ORBIT`. */
  shotLabel: string;
  /** Colour temperature of the key light, in kelvin. */
  temperatureK: number;
  /** Strobe rate in Hz. 0 means the strobe is off. */
  strobeHz: number;
  /** 1 = idle sway, 2 = bounce, 3 = full dance. */
  danceIntensity: 1 | 2 | 3;
  /** Extra bloom, 0–1. */
  bloom: number;
  /** The energy the decision used, echoed for the renderers. */
  energy: number;
}

const SHOT_LABELS: Record<StageShot, string> = {
  hero: 'HERO',
  booth: 'BOOTH CLOSE',
  crowdOrbit: 'CROWD ORBIT',
  dropWide: 'DROP WIDE',
};

/** Clamp a number into `[0, 1]`. */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Round to two decimals, so a direction compares cleanly in a test. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Energy of one arrangement block.
 *
 * An authored `energy` wins. When the document has none, energy is derived from
 * what the block actually does: how open its filter is, how much drive it asks
 * for and how many channels it casts. That keeps older songs and hand-edited
 * arrangements working without inventing a default 0.5 for every block.
 */
export function sectionEnergy(section: StageSectionLike): number {
  if (typeof section.energy === 'number' && Number.isFinite(section.energy)) {
    return round2(clamp01(section.energy));
  }
  const hz = Math.max(60, Math.min(18_000, Number(section.filterTargetHz) || 12_000));
  const openness = Math.log(hz / 60) / Math.log(18_000 / 60);
  const drive = clamp01(Number(section.driveTarget) || 0);
  const cast = Math.min(1, section.activeTrackIds.length / 6);
  return round2(clamp01(openness * 0.5 + drive * 0.2 + cast * 0.3));
}

/** Read the transition cue out of a section name. */
export function cueForSectionName(name: string): StageCue {
  const upper = (name || '').toUpperCase();
  if (/(DROP|PEAK|CHORUS|FINALE|SHOUT)/.test(upper)) return 'drop';
  if (/(BUILD|RISER|CLIMB|LIFT|TENSION)/.test(upper)) return 'riser';
  if (/(INTRO|OPEN|FIRST|IMPACT|HOOK)/.test(upper)) return 'impact';
  return 'none';
}

/**
 * Decide the shot, light and dance for the block that is playing.
 *
 * Cues outrank energy: a drop cuts to the wide shot with a fast strobe even in
 * a short song, and a build orbits the crowd before the drop arrives.
 */
export function stageDirector(input: StageDirectorInput): StageDirection {
  const energy = round2(clamp01(input.energy));
  if (!input.playing) {
    return {
      shot: 'hero',
      cue: input.cue,
      shotLabel: SHOT_LABELS.hero,
      temperatureK: 3000,
      strobeHz: 0,
      danceIntensity: 1,
      bloom: 0.3,
      energy,
    };
  }

  const shot: StageShot =
    input.cue === 'drop'
      ? 'dropWide'
      : input.cue === 'impact'
        ? 'booth'
        : input.cue === 'riser'
          ? 'crowdOrbit'
          : energy >= 0.78
            ? 'dropWide'
            : energy >= 0.58
              ? 'crowdOrbit'
              : energy >= 0.33
                ? 'booth'
                : 'hero';

  const temperatureK =
    input.cue === 'impact'
      ? 3300
      : Math.round((2900 + energy * 4600) / 50) * 50;

  const strobeHz =
    input.cue === 'drop'
      ? round2(6 + energy * 6)
      : input.cue === 'riser'
        ? energy >= 0.5
          ? round2(2 + energy * 3)
          : 0
        : energy >= 0.85
          ? 8
          : energy >= 0.65
            ? 4
            : 0;

  const danceIntensity: 1 | 2 | 3 =
    input.cue === 'drop' || energy >= 0.7 ? 3 : input.cue === 'impact' || energy >= 0.4 ? 2 : 1;

  return {
    shot,
    cue: input.cue,
    shotLabel: SHOT_LABELS[shot],
    temperatureK,
    strobeHz,
    danceIntensity,
    bloom: round2(clamp01(0.25 + energy * 0.55)),
    energy,
  };
}

/**
 * How a shot is framed, in fractions of the frame.
 *
 * The 3D stage turns these numbers into a camera move; the 2D canvas turns
 * them into a canvas transform, so both renderers show the same shot.
 */
export interface ShotFraming {
  /** Uniform zoom about the centre. 1 shows the whole frame. */
  scale: number;
  /** Sideways sweep as a fraction of the width, scaled by the orbit sine. */
  driftX: number;
  /** Steady vertical offset as a fraction of the height. */
  driftY: number;
  /** Sideways sweeps per second. 0 holds still. */
  orbit: number;
}

const FRAMING: Record<StageShot, ShotFraming> = {
  // Idle: the whole frame, no movement.
  hero: { scale: 1, driftX: 0, driftY: 0, orbit: 0 },
  // Booth close: push in on the centre.
  booth: { scale: 1.32, driftX: 0, driftY: 0.03, orbit: 0 },
  // Crowd orbit: a slow sweep from side to side.
  crowdOrbit: { scale: 1.16, driftX: 0.07, driftY: 0, orbit: 0.11 },
  // Drop wide: nearly the whole frame, tilted up a little.
  dropWide: { scale: 1.04, driftX: 0, driftY: -0.02, orbit: 0 },
};

/** Framing of one shot. */
export function shotFraming(shot: StageShot): ShotFraming {
  return FRAMING[shot] ?? FRAMING.hero;
}

/** One frame of the director's light, ready for a renderer to apply. */
export interface DirectorPaint {
  /** Zoom about the centre, 1 or more. */
  scale: number;
  /** Sideways offset as a fraction of the width. */
  driftX: number;
  /** Vertical offset as a fraction of the height. */
  driftY: number;
  /** Bloom strength, 0–1. */
  bloom: number;
  /** Strobe flash for this instant, 0–1. Always 0 when motion is reduced. */
  flash: number;
}

/**
 * Resolve a direction into one frame of paint.
 *
 * Reduced motion keeps the framing and the bloom but never flashes.
 */
export function directorPaint(
  direction: StageDirection,
  seconds: number,
  motion: 'full' | 'reduced' = 'full',
): DirectorPaint {
  const framing = shotFraming(direction.shot);
  const sweep =
    motion === 'reduced' || framing.orbit <= 0
      ? 0
      : Math.sin(Math.max(0, seconds) * framing.orbit * Math.PI * 2);
  return {
    scale: framing.scale,
    driftX: framing.driftX * sweep,
    driftY: framing.driftY,
    bloom: Math.max(0, Math.min(1, direction.bloom)),
    flash: motion === 'reduced' ? 0 : strobeLevel(seconds, direction.strobeHz),
  };
}

/**
 * Strobe level at a given time: 1 on the "on" half of the flash, 0 on the off
 * half. `hz` of 0 returns 0, so a stopped stage never flashes.
 */
export function strobeLevel(seconds: number, hz: number): number {
  if (!Number.isFinite(hz) || hz <= 0) return 0;
  const phase = (Math.max(0, seconds) * hz) % 1;
  return phase < 0.5 ? 1 : 0;
}

/**
 * Black-body colour for a kelvin temperature, channels normalised to 0–1.
 * Used to tint the three.js stage lights; the approximation is the usual
 * Tanner Helland fit, which is close enough for a stage light.
 */
export function kelvinToRgb(kelvin: number): { r: number; g: number; b: number } {
  const t = Math.max(1000, Math.min(12_000, Number(kelvin) || 3000)) / 100;
  let red: number;
  let green: number;
  let blue: number;

  if (t <= 66) {
    red = 255;
    green = 99.4708025861 * Math.log(t) - 161.1195681661;
    blue = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    red = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    green = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    blue = 255;
  }

  const channel = (value: number): number => Math.max(0, Math.min(255, value)) / 255;
  return {
    r: Math.round(channel(red) * 1000) / 1000,
    g: Math.round(channel(green) * 1000) / 1000,
    b: Math.round(channel(blue) * 1000) / 1000,
  };
}
