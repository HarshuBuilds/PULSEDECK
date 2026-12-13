import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Lock,
  LockOpen,
  Pause,
  Play,
  RotateCcw,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import type { AgentAction, StudioLocks, TrackId } from '../types/studio';

export type AgentEventStatus = 'completed' | 'blocked' | 'failed' | 'pending' | 'cancelled';

export interface AgentChange {
  label: string;
  from: string;
  to: string;
}

/** One real operation the Ghost Producer performed (or was refused). */
export interface AgentEvent {
  id: number;
  at: number;
  label: string;
  message: string;
  status: AgentEventStatus;
  source: 'bridge' | 'demo';
  action: AgentAction | null;
  changes: AgentChange[];
}

export interface GhostProducerPanelProps {
  events: AgentEvent[];
  bridgeStatus: 'connecting' | 'online' | 'offline' | 'hosted';
  paused: boolean;
  busy: boolean;
  queue: number;
  projectTitle: string;
  accent: string;
  locks: StudioLocks;
  activeSource: 'bridge' | 'demo' | null;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onUndo: () => void;
  onReplay: (event: AgentEvent) => void;
  onToggleTrackLock: (trackId: TrackId) => void;
  onToggleMacroLock: (macro: keyof StudioLocks['macros']) => void;
  onToggleArrangementLock: () => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<AgentEventStatus, string> = {
  completed: 'done',
  blocked: 'blocked',
  failed: 'failed',
  pending: 'queued',
  cancelled: 'cancelled',
};

const STATUS_COLOR: Record<AgentEventStatus, string> = {
  completed: 'var(--color-ok)',
  blocked: 'var(--color-warn)',
  failed: '#f87171',
  pending: '#a1a1aa',
  cancelled: '#71717a',
};

const TRACK_LABEL: Record<TrackId, string> = {
  drums: 'Kick & perc',
  bass808: 'Titan 808',
  hook: 'Lead hook',
  pad: 'Atmos pad',
};

export function GhostProducerPanel({
  events,
  bridgeStatus,
  paused,
  busy,
  queue,
  projectTitle,
  accent,
  locks,
  activeSource,
  onPause,
  onResume,
  onStop,
  onUndo,
  onReplay,
  onToggleTrackLock,
  onToggleMacroLock,
  onToggleArrangementLock,
  onClose,
}: GhostProducerPanelProps) {
  const [tab, setTab] = useState<'feed' | 'locks'>('feed');
  const [openId, setOpenId] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Below xl the panel is a full-height drawer: lock the page behind it and let
  // Escape close it. Docked at xl, it is just a column and neither applies.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1280px)');
    let previous = document.body.style.overflow;
    let locked = false;

    const sync = () => {
      if (!query.matches && !locked) {
        previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        locked = true;
      } else if (query.matches && locked) {
        document.body.style.overflow = previous;
        locked = false;
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !query.matches) closeRef.current();
    };

    sync();
    query.addEventListener('change', sync);
    window.addEventListener('keydown', onKey);
    return () => {
      query.removeEventListener('change', sync);
      window.removeEventListener('keydown', onKey);
      if (locked) document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const statusText =
    paused
      ? 'Paused by you'
      : bridgeStatus === 'online'
        ? busy
          ? 'Executing'
          : 'Listening'
        : bridgeStatus === 'hosted'
          ? 'Demo only'
          : bridgeStatus === 'connecting'
            ? 'Linking'
            : 'Offline';

  return (
    <aside
      aria-label="Ghost producer"
      className="deck-skin deck-panel fixed inset-y-0 right-0 z-50 flex w-[min(92vw,360px)] shrink-0 flex-col overflow-hidden border-l border-white/[0.1] bg-deck-900/95 shadow-2xl backdrop-blur-xl xl:static xl:z-auto xl:w-[336px] xl:rounded-xl xl:border xl:border-white/[0.08] xl:bg-deck-900/85 xl:backdrop-blur-none"
    >
      <header className="border-b border-white/[0.07] px-3.5 py-3">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1]"
            style={{ color: accent, background: `${accent}16` }}
          >
            <Bot size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">Ghost producer</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
              {statusText}
              {queue > 0 ? ` · ${queue} queued` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ghost Producer panel"
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] text-muted transition-colors hover:border-white/25 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-white/[0.06] bg-deck-950/60 p-2.5 text-[11px]">
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">Project</dt>
            <dd className="mt-0.5 truncate font-medium text-ink">{projectTitle}</dd>
          </div>
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">Client</dt>
            <dd className="mt-0.5 truncate font-medium text-ink">
              {activeSource === 'demo'
                ? 'Demo producer'
                : activeSource === 'bridge'
                  ? 'Agent bridge'
                  : bridgeStatus === 'hosted'
                    ? 'None (static)'
                    : 'Waiting'}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">Connection</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-ink">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  background:
                    bridgeStatus === 'online' ? 'var(--color-ok)' : 'rgba(255,255,255,0.28)',
                }}
              />
              {bridgeStatus}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">Transport</dt>
            <dd className="mt-0.5 font-mono text-[11px] text-ink">
              {busy ? 'working' : paused ? 'paused' : 'ready'}
            </dd>
          </div>
        </dl>

