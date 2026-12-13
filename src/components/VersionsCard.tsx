import { useState } from 'react';
import { History, RotateCcw, Save, Trash2 } from 'lucide-react';
import { formatWhen } from '../state/projectLibrary';
import type { SongVersion } from '../state/versions';

export interface VersionsCardProps {
  accent: string;
  versions: SongVersion[];
  currentTitle: string;
  onSaveVersion: (name: string) => void;
  onRestoreVersion: (id: string) => void;
  onDeleteVersion: (id: string) => void;
}

/**
 * v3.10 — named snapshots of the open song, kept in this browser. A snapshot is
 * a full schema-2 document, so restoring it brings back tracks, notes, mix and
 * arrangement together.
 */
export function VersionsCard({
  accent,
  versions,
  currentTitle,
  onSaveVersion,
  onRestoreVersion,
  onDeleteVersion,
}: VersionsCardProps) {
  const [name, setName] = useState('');

  return (
    <section
      aria-label="Song versions"
      className="deck-skin deck-panel rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <History size={15} style={{ color: accent }} />
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">Versions</h2>
        <span className="font-mono text-[11px] text-muted">
          {versions.length} saved · this browser
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={`${currentTitle} mix 2`}
          aria-label="Version name"
          className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-deck-950 px-3 text-[13px] text-ink outline-none placeholder:text-muted/65 focus:border-white/30"
        />
        <button
          type="button"
          onClick={() => {
            onSaveVersion(name.trim() || `${currentTitle} snapshot`);
            setName('');
          }}
          className="flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-[12px] font-semibold transition-colors hover:opacity-90"
          style={{
            borderColor: `${accent}88`,
            backgroundColor: `${accent}1a`,
            color: accent,
          }}
        >
          <Save size={13} /> Save version
        </button>
      </div>

      {versions.length === 0 ? (
        <p className="mt-2.5 text-[12px] leading-relaxed text-muted">
          No versions yet. Save one before a big change so you can return to it anytime.
        </p>
      ) : (
        <ul aria-label="Saved versions" className="mt-3 space-y-1.5">
          {versions.map((version) => (
            <li
              key={version.id}
              className="flex flex-wrap items-center gap-2.5 rounded-lg border border-white/[0.08] bg-deck-950/65 px-3 py-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold text-ink">
                  {version.name}
                </span>
                <span className="block font-mono text-[10px] text-muted">
                  {version.bpm} bpm · {version.bars} bars · {formatWhen(version.savedAt)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onRestoreVersion(version.id)}
                className="flex h-7 items-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07]"
              >
                <RotateCcw size={11} /> Restore
              </button>
              <button
                type="button"
                onClick={() => onDeleteVersion(version.id)}
                aria-label={`Delete version ${version.name}`}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.12] text-muted transition-colors hover:border-red-400/40 hover:text-red-300"
              >
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
