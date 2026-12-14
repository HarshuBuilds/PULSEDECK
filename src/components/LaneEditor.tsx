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

/* v3.10 — tracker columns: ratchet, probability, micro-timing, chord strum. */
const RATCHET_CYCLE = [1, 2, 3, 4] as const;
const PROBABILITY_CYCLE = [1, 0.75, 0.5, 0.25] as const;
const STRUM_CYCLE = [0, 8, 16, 24] as const;

function nextInCycle<T>(list: readonly T[], value: T): T {
  const index = list.indexOf(value);
  return list[(index + 1) % list.length] ?? list[0]!;
}

/** Nudge micro-timing inside ±25% of a step (the plan's column range), 1/8 at a time. */
function nudgeMicro(value: number, delta: number): number {
  return Math.max(-0.25, Math.min(0.25, Math.round((value + delta) * 1000) / 1000));
}

/** `0`, `+1/8` or `−2/8`: the current micro-timing in eighths of a step. */
function microLabel(value: number): string {
  const eighths = Math.round(value * 8);
  if (eighths === 0) return '0';
  return `${eighths > 0 ? '+' : '−'}${Math.abs(eighths)}/8`;
}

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
      className="deck-skin deck-panel rounded-xl border bg-deck-900/85 p-4"
      style={{ borderColor: `${accent}44` }}
    >
      <header className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">
          {TITLES[trackId]}
        </h2>
        <span className="font-mono text-[11px] text-muted">
          {notes.length} active steps · {getScale(scale).label}
        </span>
        {trackId === 'hook' ? (
          <span className="ml-auto flex items-center gap-1.5">
            {VOICES.map((voice) => (
              <button
                key={voice.id}
                type="button"
                onClick={() => onHookVoice(voice.id)}
                aria-pressed={hookVoice === voice.id}
                className="h-7 rounded-md border px-2.5 text-[11px] font-medium transition-colors"
                style={{
                  borderColor:
                    hookVoice === voice.id ? `${accent}88` : 'rgba(255,255,255,0.12)',
                  backgroundColor: hookVoice === voice.id ? `${accent}18` : 'transparent',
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
          className={`flex h-7 items-center gap-1 rounded-lg border border-white/[0.12] px-2.5 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink ${
            trackId === 'hook' ? '' : 'ml-auto'
          }`}
        >
          <X size={12} />
          Close
        </button>
      </header>

      <div className="mt-3.5 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
        <div>
          <p className="text-[11px] font-medium text-muted">Step velocity</p>
          <div className="mt-2 grid grid-cols-8 gap-1.5 rounded-xl border border-white/[0.08] bg-deck-950/65 p-3 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
            {steps.map((step) => (
              <label
                key={step.step}
                className="flex flex-col items-center gap-1.5"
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
                  className="h-14 w-3 cursor-pointer appearance-none rounded-full bg-white/10"
                  style={{ accentColor: accent, writingMode: 'vertical-lr', direction: 'rtl' }}
                />
                <span
                  className="font-mono text-[10px] tabular-nums"
                  style={{ color: step.active ? accent : 'var(--color-muted)' }}
                >
                  {String(step.step + 1).padStart(2, '0')}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            {trackId === 'drums'
              ? 'Velocity selects the drum voice: <0.5 ghost hat · 0.5–0.75 clap · >0.75 kick.'
              : 'Velocity drives amplitude and accent behaviour for every hit.'}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium text-muted">
            {melodic ? 'Notes in key' : 'Active hits'}
          </p>
          <div className="deck-scroll mt-2 max-h-[170px] space-y-1.5 overflow-y-auto pr-1">
            {notes.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/[0.1] px-3 py-4 text-[12px] text-muted">
                Lane is empty. Click pads in the sequencer.
              </p>
            ) : (
              notes.map((note) => (
                <div
                  key={note.step}
                  className="space-y-1.5 rounded-lg border border-white/[0.08] bg-deck-950/60 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                  <span className="w-6 shrink-0 font-mono text-[11px] tabular-nums text-muted">
                    {String(note.step + 1).padStart(2, '0')}
                  </span>
                  {melodic ? (
                    <>
                      <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium text-ink">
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
                        className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.1] text-muted transition-colors hover:border-white/25 hover:text-ink"
                      >
                        <ChevronUp size={12} />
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
                        className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.1] text-muted transition-colors hover:border-white/25 hover:text-ink"
                      >
                        <ChevronDown size={12} />
                      </button>
                      {trackId === 'hook' || trackId === 'bass808' ? (
                        <button
                          type="button"
                          onClick={() => patch(note.step, { glide: !note.glide }, 'Toggled glide')}
                          aria-pressed={Boolean(note.glide)}
                          className="h-6 rounded border px-1.5 font-mono text-[10px] uppercase transition-colors"
                          style={{
                            borderColor: note.glide ? `${accent}88` : 'rgba(255,255,255,0.12)',
                            backgroundColor: note.glide ? `${accent}18` : 'transparent',
                            color: note.glide ? accent : 'var(--color-muted)',
                          }}
                        >
                          glide
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <span className="min-w-0 flex-1 font-mono text-[11px] tabular-nums text-muted">
                      vel {note.velocity.toFixed(2)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      patch(note.step, { active: false, glide: false }, 'Removed step')
                    }
                    aria-label={`Remove step ${note.step + 1}`}
                    className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.1] text-muted transition-colors hover:border-red-400/40 hover:text-red-300"
                  >
                    <Trash2 size={11} />
                  </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 pl-7">
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          note.step,
                          { ratchet: nextInCycle(RATCHET_CYCLE, note.ratchet ?? 1) },
                          'Set ratchet',
                        )
                      }
                      aria-label={`Step ${note.step + 1} ratchet`}
                      title="Ratchet: 1x / 2x / 3x / 4x inside the step"
                      className="h-6 rounded border border-white/[0.1] px-2 font-mono text-[10px] text-muted transition-colors hover:border-white/25 hover:text-ink"
                    >
                      R{note.ratchet ?? 1}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          note.step,
                          { probability: nextInCycle(PROBABILITY_CYCLE, note.probability ?? 1) },
                          'Set probability',
                        )
                      }
                      aria-label={`Step ${note.step + 1} probability`}
                      title="Chance the step fires (deterministic per bar)"
                      className="h-6 rounded border border-white/[0.1] px-2 font-mono text-[10px] text-muted transition-colors hover:border-white/25 hover:text-ink"
                    >
                      {Math.round((note.probability ?? 1) * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          note.step,
                          { microOffset: nudgeMicro(note.microOffset ?? 0, -0.125) },
                          'Nudged step earlier',
                        )
                      }
                      aria-label={`Step ${note.step + 1} earlier`}
                      title={`Micro-timing: 1/8 step earlier within ±25% (now ${microLabel(note.microOffset ?? 0)})`}
                      className="h-6 w-6 rounded border border-white/[0.1] font-mono text-[10px] text-muted transition-colors hover:border-white/25 hover:text-ink"
                    >
                      ‒
                    </button>
                    <span
                      title="Micro-timing offset in 1/8 steps"
                      className="min-w-6 text-center font-mono text-[10px] tabular-nums"
                      style={{ color: note.microOffset ? accent : 'var(--color-muted)' }}
                    >
                      {microLabel(note.microOffset ?? 0)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          note.step,
                          { microOffset: nudgeMicro(note.microOffset ?? 0, 0.125) },
                          'Nudged step later',
                        )
                      }
                      aria-label={`Step ${note.step + 1} later`}
                      title={`Micro-timing: 1/8 step later within ±25% (now ${microLabel(note.microOffset ?? 0)})`}
                      className="h-6 w-6 rounded border border-white/[0.1] font-mono text-[10px] text-muted transition-colors hover:border-white/25 hover:text-ink"
                    >
                      +
                    </button>
                    {trackId === 'pad' ? (
                      <button
                        type="button"
                        onClick={() =>
                          patch(
                            note.step,
                            { strumMs: nextInCycle(STRUM_CYCLE, note.strumMs ?? 0) },
                            'Set chord strum',
                          )
                        }
                        aria-label={`Step ${note.step + 1} chord strum`}
                        title="Chord strum per voice, in milliseconds"
                        className="h-6 rounded border border-white/[0.1] px-2 font-mono text-[10px] uppercase text-muted transition-colors hover:border-white/25 hover:text-ink"
                      >
                        str {note.strumMs ?? 0}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
