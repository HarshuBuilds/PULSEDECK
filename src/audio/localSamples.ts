/**
 * PulseDeck v1.2 — local sample packs.
 *
 * Every sampled instrument has a deterministic, locally generated PCM pack, so
 * the studio can always make sound offline and the offline renderer has the same
 * fallback as live playback. Packs are real audio buffers (modal/additive partial
 * sets with attack, decay, sustain, release and noise transients), generated once
 * per context and cached; they are not oscillators running live.
 *
 * The higher-quality smplr soundfont is layered on top when it loads; when it
 * fails or the user is offline, these packs are what the instrument plays.
 */

import { midiToHz } from '../music/scales';
import type { SampleProfile } from '../types/instruments';

export interface SampleProfileConfig {
  /** Harmonic amplitudes, index 0 = fundamental. */
  partials: number[];
  /** Slight partial stretch for bell/mallet timbres. */
  inharmonicity: number;
  attackSec: number;
  decaySec: number;
  sustain: number;
  releaseSec: number;
  /** Noise mixed into the attack, 0–1. */
  noise: number;
  /** Low-pass character in Hz at C4, scaled with pitch. */
  brightnessHz: number;
  /** Sustained profiles can loop and hold arbitrary durations. */
  loopable: boolean;
  durationSec: number;
}

export const SAMPLE_PROFILES: Record<SampleProfile, SampleProfileConfig> = {
  piano: {
    partials: [1, 0.52, 0.33, 0.2, 0.13, 0.08, 0.05],
    inharmonicity: 0.0004,
    attackSec: 0.004,
    decaySec: 0.55,
    sustain: 0.26,
    releaseSec: 0.5,
    noise: 0.16,
    brightnessHz: 5200,
    loopable: false,
    durationSec: 3.2,
  },
  epiano: {
    partials: [1, 0.18, 0.42, 0.12, 0.24, 0.06],
    inharmonicity: 0.0008,
    attackSec: 0.006,
    decaySec: 0.75,
    sustain: 0.2,
    releaseSec: 0.55,
    noise: 0.05,
    brightnessHz: 4200,
    loopable: false,
    durationSec: 3,
  },
  strings: {
    partials: [1, 0.7, 0.54, 0.42, 0.34, 0.26, 0.2, 0.14],
    inharmonicity: 0.0002,
    attackSec: 0.16,
    decaySec: 0.35,
    sustain: 0.72,
    releaseSec: 0.7,
    noise: 0.06,
    brightnessHz: 3400,
    loopable: true,
    durationSec: 3.4,
  },
  choir: {
    partials: [1, 0.12, 0.55, 0.1, 0.3, 0.18, 0.08],
    inharmonicity: 0.0003,
    attackSec: 0.24,
    decaySec: 0.4,
    sustain: 0.7,
    releaseSec: 0.9,
    noise: 0.1,
    brightnessHz: 2600,
    loopable: true,
    durationSec: 4,
  },
  brass: {
    partials: [1, 0.82, 0.66, 0.48, 0.36, 0.22, 0.14, 0.08],
    inharmonicity: 0.0002,
    attackSec: 0.06,
    decaySec: 0.35,
    sustain: 0.6,
    releaseSec: 0.45,
    noise: 0.08,
    brightnessHz: 4600,
    loopable: true,
    durationSec: 3,
  },
  sax: {
    partials: [1, 0.5, 0.75, 0.34, 0.42, 0.2, 0.16],
    inharmonicity: 0.0004,
    attackSec: 0.045,
    decaySec: 0.3,
    sustain: 0.58,
    releaseSec: 0.4,
    noise: 0.18,
    brightnessHz: 3800,
    loopable: true,
    durationSec: 3,
  },
  flute: {
    partials: [1, 0.22, 0.12, 0.06, 0.04],
    inharmonicity: 0.0001,
    attackSec: 0.08,
    decaySec: 0.25,
    sustain: 0.62,
    releaseSec: 0.4,
    noise: 0.24,
    brightnessHz: 6000,
    loopable: true,
    durationSec: 3,
  },
  organ: {
    partials: [1, 0.7, 0.5, 0.6, 0.3, 0.24, 0.2, 0.12],
    inharmonicity: 0,
    attackSec: 0.02,
    decaySec: 0.15,
    sustain: 0.85,
    releaseSec: 0.3,
    noise: 0.02,
    brightnessHz: 4800,
    loopable: true,
    durationSec: 3,
  },
  guitar: {
    partials: [1, 0.58, 0.4, 0.28, 0.18, 0.12, 0.08],
    inharmonicity: 0.0006,
    attackSec: 0.003,
    decaySec: 0.45,
    sustain: 0.18,
    releaseSec: 0.35,
    noise: 0.22,
    brightnessHz: 5600,
    loopable: false,
    durationSec: 2.8,
  },
  bass: {
    partials: [1, 0.45, 0.22, 0.12, 0.06],
    inharmonicity: 0.0002,
    attackSec: 0.008,
    decaySec: 0.4,
    sustain: 0.32,
    releaseSec: 0.3,
    noise: 0.06,
    brightnessHz: 1800,
    loopable: false,
    durationSec: 2.6,
  },
  mallet: {
    partials: [1, 0.1, 0.5, 0.06, 0.2, 0.04, 0.09],
    inharmonicity: 0.006,
    attackSec: 0.002,
    decaySec: 0.5,
    sustain: 0.06,
    releaseSec: 0.5,
    noise: 0.04,
    brightnessHz: 7000,
    loopable: false,
    durationSec: 2.6,
  },
  world: {
    partials: [1, 0.5, 0.62, 0.3, 0.34, 0.22, 0.16],
    inharmonicity: 0.003,
    attackSec: 0.004,
    decaySec: 0.5,
    sustain: 0.14,
    releaseSec: 0.45,
    noise: 0.2,
    brightnessHz: 5000,
    loopable: false,
    durationSec: 2.8,
  },
  drum: {
    partials: [1, 0.2, 0.1],
    inharmonicity: 0.01,
    attackSec: 0.001,
    decaySec: 0.14,
    sustain: 0,
    releaseSec: 0.08,
    noise: 0.5,
    brightnessHz: 9000,
    loopable: false,
    durationSec: 0.8,
  },
  synth: {
    partials: [1, 0.6, 0.42, 0.3, 0.22, 0.16, 0.12, 0.08, 0.05],
    inharmonicity: 0.0002,
    attackSec: 0.05,
    decaySec: 0.3,
    sustain: 0.68,
    releaseSec: 0.6,
    noise: 0.02,
    brightnessHz: 6200,
    loopable: true,
    durationSec: 3.2,
  },
};

