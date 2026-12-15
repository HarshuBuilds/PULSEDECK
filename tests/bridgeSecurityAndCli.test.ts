/**
 * PulseDeck v3.15 — bridge security, UTF-8 readJson, MCP schema, and CLI parity.
 */

import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { handleBridge } from '../server/agentBridge';
import {
  checkWorkspaceSongPath,
  corsHeadersFor,
  describeBridgeSecurity,
  isAuthorizedRequest,
  safeTokenEqual,
} from '../server/securityInfo';
import { BRIEF_PROPERTIES, TOOLS, pushProject } from '../server/mcp';
import { HELP, main as runCliMain, parseArgs, printHuman } from '../cli/main';
import { migrateProject } from '../src/state/migrations';
import { STARTER_PRESETS } from '../src/music/presets';
import { equal, ok, run, test } from './harness';

interface MockRes {
  statusCode?: number;
  headers: Record<string, string | number | string[]>;
  body: string;
  setHeader(name: string, value: string | number | string[]): void;
  write(chunk: string): boolean;
  end(chunk?: string): void;
}

function createMockRes(): MockRes {
  return {
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    write(chunk) {
      this.body += chunk;
      return true;
    },
    end(chunk) {
      if (chunk) this.body += chunk;
    },
  };
}

function invokeBridge(
  method: string,
  url: string,
  chunks: Array<Buffer | string> = [],
  headers: Record<string, string | string[] | undefined> = {},
): Promise<MockRes> {
  return new Promise((resolve) => {
    const req = new EventEmitter() as EventEmitter & {
      method: string;
      url: string;
      headers: Record<string, string | string[] | undefined>;
      destroy: () => void;
    };
    req.method = method;
    req.url = url;
    req.headers = headers;
    req.destroy = () => undefined;

    const res = createMockRes();
    const origEnd = res.end.bind(res);
    res.end = (chunk?: string) => {
      origEnd(chunk);
      resolve(res);
    };

    handleBridge(req as never, res as never);
    if (method !== 'GET' && method !== 'OPTIONS') {
      queueMicrotask(() => {
        for (const chunk of chunks) req.emit('data', chunk);
        req.emit('end');
      });
    }
  });
}

test('[V3.15] workspace path containment rejects traversal on compose/load/inspect/script helpers', async () => {
  equal(checkWorkspaceSongPath('../../outside.json').allowed, false, 'relative traversal is rejected');
  equal(
    checkWorkspaceSongPath(join(tmpdir(), 'outside-pulsedeck.json')).allowed,
    false,
    'path outside workspace is rejected',
  );
  equal(checkWorkspaceSongPath('my-safe-song').allowed, true, 'bare title inside songsDir is allowed');

  const composeRes = await invokeBridge(
    'POST',
    '/compose',
    [Buffer.from(JSON.stringify({ style: 'phonk', out: '../../evil.json' }), 'utf8')],
  );
  equal(composeRes.statusCode, 403, 'POST /agent/compose rejects out-of-workspace path with 403');

  const loadRes = await invokeBridge(
    'POST',
    '/load',
    [Buffer.from(JSON.stringify({ song: '../../evil.json' }), 'utf8')],
  );
  equal(loadRes.statusCode, 403, 'POST /agent/load rejects out-of-workspace path with 403');
});

