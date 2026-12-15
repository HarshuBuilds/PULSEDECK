/**
 * Test runner.
 *
 * Compiles the TypeScript suite to CommonJS in `.tmp/test-build` (the app build
 * itself stays no-emit), marks the output as CommonJS because package.json is
 * `"type": "module"`, runs every suite with the current node, then runs the
 * real-browser studio check (`scripts/e2e-studio.mjs`), which boots Vite and
 * drives Chromium through add-track → undo → redo, the v3.10 worklet and
 * tracker-control suite (`tests/e2e/worklets-and-tracker.mjs`) and the v3.4
 * headless visual-regulation suite (`tests/e2e/stage-and-studio.mjs`). Every
 * browser step is part of `npm test` so the checks cannot silently rot.
 */

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const unitOnly = process.argv.includes('--unit-only');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const build = join(root, '.tmp', 'test-build');

rmSync(build, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.test.json'],
  { cwd: root, stdio: 'inherit' },
);

mkdirSync(build, { recursive: true });
writeFileSync(join(build, 'package.json'), '{\n  "type": "commonjs"\n}\n');

const suites = readdirSync(join(build, 'tests'))
  .filter((file) => file.endsWith('.test.js'))
  .sort();

const concurrency = Math.max(1, Math.min(4, cpus().length || 1));

async function runSuitesParallel() {
  const results = new Array(suites.length);
  const active = new Set();
  let nextIndex = 0;
  let nextPrint = 0;
  let aborted = false;

  const flushReady = () => {
    while (nextPrint < suites.length && results[nextPrint]) {
      const entry = results[nextPrint];
      process.stdout.write(`\n${suites[nextPrint]}\n`);
      for (const chunk of entry.chunks) {
        if (chunk.stream === 'stdout') process.stdout.write(chunk.data);
        else process.stderr.write(chunk.data);
      }
      nextPrint += 1;
    }
  };

  await new Promise((resolve, reject) => {
    const launchNext = () => {
      if (aborted) return;
      if (nextIndex >= suites.length) {
        if (active.size === 0) resolve();
        return;
      }

      const index = nextIndex;
      const suite = suites[index];
      nextIndex += 1;

      const child = spawn(process.execPath, [join(build, 'tests', suite)], {
        cwd: root,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      active.add(child);
      const chunks = [];
      child.stdout.on('data', (data) => chunks.push({ stream: 'stdout', data }));
      child.stderr.on('data', (data) => chunks.push({ stream: 'stderr', data }));

      const finish = (ok, reason) => {
        active.delete(child);
        if (aborted) return;
        results[index] = { ok, chunks };
        if (!ok) {
          aborted = true;
          for (const other of active) {
            try {
              other.kill('SIGTERM');
            } catch {
              // Already exited.
            }
          }
          flushReady();
          if (nextPrint <= index) {
            process.stdout.write(`\n${suite}\n`);
            for (const chunk of chunks) {
              if (chunk.stream === 'stdout') process.stdout.write(chunk.data);
              else process.stderr.write(chunk.data);
            }
          }
          reject(new Error(`Suite ${suite} failed (${reason})`));
          return;
        }
        flushReady();
        launchNext();
      };

      child.on('error', (error) => finish(false, error.message));
      child.on('close', (code, signal) => {
        if (code === 0) finish(true, 'ok');
        else finish(false, signal ? `signal ${signal}` : `exit ${code}`);
      });
    };

    const initial = Math.min(concurrency, suites.length);
    if (initial === 0) {
      resolve();
      return;
    }
    for (let i = 0; i < initial; i += 1) {
      launchNext();
    }
  });
}

await runSuitesParallel();

if (!unitOnly) {
  process.stdout.write('\ne2e-studio (real browser)\n');
  execFileSync(process.execPath, [join(root, 'scripts', 'e2e-studio.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });

  process.stdout.write('\ne2e-followups (real browser, v3.10)\n');
  execFileSync(process.execPath, [join(root, 'tests', 'e2e', 'followups.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });

  process.stdout.write('\ne2e-worklets-and-tracker (real browser, v3.10)\n');
  execFileSync(process.execPath, [join(root, 'tests', 'e2e', 'worklets-and-tracker.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });

  process.stdout.write('\ne2e-visual (real browser, v3.4)\n');
  execFileSync(process.execPath, [join(root, 'tests', 'e2e', 'stage-and-studio.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
}
