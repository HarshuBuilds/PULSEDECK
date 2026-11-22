import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Fingerprint,
  FolderOpen,
  LayoutGrid,
  Plug,
  Redo2,
  Settings2,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import type { WorkspaceId } from '../types/studio';

export interface WorkspaceTab {
  id: WorkspaceId;
  label: string;
  hint: string;
}

export const WORKSPACES: { id: WorkspaceId; label: string; hint: string }[] = [
  { id: 'studio', label: 'Studio', hint: 'Stage, arrangement, tracks, ensembles, meter and space' },
  { id: 'mixer', label: 'Mixer', hint: 'Four lanes, dynamic channels, pan and master output' },
  { id: 'library', label: 'Sound library', hint: 'Starter decks, kept motifs, voices' },
  { id: 'dna', label: 'Sonic DNA', hint: 'Taste profile, genre profiles, skin' },
  { id: 'bridge', label: 'Agent bridge', hint: 'Local endpoint, tools, permissions' },
  { id: 'projects', label: 'Projects', hint: 'Local project library and history' },
];

const ICONS: Record<WorkspaceId, typeof LayoutGrid> = {
  studio: LayoutGrid,
  mixer: SlidersHorizontal,
  library: Waves,
  dna: Fingerprint,
  bridge: Plug,
  projects: FolderOpen,
};

export interface AppHeaderProps {
  title: string;
  accent: string;
  personaLabel: string;
  workspace: WorkspaceId;
  onWorkspace: (workspace: WorkspaceId) => void;
  saveState: 'saved' | 'dirty';
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRename: (title: string) => void;
  uiSounds: boolean;
  onToggleUiSounds: () => void;
  motion: 'full' | 'reduced';
  onToggleMotion: () => void;
  ghostOpen: boolean;
  onToggleGhost: () => void;
  agentBusy: boolean;
}

