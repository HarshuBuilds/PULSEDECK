import { useEffect, useState } from 'react';
import { Check, Copy, Plug, Terminal } from 'lucide-react';
import type { AgentEvent } from '../components/GhostProducerPanel';
import type { StudioLocks, TrackId } from '../types/studio';

export interface BridgeWorkspaceProps {
  bridgeStatus: 'connecting' | 'online' | 'offline' | 'hosted';
  endpoint: string;
  queue: number;
  events: AgentEvent[];
  locks: StudioLocks;
  lastSync: number | null;
  /** Live AudioContext state — the engine the agent is driving. */
  engineState: AudioContextState | 'uninitialized';
  /** When this dashboard session opened. */
  sessionStartedAt: number;
  onToggleTrackLock: (trackId: TrackId) => void;
  onToggleArrangementLock: () => void;
}

interface HandbookSummary {
  version?: string;
  status?: string;
  actions?: unknown;
  studio?: string | { bpm?: number; title?: string; scale?: string };
  now?: { bpm?: number; title?: string; scale?: string };
}

const TOOLS = [
  { name: 'set_stage', detail: 'bpm · scale · title · swing · persona', group: 'Transport' },
  { name: 'transport', detail: 'play · pause · stop · jump to section', group: 'Transport' },
  { name: 'sculpt_drums', detail: 'pattern · euclidean pulses · humanize', group: 'Patterns' },
  { name: 'lay_bassline', detail: 'degrees · glideEvery · explicit pattern', group: 'Patterns' },
  { name: 'add_hook', detail: 'degrees · voice (cowbell | fm | saw)', group: 'Patterns' },
  { name: 'add_pad', detail: 'degrees · voices (3 | 4)', group: 'Patterns' },
  { name: 'set_macros', detail: 'drive · sidechain · swing · filterHz', group: 'Mixing' },
  { name: 'arrange_timeline', detail: 'sections[] with bars and activeTracks', group: 'Arrangement' },
  { name: 'narrate', detail: 'message · tone — shown on the stage', group: 'Feedback' },
];

const ENDPOINTS = [
  { method: 'GET', path: '/agent', detail: 'handbook + live studio state' },
  { method: 'GET', path: '/agent/stream', detail: 'SSE channel · actions pushed to this tab' },
  { method: 'POST', path: '/agent/action', detail: 'one action, an array, or { actions }' },
  { method: 'POST', path: '/agent/dna', detail: 'browser syncs dna + project state' },
];

const CLIENTS = [
  { name: 'OpenCode CLI', detail: 'reads GET /agent, posts AgentActions' },
  { name: 'Claude Code', detail: 'same HTTP contract, no plugin needed' },
  { name: 'Cursor', detail: 'same HTTP contract' },
  { name: 'curl / scripts', detail: 'plain JSON over localhost' },
];

