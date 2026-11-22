import { useMemo } from 'react';
import { Maximize2, Music2 } from 'lucide-react';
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

  return (
    <div className="mt-2 rounded-lg border border-white/[0.07] bg-deck-950/60 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <Music2 size={11} style={{ color: accent }} />
        <p className="font-mono text-[8px] uppercase tracking-[0.18em] text-muted">
          Melody · {channel.name} · {theory.label}
        </p>
        <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
          {channel.notes.length} notes · {steps} steps visible
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="ml-auto flex items-center gap-1 rounded border border-white/15 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-ink hover:border-white/30"
        >
          <Maximize2 size={9} /> Piano roll
        </button>
      </div>

      <div className="mt-1.5 overflow-x-auto">
        <div className="inline-block">
          {rows.map((pitch) => (
            <div key={pitch} className="flex items-center">
              <span
                className="w-10 shrink-0 font-mono text-[7px]"
                style={{ color: pitch % 12 === 0 ? accent : '#71717a' }}
                title={midiNoteName(pitch)}
              >
                {midiNoteName(pitch)}
              </span>
              <div className="flex">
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
                      className="h-3.5 w-4 shrink-0 border-l border-t border-white/5 hover:bg-white/10"
                      style={{
                        backgroundColor: active
                          ? accent
                          : step % 4 === 0
                            ? 'rgba(255,255,255,0.04)'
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
    </div>
  );
}