export function AppHeader({
  title,
  accent,
  personaLabel,
  workspace,
  onWorkspace,
  saveState,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRename,
  uiSounds,
  onToggleUiSounds,
  motion,
  onToggleMotion,
  ghostOpen,
  onToggleGhost,
  agentBusy,
}: AppHeaderProps) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(title);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setDraft(title);
  }, [title]);

  /** Publish the header height so sticky toolbars can dock underneath it. */
  useEffect(() => {
    const element = headerRef.current;
    if (!element) return;

    const sync = () => {
      document.documentElement.style.setProperty('--app-header-h', `${element.offsetHeight}px`);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--app-header-h');
    };
  }, []);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  useEffect(() => {
    if (!settingsOpen) return;
    const close = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node)) setSettingsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape);
    };
  }, [settingsOpen]);

  const commitRename = () => {
    const next = draft.trim();
    setRenaming(false);
    if (next && next !== title) onRename(next.slice(0, 48));
    else setDraft(title);
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-white/[0.06] bg-deck-950/92 backdrop-blur-xl"
    >
      <div className="mx-auto flex max-w-[1680px] items-center gap-2 px-3 py-2 sm:gap-3 sm:px-5">
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-deck-850"
            style={{ color: accent, boxShadow: `inset 0 0 18px -10px ${accent}` }}
          >
            <AudioLines size={15} strokeWidth={2.2} />
          </span>
          <div className="hidden leading-none sm:block">
            <p className="text-[11px] font-semibold tracking-[0.28em] text-ink">PULSEDECK</p>
            <p className="mt-1 font-mono text-[8px] uppercase tracking-[0.16em] text-muted">
              {personaLabel} deck
            </p>
          </div>
        </div>

        <span aria-hidden className="hidden h-7 w-px shrink-0 bg-white/10 sm:block" />

        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          {renaming ? (
            <input
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitRename();
                if (event.key === 'Escape') {
                  setDraft(title);
                  setRenaming(false);
                }
              }}
              maxLength={48}
              aria-label="Project name"
              className="w-[9.5rem] min-w-0 rounded-md border border-white/15 bg-deck-900 px-1.5 py-1 text-[11px] font-medium tracking-[0.06em] text-ink outline-none sm:w-auto"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              title="Click to rename this project"
              className="min-w-0 truncate rounded-md px-1 py-1 text-left text-[11px] font-medium tracking-[0.06em] text-ink transition-colors hover:text-white"
            >
              {title}
            </button>
          )}

          <span
            className="flex shrink-0 items-center gap-1 rounded-full border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em]"
            style={{
              color: saveState === 'saved' ? 'var(--color-ok)' : 'var(--color-warn)',
              borderColor:
                saveState === 'saved' ? 'rgba(101,201,139,0.28)' : 'rgba(216,163,74,0.3)',
            }}
            title={
              saveState === 'saved'
                ? 'Autosaved to this browser'
                : 'Unsaved changes · autosave is about to run'
            }
          >
            <span
              className="h-1 w-1 rounded-full"
              style={{
                background: saveState === 'saved' ? 'var(--color-ok)' : 'var(--color-warn)',
              }}
            />
            {saveState === 'saved' ? 'Saved' : 'Editing'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (⌘Z / Ctrl+Z)"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 text-muted transition-colors enabled:hover:border-white/25 enabled:hover:text-ink disabled:opacity-30"
          >
            <Undo2 size={12} />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (⇧⌘Z / Ctrl+Shift+Z)"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 text-muted transition-colors enabled:hover:border-white/25 enabled:hover:text-ink disabled:opacity-30"
          >
            <Redo2 size={12} />
          </button>
        </div>

        <nav
          aria-label="Workspaces"
          className="deck-scroll hidden flex-1 items-center justify-center gap-0.5 overflow-x-auto [scrollbar-width:none] lg:flex [&::-webkit-scrollbar]:hidden"
        >
          {WORKSPACES.map((entry) => {
            const Icon = ICONS[entry.id];
            const active = workspace === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => onWorkspace(entry.id)}
                aria-current={active ? 'page' : undefined}
                title={entry.hint}
                className={`flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors ${
                  active ? 'text-ink' : 'text-muted hover:text-ink'
                }`}
                style={
                  active
                    ? {
                        background: `color-mix(in oklab, ${accent} 15%, transparent)`,
                        boxShadow: `inset 0 -1px 0 ${accent}`,
                      }
                    : undefined
                }
              >
                <Icon size={11} />
                {entry.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleGhost}
            aria-pressed={ghostOpen}
            title="Ghost Producer panel — live agent activity and controls"
            className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors"
            style={{
              borderColor: ghostOpen ? `${accent}66` : 'rgba(255,255,255,0.1)',
              background: ghostOpen ? `${accent}14` : 'rgba(255,255,255,0.03)',
              color: ghostOpen ? accent : '#a1a1aa',
            }}
          >
            <Zap size={11} />
            <span className="hidden xl:inline">Ghost producer</span>
            <span className="xl:hidden">Ghost</span>
            <span
              className={`h-1 w-1 rounded-full ${agentBusy ? 'animate-pulse' : ''}`}
              style={{ background: agentBusy ? accent : 'rgba(255,255,255,0.22)' }}
            />
          </button>

          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((value) => !value)}
              aria-expanded={settingsOpen}
              aria-label="Studio settings"
              title="Studio settings"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 text-muted transition-colors hover:border-white/25 hover:text-ink"
            >
              <Settings2 size={12} />
            </button>

            {settingsOpen ? (
              <div className="absolute right-0 top-9 z-50 w-60 rounded-xl border border-white/10 bg-deck-900 p-3 shadow-2xl">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-muted">
                    Studio settings
                  </p>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    aria-label="Close settings"
                    className="text-muted hover:text-ink"
                  >
                    <X size={12} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onToggleUiSounds}
                  className="mt-3 flex w-full items-center justify-between rounded-lg border border-white/[0.08] px-2 py-1.5 text-left transition-colors hover:border-white/20"
                >
                  <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink">
                    {uiSounds ? <Volume2 size={11} /> : <VolumeX size={11} />}
                    Interface clicks
                  </span>
                  <span className="font-mono text-[8px] uppercase text-muted">
                    {uiSounds ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onToggleMotion}
                  className="mt-1.5 flex w-full items-center justify-between rounded-lg border border-white/[0.08] px-2 py-1.5 text-left transition-colors hover:border-white/20"
                >
                  <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink">
                    <Check size={11} />
                    Motion
                  </span>
                  <span className="font-mono text-[8px] uppercase text-muted">
                    {motion === 'reduced' ? 'Reduced' : 'Full'}
                  </span>
                </button>

                <p className="mt-3 border-t border-white/[0.07] pt-2 font-mono text-[7px] uppercase leading-relaxed tracking-[0.1em] text-muted">
                  Local-first · nothing leaves this browser
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <nav
        aria-label="Workspaces"
        className="deck-scroll flex items-center gap-0.5 overflow-x-auto border-t border-white/[0.05] px-2 pb-1.5 pt-1.5 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
      >
        {WORKSPACES.map((entry) => {
          const Icon = ICONS[entry.id];
          const active = workspace === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onWorkspace(entry.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] transition-colors ${
                active ? 'text-ink' : 'text-muted'
              }`}
              style={
                active
                  ? { background: `color-mix(in oklab, ${accent} 16%, transparent)` }
                  : undefined
              }
            >
              <Icon size={10} />
              {entry.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
