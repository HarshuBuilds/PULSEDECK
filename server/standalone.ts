/**
 * PulseDeck — self-hosted single process (v2.1).
 *
 * Serves the built studio, the live agent bridge, the song library and the
 * headless renderer from one port, with files on disk. No database, no cloud,
 * no account.
 *
 *   npm run serve            # http://127.0.0.1:4400
 *   PULSEDECK_PORT=8080 PULSEDECK_HOST=0.0.0.0 npm run serve
 *
 * Environment:
 *   PULSEDECK_HOST    bind address (default 127.0.0.1)
 *   PULSEDECK_PORT    port (default 4400)
 *   PULSEDECK_TOKEN   optional shared secret for /agent and /api
 *   PULSEDECK_HOME    data directory (default .pulsedeck)
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { handleBridge, handleLibrary } from './agentBridge';
import { attachMeterWebSocket } from './meterStream';
import {
  checkWorkspaceSongPath,
  corsHeadersFor,
  describeBridgeSecurity,
  isAuthorizedRequest,
  isInsideDir,
} from './securityInfo';
import { renderProjectToFiles } from './render';
import { listSongFiles, loadSongFile } from './songFiles';
import {
  compileScriptTool,
  composeTool,
  inspectTool,
  scriptGuideTool,
  summarizeProject,
  templatesTool,
  validateScriptTool,
} from './tools';
import { migrateProject } from '../src/state/migrations';

const HOST = process.env.PULSEDECK_HOST ?? '127.0.0.1';
const PORT = Number(process.env.PULSEDECK_PORT ?? 4400);
const TOKEN = process.env.PULSEDECK_TOKEN ?? '';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
if (!TOKEN && !LOOPBACK_HOSTS.has(HOST)) {
  console.error(
    `Refusing to expose the deck on ${HOST} without a token. Set PULSEDECK_TOKEN, or bind ${'127.0.0.1'}.`,
  );
  process.exit(1);
}
const DIST = resolve('dist');
/** Every HTTP read and render write must stay under the workspace. */
const WORKSPACE_ROOT = resolve('.');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.map': 'application/json; charset=utf-8',
};

function sendJson(req: IncomingMessage, res: ServerResponse, status: number, body: unknown): void {
  const corsHeaders = corsHeadersFor(req.headers);
  const normalizedCors: Record<string, string> = {};
  for (const [k, v] of Object.entries(corsHeaders)) {
    normalizedCors[k.toLowerCase()] = v;
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...normalizedCors,
  });
  if (body === null) {
    res.end();
    return;
  }
  res.end(`${JSON.stringify(body, null, 2)}\n`);
}

async function readBody(req: IncomingMessage, maxBytes = 2_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function authorized(req: IncomingMessage): boolean {
  return isAuthorizedRequest(req, TOKEN);
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const safe = normalize(requested).replace(/^(\.\.[/\\])+/, '');
  let file = resolve(join(DIST, safe));

  if (!isInsideDir(file, DIST)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  let bytes: Buffer;
  try {
    const info = await stat(file);
    if (info.isDirectory()) {
      file = join(file, 'index.html');
    }
    bytes = await readFile(file);
  } catch {
    // SPA fallback — unknown routes render the studio shell.
    try {
      file = join(DIST, 'index.html');
      bytes = await readFile(file);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('PulseDeck has not been built yet. Run `npm run serve` (it builds first).');
      return;
    }
  }

  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'cache-control': file.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable',
  });
  res.end(bytes);
}

