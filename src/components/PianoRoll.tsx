import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ClipboardPaste,
  Copy,
  ChevronsDown,
  ChevronsUp,
  Music2,
  Plus,
  Radio,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-sm sm:p-5">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Piano roll"
        className="deck-skin deck-panel flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-deck-950 shadow-2xl"
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-white/[0.08] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] text-muted transition-colors hover:border-white/25 hover:text-ink"
            aria-label="Back to rack"
          >
            <ArrowLeft size={15} />
          </button>
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Piano roll · {theory.label}
            </p>
            <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink">
              {channel.name}
            </h2>
          </div>
          <span className="ml-auto font-mono text-[11px] tabular-nums text-muted">
            {marquee
              ? `${marqueeCount} notes in box`
              : `${channel.notes.length} notes · ${steps} steps · ${grid} grid`}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] text-muted transition-colors hover:border-white/25 hover:text-ink"
            aria-label="Close piano roll"
          >
            <X size={15} />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/[0.08] bg-deck-900/60 px-4 py-2.5">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
            Grid
            <select
              value={grid}
              onChange={(event) => setGrid(event.target.value)}
              aria-label="Note grid"
              className="h-8 rounded-lg border border-white/[0.12] bg-deck-950 px-2 font-mono text-[11px] text-ink outline-none focus:border-white/30"
            >
              {NOTE_GRIDS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
            Length
            <select
              value={selectedEvent ? selectedEvent.durationTicks : lengthTicks}
              onChange={(event) => {
                const ticks = Number(event.target.value);
                setLengthTicks(ticks);
                if (selectedEvent) applyToSelection('duration', ticks);
              }}
              className="h-8 rounded-lg border border-white/[0.12] bg-deck-950 px-2 font-mono text-[11px] text-ink outline-none focus:border-white/30"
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
          </label>

          <label className="flex items-center gap-2 text-[11px] font-medium text-muted">
            Velocity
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
              className="w-20 accent-current"
              style={{ color: accent }}
              aria-label="Note velocity"
            />
            <span className="w-7 font-mono text-[11px] tabular-nums text-ink">
              {Math.round((selectedEvent?.velocity[0] ?? velocity) * 100)}
            </span>
          </label>

          <button
            type="button"
            onClick={addChord}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07]"
          >
            <Plus size={12} /> Diatonic chord
          </button>
          <button
            type="button"
            onClick={stampProgression}
            title="Stamp I–VI–IV–V in the project's scale at the cursor"
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07]"
          >
            <Wand2 size={12} /> Stamp I–VI–IV–V
          </button>
          <button
            type="button"
            onClick={() => onChange(quantizeNotes(channel.notes, gridTicks), `Quantised ${grid}`)}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07]"
          >
            <Wand2 size={12} /> Quantise {grid}
          </button>

          <span className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                copy();
              }}
              disabled={selectedIds.length === 0}
              aria-label="Copy selection"
              className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
            >
              <Copy size={12} /> Copy
            </button>
            <button
              type="button"
              onClick={paste}
              disabled={!clipboard}
              aria-label="Paste at cursor"
              className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
            >
              <ClipboardPaste size={12} /> Paste
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(transposeSelection(channel.notes, selectedIds, -1), 'Transposed −1')
              }
              disabled={selectedIds.length === 0}
              aria-label="Transpose down a semitone"
              className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2 font-mono text-[11px] text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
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
              className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2 font-mono text-[11px] text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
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
              className="flex h-8 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.03] px-2 text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
            >
              <ChevronsDown size={13} />
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(transposeSelection(channel.notes, selectedIds, 12), 'Transposed +1 octave')
              }
              disabled={selectedIds.length === 0}
              aria-label="Transpose up an octave"
              className="flex h-8 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.03] px-2 text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
            >
              <ChevronsUp size={13} />
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(rampVelocity(channel.notes, selectedIds, 0.3, 1), 'Ramped velocity')
              }
              disabled={selectedIds.length < 2}
              aria-label="Ramp velocity across the selection"
              className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60 disabled:hover:border-white/10"
            >
              <TrendingUp size={12} /> Ramp
            </button>
          </span>

          {/* v3.10 — tracker columns for the selected notes. */}
          <span className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleGlide}
              disabled={selectedIds.length === 0}
              aria-pressed={Boolean(selectedEvent?.glide)}
              aria-label="Toggle glide on the selection"
              className="h-8 rounded-lg border px-2.5 font-mono text-[10px] uppercase transition-colors disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60"
              style={{
                borderColor: selectedEvent?.glide ? `${accent}88` : 'rgba(255,255,255,0.12)',
                color: selectedEvent?.glide ? accent : 'var(--color-muted)',
              }}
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
              className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 font-mono text-[10px] uppercase text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60"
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
              className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 font-mono text-[10px] text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60"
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
              className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.03] px-2.5 font-mono text-[10px] text-ink transition-colors hover:border-white/25 disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted/60"
            >
              R{selectedExpression?.ratchet ?? 1}
            </button>
          </span>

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
            className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[11px] font-semibold transition-colors"
            style={{
              borderColor: recording ? 'rgba(239,68,68,0.65)' : 'rgba(255,255,255,0.14)',
              background: recording ? 'rgba(239,68,68,0.18)' : 'rgba(255,255,255,0.03)',
              color: recording ? '#fca5a5' : 'var(--color-ink)',
            }}
          >
            <Radio size={12} /> {recording ? 'Rec' : 'Record'}
          </button>

          {selectedIds.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                onChange(removeSelection(channel.notes, selectedIds), 'Deleted notes');
                setSelectedIds([]);
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/10 px-2.5 text-[11px] font-medium text-red-300 transition-colors hover:border-red-400/70"
            >
              <Trash2 size={12} /> Delete {selectedIds.length}
            </button>
          ) : null}
          <span className="ml-auto hidden border-l border-white/[0.1] pl-3 font-mono text-[10px] text-muted xl:inline">
            Drag to marquee · right/dbl-click delete · ⌘A/⌘C/⌘V · Arrows move
          </span>
        </div>

        <div ref={scroller} className="deck-scroll min-h-0 flex-1 overflow-auto p-3.5">
          <div
            className="min-w-full"
            style={{ width: '100%', minWidth: 68 + steps * 26 }}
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
            <div className="flex pb-1">
              <div className="sticky left-0 z-10 w-16 shrink-0 bg-deck-950" />
              <div
                className="grid flex-1"
                style={{ gridTemplateColumns: `repeat(${steps}, minmax(1.625rem, 1fr))` }}
              >
                {Array.from({ length: steps }, (_, step) => (
                  <div
                    key={step}
                    data-playhead={activeStep === step ? 'true' : undefined}
                    className="min-w-6 border-l border-white/[0.06] text-center font-mono text-[10px] tabular-nums text-muted"
                    style={{
                      ...(step % meterSteps === 0
                        ? { borderLeftColor: 'rgba(255,255,255,0.28)', color: accent }
                        : undefined),
                      ...(activeStep === step
                        ? { backgroundColor: `${accent}26`, color: '#ffffff', fontWeight: 700 }
                        : undefined),
                    }}
                  >
                    {step % meterSteps === 0 ? step / meterSteps + 1 : ''}
                  </div>
                ))}
              </div>
            </div>

            {rows.map((pitch) => {
              const rowNotes = channel.notes.filter((note) => note.pitch.includes(pitch));
              return (
              <div key={pitch} className="flex">
                <div
                  className="sticky left-0 z-10 flex w-16 shrink-0 items-center gap-1.5 bg-deck-950 pr-2 font-mono text-[10px] tabular-nums"
                  style={{ color: pitch % 12 === 0 ? accent : 'var(--color-muted)' }}
                >
                  <Music2 size={10} />
                  {midiNoteName(pitch)}
                </div>
                <div
                  className="relative grid flex-1"
                  style={{ gridTemplateColumns: `repeat(${steps}, minmax(1.625rem, 1fr))` }}
                >
                  {Array.from({ length: steps }, (_, step) => {
                    const tick = step * TICKS_PER_STEP;
                    const active = hasPitchAt(channel.notes, tick, pitch);
                    const isSelected =
                      active &&
                      channel.notes.some(
                        (note) =>
                          selectedIds.includes(note.id) &&
                          note.tick === tick &&
                          note.pitch.includes(pitch),
                      );
                    const marqueeCell = inMarquee(step, pitch);
                    const beats = step % meterSteps === 0;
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
                        className="h-7 w-full border-l border-t border-white/[0.06] transition-colors hover:bg-white/[0.12]"
                        style={{
                          backgroundColor: isSelected
                            ? accent
                            : active
                              ? `${accent}a6`
                              : marqueeCell
                                ? `${accent}26`
                                : isPlayhead
                                  ? `${accent}1a`
                                  : pitch % 12 === 0
                                    ? 'rgba(255,255,255,0.055)'
                                    : beats
                                      ? 'rgba(255,255,255,0.032)'
                                      : 'transparent',
                          outline: marqueeCell
                            ? `1px solid ${accent}`
                            : selectedEvent && isSelected
                              ? `1px solid ${accent}`
                              : undefined,
                          outlineOffset: marqueeCell ? '-1px' : undefined,
                          zIndex: marqueeCell ? 1 : undefined,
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
                    return (
                      <div
                        key={note.id}
                        aria-hidden
                        className="pointer-events-none absolute inset-y-[2px] flex items-center rounded-[3px] border"
                        style={{
                          left: `${(startStep / steps) * 100}%`,
                          width: `calc(${(spanSteps / steps) * 100}% - 1px)`,
                          borderColor: noteSelected ? '#ffffff' : `${accent}dd`,
                          background: noteSelected ? `${accent}cc` : `${accent}66`,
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
                          className="pointer-events-auto ml-auto h-full w-2 cursor-ew-resize rounded-r bg-white/25 opacity-70 transition-opacity hover:opacity-100"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })}
          </div>
        </div>

        <footer
          data-dialog-footer="true"
          className="border-t border-white/[0.08] bg-deck-900/70 px-4 py-2.5 font-mono text-[11px] text-muted"
        >
          {recording
            ? `Recording at step ${cursor + 1} · ${midiStatus?.label ?? (isMidiSupported() ? 'MIDI ready' : 'QWERTY only')}`
            : selectedEvent
              ? `${selectedEvent.pitch.map(midiNoteName).join(' ')} · ${Math.round((selectedEvent.tick / TICKS_PER_QUARTER) * 100) / 100} beats · ${Math.round(selectedEvent.velocity[0] * 100)}%`
              : 'Scale-locked rows · chords are real polyphonic notes'}
        </footer>
      </section>
    </div>
  );
}
