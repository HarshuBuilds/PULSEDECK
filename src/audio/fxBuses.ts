/**
 * PulseDeck v3.10 — shared FX bus builders (phase 1 of the tracker-quality plan).
 *
 * One builder for the tempo-synced stereo ping-pong delay, plus the pure timing
 * helpers used by the sidechain duck. The live `AudioEngine` and the offline
 * `renderSongExport` both call these, so a bounce and playback agree.
 *
 *   input → HPF 240 → LPF 4.8k → delayL → panL (−0.75) → wet → destination
 *                                    ↕ feedback LPF 3.6k · cross gain 0.34
 *                                 delayR → panR (+0.75) → wet → destination
 */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Which musical note value the delay tap follows. */
export type DelaySubdivision = 'eighth' | 'triplet8' | 'dotted8' | 'quarter';

const SUBDIVISION_BEATS: Record<DelaySubdivision, number> = {
  eighth: 0.5,
  triplet8: 1 / 3,
  dotted8: 0.75,
  quarter: 1,
};

/** One beat in seconds, clamped to the deck's legal tempo range. */
export function beatSec(bpm: number): number {
  return 60 / clamp(bpm, 60, 200);
}

/** Delay tap time in seconds for a tempo and note value. */
export function delayTapSec(bpm: number, subdivision: DelaySubdivision = 'dotted8'): number {
  const beats = SUBDIVISION_BEATS[subdivision] ?? SUBDIVISION_BEATS.dotted8;
  return clamp(beatSec(bpm) * beats, 0.05, 0.9);
}

/**
 * Sidechain recovery length, synced to one 8th note and clamped so the pump
 * breathes at 75 BPM and never smears two kicks together at 180 BPM.
 */
export function computeSidechainReleaseSec(bpm: number): number {
  return clamp(beatSec(bpm) * 0.5, 0.11, 0.28);
}

/** Input conditioning for the delay line: no sub rumble, no harsh repeats. */
export const DELAY_INPUT_HPF_HZ = 240;
export const DELAY_INPUT_LPF_HZ = 4800;
export const DELAY_FEEDBACK_LPF_HZ = 3600;
/** Feedback gain on each cross path (plan phase 1.2 gives 0.34 per path). */
export const DELAY_FEEDBACK_GAIN = 0.34;
export const DELAY_WET_GAIN = 0.5;
export const DELAY_PAN = 0.75;

export interface PingPongDelayBus {
  input: GainNode;
  delayL: DelayNode;
  delayR: DelayNode;
  /** Cross-path gains; each carries the plan's 0.34 feedback. */
  feedbackLtoR: GainNode;
  feedbackRtoL: GainNode;
  subdivision: DelaySubdivision;
  bpm: number;
  /** Re-sync the tap times to a new tempo, ramped so it never clicks. */
  setBpm(bpm: number, time?: number): void;
  setSubdivision(subdivision: DelaySubdivision, time?: number): void;
  dispose(): void;
}

/**
 * Build the shared stereo ping-pong delay in any context. The return feeds
 * `destination`, which is the master drive input in both paths.
 */
export function buildPingPongDelayBus(
  ctx: BaseAudioContext,
  destination: AudioNode,
  bpm = 120,
  subdivision: DelaySubdivision = 'dotted8',
): PingPongDelayBus {
  const maxHz = Math.max(100, ctx.sampleRate * 0.49);

  const input = ctx.createGain();
  input.gain.value = 1;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = Math.min(DELAY_INPUT_HPF_HZ, maxHz);
  highpass.Q.value = 0.7;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = Math.min(DELAY_INPUT_LPF_HZ, maxHz);
  lowpass.Q.value = 0.6;

  const delayL = ctx.createDelay(1);
  const delayR = ctx.createDelay(1);

  const panL = ctx.createStereoPanner();
  panL.pan.value = -DELAY_PAN;
  const panR = ctx.createStereoPanner();
  panR.pan.value = DELAY_PAN;

  const wet = ctx.createGain();
  wet.gain.value = DELAY_WET_GAIN;

  // Plan phase 1.2: `delayL -> feedbackLPF -> fbGain (0.34) -> delayR` and the
  // mirror path, so each cross path carries 0.34.
  const feedbackLtoR = ctx.createGain();
  feedbackLtoR.gain.value = DELAY_FEEDBACK_GAIN;
  const feedbackRtoL = ctx.createGain();
  feedbackRtoL.gain.value = DELAY_FEEDBACK_GAIN;

  const dampLtoR = ctx.createBiquadFilter();
  dampLtoR.type = 'lowpass';
  dampLtoR.frequency.value = Math.min(DELAY_FEEDBACK_LPF_HZ, maxHz);
  dampLtoR.Q.value = 0.6;
  const dampRtoL = ctx.createBiquadFilter();
  dampRtoL.type = 'lowpass';
  dampRtoL.frequency.value = Math.min(DELAY_FEEDBACK_LPF_HZ, maxHz);
  dampRtoL.Q.value = 0.6;

  input.connect(highpass).connect(lowpass).connect(delayL);

  delayL.connect(panL).connect(wet);
  delayR.connect(panR).connect(wet);
  wet.connect(destination);

  delayL.connect(dampLtoR).connect(feedbackLtoR).connect(delayR);
  delayR.connect(dampRtoL).connect(feedbackRtoL).connect(delayL);

  const bus: PingPongDelayBus = {
    input,
    delayL,
    delayR,
    feedbackLtoR,
    feedbackRtoL,
    subdivision,
    bpm,
    setBpm(nextBpm: number, time = ctx.currentTime): void {
      bus.bpm = clamp(nextBpm, 60, 200);
      const tap = delayTapSec(bus.bpm, bus.subdivision);
      delayL.delayTime.setTargetAtTime(tap, time, 0.05);
      delayR.delayTime.setTargetAtTime(tap, time, 0.05);
    },
    setSubdivision(next: DelaySubdivision, time = ctx.currentTime): void {
      bus.subdivision = normalizeSubdivision(next);
      const tap = delayTapSec(bus.bpm, bus.subdivision);
      delayL.delayTime.setTargetAtTime(tap, time, 0.05);
      delayR.delayTime.setTargetAtTime(tap, time, 0.05);
    },
    dispose(): void {
      for (const node of [
        input,
        highpass,
        lowpass,
        delayL,
        delayR,
        panL,
        panR,
        wet,
        dampLtoR,
        feedbackLtoR,
        dampRtoL,
        feedbackRtoL,
      ]) {
        try {
          node.disconnect();
        } catch {
          // Already disconnected.
        }
      }
    },
  };

  const initialTap = delayTapSec(bus.bpm, bus.subdivision);
  delayL.delayTime.value = initialTap;
  delayR.delayTime.value = initialTap;
  return bus;
}

/** Fall back to the default tap for an unknown subdivision string. */
function normalizeSubdivision(value: DelaySubdivision): DelaySubdivision {
  return value in SUBDIVISION_BEATS ? value : 'dotted8';
}
