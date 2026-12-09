import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Network, Plug, RefreshCw, Save, ShieldCheck, Terminal } from 'lucide-react';
import type { AgentEvent } from '../components/GhostProducerPanel';
import type { SavedProject } from '../state/projectLibrary';
import type { StudioLocks, TrackId, WorkspaceId } from '../types/studio';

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
  /** v3.5 — the locks also live in the mixer, so a user can go straight there. */
  onOpenWorkspace?: (workspace: WorkspaceId) => void;
  /** v3.6 — snapshots taken before an agent session, from the project library. */
  restorePoints: SavedProject[];
  onSaveRestorePoint: () => void;
  onOpenRestorePoint: (id: string) => void;
}

/** Facts `/api/security` and `/agent/security` both return (v3.4). */
interface SecurityFacts {
  mode: 'vite' | 'standalone';
  tokenRequired: boolean;
  host: string;
  port: number;
  loopbackOnly: boolean;
  lanReachable: boolean;
  authHeader: string;
  lanCommand: string;
  reverseProxy: { header: string; example: string; note: string };
  songScope: { root: string; enforced: boolean; note: string };
  library: { dir: string; routes: string[] };
  cors: string;
  notes: string[];
  authDiagnostics?: {
    tokenRequired: boolean;
    requestAuthorized: boolean;
    refusedWithoutToken: boolean;
  };
}

