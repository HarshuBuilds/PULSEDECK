import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Flame,
  Pause,
  Play,
  Plug,
  RotateCcw,
  Search,
  Share2,
  Square,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { PERSONA_IDS, SKINS, skinVariantsForPersona, type SkinVariantId } from '../dna/sonicDna';
import { KEY_ROOTS, keyRoot, SCALES } from '../music/scales';
import type { PersonaId, ScaleName, ScaleRoot } from '../types/studio';
import { stepsPerBar, type TimeSignature } from '../types/universal';
import { filterScaleOptions } from './arrangementLayout';

export interface PresetChip {
  title: string;
  label: string;
  accent: string;
}

/**
 * Live state of the local agent bridge, as seen by the browser.
 * `hosted` is a static build with no middleware: not an error, just no terminal
 * bridge, so the deck leads with the in-browser demo producer instead.
 */
export type BridgeStatus = 'connecting' | 'online' | 'offline' | 'hosted';

/** What the share button copied: the full schema-2 song, or the four-lane fallback. */
export type ShareMode = 'universal' | 'legacy';

/** v0.5 — what the Sonic DNA pill reads out. */
export interface DnaSummary {
  /** Persona the profile currently points at. */
  persona: PersonaId;
  confidence: number;
  scores: Record<PersonaId, number>;
  keeps: number;
  /** Listen-time-weighted average tempo, once the gravity has evidence. */
  gravityBpm: number | null;
  /** Skin actually on screen (DNA, or a judge's preview). */
  skin: PersonaId;
  /** True while a judge is previewing a skin that is not the learned DNA. */
  previewing: boolean;
  /** v3.14 — pinned finish variant currently applied (item 10), if any. */
  skinVariant?: SkinVariantId | null;
}

export interface TopBarProps {
  accent: string;
  /** Live AudioContext state, shown as the engine status pill. */
  engineState: AudioContextState | 'uninitialized';
  bpm: number;
  meter: TimeSignature;
  scale: ScaleName;
  playing: boolean;
  presetIndex: number;
  presets: PresetChip[];
  onToggleTransport: () => void;
  onStop: () => void;
  onBpmChange: (bpm: number) => void;
  onScaleChange: (scale: ScaleName) => void;
  onSelectPreset: (index: number) => void;
  /** v0.4 — local agent bridge + demo producer. */
  bridgeStatus: BridgeStatus;
  demoRunning: boolean;
  agentQueue: number;
  promptText: string;
  onRunDemo: () => void;
  /** v1.0 — master export, share link and the tactile click layer. */
  exporting: boolean;
  onExport: () => void;
  onShare: () => Promise<ShareMode | null>;
  uiSounds: boolean;
  onToggleUiSounds: () => void;
  /** v0.5 — adaptive Sonic DNA. */
  dna: DnaSummary;
  /** Bumped on every Keep so the pill pulses. */
  dnaPulse: number;
  onPreviewDna: (persona: PersonaId | null) => void;
  onSelectSkinVariant?: (variant: SkinVariantId | null) => void;
  onResetDna: () => void;
}

const BRIDGE_LABEL: Record<BridgeStatus, string> = {
  connecting: 'Linking',
  online: 'Bridge live',
  offline: 'Bridge offline',
  hosted: 'Static build',
};

const BRIDGE_LAMP: Record<BridgeStatus, string> = {
  connecting: 'pd-lamp pd-lamp-warn',
  online: 'pd-lamp pd-lamp-live',
  offline: 'pd-lamp',
  hosted: 'pd-lamp',
};

const clampBpm = (bpm: number): number => Math.min(200, Math.max(60, Math.round(bpm)));

const FIELD_BTN = 'pd-btn pd-btn-secondary h-8 shrink-0 px-2.5 text-sm';
const GHOST_BTN = 'pd-btn pd-btn-ghost h-8 shrink-0 px-2.5 text-sm';

