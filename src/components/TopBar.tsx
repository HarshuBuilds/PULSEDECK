import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Share2,
  Square,
  Terminal,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { PERSONA_IDS, SKINS } from '../dna/sonicDna';
import { SCALES } from '../music/scales';
import type { PersonaId, ScaleName } from '../types/studio';
import { stepsPerBar, type TimeSignature } from '../types/universal';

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
  /** Bumped on every 🔥 Keep so the pill pulses. */
  dnaPulse: number;
  onPreviewDna: (persona: PersonaId | null) => void;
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
    <header className="deck-skin deck-panel z-30 rounded-2xl border border-white/5 bg-deck-900/85 px-3 py-2.5 backdrop-blur-xl sm:sticky sm:top-[var(--app-header-h,64px)] sm:px-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <button
            type="button"
            data-agent-target="transport"
            onClick={onToggleTransport}
            aria-label={playing ? 'Pause' : 'Play'}
            aria-pressed={playing}
            className="flex h-11 w-11 items-center justify-center rounded-full border transition-colors"
            style={{
              borderColor: `${accent}88`,
              background: playing ? `${accent}22` : 'rgba(255,255,255,0.03)',
              color: accent,
              boxShadow: playing ? `0 0 30px -10px ${accent}` : undefined,
            }}
          >
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!playing}
            aria-label="Stop"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-500 transition-colors enabled:hover:border-white/25 enabled:hover:text-zinc-300 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Square size={11} />
          </button>

          <div className="flex items-stretch gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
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
              className="cursor-ns-resize touch-none select-none rounded-lg px-2 py-0.5 outline-none"
              title="Drag up/down to scrub tempo"
            >
              <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-zinc-500">Tempo</p>
              <p className="flex items-baseline gap-1">
                <span className="text-xl font-semibold tabular-nums text-zinc-100">{bpm}</span>
                <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-zinc-500">bpm</span>
              </p>
            </div>
            <button
              type="button"
              onClick={tap}
              className="self-center rounded-lg border border-white/10 px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.16em] text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-200"
              title="Tap four times to set the tempo"
            >
              Tap
            </button>
          </div>

          <div
            aria-label="Time signature"
            className="flex flex-col justify-center rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5"
            title={`Time signature ${meter} — ${stepsPerBar(meter)} sixteenth-note steps per bar`}
          >
            <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-zinc-500">
              Signature
            </span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-200">{meter}</span>
          </div>

          <ScaleSelect value={scale} onChange={onScaleChange} accent={accent} />

          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
            {presets.map((preset, index) => {
              const selected = index === presetIndex;
              return (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => onSelectPreset(index)}
                  aria-pressed={selected}
                  title={preset.title}
                  className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors ${
                    selected ? 'bg-white/10 text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      background: preset.accent,
                      opacity: selected ? 1 : 0.45,
                      boxShadow: selected ? `0 0 8px ${preset.accent}` : undefined,
                    }}
                  />
                  {preset.label}
                </button>
              );
            })}
          </div>

          <span
            title={`Audio engine: ${engineState}`}
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] text-muted"
          >
            <span
              className="h-1 w-1 rounded-full"
              style={{
                background:
                  engineState === 'running'
                    ? 'var(--color-ok)'
                    : engineState === 'uninitialized'
                      ? 'rgba(255,255,255,0.2)'
                      : 'var(--color-warn)',
              }}
            />
            {engineState === 'running' ? 'Engine live' : engineState === 'suspended' ? 'Engine idle' : 'Engine off'}
          </span>

          <div className="flex flex-wrap items-center gap-1">
            <DnaPill
              accent={accent}
              summary={dna}
              pulse={dnaPulse}
              onPreview={onPreviewDna}
              onReset={onResetDna}
            />

            <button
              type="button"
              data-agent-target="export"
              onClick={onExport}
              disabled={exporting}
              title="Export the mastered WAV + Remotion beats.json — rendered offline, faster than realtime"
              className="flex items-center gap-1 rounded-lg border px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors disabled:cursor-wait"
              style={{
                borderColor: exporting ? `${accent}88` : 'rgba(255,255,255,0.1)',
                background: exporting ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                color: exporting ? accent : '#d4d4d8',
              }}
            >
              <Download size={11} />
              {exporting ? 'Rendering' : 'Export master'}
            </button>

            <button
              type="button"
              data-agent-target="share"
              onClick={() => void share()}
              title="Copy the full song when it fits; oversized songs copy the four lanes and warn"
              className="flex items-center gap-1 rounded-lg border px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors"
              style={{
                borderColor: shared !== null ? `${accent}88` : 'rgba(255,255,255,0.1)',
                background: shared !== null ? `${accent}14` : 'rgba(255,255,255,0.03)',
                color: shared !== null ? accent : '#a1a1aa',
              }}
            >
              {shared !== null ? <Check size={11} /> : <Share2 size={11} />}
              {shared === 'universal' ? 'Full link' : shared === 'legacy' ? '4 lanes' : 'Share'}
            </button>

            <button
              type="button"
              data-agent-target="ui-sound"
              onClick={onToggleUiSounds}
              aria-pressed={uiSounds}
              aria-label={uiSounds ? 'Mute interface clicks' : 'Enable interface clicks'}
              title={uiSounds ? 'Interface clicks on' : 'Interface clicks muted'}
              className="flex h-[26px] w-[26px] items-center justify-center rounded-lg border transition-colors"
              style={{
                borderColor: uiSounds ? `${accent}66` : 'rgba(255,255,255,0.1)',
                background: uiSounds ? `${accent}14` : 'rgba(255,255,255,0.03)',
                color: uiSounds ? accent : '#71717a',
              }}
            >
              {uiSounds ? <Volume2 size={11} /> : <VolumeX size={11} />}
            </button>

            <button
              type="button"
              data-agent-target="demo"
              onClick={onRunDemo}
              disabled={demoRunning}
              title="Run the built-in Ghost Producer demo — no terminal needed, works hosted"
              className="flex items-center gap-1 rounded-lg border px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors disabled:cursor-wait"
              style={{
                borderColor: demoRunning || hosted ? `${accent}88` : 'rgba(255,255,255,0.1)',
                background: demoRunning ? `${accent}22` : hosted ? `${accent}14` : 'rgba(255,255,255,0.03)',
                color: demoRunning || hosted ? accent : '#a1a1aa',
                boxShadow: demoRunning ? `0 0 26px -14px ${accent}` : undefined,
              }}
            >
              <Zap size={11} />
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
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-200"
            >
              {hosted ? <Terminal size={11} /> : <Plug size={11} />}
              {hosted ? 'Run locally' : 'Connect'}
              <span
                className="h-1 w-1 rounded-full"
                style={{
                  background: BRIDGE_COLOR[bridgeStatus],
                  boxShadow: bridgeStatus === 'online' ? `0 0 7px ${BRIDGE_COLOR.online}` : undefined,
                }}
              />
            </button>
          </div>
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
    </header>
  );
}