const server = createServer(async (req, res) => {
  const method = (req.method ?? 'GET').toUpperCase();
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  if (method === 'OPTIONS') {
    sendJson(req, res, 204, null);
    return;
  }

  try {
    // ---- live agent bridge (same handler Vite mounts) ----
    if (pathname === '/agent' || pathname.startsWith('/agent/')) {
      if (pathname !== '/agent/security' && !authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'A valid x-pulsedeck-token header is required.' });
        return;
      }

      if (method === 'POST' && pathname === '/agent/render') {
        const body = (await readBody(req)) as Record<string, unknown>;
        let project;
        if (typeof body.project === 'object' && body.project !== null) {
          project = migrateProject(body.project, { source: 'standalone-render' }).project;
        } else if (typeof body.song === 'string') {
          // An HTTP caller reads and writes inside the workspace only.
          const check = checkWorkspaceSongPath(body.song);
          if (!check.allowed) {
            sendJson(req, res, 403, { ok: false, error: 'Song path must stay inside the workspace.' });
            return;
          }
          project = (await loadSongFile(check.resolved)).project;
        } else {
          sendJson(req, res, 400, { ok: false, error: 'Send {"song": "<path>"} or {"project": {...}}.' });
          return;
        }
        if (typeof body.out === 'string' && !isInsideDir(resolve(body.out), WORKSPACE_ROOT)) {
          sendJson(req, res, 403, { ok: false, error: 'Output directory must stay inside the workspace.' });
          return;
        }
        const result = await renderProjectToFiles(project, {
          outDir: typeof body.out === 'string' ? body.out : undefined,
          name: typeof body.name === 'string' ? body.name : undefined,
          seed: typeof body.seed === 'number' ? body.seed : undefined,
          tailSec: typeof body.tailSec === 'number' ? body.tailSec : undefined,
        });
        sendJson(req, res, 200, { ok: true, ...result });
        return;
      }

      req.url = pathname.slice('/agent'.length) + url.search || '/';
      handleBridge(
        req as unknown as Parameters<typeof handleBridge>[0],
        res as unknown as Parameters<typeof handleBridge>[1],
      );
      return;
    }

    // ---- bridge security facts (v3.4) ----
    // Public by design: it reports whether a token is required, never its value.
    if (pathname === '/api/security' && method === 'GET') {
      const info = describeBridgeSecurity('standalone', process.env);
      sendJson(req, res, 200, {
        ok: true,
        ...info,
        authDiagnostics: {
          tokenRequired: Boolean(TOKEN),
          // The live probe: does this exact request carry a valid secret?
          requestAuthorized: authorized(req),
          refusedWithoutToken: Boolean(TOKEN) && !authorized(req),
        },
      });
      return;
    }

    // ---- disk library sync for the browser (v3.4) ----
    if (pathname === '/api/library') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'A valid x-pulsedeck-token header is required.' });
        return;
      }
      handleLibrary(
        req as unknown as Parameters<typeof handleLibrary>[0],
        res as unknown as Parameters<typeof handleLibrary>[1],
      );
      return;
    }

    // ---- song library / compose API ----
    if (pathname === '/api/songs' && method === 'GET') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      sendJson(req, res, 200, { ok: true, songs: await listSongFiles() });
      return;
    }

    if (pathname === '/api/song' && method === 'GET') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      const path = url.searchParams.get('path');
      if (!path) {
        sendJson(req, res, 400, { ok: false, error: '?path=<song file> is required.' });
        return;
      }
      // Contain HTTP reads to the workspace: the local CLI may open any file it
      // is pointed at, but a bridge request must not walk the filesystem.
      const check = checkWorkspaceSongPath(path);
      if (!check.allowed) {
        sendJson(req, res, 403, { ok: false, error: 'Song path must stay inside the workspace.' });
        return;
      }
      const loaded = await loadSongFile(check.resolved);
      sendJson(req, res, 200, {
        ok: true,
        path: loaded.path,
        summary: summarizeProject(loaded.project),
        song: loaded.project,
      });
      return;
    }

    if (pathname === '/api/inspect' && method === 'POST') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      const body = (await readBody(req)) as Record<string, unknown>;
      const target =
        typeof body.song === 'string'
          ? body.song
          : typeof body.path === 'string'
            ? body.path
            : undefined;
      if (target) {
        const check = checkWorkspaceSongPath(target);
        if (!check.allowed) {
          sendJson(req, res, 403, { ok: false, error: 'Song path must stay inside the workspace.' });
          return;
        }
      }
      sendJson(req, res, 200, await inspectTool(body));
      return;
    }

    if ((pathname === '/api/script/validate' || pathname === '/api/script') && method === 'POST') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      const body = (await readBody(req)) as Record<string, unknown>;
      if (pathname === '/api/script' && typeof body.out === 'string' && body.out.trim() !== '') {
        const check = checkWorkspaceSongPath(body.out, { writeToSongsOnly: true });
        if (!check.allowed) {
          sendJson(req, res, 403, { ok: false, error: 'Output path must stay inside the workspace.' });
          return;
        }
      }
      sendJson(
        req,
        res,
        200,
        pathname === '/api/script'
          ? await compileScriptTool(body)
          : validateScriptTool(body),
      );
      return;
    }

    if (pathname === '/api/templates' && method === 'GET') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      sendJson(req, res, 200, templatesTool());
      return;
    }

    if (pathname === '/api/script/guide' && method === 'GET') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      sendJson(req, res, 200, scriptGuideTool());
      return;
    }

    if (pathname === '/api/script/compile' && method === 'POST') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      const body = (await readBody(req)) as Record<string, unknown>;
      if (typeof body.out === 'string' && body.out.trim() !== '') {
        const check = checkWorkspaceSongPath(body.out, { writeToSongsOnly: true });
        if (!check.allowed) {
          sendJson(req, res, 403, { ok: false, error: 'Output path must stay inside the workspace.' });
          return;
        }
      }
      sendJson(req, res, 200, await compileScriptTool(body));
      return;
    }

    if (pathname === '/api/compose' && method === 'POST') {
      if (!authorized(req)) {
        sendJson(req, res, 401, { ok: false, error: 'Token required.' });
        return;
      }
      const body = (await readBody(req)) as Record<string, unknown>;
      if (typeof body.out === 'string' && body.out.trim() !== '') {
        const check = checkWorkspaceSongPath(body.out, { writeToSongsOnly: true });
        if (!check.allowed) {
          sendJson(req, res, 403, { ok: false, error: 'Output path must stay inside the workspace.' });
          return;
        }
      }
      sendJson(req, res, 200, await composeTool(body));
      return;
    }

    if (pathname === '/api/health') {
      sendJson(req, res, 200, { ok: true, studio: 'PulseDeck', toolchain: '2.1.0', bridge: '/agent' });
      return;
    }

    await serveStatic(res, pathname);
  } catch (error) {
    sendJson(req, res, 500, { ok: false, error: error instanceof Error ? error.message : 'Server error' });
  }
});

attachMeterWebSocket(server);

server.listen(PORT, HOST, () => {
  process.stdout.write(`PulseDeck listening on http://${HOST}:${PORT}\n`);
  process.stdout.write(`  studio   http://${HOST}:${PORT}/\n`);
  process.stdout.write(`  bridge   http://${HOST}:${PORT}/agent\n`);
  process.stdout.write(`  render   POST http://${HOST}:${PORT}/agent/render\n`);
  if (TOKEN) process.stdout.write('  token    required for /agent and /api\n');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
