import { useState } from 'react';
import { Fingerprint, Gauge, RotateCcw, Sparkles, WandSparkles } from 'lucide-react';
import {
  describePreferences,
  favoriteInstruments,
  type AdaptivePreferences,
} from '../dna/adaptivePreferences';
import {
  PERSONA_IDS,
  PERSONA_LABELS,
  SKINS,
  effectiveSkin,
  skinVariantsForPersona,
  type SkinVariantId,
} from '../dna/sonicDna';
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

const GENRES: { name: string; persona: PersonaId; presetIndex: number }[] = [
  { name: 'Montagem Phonk', persona: 'phonk', presetIndex: 0 },
  { name: 'Hard Trap', persona: 'phonk', presetIndex: 3 },
  { name: 'Lo-Fi Boom-Bap', persona: 'lofi', presetIndex: 1 },
  { name: 'Synthwave', persona: 'synthwave', presetIndex: 2 },
];

export function DnaWorkspace({
  project,
  dna,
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
  const [confirmingReset, setConfirmingReset] = useState(false);
  const total = PERSONA_IDS.reduce((sum, persona) => sum + (dna.scores[persona] ?? 0), 0);
  const signals = dna.signals;
  const skinName = SKINS[skinPersona].name;
  const finishName = effectiveSkin(skinPersona, skinVariant).name;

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

  const heard = [
    {
      label: 'Tempo you settle on',
      value: signals.bpmWeight > 0 ? `${Math.round(signals.bpmAverage)} bpm` : '—',
      sentence:
        signals.bpmWeight > 0
          ? `Averaged over ${Math.round(signals.bpmWeight)} s of playback, weighted by how long you stayed with each tempo.`
          : 'No evidence yet — it needs about three more listens before the number would mean anything.',
    },
    {
      label: 'Comfortable range',
      value: `${dna.favoriteBpmRange.min}–${dna.favoriteBpmRange.max} bpm`,
      sentence:
        signals.keeps > 0
          ? 'Taken from the decks you kept, so it is your own choice rather than a guess.'
          : 'Nothing kept yet — keep a deck you like and this range starts to narrow.',
    },
    {
      label: 'Motifs kept',
      value: `${signals.keeps}`,
      sentence:
        signals.keeps > 0
          ? 'Each Keep tap is an explicit choice, so this is the strongest evidence on the page.'
          : 'No keeps yet — tap Keep on a motif you want the studio to remember.',
    },
  ];

  const measured = [
    { label: 'Drum intensity', value: `${drumIntensity}%`, detail: `${drumHits.length} of 16 steps hit`, key: true },
    { label: 'Percussion', value: `${percussion}%`, detail: 'quiet hits under half velocity', key: false },
    { label: 'Bass intensity', value: `${bassIntensity}%`, detail: `${bassHits.length} of 16 steps`, key: false },
    { label: 'Distortion', value: `${Math.round(project.drive * 100)}%`, detail: '808 distortion amount', key: false },
    { label: 'Swing', value: `${Math.round(project.swing * 100)}%`, detail: '16th-note swing', key: false },
    { label: 'Melodic complexity', value: `${uniqueNotes}`, detail: 'different notes in hook and pad', key: false },
    { label: 'Atmosphere', value: `${wideChords}/${padHits.length}`, detail: 'wide chords per pad hit', key: false },
    { label: 'Energy', value: `${energy}`, detail: `${project.bpm} bpm · ${drumHits.length} hits`, key: true },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <section aria-label="Sonic DNA" className="deck-skin pd-panel min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <Fingerprint size={15} className="text-accent-soft" aria-hidden />
          <h2 className="pd-label">Sonic DNA</h2>
          {confirmingReset ? (
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <span className="pd-hint text-ink-1">Erase every observation?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmingReset(false);
                  onReset();
                }}
                className="pd-btn pd-btn-secondary h-8"
              >
                Erase profile
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="pd-btn pd-btn-ghost h-8"
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              className="pd-btn pd-btn-ghost ml-auto"
              title="Reset the profile to a clean baseline"
            >
              <RotateCcw size={12} aria-hidden />
              Reset profile
            </button>
          )}
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="min-w-0">
            <p className="pd-display">{PERSONA_LABELS[dominant.persona]}</p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="pd-num-lg">{dominant.confidence}%</span>
              <span className="text-body text-ink-2">of your profile points here</span>
            </p>
            <p className="pd-body mt-2 max-w-prose text-ink-2">
              Out of everything the studio has heard so far, this is the character it would open
              first. The share is how much of your listening it accounts for, not a prediction of
              what you should make next.
            </p>
            <p className="pd-body mt-2 max-w-prose text-ink-2">
              {finishName === skinName
                ? `${skinName} is on screen.`
                : `${skinName} is on screen, with the ${finishName} finish.`}{' '}
              Learning happens on this device only, and Reset profile erases every observation.
            </p>
          </div>

          <div className="min-w-0">
            <ul className="divide-y divide-hairline">
              {PERSONA_IDS.map((persona) => {
                const score = dna.scores[persona] ?? 0;
                const share = total > 0 ? Math.round((score / total) * 100) : 0;
                const isDominant = persona === dominant.persona;
                return (
                  <li key={persona} className="flex h-8 items-center gap-2.5">
                    <span
                      aria-hidden
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: SKINS[persona].accent }}
                    />
                    <span
                      className={`min-w-0 truncate text-body ${
                        isDominant ? 'font-semibold text-ink-1' : 'text-ink-2'
                      }`}
                    >
                      {PERSONA_LABELS[persona]}
                    </span>
                    {isDominant ? (
                      <span className="shrink-0 text-sm text-accent-soft">most like you</span>
                    ) : null}
                    <span className="ml-auto h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-surface-raised sm:w-24">
                      <span
                        className="block h-full rounded-full transition-[width] duration-state ease-settle"
                        style={{ width: `${share}%`, background: SKINS[persona].accent }}
                      />
                    </span>
                    <span className="pd-num w-9 shrink-0 text-right">{share}%</span>
                  </li>
                );
              })}
            </ul>
            <p className="pd-body mt-2 text-ink-2">
              Keeping a deck, or nudging a control towards it, raises that row; listening elsewhere
              lowers it.
            </p>

            <div className="mt-4">
              <p className="text-sm text-ink-3">Preview a skin</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {PERSONA_IDS.map((persona) => {
                  const active = skinPersona === persona;
                  return (
                    <PickerChip
                      key={persona}
                      pressed={active && previewing}
                      current={active}
                      onClick={() => onPreview(active && previewing ? null : persona)}
                      title={
                        active
                          ? `${SKINS[persona].name} is on screen · preview`
                          : `Preview the ${SKINS[persona].name} skin`
                      }
                      dot={SKINS[persona].accent}
                    >
                      {SKINS[persona].name}
                    </PickerChip>
                  );
                })}
                {previewing ? (
                  <button type="button" onClick={() => onPreview(null)} className="pd-btn pd-btn-ghost">
                    Follow DNA
                  </button>
                ) : null}
              </div>
            </div>

            {onSelectSkinVariant && skinVariantsForPersona(skinPersona).length > 0 ? (
              <div className="mt-3">
                <p className="text-sm text-ink-3">Finish</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <PickerChip pressed={!skinVariant} onClick={() => onSelectSkinVariant(null)}>
                    Standard
                  </PickerChip>
                  {skinVariantsForPersona(skinPersona).map((variant) => {
                    const selected = skinVariant === variant.id;
                    return (
                      <PickerChip
                        key={variant.id}
                        pressed={selected}
                        onClick={() => onSelectSkinVariant(selected ? null : variant.id)}
                        title={variant.chassis}
                        dot={variant.accent}
                      >
                        {variant.name}
                      </PickerChip>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section aria-label="What the studio heard" className="deck-skin pd-panel min-w-0 p-4">
        <h2 className="pd-head">What the studio heard</h2>
        <p className="pd-body mt-1 text-ink-2">
          These move only while you listen or adjust a control; nothing leaves this device.
        </p>
        <ul className="mt-2 divide-y divide-hairline">
          {heard.map((row) => (
            <li key={row.label} className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,15rem)_auto]">
              <span className="text-body text-ink-1">{row.label}</span>
              <span className="pd-num-lg sm:justify-self-start">{row.value}</span>
              <span className="text-body leading-relaxed text-ink-2 sm:col-span-2">{row.sentence}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Preferences" className="deck-skin pd-panel min-w-0 p-4">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <Gauge size={15} className="text-accent-soft" aria-hidden />
          <h2 className="pd-head">What it measured in this project</h2>
          <span className="pd-hint ml-auto">Recalculated on every edit — nothing predicted.</span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {measured.map((entry) => (
            <div
              key={entry.label}
              className="min-w-0 rounded-card border border-hairline bg-surface-raised px-3 py-2"
            >
              <dt className={`text-body ${entry.key ? 'font-semibold text-ink-1' : 'text-ink-2'}`}>
                {entry.label}
              </dt>
              <dd className={`mt-0.5 ${entry.key ? 'pd-num-lg' : 'pd-num'}`}>{entry.value}</dd>
              <dd className="mt-0.5 text-body text-ink-2">{entry.detail}</dd>
            </div>
          ))}
        </dl>
        <p className="pd-body mt-2 text-ink-2">
          The eight numbers come straight from the open project; the two larger ones are the
          signature of how it plays.
        </p>
      </section>

      {preferences ? (
        <section
          aria-label="Learned instrument preferences"
          className="deck-skin pd-panel min-w-0 p-4"
        >
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <WandSparkles size={15} className="text-accent-soft" aria-hidden />
            <h2 className="pd-head">Learned choices</h2>
            <span className="pd-hint ml-auto">From the instrument vault, kept locally.</span>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <h3 className="text-body font-semibold text-ink-1">Favourite instruments</h3>
              {favoriteInstruments(preferences, 6).length === 0 ? (
                <p className="mt-1.5 text-body leading-relaxed text-ink-2">
                  Nothing here yet — add an instrument from the rack and the first choice appears.
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {favoriteInstruments(preferences, 6).map((entry) => (
                    <li key={entry.instrumentId} className="flex items-baseline gap-2 text-body">
                      <span className="min-w-0 truncate text-ink-1">{entry.instrumentId}</span>
                      <span className="pd-num">×{entry.score}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-body font-semibold text-ink-1">Ensembles and macros</h3>
              <p className="mt-1.5 text-body leading-relaxed text-ink-2">
                {describePreferences(preferences).join(' ') ||
                  'No ensemble or macro choices observed yet — load an ensemble or move a macro and they appear here.'}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section aria-label="Genre profiles" className="deck-skin pd-panel min-w-0 p-4">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <Sparkles size={15} className="text-accent-soft" aria-hidden />
          <h2 className="pd-head">Genre profiles</h2>
          <span className="pd-hint ml-auto">Loads a real deck; it never rearranges the studio.</span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {GENRES.map((genre) => {
            const preset = STARTER_PRESETS[genre.presetIndex];
            const active = currentPreset === genre.presetIndex;
            return (
              <article
                key={genre.name}
                className={`flex flex-col rounded-card border bg-surface-raised p-3 ${
                  active ? 'border-accent' : 'border-hairline'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: SKINS[genre.persona].accent }}
                  />
                  <h3 className="pd-head">{genre.name}</h3>
                </div>
                <p className="pd-num-lg mt-1">
                  {preset ? `${preset.project.bpm} bpm · ${getScale(preset.project.scale).label}` : 'Not bundled'}
                </p>
                <button
                  type="button"
                  onClick={() => onLoadPreset(genre.presetIndex)}
                  disabled={!preset}
                  className={`pd-btn pd-btn-secondary mt-3 w-full ${active ? 'border-accent text-accent-soft' : ''}`}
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

/** The one picker control in this workspace: 32px, selected is accent-as-location. */
function PickerChip({
  pressed,
  current = false,
  onClick,
  title,
  dot,
  children,
}: {
  pressed: boolean;
  /** The value on screen right now, so "following DNA" still names its skin. */
  current?: boolean;
  onClick: () => void;
  title?: string;
  dot?: string;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      aria-current={current ? 'true' : undefined}
      title={title}
      className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-control border px-2.5 text-sm font-medium transition-colors ${
        pressed
          ? 'border-accent bg-surface-raised text-accent-soft'
          : current
            ? 'border-hairline bg-surface-raised text-ink-1'
            : 'border-hairline bg-surface-raised/40 text-ink-2 hover:border-deck-600 hover:text-ink-1'
      }`}
    >
      {current && !pressed ? (
        <span aria-hidden className="pd-lamp pd-lamp-live" />
      ) : dot ? (
        <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />
      ) : null}
      {children}
    </button>
  );
}
