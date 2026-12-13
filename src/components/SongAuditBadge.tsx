import { useMemo } from 'react';
import { Activity, Wrench } from 'lucide-react';
import { LIVE_AUDIT_GATES, analyzeProject } from '../music/analysis/analyze';
import type { UniversalProject } from '../types/universal';

interface SongAuditBadgeProps {
  /** The canonical schema-2 document the studio is holding. */
  project: UniversalProject;
  accent: string;
  /** v3.10 — run the same bounded repair an agent can. */
  onRepair?: () => void;
  repairing?: boolean;
  repairs?: string[];
}

interface Metric {
  label: string;
  value: string;
  ok: boolean;
  hint: string;
}

/**
 * v3.1 — live song health.
 */
export function SongAuditBadge({
  project,
  accent,
  onRepair,
  repairing = false,
  repairs = [],
}: SongAuditBadgeProps) {
  const audit = useMemo(() => analyzeProject(project), [project]);

  const metrics: Metric[] = [
    {
      label: 'Notes / bar',
      value: String(audit.notesPerBar),
      ok: audit.notesPerBar > 0,
      hint: `${audit.notes} pitched notes · ${audit.drumHits} drum hits`,
    },
    {
      label: 'Melody',
      value: `${Math.round(audit.melodyCoverage * 100)}%`,
      ok: audit.melodyCoverage >= LIVE_AUDIT_GATES.minMelodyCoverage,
      hint: 'Share of bars with a melody-role note',
    },
    {
      label: 'Contrast',
      value: audit.energyDelta.toFixed(2),
      ok: audit.energyDelta >= LIVE_AUDIT_GATES.minEnergyDelta,
      hint: 'Highest minus lowest section energy',
    },
    {
      label: 'Clash',
      value: audit.clash.toFixed(2),
      ok: audit.clash <= LIVE_AUDIT_GATES.maxClash,
      hint: '6-band spectral masking between channels (lower is cleaner)',
    },
    {
      label: 'Range',
      value: audit.outOfRange === 0 ? 'OK' : `${audit.outOfRange} out`,
      ok: audit.outOfRange <= LIVE_AUDIT_GATES.maxOutOfRange,
      hint: 'Notes outside their instrument’s playable range',
    },
    {
      label: 'Silent bars',
      value: String(audit.silentBars),
      ok: audit.silentBars <= LIVE_AUDIT_GATES.maxSilentBars,
      hint: 'Bars after the intro with no notes at all',
    },
  ];

  const healthy = metrics.every((metric) => metric.ok);
  const tone = healthy ? accent : 'var(--color-warn)';

  return (
    <section
      aria-label="Song audit"
      className="deck-skin deck-panel min-w-0 max-w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Activity size={14} style={{ color: tone }} />
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">Song audit</h2>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {audit.parts} parts · {audit.bars} bars · {audit.seconds}s
        </span>
        {onRepair ? (
          <button
            type="button"
            onClick={onRepair}
            disabled={repairing}
            className="ml-auto flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-40"
            style={{ borderColor: `${accent}66`, background: `${accent}14`, color: accent }}
          >
            <Wrench size={11} /> {repairing ? 'Repairing…' : 'Fix song'}
          </button>
        ) : null}
        <span
          className={`${onRepair ? '' : 'ml-auto'} text-[11px] font-semibold`}
          style={{ color: tone }}
        >
          {healthy ? 'Healthy' : 'Needs work'}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            title={metric.hint}
            className="min-w-0 rounded-xl border border-white/[0.07] bg-deck-950/65 px-2.5 py-2"
          >
            <dt className="truncate text-[11px] text-muted">{metric.label}</dt>
            <dd
              className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums"
              style={{ color: metric.ok ? 'var(--color-ink)' : 'var(--color-warn)' }}
            >
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>
      {repairs.length > 0 ? (
        <ul aria-label="Last repairs" className="mt-2.5 space-y-1">
          {repairs.map((repair) => (
            <li key={repair} className="text-[11px] leading-relaxed text-muted">
              · {repair}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
