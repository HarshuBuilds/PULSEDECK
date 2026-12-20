/**
 * Music-quality CI gates (Phase 10 optional).
 *
 * Compiles the TypeScript test suite and runs only `musicQualityGates.test.js`,
 * which renders a composed fixture headlessly and checks audio-quality metrics
 * (loudness window, peak ceiling, zero clipping, stereo sanity, determinism).
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const suite = join(build, 'tests', 'musicQualityGates.test.js');
process.stdout.write('\nMusic quality gates\n');
const result = spawnSync(process.execPath, [suite], { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
