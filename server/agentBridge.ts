/**
 * PulseDeck — Universal Local Agent Bridge (v0.4, toolchain v2.1).
 *
 * Mounted at http://localhost:4400/agent, so any harness (OpenCode CLI, Claude
 * Code, Cursor, Python, plain curl) can discover the studio, read the user's
 * Sonic DNA and send AgentActions that the open browser receives over
 * Server-Sent Events and performs on screen.
 *
 *   GET  /agent             agent handbook: live state, DNA, action schema, prompt
 *   GET  /agent/styles      ensembles + scales + personas an agent can ask for
 *   GET  /agent/song        the current canonical schema-2 document (JSON)
 *   GET  /agent/stream      SSE channel pushing every applied action
 *   POST /agent/action      validate + apply one action, a bare array, or {actions}
 *   POST /agent/preview     cloned apply + compact diff (+ optional measure), no mutation/broadcast/writes
 *   POST /agent/measure     offline measure of the open studio snapshot with revision/hash guard
 *   POST /agent/revert      restore a bounded snapshot seq via SSE, subject to current locks
 *   POST /agent/dna         browser → bridge sync of { dna, project }
 *
 * The validation and state machine live in `src/agent/{actions,session}.ts`, so
 * the CLI and MCP server accept exactly the same instructions. This file is only
 * HTTP routing, SSE fan-out and the handbook.
 *
 * Zero dependencies: node's HTTP server through Vite's connect middlewares.
 */

import type { Plugin } from 'vite';
import { PERSONA_IDS, SCALE_IDS, ACTION_SCHEMA } from '../src/agent/actions';
import {
  actionsFromBody,
  applyActions,
  createSession,
  describeChannels,
  describeSong,
  normalizeDna,
  normalizeUniversalProject,
  type SessionState,
} from '../src/agent/session';
import { INSTRUMENT_CATALOG, catalogSummary } from '../src/audio/instrumentCatalog';
import { describeSonicDna } from '../src/dna/sonicDna';
import { ENSEMBLE_IDS, GENRE_ENSEMBLES } from '../src/music/genreEnsembles';
import { SCALES } from '../src/music/scales';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { stepsPerBar } from '../src/types/universal';
import type { PersonaId } from '../src/types/studio';
import type { UniversalProject } from '../src/types/universal';
import { resolve } from 'node:path';
import { readFile, readdir, unlink } from 'node:fs/promises';
import {
  checkWorkspaceSongPath,
  corsHeadersFor,
  describeBridgeSecurity,
  isAuthorizedRequest,
  isInsideDir,
} from './securityInfo';
import { listSongFiles, loadSongFile, saveSongFile, songPath, songsDir } from './songFiles';
import { composeTool, measureProject, projectSnapshotHash } from './tools';
import { mixInfoFor } from './mixInfo';
import {
  attachMeterWebSocket,
  currentMeterSnapshot,
  publishMeters,
  registerMeterProvider,
  METER_WS_PATH,
} from './meterStream';

export { isInsideDir };

/* ------------------------------------------------------------------ *
 * Minimal structural HTTP types (the project ships no @types/node)
 * ------------------------------------------------------------------ */

interface BridgeRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

interface BridgeResponse {
  statusCode?: number;
  setHeader(name: string, value: string | number | string[]): void;
  write(chunk: string): unknown;
  end(chunk?: string): void;
}

const MAX_BODY_BYTES = 200_000;

const state: SessionState = createSession({ source: 'bridge' });
registerMeterProvider(() => currentMeterSnapshot(state.universal, state.revision));

/** Every open SSE response. */
const clients = new Set<BridgeResponse>();

/** v3.6 — the browser's write locks, so an agent can see them before it writes. Null until synced. */
interface BridgeLocks {
  tracks?: Record<string, boolean>;
  arrangement?: boolean;
  macros?: Record<string, boolean>;
  mix?: {
    strips?: Record<string, boolean>;
    fx?: boolean;
    spatial?: boolean;
  };
}
let studioLocks: BridgeLocks | null = null;

/** v3.18 — bounded project snapshot ring (last 20) for preview/revert. */
interface ProjectSnapshot {
  seq: number;
  revision: number;
  at: number;
  label: string;
  title: string;
  project: UniversalProject;
}
const SNAPSHOT_LIMIT = 20;
const snapshots: ProjectSnapshot[] = [];
let snapshotSeq = 0;
let lastProjectSyncAt = Date.now();
let hasProjectSnapshot = false;

function cloneUniversal(project: UniversalProject): UniversalProject {
  return JSON.parse(JSON.stringify(project)) as UniversalProject;
}

function recordSnapshot(label: string): ProjectSnapshot {
  snapshotSeq += 1;
  const snapshot: ProjectSnapshot = {
    seq: snapshotSeq,
    revision: state.revision,
    at: Date.now(),
    label,
    title: state.universal.title,
    project: cloneUniversal(state.universal),
  };
  snapshots.push(snapshot);
  if (snapshots.length > SNAPSHOT_LIMIT) {
    snapshots.splice(0, snapshots.length - SNAPSHOT_LIMIT);
  }
  return snapshot;
}

/** Simple in-process sliding-window rate limiter for expensive bridge routes. */
const rateBuckets = new Map<string, number[]>();
function rateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = (rateBuckets.get(key) ?? []).filter((at) => now - at < windowMs);
  if (bucket.length >= limit) {
    rateBuckets.set(key, bucket);
    return true;
  }
  bucket.push(now);
  rateBuckets.set(key, bucket);
  return false;
}

