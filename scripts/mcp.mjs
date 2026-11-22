/** `npm run mcp` — stdio MCP server for any harness. Builds on first use. */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(root, 'dist-tool', 'server', 'mcp.js');

if (!existsSync(server)) {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
}

execFileSync(process.execPath, [server], { cwd: process.cwd(), stdio: 'inherit' });
