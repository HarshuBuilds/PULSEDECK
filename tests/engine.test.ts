/**
 * PulseDeck v2.6 — music engine (P2).
 *
 * Harmony progressions, grooves, phrase plans, energy arcs and humanisation are
 * the shared vocabulary the genre templates are built from. These checks pin
 * their contracts: legal patterns, deterministic phrases, real contrast and
 * bounded jitter.
 */

import { energyArc, energyDelta } from '../src/music/arrangement/energy';
import { GROOVES, getGroove } from '../src/music/rhythm/grooves';
import { humanizeFor, jitter } from '../src/music/humanize';
import { PROGRESSIONS, getProgression } from '../src/music/harmony/progressions';
import { phraseCoverage, phraseDensity, phrasePlan } from '../src/music/melody/phrase';
import { SONG_SCRIPT_SCHEMA } from '../src/music/script';
import { equal, ok, run, test } from './harness';

test('[V2.6] every progression is a usable chord plan', () => {
  const ids = Object.keys(PROGRESSIONS);
  ok(ids.length >= 10, `${ids.length} progressions`);
  for (const id of ids) {
    const entry = PROGRESSIONS[id]!;
    ok(entry.degrees.length >= 4, `${id} has at least four chords`);
    ok(
      entry.degrees.every((degree) => degree >= 0 && degree <= 7),
      `${id} uses diatonic degrees`,
    );
    equal(entry.id, id, `${id} is internally consistent`);
  }
  equal(getProgression('missing').id, 'pop_axis', 'an unknown progression falls back');
});

test('[V2.6] every groove names real drum and bass patterns', () => {
  for (const id of Object.keys(GROOVES)) {
    const groove = GROOVES[id]!;
    ok(SONG_SCRIPT_SCHEMA.patterns.includes(groove.pattern), `${id} drum pattern exists`);
    ok(SONG_SCRIPT_SCHEMA.patterns.includes(groove.bassPattern), `${id} bass pattern exists`);
    ok(groove.swing >= 0 && groove.swing <= 1, `${id} swing is bounded`);
  }
  equal(getGroove('missing').id, 'backbeat', 'an unknown groove falls back');
});

test('[V2.6] phrase plans develop rather than loop', () => {
  const plan = phrasePlan(32, 42);
  equal(plan.length, 32, 'one entry per bar');
  equal(plan.filter((entry) => entry.role === 'cadence').length, 8, 'a cadence every four bars');
  ok(phraseCoverage(plan) >= 0.7, 'the plan keeps at least 70% of bars melodic');
  ok(phraseDensity(plan) > 0.5 && phraseDensity(plan) <= 1, 'the plan has real weight');
  equal(JSON.stringify(phrasePlan(32, 42)), JSON.stringify(plan), 'the same seed gives the same plan');
  ok(
    JSON.stringify(phrasePlan(32, 7)) !== JSON.stringify(plan),
    'a different seed changes the rests',
  );
});

test('[V2.6] energy arcs have arrangement contrast', () => {
  for (const shape of ['rise', 'arch', 'verse_chorus', 'wave'] as const) {
    const arc = energyArc(5, shape);
    equal(arc.length, 5, `${shape} fills the requested section count`);
    ok(energyDelta(arc) >= 0.2, `${shape} has real contrast`);
    ok(arc.every((value) => value >= 0 && value <= 1), `${shape} stays inside 0–1`);
  }
  equal(energyArc(0).length, 0, 'zero sections is empty');
  equal(energyDelta([]), 0, 'no sections has no contrast');
});

test('[V2.6] humanisation is genre-aware and bounded', () => {
  ok(humanizeFor('jazz') > humanizeFor('phonk'), 'jazz drifts more than phonk');
  equal(humanizeFor('unknown'), 0.4, 'unknown styles get the default');
  for (const seed of [1, 2, 3, 99, 2026]) {
    const value = jitter(seed, 0.5);
    ok(value >= -0.25 && value <= 0.25, `jitter ${value} stays inside the bound`);
    equal(jitter(seed, 0.5), value, 'jitter is deterministic');
  }
});

void run();