/**
 * In-key selector. Replaces the browser's native `<select>` with a deck-styled
 * listbox so the menu matches the hardware shell and can explain each scale.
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
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const options = Object.values(SCALES);
  const current = SCALES[value] ?? options[0];
  const currentIndex = Math.max(
    0,
    options.findIndex((entry) => entry.id === value),
  );

  useEffect(() => {
    if (!open) return;
    setActive(currentIndex);
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open, currentIndex]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-scale-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const choose = (index: number) => {
    const entry = options[index];
    if (!entry) return;
    onChange(entry.id);
    setOpen(false);
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + delta + options.length) % options.length);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      if (!open) return;
      event.preventDefault();
      setActive(event.key === 'Home' ? 0 : options.length - 1);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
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
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKeyDown}
        className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5 outline-none transition-colors"
        style={{
          borderColor: open ? `${accent}99` : 'rgba(255,255,255,0.1)',
          background: open ? `${accent}12` : 'rgba(255,255,255,0.03)',
          boxShadow: open ? `0 0 0 1px ${accent}33` : undefined,
        }}
      >
        <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-zinc-500">
          Key
        </span>
        <span className="text-[11px] tracking-[0.04em] text-zinc-200">{current.label}</span>
        <ChevronDown
          size={11}
          className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <div
          id="scale-listbox"
          ref={listRef}
          role="listbox"
          aria-label="Scale"
          className="absolute left-0 top-[calc(100%+6px)] z-50 w-[286px] overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0e]/[0.98] p-1 shadow-2xl backdrop-blur-xl"
          style={{ boxShadow: `0 26px 70px -34px ${accent}` }}
        >
          {options.map((entry, index) => {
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
                className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors"
                style={{ background: highlighted ? 'rgba(255,255,255,0.055)' : undefined }}
              >
                <span
                  className="mt-[5px] h-1 w-1 shrink-0 rounded-full"
                  style={{
                    background: selected
                      ? accent
                      : highlighted
                        ? '#8b8b94'
                        : 'rgba(255,255,255,0.18)',
                    boxShadow: selected ? `0 0 7px ${accent}` : undefined,
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5">
                    <span className="text-[10px] tracking-[0.04em] text-zinc-100">
                      {entry.label}
                    </span>
                    <span className="font-mono text-[7px] uppercase tracking-[0.1em] text-zinc-600">
                      root {entry.rootLabel}
                    </span>
                  </span>
                  <span className="mt-0.5 block font-mono text-[7px] leading-relaxed tracking-[0.02em] text-zinc-500">
                    {entry.character}
                  </span>
                </span>
                {selected ? (
                  <Check size={11} className="mt-0.5 shrink-0" style={{ color: accent }} />
                ) : null}
              </button>
            );
          })}
          <p className="mt-1 border-t border-white/[0.06] px-2 pb-0.5 pt-1.5 font-mono text-[6px] uppercase tracking-[0.12em] text-zinc-600">
            ↑↓ choose · enter select · esc close
          </p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * v0.5 — the Sonic DNA status pill. It shows the live adaptation, and opens a
 * one-click panel so a judge can preview all three studio transformations or
 * reset the profile to a clean baseline without touching devtools.
 */
