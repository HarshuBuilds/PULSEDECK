/** `npm run mcp` — stdio MCP server for any harness. Builds if missing or stale. */

import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureToolchainBuilt } from './tool-freshness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(root, 'dist-tool', 'server', 'mcp.js');

ensureToolchainBuilt(root, [server]);

execFileSync(process.execPath, [server], { cwd: process.cwd(), stdio: 'inherit' });
