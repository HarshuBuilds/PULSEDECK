import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Lock,
  PenLine,
  Plus,
  SkipForward,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';
import { TRACK_IDS, type SongSection, type TrackId } from '../types/studio';
import {
  stepsPerBar,
  type ArrangementAutomation,
  type AutomationLane,
  type TimeSignature,
} from '../types/universal';
import { automationValueAt, setAutomationPoint } from '../audio/automation';
import { computeSectionCardMinWidth, MIN_AUTOMATION_BAR_PX } from './arrangementLayout';

export interface ArrangementTimelineProps {
  sections: SongSection[];
  selectedId: string | null;
  activeIndex: number;
  bar: number;
  step: number;
  /** Meter decides the bar grid: 16 steps in 4/4, 12 in 3/4 and 6/8. */
  meter: TimeSignature;
  playing: boolean;
  accent: string;
  stepMs: number;
  locked: boolean;
  engine?: AudioEngine;
  onJump: (index: number) => void;
  onSelect: (id: string) => void;
  onChange: (sections: SongSection[], label: string, coalesceKey?: string) => void;
  /** Optional toggle for automatic transition FX (risers, crashes, impacts) & bar fills. */
  transitions?: boolean;
  onToggleTransitions?: () => void;
  /** v3.2 — drawable filter / drive / volume-swell envelopes. */
  automation?: ArrangementAutomation;
  onAutomationChange?: (automation: ArrangementAutomation, label: string) => void;
  /** The channel whose volume-swell lane is drawn (the selected track). */
  automationChannelId?: string | null;
}

/**
 * One drawable lane: every bar is a cell, pointer-drag paints the envelope.
 */
