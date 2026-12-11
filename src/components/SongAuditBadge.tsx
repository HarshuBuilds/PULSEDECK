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
 * v3.1 — live song health. Every edit re-measures the open document with the
 * same maths the template audit uses, so a muddy or silent arrangement is
 * visible while composing instead of only in the CLI report.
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
      label: 'notes/bar',
      value: String(audit.notesPerBar),
      ok: audit.notesPerBar > 0,
      hint: `${audit.notes} pitched notes · ${audit.drumHits} drum hits`,
    },
    {
      label: 'melody',
      value: `${Math.round(audit.melodyCoverage * 100)}%`,
      ok: audit.melodyCoverage >= LIVE_AUDIT_GATES.minMelodyCoverage,
      hint: 'Share of bars with a melody-role note',
    },
    {
      label: 'contrast',
      value: audit.energyDelta.toFixed(2),
      ok: audit.energyDelta >= LIVE_AUDIT_GATES.minEnergyDelta,
      hint: 'Highest minus lowest section energy',
    },
    {
      label: 'clash',
      value: audit.clash.toFixed(2),
      ok: audit.clash <= LIVE_AUDIT_GATES.maxClash,
      hint: '6-band spectral masking between channels (lower is cleaner)',
    },
    {
      label: 'range',
      value: audit.outOfRange === 0 ? 'ok' : `${audit.outOfRange} out`,
      ok: audit.outOfRange <= LIVE_AUDIT_GATES.maxOutOfRange,
      hint: 'Notes outside their instrument’s playable range',
    },
    {
      label: 'silent',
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
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Activity size={13} style={{ color: tone }} />
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Song audit</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          {audit.parts} parts · {audit.bars} bars · {audit.seconds}s
        </span>
        {onRepair ? (
          <button
            type="button"
            onClick={onRepair}
            disabled={repairing}
            className="ml-auto flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] disabled:opacity-40"
            style={{ borderColor: `${accent}66`, color: accent }}
          >
            <Wrench size={8} /> {repairing ? 'Repairing…' : 'Fix song'}
          </button>
        ) : null}
        <span
          className={`${onRepair ? '' : 'ml-auto'} rounded-full border px-2 py-0.5 font-mono text-[7px] uppercase tracking-[0.14em]`}
          style={{ borderColor: `${tone}88`, color: tone }}
        >
          {healthy ? 'healthy' : 'needs work'}
        </span>
      </div>

      <dl className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            title={metric.hint}
            className="rounded-md border border-white/[0.06] bg-black/20 px-1.5 py-1"
          >
            <dt className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              {metric.label}
            </dt>
            <dd
              className="font-mono text-[11px] tabular-nums"
              style={{ color: metric.ok ? '#e4e4e7' : 'var(--color-warn)' }}
            >
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>
      {repairs.length > 0 ? (
        <ul aria-label="Last repairs" className="mt-1.5 space-y-0.5">
          {repairs.map((repair) => (
            <li
              key={repair}
              className="font-mono text-[8px] leading-relaxed tracking-[0.03em] text-muted"
            >
              · {repair}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
