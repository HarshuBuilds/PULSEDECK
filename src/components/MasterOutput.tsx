import { useEffect, useRef, useState } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';

export interface MasterOutputProps {
  engine: AudioEngine;
  playing: boolean;
  sectionName: string;
  bar: number;
  sectionBars: number;
  accent: string;
  bridgeStatus: 'connecting' | 'online' | 'offline' | 'hosted';
}

const FLOOR = -60;

const toPercent = (db: number): number =>
  Math.max(0, Math.min(100, ((db - FLOOR) / -FLOOR) * 100));

/**
 * The master bus scale, fixed for every skin: green while there is room, amber
 * approaching the ceiling, red at it. Never the persona accent — a bus that
 * clips has to look like it clips in every skin.
 */
const SIGNAL_SCALE =
  'linear-gradient(90deg, var(--signal-live) 0%, var(--signal-live) 56%, var(--signal-warn) 78%, var(--signal-danger) 96%)';

const formatGainDb = (gain: number): string => {
  if (gain <= 0.0001) return '−∞';
  const db = 20 * Math.log10(gain);
  return Math.abs(db) < 0.05 ? '0.0' : `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(1)}`;
};

const BRIDGE_WORD: Record<MasterOutputProps['bridgeStatus'], string> = {
  online: 'Bridge live',
  hosted: 'Static build',
  connecting: 'Bridge linking',
  offline: 'Bridge offline',
};

/**
 * Compact master section. Every value here is read from the live graph: two
 * analyser taps on the real L/R split plus a peak hold on the master buffer.
 *
 * It is a bus strip, not a floating toolbar: exactly `--master-bar-h` tall,
 * docked to the bottom edge on a well surface with a hairline top edge, and
 * one readout line that never wraps.
 */
