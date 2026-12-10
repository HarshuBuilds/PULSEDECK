import { Compass, Layers, Music, Sparkles } from 'lucide-react';
import { ENSEMBLE_IDS, GENRE_ENSEMBLES, type EnsembleId, type EnsembleMode } from '../music/genreEnsembles';
import { ACOUSTIC_SPACES, TIME_SIGNATURES, type AcousticSpaceId, type TimeSignature } from '../types/universal';

interface EnsembleBarProps {
  accent: string;
  meter: TimeSignature;
  acoustic: AcousticSpaceId;
  onMeter: (signature: TimeSignature) => void;
  onAcoustic: (space: AcousticSpaceId) => void;
  onEnsemble: (id: EnsembleId, mode: EnsembleMode) => void;
  /** v3.9 — warm the ensemble's soundfonts on hover, before the first click. */
  onPreviewInstruments?: (instrumentIds: string[]) => void;
}

/**
 * v1.5 — orchestration, meter and space in one place. Ensembles are real,
 * playable arrangements; "Add" keeps the current tracks, "Replace" swaps the
 * dynamic arrangement (legacy lanes are muted, never deleted).
 */
export function EnsembleBar({
  accent,
  meter,
  acoustic,
  onMeter,
  onAcoustic,
  onEnsemble,
  onPreviewInstruments,
}: EnsembleBarProps) {
  return (
    <section
      aria-label="Ensembles, meter and acoustic space"
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={13} style={{ color: accent }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">
          Orchestration
        </h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          curated ensembles · meter · space
        </span>

        <div className="ml-auto flex items-center gap-1">
          {TIME_SIGNATURES.map((signature) => (
            <button
              key={signature}
              type="button"
              onClick={() => onMeter(signature)}
              aria-pressed={meter === signature}
              className="rounded border px-1.5 py-0.5 font-mono text-[8px] tabular-nums"
              style={{
                borderColor: meter === signature ? accent : 'rgba(255,255,255,0.1)',
                color: meter === signature ? accent : '#a1a1aa',
              }}
            >
              {signature}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        <Compass size={10} className="text-muted" />
        <span className="mr-1 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">Space</span>
        {Object.values(ACOUSTIC_SPACES).map((space) => (
          <button
            key={space.id}
            type="button"
            onClick={() => onAcoustic(space.id)}
            aria-pressed={acoustic === space.id}
            title={`${space.decaySec.toFixed(2)}s decay · ${Math.round(space.damping * 100)}% damping`}
            className="rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em]"
            style={{
              borderColor: acoustic === space.id ? `${accent}aa` : 'rgba(255,255,255,0.08)',
              color: acoustic === space.id ? accent : '#a1a1aa',
            }}
          >
            {space.name}
          </button>
        ))}
      </div>

      <div className="mt-2 grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
        {ENSEMBLE_IDS.map((id) => {
          const ensemble = GENRE_ENSEMBLES[id];
          return (
            <article
              key={id}
              className="rounded-lg border border-white/[0.07] bg-deck-950/60 p-2"
              onMouseEnter={() =>
                onPreviewInstruments?.(ensemble.tracks.map((track) => track.instrumentId))
              }
            >
              <div className="flex items-start gap-1.5">
                <Layers size={11} style={{ color: accent }} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[10px] font-semibold tracking-wide text-ink">
                    {ensemble.name}
                  </h3>
                  <p className="mt-0.5 line-clamp-2 text-[8px] leading-snug text-muted">
                    {ensemble.tagline}
                  </p>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[7px] uppercase tracking-[0.08em] text-muted">
                <span className="flex items-center gap-0.5">
                  <Music size={7} /> {ensemble.bpm} BPM
                </span>
                <span>{ensemble.timeSignature}</span>
                <span>{ensemble.tracks.length} tracks</span>
              </div>
              <div className="mt-1.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onEnsemble(id, 'add')}
                  className="flex-1 rounded border border-white/15 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/30"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => onEnsemble(id, 'replace')}
                  className="flex-1 rounded border py-1 font-mono text-[7px] uppercase tracking-[0.12em]"
                  style={{ borderColor: `${accent}66`, color: accent }}
                >
                  Replace
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
