/**
 * `npm run deck -- <command>` — build the toolchain on first use, then run it.
 * Passes every remaining argument through untouched.
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'dist-tool', 'cli', 'main.js');

if (!existsSync(cli)) {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
}

try {
  execFileSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd: process.cwd(), stdio: 'inherit' });
} catch (error) {
  process.exitCode = error?.status ?? 1;
}
