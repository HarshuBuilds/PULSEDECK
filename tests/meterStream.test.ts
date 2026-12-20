/**
 * PulseDeck — Phase 10 optional: live meter snapshot normalization and the
 * dependency-free WebSocket meter stream (`/agent/meters`).
 */

import { EventEmitter } from 'node:events';
import { handleBridge } from '../server/agentBridge';
import {
  currentMeterSnapshot,
  deriveMeterSnapshot,
  encodeWebSocketFrame,
  handleMeterUpgrade,
  meterSocketCount,
  publishMeters,
  resetMeterStreamState,
  stopMeterStream,
  websocketAccept,
} from '../server/meterStream';
import { PROJECT_SCHEMA_VERSION, type UniversalProject } from '../src/types/universal';
import { equal, ok as okRaw, run, test } from './harness';

const eq = <T,>(actual: T, expected: T, message = 'values are equal'): void =>
  equal(actual, expected, message);
const ok = (value: unknown, message = 'expected a truthy value'): void => okRaw(value, message);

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

function minimalProject(): UniversalProject {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: 'meter-test',
    title: 'Meter Test',
    metadata: { persona: 'club', tags: [], notes: '' },
    musical: { bpm: 126, key: 'C', scale: 'minor', timeSignature: '4/4', swing: 0 },
    tracks: [
      { id: 'ch-1', name: 'Lead', volume: 0.8, pan: 0.1 },
      { id: 'ch-2', name: 'Bass', volume: 0.9, pan: 0 },
    ],
  } as unknown as UniversalProject;
}

test('[METERS] publishMeters normalizes, clamps and derives fallback snapshots', () => {
  resetMeterStreamState();
  const project = minimalProject();
  const derived = deriveMeterSnapshot(project, 4);
  eq(derived.source, 'derived');
  eq(derived.revision, 4);
  eq(derived.channels.length, 2);
  eq(derived.channels[0]!.levelDb, -100);
  eq(currentMeterSnapshot(project, 4).source, 'derived');

  const published = publishMeters(
    {
      meters: {
        playing: true,
        masterPeak: 5,
        masterLufs: -9.44,
        bpm: 999,
        bar: 3.4,
        section: 'Drop',
        channels: [
          { id: 'ch-1', name: 'Lead', levelDb: -8.26, volume: 2, pan: -3 },
          { id: '', name: 'ignored', levelDb: 0 },
          { id: 'ch-2', name: 'Bass', levelDb: 200 },
        ],
        tracks: { drums: { levelDb: -4.44 }, bass808: { levelDb: -12 }, hook: { levelDb: -30 }, pad: { levelDb: -99 } },
      },
    },
    project,
    9,
  );
  eq(published.source, 'studio');
  eq(published.revision, 9);
  eq(published.playing, true);
  eq(published.masterPeak, 2);
  eq(published.masterLufs, -9.4);
  eq(published.bpm, 300);
  eq(published.bar, 3);
  eq(published.section, 'Drop');
  eq(published.channels.length, 2);
  eq(published.channels[0]!.levelDb, -8.3);
  eq(published.channels[0]!.volume, 1.5);
  eq(published.channels[0]!.pan, -1);
  eq(published.channels[1]!.levelDb, 12);
  eq(published.tracks.drums!.levelDb, -4.4);
  eq(currentMeterSnapshot(project, 99).masterLufs, -9.4);
});