export function BridgeWorkspace({
  bridgeStatus,
  endpoint,
  queue,
  events,
  locks,
  lastSync,
  engineState,
  sessionStartedAt,
  onToggleTrackLock,
  onToggleArrangementLock,
}: BridgeWorkspaceProps) {
  const [handbook, setHandbook] = useState<HandbookSummary | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (bridgeStatus !== 'online') {
      setHandbook(null);
      setReachable(false);
      return;
    }

    let cancelled = false;
    void fetch('/agent')
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return (await response.json()) as HandbookSummary;
      })
      .then((payload) => {
        if (cancelled) return;
        setHandbook(payload);
        setReachable(true);
      })
      .catch(() => {
        if (!cancelled) setReachable(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bridgeStatus]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const online = bridgeStatus === 'online';

  return (
    <div className="space-y-3">
      <section
        aria-label="Agent bridge"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Plug size={13} style={{ color: online ? 'var(--color-ok)' : 'var(--color-muted)' }} />
          <h2 className="font-mono text-[9px] uppercase tracking-[0.24em] text-ink">Agent bridge</h2>
          <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-muted">
            local-first · same project state as the UI
          </span>
          <span
            className="ml-auto flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em]"
            style={{
              borderColor: online ? 'rgba(101,201,139,0.4)' : 'rgba(255,255,255,0.12)',
              color: online ? 'var(--color-ok)' : 'var(--color-muted)',
            }}
          >
            <span
              className="h-1 w-1 rounded-full"
              style={{
                background: online ? 'var(--color-ok)' : 'rgba(255,255,255,0.25)',
              }}
            />
            {online ? 'connected' : bridgeStatus}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.07] bg-deck-950/70 px-2 py-1.5">
          <Terminal size={11} className="text-muted" />
          <code className="min-w-0 flex-1 truncate font-mono text-[9px] text-ink">{endpoint}</code>
          <button
            type="button"
            onClick={() => void copy()}
            className="flex shrink-0 items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-muted hover:text-ink"
          >
            {copied ? <Check size={8} /> : <Copy size={8} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Bridge version" value={handbook?.version ?? '—'} />
          <Stat
            label="Endpoint"
            value={reachable === null ? 'checking' : reachable ? 'reachable' : 'unreachable'}
          />
          <Stat
            label="Audio engine"
            value={
              engineState === 'uninitialized'
                ? 'not started'
                : engineState === 'running'
                  ? 'running'
                  : engineState
            }
          />
          <Stat label="Session" value={new Date(sessionStartedAt).toLocaleTimeString()} />
          <Stat label="Queued actions" value={String(queue)} />
          <Stat
            label="Last state sync"
            value={lastSync ? new Date(lastSync).toLocaleTimeString() : '—'}
          />
        </dl>

        <p className="mt-2 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
          {online
            ? `Live studio state: ${
                handbook?.now?.title ?? (typeof handbook?.studio === 'object' ? handbook.studio?.title : undefined) ?? 'loading'
              } · ${
                handbook?.now?.bpm ?? (typeof handbook?.studio === 'object' ? handbook.studio?.bpm : undefined) ?? '—'
              } bpm. The bridge is the same middleware that serves this page.`
            : bridgeStatus === 'hosted'
              ? 'This is a static build: there is no middleware, so no bridge. Run npm run dev for the local endpoint — the demo producer still works here.'
              : 'Start the dev server (npm run dev) to mount the bridge, then point any agent at the endpoint above.'}
        </p>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[8px] uppercase tracking-[0.18em] text-ink">
            Connected clients
          </h3>
          <ul className="mt-1.5 space-y-1">
            <li
              className="flex items-center gap-1.5 rounded border px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.1em]"
              style={{
                borderColor: online ? 'rgba(101,201,139,0.3)' : 'rgba(255,255,255,0.07)',
                color: online ? 'var(--color-ok)' : 'var(--color-muted)',
              }}
            >
              <span
                className="h-1 w-1 rounded-full"
                style={{
                  background: online ? 'var(--color-ok)' : 'rgba(255,255,255,0.2)',
                }}
              />
              This browser · SSE
              <span className="ml-auto text-muted">{online ? 'streaming' : 'closed'}</span>
            </li>
          </ul>

          <h3 className="mt-2.5 font-mono text-[8px] uppercase tracking-[0.18em] text-ink">
            Supported clients
          </h3>
          <p className="mt-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
            Supported ≠ connected. Only the rows above are live.
          </p>
          <ul className="mt-1 space-y-1">
            {CLIENTS.map((client) => (
              <li
                key={client.name}
                className="flex items-baseline gap-1.5 rounded border border-white/[0.06] px-1.5 py-1"
              >
                <span className="font-mono text-[7px] uppercase tracking-[0.1em] text-ink">
                  {client.name}
                </span>
                <span className="ml-auto shrink-0 font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                  idle
                </span>
                <span className="w-full font-mono text-[6px] uppercase tracking-[0.08em] text-muted">
                  {client.detail}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[8px] uppercase tracking-[0.18em] text-ink">Endpoints</h3>
          <ul className="mt-1.5 space-y-1">
            {ENDPOINTS.map((entry) => (
              <li
                key={entry.path}
                className="flex items-baseline gap-1.5 rounded border border-white/[0.06] px-1.5 py-1"
              >
                <span
                  className="shrink-0 font-mono text-[6px] uppercase tracking-[0.08em]"
                  style={{ color: entry.method === 'GET' ? '#65c98b' : '#d8a34a' }}
                >
                  {entry.method}
                </span>
                <code className="font-mono text-[8px] text-ink">{entry.path}</code>
                <span className="ml-auto font-mono text-[6px] uppercase tracking-[0.06em] text-muted">
                  {entry.detail}
                </span>
              </li>
            ))}
          </ul>

          <h3 className="mt-2.5 font-mono text-[8px] uppercase tracking-[0.18em] text-ink">
            Tools · implemented
          </h3>
          <div className="deck-scroll mt-1 max-h-[168px] space-y-1 overflow-y-auto">
            {TOOLS.map((tool) => (
              <div
                key={tool.name}
                className="flex items-baseline gap-1.5 rounded border border-white/[0.06] px-1.5 py-1"
              >
                <code className="font-mono text-[8px] text-ink">{tool.name}</code>
                <span className="shrink-0 rounded bg-white/[0.06] px-1 font-mono text-[6px] uppercase tracking-[0.06em] text-muted">
                  {tool.group}
                </span>
                <span className="ml-auto text-right font-mono text-[6px] uppercase tracking-[0.06em] text-muted">
                  {tool.detail}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[8px] uppercase tracking-[0.18em] text-ink">
            Execution history
          </h3>
          {events.length === 0 ? (
            <p className="mt-1.5 font-mono text-[7px] uppercase leading-relaxed tracking-[0.08em] text-muted">
              No tool calls recorded this session.
            </p>
          ) : (
            <ul className="deck-scroll mt-1.5 max-h-[190px] space-y-1 overflow-y-auto">
              {[...events].reverse().map((event) => (
                <li
                  key={event.id}
                  className="flex items-baseline gap-1.5 rounded border border-white/[0.06] px-1.5 py-1"
                >
                  <span
                    className="h-1 w-1 shrink-0 rounded-full"
                    style={{
                      background:
                        event.status === 'completed'
                          ? 'var(--color-ok)'
                          : event.status === 'blocked'
                            ? 'var(--color-warn)'
                            : 'rgba(255,255,255,0.3)',
                    }}
                  />
                  <code className="shrink-0 font-mono text-[7px] text-ink">{event.label}</code>
                  <span className="truncate font-mono text-[6px] uppercase tracking-[0.06em] text-muted">
                    {event.message}
                  </span>
                  <span className="ml-auto shrink-0 font-mono text-[6px] tabular-nums text-muted">
                    {new Date(event.at).toLocaleTimeString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[8px] uppercase tracking-[0.18em] text-ink">
            Permission scopes
          </h3>
          <p className="mt-0.5 font-mono text-[6px] uppercase leading-relaxed tracking-[0.08em] text-muted">
            The browser refuses locked writes before they reach the engine, and logs the refusal.
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-1">
            {(['drums', 'bass808', 'hook', 'pad'] as TrackId[]).map((trackId) => (
              <button
                key={trackId}
                type="button"
                onClick={() => onToggleTrackLock(trackId)}
                aria-pressed={locks.tracks[trackId]}
                className="flex items-center justify-between rounded border px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.08em]"
                style={{
                  borderColor: locks.tracks[trackId]
                    ? 'rgba(216,163,74,0.4)'
                    : 'rgba(255,255,255,0.08)',
                  color: locks.tracks[trackId] ? 'var(--color-warn)' : 'var(--color-muted)',
                }}
              >
                {trackId === 'bass808' ? '808' : trackId}
                {locks.tracks[trackId] ? ' locked' : ' open'}
              </button>
            ))}
            <button
              type="button"
              onClick={onToggleArrangementLock}
              aria-pressed={locks.arrangement}
              className="col-span-2 flex items-center justify-between rounded border px-1.5 py-1 font-mono text-[7px] uppercase tracking-[0.08em]"
              style={{
                borderColor: locks.arrangement
                  ? 'rgba(216,163,74,0.4)'
                  : 'rgba(255,255,255,0.08)',
                color: locks.arrangement ? 'var(--color-warn)' : 'var(--color-muted)',
              }}
            >
              arrangement
              {locks.arrangement ? ' locked' : ' open'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-white/[0.06] bg-white/[0.015] px-1.5 py-1">
      <dt className="font-mono text-[6px] uppercase tracking-[0.1em] text-muted">{label}</dt>
      <dd className="truncate font-mono text-[8px] uppercase tracking-[0.06em] text-ink">{value}</dd>
    </div>
  );
}
