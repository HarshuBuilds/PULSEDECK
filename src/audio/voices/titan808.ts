/**
 * TITAN 808 — the sub-bass voice.
 *
 * Layer order matches the PLAN: a 15 ms 1.4 kHz attack click, then a
 * triangle/sine body with an exponential pitch drop, all pushed through an
 * asymmetric tanh WaveShaperNode (the drive macro) and an 850 Hz low-pass so
 * the sub stays aggressive without turning to mud.
 *
 * `glide` is real portamento: the oscillators start on the previous 808
 * frequency and exponentially slide to the new degree, no retriggered drop.
 *
 * Drive is click-free: the graph carries two shapers, only one audible. A
 * drive change writes the new curve onto the silent shaper and crossfades the
 * pair, so a curve is never swapped under a ringing tail.
 */

const CLICK_HZ = 1400;
const CLICK_SEC = 0.015;
const LOWPASS_HZ = 850;

/** Editable 808 body, exposed to the instrument editor (v1.1). */
export interface Titan808Params {
  /** Body attack in seconds — the edge of the sub before it settles. */
  attackSec: number;
  /** Body decay in seconds. */
  decaySec: number;
  /** Share of the body that is sine sub, 0–1. */
  subLevel: number;
  /** Body low-pass cutoff in Hz. */
  lowpassHz: number;
  /** Body low-pass resonance. */
  resonance: number;
  /** Portamento length in seconds when a note glides. */
  glideSec: number;
}

export const DEFAULT_TITAN_PARAMS: Titan808Params = {
  attackSec: 0.008,
  decaySec: 0.38,
  subLevel: 0.45,
  lowpassHz: LOWPASS_HZ,
  resonance: 0.9,
  glideSec: 0.09,
};
const MIN_HZ = 20;
/** Crossfade length between two drive curves. */
const DRIVE_FADE_SEC = 0.08;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const preGainFor = (drive: number): number => 0.32 + clamp01(drive) * 1.05;

export interface Titan808Trigger {
  time: number;
  /** Target frequency in Hz (always from `degreeToHz`). */
  frequency: number;
  velocity: number;
  /** Previous 808 frequency — present only when the step glides. */
  glideFromHz?: number;
  accent?: boolean;
  /** Gate length in 16th steps; extends the body decay for held notes. */
  gate?: number;
  /** v3.10 — pitch bend in semitones, −2 … 2. */
  bendSemitones?: number;
}

/** Per-hit drive curves are cached by quantised amount; no per-hit allocation. */
const driveCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

function cachedDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const key = Math.round(clamp01(amount) * 20) / 20;
  const cached = driveCurveCache.get(key);
  if (cached) return cached;
  const curve = createDriveCurve(key);
  driveCurveCache.set(key, curve);
  return curve;
}

/**
 * Asymmetric tanh transfer curve. The positive half is driven harder than the
 * negative one, which is what gives an 808 its gritty even-harmonic bite
 * instead of symmetric fuzz.
 */
export function createDriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const amount = 1 + clamp01(drive) * 9;
  const samples = 2048;
  const curve = new Float32Array(samples);
  const normPos = Math.tanh(amount);
  const normNeg = Math.tanh(amount * 0.72);

  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    const shaped =
      x >= 0
        ? Math.tanh(x * amount) / normPos
        : Math.tanh(x * amount * 0.72) / normNeg;
    curve[i] = shaped * 0.92;
  }

  return curve;
}

export class Titan808 {
  private readonly ctx: BaseAudioContext;
  private readonly preGain: GainNode;
  private readonly shapers: [WaveShaperNode, WaveShaperNode];
  private readonly shaperGains: [GainNode, GainNode];
  private readonly lowpass: BiquadFilterNode;
  private readonly output: GainNode;
  private params: Titan808Params = { ...DEFAULT_TITAN_PARAMS };

  /** Index of the shaper currently audible; the other one is silent. */
  private activeShaper = 0;
  /** Drive curve loaded on the audible shaper. */
  private activeDrive: number;
  /** Newest requested drive — may still be waiting for a fade to finish. */
  private targetDrive: number;
  /** Audio-clock time the in-flight crossfade ends. */
  private fadeEnd = 0;
  private swapTimer: number | null = null;
  /**
   * v3.10 — the newest sounding body. Mono voice stealing: a retrigger chokes
   * the previous note over 6 ms, so two sub notes never phase-cancel.
   */
  private activeBody: { gain: GainNode; oscillators: OscillatorNode[] } | null = null;