/** Sample zones every instrument pack is built from. */
export const SAMPLE_ZONES = [36, 48, 60, 72, 84, 96] as const;

/** Closest recorded zone for a note, clamped into the instrument's range. */
export function nearestZone(midi: number, range: [number, number] = [24, 108]): number {
  const clamped = Math.min(range[1], Math.max(range[0], midi));
  let best: number = SAMPLE_ZONES[0];
  let distance = Number.POSITIVE_INFINITY;
  for (const zone of SAMPLE_ZONES) {
    const next = Math.abs(zone - clamped);
    if (next < distance) {
      distance = next;
      best = zone;
    }
  }
  return best;
}

/** Deterministic PRNG so a pack is identical every session and in tests. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function softClip(value: number): number {
  return Math.tanh(value * 1.35) / Math.tanh(1.35);
}

/** Loop window as a share of the buffer, matching the sampler's old points. */
export const LOOP_START_RATIO = 0.4;
export const LOOP_END_RATIO = 0.85;

/**
 * v3.10 — Karplus-Strong pluck. A noise burst fills a fractional delay line
 * that is then low-pass damped and fed back, which is what gives a real string
 * its shimmering decay. Rendered offline, so it costs nothing at playback.
 */
export function renderKarplusStrong(
  midi: number,
  sampleRate = 44100,
  seconds = 2.8,
  random: () => number = seeded(midi * 7919 + 17),
  /** Feedback per round trip; closer to 1 rings longer. */
  damping = 0.996,
): Float32Array {
  const hz = Math.max(20, midiToHz(midi));
  const frames = Math.max(1, Math.round(seconds * sampleRate));
  const data = new Float32Array(frames);
  const delay = Math.max(2, sampleRate / hz);
  const size = Math.ceil(delay) + 2;
  const line = new Float32Array(size);
  for (let index = 0; index < size; index += 1) line[index] = random() * 2 - 1;

  const frac = delay - Math.floor(delay);
  let index = 0;
  let previous = 0;

  for (let frame = 0; frame < frames; frame += 1) {
    const current = line[index] ?? 0;
    const nextIndex = (index + 1) % size;
    // Fractional delay keeps the pitch accurate between integer taps.
    const delayed = current + frac * ((line[nextIndex] ?? 0) - current);
    data[frame] = delayed * Math.exp((-frame / sampleRate) * 0.8);

    const averaged = 0.5 * (delayed + previous);
    previous = delayed;
    line[index] = averaged * damping;
    index = nextIndex;
  }

  return data;
}

