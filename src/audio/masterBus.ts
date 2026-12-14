/**
 * PulseDeck v3.10 — master bus conditioning (phase 1 of the tracker plan).
 *
 * Inserted in both signal paths, right before `masterDrive → tapeShaper`:
 *
 *   [lanes + channels + FX returns]
 *     → sub-sonic / DC high-pass (25 Hz, Q 0.707)
 *     → bass-mono split (low < 120 Hz summed to one channel, high stays stereo)
 *     → masterDrive → tapeShaper → DJ filter → glue compressor → limiter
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

/**
 * Build the DC high-pass and the bass-mono crossover. `input` takes every music
 * bus and `output` feeds the master drive.
 */
export function buildMasterConditioning(ctx: BaseAudioContext): MasterConditioning {
  const maxHz = Math.max(100, ctx.sampleRate * 0.49);

  const input = ctx.createGain();
  const output = ctx.createGain();

  const dcHPF = ctx.createBiquadFilter();
  dcHPF.type = 'highpass';
  dcHPF.frequency.value = Math.min(MASTER_DC_HPF_HZ, maxHz);
  dcHPF.Q.value = 0.707;

  const bassLowpass = ctx.createBiquadFilter();
  bassLowpass.type = 'lowpass';
  bassLowpass.frequency.value = Math.min(BASS_MONO_HZ, maxHz);
  bassLowpass.Q.value = 0.707;

  const bassHighpass = ctx.createBiquadFilter();
  bassHighpass.type = 'highpass';
  bassHighpass.frequency.value = Math.min(BASS_MONO_HZ, maxHz);
  bassHighpass.Q.value = 0.707;

  // Mono summer for the low branch: one channel, summed from both sides by the
  // `speakers` downmix rule, then spread back to both outputs. The high branch
  // is untouched, so the stereo image above the crossover is preserved.
  const bassMono = ctx.createGain();
  bassMono.channelCount = 1;
  bassMono.channelCountMode = 'explicit';
  bassMono.channelInterpretation = 'speakers';

  input.connect(dcHPF);
  dcHPF.connect(bassLowpass).connect(bassMono).connect(output);
  dcHPF.connect(bassHighpass).connect(output);

  return { input, output };
}
