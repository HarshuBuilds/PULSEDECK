/**
 * PulseDeck v3.18 — live meter stream (Phase 10 optional).
 *
 * The browser studio posts live analyser levels to `POST /agent/meters`.
 * External controllers can read the latest snapshot with `GET /agent/meters`
 * or subscribe to `ws://localhost:4400/agent/meters` (RFC 6455, no
 * dependencies) for a JSON frame every 250 ms. Token auth follows the bridge:
 * `PULSEDECK_TOKEN` via `x-pulsedeck-token` header or `?token=`.
 */

import { createHash } from 'node:crypto';
import type { UniversalProject } from '../src/types/universal';

export interface MeterChannel {
  id: string;
  name: string;
  levelDb: number;
  volume?: number;
  pan?: number;
}

export interface MeterSnapshot {
  at: number;
  revision: number;
  source: 'studio' | 'derived';
  playing: boolean;
  masterPeak: number;
  masterLufs: number | null;
  bpm: number;
  bar: number;
  section: string | null;
  channels: MeterChannel[];
  tracks: Record<string, { levelDb: number }>;
}

export const METER_WS_PATH = '/agent/meters';
export const METER_FRAME_MS = 250;

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const clampDb = (value: unknown): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return -100;
  return Math.round(clamp(n, -100, 12) * 10) / 10;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

let latest: MeterSnapshot | null = null;
let provider: (() => MeterSnapshot) | null = null;

/** Register the bridge state provider used by WebSocket pushes. */
export function registerMeterProvider(fn: () => MeterSnapshot): void {
  provider = fn;
}

/** Deterministic fallback when the studio has not posted live meters yet. */
export function deriveMeterSnapshot(project: UniversalProject, revision: number): MeterSnapshot {
  const channels: MeterChannel[] = project.tracks.slice(0, 64).map((track) => ({
    id: track.id,
    name: track.name,
    levelDb: -100,
    volume: track.volume,
    pan: track.pan,
  }));
  const tracks: Record<string, { levelDb: number }> = {
    drums: { levelDb: -100 },
    bass808: { levelDb: -100 },
    hook: { levelDb: -100 },
    pad: { levelDb: -100 },
  };
  return {
    at: Date.now(),
    revision,
    source: 'derived',
    playing: false,
    masterPeak: 0,
    masterLufs: null,
    bpm: project.musical.bpm,
    bar: 0,
    section: null,
    channels,
    tracks,
  };
}

/** Normalise a browser-posted meter payload into a bounded snapshot. */
export function publishMeters(
  payload: unknown,
  project: UniversalProject,
  revision: number,
): MeterSnapshot {
  const raw = isRecord(payload) && isRecord(payload.meters) ? payload.meters : isRecord(payload) ? payload : {};
  const channels: MeterChannel[] = [];
  if (Array.isArray(raw.channels)) {
    for (const entry of raw.channels.slice(0, 64)) {
      if (!isRecord(entry)) continue;
      const id = typeof entry.id === 'string' ? entry.id.slice(0, 64) : '';
      if (!id) continue;
      channels.push({
        id,
        name: typeof entry.name === 'string' ? entry.name.slice(0, 40) : id,
        levelDb: clampDb(entry.levelDb),
        ...(typeof entry.volume === 'number' ? { volume: clamp(entry.volume, 0, 1.5) } : {}),
        ...(typeof entry.pan === 'number' ? { pan: clamp(entry.pan, -1, 1) } : {}),
      });
    }
  }
  if (channels.length === 0) {
    for (const track of project.tracks.slice(0, 64)) {
      channels.push({ id: track.id, name: track.name, levelDb: -100, volume: track.volume, pan: track.pan });
    }
  }
  const tracks: Record<string, { levelDb: number }> = {};
  if (isRecord(raw.tracks)) {
    for (const key of ['drums', 'bass808', 'hook', 'pad']) {
      const entry = raw.tracks[key];
      if (isRecord(entry)) tracks[key] = { levelDb: clampDb(entry.levelDb) };
    }
  }
  if (Object.keys(tracks).length === 0) {
    for (const key of ['drums', 'bass808', 'hook', 'pad']) tracks[key] = { levelDb: -100 };
  }
  const lufsRaw = raw.masterLufs;
  const masterLufs =
    typeof lufsRaw === 'number' && Number.isFinite(lufsRaw) ? Math.round(clamp(lufsRaw, -60, 0) * 10) / 10 : null;
  latest = {
    at: Date.now(),
    revision,
    source: 'studio',
    playing: raw.playing === true,
    masterPeak: clamp(Number(raw.masterPeak) || 0, 0, 2),
    masterLufs,
    bpm: clamp(Number(raw.bpm) || project.musical.bpm, 30, 300),
    bar: Math.max(0, Math.round(Number(raw.bar) || 0)),
    section: typeof raw.section === 'string' ? raw.section.slice(0, 48) : null,
    channels,
    tracks,
  };
  return latest;
}

export function currentMeterSnapshot(project: UniversalProject, revision: number): MeterSnapshot {
  if (latest) return latest;
  return deriveMeterSnapshot(project, revision);
}

/* ------------------------------------------------------------------ *
 * Minimal RFC 6455 server for meter pushes
 * ------------------------------------------------------------------ */

interface MeterSocket {
  write(chunk: string | Uint8Array): unknown;
  end?(chunk?: string | Uint8Array): unknown;
  destroy?(): void;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  setNoDelay?(value: boolean): unknown;
}

