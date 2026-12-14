/**
 * PulseDeck v3.10 — master bus conditioning (phase 1 of the tracker plan).
 *
 * Inserted in both signal paths, right before `masterDrive → tapeShaper`:
 *
 *   [lanes + channels + FX returns]
 *     → sub-sonic / DC high-pass (25 Hz, Q 0.707)
 *     → bass-mono split (low < 120 Hz summed to one channel, high stays stereo)
 *     → soft knee → masterDrive → tapeShaper → DJ filter → glue compressor → limiter
 *
 * The two builders are shared by `AudioEngine` and `renderSongExport`, so the
 * bounce keeps the same low-end coherence as playback.
 */

/** Inaudible rumble guard: keeps headroom and stops compressor pumping. */
export const MASTER_DC_HPF_HZ = 25;
/** Everything under this is summed to mono so the sub is phase coherent. */
export const BASS_MONO_HZ = 120;

/** Gentle master glue, tuned so kick and snare transients still punch through. */
export interface GlueCompressorSettings {
  thresholdDb: number;
  ratio: number;
  attackSec: number;
  releaseSec: number;
  kneeDb: number;
}

export const MASTER_GLUE: GlueCompressorSettings = {
  thresholdDb: -14,
  ratio: 3.5,
  attackSec: 0.012,
  releaseSec: 0.14,
  kneeDb: 12,
};

/** Write the glue defaults onto a native compressor node. */
export function applyMasterGlue(
  compressor: DynamicsCompressorNode,
  settings: GlueCompressorSettings = MASTER_GLUE,
): void {
  compressor.threshold.value = settings.thresholdDb;
  compressor.ratio.value = settings.ratio;
  compressor.attack.value = settings.attackSec;
  compressor.release.value = settings.releaseSec;
  compressor.knee.value = settings.kneeDb;
}

export interface MasterConditioning {
  input: GainNode;
  output: GainNode;
}

// Explicit Butterworth coefficients: the headless renderer clamps negative
// biquad Q in dB, which would otherwise add 6 dB at the crossover.
function butterworth(ctx: BaseAudioContext, type: 'lowpass' | 'highpass', hz: number): IIRFilterNode {
  const k = Math.tan(Math.PI * hz / ctx.sampleRate);
  const k2 = k * k;
  const damping = Math.SQRT2 * k;
  return ctx.createIIRFilter(
    type === 'lowpass' ? [k2, 2 * k2, k2] : [1, -2, 1],
    [1 + damping + k2, 2 * (k2 - 1), 1 - damping + k2],
  );
}

// Half-level input gives the curve 6 dB of overload range. Unity slope up to
// -6 dBFS, then gently round peaks toward 0.96 without downsampling overshoot.
const warmthCurve = Float32Array.from({ length: 4097 }, (_, index) => {
  const x = index / 1024 - 2;
  const excess = Math.abs(x) - 0.5;
  return excess <= 0 ? x : Math.sign(x) * (0.5 + 0.46 * Math.tanh(excess / 0.46));
});

/**
 * Build the DC high-pass and the bass-mono crossover. `input` takes every music
 * bus and `output` feeds the master drive.
 */
export function buildMasterConditioning(ctx: BaseAudioContext): MasterConditioning {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const dcHPF = butterworth(ctx, 'highpass', MASTER_DC_HPF_HZ);

  // Mono summer for the low branch: one channel, summed from both sides by the
  // `speakers` downmix rule, then spread back to both outputs. The high branch
  // is untouched, so the stereo image above the crossover is preserved.
  const bassMono = ctx.createGain();
  bassMono.channelCount = 1;
  bassMono.channelCountMode = 'explicit';
  bassMono.channelInterpretation = 'speakers';

  const sum = ctx.createGain();
  sum.gain.value = 0.5;
  const warmth = ctx.createWaveShaper();
  warmth.curve = warmthCurve;

  input.connect(dcHPF);
  // Fourth-order Linkwitz-Riley: both branches are -6 dB and in phase at 120 Hz.
  dcHPF.connect(bassMono)
    .connect(butterworth(ctx, 'lowpass', BASS_MONO_HZ))
    .connect(butterworth(ctx, 'lowpass', BASS_MONO_HZ))
    .connect(sum);
  dcHPF.connect(butterworth(ctx, 'highpass', BASS_MONO_HZ))
    .connect(butterworth(ctx, 'highpass', BASS_MONO_HZ))
    .connect(sum);
  sum.connect(warmth).connect(output);

  return { input, output };
}