test('[METERS] RFC 6455 accept key and server frame encoder match the spec', () => {
  eq(websocketAccept('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  const small = encodeWebSocketFrame('hi');
  eq(small[0], 0x81);
  eq(small[1], 2);
  eq(Buffer.from(small.subarray(2)).toString('utf8'), 'hi');
  const mediumText = 'x'.repeat(300);
  const medium = encodeWebSocketFrame(mediumText);
  eq(medium[0], 0x81);
  eq(medium[1], 126);
  eq(Buffer.from(medium.subarray(2, 4)).readUInt16BE(0), 300);
  eq(Buffer.from(medium.subarray(4)).toString('utf8'), mediumText);
  const large = encodeWebSocketFrame('y'.repeat(70000));
  eq(large[1], 127);
  eq(Buffer.from(large.subarray(2, 6)).readUInt32BE(0), 0);
  eq(Buffer.from(large.subarray(6, 10)).readUInt32BE(0), 70000);
  eq(large.length, 10 + 70000);
});

test('[METERS] upgrade handshake streams JSON frames, rejects bad auth/path, cleans up', () => {
  resetMeterStreamState();
  publishMeters({ meters: { playing: true, masterPeak: 0.5, channels: [] } }, minimalProject(), 2);

  const writes: Array<string | Uint8Array> = [];
  const events = new EventEmitter();
  const socket = {
    write(chunk: string | Uint8Array) {
      writes.push(chunk);
      return true;
    },
    end() {},
    destroy() {},
    on(event: string, listener: (...args: unknown[]) => void) {
      events.on(event, listener);
    },
    setNoDelay() {},
  };

  eq(handleMeterUpgrade({ url: '/other', headers: {} }, socket), false);
  eq(meterSocketCount(), 0);

  const handled = handleMeterUpgrade(
    {
      url: '/agent/meters',
      headers: { upgrade: 'websocket', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' },
    },
    socket,
  );
  eq(handled, true);
  eq(meterSocketCount(), 1);
  const handshake = writes[0];
  ok(typeof handshake === 'string' && handshake.includes('101 Switching Protocols'));
  ok(typeof handshake === 'string' && handshake.includes('s3pPLMBiTxaQ9kYGzzhZRbK+xOo='));
  const frame = writes[1];
  ok(frame instanceof Uint8Array && frame[0] === 0x81);
  let offset = 2;
  if (frame instanceof Uint8Array) {
    if (frame[1] === 126) offset = 4;
    else if (frame[1] === 127) offset = 10;
  }
  const frameBytes = frame as Uint8Array;
  const payload = JSON.parse(Buffer.from(frameBytes.subarray(offset)).toString('utf8')) as Record<string, unknown>;
  eq(payload.type, 'meters');
  eq(payload.playing, true);
  eq(payload.revision, 2);

  const oldToken = process.env.PULSEDECK_TOKEN;
  process.env.PULSEDECK_TOKEN = 'secret-meter-token';
  const rejectedWrites: Array<string | Uint8Array> = [];
  const rejected = handleMeterUpgrade(
    { url: '/agent/meters', headers: { upgrade: 'websocket', 'sec-websocket-key': 'abc' } },
    { ...socket, write: (chunk: string | Uint8Array) => rejectedWrites.push(chunk) },
  );
  eq(rejected, true);
  ok(typeof rejectedWrites[0] === 'string' && rejectedWrites[0].includes('401 Unauthorized'));
  const acceptedWrites: Array<string | Uint8Array> = [];
  handleMeterUpgrade(
    {
      url: '/agent/meters?token=secret-meter-token',
      headers: { upgrade: 'websocket', 'sec-websocket-key': 'abc' },
    },
    { ...socket, write: (chunk: string | Uint8Array) => acceptedWrites.push(chunk) },
  );
  ok(typeof acceptedWrites[0] === 'string' && acceptedWrites[0].includes('101 Switching Protocols'));
  if (oldToken === undefined) delete process.env.PULSEDECK_TOKEN;
  else process.env.PULSEDECK_TOKEN = oldToken;

  events.emit('close');
  eq(meterSocketCount(), 0, 'close event cleans up the socket');
  stopMeterStream();
  eq(meterSocketCount(), 0);
});

test('[METERS] bridge GET/POST /agent/meters round-trips snapshots', async () => {
  resetMeterStreamState();
  const posted = await invokeBridge('POST', '/meters', [
    Buffer.from(
      JSON.stringify({
        meters: {
          playing: true,
          masterPeak: 0.42,
          masterLufs: -11.2,
          bar: 2,
          section: 'Chorus',
          channels: [{ id: 'ch-1', name: 'Lead', levelDb: -7.5 }],
          tracks: { drums: { levelDb: -6 }, bass808: { levelDb: -9 }, hook: { levelDb: -14 }, pad: { levelDb: -22 } },
        },
      }),
      'utf8',
    ),
  ]);
  eq(posted.statusCode, 200);
  const postJson = JSON.parse(posted.body) as { ok: boolean; snapshot: { masterPeak: number; channels: unknown[] } };
  eq(postJson.ok, true);
  eq(postJson.snapshot.masterPeak, 0.42);
  eq(postJson.snapshot.channels.length, 1);

  const got = await invokeBridge('GET', '/meters');
  eq(got.statusCode, 200);
  const getJson = JSON.parse(got.body) as {
    ok: boolean;
    transport: string;
    wsPath: string;
    frameMs: number;
    snapshot: { masterLufs: number | null; section: string };
  };
  eq(getJson.ok, true);
  eq(getJson.transport, 'websocket');
  eq(getJson.wsPath, '/agent/meters');
  eq(getJson.frameMs, 250);
  eq(getJson.snapshot.masterLufs, -11.2);
  eq(getJson.snapshot.section, 'Chorus');
});

void run();
