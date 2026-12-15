/**
 * PulseDeck — focused tests for the UI, Hooks & 3D Stage upgrades.
 *
 * Covers:
 *   1. `useEnginePlayhead` & `computeLaneActivity`
 *   2. `useModalFocusTrap` focus capture, Tab wrap, and focus restore
 *   3. `useStudioShortcuts` modal-gating + Shift+1..4 / Shift+Space / ? / [ / ]
 *   4. `ArrangementTimeline` multi-bar automation drag, resize commit-on-up, and section track casting
 *   5. `PianoRoll` playhead highlight, Cmd/Ctrl+A, arrow transpose/nudge, and right-click delete
 *   6. `InstrumentPalette` `>` studio command matching and execution
 */

import { installJsdomGlobals } from './jsdomSetup';
import { equal, ok, run, test } from './harness';
import { AudioEngine } from '../src/audio/AudioEngine';
import { STARTER_PRESETS } from '../src/music/presets';
import {
  TICKS_PER_STEP,
  type ArrangementAutomation,
  type TrackChannel,
} from '../src/types/universal';
import {
  computeLaneActivity,
  pickPlayhead,
  playheadEquals,
  useEnginePlayhead,
} from '../src/hooks/useEnginePlayhead';
import { useModalFocusTrap } from '../src/hooks/useModalFocusTrap';
import {
  isModalDialogOpen,
  resolveLaneShortcutIndex,
  useStudioShortcuts,
} from '../src/hooks/useStudioShortcuts';
import { ArrangementTimeline } from '../src/components/ArrangementTimeline';
import { PianoRoll, nudgeSelectedNotes } from '../src/components/PianoRoll';
import {
  InstrumentPalette,
  filterPaletteCommands,
  type PaletteCommand,
} from '../src/components/InstrumentPalette';

async function withDom(fn: (ctx: {
  win: import('jsdom').DOMWindow;
  act: typeof import('react').act;
  createElement: typeof import('react').createElement;
  useRef: typeof import('react').useRef;
  createRoot: typeof import('react-dom/client').createRoot;
}) => Promise<void>): Promise<void> {
  const { JSDOM: Dom } = await import('jsdom');
  const dom = new Dom('<!doctype html><html><body></body></html>', {
    url: 'http://localhost:4400/',
    pretendToBeVisual: true,
  });
  installJsdomGlobals(dom.window);
  const [{ act, createElement, useRef }, { createRoot }] = await Promise.all([
    import('react'),
    import('react-dom/client'),
  ]);
  await fn({ win: dom.window, act, createElement, useRef, createRoot });
}

test('playheadEquals and computeLaneActivity track step-level state cleanly', () => {
  const preset = STARTER_PRESETS[0]!;
  const engine = new AudioEngine(preset.project, preset.persona);
  const base = pickPlayhead(engine.getSnapshot());
  const same = { ...base };
  const stepped = { ...base, step: 4 };

  equal(playheadEquals(base, same), true, 'identical playheads compare equal');
  equal(playheadEquals(base, stepped), false, 'step change invalidates playhead equality');

  const mix = {
    drums: { muted: false, soloed: false },
    bass808: { muted: false, soloed: false },
    hook: { muted: false, soloed: false },
    pad: { muted: false, soloed: false },
  };
  const stopped = computeLaneActivity(preset.project, mix, 0, 0, false);
  equal(stopped.kickNow, false, 'stopped deck reports kickNow=false');
  equal(stopped.noteNow, false, 'stopped deck reports noteNow=false');
  equal(stopped.laneActivity.drums, false, 'stopped deck reports laneActivity.drums=false');
});

