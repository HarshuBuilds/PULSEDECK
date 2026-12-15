import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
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
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[11px] font-medium text-muted">{label}</span>
      <div className="min-w-0 flex-1 overflow-x-auto pb-0.5">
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
          className="flex touch-none select-none gap-[3px]"
        >
          {Array.from({ length: Math.max(1, bars) }, (_, bar) => {
            const value = automationValueAt(lane, bar, neutral);
            return (
              <button
                key={bar}
                type="button"
                data-auto-bar={bar}
                aria-label={`${label} bar ${bar + 1}`}
                title={`${label} · bar ${bar + 1} · ${Math.round(value * 100)}%`}
                className="relative h-7 flex-1 overflow-hidden rounded-[4px] border border-white/[0.08] bg-white/[0.03] transition-colors hover:border-white/20"
                style={{ minWidth: `${MIN_AUTOMATION_BAR_PX}px` }}
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 rounded-t-[2px]"
                  style={{ height: `${Math.round(value * 100)}%`, background: color, opacity: 0.58 }}
                />
              </button>
            );
          })}
        </div>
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

const TRACK_SHORT_LABEL: Record<TrackId, string> = {
  drums: 'drum',
  bass808: '808',
  hook: 'hook',
  pad: 'pad',
};

const TRACK_MUTED_GLYPH: Record<TrackId, string> = {
  drums: '+D',
  bass808: '+8',
  hook: '+H',
  pad: '+P',
};