interface MeterUpgradeReq {
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const sockets = new Set<MeterSocket>();
let pushTimer: ReturnType<typeof setInterval> | null = null;

export function websocketAccept(key: string): string {
  return createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
}

/** Encode one unmasked server text frame (handles 7-bit, 16-bit and 64-bit lengths). */
export function encodeWebSocketFrame(text: string): Uint8Array {
  const payload = Buffer.from(text, 'utf8');
  const length = payload.length;
  let header: Buffer;
  if (length < 126) {
    header = Buffer.from([0x81, length]);
  } else if (length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeUInt32BE(Math.floor(length / 0x100000000), 2);
    header.writeUInt32BE(length >>> 0, 6);
  }
  return new Uint8Array(Buffer.concat([header, payload]));
}

function headerValue(headers: MeterUpgradeReq['headers'], name: string): string | undefined {
  const found = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
  if (!found) return undefined;
  return Array.isArray(found[1]) ? found[1][0] : found[1];
}

function rejectUpgrade(socket: MeterSocket, status: string): void {
  try {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.end?.();
    socket.destroy?.();
  } catch {
    // Socket already gone.
  }
}

function snapshotFrame(): Uint8Array {
  let snapshot: MeterSnapshot | null = null;
  if (provider) {
    try {
      snapshot = provider();
    } catch {
      snapshot = null;
    }
  }
  if (!snapshot) snapshot = latest;
  const payload = snapshot ?? {
    at: Date.now(),
    revision: 0,
    source: 'derived',
    playing: false,
    masterPeak: 0,
    masterLufs: null,
    bpm: 120,
    bar: 0,
    section: null,
    channels: [],
    tracks: {},
  };
  return encodeWebSocketFrame(JSON.stringify({ type: 'meters', ...payload }));
}

function broadcastMeters(): void {
  if (sockets.size === 0) return;
  const frame = snapshotFrame();
  for (const socket of [...sockets]) {
    try {
      socket.write(frame);
    } catch {
      sockets.delete(socket);
    }
  }
  if (sockets.size === 0 && pushTimer) {
    clearInterval(pushTimer);
    pushTimer = null;
  }
}

function ensureTimer(): void {
  if (pushTimer) return;
  pushTimer = setInterval(broadcastMeters, METER_FRAME_MS);
  (pushTimer as unknown as { unref?: () => void }).unref?.();
}

/**
 * Handle an HTTP Upgrade request for `/agent/meters`. Returns true when this
 * handler owns the socket (path matched), false to let other upgrade handlers run.
 */
export function handleMeterUpgrade(req: MeterUpgradeReq, socket: MeterSocket): boolean {
  let url: URL;
  try {
    url = new URL(req.url ?? '/', 'http://localhost:4400');
  } catch {
    return false;
  }
  if (url.pathname.replace(/\/+$/, '') !== METER_WS_PATH) return false;
  const token = process.env.PULSEDECK_TOKEN?.trim();
  if (token) {
    const supplied =
      headerValue(req.headers, 'x-pulsedeck-token')?.trim() ?? url.searchParams.get('token')?.trim();
    if (supplied !== token) {
      rejectUpgrade(socket, '401 Unauthorized');
      return true;
    }
  }
  const key = headerValue(req.headers, 'sec-websocket-key')?.trim();
  const upgrade = headerValue(req.headers, 'upgrade')?.toLowerCase();
  if (!key || upgrade !== 'websocket') {
    rejectUpgrade(socket, '400 Bad Request');
    return true;
  }
  try {
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${websocketAccept(key)}`,
        '',
        '',
      ].join('\r\n'),
    );
    socket.setNoDelay?.(true);
    sockets.add(socket);
    // Send one frame immediately so controllers see data without waiting.
    socket.write(snapshotFrame());
    ensureTimer();
    const cleanup = (): void => {
      sockets.delete(socket);
      if (sockets.size === 0 && pushTimer) {
        clearInterval(pushTimer);
        pushTimer = null;
      }
    };
    socket.on?.('close', cleanup);
    socket.on?.('error', cleanup);
    socket.on?.('end', cleanup);
  } catch {
    sockets.delete(socket);
  }
  return true;
}

/** Attach the meter upgrade handler to a Node HTTP server (Vite or standalone). */
export function attachMeterWebSocket(httpServer: unknown): void {
  const server = httpServer as
    | {
        on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
        __pulsedeckMeterWs?: boolean;
      }
    | null
    | undefined;
  if (!server || typeof server.on !== 'function' || server.__pulsedeckMeterWs) return;
  server.__pulsedeckMeterWs = true;
  server.on('upgrade', (req: unknown, socket: unknown) => {
    handleMeterUpgrade(req as MeterUpgradeReq, socket as MeterSocket);
  });
}

export function meterSocketCount(): number {
  return sockets.size;
}

/** Close all meter sockets and timers (tests / shutdown). */
export function stopMeterStream(): void {
  if (pushTimer) {
    clearInterval(pushTimer);
    pushTimer = null;
  }
  for (const socket of [...sockets]) {
    try {
      socket.end?.();
      socket.destroy?.();
    } catch {
      // Already gone.
    }
  }
  sockets.clear();
}

/** Test helper: reset stored meter state. */
export function resetMeterStreamState(): void {
  latest = null;
}
