import { useEffect, useRef, useState, type CSSProperties } from 'react';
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
import type { SongSection, TrackId } from '../types/studio';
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
  const paint = (bar: number, event: { clientY: number; currentTarget: HTMLButtonElement }) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const value = 1 - (event.clientY - rect.top) / Math.max(1, rect.height);
    onChange(setAutomationPoint(lane, bar, value, bars));
  };

  return (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[11px] font-medium text-muted">{label}</span>
      <div className="min-w-0 flex-1 overflow-x-auto pb-0.5">
        <div className="flex gap-[3px]">
          {Array.from({ length: Math.max(1, bars) }, (_, bar) => {
            const value = automationValueAt(lane, bar, neutral);
            return (
              <button
                key={bar}
                type="button"
                aria-label={`${label} bar ${bar + 1}`}
                title={`${label} · bar ${bar + 1} · ${Math.round(value * 100)}%`}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture?.(event.pointerId);
                  paint(bar, { clientY: event.clientY, currentTarget: event.currentTarget });
                }}
                onPointerMove={(event) => {
                  if (event.buttons !== 1) return;
                  paint(bar, { clientY: event.clientY, currentTarget: event.currentTarget });
                }}
                className="relative h-7 flex-1 overflow-hidden rounded-[4px] border border-white/[0.08] bg-white/[0.03] transition-colors hover:border-white/20"
                style={{ minWidth: `${MIN_AUTOMATION_BAR_PX}px` }}
              >
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 rounded-t-[2px]"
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
  onJump,
  onSelect,
  onChange,
  transitions = false,
  onToggleTransitions,
  automation,
  onAutomationChange,
  automationChannelId = null,
}: ArrangementTimelineProps) {
  const totalBars = sections.reduce((total, section) => total + section.bars, 0);
  const barSteps = stepsPerBar(meter);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renameDraft, setRenameDraft] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const resize = useRef<{ id: string; startX: number; bars: number; perBar: number } | null>(
    null,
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

  useEffect(() => {
    const end = () => {
      resize.current = null;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  /** Absolute start bar (1-based) of every section. */
  const starts: number[] = [];
  let running = 1;
  for (const section of sections) {
    starts.push(running);
    running += section.bars;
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
          {playing ? 'Click to jump · drag to reorder · edge to resize' : 'Drag to reorder · right-click for actions'}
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
          const active = playing && index === activeIndex;
          const selected = section.id === selectedId;
          const minCardWidth = computeSectionCardMinWidth(section.bars);
          const progress = active
            ? Math.min(
                1,
                Math.max(
                  0,
                  ((bar - 1) * barSteps + Math.max(0, step) + 1) /
                    Math.max(1, section.bars * barSteps),
                ),
              )
            : 0;

          const cardStyle: CSSProperties & { '--sec-min': string } = {
            '--sec-min': `${minCardWidth}px`,
            flexGrow: section.bars,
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
                  if (playing) onJump(index);
                }}
                aria-pressed={selected}
                className="relative block w-full px-3 pb-1.5 pt-2.5 text-left"
                title={`${section.name} · bars ${starts[index]}–${(starts[index] ?? 1) + section.bars - 1} · ${section.activeTracks.length} tracks`}
              >
                <span className="flex items-center justify-between gap-2 whitespace-nowrap font-mono text-[10px] tabular-nums text-muted">
                  <span className="flex items-center gap-1">
                    <GripVertical size={10} className="shrink-0 opacity-60" />
                    {String(index + 1).padStart(2, '0')} · {section.bars}{' '}
                    {section.bars === 1 ? 'bar' : 'bars'}
                  </span>
                  <span>{active ? `${bar}/${section.bars}` : `Bar ${starts[index]}`}</span>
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
                  {section.activeTracks.map((trackId) => (
                    <span
                      key={trackId}
                      className="rounded px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase"
                      style={{
                        color: active ? accent : 'var(--color-muted)',
                        background: 'rgba(255,255,255,0.06)',
                      }}
                    >
                      {trackId === 'bass808' ? '808' : trackId.slice(0, 4)}
                    </span>
                  ))}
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
                  event.currentTarget.setPointerCapture(event.pointerId);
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
                  resizeTo(state.id, state.bars + (event.clientX - state.startX) / state.perBar);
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
          role="menu"
          className="fixed z-50 w-48 overflow-hidden rounded-xl border border-white/12 bg-deck-850 py-1.5 shadow-2xl"
          style={{
            left: Math.max(8, Math.min(menu.x, window.innerWidth - 204)),
            top: Math.max(8, Math.min(menu.y, window.innerHeight - 260)),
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
