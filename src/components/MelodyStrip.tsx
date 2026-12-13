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
    <div className="deck-skin deck-panel mt-3 rounded-xl border border-white/[0.08] bg-deck-900/80 p-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <Music2 size={14} style={{ color: accent }} />
        <p className="text-[12px] font-semibold text-ink">
          Melody · {channel.name}
          <span className="ml-2 font-mono text-[11px] font-normal text-muted">{theory.label}</span>
        </p>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {channel.notes.length} notes · {steps} steps visible
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="ml-auto flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.04] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/30 hover:bg-white/[0.08]"
        >
          <Maximize2 size={11} /> Piano roll
        </button>
      </div>

      <div className="deck-scroll mt-2.5 overflow-x-auto rounded-lg border border-white/[0.07] bg-deck-950/70 p-2">
        <div className="inline-block min-w-full">
          {rows.map((pitch) => (
            <div key={pitch} className="flex items-center">
              <span
                className="w-11 shrink-0 pr-2 text-right font-mono text-[10px] tabular-nums"
                style={{ color: pitch % 12 === 0 ? accent : 'var(--color-muted)' }}
                title={midiNoteName(pitch)}
              >
                {midiNoteName(pitch)}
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
                      className="h-5 min-w-[22px] flex-1 border-l border-t border-white/[0.06] transition-colors hover:bg-white/[0.12]"
                      style={{
                        backgroundColor: active
                          ? accent
                          : step % 4 === 0
                            ? 'rgba(255,255,255,0.045)'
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
