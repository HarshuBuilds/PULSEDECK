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
        if (!cancelled) {
          setSecurityError('The bridge did not report its security settings.');
          setChecking(false);
        }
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
    <div className="min-w-0 space-y-4">
      <section
        aria-label="Agent bridge"
        className="deck-skin deck-panel min-w-0 rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <Plug size={15} style={{ color: online ? 'var(--color-ok)' : 'var(--color-muted)' }} />
          <h2 className="text-[14px] font-semibold tracking-tight text-ink">Agent bridge</h2>
          <span
            className="ml-auto flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em]"
            style={{
              borderColor: online ? 'rgba(92,214,141,0.45)' : 'rgba(255,255,255,0.14)',
              backgroundColor: online ? 'rgba(92,214,141,0.1)' : 'transparent',
              color: online ? 'var(--color-ok)' : 'var(--color-muted)',
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: online ? 'var(--color-ok)' : 'rgba(255,255,255,0.28)',
              }}
            />
            {online ? 'connected' : bridgeStatus}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.08] bg-deck-950/80 px-3 py-2">
          <Terminal size={14} className="shrink-0 text-muted" />
          <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-ink">
            {endpoint}
          </code>
          <button
            type="button"
            onClick={() => void copy()}
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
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

        <p className="mt-3 text-[12px] leading-relaxed text-muted">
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
        className="deck-skin deck-panel min-w-0 overflow-hidden rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <ShieldCheck
            size={15}
            style={{ color: security?.tokenRequired ? 'var(--color-ok)' : 'var(--color-muted)' }}
          />
          <h2 className="text-[14px] font-semibold tracking-tight text-ink">
            Security &amp; LAN
          </h2>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={!online || checking}
            className="flex h-7 items-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-muted transition-colors hover:border-white/25 hover:text-ink disabled:opacity-40"
          >
            <RefreshCw size={11} className={checking ? 'animate-spin' : undefined} />
            {checking ? 'Checking' : 'Re-check'}
          </button>
          <span
            className="ml-auto rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em]"
            style={{
              borderColor: security?.tokenRequired
                ? 'rgba(92,214,141,0.45)'
                : security && !security.loopbackOnly
                  ? 'rgba(229,176,79,0.45)'
                  : 'rgba(255,255,255,0.14)',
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
          <p className="mt-3 text-[12px] leading-relaxed text-[color:var(--color-warn)]">
            {securityError} Start `npm run serve` to see the real token, bind and path-scope facts.
          </p>
        ) : !security ? (
          <p className="mt-3 text-[12px] text-muted">Reading the bridge settings…</p>
        ) : (
          <>
            <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <Stat label="Server" value={security.mode} />
              <Stat label="Token" value={security.tokenRequired ? 'required' : 'not set'} />
              <Stat label="Bind address" value={`${security.host}:${security.port}`} />
              <Stat label="LAN" value={security.lanReachable ? 'reachable' : 'this machine only'} />
              <Stat label="Auth check" value={probeLabel(probeStatus, security.tokenRequired)} />
              <Stat label="Header name" value={security.authHeader} />
            </dl>

            {security.tokenRequired ? (
              <div className="mt-3 min-w-0 rounded-lg border border-white/[0.08] bg-deck-950/75 p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <KeyRound size={13} className="text-muted" />
                  <span className="text-[12px] font-semibold text-ink">Test a token</span>
                  <span className="text-[11px] text-muted">
                    {tokenStatus === null
                      ? 'A guarded read does not use the Projects token, so check yours here.'
                      : probeLabel(tokenStatus, true)}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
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
                    className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-deck-900 px-3 font-mono text-[12px] text-ink outline-none focus:border-white/30"
                  />
                  <button
                    type="button"
                    onClick={() => void testToken()}
                    disabled={testingToken}
                    className="h-9 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 disabled:opacity-40"
                  >
                    {testingToken ? 'Checking' : 'Check token'}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-3 flex min-w-0 items-start gap-2.5 rounded-lg border border-white/[0.08] bg-deck-950/75 px-3 py-2.5">
              <Network size={14} className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                  /api/song path scope
                </p>
                <p className="mt-0.5 break-all font-mono text-[12px] text-ink">
                  {security.songScope.enforced ? 'enforced' : 'not enforced'} ·{' '}
                  <span className="text-muted">{security.songScope.root}</span>
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {security.songScope.note}
                </p>
              </div>
            </div>

            <div className="mt-3 min-w-0 rounded-lg border border-white/[0.08] bg-deck-950/75 p-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <KeyRound size={14} className="text-muted" />
                <span className="text-[12px] font-semibold text-ink">
                  LAN / reverse proxy
                </span>
                <span className="text-[11px] text-muted">
                  One secret. It stays on the server, never in this page.
                </span>
                <button
                  type="button"
                  onClick={() => void copyLanCommand()}
                  aria-label="Copy the LAN start command"
                  className="ml-auto flex h-7 items-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25"
                >
                  {copiedCommand ? <Check size={11} /> : <Copy size={11} />}
                  {copiedCommand ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                Run this in a terminal on the host machine
              </p>
              <code className="mt-1 block max-w-full select-all break-all rounded-md bg-black/35 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-ink">
                {security.lanCommand}
              </code>
              <p className="mt-2.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                Reverse proxy header
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                {security.reverseProxy.note} Send the header {security.reverseProxy.header}.
              </p>
              <code className="mt-1 block max-w-full select-all break-all rounded-md bg-black/35 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-muted">
                {security.reverseProxy.example}
              </code>
            </div>

            <ul className="mt-3 space-y-1">
              {security.notes.map((note) => (
                <li
                  key={note}
                  className="break-words text-[11px] leading-relaxed text-muted"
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
        className="deck-skin deck-panel min-w-0 rounded-xl border border-white/[0.08] bg-deck-900/80 p-4"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <Save size={15} className="text-muted" />
          <h2 className="text-[14px] font-semibold tracking-tight text-ink">Restore points</h2>
          <button
            type="button"
            onClick={onSaveRestorePoint}
            className="ml-auto h-8 rounded-lg border border-white/[0.14] bg-white/[0.03] px-3 text-[12px] font-medium text-ink transition-colors hover:border-white/25 hover:bg-white/[0.07]"
          >
            Save one now
          </button>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          Snapshot the deck before an agent session. A restore point is a normal saved project,
          so opening it writes it back to the library and, if it has one, to its song file.
        </p>
        {restorePoints.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted">No restore points yet.</p>
        ) : (
          <ul className="mt-2.5 space-y-1.5">
            {restorePoints.map((point) => (
              <li
                key={point.id}
                className="flex items-center gap-2.5 rounded-lg border border-white/[0.08] bg-deck-950/60 px-3 py-2"
              >
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                  {point.name}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenRestorePoint(point.id)}
                  aria-label={`Open restore point ${point.name}`}
                  className="h-7 shrink-0 rounded-md border border-white/[0.12] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25"
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <section className="deck-skin deck-panel min-w-0 rounded-xl border border-white/[0.08] bg-deck-900/80 p-4">
          <h3 className="text-[13px] font-semibold tracking-tight text-ink">
            Connected clients
          </h3>
          <p className="mt-1 text-[11px] text-muted">
            The server reports {handbook?.listeners ?? 0} listener(s) on the action stream.
          </p>
          <ul className="mt-2.5 space-y-2">
            <li
              className="flex items-center gap-2 rounded-lg border px-3 py-2 font-mono text-[11px]"
              style={{
                borderColor: online ? 'rgba(92,214,141,0.38)' : 'rgba(255,255,255,0.08)',
                backgroundColor: online ? 'rgba(92,214,141,0.08)' : 'transparent',
                color: online ? 'var(--color-ok)' : 'var(--color-muted)',
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  background: online ? 'var(--color-ok)' : 'rgba(255,255,255,0.22)',
                }}
              />
              This browser · SSE
              <span className="ml-auto text-muted">{online ? 'streaming' : 'closed'}</span>
            </li>
          </ul>

          <h3 className="mt-4 text-[13px] font-semibold tracking-tight text-ink">
            Supported clients
          </h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
            Supported is not the same as connected. Only the rows above are live.
          </p>
          <ul className="mt-2.5 space-y-2">
            {CLIENTS.map((client) => (
              <li
                key={client.name}
                className="rounded-lg border border-white/[0.07] bg-deck-950/60 px-3 py-2"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-semibold text-ink">{client.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted">
                    not connected
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {client.detail}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section className="deck-skin deck-panel min-w-0 rounded-xl border border-white/[0.08] bg-deck-900/80 p-4">
          <h3 className="text-[13px] font-semibold tracking-tight text-ink">Endpoints</h3>
          <ul className="mt-2.5 space-y-1.5">
            {ENDPOINTS.map((entry) => (
              <li
                key={entry.path}
                className="rounded-lg border border-white/[0.07] bg-deck-950/60 px-3 py-2"
              >
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className="shrink-0 font-mono text-[10px] font-semibold uppercase"
                    style={{ color: entry.method === 'GET' ? '#5cd68d' : '#e5b04f' }}
                  >
                    {entry.method}
                  </span>
                  <code className="font-mono text-[12px] text-ink">{entry.path}</code>
                  <span className="ml-auto text-right text-[11px] text-muted">
                    {entry.detail}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-3 rounded-lg border border-white/[0.07] bg-deck-950/60 p-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="text-[12px] font-semibold text-ink">Test it in a terminal</span>
              <button
                type="button"
                onClick={() => void copyCurl()}
                aria-label="Copy curl commands for this bridge"
                className="ml-auto flex h-7 items-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25"
              >
                {copiedCurl ? <Check size={11} /> : <Copy size={11} />}
                {copiedCurl ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              The first call reads the handbook. The second sets the tempo to 142 bpm. Run them in
              the same folder as the server.
            </p>
            <div className="deck-scroll mt-2 min-w-0 max-w-full select-all overflow-x-auto rounded-md bg-black/35 px-2.5 py-2">
              <pre className="font-mono text-[11px] leading-relaxed text-ink">
                {curlHandbook}
                {'\n\n'}
                {curlAction}
              </pre>
            </div>
          </div>

          <h3 className="mt-4 text-[13px] font-semibold tracking-tight text-ink">
            Tools · implemented
          </h3>
          <div className="deck-scroll mt-2 max-h-[210px] space-y-1.5 overflow-y-auto pr-1">
            {TOOLS.map((tool) => (
              <div
                key={tool.name}
                className="rounded-lg border border-white/[0.07] bg-deck-950/60 px-3 py-2"
              >
                <div className="flex items-baseline gap-2">
                  <code className="font-mono text-[12px] font-medium text-ink">{tool.name}</code>
                  <span className="shrink-0 rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    {tool.group}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-muted">{tool.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <section className="deck-skin deck-panel min-w-0 rounded-xl border border-white/[0.08] bg-deck-900/80 p-4">
          <h3 className="text-[13px] font-semibold tracking-tight text-ink">
            Execution history
          </h3>
          {events.length === 0 ? (
            <p className="mt-2 text-[12px] text-muted">
              No tool calls recorded this session.
            </p>
          ) : (
            <ul className="deck-scroll mt-2.5 max-h-[210px] space-y-1.5 overflow-y-auto pr-1">
              {[...events].reverse().map((event) => (
                <li
                  key={event.id}
                  className="flex items-baseline gap-2 rounded-lg border border-white/[0.07] bg-deck-950/60 px-2.5 py-1.5"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      background:
                        event.status === 'completed'
                          ? 'var(--color-ok)'
                          : event.status === 'blocked'
                            ? 'var(--color-warn)'
                            : 'rgba(255,255,255,0.3)',
                    }}
                  />
                  <code className="shrink-0 font-mono text-[11px] text-ink">{event.label}</code>
                  <span className="truncate text-[11px] text-muted">{event.message}</span>
                  <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted">
                    {new Date(event.at).toLocaleTimeString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="deck-skin deck-panel min-w-0 rounded-xl border border-white/[0.08] bg-deck-900/80 p-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h3 className="text-[13px] font-semibold tracking-tight text-ink">
              Permission scopes
            </h3>
            {onOpenWorkspace ? (
              <button
                type="button"
                onClick={() => onOpenWorkspace('mixer')}
                className="ml-auto h-7 rounded-md border border-white/[0.12] bg-white/[0.03] px-2.5 text-[11px] font-medium text-ink transition-colors hover:border-white/25"
              >
                Open mixer
              </button>
            ) : null}
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
            The browser refuses locked writes before they reach the engine, and logs the refusal.
            The same locks show beside each track in the mixer and are posted to the bridge.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(['drums', 'bass808', 'hook', 'pad'] as TrackId[]).map((trackId) => (
              <button
                key={trackId}
                type="button"
                onClick={() => onToggleTrackLock(trackId)}
                aria-pressed={locks.tracks[trackId]}
                className="flex h-8 items-center justify-between rounded-lg border px-3 font-mono text-[11px] uppercase transition-colors"
                style={{
                  borderColor: locks.tracks[trackId]
                    ? 'rgba(229,176,79,0.5)'
                    : 'rgba(255,255,255,0.1)',
                  backgroundColor: locks.tracks[trackId]
                    ? 'rgba(229,176,79,0.08)'
                    : 'rgba(255,255,255,0.02)',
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
              className="col-span-2 flex h-8 items-center justify-between rounded-lg border px-3 font-mono text-[11px] uppercase transition-colors"
              style={{
                borderColor: locks.arrangement
                  ? 'rgba(229,176,79,0.5)'
                  : 'rgba(255,255,255,0.1)',
                backgroundColor: locks.arrangement
                  ? 'rgba(229,176,79,0.08)'
                  : 'rgba(255,255,255,0.02)',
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
    <div className="min-w-0 rounded-lg border border-white/[0.07] bg-deck-950/60 px-3 py-2">
      <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="mt-0.5 truncate font-mono text-[12px] font-medium text-ink">{value}</dd>
    </div>
  );
}
