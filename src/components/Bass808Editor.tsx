import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MousePointer2, Trash2, X } from 'lucide-react';
import type { Titan808Params } from '../audio/voices/titan808';
import { degreeToNoteName, getScale } from '../music/scales';
import type { ScaleName, StepEvent } from '../types/studio';

export interface Bass808EditorProps {
  steps: StepEvent[];
  scale: ScaleName;
  accent: string;
  playing: boolean;
  liveStep: number;
  /** Played loop length in steps; the playhead reads `liveStep % loopLength`. */
  loopLength: number;
  params: Titan808Params;
  automation: number[] | null;
  drive: number;
  onSteps: (steps: StepEvent[], label: string) => void;
  onParams: (patch: Partial<Titan808Params>) => void;
  onDrive: (value: number) => void;
  onAutomation: (points: number[] | null) => void;
  onClose: () => void;
}

const LOW_DEGREE = -5;
const HIGH_DEGREE = 12;
const ROWS = HIGH_DEGREE - LOW_DEGREE + 1;
const STEPS = 16;
const ROW_HEIGHT = 15;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

interface DragState {
  step: number;
  startStep: number;
  startDegree: number;
  startLength: number;
  startX: number;
  startY: number;
  mode: 'move' | 'resize';
}

/**
 * Dedicated Titan 808 editor. The piano roll, glide, sound-design and filter
 * automation all read and write the same `StepEvent[]` and engine parameters
 * the Agent Bridge drives — there is no separate editor-only copy.
 */