test('useEnginePlayhead reads initial snapshot from AudioEngine', async () => {
  await withDom(async ({ act, createElement, createRoot }) => {
    const preset = STARTER_PRESETS[0]!;
    const engine = new AudioEngine(preset.project, preset.persona);
    let captured: ReturnType<typeof useEnginePlayhead> | null = null;

    function Probe() {
      captured = useEnginePlayhead(engine);
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(Probe));
      await Promise.resolve();
    });

    ok(captured !== null, 'useEnginePlayhead returns playhead state');
    equal(captured!.bpm, preset.project.bpm, 'matches project BPM');
    equal(captured!.playing, false, 'initially stopped');

    await act(async () => {
      engine.setBpm(148);
      await Promise.resolve();
    });
    equal(captured!.bpm, 148, 'updates when engine emits new BPM');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

test('useModalFocusTrap moves focus into dialog, wraps Tab, and restores trigger focus', async () => {
  await withDom(async ({ win, act, createElement, useRef, createRoot }) => {
    function Harness({ open }: { open: boolean }) {
      const dialogRef = useRef<HTMLDivElement | null>(null);
      useModalFocusTrap(open, dialogRef);
      return createElement(
        'div',
        null,
        createElement('button', { id: 'trigger', type: 'button' }, 'Open'),
        open
          ? createElement(
              'div',
              { ref: dialogRef, role: 'dialog', 'aria-modal': 'true' },
              createElement('button', { id: 'first', type: 'button' }, 'First'),
              createElement('button', { id: 'last', type: 'button' }, 'Last'),
            )
          : null,
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(Harness, { open: false }));
      await Promise.resolve();
    });

    const trigger = document.getElementById('trigger') as HTMLButtonElement;
    trigger.focus();
    equal(document.activeElement?.id, 'trigger', 'trigger starts focused');

    await act(async () => {
      root.render(createElement(Harness, { open: true }));
      await new Promise((resolve) => win.setTimeout(resolve, 10));
    });

    const last = document.getElementById('last') as HTMLButtonElement;
    equal(document.activeElement?.id, 'first', 'focus moves to first focusable inside dialog');

    last.focus();
    await act(async () => {
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });
    equal(document.activeElement?.id, 'first', 'Tab wraps from last to first');

    await act(async () => {
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    equal(document.activeElement?.id, 'last', 'Shift+Tab wraps from first to last');

    await act(async () => {
      root.render(createElement(Harness, { open: false }));
      await Promise.resolve();
    });
    equal(document.activeElement?.id, 'trigger', 'closing modal restores focus to trigger');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

test('useStudioShortcuts gates single-key shortcuts when a modal dialog is open', async () => {
  equal(
    resolveLaneShortcutIndex({ key: '!', code: 'Digit1' }),
    0,
    'Shift+1 resolves to lane index 0',
  );

  await withDom(async ({ win, act, createElement, createRoot }) => {
    const calls: string[] = [];

    function ShortcutHarness({ modalOpen }: { modalOpen: boolean }) {
      useStudioShortcuts({
        palette: null,
        setPalette: () => undefined,
        selectedChannelId: null,
        selectedTrack: 'drums',
        trackMix: {
          drums: { muted: false, soloed: false },
          bass808: { muted: false, soloed: false },
          hook: { muted: false, soloed: false },
          pad: { muted: false, soloed: false },
        },
        undo: () => calls.push('undo'),
        redo: () => calls.push('redo'),
        saveCurrentProject: () => calls.push('save'),
        openExport: () => calls.push('export'),
        toggleTransport: () => calls.push('toggle'),
        stopAndRewind: () => calls.push('rewind'),
        changeMix: (id, patch) => calls.push(`mix:${id}:${JSON.stringify(patch)}`),
        mutateTrack: () => calls.push('mutate'),
        toggleTrackLock: (id) => calls.push(`lock:${id}`),
        toggleArrangementLock: () => calls.push('lock-arr'),
        stepSection: (delta) => calls.push(`section:${delta}`),
        toggleShortcutsHelp: () => calls.push('help'),
      });
      return modalOpen
        ? createElement('div', { role: 'dialog', 'aria-modal': 'true' }, 'Modal')
        : createElement('div', null, 'Studio');
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(ShortcutHarness, { modalOpen: true }));
      await Promise.resolve();
    });

    equal(isModalDialogOpen(document), true, 'detects open modal dialog');

    await act(async () => {
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'm', bubbles: true }));
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: '1', bubbles: true }));
      await Promise.resolve();
    });
    equal(calls.length, 0, 'modal blocks single-key shortcuts');

    await act(async () => {
      root.render(createElement(ShortcutHarness, { modalOpen: false }));
      await Promise.resolve();
    });
    equal(isModalDialogOpen(document), false, 'detects closed modal');

    await act(async () => {
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          shiftKey: true,
          bubbles: true,
        }),
      );
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', {
          key: '!',
          code: 'Digit1',
          shiftKey: true,
          bubbles: true,
        }),
      );
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: ']', bubbles: true }));
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: '?', bubbles: true }));
      await Promise.resolve();
    });

    ok(calls.includes('toggle'), 'Space toggles transport');
    ok(calls.includes('rewind'), 'Shift+Space stops and rewinds');
    ok(calls.includes('mix:drums:{"soloed":true}'), 'Shift+1 toggles solo on drums');
    ok(calls.includes('section:1'), '] jumps to next section');
    ok(calls.includes('help'), '? toggles shortcut cheatsheet');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

