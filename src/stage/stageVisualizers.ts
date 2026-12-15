import type { StageStyle } from '../dna/sonicDna';
import type { DirectorPaint } from '../stage/stageDirector';
import type { PersonaId } from '../types/studio';

export interface Shockwave {
  radius: number;
  life: number;
  strength: number;
  tone: 'bass' | 'note';
}

export const MOTION_BAR_COUNT = 64;
const WATERFALL_ROWS = 4;
const BATON_TRAIL_LEN = 34;

/**
 * Persistent per-stage physics state for silky 60fps spring-damped animation:
 * - Analog VU ballistics (fast attack, silky exponential release) per spectrum bin
 * - Gravity-accelerated falling peak-hold caps
 * - Turntable platter angular inertia (spin-up / coast-down)
 * - Spring-damped tonearm glide onto & off the vinyl
 * - Waterfall ridge history for the vintage CRT vector scope
 * - Calligraphic conductor baton trail
 */
export interface StageMotionState {
  bars: Float32Array;
  peaks: Float32Array;
  peakVel: Float32Array;
  waterfall: Float32Array[];
  waterfallTimer: number;
  platterVel: number;
  spin: number;
  armEngage: number;
  scroll: number;
  breath: number;
  needle: number;
  batonPhase: number;
  batonTrail: Array<{ x: number; y: number }>;
  time: number;
}

export function createStageMotionState(): StageMotionState {
  return {
    bars: new Float32Array(MOTION_BAR_COUNT),
    peaks: new Float32Array(MOTION_BAR_COUNT),
    peakVel: new Float32Array(MOTION_BAR_COUNT),
    waterfall: Array.from({ length: WATERFALL_ROWS }, () => new Float32Array(MOTION_BAR_COUNT)),
    waterfallTimer: 0,
    platterVel: 0,
    spin: 0,
    armEngage: 0,
    scroll: 0,
    breath: 0,
    needle: 0,
    batonPhase: 0,
    batonTrail: [],
    time: 0,
  };
}

/**
 * Advances all physics oscillators smoothly for frame delta `dt` (in seconds).
 * Pure and deterministic so unit tests can verify ballistics & inertia directly.
 */
export function stepStageMotion(
  state: StageMotionState,
  input: {
    bins: Uint8Array | null;
    bass: number;
    mid: number;
    playing: boolean;
    animate: boolean;
    dt: number;
  },
): void {
  const dt = Math.min(0.05, Math.max(0.001, input.dt));
  if (input.animate) state.time += dt;

  // Smooth per-bin spectrum ballistics + falling gravity peak caps
  const attack = 1 - Math.exp(-dt * 24);
  const release = 1 - Math.exp(-dt * 6.5);
  for (let i = 0; i < MOTION_BAR_COUNT; i += 1) {
    const frac = i / (MOTION_BAR_COUNT - 1);
    const binIdx = Math.floor(Math.pow(frac, 1.7) * 320) + 1;
    const raw =
      input.playing && input.bins && input.bins.length > 0
        ? (input.bins[Math.min(input.bins.length - 1, binIdx)] ?? 0) / 255
        : 0;
    const target = Math.pow(raw, 1.18);
    const curr = state.bars[i] ?? 0;
    const next = curr + (target - curr) * (target > curr ? attack : release);
    state.bars[i] = next;

    const peak = state.peaks[i] ?? 0;
    if (next >= peak) {
      state.peaks[i] = next;
      state.peakVel[i] = 0;
    } else {
      const vel = (state.peakVel[i] ?? 0) + dt * 0.95;
      state.peakVel[i] = vel;
      state.peaks[i] = Math.max(next, peak - vel * dt);
    }
  }

  // Waterfall ridge history (snapshot every ~95ms while active for smooth scrolling depth)
  state.waterfallTimer += dt;
  if (state.waterfallTimer >= 0.095) {
    state.waterfallTimer = 0;
    const recycled = state.waterfall.pop()!;
    recycled.set(state.bars);
    state.waterfall.unshift(recycled);
  }

  // Real turntable angular velocity inertia (smooth motor spin-up & friction coast-down)
  const targetVel = input.animate ? (input.playing ? 2.15 : 0.14) : 0;
  const motorLerp = 1 - Math.exp(-dt * (input.playing ? 3.2 : 2.1));
  state.platterVel += (targetVel - state.platterVel) * motorLerp;
  state.spin = (state.spin + state.platterVel * dt) % TAU;

  // Spring-damped tonearm engagement (smoothly swings onto vinyl when playing)
  const targetArm = input.playing ? 1 : 0;
  state.armEngage += (targetArm - state.armEngage) * (1 - Math.exp(-dt * 4.5));

  // Smooth scrolling phase for CRT vector grid & score lines
  const scrollSpeed = input.animate ? (input.playing ? 0.24 + input.bass * 0.42 : 0.035) : 0;
  state.scroll = (state.scroll + scrollSpeed * dt) % 1;

  // Breathing energy envelope & analog VU needle ballistics
  const energyTarget = input.playing ? Math.min(1, input.bass * 0.7 + input.mid * 0.45) : 0;
  state.breath += (energyTarget - state.breath) * (1 - Math.exp(-dt * 3.5));
  const needleLerp = 1 - Math.exp(-dt * (input.bass > state.needle ? 16 : 5.2));
  state.needle += (input.bass - state.needle) * needleLerp;

  // Fluid conductor's baton phase
  const batonSpeed = input.animate ? (input.playing ? 2.4 + input.mid * 0.4 : 0.48) : 0;
  state.batonPhase = (state.batonPhase + batonSpeed * dt) % (TAU * 4);
}

