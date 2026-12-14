/**
 * PulseDeck v3.14 — Racksmith-style finish variants (item 10).
 *
 * What these prove, with no browser:
 *
 *   • `effectiveSkin` swaps only the finish fields (name, short, accent,
 *     accentAlt, chassis) and keeps the persona id, visualizer and macro
 *     labels untouched, so stage drawers, DNA and saved songs never change;
 *   • a variant pinned for another persona is ignored (the base skin wins);
 *   • `skinVariantById` / `skinVariantsForPersona` answer junk and empty
 *     inputs with null / empty lists, never throwing;
 *   • the pinned variant round-trips through storage, null clears it, and
 *     throwing or junk storage is tolerated.
 */

import {
  SKINS,
  SKIN_VARIANT_STORAGE_KEY,
  SKIN_VARIANTS,
  effectiveSkin,
  loadSkinVariantId,
  saveSkinVariantId,
  skinVariantById,
  skinVariantsForPersona,
} from '../src/dna/sonicDna';
import { equal, ok, run, test } from './harness';

test('[V3.14] effectiveSkin re-colours the finish and keeps the persona', () => {
  const base = SKINS.phonk;
  const variant = effectiveSkin('phonk', 'studio-dark');
  equal(variant.id, 'phonk', 'persona id stays the base persona');
  equal(variant.name, 'Studio Dark', 'finish name paints');
  equal(variant.short, 'Studio Dark finish', 'finish short paints');
  equal(variant.accent, '#FF7A1A', 'accent swaps to the finish accent');
  equal(variant.accentAlt, '#3A3F4E', 'accentAlt swaps');
  equal(variant.chassis, 'graphite #13141A faceplate, orange LEDs, neutral studio finish', 'chassis swaps');
  equal(variant.visualizer, base.visualizer, 'visualizer drawer choice is the persona\u2019s');
  equal(variant.visualizerLabel, base.visualizerLabel, 'visualizer label is the persona\u2019s');
  equal(variant.macroLabels, base.macroLabels, 'macro labels are the persona\u2019s');
  equal(variant.macroHints, base.macroHints, 'macro hints are the persona\u2019s');

  const winamp = effectiveSkin('synthwave', 'winamp-98');
  equal(winamp.name, 'Winamp \u201998', 'winamp finish paints under synthwave');
  equal(winamp.accent, '#00FF41', 'winamp accent paints');
  equal(winamp.id, 'synthwave', 'winamp keeps the synthwave persona');
});

test('[V3.14] a variant pinned for another persona falls back to the base skin', () => {
  equal(effectiveSkin('phonk', 'winamp-98'), SKINS.phonk, 'winamp does not paint over phonk');
  equal(effectiveSkin('jazz', 'vintage-tape'), SKINS.jazz, 'vintage-tape does not paint over jazz');
  equal(effectiveSkin('phonk', null), SKINS.phonk, 'null variant is the base skin');
  equal(effectiveSkin('phonk', undefined), SKINS.phonk, 'undefined variant is the base skin');
});

test('[V3.14] variant lookup answers junk with null and empty lists', () => {
  equal(skinVariantById('studio-dark')?.name, 'Studio Dark', 'known id resolves');
  equal(skinVariantById('nope'), null, 'unknown id is null');
  equal(skinVariantById(null), null, 'null is null');
  equal(skinVariantById(undefined), null, 'undefined is null');
  equal(skinVariantById(''), null, 'empty string is null');

  equal(skinVariantsForPersona('phonk').map((variant) => variant.id), ['studio-dark'], 'phonk offers studio-dark');
  equal(skinVariantsForPersona('synthwave').map((variant) => variant.id), ['winamp-98'], 'synthwave offers winamp-98');
  equal(skinVariantsForPersona('jazz').map((variant) => variant.id), ['te-silver'], 'jazz offers te-silver');
  equal(skinVariantsForPersona('lofi').map((variant) => variant.id), ['vintage-tape'], 'lofi offers vintage-tape');
  equal(skinVariantsForPersona('world'), [], 'world offers no finish variant');
  ok(SKIN_VARIANTS.length >= 4, 'the catalogue ships finishes');
  for (const variant of SKIN_VARIANTS) {
    equal(effectiveSkin(variant.persona, variant.id).name, variant.name, `${variant.id} paints under its persona`);
  }
});

test('[V3.14] the pinned variant round-trips through storage and survives junk', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };

  equal(loadSkinVariantId(storage), null, 'empty storage reads as no variant');
  equal(saveSkinVariantId('winamp-98', storage), true, 'save reports success');
  equal(store.get(SKIN_VARIANT_STORAGE_KEY), 'winamp-98', 'variant id is stored');
  equal(loadSkinVariantId(storage), 'winamp-98', 'read back the pinned variant');
  equal(saveSkinVariantId(null, storage), true, 'clear reports success');
  equal(loadSkinVariantId(storage), null, 'cleared reads as no variant');

  store.set(SKIN_VARIANT_STORAGE_KEY, 'not-a-variant');
  equal(loadSkinVariantId(storage), null, 'junk storage reads as no variant');

  const throwing = {
    getItem: (): string => { throw new Error('nope'); },
    setItem: (): void => { throw new Error('nope'); },
    removeItem: (): void => { throw new Error('nope'); },
  };
  equal(loadSkinVariantId(throwing), null, 'throwing storage reads as no variant');
  equal(saveSkinVariantId('studio-dark', throwing), false, 'throwing storage reports failure');
});

void run();
