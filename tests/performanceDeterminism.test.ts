/**
 * PulseDeck — agentic Phase 3: performance determinism & expression.
 */

import { bellJitter, createRng, partRoll, partRng } from '../src/music/random';
import { humanizeDrift, humanizeDriftV2, performanceModelOf } from '../src/music/humanize';
import { expandTrackerEvent } from '../src/music/trackerExpression';
import { articulationShape } from '../src/music/articulation';
import { resolveNote } from '../src/audio/HybridVoiceManager';
import { velocityTimbre } from '../src/audio/velocityTimbre';
import { compileSongScript } from '../src/music/script';
import { equal, notEqual, ok, run, test } from './harness';

test('[V3.19] per-part RNG and bell-curved jitter are deterministic and bounded', () => {
  equal(partRoll(42, 'lead', 3, 7), partRoll(42, 'lead', 3, 7), 'same key gives same roll');
  notEqual(partRoll(42, 'lead', 3, 7), partRoll(42, 'bass', 3, 7), 'different parts differ');
  notEqual(partRoll(42, 'lead', 3, 7), partRoll(42, 'lead', 3, 8), 'different steps differ');

  const a = partRng(9, 'keys', 1, 2);
  const b = partRng(9, 'keys', 1, 2);
  equal([a(), a(), a()], [b(), b(), b()], 'partRng streams replay identically');

  let maxAbs = 0;
  let sumSq = 0;
  let insideHalf = 0;
  const samples = 1200;
  for (let index = 0; index < samples; index += 1) {
    const value = bellJitter(77, 'lead', index % 16, index);
    maxAbs = Math.max(maxAbs, Math.abs(value));
    sumSq += value * value;
    if (Math.abs(value) < 0.5) insideHalf += 1;
  }
  ok(maxAbs <= 1, 'bell jitter stays in [-1, 1]');
  const sd = Math.sqrt(sumSq / samples);
  ok(sd > 0 && sd < 0.42, 'bell jitter is tighter than a flat uniform (sd < 0.42)');
  ok(insideHalf / samples > 0.68, 'most jitter samples sit near the grid');
});

test('[V3.19] performance model v2 keeps legacy drift untouched and defaults to legacy', () => {
  equal(performanceModelOf(undefined), 'legacy', 'missing performance means legacy');
  equal(performanceModelOf('v2'), 'v2', 'v2 is recognized');

  const legacyZero = humanizeDrift(1, 0, 0, 'lead', 0);
  equal(Math.abs(legacyZero.timeSteps), 0, 'zero humanize has no timing drift');
  equal(Math.abs(legacyZero.velocityScale), 0, 'zero humanize has no velocity drift');

  const v2A = humanizeDriftV2(11, 2, 4, 'lead', 0.5);
  const v2B = humanizeDriftV2(11, 2, 4, 'lead', 0.5);
  equal(v2A, v2B, 'v2 drift is deterministic');
  ok(Math.abs(v2A.timeSteps) <= 0.0125 + 1e-9, 'v2 timing drift stays within the bound');
  ok(Math.abs(v2A.velocityScale) <= 0.025 + 1e-9, 'v2 velocity drift stays within the bound');

  const context = { songSeed: 5, barIndex: 1, stepInBar: 3, stepSeconds: 0.125 };
  const legacyDefault = expandTrackerEvent({ probability: 0.5, ratchet: 2 }, {
    ...context,
    trackId: 'lead',
    humanize: 0.5,
  });
  const legacyExplicit = expandTrackerEvent({ probability: 0.5, ratchet: 2 }, {
    ...context,
    trackId: 'lead',
    humanize: 0.5,
    performance: 'legacy',
  });
  equal(legacyDefault, legacyExplicit, 'explicit legacy equals the missing-field default');

  const v2 = expandTrackerEvent({ probability: 0.5, ratchet: 2 }, {
    ...context,
    trackId: 'lead',
    humanize: 0.5,
    performance: 'v2',
  });
  const v2Again = expandTrackerEvent({ probability: 0.5, ratchet: 2 }, {
    ...context,
    trackId: 'lead',
    humanize: 0.5,
    performance: 'v2',
  });
  equal(v2, v2Again, 'v2 tracker expansion is deterministic');
});

