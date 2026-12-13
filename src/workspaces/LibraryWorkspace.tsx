import { Flame, Layers, Play, SlidersHorizontal } from 'lucide-react';
import type { HookVoice } from '../audio/voices/metallicHook';
import type { Titan808Params } from '../audio/voices/titan808';
import { SKINS } from '../dna/sonicDna';
import { STARTER_PRESETS } from '../music/presets';
import { getScale } from '../music/scales';
import type { LockedPattern, SonicDNA, TrackId } from '../types/studio';

export interface LibraryWorkspaceProps {
  dna: SonicDNA;
  accent: string;
  currentPreset: number;
  titanParams: Titan808Params;
  hookVoice: HookVoice;
  onLoadPreset: (index: number) => void;
  onLoadKept: (pattern: LockedPattern) => void;
  onSelectTrack: (trackId: TrackId) => void;
  onHookVoice: (voice: HookVoice) => void;
}

const TRACK_LABEL: Record<TrackId, string> = {
  drums: 'Kick & perc',
  bass808: 'Titan 808',
  hook: 'Lead hook',
  pad: 'Atmos pad',
};

const VOICES: { id: HookVoice; label: string; detail: string }[] = [
  { id: 'cowbell', label: 'Metallic cowbell', detail: 'Two square oscillators · 540 / 800 Hz' },
  { id: 'fm', label: 'FM lead', detail: 'Carrier + 2:1 modulator · bell partials' },
  { id: 'saw', label: 'Saw lead', detail: 'Detuned saw pair · bright, wide' },
];

