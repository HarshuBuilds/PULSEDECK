/**
 * `npm run templates:build` — write templates/genres/<id>.json.
 *
 * The recipe module is the authoring source; these JSON files are the
 * committed, agent-readable scripts. Compiles the toolchain on first use.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-tool');
const recipes = join(out, 'src', 'music', 'recipes', 'index.js');

if (!existsSync(recipes)) {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
}

const { GENRE_TEMPLATES } = await import(pathToFileURL(recipes).href);
const dir = join(root, 'templates', 'genres');
mkdirSync(dir, { recursive: true });

for (const template of GENRE_TEMPLATES) {
  const path = join(dir, `${template.id}.json`);
  writeFileSync(path, `${JSON.stringify(template.script, null, 2)}\n`);
  process.stdout.write(`  ✓ ${template.id}.json — ${template.script.title}\n`);
}

process.stdout.write(`\n${GENRE_TEMPLATES.length} templates written to templates/genres\n`);
