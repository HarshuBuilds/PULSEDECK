import { ChevronDown, ChevronUp, Trash2, X } from 'lucide-react';
import type { HookVoice } from '../audio/voices/metallicHook';
import { degreeToNoteName, getScale } from '../music/scales';
import type { ScaleName, StepEvent, TrackId } from '../types/studio';

export interface LaneEditorProps {
  trackId: TrackId;
  steps: StepEvent[];
  scale: ScaleName;
  accent: string;
  hookVoice: HookVoice;
  onSteps: (steps: StepEvent[], label: string) => void;
  onHookVoice: (voice: HookVoice) => void;
  onClose: () => void;
}

const TITLES: Record<TrackId, string> = {
  drums: 'Kick & perc editor',
  bass808: 'Titan 808 editor',
  hook: 'Lead hook editor',
  pad: 'Atmos pad editor',
};

const VOICES: { id: HookVoice; label: string }[] = [
  { id: 'cowbell', label: 'Cowbell' },
  { id: 'fm', label: 'FM' },
  { id: 'saw', label: 'Saw' },
];

/**
 * Compact editor for lanes that have no dedicated instrument page: real
 * per-step velocity, in-key transposition, glide and the hook's voice switch.
 */
export function LaneEditor({
  trackId,
  steps,
  scale,
  accent,
  hookVoice,
  onSteps,
  onHookVoice,
  onClose,
}: LaneEditorProps) {
  const notes = steps.filter((step) => step.active);
  const melodic = trackId !== 'drums';

  const patch = (index: number, update: Partial<StepEvent>, label: string) => {
    onSteps(
      steps.map((entry) => (entry.step === index ? { ...entry, ...update } : entry)),
      label,
    );
  };

  return (
    <section
      aria-label={TITLES[trackId]}
      className="deck-skin rounded-xl border bg-deck-900/85 p-3"
      style={{ borderColor: `${accent}44` }}
    >
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="font-mono text-[9px] uppercase tracking-[0.22em] text-ink">
          {TITLES[trackId]}
        </h2>
        <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
          {notes.length} active steps · {getScale(scale).label}
        </span>
        {trackId === 'hook' ? (
          <span className="ml-auto flex items-center gap-1">
            {VOICES.map((voice) => (
              <button
                key={voice.id}
                type="button"
                onClick={() => onHookVoice(voice.id)}
                aria-pressed={hookVoice === voice.id}
                className="rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em]"
                style={{
                  borderColor:
                    hookVoice === voice.id ? `${accent}88` : 'rgba(255,255,255,0.1)',
                  color: hookVoice === voice.id ? accent : 'var(--color-muted)',
                }}
              >
                {voice.label}
              </button>
            ))}
          </span>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          className={`flex items-center gap-1 rounded border border-white/10 px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.1em] text-muted ${
            trackId === 'hook' ? '' : 'ml-auto'
          }`}
        >
          <X size={9} />
          Close
        </button>
      </header>

      <div className="mt-2 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,240px)]">
        <div>
          <p className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
            Step velocity
          </p>
          <div className="mt-1 grid grid-cols-8 gap-1 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
            {steps.map((step) => (
              <label
                key={step.step}
                className="flex flex-col items-center gap-0.5"
                title={`Step ${step.step + 1} · ${step.velocity.toFixed(2)}`}
              >
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(step.velocity * 100)}
                  onChange={(event) =>
                    patch(
                      step.step,
                      { active: true, velocity: Number(event.target.value) / 100 },
                      `Set ${trackId} velocity`,
                    )
                  }
                  aria-label={`${trackId} step ${step.step + 1} velocity`}
                  className="h-12 w-3 cursor-pointer appearance-none rounded-full bg-white/10"
                  style={{ accentColor: accent, writingMode: 'vertical-lr', direction: 'rtl' }}
                />
                <span
                  className="font-mono text-[6px] tabular-nums"
                  style={{ color: step.active ? accent : '#5b5b64' }}
                >
                  {String(step.step + 1).padStart(2, '0')}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-1 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
            {trackId === 'drums'
              ? 'Velocity selects the drum voice: <0.5 ghost hat · 0.5–0.75 clap · >0.75 kick.'
              : 'Velocity drives amplitude and accent behaviour for every hit.'}
          </p>
        </div>

        <div>
          <p className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
            {melodic ? 'Notes in key' : 'Active hits'}
          </p>
          <div className="deck-scroll mt-1 max-h-[140px] space-y-1 overflow-y-auto pr-1">
            {notes.length === 0 ? (
              <p className="font-mono text-[7px] uppercase tracking-[0.1em] text-muted">
                Lane is empty. Click pads in the sequencer.
              </p>
            ) : (
              notes.map((note) => (
                <div
                  key={note.step}
                  className="flex items-center gap-1 rounded border border-white/[0.07] px-1.5 py-0.5"
                >
                  <span className="w-5 shrink-0 font-mono text-[7px] tabular-nums text-muted">
                    {String(note.step + 1).padStart(2, '0')}
                  </span>
                  {melodic ? (
                    <>
                      <span className="min-w-0 flex-1 truncate font-mono text-[8px] text-ink">
                        {degreeToNoteName(scale, note.degree ?? 0)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          patch(
                            note.step,
                            { degree: (note.degree ?? 0) + 1 },
                            `Transposed ${trackId}`,
                          )
                        }
                        aria-label="Up one degree"
                        className="rounded border border-white/10 p-0.5 text-muted"
                      >
                        <ChevronUp size={8} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patch(
                            note.step,
                            { degree: (note.degree ?? 0) - 1 },
                            `Transposed ${trackId}`,
                          )
                        }
                        aria-label="Down one degree"
                        className="rounded border border-white/10 p-0.5 text-muted"
                      >
                        <ChevronDown size={8} />
                      </button>
                      {trackId === 'hook' || trackId === 'bass808' ? (
                        <button
                          type="button"
                          onClick={() => patch(note.step, { glide: !note.glide }, 'Toggled glide')}
                          aria-pressed={Boolean(note.glide)}
                          className="rounded border px-1 py-0.5 font-mono text-[6px] uppercase tracking-[0.06em]"
                          style={{
                            borderColor: note.glide ? `${accent}88` : 'rgba(255,255,255,0.1)',
                            color: note.glide ? accent : 'var(--color-muted)',
                          }}
                        >
                          glide
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <span className="min-w-0 flex-1 font-mono text-[7px] uppercase tracking-[0.08em] text-muted">
                      vel {note.velocity.toFixed(2)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      patch(note.step, { active: false, glide: false }, 'Removed step')
                    }
                    aria-label={`Remove step ${note.step + 1}`}
                    className="rounded border border-white/10 p-0.5 text-muted hover:text-red-300"
                  >
                    <Trash2 size={8} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
