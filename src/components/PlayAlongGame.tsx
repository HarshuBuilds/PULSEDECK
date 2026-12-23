import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import { stepDurationSec } from '../music/groove';
import { requestMidiAccess } from '../audio/liveInput';
import {
  COMBO_TIERS,
  HIT_POINTS,
  RHYTHM_DIFFICULTIES,
  RHYTHM_DIFFICULTY_ORDER,
  RHYTHM_KEYS,
  buildRhythmBarChart,
  hitWindowsFor,
  judgeHitDelta,
  scaleLaneLabels,
  tierForCombo,
  type HitGrade,
  type RhythmDifficulty,
} from '../game/rhythmChart';
import {
  RhythmScoreboard,
  formatAccuracy,
  formatScore,
  rhythmSongKey,
} from '../game/rhythmScores';
import type { SongProject } from '../types/studio';
import { stepsPerBar as stepsInMeter, type TimeSignature, type TrackChannel } from '../types/universal';

interface LiveNote {
  id: string;
  timeSec: number;
  lane: number;
  state: HitGrade | 'miss' | null;
  judgedAt: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  col: string;
  size: number;
}

interface Ring {
  x: number;
  y: number;
  r: number;
  life: number;
  col: string;
  grow: number;
}

/** The handful of theme colours the canvas paints with. */
interface StagePalette {
  ink1: string;
  ink2: string;
  ink3: string;
  hairline: string;
  live: string;
  warn: string;
  danger: string;
}

const FALLBACK_PALETTE: StagePalette = {
  ink1: '#f2f3f7',
  ink2: '#a8adba',
  ink3: '#7b818f',
  hairline: '#21242c',
  live: '#3ddc97',
  warn: '#e5b04f',
  danger: '#ff5d52',
};

/**
 * Canvas cannot read CSS variables, so the skin is sampled when the game mounts.
 * Read from the mounted canvas, not the root: the light (lo-fi) skin keeps its
 * ink ramp dark on the page and re-declares it light inside a panel.
 */
function readStagePalette(element: Element | null): StagePalette {
  if (typeof window === 'undefined' || typeof document === 'undefined') return FALLBACK_PALETTE;
  const computed = getComputedStyle(element ?? document.documentElement);
  const read = (name: string, fallback: string) =>
    computed.getPropertyValue(name).trim() || fallback;
  return {
    ink1: read('--ink-1', FALLBACK_PALETTE.ink1),
    ink2: read('--ink-2', FALLBACK_PALETTE.ink2),
    ink3: read('--ink-3', FALLBACK_PALETTE.ink3),
    hairline: read('--hairline', FALLBACK_PALETTE.hairline),
    live: read('--signal-live', FALLBACK_PALETTE.live),
    warn: read('--signal-warn', FALLBACK_PALETTE.warn),
    danger: read('--signal-danger', FALLBACK_PALETTE.danger),
  };
}

