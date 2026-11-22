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
    <div className="space-y-3">
      <section
        aria-label="Sound library"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Layers size={13} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Sound library</h2>
          <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            complete decks · kept motifs · engine voices
          </span>
        </div>

        <p className="mt-3 font-mono text-[7px] uppercase tracking-[0.16em] text-muted">
          Complete decks
        </p>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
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
                className="rounded-lg border p-2"
                style={{
                  borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.07)',
                  background: active ? `${skin.accent}10` : 'rgba(255,255,255,0.015)',
                }}
              >
                <div className="flex items-center gap-1">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: skin.accent }}
                  />
                  <p className="truncate font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
                    {skin.short}
                  </p>
                </div>
                <h3 className="mt-0.5 truncate text-[11px] font-semibold tracking-[0.1em] text-ink">
                  {entry.project.title}
                </h3>
                <p className="mt-0.5 font-mono text-[7px] uppercase tracking-[0.08em] text-muted">
                  {entry.project.bpm} bpm · {getScale(entry.project.scale).label}
                </p>
                <p className="font-mono text-[7px] uppercase tracking-[0.08em] text-muted">
                  {bars} bars · {hits} hits
                </p>
                <button
                  type="button"
                  onClick={() => onLoadPreset(index)}
                  className="mt-1.5 flex w-full items-center justify-center gap-1 rounded border py-1 font-mono text-[7px] uppercase tracking-[0.12em]"
                  style={{
                    borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.12)',
                    color: active ? skin.accent : 'var(--color-ink)',
                  }}
                >
                  <Play size={8} />
                  {active ? 'Loaded' : 'Load deck'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <section
          aria-label="Kept motifs"
          className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
        >
          <div className="flex items-center gap-2">
            <Flame size={12} style={{ color: accent }} />
            <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">Kept motifs</h2>
            <span className="ml-auto font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              {dna.lockedPatterns.length}/8
            </span>
          </div>

          {dna.lockedPatterns.length === 0 ? (
            <p className="mt-2 font-mono text-[8px] uppercase leading-relaxed tracking-[0.1em] text-muted">
              Nothing kept yet. Press <span className="text-ink">Keep</span> on a lane and its
              pattern is stored here — and offered to the agent as taste memory.
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {dna.lockedPatterns.map((pattern) => {
                const hits = pattern.pattern.filter((step) => step.active).length;
                return (
                  <li
                    key={pattern.id}
                    className="flex items-center gap-2 rounded border border-white/[0.07] px-1.5 py-1"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: SKINS[pattern.persona].accent }}
                    />
                    <button
                      type="button"
                      onClick={() => onSelectTrack(pattern.trackId)}
                      className="min-w-0 flex-1 text-left"
                      title="Select this lane in the studio"
                    >
                      <span className="block truncate font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                        {TRACK_LABEL[pattern.trackId]}
                      </span>
                      <span className="block font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                        {hits} hits · {SKINS[pattern.persona].short} ·{' '}
                        {new Date(pattern.lockedAt).toLocaleDateString()}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadKept(pattern)}
                      className="shrink-0 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-ink"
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
          className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={12} style={{ color: accent }} />
            <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">
              Engine voices
            </h2>
            <span className="ml-auto font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              real oscillators
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            <div className="rounded border border-white/[0.07] px-1.5 py-1">
              <p className="flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Titan 808
                <span className="font-mono text-[6px] text-muted">sub · monophonic</span>
              </p>
              <p className="mt-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                triangle + sine · {Math.round(titanParams.decaySec * 1000)} ms decay ·{' '}
                {titanParams.lowpassHz >= 1000
                  ? `${(titanParams.lowpassHz / 1000).toFixed(2)} kHz`
                  : `${Math.round(titanParams.lowpassHz)} Hz`}{' '}
                cutoff · q {titanParams.resonance.toFixed(1)}
              </p>
              <button
                type="button"
                onClick={() => onSelectTrack('bass808')}
                className="mt-1 rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em]"
                style={{ borderColor: `${accent}66`, color: accent }}
              >
                Open 808 editor
              </button>
            </div>

            <div className="rounded border border-white/[0.07] px-1.5 py-1">
              <p className="flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Lead hook
                <span className="font-mono text-[6px] text-muted">monophonic · 3 voices</span>
              </p>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {VOICES.map((voice) => {
                  const active = hookVoice === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => onHookVoice(voice.id)}
                      aria-pressed={active}
                      title={voice.detail}
                      className="rounded border px-1 py-1 font-mono text-[6px] uppercase leading-tight tracking-[0.06em]"
                      style={{
                        borderColor: active ? `${accent}88` : 'rgba(255,255,255,0.1)',
                        background: active ? `${accent}18` : undefined,
                        color: active ? accent : 'var(--color-muted)',
                      }}
                    >
                      {voice.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded border border-white/[0.07] px-1.5 py-1">
              <p className="flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Atmos pad
                <span className="font-mono text-[6px] text-muted">triads · 3–4 voices</span>
              </p>
              <p className="mt-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                Detuned saw stack · accent steps open to a four-note chord
              </p>
            </div>

            <div className="rounded border border-white/[0.07] px-1.5 py-1">
              <p className="flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.1em] text-ink">
                Drum stack
                <span className="font-mono text-[6px] text-muted">synthesised</span>
              </p>
              <p className="mt-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                Sine kick with pitch drop · noise clap · filtered hats by velocity band
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