/** One immutable frame handed to a theme-specific 2D stage renderer. */
export interface StageFrame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  persona: PersonaId;
  visualizer: StageStyle;
  accent: string;
  alt: string;
  bins: Uint8Array | null;
  /** Real time-domain snapshot for the oscilloscope trace. */
  wave: Float32Array | null;
  /** Smoothed bass/mid/high energy, 0–1. */
  bass: number;
  mid: number;
  high: number;
  /** Persistent spring/ballistics motion state. */
  motion: StageMotionState;
  step: number;
  /** Meter of the bar the step strip is drawing. */
  steps: number;
  beats: number;
  playing: boolean;
  pulse: number;
  rings: Shockwave[];
}

export const TAU = Math.PI * 2;

interface VisualizerGradientCache {
  phonkBgKey: string;
  phonkBg: CanvasGradient | null;
  phonkBarKey: string;
  phonkBar: CanvasGradient | null;
  synthBgKey: string;
  synthBg: CanvasGradient | null;
  synthRidgeKey: string;
  synthRidge: CanvasGradient | null;
}

const gradientCache = new WeakMap<CanvasRenderingContext2D, VisualizerGradientCache>();

function getGradientCache(ctx: CanvasRenderingContext2D): VisualizerGradientCache {
  let entry = gradientCache.get(ctx);
  if (!entry) {
    entry = {
      phonkBgKey: '',
      phonkBg: null,
      phonkBarKey: '',
      phonkBar: null,
      synthBgKey: '',
      synthBg: null,
      synthRidgeKey: '',
      synthRidge: null,
    };
    gradientCache.set(ctx, entry);
  }
  return entry;
}

export function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((part) => part + part)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const channel = (start: number): number => {
    const value = Number.parseInt(full.slice(start, start + 2), 16);
    return Number.isFinite(value) ? value : 0;
  };
  return `rgba(${channel(0)}, ${channel(2)}, ${channel(4)}, ${Math.max(0, Math.min(1, alpha))})`;
}

/**
 * Symmetric circular spectrum sampler: maps normalized angle t in [0, 1]
 * symmetrically (cosine mirror) so closed circular curves never jump at 12 o'clock.
 */
export function sampleSymmetricBin(
  bins: Uint8Array | null,
  t: number,
  maxBin = 220,
  minBin = 2,
): number {
  if (!bins || bins.length === 0) return 0;
  const wrapped = ((t % 1) + 1) % 1;
  const sym = 0.5 - 0.5 * Math.cos(wrapped * TAU);
  const idx = Math.min(bins.length - 1, minBin + Math.floor(Math.pow(sym, 1.45) * maxBin));
  const prev = bins[Math.max(0, idx - 1)] ?? 0;
  const curr = bins[idx] ?? 0;
  const next = bins[Math.min(bins.length - 1, idx + 1)] ?? 0;
  return (prev * 0.25 + curr * 0.5 + next * 0.25) / 255;
}

/**
 * Symmetric smoothed sampler reading from the spring-damped `motion.bars` buffer
 * so circular halos & mandalas breathe smoothly with zero frame-to-frame jitter or seam.
 */
export function sampleSymmetricSmooth(bars: Float32Array, t: number): number {
  if (bars.length === 0) return 0;
  const wrapped = ((t % 1) + 1) % 1;
  const sym = 0.5 - 0.5 * Math.cos(wrapped * TAU);
  const pos = sym * (bars.length - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(bars.length - 1, i0 + 1);
  const frac = pos - i0;
  return (bars[i0] ?? 0) * (1 - frac) + (bars[i1] ?? 0) * frac;
}

/**
 * Computes a collision-free bounding box for the bottom step strip so it never
 * overlaps the bottom-left position readout or bottom-right lane LEDs.
 */
export function computeStepStripLayout(
  w: number,
  h: number,
  steps: number,
): { x: number; y: number; width: number; cellWidth: number; visible: boolean } {
  const cells = Math.max(1, steps);
  const compact = w < 660;
  if (compact) {
    const pad = 16;
    const width = Math.max(0, Math.min(w - pad * 2, cells * 18));
    return {
      x: (w - width) / 2,
      y: h - 56,
      width,
      cellWidth: width / cells,
      visible: width >= cells * 5,
    };
  }
  const leftSafe = 236;
  const rightSafe = 216;
  const available = Math.max(0, w - leftSafe - rightSafe);
  const width = Math.min(available, cells * 24);
  const x = leftSafe + (available - width) / 2;
  return {
    x,
    y: h - 22,
    width,
    cellWidth: width / cells,
    visible: width >= cells * 6,
  };
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function strokeSmoothClosedLoop(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
): void {
  const n = pts.length;
  if (n < 3) return;
  const last = pts[n - 1]!;
  const first = pts[0]!;
  ctx.beginPath();
  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  for (let i = 0; i < n; i += 1) {
    const curr = pts[i]!;
    const next = pts[(i + 1) % n]!;
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) / 2, (curr.y + next.y) / 2);
  }
  ctx.closePath();
  ctx.stroke();
}

/** Shared safe-zone beat indicator along the bottom of the stage. */
export function drawStepStrip(f: StageFrame): void {
  const { ctx, w, h } = f;
  const cells = Math.max(1, f.steps);
  const layout = computeStepStripLayout(w, h, cells);
  if (!layout.visible) return;

  const stepsPerBeat = Math.max(1, Math.round(cells / Math.max(1, f.beats)));
  const gap = layout.cellWidth > 12 ? 4 : 2;
  const pillW = Math.max(3, layout.cellWidth - gap);

  for (let index = 0; index < cells; index += 1) {
    const active = f.playing && index === f.step;
    const beat = index % stepsPerBeat === 0;
    const pillH = active ? 5.5 : beat ? 3.5 : 2.5;
    const x = layout.x + index * layout.cellWidth + gap / 2;
    const y = layout.y + (6 - pillH) / 2;

    ctx.fillStyle = active
      ? rgba(f.accent, 0.88 + f.pulse * 0.12)
      : beat
        ? 'rgba(255,255,255,0.22)'
        : 'rgba(255,255,255,0.09)';
    roundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
    ctx.fill();
  }
}

