import { Fingerprint, Gauge, RotateCcw, Sparkles, WandSparkles } from 'lucide-react';
import {
  describePreferences,
  favoriteInstruments,
  type AdaptivePreferences,
} from '../dna/adaptivePreferences';
import { PERSONA_GUIDANCE, PERSONA_IDS, PERSONA_LABELS, SKINS } from '../dna/sonicDna';
import { STARTER_PRESETS } from '../music/presets';
import { getScale } from '../music/scales';
import type { PersonaId, SonicDNA, SongProject } from '../types/studio';

export interface DnaWorkspaceProps {
  /** Current project, used for the live preference readouts. */
  project: SongProject;
  dna: SonicDNA;
  accent: string;
  dominant: { persona: PersonaId; confidence: number };
  skinPersona: PersonaId;
  previewing: boolean;
  currentPreset: number;
  onPreview: (persona: PersonaId | null) => void;
  onReset: () => void;
  onLoadPreset: (index: number) => void;
  /** v1.6 — concrete learned choices from the instrument vault. */
  preferences?: AdaptivePreferences;
}

const GENRES: { name: string; persona: PersonaId; presetIndex: number; detail: string }[] = [
  {
    name: 'Montagem Phonk',
    persona: 'phonk',
    presetIndex: 0,
    detail: 'Aggressive sub, heavy drive, industrial percussion and orange LEDs.',
  },
  {
    name: 'Hard Trap',
    persona: 'phonk',
    presetIndex: 3,
    detail: 'Sparse violent drums, long 808 slides, dark minimal Redline Carbon.',
  },
  {
    name: 'Lo-Fi Boom-Bap',
    persona: 'lofi',
    presetIndex: 1,
    detail: 'Warm tape saturation, soft percussion, cream Warm Sampler faceplate.',
  },
  {
    name: 'Synthwave',
    persona: 'synthwave',
    presetIndex: 2,
    detail: 'Retro saw leads, wide pads, cyan CRT horizon.',
  },
];

const MACRO_LABEL = { drive: 'Drive', sidechain: 'Pump', swing: 'Swing', filter: 'Cut' } as const;

