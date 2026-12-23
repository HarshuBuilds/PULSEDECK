import { useMemo, useState } from 'react';
import { Wrench } from 'lucide-react';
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

type Severity = 'live' | 'warn' | 'danger';

interface Metric {
  label: string;
  value: string;
  severity: Severity;
  hint: string;
}

const SEVERITY_RANK: Record<Severity, number> = { danger: 0, warn: 1, live: 2 };
const LAMP: Record<Severity, string> = {
  live: 'pd-lamp-live',
  warn: 'pd-lamp-warn',
  danger: 'pd-lamp-danger',
};
const VALUE_TONE: Record<Severity, string> = {
  live: 'text-ink-1',
  warn: 'text-warn',
  danger: 'text-danger',
};

/**
 * v3.1 — live song health.
 *
 * Rows, not boxes: a severity lamp says whether a measurement is broken, weak
 * or fine, and each row's note is read on hover or on keyboard focus.
 */
export function SongAuditBadge({
  project,
  onRepair,
  repairing = false,
  repairs = [],
}: SongAuditBadgeProps) {
  const audit = useMemo(() => analyzeProject(project), [project]);
  const [active, setActive] = useState<string | null>(null);

  const metrics: Metric[] = [
    {
      label: 'Notes per bar',
      value: String(audit.notesPerBar),
      severity: audit.notesPerBar > 0 ? 'live' : 'danger',
      hint: audit.notesPerBar > 0
        ? `${audit.notes} pitched notes and ${audit.drumHits} drum hits across the song.`
        : 'The song has no notes at all — add a lane before exporting.',
    },
    {
      label: 'Melody',
      value: `${Math.round(audit.melodyCoverage * 100)}%`,
      severity:
        audit.melodyCoverage >= LIVE_AUDIT_GATES.minMelodyCoverage ? 'live' : 'warn',
      hint: `Share of bars with a melody-role note. The gate is ${Math.round(
        LIVE_AUDIT_GATES.minMelodyCoverage * 100,
      )}%.`,
    },
    {
      label: 'Contrast',
      value: audit.energyDelta.toFixed(2),
      severity: audit.energyDelta >= LIVE_AUDIT_GATES.minEnergyDelta ? 'live' : 'warn',
      hint: `Highest minus lowest section energy. The gate is ${LIVE_AUDIT_GATES.minEnergyDelta}.`,
    },
    {
      label: 'Clash',
      value: audit.clash.toFixed(2),
      severity: audit.clash <= LIVE_AUDIT_GATES.maxClash ? 'live' : 'warn',
      hint: `6-band spectral masking between channels, lower is cleaner. The gate is ${LIVE_AUDIT_GATES.maxClash}.`,
    },
    {
      label: 'Range',
      value: audit.outOfRange === 0 ? 'OK' : `${audit.outOfRange} out`,
      severity: audit.outOfRange <= LIVE_AUDIT_GATES.maxOutOfRange ? 'live' : 'danger',
      hint: 'Notes outside their instrument’s playable range — broken notes drop out of the mix.',
    },
    {
      label: 'Silent bars',
      value: String(audit.silentBars),
      severity: audit.silentBars <= LIVE_AUDIT_GATES.maxSilentBars ? 'live' : 'danger',
      hint: 'Bars after the intro with no notes at all — the song drops out where it should play.',
    },
  ];

  const ordered = [...metrics].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  const broken = metrics.some((metric) => metric.severity === 'danger');
  const weak = metrics.some((metric) => metric.severity === 'warn');
  const statusLamp = broken ? 'pd-lamp-danger' : weak ? 'pd-lamp-warn' : 'pd-lamp-live';
  const statusWord = broken ? 'Broken' : weak ? 'Needs work' : 'Healthy';
  const statusTone = broken ? 'text-danger' : weak ? 'text-warn' : 'text-live';
  const activeMetric = ordered.find((metric) => metric.label === active) ?? null;

  return (
    <section
      aria-label="Song audit"
      className="deck-skin pd-panel min-w-0 max-w-full overflow-hidden p-lg"
    >
      <div className="flex flex-wrap items-center gap-sm">
        <h2 className="pd-head">Song audit</h2>
        <span className="pd-num">
          {audit.parts} parts · {audit.bars} bars · {audit.seconds}s
        </span>
        <span className="ml-auto flex items-center gap-xs">
          <span className={`pd-lamp ${statusLamp}`} aria-hidden />
          <span className={`text-body font-semibold ${statusTone}`}>{statusWord}</span>
        </span>
        {onRepair ? (
          <button
            type="button"
            onClick={onRepair}
            disabled={repairing}
            className="pd-btn pd-btn-primary"
          >
            <Wrench size={14} />
            {repairing ? 'Repairing…' : 'Fix song'}
          </button>
        ) : null}
      </div>

      <ul className="mt-md grid grid-cols-1 gap-x-lg sm:grid-cols-2">
        {ordered.map((metric) => (
          <li
            key={metric.label}
            tabIndex={0}
            title={metric.hint}
            onMouseEnter={() => setActive(metric.label)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(metric.label)}
            onBlur={() => setActive(null)}
            className="flex items-center gap-sm border-b border-hairline py-xs last:border-b-0 focus-visible:rounded-control focus-visible:bg-surface-raised"
          >
            <span className={`pd-lamp ${LAMP[metric.severity]}`} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm text-ink-2">{metric.label}</span>
            <span className={`pd-num-lg ${VALUE_TONE[metric.severity]}`}>{metric.value}</span>
          </li>
        ))}
      </ul>

      <p className="mt-sm min-w-0 text-sm leading-snug text-ink-3">
        {activeMetric
          ? activeMetric.hint
          : `Gates: melody ${Math.round(LIVE_AUDIT_GATES.minMelodyCoverage * 100)}% of bars · contrast ${LIVE_AUDIT_GATES.minEnergyDelta} · clash ${LIVE_AUDIT_GATES.maxClash}.`}
      </p>

      {repairs.length > 0 ? (
        <ul aria-label="Last repairs" className="mt-sm space-y-2xs border-t border-hairline pt-sm">
          {repairs.map((repair) => (
            <li key={repair} className="text-sm leading-snug text-ink-2">
              {repair}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
