/**
 * PulseDeck — user-local browser libraries (v3.4 verification plumbing).
 *
 * Playwright's Chromium needs glib, nss, X11, fontconfig and friends. A normal
 * desktop has them; a rootless CI/cloud image often does not, and `sudo` /
 * `npx playwright install-deps` cannot install them without root.
 *
 * This module fills that gap without root:
 *   · `npm run browser:libs` downloads the Debian packages into
 *     `.tmp/browser-libs/apt`, extracts them into `.tmp/browser-libs/root`
 *     and leaves a sysroot that needs no system change;
 *   · `applyBrowserLibs()` points `LD_LIBRARY_PATH` and `XDG_DATA_DIRS` at that
 *     sysroot, so the browser process sees the libraries it is missing.
 *
 * Set `PULSEDECK_BROWSER_LIBS=/path/to/sysroot` to reuse a sysroot built
 * elsewhere (for example `~/browser-libs` on a prepared runner).
 *
 * Nothing here is installed system-wide and no file outside the project (or
 * the configured sysroot) is written.
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The shared libraries Chromium needs; `--download-only` adds their deps. */
export const LIB_PACKAGES = [
  'libasound2t64',
  'libatk-bridge2.0-0t64',
  'libatk1.0-0t64',
  'libatspi2.0-0t64',
  'libcairo2',
  'libcups2t64',
  'libdbus-1-3',
  'libdrm2',
  'libgbm1',
  'libglib2.0-0t64',
  'libnspr4',
  'libnss3',
  'libpango-1.0-0',
  'libx11-6',
  'libxcb1',
  'libxcomposite1',
  'libxdamage1',
  'libxext6',
  'libxfixes3',
  'libxkbcommon0',
  'libxrandr2',
  'libfontconfig1',
  'libfreetype6',
  'fonts-liberation',
];

const MARKER = join('usr', 'lib', 'x86_64-linux-gnu', 'libglib-2.0.so.0');

export function libsRoot() {
  // Outside the project on purpose: packages ship symlink loops (`usr/bin/X11`),
  // and the Vite file watcher would follow them forever if the sysroot were
  // inside the workspace.
  return (
    process.env.PULSEDECK_BROWSER_LIBS ||
    join(homedir(), '.cache', 'pulsedeck-browser-libs')
  );
}

/** The directory the packages were extracted into (`<base>/root` by default). */
export function sysrootDir(base = libsRoot()) {
  const nested = join(base, 'root');
  return existsSync(join(nested, MARKER)) ? nested : base;
}

/** True when the extracted sysroot has the library the browser failed on. */
export function libsAreReady(base = libsRoot()) {
  return existsSync(join(sysrootDir(base), MARKER));
}

/** Point this process (and the browser it spawns) at an extracted sysroot. */
export function applyBrowserLibs(base = libsRoot()) {
  if (!libsAreReady(base)) return false;
  const sysroot = sysrootDir(base);
  const dirs = [
    join(sysroot, 'usr', 'lib', 'x86_64-linux-gnu'),
    join(sysroot, 'lib', 'x86_64-linux-gnu'),
  ];
  process.env.LD_LIBRARY_PATH = [...dirs, process.env.LD_LIBRARY_PATH ?? '']
    .filter(Boolean)
    .join(':');
  process.env.XDG_DATA_DIRS = `${join(sysroot, 'usr', 'share')}:${
    process.env.XDG_DATA_DIRS ?? ''
  }`;
  return true;
}

function aptSourcesFile() {
  const dir = '/etc/apt/sources.list.d';
  if (existsSync(dir)) {
    const file = readdirSync(dir).find((name) => name.endsWith('.sources'));
    if (file) return join(dir, file);
  }
  return existsSync('/etc/apt/sources.list') ? '/etc/apt/sources.list' : null;
}

/**
 * Download and extract the packages into a private sysroot.
 *
 * Uses a private apt state directory and `--download-only`, so nothing is
 * installed and no root lock is needed.
 */
export function fetchBrowserLibs(sysroot = libsRoot()) {
  if (libsAreReady(sysroot)) return { ok: true, fetched: false, sysroot };

  const apt = join(sysroot, 'apt');
  const state = join(apt, 'state');
  const cache = join(apt, 'cache');
  const etc = join(apt, 'etc');
  for (const dir of [join(state, 'lists', 'partial'), join(cache, 'archives'), etc]) {
    mkdirSync(dir, { recursive: true });
  }

  const sources = aptSourcesFile();
  if (!sources) return { ok: false, fetched: false, sysroot, error: 'No apt sources file found.' };
  copyFileSync(sources, join(etc, 'sources.sources'));

  const options = [
    `-o`, `Dir::State=${state}`,
    `-o`, `Dir::Cache=${cache}`,
    `-o`, `Dir::Etc::sourcelist=${join(etc, 'sources.sources')}`,
    `-o`, `Dir::Etc::sourceparts=-`,
    `-o`, `APT::Sandbox::User=${process.env.USER ?? 'nobody'}`,
    `-o`, `Debug::NoLocking=1`,
  ];

  // A private dpkg status keeps apt from taking the system dpkg lock.
  const statusFile = join(state, 'status');
  try {
    copyFileSync('/var/lib/dpkg/status', statusFile);
  } catch {
    // A missing status file is fine for a pure download.
  }

  const downloadOptions = [
    ...options,
    ...(existsSync(statusFile) ? ['-o', `Dir::State::status=${statusFile}`] : []),
  ];

  // Ubuntu mirrors can serve an index entry before the .deb itself is synced
  // (a 404 mid-download). Refresh the metadata and retry before giving up.
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      execFileSync('apt-get', [...options, 'update'], { stdio: 'inherit' });
      execFileSync(
        'apt-get',
        [...downloadOptions, 'install', '--download-only', '-y', ...LIB_PACKAGES],
        { cwd: join(cache, 'archives'), stdio: 'inherit' },
      );
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        process.stdout.write(`  · download attempt ${attempt} failed; refreshing the index and retrying\n`);
      }
    }
  }
  if (lastError) {
    return { ok: false, fetched: false, sysroot, error: 'apt-get download failed after 3 attempts.' };
  }

  const extracted = join(sysroot, 'root');
  const archives = join(cache, 'archives');
  for (const name of readdirSync(archives)) {
    if (!name.endsWith('.deb')) continue;
    execFileSync('dpkg-deb', ['-x', join(archives, name), extracted], { stdio: 'inherit' });
  }

  return { ok: libsAreReady(sysroot), fetched: true, sysroot: extracted };
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('browser-libs.mjs');
if (invokedDirectly) {
  const result = fetchBrowserLibs();
  if (!result.ok) {
    console.error(`browser libs: ${result.error ?? 'failed'}`);
    process.exit(1);
  }
  console.log(`browser libs ready: ${result.sysroot}`);
  console.log('  apply with: PULSEDECK_BROWSER_LIBS=<sysroot> node tests/e2e/stage-and-studio.mjs');
}
