import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Copy, RefreshCw, Save } from 'lucide-react';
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

const LOCK_ROWS: { track: TrackId; label: string }[] = [
  { track: 'drums', label: 'Kick & percussion' },
  { track: 'bass808', label: 'Titan 808' },
  { track: 'hook', label: 'Lead hook' },
  { track: 'pad', label: 'Atmos pad' },
];

/** Never print an absolute host path: the folder name carries the meaning. */
function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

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
  const [readAt, setReadAt] = useState<number | null>(null);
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
        setReadAt(Date.now());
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
  const rootName = security ? basename(security.songScope.root) : null;

  /** Keep any echoed server sentence free of the absolute host path. */
  const scrub = (text: string) =>
    security && rootName ? text.split(security.songScope.root).join(rootName) : text;

  const liveTitle =
    handbook?.now?.title ??
    (typeof handbook?.studio === 'object' ? handbook.studio?.title : undefined);
  const liveBpm =
    handbook?.now?.bpm ?? (typeof handbook?.studio === 'object' ? handbook.studio?.bpm : undefined);

  const statusWord = online
    ? reachable === false
      ? 'Connected, not answering'
      : 'Connected'
    : bridgeStatus === 'hosted'
      ? 'Static build — no server'
      : bridgeStatus === 'connecting'
        ? 'Connecting'
        : 'Offline';
  const statusLamp = online ? (reachable === false ? 'pd-lamp-warn' : 'pd-lamp-live') : '';

  const engineWord =
    engineState === 'uninitialized'
      ? 'not started'
      : engineState === 'running'
        ? 'running'
        : engineState;

  const connectSentence = online
    ? `This is the door a local agent knocks on: it reads this studio and posts changes to it — tempo, patterns, sections — over plain HTTP on this machine.${
        liveTitle ? ` Right now it sees ${liveTitle} at ${liveBpm ?? '—'} bpm.` : ''
      }${lastSync ? ` Last state sync ${new Date(lastSync).toLocaleTimeString()}.` : ''}`
    : bridgeStatus === 'hosted'
      ? 'This build is static, so there is no server for an agent to reach. Run npm run dev to get the local endpoint; the demo producer still works here.'
      : 'No server is answering yet. Run npm run dev, then point any agent at the endpoint above and press Re-check below.';

  const probeSentence = (status: number | null, tokenRequired: boolean) => {
    if (status === null) return 'could not be checked — the route did not answer.';
    if (status === 401) return 'was refused (401), so the guard is enforced.';
    if (status === 404) return 'returned 404 — the guarded route is not mounted on this server.';
    if (status === 200)
      return tokenRequired
        ? 'was allowed without a token, so the guard is not enforced.'
        : 'was allowed, as expected with no token set.';
    return `returned status ${status}.`;
  };

  const readStatus = checking
    ? 'Reading the bridge settings…'
    : securityError
      ? online
        ? `${securityError} Press Re-check to try again.`
        : `${securityError} Start the dev server, then press Re-check.`
      : readAt
        ? `Settings read at ${new Date(readAt).toLocaleTimeString()}.`
        : 'Not read yet.';

  return (
    <div className="min-w-0 space-y-xl">
      <section aria-label="Agent bridge" className="deck-skin pd-panel min-w-0 p-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <p className="pd-label">Connect</p>
          <span className="ml-auto flex items-center gap-1.5">
            <span className={`pd-lamp ${statusLamp}`} aria-hidden />
            <span className="text-body font-medium text-ink-1">{statusWord}</span>
          </span>
        </div>
        <h2 className="pd-title mt-1">Agent bridge</h2>

        <div className="pd-well mt-3 flex flex-wrap items-center gap-2 p-2 pl-3">
          <code className="min-w-0 flex-1 break-all text-body text-ink-1">{endpoint}</code>
          <button type="button" onClick={() => void copy()} className="pd-btn pd-btn-primary shrink-0">
            {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <p className="pd-body mt-2.5 max-w-prose text-ink-2">{connectSentence}</p>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          <Readout label="Bridge version" value={handbook?.version ?? '—'} />
          <Readout label="Audio engine" value={engineWord} mono={false} />
          <Readout label="Session started" value={new Date(sessionStartedAt).toLocaleTimeString()} />
          <Readout label="Queued actions" value={String(queue)} />
        </dl>
      </section>

      <section aria-label="Bridge security" className="deck-skin pd-panel min-w-0 overflow-hidden p-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <p className="pd-label">Bridge security</p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={!online || checking}
            className="pd-btn pd-btn-ghost ml-auto h-8 text-ink-2"
          >
            <RefreshCw size={13} className={checking ? 'animate-spin' : undefined} aria-hidden />
            {checking ? 'Checking…' : 'Re-check'}
          </button>
        </div>
        <h2 className="pd-head mt-1">Permissions</h2>
        <p role="status" aria-live="polite" className="pd-body mt-1 text-ink-2">
          {readStatus}
        </p>

        <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
          <h3 className="text-body font-semibold text-ink-1">Agent writes</h3>
          {onOpenWorkspace ? (
            <button
              type="button"
              onClick={() => onOpenWorkspace('mixer')}
              className="pd-btn pd-btn-ghost ml-auto h-8"
            >
              Open mixer
            </button>
          ) : null}
        </div>
        <p className="pd-body mt-1 text-ink-2">
          A locked lane refuses agent writes before they reach the engine, and the refusal is logged
          in the activity feed.
        </p>
        <ul className="mt-2 divide-y divide-hairline">
          {LOCK_ROWS.map((row) => (
            <li key={row.track}>
              <button
                type="button"
                onClick={() => onToggleTrackLock(row.track)}
                aria-pressed={locks.tracks[row.track]}
                className="flex h-8 w-full items-center gap-2.5 text-left"
              >
                <span
                  className={`pd-lamp ${locks.tracks[row.track] ? 'pd-lamp-warn' : ''}`}
                  aria-hidden
                />
                <span className="text-body text-ink-1">{row.label}</span>
                <span className="pd-hint ml-auto text-ink-2">
                  {locks.tracks[row.track] ? 'Locked' : 'Open'}
                </span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={onToggleArrangementLock}
              aria-pressed={locks.arrangement}
              className="flex h-8 w-full items-center gap-2.5 text-left"
            >
              <span className={`pd-lamp ${locks.arrangement ? 'pd-lamp-warn' : ''}`} aria-hidden />
              <span className="text-body text-ink-1">Timeline sections</span>
              <span className="pd-hint ml-auto text-ink-2">
                {locks.arrangement ? 'Locked' : 'Open'}
              </span>
            </button>
          </li>
        </ul>

        <h3 className="mt-4 border-t border-hairline pt-3 text-body font-semibold text-ink-1">
          What this server allows
        </h3>

        {securityError ? (
          <p className="mt-2 text-body leading-relaxed text-ink-2">
            Token, bind and path-scope facts stay hidden until the server answers.
          </p>
        ) : !security ? (
          <p className="mt-2 text-body leading-relaxed text-ink-2">Reading the bridge settings…</p>
        ) : (
          <div className="mt-2 space-y-2">
            <Fact lamp={security.tokenRequired ? 'pd-lamp-live' : security.loopbackOnly ? '' : 'pd-lamp-warn'}>
              {security.mode === 'vite' ? 'This is the Vite dev server' : 'This is the standalone server'},
              and it {security.tokenRequired ? 'requires a token on every guarded route' : 'has no token set'}.
            </Fact>
            <Fact lamp={security.loopbackOnly ? '' : security.lanReachable ? 'pd-lamp-warn' : ''}>
              Listening {security.loopbackOnly ? 'on loopback only' : 'on every interface'}
              {', '}
              <span className="font-mono text-ink-1">
                {security.host}:{security.port}
              </span>
              {security.loopbackOnly
                ? ', so nothing outside this machine can reach it.'
                : security.lanReachable
                  ? ', so the LAN can reach it — anyone holding the token can connect.'
                  : ', though the LAN cannot reach it.'}
            </Fact>
            <Fact lamp={probeStatus === 401 || probeStatus === 200 ? 'pd-lamp-live' : 'pd-lamp-warn'}>
              A guarded read without a token {probeSentence(probeStatus, security.tokenRequired)}
            </Fact>
            <Fact lamp={security.tokenRequired ? 'pd-lamp-live' : ''}>
              The secret itself is the PULSEDECK_TOKEN environment variable on this machine. It is
              read by the server, never stored in this page, and never sent anywhere but here.
            </Fact>
            <Fact lamp={security.songScope.enforced ? 'pd-lamp-live' : 'pd-lamp-warn'}>
              The api/song path scope is {security.songScope.enforced ? 'enforced' : 'not enforced'} —
              songs are only read from and written to the{' '}
              <span className="font-mono text-ink-1">{rootName}</span> folder, never anywhere else on
              this machine.
            </Fact>
            <Fact>{scrub(security.songScope.note)}</Fact>

            {security.tokenRequired ? (
              <div className="pt-1">
                <p className="pd-body text-ink-2">
                  A token can be checked here without being stored or sent anywhere else.
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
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
                    className="h-8 min-w-0 flex-1 rounded-control border border-hairline bg-surface-well px-2.5 font-mono text-sm text-ink-1 shadow-well outline-none placeholder:text-ink-3 focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void testToken()}
                    disabled={testingToken}
                    className="pd-btn pd-btn-secondary h-8"
                  >
                    {testingToken ? 'Checking…' : 'Check token'}
                  </button>
                </div>
                {tokenStatus !== null ? (
                  <p role="status" className="pd-hint mt-1.5">
                    A read with that token {probeSentence(tokenStatus, true)}
                  </p>
                ) : null}
              </div>
            ) : null}

            {security.notes.length > 0 ? (
              <details className="border-t border-hairline pt-3">
                <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-body text-ink-2 [&::-webkit-details-marker]:hidden">
                  Server notes
                  <span className="pd-num">{security.notes.length}</span>
                </summary>
                <ul className="mt-1.5 space-y-1.5">
                  {security.notes.map((note) => (
                    <li key={note} className="text-body leading-relaxed text-ink-2">
                      {scrub(note)}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </section>

      <section className="deck-skin pd-panel min-w-0 p-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h2 className="pd-head">Run it yourself</h2>
          <button
            type="button"
            onClick={() => void copyCurl()}
            aria-label="Copy curl commands for this bridge"
            className="pd-btn pd-btn-secondary ml-auto h-8"
          >
            {copiedCurl ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            {copiedCurl ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="pd-well mt-2.5 min-w-0 p-3">
          <p className="pd-body text-ink-2">
            Reads the handbook: the agent&apos;s map of this studio, plus the live tempo and section.
          </p>
          <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-sm leading-relaxed text-ink-1 select-all">
            {curlHandbook}
          </pre>
          <p className="pd-hint mt-3">
            Sets the tempo to 142 bpm with one action, through the same route an agent uses.
          </p>
          <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-sm leading-relaxed text-ink-1 select-all">
            {curlAction}
          </pre>
        </div>

        <details className="group mt-3 border-t border-hairline pt-3">
          <summary className="flex h-8 cursor-pointer list-none items-center gap-2 text-body font-medium text-ink-1 marker:content-none">
            <ChevronRight
              size={14}
              className="text-ink-3 transition-transform duration-flicker ease-standard group-open:rotate-90"
              aria-hidden
            />
            Running it over the LAN
          </summary>
          {security ? (
            <div className="mt-2 space-y-2">
              <p className="pd-hint">Start the server on every interface so another machine can reach it:</p>
              <div className="pd-well flex flex-wrap items-center gap-2 p-2 pl-3">
                <code className="min-w-0 flex-1 break-all font-mono text-sm text-ink-1">
                  {security.lanCommand}
                </code>
                <button
                  type="button"
                  onClick={() => void copyLanCommand()}
                  aria-label="Copy the LAN start command"
                  className="pd-btn pd-btn-secondary h-8 shrink-0"
                >
                  {copiedCommand ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                  {copiedCommand ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="pd-hint">
                Behind a reverse proxy, forward the token as{' '}
                <span className="font-mono text-ink-1">{security.reverseProxy.header}</span>.{' '}
                {scrub(security.reverseProxy.note)}
              </p>
              <pre className="pd-well select-all whitespace-pre-wrap break-all p-2 font-mono text-sm leading-relaxed text-ink-2">
                {security.reverseProxy.example}
              </pre>
            </div>
          ) : (
            <p className="pd-hint mt-2">
              The LAN command appears once the bridge reports its settings.{' '}
              {online ? 'Press Re-check in Permissions.' : 'Start the dev server first.'}
            </p>
          )}
        </details>
      </section>

      <section className="deck-skin pd-panel min-w-0 p-4">
        <details>
          <summary className="flex h-8 cursor-pointer list-none items-center gap-2 marker:content-none">
            <span className="pd-head">Reference</span>
            <span className="pd-hint ml-auto text-right">
              Endpoints, tools, clients and history
            </span>
          </summary>

          <div className="mt-3 space-y-4">
            <div>
              <h3 className="text-body font-semibold text-ink-1">Endpoints</h3>
              <ul className="mt-1 divide-y divide-hairline">
                {ENDPOINTS.map((entry) => (
                  <li
                    key={entry.path}
                    className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 py-1.5"
                  >
                    <span className="w-10 shrink-0 text-sm font-semibold text-ink-3">
                      {entry.method}
                    </span>
                    <code className="min-w-0 break-all font-mono text-sm text-ink-1">{entry.path}</code>
                    <span className="text-sm text-ink-2 sm:ml-auto sm:text-right">{entry.detail}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-body font-semibold text-ink-1">Tools the agent can call</h3>
              <ul className="mt-1 divide-y divide-hairline">
                {TOOLS.map((tool) => (
                  <li
                    key={tool.name}
                    className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 py-1.5"
                  >
                    <code className="font-mono text-sm text-ink-1">{tool.name}</code>
                    <span className="text-sm text-ink-3">{tool.group}</span>
                    <span className="min-w-0 text-sm text-ink-2 sm:ml-auto sm:text-right">
                      {tool.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-body font-semibold text-ink-1">Clients that speak this contract</h3>
              <ul className="mt-1 divide-y divide-hairline">
                {CLIENTS.map((client) => (
                  <li
                    key={client.name}
                    className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 py-1.5"
                  >
                    <span className="text-sm font-medium text-ink-1">{client.name}</span>
                    <span className="min-w-0 text-sm text-ink-2 sm:ml-auto sm:text-right">
                      {client.detail}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="pd-hint mt-1.5">
                Supported is not the same as connected —{' '}
                {handbook?.listeners ?? 0} listener(s) on the action stream right now.
              </p>
            </div>

            <div>
              <h3 className="text-body font-semibold text-ink-1">Execution history</h3>
              {events.length === 0 ? (
                <p className="pd-hint mt-1">
                  Nothing has run this session. Anything an agent posts to /agent/action lands here
                  as it happens, refused calls included.
                </p>
              ) : (
                <ul className="mt-1 divide-y divide-hairline">
                  {[...events].reverse().map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 py-1.5"
                    >
                      <span
                        className={`pd-lamp ${
                          event.status === 'completed'
                            ? 'pd-lamp-live'
                            : event.status === 'blocked'
                              ? 'pd-lamp-warn'
                              : event.status === 'failed'
                                ? 'pd-lamp-danger'
                                : ''
                        }`}
                        aria-hidden
                      />
                      <span className="font-mono text-sm text-ink-1">{event.label}</span>
                      <span className="min-w-0 text-sm text-ink-2">{event.message}</span>
                      <span className="pd-num shrink-0 sm:ml-auto">
                        {new Date(event.at).toLocaleTimeString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </details>
      </section>

      <section aria-label="Restore points" className="deck-skin pd-panel min-w-0 p-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <Save size={15} className="text-ink-3" aria-hidden />
          <h2 className="pd-head">Restore points</h2>
          <button type="button" onClick={onSaveRestorePoint} className="pd-btn pd-btn-secondary ml-auto">
            Save one now
          </button>
        </div>
        <p className="pd-hint mt-1.5">
          Snapshot the deck before an agent session. A restore point is a normal saved project, so
          opening it writes it back to the library and, if it has one, to its song file.
        </p>
        {restorePoints.length === 0 ? (
          <div className="pd-well mt-2.5 px-3 py-3">
            <p className="text-body text-ink-1">Nothing saved yet.</p>
            <p className="pd-hint mt-1">
              Save one now and this deck can be compared against whatever an agent does next.
            </p>
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-hairline">
            {restorePoints.map((point) => (
              <li key={point.id} className="flex items-center gap-2.5 py-1.5">
                <span className="min-w-0 flex-1 truncate text-body text-ink-1">{point.name}</span>
                <span className="pd-num shrink-0">
                  {new Date(point.savedAt).toLocaleTimeString()}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenRestorePoint(point.id)}
                  aria-label={`Open restore point ${point.name}`}
                  className="pd-btn pd-btn-ghost h-8 shrink-0"
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** One compact readout: a plain caption and the value a person is reading. */
function Readout({
  label,
  value,
  mono = true,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="pd-hint">{label}</dt>
      <dd className={`mt-0.5 truncate ${mono ? 'pd-num-lg' : 'text-body font-medium text-ink-1'}`}>
        {value}
      </dd>
    </div>
  );
}

/** One security fact as a sentence with a leading lamp. */
function Fact({ lamp = '', children }: { lamp?: string; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 text-body leading-relaxed text-ink-2">
      <span className={`pd-lamp mt-1.5 ${lamp}`} aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
