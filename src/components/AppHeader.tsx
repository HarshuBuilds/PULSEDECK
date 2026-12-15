import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  Check,
  Fingerprint,
  FolderOpen,
  HelpCircle,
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
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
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
  shortcutsHelpOpen?: boolean;
  onToggleShortcutsHelp?: () => void;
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
  shortcutsHelpOpen = false,
  onToggleShortcutsHelp,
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
      className="sticky top-0 z-40 border-b border-white/[0.08] bg-deck-950/92 backdrop-blur-xl"
    >
      <div className="mx-auto flex max-w-[1680px] items-center gap-2.5 px-3 py-2.5 sm:gap-3.5 sm:px-5">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-deck-850"
            style={{ color: accent, boxShadow: `inset 0 0 18px -10px ${accent}` }}
          >
            <AudioLines size={16} strokeWidth={2.2} />
          </span>
          <div className="hidden leading-tight sm:block">
            <p className="text-[12px] font-bold tracking-[0.18em] text-ink">PULSEDECK</p>
            <p className="text-[11px] font-medium text-muted">{personaLabel} deck</p>
          </div>
        </div>

        <span aria-hidden className="hidden h-6 w-px shrink-0 bg-white/10 sm:block" />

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
              className="w-[9.5rem] min-w-0 rounded-lg border border-white/20 bg-deck-900 px-2 py-1 text-[13px] font-semibold text-ink outline-none sm:w-44"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              title="Click to rename this project"
              className="min-w-0 truncate rounded-lg px-2 py-1 text-left text-[13px] font-semibold text-ink transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              {title}
            </button>
          )}

          <span
            className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium"
            style={{
              color: saveState === 'saved' ? 'var(--color-ok)' : 'var(--color-warn)',
            }}
            title={
              saveState === 'saved'
                ? 'Autosaved to this browser'
                : 'Unsaved changes · autosave is about to run'
            }
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: saveState === 'saved' ? 'var(--color-ok)' : 'var(--color-warn)',
              }}
            />
            <span className="hidden sm:inline">{saveState === 'saved' ? 'Saved' : 'Editing'}</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (⌘Z / Ctrl+Z)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.02] text-muted transition-colors enabled:hover:border-white/25 enabled:hover:bg-white/[0.06] enabled:hover:text-ink disabled:opacity-30"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (⇧⌘Z / Ctrl+Shift+Z)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.02] text-muted transition-colors enabled:hover:border-white/25 enabled:hover:bg-white/[0.06] enabled:hover:text-ink disabled:opacity-30"
          >
            <Redo2 size={14} />
          </button>
        </div>

        <nav
          aria-label="Workspaces"
          className="deck-scroll hidden flex-1 items-center justify-center gap-1 overflow-x-auto [scrollbar-width:none] lg:flex [&::-webkit-scrollbar]:hidden"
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
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                  active ? 'text-ink' : 'text-muted hover:bg-white/[0.04] hover:text-ink'
                }`}
                style={
                  active
                    ? {
                        background: `color-mix(in oklab, ${accent} 16%, transparent)`,
                        boxShadow: `inset 0 -2px 0 ${accent}`,
                      }
                    : undefined
                }
              >
                <Icon size={13} style={active ? { color: accent } : undefined} />
                {entry.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleGhost}
            aria-pressed={ghostOpen}
            title="Ghost Producer panel — live agent activity and controls"
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium transition-colors"
            style={{
              borderColor: ghostOpen ? `${accent}70` : 'rgba(255,255,255,0.12)',
              background: ghostOpen ? `${accent}18` : 'rgba(255,255,255,0.03)',
              color: ghostOpen ? accent : 'var(--color-ink)',
            }}
          >
            <Zap size={13} />
            <span className="hidden xl:inline">Ghost producer</span>
            <span className="xl:hidden">Ghost</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${agentBusy ? 'animate-pulse' : ''}`}
              style={{ background: agentBusy ? accent : 'rgba(255,255,255,0.28)' }}
            />
          </button>

          {onToggleShortcutsHelp ? (
            <button
              type="button"
              onClick={onToggleShortcutsHelp}
              aria-expanded={shortcutsHelpOpen}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.02] text-muted transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-ink"
            >
              <HelpCircle size={14} />
            </button>
          ) : null}

          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((value) => !value)}
              aria-expanded={settingsOpen}
              aria-label="Studio settings"
              title="Studio settings"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.02] text-muted transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-ink"
            >
              <Settings2 size={14} />
            </button>

            {settingsOpen ? (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-white/12 bg-deck-900 p-3.5 shadow-2xl">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold text-ink">Studio settings</p>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    aria-label="Close settings"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onToggleUiSounds}
                  className="mt-3 flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:border-white/20 hover:bg-white/[0.05]"
                >
                  <span className="flex items-center gap-2 text-[12px] font-medium text-ink">
                    {uiSounds ? <Volume2 size={13} /> : <VolumeX size={13} />}
                    Interface clicks
                  </span>
                  <span className="font-mono text-[11px] font-medium text-muted">
                    {uiSounds ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onToggleMotion}
                  className="mt-2 flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:border-white/20 hover:bg-white/[0.05]"
                >
                  <span className="flex items-center gap-2 text-[12px] font-medium text-ink">
                    <Check size={13} />
                    Motion
                  </span>
                  <span className="font-mono text-[11px] font-medium text-muted">
                    {motion === 'reduced' ? 'Reduced' : 'Full'}
                  </span>
                </button>

                <p className="mt-3 border-t border-white/[0.08] pt-2.5 text-[11px] leading-relaxed text-muted">
                  Local-first · nothing leaves this browser
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <nav
        aria-label="Workspaces"
        className="deck-scroll flex items-center gap-1 overflow-x-auto border-t border-white/[0.06] px-2.5 py-1.5 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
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
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                active ? 'text-ink' : 'text-muted'
              }`}
              style={
                active
                  ? { background: `color-mix(in oklab, ${accent} 18%, transparent)` }
                  : undefined
              }
            >
              <Icon size={12} style={active ? { color: accent } : undefined} />
              {entry.label}
            </button>
          );
        })}
      </nav>
      {shortcutsHelpOpen && onToggleShortcutsHelp
        ? createPortal(
            <ShortcutsCheatsheetModal accent={accent} onClose={onToggleShortcutsHelp} />,
            document.body,
          )
        : null}
    </header>
  );
}

const SHORTCUT_ROWS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: 'Space / Shift+Space', action: 'Play or pause / Stop & rewind to section 1' },
  { keys: '1 – 4 / Shift+1 – 4', action: 'Mute or solo core lanes (Drums, 808, Hook, Pad)' },
  { keys: 'M / L', action: 'Mutate selected lane / Lock selected lane or arrangement' },
  { keys: '[ / ]', action: 'Jump to previous or next arrangement section' },
  { keys: 'Cmd/Ctrl+K / +Shift', action: 'Open command & instrument palette / Swap voice' },
  { keys: 'Cmd/Ctrl+S / Cmd/Ctrl+E', action: 'Save project / Open export dialog' },
  { keys: 'Cmd/Ctrl+Z / Shift+Z', action: 'Undo / Redo' },
  { keys: 'G / ?', action: 'Toggle Play-Along game / Show this shortcut guide' },
];

function ShortcutsCheatsheetModal({
  accent,
  onClose,
}: {
  accent: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(true, dialogRef);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === '?') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
        className="deck-skin deck-panel w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.14] bg-deck-900 p-5 shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] pb-3">
          <HelpCircle size={16} style={{ color: accent }} />
          <h2 className="text-[15px] font-semibold text-ink">Keyboard shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 text-muted transition-colors hover:border-white/25 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>

        <dl className="mt-3 divide-y divide-white/[0.06]">
          {SHORTCUT_ROWS.map((row) => (
            <div key={row.keys} className="flex items-center justify-between gap-4 py-2 text-[12px]">
              <dt className="text-muted">{row.action}</dt>
              <dd className="shrink-0">
                <kbd className="rounded-md border border-white/15 bg-deck-950 px-2 py-0.5 font-mono text-[11px] text-ink">
                  {row.keys}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>

        <p className="mt-3 border-t border-white/[0.08] pt-2.5 font-mono text-[10px] text-muted">
          Single-key shortcuts pause automatically while any modal dialog or text field is active.
        </p>
      </div>
    </div>
  );
}