/** Restrained, crisp edge-faded oscilloscope hairline (non-flashy studio trace). */
export function drawWaveform(f: StageFrame): void {
  const { ctx, w, h, wave } = f;
  if (!wave || wave.length === 0) return;

  const mid = h * 0.5;
  const amp = h * 0.13;
  const samples = Math.min(180, Math.max(72, Math.floor(w / 6)));
  const startX = w * 0.07;
  const spanW = w * 0.82;

  const grad = ctx.createLinearGradient(startX, 0, startX + spanW, 0);
  grad.addColorStop(0, rgba(f.accent, 0));
  grad.addColorStop(0.14, rgba('#e6e7ec', 0.22));
  grad.addColorStop(0.5, rgba(f.accent, 0.44));
  grad.addColorStop(0.86, rgba('#e6e7ec', 0.2));
  grad.addColorStop(1, rgba(f.accent, 0));

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();

  let prevX = startX;
  let prevY = mid;
  for (let i = 0; i <= samples; i += 1) {
    const frac = i / samples;
    const x = startX + frac * spanW;
    const index = Math.min(wave.length - 1, Math.floor(frac * wave.length));
    const y = mid + Math.max(-1, Math.min(1, wave[index] ?? 0)) * amp;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
    }
    prevX = x;
    prevY = y;
  }
  ctx.lineTo(prevX, prevY);
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/** Subtle acoustic pressure rings (restrained alpha, crisp thin stroke). */
function drawSubtleRings(f: StageFrame, cx: number, cy: number, shape: 'ellipse' | 'circle'): void {
  const { ctx } = f;
  ctx.save();
  for (const ring of f.rings) {
    if (ring.life <= 0) continue;
    const alpha = ring.life * ring.life * (ring.tone === 'bass' ? 0.22 : 0.12) * ring.strength;
    ctx.strokeStyle =
      ring.tone === 'bass' ? rgba(f.accent, alpha) : `rgba(235, 237, 242, ${alpha})`;
    ctx.lineWidth = ring.tone === 'bass' ? 1.25 : 0.9;
    ctx.beginPath();
    if (shape === 'ellipse') {
      ctx.ellipse(cx, cy, ring.radius * 1.5, ring.radius * 0.48, 0, 0, TAU);
    } else {
      ctx.arc(cx, cy, ring.radius, 0, TAU);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * 1. Phonk — Redline Carbon
 * Matte obsidian hardware analyzer: smoked-steel damped spectrum with
 * gravity-falling vermilion peak-hold caps + precision sub-bass VU arc.
 * ------------------------------------------------------------------ */

function drawPhonk(f: StageFrame): void {
  const { ctx, w, h, motion } = f;
  const cx = w / 2;
  const cy = h * 0.52;

  // Matte obsidian chassis background (restrained, zero loud flare)
  const cache = getGradientCache(ctx);
  const bgKey = `${h}`;
  if (cache.phonkBgKey !== bgKey || !cache.phonkBg) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a0b0f');
    bg.addColorStop(1, '#0d0e13');
    cache.phonkBgKey = bgKey;
    cache.phonkBg = bg;
  }
  ctx.fillStyle = cache.phonkBg;
  ctx.fillRect(0, 0, w, h);

  // Subtle warm hardware ambient lift synced to smoothed breath
  const amb = ctx.createRadialGradient(cx, h * 0.74, 0, cx, h * 0.74, w * 0.45);
  amb.addColorStop(0, rgba(f.accent, 0.045 + motion.breath * 0.075));
  amb.addColorStop(1, 'rgba(10, 11, 15, 0)');
  ctx.fillStyle = amb;
  ctx.fillRect(0, 0, w, h);

  // Precision calibrated hairline grid
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.032)';
  ctx.lineWidth = 1;
  const gridStep = 48;
  for (let x = cx % gridStep; x < w; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = h * 0.24; y < h * 0.8; y += 34) {
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(w - 28, y);
    ctx.stroke();
  }
  ctx.restore();

  // Precision Analog Sub-Bass Meter Arc (Braun/Elektron instrument dial)
  const dialR = Math.min(w * 0.14, h * 0.34);
  const startAng = Math.PI * 0.78;
  const endAng = Math.PI * 2.22;
  const sweepAng = endAng - startAng;

  ctx.save();
  ctx.translate(cx, cy + 6);
  // Subtle dial track
  ctx.beginPath();
  ctx.arc(0, 0, dialR, startAng, endAng);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Calibrated dial ticks (top 20% marked in muted redline)
  const ticks = 28;
  for (let i = 0; i <= ticks; i += 1) {
    const u = i / ticks;
    const ang = startAng + u * sweepAng;
    const major = i % 4 === 0;
    const redzone = u >= 0.78;
    const active = f.playing && u <= motion.needle * 0.95;
    const r0 = dialR - (major ? 7 : 4);
    const r1 = dialR;
    ctx.strokeStyle = active
      ? rgba(f.accent, redzone ? 0.92 : 0.65)
      : redzone
        ? rgba(f.accent, 0.24)
        : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = major ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
    ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
    ctx.stroke();
  }

  // Smooth spring-damped VU needle
  const needleAng = startAng + Math.min(1, motion.needle * 1.1) * sweepAng;
  ctx.beginPath();
  ctx.moveTo(Math.cos(needleAng) * (dialR * 0.22), Math.sin(needleAng) * (dialR * 0.22));
  ctx.lineTo(Math.cos(needleAng) * (dialR - 5), Math.sin(needleAng) * (dialR - 5));
  ctx.strokeStyle = rgba(f.accent, 0.85);
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 3.2, 0, TAU);
  ctx.fillStyle = '#252730';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Silky damped mirrored spectrum analyzer with real falling peak-hold caps
  const count = Math.min(MOTION_BAR_COUNT, Math.max(36, Math.floor(w / 18)));
  const padX = Math.max(36, w * 0.065);
  const slot = (w - padX * 2) / count;
  const baseline = h * 0.73;
  const maxBarH = h * 0.44;
  const barKey = `${w}:${h}:${f.accent}`;
  if (cache.phonkBarKey !== barKey || !cache.phonkBar) {
    const bodyGrad = ctx.createLinearGradient(0, baseline, 0, baseline - maxBarH);
    bodyGrad.addColorStop(0, 'rgba(180, 184, 198, 0.16)');
    bodyGrad.addColorStop(0.65, 'rgba(210, 214, 226, 0.34)');
    bodyGrad.addColorStop(1, rgba(f.accent, 0.58));
    cache.phonkBarKey = barKey;
    cache.phonkBar = bodyGrad;
  }

  for (let i = 0; i < count; i += 1) {
    // Symmetrical center-out index into the smoothed motion buffer
    const mirror = Math.abs((i / (count - 1)) * 2 - 1);
    const bufIdx = Math.min(MOTION_BAR_COUNT - 1, Math.floor(mirror * (MOTION_BAR_COUNT - 1)));
    const val = motion.bars[bufIdx] ?? 0;
    const peakVal = motion.peaks[bufIdx] ?? 0;

    const barH = Math.max(1.5, val * maxBarH);
    const peakH = Math.max(barH, peakVal * maxBarH);
    const barW = Math.max(2, slot * 0.48);
    const x = padX + i * slot + (slot - barW) / 2;

    // Restrained brushed-steel bar body with subtle accent warmth near the crest
    ctx.fillStyle = cache.phonkBar;
    roundedRectPath(ctx, x, baseline - barH, barW, barH, 1.5);
    ctx.fill();

    // Subtle reflection below baseline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fillRect(x, baseline + 2, barW, Math.min(16, barH * 0.2));

    // Crisp falling gravity peak-hold cap in signature redline accent
    if (peakH > 3) {
      ctx.fillStyle = rgba(f.accent, 0.85);
      ctx.fillRect(x, baseline - peakH - 2.5, barW, 1.8);
    }
  }

  // Baseline hairline
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, baseline + 0.5);
  ctx.lineTo(w - padX, baseline + 0.5);
  ctx.stroke();

  drawSubtleRings(f, cx, cy, 'ellipse');
}

