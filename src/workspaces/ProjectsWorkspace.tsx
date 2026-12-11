import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  Music4,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { SKINS } from '../dna/sonicDna';
import { ReferenceTrackCard } from '../components/ReferenceTrackCard';
import { VersionsCard } from '../components/VersionsCard';
import type { SongVersion } from '../state/versions';
import { getScale } from '../music/scales';
import type { DiskConflict, DiskSyncState } from '../state/librarySync';
import type {
  ProjectSort,
  ProjectView,
  SavedProject,
  SavedSession,
  TrashEntry,
} from '../state/projectLibrary';
import {
  formatWhen,
  loadProjectView,
  saveProjectView,
  sortProjects,
} from '../state/projectLibrary';
import type { PersonaId, ScaleName, WorkspaceId } from '../types/studio';

export interface ProjectsWorkspaceProps {
  projects: SavedProject[];
  currentId: string | null;
  currentTitle: string;
  currentPersona: PersonaId;
  session: SavedSession | null;
  accent: string;
  /** v3.4 — IndexedDB is the library; localStorage is only the boot mirror. */
  storageMode: 'indexedDB' | 'localStorage';
  /** v3.4 — two-way sync with `.pulsedeck/songs/`. */
  diskSync: DiskSyncState;
  /** v3.5 — bridge token, held in this tab's memory only. */
  token: string;
  onTokenChange: (token: string) => void;
  /** v3.5 — the saved copy that the last update replaced, so loss has an undo. */
  overwritten: SavedProject | null;
  onRestoreOverwritten: () => void;
  onDismissOverwritten: () => void;
  /** v3.5 — the last deleted row, so a delete (and its disk file) has an undo. */
  deleted: SavedProject | null;
  onRestoreDeleted: () => void;
  onDismissDeleted: () => void;
  /** v3.6 — deleted rows that survive a reload, and what replaced the last copy. */
  trash: TrashEntry[];
  replacedReason: 'update' | 'import';
  conflicts: DiskConflict[];
  onRestoreTrashed: (id: string) => void;
  onPurgeTrash: () => void;
  onRename: (id: string, name: string) => void;
  onTogglePinned: (id: string) => void;
  onSave: (name: string) => void;
  onOpen: (entry: SavedProject) => void;
  onDelete: (id: string) => void;
  onDuplicate: (entry: SavedProject) => void;
  onNew: () => void;
  onRestoreSession: () => void;
  onExportProject: (entry: SavedProject) => void;
  onImportProjects: (file: File) => void;
  /** v3.10 — import a MIDI file as dynamic channels. */
  onImportMidi?: (file: File) => void;
  /** v3.10 — named snapshots of the open song. */
  versions?: SongVersion[];
  onSaveVersion?: (name: string) => void;
  onRestoreVersion?: (id: string) => void;
  onDeleteVersion?: (id: string) => void;
  /** v3.10 — match a reference track's tempo and key. */
  onApplyReference?: (bpm: number, key: ScaleName) => void;
  onSyncDisk: () => void;
  onOpenWorkspace?: (workspace: WorkspaceId) => void;
}

/** Last path segment, shown so a row says which file it came from. */
function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function matchesQuery(entry: SavedProject, query: string): boolean {
  const clean = query.trim().toLowerCase();
  if (!clean) return true;
  return (
    entry.name.toLowerCase().includes(clean) ||
    entry.persona.toLowerCase().includes(clean) ||
    String(entry.project.bpm).includes(clean)
  );
}

