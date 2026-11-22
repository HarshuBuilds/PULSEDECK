/**
 * `npm run templates:audit` — compile every committed genre template and
 * enforce the P3 quality gates.
 *
 *   node scripts/audit-templates.mjs            # compile-level audit
 *   node scripts/audit-templates.mjs --render   # also render WAVs and check levels
 *
 * README/docs call this the gate for "every template is a real song".
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist-tool');
const recipes = join(dist, 'src', 'music', 'recipes', 'index.js');
const flags = new Set(process.argv.slice(2));
const render = flags.has('--render');

if (!existsSync(recipes)) {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-tool.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
}

const { compileSongScript } = await import(pathToFileURL(join(dist, 'src', 'music', 'script.js')).href);
const { auditTemplate, auditFailures, TEMPLATE_GATES } = await import(
  pathToFileURL(join(dist, 'src', 'music', 'analysis', 'analyze.js')).href
);

const dir = join(root, 'templates', 'genres');
if (!existsSync(dir)) {
  process.stderr.write('templates/genres is missing — run npm run templates:build first.\n');
  process.exit(1);
}

const files = readdirSync(dir).filter((file) => file.endsWith('.json')).sort();
let failed = 0;
const rows = [];

for (const file of files) {
  const id = file.replace(/\.json$/, '');
  const script = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const compiled = compileSongScript(script);
  const audit = auditTemplate(script, compiled.project);
  const failures = auditFailures(audit);
  let levels = null;

  if (render) {
    const { renderProjectToFiles } = await import(pathToFileURL(join(dist, 'server', 'render.js')).href);
    const result = await renderProjectToFiles(compiled.project, {
      name: id,
      outDir: join(root, 'artifacts', 'templates'),
      seed: script.seed,
    });
    const peak = Number(result.analysis?.peak ?? 0);
    const rms = Number(result.analysis?.rms ?? 0);
    levels = { peak, rms };
    if (peak < 0.85 || peak > 1) failures.push({ gate: 'peak', actual: peak, limit: '0.85–1.0' });
    if (rms < 0.12 || rms > 0.28) failures.push({ gate: 'rms', actual: rms, limit: '0.12–0.28' });
  }

  if (failures.length > 0) failed += 1;
  rows.push({ id, audit, failures, levels, warnings: compiled.warnings.length });
}

process.stdout.write('\nPulseDeck · genre template audit\n');
process.stdout.write(
  `${'template'.padEnd(18)} ${'sec'.padStart(6)} ${'notes'.padStart(6)} ${'mel'.padStart(5)} ${'Δ'.padStart(5)} ${'sil'.padStart(4)}${render ? '  peak   rms' : ''}\n`,
);
for (const row of rows) {
  const a = row.audit;
  process.stdout.write(
    `${row.id.padEnd(18)} ${String(a.seconds).padStart(6)} ${String(a.notes).padStart(6)} ${a.melodyCoverage.toFixed(2).padStart(5)} ${a.energyDelta.toFixed(2).padStart(5)} ${String(a.silentBars).padStart(4)}${row.levels ? `  ${row.levels.peak.toFixed(2)}  ${row.levels.rms.toFixed(3)}` : ''}${row.failures.length ? `  ✗ ${row.failures.map((f) => `${f.gate}=${f.actual}`).join(' ')}` : '  ✓'}\n`,
  );
}

process.stdout.write(
  `\ngates: ${TEMPLATE_GATES.minSeconds}–${TEMPLATE_GATES.maxSeconds}s · ${TEMPLATE_GATES.minNotes}–${TEMPLATE_GATES.maxNotes} pitched notes · melody ≥${TEMPLATE_GATES.minMelodyCoverage} · energy Δ ≥${TEMPLATE_GATES.minEnergyDelta} · no silent bars · in range\n`,
);

if (failed > 0) {
  process.stderr.write(`\n${failed}/${rows.length} templates failed the audit\n`);
  process.exit(1);
}
process.stdout.write(`\n${rows.length}/${rows.length} templates passed\n`);
