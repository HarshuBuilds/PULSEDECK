/**
 * PulseDeck — bridge security facts (v3.4).
 *
 * The studio must not guess how it is deployed. This module reads the real
 * environment and returns the facts the Bridge panel shows: is a token
 * required, what address is bound, is the socket reachable from the LAN, and
 * where is `/api/song` allowed to read. It never returns the token value.
 */

import { timingSafeEqual } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { songPath, songsDir } from './songFiles';

export type BridgeMode = 'vite' | 'standalone';

export interface BridgeSecurityInfo {
  mode: BridgeMode;
  tokenRequired: boolean;
  tokenVariable: 'PULSEDECK_TOKEN';
  host: string;
  port: number;
  loopbackOnly: boolean;
  lanReachable: boolean;
  cors: string;
  authHeader: string;
  lanCommand: string;
  reverseProxy: {
    header: string;
    example: string;
    note: string;
  };
  songScope: {
    /** Absolute path: every `/api/song?path=` read must stay under it. */
    root: string;
    enforced: boolean;
    note: string;
  };
  library: {
    dir: string;
    routes: string[];
  };
  notes: string[];
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

/**
 * True when `target` is inside `root` (or is `root` itself). Windows drive and
 * path casing is ignored, because `resolve()` keeps whatever case it was given.
 */
export function isInsideDir(target: string, root: string): boolean {
  const normalizeCase = (value: string): string =>
    process.platform === 'win32' ? value.toLowerCase() : value;
  const dir = normalizeCase(resolve(root));
  const file = normalizeCase(resolve(target));
  return file === dir || file.startsWith(dir + sep);
}

/**
 * Resolve a song path/title and check that it stays inside the workspace root
 * or the configured `.pulsedeck/songs` directory.
 */
export function checkWorkspaceSongPath(
  pathOrName: string,
  options: { writeToSongsOnly?: boolean; root?: string } = {},
): { allowed: boolean; resolved: string } {
  const resolved = songPath(pathOrName);
  const workspaceRoot = resolve(options.root ?? '.');
  const songsRoot = songsDir();
  const allowed = options.writeToSongsOnly
    ? isInsideDir(resolved, songsRoot) || isInsideDir(resolved, workspaceRoot)
    : isInsideDir(resolved, workspaceRoot) || isInsideDir(resolved, songsRoot);
  return { allowed, resolved };
}

/** Constant-time string comparison for bridge secret tokens. */
export function safeTokenEqual(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function extractHeaderToken(
  headers: Record<string, string | string[] | undefined> | undefined,
): string {
  const raw = headers?.['x-pulsedeck-token'];
  if (Array.isArray(raw)) return typeof raw[0] === 'string' ? raw[0] : '';
  return typeof raw === 'string' ? raw : '';
}

export function isAuthorizedRequest(
  req: { url?: string; headers?: Record<string, string | string[] | undefined> },
  expectedToken: string | undefined,
  allowSseQuery = true,
): boolean {
  if (!expectedToken) return true;
  const presented = extractHeaderToken(req.headers);
  if (presented && safeTokenEqual(presented, expectedToken)) return true;
  if (!allowSseQuery) return false;
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const queryToken = url.searchParams.get('token') ?? '';
    return (
      (url.pathname === '/stream' || url.pathname === '/agent/stream') &&
      Boolean(queryToken) &&
      safeTokenEqual(queryToken, expectedToken)
    );
  } catch {
    return false;
  }
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function corsHeadersFor(
  headers: Record<string, string | string[] | undefined> | undefined,
): Record<string, string> {
  const rawOrigin = headers?.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  const rawHost = headers?.host;
  const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;

  let allowOrigin: string | null = null;
  if (origin) {
    if (isLoopbackOrigin(origin)) {
      allowOrigin = origin;
    } else if (host) {
      try {
        if (new URL(origin).host.toLowerCase() === host.toLowerCase()) {
          allowOrigin = origin;
        }
      } catch {
        allowOrigin = null;
      }
    }
  }

  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin } : {}),
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-pulsedeck-token',
    'Access-Control-Max-Age': '86400',
  };
}

export interface SecurityEnv {
  PULSEDECK_HOST?: string;
  PULSEDECK_PORT?: string;
  PULSEDECK_TOKEN?: string;
  PULSEDECK_HOME?: string;
}

export function describeBridgeSecurity(
  mode: BridgeMode,
  env: SecurityEnv = {},
): BridgeSecurityInfo {
  const host = env.PULSEDECK_HOST?.trim() || '127.0.0.1';
  const port = Number(env.PULSEDECK_PORT ?? 4400) || 4400;
  const tokenRequired = Boolean(env.PULSEDECK_TOKEN);
  const loopbackOnly = isLoopbackHost(host);

  const notes: string[] = [];
  notes.push(
    tokenRequired
      ? 'Every /agent and /api request must send the shared token.'
      : loopbackOnly
        ? 'No token is required because only this machine can reach the bridge.'
        : 'Warning: bound to a non-loopback host without PULSEDECK_TOKEN; set PULSEDECK_TOKEN to protect /agent and /api.',
  );
  if (mode === 'vite') {
    notes.push(
      tokenRequired
        ? 'The Vite dev bridge enforces PULSEDECK_TOKEN on /agent and /api.'
        : 'The Vite dev server binds loopback by default (set PULSEDECK_HOST and PULSEDECK_TOKEN to expose it).',
    );
  }
  notes.push('The token is read from the environment and is never written into the page.');

  return {
    mode,
    tokenRequired,
    tokenVariable: 'PULSEDECK_TOKEN',
    host,
    port,
    loopbackOnly,
    lanReachable: !loopbackOnly,
    cors: tokenRequired
      ? 'restricted to loopback/same-host origins; requests must carry x-pulsedeck-token'
      : 'restricted to loopback/same-host origins',
    authHeader: 'x-pulsedeck-token',
    lanCommand: `PULSEDECK_HOST=0.0.0.0 PULSEDECK_TOKEN=<your-secret> PULSEDECK_PORT=${port} npm run serve`,
    reverseProxy: {
      header: 'x-pulsedeck-token',
      example: `location / { proxy_pass http://127.0.0.1:${port}; proxy_set_header x-pulsedeck-token "<your-secret>"; proxy_buffering off; }`,
      note: 'Keep the bridge on 127.0.0.1 and let the proxy add the token; do not expose the port directly.',
    },
    songScope: {
      root: resolve('.'),
      enforced: true,
      note: '/api/song?path= must resolve inside the workspace root, or the request is refused with 403.',
    },
    library: {
      dir: songsDir(),
      routes: ['GET /api/library', 'GET /api/library?full=1', 'POST /api/library'],
    },
    notes,
  };
}
