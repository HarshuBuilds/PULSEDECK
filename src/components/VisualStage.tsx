import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Box, Gamepad2, Maximize2, Minimize2, Square } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import type { StageStyle } from '../dna/sonicDna';
import {
  cueForSectionName,
  directorPaint,
  sectionEnergy,
  stageDirector,
  type DirectorPaint,
} from '../stage/stageDirector';
import { StageRecorder, recorderFilename, recorderSupported } from '../stage/stageRecorder';
import type { NarrationTone, SongProject } from '../types/studio';
import type { TimeSignature, TrackChannel } from '../types/universal';
import { PlayAlongGame } from './PlayAlongGame';

const ClubStage3D = lazy(() => import('./ClubStage3D'));

/** A plain-English agent narration pill floating over the stage. */
export interface StagePill {
  id: number;
  message: string;
  tone: NarrationTone;
}

export interface VisualStageProps {
  engine: AudioEngine;
  playing: boolean;
  bpm: number;
  scaleLabel: string;
  sectionName: string;
  step: number;
  /** Sixteenth-note steps and quarter-note beats in one bar of the current meter. */
  stepsPerBar: number;
  beatsPerBar: number;
  /** Playback position for the readout. */
  bar: number;
  sectionBars: number;
  totalBars: number;
  /** Lanes that actually fire on the audible step, for the activity LEDs. */
  laneActivity: Record<'drums' | 'bass808' | 'hook' | 'pad', boolean>;
  /** Latest real agent operation, or null when idle. */
  agentFeedback: string | null;
  agentBusy: boolean;
  /** Expanded performance mode. */
  expanded: boolean;
  onToggleExpand: () => void;
  /** Reduced-motion preference: keeps the analyser, drops the ring bursts. */
  motion: 'full' | 'reduced';
  /** True when the audible step is a kick / carries a melodic hit. */
  kickNow: boolean;
  noteNow: boolean;
  accent: string;
  /** Secondary LED / phosphor colour of the active skin. */
  accentAlt: string;
  /** v0.5 — the active skin's visualizer character. */
  visualizer: StageStyle;
  title: string;
  /** Agent narration pills, newest last. */
  pills: StagePill[];
  /** Optional full song context for the Play-Along rhythm game & 3D LED wall. */
  project?: SongProject;
  dynamicChannels?: TrackChannel[];
  timeSignature?: TimeSignature;
  sectionIndex?: number;
  /** v3.10 — play-along practice tempo, restored when the game closes. */
  onPracticeTempo?: (bpm: number) => void;
}

interface Shockwave {
  radius: number;
  life: number;
  strength: number;
  tone: 'bass' | 'note';
}

/** One immutable frame handed to a skin-specific renderer. */
interface Frame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  accent: string;
  alt: string;
  bins: Uint8Array | null;
  /** Real time-domain snapshot for the oscilloscope trace. */
  wave: Float32Array | null;
  /** Smoothed bass/mid energy, 0–1. */
  bass: number;
  mid: number;
  /** Radians of disc rotation (tape skin). */
  spin: number;
  /** 0–1 scrolling phase (CRT grid skin). */
  scroll: number;
  step: number;
  /** Meter of the bar the step strip is drawing. */
  steps: number;
  beats: number;
  playing: boolean;
  pulse: number;
  rings: Shockwave[];
}

const TAU = Math.PI * 2;

/**
 * v3.4 — the only paint order the 2D stage uses. The skin paints the opaque
 * backdrop first, the oscilloscope trace goes on top of it, and the director's
 * bloom and strobe go last. The stage element reports this list, so the
 * headless visual suite checks the order the canvas really draws in.
 */
export const STAGE_PAINT_ORDER = ['skin', 'trace', 'director'] as const;

function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  // Expand #abc to #aabbcc so a short skin colour still paints.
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

/** Shared beat indicator along the bottom of the stage, one cell per step. */
function drawStepStrip(f: Frame): void {
  const { ctx, w, h } = f;
  const cells = Math.max(1, f.steps);
  const stepsPerBeat = Math.max(1, Math.round(cells / Math.max(1, f.beats)));
  const narrow = w < 580;
  const stripWidth = Math.min(w - (narrow ? 32 : 240), cells * (narrow ? 20 : 26));
  const cellWidth = stripWidth / cells;
  const stripX = (w - stripWidth) / 2;
  const stripY = narrow ? h - 42 : h - 22;

  for (let index = 0; index < cells; index += 1) {
    const active = f.playing && index === f.step;
    const beat = index % stepsPerBeat === 0;
    const cellHeight = active ? 7 : beat ? 4 : 3;
    ctx.fillStyle = active
      ? rgba(f.accent, 0.85 + f.pulse * 0.15)
      : `rgba(255,255,255,${beat ? 0.18 : 0.08})`;
    if (active) {
      ctx.shadowColor = rgba(f.accent, 0.9);
      ctx.shadowBlur = 12;
    }
    ctx.fillRect(stripX + index * cellWidth + 2, stripY, Math.max(2, cellWidth - 6), cellHeight);
    ctx.shadowBlur = 0;
  }
}