  /** Fade out and stop the previous 808 body, 6 ms down, oscillators off at +8 ms. */
  private stealActive(time: number): void {
    const active = this.activeBody;
    if (!active) return;
    try {
      active.gain.gain.cancelScheduledValues(time);
      active.gain.gain.setTargetAtTime(0.0001, time, 0.0015);
    } catch {
      // A backend without scheduled cancels still ends the note below.
    }
    for (const oscillator of active.oscillators) {
      try {
        oscillator.stop(time + 0.008);
      } catch {
        // Already stopped.
      }
    }
    this.activeBody = null;
  }

  /**
   * `oversample` is configurable because the offline exporter renders the whole
   * arrangement at once: 4x upsampling on every instance costs seconds of CPU
   * for no audible benefit once the master soft-clipper has run.
   */
  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    drive = 0.5,
    oversample: OverSampleType = '4x',
  ) {
    const amount = clamp01(drive);
    this.ctx = ctx;
    this.activeDrive = amount;
    this.targetDrive = amount;

    this.preGain = ctx.createGain();
    this.preGain.gain.value = preGainFor(amount);

    this.shapers = [ctx.createWaveShaper(), ctx.createWaveShaper()];
    this.shaperGains = [ctx.createGain(), ctx.createGain()];

    for (const [index, shaper] of this.shapers.entries()) {
      shaper.oversample = oversample;
      shaper.curve = createDriveCurve(amount);
      this.shaperGains[index].gain.value = index === 0 ? 1 : 0;
      this.preGain.connect(shaper).connect(this.shaperGains[index]);
    }

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = LOWPASS_HZ;
    this.lowpass.Q.value = 0.9;

    this.output = ctx.createGain();
    this.output.gain.value = 0.85;

    for (const gain of this.shaperGains) gain.connect(this.lowpass);
    this.lowpass.connect(this.output).connect(destination);
  }

  /**
   * v1.1 — real sound-design controls for the instrument editor. Every value
   * lands on the live graph immediately, so a knob move is audible on the next
   * 808 hit without retriggering anything.
   */
  setParams(patch: Partial<Titan808Params>, time = this.ctx.currentTime): void {
    this.params = {
      ...this.params,
      ...patch,
      attackSec: Math.min(0.05, Math.max(0.001, patch.attackSec ?? this.params.attackSec)),
      decaySec: Math.min(2.5, Math.max(0.08, patch.decaySec ?? this.params.decaySec)),
      subLevel: clamp01(patch.subLevel ?? this.params.subLevel),
      lowpassHz: Math.min(6000, Math.max(120, patch.lowpassHz ?? this.params.lowpassHz)),
      resonance: Math.min(20, Math.max(0.1, patch.resonance ?? this.params.resonance)),
      glideSec: Math.min(0.6, Math.max(0.01, patch.glideSec ?? this.params.glideSec)),
    };

    this.lowpass.frequency.setTargetAtTime(this.params.lowpassHz, time, 0.03);
    this.lowpass.Q.setTargetAtTime(this.params.resonance, time, 0.03);
  }

  getParams(): Titan808Params {
    return { ...this.params };
  }

  /**
   * Move the drive macro. The curve is written onto the silent shaper and the
   * two paths crossfade over 80 ms, so the transfer function never steps under
   * a live tail. Bursts of moves (slider drags) are coalesced: only one fade is
   * in flight at a time and the newest target is applied when it lands.
   */
  setDrive(drive: number, time = this.ctx.currentTime): void {
    const amount = clamp01(drive);
    this.preGain.gain.setTargetAtTime(preGainFor(amount), time, 0.04);

    if (Math.abs(amount - this.targetDrive) < 0.001) return;
    this.targetDrive = amount;
    this.queueCrossfade(time);
  }

  trigger(trigger: Titan808Trigger): void {
    const { time } = trigger;
    // A bend shifts the target pitch without retriggering the drop.
    const bend = 2 ** (Math.min(2, Math.max(-2, trigger.bendSemitones ?? 0)) / 12);
    const target = Math.max(MIN_HZ, trigger.frequency * bend);
    const velocity = clamp01(trigger.velocity);
    const level = velocity * (trigger.accent ? 1 : 0.88);
    const glideFrom = trigger.glideFromHz;

    // Monophonic voice stealing keeps the sub band clean on fast runs.
    this.stealActive(time);

    // 15 ms 1.4 kHz attack click.
    const click = this.ctx.createOscillator();
    click.type = 'square';
    click.frequency.setValueAtTime(CLICK_HZ, time);

    // v3.10 — harder hits click brighter and louder.
    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(
      Math.max(0.0002, level * 0.16 * (0.72 + velocity * 0.55)),
      time,
    );
    clickGain.gain.exponentialRampToValueAtTime(0.0001, time + CLICK_SEC);

    click.connect(clickGain).connect(this.preGain);
    click.start(time);
    click.stop(time + CLICK_SEC + 0.005);

    // Triangle + sine body. Both oscillators share the same pitch automation.
    const triangle = this.ctx.createOscillator();
    triangle.type = 'triangle';
    const sine = this.ctx.createOscillator();
    sine.type = 'sine';

    const bodyGain = this.ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, time);
    const gate = Math.min(8, Math.max(0.5, trigger.gate ?? 1));
    const decay = this.params.decaySec * (0.55 + gate * 0.45);
    bodyGain.gain.exponentialRampToValueAtTime(level, time + this.params.attackSec);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    const triangleGain = this.ctx.createGain();
    triangleGain.gain.value = 1 - this.params.subLevel;
    const sineGain = this.ctx.createGain();
    sineGain.gain.value = this.params.subLevel;

    triangle.connect(triangleGain).connect(bodyGain);
    sine.connect(sineGain).connect(bodyGain);

    // v3.10 — a touch of per-hit saturation pre-drive, scaled by velocity.
    const hitDrive = this.ctx.createWaveShaper();
    hitDrive.curve = cachedDriveCurve(0.18 + velocity * 0.5);
    bodyGain.connect(hitDrive).connect(this.preGain);

    const glide = glideFrom !== undefined && glideFrom > 0;
    const attackFrom = glide ? Math.max(MIN_HZ, glideFrom) : Math.min(420, target * 2.6);
    const dropSec = glide ? this.params.glideSec : 0.055;

    for (const osc of [triangle, sine]) {
      osc.frequency.setValueAtTime(attackFrom, time);
      osc.frequency.exponentialRampToValueAtTime(target, time + dropSec);
      osc.start(time);
      osc.stop(time + decay + 0.02);
    }

    this.activeBody = { gain: bodyGain, oscillators: [triangle, sine] };
  }

  private queueCrossfade(time: number): void {
    const start = Math.max(time, this.ctx.currentTime);
    if (start >= this.fadeEnd) {
      this.startCrossfade(start);
      return;
    }

    // A fade is already running: it will pick up `targetDrive` when it ends.
    if (this.swapTimer !== null) return;

    const waitMs = Math.max(16, Math.ceil((this.fadeEnd - start) * 1000) + 8);
    this.swapTimer = window.setTimeout(() => {
      this.swapTimer = null;
      if (Math.abs(this.targetDrive - this.activeDrive) < 0.001) return;
      this.startCrossfade(this.ctx.currentTime);
    }, waitMs);
  }

  private startCrossfade(time: number): void {
    const start = Math.max(time, this.ctx.currentTime);
    const next = this.activeShaper === 0 ? 1 : 0;
    const from = this.shaperGains[this.activeShaper].gain;
    const to = this.shaperGains[next].gain;

    // The destination shaper is silent, so loading a curve onto it is inaudible.
    this.shapers[next].curve = createDriveCurve(this.targetDrive);

    from.cancelScheduledValues(start);
    to.cancelScheduledValues(start);
    from.setValueAtTime(1, start);
    to.setValueAtTime(0, start);
    from.linearRampToValueAtTime(0, start + DRIVE_FADE_SEC);
    to.linearRampToValueAtTime(1, start + DRIVE_FADE_SEC);

    this.activeShaper = next;
    this.activeDrive = this.targetDrive;
    this.fadeEnd = start + DRIVE_FADE_SEC;
  }
}