export function LibraryWorkspace({
  dna,
  accent,
  currentPreset,
  titanParams,
  hookVoice,
  onLoadPreset,
  onLoadKept,
  onSelectTrack,
  onHookVoice,
}: LibraryWorkspaceProps) {
  return (
    <div className="space-y-4">
      <section
        aria-label="Sound library"
        className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Layers size={15} style={{ color: accent }} />
          <h2 className="text-[14px] font-semibold tracking-tight text-ink">Sound library</h2>
          <span className="font-mono text-[11px] text-muted">
            complete decks · kept motifs · engine voices
          </span>
        </div>

        <p className="mt-3.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          Complete decks
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {STARTER_PRESETS.map((entry, index) => {
            const active = index === currentPreset;
            const skin = SKINS[entry.persona];
            const bars = entry.project.sections.reduce((sum, section) => sum + section.bars, 0);
            const hits = Object.values(entry.project.tracks).reduce(
              (sum, lane) => sum + lane.filter((step) => step.active).length,
              0,
            );
            return (
              <article
                key={entry.project.title}
                className="flex flex-col rounded-xl border p-3.5 transition-colors"
                style={{
                  borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.08)',
                  background: active ? `${skin.accent}12` : 'rgba(255,255,255,0.02)',
                }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: skin.accent }}
                  />
                  <p className="truncate font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                    {skin.short}
                  </p>
                </div>
                <h3 className="mt-1 truncate text-[14px] font-semibold tracking-tight text-ink">
                  {entry.project.title}
                </h3>
                <p className="mt-1 font-mono text-[11px] text-muted">
                  {entry.project.bpm} bpm · {getScale(entry.project.scale).label}
                </p>
                <p className="font-mono text-[11px] text-muted">
                  {bars} bars · {hits} hits
                </p>
                <button
                  type="button"
                  onClick={() => onLoadPreset(index)}
                  className="mt-3 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border text-[12px] font-semibold transition-colors hover:opacity-90"
                  style={{
                    borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.14)',
                    backgroundColor: active ? `${skin.accent}1a` : 'rgba(255,255,255,0.03)',
                    color: active ? skin.accent : 'var(--color-ink)',
                  }}
                >
                  <Play size={12} />
                  {active ? 'Loaded' : 'Load deck'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-label="Kept motifs"
          className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
        >
          <div className="flex items-center gap-2.5">
            <Flame size={15} style={{ color: accent }} />
            <h2 className="text-[14px] font-semibold tracking-tight text-ink">Kept motifs</h2>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted">
              {dna.lockedPatterns.length}/8
            </span>
          </div>

          {dna.lockedPatterns.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-white/[0.1] px-3.5 py-5 text-[12px] leading-relaxed text-muted">
              Nothing kept yet. Press <span className="font-semibold text-ink">Keep</span> on any
              lane to save its pattern here — and offer it to the agent as taste memory.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {dna.lockedPatterns.map((pattern) => {
                const hits = pattern.pattern.filter((step) => step.active).length;
                return (
                  <li
                    key={pattern.id}
                    className="flex items-center gap-2.5 rounded-lg border border-white/[0.08] bg-deck-950/65 px-3 py-2"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: SKINS[pattern.persona].accent }}
                    />
                    <button
                      type="button"
                      onClick={() => onSelectTrack(pattern.trackId)}
                      className="min-w-0 flex-1 text-left"
                      title="Select this lane in the studio"
                    >
                      <span className="block truncate text-[12px] font-semibold text-ink">
                        {TRACK_LABEL[pattern.trackId]}
                      </span>
                      <span className="block font-mono text-[10px] text-muted">
                        {hits} hits · {SKINS[pattern.persona].short} ·{' '}
                        {new Date(pattern.lockedAt).toLocaleDateString()}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadKept(pattern)}
                      className="h-7 shrink-0 rounded-md border border-white/[0.14] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/30"
                      title="Load this pattern onto its lane"
                    >
                      Load
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          aria-label="Engine voices"
          className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
        >
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal size={15} style={{ color: accent }} />
            <h2 className="text-[14px] font-semibold tracking-tight text-ink">
              Engine voices
            </h2>
            <span className="ml-auto font-mono text-[11px] text-muted">
              real oscillators
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="rounded-lg border border-white/[0.08] bg-deck-950/65 p-3">
              <p className="flex items-center justify-between text-[12px] font-semibold text-ink">
                Titan 808
                <span className="font-mono text-[10px] font-normal text-muted">sub · monophonic</span>
              </p>
              <p className="mt-1 font-mono text-[11px] text-muted">
                triangle + sine · {Math.round(titanParams.decaySec * 1000)} ms decay ·{' '}
                {titanParams.lowpassHz >= 1000
                  ? `${(titanParams.lowpassHz / 1000).toFixed(2)} kHz`
                  : `${Math.round(titanParams.lowpassHz)} Hz`}{' '}
                cutoff · Q {titanParams.resonance.toFixed(1)}
              </p>
              <button
                type="button"
                onClick={() => onSelectTrack('bass808')}
                className="mt-2 h-7 rounded-md border px-2.5 text-[11px] font-semibold transition-colors hover:opacity-90"
                style={{
                  borderColor: `${accent}88`,
                  backgroundColor: `${accent}16`,
                  color: accent,
                }}
              >
                Open 808 editor
              </button>
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-deck-950/65 p-3">
              <p className="flex items-center justify-between text-[12px] font-semibold text-ink">
                Lead hook
                <span className="font-mono text-[10px] font-normal text-muted">monophonic · 3 voices</span>
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {VOICES.map((voice) => {
                  const active = hookVoice === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => onHookVoice(voice.id)}
                      aria-pressed={active}
                      title={voice.detail}
                      className="h-8 rounded-md border px-2 text-[11px] font-medium transition-colors"
                      style={{
                        borderColor: active ? `${accent}88` : 'rgba(255,255,255,0.12)',
                        background: active ? `${accent}1a` : 'rgba(255,255,255,0.02)',
                        color: active ? accent : 'var(--color-muted)',
                      }}
                    >
                      {voice.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-deck-950/65 p-3">
              <p className="flex items-center justify-between text-[12px] font-semibold text-ink">
                Atmos pad
                <span className="font-mono text-[10px] font-normal text-muted">triads · 3–4 voices</span>
              </p>
              <p className="mt-1 text-[11px] text-muted">
                Detuned saw stack — accent steps open to a four-note chord.
              </p>
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-deck-950/65 p-3">
              <p className="flex items-center justify-between text-[12px] font-semibold text-ink">
                Drum stack
                <span className="font-mono text-[10px] font-normal text-muted">synthesised</span>
              </p>
              <p className="mt-1 text-[11px] text-muted">
                Sine kick with pitch drop, noise clap, and filtered hats mapped by velocity band.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
