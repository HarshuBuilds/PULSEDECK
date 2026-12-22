import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ClipboardPaste,
  Copy,
  ChevronsDown,
  ChevronsUp,
  Plus,
  Trash2,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import type { NoteEvent, NoteExpression, TrackChannel } from '../types/universal';
import { TICKS_PER_QUARTER, TICKS_PER_STEP, sortNoteEvents } from '../types/universal';
import type { ScaleName } from '../types/studio';
import {
  NOTE_GRIDS,
  addChordAt,
  copySelection,
  gridTicksFor,
  hasPitchAt,
  pasteSelection,
  quantizeNotes,
  rampVelocity,
  removePitch,
  removeSelection,
  selectInRect,
  setEventDuration,
  setEventVelocity,
  snapTickTo,
  stampChordProgression,
  toggleNoteAt,
  transposeSelection,
  type NoteClipboard,
} from '../music/noteEditing';
import {
  attachQwertyInput,
  isMidiSupported,
  recordStepInput,
  requestMidiAccess,
  type LiveInputStatus,
} from '../audio/liveInput';
import {
  diatonicChord,
  midiNoteName,
  scaleNotes,
  theoryForLegacyScale,
} from '../music/theory';

export function nudgeSelectedNotes(
  notes: NoteEvent[],
  ids: readonly string[],
  deltaTicks: number,
  loopTicks: number,
): NoteEvent[] {
  if (ids.length === 0 || deltaTicks === 0) return notes;
  const loop = Math.max(TICKS_PER_STEP, Math.round(loopTicks));
  const idSet = new Set(ids);
  return sortNoteEvents(
    notes.map((note) =>
      idSet.has(note.id)
        ? { ...note, tick: (((note.tick + deltaTicks) % loop) + loop) % loop }
        : note,
    ),
  );
}

interface PianoRollProps {
  open: boolean;
  channel: TrackChannel | null;
  scale: ScaleName;
  meterSteps: number;
  accent: string;
  engine?: AudioEngine;
  playing?: boolean;
  liveStep?: number;
  onClose: () => void;
  onChange: (notes: NoteEvent[], label: string) => void;
  onPreview?: (pitch: number) => void;
}

const LENGTHS = [
  { label: '1/16', ticks: TICKS_PER_STEP },
  { label: '1/8', ticks: TICKS_PER_STEP * 2 },
  { label: '1/4', ticks: TICKS_PER_STEP * 4 },
  { label: '1/2', ticks: TICKS_PER_STEP * 8 },
  { label: '1 bar', ticks: TICKS_PER_STEP * 16 },
];

/** One-click progression stamp: degrees stay inside the project's scale. */
const STAMP_DEGREES = [0, 5, 3, 4];

/** The channel band: a lane keeps its own hue wherever its notes are drawn. */
const HUE_BY_ROLE: Record<string, string> = {
  drums: 'var(--ch-drums)',
  percussion: 'var(--ch-drums)',
  bass: 'var(--ch-bass)',
  keys: 'var(--ch-hook)',
  melody: 'var(--ch-hook)',
  guitars: 'var(--ch-hook)',
  brass: 'var(--ch-hook)',
  woodwinds: 'var(--ch-hook)',
  world: 'var(--ch-hook)',
  pads: 'var(--ch-pad)',
  strings: 'var(--ch-pad)',
  choir: 'var(--ch-pad)',
  synth: 'var(--ch-pad)',
};

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

interface Marquee {
  anchorStep: number;
  anchorPitch: number;
  step: number;
  pitch: number;
}