/** Reject a promise that takes too long, clearing the timer afterwards. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms.`)), ms);
    promise.then(
      (value) => {
        if (timer) clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (timer) clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function trackChangedFields(before: UniversalProject, after: UniversalProject, trackId: string): string[] {
  const a = before.tracks.find((track) => track.id === trackId);
  const b = after.tracks.find((track) => track.id === trackId);
  if (!a && !b) return [];
  if (!a || !b) return ['track'];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete('id');
  const changed: string[] = [];
  for (const key of keys) {
    if (JSON.stringify((a as unknown as Record<string, unknown>)[key]) !== JSON.stringify((b as unknown as Record<string, unknown>)[key])) {
      changed.push(key);
    }
  }
  return changed.sort();
}

/** Compact document diff for preview: top-level fields plus per-track changes. */
function buildPreviewDiff(before: UniversalProject, after: UniversalProject, applied: string[]) {
  const topLevelFields = ['title', 'musical', 'sections', 'acoustics', 'master', 'performance', 'variationSeed'];
  const topLevel: string[] = [];
  for (const field of topLevelFields) {
    if (JSON.stringify((before as unknown as Record<string, unknown>)[field]) !== JSON.stringify((after as unknown as Record<string, unknown>)[field])) {
      topLevel.push(field);
    }
  }
  const masterFx = JSON.stringify(before.masterFx ?? null) !== JSON.stringify(after.masterFx ?? null);
  const spatial = JSON.stringify(before.spatial ?? null) !== JSON.stringify(after.spatial ?? null);
  if (masterFx) topLevel.push('masterFx');
  if (spatial) topLevel.push('spatial');
  if (JSON.stringify(before.automation ?? null) !== JSON.stringify(after.automation ?? null)) topLevel.push('automation');

  const beforeIds = new Set(before.tracks.map((track) => track.id));
  const afterIds = new Set(after.tracks.map((track) => track.id));
  const added = after.tracks.filter((track) => !beforeIds.has(track.id)).map((track) => ({ id: track.id, name: track.name }));
  const removed = before.tracks.filter((track) => !afterIds.has(track.id)).map((track) => ({ id: track.id, name: track.name }));
  const changed: Array<{ id: string; name: string; fields: string[] }> = [];
  const stripsChanged: string[] = [];
  for (const track of after.tracks) {
    if (!beforeIds.has(track.id)) continue;
    const fields = trackChangedFields(before, after, track.id);
    if (fields.length === 0) continue;
    changed.push({ id: track.id, name: track.name, fields });
    if (fields.includes('strip')) stripsChanged.push(track.id);
  }
  const touched = JSON.stringify(before.tracks) !== JSON.stringify(after.tracks);
  const notation = applied.some((type) => type === 'write_notation' || type === 'edit_notes') ? changed.map((entry) => entry.id) : [];
  const variation = applied.some((type) => type === 'develop_section' || type === 'add_response' || type === 'arrange_timeline');
  return {
    topLevel,
    tracks: { added, removed, changed },
    strips: stripsChanged,
    compressor: stripsChanged,
    fx: masterFx,
    spatial,
    notation,
    variation,
    tracksChanged: touched,
    summary: applied,
  };
}

/** Trim a measureProject report into the compact numbers preview reports compare. */
function measurementSummary(report: Record<string, unknown>) {
  const metrics = isRecordLike(report.metrics) ? report.metrics : {};
  const num = (key: string): number | null => {
    const value = metrics[key];
    return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  };
  const pins = Array.isArray(report.pins) ? report.pins : [];
  return {
    integratedLufs: num('integratedLufs'),
    peakDb: num('samplePeakDb') ?? num('truePeakDb') ?? num('peakDb'),
    rmsDb: num('rmsDb'),
    clippingSamples: num('clippingSamples'),
    stereoCorrelation: num('stereoCorrelation'),
    pins: pins.length,
    pinSeverities: pins.filter((pin) => isRecordLike(pin) && pin.severity === 'critical').length,
    ...(report.audio !== undefined ? { audio: report.audio } : {}),
    snapshotHash: report.snapshotHash,
  };
}

function measurePreviewDelta(before: ReturnType<typeof measurementSummary>, after: ReturnType<typeof measurementSummary>) {
  const diff = (a: number | null, b: number | null): number | null =>
    a === null || b === null ? null : Math.round((a - b) * 100) / 100;
  return {
    lufs: diff(after.integratedLufs, before.integratedLufs),
    peakDb: diff(after.peakDb, before.peakDb),
    rmsDb: diff(after.rmsDb, before.rmsDb),
    clippingSamples: diff(after.clippingSamples, before.clippingSamples),
    stereoCorrelation: diff(after.stereoCorrelation, before.stereoCorrelation),
    pins: after.pins - before.pins,
    matchedTrimDb:
      before.integratedLufs !== null && after.integratedLufs !== null
        ? Math.round((before.integratedLufs - after.integratedLufs) * 100) / 100
        : null,
  };
}

recordSnapshot('initial');
lastProjectSyncAt = Date.now();

/* ------------------------------------------------------------------ *
 * HTTP plumbing
 * ------------------------------------------------------------------ */

function cors(req: BridgeRequest, res: BridgeResponse): void {
  const headers = corsHeadersFor(req.headers);
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
}

function sendJson(req: BridgeRequest, res: BridgeResponse, status: number, body: unknown): void {
  cors(req, res);
  res.statusCode = status;
  if (body === null) {
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(`${JSON.stringify(body, null, 2)}\n`);
}

function readJson(
  req: BridgeRequest,
  res: BridgeResponse,
  onBody: (body: unknown) => void,
  maxBytes = MAX_BODY_BYTES,
): void {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let settled = false;

  const fail = (status: number, message: string) => {
    if (settled) return;
    settled = true;
    sendJson(req, res, status, { ok: false, error: message });
  };

  req.on('data', (...args: unknown[]) => {
    if (settled) return;
    const chunk = args[0];
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : typeof chunk === 'string'
        ? Buffer.from(chunk, 'utf8')
        : chunk instanceof Uint8Array
          ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
          : Buffer.from(String(chunk ?? ''), 'utf8');
    totalBytes += buffer.byteLength;
    if (totalBytes > maxBytes) {
      fail(413, `Request body is larger than ${maxBytes} bytes.`);
      req.destroy?.();
      return;
    }
    chunks.push(buffer);
  });

  req.on('error', () => fail(400, 'Could not read the request body.'));

  req.on('end', () => {
    if (settled) return;
    settled = true;

    const raw = Buffer.concat(chunks).toString('utf8');
    if (raw.trim() === '') {
      sendJson(req, res, 400, { ok: false, error: 'Request body was empty — send JSON.' });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      sendJson(req, res, 400, { ok: false, error: 'Request body was not valid JSON.' });
      return;
    }

    onBody(parsed);
  });
}

function broadcast(event: string, payload: unknown): void {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(frame);
    } catch {
      clients.delete(client);
    }
  }
}

function openStream(req: BridgeRequest, res: BridgeResponse): void {
  cors(req, res);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  res.write(': PulseDeck agent stream (v2.1)\n\n');
  res.write('retry: 1500\n\n');
  res.write(
    `event: hello\ndata: ${JSON.stringify({
      ok: true,
      studio: 'PulseDeck',
      bridge: 'http://localhost:4400/agent',
      seq: state.seq,
    })}\n\n`,
  );

  clients.add(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      clients.delete(res);
    }
  }, 15_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}

