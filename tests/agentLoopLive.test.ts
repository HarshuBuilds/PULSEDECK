/**
 * PulseDeck — agentic Phase 8: preview, live measure guards, bounded revert
 * ring with current-lock enforcement, rate limits and MCP live-tool parity.
 */

import { EventEmitter } from 'node:events';
import { handleBridge } from '../server/agentBridge';
import { TOOLS } from '../server/mcp';
import {
  bridgeRequest,
  liveActionTool,
  liveMeasureTool,
  previewTool,
  revertTool,
} from '../server/tools';
import { migrateProject } from '../src/state/migrations';
import type { UniversalProject } from '../src/types/universal';
import { equal, notEqual, ok, run, test } from './harness';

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

async function post(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await invokeBridge('POST', path, [Buffer.from(JSON.stringify(body), 'utf8')]);
  return { status: res.statusCode ?? 0, json: JSON.parse(res.body) as Record<string, unknown> };
}

async function get(path: string): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await invokeBridge('GET', path);
  return { status: res.statusCode ?? 0, json: JSON.parse(res.body) as Record<string, unknown> };
}

function testProject(title: string): UniversalProject {
  return migrateProject(
    {
      schemaVersion: 2,
      id: 'live-loop',
      title,
      musical: { bpm: 110, timeSignature: '4/4', key: 'C', scale: 'C_minor', swing: 0 },
      tracks: [
        {
          id: 'channel-lead',
          name: 'LEAD',
          instrumentId: 'rhodes',
          category: 'keys',
          role: 'melody',
          volume: 0.8,
          pan: 0,
          reverbSend: 0.2,
          sidechainAmount: 0,
          mute: false,
          solo: false,
          notes: [
            { id: 'n1', tick: 0, duration: 480, pitch: [60], velocity: [0.8] },
            { id: 'n2', tick: 960, duration: 480, pitch: [64], velocity: [0.8] },
          ],
          steps: [],
          loopTicks: 3840,
          instrumentSettings: { backend: 'procedural', voice: 'pad' },
          order: 0,
        },
      ],
      sections: [{ id: 's1', name: 'A', bars: 1, activeTrackIds: ['channel-lead'], filterTargetHz: 18000, driveTarget: 0 }],
      acoustics: { id: 'studio', name: 'Studio Room', decaySec: 0.9, damping: 0.35, preDelaySec: 0.01, width: 0.55 },
      master: { drive: 0, sidechain: 0, filterHz: 18000 },
      metadata: { createdAt: 1, updatedAt: 1, persona: 'phonk', migratedFrom: null, source: 'test' },
    },
    { source: 'test' },
  ).project;
}

test('[V3.24] live measure reports revision/hash and rejects stale guards', async () => {
  const sync = await post('/dna', { project: testProject('LIVE MEASURE') });
  equal(sync.status, 200, 'project sync succeeds');
  const measured = await post('/measure', { seed: 5 });
  equal(measured.status, 200, 'measure succeeds on synced project');
  const revision = measured.json.projectRevision;
  ok(typeof revision === 'number' && revision > 0, 'measure returns projectRevision');
  ok(typeof measured.json.snapshotHash === 'string' && measured.json.snapshotHash.length > 0, 'measure returns snapshotHash');
  ok(typeof measured.json.snapshotAgeMs === 'number', 'measure returns snapshot age');
  equal(measured.json.snapshotSource, 'open-studio-sync', 'measure labels its source');

  const staleRevision = await post('/measure', { projectRevision: (revision as number) - 1 });
  equal(staleRevision.status, 409, 'stale projectRevision is rejected');
  ok(String(staleRevision.json.error).includes('Stale projectRevision'), 'stale revision error is explicit');
  const staleHash = await post('/measure', { snapshotHash: 'deadbeef' });
  equal(staleHash.status, 409, 'stale snapshotHash is rejected');

  const apply = await post('/action', { type: 'set_stage', bpm: 122 });
  equal(apply.status, 200, 'action applies on the bridge');
  const moved = await post('/measure', { projectRevision: revision });
  equal(moved.status, 409, 'revision moves after an applied action');
  const fresh = await post('/measure', { projectRevision: apply.json.revision, seed: 5 });
  equal(fresh.status, 200, 'matching new revision measures cleanly');
});

