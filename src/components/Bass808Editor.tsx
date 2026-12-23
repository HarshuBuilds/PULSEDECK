import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MousePointer2, Trash2, X } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import type { Titan808Params } from '../audio/voices/titan808';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';
import { isModalDialogOpen } from '../hooks/useStudioShortcuts';
import { degreeToNoteName, getScale } from '../music/scales';
import type { ScaleName, StepEvent } from '../types/studio';

export interface Bass808EditorProps {
  steps: StepEvent[];
  scale: ScaleName;
  accent: string;
  playing: boolean;
  liveStep: number;
  engine?: AudioEngine;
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
const ROW_HEIGHT = 28;
/** Every grid cell, velocity bar and automation bar keeps a 28px pointer target. */
const CELL_MIN = 28;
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
  engine,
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
  const playhead = useEnginePlayhead(engine);
  const isPlaying = playhead ? playhead.playing : playing;
  const currentStep = playhead ? playhead.step : liveStep;

  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<StepEvent[] | null>(null);
  const draftRef = useRef<StepEvent[] | null>(null);
  const updateDraft = (updater: StepEvent[] | null | ((curr: StepEvent[] | null) => StepEvent[] | null)) => {
    const next = typeof updater === 'function' ? updater(draftRef.current) : updater;
    draftRef.current = next;
    setDraft(next);
  };
  /** 1× or 2× grid scale; 2× widens the cells and scrolls horizontally. */
  const [zoom, setZoom] = useState(1);
  const drag = useRef<DragState | null>(null);
  const rollRef = useRef<HTMLDivElement | null>(null);
  const paintVelocity = useRef<number | null>(null);
  const paintAutomation = useRef(false);

  const liveRef = useRef({ steps, automation, onSteps, onAutomation, onClose });
  liveRef.current = { steps, automation, onSteps, onAutomation, onClose };

