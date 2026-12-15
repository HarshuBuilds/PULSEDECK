/**
 * Regression: the agent bridge effect depends on the callbacks passed from
 * `useStudioDeck`. `useDeckHistory` and `useStageNarration` used to return a
 * fresh function on every render, which closed and reopened `/agent/stream` in
 * a loop and left the bridge stuck at "connecting". These hooks must keep
 * stable callback identities across renders.
 */

import { installJsdomGlobals } from './jsdomSetup';
import { useDeckHistory } from '../src/hooks/useDeckHistory';
import { useStageNarration } from '../src/hooks/stageNarration';
import { equal, ok, run, test } from './harness';

test('[HOOKS] history and narration callbacks keep stable identities across renders', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost:4400/',
    pretendToBeVisual: true,
  });
  installJsdomGlobals(dom.window);

  const [react, reactDom] = await Promise.all([
    import('react'),
    import('react-dom/client'),
  ]);

  const snapshots: Array<Record<string, unknown>> = [];
  let bump: () => void = () => undefined;

  function Probe() {
    const [count, setCount] = react.useState(0);
    bump = () => setCount((value) => value + 1);
    const history = useDeckHistory();
    const narration = useStageNarration();
    snapshots.push({
      record: history.record,
      clear: history.clear,
      takeUndo: history.takeUndo,
      takeRedo: history.takeRedo,
      pushPill: narration.pushPill,
      showFeedback: narration.showFeedback,
      showCursor: narration.showCursor,
      flashTrack: narration.flashTrack,
    });
    return react.createElement('div', null, String(count));
  }

  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = reactDom.createRoot(container);

  await react.act(async () => {
    root.render(react.createElement(Probe));
    await Promise.resolve();
  });
  await react.act(async () => {
    bump();
    await Promise.resolve();
  });

  ok(snapshots.length >= 2, 'the probe rendered at least twice');
  const first = snapshots[0]!;
  const second = snapshots[snapshots.length - 1]!;
  for (const key of Object.keys(first)) {
    equal(first[key], second[key], `${key} keeps the same identity after a re-render`);
  }

  await react.act(async () => {
    root.unmount();
  });
  container.remove();
});

void run();