/* ------------------------------------------------------------------ *
 * Handbook
 * ------------------------------------------------------------------ */

const QUICK_START_PROMPT =
  'Connect to PulseDeck at http://localhost:4400/agent and build a beat matching my Sonic DNA';

export function buildHandbook(): Record<string, unknown> {
  const summary = describeSong(state);
  const dna = describeSonicDna(state.dna);

  return {
    studio: 'PulseDeck',
    version: '2.0.0',
    toolchain: '2.1.0',
    schemaVersion: state.universal.schemaVersion,
    status: 'live',
    listeners: clients.size,
    locks: studioLocks,
    snapshots: snapshots.map((snap) => ({
      seq: snap.seq,
      revision: snap.revision,
      at: snap.at,
      label: snap.label,
      title: snap.title,
    })),
    workflow: [
      'compose → audit → measure (record projectRevision) → preview with measure:true → apply actions → measure again → revert if worse → render',
      'Preview never changes the open studio; revert restores the last good snapshot through SSE and respects current locks.',
    ],
    bridge: {
      origin: 'http://localhost:4400',
      transport: 'HTTP REST + Server-Sent Events',
      cors: 'restricted to loopback and same-host origins',
      endpoints: {
        'GET /agent': 'this handbook (live state + DNA + action schema)',
        'GET /agent/instruments': 'curated catalog with genres, ranges and backend',
        'GET /agent/ensembles': 'curated ensembles with meter, tempo and track lists',
        'GET /agent/styles': 'compose styles (ensembles + scales + personas)',
        'GET /agent/song': 'the current canonical schema-2 song document',
        'GET /agent/mix': 'mix strip/compressor/FX ranges, presets, actions and the current rack',
        'GET /agent/security': 'token, bind and path-scope facts for this bridge',
        'GET /agent/stream': 'SSE: every applied action as event "action"',
        'GET /agent/meters': 'latest live meter snapshot (also WebSocket /agent/meters, 250 ms JSON frames)',
        'POST /agent/meters': 'browser → bridge live meter snapshot (channels, tracks, master peak/LUFS)',
        'GET /api/library': 'disk song library (.pulsedeck/songs)',
        'POST /api/library': 'write browser projects to the disk song library',
        'POST /agent/action': 'apply one action, a bare array, or {"actions":[...]}',
        'POST /agent/preview': 'apply actions to a cloned session and return a compact diff (and optional measure report); never mutates, broadcasts or writes',
        'POST /agent/dna': 'browser → bridge sync of { dna, project }',
        'POST /agent/locks': 'browser → bridge sync of the track, arrangement, macro and mix locks',
        'POST /agent/measure': 'measure the open studio snapshot offline: LUFS/peak/stereo, Mix Doctor pins, optional fix level-match and audio ears; returns projectRevision + snapshotHash',
        'POST /agent/revert': 'restore a snapshot seq from the bounded ring through SSE, subject to current locks (never restores locks, tokens or DNA)',
        'POST /agent/compose': 'compose a brief and push the song to the open studio (SSE event "project")',
        'POST /agent/load': 'load a saved song path or a schema-2 project into the open studio',
      },
    },
    now: {
      ...summary,
      scaleLabel: SCALES[state.project.scale].label,
      stepCount: stepsPerBar(state.universal.musical.timeSignature),
    },
    sonicDna: dna,
    actionSchema: ACTION_SCHEMA,
    examples: [
      { type: 'set_stage', bpm: 138, scale: 'D_phrygian', title: 'NIGHT DRIVE' },
      { type: 'sculpt_drums', euclidean: { pulses: 6, steps: 16 }, humanize: 0.2 },
      { type: 'lay_bassline', degrees: [0, -1, 0, 3, 0, -1, 5, 3], glideEvery: 3 },
      { type: 'add_hook', degrees: [7, 10, 8, 12], voice: 'cowbell' },
      { type: 'add_pad', degrees: [0, 2, 4], voices: 4 },
      {
        type: 'add_track',
        role: 'strings',
        name: 'STRING ENSEMBLE',
        notes: [
          { tick: 0, pitch: [60, 64, 67], velocity: [0.7, 0.7, 0.7], durationTicks: 1920 },
        ],
      },
      { type: 'remove_track', trackId: 'channel-strings-5' },
      { type: 'add_instrument', instrumentId: 'steinway_grand', name: 'GRAND PIANO' },
      { type: 'swap_instrument', trackId: 'channel-strings-5', instrumentId: 'cello' },
      { type: 'load_ensemble', ensembleId: 'jazz_quartet', mode: 'add' },
      { type: 'set_meter', timeSignature: '3/4' },
      { type: 'set_acoustics', space: 'hall' },
      { type: 'set_macros', drive: 0.8, sidechain: 0.65, swing: 0.5, filterHz: 11000 },
      { type: 'transport', command: 'play' },
    ],
    toolchainUse: {
      cli: [
        'npm run deck -- compose --style jazz_quartet --bars 24 --out .pulsedeck/songs/jazz.json',
        'npm run deck -- render .pulsedeck/songs/jazz.json --wav .pulsedeck/renders/jazz.wav',
        'npm run deck -- inspect .pulsedeck/songs/jazz.json',
      ],
      mcp: 'npm run mcp   # stdio MCP server: compose, render, inspect, edit, list/styles',
      live: 'POST /agent/action with an open studio tab (900ms apart) to watch the Ghost Cursor',
    },
    quickStartPrompt: QUICK_START_PROMPT,
    howToCompose: [
      'Read GET /agent and adopt the Sonic DNA (BPM range, preferred scale, vibe) — it is learned live.',
      'Prefer the CLI/MCP composer for a whole song: compose → inspect → render.',
      'Close the live loop: compose → audit → measure → preview → apply → measure → revert if worse → render.',
      'Send one POST /agent/action per idea — around 900 ms apart — so the user can watch the Ghost Cursor move.',
      'Build in this order: stage → drums → 808 → hook → pad → macros → arrangement → transport play.',
      'Every degree must stay inside −14…14; the bridge clamps anything else into the selected scale.',
      'The studio needs no API key and no login. The browser applies each action the moment it arrives.',
    ],
    curl: {
      handbook: 'curl -s http://localhost:4400/agent',
      play: "curl -s -X POST http://localhost:4400/agent/action -H 'content-type: application/json' -d '{\"type\":\"transport\",\"command\":\"play\"}'",
      bassline:
        "curl -s -X POST http://localhost:4400/agent/action -H 'content-type: application/json' -d '{\"type\":\"lay_bassline\",\"degrees\":[0,-1,3,0]}'",
    },
    guardrails: [
      'Tempo 60–200 BPM, bars 1–64, harmonics always resolved through the scale table.',
      'Batches are limited to 32 actions per request.',
      'No arbitrary code: only the documented action types are accepted.',
      'Tracks are dynamic: add_track, add_instrument, remove_track and swap_instrument change the universal song at runtime; channel ids are stable.',
      'Catalog ids are authoritative: GET /agent/instruments and GET /agent/ensembles before requesting sounds.',
      'The composer never invents instrument ids; unknown ids are rejected, out-of-range notes are clamped and reported.',
    ],
  };
}

