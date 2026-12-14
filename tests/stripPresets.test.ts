/**
 * PulseDeck v3.14 — EQ strip presets (item 7).
 *
 * What these prove, with no browser:
 *
 *   • every built-in preset ships a strip inside the legal ranges;
 *   • `makeStripPreset` clamps a wild strip and slugifies the id;
 *   • a user preset stores and reads back through a fake storage, with
 *     junk storage tolerated;
 *   • `presetsForRole` puts the channel's own role pockets first.
 */

import {
  BUILTIN_STRIP_PRESETS,
  loadUserStripPresets,
  makeStripPreset,
  presetsForRole,
  saveUserStripPresets,
} from '../src/audio/channelStrip';
import { NEUTRAL_CHANNEL_STRIP, channelStripOf } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

test('[V3.14] built-in strip presets stay inside the legal ranges', () => {
  ok(BUILTIN_STRIP_PRESETS.length >= 5, 'several built-in pockets ship');
  for (const preset of BUILTIN_STRIP_PRESETS) {
    equal(preset.strip, channelStripOf({ strip: preset.strip }), `${preset.id} strip is legal`);
    ok(preset.id.startsWith('preset-'), `${preset.id} id is prefixed`);
    ok(preset.name.length > 0, `${preset.id} carries a name`);
  }
});

test('[V3.14] makeStripPreset clamps the strip and slugifies the id', () => {
  const wild = makeStripPreset('  My Loud Lead!! ', {
    lowDb: 99, midDb: -99, highDb: 30, hpfHz: 9999, lpfHz: 999999, delaySend: 9, drive: -2,
  }, 'melody');
  equal(wild.id, 'preset-user-my-loud-lead', 'id is a clean slug');
  equal(wild.name, 'My Loud Lead!!', 'name is trimmed, not mangled');
  equal(wild.strip, channelStripOf({ strip: wild.strip }), 'strip is clamped legal');
  equal(wild.strip.lowDb, 18, 'low shelf clamps at +18');
  equal(wild.strip.highDb, 18, 'high shelf clamps at +18');
  equal(wild.strip.drive, 0, 'drive clamps at 0');
  equal(wild.strip.delaySend, 1, 'delay send clamps at 1');
  equal(wild.roles, ['melody'], 'role is carried');
  equal(wild.builtin, false, 'not marked built-in');

  const blank = makeStripPreset('   ', NEUTRAL_CHANNEL_STRIP);
  equal(blank.name, 'My strip', 'blank name falls back');
  equal(blank.id, 'preset-user-my-strip', 'blank slug falls back');
});

test('[V3.14] user strip presets round-trip through storage and survive junk', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  const preset = makeStripPreset('Pad wash', { ...NEUTRAL_CHANNEL_STRIP, lowDb: 4, delaySend: 0.4 }, 'pads');
  equal(saveUserStripPresets([preset], storage), true, 'save reports success');
  const loaded = loadUserStripPresets(storage);
  equal(loaded.length, 1, 'one preset read back');
  equal(loaded[0]!.id, preset.id, 'id survives the round-trip');
  equal(loaded[0]!.strip.lowDb, 4, 'strip survives the round-trip');
  equal(loaded[0]!.roles, ['pads'], 'role survives the round-trip');
  equal(loaded[0]!.builtin, false, 'reloaded preset is not built-in');

  // Junk storage must read as an empty list, never throw.
  store.set('pulsedeck-strip-presets-v1', '{not json');
  equal(loadUserStripPresets(storage), [], 'broken JSON reads as empty');
  store.set('pulsedeck-strip-presets-v1', JSON.stringify([{ nope: 1 }, 42, null]));
  equal(loadUserStripPresets(storage), [], 'junk entries are dropped');
  const throwing = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
  };
  equal(loadUserStripPresets(throwing), [], 'throwing storage reads as empty');
  equal(saveUserStripPresets([preset], throwing), false, 'throwing storage reports failure');
});

test('[V3.14] presetsForRole puts role pockets first and keeps defaults', () => {
  const ordered = presetsForRole(BUILTIN_STRIP_PRESETS, 'bass');
  equal(ordered[0]!.id, 'preset-sub-clean', 'bass pocket leads for a bass channel');
  ok(ordered.some((preset) => preset.id === 'preset-flat'), 'flat stays available');
  ok(ordered.some((preset) => preset.id === 'preset-kick-pocket'), 'other pockets stay available');
  equal(ordered.length, BUILTIN_STRIP_PRESETS.length, 'nothing is dropped');
  equal(presetsForRole(BUILTIN_STRIP_PRESETS), BUILTIN_STRIP_PRESETS, 'no role keeps the given order');
});

void run();
