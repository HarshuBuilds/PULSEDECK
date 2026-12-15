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
    <section
      aria-label="Macro rack"
      className="deck-skin deck-panel flex flex-col rounded-2xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex items-center gap-2">
        <Gauge size={14} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">Macro rack</h2>
        <span className="ml-auto font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
          Live
        </span>
      </div>

      <div className="mt-3 grid flex-1 grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-4 xl:grid-cols-2">
        {knobs.map((knob) => (
          <Knob key={knob.id} {...knob} />
        ))}
      </div>

      {groove ? (
        <div className="mt-3 space-y-2 border-t border-white/[0.08] pt-3" data-agent-target="groove">
          <label className="flex items-center gap-2 text-[11px] font-medium text-muted">
            Groove
            <select
              value={groove.groove}
              onChange={(event) => groove.onGroove(event.target.value as GrooveTemplateId)}
              aria-label="Groove template"
              className="ml-auto h-7 max-w-[58%] rounded-lg border border-white/[0.12] bg-deck-950 px-2 font-mono text-[11px] text-ink outline-none focus:border-white/30"
            >
              {Object.values(GROOVE_TEMPLATES).map((template) => (
                <option key={template.id} value={template.id}>
                  {template.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[11px] font-medium text-muted">
            Humanise
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(groove.humanize * 100)}
              onChange={(event) => groove.onHumanize(Number(event.target.value) / 100)}
              aria-label="Humanise amount"
              className="ml-auto w-[52%] accent-current"
              style={{ color: accent }}
            />
            <span className="w-8 text-right font-mono text-[11px] tabular-nums text-ink">
              {Math.round(groove.humanize * 100)}%
            </span>
          </label>
        </div>
      ) : null}

      <p className="mt-4 border-t border-white/[0.08] pt-2.5 text-[11px] leading-relaxed text-muted">
        Drag or scroll · double-click resets · lock blocks agent edits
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
    <div className="flex flex-col items-center" data-agent-target={`knob-${id}`}>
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
          className="relative h-[96px] w-[96px] cursor-ns-resize touch-none select-none rounded-full outline-none"
        >
          <svg viewBox="0 0 120 120" className="h-full w-full overflow-visible">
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
                  stroke={major ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.12)'}
                  strokeWidth={major ? 1.8 : 1.1}
                  strokeLinecap="round"
                />
              );
            })}

            <circle
              cx="60"
              cy="60"
              r={RADIUS}
              fill="none"
              stroke="rgba(255,255,255,0.09)"
              strokeWidth="6.5"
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
              strokeWidth="6.5"
              strokeDasharray={`${Math.max(0.001, SWEEP * clamp01(value))} ${CIRCUMFERENCE}`}
              strokeLinecap="round"
              transform="rotate(135 60 60)"
              opacity="0.92"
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
                y1="60"
                x2="60"
                y2="25"
                stroke={accent}
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <circle cx="60" cy="25" r="3.2" fill={accent} />
            </g>

            <circle
              cx="60"
              cy="60"
              r="28"
              style={{ fill: 'var(--color-deck-850)' }}
              stroke="rgba(255,255,255,0.12)"
            />
          </svg>

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="font-mono text-[11px] font-semibold tabular-nums text-ink">
              {display}
            </span>
          </div>

          {agentTouch ? (
            <span
              key={agentTouch}
              aria-hidden
              className="dna-pulse pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full"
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
          className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-md border transition-colors"
          style={{
            borderColor: locked ? 'rgba(229,176,79,0.6)' : 'rgba(255,255,255,0.14)',
            background: 'var(--color-deck-850)',
            color: locked ? 'var(--color-warn)' : 'var(--color-muted)',
          }}
        >
          {locked ? <Lock size={10} /> : <LockOpen size={10} />}
        </button>
      </div>

      <div className="mt-1.5 w-full text-center">
        <p className="flex items-center justify-center gap-1.5 text-[12px] font-semibold text-ink">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: value > 0.02 ? accent : 'rgba(255,255,255,0.2)',
              boxShadow: value > 0.02 ? `0 0 7px ${accent}` : undefined,
            }}
          />
          {label}
        </p>
        <p className="mt-0.5 truncate text-[11px] text-muted" title={`${hint} · ${target}`}>
          {hint}
        </p>
      </div>

      <div className="mt-1.5 flex h-5 items-center justify-center">
        {onRelease ? (
          manual ? (
            <button
              type="button"
              onClick={onRelease}
              title={`Return this knob to section automation (${autoTarget})`}
              className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors"
              style={{ borderColor: `${accent}70`, background: `${accent}14`, color: accent }}
            >
              manual ↺
            </button>
          ) : (
            <span
              title={`Section automation owns this knob · next target ${autoTarget}`}
              className="font-mono text-[10px] text-muted"
            >
              auto
            </span>
          )
        ) : null}
      </div>
    </div>
  );
}
