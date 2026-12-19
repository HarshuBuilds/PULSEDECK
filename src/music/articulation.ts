/**
 * PulseDeck v3.18 — shared articulation mapping.
 *
 * One table drives the live procedural voices (`HybridVoiceManager.ts`) and
 * the MIDI exporter (`midiExporter.ts`), so a ghost, legato or tenuto note has
 * the same duration and level in playback, WAV and MIDI.
 */

export interface ArticulationShape {
  /** Duration multiplier; legato overlaps slightly, staccato/ghost shorten. */
  durationScale: number;
  /** Velocity multiplier (accent lifts, ghost softens, tenuto stays full). */
  velocityScale: number;
  /** Portamento into this note when no explicit glide is set. */
  glide: boolean;
}

const NEUTRAL: ArticulationShape = { durationScale: 1, velocityScale: 1, glide: false };

/** Resolve one articulation token into its duration/velocity/glide shape. */
export function articulationShape(articulation: string | undefined | null): ArticulationShape {
  switch (articulation) {
    case 'accent':
      return { durationScale: 1, velocityScale: 1.15, glide: false };
    case 'staccato':
      return { durationScale: 0.45, velocityScale: 1, glide: false };
    case 'ghost':
      return { durationScale: 0.5, velocityScale: 0.85, glide: false };
    case 'legato':
      return { durationScale: 1.05, velocityScale: 1, glide: true };
    case 'tenuto':
      return { durationScale: 1, velocityScale: 1.02, glide: false };
    default:
      return NEUTRAL;
  }
}

/** Clamp helper shared by the expression consumers. */
export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}
