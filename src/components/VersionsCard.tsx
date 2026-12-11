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
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <History size={13} style={{ color: accent }} />
        <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink">Versions</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.1em] text-muted">
          {versions.length} saved · this browser
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={`${currentTitle} mix 2`}
          aria-label="Version name"
          className="min-w-0 flex-1 rounded border border-white/10 bg-black/30 px-2 py-1.5 font-mono text-[10px] text-ink outline-none placeholder:text-zinc-600 focus:border-white/25"
        />
        <button
          type="button"
          onClick={() => {
            onSaveVersion(name.trim() || `${currentTitle} snapshot`);
            setName('');
          }}
          className="flex items-center gap-1.5 rounded border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em]"
          style={{ borderColor: `${accent}66`, color: accent }}
        >
          <Save size={10} /> Save version
        </button>
      </div>

      {versions.length === 0 ? (
        <p className="mt-2 font-mono text-[9px] leading-relaxed tracking-[0.03em] text-muted">
          No versions yet. Save one before a big change and you can return to it.
        </p>
      ) : (
        <ul aria-label="Saved versions" className="mt-2 space-y-1">
          {versions.map((version) => (
            <li
              key={version.id}
              className="flex flex-wrap items-center gap-2 rounded border border-white/[0.07] bg-black/20 px-2 py-1.5"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[10px] text-ink">{version.name}</span>
                <span className="block font-mono text-[8px] uppercase tracking-[0.06em] text-muted">
                  {version.bpm} bpm · {version.bars} bars · {formatWhen(version.savedAt)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onRestoreVersion(version.id)}
                className="flex items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.08em] text-ink"
              >
                <RotateCcw size={9} /> Restore
              </button>
              <button
                type="button"
                onClick={() => onDeleteVersion(version.id)}
                aria-label={`Delete version ${version.name}`}
                className="flex h-6 w-6 items-center justify-center rounded border border-white/10 text-muted hover:text-ink"
              >
                <Trash2 size={10} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