/** A theme colour at an alpha, so the canvas can fade one token instead of inventing shades. */
function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return color;
  let hex = match[1] ?? '';
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((channel) => channel + channel)
      .join('');
  }
  const value = parseInt(hex, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${a})`;
}

function roundedRectPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

type JudgmentTone = 'live' | 'warn' | 'danger';

const TONE_TEXT: Record<JudgmentTone, string> = {
  live: 'text-live',
  warn: 'text-warn',
  danger: 'text-danger',
};

interface HudState {
  score: number;
  combo: number;
  accuracy: string;
  hype: number;
  tier: number;
  judgment: string;
  judgmentTone: JudgmentTone;
  judgmentSeq: number;
  banner: string;
}

const EMPTY_HUD: HudState = {
  score: 0,
  combo: 0,
  accuracy: '—',
  hype: 0,
  tier: 0,
  judgment: '',
  judgmentTone: 'live',
  judgmentSeq: 0,
  banner: '',
};

/** The one authored moment: a judgement lands at display tier and fades away. */
function JudgmentOverlay({
  text,
  tone,
  banner,
  seq,
}: {
  text: string;
  tone: JudgmentTone;
  banner: string;
  seq: number;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!seq) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), 480);
    return () => window.clearTimeout(timer);
  }, [seq]);

  if (!seq || !text) return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center transition-opacity duration-[400ms] ease-out motion-reduce:transition-none ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <span className={`pd-display ${TONE_TEXT[tone]}`}>{text}</span>
      {banner ? <span className="text-sm tabular-nums text-ink-2">{banner}</span> : null}
    </div>
  );
}

export interface PlayAlongGameProps {
  engine: AudioEngine;
  project: SongProject;
  dynamicChannels: TrackChannel[];
  timeSignature: TimeSignature;
  playing: boolean;
  step: number;
  bar: number;
  sectionIndex: number;
  /** v3.10 — current tempo, so practice speed can scale from it. */
  bpm: number;
  onPracticeTempo?: (bpm: number) => void;
  accent: string;
  onHypeChange?: (hype01: number) => void;
  /** v3.3 — live combo / miss callbacks for the VRM dancer's reactions. */
  onJudge?: (kind: 'combo' | 'miss', tier: number) => void;
  onClose: () => void;
}

const TRAVEL_SEC = 2.0;

/**
 * 6-lane play-along rhythm highway (S D F J K L) adapted from Sudo Sequencer `rhythm.js`.
 * Reads upcoming notes directly from the active PulseDeck arrangement and judges
 * presses against the AudioEngine output-latency-compensated clock.
 */
export function PlayAlongGame({
  engine,
  project,
  dynamicChannels,
  timeSignature,
  playing,
  step,
  bar,
  sectionIndex,
  bpm,
  onPracticeTempo,
  accent,
  onHypeChange,
  onJudge,
  onClose,
}: PlayAlongGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const notesRef = useRef<Map<string, LiveNote>>(new Map());
  const chartedIdsRef = useRef<Set<string>>(new Set());
  const sparksRef = useRef<Spark[]>([]);
  const ringsRef = useRef<Ring[]>([]);
  const flashRef = useRef<number[]>([0, 0, 0, 0, 0, 0]);
  const heldRef = useRef<boolean[]>([false, false, false, false, false, false]);
  const shakeRef = useRef(0);
  const paletteRef = useRef<StagePalette>(FALLBACK_PALETTE);
  const reducedMotionRef = useRef(false);
  const statsRef = useRef({
    score: 0,
    combo: 0,
    best: 0,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
    hype: 0,
  });

  const [hudStats, setHudStats] = useState<HudState>(EMPTY_HUD);
  const [heldKeys, setHeldKeys] = useState<boolean[]>([false, false, false, false, false, false]);
  const [difficulty, setDifficulty] = useState<RhythmDifficulty>('club');
  const [practiceRate, setPracticeRate] = useState(1);
  const [loopSection, setLoopSection] = useState(false);
  const [midiStatus, setMidiStatus] = useState<string | null>(null);
  const midiDisconnectRef = useRef<(() => void) | null>(null);
  const pressRef = useRef<(lane: number) => void>(() => undefined);
  const releaseRef = useRef<(lane: number) => void>(() => undefined);
  const initialBpmRef = useRef(bpm);
  const loopTargetRef = useRef(sectionIndex);
  const lastSentHypeRef = useRef(-1);
  const [savedVersion, setSavedVersion] = useState(0);
  const scoreboard = useMemo(() => new RhythmScoreboard(), []);
  const songKey = useMemo(
    () => rhythmSongKey({ title: project.title, bpm: project.bpm, scale: project.scale }),
    [project.title, project.bpm, project.scale],
  );

  // Read the saved best for the key this render actually uses. Doing it in an
  // effect raced the restored document on a reload: the panel could mount with
  // the old song, set `null`, and show it after the project had arrived.
  const best = useMemo(
    () => scoreboard.best(songKey, difficulty),
    [scoreboard, songKey, difficulty, savedVersion],
  );

  const laneLabels = useMemo(() => scaleLaneLabels(project.scale), [project.scale]);
  const barSteps = useMemo(() => stepsInMeter(timeSignature), [timeSignature]);

  // Keep latest live props in refs so RAF + key listeners never tear down mid-song
  const liveRef = useRef({
    project,
    dynamicChannels,
    playing,
    step,
    bar,
    sectionIndex,
    barSteps,
    difficulty,
    onHypeChange,
    onJudge,
  });
  liveRef.current = {
    project,
    dynamicChannels,
    playing,
    step,
    bar,
    sectionIndex,
    barSteps,
    difficulty,
    onHypeChange,
    onJudge,
  };

  /** Decorative motion (shake, sparks) is opt-out; the notes keep falling regardless. */
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = query.matches;
    const onChange = () => {
      reducedMotionRef.current = query.matches;
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  /** One score submit per run; transport stop and a difficulty change can both fire. */
  const runSubmittedRef = useRef(false);

  /** New run: zero the counters, drop any charted notes. */
  const resetRun = () => {
    runSubmittedRef.current = false;
    const s = statsRef.current;
    s.score = 0;
    s.combo = 0;
    s.best = 0;
    s.perfect = 0;
    s.great = 0;
    s.good = 0;
    s.miss = 0;
    s.hype = 0;
    notesRef.current.clear();
    chartedIdsRef.current.clear();
    lastSentHypeRef.current = 0;
    onHypeChange?.(0);
    setHudStats(EMPTY_HUD);
  };

  /** Store the finished run for this song and difficulty. */
  const submitRun = () => {
    if (runSubmittedRef.current) return;
    const s = statsRef.current;
    const judged = s.perfect + s.great + s.good + s.miss;
    if (s.score <= 0 || judged === 0) return;
    runSubmittedRef.current = true;
    const accuracy = Math.round(((s.perfect + s.great * 0.8 + s.good * 0.5) / judged) * 100);
    scoreboard.submit(songKey, {
      score: s.score,
      bestCombo: s.best,
      accuracy,
      difficulty: liveRef.current.difficulty,
      at: Date.now(),
    });
    setSavedVersion((version) => version + 1);
  };

  const pickDifficulty = (next: RhythmDifficulty) => {
    if (next === liveRef.current.difficulty) return;
    submitRun();
    setDifficulty(next);
    resetRun();
  };

  // Clear pending unjudged notes when transport stops, and save the run.
  useEffect(() => {
    if (!playing) {
      submitRun();
      notesRef.current.clear();
      chartedIdsRef.current.clear();
      statsRef.current.hype = 0;
      lastSentHypeRef.current = 0;
      onHypeChange?.(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, onHypeChange]);

  const triggerBurst = (lane: number, grade: HitGrade, tier: number) => {
    if (reducedMotionRef.current) return;
    const cv = canvasRef.current;
    if (!cv) return;
    const w = cv.clientWidth || 360;
    const h = cv.clientHeight || 220;
    const lw = w / 6;
    const x = lane * lw + lw / 2;
    const y = h - 18;
    const pal = paletteRef.current;
    const col = grade === 'good' ? pal.warn : pal.live;
    const count = (grade === 'perfect' ? 14 : grade === 'great' ? 9 : 5) + tier * 4;
    for (let i = 0; i < count; i += 1) {
      const a = -Math.PI * (0.1 + Math.random() * 0.8);
      const v = 90 + Math.random() * (150 + tier * 50);
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: 1,
        col: Math.random() < 0.3 ? pal.ink1 : col,
        size: 1.5 + Math.random() * 2.5,
      });
    }
    ringsRef.current.push({
      x,
      y,
      r: 6,
      life: 1,
      col,
      grow: 100 + tier * 35,
    });
    if (sparksRef.current.length > 360) {
      sparksRef.current.splice(0, sparksRef.current.length - 360);
    }
  };

  const pressLane = (lane: number) => {
    heldRef.current[lane] = true;
    flashRef.current[lane] = 1;
    setHeldKeys([...heldRef.current]);

    const now = Math.max(0, engine.getAudioClock() - engine.getOutputLatencySec());
    let best: LiveNote | null = null;
    let bestDist = 1;
    for (const note of notesRef.current.values()) {
      if (note.lane !== lane || note.state) continue;
      const dist = Math.abs(note.timeSec - now);
      if (dist < bestDist) {
        bestDist = dist;
        best = note;
      }
    }

    if (!best) return;
    const tierDifficulty = liveRef.current.difficulty;
    const grade = judgeHitDelta(bestDist, tierDifficulty);
    if (!grade) return;

    best.state = grade;
    best.judgedAt = now;
    engine.playHitSfx(grade);

    const s = statsRef.current;
    const beforeTier = tierForCombo(s.combo);
    s[grade] += 1;
    s.combo += 1;
    s.best = Math.max(s.best, s.combo);
    const tier = tierForCombo(s.combo);
    s.score += Math.round(
      HIT_POINTS[grade] * (1 + tier) * RHYTHM_DIFFICULTIES[tierDifficulty].scoreMultiplier,
    );
    liveRef.current.onJudge?.('combo', tier);
    s.hype = Math.min(100, s.hype + (grade === 'perfect' ? 7 : grade === 'great' ? 5 : 3));

    triggerBurst(lane, grade, tier);
    let banner = '';
    if (tier > beforeTier) {
      const def = COMBO_TIERS[Math.max(0, tier - 1)];
      banner = `${s.combo} COMBO · ${def?.name ?? 'HOT'} · ×${1 + tier}`;
      shakeRef.current = reducedMotionRef.current ? 0 : 0.25;
      s.hype = Math.min(100, s.hype + 15);
      if (!reducedMotionRef.current) {
        for (let i = 0; i < 6; i += 1) triggerBurst(i, 'perfect', tier);
      }
    }

    const judged = s.perfect + s.great + s.good + s.miss;
    setHudStats((prev) => ({
      score: s.score,
      combo: s.combo,
      accuracy: judged
        ? `${Math.round(((s.perfect + s.great * 0.8 + s.good * 0.5) / judged) * 100)}%`
        : '—',
      hype: s.hype,
      tier,
      judgment: `${grade.toUpperCase()}${s.combo > 4 ? ` ×${s.combo}` : ''}`,
      judgmentTone: grade === 'good' ? 'warn' : 'live',
      judgmentSeq: prev.judgmentSeq + 1,
      banner,
    }));
  };

  const releaseLane = (lane: number) => {
    heldRef.current[lane] = false;
    setHeldKeys([...heldRef.current]);
  };

  pressRef.current = pressLane;
  releaseRef.current = releaseLane;

  /** Practice speed: change the deck tempo, restore it when the game closes. */
  const pickPracticeRate = (rate: number) => {
    setPracticeRate(rate);
    onPracticeTempo?.(Math.max(40, Math.round(initialBpmRef.current * rate)));
  };

  useEffect(
    () => () => {
      onPracticeTempo?.(initialBpmRef.current);
      midiDisconnectRef.current?.();
    },
    // Restore once on unmount; the initial tempo is captured in a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** Loop the section the game started in. */
  useEffect(() => {
    if (!loopSection) return;
    if (sectionIndex > loopTargetRef.current) engine.jumpToSection(loopTargetRef.current);
  }, [engine, loopSection, sectionIndex]);

  const connectMidi = async () => {
    if (midiDisconnectRef.current) {
      midiDisconnectRef.current();
      midiDisconnectRef.current = null;
      setMidiStatus(null);
      return;
    }
    const connection = await requestMidiAccess((note) => {
      const lane = ((note.pitch % 6) + 6) % 6;
      if (note.on) pressRef.current(lane);
      else releaseRef.current(lane);
    });
    setMidiStatus(connection.status.label);
    midiDisconnectRef.current = connection.status.state === 'connected' ? connection.disconnect : null;
  };

  // Keyboard bindings (S D F J K L)
  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && target.matches('input,select,textarea')) return;
      const lane = RHYTHM_KEYS.indexOf(event.key.toLowerCase() as (typeof RHYTHM_KEYS)[number]);
      if (lane < 0) return;
      event.preventDefault();
      pressLane(lane);
    };
    const onUp = (event: KeyboardEvent) => {
      const lane = RHYTHM_KEYS.indexOf(event.key.toLowerCase() as (typeof RHYTHM_KEYS)[number]);
      if (lane >= 0) releaseLane(lane);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
    // Handlers read live refs, so one registration is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main render + chart loop
  useEffect(() => {
    let raf = 0;
    let lastChartAt = 0;
    let lastPerf = performance.now();
    let barAnchor = -1;
    let songBarSeq = 0;
    let barStartSec = 0;

    // The canvas paints tokens, not hues: sample the active skin once here.
    paletteRef.current = readStagePalette(canvasRef.current);

    /** Bar index in the song, 0-based, walked across the real section lengths. */
    const sectionForBar = (bar: number, sections: { bars: number }[]): number => {
      let cursor = 0;
      for (let index = 0; index < sections.length; index += 1) {
        const bars = Math.max(1, sections[index]?.bars ?? 1);
        if (bar < cursor + bars) return index;
        cursor += bars;
      }
      return Math.max(0, sections.length - 1);
    };

    const frame = () => {
      raf = window.requestAnimationFrame(frame);
      const cv = canvasRef.current;
      if (!cv) return;

      const state = liveRef.current;
      const now = Math.max(0, engine.getAudioClock() - engine.getOutputLatencySec());
      const perf = performance.now();
      const fdt = Math.min(0.05, Math.max(0.001, (perf - lastPerf) / 1000));
      lastPerf = perf;

      if (state.playing && perf - lastChartAt > 160) {
        lastChartAt = perf;
        const { project: proj, dynamicChannels: dyn, step: curStep, bar: curBar, barSteps: bSteps } = state;
        const stepSec = stepDurationSec(proj.bpm);
        const barSec = stepSec * bSteps;
        const safeStep = Math.max(0, curStep);
        // Anchor the bar clock once per bar. Recomputing `now - step * stepSec`
        // on every poll made the chart drift against the music.
        if (barAnchor !== curBar) {
          barAnchor = curBar;
          songBarSeq += 1;
          barStartSec = now - safeStep * stepSec;
        }
        const curBarStart = barStartSec;

        const sections = proj.sections;
        if (sections.length > 0) {
          for (let offset = 0; offset <= 3; offset += 1) {
            const targetSecIdx = sectionForBar(Math.max(0, songBarSeq - 1 + offset), sections);
            const charted = buildRhythmBarChart({
              project: proj,
              dynamicChannels: dyn,
              sectionIndex: targetSecIdx,
              barInSong: songBarSeq + offset,
              barStartSec: curBarStart + offset * barSec,
              barSteps: bSteps,
              difficulty: state.difficulty,
            });
            for (const note of charted) {
              if (chartedIdsRef.current.has(note.id)) continue;
              chartedIdsRef.current.add(note.id);
              if (note.timeSec < now + 0.12) continue;
              notesRef.current.set(note.id, {
                id: note.id,
                timeSec: note.timeSec,
                lane: note.lane,
                state: null,
                judgedAt: 0,
              });
            }
          }
        }
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = cv.clientWidth || 360;
      const h = cv.clientHeight || 220;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }

      const c = cv.getContext('2d');
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);

      const pal = paletteRef.current;
      const reduced = reducedMotionRef.current;

      if (!reduced && shakeRef.current > 0) {
        const k = shakeRef.current * 10;
        c.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
        shakeRef.current = Math.max(0, shakeRef.current - 0.02);
      }

      const lw = w / 6;
      const hitY = h - 18;
      const s = statsRef.current;
      const tier = tierForCombo(s.combo);
      const gradeTone = (grade: HitGrade) => (grade === 'good' ? pal.warn : pal.live);

      // Lane tint: held or just-hit warms by 4% ink, never a hue.
      for (let i = 0; i < 6; i += 1) {
        const fl = flashRef.current[i] ?? 0;
        const tint = Math.max(heldRef.current[i] ? 1 : 0, fl);
        if (tint > 0) {
          c.fillStyle = withAlpha(pal.ink1, 0.04 * tint);
          c.fillRect(i * lw, 0, lw, h);
        }
        if (fl > 0) flashRef.current[i] = Math.max(0, fl - 0.08);
      }

      // Lane separators, with a stronger divider between the two hands.
      c.fillStyle = pal.hairline;
      for (let i = 1; i < 6; i += 1) {
        if (i === 3) continue;
        c.fillRect(Math.round(i * lw), 0, 1, h);
      }
      c.fillStyle = withAlpha(pal.ink1, 0.18);
      c.fillRect(Math.round(3 * lw) - 1, 0, 2, h);

      // Receptors, then the hit line.
      c.lineWidth = 1;
      c.strokeStyle = pal.ink3;
      for (let i = 0; i < 6; i += 1) {
        c.globalAlpha = heldRef.current[i] ? 1 : 0.6;
        c.strokeRect(i * lw + lw * 0.16 + 0.5, hitY - 7.5, lw * 0.68 - 1, 14);
        c.globalAlpha = 1;
      }
      c.fillStyle = withAlpha(pal.ink1, 0.5);
      c.fillRect(0, hitY, w, 2);

      // Falling notes
      let missed = false;
      for (const [id, note] of notesRef.current) {
        const dt = note.timeSec - now;
        if (!note.state && dt < -hitWindowsFor(state.difficulty).good) {
          note.state = 'miss';
          s.miss += 1;
          if (s.combo >= 10) shakeRef.current = reduced ? 0 : 0.35;
          s.combo = 0;
          s.hype = Math.max(0, s.hype - 4);
          engine.playHitSfx('miss');
          state.onJudge?.('miss', 0);
          missed = true;
        }
        if (note.state && now - (note.state === 'miss' ? note.timeSec : note.judgedAt) > 0.35) {
          notesRef.current.delete(id);
          continue;
        }
        if (dt > TRAVEL_SEC) continue;

        const y = hitY - (dt / TRAVEL_SEC) * hitY;
        const x = note.lane * lw + lw * 0.14;
        const nw = lw * 0.72;

        if (note.state && note.state !== 'miss') {
          const k = (now - note.judgedAt) / 0.35;
          const grow = k * 8;
          c.fillStyle = withAlpha(gradeTone(note.state), 0.5 * (1 - k));
          roundedRectPath(c, x - grow, hitY - 7 - grow, nw + grow * 2, 14 + grow * 2, 3);
          c.fill();
          continue;
        }

        if (tier >= 3 && !note.state) {
          const trail = c.createLinearGradient(0, y - 54, 0, y);
          trail.addColorStop(0, withAlpha(pal.ink1, 0));
          trail.addColorStop(1, withAlpha(pal.ink1, 0.18));
          c.fillStyle = trail;
          c.fillRect(x + nw * 0.2, y - 54, nw * 0.6, 50);
        }

        c.globalAlpha = note.state === 'miss' ? 0.22 : 1;
        c.fillStyle = withAlpha(pal.ink1, 0.92);
        roundedRectPath(c, x, y - 7, nw, 14, 3);
        c.fill();
        c.fillStyle = pal.ink1;
        c.fillRect(x + 2, y - 7, Math.max(0, nw - 4), 2);
        c.globalAlpha = 1;
      }

      // Sparks & rings — the only motion the game adds on top of the fall.
      if (!reduced) {
        for (let i = ringsRef.current.length - 1; i >= 0; i -= 1) {
          const r = ringsRef.current[i]!;
          r.r += r.grow * fdt;
          r.life -= fdt * 2.4;
          if (r.life <= 0) {
            ringsRef.current.splice(i, 1);
            continue;
          }
          c.globalAlpha = r.life;
          c.strokeStyle = r.col;
          c.lineWidth = 2 + r.life * 2.5;
          c.beginPath();
          c.arc(r.x, r.y, r.r, 0, Math.PI * 2);
          c.stroke();
        }
        for (let i = sparksRef.current.length - 1; i >= 0; i -= 1) {
          const p = sparksRef.current[i]!;
          p.x += p.vx * fdt;
          p.y += p.vy * fdt;
          p.vy += 360 * fdt;
          p.life -= fdt * 1.6;
          if (p.life <= 0) {
            sparksRef.current.splice(i, 1);
            continue;
          }
          c.globalAlpha = p.life;
          c.fillStyle = p.col;
          c.fillRect(p.x, p.y, p.size, p.size);
        }
        c.globalAlpha = 1;
      }

      s.hype = Math.max(0, s.hype - 0.04);
      const quantizedHype = Math.round(s.hype);
      if (quantizedHype !== lastSentHypeRef.current) {
        lastSentHypeRef.current = quantizedHype;
        state.onHypeChange?.(quantizedHype / 100);
      }

      if (missed) {
        const judged = s.perfect + s.great + s.good + s.miss;
        setHudStats((prev) => ({
          ...prev,
          score: s.score,
          combo: s.combo,
          accuracy: judged
            ? `${Math.round(((s.perfect + s.great * 0.8 + s.good * 0.5) / judged) * 100)}%`
            : '—',
          hype: s.hype,
          tier: 0,
          judgment: 'MISS',
          judgmentTone: 'danger',
          judgmentSeq: prev.judgmentSeq + 1,
          banner: '',
        }));
      }
    };

    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
    // `accent` re-samples the canvas palette when the persona skin changes.
  }, [engine, accent]);

  const bestLine = best
    ? `BEST ${formatScore(best.score)} · ${formatAccuracy(best.accuracy)} · ${best.plays} ${
        best.plays === 1 ? 'run' : 'runs'
      }`
    : 'BEST —';

  return (
    <div
      className="pd-panel flex flex-col gap-3 p-3 sm:p-4"
      role="region"
      aria-label="Play-along rhythm game"
      data-song-key={songKey}
      data-difficulty={difficulty}
    >
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span
            className="pd-num-lg tabular-nums"
            aria-label={`Score ${hudStats.score.toLocaleString('en-US')}`}
          >
            {hudStats.score.toLocaleString('en-US')}
          </span>
          <span className="pd-num tabular-nums text-ink-2" aria-label={`Combo ${hudStats.combo}`}>
            ×{hudStats.combo}
          </span>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span
            className="pd-num tabular-nums text-ink-2"
            title="Accuracy"
            aria-label={`Accuracy ${hudStats.accuracy}`}
          >
            {hudStats.accuracy}
          </span>
          <div
            className="h-[3px] w-16 max-w-[96px] overflow-hidden rounded-full bg-ink-1/10 sm:w-24"
            title={`Hype ${Math.round(hudStats.hype)}%`}
            aria-hidden="true"
          >
            <div
              className="h-full rounded-full bg-accent transition-all motion-reduce:transition-none"
              style={{ width: `${Math.round(hudStats.hype)}%` }}
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close play-along game"
            className="flex h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-ink-1/5 hover:text-ink-1"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <div
          role="group"
          aria-label="Play-along difficulty"
          className="inline-flex h-7 items-stretch overflow-hidden rounded-control bg-surface-well ring-1 ring-hairline ring-inset"
        >
          {RHYTHM_DIFFICULTY_ORDER.map((id) => {
            const spec = RHYTHM_DIFFICULTIES[id];
            const active = difficulty === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                title={`${spec.label} · ${spec.blurb} · ×${spec.scoreMultiplier} score`}
                onClick={() => pickDifficulty(id)}
                className={`h-full px-2.5 text-sm font-medium transition-colors ${
                  active ? 'bg-surface-raised text-ink-1' : 'text-ink-2 hover:text-ink-1'
                }`}
              >
                {spec.label}
              </button>
            );
          })}
        </div>
        <span className="hidden text-sm text-ink-3 sm:inline">
          {RHYTHM_DIFFICULTIES[difficulty].blurb}
        </span>
        <button
          type="button"
          onClick={() =>
            setLoopSection((value) => {
              const next = !value;
              if (next) loopTargetRef.current = sectionIndex;
              return next;
            })
          }
          aria-pressed={loopSection}
          title="Repeat the section the game started in"
          className={`h-7 rounded-control px-2.5 text-sm font-medium transition-colors ${
            loopSection ? 'bg-ink-1/5 text-ink-1' : 'text-ink-2 hover:bg-ink-1/5 hover:text-ink-1'
          }`}
        >
          Loop
        </button>
        <span className="text-sm text-ink-3">Speed</span>
        {[1, 0.85, 0.7].map((rate) => {
          const active = practiceRate === rate;
          return (
            <button
              key={rate}
              type="button"
              onClick={() => pickPracticeRate(rate)}
              aria-pressed={active}
              title={`Practice at ${Math.round(rate * 100)}% tempo`}
              className={`pd-num h-7 rounded-control px-2 transition-colors ${
                active ? 'bg-ink-1/5 text-ink-1' : 'text-ink-2 hover:bg-ink-1/5 hover:text-ink-1'
              }`}
            >
              {Math.round(rate * 100)}%
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => void connectMidi()}
          title={midiStatus ?? 'Play the lanes from a MIDI keyboard'}
          className={`h-7 rounded-control px-2.5 text-sm font-medium transition-colors ${
            midiStatus ? 'bg-ink-1/5 text-ink-1' : 'text-ink-2 hover:bg-ink-1/5 hover:text-ink-1'
          }`}
        >
          {midiStatus ? 'MIDI on' : 'MIDI'}
        </button>
        <span className="ml-auto text-sm tabular-nums text-ink-2">{bestLine}</span>
      </div>

      <div className="pd-well relative h-[160px] overflow-hidden rounded-card sm:h-[180px]">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        {!playing ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center">
            <p className="pd-body">The booth is waiting.</p>
            <p className="text-sm text-ink-2">Press play, then hit S D F J K L.</p>
          </div>
        ) : null}
        <JudgmentOverlay
          text={hudStats.judgment}
          tone={hudStats.judgmentTone}
          banner={hudStats.banner}
          seq={hudStats.judgmentSeq}
        />
      </div>

      <div className="grid grid-cols-6 gap-1.5">
        {RHYTHM_KEYS.map((keyChar, index) => {
          const isHeld = heldKeys[index];
          return (
            <button
              key={keyChar}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                pressLane(index);
              }}
              onPointerUp={() => releaseLane(index)}
              onPointerLeave={() => releaseLane(index)}
              className={`flex min-h-11 touch-none select-none flex-col items-center justify-center gap-0.5 rounded-control border transition-colors ${
                isHeld
                  ? 'border-live bg-surface-raised'
                  : 'border-hairline bg-transparent hover:bg-ink-1/5'
              }`}
            >
              <span className="text-sm font-semibold text-ink-1">{laneLabels[index] ?? '·'}</span>
              <kbd className="pd-num text-ink-3">{keyChar.toUpperCase()}</kbd>
            </button>
          );
        })}
      </div>
    </div>
  );
}