function DnaPill({
  accent,
  summary,
  pulse,
  onPreview,
  onReset,
}: {
  accent: string;
  summary: DnaSummary;
  pulse: number;
  onPreview: (persona: PersonaId | null) => void;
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
        className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors"
        style={{ borderColor: `${accent}55`, background: `${accent}14`, color: accent }}
      >
        <Flame size={11} className="shrink-0" />
        <span className="hidden whitespace-nowrap sm:inline">{activeSkin.short}</span>
        <span className="whitespace-nowrap sm:hidden">DNA</span>
        <span className="tabular-nums">{summary.confidence}%</span>
        <span
          key={pulse}
          aria-hidden
          className="dna-pulse h-1 w-1 shrink-0 rounded-full"
          style={{ background: accent }}
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Sonic DNA profile"
          className="absolute left-0 top-full z-50 mt-2 w-[272px] max-w-[calc(100vw-3rem)] rounded-2xl border border-white/10 bg-deck-900 p-3 sm:left-auto sm:right-0"
          style={{ boxShadow: `0 26px 70px -40px ${accent}` }}
        >
          <div className="flex items-center gap-2">
            <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-zinc-500">
              Sonic DNA
            </p>
            <span
              className="ml-auto font-mono text-[9px] font-semibold tabular-nums"
              style={{ color: accent }}
            >
              {summary.confidence}%
            </span>
          </div>
          <p className="mt-1 text-[11px] font-semibold tracking-[0.06em] text-zinc-100">
            {activeSkin.short}
          </p>
          <p className="mt-0.5 font-mono text-[8px] uppercase leading-relaxed tracking-[0.1em] text-zinc-500">
            {activeSkin.chassis}
          </p>

          <div className="mt-2.5 space-y-1.5">
            {PERSONA_IDS.map((persona) => {
              const skin = SKINS[persona];
              const value = share(persona);
              const dominant = persona === summary.persona;
              return (
                <div key={persona}>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: skin.accent, opacity: dominant ? 1 : 0.4 }}
                    />
                    <span
                      className={`font-mono text-[8px] uppercase tracking-[0.12em] ${
                        dominant ? 'text-zinc-200' : 'text-zinc-500'
                      }`}
                    >
                      {skin.name}
                    </span>
                    <span className="ml-auto font-mono text-[8px] tabular-nums text-zinc-500">
                      {value}%
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.07]">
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

          <p className="mt-3 font-mono text-[8px] uppercase tracking-[0.16em] text-zinc-500">
            Preview studio
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onPreview(null)}
              aria-pressed={!summary.previewing}
              className="rounded-lg border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.1em] transition-colors"
              style={{
                borderColor: summary.previewing ? 'rgba(255,255,255,0.1)' : `${accent}88`,
                background: summary.previewing ? 'transparent' : `${accent}1a`,
                color: summary.previewing ? '#a1a1aa' : '#f4f4f5',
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
                  className="rounded-lg border px-2 py-1 font-mono text-[8px] uppercase tracking-[0.1em] transition-colors"
                  style={{
                    borderColor: selected ? `${skin.accent}88` : 'rgba(255,255,255,0.1)',
                    background: selected ? `${skin.accent}1a` : 'transparent',
                    color: selected ? '#f4f4f5' : '#a1a1aa',
                  }}
                >
                  {persona === 'lofi' ? 'Lo-Fi' : skin.name.split(' ')[0]}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center gap-2 border-t border-white/[0.07] pt-2">
            <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-zinc-600">
              {summary.keeps} keeps · gravity {summary.gravityBpm ?? '—'} BPM
            </p>
            <button
              type="button"
              onClick={onReset}
              className="ml-auto flex items-center gap-1 rounded-lg border border-white/10 px-1.5 py-1 font-mono text-[8px] uppercase tracking-[0.1em] text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-200"
            >
              <RotateCcw size={10} />
              Reset DNA
            </button>
          </div>

          <p className="mt-1.5 font-mono text-[8px] leading-relaxed tracking-[0.04em] text-zinc-600">
            Learns from held tempo, macro positions and 🔥 Keep. Saved on this device.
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
  const hosted = bridgeStatus === 'hosted';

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
        role="dialog"
        aria-modal="true"
        aria-label="Connect an agent to PulseDeck"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[86vh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-deck-900 p-4 shadow-2xl sm:p-5"
        style={{ boxShadow: `0 30px 90px -40px ${accent}` }}
      >
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{ borderColor: `${accent}55`, background: `${accent}14`, color: accent }}
          >
            {hosted ? <Terminal size={14} /> : <Plug size={14} />}
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[8px] uppercase tracking-[0.24em] text-zinc-500">
              Local agent bridge
            </p>
            <h2 className="mt-1 text-sm font-semibold tracking-[0.12em] text-zinc-100">
              {hosted ? 'RUN THE STUDIO LOCALLY' : 'CONNECT AN AGENT'}
            </h2>
            <p className="mt-1 font-mono text-[8px] uppercase tracking-[0.1em] text-zinc-500">
              {hosted ? 'Static host · no middleware here' : 'Same project state as the Ghost Producer'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 text-zinc-500 transition-colors hover:border-white/25 hover:text-zinc-200"
          >
            <X size={12} />
          </button>
        </div>

        <div className="mt-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{
                background: BRIDGE_COLOR[bridgeStatus],
                boxShadow: bridgeStatus === 'online' ? `0 0 8px ${BRIDGE_COLOR.online}` : undefined,
              }}
            />
            <span className="font-mono text-[7px] uppercase tracking-[0.16em] text-zinc-400">
              {hosted ? 'No terminal bridge on this host' : BRIDGE_LABEL[bridgeStatus]}
            </span>
            {agentQueue > 0 ? (
              <span className="ml-auto shrink-0 font-mono text-[7px] uppercase tracking-[0.12em] text-amber-200/80">
                {agentQueue} queued
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate font-mono text-[9px] text-zinc-300">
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
              className="flex h-5 shrink-0 items-center gap-1 rounded border border-white/10 px-1.5 font-mono text-[6px] uppercase tracking-[0.1em] text-zinc-500 transition-colors hover:border-white/25 hover:text-zinc-200"
            >
              {copiedKey === 'endpoint' ? <Check size={8} /> : <Copy size={8} />}
              {copiedKey === 'endpoint' ? 'copied' : 'copy'}
            </button>
          </div>
        </div>

        {hosted ? (
          <div
            className="mt-3 rounded-xl border p-2.5"
            style={{ borderColor: `${accent}44`, background: `${accent}0f` }}
          >
            <p
              className="font-mono text-[8px] uppercase tracking-[0.2em]"
              style={{ color: accent }}
            >
              Hosted build · browser only
            </p>
            <p className="mt-1 font-mono text-[10px] leading-relaxed text-zinc-300">
              This static site has no local middleware, so nothing here is an error: the deck leads
              with ⚡ Demo agent, which runs the exact same dispatcher and Ghost Cursor with zero
              backend.
            </p>
            <p className="mt-2 font-mono text-[8px] uppercase tracking-[0.2em] text-zinc-500">
              Run locally for terminal agents
            </p>
            <code className="mt-1 block select-all rounded-lg border border-white/[0.07] bg-black/40 px-2 py-1.5 font-mono text-[9px] text-zinc-300">
              npm install && npm run dev
            </code>
            <p className="mt-1 font-mono text-[8px] uppercase tracking-[0.12em] text-zinc-500">
              then http://localhost:4400/agent · curl the handbook
            </p>
          </div>
        ) : null}

        {hosted ? null : (
        <>
        <div className="mt-3 flex items-center gap-2">
          <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-zinc-500">
            Prompt for your agent
          </p>
          <span className="h-px flex-1 bg-white/[0.06]" />
        </div>
        <div className="mt-1.5 rounded-xl border border-white/10 bg-black/40 p-2.5">
          <p className="select-all break-words font-mono text-[10px] leading-relaxed text-zinc-200">
            {promptText}
          </p>
          <button
            type="button"
            onClick={() => void copyText(promptText, 'prompt')}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 font-mono text-[8.5px] uppercase tracking-[0.16em] transition-colors"
            style={{ borderColor: `${accent}66`, color: accent, background: `${accent}0d` }}
          >
            {copiedKey === 'prompt' ? <Check size={10} /> : <Copy size={10} />}
            {copiedKey === 'prompt' ? 'Copied' : 'Copy prompt'}
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-zinc-500">
            HTTP endpoints
          </p>
          <span className="h-px flex-1 bg-white/[0.06]" />
        </div>
        <ul className="mt-1.5 space-y-1.5">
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
              className="rounded-xl border border-white/[0.07] bg-black/35 px-2.5 py-2"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="rounded border px-1 py-px font-mono text-[6px] uppercase tracking-[0.1em]"
                  style={{
                    borderColor:
                      entry.method === 'POST' ? `${accent}66` : 'rgba(255,255,255,0.14)',
                    color: entry.method === 'POST' ? accent : '#a1a1aa',
                    background: entry.method === 'POST' ? `${accent}12` : undefined,
                  }}
                >
                  {entry.method}
                </span>
                <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-zinc-500">
                  {entry.label}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(entry.command, entry.label)}
                  aria-label={`Copy ${entry.label} command`}
                  title="Copy command"
                  className="ml-auto flex h-6 w-6 items-center justify-center rounded border border-white/10 text-zinc-500 transition-colors hover:border-white/25 hover:text-zinc-200"
                >
                  {copiedKey === entry.label ? <Check size={9} /> : <Copy size={9} />}
                </button>
              </div>
              <code className="mt-1 block select-all whitespace-pre-wrap font-mono text-[9px] leading-relaxed text-zinc-400 [overflow-wrap:anywhere]">
                {entry.command}
              </code>
            </li>
          ))}
        </ul>
        </>
        )}

        <ul className="mt-3 space-y-1 border-t border-white/[0.07] pt-2.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-zinc-500">
          <li>· GET /agent returns the live studio, your Sonic DNA and the action spec.</li>
          <li>· Every POST is applied on screen by the Ghost Producer within a second.</li>
          <li>· No terminal? Close this card and hit ⚡ Demo agent — same dispatcher.</li>
        </ul>
      </div>
    </div>
  );
}