test('[V3.19] editing or reordering a part does not perturb another lane under v2', () => {
  const make = (parts: Array<Record<string, unknown>>, performance?: 'legacy' | 'v2') => ({
    title: 'LANE ISOLATION',
    style: 'lofi',
    bpm: 110,
    meter: '4/4',
    key: 'C',
    seed: 13,
    ...(performance ? { performance } : {}),
    form: [{ name: 'A', bars: 4, energy: 0.7 }],
    parts,
  });
  const lead = {
    id: 'lead',
    role: 'melody',
    instrumentId: 'rhodes',
    pattern: 'lead',
    density: 0.7,
  };
  const bass = { id: 'bass', role: 'bass', instrumentId: 'upright_bass', pattern: 'walking', density: 0.7 };
  const extra = { id: 'keys', role: 'keys', instrumentId: 'rhodes', pattern: 'comp', density: 0.6 };

  const a = compileSongScript(make([lead, bass]));
  const b = compileSongScript(make([extra, lead, bass]));
  equal(a.project.performance, 'v2', 'new scripts default to performance v2');
  equal(b.project.performance, 'v2', 'reordered script also uses v2');

  const findLead = (project: typeof a.project) => {
    const channel = project.tracks.find((track) => track.role === 'melody' && track.notes.length > 0);
    ok(channel, 'lead channel exists');
    return channel!.notes.map((note) => ({
      tick: note.tick,
      pitch: note.pitch,
      velocity: note.velocity,
      expression: note.expression ?? null,
    }));
  };
  equal(findLead(a.project), findLead(b.project), 'lead notes are byte-identical with an extra part');

  const legacyA = compileSongScript(make([lead, bass], 'legacy'));
  const legacyB = compileSongScript(make([extra, lead, bass], 'legacy'));
  equal(legacyA.project.performance, 'legacy', 'explicit legacy is preserved');
  notEqual(findLead(legacyA.project), findLead(legacyB.project), 'legacy still shares one rng stream');
});

test('[V3.19] articulation shapes and velocity timbre stay consistent', () => {
  const plain = articulationShape(undefined);
  const accent = articulationShape('accent');
  const ghost = articulationShape('ghost');
  const staccato = articulationShape('staccato');
  const legato = articulationShape('legato');
  const tenuto = articulationShape('tenuto');

  equal(plain, { durationScale: 1, velocityScale: 1, glide: false }, 'neutral shape');
  ok(accent.velocityScale > 1, 'accent lifts velocity');
  ok(ghost.durationScale < 1 && ghost.velocityScale < 1, 'ghost is short and soft');
  ok(staccato.durationScale < 0.5, 'staccato is shorter than ghost');
  ok(legato.glide && legato.durationScale > 1, 'legato overlaps and glides');
  ok(tenuto.durationScale === 1 && tenuto.velocityScale > 1, 'tenuto keeps full length');

  const baseNote = {
    pitches: [60],
    velocities: [0.8],
    time: 0,
    durationSec: 0.5,
    gateSteps: 1,
  };
  const normal = resolveNote(baseNote);
  const ghostResolved = resolveNote({
    ...baseNote,
    expression: { articulation: 'ghost' },
  });
  const legatoResolved = resolveNote({
    ...baseNote,
    expression: { articulation: 'legato' },
  });
  ok(ghostResolved.voices[0]!.velocity < normal.voices[0]!.velocity, 'ghost plays softer');
  ok(ghostResolved.durationSec < normal.durationSec, 'ghost is shorter');
  ok(legatoResolved.durationSec > normal.durationSec, 'legato overlaps slightly');

  const soft = velocityTimbre(0.2);
  const hard = velocityTimbre(0.9);
  ok(hard.brightness > soft.brightness, 'harder hits open the filter');
  ok(hard.cutoffScale > soft.cutoffScale, 'harder hits raise cutoff scale');
  ok(hard.resonanceDelta > soft.resonanceDelta, 'harder hits add resonance');
  equal(soft.drive, 0.2, 'drive tracks normalized velocity');
  equal(createRng(1)(), createRng(1)(), 'rng seeding still deterministic');
});

void run();