/* ------------------------------------------------------------------ *
 * 2. Lo-Fi — Warm Sampler
 * Tactile matte vinyl turntable with real platter spin-up inertia,
 * spring-gliding tonearm, dual soft lacquer reflections & clean hairline scope.
 * ------------------------------------------------------------------ */

function drawLofi(f: StageFrame): void {
  const { ctx, w, h, motion } = f;
  const cx = w / 2;
  const cy = h * 0.5;
  const radius = Math.min(w * 0.2, h * 0.305);

  // Understated matte espresso studio backdrop (no muddy orange flood)
  const bg = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, Math.max(w, h) * 0.72);
  bg.addColorStop(0, '#191613');
  bg.addColorStop(0.6, '#110f0d');
  bg.addColorStop(1, '#0b0a08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Very subtle warm tabletop light pool
  const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 2.3);
  pool.addColorStop(0, rgba(f.accent, 0.06 + motion.breath * 0.06));
  pool.addColorStop(1, 'rgba(11, 10, 8, 0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, h);

  // Slow organic studio dust motes
  for (let i = 0; i < 16; i += 1) {
    const px = ((hash01(i * 3.1) + motion.time * (0.005 + hash01(i) * 0.005)) % 1) * w;
    const py = ((hash01(i * 7.3) + Math.sin(motion.time * 0.35 + i) * 0.025 + 1) % 1) * h;
    ctx.fillStyle = `rgba(235, 228, 216, ${0.05 + hash01(i * 5.9) * 0.08})`;
    ctx.beginPath();
    ctx.arc(px, py, 0.8 + hash01(i * 11.7) * 1.1, 0, TAU);
    ctx.fill();
  }

  // Brushed gunmetal platter + rotating machined stroboscope dots
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.1, 0, TAU);
  const platterGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  platterGrad.addColorStop(0, '#27231e');
  platterGrad.addColorStop(0.5, '#171411');
  platterGrad.addColorStop(1, '#25211c');
  ctx.fillStyle = platterGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(237, 232, 223, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const strobeCount = 48;
  for (let i = 0; i < strobeCount; i += 1) {
    const a = (i / strobeCount) * TAU + motion.spin;
    const dr = radius * 1.05;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(237, 232, 223, 0.24)' : 'rgba(237, 232, 223, 0.09)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * dr, cy + Math.sin(a) * dr, 0.95, 0, TAU);
    ctx.fill();
  }

  // Deep charcoal vinyl record
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  const disc = ctx.createRadialGradient(cx, cy, radius * 0.28, cx, cy, radius);
  disc.addColorStop(0, '#191714');
  disc.addColorStop(0.7, '#100f0d');
  disc.addColorStop(1, '#0a0908');
  ctx.fillStyle = disc;
  ctx.fill();

  // Concentric lacquer grooves (with subtle rotating track gaps so rotation reads clearly)
  for (let g = 1; g <= 11; g += 1) {
    const r = radius * (0.37 + g * 0.055);
    const bandBreak = g === 4 || g === 8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, motion.spin + g * 0.2, motion.spin + g * 0.2 + TAU * 0.92);
    ctx.strokeStyle = bandBreak
      ? 'rgba(237, 232, 223, 0.095)'
      : `rgba(237, 232, 223, ${g % 2 === 0 ? 0.055 : 0.032})`;
    ctx.lineWidth = bandBreak ? 1.1 : 0.8;
    ctx.stroke();
  }

  // Subtle anisotropic brushed specular reflection on the lacquer
  ctx.save();
  const shimmer = Math.sin(motion.spin * 2) * 0.035;
  for (const baseAng of [-0.75 + shimmer, Math.PI - 0.75 + shimmer]) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.68, baseAng, baseAng + 0.36);
    ctx.strokeStyle = 'rgba(237, 232, 223, 0.055)';
    ctx.lineWidth = radius * 0.56;
    ctx.stroke();
  }
  ctx.restore();

  // Warm parchment & matte ochre center record label
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(motion.spin);

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.32, 0, TAU);
  ctx.fillStyle = '#241e18';
  ctx.fill();
  ctx.strokeStyle = rgba(f.accent, 0.62);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Printed label graphic band (makes 33 RPM spin unmistakably clear & tactile)
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.24, -0.4, Math.PI + 0.4);
  ctx.strokeStyle = 'rgba(237, 232, 223, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(radius * 0.1, 0);
  ctx.lineTo(radius * 0.27, 0);
  ctx.strokeStyle = rgba(f.accent, 0.82);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();

  // Machined brass spindle pin
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2.8, radius * 0.056), 0, TAU);
  ctx.fillStyle = '#cfc5b4';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1.2, radius * 0.022), 0, TAU);
  ctx.fillStyle = '#110f0d';
  ctx.fill();

  // Spring-gliding articulated tonearm (smoothly engages when playing, rests when stopped)
  if (w > 460) {
    const pivotX = cx + radius * 1.48;
    const pivotY = cy - radius * 0.78;
    const restAngle = 1.66;
    const playAngle = 2.18 + Math.sin(motion.time * 0.8) * 0.008 + motion.needle * 0.015;
    const armAngle = restAngle + (playAngle - restAngle) * motion.armEngage;
    const armLen = radius * 1.38;
    const tipX = pivotX + Math.cos(armAngle) * armLen;
    const tipY = pivotY + Math.sin(armAngle) * armLen;

    ctx.save();
    // Gimbal mount base
    ctx.beginPath();
    ctx.arc(pivotX, pivotY, Math.max(7, radius * 0.12), 0, TAU);
    ctx.fillStyle = '#1d1a16';
    ctx.fill();
    ctx.strokeStyle = 'rgba(237, 232, 223, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Counterweight
    const backX = pivotX - Math.cos(armAngle) * radius * 0.26;
    const backY = pivotY - Math.sin(armAngle) * radius * 0.26;
    ctx.beginPath();
    ctx.moveTo(backX, backY);
    ctx.lineTo(tipX, tipY);
    ctx.strokeStyle = 'rgba(218, 212, 200, 0.52)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Headshell cartridge
    ctx.translate(tipX, tipY);
    ctx.rotate(armAngle + 0.24);
    ctx.fillStyle = '#2a241d';
    ctx.strokeStyle = rgba(f.accent, 0.72);
    ctx.lineWidth = 1;
    roundedRectPath(ctx, -4, -2.8, 11, 5.6, 1.4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Razor-clean, seam-free circular tape-flutter frequency thread (no heavy neon blur!)
  const points = 96;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < points; i += 1) {
    const t = i / points;
    const angle = t * TAU - Math.PI / 2;
    const spec = sampleSymmetricSmooth(motion.bars, t);
    const flutter = Math.sin(angle * 3 + motion.time * 1.4) * 1.6 * motion.armEngage;
    const r = radius * 1.18 + spec * radius * 0.24 + flutter;
    pts.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
  }

  ctx.save();
  ctx.strokeStyle = rgba(f.accent, 0.56);
  ctx.lineWidth = 1.35;
  strokeSmoothClosedLoop(ctx, pts);
  ctx.restore();

  drawSubtleRings(f, cx, cy, 'circle');
}