        <div className="mt-2.5 flex items-center gap-1.5">
          {paused ? (
            <button
              type="button"
              onClick={onResume}
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.08]"
            >
              <Play size={12} />
              Resume
            </button>
          ) : (
            <button
              type="button"
              onClick={onPause}
              disabled={bridgeStatus !== 'online'}
              title={
                bridgeStatus === 'online'
                  ? 'Pause: hold incoming actions in the queue'
                  : 'Pausing needs the live bridge'
              }
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-35"
            >
              <Pause size={12} />
              Pause
            </button>
          )}
          <button
            type="button"
            onClick={onStop}
            className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.08]"
            title="Stop the agent queue and the running demo"
          >
            <Square size={11} />
            Stop
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={events.length === 0}
            className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] text-[11px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-35"
            title="Undo the last musical change (agent or manual)"
          >
            <Undo2 size={12} />
            Undo
          </button>
        </div>
      </header>

      <div className="flex border-b border-white/[0.07] px-3">
        {(['feed', 'locks'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setTab(entry)}
            aria-pressed={tab === entry}
            className={`px-3 py-2 text-[12px] font-medium transition-colors ${
              tab === entry ? 'text-ink' : 'text-muted hover:text-ink'
            }`}
            style={tab === entry ? { boxShadow: `inset 0 -2px 0 ${accent}` } : undefined}
          >
            {entry === 'feed' ? `Activity · ${events.length}` : 'Permissions'}
          </button>
        ))}
      </div>

      {tab === 'feed' ? (
        <div className="deck-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2.5 xl:max-h-[460px] xl:min-h-[180px]">
          {events.length === 0 ? (
            <p className="rounded-lg border border-dashed border-white/[0.1] px-3 py-4 text-[12px] leading-relaxed text-muted">
              No operations yet. Run the demo producer, or send an action to
              <span className="font-mono text-[11px] text-ink"> POST /agent/action</span> — everything
              logged here comes from the real bridge.
            </p>
          ) : (
            <ol className="space-y-1.5">
              {[...events].reverse().map((event) => {
                const open = openId === event.id;
                const seconds = Math.max(0, Math.round((now - event.at) / 1000));
                return (
                  <li
                    key={event.id}
                    className="rounded-lg border border-white/[0.07] bg-deck-950/60 px-2.5 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? null : event.id)}
                      className="flex w-full items-start gap-2 text-left"
                      aria-expanded={open}
                    >
                      {open ? (
                        <ChevronDown size={13} className="mt-0.5 shrink-0 text-muted" />
                      ) : (
                        <ChevronRight size={13} className="mt-0.5 shrink-0 text-muted" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-medium text-ink">
                            {event.label}
                          </span>
                          <span
                            className="font-mono text-[10px] uppercase tracking-[0.06em]"
                            style={{ color: STATUS_COLOR[event.status] }}
                          >
                            {STATUS_LABEL[event.status]}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted">
                            {seconds}s
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] leading-relaxed text-muted">
                          {event.message}
                        </span>
                        {event.changes.length > 0 ? (
                          <span className="mt-1 block space-y-0.5">
                            {event.changes.slice(0, 3).map((change) => (
                              <span
                                key={change.label}
                                className="flex items-center gap-1.5 font-mono text-[10px]"
                              >
                                <span className="text-muted">{change.label}</span>
                                <span className="text-muted/75 line-through">{change.from}</span>
                                <span style={{ color: accent }}>→ {change.to}</span>
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </span>
                    </button>

                    {open ? (
                      <div className="mt-2 border-t border-white/[0.07] pt-2">
                        <pre className="deck-scroll max-h-32 overflow-auto rounded-md bg-black/35 p-2 font-mono text-[10px] leading-relaxed text-muted">
                          {JSON.stringify(event.action, null, 2)}
                        </pre>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onReplay(event)}
                            disabled={!event.action || event.status === 'blocked'}
                            className="flex h-6 items-center gap-1 rounded-md border border-white/[0.12] px-2 text-[11px] font-medium text-ink transition-colors hover:border-white/25 disabled:opacity-35"
                          >
                            <RotateCcw size={10} />
                            Replay
                          </button>
                          <span className="font-mono text-[10px] text-muted">
                            {event.source} · {new Date(event.at).toLocaleTimeString()}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : (
        <div className="deck-scroll max-h-[460px] min-h-[180px] flex-1 overflow-y-auto px-3 py-3">
          <p className="text-[11px] leading-relaxed text-muted">
            Locked items reject agent writes. Rejections are logged in the activity feed.
          </p>

          <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            Tracks
          </p>
          <div className="mt-1.5 space-y-1.5">
            {(Object.keys(TRACK_LABEL) as TrackId[]).map((trackId) => (
              <LockRow
                key={trackId}
                label={TRACK_LABEL[trackId]}
                locked={locks.tracks[trackId]}
                onToggle={() => onToggleTrackLock(trackId)}
              />
            ))}
          </div>

          <p className="mt-3.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            Macros
          </p>
          <div className="mt-1.5 space-y-1.5">
            {(['drive', 'sidechain', 'swing', 'filter'] as const).map((macro) => (
              <LockRow
                key={macro}
                label={macro === 'filter' ? 'Master cut' : macro === 'sidechain' ? 'Pump' : macro}
                locked={locks.macros[macro]}
                onToggle={() => onToggleMacroLock(macro)}
              />
            ))}
          </div>

          <p className="mt-3.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            Arrangement
          </p>
          <div className="mt-1.5">
            <LockRow
              label="Timeline sections"
              locked={locks.arrangement}
              onToggle={onToggleArrangementLock}
            />
          </div>
        </div>
      )}
    </aside>
  );
}

function LockRow({
  label,
  locked,
  onToggle,
}: {
  label: string;
  locked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={locked}
      className="flex h-8 w-full items-center justify-between rounded-lg border px-2.5 text-left transition-colors hover:border-white/20"
      style={{
        borderColor: locked ? 'rgba(229,176,79,0.4)' : 'rgba(255,255,255,0.08)',
        backgroundColor: locked ? 'rgba(229,176,79,0.07)' : 'rgba(255,255,255,0.02)',
      }}
    >
      <span className="text-[12px] font-medium capitalize text-ink">{label}</span>
      <span
        className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em]"
        style={{ color: locked ? 'var(--color-warn)' : 'var(--color-muted)' }}
      >
        {locked ? <Lock size={11} /> : <LockOpen size={11} />}
        {locked ? 'Locked' : 'Open'}
      </span>
    </button>
  );
}