/* ------------------------------------------------------------------ *
 * Routes
 * ------------------------------------------------------------------ */

function handleActionPost(req: BridgeRequest, res: BridgeResponse): void {
  readJson(req, res, (body) => {
    try {
      const incoming = actionsFromBody(body);
      const result = applyActions(state, incoming, (action, seq) =>
        broadcast('action', { seq, at: Date.now(), action }),
      );

      hasProjectSnapshot = true;
      lastProjectSyncAt = Date.now();
      recordSnapshot(`action:${result.applied.join(',')}`);
      sendJson(req, res, 200, {
        ok: true,
        applied: result.applied.length === 1 ? result.applied[0] : result.applied,
        count: result.count,
        bpm: state.project.bpm,
        scale: state.project.scale,
        revision: state.revision,
        listeners: clients.size,
      });
    } catch (error) {
      sendJson(req, res, 400, {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid action payload.',
      });
    }
  });
}

/** POST /agent/measure — objective report on the open studio snapshot (no writes). */
function handleMeasurePost(req: BridgeRequest, res: BridgeResponse): void {
  if (rateLimited('measure', 40, 60_000)) {
    sendJson(req, res, 429, { ok: false, error: 'Too many measure requests — wait a minute and retry.' });
    return;
  }
  readJson(req, res, (body) => {
    const args = isRecordLike(body) ? body : {};
    if (!hasProjectSnapshot) {
      sendJson(req, res, 409, {
        ok: false,
        error: 'No open studio has synced a project yet — open the studio or POST /agent/dna first.',
      });
      return;
    }
    const currentHash = projectSnapshotHash(state.universal);
    const requestedRevision =
      typeof args.projectRevision === 'number'
        ? args.projectRevision
        : typeof args.revision === 'number'
          ? args.revision
          : undefined;
    if (requestedRevision !== undefined && requestedRevision !== state.revision) {
      sendJson(req, res, 409, {
        ok: false,
        error: `Stale projectRevision ${requestedRevision}; the open studio snapshot is at revision ${state.revision}.`,
        projectRevision: state.revision,
        snapshotHash: currentHash,
      });
      return;
    }
    if (typeof args.snapshotHash === 'string' && args.snapshotHash !== currentHash) {
      sendJson(req, res, 409, {
        ok: false,
        error: 'Stale snapshotHash — the open studio snapshot changed; remeasure the current revision.',
        projectRevision: state.revision,
        snapshotHash: currentHash,
      });
      return;
    }
    const seed = typeof args.seed === 'number' && Number.isFinite(args.seed) ? args.seed : undefined;
    const normalizeLufs =
      typeof args.normalizeLufs === 'number' && Number.isFinite(args.normalizeLufs)
        ? args.normalizeLufs
        : undefined;
    const channelId = typeof args.channelId === 'string' ? args.channelId : undefined;
    const snapshotAt = lastProjectSyncAt;
    void withTimeout(
      measureProject(state.universal, {
        seed,
        normalizeLufs,
        audio: args.audio === true,
        channelId,
        revision: state.revision,
      }),
      60_000,
      'Measure',
    )
      .then((result) =>
        sendJson(req, res, 200, {
          ...result,
          projectRevision: state.revision,
          snapshotHash: currentHash,
          snapshotAt,
          snapshotAgeMs: Date.now() - snapshotAt,
          snapshotSource: 'open-studio-sync',
        }),
      )
      .catch((error: unknown) =>
        sendJson(req, res, 400, {
          ok: false,
          error: error instanceof Error ? error.message : 'Measure failed.',
        }),
      );
  });
}

/** POST /agent/preview — apply actions to a cloned session and report the diff, never mutating or broadcasting. */
function handlePreviewPost(req: BridgeRequest, res: BridgeResponse): void {
  if (rateLimited('preview', 40, 60_000)) {
    sendJson(req, res, 429, { ok: false, error: 'Too many preview requests — wait a minute and retry.' });
    return;
  }
  readJson(req, res, (body) => {
    const args = isRecordLike(body) ? body : {};
    const incoming = actionsFromBody(args.actions !== undefined ? args.actions : args.action !== undefined ? args.action : body);
    if (!Array.isArray(incoming) || incoming.length === 0) {
      sendJson(req, res, 400, { ok: false, error: 'preview needs an action, an actions array, or {"actions":[...]}.' });
      return;
    }
    const preview: SessionState = {
      project: state.project,
      universal: cloneUniversal(state.universal),
      dna: state.dna,
      history: [...state.history],
      seq: state.seq,
      revision: state.revision,
    };
    let applied: string[];
    try {
      applied = applyActions(preview, incoming).applied;
    } catch (error) {
      sendJson(req, res, 400, {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid preview action payload.',
      });
      return;
    }
    const diff = buildPreviewDiff(state.universal, preview.universal, applied);
    const snapshotSeqAtBase = snapshotSeq;
    const respond = (measureReport?: Record<string, unknown>) => {
      sendJson(req, res, 200, {
        ok: true,
        preview: true,
        baseRevision: state.revision,
        revision: preview.revision,
        snapshotSeq: snapshotSeqAtBase,
        actions: applied,
        count: applied.length,
        diff,
        ...(measureReport ? { measure: measureReport } : {}),
        mutated: false,
        broadcast: false,
        note: 'Preview only: nothing was applied, broadcast or written.',
      });
    };
    if (args.measure !== true) {
      respond();
      return;
    }
    const seed = typeof args.seed === 'number' && Number.isFinite(args.seed) ? args.seed : undefined;
    const normalizeLufs =
      typeof args.normalizeLufs === 'number' && Number.isFinite(args.normalizeLufs)
        ? args.normalizeLufs
        : undefined;
    const channelId = typeof args.channelId === 'string' ? args.channelId : undefined;
    const audio = args.audio === true;
    const measureOptions = { seed, normalizeLufs, channelId, audio };
    void withTimeout(
      Promise.all([
        measureProject(state.universal, { ...measureOptions, revision: state.revision }),
        measureProject(preview.universal, { ...measureOptions, revision: preview.revision }),
      ]),
      45_000,
      'Preview measure',
    )
      .then(([beforeReport, afterReport]) => {
        const before = measurementSummary(beforeReport);
        const after = measurementSummary(afterReport);
        respond({
          before,
          after,
          delta: measurePreviewDelta(before, after),
          audibility: afterReport.audio ?? null,
          deterministic: 'offline canonical render (same seed)',
        });
      })
      .catch((error: unknown) =>
        sendJson(req, res, 400, {
          ok: false,
          error: error instanceof Error ? error.message : 'Preview measure failed.',
        }),
      );
  });
}

