import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Music2, Plus, Trash2, Wand2, X } from 'lucide-react';
import type { NoteEvent, TrackChannel } from '../types/universal';
import { TICKS_PER_QUARTER, TICKS_PER_STEP } from '../types/universal';
import type { ScaleName } from '../types/studio';
import {
  addChordAt,
  hasPitchAt,
  quantizeNotes,
  removeEvent,
  setEventDuration,
  setEventVelocity,
  toggleNoteAt,
} from '../music/noteEditing';
import {
  diatonicChord,
  midiNoteName,
  scaleNotes,
  theoryForLegacyScale,
} from '../music/theory';

interface PianoRollProps {
  open: boolean;
  channel: TrackChannel | null;
  scale: ScaleName;
  meterSteps: number;
  accent: string;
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

export function PianoRoll({
  open,
  channel,
  scale,
  meterSteps,
  accent,
  onClose,
  onChange,
  onPreview,
}: PianoRollProps) {
  const theory = useMemo(() => theoryForLegacyScale(scale), [scale]);
  const rows = useMemo(() => scaleNotes(theory.rootMidi, theory.scale, 2).reverse(), [theory]);
  const steps = useMemo(() => {
    if (!channel) return 16;
    return Math.max(meterSteps, Math.min(128, Math.round(channel.loopTicks / TICKS_PER_STEP)));
  }, [channel, meterSteps]);

  const [lengthTicks, setLengthTicks] = useState(TICKS_PER_STEP);
  const [velocity, setVelocity] = useState(0.8);
  const [selected, setSelected] = useState<{ id: string; pitch: number } | null>(null);
  const [cursor, setCursor] = useState(0);
  const scroller = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelected(null);
    setCursor(0);
  }, [channel?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected && channel) {
        event.preventDefault();
        onChange(removeEvent(channel.notes, selected.id), 'Deleted note');
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, selected, channel, onChange, onClose]);

  if (!open || !channel) return null;

  const selectedEvent = selected
    ? channel.notes.find((note) => note.id === selected.id) ?? null
    : null;

  const handleCell = (step: number, pitch: number) => {
    const tick = step * TICKS_PER_STEP;
    setCursor(step);
    const existing = channel.notes.find(
      (note) => note.tick === tick && note.pitch.includes(pitch),
    );
    if (existing) {
      setSelected({ id: existing.id, pitch });
      onPreview?.(pitch);
      return;
    }
    onChange(
      toggleNoteAt(channel.notes, tick, pitch, { durationTicks: lengthTicks, velocity }),
      'Drew note',
    );
    onPreview?.(pitch);
  };

  const addChord = () => {
    const degree = Math.max(0, Math.round((cursor % 7)));
    const chord = diatonicChord(theory.rootMidi, theory.scale, degree + 7);
    onChange(
      addChordAt(channel.notes, cursor * TICKS_PER_STEP, chord.notes, {
        durationTicks: Math.max(lengthTicks, TICKS_PER_STEP * 2),
        velocity: 0.68,
      }),
      'Added chord',
    );
  };

  const applyToSelected = (patch: 'duration' | 'velocity', value: number) => {
    if (!selectedEvent) return;
    const next =
      patch === 'duration'
        ? setEventDuration(channel.notes, selectedEvent.id, value, channel.loopTicks)
        : setEventVelocity(channel.notes, selectedEvent.id, value);
    onChange(next, patch === 'duration' ? 'Changed note length' : 'Changed note velocity');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-5">
      <section
        aria-label="Piano roll"
        className="deck-skin flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-deck-950 shadow-2xl"
      >
        <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded border border-white/10 text-muted hover:text-ink"
            aria-label="Back to rack"
          >
            <ArrowLeft size={13} />
          </button>
          <div className="min-w-0">
            <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-muted">
              Piano roll · {theory.label}
            </p>
            <h2 className="truncate text-sm font-semibold tracking-wide text-ink">
              {channel.name}
            </h2>
          </div>
          <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.16em] text-muted">
            {channel.notes.length} notes · {steps} steps
          </span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded border border-white/10 text-muted hover:text-ink"
            aria-label="Close piano roll"
          >
            <X size={14} />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2">
          <label className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            Length
            <select
              value={selectedEvent ? selectedEvent.durationTicks : lengthTicks}
              onChange={(event) => {
                const ticks = Number(event.target.value);
                setLengthTicks(ticks);
                if (selectedEvent) applyToSelected('duration', ticks);
              }}
              className="rounded border border-white/10 bg-deck-900 px-1.5 py-1 text-[9px] text-ink"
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

          <label className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            Velocity
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round((selectedEvent?.velocity[0] ?? velocity) * 100)}
              onChange={(event) => {
                const value = Number(event.target.value) / 100;
                setVelocity(value);
                if (selectedEvent) applyToSelected('velocity', value);
              }}
              className="h-1 w-20 accent-current"
              style={{ color: accent }}
              aria-label="Note velocity"
            />
            <span className="w-7 tabular-nums text-ink">
              {Math.round((selectedEvent?.velocity[0] ?? velocity) * 100)}
            </span>
          </label>

          <button
            type="button"
            onClick={addChord}
            className="flex items-center gap-1 rounded border border-white/15 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-ink hover:border-white/30"
          >
            <Plus size={10} /> Diatonic chord
          </button>
          <button
            type="button"
            onClick={() => onChange(quantizeNotes(channel.notes), 'Quantised notes')}
            className="flex items-center gap-1 rounded border border-white/15 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-ink hover:border-white/30"
          >
            <Wand2 size={10} /> Quantise 1/16
          </button>
          {selectedEvent ? (
            <button
              type="button"
              onClick={() => {
                onChange(removeEvent(channel.notes, selectedEvent.id), 'Deleted note');
                setSelected(null);
              }}
              className="flex items-center gap-1 rounded border border-red-400/30 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-red-300 hover:border-red-400/60"
            >
              <Trash2 size={10} /> Delete
            </button>
          ) : null}
          <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.12em] text-muted">
            Click grid to draw · click a note to select
          </span>
        </div>

        <div ref={scroller} className="min-h-0 flex-1 overflow-auto p-3">
          <div className="inline-block min-w-full">
            <div className="flex">
              <div className="sticky left-0 z-10 w-16 shrink-0 bg-deck-950" />
              <div className="flex">
                {Array.from({ length: steps }, (_, step) => (
                  <div
                    key={step}
                    className="w-6 shrink-0 border-l border-white/5 text-center font-mono text-[7px] text-muted"
                    style={
                      step % meterSteps === 0
                        ? { borderLeftColor: 'rgba(255,255,255,0.28)', color: accent }
                        : undefined
                    }
                  >
                    {step % meterSteps === 0 ? step / meterSteps + 1 : ''}
                  </div>
                ))}
              </div>
            </div>

            {rows.map((pitch) => (
              <div key={pitch} className="flex">
                <div
                  className="sticky left-0 z-10 flex w-16 shrink-0 items-center gap-1 bg-deck-950 pr-2 font-mono text-[8px]"
                  style={{ color: pitch % 12 === 0 ? accent : '#a1a1aa' }}
                >
                  <Music2 size={8} />
                  {midiNoteName(pitch)}
                </div>
                <div className="flex">
                  {Array.from({ length: steps }, (_, step) => {
                    const tick = step * TICKS_PER_STEP;
                    const active = hasPitchAt(channel.notes, tick, pitch);
                    const isSelected =
                      active &&
                      selected?.pitch === pitch &&
                      channel.notes.some(
                        (note) =>
                          note.id === selected.id && note.tick === tick && note.pitch.includes(pitch),
                      );
                    return (
                      <button
                        key={step}
                        type="button"
                        onClick={() => handleCell(step, pitch)}
                        aria-label={`${midiNoteName(pitch)} step ${step + 1}`}
                        aria-pressed={active}
                        className="h-6 w-6 shrink-0 border-l border-t border-white/5 transition-colors hover:bg-white/10"
                        style={{
                          backgroundColor: isSelected
                            ? accent
                            : active
                              ? `${accent}99`
                              : pitch % 12 === 0
                                ? 'rgba(255,255,255,0.05)'
                                : step % meterSteps === 0
                                  ? 'rgba(255,255,255,0.03)'
                                  : 'transparent',
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        <footer className="border-t border-white/10 px-4 py-2 font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          {selectedEvent
            ? `${selectedEvent.pitch.map(midiNoteName).join(' ')} · ${Math.round((selectedEvent.tick / TICKS_PER_QUARTER) * 100) / 100} beats · ${Math.round(selectedEvent.velocity[0] * 100)}%`
            : 'Scale-locked rows · chords are real polyphonic notes'}
        </footer>
      </section>
    </div>
  );
}