/* ------------------------------------------------------------------ *
 * 3. Synthwave — Cyber-Analog
 * Vintage Roland / Tektronix CRT Vector Scope: deep slate phosphor glass,
 * smoothly scrolling perspective wireframe mesh & 3D waterfall spectrum ridges.
 * (Zero cheesy 80s pink sunset cliché!)
 * ------------------------------------------------------------------ */

function drawSynthwave(f: StageFrame): void {
  const { ctx, w, h, motion } = f;
  const horizon = h * 0.53;
  const cx = w / 2;

  // Deep Tektronix slate-indigo phosphor glass
  const cache = getGradientCache(ctx);
  const bgKey = `${h}`;
  if (cache.synthBgKey !== bgKey || !cache.synthBg) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#070a14');
    bg.addColorStop(0.52, '#0b1022');
    bg.addColorStop(1, '#060811');
    cache.synthBgKey = bgKey;
    cache.synthBg = bg;
  }
  ctx.fillStyle = cache.synthBg;
  ctx.fillRect(0, 0, w, h);

  // Subtle CRT scanline calibration weave
  ctx.fillStyle = 'rgba(255,255,255,0.014)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  // 3D Receding Waterfall Frequency Ridges above the horizon (Fairlight / Tektronix vector style)
  const ridgePad = Math.max(24, w * 0.05);
  const ridgeW = w - ridgePad * 2;
  const cols = 48;

  for (let depth = motion.waterfall.length - 1; depth >= 0; depth -= 1) {
    const row = motion.waterfall[depth]!;
    const depthFrac = depth / Math.max(1, motion.waterfall.length - 1);
    const yBase = horizon - depth * 12;
    const scaleX = 1 - depthFrac * 0.14;
    const xStart = cx - (ridgeW * scaleX) / 2;
    const span = ridgeW * scaleX;
    const amp = h * (0.28 - depthFrac * 0.08);

    ctx.save();
    ctx.beginPath();
    let prevX = xStart;
    let prevY = yBase;
    for (let i = 0; i <= cols; i += 1) {
      const u = i / cols;
      const mirror = Math.abs(u * 2 - 1);
      const idx = Math.min(MOTION_BAR_COUNT - 1, Math.floor(mirror * (MOTION_BAR_COUNT - 1)));
      const val = row[idx] ?? 0;
      const env = Math.sin(u * Math.PI);
      const x = xStart + u * span;
      const y = yBase - (val * amp + (1 - depthFrac) * 2) * (0.3 + env * 0.7);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
      prevX = x;
      prevY = y;
    }
    ctx.lineTo(prevX, prevY);

    // Subtle shaded silhouette fill for front ridge to create crisp vector depth
    if (depth === 0) {
      ctx.lineTo(xStart + span, yBase);
      ctx.lineTo(xStart, yBase);
      ctx.closePath();
      const ridgeKey = `${w}:${h}:${f.accent}`;
      if (cache.synthRidgeKey !== ridgeKey || !cache.synthRidge) {
        const ridgeFill = ctx.createLinearGradient(0, yBase - amp, 0, yBase);
        ridgeFill.addColorStop(0, rgba(f.accent, 0.16));
        ridgeFill.addColorStop(1, rgba(f.accent, 0.02));
        cache.synthRidgeKey = ridgeKey;
        cache.synthRidge = ridgeFill;
      }
      ctx.fillStyle = cache.synthRidge;
      ctx.fill();
    }

    ctx.strokeStyle =
      depth === 0
        ? rgba(f.accent, 0.78)
        : rgba(depth === 1 ? '#8c74cc' : f.accent, 0.36 - depthFrac * 0.22);
    ctx.lineWidth = depth === 0 ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();
  }

  // Smoothly scrolling precision CRT perspective grid floor
  ctx.save();
  ctx.strokeStyle = rgba(f.accent, 0.22);
  ctx.lineWidth = 1;
  for (let index = -10; index <= 10; index += 1) {
    ctx.beginPath();
    ctx.moveTo(cx + index * w * 0.036, horizon);
    ctx.lineTo(cx + index * w * 0.42, h);
    ctx.stroke();
  }

  for (let line = 0; line < 13; line += 1) {
    const t = (line / 13 + motion.scroll) % 1;
    const y = horizon + Math.pow(t, 2.2) * (h - horizon);
    ctx.strokeStyle = rgba(f.accent, 0.05 + t * 0.28);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Crisp calibrated horizon datum line
  ctx.strokeStyle = rgba(f.accent, 0.65);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  ctx.lineTo(w, horizon);
  ctx.stroke();
  ctx.restore();

  drawSubtleRings(f, cx, horizon, 'ellipse');
}

