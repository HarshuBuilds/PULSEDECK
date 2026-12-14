import { Fingerprint, Gauge, RotateCcw, Sparkles, WandSparkles } from 'lucide-react';
import {
  describePreferences,
  favoriteInstruments,
  type AdaptivePreferences,
} from '../dna/adaptivePreferences';
import { PERSONA_GUIDANCE, PERSONA_IDS, PERSONA_LABELS, SKINS, effectiveSkin, skinVariantsForPersona, type SkinVariantId } from '../dna/sonicDna';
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
  /** v3.14 — pinned finish variant for the on-screen persona (item 10). */
  skinVariant?: SkinVariantId | null;
  onSelectSkinVariant?: (variant: SkinVariantId | null) => void;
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
  skinVariant = null,
  onSelectSkinVariant,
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
    <div className="space-y-4">
      <section
        aria-label="Sonic DNA"
        className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Fingerprint size={15} style={{ color: accent }} />
          <h2 className="text-[14px] font-semibold text-ink">Sonic DNA</h2>
          <span className="font-mono text-[11px] text-muted">
            {SKINS[skinPersona].name} skin · {effectiveSkin(skinPersona, skinVariant).name} finish · learning locally and reversibly
          </span>
          <button
            type="button"
            onClick={onReset}
            className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
            title="Reset the profile to a clean baseline"
          >
            <RotateCcw size={12} />
            Reset profile
          </button>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Persona affinity
            </p>
            <div className="mt-2.5 space-y-2.5">
              {PERSONA_IDS.map((persona) => {
                const score = dna.scores[persona] ?? 0;
                const share = total > 0 ? Math.round((score / total) * 100) : 0;
                const isDominant = persona === dominant.persona;
                const isSkin = persona === skinPersona;
                return (
                  <div key={persona}>
                    <div className="flex items-center gap-2 text-[12px]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: SKINS[persona].accent }}
                      />
                      <span className="font-medium text-ink">{PERSONA_LABELS[persona]}</span>
                      {isDominant ? (
                        <span className="font-mono text-[10px] uppercase" style={{ color: accent }}>
                          dominant
                        </span>
                      ) : null}
                      {isSkin ? (
                        <span className="font-mono text-[10px] text-muted">on screen</span>
                      ) : null}
                      <span className="ml-auto font-mono text-[11px] tabular-nums text-muted">
                        {share}%
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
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

            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {PERSONA_IDS.map((persona) => {
                const active = skinPersona === persona;
                return (
                  <button
                    key={persona}
                    type="button"
                    onClick={() => onPreview(active && previewing ? null : persona)}
                    aria-pressed={active && previewing}
                    className="h-8 rounded-lg border px-2.5 text-[11px] font-medium transition-colors"
                    style={{
                      borderColor:
                        active && previewing
                          ? `${SKINS[persona].accent}99`
                          : 'rgba(255,255,255,0.12)',
                      backgroundColor:
                        active && previewing
                          ? `${SKINS[persona].accent}1a`
                          : 'rgba(255,255,255,0.03)',
                      color:
                        active && previewing ? SKINS[persona].accent : 'var(--color-ink)',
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
                  className="h-8 rounded-lg border border-white/[0.16] bg-white/[0.04] px-2.5 text-[11px] font-medium text-ink/85 transition-colors hover:border-white/30 hover:text-ink"
                >
                  Follow DNA
                </button>
              ) : null}
            </div>

            {onSelectSkinVariant && skinVariantsForPersona(skinPersona).length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  Finish
                </span>
                <button
                  type="button"
                  onClick={() => onSelectSkinVariant(null)}
                  aria-pressed={!skinVariant}
                  className="h-8 rounded-lg border px-2.5 text-[11px] font-medium transition-colors"
                  style={{
                    borderColor: !skinVariant ? `${accent}99` : 'rgba(255,255,255,0.12)',
                    backgroundColor: !skinVariant ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    color: !skinVariant ? accent : 'var(--color-ink)',
                  }}
                >
                  Standard
                </button>
                {skinVariantsForPersona(skinPersona).map((variant) => {
                  const selected = skinVariant === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => onSelectSkinVariant(selected ? null : variant.id)}
                      aria-pressed={selected}
                      title={variant.chassis}
                      className="flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors"
                      style={{
                        borderColor: selected ? `${variant.accent}99` : 'rgba(255,255,255,0.12)',
                        backgroundColor: selected ? `${variant.accent}1a` : 'rgba(255,255,255,0.03)',
                        color: selected ? variant.accent : 'var(--color-ink)',
                      }}
                    >
                      <span
                        aria-hidden
                        className="h-2 w-2 rounded-full"
                        style={{ background: variant.accent }}
                      />
                      {variant.name}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              What the studio has observed
            </p>
            <dl className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Signal
                label="BPM gravity"
                value={
                  signals.bpmWeight > 0
                    ? `${Math.round(signals.bpmAverage)} bpm`
                    : 'no evidence'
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
                detail="explicit keeps"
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
                detail="4-note share"
              />
            </dl>
            <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
              Signals only move while you listen or adjust controls. Nothing is uploaded, and Reset
              profile erases every observation.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-label="Preferences"
        className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Gauge size={15} style={{ color: accent }} />
          <h2 className="text-[14px] font-semibold text-ink">
            Preferences · measured from this project
          </h2>
          <span className="ml-auto font-mono text-[11px] text-muted">
            live · nothing predicted
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Signal label="Drum intensity" value={`${drumIntensity}%`} detail={`${drumHits.length} of 16 steps hit`} />
          <Signal label="Percussion density" value={`${percussion}%`} detail="ghost hits under 0.5" />
          <Signal label="Bass intensity" value={`${bassIntensity}%`} detail={`${bassHits.length} of 16 steps`} />
          <Signal label="Distortion" value={`${Math.round(project.drive * 100)}%`} detail="808 waveshaper drive" />
          <Signal label="Swing" value={`${Math.round(project.swing * 100)}%`} detail="16th-note shuffle" />
          <Signal label="Melodic complexity" value={`${uniqueNotes}`} detail="distinct hook + pad degrees" />
          <Signal label="Atmosphere" value={`${wideChords}/${padHits.length}`} detail="wide chords per pad hit" />
          <Signal label="Energy" value={`${energy}`} detail={`${project.bpm} bpm · ${drumHits.length} hits`} />
        </dl>
        <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
          Calculated directly from the open project on every edit. Learned signals above only move while you listen.
        </p>
      </section>

      {preferences ? (
        <section
          aria-label="Learned instrument preferences"
          className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <WandSparkles size={15} style={{ color: accent }} />
            <h2 className="text-[14px] font-semibold text-ink">
              Learned choices · instrument vault
            </h2>
            <span className="ml-auto font-mono text-[11px] text-muted">
              local · transparent
            </span>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                Favourite instruments
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {favoriteInstruments(preferences, 6).length === 0 ? (
                  <span className="text-[12px] text-muted">
                    Add an instrument from the rack to begin.
                  </span>
                ) : (
                  favoriteInstruments(preferences, 6).map((entry) => (
                    <span
                      key={entry.instrumentId}
                      className="rounded-md border border-white/[0.12] bg-deck-950/60 px-2.5 py-1 font-mono text-[11px] text-ink"
                    >
                      {entry.instrumentId} ×{entry.score}
                    </span>
                  ))
                )}
              </div>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                Ensembles and macros
              </p>
              <p className="mt-2 text-[12px] leading-relaxed text-muted">
                {describePreferences(preferences).join(' ') ||
                  'No choices observed yet — load an ensemble or move a macro.'}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section
        aria-label="Genre profiles"
        className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Sparkles size={15} style={{ color: accent }} />
          <h2 className="text-[14px] font-semibold text-ink">Genre profiles</h2>
          <span className="ml-auto font-mono text-[11px] text-muted">
            loads a real deck · never rearranges the studio
          </span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {GENRES.map((genre) => {
            const preset = STARTER_PRESETS[genre.presetIndex];
            const active = currentPreset === genre.presetIndex;
            const skin = SKINS[genre.persona];
            return (
              <article
                key={genre.name}
                className="flex flex-col rounded-xl border p-3.5"
                style={{
                  borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.08)',
                  background: active ? `${skin.accent}12` : 'rgba(255,255,255,0.02)',
                }}
              >
                <h3 className="truncate text-[13px] font-semibold text-ink">{genre.name}</h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{genre.detail}</p>
                <p className="mt-1.5 font-mono text-[10px] text-muted/85">
                  {PERSONA_GUIDANCE[genre.persona]}
                </p>
                <button
                  type="button"
                  onClick={() => onLoadPreset(genre.presetIndex)}
                  disabled={!preset}
                  className="mt-auto pt-3"
                >
                  <span
                    className="flex h-8 w-full items-center justify-center rounded-lg border text-[12px] font-semibold transition-colors"
                    style={{
                      borderColor: active ? `${skin.accent}88` : 'rgba(255,255,255,0.14)',
                      backgroundColor: active ? `${skin.accent}1a` : 'rgba(255,255,255,0.03)',
                      color: active ? skin.accent : 'var(--color-ink)',
                    }}
                  >
                    {active ? 'Loaded' : 'Load'}
                  </span>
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
    <div className="rounded-lg border border-white/[0.07] bg-deck-950/60 px-3 py-2">
      <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-ink">{value}</dd>
      <dd className="mt-0.5 text-[10px] text-muted">{detail}</dd>
    </div>
  );
}