const TRACK_FULL_LABEL: Record<TrackId, string> = {
  drums: 'Drums',
  bass808: '808',
  hook: 'Hook',
  pad: 'Pad',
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
      className="deck-skin deck-panel rounded-2xl border border-white/[0.08] bg-deck-900/80 p-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">Arrangement</h2>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {sections.length} sections · {totalBars} bars
        </span>
        {locked ? (
          <span className="flex items-center gap-1 text-[11px] font-medium text-[color:var(--color-warn)]">
            <Lock size={11} />
            Agent locked
          </span>
        ) : null}
        <span className="ml-auto hidden text-[11px] text-muted md:inline">
          {livePlaying ? 'Click to jump · drag to reorder · edge to resize' : 'Drag to reorder · right-click for actions'}
        </span>
        {onToggleTransitions ? (
          <button
            type="button"
            onClick={onToggleTransitions}
            aria-pressed={transitions}
            className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-medium transition-colors"
            style={{
              borderColor: transitions ? `${accent}77` : 'rgba(255,255,255,0.12)',
              background: transitions ? `${accent}1c` : 'rgba(255,255,255,0.02)',
              color: transitions ? accent : 'var(--color-muted)',
            }}
            title="Toggle automatic risers, crashes, impacts & bar-4/8 drum fills"
          >
            <Sparkles size={12} />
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
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-white/[0.02] text-muted transition-colors enabled:hover:border-white/25 enabled:hover:bg-white/[0.06] enabled:hover:text-ink disabled:opacity-30"
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              onClick={() =>
                stripRef.current?.scrollBy({ left: 240, behavior: 'smooth' })
              }
              disabled={!scrollState.right}
              aria-label="Scroll arrangement right"
              title="Scroll timeline right"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-white/[0.02] text-muted transition-colors enabled:hover:border-white/25 enabled:hover:bg-white/[0.06] enabled:hover:text-ink disabled:opacity-30"
            >
              <ChevronRight size={13} />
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
          className="flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-white/12 bg-white/[0.02] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.06]"
          title="Add a section at the end of the timeline"
        >
          <Plus size={12} />
          Section
        </button>
      </div>

      <div
        ref={stripRef}
        onScroll={syncScrollState}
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
              ? `${accent}aa`
              : active
                ? `${accent}77`
                : 'rgba(255,255,255,0.09)',
            background: active
              ? `color-mix(in oklab, ${accent} 12%, rgba(255,255,255,0.02))`
              : 'rgba(12,13,17,0.55)',
            boxShadow: active ? `inset 0 0 34px -22px ${accent}` : undefined,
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
              className="relative flex flex-col justify-between overflow-hidden rounded-xl border text-left transition-colors sm:min-w-[var(--sec-min)] sm:basis-[var(--sec-min)] sm:shrink-0"
              style={cardStyle}
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-0"
                style={{
                  width: `${progress * 100}%`,
                  background: `linear-gradient(90deg, ${accent}14, ${accent}38)`,
                  transition: `width ${Math.max(60, stepMs)}ms linear`,
                }}
              />
              <span
                aria-hidden
                className="absolute inset-y-0 w-[2px]"
                style={{
                  left: `${progress * 100}%`,
                  background: accent,
                  opacity: active ? 0.95 : 0,
                  transition: `left ${Math.max(60, stepMs)}ms linear`,
                }}
              />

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
                <span className="flex items-center justify-between gap-2 whitespace-nowrap font-mono text-[10px] tabular-nums text-muted">
                  <span className="flex items-center gap-1">
                    <GripVertical size={10} className="shrink-0 opacity-60" />
                    {String(index + 1).padStart(2, '0')} · {displayBars}{' '}
                    {displayBars === 1 ? 'bar' : 'bars'}
                  </span>
                  <span>{active ? `${liveBar}/${displayBars}` : `Bar ${starts[index]}`}</span>
                </span>
                <span className="mt-1 flex items-baseline justify-between gap-2">
                  <span
                    className="min-w-0 truncate text-[13px] font-semibold tracking-wide"
                    style={{ color: active || selected ? accent : 'var(--color-ink)' }}
                  >
                    {section.name}
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-muted">
                    {section.activeTracks.length}{' '}
                    {section.activeTracks.length === 1 ? 'track' : 'tracks'}
                  </span>
                </span>
              </button>

              <span className="relative flex items-center justify-between gap-1.5 px-3 pb-2">
                <span className="flex min-w-0 flex-wrap items-center gap-1">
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
                        className="rounded px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase transition-colors hover:brightness-125"
                        style={{
                          color: enabled ? (active ? accent : 'var(--color-ink)') : 'rgba(255,255,255,0.28)',
                          background: enabled ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.02)',
                        }}
                      >
                        {enabled ? TRACK_SHORT_LABEL[trackId] : TRACK_MUTED_GLYPH[trackId]}
                      </button>
                    );
                  })}
                </span>

                <span className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(section.id);
                      onJump(index);
                    }}
                    title="Preview this section"
                    aria-label={`Preview ${section.name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
                  >
                    <SkipForward size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicate(section.id)}
                    title="Duplicate this section"
                    aria-label={`Duplicate ${section.name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(section.id)}
                    disabled={sections.length <= 1}
                    title="Delete this section"
                    aria-label={`Delete ${section.name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-red-500/15 hover:text-red-300 disabled:opacity-30"
                  >
                    <Trash2 size={11} />
                  </button>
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
                className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize opacity-70 transition-opacity hover:opacity-100"
                style={{ background: `linear-gradient(90deg, transparent, ${accent}66)` }}
              />
            </div>
          );
        })}
      </div>

      {onAutomationChange ? (
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-deck-950/65 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <PenLine size={12} style={{ color: accent }} />
            <span className="text-[12px] font-semibold text-ink">Bar automation</span>
            <span className="text-[11px] text-muted">
              Drag any bar vertically · played and bounced by the same envelope
            </span>
          </div>
          <div className="mt-2 space-y-1.5">
            <AutomationLaneRow
              label="Filter"
              color={accent}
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
              color="#e5b04f"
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
                color="#5cd68d"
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
      ) : null}

      {menu ? (
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-50 w-48 overflow-y-auto rounded-xl border border-white/12 bg-deck-850 py-1.5 shadow-2xl"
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
                <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {section.name}
                </p>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onJump(index);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] font-medium text-ink hover:bg-white/[0.06]"
                >
                  <SkipForward size={12} />
                  Preview
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    duplicate(menu.id);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] font-medium text-ink hover:bg-white/[0.06]"
                >
                  <Copy size={12} />
                  Duplicate
                </button>
                <div className="my-1.5 h-px bg-white/[0.08]" />
                <p className="px-3 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                  Active tracks
                </p>
                <div className="grid grid-cols-2 gap-1 px-2.5 py-1">
                  {TRACK_IDS.map((trackId) => {
                    const enabled = section.activeTracks.includes(trackId);
                    return (
                      <button
                        key={trackId}
                        type="button"
                        aria-pressed={enabled}
                        onClick={() => toggleSectionTrack(menu.id, trackId)}
                        className="rounded-md border px-2 py-1 font-mono text-[10px] font-medium transition-colors"
                        style={{
                          borderColor: enabled ? `${accent}88` : 'rgba(255,255,255,0.12)',
                          background: enabled ? `${accent}1c` : 'transparent',
                          color: enabled ? accent : 'var(--color-muted)',
                        }}
                      >
                        {TRACK_FULL_LABEL[trackId]}
                      </button>
                    );
                  })}
                </div>
                <div className="my-1.5 h-px bg-white/[0.08]" />
                <div className="flex items-center gap-1.5 px-2.5 py-1">
                  <button
                    type="button"
                    onClick={() => resizeTo(menu.id, section.bars - 1)}
                    className="flex-1 rounded-lg border border-white/12 py-1 font-mono text-[11px] text-ink hover:border-white/25 hover:bg-white/[0.04]"
                    aria-label="One bar shorter"
                  >
                    −1 bar
                  </button>
                  <button
                    type="button"
                    onClick={() => resizeTo(menu.id, section.bars + 1)}
                    className="flex-1 rounded-lg border border-white/12 py-1 font-mono text-[11px] text-ink hover:border-white/25 hover:bg-white/[0.04]"
                    aria-label="One bar longer"
                  >
                    +1 bar
                  </button>
                </div>
                {renameDraft !== null ? (
                  <form
                    className="flex items-center gap-1.5 px-2.5 py-1.5"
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
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-deck-950 px-2 py-1 text-[12px] text-ink"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-white/15 px-2 py-1 text-[11px] font-semibold text-ink hover:border-white/30"
                    >
                      OK
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setRenameDraft(section.name)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] font-medium text-ink hover:bg-white/[0.06]"
                  >
                    Rename
                  </button>
                )}
                <div className="my-1.5 h-px bg-white/[0.08]" />
                <p className="px-3 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                  Active tracks
                </p>
                <div className="grid grid-cols-2 gap-1 px-2.5 py-1">
                  {TRACK_IDS.map((trackId) => {
                    const enabled = section.activeTracks.includes(trackId);
                    return (
                      <button
                        key={trackId}
                        type="button"
                        aria-pressed={enabled}
                        onClick={() => toggleSectionTrack(menu.id, trackId)}
                        className="rounded-md border px-2 py-1 font-mono text-[10px] font-medium transition-colors"
                        style={{
                          borderColor: enabled ? `${accent}88` : 'rgba(255,255,255,0.12)',
                          background: enabled ? `${accent}1c` : 'transparent',
                          color: enabled ? accent : 'var(--color-muted)',
                        }}
                      >
                        {TRACK_FULL_LABEL[trackId]}
                      </button>
                    );
                  })}
                </div>
                <div className="my-1.5 h-px bg-white/[0.08]" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={sections.length <= 1}
                  onClick={() => {
                    remove(menu.id);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                >
                  <Trash2 size={12} />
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
