import { useEffect, useRef, useState } from 'react';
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
  Volume2,
  VolumeX,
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

const BRIDGE_COLOR: Record<BridgeStatus, string> = {
  connecting: '#a1a1aa',
  online: '#4ade80',
  offline: '#71717a',
  hosted: '#71717a',
};

const clampBpm = (bpm: number): number => Math.min(200, Math.max(60, Math.round(bpm)));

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
  uiSounds,
  onToggleUiSounds,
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
      className="deck-skin deck-panel relative z-30 rounded-2xl border border-white/[0.08] bg-deck-900/90 px-3 py-2 backdrop-blur-xl sm:px-3.5"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        {/* Group 1: Transport & Musical Clock */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-agent-target="transport"
            onClick={onToggleTransport}
            aria-label={playing ? 'Pause' : 'Play'}
            aria-pressed={playing}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-150"
            style={{
              borderColor: playing ? accent : `${accent}99`,
              background: playing ? accent : `${accent}1c`,
              color: playing ? '#0b0c10' : accent,
              boxShadow: playing ? `0 0 24px -6px ${accent}` : `0 2px 10px -4px ${accent}55`,
            }}
          >
            {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="translate-x-px" />}
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!playing}
            aria-label="Stop"
            title="Stop playback"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.02] text-muted transition-colors enabled:hover:border-white/25 enabled:hover:bg-white/[0.06] enabled:hover:text-ink disabled:opacity-35"
          >
            <Square size={11} fill="currentColor" />
          </button>

          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-deck-950/70 p-0.5">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Tempo"
              aria-valuemin={60}
              aria-valuemax={200}
              aria-valuenow={bpm}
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
              className="flex cursor-ns-resize touch-none select-none items-baseline gap-1 rounded-lg px-2 py-1 outline-none transition-colors hover:bg-white/[0.04]"
              title="Drag up/down to scrub tempo"
            >
              <span className="font-mono text-[16px] font-semibold leading-none tabular-nums text-ink">
                {bpm}
              </span>
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
                BPM
              </span>
            </div>
            <button
              type="button"
              onClick={tap}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:bg-white/[0.07] hover:text-ink"
              title="Tap four times to set the tempo"
            >
              Tap
            </button>
          </div>

          <div
            aria-label="Time signature"
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-deck-950/70 px-2.5 py-1.5"
            title={`Time signature ${meter} — ${stepsPerBar(meter)} sixteenth-note steps per bar`}
          >
            <span className="text-[11px] font-medium text-muted">Meter</span>
            <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">{meter}</span>
          </div>

          <ScaleSelect value={scale} onChange={onScaleChange} accent={accent} />
        </div>

        <span aria-hidden className="hidden h-6 w-px bg-white/[0.08] 2xl:block" />

        {/* Group 2: Quick Starter Decks */}
        <div className="flex items-center gap-0.5 rounded-xl border border-white/10 bg-deck-950/70 p-0.5">
          {presets.map((preset, index) => {
            const selected = index === presetIndex;
            return (
              <button
                key={preset.title}
                type="button"
                onClick={() => onSelectPreset(index)}
                aria-pressed={selected}
                title={preset.title}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11.5px] font-medium transition-colors ${
                  selected
                    ? 'bg-white/12 text-white shadow-sm'
                    : 'text-muted hover:bg-white/[0.04] hover:text-ink'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    background: preset.accent,
                    opacity: selected ? 1 : 0.5,
                    boxShadow: selected ? `0 0 8px ${preset.accent}` : undefined,
                  }}
                />
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Group 3: DNA, Agent, Share & Primary Export */}
        <div className="flex flex-wrap items-center gap-1.5 xl:ml-auto">
          <span
            title={`Audio engine: ${engineState}`}
            className="hidden items-center gap-1.5 px-1 text-[11px] font-medium text-muted 2xl:flex"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background:
                  engineState === 'running'
                    ? 'var(--color-ok)'
                    : engineState === 'uninitialized'
                      ? 'rgba(255,255,255,0.25)'
                      : 'var(--color-warn)',
              }}
            />
            {engineState === 'running' ? 'Live' : engineState === 'suspended' ? 'Idle' : 'Standby'}
          </span>

          <DnaPill
            accent={accent}
            summary={dna}
            pulse={dnaPulse}
            onPreview={onPreviewDna}
            onSelectSkinVariant={onSelectSkinVariant}
            onReset={onResetDna}
          />

          <button
            type="button"
            data-agent-target="demo"
            onClick={onRunDemo}
            disabled={demoRunning}
            title="Run the built-in Ghost Producer demo — no terminal needed, works hosted"
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-[11.5px] font-medium transition-colors disabled:cursor-wait"
            style={{
              borderColor: demoRunning || hosted ? `${accent}88` : 'rgba(255,255,255,0.12)',
              background: demoRunning ? `${accent}24` : hosted ? `${accent}14` : 'rgba(255,255,255,0.03)',
              color: demoRunning || hosted ? accent : 'var(--color-ink)',
            }}
          >
            <Zap size={12} />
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
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/12 bg-white/[0.03] px-2 text-[11.5px] font-medium text-muted transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-ink"
          >
            {hosted ? <Terminal size={12} /> : <Plug size={12} />}
            {hosted ? 'Run locally' : 'Connect'}
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: BRIDGE_COLOR[bridgeStatus],
                boxShadow: bridgeStatus === 'online' ? `0 0 7px ${BRIDGE_COLOR.online}` : undefined,
              }}
            />
          </button>

          <button
            type="button"
            data-agent-target="share"
            onClick={() => void share()}
            title="Copy the full song when it fits; oversized songs copy the four lanes and warn"
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-[11.5px] font-medium transition-colors"
            style={{
              borderColor: shared !== null ? `${accent}88` : 'rgba(255,255,255,0.12)',
              background: shared !== null ? `${accent}18` : 'rgba(255,255,255,0.03)',
              color: shared !== null ? accent : 'var(--color-ink)',
            }}
          >
            {shared !== null ? <Check size={12} /> : <Share2 size={12} />}
            {shared === 'universal' ? 'Full link' : shared === 'legacy' ? '4 lanes' : 'Share'}
          </button>

          <button
            type="button"
            data-agent-target="ui-sound"
            onClick={onToggleUiSounds}
            aria-pressed={uiSounds}
            aria-label={uiSounds ? 'Mute interface clicks' : 'Enable interface clicks'}
            title={uiSounds ? 'Interface clicks on' : 'Interface clicks muted'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors"
            style={{
              borderColor: uiSounds ? `${accent}66` : 'rgba(255,255,255,0.12)',
              background: uiSounds ? `${accent}16` : 'rgba(255,255,255,0.03)',
              color: uiSounds ? accent : 'var(--color-muted)',
            }}
          >
            {uiSounds ? <Volume2 size={12} /> : <VolumeX size={12} />}
          </button>

          <button
            type="button"
            data-agent-target="export"
            onClick={onExport}
            disabled={exporting}
            title="Export the mastered WAV + Remotion beats.json — rendered offline, faster than realtime"
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[11.5px] font-semibold transition-all disabled:cursor-wait"
            style={{
              borderColor: `${accent}88`,
              background: exporting ? `${accent}26` : `${accent}1c`,
              color: '#ffffff',
              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.12)`,
            }}
          >
            <Download size={12} style={{ color: accent }} />
            {exporting ? 'Rendering' : 'Export master'}
          </button>
        </div>
      </div>

      {connectOpen
        ? createPortal(
            <ConnectAgentModal
              accent={accent}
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
  accent,
}: {
  value: ScaleName;
  onChange: (value: ScaleName) => void;
  accent: string;
}) {
  const [open, setOpen] = useState(false);
  const [rootFilter, setRootFilter] = useState<ScaleRoot | 'ALL'>(() => keyRoot(value));
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const allOptions = Object.values(SCALES);
  const current = SCALES[value] ?? allOptions[0];
  const filteredOptions = filterScaleOptions(allOptions, rootFilter, query);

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
        className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 outline-none transition-colors"
        style={{
          borderColor: open ? `${accent}99` : 'rgba(255,255,255,0.1)',
          background: open ? `${accent}14` : 'rgba(12,13,17,0.7)',
          boxShadow: open ? `0 0 0 1px ${accent}33` : undefined,
        }}
      >
        <span className="text-[11px] font-medium text-muted">Key</span>
        <span className="text-[12px] font-semibold text-ink">{current.label}</span>
        <ChevronDown
          size={13}
          className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <div
          className="absolute left-0 top-[calc(100%+6px)] z-50 flex w-[316px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border border-white/12 bg-deck-900/98 shadow-2xl backdrop-blur-xl"
          style={{ boxShadow: `0 26px 70px -34px ${accent}` }}
        >
          {/* Sticky Search + Chromatic Root Filter */}
          <div className="space-y-2 border-b border-white/[0.08] p-2">
            <div className="relative flex items-center">
              <Search size={12} className="pointer-events-none absolute left-2.5 text-muted" />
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
                className="w-full rounded-lg border border-white/10 bg-deck-950/90 py-1.5 pl-7 pr-7 text-[11px] text-ink placeholder:text-muted/70 outline-none focus:border-white/25"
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
                  className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-muted hover:text-ink"
                >
                  <X size={11} />
                </button>
              ) : null}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between px-0.5">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                  Root note
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRootFilter('ALL');
                    setQuery('');
                    setActive(0);
                  }}
                  className="rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors"
                  style={{
                    color: rootFilter === 'ALL' && !query ? accent : 'var(--color-muted)',
                    background:
                      rootFilter === 'ALL' && !query ? `${accent}1c` : 'rgba(255,255,255,0.04)',
                  }}
                >
                  All ({allOptions.length})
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
                      className="rounded-md border py-1 font-mono text-[11px] font-semibold transition-colors"
                      style={{
                        borderColor: isActiveRoot
                          ? `${accent}aa`
                          : isCurrentKeyRoot
                            ? `${accent}44`
                            : 'rgba(255,255,255,0.08)',
                        background: isActiveRoot ? `${accent}20` : 'rgba(255,255,255,0.03)',
                        color: isActiveRoot ? '#ffffff' : 'var(--color-ink)',
                      }}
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
            className="max-h-[min(272px,44vh)] overflow-y-auto overscroll-contain p-1.5"
          >
            {filteredOptions.length === 0 ? (
              <p className="px-2.5 py-4 text-center text-[11px] text-muted">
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
                    className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors"
                    style={{
                      background: highlighted
                        ? 'rgba(255,255,255,0.07)'
                        : selected
                          ? `${accent}12`
                          : undefined,
                    }}
                  >
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        background: selected
                          ? accent
                          : highlighted
                            ? '#a1a1aa'
                            : 'rgba(255,255,255,0.2)',
                        boxShadow: selected ? `0 0 6px ${accent}` : undefined,
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="text-[12px] font-semibold text-ink">{entry.label}</span>
                        <span className="font-mono text-[10px] text-muted">
                          root {entry.rootLabel}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                        {entry.character}
                      </span>
                    </span>
                    {selected ? (
                      <Check size={13} className="mt-0.5 shrink-0" style={{ color: accent }} />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.08] px-2.5 py-1.5 font-mono text-[10px] text-muted">
            <span>↑↓ browse · Enter select</span>
            <span>{filteredOptions.length} shown</span>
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
        className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-[11.5px] font-medium transition-colors"
        style={{ borderColor: `${accent}55`, background: `${accent}14`, color: accent }}
      >
        <Flame size={12} className="shrink-0" />
        <span className="hidden sm:inline">{activeSkin.short}</span>
        <span className="sm:hidden">DNA</span>
        <span className="font-mono text-[11px] tabular-nums">{summary.confidence}%</span>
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
          className="absolute left-0 top-full z-50 mt-2 max-h-[calc(100dvh-10rem)] w-[296px] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-white/12 bg-deck-900 p-4 shadow-2xl sm:left-auto sm:right-0"
          style={{ boxShadow: `0 26px 70px -40px ${accent}` }}
        >
          <div className="flex items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Sonic DNA</p>
            <span
              className="ml-auto font-mono text-[12px] font-semibold tabular-nums"
              style={{ color: accent }}
            >
              {summary.confidence}%
            </span>
          </div>
          <p className="mt-1 text-[14px] font-semibold text-ink">{activeSkin.short}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{activeSkin.chassis}</p>

          <div className="mt-3 space-y-2">
            {PERSONA_IDS.map((persona) => {
              const skin = SKINS[persona];
              const value = share(persona);
              const dominant = persona === summary.persona;
              return (
                <div key={persona}>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: skin.accent, opacity: dominant ? 1 : 0.45 }}
                    />
                    <span className={`text-[12px] ${dominant ? 'font-medium text-ink' : 'text-muted'}`}>
                      {skin.name}
                    </span>
                    <span className="ml-auto font-mono text-[11px] tabular-nums text-muted">
                      {value}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(2, value)}%`,
                        background: skin.accent,
                        transition: 'width 500ms ease',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Preview studio
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onPreview(null)}
              aria-pressed={!summary.previewing}
              className="rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
              style={{
                borderColor: summary.previewing ? 'rgba(255,255,255,0.12)' : `${accent}88`,
                background: summary.previewing ? 'transparent' : `${accent}1c`,
                color: summary.previewing ? 'var(--color-muted)' : '#ffffff',
              }}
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
                  className="rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
                  style={{
                    borderColor: selected ? `${skin.accent}88` : 'rgba(255,255,255,0.12)',
                    background: selected ? `${skin.accent}1c` : 'transparent',
                    color: selected ? '#ffffff' : 'var(--color-muted)',
                  }}
                >
                  {persona === 'lofi' ? 'Lo-Fi' : skin.name.split(' ')[0]}
                </button>
              );
            })}
          </div>

          {skinVariantsForPersona(summary.skin).length > 0 && onSelectSkinVariant ? (
            <>
              <p className="mt-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                Finish · {SKINS[summary.skin].name}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectSkinVariant(null)}
                  aria-pressed={!summary.skinVariant}
                  className="rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
                  style={{
                    borderColor: !summary.skinVariant ? `${accent}88` : 'rgba(255,255,255,0.12)',
                    background: !summary.skinVariant ? `${accent}1c` : 'transparent',
                    color: !summary.skinVariant ? '#ffffff' : 'var(--color-muted)',
                  }}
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
                      className="flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
                      style={{
                        borderColor: selected ? `${variant.accent}88` : 'rgba(255,255,255,0.12)',
                        background: selected ? `${variant.accent}1c` : 'transparent',
                        color: selected ? '#ffffff' : 'var(--color-muted)',
                      }}
                    >
                      <span
                        aria-hidden
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: variant.accent }}
                      />
                      {variant.name}
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}

          <div className="mt-3 flex items-center gap-2 border-t border-white/[0.08] pt-3">
            <p className="font-mono text-[11px] text-muted">
              {summary.keeps} keeps · {summary.gravityBpm ?? '—'} BPM
            </p>
            <button
              type="button"
              onClick={onReset}
              className="ml-auto flex items-center gap-1 rounded-lg border border-white/12 px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
            >
              <RotateCcw size={11} />
              Reset DNA
            </button>
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Learns from held tempo, macro positions, and Keep actions. Saved on this device.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ConnectAgentModal({
  accent,
  promptText,
  bridgeStatus,
  agentQueue,
  onClose,
}: {
  accent: string;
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
        className="max-h-[86vh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-white/12 bg-deck-900 p-5 shadow-2xl"
        style={{ boxShadow: `0 30px 90px -40px ${accent}` }}
      >
        <div className="flex items-start gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
            style={{ borderColor: `${accent}55`, background: `${accent}16`, color: accent }}
          >
            {hosted ? <Terminal size={16} /> : <Plug size={16} />}
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Local agent bridge
            </p>
            <h2 className="mt-0.5 text-[16px] font-bold text-ink">
              {hosted ? 'Run the studio locally' : 'Connect an agent'}
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              {hosted ? 'Static host · no middleware here' : 'Same project state as the Ghost Producer'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-muted transition-colors hover:border-white/25 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-white/10 bg-deck-950/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                background: BRIDGE_COLOR[bridgeStatus],
                boxShadow: bridgeStatus === 'online' ? `0 0 8px ${BRIDGE_COLOR.online}` : undefined,
              }}
            />
            <span className="text-[11px] font-medium text-muted">
              {hosted ? 'No terminal bridge on this host' : BRIDGE_LABEL[bridgeStatus]}
            </span>
            {agentQueue > 0 ? (
              <span className="ml-auto shrink-0 font-mono text-[11px] text-amber-300">
                {agentQueue} queued
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">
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
              className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/12 px-2.5 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink"
            >
              {copiedKey === 'endpoint' ? <Check size={11} /> : <Copy size={11} />}
              {copiedKey === 'endpoint' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {hosted ? (
          <div
            className="mt-4 rounded-xl border p-3.5"
            style={{ borderColor: `${accent}44`, background: `${accent}10` }}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: accent }}>
              Hosted build · browser only
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink">
              This static site has no local middleware, so nothing here is an error: use Demo agent
              to run the exact same dispatcher and Ghost Cursor with zero backend.
            </p>
            <p className="mt-3 text-[11px] font-medium text-muted">Run locally for terminal agents</p>
            <code className="mt-1.5 block select-all rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-ink">
              npm install && npm run dev
            </code>
            <p className="mt-1.5 text-[11px] text-muted">
              Then open http://localhost:4400/agent and curl the handbook.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Prompt for your agent
              </p>
              <span className="h-px flex-1 bg-white/[0.08]" />
            </div>
            <div className="mt-2 rounded-xl border border-white/10 bg-deck-950/70 p-3">
              <p className="select-all break-words font-mono text-[12px] leading-relaxed text-ink">
                {promptText}
              </p>
              <button
                type="button"
                onClick={() => void copyText(promptText, 'prompt')}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] font-semibold transition-colors"
                style={{ borderColor: `${accent}66`, color: accent, background: `${accent}12` }}
              >
                {copiedKey === 'prompt' ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === 'prompt' ? 'Copied prompt' : 'Copy prompt'}
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                HTTP endpoints
              </p>
              <span className="h-px flex-1 bg-white/[0.08]" />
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
                <li
                  key={entry.label}
                  className="rounded-xl border border-white/[0.08] bg-deck-950/70 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                      style={{
                        borderColor:
                          entry.method === 'POST' ? `${accent}66` : 'rgba(255,255,255,0.16)',
                        color: entry.method === 'POST' ? accent : 'var(--color-muted)',
                        background: entry.method === 'POST' ? `${accent}14` : undefined,
                      }}
                    >
                      {entry.method}
                    </span>
                    <span className="text-[12px] font-medium text-ink">{entry.label}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(entry.command, entry.label)}
                      aria-label={`Copy ${entry.label} command`}
                      title="Copy command"
                      className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 text-muted transition-colors hover:border-white/25 hover:text-ink"
                    >
                      {copiedKey === entry.label ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                  <code className="mt-1.5 block select-all whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-muted [overflow-wrap:anywhere]">
                    {entry.command}
                  </code>
                </li>
              ))}
            </ul>
          </>
        )}

        <ul className="mt-4 space-y-1 border-t border-white/[0.08] pt-3 text-[12px] leading-relaxed text-muted">
          <li>· GET /agent returns the live studio, your Sonic DNA, and the action spec.</li>
          <li>· Every POST is applied on screen by the Ghost Producer within a second.</li>
          <li>· No terminal? Close this dialog and click Demo agent — same dispatcher.</li>
        </ul>
      </div>
    </div>
  );
}