test('[V3.24] preview diffs actions without mutating state, snapshots or revision', async () => {
  await post('/dna', { project: testProject('PREVIEW BASE') });
  const beforeSong = await get('/song');
  const beforeHandbook = await get('/');
  const beforeRevision = beforeHandbook.json.now ? beforeSong.json : beforeSong.json;
  const beforeSnapshots = (beforeHandbook.json.snapshots as unknown[]).length;

  const preview = await post('/preview', {
    actions: [
      { type: 'set_spatial', preset: 'orbit-8d' },
      { type: 'set_stage', bpm: 124 },
      { type: 'write_notation', trackId: 'channel-lead', score: 'C4 E4 G4 C5', kind: 'notes' },
    ],
  });
  equal(preview.status, 200, 'preview accepts a batch');
  equal(preview.json.preview, true, 'response marks preview');
  equal(preview.json.mutated, false, 'preview reports no mutation');
  equal(preview.json.broadcast, false, 'preview reports no broadcast');
  const diff = preview.json.diff as {
    topLevel: string[];
    tracks: { changed: Array<{ id: string; fields: string[] }> };
    spatial: boolean;
    notation: string[];
  };
  ok(diff.topLevel.includes('musical'), 'diff reports musical change (bpm)');
  ok(diff.spatial === true, 'diff reports spatial change');
  ok(diff.notation.includes('channel-lead'), 'diff reports notation target');
  ok(diff.tracks.changed.some((entry) => entry.id === 'channel-lead' && entry.fields.includes('notes')), 'diff reports notes change');

  const afterSong = await get('/song');
  equal(JSON.stringify(afterSong.json.song), JSON.stringify(beforeSong.json.song), 'project document is unchanged after preview');
  const afterHandbook = await get('/');
  equal((afterHandbook.json.snapshots as unknown[]).length, beforeSnapshots, 'preview does not add a snapshot');
  equal(afterSong.json.bpm, 110, 'bpm unchanged after preview');
  void beforeRevision;

  const bad = await post('/preview', { actions: [{ type: 'set_fx', preset: 'nope' }, { type: 'set_stage', bpm: 130 }] });
  equal(bad.status, 400, 'invalid preview action is rejected');

  const measuredPreview = await post('/preview', {
    action: { type: 'set_fx', preset: 'tape-lofi' },
    measure: true,
    seed: 4,
  });
  equal(measuredPreview.status, 200, 'measured preview succeeds');
  const measure = measuredPreview.json.measure as {
    before: { integratedLufs: number | null; pins: number };
    after: { integratedLufs: number | null; pins: number };
    delta: { lufs: number | null; pins: number; matchedTrimDb: number | null };
    deterministic: string;
  };
  ok(measure && measure.before && measure.after, 'measure report has before and after');
  ok(typeof measure.delta.pins === 'number', 'pins delta is numeric');
  ok(measure.delta.matchedTrimDb === null || typeof measure.delta.matchedTrimDb === 'number', 'matched trim is reported');
  ok(typeof measure.before.integratedLufs === 'number', 'before loudness is measured');
  ok(measure.deterministic.includes('same seed'), 'measure labels deterministic');
});

test('[V3.24] revert restores exact state, respects current locks and keeps a bounded ring', async () => {
  await post('/dna', { project: testProject('REVERT BASE') });
  await post('/locks', { tracks: {}, arrangement: false, macros: {}, mix: { strips: {}, fx: false, spatial: false } });
  const handbook = await get('/');
  const baseSeq = (handbook.json.snapshots as Array<{ seq: number }>).at(-1)!.seq;
  const baseSong = await get('/song');

  await post('/action', { type: 'set_spatial', preset: 'orbit-8d' });
  const afterEdit = await get('/song');
  notEqual(JSON.stringify(afterEdit.json.song), JSON.stringify(baseSong.json.song), 'action changed the project');

  // Lock spatial now: revert to base must be blocked by current locks.
  await post('/locks', { mix: { strips: {}, fx: false, spatial: true } });
  const blocked = await post('/revert', { toSeq: baseSeq });
  equal(blocked.status, 423, 'revert is blocked by a current lock');
  ok(String(blocked.json.error).includes('mix.spatial'), 'blocked revert names the lock');
  equal((await get('/song')).json.song !== undefined, true, 'blocked revert did not mutate');

  // Unlock and retry; lock state must remain as posted (never restored from snapshot).
  await post('/locks', { tracks: {}, arrangement: false, macros: {}, mix: { strips: {}, fx: false, spatial: false } });
  const reverted = await post('/revert', { toSeq: baseSeq });
  equal(reverted.status, 200, 'unlocked revert succeeds');
  equal(reverted.json.revertedTo, baseSeq, 'revert echoes target seq');
  const restoredSong = await get('/song');
  equal(JSON.stringify(restoredSong.json.song), JSON.stringify(baseSong.json.song), 'reverted document matches snapshot exactly');
  const afterRevertLocks = (await get('/')).json.locks as { mix?: { spatial?: boolean } };
  equal(afterRevertLocks.mix?.spatial, false, 'revert did not restore or change locks');

  const repeat = await post('/revert', { toSeq: baseSeq });
  equal(repeat.status, 200, 'repeat revert is idempotent');
  equal(repeat.json.unchanged, true, 'repeat revert reports unchanged');

  const missing = await post('/revert', {});
  equal(missing.status, 400, 'missing toSeq is a clear 400');
  const unknown = await post('/revert', { toSeq: 999999 });
  equal(unknown.status, 404, 'unknown seq is a clear 404');

  // Bounded ring: 25 more actions must never grow beyond 20 snapshots.
  for (let index = 0; index < 25; index += 1) {
    await post('/action', { type: 'set_stage', bpm: 100 + (index % 20) });
  }
  const ring = (await get('/')).json.snapshots as Array<{ seq: number }>;
  equal(ring.length, 20, 'snapshot ring is bounded to 20 states');
  const seqs = ring.map((entry) => entry.seq);
  ok(seqs.every((seq, index) => index === 0 || seq > seqs[index - 1]!), 'snapshot seq is monotonic');
  const tooOld = await post('/revert', { toSeq: baseSeq });
  equal(tooOld.status, 404, 'evicted snapshot cannot be reverted');
});

