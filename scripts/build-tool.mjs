/**
 * Build the CLI + MCP server + standalone host.
 *
 * Reuses the project's own TypeScript toolchain (no bundler, no new tooling):
 * compiles src/server/cli to `dist-tool` as CommonJS and marks the output
 * directory as CommonJS, because package.json is `"type": "module"`.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-tool');

process.stdout.write('▶ building PulseDeck toolchain (dist-tool)\n');
rmSync(out, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.tool.json', '--pretty', 'false'],
  { cwd: root, stdio: 'inherit' },
);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'package.json'), '{\n  "type": "commonjs"\n}\n');
process.stdout.write('  ✓ toolchain built\n');
