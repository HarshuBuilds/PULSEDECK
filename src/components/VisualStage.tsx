import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Gamepad2, Maximize2, Minimize2, Square } from 'lucide-react';
import type { AudioEngine, TrackMix } from '../audio/AudioEngine';
import type { StageStyle } from '../dna/sonicDna';
import { computeLaneActivity, useEnginePlayhead } from '../hooks/useEnginePlayhead';
import { isModalDialogOpen } from '../hooks/useStudioShortcuts';
import {
  cueForSectionName,
  directorPaint,
  sectionEnergy,
  stageDirector,
} from '../stage/stageDirector';
import { StageRecorder, recorderFilename, recorderSupported } from '../stage/stageRecorder';
import {
  createStageMotionState,
  drawStageSkin,
  drawWaveform,
  paintDirector,
  stepStageMotion,
  type Shockwave,
  type StageFrame,
} from '../stage/stageVisualizers';
import type { NarrationTone, PersonaId, SongProject } from '../types/studio';
import type { TimeSignature, TrackChannel } from '../types/universal';

const ClubStage3D = lazy(() => import('./ClubStage3D'));
const PlayAlongGame = lazy(() =>
  import('./PlayAlongGame').then((m) => ({ default: m.PlayAlongGame })),
);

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
  /** Active studio theme persona so all 6 skins render their own signature 2D stage. */
  persona?: PersonaId;
  title: string;
  /** Agent narration pills, newest last. */
  pills: StagePill[];
  /** Optional full song context for the Play-Along rhythm game & 3D LED wall. */
  project?: SongProject;
  trackMix?: TrackMix;
  dynamicChannels?: TrackChannel[];
  timeSignature?: TimeSignature;
  sectionIndex?: number;
  /** v3.10 — play-along practice tempo, restored when the game closes. */
  onPracticeTempo?: (bpm: number) => void;
}

/**
 * v3.4 — the only paint order the 2D stage uses. The skin paints the opaque
 * backdrop first, the oscilloscope trace goes on top of it, and the director's
 * bloom and strobe go last. The stage element reports this list, so the
 * headless visual suite checks the order the canvas really draws in.
 */
export const STAGE_PAINT_ORDER = ['skin', 'trace', 'director'] as const;

const FALLBACK_PERSONA: Record<StageStyle, PersonaId> = {
  shockwave: 'phonk',
  tape: 'lofi',
  grid: 'synthwave',
};

/** One control tier for the stage HUD: 32px, ghost until hovered. */
const HUD_BUTTON =
  'flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-control px-2 text-ink-2 transition-colors hover:bg-surface-raised hover:text-ink-1 disabled:text-ink-3/60 disabled:hover:bg-transparent';

