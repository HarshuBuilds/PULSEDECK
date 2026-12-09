/**
 * PulseDeck — bridge security facts (v3.4).
 *
 * The studio must not guess how it is deployed. This module reads the real
 * environment and returns the facts the Bridge panel shows: is a token
 * required, what address is bound, is the socket reachable from the LAN, and
 * where is `/api/song` allowed to read. It never returns the token value.
 */

import { resolve } from 'node:path';
import { songsDir } from './songFiles';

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
  return LOOPBACK_HOSTS.has(host);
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
  const host = mode === 'standalone' ? (env.PULSEDECK_HOST ?? '127.0.0.1') : 'localhost';
  const port = Number(env.PULSEDECK_PORT ?? 4400) || 4400;
  const tokenRequired = Boolean(env.PULSEDECK_TOKEN);
  const loopbackOnly = mode === 'vite' ? true : isLoopbackHost(host);

  const notes: string[] = [];
  notes.push(
    tokenRequired
      ? 'Every /agent and /api request must send the shared token.'
      : loopbackOnly
        ? 'No token is required because only this machine can reach the bridge.'
        : 'A token is required before the bridge can bind a non-loopback address.',
  );
  if (mode === 'vite') {
    notes.push('The Vite dev server mounts the bridge without a token; it is a developer tool.');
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
      ? 'requests must carry the token; CORS stays open for local scripts'
      : 'open to local scripts and agent harnesses',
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
