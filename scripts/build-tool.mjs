/**
 * Build the CLI + MCP server + standalone host.
 *
 * Reuses the project's own TypeScript toolchain (no bundler, no new tooling):
 * compiles src/server/cli to `dist-tool` as CommonJS and marks the output
 * directory as CommonJS, because package.json is `"type": "module"`.
 *
 * Safe under concurrent invocations: acquires `.tmp/build-tool.lock`, compiles
 * into a staging directory under `.tmp/`, swaps cleanly into `dist-tool/`, and
 * double-checks staleness after acquiring the lock so parallel callers wait
 * without corrupting `dist-tool/`.
 */

import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isToolchainStale } from './tool-freshness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-tool');
const tmpRoot = join(root, '.tmp');
const lockDir = join(tmpRoot, 'build-tool.lock');
const targets = [
  join(out, 'cli', 'main.js'),
  join(out, 'server', 'mcp.js'),
  join(out, 'server', 'standalone.js'),
];

const flags = new Set(process.argv.slice(2));
const ifStale = flags.has('--if-stale');
const force = flags.has('--force');

const LOCK_POLL_MS = 50;
const LOCK_TIMEOUT_MS = 180_000;
const STALE_LOCK_MS = 180_000;
const DEAD_OWNER_GRACE_MS = 1_500;
const RETRYABLE_FS_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY']);

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function safeMtimeMs(filePath) {
  try {
    return statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

function isLockStale() {
  let lockStat;
  try {
    lockStat = statSync(lockDir);
  } catch {
    return false;
  }
  const ageMs = Date.now() - lockStat.mtimeMs;
  if (ageMs > STALE_LOCK_MS) return true;
  if (ageMs < DEAD_OWNER_GRACE_MS) return false;

  try {
    const owner = JSON.parse(readFileSync(join(lockDir, 'owner.json'), 'utf8'));
    if (typeof owner?.pid === 'number' && !isProcessAlive(owner.pid)) {
      return true;
    }
  } catch {
    // Missing or unreadable owner metadata within STALE_LOCK_MS: wait until STALE_LOCK_MS.
  }
  return false;
}

async function acquireLock() {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (true) {
    mkdirSync(tmpRoot, { recursive: true });
    try {
      mkdirSync(lockDir);
      try {
        writeFileSync(
          join(lockDir, 'owner.json'),
          JSON.stringify({ pid: process.pid, startedAt: Date.now() }),
        );
      } catch {
        // Lock directory itself already guarantees mutual exclusion.
      }
      return;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      if (isLockStale()) {
        rmSync(lockDir, { recursive: true, force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for toolchain build lock (${lockDir})`);
      }
      await delay(LOCK_POLL_MS);
    }
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function retryFsSync(fn, attempts = 8, backoffMs = 40) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return fn();
    } catch (error) {
      lastError = error;
      if (!RETRYABLE_FS_CODES.has(error?.code) || attempt === attempts - 1) {
        throw error;
      }
      sleepSync(backoffMs * (attempt + 1));
    }
  }
  throw lastError;
}

function swapDirectory(stageDir, targetDir, backupDir) {
  let movedBackup = false;
  if (existsSync(targetDir)) {
    retryFsSync(() => renameSync(targetDir, backupDir));
    movedBackup = true;
  }

  try {
    try {
      retryFsSync(() => renameSync(stageDir, targetDir));
    } catch (error) {
      if (error?.code !== 'EXDEV') throw error;
      cpSync(stageDir, targetDir, { recursive: true });
    }
  } catch (swapError) {
    if (movedBackup && existsSync(backupDir) && !existsSync(targetDir)) {
      try {
        retryFsSync(() => renameSync(backupDir, targetDir));
      } catch {
        // Best-effort restore.
      }
    }
    throw swapError;
  }

  if (movedBackup) {
    rmSync(backupDir, { recursive: true, force: true });
  }
}

const invokedAt = Date.now();
const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const stage = join(tmpRoot, `dist-tool-stage-${suffix}`);
const backup = join(tmpRoot, `dist-tool-backup-${suffix}`);

await acquireLock();
try {
  const stale = isToolchainStale(root, targets);
  const completedWhileWaiting = !stale && safeMtimeMs(join(out, 'package.json')) >= invokedAt;

  if (!force && ((ifStale && !stale) || completedWhileWaiting)) {
    process.stdout.write('  ✓ toolchain up to date\n');
  } else {
    process.stdout.write('▶ building PulseDeck toolchain (dist-tool)\n');
    rmSync(stage, { recursive: true, force: true });
    mkdirSync(stage, { recursive: true });

    execFileSync(
      process.execPath,
      [
        join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
        '-p',
        'tsconfig.tool.json',
        '--outDir',
        stage,
        '--pretty',
        'false',
      ],
      { cwd: root, stdio: 'inherit' },
    );

    writeFileSync(join(stage, 'package.json'), '{\n  "type": "commonjs"\n}\n');
    swapDirectory(stage, out, backup);
    process.stdout.write('  ✓ toolchain built\n');
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
  rmSync(backup, { recursive: true, force: true });
  rmSync(lockDir, { recursive: true, force: true });
}
