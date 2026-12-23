import { useState } from 'react';
import { ChevronRight, History, RotateCcw, Save, Trash2 } from 'lucide-react';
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
 *
 * Layout: a compact utility. One 40px header row (name, count, disclosure),
 * one line to save a snapshot, then 44px rows. Open by default, because saving
 * a snapshot is the only reason a person opens this panel.
 */
export function VersionsCard({
  versions,
  currentTitle,
  onSaveVersion,
  onRestoreVersion,
  onDeleteVersion,
}: VersionsCardProps) {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(() => versions.length > 0);

  return (
    <section aria-label="Song versions" className="pd-panel px-4 sm:px-5">
      <details
        className="group"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-10 list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden">
          <History size={16} className="shrink-0 text-ink-2" aria-hidden />
          <h2 className="pd-head">Versions</h2>
          <span className="pd-num text-ink-3">
            {versions.length} saved
          </span>
          <ChevronRight
            size={16}
            className="ml-auto shrink-0 text-ink-3 transition-transform duration-state group-open:rotate-90"
            aria-hidden
          />
        </summary>

        <div className="pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={`${currentTitle} mix 2`}
              aria-label="Version name"
              className="pd-well h-8 min-w-0 flex-1 basis-40 px-3 text-body text-ink-1 outline-none placeholder:text-ink-3 focus:border-accent"
            />
            <button
              type="button"
              onClick={() => {
                onSaveVersion(name.trim() || `${currentTitle} snapshot`);
                setName('');
              }}
              className="pd-btn pd-btn-secondary"
            >
              <Save size={14} aria-hidden />
              Save version
            </button>
          </div>

          {versions.length === 0 ? (
            <p className="pd-hint mt-2.5">
              No snapshots yet — save one before a big change and you can come back to it.
            </p>
          ) : (
            <ul aria-label="Saved versions" className="mt-2 flex flex-col">
              {versions.map((version) => (
                <li
                  key={version.id}
                  className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline py-1.5 first:border-t-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body font-semibold text-ink-1">{version.name}</p>
                    <p className="pd-num truncate text-ink-3">
                      {version.bpm} bpm · {version.bars} bars · {formatWhen(version.savedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRestoreVersion(version.id)}
                    className="pd-btn pd-btn-secondary"
                  >
                    <RotateCcw size={14} aria-hidden />
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteVersion(version.id)}
                    aria-label={`Delete version ${version.name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-surface-raised hover:text-danger"
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </section>
  );
}
