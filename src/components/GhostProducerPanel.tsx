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
      className="deck-skin fixed inset-y-0 right-0 z-50 flex w-[min(92vw,340px)] shrink-0 flex-col overflow-hidden border-l border-white/10 bg-deck-900/95 shadow-2xl backdrop-blur-xl xl:static xl:z-auto xl:w-[318px] xl:rounded-xl xl:border xl:border-white/[0.07] xl:bg-deck-900/85 xl:shadow-none xl:backdrop-blur-none"
    >
      <header className="border-b border-white/[0.06] px-3 py-2">
        <div className="flex items-center gap-2">
          <span
            className="flex h-6 w-6 items-center justify-center rounded-md border border-white/10"
            style={{ color: accent, background: `${accent}12` }}
          >
            <Bot size={13} />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-ink">Ghost producer</p>
            <p className="font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
              {statusText}
              {queue > 0 ? ` · ${queue} queued` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ghost Producer panel"
            className="ml-auto text-muted transition-colors hover:text-ink"
          >
            <X size={12} />
          </button>
        </div>

        <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-[7px] uppercase tracking-[0.1em]">
          <div>
            <dt className="text-muted">Project</dt>
            <dd className="truncate text-ink">{projectTitle}</dd>
          </div>
          <div>
            <dt className="text-muted">Client</dt>
            <dd className="truncate text-ink">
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
            <dt className="text-muted">Connection</dt>
            <dd className="flex items-center gap-1 text-ink">
              <span
                className="h-1 w-1 rounded-full"
                style={{
                  background:
                    bridgeStatus === 'online' ? 'var(--color-ok)' : 'rgba(255,255,255,0.25)',
                }}
              />
              {bridgeStatus}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Transport</dt>
            <dd className="text-ink">{busy ? 'working' : paused ? 'paused' : 'ready'}</dd>
          </div>
        </dl>

        <div className="mt-2 flex items-center gap-1">
          {paused ? (
            <button
              type="button"
              onClick={onResume}
              className="flex flex-1 items-center justify-center gap-1 rounded-md border border-white/10 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/25"
            >
              <Play size={9} />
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
              className="flex flex-1 items-center justify-center gap-1 rounded-md border border-white/10 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
            >
              <Pause size={9} />
              Pause
            </button>
          )}
          <button
            type="button"
            onClick={onStop}
            className="flex flex-1 items-center justify-center gap-1 rounded-md border border-white/10 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/25"
            title="Stop the agent queue and the running demo"
          >
            <Square size={9} />
            Stop
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={events.length === 0}
            className="flex flex-1 items-center justify-center gap-1 rounded-md border border-white/10 py-1 font-mono text-[7px] uppercase tracking-[0.12em] text-ink hover:border-white/25 disabled:opacity-35"
            title="Undo the last musical change (agent or manual)"
          >
            <Undo2 size={9} />
            Undo
          </button>
        </div>
      </header>

      <div className="flex border-b border-white/[0.06] px-2">
        {(['feed', 'locks'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setTab(entry)}
            aria-pressed={tab === entry}
            className={`px-2 py-1.5 font-mono text-[7px] uppercase tracking-[0.14em] transition-colors ${
              tab === entry ? 'text-ink' : 'text-muted hover:text-ink'
            }`}
            style={tab === entry ? { boxShadow: `inset 0 -1px 0 ${accent}` } : undefined}
          >
            {entry === 'feed' ? `Activity · ${events.length}` : 'Permissions'}
          </button>
        ))}
      </div>

      {tab === 'feed' ? (
        <div className="deck-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 xl:max-h-[420px] xl:min-h-[160px]">
          {events.length === 0 ? (
            <p className="px-1 py-4 font-mono text-[8px] uppercase leading-relaxed tracking-[0.1em] text-muted">
              No operations yet. Run the demo producer, or send an action to
              <span className="text-ink"> POST /agent/action</span> — everything logged here comes
              from the real bridge.
            </p>
          ) : (
            <ol className="space-y-1">
              {[...events].reverse().map((event) => {
                const open = openId === event.id;
                const seconds = Math.max(0, Math.round((now - event.at) / 1000));
                return (
                  <li
                    key={event.id}
                    className="rounded-md border border-white/[0.06] bg-white/[0.015] px-1.5 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? null : event.id)}
                      className="flex w-full items-start gap-1.5 text-left"
                      aria-expanded={open}
                    >
                      {open ? (
                        <ChevronDown size={9} className="mt-0.5 shrink-0 text-muted" />
                      ) : (
                        <ChevronRight size={9} className="mt-0.5 shrink-0 text-muted" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-ink">
                            {event.label}
                          </span>
                          <span
                            className="font-mono text-[6px] uppercase tracking-[0.1em]"
                            style={{ color: STATUS_COLOR[event.status] }}
                          >
                            {STATUS_LABEL[event.status]}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-[6px] tabular-nums text-muted">
                            {seconds}s
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate font-mono text-[7px] leading-relaxed text-muted">
                          {event.message}
                        </span>
                        {event.changes.length > 0 ? (
                          <span className="mt-0.5 block space-y-0.5">
                            {event.changes.slice(0, 3).map((change) => (
                              <span
                                key={change.label}
                                className="flex items-center gap-1 font-mono text-[6px] uppercase tracking-[0.08em]"
                              >
                                <span className="text-muted">{change.label}</span>
                                <span className="text-muted line-through">{change.from}</span>
                                <span style={{ color: accent }}>→ {change.to}</span>
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </span>
                    </button>

                    {open ? (
                      <div className="mt-1 border-t border-white/[0.06] pt-1">
                        <pre className="deck-scroll max-h-28 overflow-auto rounded bg-deck-950/70 p-1 font-mono text-[6px] leading-relaxed text-muted">
                          {JSON.stringify(event.action, null, 2)}
                        </pre>
                        <div className="mt-1 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onReplay(event)}
                            disabled={!event.action || event.status === 'blocked'}
                            className="flex items-center gap-1 rounded border border-white/10 px-1 py-0.5 font-mono text-[6px] uppercase tracking-[0.1em] text-ink disabled:opacity-35"
                          >
                            <RotateCcw size={8} />
                            Replay
                          </button>
                          <span className="font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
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
        <div className="deck-scroll max-h-[420px] min-h-[160px] flex-1 overflow-y-auto px-2 py-2">
          <p className="px-1 font-mono text-[7px] uppercase leading-relaxed tracking-[0.1em] text-muted">
            Locked items reject agent writes. Rejections are logged in the activity feed.
          </p>

          <div className="mt-2 space-y-1">
            {(Object.keys(TRACK_LABEL) as TrackId[]).map((trackId) => (
              <LockRow
                key={trackId}
                label={TRACK_LABEL[trackId]}
                locked={locks.tracks[trackId]}
                onToggle={() => onToggleTrackLock(trackId)}
              />
            ))}
          </div>

          <p className="mt-3 px-1 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
            Macros
          </p>
          <div className="mt-1 space-y-1">
            {(['drive', 'sidechain', 'swing', 'filter'] as const).map((macro) => (
              <LockRow
                key={macro}
                label={macro === 'filter' ? 'Master cut' : macro === 'sidechain' ? 'Pump' : macro}
                locked={locks.macros[macro]}
                onToggle={() => onToggleMacroLock(macro)}
              />
            ))}
          </div>

          <p className="mt-3 px-1 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
            Arrangement
          </p>
          <div className="mt-1">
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
      className="flex w-full items-center justify-between rounded border border-white/[0.07] px-1.5 py-1 text-left transition-colors hover:border-white/20"
    >
      <span className="font-mono text-[7px] uppercase tracking-[0.1em] text-ink">{label}</span>
      <span
        className="flex items-center gap-1 font-mono text-[6px] uppercase tracking-[0.1em]"
        style={{ color: locked ? 'var(--color-warn)' : 'var(--color-muted)' }}
      >
        {locked ? <Lock size={8} /> : <LockOpen size={8} />}
        {locked ? 'Locked' : 'Open'}
      </span>
    </button>
  );
}