/** POST /agent/revert — restore a bounded snapshot through SSE, enforcing current locks. */
function handleRevertPost(req: BridgeRequest, res: BridgeResponse): void {
  if (rateLimited('revert', 20, 60_000)) {
    sendJson(req, res, 429, { ok: false, error: 'Too many revert requests — wait a minute and retry.' });
    return;
  }
  readJson(req, res, (body) => {
    const args = isRecordLike(body) ? body : {};
    const toSeq = args.toSeq;
    if (typeof toSeq !== 'number' || !Number.isFinite(toSeq) || Math.floor(toSeq) !== toSeq) {
      sendJson(req, res, 400, {
        ok: false,
        error: 'revert needs an integer "toSeq" from the handbook/snapshot list.',
        available: snapshots.map((snap) => snap.seq),
      });
      return;
    }
    const target = snapshots.find((snap) => snap.seq === toSeq);
    if (!target) {
      sendJson(req, res, 404, {
        ok: false,
        error: `Unknown snapshot seq ${toSeq}. The bounded ring keeps the last ${SNAPSHOT_LIMIT} states.`,
        available: snapshots.map((snap) => snap.seq),
      });
      return;
    }
    const current = state.universal;
    const beforeJson = JSON.stringify(current);
    const targetJson = JSON.stringify(target.project);
    if (beforeJson === targetJson) {
      sendJson(req, res, 200, {
        ok: true,
        revertedTo: toSeq,
        unchanged: true,
        seq: snapshotSeq,
        revision: state.revision,
        title: state.project.title,
        listeners: clients.size,
        note: 'The open studio already matches this snapshot; nothing to restore.',
      });
      return;
    }
    const locks = studioLocks;
    const blockers: string[] = [];
    const trackIds = new Set([...current.tracks.map((track) => track.id), ...target.project.tracks.map((track) => track.id)]);
    for (const id of trackIds) {
      const fields = trackChangedFields(current, target.project, id);
      if (fields.length === 0) continue;
      if (locks?.tracks?.[id] === true) blockers.push(`track:${id}`);
      if (fields.includes('strip') && locks?.mix?.strips?.[id] === true) blockers.push(`strip:${id}`);
    }
    if (JSON.stringify(current.sections) !== JSON.stringify(target.project.sections) && locks?.arrangement === true) {
      blockers.push('arrangement');
    }
    if (
      JSON.stringify(current.master) !== JSON.stringify(target.project.master) &&
      locks?.macros &&
      Object.values(locks.macros).some(Boolean)
    ) {
      blockers.push('macros');
    }
    if (
      JSON.stringify(current.masterFx ?? null) !== JSON.stringify(target.project.masterFx ?? null) &&
      locks?.mix?.fx === true
    ) {
      blockers.push('mix.fx');
    }
    if (
      JSON.stringify(current.spatial ?? null) !== JSON.stringify(target.project.spatial ?? null) &&
      locks?.mix?.spatial === true
    ) {
      blockers.push('mix.spatial');
    }
    if (blockers.length > 0) {
      sendJson(req, res, 423, {
        ok: false,
        error: `Revert blocked by current locks: ${blockers.join(', ')}.`,
        blocked: blockers,
        revertedTo: null,
        revision: state.revision,
        listeners: clients.size,
      });
      return;
    }
    state.universal = cloneUniversal(target.project);
    state.project = projectToLegacy(state.universal);
    state.revision += 1;
    hasProjectSnapshot = true;
    lastProjectSyncAt = Date.now();
    const restored = recordSnapshot(`revert->${toSeq}`);
    broadcast('revert', {
      ok: true,
      toSeq,
      seq: restored.seq,
      revision: state.revision,
      at: restored.at,
    });
    broadcast('project', {
      project: state.universal,
      source: 'revert',
      toSeq,
      seq: restored.seq,
      revision: state.revision,
    });
    sendJson(req, res, 200, {
      ok: true,
      revertedTo: toSeq,
      seq: restored.seq,
      revision: state.revision,
      title: state.project.title,
      bpm: state.project.bpm,
      scale: state.project.scale,
      listeners: clients.size,
      project: state.universal,
      locks: studioLocks,
      note: 'Restored through SSE. Locks, tokens and DNA were not changed.',
    });
  });
}

/**
 * v3.6 — a file renamed on disk keeps its project id, so a delete that misses
 * the old path still finds the file. Only called when the path is gone.
 */
async function songFileWithId(dir: string, id: string): Promise<string | null> {
  try {
    for (const name of await readdir(dir)) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      const candidate = resolve(dir, name);
      try {
        const raw = JSON.parse(await readFile(candidate, 'utf8')) as { id?: unknown };
        if (raw.id === id) return candidate;
      } catch {
        // A broken file cannot be the one this id names.
      }
    }
  } catch {
    // No songs directory yet: there is nothing to find.
  }
  return null;
}

