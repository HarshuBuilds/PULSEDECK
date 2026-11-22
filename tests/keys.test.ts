/**
 * PulseDeck v2.5 — Keys & polish (P4).
 *
 * The studio composes in 12 roots × 8 modes. The four 1.0 key ids must stay
 * byte-identical (same root MIDI, same intervals, same labels), and every new
 * key must expose a complete, ascending degree table.
 */

import {
  DEGREE_RANGE,
  KEY_IDS,
  KEY_MODES,
  KEY_ROOTS,
  SCALES,
  SCALE_FREQUENCIES,
  degreeToMidi,
  degreeToHz,
  keyMode,
  keyRoot,
} from '../src/music/scales';
import { resolveScaleName } from '../src/music/composer';
import { theoryForLegacyScale } from '../src/music/theory';
import { SCALE_TONIC } from '../src/state/migrations';
import { ROLE_DEFAULTS } from '../src/state/universalProject';
import { TRACK_ROLES } from '../src/types/universal';
import { INSTRUMENT_CATALOG } from '../src/audio/instrumentCatalog';
import { equal, ok, run, test } from './harness';

test('[V2.5] all 12 roots × 8 modes are legal keys', () => {
  equal(KEY_ROOTS.length, 12, 'twelve chromatic roots');
  equal(KEY_MODES.length, 8, 'eight modes');
  equal(KEY_IDS.length, 96, '12 × 8 legal key ids');
  for (const id of KEY_IDS) {
    ok(SCALES[id] !== undefined, `${id} has a definition`);
    ok(SCALE_FREQUENCIES[id] !== undefined, `${id} has a frequency table`);
    equal(SCALES[id].intervals.length >= 5, true, `${id} has a usable mode`);
    ok(keyRoot(id).length > 0, `${id} reports a root`);
    ok(keyMode(id).length > 0, `${id} reports a mode`);
  }
});

test('[V2.5] every key degree is finite and ascending', () => {
  for (const id of KEY_IDS) {
    let previous = 0;
    for (let degree = DEGREE_RANGE.min; degree <= DEGREE_RANGE.max; degree += 1) {
      const hz = degreeToHz(id, degree);
      ok(Number.isFinite(hz) && hz > previous, `${id} degree ${degree} ascends`);
      previous = hz;
    }
  }
});

test('[V2.5] the four 1.0 keys are unchanged', () => {
  const legacy = [
    { id: 'D_phrygian', rootMidi: 38, theory: 50, label: 'D Phrygian', intervals: [0, 1, 3, 5, 7, 8, 10] },
    { id: 'F_minor', rootMidi: 41, theory: 53, label: 'F Minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
    { id: 'A_dorian', rootMidi: 45, theory: 57, label: 'A Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
    {
      id: 'C_minor_pentatonic',
      rootMidi: 36,
      theory: 60,
      label: 'C Minor Pentatonic',
      intervals: [0, 3, 5, 7, 10],
    },
  ] as const;
  for (const entry of legacy) {
    equal(SCALES[entry.id].rootMidi, entry.rootMidi, `${entry.id} root MIDI`);
    equal(SCALES[entry.id].label, entry.label, `${entry.id} label`);
    equal(SCALES[entry.id].intervals.join(','), entry.intervals.join(','), `${entry.id} intervals`);
    equal(theoryForLegacyScale(entry.id).rootMidi, entry.theory, `${entry.id} theory register`);
    equal(SCALE_TONIC[entry.id], entry.id.split('_')[0], `${entry.id} tonic`);
  }
});

test('[V2.5] humans and agents can name any key', () => {
  equal(resolveScaleName('F minor'), 'F_minor', 'legacy spacing still resolves');
  equal(resolveScaleName('dorian'), 'A_dorian', 'a bare mode still keeps its 1.0 anchor');
  equal(resolveScaleName('C'), 'C_minor_pentatonic', 'a bare C is still pentatonic');
  equal(resolveScaleName('H sharp'), undefined, 'an impossible key is still refused');
  equal(resolveScaleName('A minor'), 'A_minor', 'a new root and mode resolve');
  equal(resolveScaleName('F# dorian'), 'F#_dorian', 'sharps resolve');
  equal(resolveScaleName('Bb major'), 'A#_major', 'flats enharmonically resolve');
  equal(resolveScaleName('E'), 'E_minor', 'an unanchored bare root defaults to minor');
  equal(resolveScaleName('harmonic minor'), 'A_harmonic_minor', 'a new mode word resolves');
  equal(resolveScaleName('c# harmonic_minor'), 'C#_harmonic_minor', 'an exact id wins');
  equal(theoryForLegacyScale('C#_harmonic_minor').scale, 'harmonic_minor', 'theory knows new modes');
});

test('[V2.5] every root is a real pitch class', () => {
  for (const root of KEY_ROOTS) {
    const id = `${root.id}_major` as `${typeof root.id}_major`;
    equal(degreeToMidi(id, 0), 36 + root.pitchClass, `${id} root sits on C2`);
  }
});

test('[V2.5] extra instrument roles are wired to real instruments', () => {
  const ids = new Set(INSTRUMENT_CATALOG.map((entry) => entry.instrumentId));
  equal(TRACK_ROLES.length, 13, 'three new roles join the ten 1.0 roles');
  for (const role of ['percussion', 'woodwinds', 'synth'] as const) {
    ok(TRACK_ROLES.includes(role), `${role} is a legal role`);
    ok(ROLE_DEFAULTS[role] !== undefined, `${role} has defaults`);
    ok(ids.has(ROLE_DEFAULTS[role].instrumentId), `${role} defaults to a catalog instrument`);
  }
  for (const role of TRACK_ROLES) {
    ok(ROLE_DEFAULTS[role] !== undefined, `${role} has defaults`);
  }
});

void run();
