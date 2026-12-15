/**
 * PulseDeck — one-command version-by-version verification.
 *
 *   npm run verify
 *
 * Gates, in release order:
 *
 *   V1.0–V2.5  typecheck   (every milestone's types compile together)
 *   V1.0–V2.5  npm test    (versions + universal + universal2 + script + scripter
 *                           + keys + toolchain; includes a real offline WAV render)
 *   V1.0–V2.0  build       (production bundle)
 *   V0.4–2.0   live bridge (handbook, catalog, ensembles, v2 actions)
 *   V2.1       toolchain   (CLI, MCP stdio, self-hosted server)
 *
 * The test harness prints `VERSION <x> PASS|FAIL n/n` lines from the tagged
 * milestone checks; bridge checks are tagged here too. The final table combines
 * both, so every roadmap version gets an explicit green line — or names the
 * failure instead of hiding behind a lump total.
 *
 * Bridge checks run against an isolated dev server on port 4401 (override with
 * VERIFY_BRIDGE_PORT), so the app the user has open on 4400 never receives
 * these test actions. That server is shut down afterwards.
 */

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.VERIFY_BRIDGE_PORT ?? 4401);
const BASE = `http://127.0.0.1:${PORT}`;
const node = process.execPath;
const REQUIRED_VERSIONS = [
  '1.0',
  '1.1',
  '1.2',
  '1.3',
  '1.4',
  '1.5',
  '1.6',
  '1.7',
  '1.8',
  '2.0',
  '2.1',
  // v2.2 is the through-composition fix: the suite tags its checks [V2.2].
  '2.2',
  // v2.3 is the SongScript compiler: the suite tags its checks [V2.3].
  '2.3',
  // v2.4 is the Music Scripter guide/skill: the suite tags [V2.4].
  '2.4',
  // v2.5 is the P4 keys & polish milestone: the suite tags [V2.5].
  '2.5',
  // v2.6 is the P2 music engine (harmony, grooves, phrases, energy).
  '2.6',
  // v2.7 is the P3 genre template library and audit.
  '2.7',
  // v3.0 unifies state/export casting and lets the renderer take the document.
  '3.0',
  // v3.1 makes the composer and the song audit reachable from the studio.
  '3.1',
  // v3.2 adds the mix strip, drawn automation, live input and stem export.
  '3.2',
  // v3.3 adds stage direction, custom VRM avatars, WebM capture and difficulty tiers.
  '3.3',
  // v3.4 moves the library to IndexedDB, adds disk sync and bridge security facts.
  '3.4',
  // v3.5 makes delete + undo symmetric on disk.
  '3.5',
  // v3.6 keeps the library honest across tabs, reloads and disk conflicts.
  '3.6',
  // v3.7 closes the agent audit/repair/surgical-edit loop.
  '3.7',
  // v3.8 hardens cast contracts and arrangement polish.
  '3.8',
  // v3.9 improves ranked catalog search and agent ergonomics.
  '3.9',
  // v3.10 adds tracker expressions, groove pockets, repair and practice tools.
  '3.10',
  // v3.13 adds Mix Doctor fault analysis.
  '3.13',
  // v3.14 adds Mix Doctor agent tool, presets, meters and skin variants.
  '3.14',
  // v3.15 hardens state sync, bridge security, MCP/CLI parity and composition/audio upgrades.
  '3.15',
];

let passed = 0;
let failed = 0;

/** version → { suite?: {status,passed,total}, bridge?: {passed,failed} } */
const versionStats = new Map();

function statsFor(version) {
  let stats = versionStats.get(version);
  if (!stats) {
    stats = {};
    versionStats.set(version, stats);
  }
  return stats;
}

function section(title) {
  process.stdout.write(`\n${'─'.repeat(66)}\n${title}\n${'─'.repeat(66)}\n`);
}

function check(label, condition, detail = '', version = null) {
  if (condition) {
    passed += 1;
    process.stdout.write(`  ✓ ${label}${detail ? ` — ${detail}` : ''}\n`);
  } else {
    failed += 1;
    process.stdout.write(`  ✗ ${label}${detail ? ` — ${detail}` : ''}\n`);
  }

  if (version) {
    const stats = statsFor(version);
    stats.bridge ??= { passed: 0, failed: 0 };
    if (condition) stats.bridge.passed += 1;
    else stats.bridge.failed += 1;
  }
}

