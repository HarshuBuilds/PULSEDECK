/**
 * PulseDeck v2.7 — genre templates (P3).
 *
 * Thirteen complete songs, each with a per-section rationale and each passing
 * the roadmap's quality gates: 60–120 s, 200–600 pitched notes, melody coverage
 * ≥ 70 %, energy contrast ≥ 0.2, no silent bars and no out-of-range notes.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INSTRUMENT_CATALOG } from '../src/audio/instrumentCatalog';
import { auditFailures, auditTemplate } from '../src/music/analysis/analyze';
import { GENRE_TEMPLATES } from '../src/music/recipes';
import { SONG_SCRIPT_SCHEMA, compileSongScript } from '../src/music/script';
import { equal, ok, run, test } from './harness';

const instrumentIds = new Set(INSTRUMENT_CATALOG.map((entry) => entry.instrumentId));

test('[V2.7] thirteen complete genre templates are shipped', () => {
  equal(GENRE_TEMPLATES.length, 13, 'thirteen genres');
  const ids = new Set(GENRE_TEMPLATES.map((template) => template.id));
  equal(ids.size, 13, 'template ids are unique');
  const families = new Set(GENRE_TEMPLATES.map((template) => template.family));
  ok(families.size >= 10, `${families.size} distinct genre families`);
  for (const template of GENRE_TEMPLATES) {
    const script = template.script;
    ok(script.title.length > 0, `${template.id} has a title`);
    ok(typeof script.key === 'string' && script.key.length > 0, `${template.id} has a key`);
    ok(script.form.length >= 4, `${template.id} has a real form`);
    for (const section of script.form) {
      ok(Boolean(section.why && section.why.length > 10), `${template.id}/${section.name} explains itself`);
    }
    const cast = new Set(script.parts.map((part) => part.id));
    for (const section of script.form) {
      for (const id of section.parts ?? []) ok(cast.has(id), `${template.id}/${section.name} cast exists`);
    }
    for (const part of script.parts) {
      ok(instrumentIds.has(part.instrumentId), `${template.id} uses a real instrument`);
      if (part.pattern) ok(SONG_SCRIPT_SCHEMA.patterns.includes(part.pattern), `${template.id} pattern exists`);
    }
  }
});

test('[V2.7] every template compiles warning-free and passes the quality gates', () => {
  for (const template of GENRE_TEMPLATES) {
    const compiled = compileSongScript(template.script);
    equal(compiled.warnings.length, 0, `${template.id} compiles without warnings`);
    const audit = auditTemplate(template.script, compiled.project);
    equal(auditFailures(audit).length, 0, `${template.id} passes every gate: ${JSON.stringify(audit)}`);
    ok(audit.parts >= 4, `${template.id} has a real ensemble`);
    ok(audit.seconds >= 60 && audit.seconds <= 120, `${template.id} is a full song`);
  }
});

test('[V2.7] templates are deterministic', () => {
  for (const template of GENRE_TEMPLATES) {
    const clean = (project: ReturnType<typeof compileSongScript>['project']): string =>
      JSON.stringify({
        ...project,
        metadata: { ...project.metadata, createdAt: 0, updatedAt: 0 },
      });
    equal(
      clean(compileSongScript(template.script).project),
      clean(compileSongScript(template.script).project),
      `${template.id}: same script + seed = same song`,
    );
  }
});

test('[V2.7] committed template JSON matches the recipe library', () => {
  for (const template of GENRE_TEMPLATES) {
    const path = join(process.cwd(), 'templates', 'genres', `${template.id}.json`);
    ok(existsSync(path), `${template.id}.json exists`);
    if (!existsSync(path)) continue;
    const script = JSON.parse(readFileSync(path, 'utf8')) as { title: string };
    equal(script.title, template.script.title, `${template.id}.json is the recipe's script`);
  }
});

void run();