  const view = draft ?? steps;
  const playedStep = currentStep >= 0 ? currentStep % Math.max(1, loopLength) : -1;
  const notes = useMemo(() => view.filter((event) => event.active), [view]);
  const selectedNote = selected !== null ? view[selected] : undefined;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isModalDialogOpen()) return;
      event.preventDefault();
      liveRef.current.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const state = drag.current;
      const roll = rollRef.current;
      const { steps: curSteps, automation: curAuto, onAutomation: commitAuto } = liveRef.current;
      if (state && roll) {
        const rect = roll.getBoundingClientRect();
        const colWidth = rect.width / STEPS;
        const deltaSteps = Math.round((event.clientX - state.startX) / Math.max(4, colWidth));
        const deltaRows = Math.round((event.clientY - state.startY) / ROW_HEIGHT);

        updateDraft((current) => {
          const base = current ?? curSteps;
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
          updateDraft((current) =>
            (current ?? curSteps).map((entry) =>
              entry.step === index ? { ...entry, velocity: paintVelocity.current ?? 0.5 } : entry,
            ),
          );
        }
      }

      if (paintAutomation.current && curAuto) {
        const element = document.elementFromPoint(event.clientX, event.clientY);
        const index = Number((element as HTMLElement | null)?.dataset?.automationStep);
        if (Number.isFinite(index) && index >= 0) {
          const rect = (element as HTMLElement).getBoundingClientRect();
          const value = clamp01(1 - (event.clientY - rect.top) / rect.height);
          commitAuto(curAuto.map((point, at) => (at === index ? value : point)));
        }
      }
    };

    const up = () => {
      if ((drag.current || paintVelocity.current !== null) && draftRef.current) {
        liveRef.current.onSteps(draftRef.current, 'Edited 808 notes');
      }
      drag.current = null;
      paintVelocity.current = null;
      paintAutomation.current = false;
      updateDraft(null);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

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
        entry.step === step ? { ...entry, active: false, glide: false, length: 1 } : entry,
      ),
      'Removed 808 note',
    );
    setSelected(null);
  };

  const setAll = (patch: Partial<Titan808Params>) => onParams(patch);
  const laneWidth = `max(${zoom * 100}%, ${STEPS * CELL_MIN * zoom}px)`;

  return (
    <section aria-label="Titan 808 editor" className="pd-panel overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-hairline px-4 py-3">
        <h2 className="pd-head">Titan 808</h2>
        <p className="pd-hint flex items-baseline gap-1.5">
          <span className="pd-num text-ink-1">{notes.length}</span>
          <span>{notes.length === 1 ? 'note' : 'notes'}</span>
          <span aria-hidden className="text-ink-3">
            ·
          </span>
          <span>{getScale(scale).label}</span>
        </p>
        <button type="button" onClick={onClose} className="pd-btn pd-btn-ghost ml-auto h-8">
          <X size={14} aria-hidden />
          Close
        </button>
      </header>

      <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        {/* ---------------------------- piano roll ---------------------------- */}
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="pd-hint text-ink-2">One bar, sixteen steps</span>
            <div
              role="group"
              aria-label="Grid zoom"
              className="flex h-8 items-center divide-x divide-hairline overflow-hidden rounded-control border border-hairline"
            >
              {([1, 2] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setZoom(level)}
                  aria-pressed={zoom === level}
                  aria-label={`Zoom ${level}×`}
                  title={level === 1 ? 'Fit the bar' : 'Zoom in and scroll the grid'}
                  className={`h-full px-2.5 pd-num transition-colors ${
                    zoom === level ? 'bg-surface-raised text-ink-1' : 'text-ink-2 hover:text-ink-1'
                  }`}
                >
                  {level}×
                </button>
              ))}
            </div>
            <span className="ml-auto flex items-center gap-1.5 pd-hint text-ink-3">
              <MousePointer2 size={13} aria-hidden />
              {isPlaying ? (
                <>
                  Playing
                  <span className="pd-num text-ink-1">
                    step {String(Math.max(0, playedStep) + 1).padStart(2, '0')}
                  </span>
                </>
              ) : (
                'Stopped'
              )}
            </span>
          </div>

          <div className="overflow-hidden rounded-card border border-hairline bg-surface-well">
            <div className="flex">
              {/* keyboard */}
              <div className="w-14 shrink-0 border-r border-hairline">
                {Array.from({ length: ROWS }, (_, row) => {
                  const degree = HIGH_DEGREE - row;
                  const label = degreeToNoteName(scale, degree);
                  const root = degree === 0 || degree % 7 === 0;
                  return (
                    <div
                      key={degree}
                      className={`flex items-center justify-end pr-2 ${root ? 'bg-surface-raised/70' : ''}`}
                      style={{ height: ROW_HEIGHT }}
                    >
                      <span className={`pd-num ${root ? 'text-accent-soft' : 'text-ink-3'}`}>
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* grid */}
              <div className="deck-scroll min-w-0 flex-1 overflow-x-auto">
                <div
                  ref={rollRef}
                  className="relative"
                  style={{ minWidth: laneWidth, height: ROWS * ROW_HEIGHT }}
                >
                  <div className="absolute inset-0">
                    {Array.from({ length: ROWS }, (_, row) => (
                      <div
                        key={row}
                        className={`flex ${(HIGH_DEGREE - row) % 7 === 0 ? 'bg-surface-raised/50' : ''}`}
                        style={{ height: ROW_HEIGHT }}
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
                            className={`min-w-0 flex-1 border-r border-hairline/60 transition-colors hover:bg-ink-1/[0.06] ${
                              step % 4 === 0 ? 'border-l border-l-ink-3/30' : ''
                            }`}
                            style={
                              isPlaying && playedStep === step
                                ? { background: `${accent}18` }
                                : undefined
                            }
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
                          className={`pointer-events-auto absolute flex items-center rounded-tag border border-ch-bass bg-ch-bass ${
                            isSelected ? 'outline outline-1 outline-ink-1' : ''
                          }`}
                          style={{
                            top,
                            height: ROW_HEIGHT - 3,
                            left: `${(note.step / STEPS) * 100}%`,
                            width: `calc(${(length / STEPS) * 100}% - 2px)`,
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
                          <span className="truncate px-1.5 pd-num text-surface-deep">
                            {note.glide ? '↗ ' : ''}
                            {degreeToNoteName(scale, degree)}
                          </span>
                          <span
                            role="separator"
                            aria-label="Resize note"
                            className="ml-auto h-full w-3 cursor-ew-resize rounded-r-tag bg-surface-deep/25"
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
          <div className="mt-3">
            <p className="mb-1.5 pd-hint text-ink-2">
              Note velocity <span className="text-ink-3">— drag a bar up or down</span>
            </p>
            <div className="deck-scroll overflow-x-auto">
              <div
                className="flex h-16 items-end gap-1 rounded-card border border-hairline bg-surface-well p-1.5"
                style={{ minWidth: laneWidth }}
              >
                {view.map((event) => (
                  <div
                    key={event.step}
                    data-velocity-step={event.step}
                    onPointerDown={(pointerEvent) => {
                      pointerEvent.preventDefault();
                      const rect = pointerEvent.currentTarget.getBoundingClientRect();
                      const value = clamp01(1 - (pointerEvent.clientY - rect.top) / rect.height);
                      paintVelocity.current = value;
                      updateDraft(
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
                      className={`w-full rounded-tag ${
                        event.active ? 'bg-ch-bass' : 'bg-ink-1/10'
                      }`}
                      style={{ height: `${Math.max(5, event.velocity * 100)}%` }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* per-note controls */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-card border border-hairline bg-surface-well px-2.5 py-1.5">
            {selectedNote && selectedNote.active ? (
              <span className="pd-num text-ink-1">
                Step {selectedNote.step + 1} · {degreeToNoteName(scale, selectedNote.degree ?? 0)}
              </span>
            ) : (
              <span className="pd-hint text-ink-3">
                Select a note to glide, transpose or delete it
              </span>
            )}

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
              className="pd-btn pd-btn-secondary ml-auto h-8 text-sm"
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
              className="flex h-7 w-7 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:text-ink-1 disabled:opacity-40"
              aria-label="Transpose note up"
              title="Transpose up one scale degree"
            >
              <ChevronUp size={14} aria-hidden />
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
              className="flex h-7 w-7 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:text-ink-1 disabled:opacity-40"
              aria-label="Transpose note down"
              title="Transpose down one scale degree"
            >
              <ChevronDown size={14} aria-hidden />
            </button>

            <button
              type="button"
              disabled={!selectedNote?.active}
              onClick={() => selectedNote && deleteNote(selectedNote.step)}
              className="pd-btn pd-btn-ghost h-8 text-sm text-ink-3 hover:bg-danger/10 hover:text-danger"
              title="Delete the selected note"
            >
              <Trash2 size={13} aria-hidden />
              Delete
            </button>
          </div>
        </div>

        {/* ------------------------ sound design + automation ------------------------ */}
        <div className="min-w-0">
          <p className="mb-2 pd-hint text-ink-2">Sound design</p>

          <div className="pd-well divide-y divide-hairline px-3">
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

          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="pd-hint text-ink-2">Filter automation</p>
            {automation ? (
              <button
                type="button"
                onClick={() => onAutomation(null)}
                className="pd-btn pd-btn-ghost h-8 text-ink-3 hover:bg-danger/10 hover:text-danger"
                title="Remove the automation curve"
              >
                Clear curve
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onAutomation(Array.from({ length: STEPS }, () => 0.5))}
                className="pd-btn pd-btn-primary h-8"
                title="Add a flat automation curve across the sixteen steps"
              >
                Add curve
              </button>
            )}
          </div>

          <div className="deck-scroll mt-1.5 overflow-x-auto">
            <div
              className="flex h-[104px] items-stretch gap-1 rounded-card border border-hairline bg-surface-well p-1.5"
              style={{ minWidth: `max(100%, ${STEPS * CELL_MIN}px)` }}
            >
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
                  className={`flex min-w-0 flex-1 items-end ${
                    automation ? 'cursor-ns-resize' : 'opacity-30'
                  }`}
                  title={`Step ${step + 1} · cutoff ${Math.round(160 + point * 3200)} Hz`}
                >
                  <span
                    className={`w-full rounded-tag ${automation ? 'bg-ink-2/80' : 'bg-ink-1/15'}`}
                    style={{ height: `${Math.max(4, point * 100)}%` }}
                  />
                </div>
              ))}
            </div>
          </div>
          <p className="mt-1.5 pd-hint text-ink-3">
            Cutoff spans 160 Hz to 3.4 kHz per step and is applied when the 808 hit is scheduled.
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
    <label className="flex h-9 min-w-0 items-center gap-3" title={`${label} · ${display}`}>
      <span className="w-[80px] shrink-0 text-body text-ink-1">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
        className="accent-current min-w-0 flex-1"
        style={{ color: accent }}
      />
      <span className="pd-num w-[68px] shrink-0 text-right text-ink-1">{display}</span>
    </label>
  );
}
