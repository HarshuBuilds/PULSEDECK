/**
 * `npm run deck -- <command>` — build the toolchain if missing or stale, then run it.
 * Passes every remaining argument through untouched.
 */

import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureToolchainBuilt } from './tool-freshness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'dist-tool', 'cli', 'main.js');

ensureToolchainBuilt(root, [cli]);

try {
  execFileSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd: process.cwd(), stdio: 'inherit' });
} catch (error) {
  process.exitCode = error?.status ?? 1;
}