export function TopBar({
  accent,
  engineState,
  bpm,
  meter,
  scale,
  playing,
  presetIndex,
  presets,
  onToggleTransport,
  onStop,
  onBpmChange,
  onScaleChange,
  onSelectPreset,
  bridgeStatus,
  demoRunning,
  agentQueue,
  promptText,
  onRunDemo,
  exporting,
  onExport,
  onShare,
  dna,
  dnaPulse,
  onPreviewDna,
  onSelectSkinVariant,
  onResetDna,
}: TopBarProps) {
  const drag = useRef<{ y: number; bpm: number } | null>(null);
  const taps = useRef<number[]>([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [shared, setShared] = useState<ShareMode | null>(null);
  const sharedTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (sharedTimer.current !== null) window.clearTimeout(sharedTimer.current);
    },
    [],
  );

  const share = async () => {
    const mode = await onShare();
    // A blocked clipboard leaves the URL in the address bar; do not claim it copied.
    if (!mode) return;
    setShared(mode);
    if (sharedTimer.current !== null) window.clearTimeout(sharedTimer.current);
    sharedTimer.current = window.setTimeout(() => setShared(null), 1800);
  };

  const hosted = bridgeStatus === 'hosted';

  const tap = () => {
    const now = performance.now();
    const history = taps.current;
    if (history.length > 0 && now - history[history.length - 1] > 2200) history.length = 0;
    history.push(now);
    if (history.length > 6) history.shift();
    if (history.length < 2) return;

    const intervals = history.slice(1).map((stamp, index) => stamp - history[index]);
    const average = intervals.reduce((total, value) => total + value, 0) / intervals.length;
    if (average > 0) onBpmChange(clampBpm(60000 / average));
  };

  const startScrub = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, bpm };
  };

  const scrub = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta = (drag.current.y - event.clientY) * 0.6;
    onBpmChange(clampBpm(drag.current.bpm + delta));
  };

  const endScrub = (event: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <section
      aria-label="Transport and deck controls"
      className="deck-skin pd-panel relative z-30 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 px-2.5 py-0.5 sm:px-3.5 xl:h-11 xl:flex-nowrap xl:gap-x-4 xl:py-0"
    >
      {/* Group 1 — playback and one engraved readout of what the deck is playing. */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-agent-target="transport"
          onClick={onToggleTransport}
          aria-label={playing ? 'Pause' : 'Play'}
          aria-pressed={playing}
          className="pd-btn h-10 w-10 shrink-0 border border-hairline bg-surface-raised p-0 text-ink-1 hover:border-ink-3 active:translate-y-px"
        >
          {playing ? (
            <Pause size={18} strokeWidth={1.75} fill="currentColor" />
          ) : (
            <Play size={18} strokeWidth={1.75} fill="currentColor" className="translate-x-px" />
          )}
        </button>

        <button
          type="button"
          onClick={onStop}
          disabled={!playing}
          aria-label="Stop"
          title="Stop playback"
          className="pd-btn pd-btn-ghost h-8 w-8 shrink-0 p-0"
        >
          <Square size={12} strokeWidth={1.75} fill="currentColor" />
        </button>

        <div className="pd-well flex h-9 items-center gap-1.5 pl-2 pr-1">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Tempo"
            aria-valuemin={60}
            aria-valuemax={200}
            aria-valuenow={bpm}
            aria-orientation="vertical"
            aria-valuetext={`${bpm} BPM`}
            onPointerDown={startScrub}
            onPointerMove={scrub}
            onPointerUp={endScrub}
            onPointerCancel={endScrub}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
                event.preventDefault();
                onBpmChange(clampBpm(bpm + 1));
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
                event.preventDefault();
                onBpmChange(clampBpm(bpm - 1));
              }
            }}
            className="flex h-7 cursor-ns-resize touch-none select-none items-baseline gap-1 rounded-tag px-1 transition-colors hover:bg-surface-raised"
            title="Drag up/down to scrub tempo"
          >
            <span className="pd-num-lg text-ink-1">{bpm}</span>
            <span className="hidden text-sm text-ink-3 sm:inline">BPM</span>
          </div>
          <span aria-hidden className="text-ink-3">
            ·
          </span>
          <span
            aria-label="Time signature"
            title={`Time signature ${meter} — ${stepsPerBar(meter)} sixteenth-note steps per bar`}
            className="pd-num px-0.5 text-ink-1"
          >
            {meter}
          </span>
          <span aria-hidden className="text-ink-3">
            ·
          </span>
          <ScaleSelect value={scale} onChange={onScaleChange} />
          <button
            type="button"
            onClick={tap}
            title="Tap four times to set the tempo"
            className="h-7 shrink-0 rounded-tag px-1.5 text-sm text-ink-2 transition-colors hover:bg-surface-raised hover:text-ink-1"
          >
            Tap
          </button>
        </div>

        <span
          title={`Audio engine: ${engineState}`}
          className="hidden items-center gap-1.5 pl-1 text-sm text-ink-3 2xl:flex"
        >
          <span
            className={`pd-lamp ${
              engineState === 'running'
                ? 'pd-lamp-live'
                : engineState === 'uninitialized'
                  ? ''
                  : 'pd-lamp-warn'
            }`}
          />
          {engineState === 'running' ? 'Live' : engineState === 'suspended' ? 'Idle' : 'Standby'}
        </span>
      </div>

      {/* Group 2 — where the music comes from: starter decks, persona, skin. */}
      <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
        <div className="pd-well hidden items-center gap-0.5 p-0.5 lg:flex">
          {presets.map((preset, index) => {
            const selected = index === presetIndex;
            return (
              <button
                key={preset.title}
                type="button"
                onClick={() => onSelectPreset(index)}
                aria-pressed={selected}
                title={preset.title}
                className={`flex h-7 items-center gap-1.5 whitespace-nowrap rounded-tag px-2 text-sm font-medium transition-colors ${
                  selected
                    ? 'bg-surface-raised text-ink-1'
                    : 'text-ink-2 hover:text-ink-1'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={selected ? { background: preset.accent } : { background: 'var(--ink-3)' }}
                />
                {preset.label}
              </button>
            );
          })}
        </div>

        <DnaPill
          accent={accent}
          summary={dna}
          pulse={dnaPulse}
          onPreview={onPreviewDna}
          onSelectSkinVariant={onSelectSkinVariant}
          onReset={onResetDna}
        />
      </div>

      {/* Group 3 — the agent, the share link, and the surface's one accent fill. */}
      <div className="ml-auto flex shrink-0 items-center gap-1.5 xl:gap-2">
        <button
          type="button"
          data-agent-target="demo"
          onClick={onRunDemo}
          disabled={demoRunning}
          title="Run the built-in Ghost Producer demo — no terminal needed, works hosted"
          aria-busy={demoRunning}
          className={`${FIELD_BTN} hidden sm:inline-flex`}
        >
          <Zap
            size={14}
            strokeWidth={1.75}
            className={demoRunning || hosted ? 'text-accent-soft' : 'text-ink-3'}
          />
          {demoRunning ? 'Producing' : 'Demo agent'}
        </button>

        <button
          type="button"
          data-agent-target="connect"
          onClick={() => setConnectOpen(true)}
          title={
            hosted
              ? 'Static build · no terminal bridge. Run npm run dev for agents.'
              : `${BRIDGE_LABEL[bridgeStatus]}${agentQueue > 0 ? ` · ${agentQueue} queued` : ''}`
          }
          className={`${FIELD_BTN} hidden sm:inline-flex`}
        >
          {hosted ? (
            <Terminal size={14} strokeWidth={1.75} className="text-ink-3" />
          ) : (
            <Plug size={14} strokeWidth={1.75} className="text-ink-3" />
          )}
          {hosted ? 'Run locally' : 'Connect'}
          <span className={BRIDGE_LAMP[bridgeStatus]} />
        </button>

        <button
          type="button"
          data-agent-target="share"
          onClick={() => void share()}
          title="Copy the full song when it fits; oversized songs copy the four lanes and warn"
          aria-label="Share song link"
          className={`${GHOST_BTN} inline-flex`}
        >
          {shared !== null ? (
            <Check size={14} strokeWidth={1.75} className="text-live" />
          ) : (
            <Share2 size={14} strokeWidth={1.75} className="text-ink-3" />
          )}
          <span className="hidden sm:inline">
            {shared === 'universal' ? 'Copied' : shared === 'legacy' ? '4 lanes' : 'Share'}
          </span>
        </button>

        <button
          type="button"
          data-agent-target="export"
          onClick={onExport}
          disabled={exporting}
          title="Export the mastered WAV + Remotion beats.json — rendered offline, faster than realtime"
          aria-busy={exporting}
          aria-label="Export master"
          className="pd-btn pd-btn-secondary h-9 shrink-0 px-2.5 sm:px-3.5"
        >
          <Download size={14} strokeWidth={2} />
          <span className="hidden sm:inline">{exporting ? 'Rendering…' : 'Export master'}</span>
        </button>
      </div>

      {connectOpen
        ? createPortal(
            <ConnectAgentModal
              promptText={promptText}
              bridgeStatus={bridgeStatus}
              agentQueue={agentQueue}
              onClose={() => setConnectOpen(false)}
            />,
            document.body,
          )
        : null}
    </section>
  );
}

/**
 * In-key selector. Groups all 96 keys (12 roots × 8 modes) with a compact
 * chromatic root bar, live search, and a viewport-bounded scroll container so
 * the menu never stretches past the bottom of the screen.
 */
function ScaleSelect({
  value,
  onChange,
}: {
  value: ScaleName;
  onChange: (value: ScaleName) => void;
}) {
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const [rootFilter, setRootFilter] = useState<ScaleRoot | 'ALL'>(() => keyRoot(value));
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const allOptions = Object.values(SCALES);
  const current = SCALES[value] ?? allOptions[0];
  const filteredOptions = filterScaleOptions(allOptions, rootFilter, query);

  /** Keep the popup inside the viewport when the trigger sits near the right edge. */
  useLayoutEffect(() => {
    if (!open) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const overflow = rect.left + width - (window.innerWidth - 12);
    setShift(overflow > 0 ? -overflow : 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const activeRoot = keyRoot(value);
    setRootFilter(activeRoot);
    setQuery('');
    const initialList = filterScaleOptions(allOptions, activeRoot, '');
    const idx = initialList.findIndex((entry) => entry.id === value);
    setActive(Math.max(0, idx));

    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    setActive((curr) => {
      if (filteredOptions.length === 0) return 0;
      return Math.min(curr, filteredOptions.length - 1);
    });
  }, [open, filteredOptions.length]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-scale-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const choose = (index: number) => {
    const entry = filteredOptions[index];
    if (!entry) return;
    onChange(entry.id);
    setOpen(false);
  };

  const handleListNavKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredOptions.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + delta + filteredOptions.length) % filteredOptions.length);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      if (!open || filteredOptions.length === 0) return;
      event.preventDefault();
      setActive(event.key === 'Home' ? 0 : filteredOptions.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open) choose(active);
      else setOpen(true);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label="Scale"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="scale-listbox"
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        onKeyDown={(event) => {
          if (event.key === ' ') {
            event.preventDefault();
            if (open) choose(active);
            else setOpen(true);
            return;
          }
          handleListNavKey(event);
        }}
        className={`flex h-7 items-center gap-1 whitespace-nowrap rounded-tag px-1.5 text-sm font-semibold text-ink-1 transition-colors hover:bg-surface-raised ${
          open ? 'bg-surface-raised' : ''
        }`}
      >
        {current.label}
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          className={`shrink-0 text-ink-3 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open ? (
        <div
          className="pd-float absolute top-[calc(100%+8px)] z-50 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden"
          style={{ left: shift }}
        >
          <div className="space-y-2 border-b border-hairline p-2">
            <div className="relative flex items-center">
              <Search size={14} strokeWidth={1.75} className="pointer-events-none absolute left-2.5 text-ink-3" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                onKeyDown={handleListNavKey}
                placeholder="Search key or mode…"
                aria-label="Filter scales"
                className="pd-well h-8 w-full pl-8 pr-8 text-body text-ink-1 placeholder:text-ink-3 focus-visible:border-accent-soft"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setActive(0);
                    searchRef.current?.focus();
                  }}
                  aria-label="Clear scale search"
                  className="absolute right-0.5 flex h-7 w-7 items-center justify-center rounded-tag text-ink-3 transition-colors hover:text-ink-1"
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              ) : null}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between px-0.5">
                <span className="pd-label">Root note</span>
                <button
                  type="button"
                  onClick={() => {
                    setRootFilter('ALL');
                    setQuery('');
                    setActive(0);
                  }}
                  className={`h-6 rounded-tag px-1.5 text-sm transition-colors ${
                    rootFilter === 'ALL' && !query ? 'text-ink-1' : 'text-ink-2 hover:text-ink-1'
                  }`}
                >
                  All <span className="pd-num">{allOptions.length}</span>
                </button>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {KEY_ROOTS.map((root) => {
                  const isActiveRoot = !query && rootFilter === root.id;
                  const isCurrentKeyRoot = keyRoot(value) === root.id;
                  return (
                    <button
                      key={root.id}
                      type="button"
                      onClick={() => {
                        setRootFilter(root.id);
                        setQuery('');
                        const nextList = filterScaleOptions(allOptions, root.id, '');
                        const matchIdx = nextList.findIndex((entry) => entry.id === value);
                        setActive(Math.max(0, matchIdx));
                      }}
                      aria-pressed={isActiveRoot}
                      className={`pd-num h-7 rounded-tag border transition-colors ${
                        isActiveRoot
                          ? 'border-accent-soft bg-surface-raised text-ink-1'
                          : isCurrentKeyRoot
                            ? 'border-hairline bg-surface-raised/60 text-ink-1'
                            : 'border-hairline text-ink-2 hover:bg-surface-raised hover:text-ink-1'
                      }`}
                    >
                      {root.id}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bounded scrollable scale list */}
          <div
            id="scale-listbox"
            ref={listRef}
            role="listbox"
            aria-label="Scale"
            className="deck-scroll max-h-[min(272px,44vh)] overflow-y-auto overscroll-contain p-1.5"
          >
            {filteredOptions.length === 0 ? (
              <p className="px-2.5 py-4 text-center text-sm text-ink-2">
                No matching scales for “{query}”.
              </p>
            ) : (
              filteredOptions.map((entry, index) => {
                const selected = entry.id === value;
                const highlighted = index === active;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    data-scale-index={index}
                    onPointerEnter={() => setActive(index)}
                    onClick={() => choose(index)}
                    className={`flex h-9 w-full items-center gap-2.5 rounded-control px-2 text-left transition-colors ${
                      highlighted
                        ? 'bg-surface-raised'
                        : selected
                          ? 'bg-surface-raised/50'
                          : ''
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        selected ? 'bg-accent-soft' : highlighted ? 'bg-ink-2' : 'bg-ink-3'
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink-1">
                      {entry.label}
                    </span>
                    <span className="pd-num shrink-0 text-ink-3">{entry.rootLabel}</span>
                    {selected ? (
                      <Check size={14} strokeWidth={1.75} className="shrink-0 text-accent-soft" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-hairline px-2.5 py-1.5 text-sm text-ink-3">
            <span>↑↓ browse · Enter select</span>
            <span className="pd-num">
              {filteredOptions.length} shown
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * v0.5 — the Sonic DNA status pill.
 */
function DnaPill({
  accent,
  summary,
  pulse,
  onPreview,
  onSelectSkinVariant,
  onReset,
}: {
  accent: string;
  summary: DnaSummary;
  pulse: number;
  onPreview: (persona: PersonaId | null) => void;
  onSelectSkinVariant?: (variant: SkinVariantId | null) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const activeSkin = SKINS[summary.persona];
  const total = PERSONA_IDS.reduce((sum, persona) => sum + (summary.scores[persona] ?? 0), 0);
  const share = (persona: PersonaId): number =>
    total > 0 ? Math.round(((summary.scores[persona] ?? 0) / total) * 100) : 0;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        data-agent-target="dna"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`Sonic DNA: ${activeSkin.short}, ${summary.confidence}% confidence`}
        title="Sonic DNA — preview or reset the studio persona"
        className={`${FIELD_BTN} text-ink-1`}
      >
        <Flame size={14} strokeWidth={1.75} className="shrink-0 text-accent-soft" />
        <span className="hidden lg:inline">{activeSkin.short}</span>
        <span className="lg:hidden">DNA</span>
        <span className="pd-num text-ink-1">{summary.confidence}%</span>
        <span
          key={pulse}
          aria-hidden
          className="dna-pulse h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: accent }}
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Sonic DNA profile"
          className="pd-float absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-10rem)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain p-4"
        >
          <div className="flex items-baseline gap-2">
            <p className="pd-label">Sonic DNA</p>
            <span className="pd-num-lg ml-auto text-ink-1">{summary.confidence}%</span>
          </div>
          <p className="pd-head mt-1">{activeSkin.short}</p>
          <p className="pd-hint mt-0.5">{activeSkin.chassis}</p>

          <div className="mt-3 space-y-2">
            {PERSONA_IDS.map((persona) => {
              const skin = SKINS[persona];
              const value = share(persona);
              const dominant = persona === summary.persona;
              return (
                <div key={persona}>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: skin.accent, opacity: dominant ? 1 : 0.4 }}
                    />
                    <span className={`text-sm ${dominant ? 'font-semibold text-ink-1' : 'text-ink-2'}`}>
                      {skin.name}
                    </span>
                    <span className="pd-num ml-auto text-ink-1">{value}%</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-well">
                    <div
                      className="h-full rounded-full bg-surface-raised"
                      style={{
                        width: `${Math.max(2, value)}%`,
                        background: dominant ? skin.accent : 'var(--surface-line-strong)',
                        transition: 'width 500ms var(--ease-settle)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <p className="pd-label mt-4">Preview studio</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onPreview(null)}
              aria-pressed={!summary.previewing}
              className={`pd-btn pd-btn-secondary h-8 text-sm ${
                !summary.previewing ? 'border-accent-soft text-ink-1' : 'text-ink-2'
              }`}
            >
              Auto · DNA
            </button>
            {PERSONA_IDS.map((persona) => {
              const skin = SKINS[persona];
              const selected = summary.previewing && summary.skin === persona;
              return (
                <button
                  key={persona}
                  type="button"
                  onClick={() => onPreview(persona)}
                  aria-pressed={selected}
                  className={`pd-btn pd-btn-secondary h-8 text-sm ${
                    selected ? 'border-accent-soft text-ink-1' : 'text-ink-2'
                  }`}
                >
                  {persona === 'lofi' ? 'Lo-Fi' : skin.name.split(' ')[0]}
                </button>
              );
            })}
          </div>

          {skinVariantsForPersona(summary.skin).length > 0 && onSelectSkinVariant ? (
            <>
              <p className="pd-label mt-4">Finish · {SKINS[summary.skin].name}</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectSkinVariant(null)}
                  aria-pressed={!summary.skinVariant}
                  className={`pd-btn pd-btn-secondary h-8 text-sm ${
                    !summary.skinVariant ? 'border-accent-soft text-ink-1' : 'text-ink-2'
                  }`}
                >
                  Standard
                </button>
                {skinVariantsForPersona(summary.skin).map((variant) => {
                  const selected = summary.skinVariant === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => onSelectSkinVariant(selected ? null : variant.id)}
                      aria-pressed={selected}
                      title={variant.chassis}
                      className={`pd-btn pd-btn-secondary h-8 text-sm ${
                        selected ? 'border-accent-soft text-ink-1' : 'text-ink-2'
                      }`}
                    >
                      <span
                        aria-hidden
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: variant.accent }}
                      />
                      {variant.name}
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}

          <div className="mt-3 flex items-center gap-2 border-t border-hairline pt-2.5">
            <p className="text-sm text-ink-3">
              <span className="pd-num text-ink-2">{summary.keeps}</span> keeps ·{' '}
              <span className="pd-num text-ink-2">{summary.gravityBpm ?? '—'}</span> BPM
            </p>
            <button
              type="button"
              onClick={onReset}
              className="pd-btn pd-btn-ghost ml-auto h-7 px-2 text-sm"
            >
              <RotateCcw size={14} strokeWidth={1.75} />
              Reset DNA
            </button>
          </div>

          <p className="pd-hint mt-2">
            Learns from held tempo, macro positions, and Keep actions. Saved on this device.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ConnectAgentModal({
  promptText,
  bridgeStatus,
  agentQueue,
  onClose,
}: {
  promptText: string;
  bridgeStatus: BridgeStatus;
  agentQueue: number;
  onClose: () => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copiedTimer = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const hosted = bridgeStatus === 'hosted';

  useModalFocusTrap(true, dialogRef);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <div
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Connect an agent to PulseDeck"
        onClick={(event) => event.stopPropagation()}
        className="pd-float max-h-[86vh] w-full max-w-xl overflow-y-auto overscroll-contain p-5"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-card border border-hairline bg-surface-raised text-accent-soft">
            {hosted ? <Terminal size={18} strokeWidth={1.75} /> : <Plug size={18} strokeWidth={1.75} />}
          </span>
          <div className="min-w-0">
            <p className="pd-label">Local agent bridge</p>
            <h2 className="pd-head mt-0.5">{hosted ? 'Run the studio locally' : 'Connect an agent'}</h2>
            <p className="pd-hint mt-0.5">
              {hosted ? 'Static host · no middleware here' : 'Same project state as the Ghost Producer'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pd-btn pd-btn-ghost ml-auto h-8 w-8 shrink-0 p-0"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="pd-well mt-4 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className={BRIDGE_LAMP[bridgeStatus]} />
            <span className="text-sm text-ink-2">
              {hosted ? 'No terminal bridge on this host' : BRIDGE_LABEL[bridgeStatus]}
            </span>
            {agentQueue > 0 ? (
              <span className="pd-num ml-auto shrink-0 text-warn">
                {agentQueue} queued
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="pd-num min-w-0 flex-1 truncate text-ink-1">
              {hosted ? 'npm install && npm run dev' : 'http://localhost:4400/agent'}
            </code>
            <button
              type="button"
              onClick={() =>
                void copyText(
                  hosted ? 'npm install && npm run dev' : 'http://localhost:4400/agent',
                  'endpoint',
                )
              }
              aria-label="Copy endpoint"
              title="Copy endpoint"
              className="pd-btn pd-btn-secondary h-7 shrink-0 px-2.5 text-sm"
            >
              {copiedKey === 'endpoint' ? <Check size={14} strokeWidth={1.75} /> : <Copy size={14} strokeWidth={1.75} />}
              {copiedKey === 'endpoint' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {hosted ? (
          <div className="mt-4 rounded-card border border-hairline bg-surface-raised p-3.5">
            <p className="text-sm font-semibold text-accent-soft">Hosted build · browser only</p>
            <p className="pd-body mt-1.5 text-ink-1">
              This static site has no local middleware, so nothing here is an error: use Demo agent
              to run the exact same dispatcher and Ghost Cursor with zero backend.
            </p>
            <p className="pd-label mt-3">Run locally for terminal agents</p>
            <code className="pd-num mt-1.5 block select-all rounded-control border border-hairline bg-surface-well px-3 py-2 text-ink-1">
              npm install && npm run dev
            </code>
            <p className="pd-hint mt-1.5">
              Then open http://localhost:4400/agent and curl the handbook.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center gap-2">
              <p className="pd-label">Prompt for your agent</p>
              <span className="h-px flex-1 bg-hairline" />
            </div>
            <div className="pd-well mt-2 p-3">
              <p className="pd-num select-all break-words leading-relaxed text-ink-1">{promptText}</p>
              <button
                type="button"
                onClick={() => void copyText(promptText, 'prompt')}
                className="pd-btn pd-btn-secondary mt-2.5 w-full text-sm"
              >
                {copiedKey === 'prompt' ? <Check size={14} strokeWidth={1.75} /> : <Copy size={14} strokeWidth={1.75} />}
                {copiedKey === 'prompt' ? 'Copied prompt' : 'Copy prompt'}
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <p className="pd-label">HTTP endpoints</p>
              <span className="h-px flex-1 bg-hairline" />
            </div>
            <ul className="mt-2 space-y-2">
              {[
                {
                  method: 'GET',
                  label: 'Handbook',
                  command: 'curl -s http://localhost:4400/agent',
                },
                {
                  method: 'GET',
                  label: 'Live stream',
                  command: 'curl -s http://localhost:4400/agent/stream',
                },
                {
                  method: 'POST',
                  label: 'Send an action',
                  command:
                    `curl -s -X POST http://localhost:4400/agent/action -H 'content-type: application/json' -d '{"type":"lay_bassline","degrees":[0,-1,3,0]}'`,
                },
              ].map((entry) => (
                <li key={entry.label} className="rounded-card border border-hairline bg-surface-raised px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`pd-num rounded-tag border px-1.5 py-0.5 text-ink-2 ${
                        entry.method === 'POST' ? 'border-accent-soft text-accent-soft' : 'border-hairline'
                      }`}
                    >
                      {entry.method}
                    </span>
                    <span className="text-body font-medium text-ink-1">{entry.label}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(entry.command, entry.label)}
                      aria-label={`Copy ${entry.label} command`}
                      title="Copy command"
                      className="pd-btn pd-btn-ghost ml-auto h-7 w-7 p-0"
                    >
                      {copiedKey === entry.label ? <Check size={14} strokeWidth={1.75} /> : <Copy size={14} strokeWidth={1.75} />}
                    </button>
                  </div>
                  <code className="pd-num mt-1.5 block select-all whitespace-pre-wrap leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
                    {entry.command}
                  </code>
                </li>
              ))}
            </ul>
          </>
        )}

        <ul className="mt-4 space-y-1 border-t border-hairline pt-3 text-sm text-ink-2">
          <li>· GET /agent returns the live studio, your Sonic DNA, and the action spec.</li>
          <li>· Every POST is applied on screen by the Ghost Producer within a second.</li>
          <li>· No terminal? Close this dialog and click Demo agent — same dispatcher.</li>
        </ul>
      </div>
    </div>
  );
}
