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

const PAD_HUE: Record<TrackId, string> = {
  drums: 'var(--ch-drums)',
  bass808: 'var(--ch-bass)',
  hook: 'var(--ch-hook)',
  pad: 'var(--ch-pad)',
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
  const hue = PAD_HUE[trackId];

  const patch = (index: number, update: Partial<StepEvent>, label: string) => {
    onSteps(
      steps.map((entry) => (entry.step === index ? { ...entry, ...update } : entry)),
      label,
    );
  };

  return (
    <section
      aria-label={TITLES[trackId]}
      className="deck-skin pd-panel bg-surface-panel p-4"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="pd-head">{TITLES[trackId]}</h2>
        <span className="pd-num text-ink-2">
          {notes.length} active · {getScale(scale).label}
        </span>
        {trackId === 'hook' ? (
          <div className="ml-auto flex items-center gap-1" role="group" aria-label="Hook voice">
            {VOICES.map((voice) => {
              const on = hookVoice === voice.id;
              return (
                <button
                  key={voice.id}
                  type="button"
                  onClick={() => onHookVoice(voice.id)}
                  aria-pressed={on}
                  className={`pd-btn h-8 ${on ? 'pd-btn-secondary' : 'pd-btn-ghost'}`}
                  style={on ? { borderColor: accent, color: 'var(--accent-soft)' } : undefined}
                >
                  {voice.label}
                </button>
              );
            })}
          </div>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          className={`pd-btn pd-btn-ghost h-8 ${trackId === 'hook' ? '' : 'ml-auto'}`}
        >
          <X size={14} aria-hidden />
          Close
        </button>
      </header>

      <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
        <div>
          <p className="pd-body font-medium text-ink-1">Step velocity</p>
          <div className="mt-2 grid grid-cols-8 gap-1.5 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
            {steps.map((step) => {
              const beatStart = step.step > 0 && step.step % 4 === 0;
              return (
                <label
                  key={step.step}
                  className={`flex flex-col items-center gap-1 ${
                    beatStart ? 'border-l border-hairline pl-1.5' : ''
                  }`}
                  title={`Step ${step.step + 1} · ${step.velocity.toFixed(2)}`}
                >
                  <span className="pd-well relative h-12 w-full overflow-hidden focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-soft">
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-x-0 bottom-0"
                      style={{
                        height: `${Math.round(Math.max(0, Math.min(1, step.velocity)) * 100)}%`,
                        background: step.active
                          ? `color-mix(in oklab, ${hue} 80%, transparent)`
                          : 'color-mix(in oklab, var(--ink-3) 24%, transparent)',
                      }}
                    />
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
                      className="absolute inset-0 h-full w-full cursor-ns-resize opacity-0"
                      style={{ accentColor: hue, writingMode: 'vertical-lr', direction: 'rtl' }}
                    />
                  </span>
                  <span className={`pd-num ${step.active ? 'text-ink-1' : 'text-ink-3'}`}>
                    {String(step.step + 1).padStart(2, '0')}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="pd-body mt-2 text-ink-2">
            {trackId === 'drums'
              ? 'Velocity picks the drum voice: below 0.5 a ghost hat, 0.5–0.75 a clap, above 0.75 a kick.'
              : 'Drag a pad up or down to set that step’s velocity; higher values hit harder.'}
          </p>
        </div>

        <div>
          <p className="pd-body font-medium text-ink-1">
            {melodic ? 'Notes in key' : 'Active hits'}
          </p>
          <div className="deck-scroll mt-2 max-h-[180px] space-y-1.5 overflow-y-auto pr-1">
            {notes.length === 0 ? (
              <p className="pd-well pd-hint px-3 py-4">
                This lane is empty. Click pads in the sequencer to add a hit.
              </p>
            ) : (
              notes.map((note) => (
                <div
                  key={note.step}
                  className="space-y-1.5 rounded-control border border-hairline bg-surface-well px-2 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="pd-num w-7 shrink-0 text-ink-3">
                      {String(note.step + 1).padStart(2, '0')}
                    </span>
                    {melodic ? (
                      <>
                        <span className="pd-num min-w-0 flex-1 truncate text-ink-1">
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
                          className="flex h-8 w-8 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:border-surface-line-strong hover:text-ink-1"
                        >
                          <ChevronUp size={14} />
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
                          className="flex h-8 w-8 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:border-surface-line-strong hover:text-ink-1"
                        >
                          <ChevronDown size={14} />
                        </button>
                        {trackId === 'hook' || trackId === 'bass808' ? (
                          <button
                            type="button"
                            onClick={() => patch(note.step, { glide: !note.glide }, 'Toggled glide')}
                            aria-pressed={Boolean(note.glide)}
                            className="pd-body flex h-8 items-center rounded-control border px-2 transition-colors"
                            style={
                              note.glide
                                ? { borderColor: accent, color: 'var(--accent-soft)' }
                                : { borderColor: 'var(--hairline)', color: 'var(--ink-2)' }
                            }
                          >
                            Glide
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <span className="pd-num min-w-0 flex-1 text-ink-2">
                        vel {note.velocity.toFixed(2)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        patch(note.step, { active: false, glide: false }, 'Removed step')
                      }
                      aria-label={`Remove step ${note.step + 1}`}
                      className="flex h-8 w-8 items-center justify-center rounded-control border border-hairline text-ink-2 transition-colors hover:border-danger/40 hover:text-danger"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 pl-8">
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
                      className="pd-num flex h-8 items-center rounded-control border border-hairline px-2 transition-colors hover:border-surface-line-strong hover:text-ink-1"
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
                      className="pd-num flex h-8 items-center rounded-control border border-hairline px-2 transition-colors hover:border-surface-line-strong hover:text-ink-1"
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
                      className="pd-num flex h-8 w-8 items-center justify-center rounded-control border border-hairline transition-colors hover:border-surface-line-strong hover:text-ink-1"
                    >
                      ‒
                    </button>
                    <span
                      title="Micro-timing offset in 1/8 steps"
                      className="pd-num min-w-7 text-center"
                      style={{ color: note.microOffset ? 'var(--accent-soft)' : 'var(--ink-3)' }}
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
                      className="pd-num flex h-8 w-8 items-center justify-center rounded-control border border-hairline transition-colors hover:border-surface-line-strong hover:text-ink-1"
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
                        className="pd-num flex h-8 items-center rounded-control border border-hairline px-2 transition-colors hover:border-surface-line-strong hover:text-ink-1"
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
