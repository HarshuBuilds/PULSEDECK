/**
 * PulseDeck v3.13 — Mix Doctor.
 *
 * A local, dependency-free mix inspection layer built on the same math the
 * rest of the audio code uses:
 *
 *   • `goertzelDb` measures one exact frequency in a short window, so the scan
 *     needs ~1.5 s of audio and no FFT allocation;
 *   • `analyzeMixFaults` turns those measurements into at most three pins
 *     (hum, mud, harsh upper-mid, sibilance, thin body) with the same style of
 *     thresholds a mixing engineer would use;
 *   • `eqTransferDbAt` evaluates the strip sections `channelStrip.ts` builds
 *     (RBJ biquads, same frequencies and Q), so the drawn EQ curve and the
 *     "did the fix work" verdict match what the rack renders.
 *
 * Everything here is a pure function over numbers: no DOM, no Web Audio.
 */

import {
  STRIP_CUT_Q,
  STRIP_HIGH_HZ,
  STRIP_LOW_HZ,
  STRIP_MID_HZ,
  STRIP_MID_Q,
} from './channelStrip';
import type { ChannelStrip } from '../types/universal';

export type MixFaultKind = 'hum' | 'mud' | 'harsh' | 'sibilance' | 'thin';

export interface MixFaultPin {
  id: string;
  /** Centre frequency of the fault in Hz. */
  hz: number;
  label: string;
  shortLabel: string;
  severity: 'warn' | 'info';
  kind: MixFaultKind;
  /** One sentence the agent bridge can apply as a mix instruction. */
  patchPrompt: string;
  /** Signed EQ move that resolves the pin (negative = cut). */
  fixDeltaDb: number;
}

export type MixFixVerdict = 'resolved' | 'worsened' | 'unresolved';

/**
 * v3.14 — the likely worst offender behind one master-bus pin: which
 * channel carries the same fault, and how hot it runs there. `null` means
 * no channel shows that fault kind, so the master problem is the sum of
 * many small ones (or the legacy lanes, which have no strip to fix).
 */
export interface MasterFaultSuspect {
  channelId: string;
  channelName: string;
  /** Goertzel level at the pin's frequency on that channel's scan, dBFS. */
  levelDb: number;
  /** The channel's own pin of the same kind, when it scanned one. */
  pin: MixFaultPin | null;
}

/**
 * v3.14 — find the channel most likely behind a master fault. For each
 * channel scan we measure the level at the pin frequency against the same
 * neighbourhood rules `analyzeMixFaults` uses, so a channel is named only
 * when it shows the fault itself, not just loud content there. The hottest
 * offender wins; ties break on the channel's own pin.
 */
export function masterFaultSuspect(
  pin: Pick<MixFaultPin, 'kind' | 'hz'>,
  channelScans: ReadonlyArray<{
    channelId: string;
    channelName: string;
    samples: Float32Array;
    sampleRate: number;
  }>,
): MasterFaultSuspect | null {
  let best: MasterFaultSuspect | null = null;
  for (const scan of channelScans) {
    const own = analyzeMixFaults(scan.samples, scan.sampleRate).find((entry) => entry.kind === pin.kind);
    const level = goertzelDb(scan.samples, scan.sampleRate, pin.hz);
    const qualifies =
      own !== undefined ||
      // Same shape of evidence the scan demands, checked at the pin's own Hz.
      (pin.hz <= 92 ? level > -46 : level > -42);
    if (!qualifies) continue;
    const candidate: MasterFaultSuspect = {
      channelId: scan.channelId,
      channelName: scan.channelName,
      levelDb: level,
      pin: own ?? null,
    };
    if (
      !best ||
      candidate.levelDb > best.levelDb ||
      (candidate.levelDb === best.levelDb && candidate.pin && !best.pin)
    ) {
      best = candidate;
    }
  }
  return best;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Spectrum view range, shared by the canvas and the band mapper. */
export const MIX_MIN_HZ = 35;
export const MIX_MAX_HZ = 16_000;

/**
 * Goertzel magnitude at one frequency, reported in dBFS. A full-scale sine at
 * `hz` reads about 0 dB; silence reads −96 dB. A Hann window keeps neighbouring
 * tones from leaking into the measurement.
 */
export function goertzelDb(samples: Float32Array, sampleRate: number, hz: number): number {
  if (sampleRate <= 0 || hz <= 0) return -96;
  const frames = Math.min(samples.length, Math.floor(sampleRate * 1.5));
  if (frames < 256) return -96;

  const omega = (2 * Math.PI * hz) / sampleRate;
  const coefficient = 2 * Math.cos(omega);
  let s1 = 0;
  let s2 = 0;
  for (let index = 0; index < frames; index += 1) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / Math.max(1, frames - 1));
    const x = (samples[index] ?? 0) * hann + coefficient * s1 - s2;
    s2 = s1;
    s1 = x;
  }
  const power = Math.max(0, s1 * s1 + s2 * s2 - coefficient * s1 * s2);
  // The Hann window halves the coherent gain: 4·|X| / n recovers the sine's
  // amplitude, so a full-scale tone reads 0 dBFS.
  const magnitude = Math.sqrt(power) / (frames * 0.25);
  return magnitude < 1e-6 ? -96 : 20 * Math.log10(magnitude);
}