/* ------------------------------------------------------------------ *
 * 4. Jazz — Blue Note
 * Midnight club slate turntable with real inertia spin, brushed-brass
 * gliding tonearm, and smooth acoustic room-resonance ribbons.
 * ------------------------------------------------------------------ */

function drawJazz(f: StageFrame): void {
  const { ctx, w, h, motion } = f;
  const cx = w / 2;
  const cy = h * 0.5;
  const radius = Math.min(w * 0.195, h * 0.3);

  // Quiet midnight slate-navy club canvas
  const bg = ctx.createRadialGradient(cx, cy * 0.85, 0, cx, cy, Math.max(w, h) * 0.72);
  bg.addColorStop(0, '#0f182e');
  bg.addColorStop(0.58, '#09101f');
  bg.addColorStop(1, '#060a14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle slow-rising club haze motes
  for (let i = 0; i < 14; i += 1) {
    const bx = hash01(i * 6.3) * w;
    const by = (((hash01(i * 2.9) - motion.time * (0.012 + hash01(i) * 0.01)) % 1) + 1) % 1 * h;
    ctx.fillStyle = rgba(i % 2 === 0 ? f.alt : f.accent, 0.05 + motion.breath * 0.04);
    ctx.beginPath();
    ctx.arc(bx, by, 1.8 + hash01(i * 8.1) * 3.2, 0, TAU);
    ctx.fill();
  }

  // Smooth multi-harmonic acoustic velvet ribbons swaying behind the platter
  const ribbonSpecs = [
    { color: f.accent, alpha: 0.26, amp: 14 + motion.breath * 26, freq: 2, speed: 0.75, width: 1.4 },
    { color: f.alt, alpha: 0.22, amp: 10 + f.mid * 24, freq: 3, speed: -0.55, width: 1.15 },
    { color: '#cbd5e1', alpha: 0.1, amp: 8 + f.high * 18, freq: 4.2, speed: 0.4, width: 0.9 },
  ];
  for (const rb of ribbonSpecs) {
    ctx.beginPath();
    for (let x = 24; x <= w - 24; x += 8) {
      const u = (x - 24) / Math.max(1, w - 48);
      const env = Math.sin(u * Math.PI);
      const y = cy + Math.sin(u * TAU * rb.freq + motion.time * rb.speed) * rb.amp * env;
      if (x === 24) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(rb.color, rb.alpha);
    ctx.lineWidth = rb.width;
    ctx.stroke();
  }

  // Midnight club turntable platter
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.09, 0, TAU);
  ctx.fillStyle = '#0c1324';
  ctx.fill();
  ctx.strokeStyle = rgba(f.alt, 0.28);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Deep slate-black vinyl
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  const disc = ctx.createRadialGradient(cx, cy, radius * 0.22, cx, cy, radius);
  disc.addColorStop(0, '#131d33');
  disc.addColorStop(1, '#070b15');
  ctx.fillStyle = disc;
  ctx.fill();

  for (let g = 1; g <= 10; g += 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * (0.37 + g * 0.058), motion.spin + g * 0.18, motion.spin + g * 0.18 + TAU * 0.9);
    ctx.strokeStyle = rgba(f.accent, g % 3 === 0 ? 0.1 : 0.048);
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  // Mid-century Blue Note split-tone center label (spins smoothly with platter inertia)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.32, 0, TAU);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(motion.spin);
  ctx.fillStyle = '#1b386e';
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.fillStyle = '#e4e7ef';
  ctx.fillRect(-radius * 0.34, 0, radius * 0.68, radius * 0.34);
  ctx.fillStyle = f.alt;
  ctx.fillRect(-radius * 0.34, -1.5, radius * 0.68, 3);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.32, 0, TAU);
  ctx.strokeStyle = rgba(f.alt, 0.6);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2.6, radius * 0.055), 0, TAU);
  ctx.fillStyle = f.alt;
  ctx.fill();

  // Brushed-brass gliding tonearm
  if (w > 460) {
    const pivotX = cx + radius * 1.46;
    const pivotY = cy - radius * 0.76;
    const armAngle = 1.66 + (2.18 - 1.66) * motion.armEngage;
    const armLen = radius * 1.36;
    const tipX = pivotX + Math.cos(armAngle) * armLen;
    const tipY = pivotY + Math.sin(armAngle) * armLen;

    ctx.beginPath();
    ctx.arc(pivotX, pivotY, Math.max(6, radius * 0.11), 0, TAU);
    ctx.fillStyle = '#0e172a';
    ctx.fill();
    ctx.strokeStyle = rgba(f.alt, 0.34);
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(tipX, tipY);
    ctx.strokeStyle = rgba(f.alt, 0.48);
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Seamless spring-damped circular harmonic contour
  const pts: Array<{ x: number; y: number }> = [];
  const count = 88;
  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    const angle = t * TAU - Math.PI / 2;
    const val = sampleSymmetricSmooth(motion.bars, t);
    const r = radius * 1.15 + val * radius * 0.22;
    pts.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
  }
  ctx.strokeStyle = rgba(f.accent, 0.58);
  ctx.lineWidth = 1.3;
  strokeSmoothClosedLoop(ctx, pts);

  drawSubtleRings(f, cx, cy, 'circle');
}