export function PianoRoll({
  open,
  channel,
  scale,
  meterSteps,
  accent,
  engine,
  playing = false,
  liveStep = -1,
  onClose,
  onChange,
  onPreview,
}: PianoRollProps) {
  const playhead = useEnginePlayhead(engine);
  const isPlaying = playhead ? playhead.playing : playing;
  const rawStep = playhead ? playhead.step : liveStep;
  const theory = useMemo(() => theoryForLegacyScale(scale), [scale]);
  const rows = useMemo(() => scaleNotes(theory.rootMidi, theory.scale, 2).reverse(), [theory]);
  const steps = useMemo(() => {
    if (!channel) return 16;
    return Math.max(meterSteps, Math.min(128, Math.round(channel.loopTicks / TICKS_PER_STEP)));
  }, [channel, meterSteps]);
  const activeStep = isPlaying && rawStep >= 0 ? rawStep % steps : -1;

  const dialogRef = useRef<HTMLElement | null>(null);
  useModalFocusTrap(open && channel !== null, dialogRef);

  const [lengthTicks, setLengthTicks] = useState(TICKS_PER_STEP);
  const [velocity, setVelocity] = useState(0.8);
  const [grid, setGrid] = useState('1/16');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  /** The record callback reads the cursor through a ref, so MIDI never tears down. */
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const [marquee, setMarquee] = useState<Marquee | null>(null);
  /** Roving focus: the grid is one tab stop and the arrow keys move between cells. */
  const [focusCell, setFocusCell] = useState<{ step: number; pitch: number } | null>(null);
  const [clipboard, setClipboard] = useState<NoteClipboard | null>(null);
  const [recording, setRecording] = useState(false);
  const [midiStatus, setMidiStatus] = useState<LiveInputStatus | null>(null);
  const [resizePreview, setResizePreview] = useState<{ noteId: string; durationTicks: number } | null>(
    null,
  );
  const resizePreviewRef = useRef<{ noteId: string; durationTicks: number } | null>(null);
  const resizeDrag = useRef<{
    noteId: string;
    startX: number;
    startDuration: number;
    stepWidth: number;
  } | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const skipClick = useRef(false);
  /** Pointer drag in progress: anchor cell, cell under the pointer, moved flag. */
  const drag = useRef<{
    anchorStep: number;
    anchorPitch: number;
    step: number;
    pitch: number;
    moved: boolean;
  } | null>(null);
  const gridTicks = gridTicksFor(grid);

  /**
   * End a marquee drag. A press that crossed cells becomes a rectangle
   * selection and cancels the click that would otherwise draw a note. A press
   * that stayed on one cell falls through to the cell's own click-to-draw.
   */
  const endMarqueeDrag = (commit: boolean) => {
    const current = drag.current;
    drag.current = null;
    setMarquee(null);
    if (!commit || !current || !current.moved || !channel) return;
    skipClick.current = true;
    setSelectedIds(
      selectInRect(channel.notes, {
        fromTick: Math.min(current.anchorStep, current.step) * TICKS_PER_STEP,
        toTick: Math.max(current.anchorStep, current.step) * TICKS_PER_STEP,
        lowPitch: Math.min(current.anchorPitch, current.pitch),
        highPitch: Math.max(current.anchorPitch, current.pitch),
      }),
    );
  };

  useEffect(() => {
    setSelectedIds([]);
    setCursor(0);
    setMarquee(null);
    drag.current = null;
  }, [channel?.id]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const state = resizeDrag.current;
      if (!state || !channel) return;
      const deltaSteps = Math.round((event.clientX - state.startX) / Math.max(8, state.stepWidth));
      const nextDuration = Math.max(
        TICKS_PER_STEP,
        Math.min(channel.loopTicks, state.startDuration + deltaSteps * TICKS_PER_STEP),
      );
      const preview = { noteId: state.noteId, durationTicks: nextDuration };
      resizePreviewRef.current = preview;
      setResizePreview(preview);
    };
    const onUp = () => {
      const state = resizeDrag.current;
      const preview = resizePreviewRef.current;
      resizeDrag.current = null;
      resizePreviewRef.current = null;
      setResizePreview(null);
      if (state && preview && channel && preview.durationTicks !== state.startDuration) {
        skipClick.current = true;
        onChange(
          setEventDuration(channel.notes, preview.noteId, preview.durationTicks, channel.loopTicks),
          'Resized note',
        );
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [channel, onChange]);

  // A drag released outside the grid must still finish, or the box stays up.
  useEffect(() => {
    if (!marquee) return;
    const onUp = () => endMarqueeDrag(true);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // `endMarqueeDrag` reads refs only; re-running on every render leaked listeners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marquee]);

  const selectedEvents = channel
    ? channel.notes.filter((note) => selectedIds.includes(note.id))
    : [];
  const selectedEvent = selectedEvents[0] ?? null;

  const copy = () => {
    if (!channel || selectedIds.length === 0) return;
    setClipboard(copySelection(channel.notes, selectedIds));
  };

  const paste = () => {
    if (!channel || !clipboard) return;
    onChange(
      pasteSelection(
        channel.notes,
        clipboard,
        cursor * TICKS_PER_STEP,
        channel.loopTicks,
        gridTicks,
      ),
      'Pasted notes',
    );
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      const target = event.target as HTMLElement | null;
      const inField = Boolean(
        target &&
          (target.isContentEditable ||
            (typeof target.matches === 'function' && target.matches('input,select,textarea'))),
      );
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'a' && channel && !inField) {
        event.preventDefault();
        setSelectedIds(channel.notes.map((note) => note.id));
        return;
      }
      if (mod && event.key.toLowerCase() === 'c' && selectedIds.length > 0 && channel) {
        event.preventDefault();
        setClipboard(copySelection(channel.notes, selectedIds));
        return;
      }
      if (mod && event.key.toLowerCase() === 'v' && clipboard && channel) {
        event.preventDefault();
        paste();
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedIds.length > 0 && channel && !inField) {
        event.preventDefault();
        onChange(removeSelection(channel.notes, selectedIds), 'Deleted notes');
        setSelectedIds([]);
        return;
      }
      if (selectedIds.length > 0 && channel && !inField && !mod) {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const delta = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 12 : 1);
          onChange(
            transposeSelection(channel.notes, selectedIds, delta),
            `Transposed ${delta > 0 ? `+${delta}` : delta}`,
          );
          return;
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const delta = (event.key === 'ArrowRight' ? 1 : -1) * gridTicks;
          onChange(
            nudgeSelectedNotes(channel.notes, selectedIds, delta, channel.loopTicks),
            'Nudged notes',
          );
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clipboard, selectedIds, channel, cursor, gridTicks, onChange, onClose]);

  // Live recording: QWERTY always, Web MIDI when the browser offers it.
  useEffect(() => {
    if (!open || !recording || !channel) return;
    let detach = () => undefined as void;
    let disconnect = () => undefined as void;
    let cancelled = false;

    const record = (pitch: number) => {
      onChange(
        recordStepInput(channel.notes, {
          pitch,
          step: cursorRef.current,
          grid,
          velocity,
          loopTicks: channel.loopTicks,
        }),
        `Recorded ${midiNoteName(pitch)}`,
      );
      onPreview?.(pitch);
      setCursor((current) => current + 1);
    };

    detach = attachQwertyInput((note) => {
      if (note.on) record(note.pitch);
    });

    void requestMidiAccess((note) => {
      if (note.on) record(note.pitch);
    }).then((connection) => {
      if (cancelled) {
        connection.disconnect();
        return;
      }
      setMidiStatus(connection.status);
      disconnect = connection.disconnect;
    });

    return () => {
      cancelled = true;
      detach();
      disconnect();
    };
  }, [open, recording, channel, grid, velocity, onChange, onPreview]);

  if (!open || !channel) return null;

  const channelHue = HUE_BY_ROLE[channel.role] ?? 'var(--ch-aux)';
  const beatEvery = Math.max(1, Math.round(meterSteps / 4));
  /** Bar lines are the machined hairline; beats and sub-beats are ink at 6% / 3%. */
  const guideColor = (step: number): string => {
    if (step % meterSteps === 0) return 'var(--hairline)';
    if (step % beatEvery === 0) return 'color-mix(in oklab, var(--ink-1) 6%, transparent)';
    return 'color-mix(in oklab, var(--ink-1) 3%, transparent)';
  };

  const drawStarterNote = () => {
    const pitch = rows[Math.floor(rows.length / 2)] ?? theory.rootMidi + 12;
    onChange(
      toggleNoteAt(channel.notes, cursor * TICKS_PER_STEP, pitch, {
        durationTicks: lengthTicks,
        velocity,
      }),
      'Drew note',
    );
    onPreview?.(pitch);
  };

  const handleCell = (step: number, pitch: number) => {
    if (skipClick.current) {
      skipClick.current = false;
      return;
    }
    // Draw on the selected grid, not always on the 16th.
    const tick = snapTickTo(step * TICKS_PER_STEP, gridTicks);
    setCursor(step);
    const existing = channel.notes.find(
      (note) => note.tick === tick && note.pitch.includes(pitch),
    );
    if (existing) {
      setSelectedIds([existing.id]);
      onPreview?.(pitch);
      return;
    }
    onChange(
      toggleNoteAt(channel.notes, tick, pitch, { durationTicks: lengthTicks, velocity }),
      'Drew note',
    );
    onPreview?.(pitch);
  };

  const deletePitchAt = (step: number, pitch: number) => {
    const tick = step * TICKS_PER_STEP;
    const covering = channel.notes.find(
      (note) =>
        note.pitch.includes(pitch) &&
        tick >= note.tick &&
        tick < note.tick + Math.max(TICKS_PER_STEP, note.durationTicks),
    );
    if (!covering) return;
    onChange(removePitch(channel.notes, covering.id, pitch), 'Deleted note');
    setSelectedIds((ids) => ids.filter((id) => id !== covering.id));
  };

  const inMarquee = (step: number, pitch: number): boolean => {
    if (!marquee) return false;
    return (
      step >= Math.min(marquee.anchorStep, marquee.step) &&
      step <= Math.max(marquee.anchorStep, marquee.step) &&
      pitch >= Math.min(marquee.anchorPitch, marquee.pitch) &&
      pitch <= Math.max(marquee.anchorPitch, marquee.pitch)
    );
  };

  /** The single cell that carries tab order: the roving target, or the first cell. */
  const focusTarget =
    focusCell && focusCell.step < steps && rows.includes(focusCell.pitch)
      ? focusCell
      : { step: 0, pitch: rows[0] };

  /** Arrow keys walk the grid instead of turning 1,400 cells into 1,400 tab stops. */
  const moveCellFocus = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    step: number,
    pitch: number,
  ) => {
    const deltas: Record<string, [number, number]> = {
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    // The dialog also listens for arrows (cursor + transpose); inside the grid
    // they only move focus, so the two motions never fight.
    event.stopPropagation();
    const grid = event.currentTarget.closest('[data-note-grid]');
    const nextStep = Math.min(steps - 1, Math.max(0, step + delta[0]));
    grid
      ?.querySelector<HTMLElement>(`[data-step="${nextStep}"][data-pitch="${pitch + delta[1]}"]`)
      ?.focus();
  };

  /** Notes the box would select, so the header can show a live count. */
  const marqueeCount = marquee && channel
    ? channel.notes.filter((note) =>
        note.pitch.some((pitch) => inMarquee(Math.round(note.tick / TICKS_PER_STEP), pitch)),
      ).length
    : 0;

  const addChord = () => {
    const degree = Math.max(0, Math.round(cursor % 7));
    const chord = diatonicChord(theory.rootMidi, theory.scale, degree + 7);
    onChange(
      addChordAt(channel.notes, cursor * TICKS_PER_STEP, chord.notes, {
        durationTicks: Math.max(lengthTicks, TICKS_PER_STEP * 2),
        velocity: 0.68,
        gridTicks,
      }),
      'Added chord',
    );
  };

  const stampProgression = () => {
    const chords = STAMP_DEGREES.map((degree) =>
      diatonicChord(theory.rootMidi, theory.scale, degree + 7).notes,
    );
    onChange(
      stampChordProgression(channel.notes, {
        startTick: cursor * TICKS_PER_STEP,
        chords,
        chordTicks: TICKS_PER_QUARTER,
        velocity: 0.72,
        loopTicks: channel.loopTicks,
      }),
      'Stamped progression',
    );
  };

  const applyToSelection = (patch: 'duration' | 'velocity', value: number) => {
    if (!selectedEvent) return;
    const next =
      patch === 'duration'
        ? setEventDuration(channel.notes, selectedEvent.id, value, channel.loopTicks)
        : setEventVelocity(channel.notes, selectedEvent.id, value);
    onChange(next, patch === 'duration' ? 'Changed note length' : 'Changed note velocity');
  };

  /** v3.10 — tracker expression on the selected notes. */
  const applyExpression = (patch: Partial<NoteExpression>, label: string) => {
    if (!channel || selectedIds.length === 0) return;
    onChange(
      channel.notes.map((note) =>
        selectedIds.includes(note.id)
          ? { ...note, expression: { ...note.expression, ...patch } }
          : note,
      ),
      label,
    );
  };

  const toggleGlide = () => {
    if (!channel || selectedIds.length === 0) return;
    onChange(
      channel.notes.map((note) =>
        selectedIds.includes(note.id) ? { ...note, glide: !note.glide } : note,
      ),
      'Toggled glide',
    );
  };

  const selectedExpression = selectedEvent?.expression;
  const nextOf = <T,>(list: readonly T[], value: T): T =>
    list[(list.indexOf(value) + 1) % list.length] ?? list[0]!;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface-deep/80 p-2 backdrop-blur-sm sm:p-6">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Piano roll"
        className="pd-float deck-skin flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden"
      >
        <header className="flex items-center gap-2 border-b border-hairline px-3 py-2.5 sm:gap-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to rack"
            className="pd-btn pd-btn-ghost h-8 w-8 shrink-0 px-0"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="pd-label truncate">Piano roll · {theory.label}</p>
            <div className="flex items-baseline gap-2">
              <h2 className="pd-head truncate">{channel.name}</h2>
              <span className="pd-num shrink-0 truncate">
                {marquee
                  ? `${marqueeCount} notes in box`
                  : `${channel.notes.length} notes · ${steps} steps · ${grid} grid`}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pd-btn pd-btn-primary h-8 shrink-0 px-3.5"
          >
            Done
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close piano roll"
            className="pd-btn pd-btn-ghost h-8 w-8 shrink-0 px-0"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline bg-surface-panel px-3 py-2 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="text-sm text-ink-2">Grid</span>
            <div
              role="group"
              aria-label="Note grid"
              className="flex overflow-hidden rounded-control border border-hairline"
            >
              {NOTE_GRIDS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setGrid(option.id)}
                  aria-pressed={grid === option.id}
                  className={`h-8 min-w-9 px-2 text-num transition-colors ${
                    grid === option.id
                      ? 'bg-surface-raised text-ink-1'
                      : 'bg-surface-well text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-ink-2">Length</span>
            <select
              value={selectedEvent ? selectedEvent.durationTicks : lengthTicks}
              onChange={(event) => {
                const ticks = Number(event.target.value);
                setLengthTicks(ticks);
                if (selectedEvent) applyToSelection('duration', ticks);
              }}
              aria-label="Note length"
              className="h-8 rounded-control border border-hairline bg-surface-well px-2 text-body text-ink-1"
            >
              {LENGTHS.map((length) => (
                <option key={length.label} value={length.ticks}>
                  {length.label}
                </option>
              ))}
              {selectedEvent && !LENGTHS.some((length) => length.ticks === selectedEvent.durationTicks) ? (
                <option value={selectedEvent.durationTicks}>custom</option>
              ) : null}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-ink-2">Velocity</span>
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round((selectedEvent?.velocity[0] ?? velocity) * 100)}
              onChange={(event) => {
                const value = Number(event.target.value) / 100;
                setVelocity(value);
                if (selectedEvent) applyToSelection('velocity', value);
              }}
              className="h-8 w-20"
              aria-label="Note velocity"
            />
            <span className="pd-num-lg w-8 text-right">
              {Math.round((selectedEvent?.velocity[0] ?? velocity) * 100)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={addChord}
              className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5"
            >
              <Plus size={14} /> Diatonic chord
            </button>
            <button
              type="button"
              onClick={stampProgression}
              title="Stamp I–VI–IV–V in the project's scale at the cursor"
              className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5"
            >
              <Wand2 size={14} /> Stamp I–VI–IV–V
            </button>
            <button
              type="button"
              onClick={() => onChange(quantizeNotes(channel.notes, gridTicks), `Quantised ${grid}`)}
              className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5"
            >
              <Wand2 size={14} /> Quantise {grid}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={copy}
              disabled={selectedIds.length === 0}
              aria-label="Copy selection"
              className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5"
            >
              <Copy size={14} /> Copy
            </button>
            <button
              type="button"
              onClick={paste}
              disabled={!clipboard}
              aria-label="Paste at cursor"
              className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5"
            >
              <ClipboardPaste size={14} /> Paste
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(transposeSelection(channel.notes, selectedIds, -1), 'Transposed −1')
              }
              disabled={selectedIds.length === 0}
              aria-label="Transpose down a semitone"
              className="pd-btn pd-btn-ghost h-8 px-2.5 text-num"
            >
              −1
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(transposeSelection(channel.notes, selectedIds, 1), 'Transposed +1')
              }
              disabled={selectedIds.length === 0}
              aria-label="Transpose up a semitone"
              className="pd-btn pd-btn-ghost h-8 px-2.5 text-num"
            >
              +1
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(transposeSelection(channel.notes, selectedIds, -12), 'Transposed −1 octave')
              }
              disabled={selectedIds.length === 0}
              aria-label="Transpose down an octave"
              className="pd-btn pd-btn-ghost h-8 w-8 px-0"
            >
              <ChevronsDown size={16} />
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(transposeSelection(channel.notes, selectedIds, 12), 'Transposed +1 octave')
              }
              disabled={selectedIds.length === 0}
              aria-label="Transpose up an octave"
              className="pd-btn pd-btn-ghost h-8 w-8 px-0"
            >
              <ChevronsUp size={16} />
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(rampVelocity(channel.notes, selectedIds, 0.3, 1), 'Ramped velocity')
              }
              disabled={selectedIds.length < 2}
              aria-label="Ramp velocity across the selection"
              className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5"
            >
              <TrendingUp size={14} /> Ramp
            </button>
          </div>

          {/* v3.10 — tracker columns for the selected notes. */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={toggleGlide}
              disabled={selectedIds.length === 0}
              aria-pressed={Boolean(selectedEvent?.glide)}
              aria-label="Toggle glide on the selection"
              className={`pd-btn h-8 border px-2.5 text-num ${
                selectedEvent?.glide
                  ? 'border-accent-soft text-accent-soft'
                  : 'border-hairline text-ink-2 hover:border-surface-line-strong hover:text-ink-1'
              }`}
            >
              Glide
            </button>
            <button
              type="button"
              onClick={() =>
                applyExpression(
                  { strumMs: nextOf([0, 8, 16, 24] as const, (selectedExpression?.strumMs ?? 0) as 0 | 8 | 16 | 24) },
                  'Set chord strum',
                )
              }
              disabled={selectedIds.length === 0}
              aria-label="Cycle chord strum on the selection"
              title="Chord strum per voice, in milliseconds"
              className="pd-btn pd-btn-ghost h-8 px-2.5 text-num"
            >
              Strum {selectedExpression?.strumMs ?? 0}
            </button>
            <button
              type="button"
              onClick={() =>
                applyExpression(
                  { probability: nextOf([1, 0.75, 0.5, 0.25] as const, (selectedExpression?.probability ?? 1) as 1 | 0.75 | 0.5 | 0.25) },
                  'Set probability',
                )
              }
              disabled={selectedIds.length === 0}
              aria-label="Cycle probability on the selection"
              title="Chance the note fires (deterministic per bar)"
              className="pd-btn pd-btn-ghost h-8 px-2.5 text-num"
            >
              {Math.round((selectedExpression?.probability ?? 1) * 100)}%
            </button>
            <button
              type="button"
              onClick={() =>
                applyExpression(
                  { ratchet: nextOf([1, 2, 3, 4] as const, (selectedExpression?.ratchet ?? 1) as 1 | 2 | 3 | 4) },
                  'Set ratchet',
                )
              }
              disabled={selectedIds.length === 0}
              aria-label="Cycle ratchet on the selection"
              title="Ratchet: 1x / 2x / 3x / 4x inside the step"
              className="pd-btn pd-btn-ghost h-8 px-2.5 text-num"
            >
              R{selectedExpression?.ratchet ?? 1}
            </button>
          </div>

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => setRecording((value) => !value)}
              aria-pressed={recording}
              title={
                midiStatus?.state === 'connected'
                  ? `${midiStatus.label} · QWERTY steps`
                  : isMidiSupported()
                    ? 'QWERTY + Web MIDI step recording'
                    : 'QWERTY step recording (no Web MIDI in this browser)'
              }
              className={`pd-btn h-8 gap-1.5 border px-3 ${
                recording
                  ? 'border-danger bg-surface-raised text-danger'
                  : 'border-hairline text-ink-2 hover:border-surface-line-strong hover:text-ink-1'
              }`}
            >
              <span className={recording ? 'pd-lamp pd-lamp-danger' : 'pd-lamp'} />
              {recording ? 'Rec' : 'Record'}
            </button>

            {selectedIds.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onChange(removeSelection(channel.notes, selectedIds), 'Deleted notes');
                  setSelectedIds([]);
                }}
                className="pd-btn pd-btn-ghost h-8 gap-1.5 px-2.5 text-danger hover:text-danger"
              >
                <Trash2 size={14} /> Delete {selectedIds.length}
              </button>
            ) : null}
          </div>
        </div>

        <div ref={scroller} className="deck-scroll min-h-0 flex-1 overflow-auto bg-surface-panel p-2 sm:p-3">
          <div
            data-note-grid
            role="group"
            aria-label="Note grid — arrow keys move between cells, Enter draws a note"
            className="relative"
            style={{ width: '100%', minWidth: 88 + steps * 28 }}
            onPointerMove={(event) => {
              // The pointer is still held: read the cell under it, not the one
              // the press started on, so the rectangle can grow in any direction.
              const current = drag.current;
              if (!current || (event.buttons & 1) === 0) return;
              const cell = (event.target as HTMLElement | null)?.closest<HTMLElement>(
                '[data-pitch][data-step]',
              );
              if (!cell) return;
              const nextStep = Number(cell.dataset.step);
              const nextPitch = Number(cell.dataset.pitch);
              if (!Number.isInteger(nextStep) || !Number.isInteger(nextPitch)) return;
              const moved =
                current.moved || nextStep !== current.anchorStep || nextPitch !== current.anchorPitch;
              drag.current = { ...current, step: nextStep, pitch: nextPitch, moved };
              setMarquee({
                anchorStep: current.anchorStep,
                anchorPitch: current.anchorPitch,
                step: nextStep,
                pitch: nextPitch,
              });
            }}
            onPointerUp={() => endMarqueeDrag(true)}
            onPointerCancel={() => endMarqueeDrag(false)}
          >
            <div className="flex">
              <div className="sticky left-0 z-10 flex h-7 w-22 shrink-0 items-center border-b border-hairline bg-surface-panel px-2">
                <span className="pd-num text-ink-3">bars</span>
              </div>
              <div
                className="grid flex-1 border-b border-hairline"
                style={{ gridTemplateColumns: `repeat(${steps}, minmax(1.75rem, 1fr))` }}
              >
                {Array.from({ length: steps }, (_, step) => {
                  const isBar = step % meterSteps === 0;
                  const isActive = activeStep === step;
                  return (
                    <div
                      key={step}
                      data-playhead={isActive ? 'true' : undefined}
                      className={`flex h-7 items-center justify-center border-l pd-num tabular-nums ${
                        isActive ? 'text-ink-1' : isBar ? 'text-ink-2' : 'text-ink-3'
                      }`}
                      style={{
                        borderLeftColor: guideColor(step),
                        ...(isActive
                          ? { backgroundColor: `color-mix(in oklab, ${accent} 16%, transparent)` }
                          : undefined),
                      }}
                    >
                      {isBar ? step / meterSteps + 1 : ''}
                    </div>
                  );
                })}
              </div>
            </div>

            {rows.map((pitch) => {
              const rowNotes = channel.notes.filter((note) => note.pitch.includes(pitch));
              const isBlackKey = BLACK_PITCH_CLASSES.has(pitch % 12);
              const isOctave = pitch % 12 === 0;
              return (
                <div
                  key={pitch}
                  className={`group/row relative flex ${isBlackKey ? 'bg-surface-well' : 'bg-surface-panel'}`}
                >
                  <div
                    className={`sticky left-0 z-10 flex h-7 w-22 shrink-0 items-center pl-2 pr-1.5 ${isBlackKey ? 'bg-surface-well' : 'bg-surface-panel'}`}
                  >
                    {isOctave ? (
                      <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
                    ) : null}
                    <span
                      className={`pd-num ${isOctave ? 'text-ink-1' : isBlackKey ? 'text-ink-3' : 'text-ink-2'}`}
                    >
                      {midiNoteName(pitch)}
                    </span>
                  </div>
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 left-22 w-0.5 bg-accent-soft opacity-0 group-focus-within/row:opacity-100"
                  />
                  <div
                    className="relative grid flex-1"
                    style={{ gridTemplateColumns: `repeat(${steps}, minmax(1.75rem, 1fr))` }}
                  >
                    {Array.from({ length: steps }, (_, step) => {
                      const tick = step * TICKS_PER_STEP;
                      const active = hasPitchAt(channel.notes, tick, pitch);
                      const marqueeCell = inMarquee(step, pitch);
                      const isPlayhead = activeStep === step;
                      return (
                        <button
                          key={step}
                          type="button"
                          data-step={step}
                          data-pitch={pitch}
                          data-playhead={isPlayhead ? 'true' : undefined}
                          onClick={() => handleCell(step, pitch)}
                          onDoubleClick={() => deletePitchAt(step, pitch)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            deletePitchAt(step, pitch);
                          }}
                          onPointerDown={(event) => {
                            if (event.button !== 0) return;
                            skipClick.current = false;
                            drag.current = {
                              anchorStep: step,
                              anchorPitch: pitch,
                              step,
                              pitch,
                              moved: false,
                            };
                            setMarquee({ anchorStep: step, anchorPitch: pitch, step, pitch });
                          }}
                          aria-label={`${midiNoteName(pitch)} step ${step + 1}`}
                          aria-pressed={active}
                          tabIndex={
                            focusTarget.step === step && focusTarget.pitch === pitch ? 0 : -1
                          }
                          onFocus={() => setFocusCell({ step, pitch })}
                          onKeyDown={(event) => moveCellFocus(event, step, pitch)}
                          className="relative h-7 w-full border-l border-t border-transparent transition-colors hover:outline-solid hover:outline-1 hover:-outline-offset-1 hover:outline-ink-2/50 focus-visible:z-20 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                          style={{
                            borderLeftColor: guideColor(step),
                            borderTopColor: 'color-mix(in oklab, var(--ink-1) 5%, transparent)',
                            ...(marqueeCell
                              ? {
                                  backgroundColor: `color-mix(in oklab, ${accent} 20%, transparent)`,
                                  outline: `1px solid ${accent}`,
                                  outlineOffset: '-1px',
                                  zIndex: 1,
                                }
                              : undefined),
                            ...(isPlayhead && !marqueeCell
                              ? { backgroundColor: `color-mix(in oklab, ${accent} 12%, transparent)` }
                              : undefined),
                          }}
                        />
                      );
                    })}

                    {rowNotes.map((note) => {
                      const effectiveDuration =
                        resizePreview?.noteId === note.id
                          ? resizePreview.durationTicks
                          : note.durationTicks;
                      const startStep = note.tick / TICKS_PER_STEP;
                      const spanSteps = Math.max(
                        1,
                        Math.min(steps - startStep, effectiveDuration / TICKS_PER_STEP),
                      );
                      const noteSelected = selectedIds.includes(note.id);
                      const velocityAlpha = Math.round(
                        38 + Math.max(0, Math.min(1, note.velocity[0] ?? 0.8)) * 52,
                      );
                      return (
                        <div
                          key={note.id}
                          aria-hidden
                          className="pointer-events-none absolute inset-y-0.5 flex items-center overflow-hidden rounded-tag border"
                          style={{
                            left: `${(startStep / steps) * 100}%`,
                            width: `calc(${(spanSteps / steps) * 100}% - 1px)`,
                            borderColor: noteSelected
                              ? 'var(--ink-1)'
                              : `color-mix(in oklab, ${channelHue} 70%, transparent)`,
                            background: `color-mix(in oklab, ${channelHue} ${velocityAlpha}%, transparent)`,
                          }}
                        >
                          <span
                            role="separator"
                            aria-label={`Resize ${midiNoteName(pitch)} note`}
                            title="Drag right edge to resize note duration"
                            onPointerDown={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              const rowEl = event.currentTarget.parentElement?.parentElement;
                              const rowWidth = rowEl?.getBoundingClientRect().width ?? steps * 26;
                              setSelectedIds([note.id]);
                              resizeDrag.current = {
                                noteId: note.id,
                                startX: event.clientX,
                                startDuration: note.durationTicks,
                                stepWidth: rowWidth / steps,
                              };
                            }}
                            className="pointer-events-auto ml-auto h-full w-2.5 cursor-ew-resize bg-ink-1/20 transition-colors hover:bg-ink-1/45"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {channel.notes.length === 0 ? (
              <div className="pointer-events-none absolute inset-x-0 top-7 bottom-0 z-10 flex items-center justify-center p-4">
                <div className="pointer-events-auto flex max-w-xs flex-col items-center gap-3 rounded-card border border-hairline bg-surface-raised px-4 py-4 text-center shadow-float">
                  <p className="pd-body text-ink-2">
                    {channel.name} has no notes yet — the grid is free.
                  </p>
                  <button
                    type="button"
                    onClick={drawStarterNote}
                    className="pd-btn pd-btn-secondary h-8 gap-1.5"
                  >
                    <Plus size={14} /> Draw a note
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <footer
          data-dialog-footer="true"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-hairline bg-surface-panel px-3 py-2 sm:px-5"
        >
          <p className="pd-body text-ink-2">
            {recording
              ? `Recording at step ${cursor + 1} · ${midiStatus?.label ?? (isMidiSupported() ? 'MIDI ready' : 'QWERTY only')}`
              : selectedEvent
                ? `${selectedEvent.pitch.map(midiNoteName).join(' ')} · ${Math.round((selectedEvent.tick / TICKS_PER_QUARTER) * 100) / 100} beats · ${Math.round(selectedEvent.velocity[0] * 100)}%`
                : 'Scale-locked rows · chords are real polyphonic notes'}
          </p>
          <span className="ml-auto hidden text-sm text-ink-3 lg:block">
            Drag to marquee · right/dbl-click delete · ⌘A/⌘C/⌘V · Arrows move
          </span>
        </footer>
      </section>
    </div>
  );
}