/** The three master band meters, read from the master FFT while playing. */
function BandMeters({ engine, playing }: { engine: AudioEngine; playing: boolean }) {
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
    ['Low', 'bass'],
    ['Mid', 'mid'],
    ['High', 'high'],
  ] as const;

  return (
    <div className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 flex-col gap-2 sm:flex">
      {rows.map(([label, key]) => {
        const pct = Math.round(levels[key] * 100);
        return (
          <div key={key} className="flex items-center justify-end gap-2">
            <span className="text-label uppercase text-ink-3">{label}</span>
            <span
              role="meter"
              aria-label={`${label} band level`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="h-[3px] w-14 overflow-hidden rounded-full bg-ink-1/12"
            >
              <span
                className="block h-full rounded-full bg-accent transition-[width] duration-100"
                style={{ width: `${pct}%`, opacity: 0.85 }}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}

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
  persona,
  title,
  pills,
  project,
  trackMix,
  dynamicChannels = [],
  timeSignature = '4/4',
  sectionIndex = 0,
  onPracticeTempo,
}: VisualStageProps) {
  const playhead = useEnginePlayhead(engine);
  const livePlaying = playhead.playing || playing;
  const liveStep = playhead.step >= 0 ? playhead.step : step;
  const liveBar = playhead.bar || bar;
  const liveSectionIndex = playhead.playing ? playhead.sectionIndex : sectionIndex;
  const liveSectionName = playhead.sectionName || sectionName;
  const liveSectionBars = playhead.sectionBars || sectionBars;
  const liveTotalBars = playhead.totalBars || totalBars;
  const liveBpm = playhead.bpm || bpm;
  const liveStepsPerBar = playhead.stepsPerBar || stepsPerBar;

  const computedActivity =
    project && trackMix
      ? computeLaneActivity(project, trackMix, liveStep, liveSectionIndex, livePlaying)
      : null;
  const liveLaneActivity = computedActivity?.laneActivity ?? laneActivity;
  const liveKickNow = computedActivity?.kickNow ?? kickNow;
  const liveNoteNow = computedActivity?.noteNow ?? noteNow;

  const activePersona = persona ?? FALLBACK_PERSONA[visualizer];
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
  /** Performance mode hides its chrome; any pointer move or key wakes it. */
  const [chromeAwake, setChromeAwake] = useState(true);
  const chromeTimerRef = useRef<number | null>(null);

  // v3.3 — the section drives the shot, the lights and the dance.
  const stageSection = project?.sections[liveSectionIndex] ?? project?.sections[0];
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
    cue: cueForSectionName(liveSectionName),
    playing: livePlaying,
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

  // Performance mode: chrome fades out while the music is the only thing moving.
  useEffect(() => {
    if (chromeTimerRef.current !== null) window.clearTimeout(chromeTimerRef.current);
    if (!expanded) {
      setChromeAwake(true);
      return;
    }
    setChromeAwake(true);
    chromeTimerRef.current = window.setTimeout(() => setChromeAwake(false), 2600);
    return () => {
      if (chromeTimerRef.current !== null) window.clearTimeout(chromeTimerRef.current);
    };
  }, [expanded]);

  const wakeChrome = () => {
    if (!expanded) return;
    setChromeAwake(true);
    if (chromeTimerRef.current !== null) window.clearTimeout(chromeTimerRef.current);
    chromeTimerRef.current = window.setTimeout(() => setChromeAwake(false), 2600);
  };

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
      if (isModalDialogOpen()) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.matches('input,select,textarea'))) return;
      if (event.key.toLowerCase() === 'g') {
        event.preventDefault();
        setPlayAlongOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project]);

  const live = useRef({
    playing: livePlaying,
    step: liveStep,
    steps: liveStepsPerBar,
    beats: beatsPerBar,
    kickNow: liveKickNow,
    noteNow: liveNoteNow,
    accent,
    accentAlt,
    visualizer,
    persona: activePersona,
    motion,
  });
  live.current = {
    playing: livePlaying,
    step: liveStep,
    steps: liveStepsPerBar,
    beats: beatsPerBar,
    kickNow: liveKickNow,
    noteNow: liveNoteNow,
    accent,
    accentAlt,
    visualizer,
    persona: activePersona,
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
    const motionState = createStageMotionState();
    let bassAverage = 0;
    let midAverage = 0;
    let highAverage = 0;
    let kickHold = 0;
    let noteHold = 0;
    let lastStep = -1;
    let stepPulse = 0;
    let last = performance.now();
    let frame = 0;
    let disposed = false;
    let isVisible = true;

    const schedule = () => {
      if (disposed || frame !== 0) return;
      if ((typeof document !== 'undefined' && document.hidden) || !isVisible) return;
      frame = requestAnimationFrame(draw);
    };

    const draw = (now: number) => {
      frame = 0;
      if (disposed) return;
      if ((typeof document !== 'undefined' && document.hidden) || !isVisible) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const state = live.current;
      const bins = state.playing ? engine.getAnalyserData() : null;
      const wave = state.playing ? engine.getWaveform() : null;

      let bass = 0;
      let mid = 0;
      let high = 0;
      if (bins) {
        for (let index = 1; index <= 8; index += 1) bass += bins[index] ?? 0;
        bass /= 8;
        for (let index = 24; index < 180; index += 1) mid += bins[index] ?? 0;
        mid /= 156;
        for (let index = 180; index < Math.min(bins.length, 380); index += 1) {
          high += bins[index] ?? 0;
        }
        high /= Math.max(1, Math.min(bins.length, 380) - 180);
      }

      const bassLevel = bass / 255;
      const midLevel = mid / 255;
      const highLevel = high / 255;
      const previousBass = bassAverage;
      const previousMid = midAverage;
      bassAverage += (bassLevel - bassAverage) * (bassLevel > bassAverage ? 0.6 : 0.08);
      midAverage += (midLevel - midAverage) * (midLevel > midAverage ? 0.55 : 0.1);
      highAverage += (highLevel - highAverage) * (highLevel > highAverage ? 0.5 : 0.12);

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
        rings.push({ radius: 10, life: 1, strength: Math.min(1, 0.45 + bassLevel * 0.9), tone: 'bass' });
        kickHold = 0.085;
      }
      if (
        animate &&
        state.playing &&
        noteHold <= 0 &&
        midLevel > 0.12 &&
        midLevel > previousMid * 1.2 + 0.02
      ) {
        rings.push({ radius: 8, life: 0.85, strength: Math.min(1, 0.4 + midLevel * 0.8), tone: 'note' });
        noteHold = 0.07;
      }
      if (rings.length > 10) rings.splice(0, rings.length - 10);

      if (state.step !== lastStep) {
        lastStep = state.step;
        stepPulse = state.step >= 0 ? 1 : 0;
        if (animate && state.playing && state.step >= 0) {
          if (state.kickNow) rings.push({ radius: 12, life: 1, strength: 1, tone: 'bass' });
          if (state.noteNow) rings.push({ radius: 8, life: 0.9, strength: 0.75, tone: 'note' });
        }
      }
      stepPulse = Math.max(0, stepPulse - dt * 4);

      stepStageMotion(motionState, {
        bins,
        bass: bassAverage,
        mid: midAverage,
        playing: state.playing,
        animate,
        dt,
      });

      for (const ring of rings) {
        ring.radius += (ring.tone === 'bass' ? 190 : 135) * dt * (1 + bassAverage * 0.65);
        ring.life -= dt * (ring.tone === 'bass' ? 0.9 : 1.15);
      }
      for (let index = rings.length - 1; index >= 0; index -= 1) {
        if ((rings[index]?.life ?? 0) <= 0) rings.splice(index, 1);
      }

      context.clearRect(0, 0, width, height);

      const scene: StageFrame = {
        ctx: context,
        w: width,
        h: height,
        persona: state.persona,
        visualizer: state.visualizer,
        accent: state.accent,
        alt: state.accentAlt,
        bins,
        wave,
        bass: bassAverage,
        mid: midAverage,
        high: highAverage,
        motion: motionState,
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
          drawStageSkin(scene);
        } else if (layer === 'trace') {
          drawWaveform(scene);
        } else {
          context.restore();
          paintDirector(scene, paint);
        }
      }

      schedule();
    };

    const onVisibility = () => {
      if (!document.hidden && isVisible) {
        last = performance.now();
        schedule();
      }
    };
    document?.addEventListener('visibilitychange', onVisibility);

    const io =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            const visible = entries[0]?.isIntersecting ?? true;
            isVisible = visible;
            if (visible && !document.hidden) {
              last = performance.now();
              schedule();
            }
          })
        : null;
    io?.observe(wrap);

    schedule();

    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      document?.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
      observer.disconnect();
    };
  }, [engine, stageMode]);

  const stateWord = agentBusy ? 'Agent working' : livePlaying ? 'Rolling' : 'Standing by';
  const stepsInBar = Math.max(1, liveStepsPerBar);
  const beatsInBar = Math.max(1, beatsPerBar);
  const stepsPerBeat = Math.max(1, stepsInBar / beatsInBar);
  const beat = liveStep >= 0 ? Math.min(beatsInBar, Math.floor(liveStep / stepsPerBeat) + 1) : 0;
  const laneLabel: Record<'drums' | 'bass808' | 'hook' | 'pad', string> = {
    drums: 'Drums',
    bass808: '808',
    hook: 'Hook',
    pad: 'Pad',
  };
  const laneLamp: Record<'drums' | 'bass808' | 'hook' | 'pad', string> = {
    drums: 'var(--ch-drums)',
    bass808: 'var(--ch-bass)',
    hook: 'var(--ch-hook)',
    pad: 'var(--ch-pad)',
  };
  const recordingClock = `${Math.floor(recSeconds / 60)}:${String(Math.floor(recSeconds % 60)).padStart(2, '0')}`;
  // In performance mode the chrome sleeps; the artwork is the interface.
  const chromeDim = expanded && !chromeAwake;

  return (
    <div className="space-y-2">
      <div
        ref={wrapRef}
        data-agent-target="stage"
        data-stage-state={agentBusy ? 'agent' : livePlaying ? 'playing' : 'idle'}
        data-stage-mode={stageMode}
        data-stage-skin={visualizer}
        data-stage-persona={activePersona}
        data-stage-paint-order={STAGE_PAINT_ORDER.join('>')}
        data-stage-shot={direction.shot}
        data-stage-strobe={direction.strobeHz}
        data-stage-bloom={direction.bloom}
        data-stage-expanded={expanded ? 'true' : 'false'}
        onPointerMove={wakeChrome}
        onPointerDown={wakeChrome}
        onKeyDown={wakeChrome}
        onFocusCapture={wakeChrome}
        className={`deck-skin deck-panel overflow-hidden bg-surface-well ${
          expanded
            ? 'fixed inset-0 z-50 rounded-none'
            : 'relative aspect-[16/10] rounded-panel sm:aspect-[2.4/1]'
        }`}
      >
        {stageMode === '3d' ? (
          <Suspense
            fallback={
              <div className="flex h-full w-full items-center justify-center bg-surface-well">
                <p className="text-sm text-ink-3">Loading the club…</p>
              </div>
            }
          >
            <ClubStage3D
              engine={engine}
              playing={livePlaying}
              bpm={liveBpm}
              sectionName={liveSectionName}
              step={liveStep}
              stepsPerBar={liveStepsPerBar}
              bar={liveBar}
              laneActivity={liveLaneActivity}
              kickNow={liveKickNow}
              noteNow={liveNoteNow}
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
            {livePlaying ? <BandMeters engine={engine} playing={livePlaying} /> : null}
          </>
        )}

        {/* The one lit surface: a single accent wash behind the picture, never above it. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(85% 55% at 50% 112%, var(--stage-wash), transparent 72%)',
            opacity: livePlaying ? 1 : 0.55,
            transition: 'opacity var(--duration-sheet) var(--ease-standard)',
          }}
        />
        {/* Measured edge vignette so the HUD stays legible over any skin. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ boxShadow: 'inset 0 0 120px 24px rgba(0,0,0,0.55)' }}
        />

        {/* Resting composition — the booth at rest still says what is loaded. */}
        {!livePlaying && !agentBusy ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <div
              aria-hidden
              className="absolute inset-x-6 top-1/2 h-32 -translate-y-1/2"
              style={{
                background: 'radial-gradient(closest-side, rgba(0,0,0,0.6), transparent)',
              }}
            />
            <p className="pd-display relative max-w-full truncate">{title}</p>
            <p className="relative text-num text-ink-2">
              {liveBpm} BPM · {scaleLabel} · {liveTotalBars} bars
            </p>
          </div>
        ) : null}

        {/* Top HUD: a status word on the left, the transport of the show on the right. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`pd-lamp ${agentBusy ? 'pd-lamp-warn' : livePlaying ? 'pd-lamp-live' : ''}`}
            />
            <span className="text-sm font-medium whitespace-nowrap text-ink-1">{stateWord}</span>
            <span
              title={`Stage director · ${direction.temperatureK}K · ${direction.strobeHz}Hz strobe`}
              className="hidden text-num text-ink-3 sm:inline"
            >
              {direction.shotLabel} · {(direction.temperatureK / 1000).toFixed(1)}k
            </span>
          </div>

          <p className="hidden min-w-0 flex-1 truncate pt-0.5 text-center text-sm font-medium text-ink-1 md:block">
            {livePlaying ? `${liveSectionName} · ${liveBpm} BPM · ${scaleLabel}` : ''}
          </p>

          <div
            className={`pointer-events-auto flex shrink-0 items-center gap-1 ${
              chromeDim ? 'opacity-25' : 'opacity-100'
            } ${expanded ? 'transition-opacity duration-500' : ''}`}
          >
            <button
              type="button"
              onClick={() => setStageMode((m) => (m === '2d' ? '3d' : '2d'))}
              aria-pressed={stageMode === '3d'}
              aria-label={`Stage view: ${stageMode === '3d' ? '3D' : '2D'}`}
              title="Toggle 3D Club Stage (Three.js + VRM DJ)"
              className="flex h-8 items-center rounded-control border border-hairline bg-surface-panel/80 p-0.5 text-num font-medium backdrop-blur-sm"
            >
              {(['2d', '3d'] as const).map((mode) => (
                <span
                  key={mode}
                  className={`flex h-7 items-center rounded-tag px-2 uppercase tracking-[0.08em] transition-colors ${
                    stageMode === mode ? 'bg-surface-raised text-ink-1' : 'text-ink-3'
                  }`}
                >
                  {mode}
                </span>
              ))}
            </button>
            {project ? (
              <button
                type="button"
                onClick={() => setPlayAlongOpen((v) => !v)}
                aria-pressed={playAlongOpen}
                aria-label="Play along"
                title="Play Along on 6 keys (G)"
                className={`${HUD_BUTTON} ${playAlongOpen ? 'bg-surface-raised text-ink-1' : ''}`}
              >
                <Gamepad2 size={16} strokeWidth={1.75} />
              </button>
            ) : null}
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
              className={`${HUD_BUTTON} ${recording ? 'text-danger' : ''}`}
            >
              {recording ? (
                <>
                  <Square size={10} fill="currentColor" />
                  <span className="text-num tabular-nums">{recordingClock}</span>
                </>
              ) : (
                <span className="h-2 w-2 rounded-full bg-danger" />
              )}
            </button>
            <button
              type="button"
              onClick={onToggleExpand}
              aria-pressed={expanded}
              aria-label={expanded ? 'Exit performance mode' : 'Open performance mode'}
              title={expanded ? 'Exit performance mode (Esc)' : 'Expand to performance mode'}
              className={HUD_BUTTON}
            >
              {expanded ? (
                <Minimize2 size={16} strokeWidth={1.75} />
              ) : (
                <Maximize2 size={16} strokeWidth={1.75} />
              )}
            </button>
          </div>
        </div>

        {/* Bottom HUD: where the playhead is, what the agent said, which lanes are live. */}
        {expanded ? null : (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3">
            <div className="flex max-w-[55%] min-w-0 shrink-0 flex-col gap-0.5 sm:max-w-[40%]">
              <span className="truncate text-sm font-medium text-ink-1">
                {livePlaying ? `${liveSectionName} · bar ${liveBar}/${liveSectionBars}` : title}
              </span>
              <span className="truncate text-num tabular-nums text-ink-2">
                {livePlaying
                  ? `beat ${beat}/${beatsInBar} · step ${String(Math.max(0, liveStep) + 1).padStart(2, '0')}/${stepsInBar} · ${liveTotalBars} bars`
                  : `${liveTotalBars} bars · ready`}
              </span>
            </div>

            <div className="flex min-w-[8rem] flex-1 flex-col items-center gap-1">
              {pills.map((pill) => (
                <span
                  key={pill.id}
                  className="flex max-w-full items-center gap-1.5 truncate text-sm font-medium text-ink-1"
                >
                  <span
                    className={`pd-lamp ${
                      pill.tone === 'warn'
                        ? 'pd-lamp-warn'
                        : pill.tone === 'success'
                          ? 'pd-lamp-live'
                          : ''
                    }`}
                  />
                  {pill.message}
                </span>
              ))}
              {agentFeedback ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="flex max-w-full items-center gap-1.5 truncate text-sm font-medium text-ink-1"
                >
                  <span className="pd-lamp pd-lamp-warn" />
                  {agentFeedback}
                </span>
              ) : null}
            </div>

            <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
              {(Object.keys(laneLabel) as Array<keyof typeof laneLabel>).map((lane) => {
                const on = livePlaying && liveLaneActivity[lane];
                return (
                  <span
                    key={lane}
                    title={`${laneLabel[lane]} · ${on ? 'sounding' : 'silent'}`}
                    className={`flex items-center gap-1.5 text-label uppercase ${on ? 'text-ink-1' : 'text-ink-3'}`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full transition-opacity"
                      style={{
                        background: laneLamp[lane],
                        opacity: on ? 1 : 0.35,
                      }}
                    />
                    {laneLabel[lane]}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {recNote ? (
        <p role="status" className="px-1 text-sm text-ink-2">
          {recNote}
        </p>
      ) : null}

      {playAlongOpen && project ? (
        <Suspense fallback={null}>
          <PlayAlongGame
            engine={engine}
            project={project}
            dynamicChannels={dynamicChannels}
            timeSignature={timeSignature}
            playing={livePlaying}
            step={liveStep}
            bar={liveBar}
            sectionIndex={liveSectionIndex}
            bpm={liveBpm}
            onPracticeTempo={onPracticeTempo}
            accent={accent}
            onHypeChange={setHypeBoost}
            onJudge={(kind, tier) => setReaction({ kind, tier, at: Date.now() })}
            onClose={() => setPlayAlongOpen(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
