import { useCallback, useEffect, useRef, useState } from 'react';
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

const ICON_BTN =
  'pd-btn pd-btn-ghost h-8 w-8 shrink-0 p-0 disabled:opacity-40 aria-pressed:bg-surface-raised aria-pressed:text-ink-1';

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
  const navRef = useRef<HTMLElement | null>(null);
  const [navFade, setNavFade] = useState({ left: false, right: false });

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

  /** The phone/tablet nav is a scroller: keep an edge fade honest about it. */
  const syncNavFade = useCallback(() => {
    const element = navRef.current;
    if (!element) return;
    setNavFade({
      left: element.scrollLeft > 2,
      right: element.scrollLeft + element.clientWidth < element.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    const element = navRef.current;
    if (!element) return;
    syncNavFade();
    const observer = new ResizeObserver(syncNavFade);
    observer.observe(element);
    window.addEventListener('resize', syncNavFade);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncNavFade);
    };
  }, [syncNavFade]);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  /** Bring the current location into view without moving the page. */
  useEffect(() => {
    const element = navRef.current;
    const target = element?.querySelector<HTMLElement>(`[data-workspace="${workspace}"]`);
    if (!element || !target) return;
    if (element.scrollWidth <= element.clientWidth + 2) return;
    const reduced = document.documentElement.dataset.motion === 'reduced';
    const left = target.offsetLeft - (element.clientWidth - target.offsetWidth) / 2;
    element.scrollTo({ left: Math.max(0, left), behavior: reduced ? 'auto' : 'smooth' });
  }, [workspace]);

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
      className="deck-skin sticky top-0 z-40 border-b border-hairline bg-surface-deep xl:h-12"
    >
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-x-3 px-3 sm:px-5 xl:h-full xl:flex-nowrap">
        <div
          title={`PulseDeck · ${personaLabel} deck`}
          className="flex h-10 shrink-0 items-center gap-2 xl:h-full"
        >
          <AudioLines size={16} strokeWidth={1.75} className="shrink-0 text-ink-2" />
          <span className="pd-label text-sm tracking-[0.18em] text-ink-1">PulseDeck</span>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2 xl:h-full xl:max-w-56 xl:flex-none">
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
              className="pd-well h-8 w-full min-w-0 px-2 text-body font-semibold text-ink-1 focus-visible:border-accent-soft"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              title="Click to rename this project"
              className="min-w-0 truncate rounded-control px-1.5 py-1 text-left text-body font-semibold text-ink-1 transition-colors hover:bg-surface-raised"
            >
              {title}
            </button>
          )}

          <span
            className="flex shrink-0 items-center gap-1.5"
            title={
              saveState === 'saved'
                ? 'Autosaved to this browser'
                : 'Unsaved changes · autosave is about to run'
            }
          >
            <span className={`pd-lamp ${saveState === 'saved' ? 'pd-lamp-live' : 'pd-lamp-warn'}`} />
            <span className="hidden text-sm text-ink-3 sm:inline">
              {saveState === 'saved' ? 'Saved' : 'Editing'}
            </span>
          </span>
        </div>

        <div className="relative order-4 w-full xl:order-none xl:min-w-0 xl:flex-1">
          <nav
            ref={navRef}
            aria-label="Workspaces"
            onScroll={syncNavFade}
            className="deck-scroll flex h-11 items-center gap-1 overflow-x-auto px-0.5 [scrollbar-width:none] xl:h-full xl:justify-center [&::-webkit-scrollbar]:hidden"
          >
            {WORKSPACES.map((entry) => {
              const Icon = ICONS[entry.id];
              const active = workspace === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-workspace={entry.id}
                  onClick={() => onWorkspace(entry.id)}
                  aria-current={active ? 'page' : undefined}
                  title={entry.hint}
                  className={`relative flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-control px-3 text-body font-medium transition-colors xl:h-9 xl:px-2.5 ${
                    active
                      ? 'text-accent-soft'
                      : 'text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                  }`}
                >
                  <Icon
                    size={16}
                    strokeWidth={1.75}
                    className={active ? 'text-accent-soft' : 'text-ink-3'}
                  />
                  {entry.label}
                  {active ? (
                    <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5" style={{ background: accent }} />
                  ) : null}
                </button>
              );
            })}
          </nav>
          {navFade.left ? (
            <span
              aria-hidden
              data-nav-fade="left"
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 xl:hidden"
              style={{ background: 'linear-gradient(to right, var(--surface-deep), transparent)' }}
            />
          ) : null}
          {navFade.right ? (
            <span
              aria-hidden
              data-nav-fade="right"
              className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 xl:hidden"
              style={{ background: 'linear-gradient(to left, var(--surface-deep), transparent)' }}
            />
          ) : null}
        </div>
        <div ref={settingsRef} className="relative order-3 ml-auto flex shrink-0 items-center gap-1 xl:order-none xl:ml-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (⌘Z / Ctrl+Z)"
            className={ICON_BTN}
          >
            <Undo2 size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (⇧⌘Z / Ctrl+Shift+Z)"
            className={ICON_BTN}
          >
            <Redo2 size={16} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={onToggleGhost}
            aria-pressed={ghostOpen}
            aria-label="Ghost producer panel"
            title="Ghost Producer panel — live agent activity and controls"
            className={`${ICON_BTN} relative`}
          >
            <Zap size={16} strokeWidth={1.75} className={ghostOpen ? 'text-accent-soft' : undefined} />
            <span
              className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                agentBusy ? 'pd-lamp-live animate-pulse' : 'bg-ink-3'
              }`}
            />
          </button>

          {onToggleShortcutsHelp ? (
            <button
              type="button"
              onClick={onToggleShortcutsHelp}
              aria-expanded={shortcutsHelpOpen}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className={`${ICON_BTN} hidden sm:inline-flex`}
            >
              <HelpCircle size={16} strokeWidth={1.75} />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setSettingsOpen((value) => !value)}
            aria-expanded={settingsOpen}
            aria-label="Studio settings"
            title="Studio settings"
            className={ICON_BTN}
          >
            <Settings2 size={16} strokeWidth={1.75} />
          </button>

          {settingsOpen ? (
            <div className="pd-float absolute right-0 top-[calc(100%+8px)] z-50 w-64 p-3">
              <div className="flex items-center justify-between">
                <p className="pd-head text-head">Studio settings</p>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close settings"
                  className="pd-btn pd-btn-ghost h-7 w-7 p-0"
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleUiSounds}
                aria-pressed={uiSounds}
                className="mt-3 flex h-10 w-full items-center justify-between rounded-control px-2 text-left transition-colors hover:bg-surface-raised"
              >
                <span className="flex items-center gap-2 text-body text-ink-1">
                  {uiSounds ? (
                    <Volume2 size={16} strokeWidth={1.75} className="text-ink-2" />
                  ) : (
                    <VolumeX size={16} strokeWidth={1.75} className="text-ink-2" />
                  )}
                  Interface clicks
                </span>
                <span className="text-sm text-ink-2">{uiSounds ? 'On' : 'Off'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleMotion}
                aria-pressed={motion === 'reduced'}
                className="flex h-10 w-full items-center justify-between rounded-control px-2 text-left transition-colors hover:bg-surface-raised"
              >
                <span className="flex items-center gap-2 text-body text-ink-1">
                  <Check size={16} strokeWidth={1.75} className="text-ink-2" />
                  Motion
                </span>
                <span className="text-sm text-ink-2">
                  {motion === 'reduced' ? 'Reduced' : 'Full'}
                </span>
              </button>

              <p className="mt-2 border-t border-hairline pt-2.5 text-sm text-ink-3">
                Local-first · nothing leaves this browser
              </p>
            </div>
          ) : null}
        </div>

      </div>

      {shortcutsHelpOpen && onToggleShortcutsHelp
        ? createPortal(
            <ShortcutsCheatsheetModal onClose={onToggleShortcutsHelp} />,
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

function ShortcutsCheatsheetModal({ onClose }: { onClose: () => void }) {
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
        className="pd-float deck-panel deck-skin w-full max-w-lg overflow-hidden p-5"
      >
        <div className="flex items-center gap-2.5 border-b border-hairline pb-3">
          <HelpCircle size={18} strokeWidth={1.75} className="text-accent-soft" />
          <h2 className="pd-head text-head">Keyboard shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="pd-btn pd-btn-ghost ml-auto h-8 w-8 p-0"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <dl className="mt-2 divide-y divide-hairline">
          {SHORTCUT_ROWS.map((row) => (
            <div key={row.keys} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-body text-ink-1">{row.action}</dt>
              <dd className="shrink-0">
                <kbd className="pd-num inline-block rounded-tag border border-hairline bg-surface-well px-2 py-1 text-ink-1">
                  {row.keys}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>

        <p className="mt-3 border-t border-hairline pt-3 text-sm text-ink-3">
          Single-key shortcuts pause automatically while any dialog or text field is active.
        </p>
      </div>
    </div>
  );
}
