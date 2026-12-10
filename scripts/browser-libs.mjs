/**
 * PulseDeck — browser libraries for the real-browser checks.
 *
 * Playwright's Chromium needs glib, nss, X11, fontconfig and fonts. A desktop
 * has them; a rootless cloud image often does not, and `sudo` /
 * `npx playwright install-deps` cannot install them without root.
 *
 * This module closes that gap without root:
 *   · `ensureBrowserDeps()` is what the E2E scripts call. It reuses the system
 *     libraries when they work, else uses a sysroot in `.cache/browser-deps`,
 *     and only downloads when that sysroot is missing;
 *   · `npm run browser:libs` / `scripts/setup-browser-deps.sh` provision the
 *     sysroot up front and print the environment to export;
 *   · the sysroot is built from the distro's own apt sources into
 *     `.cache/browser-deps/libs`, so nothing is installed system-wide and no
 *     root lock is taken.
 *
 * A root shell prefers Playwright's own `install-deps`; the unpacking path is
 * the fallback and the default.
 *
 * Set `PULSEDECK_BROWSER_DEPS=/path` to move the cache.
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Shared libraries and fonts Chromium needs; apt resolves their own deps. */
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
  'fontconfig',
  'fontconfig-config',
  'fonts-liberation',
  'fonts-dejavu-core',
];

/** One file that proves the shared libraries landed. */
const LIB_MARKER = join('usr', 'lib', 'x86_64-linux-gnu', 'libglib-2.0.so.0');

export function depsDir() {
  return (
    process.env.PULSEDECK_BROWSER_DEPS ||
    process.env.PULSEDECK_BROWSER_LIBS ||
    join(root, '.cache', 'browser-deps')
  );
}

/** Where the packages are extracted. */
export function libsDir(base = depsDir()) {
  return join(base, 'libs');
}

export function fontsConfig(base = depsDir()) {
  return join(base, 'fonts.conf');
}

/** True when this cache already holds extractable libraries and fonts. */
export function libsAreReady(base = depsDir()) {
  return existsSync(join(libsDir(base), LIB_MARKER)) && existsSync(fontsConfig(base));
}

function envDirs(base = depsDir()) {
  const libs = libsDir(base);
  return [
    join(libs, 'usr', 'lib', 'x86_64-linux-gnu'),
    join(libs, 'lib', 'x86_64-linux-gnu'),
    join(libs, 'usr', 'lib'),
  ].filter((dir) => existsSync(dir));
}

/** The variables the browser needs; also written to `env.sh` for shells. */
export function browserDepsEnv(base = depsDir()) {
  const libs = libsDir(base);
  const env = {};
  const dirs = envDirs(base);
  if (dirs.length > 0) env.LD_LIBRARY_PATH = dirs.join(':');
  if (existsSync(fontsConfig(base))) env.FONTCONFIG_FILE = fontsConfig(base);
  if (existsSync(join(libs, 'etc', 'fonts'))) env.FONTCONFIG_PATH = join(libs, 'etc', 'fonts');
  if (existsSync(join(libs, 'usr', 'share'))) {
    env.XDG_DATA_DIRS = join(libs, 'usr', 'share');
  }
  return env;
}

/** Point this process (and the browser it spawns) at the sysroot. */
export function applyBrowserLibs(base = depsDir()) {
  if (!libsAreReady(base)) return false;
  for (const [key, value] of Object.entries(browserDepsEnv(base))) {
    const current = process.env[key];
    // A caller-supplied prefix keeps precedence over later entries.
    process.env[key] = key === 'XDG_DATA_DIRS' && current ? `${value}:${current}` : value;
  }
  return true;
}

/** `export KEY='value'` lines, for `source`-ing from a shell. */
export function envScript(base = depsDir()) {
  const lines = Object.entries(browserDepsEnv(base)).map(
    ([key, value]) => `export ${key}='${value.replace(/'/g, `'\\''`)}'`,
  );
  lines.push(`export PULSEDECK_BROWSER_DEPS='${base.replace(/'/g, `'\\''`)}'`);
  return `${lines.join('\n')}\n`;
}

function writeFontsConfig(base) {
  const libs = libsDir(base);
  writeFileSync(
    fontsConfig(base),
    [
      '<?xml version="1.0"?>',
      '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">',
      '<fontconfig>',
      `  <dir>${join(libs, 'usr', 'share', 'fonts')}</dir>`,
      `  <cachedir>${join(base, 'fontconfig-cache')}</cachedir>`,
      '</fontconfig>',
      '',
    ].join('\n'),
  );
}

