import { useMemo } from 'react';
import { Maximize2, Plus } from 'lucide-react';
import type { NoteEvent, TrackChannel } from '../types/universal';
import { TICKS_PER_STEP } from '../types/universal';
import type { ScaleName } from '../types/studio';
import { hasPitchAt, toggleNoteAt } from '../music/noteEditing';
import { midiNoteName, scaleNotes, theoryForLegacyScale } from '../music/theory';

interface MelodyStripProps {
  channel: TrackChannel;
  scale: ScaleName;
  accent: string;
  onNotes: (notes: NoteEvent[], label: string) => void;
  onOpen: () => void;
  onPreview?: (pitch: number) => void;
}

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

/**
 * Compact, touch-friendly view of a channel's notes. Lives under the
 * instrument rack; expands into the full PianoRoll for length/velocity work.
 */
export function MelodyStrip({
  channel,
  scale,
  accent,
  onNotes,
  onOpen,
  onPreview,
}: MelodyStripProps) {
  const theory = useMemo(() => theoryForLegacyScale(scale), [scale]);
  const rows = useMemo(
    () => scaleNotes(theory.rootMidi, theory.scale, 2).slice(0, 9).reverse(),
    [theory],
  );
  const steps = Math.min(16, Math.max(4, Math.round(channel.loopTicks / TICKS_PER_STEP)));
  const channelHue = HUE_BY_ROLE[channel.role] ?? 'var(--ch-aux)';

  const drawStarterNote = () => {
    const pitch = rows[Math.floor(rows.length / 2)] ?? theory.rootMidi + 12;
    onNotes(
      toggleNoteAt(channel.notes, 0, pitch, { durationTicks: TICKS_PER_STEP, velocity: 0.8 }),
      'Drew note',
    );
    onPreview?.(pitch);
  };

  return (
    <div className="deck-skin pd-panel mt-3 p-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="pd-lamp" style={{ backgroundColor: channelHue }} />
        <p className="pd-head">
          Melody <span className="text-ink-3">·</span> {channel.name}
        </p>
        <span className="text-sm text-ink-2">{theory.label}</span>
        <span className="pd-num">
          {channel.notes.length} notes · {steps} steps visible
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="pd-btn pd-btn-ghost ml-auto h-8 gap-1.5 px-2.5"
        >
          <Maximize2 size={14} /> Open piano roll
        </button>
      </div>

      {channel.notes.length === 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-hairline bg-surface-raised px-3 py-2.5">
          <p className="text-sm text-ink-2">
            {channel.name} has no notes yet — tap a cell to place one.
          </p>
          <button
            type="button"
            onClick={drawStarterNote}
            className="pd-btn pd-btn-secondary ml-auto h-8 gap-1.5 px-2.5"
          >
            <Plus size={14} /> Draw a note
          </button>
        </div>
      ) : null}

      <div className="deck-scroll mt-3 overflow-x-auto rounded-control border border-hairline bg-surface-well p-2">
        <div className="min-w-max">
          {rows.map((pitch) => {
            const isBlackKey = BLACK_PITCH_CLASSES.has(pitch % 12);
            const isOctave = pitch % 12 === 0;
            return (
              <div
                key={pitch}
                className={`flex items-center ${isBlackKey ? 'bg-surface-well' : 'bg-surface-panel'}`}
              >
                <span
                  className={`relative flex h-7 w-11 shrink-0 items-center pr-2 ${isBlackKey ? 'bg-surface-well' : 'bg-surface-panel'}`}
                >
                  {isOctave ? (
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-0 w-0.5"
                      style={{ backgroundColor: accent }}
                    />
                  ) : null}
                  <span
                    className={`pd-num ml-auto ${isOctave ? 'text-ink-1' : isBlackKey ? 'text-ink-3' : 'text-ink-2'}`}
                  >
                    {midiNoteName(pitch)}
                  </span>
                </span>
                <div className="flex flex-1">
                  {Array.from({ length: steps }, (_, step) => {
                    const tick = step * TICKS_PER_STEP;
                    const active = hasPitchAt(channel.notes, tick, pitch);
                    return (
                      <button
                        key={step}
                        type="button"
                        onClick={() => {
                          onNotes(
                            toggleNoteAt(channel.notes, tick, pitch, {
                              durationTicks: TICKS_PER_STEP,
                              velocity: 0.8,
                            }),
                            'Edited melody',
                          );
                          onPreview?.(pitch);
                        }}
                        aria-label={`${midiNoteName(pitch)} step ${step + 1}`}
                        aria-pressed={active}
                        className="h-7 min-w-7 flex-1 border-l border-t transition-colors hover:outline-solid hover:outline-1 hover:-outline-offset-1 hover:outline-ink-2/50 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                        style={{
                          borderLeftColor:
                            step % 4 === 0
                              ? 'color-mix(in oklab, var(--ink-1) 8%, transparent)'
                              : 'color-mix(in oklab, var(--ink-1) 3%, transparent)',
                          borderTopColor: 'color-mix(in oklab, var(--ink-1) 5%, transparent)',
                          ...(active
                            ? {
                                backgroundColor: `color-mix(in oklab, ${channelHue} 82%, transparent)`,
                                borderColor: `color-mix(in oklab, ${channelHue} 70%, transparent)`,
                              }
                            : undefined),
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