/**
 * Scan ~1.5 s of mono PCM for the five faults this deck can name. The rules are
 * relative where it matters (a peak against its own neighbourhood), so a quiet
 * but muddy take still reports mud, and silence reports nothing.
 */
export function analyzeMixFaults(
  samples: Float32Array | null | undefined,
  sampleRate: number,
): MixFaultPin[] {
  if (!samples || samples.length < 512 || sampleRate <= 0) return [];

  let energy = 0;
  for (let index = 0; index < samples.length; index += 1) {
    energy += (samples[index] ?? 0) ** 2;
  }
  const rmsDb = 10 * Math.log10(Math.max(1e-12, energy / samples.length));
  if (rmsDb < -48) return [];

  const pins: MixFaultPin[] = [];
  const at = (hz: number): number => goertzelDb(samples, sampleRate, hz);

  const humFloor = Math.max(at(42), at(82));
  const e60 = at(60);
  const e50 = at(50);
  const hum = e60 > -42 && e60 - humFloor > 4.5 ? 60 : e50 > -42 && e50 - humFloor > 4.5 ? 50 : 0;
  if (hum > 0) {
    pins.push({
      id: `mix-hum-${hum}`,
      hz: hum,
      label: `${hum} Hz HUM`,
      shortLabel: `HUM ${hum}`,
      severity: 'warn',
      kind: 'hum',
      patchPrompt: `Add a ${hum} Hz hum guard: high-pass the channel just above the mains tone.`,
      fixDeltaDb: -6,
    });
  }

  const e180 = at(180);
  if (e180 > -36 && e180 - at(450) > 4) {
    pins.push({
      id: 'mix-mud-180',
      hz: 180,
      label: '180 Hz MUD',
      shortLabel: 'MUD 180',
      severity: 'warn',
      kind: 'mud',
      patchPrompt: 'Trim 180 Hz low-mid buildup so the kick and bass keep the pocket clear.',
      fixDeltaDb: -3,
    });
  }

  const e3500 = at(3500);
  if (e3500 > -44 && e3500 - at(1800) > 2.5) {
    pins.push({
      id: 'mix-harsh-3500',
      hz: 3500,
      label: '3.5 kHz BRITTLE',
      shortLabel: 'HARSH 3.5k',
      severity: 'warn',
      kind: 'harsh',
      patchPrompt: 'Cut 3.5 kHz edge so the upper mids stop biting.',
      fixDeltaDb: -3.5,
    });
  }

  if (at(6500) > -46) {
    pins.push({
      id: 'mix-ess-6500',
      hz: 6500,
      label: '6.5 kHz ESS',
      shortLabel: 'ESS 6.5k',
      severity: 'info',
      kind: 'sibilance',
      patchPrompt: 'Cut 6.5 kHz sibilance so the vocal air stays smooth.',
      fixDeltaDb: -2.5,
    });
  }

  if (pins.length === 0 && at(92) < -46 && at(400) > -34) {
    pins.push({
      id: 'mix-thin-92',
      hz: 92,
      label: 'THIN BODY',
      shortLabel: 'THIN',
      severity: 'info',
      kind: 'thin',
      patchPrompt: 'Add low-shelf weight at 92 Hz so the channel stops sounding thin.',
      fixDeltaDb: 3,
    });
  }

  return pins.slice(0, 3);
}

/** The strip patch that answers one pin. Values stay within the strip's range. */
export function faultFixPatch(pin: Pick<MixFaultPin, 'kind' | 'hz'>): Partial<ChannelStrip> {
  switch (pin.kind) {
    case 'hum':
      return { hpfHz: pin.hz <= 50 ? 80 : 95, lowDb: -2 };
    case 'mud':
      return { lowDb: -3 };
    case 'harsh':
      return { midDb: -3, highDb: -1.5 };
    case 'sibilance':
      return { highDb: -2.5 };
    case 'thin':
      return { lowDb: 3 };
    default:
      return {};
  }
}

type FilterShape = 'highpass' | 'lowpass' | 'lowshelf' | 'highshelf' | 'peaking';