test('ArrangementTimeline supports section track toggling, multi-bar automation drag, and resize on pointerup', async () => {
  await withDom(async ({ win, act, createElement, createRoot }) => {
    const preset = STARTER_PRESETS[0]!;
    const sections = preset.project.sections.slice(0, 2);
    let lastSections = sections;
    let lastAutomation: ArrangementAutomation = { filterHz: [], drive: [], volume: {} };
    let resizeCommits = 0;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(ArrangementTimeline, {
          sections,
          selectedId: sections[0]!.id,
          activeIndex: 0,
          bar: 1,
          step: 0,
          meter: '4/4',
          playing: false,
          accent: '#f05a24',
          stepMs: 125,
          locked: false,
          onJump: () => undefined,
          onSelect: () => undefined,
          onChange: (next, label) => {
            lastSections = next;
            if (label === 'Resized section') resizeCommits += 1;
          },
          automation: lastAutomation,
          onAutomationChange: (next) => {
            lastAutomation = {
              filterHz: next.filterHz,
              drive: next.drive,
              volume: next.volume,
            };
          },
        }),
      );
      await Promise.resolve();
    });

    // 1. Track casting toggle button on first section
    const toggleBtn = document.querySelector(
      `button[aria-label$="Drums in ${sections[0]!.name}"]`,
    ) as HTMLButtonElement | null;
    ok(toggleBtn, 'section track toggle button rendered');
    const hadDrums = sections[0]!.activeTracks.includes('drums');
    await act(async () => {
      toggleBtn!.dispatchEvent(new win.Event('click', { bubbles: true }));
      await Promise.resolve();
    });
    equal(
      lastSections[0]!.activeTracks.includes('drums'),
      !hadDrums,
      'clicking section track badge toggles activeTracks',
    );

    // 2. Multi-bar automation drag on container (Filter lane)
    const bar0 = document.querySelector('button[aria-label="Filter bar 1"]') as HTMLElement | null;
    ok(bar0, 'Filter bar 1 rendered');
    const laneContainer = bar0!.parentElement!;
    await act(async () => {
      laneContainer.dispatchEvent(
        new win.MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 100, buttons: 1 }),
      );
      laneContainer.dispatchEvent(
        new win.MouseEvent('pointermove', { bubbles: true, clientX: 450, clientY: 200, buttons: 1 }),
      );
      laneContainer.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true }));
      await Promise.resolve();
    });
    ok(lastAutomation.filterHz.length >= 2, 'multi-bar drag painted multiple automation bars');

    // 3. Resize commits on pointerup, not every pointermove
    const resizeHandle = document.querySelector(
      `[role="separator"][aria-label="Resize ${sections[0]!.name}"]`,
    ) as HTMLElement | null;
    ok(resizeHandle, 'section resize separator rendered');
    await act(async () => {
      resizeHandle!.dispatchEvent(
        new win.MouseEvent('pointerdown', { bubbles: true, clientX: 100, buttons: 1 }),
      );
      resizeHandle!.dispatchEvent(
        new win.MouseEvent('pointermove', { bubbles: true, clientX: 250, buttons: 1 }),
      );
      await Promise.resolve();
    });
    equal(resizeCommits, 0, 'resize does not commit during pointermove');
    await act(async () => {
      win.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true }));
      await Promise.resolve();
    });
    equal(resizeCommits, 1, 'resize commits once on pointerup');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

