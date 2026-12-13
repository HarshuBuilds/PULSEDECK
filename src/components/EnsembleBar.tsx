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
      className="deck-skin deck-panel rounded-2xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <Sparkles size={14} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">Orchestration</h2>
        <span className="text-[11px] text-muted">Curated ensembles · meter · acoustic space</span>

        <div className="ml-auto flex items-center gap-1 rounded-xl border border-white/10 bg-deck-950/70 p-1">
          {TIME_SIGNATURES.map((signature) => {
            const active = meter === signature;
            return (
              <button
                key={signature}
                type="button"
                onClick={() => onMeter(signature)}
                aria-pressed={active}
                className="rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors"
                style={{
                  background: active ? `${accent}22` : 'transparent',
                  color: active ? accent : 'var(--color-muted)',
                }}
              >
                {signature}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 flex items-center gap-1.5 text-[11px] font-medium text-muted">
          <Compass size={12} />
          Space
        </span>
        {Object.values(ACOUSTIC_SPACES).map((space) => {
          const active = acoustic === space.id;
          return (
            <button
              key={space.id}
              type="button"
              onClick={() => onAcoustic(space.id)}
              aria-pressed={active}
              title={`${space.decaySec.toFixed(2)}s decay · ${Math.round(space.damping * 100)}% damping`}
              className="rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors"
              style={{
                borderColor: active ? `${accent}88` : 'rgba(255,255,255,0.1)',
                background: active ? `${accent}1a` : 'rgba(255,255,255,0.02)',
                color: active ? '#ffffff' : 'var(--color-muted)',
              }}
            >
              {space.name}
            </button>
          );
        })}
      </div>

      <div className="deck-scroll mt-3 grid max-h-72 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
        {ENSEMBLE_IDS.map((id) => {
          const ensemble = GENRE_ENSEMBLES[id];
          return (
            <article
              key={id}
              className="flex flex-col rounded-xl border border-white/[0.08] bg-deck-950/65 p-3 transition-colors hover:border-white/16"
              onMouseEnter={() =>
                onPreviewInstruments?.(ensemble.tracks.map((track) => track.instrumentId))
              }
            >
              <div className="flex items-start gap-2">
                <Layers size={14} style={{ color: accent }} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[13px] font-semibold text-ink">{ensemble.name}</h3>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted">
                    {ensemble.tagline}
                  </p>
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-muted">
                <span className="flex items-center gap-1">
                  <Music size={11} /> {ensemble.bpm} BPM
                </span>
                <span>·</span>
                <span>{ensemble.timeSignature}</span>
                <span>·</span>
                <span>{ensemble.tracks.length} tracks</span>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onEnsemble(id, 'add')}
                  className="h-8 flex-1 rounded-lg border border-white/15 bg-white/[0.03] text-[12px] font-medium text-ink transition-colors hover:border-white/30 hover:bg-white/[0.07]"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => onEnsemble(id, 'replace')}
                  className="h-8 flex-1 rounded-lg border text-[12px] font-semibold transition-colors"
                  style={{
                    borderColor: `${accent}66`,
                    background: `${accent}14`,
                    color: accent,
                  }}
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
