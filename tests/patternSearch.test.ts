/**
 * Rule-scored pattern search, spectral masking and v2.6 wiring tests.
 */

import { composeSong } from '../src/music/composer';
import {
  evolveLanePattern,
  patternEvenness,
  patternSyncopation,
  recipeForStyle,
  spectralClash,
  voiceLeadingDistance,
} from '../src/music/patternSearch';
import { STARTER_PRESETS } from '../src/music/presets';
import { equal, ok, run, test } from './harness';

test('patternEvenness, syncopation and voice-leading helpers behave cleanly', () => {
  const fourOnFloor = Array.from({ length: 16 }, (_, i) => i % 4 === 0);
  equal(patternEvenness(fourOnFloor), 1, '4-on-floor is maximally even');

  const offbeat = Array.from({ length: 16 }, (_, i) => i === 2 || i === 6 || i === 10 || i === 14);
  ok(patternSyncopation(offbeat) > patternSyncopation(fourOnFloor), 'offbeats have more syncopation than downbeats');

  const closeVl = voiceLeadingDistance([60, 64, 67], [59, 64, 67]);
  const farVl = voiceLeadingDistance([60, 64, 67], [72, 76, 79]);
  ok(closeVl < farVl, 'closer voicings have lower voice-leading distance');
});

test('spectralClash detects low-end collisions vs separated bands', () => {
  const pulse = Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 1 : 0));
  const offPulse = Array.from({ length: 16 }, (_, i) => (i % 4 === 2 ? 1 : 0));

  const colliding = spectralClash('bass', pulse, [{ role: 'drums', strengths: pulse }]);
  const separated = spectralClash('bass', offPulse, [{ role: 'drums', strengths: pulse }]);
  ok(colliding > separated, `colliding (${colliding}) > separated (${separated})`);
});

test('evolveLanePattern is deterministic and returns rule breakdowns', () => {
  const project = STARTER_PRESETS[0]!.project;
  const a = evolveLanePattern(project, 'bass808', 99);
  const b = evolveLanePattern(project, 'bass808', 99);
  equal(a.steps, b.steps, 'identical seed yields identical evolved lane');
  equal(a.score, b.score, 'identical seed yields identical fit score');
  ok(a.steps.some((s) => s.active), 'evolved pattern has active hits');
  ok(a.score > 0.4 && a.score <= 1, `fit score ${a.score} is bounded`);
  ok(a.rules.length >= 4, 'rule breakdown explains scoring');
});

test('composeSong({ evolve: true }) wires v2.6 progression/groove/phrase/energy recipes', () => {
  const recipe = recipeForStyle('jazz_quartet');
  equal(recipe.progression.id, 'ii_v_i', 'jazz maps to ii-V-I');
  equal(recipe.groove.id, 'swing_ride', 'jazz maps to swing_ride');

  const baseline = composeSong({ style: 'jazz', bars: 16, seed: 77 });
  const evolved = composeSong({ style: 'jazz', bars: 16, seed: 77, evolve: true });
  const evolvedRepeat = composeSong({ style: 'jazz', bars: 16, seed: 77, evolve: true });

  const stable = (proj: typeof evolved.project) =>
    JSON.stringify({ ...proj, metadata: { ...proj.metadata, createdAt: 0, updatedAt: 0 } });

  equal(stable(evolved.project), stable(evolvedRepeat.project), 'evolve mode is deterministic');
  ok(
    JSON.stringify(evolved.project.sections) !== JSON.stringify(baseline.project.sections),
    'evolve mode shapes section automation along the v2.6 energy arc',
  );
});

void run();