/** Nearest upward zero crossing within ±`window` samples of `target`. */
function upwardZeroCrossing(data: Float32Array, target: number, window: number): number {
  const from = Math.max(1, target - window);
  const to = Math.min(data.length - 2, target + window);
  let best = Math.min(Math.max(1, target), data.length - 2);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = from; index <= to; index += 1) {
    const current = data[index] ?? 0;
    const previous = data[index - 1] ?? 0;
    if (previous < 0 && current >= 0) {
      const distance = Math.abs(index - target);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
  }
  return best;
}

/**
 * v3.10 — snap a loop window to upward zero crossings, so `loopEnd → loopStart`
 * never steps. Both points sit where the waveform crosses zero going up.
 */
export function loopWindowOf(data: Float32Array): { start: number; end: number } {
  const window = Math.max(8, Math.round(data.length * 0.02));
  const start = upwardZeroCrossing(data, Math.round(data.length * LOOP_START_RATIO), window);
  const end = upwardZeroCrossing(data, Math.round(data.length * LOOP_END_RATIO), window);
  return { start, end: Math.max(start + 64, end) };
}

/**
 * v3.10 — equal-power crossfade across the loop splice: the material just
 * before `end` becomes the material just before `start`, so the wrap continues
 * the waveform instead of jumping.
 */
export function applyLoopCrossfade(data: Float32Array, start: number, end: number): void {
  const span = end - start;
  if (span <= 64) return;
  const length = Math.min(Math.floor(span * 0.1), start - 1, 2048);
  if (length < 8) return;

  for (let index = 0; index < length; index += 1) {
    const weight = index / length;
    const fromTail = Math.cos(weight * Math.PI * 0.5);
    const fromHead = Math.sin(weight * Math.PI * 0.5);
    const tail = data[end - length + index] ?? 0;
    const head = data[start - length + index] ?? 0;
    data[end - length + index] = tail * fromTail + head * fromHead;
  }
}

/**
 * Render one sample zone to raw PCM frames. Deterministic for a given profile,
 * note, rate and length; normalised to ~0.92 peak so no pack clips.
 */