export function MasterOutput({
  engine,
  playing,
  sectionName,
  bar,
  sectionBars,
  bridgeStatus,
}: MasterOutputProps) {
  const playhead = useEnginePlayhead(engine);
  const livePlaying = playhead.playing || playing;
  const liveSectionName = playhead.sectionName || sectionName;
  const liveBar = playhead.bar || bar;
  const liveSectionBars = playhead.sectionBars || sectionBars;

  const [clipped, setClipped] = useState(false);
  const [volume, setVolume] = useState(() => engine.getMasterVolume());
  const leftMeterRef = useRef<HTMLSpanElement | null>(null);
  const rightMeterRef = useRef<HTMLSpanElement | null>(null);
  const leftCoverRef = useRef<HTMLSpanElement | null>(null);
  const rightCoverRef = useRef<HTMLSpanElement | null>(null);
  const peakTextRef = useRef<HTMLSpanElement | null>(null);
  const hold = useRef({ value: FLOOR, at: 0 });

  useEffect(() => {
    const applyBars = (leftDb: number, rightDb: number, peakDb: number) => {
      if (leftCoverRef.current) leftCoverRef.current.style.left = `${toPercent(leftDb)}%`;
      if (rightCoverRef.current) rightCoverRef.current.style.left = `${toPercent(rightDb)}%`;
      leftMeterRef.current?.setAttribute('aria-valuenow', String(Math.round(leftDb)));
      leftMeterRef.current?.setAttribute(
        'aria-valuetext',
        leftDb > FLOOR ? `${leftDb.toFixed(1)} dB` : `${FLOOR} dB`,
      );
      rightMeterRef.current?.setAttribute('aria-valuenow', String(Math.round(rightDb)));
      rightMeterRef.current?.setAttribute(
        'aria-valuetext',
        rightDb > FLOOR ? `${rightDb.toFixed(1)} dB` : `${FLOOR} dB`,
      );
      if (peakTextRef.current) {
        peakTextRef.current.textContent = peakDb > FLOOR ? peakDb.toFixed(1) : '—';
      }
    };

    if (!livePlaying) {
      hold.current = { value: FLOOR, at: 0 };
      applyBars(FLOOR, FLOOR, FLOOR);
      return;
    }

    let frame = 0;
    let last = 0;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;

      const [left, right] = engine.getMasterLevels();
      const linear = engine.getMasterPeak();
      const db = linear > 0 ? 20 * Math.log10(linear) : FLOOR;
      if (db >= hold.current.value) {
        hold.current.value = db;
        hold.current.at = now;
      } else if (now - hold.current.at > 1100) {
        hold.current.value = Math.max(FLOOR, hold.current.value - 0.5);
      }

      applyBars(left, right, hold.current.value);

      if (linear >= 0.999) setClipped(true);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, livePlaying]);

  const meter = (side: 'L' | 'R') => (
    <span className="flex items-center gap-1.5">
      <span className="pd-label w-1 text-ink-3">{side}</span>
      <span
        ref={side === 'L' ? leftMeterRef : rightMeterRef}
        role="meter"
        aria-label={`Master ${side === 'L' ? 'left' : 'right'} level`}
        aria-valuemin={FLOOR}
        aria-valuemax={0}
        aria-valuenow={FLOOR}
        aria-valuetext={`${FLOOR} dB`}
        className="pd-well relative block h-1.5 w-16 overflow-hidden rounded-tag sm:w-24"
      >
        <span aria-hidden className="absolute inset-0" style={{ background: SIGNAL_SCALE }} />
        <span
          ref={side === 'L' ? leftCoverRef : rightCoverRef}
          aria-hidden
          className="absolute inset-y-0 left-0 w-full bg-surface-well"
          style={{ left: '0%' }}
        />
      </span>
    </span>
  );

  return (
    <section
      aria-label="Master output"
      className="sticky bottom-0 z-30 flex h-[var(--master-bar-h)] items-center gap-2 overflow-hidden border-t border-hairline bg-surface-well px-3 sm:gap-3 sm:px-4"
    >
      <span className="pd-label shrink-0 text-ink-3">Out</span>

      <input
        type="range"
        min={0}
        max={150}
        step={1}
        value={Math.round(volume * 100)}
        onChange={(event) => {
          const next = Number(event.target.value) / 100;
          setVolume(next);
          engine.setMasterVolume(next);
        }}
        onDoubleClick={() => {
          setVolume(1);
          engine.setMasterVolume(1);
        }}
        aria-label="Master volume"
        title={`Master volume ${Math.round(volume * 100)}% · double-click to reset`}
        className="h-7 w-16 shrink-0 accent-ink-2 sm:w-24"
      />
      <span className="pd-num shrink-0 text-right text-ink-1">
        {formatGainDb(volume)}
        <span className="text-ink-3"> dB</span>
      </span>

      <span aria-hidden className="hidden h-6 w-px shrink-0 bg-hairline sm:block" />

      <span className="flex shrink-0 flex-col gap-1">
        {meter('L')}
        {meter('R')}
      </span>

      <span className="flex shrink-0 items-baseline gap-1.5">
        <span className="pd-hint hidden sm:inline">Peak</span>
        <span ref={peakTextRef} className="pd-num-lg w-12 text-right text-ink-1">
          —
        </span>
      </span>

      {clipped ? (
        <button
          type="button"
          onClick={() => setClipped(false)}
          title="Master clipped — click to clear"
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-tag px-1.5 transition-colors hover:bg-surface-raised"
        >
          <span className="pd-lamp pd-lamp-warn" aria-hidden />
          <span className="pd-hint text-warn">Clip</span>
        </button>
      ) : (
        <span
          className="flex h-7 shrink-0 items-center gap-1.5 px-1.5"
          title="Master bus clean"
        >
          <span className="pd-lamp pd-lamp-live" aria-hidden />
          <span className="pd-hint text-ink-2">Clean</span>
        </span>
      )}

      <span className="ml-auto flex min-w-0 items-center gap-3">
        <span className="pd-hint hidden shrink-0 whitespace-nowrap text-ink-2 xl:inline">
          Tape → Filter → Limiter
        </span>
        <span className="hidden shrink-0 items-center gap-1.5 md:flex">
          <span className="pd-hint max-w-32 truncate">
            {livePlaying ? liveSectionName : 'Standby'}
          </span>
          <span className="pd-num text-ink-1">
            {livePlaying ? `${liveBar}/${liveSectionBars}` : '—'}
          </span>
        </span>
        <span className="hidden shrink-0 items-center gap-1.5 lg:flex">
          <span
            className={`pd-lamp ${
              bridgeStatus === 'online'
                ? 'pd-lamp-live'
                : bridgeStatus === 'connecting'
                  ? 'pd-lamp-warn'
                  : ''
            }`}
            aria-hidden
          />
          <span className="pd-hint whitespace-nowrap">{BRIDGE_WORD[bridgeStatus]}</span>
        </span>
      </span>
    </section>
  );
}