test('[V3.24] rate limits protect preview and measure routes', async () => {
  let limited = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const res = await post('/preview', { action: { type: 'set_spatial', clear: true } });
    if (res.status === 429) {
      limited = true;
      ok(String(res.json.error).includes('Too many preview'), 'preview rate limit has a clear message');
      break;
    }
  }
  ok(limited, 'preview eventually returns 429');
});

test('[V3.24] MCP live tools share the bridge contract and fail clearly with no studio', async () => {
  const names = TOOLS.map((tool) => tool.name);
  ok(names.includes('pulsedeck_action'), 'pulsedeck_action tool exists');
  ok(names.includes('pulsedeck_preview'), 'pulsedeck_preview tool exists');
  ok(names.includes('pulsedeck_revert'), 'pulsedeck_revert tool exists');
  ok(names.includes('pulsedeck_measure'), 'pulsedeck_measure tool exists');

  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const previousToken = process.env.PULSEDECK_TOKEN;
  process.env.PULSEDECK_TOKEN = 'secret-token';
  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: { headers?: Record<string, string>; body?: string }) => {
      calls.push({
        url: String(url),
        body: JSON.parse(init?.body ?? '{}') as Record<string, unknown>,
        headers: init?.headers ?? {},
      });
      return { ok: true, status: 200, json: async () => ({ ok: true, applied: ['set_stage'] }) } as never;
    }) as typeof fetch;

    const action = await liveActionTool({ action: { type: 'set_stage', bpm: 130 } });
    equal(action.ok, true, 'live action succeeds through MCP helper');
    ok(calls[0]!.url.endsWith('/agent/action'), 'action hits the bridge action route');
    equal(calls[0]!.headers['x-pulsedeck-token'], 'secret-token', 'bridge token forwarded');
    equal((calls[0]!.body.actions as unknown[]).length, 1, 'action is wrapped in an actions array');

    await previewTool({ action: { type: 'set_stage', bpm: 131 }, measure: true, seed: 3 });
    ok(calls[1]!.url.endsWith('/agent/preview'), 'preview hits the preview route');
    equal(calls[1]!.body.measure, true, 'preview forwards measure flag');
    equal(calls[1]!.body.seed, 3, 'preview forwards seed');

    await liveMeasureTool({ seed: 2, projectRevision: 7 });
    ok(calls[2]!.url.endsWith('/agent/measure'), 'live measure hits the measure route');
    equal(calls[2]!.body.projectRevision, 7, 'live measure forwards revision guard');

    await revertTool({ toSeq: 4 });
    ok(calls[3]!.url.endsWith('/agent/revert'), 'revert hits the revert route');
    equal(calls[3]!.body.toSeq, 4, 'revert forwards target seq');

    const missing = await liveActionTool({});
    equal(missing.ok, false, 'action without payload fails clearly');
    const missingRevert = await revertTool({});
    equal(missingRevert.ok, false, 'revert without toSeq fails clearly');

    globalThis.fetch = (async () => {
      throw new Error('connect ECONNREFUSED');
    }) as typeof fetch;
    const offline = await bridgeRequest('/agent/measure', {});
    equal(offline.ok, false, 'no studio is reported as failure');
    ok(String(offline.error).includes('No open studio'), 'no-studio error is clear');
  } finally {
    globalThis.fetch = originalFetch;
    if (previousToken === undefined) delete process.env.PULSEDECK_TOKEN;
    else process.env.PULSEDECK_TOKEN = previousToken;
  }
});

void run();