export function Bass808Editor({
  steps,
  scale,
  accent,
  playing,
  liveStep,
  loopLength,
  params,
  automation,
  drive,
  onSteps,
  onParams,
  onDrive,
  onAutomation,
  onClose,
}: Bass808EditorProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<StepEvent[] | null>(null);
  /** 1× or 2× grid scale; 2× widens the cells and scrolls horizontally. */
  const [zoom, setZoom] = useState(1);
  const drag = useRef<DragState | null>(null);
  const rollRef = useRef<HTMLDivElement | null>(null);
  const paintVelocity = useRef<number | null>(null);
  const paintAutomation = useRef(false);

  const view = draft ?? steps;
  const playedStep = liveStep >= 0 ? liveStep % Math.max(1, loopLength) : -1;
  const notes = useMemo(() => view.filter((event) => event.active), [view]);
  const selectedNote = selected !== null ? view[selected] : undefined;

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const state = drag.current;
      const roll = rollRef.current;
      if (state && roll) {
        const rect = roll.getBoundingClientRect();
        const colWidth = rect.width / STEPS;
        const deltaSteps = Math.round((event.clientX - state.startX) / Math.max(4, colWidth));
        const deltaRows = Math.round((event.clientY - state.startY) / ROW_HEIGHT);

        setDraft((current) => {
          const base = current ?? steps;
          if (state.mode === 'resize') {
            return base.map((entry) =>
              entry.step === state.step
                ? {
                    ...entry,
                    length: Math.min(8, Math.max(1, state.startLength + deltaSteps)),
                  }
                : entry,
            );
          }
          const targetStep = Math.min(STEPS - 1, Math.max(0, state.startStep + deltaSteps));
          const targetDegree = Math.min(
            HIGH_DEGREE,
            Math.max(LOW_DEGREE, state.startDegree - deltaRows),
          );
          if (targetStep === state.startStep && targetDegree === state.startDegree) return base;
          const moved = [...base];
          const sourceIndex = moved.findIndex((entry) => entry.step === state.step);
          const source = moved[sourceIndex];
          if (!source) return base;
          const targetIndex = moved.findIndex((entry) => entry.step === targetStep);
          const target = moved[targetIndex];
          if (!target) return base;
          // Swap with an occupied step so a drag never silently deletes a note.
          moved[targetIndex] = { ...source, step: targetStep, degree: targetDegree };
          moved[sourceIndex] = target.active
            ? { ...target, step: state.step, degree: target.degree }
            : { step: state.step, active: false, velocity: 0 };
          return moved;
        });
        return;
      }

      if (paintVelocity.current !== null) {
        const element = document.elementFromPoint(event.clientX, event.clientY);
        const index = Number((element as HTMLElement | null)?.dataset?.velocityStep);
        if (Number.isFinite(index) && index >= 0) {
          setDraft((current) =>
            (current ?? steps).map((entry) =>
              entry.step === index ? { ...entry, velocity: paintVelocity.current ?? 0.5 } : entry,
            ),
          );
        }
      }

      if (paintAutomation.current && automation) {
        const element = document.elementFromPoint(event.clientX, event.clientY);
        const index = Number((element as HTMLElement | null)?.dataset?.automationStep);
        if (Number.isFinite(index) && index >= 0) {
          const rect = (element as HTMLElement).getBoundingClientRect();
          const value = clamp01(1 - (event.clientY - rect.top) / rect.height);
          onAutomation(automation.map((point, at) => (at === index ? value : point)));
        }
      }
    };

    const up = () => {
      if (drag.current && draft) {
        onSteps(draft, 'Edited 808 notes');
      }
      drag.current = null;
      paintVelocity.current = null;
      paintAutomation.current = false;
      setDraft(null);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [automation, draft, onAutomation, onSteps, steps]);

  const write = (next: StepEvent[], label: string) => {
    onSteps(next, label);
  };

  const addNote = (step: number, degree: number) => {
    const next = view.map((entry) =>
      entry.step === step
        ? { ...entry, active: true, degree, velocity: 0.8, length: entry.length ?? 1 }
        : entry,
    );
    write(next, `Placed 808 note on step ${step + 1}`);
    setSelected(step);
  };

  const deleteNote = (step: number) => {
    write(
      view.map((entry) =>
        entry.step === step ? { ...entry, active: false, glide: false } : entry,
      ),
      'Removed 808 note',
    );
    setSelected(null);
  };

  const setAll = (patch: Partial<Titan808Params>) => onParams(patch);

  return (
    <section
      aria-label="Titan 808 editor"
      className="deck-skin overflow-hidden rounded-xl border bg-deck-900/85"
      style={{ borderColor: `${accent}44` }}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">
          Titan 808 · instrument editor
        </h2>
        <span className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
          {notes.length} notes · {getScale(scale).label} · click grid to place, drag to move,
          right edge to resize
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted transition-colors hover:text-ink"
        >
          <X size={9} />
          Close
        </button>
      </header>

      <div className="grid gap-3 p-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        {/* ---------------------------- piano roll ---------------------------- */}
        <div className="min-w-0">
          <div className="mb-1 flex items-center justify-between font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
            <span className="flex items-center gap-1.5">
              Piano roll · 1 bar
              {([1, 2] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setZoom(level)}
                  aria-pressed={zoom === level}
                  aria-label={`Zoom ${level}×`}
                  title={level === 1 ? 'Fit the bar' : 'Zoom in and scroll the grid'}
                  className="rounded border px-1 py-px text-[6px] uppercase tracking-[0.1em] transition-colors"
                  style={{
                    borderColor: zoom === level ? `${accent}88` : 'rgba(255,255,255,0.12)',
                    color: zoom === level ? accent : '#85858f',
                  }}
                >
                  {level}×
                </button>
              ))}
            </span>
            <span className="flex items-center gap-1">
              <MousePointer2 size={8} />
              {playing ? `playhead ${String(Math.max(0, playedStep) + 1).padStart(2, '0')}` : 'stopped'}
            </span>
          </div>

          <div className="rounded-lg border border-white/[0.07] bg-deck-950/60">
            <div className="flex">
              {/* keyboard */}
              <div className="w-11 shrink-0 border-r border-white/[0.06]">
                {Array.from({ length: ROWS }, (_, row) => {
                  const degree = HIGH_DEGREE - row;
                  const label = degreeToNoteName(scale, degree);
                  const root = degree === 0 || degree % 7 === 0;
                  return (
                    <div
                      key={degree}
                      className="flex items-center justify-end pr-1 font-mono text-[7px] tabular-nums"
                      style={{
                        height: ROW_HEIGHT,
                        color: root ? accent : '#6b6b75',
                        background: root ? `${accent}12` : undefined,
                      }}
                    >
                      {label}
                    </div>
                  );
                })}
              </div>

              {/* grid */}
              <div className="min-w-0 flex-1 overflow-x-auto">
              <div
                ref={rollRef}
                className="relative"
                style={{ minWidth: `${zoom * 100}%`, height: ROWS * ROW_HEIGHT }}
              >
                <div className="absolute inset-0">
                  {Array.from({ length: ROWS }, (_, row) => (
                    <div
                      key={row}
                      className="flex"
                      style={{
                        height: ROW_HEIGHT,
                        background: (HIGH_DEGREE - row) % 7 === 0 ? 'rgba(255,255,255,0.022)' : undefined,
                      }}
                    >
                      {Array.from({ length: STEPS }, (_, step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => addNote(step, HIGH_DEGREE - row)}
                          aria-label={`Place note at step ${step + 1}, ${degreeToNoteName(
                            scale,
                            HIGH_DEGREE - row,
                          )}`}
                          className="min-w-0 flex-1 border-r border-white/[0.035] transition-colors hover:bg-white/[0.05]"
                          style={{
                            background:
                              playing && playedStep === step ? `${accent}14` : undefined,
                            borderLeft:
                              step % 4 === 0 ? '1px solid rgba(255,255,255,0.09)' : undefined,
                          }}
                        />
                      ))}
                    </div>
                  ))}
                </div>

                {/* notes */}
                <div className="pointer-events-none absolute inset-0">
                  {notes.map((note) => {
                    const degree = note.degree ?? 0;
                    if (degree < LOW_DEGREE || degree > HIGH_DEGREE) return null;
                    const top = (HIGH_DEGREE - degree) * ROW_HEIGHT + 1;
                    const length = Math.min(STEPS - note.step, Math.max(1, note.length ?? 1));
                    const isSelected = selected === note.step;
                    return (
                      <div
                        key={note.step}
                        className="pointer-events-auto absolute flex items-center rounded-sm border"
                        style={{
                          top,
                          height: ROW_HEIGHT - 2,
                          left: `${(note.step / STEPS) * 100}%`,
                          width: `calc(${(length / STEPS) * 100}% - 2px)`,
                          borderColor: isSelected ? '#fff' : `${accent}cc`,
                          background: `linear-gradient(180deg, ${accent}dd, ${accent}99)`,
                          boxShadow: isSelected ? `0 0 0 1px ${accent}` : undefined,
                          cursor: 'grab',
                          touchAction: 'none',
                        }}
                        role="button"
                        tabIndex={0}
                        aria-label={`808 note ${degreeToNoteName(scale, degree)} on step ${
                          note.step + 1
                        }, length ${length}`}
                        onPointerDown={(event) => {
                          event.preventDefault();
                          setSelected(note.step);
                          drag.current = {
                            step: note.step,
                            startStep: note.step,
                            startDegree: degree,
                            startLength: length,
                            startX: event.clientX,
                            startY: event.clientY,
                            mode: 'move',
                          };
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Delete' || event.key === 'Backspace') {
                            event.preventDefault();
                            deleteNote(note.step);
                          }
                        }}
                      >
                        <span className="truncate px-1 font-mono text-[7px] font-semibold text-black/75">
                          {note.glide ? '↗ ' : ''}
                          {degreeToNoteName(scale, degree)}
                        </span>
                        <span
                          role="separator"
                          aria-label="Resize note"
                          className="ml-auto h-full w-1.5 cursor-ew-resize rounded-r-sm bg-black/25"
                          onPointerDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setSelected(note.step);
                            drag.current = {
                              step: note.step,
                              startStep: note.step,
                              startDegree: degree,
                              startLength: length,
                              startX: event.clientX,
                              startY: event.clientY,
                              mode: 'resize',
                            };
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              </div>
            </div>
          </div>

          {/* velocity lane */}
          <div className="mt-2">
            <p className="mb-1 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
              Note velocity · drag to set
            </p>
            <div className="flex h-12 items-end gap-[2px] rounded-md border border-white/[0.07] bg-deck-950/60 p-1">
              {view.map((event) => (
                <div
                  key={event.step}
                  data-velocity-step={event.step}
                  onPointerDown={(pointerEvent) => {
                    pointerEvent.preventDefault();
                    const rect = pointerEvent.currentTarget.getBoundingClientRect();
                    const value = clamp01(1 - (pointerEvent.clientY - rect.top) / rect.height);
                    paintVelocity.current = value;
                    setDraft(
                      view.map((entry) =>
                        entry.step === event.step ? { ...entry, velocity: value } : entry,
                      ),
                    );
                  }}
                  className="flex h-full min-w-0 flex-1 cursor-ns-resize items-end"
                  title={`Step ${event.step + 1} · velocity ${event.velocity.toFixed(2)}${
                    event.active ? '' : ' · rest'
                  }`}
                >
                  <span
                    className="w-full rounded-sm"
                    style={{
                      height: `${Math.max(3, event.velocity * 100)}%`,
                      background: event.active
                        ? `linear-gradient(180deg, ${accent}dd, ${accent}55)`
                        : 'rgba(255,255,255,0.08)',
                      opacity: event.active ? 0.9 : 0.5,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* per-note controls */}
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-white/[0.07] bg-deck-950/60 px-2 py-1.5">
            <span className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
              {selectedNote && selectedNote.active
                ? `Step ${selectedNote.step + 1} · ${degreeToNoteName(
                    scale,
                    selectedNote.degree ?? 0,
                  )}`
                : 'Select a note'}
            </span>

            <button
              type="button"
              disabled={!selectedNote?.active}
              onClick={() => {
                if (!selectedNote) return;
                write(
                  view.map((entry) =>
                    entry.step === selectedNote.step ? { ...entry, glide: !entry.glide } : entry,
                  ),
                  'Toggled 808 glide',
                );
              }}
              aria-pressed={Boolean(selectedNote?.glide)}
              className="rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em] disabled:opacity-35"
              style={{
                borderColor: selectedNote?.glide ? `${accent}99` : 'rgba(255,255,255,0.12)',
                color: selectedNote?.glide ? accent : '#a1a1aa',
              }}
              title="Legato glide into this note"
            >
              Glide {selectedNote?.glide ? 'on' : 'off'}
            </button>

            <button
              type="button"
              disabled={!selectedNote?.active}
              onClick={() => {
                if (!selectedNote) return;
                write(
                  view.map((entry) =>
                    entry.step === selectedNote.step
                      ? { ...entry, degree: (entry.degree ?? 0) + 1 }
                      : entry,
                  ),
                  'Transposed 808 note',
                );
              }}
              className="rounded border border-white/10 p-0.5 text-muted disabled:opacity-35"
              aria-label="Transpose note up"
              title="Transpose up one scale degree"
            >
              <ChevronUp size={10} />
            </button>
            <button
              type="button"
              disabled={!selectedNote?.active}
              onClick={() => {
                if (!selectedNote) return;
                write(
                  view.map((entry) =>
                    entry.step === selectedNote.step
                      ? { ...entry, degree: (entry.degree ?? 0) - 1 }
                      : entry,
                  ),
                  'Transposed 808 note',
                );
              }}
              className="rounded border border-white/10 p-0.5 text-muted disabled:opacity-35"
              aria-label="Transpose note down"
              title="Transpose down one scale degree"
            >
              <ChevronDown size={10} />
            </button>

            <button
              type="button"
              disabled={!selectedNote?.active}
              onClick={() => selectedNote && deleteNote(selectedNote.step)}
              className="ml-auto flex items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em] text-muted disabled:opacity-35"
              title="Delete the selected note"
            >
              <Trash2 size={9} />
              Delete
            </button>
          </div>
        </div>

        {/* ------------------------ sound design + automation ------------------------ */}
        <div className="min-w-0">
          <p className="mb-1 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
            Sound design · live on the graph
          </p>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            <Slider
              label="Attack"
              value={params.attackSec}
              min={0.001}
              max={0.05}
              step={0.001}
              display={`${Math.round(params.attackSec * 1000)} ms`}
              accent={accent}
              onChange={(value) => setAll({ attackSec: value })}
            />
            <Slider
              label="Decay"
              value={params.decaySec}
              min={0.08}
              max={1.2}
              step={0.01}
              display={`${Math.round(params.decaySec * 1000)} ms`}
              accent={accent}
              onChange={(value) => setAll({ decaySec: value })}
            />
            <Slider
              label="Sub"
              value={params.subLevel}
              min={0}
              max={1}
              step={0.01}
              display={`${Math.round(params.subLevel * 100)}%`}
              accent={accent}
              onChange={(value) => setAll({ subLevel: value })}
            />
            <Slider
              label="Cutoff"
              value={Math.log(params.lowpassHz / 120) / Math.log(6000 / 120)}
              min={0}
              max={1}
              step={0.005}
              display={
                params.lowpassHz >= 1000
                  ? `${(params.lowpassHz / 1000).toFixed(2)} kHz`
                  : `${Math.round(params.lowpassHz)} Hz`
              }
              accent={accent}
              onChange={(value) => setAll({ lowpassHz: 120 * (6000 / 120) ** value })}
            />
            <Slider
              label="Resonance"
              value={params.resonance}
              min={0.1}
              max={12}
              step={0.1}
              display={params.resonance.toFixed(1)}
              accent={accent}
              onChange={(value) => setAll({ resonance: value })}
            />
            <Slider
              label="Drive"
              value={drive}
              min={0}
              max={1}
              step={0.01}
              display={`${Math.round(drive * 100)}%`}
              accent={accent}
              onChange={onDrive}
            />
            <Slider
              label="Glide time"
              value={params.glideSec}
              min={0.01}
              max={0.3}
              step={0.005}
              display={`${Math.round(params.glideSec * 1000)} ms`}
              accent={accent}
              onChange={(value) => setAll({ glideSec: value })}
            />
          </div>

          <div className="mt-3 flex items-center justify-between">
            <p className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
              Filter automation · draw over 16 steps
            </p>
            <button
              type="button"
              onClick={() => onAutomation(automation ? null : Array.from({ length: STEPS }, () => 0.5))}
              className="rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em]"
              style={{
                borderColor: automation ? `${accent}88` : 'rgba(255,255,255,0.12)',
                color: automation ? accent : '#a1a1aa',
              }}
              title={automation ? 'Remove the automation curve' : 'Add a flat automation curve'}
            >
              {automation ? 'Clear' : 'Add'}
            </button>
          </div>

          <div className="mt-1 flex h-[92px] items-stretch gap-[2px] rounded-md border border-white/[0.07] bg-deck-950/60 p-1">
            {(automation ?? Array.from({ length: STEPS }, () => 0.5)).map((point, step) => (
              <div
                key={step}
                data-automation-step={step}
                onPointerDown={(event) => {
                  if (!automation) return;
                  event.preventDefault();
                  paintAutomation.current = true;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const value = clamp01(1 - (event.clientY - rect.top) / rect.height);
                  onAutomation(automation.map((entry, at) => (at === step ? value : entry)));
                }}
                className={`flex min-w-0 flex-1 items-end ${automation ? 'cursor-ns-resize' : 'opacity-30'}`}
                title={`Step ${step + 1} · cutoff ${Math.round(160 + point * 3200)} Hz`}
              >
                <span
                  className="w-full rounded-sm"
                  style={{
                    height: `${Math.max(2, point * 100)}%`,
                    background: automation
                      ? `linear-gradient(180deg, ${accent}99, ${accent}22)`
                      : 'rgba(255,255,255,0.1)',
                  }}
                />
              </div>
            ))}
          </div>
          <p className="mt-1 font-mono text-[7px] uppercase leading-relaxed tracking-[0.1em] text-muted">
            160 Hz – 3.4 kHz per step · applied at the scheduled 808 hit
          </p>
        </div>
      </div>
    </section>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  display,
  accent,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  accent: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block min-w-0" title={`${label} · ${display}`}>
      <span className="flex items-baseline justify-between font-mono text-[7px] uppercase tracking-[0.12em]">
        <span className="text-muted">{label}</span>
        <span className="tabular-nums text-ink">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
        className="mt-0.5 h-0.5 w-full cursor-pointer appearance-none rounded-full bg-white/15"
        style={{ accentColor: accent }}
      />
    </label>
  );
}
