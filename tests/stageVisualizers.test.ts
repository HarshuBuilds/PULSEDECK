/**
 * Pure geometry & math unit tests for the 6-theme 2D VisualStage engine.
 */

import {
  computeStepStripLayout,
  createStageMotionState,
  rgba,
  sampleSymmetricBin,
  sampleSymmetricSmooth,
  stepStageMotion,
} from '../src/stage/stageVisualizers';
import { equal, ok, run, test } from './harness';

test('sampleSymmetricBin closes cleanly with zero seam jump at 12 oclock', () => {
  const bins = new Uint8Array(512);
  for (let i = 0; i < bins.length; i += 1) {
    bins[i] = Math.round(((i * 37) % 255));
  }

  const start = sampleSymmetricBin(bins, 0);
  const end = sampleSymmetricBin(bins, 1);
  equal(start, end, 't=0 and t=1 evaluate to the exact same radius sample');

  for (const t of [0.05, 0.15, 0.25, 0.35, 0.45]) {
    const left = sampleSymmetricBin(bins, t);
    const right = sampleSymmetricBin(bins, 1 - t);
    ok(
      Math.abs(left - right) < 1e-6,
      `symmetric mirror matches at t=${t} (${left}) vs t=${1 - t} (${right})`,
    );
  }
});

test('sampleSymmetricBin returns 0 gracefully when bins are null or empty', () => {
  equal(sampleSymmetricBin(null, 0.5), 0, 'null bins return 0');
  equal(sampleSymmetricBin(new Uint8Array(0), 0.5), 0, 'empty bins return 0');
});

test('sampleSymmetricSmooth interpolates seamlessly with zero seam jump', () => {
  const bars = new Float32Array(64);
  for (let i = 0; i < bars.length; i += 1) {
    bars[i] = (i % 7) / 7;
  }
  const start = sampleSymmetricSmooth(bars, 0);
  const end = sampleSymmetricSmooth(bars, 1);
  ok(Math.abs(start - end) < 1e-6, 't=0 matches t=1');
  for (const t of [0.1, 0.25, 0.4]) {
    const a = sampleSymmetricSmooth(bars, t);
    const b = sampleSymmetricSmooth(bars, 1 - t);
    ok(Math.abs(a - b) < 1e-6, `smoothed mirror matches at t=${t}`);
  }
  equal(sampleSymmetricSmooth(new Float32Array(0), 0.3), 0, 'empty bars return 0');
});

test('stepStageMotion models smooth platter inertia and tonearm glide', () => {
  const state = createStageMotionState();
  const bins = new Uint8Array(512).fill(180);

  // Spin up over 1.2s of playback
  for (let i = 0; i < 60; i += 1) {
    stepStageMotion(state, {
      bins,
      bass: 0.7,
      mid: 0.5,
      playing: true,
      animate: true,
      dt: 0.02,
    });
  }
  const playingVel = state.platterVel;
  const engagedArm = state.armEngage;
  ok(playingVel > 1.8, `platter spun up smoothly (${playingVel.toFixed(2)})`);
  ok(engagedArm > 0.9, `tonearm engaged smoothly onto groove (${engagedArm.toFixed(2)})`);

  // Coast down on pause (does not snap instantaneously to 0)
  stepStageMotion(state, {
    bins: null,
    bass: 0,
    mid: 0,
    playing: false,
    animate: true,
    dt: 0.02,
  });
  ok(
    state.platterVel < playingVel && state.platterVel > 1.5,
    `platter coasts down smoothly with inertia (${state.platterVel.toFixed(2)})`,
  );

  for (let i = 0; i < 90; i += 1) {
    stepStageMotion(state, {
      bins: null,
      bass: 0,
      mid: 0,
      playing: false,
      animate: true,
      dt: 0.02,
    });
  }
  ok(state.platterVel < 0.35, `platter settles to idle drift (${state.platterVel.toFixed(2)})`);
  ok(state.armEngage < 0.05, `tonearm parks cleanly off platter (${state.armEngage.toFixed(2)})`);
});

test('stepStageMotion holds peaks briefly then drops them under gravity', () => {
  const state = createStageMotionState();
  const loud = new Uint8Array(512).fill(230);

  for (let i = 0; i < 15; i += 1) {
    stepStageMotion(state, {
      bins: loud,
      bass: 0.8,
      mid: 0.6,
      playing: true,
      animate: true,
      dt: 0.02,
    });
  }
  const peakHigh = state.peaks[4] ?? 0;
  ok(peakHigh > 0.7, `peak captured impulse (${peakHigh.toFixed(2)})`);

  // Cut signal: bars decay faster than peak cap initially, then gravity pulls peak down
  for (let i = 0; i < 10; i += 1) {
    stepStageMotion(state, {
      bins: null,
      bass: 0,
      mid: 0,
      playing: false,
      animate: true,
      dt: 0.02,
    });
  }
  ok(
    (state.peaks[4] ?? 0) > (state.bars[4] ?? 0),
    `peak cap lags above decaying bar (${state.peaks[4]?.toFixed(2)} > ${state.bars[4]?.toFixed(2)})`,
  );

  for (let i = 0; i < 80; i += 1) {
    stepStageMotion(state, {
      bins: null,
      bass: 0,
      mid: 0,
      playing: false,
      animate: true,
      dt: 0.02,
    });
  }
  ok((state.peaks[4] ?? 1) < 0.05, `peak cap settled to floor (${state.peaks[4]?.toFixed(2)})`);
});

test('computeStepStripLayout avoids bottom-left and bottom-right HUD cards on desktop', () => {
  for (const w of [760, 960, 1280, 1440]) {
    const layout = computeStepStripLayout(w, 244, 16);
    ok(layout.visible, `step strip visible at width ${w}`);
    ok(layout.x >= 236, `left edge (${layout.x}) clears bottom-left HUD card at width ${w}`);
    ok(
      layout.x + layout.width <= w - 216,
      `right edge (${layout.x + layout.width}) clears bottom-right lane LEDs at width ${w}`,
    );
  }
});

test('computeStepStripLayout lifts above bottom HUD row on narrow mobile viewports', () => {
  const layout = computeStepStripLayout(336, 222, 16);
  ok(layout.visible, 'step strip stays visible at 336px');
  ok(layout.y <= 222 - 50, `lifted above bottom cards (y=${layout.y})`);
  ok(layout.x >= 16 && layout.x + layout.width <= 320, 'stays inside horizontal bounds');
});

test('rgba expands shorthand hex and clamps alpha safely', () => {
  equal(rgba('#f80', 0.5), 'rgba(255, 136, 0, 0.5)', 'shorthand hex expands cleanly');
  equal(rgba('#00e5ff', 2), 'rgba(0, 229, 255, 1)', 'alpha above 1 clamps to 1');
  equal(rgba('#00e5ff', -1), 'rgba(0, 229, 255, 0)', 'alpha below 0 clamps to 0');
});

void run();