export function renderSampleFrames(
  profile: SampleProfile,
  midi: number,
  sampleRate = 44100,
  seconds?: number,
): Float32Array {
  const config = SAMPLE_PROFILES[profile];
  const duration = Math.max(0.05, seconds ?? config.durationSec);
  const frames = Math.max(1, Math.round(duration * sampleRate));
  const data = new Float32Array(frames);
  const hz = midiToHz(midi);
  const random = seeded(profile.length * 7919 + midi * 104729 + frames);

  if (profile === 'drum') {
    renderDrum(midi, data, sampleRate, random);
    return normalise(data);
  }

  // v3.10 — plucked strings are physical-modelled, not stacked sines.
  if (profile === 'guitar' || profile === 'world') {
    const pluck = renderKarplusStrong(
      midi,
      sampleRate,
      duration,
      random,
      profile === 'guitar' ? 0.996 : 0.993,
    );
    data.set(pluck.subarray(0, frames));
    if (config.loopable) {
      const loop = loopWindowOf(data);
      applyLoopCrossfade(data, loop.start, loop.end);
    }
    return normalise(data);
  }

  const nyquist = sampleRate / 2;
  const partialHz: number[] = [];
  const partialAmp: number[] = [];
  config.partials.forEach((amplitude, index) => {
    const harmonic = index + 1;
    const hzPartial =
      hz * harmonic * Math.sqrt(1 + config.inharmonicity * harmonic * harmonic);
    if (hzPartial >= nyquist || amplitude <= 0) return;
    partialHz.push(hzPartial);
    partialAmp.push(amplitude);
  });

  const attackFrames = Math.max(1, Math.round(config.attackSec * sampleRate));
  const decayFrames = Math.max(1, Math.round(config.decaySec * sampleRate));
  const releaseFrames = Math.max(1, Math.round(config.releaseSec * sampleRate));
  const releaseStart = Math.max(0, frames - releaseFrames);
  const phases = partialHz.map(() => random() * Math.PI * 2);

  const secondsNow = (index: number): number => index / sampleRate;

  for (let index = 0; index < frames; index += 1) {
    let sample = 0;
    const time = secondsNow(index);
    for (let partial = 0; partial < partialHz.length; partial += 1) {
      const phase = phases[partial] + (2 * Math.PI * partialHz[partial] * index) / sampleRate;
      const harmonicTilt = 1 / (1 + partial * 0.12);
      // v3.10 — upper harmonics die faster than the fundamental, like a real
      // string, piano or brass note darkening as it rings.
      const partialDecay = Math.exp(
        (-time * (3 / Math.max(0.1, config.decaySec)) * partial * 0.42),
      );
      sample += Math.sin(phase) * partialAmp[partial] * harmonicTilt * partialDecay;
    }

    // Amplitude envelope: attack → decay to sustain → release tail.
    let envelope: number;
    if (index < attackFrames) {
      envelope = index / attackFrames;
    } else if (index < attackFrames + decayFrames) {
      const t = (index - attackFrames) / decayFrames;
      envelope = 1 - (1 - config.sustain) * t;
    } else {
      envelope = config.sustain;
    }
    if (index >= releaseStart) {
      const t = (index - releaseStart) / Math.max(1, releaseFrames);
      envelope *= Math.max(0, 1 - t);
    }

    const noise = (random() * 2 - 1) * config.noise * Math.exp((-index / sampleRate) / 0.04);
    data[index] = softClip((sample * 0.32 + noise * 0.4) * envelope);
  }

  // v3.10 — loopable packs loop on real zero crossings and carry an
  // equal-power splice, so a held chord never clicks at the wrap.
  if (config.loopable && frames > 64) {
    const loop = loopWindowOf(data);
    applyLoopCrossfade(data, loop.start, loop.end);
  }

  return normalise(data);
}

/** Kick / snare / hat timbres selected by MIDI note, like the DSP drum stack. */
function renderDrum(
  midi: number,
  data: Float32Array,
  sampleRate: number,
  random: () => number,
): void {
  const frames = data.length;
  const low = midi <= 40;
  const hat = midi >= 42;

  for (let index = 0; index < frames; index += 1) {
    const t = index / sampleRate;
    let sample = 0;

    if (low) {
      // 150 → 45 Hz pitch drop, 0.35 s body.
      const hz = 150 * Math.exp(-t * 22) + 45;
      sample = Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / 0.12);
      sample += (random() * 2 - 1) * Math.exp(-t / 0.006) * 0.3;
    } else if (hat) {
      sample = (random() * 2 - 1) * Math.exp(-t / 0.045) * 0.7;
    } else {
      // Clap: three short noise bursts plus a 185 Hz body.
      const burst = Math.exp(-t / 0.012) + 0.7 * Math.exp(-Math.max(0, t - 0.014) / 0.012);
      sample = (random() * 2 - 1) * burst * 0.55;
      sample += Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t / 0.05) * 0.4;
    }

    data[index] = softClip(sample);
  }
}

function normalise(data: Float32Array): Float32Array {
  let peak = 0;
  for (let index = 0; index < data.length; index += 1) {
    const value = Math.abs(data[index] ?? 0);
    if (value > peak) peak = value;
  }
  if (peak <= 0.0001) return data;
  const gain = 0.92 / peak;
  for (let index = 0; index < data.length; index += 1) {
    data[index] = (data[index] ?? 0) * gain;
  }
  return data;
}
