import { useEffect, useRef } from 'react';
import { Gauge, Lock, LockOpen } from 'lucide-react';
import { GROOVE_TEMPLATES } from '../music/groove';
import type { GrooveTemplateId } from '../types/studio';

export type MacroId = 'drive' | 'sidechain' | 'swing' | 'filter';

export interface MacroKnob {
  id: MacroId;
  label: string;
  hint: string;
  /** The engine parameter this knob actually writes. */
  target: string;
  /** Normalised 0–1 position of the needle. */
  value: number;
  display: string;
  accent: string;
  manual?: boolean;
  autoTarget?: string;
  /** Human gate: the agent may not move a locked macro. */
  locked?: boolean;
  /** Bumped when the agent moved this knob, so the ring can flash. */
  agentTouch?: number;
  onChange: (value: number) => void;
  onReset: () => void;
  onRelease?: () => void;
  onToggleLock: () => void;
}

const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SWEEP = CIRCUMFERENCE * 0.75;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export interface GrooveControls {
  groove: GrooveTemplateId;
  humanize: number;
  onGroove: (template: GrooveTemplateId) => void;
  onHumanize: (amount: number) => void;
}

export function MacroRack({
  knobs,
  accent,
  groove,
}: {
  knobs: MacroKnob[];
  accent: string;
  /** v3.10 — groove pocket and humanise, next to the swing macro. */
  groove?: GrooveControls;
}) {
  return (
    <section aria-label="Macro rack" className="pd-panel flex flex-col p-4">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="pd-head flex items-center gap-2">
          <Gauge size={16} className="text-ink-3" aria-hidden />
          Macro rack
        </h2>
        <p className="pd-hint text-ink-3">Turn a knob to hear the change on the next bar.</p>
      </header>

      <div className="mt-4 grid flex-1 grid-cols-2 gap-x-2 gap-y-5 sm:grid-cols-4 xl:grid-cols-2">
        {knobs.map((knob) => (
          <Knob key={knob.id} {...knob} />
        ))}
      </div>

      {groove ? (
        <div className="mt-4 border-t border-hairline pt-3" data-agent-target="groove">
          <label className="flex h-8 items-center gap-3">
            <span className="text-body text-ink-1">Groove pocket</span>
            <select
              value={groove.groove}
              onChange={(event) => groove.onGroove(event.target.value as GrooveTemplateId)}
              aria-label="Groove template"
              className="ml-auto h-8 max-w-[62%] rounded-control border border-hairline bg-surface-well px-2 text-body text-ink-1 outline-none focus-visible:border-accent-soft"
            >
              {Object.values(GROOVE_TEMPLATES).map((template) => (
                <option key={template.id} value={template.id}>
                  {template.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex h-8 items-center gap-3">
            <span className="text-body text-ink-1">Humanise</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(groove.humanize * 100)}
              onChange={(event) => groove.onHumanize(Number(event.target.value) / 100)}
              aria-label="Humanise amount"
              className="accent-current ml-auto h-6 w-[42%] min-w-0"
              style={{ color: accent }}
            />
            <span className="pd-num w-10 text-right text-ink-1">
              {Math.round(groove.humanize * 100)}%
            </span>
          </label>
        </div>
      ) : null}

      <p className="mt-3 border-t border-hairline pt-2.5 pd-hint text-ink-3">
        Drag or scroll a knob, double-click to reset it, and lock one to keep the agent off it.
      </p>
    </section>
  );
}

function Knob({
  id,
  label,
  hint,
  target,
  value,
  display,
  accent,
  manual,
  autoTarget,
  locked,
  agentTouch,
  onChange,
  onReset,
  onRelease,
  onToggleLock,
}: MacroKnob) {
  const drag = useRef<{ y: number; value: number } | null>(null);
  const dialRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef({ value, onChange });
  liveRef.current = { value, onChange };
  const angle = -135 + clamp01(value) * 270;

  // Native listener so a wheel tick can preventDefault without scrolling.
  useEffect(() => {
    const node = dialRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const step = event.shiftKey ? 0.01 : 0.03;
      const current = liveRef.current;
      current.onChange(clamp01(current.value + (event.deltaY < 0 ? step : -step)));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  const handleDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, value: clamp01(value) };
  };

  const handleMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    onChange(clamp01(state.value + (state.y - event.clientY) / 150));
  };

  const handleUp = (event: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div className="flex min-w-0 flex-col items-center" data-agent-target={`knob-${id}`}>
      <div className="relative">
        <div
          ref={dialRef}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(value * 100)}
          aria-valuetext={display}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          onDoubleClick={onReset}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
              event.preventDefault();
              onChange(clamp01(value + 0.02));
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
              event.preventDefault();
              onChange(clamp01(value - 0.02));
            } else if (event.key === 'Home') {
              event.preventDefault();
              onChange(0);
            } else if (event.key === 'End') {
              event.preventDefault();
              onChange(1);
            }
          }}
          title={`${label} — ${display}\n${hint}\nTarget: ${target}\nDrag or scroll · double-click resets${
            autoTarget ? ` · section target ${autoTarget}` : ''
          }`}
          className="relative h-[96px] w-[96px] cursor-ns-resize touch-none select-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:ring-offset-2 focus-visible:ring-offset-surface-panel"
        >
          <svg viewBox="0 0 120 120" className="h-full w-full overflow-visible" aria-hidden>
            {Array.from({ length: 11 }, (_, index) => {
              const tickAngle = (135 + index * 27) * (Math.PI / 180);
              const major = index % 5 === 0;
              return (
                <line
                  key={index}
                  x1={60 + Math.cos(tickAngle) * 49}
                  y1={60 + Math.sin(tickAngle) * 49}
                  x2={60 + Math.cos(tickAngle) * (major ? 56 : 54)}
                  y2={60 + Math.sin(tickAngle) * (major ? 56 : 54)}
                  className={major ? 'text-ink-3' : 'text-ink-3/50'}
                  stroke="currentColor"
                  strokeWidth={major ? 1.6 : 1}
                  strokeLinecap="round"
                />
              );
            })}

            <circle
              cx="60"
              cy="60"
              r={RADIUS}
              fill="none"
              className="text-ink-3/40"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray={`${SWEEP} ${CIRCUMFERENCE}`}
              strokeLinecap="round"
              transform="rotate(135 60 60)"
            />
            <circle
              cx="60"
              cy="60"
              r={RADIUS}
              fill="none"
              stroke={accent}
              strokeWidth="2.4"
              strokeDasharray={`${Math.max(0.001, SWEEP * clamp01(value))} ${CIRCUMFERENCE}`}
              strokeLinecap="round"
              transform="rotate(135 60 60)"
            />

            <circle
              cx="60"
              cy="60"
              r="28"
              className="fill-surface-raised stroke-hairline"
              strokeWidth="1"
            />

            <g
              style={{
                transform: `rotate(${angle}deg)`,
                transformOrigin: '60px 60px',
                transition: 'transform 120ms cubic-bezier(.2,.8,.2,1)',
              }}
            >
              <line
                x1="60"
                y1="34"
                x2="60"
                y2="52"
                stroke="currentColor"
                className="text-ink-1"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>
          </svg>

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="pd-num-lg">{display}</span>
          </div>

          {agentTouch ? (
            <span
              key={agentTouch}
              aria-hidden
              className="dna-pulse pointer-events-none absolute right-1 top-1 h-2.5 w-2.5 rounded-full"
              style={{ background: accent }}
            />
          ) : null}
        </div>

        <button
          type="button"
          onClick={onToggleLock}
          aria-pressed={Boolean(locked)}
          aria-label={locked ? `Unlock ${label} for the agent` : `Lock ${label} from the agent`}
          title={locked ? 'Agent cannot move this macro' : 'Lock this macro from the agent'}
          className={`absolute -right-2.5 -top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-control border bg-surface-panel transition-colors ${
            locked
              ? 'border-warn/60 text-warn'
              : 'border-hairline text-ink-3 hover:border-ink-3/50 hover:text-ink-1'
          }`}
        >
          {locked ? <Lock size={13} aria-hidden /> : <LockOpen size={13} aria-hidden />}
        </button>
      </div>

      <div className="mt-2 w-full min-w-0 text-center">
        <p className="truncate text-body font-semibold text-ink-1">{label}</p>
        <p className="mt-0.5 truncate pd-hint text-ink-3" title={`${hint} · ${target}`}>
          {hint}
        </p>
      </div>

      <div className="mt-1 flex min-h-7 items-center justify-center">
        {onRelease ? (
          manual ? (
            <button
              type="button"
              onClick={onRelease}
              title={`Return this knob to section automation (${autoTarget})`}
              className="h-7 rounded-tag border border-hairline px-2 pd-hint text-ink-1 transition-colors hover:border-ink-3/50"
            >
              Manual · return
            </button>
          ) : (
            <span className="pd-hint text-ink-3" title={`Section automation owns this knob · next target ${autoTarget}`}>
              Auto
            </span>
          )
        ) : null}
      </div>
    </div>
  );
}
