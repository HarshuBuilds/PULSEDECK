/**
 * Background-safe WorkerTicker unit test (exercises setInterval fallback in Node).
 */

import { WorkerTicker } from '../src/audio/workerTicker';
import { equal, ok, run, test } from './harness';

test('WorkerTicker starts, ticks and stops cleanly in fallback mode', async () => {
  const ticker = new WorkerTicker();
  equal(ticker.usingWorker, false, 'Node environment uses fallback cleanly');

  let count = 0;
  ticker.start(10, () => {
    count += 1;
  });

  await new Promise((resolve) => setTimeout(resolve, 65));
  ticker.stop();
  const afterStop = count;
  ok(afterStop >= 2, `fired ${afterStop} ticks before stopping`);

  await new Promise((resolve) => setTimeout(resolve, 35));
  equal(count, afterStop, 'no ticks fire after stop()');
  ticker.dispose();
});

void run();