/** v3.6 — the studio posts its locks here, so GET /agent reports them. */
function handleLocksPost(req: BridgeRequest, res: BridgeResponse): void {
  readJson(req, res, (body) => {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      sendJson(req, res, 400, { ok: false, error: 'Expected a JSON object.' });
      return;
    }
    const record = body as { locks?: unknown; tracks?: unknown; arrangement?: unknown; macros?: unknown; mix?: unknown };
    const source = isRecordLike(record.locks) ? record.locks : record;
    const booleanRecord = (value: unknown): Record<string, boolean> | undefined => {
      if (!isRecordLike(value)) return undefined;
      const out: Record<string, boolean> = {};
      for (const [key, entry] of Object.entries(value)) {
        if (typeof entry === 'boolean') out[key] = entry;
      }
      return out;
    };
    const locks: BridgeLocks = {
      tracks: booleanRecord(source.tracks) ?? {},
      arrangement: source.arrangement === true,
    };
    const macros = booleanRecord(source.macros);
    if (macros) locks.macros = macros;
    if (isRecordLike(source.mix)) {
      locks.mix = {};
      const strips = booleanRecord(source.mix.strips);
      if (strips) locks.mix.strips = strips;
      if (typeof source.mix.fx === 'boolean') locks.mix.fx = source.mix.fx;
      if (typeof source.mix.spatial === 'boolean') locks.mix.spatial = source.mix.spatial;
    }
    studioLocks = locks;
    sendJson(req, res, 200, { ok: true, locks: studioLocks, listeners: clients.size });
  });
}

function handleDnaPost(req: BridgeRequest, res: BridgeResponse): void {
  readJson(req, res, (body) => {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      sendJson(req, res, 400, { ok: false, error: 'Expected a JSON object.' });
      return;
    }
    const record = body as Record<string, unknown>;
    const synced: string[] = [];
    if (record.dna !== undefined) {
      state.dna = normalizeDna(record.dna);
      synced.push('dna');
    }
    if (record.universal !== undefined || record.project !== undefined) {
      const universal = normalizeUniversalProject(record.universal ?? record.project);
      if (!universal) {
        sendJson(req, res, 400, { ok: false, error: 'project must include a "tracks" object.' });
        return;
      }
      state.universal = universal;
      state.project = projectToLegacy(universal);
      state.revision += 1;
      hasProjectSnapshot = true;
      lastProjectSyncAt = Date.now();
      recordSnapshot('sync');
      synced.push('project');
    }
    sendJson(req, res, 200, {
      ok: true,
      synced,
      dna: describeSonicDna(state.dna),
      bpm: state.project.bpm,
      scale: state.project.scale,
      listeners: clients.size,
    });
  });
}

/* ------------------------------------------------------------------ *
 * v3.7 — compose and load straight into the open studio
 * ------------------------------------------------------------------ */

const isRecordLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Compose a brief on the bridge and push the result to every open studio. */
function handleComposePost(req: BridgeRequest, res: BridgeResponse): void {
  readJson(req, res, (body) => {
    const args = isRecordLike(body) ? body : {};
    if (typeof args.out === 'string' && args.out.trim() !== '') {
      const check = checkWorkspaceSongPath(args.out, { writeToSongsOnly: true });
      if (!check.allowed) {
        sendJson(req, res, 403, { ok: false, error: 'Output path must stay inside the workspace.' });
        return;
      }
    }
    void composeTool(args)
      .then(async (result) => {
        if (typeof result.path === 'string') {
          const loaded = await loadSongFile(result.path);
          state.universal = loaded.project;
          state.project = projectToLegacy(loaded.project);
          state.revision += 1;
          hasProjectSnapshot = true;
          lastProjectSyncAt = Date.now();
          recordSnapshot('compose');
          broadcast('project', { project: loaded.project, path: loaded.path });
        }
        sendJson(req, res, 200, result);
      })
      .catch((error: unknown) =>
        sendJson(req, res, 400, {
          ok: false,
          error: error instanceof Error ? error.message : 'Compose failed.',
        }),
      );
  });
}

/** Load a saved song, or a posted schema-2 project, into the live studio. */
function handleLoadPost(req: BridgeRequest, res: BridgeResponse): void {
  readJson(req, res, (body) => {
    const payload = isRecordLike(body) ? body : {};
    const finish = (project: SessionState['universal'], source: string): void => {
      state.universal = project;
      state.project = projectToLegacy(project);
      state.revision += 1;
      hasProjectSnapshot = true;
      lastProjectSyncAt = Date.now();
      recordSnapshot(source);
      broadcast('project', { project, source });
      sendJson(req, res, 200, {
        ok: true,
        source,
        title: state.project.title,
        bpm: state.project.bpm,
        scale: state.project.scale,
        listeners: clients.size,
        channels: describeChannels(project),
      });
    };

    const song = typeof payload.song === 'string' ? payload.song : undefined;
    if (song) {
      const check = checkWorkspaceSongPath(song);
      if (!check.allowed) {
        sendJson(req, res, 403, { ok: false, error: 'Song path must stay inside the workspace.' });
        return;
      }
      void loadSongFile(check.resolved)
        .then((loaded) => finish(loaded.project, loaded.path))
        .catch((error: unknown) =>
          sendJson(req, res, 404, {
            ok: false,
            error: error instanceof Error ? error.message : 'Song could not be loaded.',
          }),
        );
      return;
    }

    const project = normalizeUniversalProject(payload.project ?? payload.universal);
    if (!project) {
      sendJson(req, res, 400, {
        ok: false,
        error: 'load needs a "song" path or a schema-2 "project" with a tracks array.',
      });
      return;
    }
    finish(project, 'posted');
  });
}

