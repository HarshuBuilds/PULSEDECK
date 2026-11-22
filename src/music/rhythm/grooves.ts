/**
 * PulseDeck v2.6 — groove library (P2).
 *
 * A groove is the drum/bass relationship for one genre: which drum pattern the
 * kit plays, how far it swings, and which bass pattern locks to it. Templates
 * select a groove by id so the same knowledge is reused instead of retyped.
 */

import type { ScriptPattern } from '../script';

export interface GrooveDefinition {
  id: string;
  name: string;
  pattern: ScriptPattern;
  swing: number;
  bassPattern: ScriptPattern;
  /** True when the bass is written to interlock with the kick, not just follow chords. */
  bassLock: boolean;
  note: string;
}

export const GROOVES: Record<string, GrooveDefinition> = {
  swing_ride: {
    id: 'swing_ride',
    name: 'Swing ride',
    pattern: 'shuffle',
    swing: 0.28,
    bassPattern: 'walking',
    bassLock: true,
    note: 'Ride-led swing; the walking bass keeps quarter-note motion under it.',
  },
  four_floor: {
    id: 'four_floor',
    name: 'Four on the floor',
    pattern: 'four_on_floor',
    swing: 0,
    bassPattern: 'eighths',
    bassLock: true,
    note: 'Kick every beat; the bass answers on the offbeats.',
  },
  backbeat: {
    id: 'backbeat',
    name: 'Backbeat',
    pattern: 'kick_snare',
    swing: 0,
    bassPattern: 'eighths',
    bassLock: true,
    note: 'Kick on 1/3, snare on 2/4, bass locked to the kick.',
  },
  boom_bap: {
    id: 'boom_bap',
    name: 'Boom bap',
    pattern: 'kick_snare',
    swing: 0.2,
    bassPattern: 'walking',
    bassLock: true,
    note: 'Lazy swing over a hard backbeat; bass walks into the next bar.',
  },
  trap_rolls: {
    id: 'trap_rolls',
    name: 'Trap rolls',
    pattern: 'breakbeat',
    swing: 0,
    bassPattern: 'root',
    bassLock: true,
    note: 'Syncopated hats and 808 roots; space between hits is part of the groove.',
  },
  double_kick: {
    id: 'double_kick',
    name: 'Double kick',
    pattern: 'breakbeat',
    swing: 0,
    bassPattern: 'eighths',
    bassLock: true,
    note: 'Continuous kick motion under palm-muted riffs.',
  },
  brushed_shuffle: {
    id: 'brushed_shuffle',
    name: 'Brushed shuffle',
    pattern: 'shuffle',
    swing: 0.24,
    bassPattern: 'walking',
    bassLock: false,
    note: 'Brushes rather than sticks; the bass floats instead of locking.',
  },
  tabla_pulse: {
    id: 'tabla_pulse',
    name: 'Tabla pulse',
    pattern: 'four_on_floor',
    swing: 0,
    bassPattern: 'root',
    bassLock: true,
    note: 'Hand-percussion pulse with a drone-like root bass.',
  },
};

export const GROOVE_IDS = Object.keys(GROOVES);

export function getGroove(id: string): GrooveDefinition {
  return GROOVES[id] ?? GROOVES.backbeat!;
}