/* ------------------------------------------------------------------ *
 * 5. Orchestral — Maestro
 * Engraved ebony 5-line concert score, continuously flowing acoustic
 * phrasing ribbons & fluid calligraphic conductor's baton gesture.
 * ------------------------------------------------------------------ */

function drawOrchestral(f: StageFrame): void {
  const { ctx, w, h, motion } = f;
  const cx = w / 2;
  const cy = h * 0.5;

  // Refined concert-hall ebony canvas
  const bg = ctx.createRadialGradient(cx, h * 0.28, 0, cx, cy, Math.max(w, h) * 0.78);
  bg.addColorStop(0, '#18140f');
  bg.addColorStop(0.6, '#100d0a');
  bg.addColorStop(1, '#090806');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Engraved 5-line musical score staff
  const staffGap = Math.max(9, Math.min(13, h * 0.052));
  const staffTop = cy - staffGap * 2;
  const padX = Math.max(28, w * 0.055);
  const span = w - padX * 2;

  const staffGrad = ctx.createLinearGradient(padX, 0, w - padX, 0);
  staffGrad.addColorStop(0, rgba(f.alt, 0.03));
  staffGrad.addColorStop(0.14, rgba(f.alt, 0.22));
  staffGrad.addColorStop(0.5, rgba(f.accent, 0.28));
  staffGrad.addColorStop(0.86, rgba(f.alt, 0.22));
  staffGrad.addColorStop(1, rgba(f.alt, 0.03));

  ctx.strokeStyle = staffGrad;
  ctx.lineWidth = 1;
  for (let line = 0; line < 5; line += 1) {
    const y = staffTop + line * staffGap;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(w - padX, y);
    ctx.stroke();
  }

  // Gently drifting measure bar lines synced to motion.scroll
  const measures = Math.max(4, Math.min(8, f.beats * 2));
  const spacing = span / measures;
  const shift = (motion.scroll * spacing) % spacing;
  for (let m = 0; m <= measures; m += 1) {
    const x = padX + m * spacing - shift;
    if (x <= padX + 4 || x >= w - padX - 4) continue;
    const edgeFade = Math.sin(((x - padX) / span) * Math.PI);
    ctx.strokeStyle = rgba(f.accent, 0.16 * edgeFade);
    ctx.beginPath();
    ctx.moveTo(x, staffTop);
    ctx.lineTo(x, staffTop + staffGap * 4);
    ctx.stroke();
  }

  // Smooth layered acoustic phrasing curves driven by damped motion.bars
  const curves = [
    { color: f.accent, alpha: 0.48, scale: 1, phase: 0, width: 1.5 },
    { color: f.alt, alpha: 0.24, scale: 0.65, phase: 1.8, width: 1.1 },
  ];
  for (const c of curves) {
    ctx.beginPath();
    const steps = 64;
    let prevX = padX;
    let prevY = cy;
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const x = padX + u * span;
      const spec = sampleSymmetricSmooth(motion.bars, u);
      const env = Math.sin(u * Math.PI);
      const waveY =
        Math.sin(u * TAU * 2 + motion.time * 0.9 + c.phase) *
        (7 + motion.breath * 22 * c.scale + spec * 32 * c.scale) *
        env;
      const y = cy + waveY;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
      prevX = x;
      prevY = y;
    }
    ctx.lineTo(prevX, prevY);
    ctx.strokeStyle = rgba(c.color, c.alpha);
    ctx.lineWidth = c.width;
    ctx.stroke();
  }

  // Fluid calligraphic Conductor's Baton gesture (4-beat Lissajous conducting figure)
  const arcW = Math.min(w * 0.24, 190);
  const arcH = Math.min(h * 0.26, 60);
  const ph = motion.batonPhase;
  const tipX = cx + Math.sin(ph) * arcW;
  const tipY = cy - Math.sin(ph * 2) * arcH * 0.56 - Math.cos(ph) * arcH * 0.22;

  motion.batonTrail.push({ x: tipX, y: tipY });
  if (motion.batonTrail.length > BATON_TRAIL_LEN) {
    motion.batonTrail.splice(0, motion.batonTrail.length - BATON_TRAIL_LEN);
  }

  // Tapered calligraphic ink/gold ribbon
  const trail = motion.batonTrail;
  for (let i = 1; i < trail.length; i += 1) {
    const frac = i / (trail.length - 1);
    const p0 = trail[i - 1]!;
    const p1 = trail[i]!;
    ctx.strokeStyle = rgba(frac > 0.78 ? f.alt : f.accent, frac * frac * 0.78);
    ctx.lineWidth = 0.6 + frac * 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }

  // Crisp ivory baton tip node
  ctx.beginPath();
  ctx.arc(tipX, tipY, 2.8 + motion.breath * 1.4, 0, TAU);
  ctx.fillStyle = f.alt;
  ctx.fill();

  drawSubtleRings(f, cx, cy, 'ellipse');
}

