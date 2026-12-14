/**
 * PulseDeck v3.10 — phase 3 tracker expression checks.
 *
 * What these checks prove, in this process:
 *
 *   • probability is deterministic from (seed, bar, step, track), so playback
 *     and export always agree;
 *   • ratchets subdivide the step evenly with flat/up/down velocity slopes;
 *   • micro-timing is clamped to ±half a step;
 *   • the groove templates move the off-beats (and the Dilla backbeat) by the
 *     documented amounts;
 *   • humanise is bounded, and zero humanise changes nothing.
 */

import {
  deterministicRoll,
  expandTrackerEvent,
  ratchetVelocities,
  strumSecOf,
} from '../src/music/trackerExpression';
import {
  GROOVE_TEMPLATES,
  grooveOffsetSteps,
  grooveVelocityScale,
  isGrooveTemplateId,
} from '../src/music/groove';
import { migrateProject, projectToLegacy } from '../src/state/migrations';
import { syncUniversalFromLegacy } from '../src/state/universalProject';
import { STARTER_PRESETS } from '../src/music/presets';
import { equal, ok, run, test } from './harness';

const STEP_SECONDS = 0.125;
const baseContext = {
  songSeed: 41,
  barIndex: 2,
  stepInBar: 4,
  trackId: 'channel-drums-1',
  stepSeconds: STEP_SECONDS,
  groove: null,
  humanize: 0,
} as const;

/* ================================================================== *
 * Probability
 * ================================================================== */

test('[V3.10] probability is deterministic per bar, step and track', () => {
  const first = deterministicRoll(41, 2, 4, 'channel-drums-1');
  const second = deterministicRoll(41, 2, 4, 'channel-drums-1');
  equal(first, second, 'the same inputs always roll the same way');
  ok(first >= 0 && first < 1, 'the roll is inside 0–1');
  ok(
    deterministicRoll(41, 3, 4, 'channel-drums-1') !== first,
    'a different bar rolls differently',
  );
  ok(
    deterministicRoll(41, 2, 4, 'channel-bass-2') !== first,
    'a different track rolls differently',
  );

  const always = expandTrackerEvent({ probability: 1 }, baseContext);
  equal(always.fires, true, 'probability 1 always fires');
  const never = expandTrackerEvent({ probability: 0 }, baseContext);
  equal(never.fires, false, 'probability 0 never fires');
  equal(never.triggers.length, 0, 'a dropped hit has no triggers');
});

test('[V3.10] 50% probability fires roughly half the time, repeatably', () => {
  const count = (): number => {
    let fired = 0;
    for (let bar = 0; bar < 200; bar += 1) {
      if (expandTrackerEvent({ probability: 0.5 }, { ...baseContext, barIndex: bar }).fires) {
        fired += 1;
      }
    }
    return fired;
  };
  const first = count();
  const second = count();
  equal(first, second, 'the same seed gives the same sequence');
  ok(first > 70 && first < 130, `about half the bars fire (${first}/200)`);
});

/* ================================================================== *
 * Ratchets
 * ================================================================== */

test('[V3.10] ratchets subdivide the step evenly', () => {
  for (const count of [1, 2, 3, 4]) {
    const expanded = expandTrackerEvent({ ratchet: count as 1 | 2 | 3 | 4 }, baseContext);
    equal(expanded.triggers.length, count, `${count}x expands into ${count} hits`);
    const spacing = STEP_SECONDS / count;
    expanded.triggers.forEach((trigger, index) => {
      ok(
        Math.abs(trigger.timeOffsetSec - index * spacing) < 1e-9,
        `${count}x hit ${index} lands on the sub-grid`,
      );
    });
    ok(
      expanded.triggers.every(
        (trigger) => trigger.timeOffsetSec < STEP_SECONDS,
      ),
      `${count}x stays inside the step window`,
    );
  }
});

test('[V3.10] ratchet slopes ramp up, down or flat', () => {
  const flat = ratchetVelocities(4, 'flat');
  equal(flat, [1, 1, 1, 1], 'flat keeps every hit equal');
  const up = ratchetVelocities(4, 'up');
  const down = ratchetVelocities(4, 'down');
  for (let index = 1; index < up.length; index += 1) {
    ok(up[index]! > up[index - 1]!, 'up slope rises');
    ok(down[index]! < down[index - 1]!, 'down slope falls');
  }
  equal(ratchetVelocities(9, 'flat').length, 4, 'ratchet is clamped to 4x');
});

/* ================================================================== *
 * Micro-timing
 * ================================================================== */

test('[V3.10] micro-timing is clamped to half a step', () => {
  const late = expandTrackerEvent({ microOffset: 0.25 }, baseContext);
  equal(Math.abs(late.timeOffsetSec - STEP_SECONDS * 0.25) < 1e-9, true, 'quarter step late');
  const clamped = expandTrackerEvent({ microOffset: 4 }, baseContext);
  equal(clamped.timeOffsetSec, STEP_SECONDS * 0.5, 'clamped at +0.5 step');
  const early = expandTrackerEvent({ microOffset: -4 }, baseContext);
  equal(early.timeOffsetSec, STEP_SECONDS * -0.5, 'clamped at −0.5 step');
});