function AutomationLaneRow({
  label,
  lane,
  bars,
  color,
  neutral,
  onChange,
}: {
  label: string;
  lane: AutomationLane;
  bars: number;
  color: string;
  neutral: number;
  onChange: (lane: AutomationLane) => void;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const laneRef = useRef(lane);
  laneRef.current = lane;
  const draggingRef = useRef(false);

  const resolveBarFromPoint = (clientX: number, clientY: number): number | null => {
    const row = rowRef.current;
    if (!row) return null;
    if (typeof document.elementFromPoint === 'function') {
      const hit = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      const cell = hit?.closest<HTMLElement>('[data-auto-bar]');
      if (cell && row.contains(cell)) {
        const parsed = Number(cell.dataset.autoBar);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < bars) return parsed;
      }
    }
    const rect = row.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    return Math.min(Math.max(1, bars) - 1, Math.max(0, Math.floor(ratio * Math.max(1, bars))));
  };

  const paintAt = (clientX: number, clientY: number) => {
    const row = rowRef.current;
    if (!row) return;
    const bar = resolveBarFromPoint(clientX, clientY);
    if (bar === null) return;
    const rect = row.getBoundingClientRect();
    const value = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    const next = setAutomationPoint(laneRef.current, bar, value, bars);
    laneRef.current = next;
    onChange(next);
  };

  return (
    <div className="flex items-center gap-1.5">
      <span className="sticky left-0 z-10 w-11 shrink-0 bg-surface-panel py-1 text-sm text-ink-2">
        {label}
      </span>
      <div
        ref={rowRef}
        onPointerDown={(event) => {
          event.preventDefault();
          draggingRef.current = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          paintAt(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (!draggingRef.current && event.buttons !== 1) return;
          paintAt(event.clientX, event.clientY);
        }}
        onPointerUp={(event) => {
          draggingRef.current = false;
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="flex min-w-0 flex-1 touch-none select-none gap-[3px]"
      >
        {Array.from({ length: Math.max(1, bars) }, (_, bar) => {
          const value = automationValueAt(lane, bar, neutral);
          const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
          return (
            <button
              key={bar}
              type="button"
              data-auto-bar={bar}
              aria-label={`${label} bar ${bar + 1}`}
              title={`${label} · bar ${bar + 1} · ${pct}%`}
              className="pd-well relative h-7 flex-1 overflow-hidden transition-colors hover:border-ink-3"
              style={{ minWidth: `${MIN_AUTOMATION_BAR_PX}px` }}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bottom-0"
                style={{
                  height: `${pct}%`,
                  background: `color-mix(in oklab, ${color} 18%, transparent)`,
                  borderTop: pct > 0 ? `3px solid ${color}` : undefined,
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

const MIN_BARS = 1;
const MAX_BARS = 64;

interface MenuState {
  id: string;
  x: number;
  y: number;
}

function nextSectionId(sections: SongSection[]): string {
  const stamp = Date.now().toString(36);
  const suffix = String(sections.length + 1);
  return `sec-${stamp}-${suffix}`;
}

const TRACK_HUE: Record<TrackId, string> = {
  drums: 'var(--ch-drums)',
  bass808: 'var(--ch-bass)',
  hook: 'var(--ch-hook)',
  pad: 'var(--ch-pad)',
};

const TRACK_FULL_LABEL: Record<TrackId, string> = {
  drums: 'Drums',
  bass808: '808',
  hook: 'Hook',
  pad: 'Pad',
};

const TRACK_SHORT_LABEL: Record<TrackId, string> = {
  drums: 'drums',
  bass808: '808',
  hook: 'hook',
  pad: 'pad',
};

export function ArrangementTimeline({
  sections,
  selectedId,
  activeIndex,
  bar,
  step,
  meter,
  playing,
  accent,
  stepMs,
  locked,
  engine,
  onJump,
  onSelect,
  onChange,
  transitions = false,
  onToggleTransitions,
  automation,
  onAutomationChange,
  automationChannelId = null,
}: ArrangementTimelineProps) {
  const playhead = useEnginePlayhead(engine);
  const livePlaying = playhead ? playhead.playing : playing;
  const liveActiveIndex = playhead ? playhead.sectionIndex : activeIndex;
  const liveBar = playhead ? playhead.bar : bar;
  const liveStep = playhead ? playhead.step : step;

  const barSteps = stepsPerBar(meter);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [renameDraft, setRenameDraft] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const [resizePreview, setResizePreview] = useState<{ id: string; bars: number } | null>(null);
  const resizePreviewRef = useRef<{ id: string; bars: number } | null>(null);
  const resize = useRef<{ id: string; startX: number; bars: number; perBar: number } | null>(
    null,
  );
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const totalBars = sections.reduce(
    (total, section) => total + (resizePreview?.id === section.id ? resizePreview.bars : section.bars),
    0,
  );
  const stripRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(sections.length);

  const syncScrollState = () => {
    const el = stripRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const left = el.scrollLeft > 4;
    const right = maxScroll > 6 && el.scrollLeft < maxScroll - 4;
    setScrollState((curr) =>
      curr.left === left && curr.right === right ? curr : { left, right },
    );
  };

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    syncScrollState();
    const onResize = () => syncScrollState();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    observer?.observe(el);
    window.addEventListener('resize', onResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [sections.length, totalBars]);

  useEffect(() => {
    const el = stripRef.current;
    if (el && sections.length > prevCountRef.current) {
      el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
      requestAnimationFrame(syncScrollState);
    }
    prevCountRef.current = sections.length;
  }, [sections.length]);

  useEffect(() => {
    if (!menu) return;
    const close = () => {
      setMenu(null);
      setRenameDraft(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape);
    };
  }, [menu]);

  // Clamp with the menu's real size: the active-tracks grid makes it taller
  // than a fixed estimate, so a bottom-right click could overflow the viewport.
  useLayoutEffect(() => {
    if (!menu) return;
    const node = menuRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const margin = 8;
    const x = Math.min(
      Math.max(margin, menu.x),
      Math.max(margin, window.innerWidth - rect.width - margin),
    );
    const y = Math.min(
      Math.max(margin, menu.y),
      Math.max(margin, window.innerHeight - rect.height - margin),
    );
    if (Math.abs(x - menu.x) > 0.5 || Math.abs(y - menu.y) > 0.5) {
      setMenu((current) => (current && current.id === menu.id ? { ...current, x, y } : current));
    }
  }, [menu]);

  useEffect(() => {
    const commitResize = () => {
      const activeResize = resize.current;
      const preview = resizePreviewRef.current;
      resize.current = null;
      resizePreviewRef.current = null;
      setResizePreview(null);
      if (activeResize && preview && preview.bars !== activeResize.bars) {
        const next = sectionsRef.current.map((section) =>
          section.id === preview.id ? { ...section, bars: preview.bars } : section,
        );
        onChangeRef.current(next, 'Resized section', `resize-${preview.id}`);
      }
    };
    const cancelResize = () => {
      resize.current = null;
      resizePreviewRef.current = null;
      setResizePreview(null);
    };
    window.addEventListener('pointerup', commitResize);
    window.addEventListener('pointercancel', cancelResize);
    return () => {
      window.removeEventListener('pointerup', commitResize);
      window.removeEventListener('pointercancel', cancelResize);
    };
  }, []);

  /** Absolute start bar (1-based) of every section. */
  const starts: number[] = [];
  let running = 1;
  for (const section of sections) {
    starts.push(running);
    running += resizePreview?.id === section.id ? resizePreview.bars : section.bars;
  }

  const reorder = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const from = sections.findIndex((section) => section.id === fromId);
    const to = sections.findIndex((section) => section.id === toId);
    if (from < 0 || to < 0) return;
    const next = [...sections];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    onChange(next, 'Reordered arrangement');
  };

  const resizeTo = (id: string, bars: number) => {
    const next = sections.map((section) =>
      section.id === id
        ? { ...section, bars: Math.min(MAX_BARS, Math.max(MIN_BARS, Math.round(bars))) }
        : section,
    );
    onChange(next, 'Resized section', `resize-${id}`);
  };

  const duplicate = (id: string) => {
    const index = sections.findIndex((section) => section.id === id);
    const source = sections[index];
    if (!source) return;
    const copy: SongSection = {
      ...source,
      id: nextSectionId(sections),
      name: `${source.name} ${sections.filter((section) => section.name.startsWith(source.name)).length + 1}`,
      activeTracks: [...source.activeTracks] as TrackId[],
    };
    const next = [...sections];
    next.splice(index + 1, 0, copy);
    onChange(next, `Duplicated ${source.name}`);
    onSelect(copy.id);
  };

  const remove = (id: string) => {
    if (sections.length <= 1) return;
    onChange(
      sections.filter((section) => section.id !== id),
      'Deleted section',
    );
  };

  const rename = (id: string, name: string) => {
    const next = sections.map((section) => (section.id === id ? { ...section, name } : section));
    onChange(next, 'Renamed section');
  };

  const toggleSectionTrack = (id: string, trackId: TrackId) => {
    const next = sections.map((section) => {
      if (section.id !== id) return section;
      const has = section.activeTracks.includes(trackId);
      const activeTracks = has
        ? section.activeTracks.filter((item) => item !== trackId)
        : [...section.activeTracks, trackId];
      return { ...section, activeTracks };
    });
    onChange(next, 'Updated section tracks');
  };

  return (
    <section
      aria-label="Arrangement"
      className="deck-skin pd-panel bg-surface-panel p-4"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="pd-head">Arrangement</h2>
        <span className="pd-num text-ink-2">
          {sections.length} sections · {totalBars} bars
        </span>
        {locked ? (
          <span className="flex items-center gap-1.5 text-sm text-warn">
            <Lock size={12} />
            Agent locked
          </span>
        ) : null}
        <span className="pd-body ml-auto hidden max-w-[46ch] text-ink-2 md:inline">
          {livePlaying
            ? 'Click a section to jump there; drag edges to resize'
            : 'Drag a section to reorder · right-click for its actions'}
        </span>
        {onToggleTransitions ? (
          <button
            type="button"
            onClick={onToggleTransitions}
            aria-pressed={transitions}
            className="pd-btn pd-btn-secondary h-8"
            style={
              transitions
                ? { borderColor: accent, color: 'var(--accent-soft)' }
                : undefined
            }
            title="Toggle automatic risers, crashes, impacts & bar-4/8 drum fills"
          >
            <Sparkles size={14} />
            FX &amp; Fills
          </button>
        ) : null}
        {(scrollState.left || scrollState.right) ? (
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() =>
                stripRef.current?.scrollBy({ left: -240, behavior: 'smooth' })
              }
              disabled={!scrollState.left}
              aria-label="Scroll arrangement left"
              title="Scroll timeline left"
              className="pd-btn pd-btn-ghost h-8 w-8 px-0"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() =>
                stripRef.current?.scrollBy({ left: 240, behavior: 'smooth' })
              }
              disabled={!scrollState.right}
              aria-label="Scroll arrangement right"
              title="Scroll timeline right"
              className="pd-btn pd-btn-ghost h-8 w-8 px-0"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => {
            const last = sections[sections.length - 1];
            const created: SongSection = {
              id: nextSectionId(sections),
              name: `SECTION ${sections.length + 1}`,
              bars: 4,
              activeTracks: last ? [...last.activeTracks] : (['drums', 'bass808'] as TrackId[]),
              filterTargetHz: last?.filterTargetHz ?? 12000,
              driveTarget: last?.driveTarget ?? 0.6,
            };
            onChange([...sections, created], 'Added section');
            onSelect(created.id);
          }}
          className="pd-btn pd-btn-secondary h-8"
          title="Add a section at the end of the timeline"
        >
          <Plus size={14} />
          Add section
        </button>
      </div>

      <div
        ref={stripRef}
        onScroll={syncScrollState}
        style={{
          maskImage:
            scrollState.left && scrollState.right
              ? 'linear-gradient(90deg, transparent, #000 20px, #000 calc(100% - 20px), transparent)'
              : scrollState.left
                ? 'linear-gradient(90deg, transparent, #000 20px)'
                : scrollState.right
                  ? 'linear-gradient(90deg, #000 calc(100% - 20px), transparent)'
                  : undefined,
        }}
        className="mt-3 flex flex-col gap-2 pb-1 sm:flex-row sm:overflow-x-auto"
      >
        {sections.map((section, index) => {
          const displayBars = resizePreview?.id === section.id ? resizePreview.bars : section.bars;
          const active = livePlaying && index === liveActiveIndex;
          const selected = section.id === selectedId;
          const minCardWidth = computeSectionCardMinWidth(displayBars);
          const progress = active
            ? Math.min(
                1,
                Math.max(
                  0,
                  ((liveBar - 1) * barSteps + Math.max(0, liveStep) + 1) /
                    Math.max(1, displayBars * barSteps),
                ),
              )
            : 0;

          const cardStyle: CSSProperties & { '--sec-min': string } = {
            '--sec-min': `${minCardWidth}px`,
            flexGrow: displayBars,
            borderColor: selected
              ? accent
              : active
                ? `color-mix(in oklab, ${accent} 55%, transparent)`
                : 'var(--hairline)',
            outline: dropId === section.id ? `1px dashed ${accent}` : undefined,
            opacity: dragId === section.id ? 0.45 : 1,
          };

          return (
            <div
              key={section.id}
              data-agent-target={`section-${index}`}
              draggable
              onDragStart={(event) => {
                setDragId(section.id);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', section.id);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                if (dragId && dragId !== section.id) setDropId(section.id);
              }}
              onDragLeave={() => setDropId((current) => (current === section.id ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                const from = dragId ?? event.dataTransfer.getData('text/plain');
                setDropId(null);
                setDragId(null);
                if (from) reorder(from, section.id);
              }}
              onDragEnd={() => {
                setDragId(null);
                setDropId(null);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                onSelect(section.id);
                setMenu({ id: section.id, x: event.clientX, y: event.clientY });
              }}
              className="group relative flex flex-col overflow-hidden rounded-card border bg-surface-raised text-left transition-colors sm:min-w-[var(--sec-min)] sm:basis-[var(--sec-min)] sm:shrink-0"
              style={cardStyle}
            >
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] bg-ink-3/25">
                <span
                  className="block h-full"
                  style={{
                    width: `${progress * 100}%`,
                    background: accent,
                    opacity: active ? 1 : 0,
                    transition: `width ${Math.max(60, stepMs)}ms linear`,
                  }}
                />
              </span>

              <button
                type="button"
                onClick={() => {
                  onSelect(section.id);
                  if (livePlaying) onJump(index);
                }}
                aria-pressed={selected}
                className="relative block w-full px-3 pb-1.5 pt-2.5 text-left"
                title={`${section.name} · bars ${starts[index]}–${(starts[index] ?? 1) + displayBars - 1} · ${section.activeTracks.length} tracks`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="pd-num whitespace-nowrap text-ink-3">
                    {String(starts[index] ?? 1).padStart(2, '0')}–
                    {String((starts[index] ?? 1) + displayBars - 1).padStart(2, '0')}
                  </span>
                  <span className="pd-num w-16 whitespace-nowrap text-right text-ink-3">
                    {active ? `${liveBar}/${displayBars}` : `${displayBars} bars`}
                  </span>
                </span>
                <span
                  className="pd-head mt-0.5 block truncate"
                  style={{ color: selected || active ? 'var(--accent-soft)' : 'var(--ink-1)' }}
                >
                  {section.name}
                </span>
              </button>

              <span className="relative flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 pb-2">
                <span className="flex items-center gap-0.5">
                  {TRACK_IDS.map((trackId) => {
                    const enabled = section.activeTracks.includes(trackId);
                    return (
                      <button
                        key={trackId}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleSectionTrack(section.id, trackId);
                        }}
                        aria-pressed={enabled}
                        aria-label={`${enabled ? 'Mute' : 'Enable'} ${TRACK_FULL_LABEL[trackId]} in ${section.name}`}
                        title={`${enabled ? 'Mute' : 'Unmute'} ${TRACK_FULL_LABEL[trackId]} in ${section.name}`}
                        className={`flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-control text-sm transition-colors hover:bg-ink-1/5 ${
                          enabled ? 'px-1.5 text-ink-1' : 'px-1 text-ink-3'
                        }`}
                      >
                        <span
                          aria-hidden
                          className="pd-lamp"
                          style={
                            enabled
                              ? { background: TRACK_HUE[trackId] }
                              : { background: 'transparent', boxShadow: 'inset 0 0 0 1px var(--ink-3)' }
                          }
                        />
                        {enabled ? TRACK_SHORT_LABEL[trackId] : null}
                      </button>
                    );
                  })}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="pd-num whitespace-nowrap text-ink-2">
                    {section.activeTracks.length}{' '}
                    {section.activeTracks.length === 1 ? 'track' : 'tracks'}
                  </span>
                  <span className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onSelect(section.id);
                    onJump(index);
                  }}
                  title="Preview this section"
                  aria-label={`Preview ${section.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-ink-1/5 hover:text-ink-1"
                >
                  <SkipForward size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => duplicate(section.id)}
                  title="Duplicate this section"
                  aria-label={`Duplicate ${section.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-ink-1/5 hover:text-ink-1"
                >
                  <Copy size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => remove(section.id)}
                  disabled={sections.length <= 1}
                  title="Delete this section"
                  aria-label={`Delete ${section.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                >
                  <Trash2 size={14} />
                </button>
                  </span>
                </span>
              </span>

              <span
                role="separator"
                aria-label={`Resize ${section.name}`}
                title="Drag to change length"
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture?.(event.pointerId);
                  const width =
                    stripRef.current?.scrollWidth ??
                    stripRef.current?.getBoundingClientRect().width ??
                    600;
                  resize.current = {
                    id: section.id,
                    startX: event.clientX,
                    bars: section.bars,
                    perBar: Math.max(16, width / Math.max(1, totalBars)),
                  };
                }}
                onPointerMove={(event) => {
                  const state = resize.current;
                  if (!state || state.id !== section.id) return;
                  const nextBars = Math.min(
                    MAX_BARS,
                    Math.max(MIN_BARS, Math.round(state.bars + (event.clientX - state.startX) / state.perBar)),
                  );
                  if (resizePreviewRef.current?.id === state.id && resizePreviewRef.current.bars === nextBars) {
                    return;
                  }
                  const nextPreview = { id: state.id, bars: nextBars };
                  resizePreviewRef.current = nextPreview;
                  setResizePreview(nextPreview);
                }}
                className="group/resize absolute inset-y-0 right-0 w-2 cursor-ew-resize"
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-2 right-0 w-[2px] rounded-full bg-ink-3/30 transition-colors group-hover/resize:bg-accent"
                />
              </span>
            </div>
          );
        })}
      </div>

      {onAutomationChange ? (
        <div className="mt-3 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="flex items-center gap-1.5 pd-body font-semibold text-ink-1">
              <PenLine size={14} style={{ color: 'var(--ink-3)' }} aria-hidden />
              Bar automation
            </h3>
            <span className="pd-body text-ink-2">
              Drag a bar up or down; playback and bounce follow the same envelope.
            </span>
          </div>
          <div className="deck-scroll mt-2 overflow-x-auto pb-1">
            <div className="flex w-max min-w-full flex-col gap-1.5">
              <div aria-hidden className="flex items-center gap-1.5">
                <span className="sticky left-0 z-10 w-11 shrink-0 bg-surface-panel" />
                <div className="flex min-w-0 flex-1 gap-[3px]">
                  {Array.from({ length: Math.max(1, totalBars) }, (_, bar) => (
                    <span
                      key={bar}
                      className="pd-num flex-1 whitespace-nowrap"
                      style={{ minWidth: `${MIN_AUTOMATION_BAR_PX}px` }}
                    >
                      {bar % 4 === 0 ? bar + 1 : ''}
                    </span>
                  ))}
                </div>
              </div>
              <AutomationLaneRow
                label="Filter"
                color="var(--ch-pad)"
                lane={automation?.filterHz ?? []}
                bars={totalBars}
                neutral={1}
                onChange={(lane) =>
                  onAutomationChange(
                    { ...(automation ?? { filterHz: [], drive: [], volume: {} }), filterHz: lane },
                    'Drew filter automation',
                  )
                }
              />
              <AutomationLaneRow
                label="Drive"
                color="var(--ch-drums)"
                lane={automation?.drive ?? []}
                bars={totalBars}
                neutral={0}
                onChange={(lane) =>
                  onAutomationChange(
                    { ...(automation ?? { filterHz: [], drive: [], volume: {} }), drive: lane },
                    'Drew drive automation',
                  )
                }
              />
              {automationChannelId ? (
                <AutomationLaneRow
                  label="Swell"
                  color="var(--ch-hook)"
                  lane={automation?.volume[automationChannelId] ?? []}
                  bars={totalBars}
                  neutral={1}
                  onChange={(lane) =>
                    onAutomationChange(
                      {
                        ...(automation ?? { filterHz: [], drive: [], volume: {} }),
                        volume: { ...(automation?.volume ?? {}), [automationChannelId]: lane },
                      },
                      'Drew channel swell',
                    )
                  }
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {menu ? (
        <div
          ref={menuRef}
          role="menu"
          className="pd-float fixed z-50 w-56 overflow-y-auto py-1"
          style={{
            left: menu.x,
            top: menu.y,
            maxHeight: 'calc(100vh - 16px)',
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {(() => {
            const index = sections.findIndex((section) => section.id === menu.id);
            const section = sections[index];
            if (!section) return null;
            return (
              <>
                <p className="pd-label px-3 pb-1 pt-2">{section.name}</p>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onJump(index);
                    setMenu(null);
                  }}
                  className="pd-body flex h-8 w-full items-center gap-2 px-3 text-left text-ink-1 hover:bg-ink-1/5"
                >
                  <SkipForward size={14} aria-hidden />
                  Preview
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    duplicate(menu.id);
                    setMenu(null);
                  }}
                  className="pd-body flex h-8 w-full items-center gap-2 px-3 text-left text-ink-1 hover:bg-ink-1/5"
                >
                  <Copy size={14} aria-hidden />
                  Duplicate
                </button>
                <div className="my-1 h-px bg-hairline" />
                <p className="pd-hint px-3 pb-1 text-ink-3">Tracks in this section</p>
                <div className="grid grid-cols-2 gap-1 px-2 pb-1">
                  {TRACK_IDS.map((trackId) => {
                    const enabled = section.activeTracks.includes(trackId);
                    return (
                      <button
                        key={trackId}
                        type="button"
                        aria-pressed={enabled}
                        onClick={() => toggleSectionTrack(menu.id, trackId)}
                        className="pd-body flex h-8 items-center justify-center rounded-control border text-ink-2 transition-colors hover:text-ink-1"
                        style={
                          enabled
                            ? { borderColor: accent, color: 'var(--accent-soft)' }
                            : { borderColor: 'var(--hairline)' }
                        }
                      >
                        {TRACK_FULL_LABEL[trackId]}
                      </button>
                    );
                  })}
                </div>
                <div className="my-1 h-px bg-hairline" />
                <div className="flex items-center gap-1.5 px-2 py-1">
                  <button
                    type="button"
                    onClick={() => resizeTo(menu.id, section.bars - 1)}
                    className="pd-btn pd-btn-secondary h-8 flex-1"
                    aria-label="One bar shorter"
                  >
                    −1 bar
                  </button>
                  <button
                    type="button"
                    onClick={() => resizeTo(menu.id, section.bars + 1)}
                    className="pd-btn pd-btn-secondary h-8 flex-1"
                    aria-label="One bar longer"
                  >
                    +1 bar
                  </button>
                </div>
                {renameDraft !== null ? (
                  <form
                    className="flex items-center gap-1.5 px-2 py-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const name = renameDraft.trim();
                      if (name) rename(menu.id, name.slice(0, 24));
                      setRenameDraft(null);
                      setMenu(null);
                    }}
                  >
                    <input
                      autoFocus
                      value={renameDraft}
                      maxLength={24}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      aria-label="Section name"
                      className="pd-well pd-body h-8 min-w-0 flex-1 border px-2 text-ink-1"
                    />
                    <button type="submit" className="pd-btn pd-btn-secondary h-8">
                      OK
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setRenameDraft(section.name)}
                    className="pd-body flex h-8 w-full items-center gap-2 px-3 text-left text-ink-1 hover:bg-ink-1/5"
                  >
                    <PenLine size={14} aria-hidden />
                    Rename
                  </button>
                )}
                <div className="my-1 h-px bg-hairline" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={sections.length <= 1}
                  onClick={() => {
                    remove(menu.id);
                    setMenu(null);
                  }}
                  className="pd-body flex h-8 w-full items-center gap-2 px-3 text-left text-danger hover:bg-danger/10 disabled:opacity-40"
                >
                  <Trash2 size={14} aria-hidden />
                  Delete
                </button>
              </>
            );
          })()}
        </div>
      ) : null}
    </section>
  );
}
