import { useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  HardDriveDownload,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { SKINS } from '../dna/sonicDna';
import { getScale } from '../music/scales';
import type { DiskSyncState } from '../state/librarySync';
import type { SavedProject, SavedSession } from '../state/projectLibrary';
import { formatWhen } from '../state/projectLibrary';
import type { PersonaId } from '../types/studio';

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
  onSave: (name: string) => void;
  onOpen: (entry: SavedProject) => void;
  onDelete: (id: string) => void;
  onDuplicate: (entry: SavedProject) => void;
  onNew: () => void;
  onRestoreSession: () => void;
  onExportProject: (entry: SavedProject) => void;
  onImportProjects: (file: File) => void;
  onSyncDisk: () => void;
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
  onSave,
  onOpen,
  onDelete,
  onDuplicate,
  onNew,
  onRestoreSession,
  onExportProject,
  onImportProjects,
  onSyncDisk,
}: ProjectsWorkspaceProps) {
  const [name, setName] = useState(currentTitle);

  return (
    <div className="space-y-3">
      <section
        aria-label="Projects"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <FolderOpen size={13} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Projects</h2>
          <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            {storageMode === 'indexedDB' ? 'IndexedDB library' : 'browser mirror'} ·{' '}
            {projects.length} saved · no cap
          </span>
          <label className="ml-auto flex cursor-pointer items-center gap-1 rounded border border-white/10 px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted hover:text-ink">
            <Upload size={9} />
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
          <button
            type="button"
            onClick={onNew}
            className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-muted hover:text-ink"
          >
            <Plus size={9} />
            New project
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-end gap-2 rounded-lg border border-white/[0.07] bg-deck-950/60 p-2">
          <label className="min-w-0 flex-1">
            <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-muted">
              Save current project as
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
              aria-label="Project name"
              className="mt-0.5 w-full rounded border border-white/10 bg-deck-900 px-1.5 py-1 text-[10px] tracking-[0.06em] text-ink outline-none focus:border-white/25"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const clean = name.trim() || currentTitle;
              onSave(clean);
            }}
            className="flex items-center gap-1 rounded border px-2 py-1.5 font-mono text-[7px] uppercase tracking-[0.12em]"
            style={{ borderColor: `${accent}66`, color: accent }}
          >
            <Save size={10} />
            {currentId ? 'Update project' : 'Save project'}
          </button>
          <button
            type="button"
            onClick={() => onSave(currentTitle)}
            className="flex items-center gap-1 rounded border border-white/10 px-2 py-1.5 font-mono text-[7px] uppercase tracking-[0.12em] text-muted hover:text-ink"
            title="Save a timestamped snapshot under the current name"
          >
            <Copy size={10} />
            Snapshot
          </button>
        </div>

        {projects.length === 0 ? (
          <p className="mt-2 font-mono text-[7px] uppercase leading-relaxed tracking-[0.08em] text-muted">
            No saved projects yet. The live deck autosaves to this browser, so a crash or reload
            restores your work even without a manual save.
          </p>
        ) : (
          <ul className="mt-2 space-y-1">
            {projects.map((entry) => {
              const active = entry.id === currentId;
              const skin = SKINS[entry.persona];
              const bars = entry.project.sections.reduce((sum, section) => sum + section.bars, 0);
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-2 rounded border px-2 py-1.5"
                  style={{
                    borderColor: active ? `${skin.accent}66` : 'rgba(255,255,255,0.07)',
                    background: active ? `${skin.accent}0b` : 'transparent',
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: skin.accent }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10px] font-semibold tracking-[0.08em] text-ink">
                      {entry.name}
                    </p>
                    <p className="font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                      {entry.project.bpm} bpm · {getScale(entry.project.scale).label} · {bars} bars
                      · {formatWhen(entry.savedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-ink hover:border-white/25"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportProject(entry)}
                    aria-label={`Export ${entry.name} as .pulsedeck.json`}
                    title="Download .pulsedeck.json"
                    className="rounded border border-white/10 p-1 text-muted hover:text-ink"
                  >
                    <Download size={9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(entry)}
                    aria-label={`Duplicate ${entry.name}`}
                    title="Duplicate"
                    className="rounded border border-white/10 p-1 text-muted hover:text-ink"
                  >
                    <Copy size={9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(entry.id)}
                    aria-label={`Delete ${entry.name}`}
                    title="Delete from this browser"
                    className="rounded border border-white/10 p-1 text-muted hover:text-red-300"
                  >
                    <Trash2 size={9} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        aria-label="Disk sync"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <HardDriveDownload size={12} style={{ color: accent }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">Disk sync</h2>
          <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            .pulsedeck/songs · {diskSync.diskCount} on disk
          </span>
          <button
            type="button"
            onClick={onSyncDisk}
            disabled={diskSync.status === 'syncing'}
            aria-label="Sync the project library with disk"
            className="ml-auto flex items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink disabled:opacity-40"
          >
            <RefreshCw size={9} className={diskSync.status === 'syncing' ? 'animate-spin' : undefined} />
            {diskSync.status === 'syncing' ? 'Syncing' : 'Sync with disk'}
          </button>
        </div>
        <p className="mt-1.5 font-mono text-[7px] uppercase leading-relaxed tracking-[0.08em] text-muted">
          {diskSync.message}
        </p>
        <p className="mt-1 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
          Two-way: disk songs import into this library, and every saved project writes a
          .pulsedeck/songs file the CLI and MCP server can read. Import and export use the same
          .pulsedeck.json envelope.
        </p>
      </section>

      <section className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
        <h2 className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink">
          Session recovery
        </h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 font-mono text-[7px] uppercase leading-relaxed tracking-[0.08em] text-muted">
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
            className="flex items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink disabled:opacity-35"
          >
            <RotateCcw size={9} />
            Restore autosave
          </button>
        </div>
        <p className="mt-1.5 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
          Current deck: {currentTitle} · {SKINS[currentPersona].short}. Saving writes to{' '}
          {storageMode === 'indexedDB' ? 'IndexedDB' : 'the browser mirror'} only — nothing is
          uploaded.
        </p>
      </section>
    </div>
  );
}