export function handleBridge(req: BridgeRequest, res: BridgeResponse): void {
  const method = (req.method ?? 'GET').toUpperCase();
  const url = new URL(req.url ?? '/', 'http://localhost:4400');
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (method === 'OPTIONS') {
    sendJson(req, res, 204, null);
    return;
  }

  if (method === 'GET' && path === '/security') {
    sendJson(req, res, 200, { ok: true, ...describeBridgeSecurity('vite', process.env) });
    return;
  }

  const token = process.env.PULSEDECK_TOKEN;
  if (token && !isAuthorizedRequest(req, token)) {
    sendJson(req, res, 401, { ok: false, error: 'A valid x-pulsedeck-token header is required.' });
    return;
  }

  if (method === 'GET' && path === '/') {
    sendJson(req, res, 200, buildHandbook());
    return;
  }

  if (method === 'GET' && path === '/instruments') {
    sendJson(req, res, 200, {
      ok: true,
      version: '2.0.0',
      summary: catalogSummary(),
      instruments: INSTRUMENT_CATALOG.map((instrument) => ({
        instrumentId: instrument.instrumentId,
        name: instrument.name,
        category: instrument.category,
        role: instrument.role,
        genres: instrument.genres,
        backend: instrument.backend,
        soundfont: instrument.soundfont,
        noteRange: instrument.noteRange,
        description: instrument.description,
      })),
    });
    return;
  }

  if (method === 'GET' && path === '/ensembles') {
    sendJson(req, res, 200, {
      ok: true,
      version: '2.0.0',
      ensembles: ENSEMBLE_IDS.map((id) => {
        const ensemble = GENRE_ENSEMBLES[id];
        return {
          ensembleId: ensemble.id,
          name: ensemble.name,
          genre: ensemble.genre,
          tagline: ensemble.tagline,
          bpm: ensemble.bpm,
          timeSignature: ensemble.timeSignature,
          swing: ensemble.swing,
          acoustics: ensemble.acoustics,
          tracks: ensemble.tracks.map((track) => ({
            name: track.name,
            instrumentId: track.instrumentId,
            role: track.role,
            notes: track.notes.length,
          })),
          sections: ensemble.sections,
        };
      }),
    });
    return;
  }

  if (method === 'GET' && path === '/styles') {
    sendJson(req, res, 200, {
      ok: true,
      toolchain: '2.1.0',
      styles: ENSEMBLE_IDS.map((id) => {
        const ensemble = GENRE_ENSEMBLES[id];
        return {
          style: ensemble.id,
          name: ensemble.name,
          genre: ensemble.genre,
          tagline: ensemble.tagline,
          bpm: ensemble.bpm,
          timeSignature: ensemble.timeSignature,
          swing: ensemble.swing,
          scale: ensemble.scale,
          acoustics: ensemble.acoustics,
          instruments: ensemble.tracks.map((track) => track.instrumentId),
          sections: ensemble.sections.map((section) => ({
            name: section.name,
            bars: section.bars,
          })),
        };
      }),
      scales: SCALE_IDS.map((id) => ({
        id,
        label: SCALES[id].label,
        root: SCALES[id].rootLabel,
      })),
      personas: PERSONA_IDS,
      meters: ['4/4', '3/4', '6/8'],
      moods: ['dark', 'warm', 'bright', 'energetic', 'calm'],
    });
    return;
  }

  if (method === 'GET' && path === '/mix') {
    if (!state.universal) {
      sendJson(req, res, 404, { ok: false, error: 'No open studio has synced a project yet.' });
      return;
    }
    sendJson(req, res, 200, { ok: true, mix: mixInfoFor(state.universal) });
    return;
  }

  if (method === 'GET' && path === '/song') {
    sendJson(req, res, 200, {
      ok: true,
      song: state.universal,
      title: state.project.title,
      bpm: state.project.bpm,
      scale: state.project.scale,
      channels: describeChannels(state.universal),
    });
    return;
  }

  if (method === 'GET' && path === '/stream') {
    openStream(req, res);
    return;
  }

  if (method === 'GET' && path === '/meters') {
    sendJson(req, res, 200, {
      ok: true,
      transport: 'websocket',
      wsPath: METER_WS_PATH,
      frameMs: 250,
      snapshot: currentMeterSnapshot(state.universal, state.revision),
    });
    return;
  }

  if (method === 'POST' && path === '/meters') {
    readJson(req, res, (body) => {
      const snapshot = publishMeters(body, state.universal, state.revision);
      sendJson(req, res, 200, { ok: true, snapshot });
    });
    return;
  }

  if (method === 'POST' && path === '/action') {
    handleActionPost(req, res);
    return;
  }

  if (method === 'POST' && path === '/measure') {
    handleMeasurePost(req, res);
    return;
  }

  if (method === 'POST' && path === '/preview') {
    handlePreviewPost(req, res);
    return;
  }

  if (method === 'POST' && path === '/revert') {
    handleRevertPost(req, res);
    return;
  }

  if (method === 'POST' && path === '/dna') {
    handleDnaPost(req, res);
    return;
  }

  if (method === 'POST' && path === '/locks') {
    handleLocksPost(req, res);
    return;
  }

  if (method === 'POST' && path === '/compose') {
    handleComposePost(req, res);
    return;
  }

  if (method === 'POST' && path === '/load') {
    handleLoadPost(req, res);
    return;
  }

  sendJson(req, res, 404, {
    ok: false,
    error: `Unknown bridge route ${method} ${path}`,
    routes: [
      'GET /agent',
      'GET /agent/instruments',
      'GET /agent/ensembles',
      'GET /agent/styles',
      'GET /agent/song',
      'GET /agent/mix',
      'GET /agent/security',
      'GET /agent/stream',
      'GET /agent/meters',
      'POST /agent/meters',
      'WS /agent/meters',
      'POST /agent/action',
      'POST /agent/dna',
      'POST /agent/locks',
      'POST /agent/measure',
      'POST /agent/preview',
      'POST /agent/revert',
      'POST /agent/compose',
      'POST /agent/load',
      'GET /api/library',
      'POST /api/library',
      'DELETE /api/library',
    ],
  });
}

/* ------------------------------------------------------------------ *
 * Disk library sync (v3.4)
 * ------------------------------------------------------------------ *
 * The browser library lives in IndexedDB; `.pulsedeck/songs/*.json` is what
 * the CLI and MCP tools read. These two routes are the bridge between them.
 */

