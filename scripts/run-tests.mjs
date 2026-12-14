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

import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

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

for (const suite of suites) {
  process.stdout.write(`\n${suite}\n`);
  execFileSync(process.execPath, [join(build, 'tests', suite)], {
    cwd: root,
    stdio: 'inherit',
  });
}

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
