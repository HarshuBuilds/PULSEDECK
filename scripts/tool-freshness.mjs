/**
 * Shared freshness check for the compiled CLI / MCP toolchain in `dist-tool/`.
 *
 * Keeps `scripts/deck.mjs`, `scripts/mcp.mjs`, and `scripts/build-tool.mjs`
 * aligned on which inputs invalidate `dist-tool/`.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const TOOL_INPUT_PATHS = [
  'src',
  'server',
  'cli',
  'types',
  'tsconfig.tool.json',
  'package.json',
];

function scanNewestMtimeMs(targetPath) {
  let stat;
  try {
    stat = statSync(targetPath);
  } catch {
    return 0;
  }

  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }

  let newest = 0;
  let entries;
  try {
    entries = readdirSync(targetPath, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const childMtime = scanNewestMtimeMs(join(targetPath, entry.name));
    if (childMtime > newest) newest = childMtime;
  }
  return newest;
}

/** Return the newest mtimeMs across all source inputs that compile into `dist-tool/`. */
export function newestToolInputMtimeMs(root, inputs = TOOL_INPUT_PATHS) {
  let newest = 0;
  for (const rel of inputs) {
    const mtime = scanNewestMtimeMs(join(root, rel));
    if (mtime > newest) newest = mtime;
  }
  return newest;
}

/**
 * Return true when `dist-tool/` is missing, incomplete, or older than any
 * source input in `src/`, `server/`, `cli/`, `types/`, `tsconfig.tool.json`, or `package.json`.
 */
export function isToolchainStale(root, entrypoints, inputs = TOOL_INPUT_PATHS) {
  const pkgPath = join(root, 'dist-tool', 'package.json');
  if (!existsSync(pkgPath)) return true;

  let oldestTargetMtime = Infinity;
  for (const entrypoint of entrypoints) {
    try {
      const stat = statSync(entrypoint);
      if (!stat.isFile()) return true;
      if (stat.mtimeMs < oldestTargetMtime) {
        oldestTargetMtime = stat.mtimeMs;
      }
    } catch {
      return true;
    }
  }

  if (!Number.isFinite(oldestTargetMtime)) return true;
  return newestToolInputMtimeMs(root, inputs) > oldestTargetMtime;
}

/** Rebuild `dist-tool/` if missing or stale, routing build logs to stderr so stdout stays clean. */
export function ensureToolchainBuilt(root, entrypoints) {
  if (!isToolchainStale(root, entrypoints)) return false;
  execFileSync(process.execPath, [join(root, 'scripts', 'build-tool.mjs'), '--if-stale'], {
    cwd: root,
    stdio: ['ignore', 2, 2],
  });
  return true;
}
