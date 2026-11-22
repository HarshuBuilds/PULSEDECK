/**
 * PulseDeck — built-in demo agent (v0.4).
 *
 * A choreographed six-step producer session that runs entirely in the browser
 * through the same ActionDispatcher and Ghost Cursor an external agent drives.
 * This is what the hosted build (and any judge without a terminal) uses, so it
 * must never touch the local bridge.
 */

import type { AgentAction } from '../types/studio';

export interface DemoStep {
  /** Short internal name for the step. */
  label: string;
  actions: AgentAction[];
}

export const DEMO_STEPS: DemoStep[] = [
  {
    label: 'Lock the stage',
    actions: [
      {
        type: 'set_stage',
        bpm: 142,
        scale: 'D_phrygian',
        title: 'GHOST SESSION',
        swing: 0.54,
        note: '🤖 Agent connected • Locking D Phrygian at 142 BPM',
      },
    ],
  },
  {
    label: 'Sculpt drums',
    actions: [
      {
        type: 'sculpt_drums',
        euclidean: { pulses: 7, steps: 16 },
        humanize: 0.2,
        note: '🥁 Sculpting a seven-hit kick grid',
      },
    ],
  },
  {
    label: 'Lay 808',
    actions: [
      {
        type: 'lay_bassline',
        degrees: [0, -1, 0, 3, 0, -1, 5, 3],
        glideEvery: 3,
        note: '🔊 Sliding the 808 through the sub octave',
      },
    ],
  },
  {
    label: 'Write the hook',
    actions: [
      {
        type: 'add_hook',
        degrees: [7, 10, 8, 12, 10, 8],
        voice: 'cowbell',
        note: '🎹 Adding the metallic cowbell hook',
      },
    ],
  },
  {
    label: 'Pad + macros',
    actions: [
      {
        type: 'add_pad',
        degrees: [0, 2, 4, 3],
        voices: 4,
        note: '🌫️ Spreading four-voice pad chords',
      },
      {
        type: 'set_macros',
        drive: 0.84,
        sidechain: 0.7,
        swing: 0.56,
        filterHz: 9600,
        note: '🎛️ Riding drive and pump into place',
      },
    ],
  },
  {
    label: 'Arrange the drop',
    actions: [
      {
        type: 'arrange_timeline',
        sections: [
          {
            id: 'intro',
            name: 'INTRO',
            bars: 4,
            activeTracks: ['drums', 'pad'],
            filterTargetHz: 5200,
            driveTarget: 0.44,
          },
          {
            id: 'drop',
            name: 'MAIN DROP',
            bars: 8,
            activeTracks: ['drums', 'bass808', 'hook', 'pad'],
            filterTargetHz: 14000,
            driveTarget: 0.86,
          },
          {
            id: 'break',
            name: 'BREAK',
            bars: 4,
            activeTracks: ['bass808', 'pad'],
            filterTargetHz: 4200,
            driveTarget: 0.58,
          },
          {
            id: 'outro',
            name: 'OUTRO',
            bars: 4,
            activeTracks: ['drums', 'hook'],
            filterTargetHz: 9000,
            driveTarget: 0.7,
          },
        ],
        note: '🎬 Arranging a 20-bar drop timeline',
      },
      {
        type: 'transport',
        command: 'play',
        note: '▶️ Rolling the demo session',
      },
    ],
  },
];

/** Flattened choreography, in playback order. */
export const DEMO_ACTIONS: AgentAction[] = DEMO_STEPS.flatMap((step) => step.actions);

/**
 * v1.7 — three built-in demo modes so the hosted deck can show more than one
 * genre without a bridge. The matching scenario is chosen from Sonic DNA.
 */
export interface DemoScenario {
  id: 'phonk_drop' | 'romantic_score' | 'jazz_club';
  name: string;
  description: string;
  steps: DemoStep[];
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'phonk_drop',
    name: 'Phonk drop',
    description: 'Euclidean drums, sliding 808, cowbell hook and a 20-bar drop timeline.',
    steps: DEMO_STEPS,
  },
  {
    id: 'romantic_score',
    name: 'Romantic score',
    description: 'A 3/4 orchestral waltz with piano, strings, horns, timpani and hall space.',
    steps: [
      {
        label: 'Set the concert stage',
        actions: [
          {
            type: 'set_stage',
            bpm: 96,
            scale: 'F_minor',
            title: 'GHOST WALTZ',
            swing: 0,
            note: '🤖 Agent connected · Tuning F minor at 96 BPM',
          },
          {
            type: 'set_meter',
            timeSignature: '3/4',
            note: '🎼 Setting a 3/4 waltz meter',
          },
        ],
      },
      {
        label: 'Call the orchestra',
        actions: [
          {
            type: 'load_ensemble',
            ensembleId: 'romantic_orchestra',
            mode: 'replace',
            note: '🎻 Seating piano, solo violin, cello, horns and timpani',
          },
        ],
      },
      {
        label: 'Open the hall',
        actions: [
          {
            type: 'set_acoustics',
            space: 'hall',
            note: '🏛 Opening up the concert hall tail',
          },
          { type: 'transport', command: 'play', note: '▶️ Rolling the orchestral demo' },
        ],
      },
    ],
  },
  {
    id: 'jazz_club',
    name: 'Jazz club',
    description: 'A-minor swing with upright bass, Rhodes comping, tenor sax and brush kit.',
    steps: [
      {
        label: 'Set the club',
        actions: [
          {
            type: 'set_stage',
            bpm: 132,
            scale: 'A_dorian',
            title: 'GHOST QUARTET',
            swing: 0.62,
            note: '🤖 Agent connected · A Dorian at 132 BPM with swing',
          },
        ],
      },
      {
        label: 'Call the quartet',
        actions: [
          {
            type: 'load_ensemble',
            ensembleId: 'jazz_quartet',
            mode: 'replace',
            note: '🎷 Seating upright bass, Rhodes, tenor sax and brushes',
          },
        ],
      },
      {
        label: 'Set the room',
        actions: [
          {
            type: 'set_acoustics',
            space: 'studio',
            note: '🎙 Tight club room for the quartet',
          },
          { type: 'transport', command: 'play', note: '▶️ Rolling the jazz demo' },
        ],
      },
    ],
  },
];

/** Pick the demo character that matches the learned persona. */
export function demoScenarioFor(persona: string): DemoScenario {
  if (persona === 'orchestral') return DEMO_SCENARIOS[1] as DemoScenario;
  if (persona === 'jazz' || persona === 'world') return DEMO_SCENARIOS[2] as DemoScenario;
  return DEMO_SCENARIOS[0] as DemoScenario;
}

export function demoActionsFor(persona: string): AgentAction[] {
  return demoScenarioFor(persona).steps.flatMap((step) => step.actions);
}
