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

/** Status is a lamp, never an inline per-status colour. */
const STATUS_LAMP: Record<AgentEventStatus, string> = {
  completed: 'pd-lamp-live',
  blocked: 'pd-lamp-warn',
  failed: 'pd-lamp-danger',
  pending: '',
  cancelled: '',
};

const TRACK_LABEL: Record<TrackId, string> = {
  drums: 'Kick & perc',
  bass808: 'Titan 808',
  hook: 'Lead hook',
  pad: 'Atmos pad',
};

/** The one place the drawer/docked breakpoint is written down. */
const DOCK_QUERY = '(min-width: 1280px)';

export function GhostProducerPanel({
  events,
  bridgeStatus,
  paused,
  busy,
  queue,
  projectTitle,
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
    const query = window.matchMedia(DOCK_QUERY);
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

  const latestEvent = events.length > 0 ? events[events.length - 1] : null;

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

  const statusLamp =
    paused ? 'pd-lamp-warn' : bridgeStatus === 'online' ? 'pd-lamp-live' : '';

  const connectionLamp =
    bridgeStatus === 'online'
      ? 'pd-lamp-live'
      : bridgeStatus === 'connecting'
        ? 'pd-lamp-warn'
        : '';

  const transportLamp = busy ? 'pd-lamp-live' : paused ? 'pd-lamp-warn' : '';

  return (
    <aside
      aria-label="Ghost producer"
      className="deck-skin pd-panel fixed inset-y-0 right-0 z-50 flex w-[92vw] max-w-84 shrink-0 flex-col overflow-hidden rounded-none border-0 border-l border-hairline shadow-float backdrop-blur-xl xl:static xl:z-auto xl:w-84 xl:rounded-panel xl:border xl:shadow-panel xl:backdrop-blur-none"
    >
      <header className="border-b border-hairline px-3.5 py-3">
        <div className="flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-hairline bg-surface-raised text-accent-soft">
            <Bot size={16} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="pd-head">Ghost producer</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={`pd-lamp ${statusLamp}`} aria-hidden />
              <span className="pd-hint text-ink-2">{statusText}</span>
              <span role="status" aria-live="polite" className="pd-num">
                {queue} queued
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ghost Producer panel"
            className="pd-btn pd-btn-ghost ml-auto h-8 w-8 shrink-0 px-0"
          >
            <X size={14} aria-hidden />
          </button>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
          <div className="min-w-0">
            <dt className="pd-hint">Project</dt>
            <dd className="mt-0.5 truncate text-body font-medium text-ink-1">{projectTitle}</dd>
          </div>
          <div className="min-w-0">
            <dt className="pd-hint">Client</dt>
            <dd className="mt-0.5 truncate text-body font-medium text-ink-1">
              {activeSource === 'demo'
                ? 'Demo producer'
                : activeSource === 'bridge'
                  ? 'Agent bridge'
                  : bridgeStatus === 'hosted'
                    ? 'None (static)'
                    : 'Waiting'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="pd-hint">Connection</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 text-body text-ink-1">
              <span className={`pd-lamp ${connectionLamp}`} aria-hidden />
              {bridgeStatus}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="pd-hint">Transport</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 text-body text-ink-1">
              <span className={`pd-lamp ${transportLamp}`} aria-hidden />
              {busy ? 'working' : paused ? 'paused' : 'ready'}
            </dd>
          </div>
        </dl>

        <div className="mt-3 flex items-center gap-1.5">
          {paused ? (
            <button
              type="button"
              onClick={onResume}
              className="pd-btn pd-btn-secondary h-8 flex-1 px-0"
            >
              <Play size={12} aria-hidden />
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
              className="pd-btn pd-btn-secondary h-8 flex-1 px-0"
            >
              <Pause size={12} aria-hidden />
              Pause
            </button>
          )}
          <button
            type="button"
            onClick={onStop}
            className="pd-btn pd-btn-secondary h-8 flex-1 px-0"
            title="Stop the agent queue and the running demo"
          >
            <Square size={11} aria-hidden />
            Stop
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={events.length === 0}
            className="pd-btn pd-btn-secondary h-8 flex-1 px-0"
            title="Undo the last musical change (agent or manual)"
          >
            <Undo2 size={12} aria-hidden />
            Undo
          </button>
        </div>
      </header>

      <div role="tablist" aria-label="Ghost producer views" className="flex border-b border-hairline px-3">
        {(['feed', 'locks'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            id={`ghost-tab-${entry}`}
            aria-selected={tab === entry}
            aria-controls={`ghost-panel-${entry}`}
            onClick={() => setTab(entry)}
            className={`-mb-px h-10 border-b-2 px-3 text-body transition-colors ${
              tab === entry
                ? 'border-accent font-medium text-ink-1'
                : 'border-transparent text-ink-2 hover:text-ink-1'
            }`}
          >
            {entry === 'feed' ? `Activity · ${events.length}` : 'Permissions'}
          </button>
        ))}
      </div>

      {tab === 'feed' ? (
        <div
          role="tabpanel"
          id="ghost-panel-feed"
          aria-labelledby="ghost-tab-feed"
          className="deck-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2.5 xl:max-h-[460px] xl:min-h-[180px]"
        >
          {events.length === 0 ? (
            <div className="pd-well px-3 py-3">
              <p className="text-body text-ink-1">Nothing has run yet.</p>
              <p className="pd-hint mt-1">
                Run the demo producer from the transport bar, or send an action to the bridge at
                POST /agent/action — every row here is a real operation, refused ones included.
              </p>
            </div>
          ) : (
            <>
            <p role="status" aria-live="polite" className="sr-only">
              {latestEvent
                ? `Latest operation: ${latestEvent.label} — ${STATUS_LABEL[latestEvent.status]}`
                : ''}
            </p>
            <ol aria-busy={busy} className="space-y-1">
              {[...events].reverse().map((event) => {
                const open = openId === event.id;
                const seconds = Math.max(0, Math.round((now - event.at) / 1000));
                return (
                  <li
                    key={event.id}
                    className="rounded-card border border-hairline bg-surface-raised/60"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? null : event.id)}
                      className="flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left"
                      aria-expanded={open}
                    >
                      {open ? (
                        <ChevronDown size={13} className="shrink-0 text-ink-3" aria-hidden />
                      ) : (
                        <ChevronRight size={13} className="shrink-0 text-ink-3" aria-hidden />
                      )}
                      <span className="pd-num w-8 shrink-0 text-right">{seconds}s</span>
                      <span className="min-w-0 flex-1 truncate text-body font-medium text-ink-1">
                        {event.label}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className={`pd-lamp ${STATUS_LAMP[event.status]}`} aria-hidden />
                        <span className="pd-hint text-ink-2">{STATUS_LABEL[event.status]}</span>
                      </span>
                    </button>
                    <p className="truncate px-2.5 pb-1.5 pl-[3.4rem] text-sm text-ink-2">
                      {event.message}
                    </p>

                    {open ? (
                      <div className="border-t border-hairline px-2.5 py-2">
                        <pre className="deck-scroll max-h-32 overflow-auto rounded-control bg-surface-well p-2 font-mono text-sm leading-relaxed text-ink-2">
                          {JSON.stringify(event.action, null, 2)}
                        </pre>
                        {event.changes.length > 0 ? (
                          <ul className="mt-2 space-y-1">
                            {event.changes.slice(0, 3).map((change) => (
                              <li
                                key={change.label}
                                className="flex flex-wrap items-baseline gap-x-1.5 text-sm"
                              >
                                <span className="text-ink-3">{change.label}</span>
                                <span className="text-ink-2 line-through">{change.from}</span>
                                <span className="text-ink-1">→ {change.to}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onReplay(event)}
                            disabled={!event.action || event.status === 'blocked'}
                            className="pd-btn pd-btn-secondary h-7 px-2"
                          >
                            <RotateCcw size={10} aria-hidden />
                            Replay
                          </button>
                          <span className="pd-hint">
                            {event.source} · {new Date(event.at).toLocaleTimeString()}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            </>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="ghost-panel-locks"
          aria-labelledby="ghost-tab-locks"
          className="deck-scroll max-h-[460px] min-h-[180px] flex-1 overflow-y-auto px-3 py-3"
        >
          <p className="pd-hint">
            Locked items reject agent writes, and the refusal is logged in the activity feed.
          </p>

          <h3 className="mt-3 text-sm font-semibold text-ink-2">Tracks</h3>
          <div className="mt-1.5 space-y-1">
            {(Object.keys(TRACK_LABEL) as TrackId[]).map((trackId) => (
              <LockRow
                key={trackId}
                label={TRACK_LABEL[trackId]}
                locked={locks.tracks[trackId]}
                onToggle={() => onToggleTrackLock(trackId)}
              />
            ))}
          </div>

          <h3 className="mt-3 text-sm font-semibold text-ink-2">Macros</h3>
          <div className="mt-1.5 space-y-1">
            {(['drive', 'sidechain', 'swing', 'filter'] as const).map((macro) => (
              <LockRow
                key={macro}
                label={macro === 'filter' ? 'Master cut' : macro === 'sidechain' ? 'Pump' : macro}
                locked={locks.macros[macro]}
                onToggle={() => onToggleMacroLock(macro)}
              />
            ))}
          </div>

          <h3 className="mt-3 text-sm font-semibold text-ink-2">Arrangement</h3>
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
      className="flex h-10 w-full items-center gap-2.5 rounded-control border border-hairline px-2.5 text-left transition-colors hover:border-deck-600 hover:bg-surface-raised"
    >
      <span className={`pd-lamp ${locked ? 'pd-lamp-warn' : ''}`} aria-hidden />
      <span className="text-body text-ink-1">{label}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {locked ? (
          <Lock size={12} className="text-warn" aria-hidden />
        ) : (
          <LockOpen size={12} className="text-ink-3" aria-hidden />
        )}
        <span className="pd-hint text-ink-2">{locked ? 'Locked' : 'Open'}</span>
      </span>
    </button>
  );
}