/* ------------------------------------------------------------------ *
 * 6. World — Global Voyager
 * Sculptural deep-jade & muted-bronze modal mandala: counter-rotating
 * harmonic spline curves, orbiting rhythmic markers & calm water ripples.
 * ------------------------------------------------------------------ */

function drawWorld(f: StageFrame): void {
  const { ctx, w, h, motion } = f;
  const cx = w / 2;
  const cy = h * 0.5;
  const radius = Math.min(w * 0.2, h * 0.305);

  // Calm smoked slate-jade canvas
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.72);
  bg.addColorStop(0, '#0d1d18');
  bg.addColorStop(0.55, '#08120f');
  bg.addColorStop(1, '#050a08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Architectural fine woven diamond lattice
  ctx.save();
  ctx.strokeStyle = rgba(f.accent, 0.036);
  ctx.lineWidth = 1;
  const step = 46;
  for (let x = -h; x < w + h; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.moveTo(x + h, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();

  // Calibrated outer brass-hairline ring & smoothly orbiting rhythmic markers
  const outerR = radius * 1.14;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, TAU);
  ctx.strokeStyle = rgba(f.accent, 0.22);
  ctx.lineWidth = 1;
  ctx.stroke();

  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * TAU + motion.spin * 0.2;
    const major = i % 3 === 0;
    ctx.fillStyle = rgba(major ? f.alt : f.accent, major ? 0.72 : 0.34);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR, major ? 2.4 : 1.3, 0, TAU);
    ctx.fill();
  }

  // Counter-rotating sculptural modal spline petals (spring-damped, zero harsh glow)
  const petalLayers = [
    { petals: 8, rot: motion.spin * 0.32, baseR: radius * 0.74, amp: 0.2, color: f.accent, alpha: 0.62 },
    { petals: 12, rot: -motion.spin * 0.24, baseR: radius * 0.54, amp: 0.16, color: f.alt, alpha: 0.52 },
    { petals: 6, rot: motion.spin * 0.15, baseR: radius * 0.36, amp: 0.12, color: '#d6e3dd', alpha: 0.24 },
  ];

  for (const layer of petalLayers) {
    const count = 96;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < count; i += 1) {
      const t = i / count;
      const angle = t * TAU + layer.rot;
      const spec = sampleSymmetricSmooth(motion.bars, t);
      const lobe = Math.cos(t * TAU * layer.petals);
      const r =
        layer.baseR * (1 + lobe * layer.amp + motion.breath * 0.1) + spec * radius * 0.24;
      pts.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
    }
    ctx.strokeStyle = rgba(layer.color, layer.alpha);
    ctx.lineWidth = 1.35;
    strokeSmoothClosedLoop(ctx, pts);
  }

  // Quiet sculptural center medallion
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(4, radius * 0.12 * (1 + motion.breath * 0.18)), 0, TAU);
  ctx.fillStyle = rgba(f.alt, 0.16);
  ctx.fill();
  ctx.strokeStyle = rgba(f.alt, 0.68);
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 2.2, 0, TAU);
  ctx.fillStyle = f.accent;
  ctx.fill();

  drawSubtleRings(f, cx, cy, 'circle');
}

/* ------------------------------------------------------------------ *
 * Theme dispatcher & restrained director lighting
 * ------------------------------------------------------------------ */

const THEME_DRAWERS: Record<PersonaId, (f: StageFrame) => void> = {
  phonk: drawPhonk,
  lofi: drawLofi,
  synthwave: drawSynthwave,
  jazz: drawJazz,
  orchestral: drawOrchestral,
  world: drawWorld,
};

/** Draws the active theme's bespoke 2D visualizer canvas. */
export function drawStageSkin(f: StageFrame): void {
  const drawer = THEME_DRAWERS[f.persona] ?? drawPhonk;
  drawer(f);
}

/**
 * v3.3 — restrained director lighting for the 2D canvas.
 * Adds a measured atmospheric bloom on high-energy sections and a clean
 * rhythmic strobe accent when the director cues a drop.
 */
export function paintDirector(f: StageFrame, paint: DirectorPaint): void {
  const { ctx, w, h } = f;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const centerX = w / 2;
  const centerY = h * 0.52;
  const radius = Math.max(w, h) * (0.45 + paint.bloom * 0.35);
  const glow = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
  glow.addColorStop(0, rgba(f.accent, 0.02 + paint.bloom * 0.085));
  glow.addColorStop(0.55, rgba(f.accent, 0.01 + paint.bloom * 0.03));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  if (paint.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${(0.05 + paint.bloom * 0.09) * paint.flash})`;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();

  // Draw the bottom step strip in un-zoomed HUD space so camera close-ups never clip it
  drawStepStrip(f);
}