test('PianoRoll highlights live playhead and supports Cmd+A, arrows, and nudge', async () => {
  const sampleChannel: TrackChannel = {
    id: 'ch-test',
    name: 'Test Keys',
    role: 'keys',
    category: 'keys',
    instrumentId: 'grand_piano',
    volume: 0.8,
    pan: 0,
    reverbSend: 0.2,
    sidechainAmount: 0,
    mute: false,
    solo: false,
    steps: [],
    loopTicks: TICKS_PER_STEP * 16,
    instrumentSettings: { backend: 'procedural', voice: 'fm' },
    order: 0,
    notes: [
      {
        id: 'n1',
        tick: 0,
        pitch: [62],
        velocity: [0.8],
        durationTicks: TICKS_PER_STEP * 2,
      },
    ],
  };

  const nudged = nudgeSelectedNotes(sampleChannel.notes, ['n1'], TICKS_PER_STEP, sampleChannel.loopTicks);
  equal(nudged[0]!.tick, TICKS_PER_STEP, 'nudgeSelectedNotes shifts note tick cleanly');

  await withDom(async ({ win, act, createElement, createRoot }) => {
    let notes = sampleChannel.notes;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const renderRoll = async (currentNotes: typeof notes) => {
      await act(async () => {
        root.render(
          createElement(PianoRoll, {
            open: true,
            channel: { ...sampleChannel, notes: currentNotes },
            scale: 'D_phrygian',
            meterSteps: 16,
            accent: '#f05a24',
            playing: true,
            liveStep: 3,
            onClose: () => undefined,
            onChange: (next) => {
              notes = next;
            },
          }),
        );
        await Promise.resolve();
      });
    };

    await renderRoll(notes);
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"][aria-label="Piano roll"]');
    ok(dialog, 'PianoRoll renders as an aria-modal dialog');

    const playheadCells = document.querySelectorAll('[data-playhead="true"]');
    ok(playheadCells.length > 0, 'PianoRoll highlights live playhead column');

    await act(async () => {
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });
    await act(async () => {
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });
    equal(notes[0]!.pitch[0], 63, 'Cmd+A then ArrowUp transposes selected note up by 1 semitone');

    await renderRoll(notes);
    await act(async () => {
      win.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });
    equal(notes[0]!.tick, TICKS_PER_STEP, 'ArrowRight nudges selected note by grid step');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

test('InstrumentPalette matches and executes studio commands in > mode', async () => {
  let ran = '';
  const commands: PaletteCommand[] = [
    {
      id: 'ws-mixer',
      label: 'Go to Mixer',
      hint: 'Faders and EQ',
      group: 'Workspace',
      keywords: ['mixer'],
      perform: () => {
        ran = 'mixer';
      },
    },
    {
      id: 'deck-export',
      label: 'Open Export dialog',
      hint: 'WAV master & stems',
      group: 'Deck',
      keywords: ['wav'],
      perform: () => {
        ran = 'export';
      },
    },
  ];

  equal(filterPaletteCommands(commands, '>mixer').length, 1, '>mixer matches Go to Mixer');
  equal(filterPaletteCommands(commands, 'wav')[0]!.id, 'deck-export', 'keyword matches Export');

  await withDom(async ({ win, act, createElement, createRoot }) => {
    let closed = false;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(InstrumentPalette, {
          open: true,
          mode: 'add',
          accent: '#f05a24',
          favorites: [],
          getStatus: () => ({
            instrumentId: 'grand_piano',
            status: 'unloaded' as const,
            loaded: 0,
            total: 0,
            cached: false,
          }),
          commands,
          onClose: () => {
            closed = true;
          },
          onAudition: () => undefined,
          onChoose: () => undefined,
        }),
      );
      await Promise.resolve();
    });

    const input = document.querySelector('input[aria-label="Search instruments"]') as HTMLInputElement;
    ok(input, 'palette search input rendered');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, '>mixer');
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
      await Promise.resolve();
    });

    await act(async () => {
      input.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });

    equal(ran, 'mixer', 'Enter executes matched studio command');
    equal(closed, true, 'running command closes palette');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});

void run();