/** RBJ "Audio EQ Cookbook" coefficients for one biquad section. */
function biquadCoefficients(
  shape: FilterShape,
  sampleRate: number,
  freq: number,
  gainDb: number,
  q: number,
): { b: [number, number, number]; a: [number, number, number] } {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cos0 = Math.cos(w0);
  const sin0 = Math.sin(w0);
  // Shelves use S = 1; peaks and cutoffs use their Q.
  const shelf = shape === 'lowshelf' || shape === 'highshelf';
  const alpha = shelf ? (sin0 / 2) * Math.SQRT2 : sin0 / (2 * q);

  if (shape === 'highpass' || shape === 'lowpass') {
    const highpass = shape === 'highpass';
    const b0 = highpass ? (1 + cos0) / 2 : (1 - cos0) / 2;
    return {
      b: [b0, highpass ? -(1 + cos0) : 1 - cos0, b0],
      a: [1 + alpha, -2 * cos0, 1 - alpha],
    };
  }

  const A = 10 ** (gainDb / 40);
  if (shape === 'peaking') {
    return {
      b: [1 + alpha * A, -2 * cos0, 1 - alpha * A],
      a: [1 + alpha / A, -2 * cos0, 1 - alpha / A],
    };
  }

  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const sign = shape === 'highshelf' ? 1 : -1;
  return {
    b: [
      A * (A + 1 + sign * (A - 1) * cos0 + twoSqrtAAlpha),
      -2 * A * sign * (A - 1 + sign * (A + 1) * cos0),
      A * (A + 1 + sign * (A - 1) * cos0 - twoSqrtAAlpha),
    ],
    a: [
      A + 1 - sign * (A - 1) * cos0 + twoSqrtAAlpha,
      2 * sign * (A - 1 - sign * (A + 1) * cos0),
      A + 1 - sign * (A - 1) * cos0 - twoSqrtAAlpha,
    ],
  };
}

/** Magnitude of one section at `hz`, in dB, from its coefficients. */
function biquadDbAt(
  { b, a }: { b: [number, number, number]; a: [number, number, number] },
  hz: number,
  sampleRate: number,
): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  // z^-1 = e^-jw and z^-2 = e^-2jw.
  const z1r = Math.cos(w);
  const z1i = -Math.sin(w);
  const z2r = Math.cos(2 * w);
  const z2i = -Math.sin(2 * w);

  const numRe = b[0] + b[1] * z1r + b[2] * z2r;
  const numIm = b[1] * z1i + b[2] * z2i;
  const denRe = a[0] + a[1] * z1r + a[2] * z2r;
  const denIm = a[1] * z1i + a[2] * z2i;

  const denPower = denRe * denRe + denIm * denIm;
  if (denPower <= 1e-18) return 0;
  const re = (numRe * denRe + numIm * denIm) / denPower;
  const im = (numIm * denRe - numRe * denIm) / denPower;
  const magnitude = Math.sqrt(re * re + im * im);
  return magnitude <= 1e-9 ? -120 : 20 * Math.log10(magnitude);
}

/** Total EQ transfer of a channel strip at one frequency, in dB. */
export function eqTransferDbAt(
  strip: ChannelStrip,
  hz: number,
  sampleRate = 48_000,
): number {
  const freq = clamp(hz, 10, sampleRate * 0.49 - 1);
  // Same sections, order and Q as `buildChannelStrip` in `channelStrip.ts`.
  const sections: Array<[FilterShape, number, number, number]> = [
    ['highpass', strip.hpfHz, 0, STRIP_CUT_Q],
    ['lowshelf', STRIP_LOW_HZ, strip.lowDb, 1],
    ['peaking', STRIP_MID_HZ, strip.midDb, STRIP_MID_Q],
    ['highshelf', STRIP_HIGH_HZ, strip.highDb, 1],
    ['lowpass', strip.lpfHz, 0, STRIP_CUT_Q],
  ];

  let total = 0;
  for (const [shape, sectionHz, gainDb, q] of sections) {
    const bypassed = (shape === 'highpass' || shape === 'lowpass') && sectionHz <= 0;
    if (bypassed) continue;
    total += biquadDbAt(biquadCoefficients(shape, sampleRate, sectionHz, gainDb, q), freq, sampleRate);
  }
  return clamp(total, -120, 24);
}

/** Change in transfer at a fault frequency between two strips, in dB. */
export function fixMoveDb(
  before: ChannelStrip,
  after: ChannelStrip,
  hz: number,
  sampleRate = 48_000,
): number {
  return eqTransferDbAt(after, hz, sampleRate) - eqTransferDbAt(before, hz, sampleRate);
}

/**
 * Did the edited strip move the fault in the right direction? A cut target
 * needs at least 1 dB down, a boost target at least 1 dB up; the opposite move
 * counts as worse.
 */
export function faultVerdict(
  pin: Pick<MixFaultPin, 'fixDeltaDb'>,
  moveDb: number,
): MixFixVerdict {
  const moved = pin.fixDeltaDb < 0 ? -moveDb : moveDb;
  if (moved >= 1) return 'resolved';
  if (moved <= -1) return 'worsened';
  return 'unresolved';
}