test('[V3.15] readJson buffers multi-byte UTF-8 chunks without splitting and measures byte length', async () => {
  const payload = JSON.stringify({ type: 'set_stage', title: 'NIGHT 🎵 BEAT' });
  const bytes = Buffer.from(payload, 'utf8');
  // Split right inside the 4-byte emoji UTF-8 sequence.
  const emojiOffset = bytes.indexOf(Buffer.from('🎵', 'utf8'));
  ok(emojiOffset > 0, 'emoji bytes exist in payload');
  const part1 = bytes.subarray(0, emojiOffset + 2);
  const part2 = bytes.subarray(emojiOffset + 2);

  const res = await invokeBridge('POST', '/action', [part1, part2]);
  equal(res.statusCode, 200, 'split multi-byte UTF-8 JSON parses cleanly');
  const parsed = JSON.parse(res.body) as { ok?: boolean; applied?: string };
  equal(parsed.ok, true, 'action succeeds');
  equal(parsed.applied, 'set_stage', 'set_stage action applied');
  const songRes = await invokeBridge('GET', '/song');
  const songBody = JSON.parse(songRes.body) as { title?: string };
  equal(songBody.title, 'NIGHT 🎵 BEAT', 'multi-byte emoji survives chunk boundary intact');

  // Oversize payload in bytes (100_000 chars * 3 bytes = 300_000 bytes > 200_000 MAX_BODY_BYTES)
  const hugeBytes = Buffer.from(JSON.stringify({ type: 'narrate', message: 'あ'.repeat(80_000) }), 'utf8');
  ok(hugeBytes.byteLength > 200_000, 'test payload exceeds 200_000 bytes');
  const overRes = await invokeBridge('POST', '/action', [hugeBytes]);
  ok(
    overRes.statusCode === 413 || overRes.statusCode === 400,
    `oversize UTF-8 payload rejected (${overRes.statusCode})`,
  );
});

test('[V3.15] bridge enforces PULSEDECK_TOKEN, constant-time auth, and loopback-only CORS', async () => {
  equal(safeTokenEqual('abc', 'abc'), true, 'matching token passes');
  equal(safeTokenEqual('abc', 'abd'), false, 'mismatched token fails');
  equal(safeTokenEqual('ab', 'abc'), false, 'different length fails cleanly');

  const prevToken = process.env.PULSEDECK_TOKEN;
  process.env.PULSEDECK_TOKEN = 'secret-bridge-token';
  try {
    const unauth = await invokeBridge('GET', '/', [], { origin: 'https://evil.example' });
    equal(unauth.statusCode, 401, 'unauthenticated /agent request rejected when PULSEDECK_TOKEN is set');
    equal(
      unauth.headers['access-control-allow-origin'],
      undefined,
      'untrusted origin does not receive Access-Control-Allow-Origin',
    );

    const authArray = await invokeBridge(
      'GET',
      '/',
      [],
      { 'x-pulsedeck-token': ['secret-bridge-token'], origin: 'http://localhost:4400' },
    );
    equal(authArray.statusCode, 200, 'array header token authenticates cleanly');
    equal(
      authArray.headers['access-control-allow-origin'],
      'http://localhost:4400',
      'loopback origin receives reflected CORS origin',
    );

    const sec = await invokeBridge('GET', '/security');
    equal(sec.statusCode, 200, 'GET /agent/security stays readable for diagnostics');
    const secBody = JSON.parse(sec.body) as { tokenRequired?: boolean; loopbackOnly?: boolean };
    equal(secBody.tokenRequired, true, 'security info reports tokenRequired');
    equal(secBody.loopbackOnly, true, 'vite default host is loopbackOnly');
  } finally {
    if (prevToken === undefined) delete process.env.PULSEDECK_TOKEN;
    else process.env.PULSEDECK_TOKEN = prevToken;
  }

  const lanInfo = describeBridgeSecurity('vite', { PULSEDECK_HOST: '0.0.0.0', PULSEDECK_TOKEN: 'tok' });
  equal(lanInfo.host, '0.0.0.0', 'describeBridgeSecurity reflects actual PULSEDECK_HOST');
  equal(lanInfo.loopbackOnly, false, 'non-loopback host reports loopbackOnly=false');
  equal(lanInfo.lanReachable, true, 'non-loopback host reports lanReachable=true');

  const evilCors = corsHeadersFor({ origin: 'https://evil.example', host: 'localhost:4400' });
  equal(evilCors['Access-Control-Allow-Origin'], undefined, 'corsHeadersFor blocks external origin');
  ok(
    isAuthorizedRequest({ url: '/agent/stream?token=tok', headers: {} }, 'tok'),
    'SSE query token accepted on /agent/stream',
  );
  equal(
    isAuthorizedRequest({ url: '/agent/song?token=tok', headers: {} }, 'tok'),
    false,
    'query token rejected on non-SSE routes',
  );
});

