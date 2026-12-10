import { useEffect, useRef, useState } from 'react';
import { Copy, Plus, SkipForward, Sparkles, Trash2, GripVertical, Lock, PenLine } from 'lucide-react';
import type { SongSection, TrackId } from '../types/studio';
import {
  stepsPerBar,
  type ArrangementAutomation,
  type AutomationLane,
  type TimeSignature,
} from '../types/universal';
import { automationValueAt, setAutomationPoint } from '../audio/automation';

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
 * One drawable lane: every bar is a cell, pointer-drag paints the envelope. The
 * values are normalised 0…1 and resolved by `audio/automation.ts` in both the
 * live engine and the exporter.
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
    <div className="flex items-center gap-1.5">
      <span className="w-12 shrink-0 font-mono text-[6px] uppercase tracking-[0.1em] text-muted">
        {label}
      </span>
      <div className="flex min-w-0 flex-1 gap-[2px]">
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
              className="relative h-7 flex-1 overflow-hidden rounded-sm border border-white/[0.08] bg-white/[0.03]"
            >
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0"
                style={{ height: `${Math.round(value * 100)}%`, background: color, opacity: 0.5 }}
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

/**
 * Interactive arrangement timeline: selection, drag reorder, resizable bar
 * counts, duplication, deletion, preview, bar numbering and a live playhead.
 * Every operation writes the same `SongSection[]` the Agent Bridge uses.
 */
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
  /** Inline rename draft; `window.prompt` is blocked in sandboxed frames. */
  const [renameDraft, setRenameDraft] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const resize = useRef<{ id: string; startX: number; bars: number; perBar: number } | null>(
    null,
  );
  const stripRef = useRef<HTMLDivElement | null>(null);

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
      className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Arrangement</h2>
        <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          {sections.length} sections · {totalBars} bars
        </span>
        {locked ? (
          <span className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-[0.12em] text-[color:var(--color-warn)]">
            <Lock size={9} />
            Agent locked
          </span>
        ) : null}
        <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
          {playing ? 'click to jump · drag to reorder · edge to resize' : 'press play to jump'}
        </span>
        {onToggleTransitions ? (
          <button
            type="button"
            onClick={onToggleTransitions}
            aria-pressed={transitions}
            className="flex items-center gap-1 rounded-md border px-1.5 py-1 font-mono text-[8px] uppercase tracking-[0.12em] transition-colors"
            style={{
              borderColor: transitions ? `${accent}66` : 'rgba(255,255,255,0.1)',
              background: transitions ? `${accent}18` : 'transparent',
              color: transitions ? accent : '#a1a1aa',
            }}
            title="Toggle automatic risers, crashes, impacts & bar-4/8 drum fills"
          >
            <Sparkles size={10} />
            FX &amp; Fills
          </button>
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
          className="flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-muted transition-colors hover:border-white/25 hover:text-ink"
          title="Add a section at the end of the timeline"
        >
          <Plus size={10} />
          Section
        </button>
      </div>

      <div ref={stripRef} className="mt-2.5 flex flex-col gap-1.5 sm:flex-row">
        {sections.map((section, index) => {
          const active = playing && index === activeIndex;
          const selected = section.id === selectedId;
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
              className="relative min-w-0 flex-1 overflow-hidden rounded-lg border text-left transition-colors"
              style={{
                flexGrow: section.bars,
                borderColor: selected
                  ? `${accent}99`
                  : active
                    ? `${accent}66`
                    : 'rgba(255,255,255,0.06)',
                background: active
                  ? `color-mix(in oklab, ${accent} 10%, rgba(255,255,255,0.02))`
                  : 'rgba(255,255,255,0.02)',
                boxShadow: active ? `inset 0 0 34px -22px ${accent}` : undefined,
                outline: dropId === section.id ? `1px dashed ${accent}` : undefined,
                opacity: dragId === section.id ? 0.45 : 1,
              }}
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-0"
                style={{
                  width: `${progress * 100}%`,
                  background: `linear-gradient(90deg, ${accent}10, ${accent}33)`,
                  transition: `width ${Math.max(60, stepMs)}ms linear`,
                }}
              />
              <span
                aria-hidden
                className="absolute inset-y-0 w-[2px]"
                style={{
                  left: `${progress * 100}%`,
                  background: accent,
                  opacity: active ? 0.9 : 0,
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
                className="relative block w-full px-2.5 py-2 text-left"
                title={`${section.name} · bars ${starts[index]}–${(starts[index] ?? 1) + section.bars - 1} · ${section.activeTracks.length} tracks`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 font-mono text-[7px] uppercase tracking-[0.16em] text-muted">
                      <GripVertical size={8} className="shrink-0 opacity-50" />
                      {String(index + 1).padStart(2, '0')} · {section.bars} bars
                    </span>
                    <span
                      className="mt-0.5 block truncate text-[11px] font-semibold tracking-[0.12em]"
                      style={{ color: active || selected ? accent : 'var(--color-ink)' }}
                    >
                      {section.name}
                    </span>
                  </span>
                  <span className="shrink-0 text-right font-mono text-[7px] uppercase tracking-[0.1em] text-muted">
                    <span className="block">
                      {section.activeTracks.length} {section.activeTracks.length === 1 ? 'track' : 'tracks'}
                    </span>
                    <span className="mt-0.5 block">
                      {active ? `${bar}/${section.bars}` : `bar ${starts[index]}`}
                    </span>
                  </span>
                </span>
              </button>

              <span className="relative flex items-center justify-between gap-1 px-2 pb-1.5">
                <span className="flex items-center gap-0.5">
                  {section.activeTracks.map((trackId) => (
                    <span
                      key={trackId}
                      className="rounded-sm px-1 py-[1px] font-mono text-[6px] uppercase tracking-[0.08em]"
                      style={{
                        color: active ? accent : 'var(--color-muted)',
                        background: 'rgba(255,255,255,0.05)',
                      }}
                    >
                      {trackId === 'bass808' ? '808' : trackId.slice(0, 4)}
                    </span>
                  ))}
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
                    className="rounded p-0.5 text-muted transition-colors hover:text-ink"
                  >
                    <SkipForward size={9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicate(section.id)}
                    title="Duplicate this section"
                    aria-label={`Duplicate ${section.name}`}
                    className="rounded p-0.5 text-muted transition-colors hover:text-ink"
                  >
                    <Copy size={9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(section.id)}
                    disabled={sections.length <= 1}
                    title="Delete this section"
                    aria-label={`Delete ${section.name}`}
                    className="rounded p-0.5 text-muted transition-colors hover:text-red-300 disabled:opacity-30"
                  >
                    <Trash2 size={9} />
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
                  const width = stripRef.current?.getBoundingClientRect().width ?? 600;
                  resize.current = {
                    id: section.id,
                    startX: event.clientX,
                    bars: section.bars,
                    // Frozen at grab time: the strip re-renders while dragging.
                    perBar: Math.max(8, width / Math.max(1, totalBars)),
                  };
                }}
                onPointerMove={(event) => {
                  const state = resize.current;
                  if (!state || state.id !== section.id) return;
                  resizeTo(state.id, state.bars + (event.clientX - state.startX) / state.perBar);
                }}
                className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
                style={{ background: `linear-gradient(90deg, transparent, ${accent}55)` }}
              />
            </div>
          );
        })}
      </div>

      {onAutomationChange ? (
        <div className="mt-2.5 rounded-lg border border-white/[0.07] bg-deck-950/60 p-2">
          <div className="flex flex-wrap items-center gap-2">
            <PenLine size={10} style={{ color: accent }} />
            <span className="font-mono text-[7px] uppercase tracking-[0.16em] text-ink">
              Bar automation
            </span>
            <span className="font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
              drag a bar up/down · played and bounced by the same envelope
            </span>
          </div>
          <div className="mt-1.5 space-y-1">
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
              color="#d8a34a"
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
                color="#65c98b"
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
          className="fixed z-50 w-44 overflow-hidden rounded-lg border border-white/10 bg-deck-850 py-1 shadow-2xl"
          style={{
            left: Math.max(8, Math.min(menu.x, window.innerWidth - 184)),
            top: Math.max(8, Math.min(menu.y, window.innerHeight - 240)),
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {(() => {
            const index = sections.findIndex((section) => section.id === menu.id);
            const section = sections[index];
            if (!section) return null;
            return (
              <>
                <p className="px-2 py-1 font-mono text-[7px] uppercase tracking-[0.16em] text-muted">
                  {section.name}
                </p>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onJump(index);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left font-mono text-[9px] uppercase tracking-[0.1em] text-ink hover:bg-white/[0.06]"
                >
                  <SkipForward size={10} />
                  Preview
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    duplicate(menu.id);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left font-mono text-[9px] uppercase tracking-[0.1em] text-ink hover:bg-white/[0.06]"
                >
                  <Copy size={10} />
                  Duplicate
                </button>
                <div className="my-1 h-px bg-white/[0.07]" />
                <div className="flex items-center gap-1 px-2 py-1">
                  <button
                    type="button"
                    onClick={() => resizeTo(menu.id, section.bars - 1)}
                    className="flex-1 rounded border border-white/10 py-1 font-mono text-[9px] text-ink hover:border-white/25"
                    aria-label="One bar shorter"
                  >
                    −1 bar
                  </button>
                  <button
                    type="button"
                    onClick={() => resizeTo(menu.id, section.bars + 1)}
                    className="flex-1 rounded border border-white/10 py-1 font-mono text-[9px] text-ink hover:border-white/25"
                    aria-label="One bar longer"
                  >
                    +1 bar
                  </button>
                </div>
                {renameDraft !== null ? (
                  <form
                    className="flex items-center gap-1 px-2 py-1.5"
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
                      className="min-w-0 flex-1 rounded border border-white/15 bg-deck-950 px-1.5 py-1 font-mono text-[9px] text-ink"
                    />
                    <button
                      type="submit"
                      className="rounded border border-white/15 px-1.5 py-1 font-mono text-[9px] uppercase text-ink hover:border-white/30"
                    >
                      OK
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setRenameDraft(section.name)}
                    className="flex w-full items-center gap-2 px-2 py-1.5 text-left font-mono text-[9px] uppercase tracking-[0.1em] text-ink hover:bg-white/[0.06]"
                  >
                    Rename
                  </button>
                )}
                <div className="my-1 h-px bg-white/[0.07]" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={sections.length <= 1}
                  onClick={() => {
                    remove(menu.id);
                    setMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left font-mono text-[9px] uppercase tracking-[0.1em] text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                >
                  <Trash2 size={10} />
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