/** Absolute path of Playwright's Chromium, or null when it is not installed. */
export async function chromiumExecutable() {
  try {
    const { chromium } = await import('playwright');
    const path = chromium.executablePath();
    return path && existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

/** Shared objects Chromium cannot load on this host (empty when it is fine). */
export function missingLibraries(executable, env = process.env) {
  if (!executable) return [];
  try {
    const output = execFileSync('ldd', [executable], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return output
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.includes('not found'));
  } catch {
    return [];
  }
}

async function ensureChromium() {
  if (await chromiumExecutable()) return null;
  const cli = join(root, 'node_modules', 'playwright', 'cli.js');
  if (!existsSync(cli)) return 'Playwright is not installed; run npm ci first.';
  try {
    execFileSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit' });
  } catch {
    return '`playwright install chromium` failed.';
  }
  return (await chromiumExecutable()) ? null : 'Chromium is still missing after install.';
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
 * Download and extract the packages into the cache.
 *
 * Uses a private apt state directory and `--download-only`, so nothing is
 * installed and no root lock is needed. Returns early when the cache is ready.
 */
export function fetchBrowserLibs(base = depsDir()) {
  if (libsAreReady(base)) return { ok: true, fetched: false, sysroot: libsDir(base) };

  const apt = join(base, 'apt');
  const state = join(apt, 'state');
  const cache = join(apt, 'cache');
  const etc = join(apt, 'etc');
  for (const dir of [join(state, 'lists', 'partial'), join(cache, 'archives'), etc]) {
    mkdirSync(dir, { recursive: true });
  }

  const sources = aptSourcesFile();
  if (!sources) return { ok: false, fetched: false, sysroot: libsDir(base), error: 'No apt sources file found.' };
  copyFileSync(sources, join(etc, 'sources.sources'));

  const options = [
    '-o', `Dir::State=${state}`,
    '-o', `Dir::Cache=${cache}`,
    '-o', `Dir::Etc::sourcelist=${join(etc, 'sources.sources')}`,
    '-o', 'Dir::Etc::sourceparts=-',
    '-o', `APT::Sandbox::User=${process.env.USER ?? 'nobody'}`,
    '-o', 'Debug::NoLocking=1',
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
    return { ok: false, fetched: false, sysroot: libsDir(base), error: 'apt-get download failed after 3 attempts.' };
  }

  rmSync(libsDir(base), { recursive: true, force: true });
  const archives = join(cache, 'archives');
  for (const name of readdirSync(archives)) {
    if (!name.endsWith('.deb')) continue;
    execFileSync('dpkg-deb', ['-x', join(archives, name), libsDir(base)], { stdio: 'inherit' });
  }
  writeFontsConfig(base);
  writeFileSync(join(base, 'env.sh'), envScript(base));

  return { ok: libsAreReady(base), fetched: true, sysroot: libsDir(base) };
}

/**
 * Make the real-browser checks runnable here.
 *
 * Order: system libraries already work → cached sysroot → root-only
 * `playwright install-deps` → rootless package unpacking.
 */
export async function ensureBrowserDeps() {
  if (process.platform !== 'linux') return { ok: true, mode: 'host', error: null };

  const browserError = await ensureChromium();
  if (browserError) return { ok: false, mode: 'none', error: browserError };

  const executable = await chromiumExecutable();
  if (executable && missingLibraries(executable).length === 0) {
    return { ok: true, mode: 'system', error: null };
  }

  let incompleteCache = false;
  if (libsAreReady()) {
    applyBrowserLibs();
    if (missingLibraries(executable).length === 0) {
      return { ok: true, mode: 'cache', fetched: false, error: null };
    }
    // A half-extracted cache is rebuilt instead of trusted forever.
    incompleteCache = true;
  }

  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    const cli = join(root, 'node_modules', 'playwright', 'cli.js');
    if (existsSync(cli)) {
      try {
        execFileSync(process.execPath, [cli, 'install-deps', 'chromium'], { stdio: 'inherit' });
        if (missingLibraries(executable).length === 0) {
          return { ok: true, mode: 'system', error: null };
        }
      } catch {
        process.stdout.write('  · playwright install-deps failed; unpacking the packages instead\n');
      }
    }
  }

  process.stdout.write('  · browser libraries missing; unpacking distro packages (no root needed)\n');
  if (incompleteCache) rmSync(libsDir(), { recursive: true, force: true });
  const fetched = fetchBrowserLibs();
  if (!fetched.ok) return { ok: false, mode: 'none', error: fetched.error ?? 'download failed' };

  applyBrowserLibs();
  const missing = missingLibraries(executable);
  if (missing.length > 0) {
    return {
      ok: false,
      mode: 'cache',
      fetched: true,
      error: `still missing: ${missing.join(', ')}`,
    };
  }
  return { ok: true, mode: 'cache', fetched: true, error: null };
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('browser-libs.mjs');
if (invokedDirectly) {
  const envFileIndex = process.argv.indexOf('--write-env');
  const envFile = envFileIndex >= 0 ? process.argv[envFileIndex + 1] : null;
  const result = await ensureBrowserDeps();
  if (!result.ok) {
    console.error(`browser libs: ${result.error ?? 'failed'}`);
    process.exit(1);
  }
  applyBrowserLibs();
  mkdirSync(depsDir(), { recursive: true });
  writeFileSync(join(depsDir(), 'env.sh'), envScript());
  if (envFile) writeFileSync(envFile, envScript());
  console.log(`browser libs ready (${result.mode}): ${depsDir()}`);
  console.log(envScript());
}