export function handleLibrary(req: BridgeRequest, res: BridgeResponse): void {
  const method = (req.method ?? 'GET').toUpperCase();
  const url = new URL(req.url ?? '/', 'http://localhost:4400');

  if (method === 'OPTIONS') {
    sendJson(req, res, 204, null);
    return;
  }

  const token = process.env.PULSEDECK_TOKEN;
  if (token && !isAuthorizedRequest(req, token, false)) {
    sendJson(req, res, 401, { ok: false, error: 'A valid x-pulsedeck-token header is required.' });
    return;
  }

  if (method === 'GET') {
    const full = url.searchParams.get('full') === '1';
    void listSongFiles()
      .then(async (songs) => {
        if (!full) {
          sendJson(req, res, 200, { ok: true, home: songsDir(), songs });
          return;
        }
        const entries = await Promise.all(
          songs.map(async (meta) => {
            try {
              const loaded = await loadSongFile(meta.path);
              return { ...meta, project: loaded.project };
            } catch {
              return meta;
            }
          }),
        );
        sendJson(req, res, 200, { ok: true, home: songsDir(), songs: entries });
      })
      .catch((error: unknown) =>
        sendJson(req, res, 500, {
          ok: false,
          error: error instanceof Error ? error.message : 'Could not read the disk library.',
        }),
      );
    return;
  }

  if (method === 'POST') {
    readJson(
      req,
      res,
      (body) => {
        const record = (body ?? {}) as { projects?: unknown };
        if (!Array.isArray(record.projects)) {
          sendJson(req, res, 400, { ok: false, error: 'Send {"projects": [...]} to sync the library.' });
          return;
        }
        if (record.projects.length > 200) {
          sendJson(req, res, 400, { ok: false, error: 'A library sync is limited to 200 projects.' });
          return;
        }

        void (async () => {
          const written: Array<{ id: string | null; path: string; title: string }> = [];
          const skipped: Array<{ name: string; reason: string }> = [];

          for (const raw of record.projects as unknown[]) {
            const entry = (raw ?? {}) as Record<string, unknown>;
            const name = typeof entry.name === 'string' ? entry.name : 'project';
            try {
              const document = entry.universal ?? entry.project;
              if (!document) throw new Error('No project document.');
              const project = migrateProject(document, {
                persona: entry.persona as PersonaId | undefined,
                source: 'library-sync',
              }).project;
              const persona = (entry.persona as PersonaId | undefined) ?? project.metadata.persona;
              // A row that came from disk writes back to its own file; every
              // other entry gets the songs directory. Both must stay inside it:
              // a bridge request must never write elsewhere on the filesystem.
              const dir = songsDir();
              const target = resolve(
                typeof entry.diskPath === 'string' && entry.diskPath.trim() !== ''
                  ? entry.diskPath
                  : songPath(name),
              );
              if (!isInsideDir(target, dir)) {
                throw new Error('Project path must stay inside .pulsedeck/songs.');
              }
              const entryId =
                typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id.trim() : null;
              const saved = await saveSongFile(project, {
                path: target,
                id: entryId ?? undefined,
                persona,
              });
              written.push({
                id: entryId,
                path: saved.path,
                title: project.title,
              });
            } catch (error) {
              skipped.push({
                name,
                reason: error instanceof Error ? error.message : 'Could not save the project.',
              });
            }
          }

          sendJson(req, res, 200, { ok: true, home: songsDir(), written, skipped });
        })();
      },
      2_000_000,
    );
    return;
  }

  // v3.5 — a deleted browser row must not come back on the next sync, so the
  // disk file behind it is removed too. Only `.pulsedeck/songs` is writable.
  if (method === 'DELETE') {
    const target = url.searchParams.get('path');
    if (!target) {
      sendJson(req, res, 400, { ok: false, error: 'Send ?path=<song file> to remove a song file.' });
      return;
    }
    void (async () => {
      const dir = songsDir();
      const file = resolve(target);
      if (!isInsideDir(file, dir)) {
        sendJson(req, res, 403, { ok: false, error: 'Project path must stay inside .pulsedeck/songs.' });
        return;
      }
      try {
        await unlink(file);
        sendJson(req, res, 200, { ok: true, removed: file });
        return;
      } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') {
          sendJson(req, res, 500, {
            ok: false,
            error: error instanceof Error ? error.message : 'Could not remove the song file.',
          });
          return;
        }
      }
      // The old path is gone; a renamed file is found by its project id.
      const id = url.searchParams.get('id');
      const renamed = id ? await songFileWithId(dir, id) : null;
      if (renamed) {
        await unlink(renamed).catch(() => undefined);
        sendJson(req, res, 200, { ok: true, removed: renamed });
        return;
      }
      // Already gone is the result the caller wanted.
      sendJson(req, res, 200, { ok: true, removed: file, missing: true });
    })();
    return;
  }

  sendJson(req, res, 405, { ok: false, error: `Method ${method} is not allowed on /api/library.` });
}

/* ------------------------------------------------------------------ *
 * Vite plugin
 * ------------------------------------------------------------------ */

/** Dev/preview parity with `npm run serve`: the Bridge panel reads both. */
function handleSecurityFacts(req: BridgeRequest, res: BridgeResponse): void {
  const info = describeBridgeSecurity('vite', process.env);
  const requestAuthorized = isAuthorizedRequest(req, process.env.PULSEDECK_TOKEN, false);
  sendJson(req, res, 200, {
    ok: true,
    ...info,
    authDiagnostics: {
      tokenRequired: info.tokenRequired,
      requestAuthorized,
      refusedWithoutToken: info.tokenRequired && !requestAuthorized,
    },
  });
}

function handleSongsRoute(req: BridgeRequest, res: BridgeResponse): void {
  if ((req.method ?? 'GET').toUpperCase() === 'OPTIONS') {
    sendJson(req, res, 204, null);
    return;
  }
  const token = process.env.PULSEDECK_TOKEN;
  if (token && !isAuthorizedRequest(req, token, false)) {
    sendJson(req, res, 401, { ok: false, error: 'A valid x-pulsedeck-token header is required.' });
    return;
  }
  if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
    sendJson(req, res, 405, { ok: false, error: 'Use GET /api/songs.' });
    return;
  }
  void listSongFiles()
    .then((songs) => sendJson(req, res, 200, { ok: true, songs }))
    .catch((error: unknown) =>
      sendJson(req, res, 500, {
        ok: false,
        error: error instanceof Error ? error.message : 'Could not list songs.',
      }),
    );
}

function mountApiRoutes(server: {
  middlewares: { use(path: string, fn: (req: unknown, res: unknown) => void): void };
}): void {
  const mount = (path: string, handler: (req: BridgeRequest, res: BridgeResponse) => void) => {
    server.middlewares.use(path, (req: unknown, res: unknown) => {
      handler(req as BridgeRequest, res as BridgeResponse);
    });
  };
  mount('/agent', handleBridge);
  mount('/api/library', handleLibrary);
  // v3.6 — BridgeWorkspace fetches these in dev; without them Vite served HTML.
  mount('/api/security', handleSecurityFacts);
  mount('/api/songs', handleSongsRoute);
}

export function agentBridge(): Plugin {
  return {
    name: 'pulsedeck-agent-bridge',
    configureServer(server) {
      mountApiRoutes(server);
      attachMeterWebSocket((server as unknown as { httpServer?: unknown }).httpServer);
    },
    configurePreviewServer(server) {
      mountApiRoutes(server);
      attachMeterWebSocket((server as unknown as { httpServer?: unknown }).httpServer);
    },
  };
}
