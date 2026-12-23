import { useState } from 'react';
import { Check, Flame, Play, SlidersHorizontal } from 'lucide-react';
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
  { id: 'cowbell', label: 'Cowbell', detail: 'Metallic cowbell · two square oscillators · 540 / 800 Hz' },
  { id: 'fm', label: 'FM lead', detail: 'FM lead · carrier + 2:1 modulator · bell partials' },
  { id: 'saw', label: 'Saw lead', detail: 'Saw lead · detuned saw pair · bright, wide' },
];

function fmtHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz)} Hz`;
}

/**
 * Sound library — the decks are the content.
 *
 * Order is decks (largest, four-up), then kept motifs and engine voices side
 * by side with equal weight. The loaded deck is marked by an accent border and
 * a state on its own action, never by an accent fill over the card: this
 * surface spends no accent fill at all, so nothing competes with the deck a
 * person is about to load.
 */
export function LibraryWorkspace({
  dna,
  currentPreset,
  titanParams,
  hookVoice,
  onLoadPreset,
  onLoadKept,
  onSelectTrack,
  onHookVoice,
}: LibraryWorkspaceProps) {
  const activeVoice = VOICES.find((voice) => voice.id === hookVoice) ?? VOICES[0];
  const [pendingLoad, setPendingLoad] = useState<number | null>(null);
  const pendingDeck = pendingLoad !== null ? STARTER_PRESETS[pendingLoad] : null;

  return (
    <div className="space-y-4">
      <section aria-label="Sound library" className="pd-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="pd-title">Sound library</h2>
          <p className="pd-body text-ink-2">
            Four complete decks. Loading one replaces the song that is open.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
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
                className={`flex flex-col rounded-card border bg-surface-raised p-3.5 transition-colors ${
                  active ? 'border-accent' : 'border-hairline hover:border-ink-3/40'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="pd-lamp"
                    style={{ backgroundColor: skin.accent }}
                    aria-hidden
                  />
                  <p className="min-w-0 truncate text-sm text-ink-2">{skin.short}</p>
                  {active ? (
                    <span className="ml-auto flex shrink-0 items-center">
                      <span className="pd-lamp bg-accent" role="img" aria-label="Loaded" />
                    </span>
                  ) : null}
                </div>

                <h3 className="pd-head mt-1.5 truncate">{entry.project.title}</h3>
                <p className="pd-num-lg mt-1 text-ink-1">
                  {entry.project.bpm} BPM · {getScale(entry.project.scale).label}
                </p>
                <p className="pd-num text-body text-ink-1">
                  {bars} bars · {hits} hits
                </p>

                <button
                  type="button"
                  onClick={() => setPendingLoad(index)}
                  aria-pressed={active}
                  disabled={active}
                  className={`pd-btn pd-btn-secondary mt-3 w-full ${active ? 'text-accent-soft' : ''}`}
                >
                  {active ? <Check size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                  {active ? 'Loaded' : 'Load deck'}
                </button>
              </article>
            );
          })}
        </div>

        {pendingDeck ? (
          <div className="pd-well mt-3 flex flex-wrap items-center gap-2 p-3">
            <p className="pd-body min-w-0 flex-1 text-ink-1">
              Load “{pendingDeck.project.title}”? It replaces the open song, and Undo cannot
              bring that song back.
            </p>
            <span className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const index = pendingLoad;
                  setPendingLoad(null);
                  if (index !== null) onLoadPreset(index);
                }}
                className="pd-btn pd-btn-secondary"
              >
                Replace song
              </button>
              <button
                type="button"
                onClick={() => setPendingLoad(null)}
                className="pd-btn pd-btn-ghost"
              >
                Cancel
              </button>
            </span>
          </div>
        ) : null}
      </section>

      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <section aria-label="Kept motifs" className="pd-panel p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <Flame size={16} className="shrink-0 text-ink-2" aria-hidden />
            <h2 className="pd-head">Kept motifs</h2>
            <span className="pd-num ml-auto text-ink-3">{dna.lockedPatterns.length}/8</span>
          </div>

          {dna.lockedPatterns.length === 0 ? (
            <div className="pd-well mt-3 px-3.5 py-3">
              <p className="pd-body">Nothing kept yet.</p>
              <p className="pd-body text-ink-2 mt-1">
                Press <span className="font-semibold text-ink-1">Keep</span> on a lane in the
                studio to store its pattern here, and the agent can offer it back as taste memory.
              </p>
              <button
                type="button"
                onClick={() => onSelectTrack('drums')}
                className="pd-btn pd-btn-ghost mt-2"
              >
                Go to Studio lanes
              </button>
            </div>
          ) : (
            <ul className="mt-2 flex flex-col">
              {dna.lockedPatterns.map((pattern) => {
                const hits = pattern.pattern.filter((step) => step.active).length;
                return (
                  <li
                    key={pattern.id}
                    className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-hairline py-1.5 first:border-t-0"
                  >
                    <span
                      className="pd-lamp"
                      style={{ backgroundColor: SKINS[pattern.persona].accent }}
                      aria-hidden
                    />
                    <button
                      type="button"
                      onClick={() => onSelectTrack(pattern.trackId)}
                      className="min-w-0 flex-1 text-left"
                      title="Select this lane in the studio"
                    >
                      <span className="block truncate text-body font-semibold text-ink-1">
                        {TRACK_LABEL[pattern.trackId]}
                      </span>
                      <span className="pd-num block truncate text-ink-3">
                        {hits} hits · {SKINS[pattern.persona].short} ·{' '}
                        {new Date(pattern.lockedAt).toLocaleDateString()}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadKept(pattern)}
                      className="pd-btn pd-btn-secondary shrink-0"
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

        <section aria-label="Engine voices" className="pd-panel p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal size={16} className="shrink-0 text-ink-2" aria-hidden />
            <h2 className="pd-head">Engine voices</h2>
            <span className="pd-hint ml-auto hidden sm:block">Real oscillators, synthesised here</span>
          </div>

          <div className="mt-3 flex flex-col gap-2">
            <article className="rounded-card border border-hairline bg-surface-raised p-3">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="text-body font-semibold text-ink-1">Titan 808</h3>
                <p className="pd-num ml-auto text-ink-3">
                  {Math.round(titanParams.decaySec * 1000)} ms · {fmtHz(titanParams.lowpassHz)} ·
                  Q {titanParams.resonance.toFixed(1)}
                </p>
              </div>
              <p className="pd-body text-ink-2 mt-1">
                Triangle and sine sub, monophonic. The editor shapes decay, cutoff and resonance.
              </p>
              <button
                type="button"
                onClick={() => onSelectTrack('bass808')}
                className="pd-btn pd-btn-secondary mt-2"
              >
                Open 808 editor
              </button>
            </article>

            <article className="rounded-card border border-hairline bg-surface-raised p-3">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="text-body font-semibold text-ink-1">Lead hook</h3>
                <p className="pd-hint ml-auto">Monophonic · three voices</p>
              </div>
              <div
                role="group"
                aria-label="Hook voice"
                className="mt-2 flex h-9 items-stretch gap-0.5 rounded-control border border-hairline bg-surface-well p-0.5"
              >
                {VOICES.map((voice) => {
                  const active = hookVoice === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => onHookVoice(voice.id)}
                      aria-pressed={active}
                      title={voice.detail}
                      className={`min-h-8 min-w-0 flex-1 rounded-tag border-b-2 px-1.5 text-sm font-medium transition-colors ${
                        active
                          ? 'border-accent bg-surface-raised text-ink-1'
                          : 'border-transparent text-ink-2 hover:bg-surface-raised/60 hover:text-ink-1'
                      }`}
                    >
                      {voice.label}
                    </button>
                  );
                })}
              </div>
              <p className="pd-body text-ink-2 mt-1.5">{activeVoice.detail}</p>
            </article>

            <div className="flex min-h-10 flex-col justify-center gap-y-0.5 border-t border-hairline pt-2 sm:flex-row sm:items-baseline sm:gap-x-2">
              <h3 className="shrink-0 text-body font-semibold text-ink-1">Atmos pad</h3>
              <p className="pd-body min-w-0 text-ink-2 sm:ml-auto sm:text-right">
                Detuned saw stack — accent steps open to a four-note chord.
              </p>
            </div>

            <div className="flex min-h-10 flex-col justify-center gap-y-0.5 border-t border-hairline pt-2 sm:flex-row sm:items-baseline sm:gap-x-2">
              <h3 className="shrink-0 text-body font-semibold text-ink-1">Drum stack</h3>
              <p className="pd-body min-w-0 text-ink-2 sm:ml-auto sm:text-right">
                Sine kick with pitch drop, noise clap, filtered hats by velocity band.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