interface HandbookSummary {
  version?: string;
  status?: string;
  actions?: unknown;
  studio?: string | { bpm?: number; title?: string; scale?: string };
  now?: { bpm?: number; title?: string; scale?: string };
  /** How many SSE listeners the server holds right now. */
  listeners?: number;
  locks?: { tracks?: Record<string, boolean>; arrangement?: boolean } | null;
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
  onOpenWorkspace,
  restorePoints,
  onSaveRestorePoint,
  onOpenRestorePoint,
}: BridgeWorkspaceProps) {
  const [handbook, setHandbook] = useState<HandbookSummary | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [security, setSecurity] = useState<SecurityFacts | null>(null);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [probeStatus, setProbeStatus] = useState<number | null>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  /** Bumped by "Re-check", so the panel can read the server again on demand. */
  const [reloadKey, setReloadKey] = useState(0);
  const [checking, setChecking] = useState(false);
  /** v3.6 — check the token the user pasted, without storing it or sending it anywhere else. */
  const [tokenTest, setTokenTest] = useState('');
  const [tokenStatus, setTokenStatus] = useState<number | null>(null);
  const [testingToken, setTestingToken] = useState(false);

  const testToken = async () => {
    if (!security) return;
    setTestingToken(true);
    setTokenStatus(null);
    const headers: Record<string, string> = {};
    const clean = tokenTest.trim();
    if (clean) headers[security.authHeader] = clean;
    const status = await fetch('/api/songs', { cache: 'no-store', headers })
      .then((response) => response.status)
      .catch(() => null);
    setTokenStatus(status);
    setTestingToken(false);
  };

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
  }, [bridgeStatus, reloadKey]);

  // v3.4 — the real deployment facts, from the server, never guessed here.
  useEffect(() => {
    if (bridgeStatus !== 'online') {
      setSecurity(null);
      setChecking(false);
      return;
    }
    let cancelled = false;
    setChecking(true);
    setProbeStatus(null);
    const read = async (path: string) => {
      const response = await fetch(path, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as SecurityFacts & { ok?: boolean };
    };
    void read('/api/security')
      .catch(() => read('/agent/security'))
      .then((payload) => {
        if (cancelled) return;
        setSecurity(payload);
        setSecurityError(null);
        setChecking(false);
      })
      .catch(() => {
        if (cancelled) return;
        setSecurityError('The bridge did not report its security settings.');
        setChecking(false);
      });

    // A live probe: the guarded route must refuse when a token is set.
    void fetch('/api/songs', { cache: 'no-store' })
      .then((response) => {
        if (!cancelled) setProbeStatus(response.status);
      })
      .catch(() => {
        if (!cancelled) setProbeStatus(null);
      });

    return () => {
      cancelled = true;
    };
  }, [bridgeStatus, reloadKey]);

  const copyLanCommand = async () => {
    if (!security) return;
    try {
      await navigator.clipboard.writeText(security.lanCommand);
      setCopiedCommand(true);
      window.setTimeout(() => setCopiedCommand(false), 1600);
    } catch {
      setCopiedCommand(false);
    }
  };

  const origin = endpoint.replace(/\/agent$/, '');
  const tokenLine = security?.tokenRequired
    ? `\\\n  -H '${security.authHeader}: <token>'`
    : '';
  const curlHandbook = `curl -s ${origin}/agent${tokenLine}`;
  const curlAction = `curl -s -X POST ${origin}/agent/action \\\n  -H 'content-type: application/json'${tokenLine} \\\n  -d '{"actions":[{"type":"set_stage","bpm":142}]}'`;

  const copyCurl = async () => {
    try {
      await navigator.clipboard.writeText(`${curlHandbook}\n\n${curlAction}`);
      setCopiedCurl(true);
      window.setTimeout(() => setCopiedCurl(false), 1600);
    } catch {
      setCopiedCurl(false);
    }
  };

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
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Plug size={14} style={{ color: online ? 'var(--color-ok)' : 'var(--color-muted)' }} />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.24em] text-ink">Agent bridge</h2>
          <span
            className="ml-auto flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em]"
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
          <Terminal size={12} className="text-muted" />
          <code className="min-w-0 flex-1 break-all font-mono text-[10px] leading-relaxed text-ink">{endpoint}</code>
          <button
            type="button"
            onClick={() => void copy()}
            className="flex shrink-0 items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
          >
            {copied ? <Check size={10} /> : <Copy size={10} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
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

        <p className="mt-2 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-muted">
          {online
            ? `Live studio state: ${
                handbook?.now?.title ?? (typeof handbook?.studio === 'object' ? handbook.studio?.title : undefined) ?? 'loading'
              } · ${
                handbook?.now?.bpm ?? (typeof handbook?.studio === 'object' ? handbook.studio?.bpm : undefined) ?? '—'
              } bpm. This page and the agent share one server.`
            : bridgeStatus === 'hosted'
              ? 'This is a static build: there is no server part, so no bridge. Run npm run dev for the local endpoint — the demo producer still works here.'
              : 'Start the dev server (npm run dev) to mount the bridge, then point any agent at the endpoint above.'}
        </p>
      </section>

      <section
        aria-label="Bridge security"
        className="deck-skin rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <ShieldCheck
            size={14}
            style={{ color: security?.tokenRequired ? 'var(--color-ok)' : 'var(--color-muted)' }}
          />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.24em] text-ink">
            Security &amp; LAN
          </h2>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={!online || checking}
            className="flex items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink disabled:opacity-40"
          >
            <RefreshCw size={10} className={checking ? 'animate-spin' : undefined} />
            {checking ? 'Checking' : 'Re-check'}
          </button>
          <span
            className="ml-auto rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em]"
            style={{
              borderColor: security?.tokenRequired
                ? 'rgba(101,201,139,0.4)'
                : security && !security.loopbackOnly
                  ? 'rgba(216,163,74,0.4)'
                  : 'rgba(255,255,255,0.12)',
              color: security?.tokenRequired
                ? 'var(--color-ok)'
                : security && !security.loopbackOnly
                  ? 'var(--color-warn)'
                  : 'var(--color-muted)',
            }}
          >
            {security
              ? security.tokenRequired
                ? 'token required'
                : security.loopbackOnly
                  ? 'no token · local only'
                  : 'no token · LAN open'
              : 'reading'}
          </span>
        </div>

        {securityError ? (
          <p className="mt-2 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-[color:var(--color-warn)]">
            {securityError} Start `npm run serve` to see the real token, bind and path-scope facts.
          </p>
        ) : !security ? (
          <p className="mt-2 font-mono text-[10px] tracking-[0.03em] text-muted">
            Reading the bridge settings…
          </p>
        ) : (
          <>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
              <Stat label="Server" value={security.mode} />
              <Stat label="Token" value={security.tokenRequired ? 'required' : 'not set'} />
              <Stat label="Bind address" value={`${security.host}:${security.port}`} />
              <Stat label="LAN" value={security.lanReachable ? 'reachable' : 'this machine only'} />
              <Stat label="Auth check" value={probeLabel(probeStatus, security.tokenRequired)} />
              <Stat label="Header name" value={security.authHeader} />
            </dl>

            {security.tokenRequired ? (
              <div className="mt-2 rounded-lg border border-white/[0.07] bg-deck-950/70 p-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <KeyRound size={12} className="text-muted" />
                  <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink">
                    Test a token
                  </span>
                  <span className="font-mono text-[9px] tracking-[0.02em] text-muted">
                    {tokenStatus === null
                      ? 'A guarded read does not use the Projects token, so check yours here.'
                      : probeLabel(tokenStatus, true)}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <input
                    type="password"
                    value={tokenTest}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Bridge token to test"
                    placeholder="paste the bridge token"
                    onChange={(event) => {
                      setTokenTest(event.target.value);
                      setTokenStatus(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void testToken();
                    }}
                    className="min-w-0 flex-1 rounded border border-white/10 bg-deck-900 px-2 py-1.5 font-mono text-[10px] tracking-[0.04em] text-ink outline-none focus:border-white/25"
                  />
                  <button
                    type="button"
                    onClick={() => void testToken()}
                    disabled={testingToken}
                    className="rounded border border-white/10 px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink disabled:opacity-40"
                  >
                    {testingToken ? 'Checking' : 'Check token'}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-2 flex items-start gap-2 rounded-lg border border-white/[0.07] bg-deck-950/70 px-2.5 py-2">
              <Network size={12} className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                  /api/song path scope
                </p>
                <p className="mt-0.5 font-mono text-[10px] tracking-[0.02em] text-ink">
                  {security.songScope.enforced ? 'enforced' : 'not enforced'} ·{' '}
                  <span className="text-muted">{security.songScope.root}</span>
                </p>
                <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
                  {security.songScope.note}
                </p>
              </div>
            </div>

            <div className="mt-2 rounded-lg border border-white/[0.07] bg-deck-950/70 p-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <KeyRound size={12} className="text-muted" />
                <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink">
                  LAN / reverse proxy
                </span>
                <span className="font-mono text-[9px] tracking-[0.02em] text-muted">
                  One secret. It stays on the server, never in this page.
                </span>
                <button
                  type="button"
                  onClick={() => void copyLanCommand()}
                  aria-label="Copy the LAN start command"
                  className="ml-auto flex items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
                >
                  {copiedCommand ? <Check size={10} /> : <Copy size={10} />}
                  {copiedCommand ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                Run this in a terminal on the host machine
              </p>
              <code className="mt-1 block select-all break-words rounded bg-black/30 px-2 py-1.5 font-mono text-[10px] leading-relaxed text-ink">
                {security.lanCommand}
              </code>
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                Reverse proxy header
              </p>
              <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
                {security.reverseProxy.note} Send the header {security.reverseProxy.header}.
              </p>
              <code className="mt-1 block select-all break-words rounded bg-black/30 px-2 py-1.5 font-mono text-[9px] leading-relaxed text-muted">
                {security.reverseProxy.example}
              </code>
            </div>

            <ul className="mt-2 space-y-1">
              {security.notes.map((note) => (
                <li
                  key={note}
                  className="font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted"
                >
                  · {note}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section
        aria-label="Restore points"
        className="deck-skin min-w-0 rounded-xl border border-white/[0.07] bg-deck-900/70 p-3"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Save size={14} className="text-muted" />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.24em] text-ink">
            Restore points
          </h2>
          <button
            type="button"
            onClick={onSaveRestorePoint}
            className="ml-auto rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
          >
            Save one now
          </button>
        </div>
        <p className="mt-1 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
          Snapshot the deck before an agent session. A restore point is a normal saved project,
          so opening it writes it back to the library and, if it has one, to its song file.
        </p>
        {restorePoints.length === 0 ? (
          <p className="mt-1.5 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-muted">
            No restore points yet.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {restorePoints.map((point) => (
              <li
                key={point.id}
                className="flex items-center gap-2 rounded border border-white/[0.06] px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-ink">
                  {point.name}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenRestorePoint(point.id)}
                  aria-label={`Open restore point ${point.name}`}
                  className="shrink-0 rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <section className="deck-skin min-w-0 rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink">
            Connected clients
          </h3>
          <p className="mt-1 font-mono text-[9px] tracking-[0.02em] text-muted">
            The server reports {handbook?.listeners ?? 0} listener(s) on the action stream.
          </p>
          <ul className="mt-1.5 space-y-1.5">
            <li
              className="flex items-center gap-2 rounded border px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em]"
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

          <h3 className="mt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-ink">
            Supported clients
          </h3>
          <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
            Supported is not the same as connected. Only the rows above are live.
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {CLIENTS.map((client) => (
              <li key={client.name} className="rounded border border-white/[0.06] px-2 py-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink">
                    {client.name}
                  </span>
                  <span className="shrink-0 font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                    not connected
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
                  {client.detail}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section className="deck-skin min-w-0 rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink">Endpoints</h3>
          <ul className="mt-1.5 space-y-1">
            {ENDPOINTS.map((entry) => (
              <li
                key={entry.path}
                className="rounded border border-white/[0.06] px-2 py-1.5"
              >
                <div className="flex items-baseline gap-2">
                  <span
                    className="shrink-0 font-mono text-[8px] uppercase tracking-[0.08em]"
                    style={{ color: entry.method === 'GET' ? '#65c98b' : '#d8a34a' }}
                  >
                    {entry.method}
                  </span>
                  <code className="font-mono text-[10px] text-ink">{entry.path}</code>
                  <span className="ml-auto text-right font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
                    {entry.detail}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-2 rounded border border-white/[0.06] px-2 py-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink">
                Test it in a terminal
              </span>
              <button
                type="button"
                onClick={() => void copyCurl()}
                aria-label="Copy curl commands for this bridge"
                className="ml-auto flex items-center gap-1 rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
              >
                {copiedCurl ? <Check size={10} /> : <Copy size={10} />}
                {copiedCurl ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
              The first call reads the handbook. The second sets the tempo to 142 bpm. Run them in
              the same folder as the server.
            </p>
            <div className="deck-scroll mt-1 min-w-0 max-w-full select-all overflow-x-auto rounded bg-black/30 px-2 py-1.5">
              <pre className="font-mono text-[9px] leading-relaxed text-ink">
                {curlHandbook}
                {'\n\n'}
                {curlAction}
              </pre>
            </div>
          </div>

          <h3 className="mt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-ink">
            Tools · implemented
          </h3>
          <div className="deck-scroll mt-1.5 max-h-[190px] space-y-1 overflow-y-auto">
            {TOOLS.map((tool) => (
              <div key={tool.name} className="rounded border border-white/[0.06] px-2 py-1.5">
                <div className="flex items-baseline gap-2">
                  <code className="font-mono text-[10px] text-ink">{tool.name}</code>
                  <span className="shrink-0 rounded bg-white/[0.06] px-1 font-mono text-[8px] uppercase tracking-[0.06em] text-muted">
                    {tool.group}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
                  {tool.detail}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <section className="deck-skin min-w-0 rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink">
            Execution history
          </h3>
          {events.length === 0 ? (
            <p className="mt-1.5 font-mono text-[10px] leading-relaxed tracking-[0.03em] text-muted">
              No tool calls recorded this session.
            </p>
          ) : (
            <ul className="deck-scroll mt-1.5 max-h-[190px] space-y-1 overflow-y-auto">
              {[...events].reverse().map((event) => (
                <li
                  key={event.id}
                  className="flex items-baseline gap-1.5 rounded border border-white/[0.06] px-2 py-1"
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
                  <code className="shrink-0 font-mono text-[9px] text-ink">{event.label}</code>
                  <span className="truncate font-mono text-[9px] tracking-[0.02em] text-muted">
                    {event.message}
                  </span>
                  <span className="ml-auto shrink-0 font-mono text-[9px] tabular-nums text-muted">
                    {new Date(event.at).toLocaleTimeString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="deck-skin min-w-0 rounded-xl border border-white/[0.07] bg-deck-900/70 p-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink">
              Permission scopes
            </h3>
            {onOpenWorkspace ? (
              <button
                type="button"
                onClick={() => onOpenWorkspace('mixer')}
                className="ml-auto rounded border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:text-ink"
              >
                Open mixer
              </button>
            ) : null}
          </div>
          <p className="mt-0.5 font-mono text-[9px] leading-relaxed tracking-[0.02em] text-muted">
            The browser refuses locked writes before they reach the engine, and logs the refusal.
            The same locks show beside each track in the mixer. They are also posted to the
            bridge, so an agent that reads GET /agent sees them before it writes.
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {(['drums', 'bass808', 'hook', 'pad'] as TrackId[]).map((trackId) => (
              <button
                key={trackId}
                type="button"
                onClick={() => onToggleTrackLock(trackId)}
                aria-pressed={locks.tracks[trackId]}
                className="flex items-center justify-between rounded border px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.06em]"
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
              className="col-span-2 flex items-center justify-between rounded border px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.06em]"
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

/** What the live probe got back, in words a user can act on. */
function probeLabel(status: number | null, tokenRequired: boolean): string {
  if (status === null) return 'check failed';
  if (status === 401) return 'refused (401)';
  if (status === 404) return 'not on this server';
  if (status === 200) return tokenRequired ? 'allowed · token ignored' : 'allowed · no token';
  return `status ${status}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-white/[0.06] bg-white/[0.015] px-2 py-1.5">
      <dt className="font-mono text-[8px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="truncate font-mono text-[10px] tracking-[0.04em] text-ink">{value}</dd>
    </div>
  );
}
