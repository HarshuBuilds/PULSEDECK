import { Sparkles } from 'lucide-react';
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
    <section aria-label="Ensembles, meter and acoustic space" className="pd-panel p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="pd-head flex items-center gap-2">
          <Sparkles size={16} className="text-ink-3" aria-hidden />
          Orchestration
        </h2>
        <p className="pd-body text-ink-2">Start from a curated ensemble, then set the meter and the room.</p>

        <div className="flex items-center gap-2 sm:ml-auto">
          <span className="pd-hint text-ink-3">Meter</span>
          <div
            role="group"
            aria-label="Time signature"
            className="flex h-8 items-center divide-x divide-hairline overflow-hidden rounded-control border border-hairline"
          >
            {TIME_SIGNATURES.map((signature) => {
              const active = meter === signature;
              return (
                <button
                  key={signature}
                  type="button"
                  onClick={() => onMeter(signature)}
                  aria-pressed={active}
                  className={`h-full px-3 pd-num transition-colors ${
                    active
                      ? 'bg-surface-raised text-ink-1'
                      : 'text-ink-2 hover:bg-surface-raised/60 hover:text-ink-1'
                  }`}
                >
                  {signature}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="pd-hint text-ink-3">Room</span>
        <div
          role="group"
          aria-label="Acoustic space"
          className="deck-scroll flex h-8 max-w-full items-center overflow-x-auto rounded-control border border-hairline"
        >
          {Object.values(ACOUSTIC_SPACES).map((space) => {
            const active = acoustic === space.id;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => onAcoustic(space.id)}
                aria-pressed={active}
                title={`${space.decaySec.toFixed(2)} s decay · ${Math.round(space.damping * 100)}% damping`}
                className={`relative h-full shrink-0 px-3 text-body transition-colors ${
                  active
                    ? 'bg-surface-raised text-ink-1'
                    : 'text-ink-2 hover:bg-surface-raised/60 hover:text-ink-1'
                }`}
              >
                {space.name}
                {active ? (
                  <span
                    aria-hidden
                    className="absolute inset-x-2 bottom-0 h-0.5 rounded-full"
                    style={{ background: accent }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="deck-scroll mt-4 grid max-h-80 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
        {ENSEMBLE_IDS.map((id) => {
          const ensemble = GENRE_ENSEMBLES[id];
          return (
            <article
              key={id}
              className="flex flex-col rounded-card border border-hairline bg-surface-raised/40 p-3 transition-colors hover:border-ink-3/40"
              onMouseEnter={() =>
                onPreviewInstruments?.(ensemble.tracks.map((track) => track.instrumentId))
              }
              onFocus={() =>
                onPreviewInstruments?.(ensemble.tracks.map((track) => track.instrumentId))
              }
            >
              <h3 className="truncate pd-head text-[15px]">{ensemble.name}</h3>
              <p className="mt-0.5 line-clamp-2 text-body text-ink-2">{ensemble.tagline}</p>
              <p className="mt-1 pd-num text-ink-2">
                {ensemble.bpm} BPM · {ensemble.timeSignature} · {ensemble.tracks.length} tracks
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onEnsemble(id, 'add')}
                  className="pd-btn pd-btn-secondary h-8 flex-1"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => onEnsemble(id, 'replace')}
                  title="Replace the dynamic arrangement; the four core lanes are muted, never deleted."
                  className="pd-btn pd-btn-ghost h-8 flex-1 text-danger hover:bg-danger/10 hover:text-danger"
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