function must(label, condition, detail = '', version = null) {
  check(label, condition, detail, version);
  if (!condition) throw new Error(`verification gate failed: ${label}`);
}

function runCommand(label, args) {
  process.stdout.write(`\n▶ ${label}\n`);
  try {
    execFileSync(node, args, { cwd: root, stdio: 'inherit' });
    passed += 1;
    process.stdout.write(`  ✓ ${label}\n`);
    return true;
  } catch (error) {
    failed += 1;
    process.stdout.write(`  ✗ ${label} (exit ${error?.status ?? 'unknown'})\n`);
    return false;
  }
}

/** Run the suites, show their output, and parse the per-version summary lines. */
function runSuites() {
  process.stdout.write('\n▶ npm test\n');
  const result = spawnSync(node, ['scripts/run-tests.mjs'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  for (const match of output.matchAll(/^VERSION (\d+\.\d+) (PASS|FAIL) (\d+)\/(\d+)$/gm)) {
    // Several suites can contribute checks to the same version (the pure suite
    // and the App-level share suite both tag [V2.0]); sum them instead of
    // letting the last file overwrite the earlier result.
    const version = match[1];
    const previous = statsFor(version).suite;
    statsFor(version).suite = {
      status: previous?.status === 'FAIL' || match[2] === 'FAIL' ? 'FAIL' : 'PASS',
      passed: (previous?.passed ?? 0) + Number(match[3]),
      total: (previous?.total ?? 0) + Number(match[4]),
    };
  }

  if (result.status === 0) {
    passed += 1;
    process.stdout.write('  ✓ npm test\n');
  } else {
    failed += 1;
    process.stdout.write(`  ✗ npm test (exit ${result.status})\n`);
  }
}

/**
 * v2.1 gate: the CLI, MCP stdio server and self-hosted process are separate
 * programs, so they get their own end-to-end pass instead of being inferred
 * from the in-process suite.
 */
function runToolchain() {
  process.stdout.write('\n▶ toolchain verification (CLI · MCP · self-host)\n');
  const result = spawnSync(node, ['scripts/verify-tool.mjs'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  for (const match of output.matchAll(/^VERSION (\d+\.\d+) (PASS|FAIL) (\d+)\/(\d+)$/gm)) {
    statsFor(match[1]).tool = {
      status: match[2],
      passed: Number(match[3]),
      total: Number(match[4]),
    };
  }

  if (result.status === 0) {
    passed += 1;
    process.stdout.write('  ✓ toolchain verification\n');
  } else {
    failed += 1;
    process.stdout.write(`  ✗ toolchain verification (exit ${result.status})\n`);
  }
}

async function getJson(path) {
  const response = await fetch(`${BASE}${path}`);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return body;
}

async function postAction(action) {
  const response = await fetch(`${BASE}/agent/action`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(action),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) {
    throw new Error(`action ${action.type} rejected: ${body.error ?? response.status}`);
  }
  return body;
}

async function ensureBridge() {
  try {
    const response = await fetch(`${BASE}/agent`);
    if (response.ok) return { spawned: false };
  } catch {
    // Nothing on the verification port yet — start an isolated server below.
  }

  process.stdout.write(`  · starting an isolated dev server on ${BASE}\n`);
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const logPath = join(root, '.tmp', 'verify-dev.log');
  const fd = openSync(logPath, 'a');
  const child = spawn(node, [
    join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    '--port',
    String(PORT),
    '--strictPort',
  ], {
    cwd: root,
    detached: true,
    stdio: ['ignore', fd, fd],
  });
  child.unref();
  closeSync(fd);

  for (let attempt = 0; attempt < 80; attempt += 1) {
    await delay(500);
    try {
      const response = await fetch(`${BASE}/agent`);
      if (response.ok) return { spawned: true, pid: child.pid };
    } catch {
      // Still booting.
    }
  }
  throw new Error(`dev server did not become ready; see ${logPath}`);
}

function stopBridge(bridge) {
  if (!bridge.spawned || !bridge.pid) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(bridge.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      try {
        process.kill(bridge.pid);
      } catch {
        // Already gone.
      }
    }
    return;
  }
  try {
    process.kill(-bridge.pid, 'SIGTERM');
  } catch {
    try {
      process.kill(bridge.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
}

async function verifyBridge() {
  section('V0.4 → V2.0 · live Agent Bridge (isolated)');

  const bridge = await ensureBridge();
  try {
    const handbook = await getJson('/agent');
    must('handbook reports 2.0.0', handbook.version === '2.0.0', String(handbook.version), '1.1');
    must('handbook reports schema 2', handbook.schemaVersion === 2, String(handbook.schemaVersion), '1.1');
    must('handbook exposes the live song', typeof handbook.now?.bpm === 'number', `${handbook.now?.title} · ${handbook.now?.bpm} BPM`, '1.7');
    must('handbook exposes Sonic DNA', Boolean(handbook.sonicDna?.persona), handbook.sonicDna?.label ?? '', '1.7');
    must('handbook documents the action schema', Boolean(handbook.actionSchema) && handbook.examples?.length >= 8, '', '1.7');
    must('quick start prompt points at the bridge', String(handbook.quickStartPrompt).includes('localhost:4400'), '', '1.7');

    const instruments = await getJson('/agent/instruments');
    check('catalog endpoint returns 56 instruments', instruments.instruments?.length === 56, `${instruments.instruments?.length}`, '1.2');
    const ensembles = await getJson('/agent/ensembles');
    check('ensemble endpoint returns 13 ensembles', ensembles.ensembles?.length === 13, `${ensembles.ensembles?.length}`, '1.5');

    const before = handbook.now;
    const beforeIds = new Set((before.channels ?? []).map((channel) => channel.id));
    const addedIds = [];

    const afterMeter = async (meter, expectedSteps) => {
      await postAction({ type: 'set_meter', timeSignature: meter });
      const state = await getJson('/agent');
      check(`set_meter ${meter} applies`, state.now.timeSignature === meter, state.now.timeSignature, '1.4');
      check(`${meter} grid has ${expectedSteps} steps`, state.now.stepCount === expectedSteps, String(state.now.stepCount), '1.4');
    };

    await afterMeter('3/4', 12);
    await afterMeter('6/8', 12);

    await postAction({ type: 'set_acoustics', space: 'hall' });
    let state = await getJson('/agent');
    check('set_acoustics hall applies', state.now.acoustics === 'hall', state.now.acoustics, '1.5');

    const tracksBefore = state.now.trackCount;
    await postAction({ type: 'add_instrument', instrumentId: 'cello', name: 'VERIFY CELLO' });
    state = await getJson('/agent');
    check('add_instrument appends a channel', state.now.trackCount === tracksBefore + 1, `${tracksBefore} → ${state.now.trackCount}`, '1.3');
    const cello = state.now.channels?.find((channel) => channel.name === 'VERIFY CELLO');
    if (cello) addedIds.push(cello.id);
    check('added channel gets a stable id', Boolean(cello?.id), cello?.id, '1.3');

    await postAction({ type: 'swap_instrument', trackId: cello?.id, instrumentId: 'sitar' });
    state = await getJson('/agent');
    const swapped = state.now.channels?.find((channel) => channel.id === cello?.id);
    check('swap_instrument changes the channel voice', swapped?.instrumentId === 'sitar', swapped?.instrumentId, '1.3');

    await postAction({ type: 'load_ensemble', ensembleId: 'jazz_quartet', mode: 'add' });
    state = await getJson('/agent');
    check('load_ensemble adds the quartet', state.now.trackCount >= tracksBefore + 5, String(state.now.trackCount), '1.7');
    for (const channel of state.now.channels ?? []) {
      if (!beforeIds.has(channel.id) && !addedIds.includes(channel.id)) {
        addedIds.push(channel.id);
      }
    }

    // Restore the studio exactly as it was found.
    await postAction({ type: 'set_meter', timeSignature: before.timeSignature });
    await postAction({ type: 'set_acoustics', space: before.acoustics });
    for (const id of addedIds) {
      await postAction({ type: 'remove_track', trackId: id });
    }
    state = await getJson('/agent');
    const finalIds = new Set((state.now.channels ?? []).map((channel) => channel.id));
    check('every pre-existing channel survived', [...beforeIds].every((id) => finalIds.has(id)), `${beforeIds.size} channels`, '2.0');
    check('verification channels removed', addedIds.every((id) => !finalIds.has(id)), `${addedIds.length} removed`, '2.0');
    check(
      'meter and acoustic space restored',
      state.now.timeSignature === before.timeSignature && state.now.acoustics === before.acoustics,
      `${state.now.timeSignature} · ${state.now.acoustics}`,
      '2.0',
    );

    // v3.4 — the security facts and the disk library are real HTTP routes.
    const security = await getJson('/agent/security');
    check(
      'the bridge reports its token and bind facts',
      security.mode === 'vite' && typeof security.tokenRequired === 'boolean',
      `${security.mode} · token ${security.tokenRequired}`,
      '3.4',
    );
    check(
      'the bridge reports the /api/song path scope',
      security.songScope?.enforced === true && typeof security.songScope.root === 'string',
      security.songScope?.root ?? '',
      '3.4',
    );

    // v3.6 — the studio posts its locks, and an agent reads them here.
    const lockResponse = await fetch(`${BASE}/agent/locks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tracks: { drums: true }, arrangement: false }),
    });
    const lockBody = await lockResponse.json().catch(() => ({}));
    const withLocks = await getJson('/agent');
    check(
      'the bridge reports the studio locks to agents',
      lockResponse.ok &&
        lockBody.ok === true &&
        withLocks.locks?.tracks?.drums === true &&
        withLocks.locks?.arrangement === false,
      JSON.stringify(withLocks.locks),
      '3.6',
    );

    const library = await getJson('/api/library');
    check(
      'the disk library route lists .pulsedeck/songs',
      library.ok === true && Array.isArray(library.songs),
      `${library.songs?.length ?? 0} songs`,
      '3.4',
    );
  } finally {
    stopBridge(bridge);
  }
}

function printVersionTable() {
  section('PER-VERSION RESULT');
  let green = true;

  for (const version of REQUIRED_VERSIONS) {
    const stats = versionStats.get(version);
    const suite = stats?.suite;
    const bridge = stats?.bridge;
    const tool = stats?.tool;

    if (!suite) {
      green = false;
      process.stdout.write(`  ${version}  ✗ FAIL  no version-tagged checks reported\n`);
      continue;
    }

    const suiteOk = suite.status === 'PASS';
    const bridgeOk = !bridge || bridge.failed === 0;
    const toolOk = !tool || tool.status === 'PASS';
    const ok = suiteOk && bridgeOk && toolOk;
    if (!ok) green = false;

    const bridgeText = bridge ? ` · bridge ${bridge.passed}/${bridge.passed + bridge.failed}` : '';
    const toolText = tool ? ` · toolchain ${tool.passed}/${tool.total}` : '';
    process.stdout.write(
      `  ${version}  ${ok ? '✓ PASS' : '✗ FAIL'}  ${suite.passed}/${suite.total} suite${toolText}${bridgeText}\n`,
    );
  }

  if (!green) {
    failed += 1;
    process.stdout.write('\n  ✗ one or more roadmap versions are not green\n');
  } else {
    passed += 1;
    process.stdout.write('\n  ✓ every roadmap version is green\n');
  }
  return green;
}

async function main() {
  process.stdout.write('PulseDeck — version-by-version verification\n');

  section('V1.0 → V2.0 · typecheck');
  const typecheck = runCommand('tsc -b', ['node_modules/typescript/bin/tsc', '-b', '--pretty', 'false']);
  if (!typecheck) throw new Error('typecheck failed — later gates are not meaningful');

  section('V1.0 → V2.0 · test suites (versions, schema, catalog, real export, UI)');
  runSuites();

  section('V1.0 → V2.0 · production build');
  runCommand('vite build', ['node_modules/vite/bin/vite.js', 'build']);

  section('V2.1 · agent toolchain');
  runToolchain();

  await verifyBridge();

  const green = printVersionTable();

  section('RESULT');
  process.stdout.write(`  ${passed} checks passed${failed > 0 ? `, ${failed} failed` : ''}\n`);
  process.stdout.write('  Verified here: types, suites, offline WAV samples, bundle, live bridge.\n');
  process.stdout.write('  Not verifiable here: listening by ear, pixel layout, real pointer gestures.\n');

  process.exitCode = green && failed === 0 ? 0 : 1;
}

main().catch((error) => {
  failed += 1;
  process.stdout.write(`\n✗ verification stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
