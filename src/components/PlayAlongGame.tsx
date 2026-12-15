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
  RHYTHM_LANE_COLORS,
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

  const [hudStats, setHudStats] = useState({
    score: 0,
    combo: 0,
    accuracy: '—',
    hype: 0,
    tier: 0,
    judgment: '',
    banner: '',
  });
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
    setHudStats({ score: 0, combo: 0, accuracy: '—', hype: 0, tier: 0, judgment: '', banner: '' });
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
    const cv = canvasRef.current;
    if (!cv) return;
    const w = cv.clientWidth || 360;
    const h = cv.clientHeight || 220;
    const lw = w / 6;
    const x = lane * lw + lw / 2;
    const y = h - 18;
    const col = RHYTHM_LANE_COLORS[lane] ?? accent;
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
        col: Math.random() < 0.3 ? '#ffffff' : col,
        size: 1.5 + Math.random() * 2.5,
      });
    }
    ringsRef.current.push({
      x,
      y,
      r: 6,
      life: 1,
      col: grade === 'perfect' ? '#ffffff' : col,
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
      shakeRef.current = 0.25;
      s.hype = Math.min(100, s.hype + 15);
      for (let i = 0; i < 6; i += 1) triggerBurst(i, 'perfect', tier);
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
      banner: banner || prev.banner,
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

      if (shakeRef.current > 0) {
        const k = shakeRef.current * 10;
        c.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
        shakeRef.current = Math.max(0, shakeRef.current - 0.02);
      }

      const lw = w / 6;
      const hitY = h - 18;
      const s = statsRef.current;
      const tier = tierForCombo(s.combo);

      // Lanes
      for (let i = 0; i < 6; i += 1) {
        const x = i * lw;
        const grad = c.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(10,16,26,0)');
        grad.addColorStop(1, 'rgba(10,16,26,0.65)');
        c.fillStyle = grad;
        c.fillRect(x + 1, 0, lw - 2, h);

        const fl = flashRef.current[i] ?? 0;
        if (fl > 0) {
          c.fillStyle = RHYTHM_LANE_COLORS[i]!;
          c.globalAlpha = fl * 0.24;
          c.fillRect(x + 1, 0, lw - 2, h);
          c.globalAlpha = 1;
          flashRef.current[i] = Math.max(0, fl - 0.08);
        }
      }

      // Hit line & receptors
      c.fillStyle = 'rgba(223,246,255,0.85)';
      c.fillRect(0, hitY, w, 2);
      for (let i = 0; i < 6; i += 1) {
        c.strokeStyle = RHYTHM_LANE_COLORS[i]!;
        c.globalAlpha = heldRef.current[i] ? 1 : 0.45;
        c.lineWidth = 2;
        c.strokeRect(i * lw + lw * 0.16, hitY - 7, lw * 0.68, 14);
        c.globalAlpha = 1;
      }

      // Falling notes
      let missed = false;
      for (const [id, note] of notesRef.current) {
        const dt = note.timeSec - now;
        if (!note.state && dt < -hitWindowsFor(state.difficulty).good) {
          note.state = 'miss';
          s.miss += 1;
          if (s.combo >= 10) shakeRef.current = 0.35;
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
        const col = RHYTHM_LANE_COLORS[note.lane]!;

        if (note.state && note.state !== 'miss') {
          const k = (now - note.judgedAt) / 0.35;
          c.globalAlpha = Math.max(0, 1 - k);
          c.fillStyle = '#ffffff';
          c.fillRect(x - k * 8, hitY - 7 - k * 8, nw + k * 16, 14 + k * 16);
          c.globalAlpha = 1;
          continue;
        }

        if (tier >= 3 && !note.state) {
          const trail = c.createLinearGradient(0, y - 54, 0, y);
          trail.addColorStop(0, 'rgba(0,0,0,0)');
          trail.addColorStop(1, col);
          c.globalAlpha = 0.35;
          c.fillStyle = trail;
          c.fillRect(x + nw * 0.2, y - 54, nw * 0.6, 50);
          c.globalAlpha = 1;
        }

        c.globalAlpha = note.state === 'miss' ? 0.25 : 1;
        c.fillStyle = col;
        c.fillRect(x, y - 7, nw, 14);
        c.fillStyle = 'rgba(255,255,255,0.55)';
        c.fillRect(x, y - 7, nw, 3);
        c.globalAlpha = 1;
      }

      // Sparks & rings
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

      if (!state.playing) {
        c.fillStyle = 'rgba(223,246,255,0.82)';
        c.font = '600 12px "JetBrains Mono", monospace';
        c.textAlign = 'center';
        c.fillText('PRESS PLAY, THEN HIT NOTES WITH S D F J K L', w / 2, h * 0.46);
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
        }));
      }
    };

    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [engine, accent]);

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-white/[0.14] bg-[#06080f]/94 p-3 shadow-2xl backdrop-blur-md"
      role="region"
      aria-label="Play-along rhythm game"
      data-song-key={songKey}
      data-difficulty={difficulty}
    >
      <div className="flex flex-wrap items-center gap-3.5 font-mono text-[11px] uppercase tracking-[0.08em] text-zinc-300">
        <span>
          SCORE <strong className="tabular-nums text-white">{hudStats.score.toLocaleString('en-US')}</strong>
        </span>
        <span>
          COMBO{' '}
          <strong className="tabular-nums" style={{ color: accent }}>
            {hudStats.combo}
            {hudStats.tier > 0 ? ` ×${1 + hudStats.tier}` : ''}
          </strong>
        </span>
        <span>
          ACC <strong className="tabular-nums text-white">{hudStats.accuracy}</strong>
        </span>
        <div className="flex items-center gap-2">
          <span className="text-zinc-400">HYPE</span>
          <div className="h-2 w-20 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full transition-all"
              style={{ width: `${Math.round(hudStats.hype)}%`, background: accent }}
            />
          </div>
        </div>
        {hudStats.judgment ? (
          <span className="rounded-md bg-white/12 px-2 py-0.5 text-[10px] font-semibold text-white">
            {hudStats.judgment}
          </span>
        ) : null}
        {hudStats.banner ? (
          <span className="text-[10px] font-bold" style={{ color: accent }}>
            {hudStats.banner}
          </span>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close play-along game"
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 text-zinc-400 transition-colors hover:border-white/30 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.06em] text-zinc-400">
        <div role="group" aria-label="Play-along difficulty" className="flex items-center gap-1">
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
                className="h-7 rounded-md border px-2 text-[10px] font-semibold uppercase transition-colors"
                style={{
                  borderColor: active ? `${accent}99` : 'rgba(255,255,255,0.14)',
                  background: active ? `${accent}2a` : 'rgba(255,255,255,0.03)',
                  color: active ? '#ffffff' : '#a1a1aa',
                }}
              >
                {spec.label}
              </button>
            );
          })}
        </div>
        <span className="text-zinc-400">{RHYTHM_DIFFICULTIES[difficulty].blurb}</span>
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
          className="h-7 rounded-md border px-2 text-[10px] font-medium uppercase transition-colors"
          style={{
            borderColor: loopSection ? `${accent}99` : 'rgba(255,255,255,0.14)',
            backgroundColor: loopSection ? `${accent}22` : 'transparent',
            color: loopSection ? '#ffffff' : '#a1a1aa',
          }}
        >
          Loop section
        </button>
        <span className="text-zinc-500">Speed</span>
        {[1, 0.85, 0.7].map((rate) => (
          <button
            key={rate}
            type="button"
            onClick={() => pickPracticeRate(rate)}
            aria-pressed={practiceRate === rate}
            title={`Practice at ${Math.round(rate * 100)}% tempo`}
            className="h-7 rounded-md border px-2 text-[10px] font-medium uppercase transition-colors"
            style={{
              borderColor: practiceRate === rate ? `${accent}99` : 'rgba(255,255,255,0.14)',
              backgroundColor: practiceRate === rate ? `${accent}22` : 'transparent',
              color: practiceRate === rate ? '#ffffff' : '#a1a1aa',
            }}
          >
            {Math.round(rate * 100)}%
          </button>
        ))}
        <button
          type="button"
          onClick={() => void connectMidi()}
          title={midiStatus ?? 'Play the lanes from a MIDI keyboard'}
          className="h-7 rounded-md border border-white/15 px-2 text-[10px] font-medium uppercase text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
        >
          {midiStatus ? 'MIDI on' : 'MIDI'}
        </button>
        <span className="ml-auto tabular-nums text-zinc-300">
          {best
            ? `BEST ${formatScore(best.score)} · ${formatAccuracy(best.accuracy)} · ${best.plays} ${
                best.plays === 1 ? 'run' : 'runs'
              }`
            : 'BEST —'}
        </span>
      </div>

      <canvas ref={canvasRef} className="h-[180px] w-full rounded-lg border border-white/[0.06] bg-[#03050a]" />

      <div className="grid grid-cols-6 gap-1.5">
        {RHYTHM_KEYS.map((keyChar, index) => {
          const col = RHYTHM_LANE_COLORS[index]!;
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
              className="flex h-11 touch-none select-none flex-col items-center justify-center rounded-lg border font-mono text-[11px] uppercase transition-colors"
              style={{
                borderColor: isHeld ? col : `${col}66`,
                background: isHeld ? `${col}38` : 'rgba(255,255,255,0.04)',
                color: isHeld ? '#ffffff' : col,
              }}
            >
              <span className="font-bold">{laneLabels[index] ?? '·'}</span>
              <kbd className="text-[9px] opacity-80">{keyChar.toUpperCase()}</kbd>
            </button>
          );
        })}
      </div>
    </div>
  );
}