test('[V3.15] MCP schema covers persona, tailSec, all 7 surgical edit ops, and token forwarding', async () => {
  ok('persona' in BRIEF_PROPERTIES, 'BRIEF_PROPERTIES includes persona');

  const renderToolDef = TOOLS.find((tool) => tool.name === 'pulsedeck_render');
  const renderProps = (renderToolDef?.inputSchema as { properties?: Record<string, unknown> })?.properties;
  ok(Boolean(renderProps && 'tailSec' in renderProps), 'pulsedeck_render schema includes tailSec');

  const editToolDef = TOOLS.find((tool) => tool.name === 'pulsedeck_edit');
  const opItemProps = (
    editToolDef?.inputSchema as {
      properties?: {
        operations?: {
          items?: { properties?: Record<string, { enum?: string[] }> };
        };
      };
    }
  )?.properties?.operations?.items?.properties;

  for (const op of [
    'transpose_section',
    'set_section_energy',
    'regenerate_part',
    'humanize_track',
    'set_track_mix',
    'edit_notes',
    'thin_notes',
  ]) {
    ok(
      Boolean(opItemProps?.op?.enum?.includes(op)),
      `pulsedeck_edit op enum includes ${op}`,
    );
    ok(editToolDef!.description.includes(op), `pulsedeck_edit description documents ${op}`);
  }
  for (const param of ['semitones', 'energy', 'amount', 'eqLowDb', 'mode', 'keepRatio', 'seed']) {
    ok(Boolean(opItemProps && param in opItemProps), `pulsedeck_edit schema includes param ${param}`);
  }

  const prevToken = process.env.PULSEDECK_TOKEN;
  const prevBridge = process.env.PULSEDECK_BRIDGE;
  const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
  process.env.PULSEDECK_TOKEN = 'mcp-secret';
  process.env.PULSEDECK_BRIDGE = 'http://127.0.0.1:4499';
  (globalThis as unknown as { fetch: unknown }).fetch = async (
    url: string,
    init?: { headers?: Record<string, string> },
  ) => {
    calls.push({ url, headers: init?.headers });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  try {
    const project = migrateProject(STARTER_PRESETS[0]!.project).project;
    const pushed = await pushProject(project);
    equal(pushed.ok, true, 'pushProject reports ok');
    equal(calls[0]?.url, 'http://127.0.0.1:4499/agent/load', 'pushProject targets PULSEDECK_BRIDGE');
    equal(calls[0]?.headers?.['x-pulsedeck-token'], 'mcp-secret', 'pushProject forwards PULSEDECK_TOKEN');
  } finally {
    if (prevToken === undefined) delete process.env.PULSEDECK_TOKEN;
    else process.env.PULSEDECK_TOKEN = prevToken;
    if (prevBridge === undefined) delete process.env.PULSEDECK_BRIDGE;
    else process.env.PULSEDECK_BRIDGE = prevBridge;
  }
});

test('[V3.15] CLI deduplicates HELP, formats improve/mix-doctor after, and wires --live', async () => {
  const auditMentions = HELP.match(/audit <song\.json>/g) ?? [];
  equal(auditMentions.length, 1, 'HELP mentions audit <song.json> exactly once');
  ok(HELP.includes('templates'), 'HELP includes templates command');
  ok(HELP.includes('PULSEDECK_TOKEN'), 'HELP lists PULSEDECK_TOKEN');

  const parsed = parseArgs(['compose', '--style=jazz', '--live', '--json']);
  equal(parsed.command, 'compose', 'parseArgs reads command');
  equal(parsed.flags.live, true, 'parseArgs sets --live boolean');

  let stdoutText = '';
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdoutText += String(chunk);
    return true;
  }) as typeof process.stdout.write;

  try {
    printHuman('improve', {
      title: 'DEMO SONG',
      path: '/songs/demo.json',
      repairs: ['filled 1 bar'],
      before: { failures: [{ gate: 'silentBars' }] },
      after: { audit: { clash: 0.12 }, failures: [] },
      pass: true,
      recommendations: [],
      live: { ok: true, bridge: 'http://localhost:4400' },
    });
    ok(stdoutText.includes('improved DEMO SONG'), 'printHuman formats improve header');
    ok(stdoutText.includes('1 → 0 failed'), 'printHuman formats before/after gate counts');
    ok(stdoutText.includes('live: pushed to http://localhost:4400'), 'printHuman prints live push');

    stdoutText = '';
    printHuman('mix-doctor', {
      title: 'MIX SONG',
      master: { pins: [{ label: 'Mud' }] },
      channels: [],
      applied: [{ name: 'BASS', pins: ['mud'] }],
      after: { masterPins: [] },
    });
    ok(stdoutText.includes('after master: clean'), 'printHuman formats mix-doctor result.after');
  } finally {
    process.stdout.write = origWrite;
  }

  // Test `compose --live --json` end-to-end inside an isolated PULSEDECK_HOME.
  const home = mkdtempSync(join(tmpdir(), 'pulsedeck-cli-live-'));
  const prevHome = process.env.PULSEDECK_HOME;
  const prevToken = process.env.PULSEDECK_TOKEN;
  const prevBridge = process.env.PULSEDECK_BRIDGE;
  process.env.PULSEDECK_HOME = home;
  process.env.PULSEDECK_TOKEN = 'cli-secret';
  process.env.PULSEDECK_BRIDGE = 'http://127.0.0.1:4498';

  const fetchCalls: Array<{ url: string; token?: string }> = [];
  (globalThis as unknown as { fetch: unknown }).fetch = async (
    url: string,
    init?: { headers?: Record<string, string> },
  ) => {
    fetchCalls.push({ url, token: init?.headers?.['x-pulsedeck-token'] });
    return { ok: true, status: 200, json: async () => ({ ok: true, listeners: 1 }) };
  };

  let jsonOut = '';
  process.stdout.write = ((chunk: string | Uint8Array) => {
    jsonOut += String(chunk);
    return true;
  }) as typeof process.stdout.write;

  try {
    await runCliMain([
      'compose',
      '--style',
      'phonk',
      '--bars',
      '4',
      '--seed',
      '7',
      '--live',
      '--json',
    ]);
    const cliResult = JSON.parse(jsonOut) as { ok?: boolean; live?: { ok?: boolean } };
    equal(cliResult.ok, true, 'CLI compose --live succeeds');
    equal(cliResult.live?.ok, true, 'CLI compose --live pushes to studio');
    equal(fetchCalls[0]?.url, 'http://127.0.0.1:4498/agent/load', 'CLI --live hits /agent/load');
    equal(fetchCalls[0]?.token, 'cli-secret', 'CLI --live forwards PULSEDECK_TOKEN');
  } finally {
    process.stdout.write = origWrite;
    if (prevHome === undefined) delete process.env.PULSEDECK_HOME;
    else process.env.PULSEDECK_HOME = prevHome;
    if (prevToken === undefined) delete process.env.PULSEDECK_TOKEN;
    else process.env.PULSEDECK_TOKEN = prevToken;
    if (prevBridge === undefined) delete process.env.PULSEDECK_BRIDGE;
    else process.env.PULSEDECK_BRIDGE = prevBridge;
    rmSync(home, { recursive: true, force: true });
  }
});

void run();