/* ================================================================== *
 * Groove templates
 * ================================================================== */

test('[V3.10] groove templates move the off-beats and the backbeat', () => {
  equal(grooveOffsetSteps(0, 'straight'), 0, 'straight keeps the grid');
  equal(grooveOffsetSteps(1, 'mpc58'), 0.16, 'MPC 58% delays the off-beat');
  equal(grooveOffsetSteps(2, 'mpc58'), 0, 'downbeats stay locked');
  ok(grooveOffsetSteps(1, 'mpc62') > grooveOffsetSteps(1, 'mpc54'), 'more swing, later off-beat');
  equal(grooveOffsetSteps(4, 'dilla_pocket'), 0.09, 'Dilla drags the backbeat');
  equal(grooveOffsetSteps(1, 'triplet_bounce'), 1 / 3, 'triplet moves a third of a step');
  ok(grooveVelocityScale(1, 'mpc58') < 1, 'swung off-beats sit softer');
  equal(grooveVelocityScale(0, 'mpc58'), 1, 'downbeats keep full velocity');

  ok(isGrooveTemplateId('dilla_pocket'), 'a real template is recognised');
  ok(!isGrooveTemplateId('nope'), 'an unknown template is rejected');
  equal(Object.keys(GROOVE_TEMPLATES).length, 6, 'six curated grooves');
});

test('[V3.10] groove reaches the expanded event', () => {
  const grooved = expandTrackerEvent(
    {},
    { ...baseContext, stepInBar: 1, groove: 'mpc58' },
  );
  ok(Math.abs(grooved.timeOffsetSec - STEP_SECONDS * 0.16) < 1e-9, 'the off-beat lands late');
  ok(grooved.velocityScale < 1, 'and plays softer');
});

/* ================================================================== *
 * Humanise
 * ================================================================== */

test('[V3.10] humanise is bounded and repeats for one seed', () => {
  const humanized = expandTrackerEvent({}, { ...baseContext, humanize: 1 });
  const again = expandTrackerEvent({}, { ...baseContext, humanize: 1 });
  equal(humanized.timeOffsetSec, again.timeOffsetSec, 'deterministic drift');
  ok(
    Math.abs(humanized.timeOffsetSec) <= STEP_SECONDS * 0.03,
    'timing drift stays inside ±3% of a step',
  );
  ok(
    Math.abs(humanized.velocityScale - 1) <= 0.06,
    'velocity drift stays inside ±6%',
  );

  const none = expandTrackerEvent({}, { ...baseContext, humanize: 0 });
  equal(none.timeOffsetSec, 0, 'no humanise means no drift');
  equal(none.velocityScale, 1, 'and no velocity change');
});

test('[V3.10] chord strum is clamped to 0–35 ms', () => {
  equal(strumSecOf(12), 0.012, '12 ms reads as seconds');
  equal(strumSecOf(500), 0.035, 'over-long strum clamps at 35 ms');
  equal(strumSecOf(undefined), 0, 'no strum means zero');
});

test('[V3.10] tracker columns survive the schema round trip', () => {
  const base = STARTER_PRESETS[0].project;
  const tracks = {
    ...base.tracks,
    hook: base.tracks.hook.map((step, index) =>
      index === 3
        ? {
            ...step,
            active: true,
            ratchet: 3 as const,
            probability: 0.5,
            microOffset: 0.125,
            ratchetSlope: 'up' as const,
            strumMs: 12,
          }
        : step,
    ),
  };

  const { project } = migrateProject({ ...base, tracks }, { persona: 'phonk' });
  const back = projectToLegacy(project);
  const step = back.tracks.hook[3]!;

  equal(step.ratchet, 3, 'ratchet survives legacy → schema 2 → legacy');
  equal(step.probability, 0.5, 'probability survives the round trip');
  equal(step.microOffset, 0.125, 'micro-timing survives the round trip');
  equal(step.ratchetSlope, 'up', 'ratchet slope survives the round trip');
  equal(step.strumMs, 12, 'chord strum survives the round trip');
  equal(back.tracks.hook[0]!.ratchet, undefined, 'default columns stay absent');
});

test('[V3.10] a deck sync keeps groove and humanise', () => {
  const base = migrateProject(STARTER_PRESETS[0].project, { persona: 'phonk' }).project;
  const legacy = {
    ...projectToLegacy(base),
    grooveTemplate: 'dilla_pocket' as const,
    humanize: 0.35,
  };

  const synced = syncUniversalFromLegacy(base, legacy);
  equal(synced.musical.grooveTemplate, 'dilla_pocket', 'the sync keeps the groove pocket');
  equal(synced.musical.humanize, 0.35, 'the sync keeps humanise');
});

void run();