export function DnaWorkspace({
  project,
  dna,
  accent,
  dominant,
  skinPersona,
  previewing,
  currentPreset,
  onPreview,
  onReset,
  onLoadPreset,
  preferences,
}: DnaWorkspaceProps) {
  const total = PERSONA_IDS.reduce((sum, persona) => sum + (dna.scores[persona] ?? 0), 0);
  const signals = dna.signals;

  // Preferences measured from the project itself — no predictions involved.
  const hitsOn = (trackId: 'drums' | 'bass808' | 'hook' | 'pad') =>
    project.tracks[trackId].filter((event) => event.active);
  const drumHits = hitsOn('drums');
  const bassHits = hitsOn('bass808');
  const hookHits = hitsOn('hook');
  const padHits = hitsOn('pad');
  const uniqueNotes = new Set([...hookHits, ...padHits].map((event) => event.degree ?? 0)).size;
  const wideChords = padHits.filter((event) => event.accent).length;
  const drumIntensity = Math.round((drumHits.length / 16) * 100);
  const percussion = Math.round(
    (drumHits.filter((event) => event.velocity < 0.5).length / 16) * 100,
  );
  const bassIntensity = Math.round((bassHits.length / 16) * 100);
  const energy = Math.min(
    100,
    Math.round(((project.bpm - 60) / 140) * 60 + (drumHits.length / 16) * 40),
  );

  return (
    <div className="space-y-3">
      <section
        aria-label="Sonic DNA"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Fingerprint size={13} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Sonic DNA</h2>
          <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            {SKINS[skinPersona].name} skin · learning locally and reversibly
          </span>
          <button
            type="button"
            onClick={onReset}
            className="ml-auto flex items-center gap-1 rounded border border-white/10 px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted transition-colors hover:text-ink"
            title="Reset the profile to a clean baseline"
          >
            <RotateCcw size={9} />
            Reset profile
          </button>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <p className="font-mono text-[7px] uppercase tracking-[0.16em] text-muted">
              Persona affinity
            </p>
            <div className="mt-1.5 space-y-1.5">
              {PERSONA_IDS.map((persona) => {
                const score = dna.scores[persona] ?? 0;
                const share = total > 0 ? Math.round((score / total) * 100) : 0;
                const isDominant = persona === dominant.persona;
                const isSkin = persona === skinPersona;
                return (
                  <div key={persona}>
                    <div className="flex items-center gap-1.5 font-mono text-[7px] uppercase tracking-[0.1em]">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: SKINS[persona].accent }}
                      />
                      <span className="text-ink">{PERSONA_LABELS[persona]}</span>
                      {isDominant ? (
                        <span style={{ color: accent }}>dominant</span>
                      ) : null}
                      {isSkin ? <span className="text-muted">on screen</span> : null}
                      <span className="ml-auto tabular-nums text-muted">{share}%</span>
                    </div>
                    <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${share}%`,
                          background: SKINS[persona].accent,
                          transition: 'width 400ms ease',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1">
              {PERSONA_IDS.map((persona) => {
                const active = skinPersona === persona;
                return (
                  <button
                    key={persona}
                    type="button"
                    onClick={() => onPreview(active && previewing ? null : persona)}
                    aria-pressed={active && previewing}
                    className="rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em]"
                    style={{
                      borderColor:
                        active && previewing
                          ? `${SKINS[persona].accent}99`
                          : 'rgba(255,255,255,0.1)',
                      color:
                        active && previewing ? SKINS[persona].accent : 'var(--color-muted)',
                    }}
                    title={`Preview the ${SKINS[persona].name} skin`}
                  >
                    {SKINS[persona].name}
                  </button>
                );
              })}
              {previewing ? (
                <button
                  type="button"
                  onClick={() => onPreview(null)}
                  className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-muted"
                >
                  Follow DNA
                </button>
              ) : null}
            </div>
          </div>

          <div>
            <p className="font-mono text-[7px] uppercase tracking-[0.16em] text-muted">
              What the studio has observed
            </p>
            <dl className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-1.5">
              <Signal
                label="BPM gravity"
                value={
                  signals.bpmWeight > 0
                    ? `${Math.round(signals.bpmAverage)} bpm`
                    : 'no evidence yet'
                }
                detail={`${Math.round(signals.bpmWeight)}s listened`}
              />
              <Signal
                label="Favourite range"
                value={`${dna.favoriteBpmRange.min}–${dna.favoriteBpmRange.max}`}
                detail="from kept decks"
              />
              <Signal
                label="Preferred key"
                value={getScale(dna.preferredScale).label}
                detail="last chosen"
              />
              <Signal
                label="Kept motifs"
                value={`${signals.keeps}`}
                detail="explicit 🔥 taps"
              />
              {(['drive', 'sidechain', 'swing', 'filter'] as const).map((macro) => (
                <Signal
                  key={macro}
                  label={MACRO_LABEL[macro]}
                  value={
                    macro === 'filter'
                      ? `${(signals.macroBias.filterHz / 1000).toFixed(2)} kHz`
                      : `${Math.round(signals.macroBias[macro] * 100)}%`
                  }
                  detail="smoothed bias"
                />
              ))}
              <Signal
                label="Pad width"
                value={`${Math.round(signals.macroBias.padWidth * 100)}%`}
                detail="four-note chord share"
              />
            </dl>
            <p className="mt-2 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
              Signals only move while you listen or move a control. Nothing is uploaded, and Reset
              profile erases every observation.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-label="Preferences"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex items-center gap-2">
          <Gauge size={12} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">
            Preferences · measured from this project
          </h2>
          <span className="ml-auto font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
            live · nothing predicted
          </span>
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Signal label="Drum intensity" value={`${drumIntensity}%`} detail={`${drumHits.length} of 16 steps hit`} />
          <Signal label="Percussion density" value={`${percussion}%`} detail="ghost hits under 0.5" />
          <Signal label="Bass intensity" value={`${bassIntensity}%`} detail={`${bassHits.length} of 16 steps`} />
          <Signal label="Distortion" value={`${Math.round(project.drive * 100)}%`} detail="808 waveshaper drive" />
          <Signal label="Swing" value={`${Math.round(project.swing * 100)}%`} detail="16th-note shuffle" />
          <Signal label="Melodic complexity" value={`${uniqueNotes}`} detail="distinct hook + pad degrees" />
          <Signal label="Atmosphere" value={`${wideChords}/${padHits.length}`} detail="wide chords per pad hit" />
          <Signal label="Energy" value={`${energy}`} detail={`${project.bpm} bpm · ${drumHits.length} hits`} />
        </dl>
        <p className="mt-2 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
          Calculated from the current project every time it changes. The learned signals above only
          move while you listen.
        </p>
      </section>

      {preferences ? (
        <section
          aria-label="Learned instrument preferences"
          className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
        >
          <div className="flex items-center gap-2">
            <WandSparkles size={12} style={{ color: accent }} />
            <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">
              Learned choices · instrument vault
            </h2>
            <span className="ml-auto font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              local · transparent
            </span>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div>
              <p className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
                Favourite instruments
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {favoriteInstruments(preferences, 6).length === 0 ? (
                  <span className="font-mono text-[8px] text-muted">
                    Add an instrument from the rack to begin.
                  </span>
                ) : (
                  favoriteInstruments(preferences, 6).map((entry) => (
                    <span
                      key={entry.instrumentId}
                      className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] text-ink"
                    >
                      {entry.instrumentId} ×{entry.score}
                    </span>
                  ))
                )}
              </div>
            </div>
            <div>
              <p className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
                Ensembles and macros
              </p>
              <p className="mt-1 font-mono text-[7px] leading-relaxed text-muted">
                {describePreferences(preferences).join(' ') ||
                  'No choices observed yet — load an ensemble or move a macro.'}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section
        aria-label="Genre profiles"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex items-center gap-2">
          <Sparkles size={12} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">Genre profiles</h2>
          <span className="ml-auto font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
            loads a real deck · never rearranges the studio
          </span>
        </div>

        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {GENRES.map((genre) => {
            const preset = STARTER_PRESETS[genre.presetIndex];
            const active = currentPreset === genre.presetIndex;
            const skin = SKINS[genre.persona];
            return (
              <article
                key={genre.name}
                className="rounded-lg border p-2"
                style={{
                  borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.07)',
                  background: active ? `${skin.accent}0d` : 'rgba(255,255,255,0.015)',
                }}
              >
                <h3 className="truncate text-[10px] font-semibold tracking-[0.1em] text-ink">
                  {genre.name}
                </h3>
                <p className="mt-0.5 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
                  {genre.detail}
                </p>
                <p className="mt-1 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                  {PERSONA_GUIDANCE[genre.persona]}
                </p>
                <button
                  type="button"
                  onClick={() => onLoadPreset(genre.presetIndex)}
                  disabled={!preset}
                  className="mt-1.5 w-full rounded border py-1 font-mono text-[7px] uppercase tracking-[0.1em]"
                  style={{
                    borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.12)',
                    color: active ? skin.accent : 'var(--color-ink)',
                  }}
                >
                  {active ? 'Loaded' : 'Load'}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Signal({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded border border-white/[0.06] bg-white/[0.015] px-1.5 py-1">
      <dt className="font-mono text-[6px] uppercase tracking-[0.1em] text-muted">{label}</dt>
      <dd className="font-mono text-[9px] tabular-nums text-ink">{value}</dd>
      <dd className="font-mono text-[6px] uppercase tracking-[0.08em] text-muted">{detail}</dd>
    </div>
  );
}
