import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Copy,
  Download,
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

/** Last path segment only: a row says which file it came from, never the absolute path. */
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

const ROW_ACTION =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-surface-panel hover:text-ink-1';

/**
 * Projects — the saved library is the job; versions, the reference track and
 * disk sync are utilities that sit below it.
 *
 * One accent fill on the surface, always the same job: start a song. Saving the
 * open project stays secondary, and every utility is a compact row rather than
 * a panel wrapped around an empty state.
 */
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
  const importRef = useRef<HTMLInputElement | null>(null);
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
  const syncing = diskSync.status === 'syncing';
  const diskTrouble = diskSync.status === 'error' || diskSync.status === 'unavailable';
  const empty = projects.length === 0;

  const importProject = () => importRef.current?.click();

  return (
    <div className="space-y-4">
      <section aria-label="Projects" className="pd-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <h2 className="pd-title">Projects</h2>
            <p className="pd-hint mt-1">
              {storedIn} · <span className="pd-num text-ink-2">{projects.length}</span> saved · no
              limit
            </p>
          </div>
          {empty ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={importProject}
              className="pd-btn pd-btn-secondary"
              title="Import a .pulsedeck.json project"
            >
              <Upload size={14} aria-hidden />
              Import
            </button>
            {onImportMidi ? (
              <label className="pd-btn pd-btn-secondary cursor-pointer">
                <Music4 size={14} aria-hidden />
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
              className={`pd-btn ${empty ? 'pd-btn-secondary' : 'pd-btn-primary'}`}
            >
              <Plus size={14} aria-hidden />
              New project
            </button>
          </div>
          )}
        </div>

        <input
          ref={importRef}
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

        {!empty ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="relative min-w-40 flex-1">
              <span className="sr-only">Search saved projects</span>
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
                aria-hidden
              />
              <input
                value={query}
                onChange={(event) =>
                  setView((current) => ({ ...current, query: event.target.value }))
                }
                placeholder="Search by name, 140, phonk…"
                aria-label="Search saved projects"
                className="pd-well h-8 w-full pl-8 pr-3 text-body text-ink-1 outline-none placeholder:text-ink-3 focus:border-accent"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-2">
              Sort
              <select
                value={sort}
                onChange={(event) =>
                  setView((current) => ({ ...current, sort: event.target.value as ProjectSort }))
                }
                aria-label="Sort saved projects"
                className="pd-well h-8 px-2 text-body text-ink-1 outline-none focus:border-accent"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
            <span className="pd-num text-ink-3">
              {visible.length === projects.length
                ? `${projects.length} shown`
                : `${visible.length} of ${projects.length}`}
            </span>
          </div>
        ) : null}

        {empty ? (
          <div className="pd-well mt-3 px-4 py-5">
            <p className="pd-head">Nothing saved yet</p>
            <p className="pd-body text-ink-2 mt-1 max-w-[62ch]">
              The open deck autosaves to this browser, so a reload never loses your work. Saving
              here keeps a named copy you can reopen.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={onNew} className="pd-btn pd-btn-primary">
                <Plus size={14} aria-hidden />
                Compose your first track
              </button>
              <button type="button" onClick={importProject} className="pd-btn pd-btn-secondary">
                <Upload size={14} aria-hidden />
                Import
              </button>
              {onImportMidi ? (
                <label className="pd-btn pd-btn-ghost cursor-pointer">
                  <Music4 size={14} aria-hidden />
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
            </div>
          </div>
        ) : visible.length === 0 ? (
          <div className="pd-well mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <p className="pd-body min-w-0 flex-1">
              No saved project matches “{query.trim()}”.
            </p>
            <button
              type="button"
              onClick={() => setView((current) => ({ ...current, query: '' }))}
              className="pd-btn pd-btn-ghost"
            >
              Clear search
            </button>
          </div>
        ) : (
          <ul aria-label="Saved projects" className="mt-2 flex flex-col gap-0.5">
            {visible.map((entry) => {
              const active = entry.id === currentId;
              const skin = SKINS[entry.persona];
              return (
                <li
                  key={entry.id}
                  className={`group flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-card border px-2.5 py-1.5 transition-colors hover:bg-surface-raised focus-within:bg-surface-raised ${
                    active ? 'border-accent' : 'border-transparent'
                  }`}
                >
                  <span className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-0">
                    <span
                      className="pd-lamp shrink-0"
                      style={{ backgroundColor: skin.accent }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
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
                        className="pd-well h-8 w-full px-2 text-body text-ink-1 outline-none focus:border-accent"
                      />
                    ) : (
                      <p className="truncate text-body font-semibold text-ink-1">
                        {entry.pinned ? '★ ' : ''}
                        {entry.name}
                        {entry.restorePoint ? (
                          <span className="ml-1.5 rounded-tag bg-surface-panel px-1.5 py-0.5 text-sm font-normal text-ink-3">
                            restore point
                          </span>
                        ) : null}
                      </p>
                    )}
                    <p className="flex flex-wrap items-baseline gap-x-1.5 truncate text-sm text-ink-3">
                      <span>{skin.short}</span>
                      <span className="pd-num">{entry.project.bpm} BPM</span>
                      <span aria-hidden>·</span>
                      <span>{formatWhen(entry.savedAt)}</span>
                    </p>
                    {entry.diskPath ? (
                      <p
                        className="flex items-center gap-1.5 truncate text-sm text-ink-3"
                        title={`Also saved as ${fileName(entry.diskPath)}`}
                      >
                        <HardDrive size={12} className="shrink-0" aria-hidden />
                        on disk · {fileName(entry.diskPath)}
                      </p>
                    ) : null}
                    </span>
                  </span>

                  <div className="flex shrink-0 items-center gap-1 sm:opacity-0 sm:transition-opacity sm:duration-state sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onTogglePinned(entry.id)}
                      aria-label={`${entry.pinned ? 'Unpin' : 'Pin'} ${entry.name}`}
                      aria-pressed={Boolean(entry.pinned)}
                      title={entry.pinned ? 'Unpin from the top' : 'Pin to the top'}
                      className={`${ROW_ACTION} ${entry.pinned ? 'text-accent-soft' : ''}`}
                    >
                      <Pin size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(entry.id);
                        setRenameValue(entry.name);
                      }}
                      aria-label={`Rename ${entry.name}`}
                      title="Rename"
                      className={ROW_ACTION}
                    >
                      <Pencil size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportProject(entry)}
                      aria-label={`Export ${entry.name} as .pulsedeck.json`}
                      title="Download .pulsedeck.json"
                      className={ROW_ACTION}
                    >
                      <Download size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicate(entry)}
                      aria-label={`Duplicate ${entry.name}`}
                      title="Duplicate"
                      className={ROW_ACTION}
                    >
                      <Copy size={14} aria-hidden />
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
                      className={`${ROW_ACTION} hover:text-danger`}
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    aria-label={`Open ${entry.name}`}
                    className="pd-btn pd-btn-secondary ml-auto shrink-0"
                  >
                    Open
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {overwritten ? (
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center gap-2 rounded-control border border-warn/45 bg-warn/10 px-3 py-2"
          >
            <p className="min-w-36 flex-1 text-body text-ink-1">
              {replacedReason === 'import' ? 'Import' : 'Update project'} replaced the earlier
              saved copy of {overwritten.name}.
            </p>
            <button type="button" onClick={onRestoreOverwritten} className="pd-btn pd-btn-secondary">
              <RotateCcw size={14} aria-hidden />
              Restore old copy
            </button>
            <button type="button" onClick={onDismissOverwritten} className="pd-btn pd-btn-ghost">
              Keep new
            </button>
          </div>
        ) : null}

        {deleted ? (
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center gap-2 rounded-control border border-warn/45 bg-warn/10 px-3 py-2"
          >
            <p className="min-w-36 flex-1 text-body text-ink-1">
              Deleted {deleted.name}
              {deleted.diskPath ? ' and its file in .pulsedeck/songs' : ''}. This undo lasts until
              you close the tab.
            </p>
            <button type="button" onClick={onRestoreDeleted} className="pd-btn pd-btn-secondary">
              <RotateCcw size={14} aria-hidden />
              Undo delete
            </button>
            <button type="button" onClick={onDismissDeleted} className="pd-btn pd-btn-ghost">
              Dismiss
            </button>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
          <span className="pd-hint shrink-0 text-ink-2">Save as</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={48}
            aria-label="Project name"
            className="pd-well h-8 min-w-0 flex-1 basis-48 px-3 text-body text-ink-1 outline-none focus:border-accent"
          />
          <button
            type="button"
            onClick={() => {
              const clean = name.trim() || currentTitle;
              onSave(clean);
            }}
            className="pd-btn pd-btn-secondary"
          >
            <Save size={14} aria-hidden />
            {currentId ? 'Update project' : 'Save project'}
          </button>
          <button
            type="button"
            onClick={() => onSave(currentTitle)}
            className="pd-btn pd-btn-ghost"
            title="Save a timestamped copy under the current name"
          >
            <Copy size={14} aria-hidden />
            Save a copy
          </button>
        </div>
        <p className="pd-body text-ink-2 mt-1.5">
          Update project overwrites the saved project you have open. Use New project to start a
          separate one.
        </p>
      </section>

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

      {deletedRows.length > 0 ? (
        <section aria-label="Recently deleted" className="pd-panel p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <Trash2 size={16} className="shrink-0 text-ink-2" aria-hidden />
            <h2 className="pd-head">Recently deleted</h2>
            <span className="pd-num text-ink-3">{deletedRows.length} kept for 7 days</span>
            <button
              type="button"
              onClick={onPurgeTrash}
              className="pd-btn pd-btn-ghost ml-auto"
            >
              Clear for good
            </button>
          </div>
          <ul className="mt-2 flex flex-col">
            {deletedRows.map((item) => (
              <li
                key={item.entry.id}
                className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline py-1.5 first:border-t-0"
              >
                <div className="min-w-32 flex-1">
                  <p className="truncate text-body font-semibold text-ink-1">
                    {item.entry.name}
                  </p>
                  <p className="pd-num truncate text-ink-3">
                    deleted {formatWhen(item.deletedAt)} ·{' '}
                    {item.entry.diskPath ? 'file removed from disk' : 'browser only'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreTrashed(item.entry.id)}
                  aria-label={`Restore ${item.entry.name} from the trash`}
                  className="pd-btn pd-btn-secondary shrink-0"
                >
                  <RotateCcw size={14} aria-hidden />
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Disk sync" className="pd-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <HardDriveDownload size={16} className="shrink-0 text-ink-2" aria-hidden />
          <h2 className="pd-head shrink-0">Disk sync</h2>
          <p className="pd-body text-ink-2 min-w-0 flex-1">
            <span className="pd-num text-ink-2">.pulsedeck/songs</span> has{' '}
            <span className="pd-num text-ink-2">{diskSync.diskCount}</span>{' '}
            {diskSync.diskCount === 1 ? 'file' : 'files'} ·{' '}
            {diskSync.syncedAt
              ? `last synced ${new Date(diskSync.syncedAt).toLocaleTimeString()}`
              : 'not synced yet'}
          </p>
          <button
            type="button"
            onClick={onSyncDisk}
            disabled={syncing}
            aria-label="Sync the project library with disk"
            aria-busy={syncing}
            className="pd-btn pd-btn-secondary shrink-0"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : undefined} aria-hidden />
            {syncing ? 'Syncing' : 'Sync'}
          </button>
        </div>

        <p
          role="status"
          className={`pd-well mt-2 px-3 py-2 text-body ${diskTrouble ? 'text-warn' : 'text-ink-1'}`}
        >
          {diskSync.message}
        </p>

        {conflicts.length > 0 ? (
          <ul aria-label="Disk conflicts" className="mt-2 flex flex-col gap-1">
            {conflicts.map((conflict) => (
              <li key={conflict.id} className="text-sm text-warn">
                {conflict.name} changed here and on disk ·{' '}
                {conflict.winner === 'disk' ? 'disk copy used' : 'this browser kept'}
              </li>
            ))}
          </ul>
        ) : null}

        {showToken ? (
          <div className="pd-well mt-2 px-3 py-2">
            <label className="block">
              <span className="pd-hint text-ink-2">Bridge token</span>
              <input
                type="password"
                value={token}
                onChange={(event) => onTokenChange(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                aria-label="Bridge token"
                className="pd-well mt-1 h-8 w-full px-3 text-body text-ink-1 outline-none focus:border-accent"
              />
            </label>
            <p className="pd-body text-ink-2 mt-1.5">
              This server asks for the token it was started with. The value stays in this tab&apos;s
              memory only; it is never saved or uploaded. Leave it empty when the server asks for
              no token.
            </p>
          </div>
        ) : null}

        <details className="group mt-2">
          <summary className="flex min-h-8 list-none items-center gap-1.5 text-sm text-ink-2 [&::-webkit-details-marker]:hidden">
            <ChevronRight
              size={14}
              className="shrink-0 transition-transform duration-state group-open:rotate-90"
              aria-hidden
            />
            How disk sync works
          </summary>
          <p className="pd-body text-ink-2 mt-1 max-w-[72ch]">
            Sync reads the song files in <span className="pd-num text-ink-2">.pulsedeck/songs</span>{' '}
            and writes back the projects that changed. The CLI and MCP server read those same
            files. Import and export use the same{' '}
            <span className="pd-num text-ink-2">.pulsedeck.json</span> format, so a song can leave
            this browser and come back.
          </p>
        </details>
      </section>

      <section aria-label="Session recovery" className="pd-panel p-4 sm:p-5">
        <details className="group">
          <summary className="flex min-h-10 list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden">
            <RotateCcw size={16} className="shrink-0 text-ink-2" aria-hidden />
            <h2 className="pd-head">Session recovery</h2>
            <span className="pd-num text-ink-3">
              {session ? `autosaved ${formatWhen(session.savedAt)}` : 'no autosave'}
            </span>
            <ChevronRight
              size={16}
              className="ml-auto shrink-0 text-ink-3 transition-transform duration-state group-open:rotate-90"
              aria-hidden
            />
          </summary>
          <div className="pb-1">
            <p className="pd-body mt-1">
              {session
                ? `Last autosave: ${session.project.title} · ${session.project.bpm} BPM · ${formatWhen(
                    session.savedAt,
                  )}.`
                : 'No autosaved session in this browser yet.'}
            </p>
            <p className="pd-body text-ink-2 mt-1 max-w-[72ch]">
              Current deck: {currentTitle} · {SKINS[currentPersona].short}. Saving writes to{' '}
              {storageMode === 'indexedDB' ? 'IndexedDB' : 'the browser mirror'} only — nothing is
              uploaded.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRestoreSession}
                disabled={!session}
                className="pd-btn pd-btn-secondary"
              >
                <RotateCcw size={14} aria-hidden />
                Restore autosave
              </button>
              {onOpenWorkspace ? (
                <button
                  type="button"
                  onClick={() => onOpenWorkspace('studio')}
                  className="pd-btn pd-btn-ghost"
                >
                  Open studio
                </button>
              ) : null}
            </div>
          </div>
        </details>
      </section>
    </div>
  );
}