/** Real oscilloscope trace — the master bus's time-domain signal. */
function drawWaveform(f: Frame): void {
  const { ctx, w, h, wave } = f;
  if (!wave || wave.length === 0) return;
  const mid = h * 0.42;
  const amp = h * 0.15;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = rgba(f.accent, 0.22);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 1) {
    const index = Math.min(wave.length - 1, Math.floor((x / w) * wave.length));
    const y = mid + Math.max(-1, Math.min(1, wave[index] ?? 0)) * amp;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Live bass / mid / high band meters, read from the master FFT. */
function BandMeters({
  engine,
  playing,
  accent,
}: {
  engine: AudioEngine;
  playing: boolean;
  accent: string;
}) {
  const [levels, setLevels] = useState({ bass: 0, mid: 0, high: 0 });

  useEffect(() => {
    if (!playing) {
      setLevels({ bass: 0, mid: 0, high: 0 });
      return;
    }
    const id = window.setInterval(() => {
      setLevels(engine.getBands() ?? { bass: 0, mid: 0, high: 0 });
    }, 110);
    return () => window.clearInterval(id);
  }, [engine, playing]);

  const rows = [
    ['BASS', 'bass'],
    ['MID', 'mid'],
    ['HIGH', 'high'],
  ] as const;

  return (
    <div className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 flex-col gap-1">
      {rows.map(([label, key]) => (
        <div key={key} className="flex items-center justify-end gap-1">
          <span className="font-mono text-[6px] uppercase tracking-[0.1em] text-zinc-600">
            {label}
          </span>
          <span
            role="meter"
            aria-label={`${label} band level`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(levels[key] * 100)}
            className="h-1 w-8 overflow-hidden rounded-full bg-white/10"
          >
            <span
              className="block h-full rounded-full transition-[width] duration-100"
              style={{
                width: `${Math.round(levels[key] * 100)}%`,
                background: accent,
                opacity: 0.85,
              }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Bass shockwave rings + note rings, drawn in the active skin's shape. */
function drawRings(f: Frame, cx: number, cy: number, shape: 'ellipse' | 'circle'): void {
  const { ctx } = f;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const ring of f.rings) {
    if (ring.life <= 0) continue;
    const alpha = ring.life * (ring.tone === 'bass' ? 0.4 : 0.24) * ring.strength;
    ctx.strokeStyle =
      ring.tone === 'bass' ? rgba(f.accent, alpha) : `rgba(255,255,255,${Math.max(0, alpha)})`;
    ctx.lineWidth = ring.tone === 'bass' ? 2.4 : 1.1;
    ctx.beginPath();
    if (shape === 'ellipse') {
      ctx.ellipse(cx, cy, ring.radius * 1.5, ring.radius * 0.55, 0, 0, TAU);
    } else {
      ctx.arc(cx, cy, ring.radius, 0, TAU);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * Phonk — Redline Carbon: radial bass shockwave
 * ------------------------------------------------------------------ */

function drawShockwave(f: Frame): void {
  const { ctx, w, h } = f;
  const centerX = w / 2;
  const centerY = h * 0.62;

  const backdrop = ctx.createRadialGradient(
    centerX,
    centerY,
    0,
    centerX,
    centerY,
    Math.max(w, h) * (0.55 + f.bass * 0.3),
  );
  backdrop.addColorStop(0, rgba(f.accent, 0.1 + f.bass * 0.28));
  backdrop.addColorStop(0.45, rgba(f.accent, 0.035 + f.bass * 0.08));
  backdrop.addColorStop(1, 'rgba(4, 5, 9, 0)');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let line = 1; line <= 5; line += 1) {
    const y = centerY + Math.pow(line / 5, 1.6) * (h - centerY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(centerX, 0);
  ctx.lineTo(centerX, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.stroke();
  ctx.restore();

  const barCount = Math.max(32, Math.min(72, Math.floor(w / 18)));
  const padding = 26;
  const slot = (w - padding * 2) / barCount;
  const spectrum = ctx.createLinearGradient(0, h - 40, 0, h * 0.24);
  spectrum.addColorStop(0, rgba(f.accent, 0.72));
  spectrum.addColorStop(0.55, rgba(f.accent, 0.32));
  spectrum.addColorStop(1, rgba(f.accent, 0.03));
  ctx.fillStyle = spectrum;

  for (let index = 0; index < barCount; index += 1) {
    const t = index / (barCount - 1);
    const bin = Math.floor(Math.pow(t, 2.4) * 460) + 1;
    const value = f.bins ? (f.bins[Math.min(f.bins.length - 1, bin)] ?? 0) / 255 : 0;
    const barHeight = Math.max(1.5, Math.pow(value, 1.35) * h * 0.52);
    const barWidth = Math.max(2, slot * 0.55);
    const x = padding + index * slot + (slot - barWidth) / 2;
    ctx.fillRect(x, h - 42 - barHeight, barWidth, barHeight);
  }

  const coreRadius = 14 + f.bass * 66;
  const core = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, coreRadius * 2.2);
  core.addColorStop(0, rgba(f.accent, 0.5 + f.bass * 0.35));
  core.addColorStop(0.35, rgba(f.accent, 0.16));
  core.addColorStop(1, rgba(f.accent, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(centerX, centerY, coreRadius * 2.2, 0, TAU);
  ctx.fill();

  drawRings(f, centerX, centerY, 'ellipse');
  drawStepStrip(f);
}

/* ------------------------------------------------------------------ *
 * Lo-Fi — Warm Sampler: circular vinyl / tape oscilloscope
 * ------------------------------------------------------------------ */

function drawTape(f: Frame): void {
  const { ctx, w, h } = f;
  const cx = w / 2;
  const cy = h * 0.49;
  const radius = Math.min(w * 0.27, h * 0.33);

  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.72);
  glow.addColorStop(0, rgba(f.accent, 0.16 + f.bass * 0.2));
  glow.addColorStop(0.5, rgba(f.accent, 0.05));
  glow.addColorStop(1, 'rgba(10, 9, 8, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Platter
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.09, 0, TAU);
  ctx.fillStyle = 'rgba(22, 20, 17, 0.92)';
  ctx.fill();
  ctx.strokeStyle = rgba(f.accent, 0.24);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Disc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  const disc = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius);
  disc.addColorStop(0, '#1a1712');
  disc.addColorStop(1, '#0a0908');
  ctx.fillStyle = disc;
  ctx.fill();

  // Grooves rotate with the disc.
  for (let groove = 1; groove <= 10; groove += 1) {
    const r = radius * (0.36 + groove * 0.058);
    ctx.beginPath();
    ctx.arc(cx, cy, r, f.spin + groove * 0.11, f.spin + groove * 0.11 + Math.PI * 1.7);
    ctx.strokeStyle = `rgba(237, 232, 223, ${0.05 + (groove % 3) * 0.022})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Rotation sheen
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.7, f.spin * 1.6, f.spin * 1.6 + 0.6);
  ctx.strokeStyle = rgba(f.accent, 0.14 + f.bass * 0.22);
  ctx.lineWidth = radius * 0.5;
  ctx.stroke();
  ctx.restore();

  // Label + spindle
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.28, 0, TAU);
  ctx.fillStyle = '#1d1a15';
  ctx.fill();
  ctx.strokeStyle = rgba(f.accent, 0.55);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2.5, radius * 0.055), 0, TAU);
  ctx.fillStyle = rgba(f.accent, 0.9);
  ctx.fill();

  drawRings(f, cx, cy, 'circle');

  // Circular spectroscope riding the outside of the disc.
  const points = 96;
  ctx.save();
  ctx.beginPath();
  for (let index = 0; index <= points; index += 1) {
    const t = index / points;
    const angle = t * TAU - Math.PI / 2;
    const value = f.bins
      ? (f.bins[Math.min(f.bins.length - 1, 2 + Math.floor(Math.pow(t, 1.5) * 260))] ?? 0) / 255
      : 0;
    const r = radius * 1.14 + value * radius * 0.26 + f.bass * radius * 0.06;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r * 0.94;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.strokeStyle = rgba(f.accent, 0.62);
  ctx.lineWidth = 1.6;
  ctx.shadowColor = rgba(f.accent, 0.7);
  ctx.shadowBlur = 14;
  ctx.stroke();
  ctx.restore();

  // Two amber VU ribbons in the corner.
  const meterWidth = Math.min(118, w * 0.16);
  const meterY = h - 44;
  const levels = [f.bass * 1.6, f.mid * 2.2];
  for (let index = 0; index < 2; index += 1) {
    const x = 18 + index * (meterWidth + 12);
    ctx.fillStyle = 'rgba(237, 232, 223, 0.07)';
    ctx.fillRect(x, meterY, meterWidth, 4);
    const level = Math.min(1, Math.max(0, levels[index] ?? 0));
    const grad = ctx.createLinearGradient(x, 0, x + meterWidth, 0);
    grad.addColorStop(0, rgba(f.accent, 0.85));
    grad.addColorStop(0.75, rgba(f.alt, 0.9));
    grad.addColorStop(1, 'rgba(193, 18, 31, 0.9)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, meterY, meterWidth * level, 4);
  }

  drawStepStrip(f);
}

/* ------------------------------------------------------------------ *
 * Synthwave — Cyber-Analog: CRT perspective grid
 * ------------------------------------------------------------------ */

function drawGrid(f: Frame): void {
  const { ctx, w, h } = f;
  const horizon = h * 0.54;
  const cx = w / 2;

  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#090b1a');
  sky.addColorStop(0.68, '#101033');
  sky.addColorStop(1, '#1b0f3a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon);

  const sun = ctx.createRadialGradient(cx, horizon * 0.7, 0, cx, horizon * 0.7, h * 0.36);
  sun.addColorStop(0, rgba(f.alt, 0.5 + f.bass * 0.22));
  sun.addColorStop(0.5, rgba(f.alt, 0.14));
  sun.addColorStop(1, 'rgba(9, 11, 26, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, horizon);

  // Skyline spectrum standing on the horizon.
  const barCount = Math.max(28, Math.min(64, Math.floor(w / 20)));
  const slot = w / barCount;
  const skyline = ctx.createLinearGradient(0, horizon * 0.4, 0, horizon);
  skyline.addColorStop(0, rgba(f.alt, 0.85));
  skyline.addColorStop(1, rgba(f.accent, 0.55));
  ctx.fillStyle = skyline;

  for (let index = 0; index < barCount; index += 1) {
    const t = index / (barCount - 1);
    const bin = Math.floor(Math.pow(t, 2.2) * 420) + 1;
    const value = f.bins ? (f.bins[Math.min(f.bins.length - 1, bin)] ?? 0) / 255 : 0;
    const barHeight = Math.pow(value, 1.3) * horizon * 0.6;
    const barWidth = Math.max(2, slot * 0.62);
    ctx.fillRect(index * slot + (slot - barWidth) / 2, horizon - barHeight, barWidth, barHeight);
  }

  // Ground
  const ground = ctx.createLinearGradient(0, horizon, 0, h);
  ground.addColorStop(0, '#150c30');
  ground.addColorStop(1, '#04050d');
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, w, h - horizon);

  // Horizon bloom
  ctx.save();
  ctx.shadowColor = rgba(f.accent, 0.95);
  ctx.shadowBlur = 26;
  ctx.fillStyle = rgba(f.accent, 0.7);
  ctx.fillRect(0, horizon - 1, w, 2);
  ctx.restore();

  // Perspective rails
  ctx.strokeStyle = rgba(f.accent, 0.26);
  ctx.lineWidth = 1;
  for (let index = -10; index <= 10; index += 1) {
    ctx.beginPath();
    ctx.moveTo(cx + index * w * 0.035, horizon);
    ctx.lineTo(cx + index * w * 0.42, h);
    ctx.stroke();
  }

  // Horizontals scroll toward the viewer.
  for (let line = 0; line < 14; line += 1) {
    const t = (line / 14 + f.scroll) % 1;
    const y = horizon + Math.pow(t, 2.3) * (h - horizon);
    ctx.strokeStyle = rgba(f.accent, 0.05 + t * 0.34);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  drawRings(f, cx, horizon, 'ellipse');
  drawStepStrip(f);
}

/**
 * v3.3 — the director's light for the 2D canvas.
 *
 * The 3D stage gets a camera and real lights; the canvas gets a bloom halo
 * around the centre and a full-frame flash on each strobe. Both read the same
 * direction, so the two stages agree on the block that plays.
 */
function paintDirector(f: Frame, paint: DirectorPaint): void {
  const { ctx, w, h } = f;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const centerX = w / 2;
  const centerY = h * 0.56;
  const radius = Math.max(w, h) * (0.5 + paint.bloom * 0.45);
  const glow = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
  glow.addColorStop(0, rgba(f.accent, 0.05 + paint.bloom * 0.22));
  glow.addColorStop(0.55, rgba(f.accent, 0.02 + paint.bloom * 0.07));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  if (paint.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${(0.07 + paint.bloom * 0.13) * paint.flash})`;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();
}

const DRAWERS: Record<StageStyle, (f: Frame) => void> = {
  shockwave: drawShockwave,
  tape: drawTape,
  grid: drawGrid,
};

export function VisualStage({
  engine,
  playing,
  bpm,
  scaleLabel,
  sectionName,
  step,
  stepsPerBar,
  beatsPerBar,
  bar,
  sectionBars,
  totalBars,
  laneActivity,
  agentFeedback,
  agentBusy,
  expanded,
  onToggleExpand,
  motion,
  kickNow,
  noteNow,
  accent,
  accentAlt,
  visualizer,
  title,
  pills,
  project,
  dynamicChannels = [],
  timeSignature = '4/4',
  sectionIndex = 0,
  onPracticeTempo,
}: VisualStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [stageMode, setStageMode] = useState<'2d' | '3d'>('2d');
  const [playAlongOpen, setPlayAlongOpen] = useState(false);
  const [hypeBoost, setHypeBoost] = useState(0);
  const [reaction, setReaction] = useState<{ kind: 'combo' | 'miss'; tier: number; at: number } | null>(
    null,
  );
  const recorderRef = useRef<StageRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recNote, setRecNote] = useState<string | null>(null);

  // v3.3 — the section drives the shot, the lights and the dance.
  const stageSection = project?.sections[sectionIndex] ?? project?.sections[0];
  const direction = stageDirector({
    energy: sectionEnergy(
      stageSection
        ? {
            energy: stageSection.energy,
            filterTargetHz: stageSection.filterTargetHz,
            driveTarget: stageSection.driveTarget,
            activeTrackIds: stageSection.activeTracks,
          }
        : { filterTargetHz: 12_000, driveTarget: 0.5, activeTrackIds: [] },
    ),
    cue: cueForSectionName(sectionName),
    playing,
  });
  // The canvas loops outside React, so it reads the latest direction each frame.
  const directorRef = useRef(direction);
  directorRef.current = direction;

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecSeconds(recorderRef.current?.seconds ?? 0), 250);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(
    () => () => {
      recorderRef.current?.abort();
      recorderRef.current = null;
    },
    [],
  );

  const toggleRecording = async () => {
    if (recording) {
      const recorder = recorderRef.current;
      recorderRef.current = null;
      setRecording(false);
      if (!recorder) return;
      try {
        const blob = await recorder.stop();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = recorderFilename(title);
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setRecNote(`Saved ${(blob.size / 1_048_576).toFixed(1)} MB`);
      } catch (error) {
        setRecNote(error instanceof Error ? error.message : 'The recording failed.');
      }
      return;
    }

    const canvas = wrapRef.current?.querySelector('canvas');
    if (!canvas) {
      setRecNote('No stage picture to record yet.');
      return;
    }
    try {
      const recorder = new StageRecorder();
      recorder.start({
        canvas,
        audioContext: engine.getAudioContext(),
        master: engine.getMasterOutput(),
      });
      recorderRef.current = recorder;
      setRecSeconds(0);
      setRecNote(null);
      setRecording(true);
    } catch (error) {
      setRecNote(error instanceof Error ? error.message : 'The recording failed.');
    }
  };

  useEffect(() => {
    if (!project) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && target.matches('input,select,textarea')) return;
      if (event.key.toLowerCase() === 'g') {
        event.preventDefault();
        setPlayAlongOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project]);
  const live = useRef({
    playing,
    step,
    steps: stepsPerBar,
    beats: beatsPerBar,
    kickNow,
    noteNow,
    accent,
    accentAlt,
    visualizer,
    motion,
  });
  live.current = {
    playing,
    step,
    steps: stepsPerBar,
    beats: beatsPerBar,
    kickNow,
    noteNow,
    accent,
    accentAlt,
    visualizer,
    motion,
  };

  useEffect(() => {
    if (!expanded) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onToggleExpand();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [expanded, onToggleExpand]);

  useEffect(() => {
    if (stageMode !== '2d') return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const context = canvas.getContext('2d');
    if (!context) return;

    let width = 1;
    let height = 1;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const rings: Shockwave[] = [];
    let bassAverage = 0;
    let midAverage = 0;
    let kickHold = 0;
    let noteHold = 0;
    let lastStep = -1;
    let stepPulse = 0;
    let spin = 0;
    let scroll = 0;
    let last = performance.now();
    let frame = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const state = live.current;
      const bins = state.playing ? engine.getAnalyserData() : null;
      const wave = state.playing ? engine.getWaveform() : null;

      let bass = 0;
      let mid = 0;
      if (bins) {
        for (let index = 1; index <= 8; index += 1) bass += bins[index] ?? 0;
        bass /= 8;
        for (let index = 24; index < 180; index += 1) mid += bins[index] ?? 0;
        mid /= 156;
      }

      const bassLevel = bass / 255;
      const midLevel = mid / 255;
      const previousBass = bassAverage;
      const previousMid = midAverage;
      bassAverage += (bassLevel - bassAverage) * (bassLevel > bassAverage ? 0.6 : 0.08);
      midAverage += (midLevel - midAverage) * (midLevel > midAverage ? 0.55 : 0.1);

      kickHold = Math.max(0, kickHold - dt);
      noteHold = Math.max(0, noteHold - dt);

      const animate = state.motion === 'full';
      if (
        animate &&
        state.playing &&
        kickHold <= 0 &&
        bassLevel > 0.12 &&
        bassLevel > previousBass * 1.18 + 0.015
      ) {
        rings.push({ radius: 8, life: 1, strength: Math.min(1, 0.45 + bassLevel * 0.9), tone: 'bass' });
        kickHold = 0.085;
      }
      if (
        animate &&
        state.playing &&
        noteHold <= 0 &&
        midLevel > 0.12 &&
        midLevel > previousMid * 1.2 + 0.02
      ) {
        rings.push({ radius: 6, life: 0.85, strength: Math.min(1, 0.4 + midLevel * 0.8), tone: 'note' });
        noteHold = 0.07;
      }
      if (rings.length > 10) rings.splice(0, rings.length - 10);

      if (state.step !== lastStep) {
        lastStep = state.step;
        stepPulse = state.step >= 0 ? 1 : 0;
        if (animate && state.playing && state.step >= 0) {
          if (state.kickNow) rings.push({ radius: 10, life: 1, strength: 1, tone: 'bass' });
          if (state.noteNow) rings.push({ radius: 8, life: 0.9, strength: 0.75, tone: 'note' });
        }
      }
      stepPulse = Math.max(0, stepPulse - dt * 4);

      spin += dt * 1.35;
      scroll = (scroll + dt * (0.16 + bassAverage * 0.9)) % 1;

      for (const ring of rings) {
        ring.radius += (ring.tone === 'bass' ? 220 : 150) * dt * (1 + bassAverage);
        ring.life -= dt * (ring.tone === 'bass' ? 0.85 : 1.15);
      }
      for (let index = rings.length - 1; index >= 0; index -= 1) {
        if ((rings[index]?.life ?? 0) <= 0) rings.splice(index, 1);
      }

      context.clearRect(0, 0, width, height);

      const scene: Frame = {
        ctx: context,
        w: width,
        h: height,
        accent: state.accent,
        alt: state.accentAlt,
        bins,
        wave,
        bass: bassAverage,
        mid: midAverage,
        spin,
        scroll,
        step: state.step,
        steps: state.steps,
        beats: state.beats,
        playing: state.playing,
        pulse: stepPulse,
        rings,
      };

      // v3.3 — the shot frames the picture, then the bloom and strobe go on top.
      const paint = directorPaint(directorRef.current, now / 1000, state.motion);

      // The skin paints an opaque backdrop, so the trace has to come after it.
      for (const layer of STAGE_PAINT_ORDER) {
        if (layer === 'skin') {
          context.save();
          context.translate(width / 2 + paint.driftX * width, height / 2 + paint.driftY * height);
          context.scale(paint.scale, paint.scale);
          context.translate(-width / 2, -height / 2);
          DRAWERS[state.visualizer](scene);
        } else if (layer === 'trace') {
          drawWaveform(scene);
        } else {
          context.restore();
          paintDirector(scene, paint);
        }
      }

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [engine, stageMode]);

  const stateLabel = agentBusy ? 'Agent working' : playing ? 'Rolling' : 'Standby';
  const stepsInBar = Math.max(1, stepsPerBar);
  const beatsInBar = Math.max(1, beatsPerBar);
  const stepsPerBeat = Math.max(1, stepsInBar / beatsInBar);
  const beat = step >= 0 ? Math.min(beatsInBar, Math.floor(step / stepsPerBeat) + 1) : 0;
  const laneLabel: Record<'drums' | 'bass808' | 'hook' | 'pad', string> = {
    drums: 'DRM',
    bass808: '808',
    hook: 'HOK',
    pad: 'PAD',
  };

  return (
    <div className="space-y-2">
    <div
      ref={wrapRef}
      data-agent-target="stage"
      data-stage-state={agentBusy ? 'agent' : playing ? 'playing' : 'idle'}
      data-stage-mode={stageMode}
      data-stage-skin={visualizer}
      data-stage-paint-order={STAGE_PAINT_ORDER.join('>')}
      data-stage-shot={direction.shot}
      data-stage-strobe={direction.strobeHz}
      data-stage-bloom={direction.bloom}
      className={`deck-skin overflow-hidden border border-white/10 bg-[#05060a] ${
        expanded
          ? 'fixed inset-0 z-50 rounded-none'
          : stageMode === '3d'
            ? 'relative h-[268px] rounded-xl transition-[height] duration-200 sm:h-[328px]'
            : 'relative h-[196px] rounded-xl transition-[height] duration-200 sm:h-[212px]'
      }`}
    >
      {stageMode === '3d' ? (
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-400">
              Loading 3D Club Stage…
            </div>
          }
        >
          <ClubStage3D
            engine={engine}
            playing={playing}
            bpm={bpm}
            sectionName={sectionName}
            step={step}
            stepsPerBar={stepsPerBar}
            bar={bar}
            laneActivity={laneActivity}
            kickNow={kickNow}
            noteNow={noteNow}
            accent={accent}
            accentAlt={accentAlt}
            hypeBoost={hypeBoost}
            motion={motion}
            direction={direction}
            reaction={reaction}
          />
        </Suspense>
      ) : (
        <>
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />
          <BandMeters engine={engine} playing={playing} accent={accent} />
        </>
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ boxShadow: 'inset 0 0 120px 24px rgba(0,0,0,0.6)' }}
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5">
        <div className="flex shrink-0 items-center gap-1">
          <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-black/55 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.16em] text-zinc-400 backdrop-blur">
            <span
              className="h-1 w-1 rounded-full"
              style={{
                background: agentBusy ? '#fbbf24' : playing ? accent : 'rgba(255,255,255,0.25)',
                boxShadow: playing || agentBusy ? `0 0 8px ${agentBusy ? '#fbbf24' : accent}` : undefined,
              }}
            />
            {stateLabel}
          </span>
          {/* v3.3 — the directed shot is visible in both stage modes. */}
          <span
            title={`Stage director · ${direction.temperatureK}K · ${direction.strobeHz}Hz strobe`}
            className="shrink-0 rounded-full border px-2 py-1 font-mono text-[7px] uppercase tracking-[0.14em] backdrop-blur"
            style={{ borderColor: `${accent}55`, background: 'rgba(0,0,0,0.55)', color: '#e4e4e7' }}
          >
            {direction.shotLabel} · {(direction.temperatureK / 1000).toFixed(1)}k
          </span>
        </div>

        <div
          className="flex min-w-0 flex-1 flex-col items-center gap-1"
          aria-live="polite"
        >
          <div
            className="flex max-w-full items-center gap-2 rounded-full border border-white/10 bg-[#07080b]/78 px-3 py-1 backdrop-blur-md"
            style={{ boxShadow: `0 0 30px -20px ${accent}` }}
          >
            <p className="truncate font-mono text-[8px] uppercase tracking-[0.14em] text-zinc-300 sm:text-[9px]">
              {playing
                ? `${sectionName} · ${bpm} BPM · ${scaleLabel}`
                : `${title} · ${bpm} BPM · ${scaleLabel}`}
            </p>
          </div>
          {agentFeedback ? (
            <span
              className="max-w-full truncate rounded-full border px-2.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] backdrop-blur"
              style={{
                borderColor: 'rgba(251,191,36,0.35)',
                background: 'rgba(20,16,7,0.7)',
                color: '#fcd34d',
              }}
            >
              🤖 {agentFeedback}
            </span>
          ) : null}
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void toggleRecording()}
            aria-pressed={recording}
            aria-label="Record stage video"
            title={
              recorderSupported()
                ? 'Record the stage as a WebM video with sound'
                : 'This browser cannot record WebM video'
            }
            disabled={!recorderSupported()}
            className="flex h-6 items-center gap-1 rounded-md border px-1.5 font-mono text-[7px] uppercase tracking-[0.1em] backdrop-blur transition-colors disabled:border-dashed disabled:text-[#a1a1aa]"
            style={{
              borderColor: recording ? '#ff5470aa' : 'rgba(255,255,255,0.1)',
              background: recording ? 'rgba(190,18,60,0.35)' : 'rgba(0,0,0,0.55)',
              color: recording ? '#ffffff' : '#a1a1aa',
            }}
          >
            {recording ? <Square size={9} /> : <span className="h-1.5 w-1.5 rounded-full bg-[#ff5470]" />}
            {recording ? `${Math.floor(recSeconds)}s` : 'REC'}
          </button>
          <button
            type="button"
            onClick={() => setStageMode((m) => (m === '2d' ? '3d' : '2d'))}
            aria-pressed={stageMode === '3d'}
            title="Toggle 3D Club Stage (Three.js + VRM DJ)"
            className="flex h-6 items-center gap-1 rounded-md border px-1.5 font-mono text-[7px] uppercase tracking-[0.1em] backdrop-blur transition-colors"
            style={{
              borderColor: stageMode === '3d' ? `${accent}88` : 'rgba(255,255,255,0.1)',
              background: stageMode === '3d' ? `${accent}22` : 'rgba(0,0,0,0.55)',
              color: stageMode === '3d' ? '#ffffff' : '#a1a1aa',
            }}
          >
            <Box size={10} />
            {stageMode === '3d' ? '3D' : '2D'}
          </button>
          {project ? (
            <button
              type="button"
              onClick={() => setPlayAlongOpen((v) => !v)}
              aria-pressed={playAlongOpen}
              title="Play Along on 6 keys (G)"
              className="flex h-6 items-center gap-1 rounded-md border px-1.5 font-mono text-[7px] uppercase tracking-[0.1em] backdrop-blur transition-colors"
              style={{
                borderColor: playAlongOpen ? `${accent}88` : 'rgba(255,255,255,0.1)',
                background: playAlongOpen ? `${accent}22` : 'rgba(0,0,0,0.55)',
                color: playAlongOpen ? '#ffffff' : '#a1a1aa',
              }}
            >
              <Gamepad2 size={10} />
              Play
            </button>
          ) : null}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-pressed={expanded}
            aria-label={expanded ? 'Exit performance mode' : 'Open performance mode'}
            title={expanded ? 'Exit performance mode (Esc)' : 'Expand to performance mode'}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-black/55 text-zinc-400 backdrop-blur transition-colors hover:text-white"
          >
            {expanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2.5">
        <div className="flex shrink-0 flex-col gap-0.5 font-mono text-[7px] uppercase leading-relaxed tracking-[0.14em] text-zinc-500">
          <span className="text-zinc-300">
            {playing ? `${sectionName} · bar ${bar}/${sectionBars}` : 'position —'}
          </span>
          <span>
            {playing
              ? `beat ${beat}/${beatsInBar} · step ${String(Math.max(0, step) + 1).padStart(2, '0')}/${stepsInBar} · ${totalBars} bars`
              : `${totalBars} bars · ready`}
          </span>
        </div>

        <div className="flex min-w-0 flex-col items-center gap-1">
          {pills.map((pill) => (
            <span
              key={pill.id}
              className="max-w-full truncate rounded-full border px-2.5 py-0.5 text-center font-mono text-[8px] leading-snug tracking-[0.05em] backdrop-blur-md"
              style={{
                borderColor:
                  pill.tone === 'warn'
                    ? 'rgba(216,163,74,0.45)'
                    : pill.tone === 'success'
                      ? 'rgba(101,201,139,0.45)'
                      : `${accent}55`,
                color:
                  pill.tone === 'success'
                    ? 'var(--color-ok)'
                    : pill.tone === 'warn'
                      ? 'var(--color-warn)'
                      : '#e4e4e7',
                background: 'rgba(7,8,11,0.82)',
                boxShadow: `0 0 24px -16px ${accent}`,
              }}
            >
              {pill.message}
            </span>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {(Object.keys(laneLabel) as Array<keyof typeof laneLabel>).map((lane) => {
            const on = playing && laneActivity[lane];
            return (
              <span
                key={lane}
                title={`${lane} · ${on ? 'active' : 'silent'}`}
                className="flex items-center gap-1 rounded-sm border px-1 py-0.5 font-mono text-[6px] uppercase tracking-[0.08em]"
                style={{
                  borderColor: on ? `${accent}88` : 'rgba(255,255,255,0.1)',
                  background: on ? `${accent}22` : 'rgba(0,0,0,0.4)',
                  color: on ? '#fff' : 'rgba(255,255,255,0.35)',
                }}
              >
                <span
                  className="h-1 w-1 rounded-full"
                  style={{ background: on ? accent : 'rgba(255,255,255,0.2)' }}
                />
                {laneLabel[lane]}
              </span>
            );
          })}
        </div>
      </div>
    </div>
    {recNote ? (
      <p
        role="status"
        className="px-1 font-mono text-[8px] uppercase tracking-[0.1em] text-zinc-400"
      >
        {recNote}
      </p>
    ) : null}
    {playAlongOpen && project ? (
      <PlayAlongGame
        engine={engine}
        project={project}
        dynamicChannels={dynamicChannels}
        timeSignature={timeSignature}
        playing={playing}
        step={step}
        bar={bar}
        sectionIndex={sectionIndex}
        bpm={bpm}
        onPracticeTempo={onPracticeTempo}
        accent={accent}
        onHypeChange={setHypeBoost}
        onJudge={(kind, tier) => setReaction({ kind, tier, at: Date.now() })}
        onClose={() => setPlayAlongOpen(false)}
      />
    ) : null}
    </div>
  );
}
