/**
 * `npm run serve` — build the studio and the toolchain, then host everything
 * from one process: UI, `/agent` bridge, song library and headless renderer.
 */

import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath;

execFileSync(node, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
  cwd: root,
  stdio: 'inherit',
});
execFileSync(node, [join(root, 'scripts', 'build-tool.mjs')], { cwd: root, stdio: 'inherit' });

execFileSync(node, [join(root, 'dist-tool', 'server', 'standalone.js')], {
  cwd: process.cwd(),
  stdio: 'inherit',
});