export function ProjectsWorkspace({
  projects,
  currentId,
  currentTitle,
  currentPersona,
  session,
  accent,
  storageMode,
  diskSync,
  token,
  onTokenChange,
  overwritten,
  onRestoreOverwritten,
  onDismissOverwritten,
  deleted,
  onRestoreDeleted,
  onDismissDeleted,
  trash,
  replacedReason,
  conflicts,
  onRestoreTrashed,
  onPurgeTrash,
  onRename,
  onTogglePinned,
  onSave,
  onOpen,
  onDelete,
  onDuplicate,
  onNew,
  onRestoreSession,
  onExportProject,
  onImportProjects,
  onImportMidi,
  versions = [],
  onSaveVersion,
  onRestoreVersion,
  onDeleteVersion,
  onApplyReference,
  onSyncDisk,
  onOpenWorkspace,
}: ProjectsWorkspaceProps) {
  const [name, setName] = useState(currentTitle);
  // v3.6 — the search and sort survive a reload; a pin sorts above both.
  const [view, setView] = useState<ProjectView>(() => loadProjectView());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const query = view.query;
  const sort: ProjectSort = view.sort;
  const storedIn = storageMode === 'indexedDB' ? 'IndexedDB library' : 'browser mirror';

  useEffect(() => {
    saveProjectView(view);
  }, [view]);

  // The field follows the open project, so "Update project" can never rename a
  // row the user is not looking at. Typing does not touch currentTitle, so it
  // never overwrites what the user is in the middle of typing.
  useEffect(() => {
    setName(currentTitle);
  }, [currentId, currentTitle]);

  const visible = useMemo(
    () => sortProjects(projects.filter((entry) => matchesQuery(entry, query)), sort),
    [projects, query, sort],
  );
  // A restored row is live again, so its tombstone is not shown as deleted.
  const liveIds = useMemo(() => new Set(projects.map((entry) => entry.id)), [projects]);
  const deletedRows = trash.filter((item) => !liveIds.has(item.entry.id));

  const showToken = Boolean(diskSync.needsToken) || token.trim().length > 0;

  return (
    <div className="space-y-3">
      {onSaveVersion && onRestoreVersion && onDeleteVersion ? (
        <VersionsCard
          accent={accent}
          versions={versions}
          currentTitle={currentTitle}
          onSaveVersion={onSaveVersion}
          onRestoreVersion={onRestoreVersion}
          onDeleteVersion={onDeleteVersion}
        />
      ) : null}

      <ReferenceTrackCard accent={accent} onApply={onApplyReference} />

      <section
        aria-label="Projects"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <FolderOpen size={14} style={{ color: accent }} />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.24em] text-ink">Projects</h2>
          <span className="font-mono text-[9px] tracking-[0.08em] text-muted">
            {storedIn} · {projects.length} saved · no limit
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <label className="flex cursor-pointer items-center gap-1.5 rounded border border-white/10 px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink">
              <Upload size={11} />
              Import .pulsedeck.json
              <input
                type="file"
                accept=".json,application/json"
                aria-label="Import a .pulsedeck.json project"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onImportProjects(file);
                  event.currentTarget.value = '';
                }}
              />
            </label>
            {onImportMidi ? (
              <label className="flex cursor-pointer items-center gap-1.5 rounded border border-white/10 px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink">
                <Music4 size={11} />
                Import MIDI
                <input
                  type="file"
                  accept=".mid,.midi,audio/midi"
                  aria-label="Import a Standard MIDI File"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onImportMidi(file);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
            ) : null}
            <button
              type="button"
              onClick={onNew}
              className="flex items-center gap-1.5 rounded border border-white/10 px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
            >
              <Plus size={11} />
              New project
            </button>
          </div>
        </div>

        {projects.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <label className="relative min-w-[10rem] flex-1">
              <span className="sr-only">Search saved projects</span>
              <Search
                size={11}
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={query}
                onChange={(event) => setView((current) => ({ ...current, query: event.target.value }))}
                placeholder="Search by name, 140, phonk…"
                aria-label="Search saved projects"
                className="w-full rounded border border-white/10 bg-deck-900 py-1.5 pl-7 pr-2 font-mono text-[10px] tracking-[0.04em] text-ink outline-none focus:border-white/25"
              />
            </label>
            <label className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
              Sort
              <select
                value={sort}
                onChange={(event) =>
                  setView((current) => ({ ...current, sort: event.target.value as ProjectSort }))
                }
                aria-label="Sort saved projects"
                className="rounded border border-white/10 bg-deck-900 px-1.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink outline-none focus:border-white/25"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
            <span className="font-mono text-[9px] tracking-[0.06em] text-muted">
              {visible.length === projects.length
                ? `${projects.length} shown`
                : `${visible.length} of ${projects.length} shown`}
            </span>
          </div>
        ) : null}

        <div className="mt-2.5 rounded-lg border border-white/[0.07] bg-deck-950/60 p-2">
          <label className="block min-w-0">
            <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
              Save current project as
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
              aria-label="Project name"
              className="mt-1 w-full rounded border border-white/10 bg-deck-900 px-2 py-1.5 text-[12px] tracking-[0.04em] text-ink outline-none focus:border-white/25"
            />
          </label>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const clean = name.trim() || currentTitle;
                onSave(clean);
              }}
              className="flex items-center gap-1.5 rounded border px-2.5 py-2 font-mono text-[9px] uppercase tracking-[0.08em]"
              style={{ borderColor: `${accent}66`, color: accent }}
            >
              <Save size={11} />
              {currentId ? 'Update project' : 'Save project'}
            </button>
            <button
              type="button"
              onClick={() => onSave(currentTitle)}
              className="flex items-center gap-1.5 rounded border border-white/10 px-2.5 py-2 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
              title="Save a timestamped copy under the current name"
            >
              <Copy size={11} />
              Save a copy
            </button>
          </div>
        </div>
        <p className="mt-1.5 font-mono text-[9px] leading-relaxed tracking-[0.04em] text-muted">
          Update project overwrites the saved project you have open. Use New project to start a
          separate one.
        </p>

        {overwritten ? (
          <div
            role="status"
            className="mt-2 flex flex-wrap items-center gap-2 rounded border border-[color:var(--color-warn)]/40 bg-[color:var(--color-warn)]/5 px-2 py-1.5"
          >
            <p className="min-w-[9rem] flex-1 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-ink">
              {replacedReason === 'import' ? 'Import' : 'Update project'} replaced the earlier
              saved copy of {overwritten.name}.
            </p>
            <button
              type="button"
              onClick={onRestoreOverwritten}
              className="flex items-center gap-1 rounded border border-white/15 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-ink hover:border-white/30"
            >
              <RotateCcw size={10} />
              Restore old copy
            </button>
            <button
              type="button"
              onClick={onDismissOverwritten}
              className="rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
            >
              Keep new
            </button>
          </div>
        ) : null}

        {deleted ? (
          <div
            role="status"
            className="mt-2 flex flex-wrap items-center gap-2 rounded border border-[color:var(--color-warn)]/40 bg-[color:var(--color-warn)]/5 px-2 py-1.5"
          >
            <p className="min-w-[9rem] flex-1 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-ink">
              Deleted {deleted.name}
              {deleted.diskPath ? ' and its file in .pulsedeck/songs' : ''}. This undo lasts until
              you close the tab.
            </p>
            <button
              type="button"
              onClick={onRestoreDeleted}
              className="flex items-center gap-1 rounded border border-white/15 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-ink hover:border-white/30"
            >
              <RotateCcw size={10} />
              Undo delete
            </button>
            <button
              type="button"
              onClick={onDismissDeleted}
              className="rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {projects.length === 0 ? (
          <p className="mt-2 font-mono text-[10px] leading-relaxed tracking-[0.04em] text-muted">
            No saved projects yet. The live deck autosaves to this browser, so a crash or reload
            restores your work even without a manual save.
          </p>
        ) : visible.length === 0 ? (
          <p className="mt-2 font-mono text-[10px] leading-relaxed tracking-[0.04em] text-muted">
            No saved project matches “{query.trim()}”. Clear the search to see all {projects.length}.
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {visible.map((entry) => {
              const active = entry.id === currentId;
              const skin = SKINS[entry.persona];
              const bars = entry.project.sections.reduce((sum, section) => sum + section.bars, 0);
              return (
                <li
                  key={entry.id}
                  className="rounded border px-2 py-2"
                  style={{
                    borderColor: active ? `${skin.accent}66` : 'rgba(255,255,255,0.07)',
                    background: active ? `${skin.accent}0b` : 'transparent',
                  }}
                >
                  <div className="flex flex-wrap items-start gap-x-2 gap-y-1.5">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: skin.accent }}
                    />
                    <div className="min-w-[7rem] flex-1">
                      {renamingId === entry.id ? (
                        <input
                          autoFocus
                          value={renameValue}
                          aria-label={`New name for ${entry.name}`}
                          onChange={(event) => setRenameValue(event.target.value)}
                          onBlur={() => {
                            onRename(entry.id, renameValue);
                            setRenamingId(null);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              onRename(entry.id, renameValue);
                              setRenamingId(null);
                            }
                            if (event.key === 'Escape') setRenamingId(null);
                          }}
                          maxLength={48}
                          className="w-full rounded border border-white/15 bg-deck-900 px-1.5 py-0.5 text-[12px] tracking-[0.04em] text-ink outline-none focus:border-white/30"
                        />
                      ) : (
                        <p className="truncate text-[12px] font-semibold tracking-[0.04em] text-ink">
                          {entry.pinned ? '★ ' : ''}
                          {entry.name}
                          {entry.restorePoint ? (
                            <span className="ml-1 font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                              restore point
                            </span>
                          ) : null}
                        </p>
                      )}
                      <p className="font-mono text-[9px] leading-relaxed tracking-[0.04em] text-muted">
                        {entry.project.bpm} bpm · {getScale(entry.project.scale).label} · {bars} bars
                        · {formatWhen(entry.savedAt)}
                      </p>
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onTogglePinned(entry.id)}
                        aria-label={`${entry.pinned ? 'Unpin' : 'Pin'} ${entry.name}`}
                        aria-pressed={Boolean(entry.pinned)}
                        title={entry.pinned ? 'Unpin from the top' : 'Pin to the top'}
                        className="rounded border border-white/10 p-1.5 text-muted hover:text-ink"
                        style={entry.pinned ? { color: accent } : undefined}
                      >
                        <Pin size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(entry.id);
                          setRenameValue(entry.name);
                        }}
                        aria-label={`Rename ${entry.name}`}
                        title="Rename"
                        className="rounded border border-white/10 p-1.5 text-muted hover:text-ink"
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpen(entry)}
                        className="rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-ink hover:border-white/25"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportProject(entry)}
                        aria-label={`Export ${entry.name} as .pulsedeck.json`}
                        title="Download .pulsedeck.json"
                        className="rounded border border-white/10 p-1.5 text-muted hover:text-ink"
                      >
                        <Download size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicate(entry)}
                        aria-label={`Duplicate ${entry.name}`}
                        title="Duplicate"
                        className="rounded border border-white/10 p-1.5 text-muted hover:text-ink"
                      >
                        <Copy size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(entry.id)}
                        aria-label={`Delete ${entry.name}`}
                        title={
                          entry.diskPath
                            ? 'Delete from this browser and from .pulsedeck/songs'
                            : 'Delete from this browser'
                        }
                        className="rounded border border-white/10 p-1.5 text-muted hover:text-red-300"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  {entry.diskPath ? (
                    <p
                      className="mt-1.5 flex items-center gap-1 break-all font-mono text-[8px] uppercase tracking-[0.06em] text-muted"
                      title={`Also saved as ${entry.diskPath}`}
                    >
                      <HardDrive size={9} className="shrink-0" />
                      on disk · {fileName(entry.diskPath)}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {deletedRows.length > 0 ? (
        <section
          aria-label="Recently deleted"
          className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Trash2 size={14} className="text-muted" />
            <h2 className="font-mono text-[11px] uppercase tracking-[0.24em] text-ink">
              Recently deleted
            </h2>
            <span className="font-mono text-[9px] tracking-[0.08em] text-muted">
              {deletedRows.length} kept for 7 days
            </span>
            <button
              type="button"
              onClick={onPurgeTrash}
              className="ml-auto rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
            >
              Clear for good
            </button>
          </div>
          <ul className="mt-2 space-y-1.5">
            {deletedRows.map((item) => (
              <li
                key={item.entry.id}
                className="flex flex-wrap items-center gap-2 rounded border border-white/[0.07] px-2 py-1.5"
              >
                <div className="min-w-[8rem] flex-1">
                  <p className="truncate text-[11px] font-semibold tracking-[0.04em] text-ink">
                    {item.entry.name}
                  </p>
                  <p className="font-mono text-[9px] tracking-[0.04em] text-muted">
                    deleted {formatWhen(item.deletedAt)} ·{' '}
                    {item.entry.diskPath ? 'file also removed from disk' : 'browser only'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreTrashed(item.entry.id)}
                  aria-label={`Restore ${item.entry.name} from the trash`}
                  className="flex items-center gap-1 rounded border border-white/15 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-ink hover:border-white/30"
                >
                  <RotateCcw size={10} />
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-label="Disk sync"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <HardDriveDownload size={14} style={{ color: accent }} />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink">Disk sync</h2>
          <span className="font-mono text-[9px] tracking-[0.08em] text-muted">
            {diskSync.syncedAt
              ? `.pulsedeck/songs · ${diskSync.diskCount} on disk · last sync ${new Date(
                  diskSync.syncedAt,
                ).toLocaleTimeString()}`
              : '.pulsedeck/songs · not read yet'}
          </span>
          <button
            type="button"
            onClick={onSyncDisk}
            disabled={diskSync.status === 'syncing'}
            aria-label="Sync the project library with disk"
            className="ml-auto flex items-center gap-1.5 rounded border border-white/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink disabled:opacity-40"
          >
            <RefreshCw size={11} className={diskSync.status === 'syncing' ? 'animate-spin' : undefined} />
            {diskSync.status === 'syncing' ? 'Syncing' : 'Sync with disk'}
          </button>
        </div>

        {showToken ? (
          <div className="mt-2 rounded border border-white/[0.07] bg-deck-950/60 p-2">
            <label className="block">
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                Bridge token
              </span>
              <input
                type="password"
                value={token}
                onChange={(event) => onTokenChange(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                aria-label="Bridge token"
                className="mt-1 w-full rounded border border-white/10 bg-deck-900 px-2 py-1.5 font-mono text-[10px] tracking-[0.04em] text-ink outline-none focus:border-white/25"
              />
            </label>
            <p className="mt-1 font-mono text-[9px] leading-relaxed tracking-[0.03em] text-muted">
              This server asks for the token it was started with. The value stays in this tab's
              memory only; it is never saved or uploaded. Leaving it empty is right when the server
              asks for no token.
            </p>
          </div>
        ) : null}

        <p
          className={`mt-2 rounded border px-2 py-1.5 font-mono text-[10px] leading-relaxed tracking-[0.03em] ${
            diskSync.status === 'error' || diskSync.status === 'unavailable'
              ? 'border-[color:var(--color-warn)]/40 text-[color:var(--color-warn)]'
              : 'border-white/[0.07] bg-deck-950/60 text-ink'
          }`}
          role="status"
        >
          {diskSync.message}
        </p>
        {conflicts.length > 0 ? (
          <ul aria-label="Disk conflicts" className="mt-1.5 space-y-0.5">
            {conflicts.map((conflict) => (
              <li
                key={conflict.id}
                className="font-mono text-[9px] leading-relaxed tracking-[0.03em] text-[color:var(--color-warn)]"
              >
                · {conflict.name} changed here and on disk ·{' '}
                {conflict.winner === 'disk' ? 'disk copy used' : 'this browser kept'}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-1.5 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-muted">
          Sync reads the songs in .pulsedeck/songs and writes the projects that changed back to
          that folder. The CLI and MCP server read those files. Import and export use the same
          .pulsedeck.json format.
        </p>
      </section>

      <section className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink">
            Session recovery
          </h2>
          {onOpenWorkspace ? (
            <button
              type="button"
              onClick={() => onOpenWorkspace('studio')}
              className="ml-auto rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
            >
              Open studio
            </button>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-muted">
            {session
              ? `Last autosave: ${session.project.title} · ${session.project.bpm} bpm · ${formatWhen(
                  session.savedAt,
                )}`
              : 'No autosaved session in this browser yet.'}
          </p>
          <button
            type="button"
            onClick={onRestoreSession}
            disabled={!session}
            className="flex items-center gap-1.5 rounded border border-white/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink disabled:opacity-35"
          >
            <RotateCcw size={11} />
            Restore autosave
          </button>
        </div>
        <p className="mt-1.5 font-mono text-[9px] leading-relaxed tracking-[0.03em] text-muted">
          Current deck: {currentTitle} · {SKINS[currentPersona].short}. Saving writes to{' '}
          {storageMode === 'indexedDB' ? 'IndexedDB' : 'the browser mirror'} only — nothing is
          uploaded.
        </p>
      </section>
    </div>
  );
}
