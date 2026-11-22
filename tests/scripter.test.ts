/**
 * PulseDeck v2.4 — Music Scripter checks.
 *
 * P3 makes SongScript authoring reusable by agents: one guide, complete
 * recipes, a skill and three surfaces. These tests pin the guide's completeness
 * and prove every shipped recipe compiles into a real, through-composed song.
 */

import { SONG_SCRIPT_SCHEMA, compileSongScript } from '../src/music/script';
import { SCRIPT_GUIDE, scriptGuidePayload } from '../src/music/scriptGuide';
import { projectSongTicks } from '../src/music/composer';
import { ACOUSTIC_SPACES } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

test('[V2.4] the scripter guide is complete', () => {
  ok(SCRIPT_GUIDE.version === '2.4', 'the guide is versioned with the milestone');
  ok(SCRIPT_GUIDE.workflow.length >= 8, 'the workflow has every authoring step');
  ok(SCRIPT_GUIDE.arrangementRecipes.length >= 4, 'there are arrangement recipes');
  ok(SCRIPT_GUIDE.mixRecipes.length >= 4, 'there are mix recipes');
  ok(SCRIPT_GUIDE.qa.length >= 5, 'there is troubleshooting guidance');
  ok(SCRIPT_GUIDE.guardrails.length >= 8, 'there are explicit guardrails');
  ok(SCRIPT_GUIDE.recipes.length >= 2, 'complete starting recipes are included');
});

test('[V2.4] the guide documents every supported pattern', () => {
  const documented = new Set<string>(SCRIPT_GUIDE.patternMatrix.map((entry) => entry.pattern));
  for (const pattern of SONG_SCRIPT_SCHEMA.patterns) {
    ok(documented.has(pattern), `the guide covers "${pattern}"`);
  }
  equal(
    SCRIPT_GUIDE.patternMatrix.length,
    SONG_SCRIPT_SCHEMA.patterns.length,
    'the guide does not advertise unsupported patterns',
  );
});

test('[V2.4] the guide only names real acoustic spaces', () => {
  const real = new Set(Object.keys(ACOUSTIC_SPACES));
  equal(
    [...SONG_SCRIPT_SCHEMA.spaces].sort().join(','),
    [...real].sort().join(','),
    'the schema advertises exactly the real spaces',
  );
  for (const recipe of SCRIPT_GUIDE.mixRecipes) {
    ok(real.has(recipe.space), `mix recipe "${recipe.name}" uses a real space (${recipe.space})`);
  }
  for (const recipe of SCRIPT_GUIDE.recipes) {
    const space = recipe.script.mix?.space;
    ok(space === undefined || real.has(space), `recipe "${recipe.name}" uses a real space (${space})`);
  }
});

test('[V2.4] every recipe compiles into a through-composed song', () => {
  for (const recipe of SCRIPT_GUIDE.recipes) {
    const result = compileSongScript(recipe.script);
    const ticks = projectSongTicks(result.project);
    const parts = result.project.tracks.filter(
      (channel) => !channel.legacyTrackId && channel.notes.length > 0,
    );

    equal(result.summary.bars, recipe.script.form.reduce((sum, section) => sum + section.bars, 0), `${recipe.name}: bars`);
    equal(result.summary.sections.length, recipe.script.form.length, `${recipe.name}: sections`);
    ok(result.summary.notes > 0, `${recipe.name}: has notes`);
    ok(
      result.summary.sections.every((section) => section.notes > 0),
      `${recipe.name}: no silent section`,
    );
    ok(parts.length >= 3, `${recipe.name}: has a real ensemble`);
    ok(
      parts.every((channel) => channel.loopTicks === ticks),
      `${recipe.name}: parts span the full form`,
    );
    equal(result.warnings.length, 0, `${recipe.name}: compiles without warnings`);
  }
});

test('[V2.4] recipe casts only name declared parts', () => {
  for (const recipe of SCRIPT_GUIDE.recipes) {
    const ids = new Set(recipe.script.parts.map((part) => part.id));
    for (const section of recipe.script.form) {
      for (const id of section.parts ?? []) {
        ok(ids.has(id), `${recipe.name}: "${section.name}" cast "${id}" exists`);
      }
    }
  }
});

test('[V2.4] recipes are deterministic', () => {
  for (const recipe of SCRIPT_GUIDE.recipes) {
    const first = compileSongScript(recipe.script);
    const second = compileSongScript(recipe.script);
    const clean = (value: typeof first.project): string =>
      JSON.stringify({
        ...value,
        metadata: { ...value.metadata, createdAt: 0, updatedAt: 0 },
      });
    equal(clean(first.project), clean(second.project), `${recipe.name}: same script + seed = same song`);
  }
});

test('[V2.4] the guide payload is ready for CLI, MCP and HTTP', () => {
  const payload = scriptGuidePayload();
  ok(payload.ok === true, 'the payload reports success');
  ok(payload.schema === SONG_SCRIPT_SCHEMA, 'the schema is included');
  ok(typeof payload.example === 'object' && payload.example !== null, 'the reference example is included');
  ok(String(payload.skillPath).endsWith('SKILL.md'), 'the skill path is included');
  ok(Array.isArray(payload.examples) && (payload.examples as unknown[]).length === 3, 'all starter scripts are listed');
});

void run();
