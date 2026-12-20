/**
 * PulseDeck v3.18 — natural-language FX intents (Phase 10).
 *
 * Maps short phrases like "add a stereo chorus" or "turn on 8D" to validated
 * AgentActions. Pure text matching; callers still run every returned action
 * through `normalizeAction`, so there is no validation bypass.
 */

import {
  FX_PRESETS,
  normalizeFxUnit,
  type FxUnit,
  type SpatialMode,
} from '../types/universal';
import type { AgentAction } from '../types/studio';

type FxAction = Extract<AgentAction, { type: 'set_fx' }>;
type SpatialAction = Extract<AgentAction, { type: 'set_spatial' }>;

const has = (text: string, pattern: RegExp): boolean => pattern.test(text);

/** Parse a natural-language FX/spatial request into one or more actions. */
export function parseFxIntent(input: string): AgentAction[] {
  const text = String(input ?? '').trim().toLowerCase();
  if (!text) return [];
  const actions: AgentAction[] = [];

  const wantsFx = has(text, /\b(fx|effect|effects|rack|pedal|pedals)\b/);
  const wantsSpatial = has(text, /\b(spatial|space|8d|orbit|surround|binaural|crossfeed|3d)\b/);

  if (has(text, /\b(clear|remove|turn off|disable|reset|delete)\b/)) {
    if (wantsSpatial && !has(text, /\b(fx|effect|effects|rack)\b/)) {
      actions.push({ type: 'set_spatial', clear: true } satisfies SpatialAction);
      return actions;
    }
    if (wantsFx || !wantsSpatial) {
      actions.push({ type: 'set_fx', op: 'clear' } satisfies FxAction);
    }
    if (wantsSpatial) {
      actions.push({ type: 'set_spatial', clear: true } satisfies SpatialAction);
    }
    return actions;
  }

  // Spatial presets.
  if (wantsSpatial) {
    if (has(text, /\b(8d|orbit)\b/)) {
      actions.push({ type: 'set_spatial', preset: 'orbit-8d' } satisfies SpatialAction);
    } else if (has(text, /\b(concert|hall)\b/)) {
      actions.push({ type: 'set_spatial', preset: 'concert-hall-3d' } satisfies SpatialAction);
    } else if (has(text, /\b(crossfeed|audiophile|speaker)\b/)) {
      actions.push({ type: 'set_spatial', preset: 'audiophile-crossfeed' } satisfies SpatialAction);
    } else if (has(text, /\b(spatial|3d|wide|space)\b/)) {
      actions.push({ type: 'set_spatial', preset: 'spatial-3d' } satisfies SpatialAction);
    }
  }

  // Master FX units.
  const units: FxUnit[] = [];
  if (has(text, /\bchorus\b/)) {
    units.push(
      normalizeFxUnit('chorus', {
        rateHz: 0.8,
        depth: 0.55,
        mix: 0.4,
        voices: 2,
        stereoPhase: has(text, /\b(stereo|wide|double)\b/) ? 180 : 90,
      }),
    );
  }
  if (has(text, /\bphaser\b/)) {
    units.push(
      normalizeFxUnit('phaser', {
        rateHz: 0.45,
        depth: 0.65,
        feedback: 0.45,
        mix: 0.45,
        stages: 4,
      }),
    );
  }
  if (has(text, /\b(tremolo|wobble|autopan|auto-pan)\b/)) {
    const autopan = has(text, /\b(autopan|auto-pan|stereo)\b/);
    units.push(
      normalizeFxUnit('tremolo', {
        rateHz: autopan ? 0.55 : 5.5,
        depth: autopan ? 0.8 : 0.65,
        stereo: autopan ? 1 : 0.35,
        mix: 0.85,
      }),
    );
  }
  if (has(text, /\b(lo-?fi|tape|vinyl|crackle)\b/)) {
    units.push(
      normalizeFxUnit('lofi', {
        toneHz: 3800,
        drive: 0.35,
        crackle: 0.25,
        mix: 0.6,
      }),
    );
  }

  if (units.length > 0) {
    // If the phrase asks for the exact tape-lofi preset wording, use its unit shape.
    if (units.length === 1 && has(text, /\btape\s+lo-?fi\b/) && FX_PRESETS['tape-lofi']) {
      actions.push({ type: 'set_fx', op: 'preset', preset: 'tape-lofi' } satisfies FxAction);
    } else {
      actions.push({ type: 'set_fx', op: 'set', units } satisfies FxAction);
    }
  } else if (has(text, /\b(bypass|mute)\b/)) {
    actions.push({ type: 'set_fx', op: 'bypass', index: 0, bypass: true } satisfies FxAction);
  } else if (wantsFx && actions.length === 0) {
    // Generic "add some fx" falls back to the wide chorus preset.
    actions.push({ type: 'set_fx', op: 'preset', preset: 'wide-chorus' } satisfies FxAction);
  }

  return actions;
}

/** Convenience for a single-intent prompt; returns null when nothing matches. */
export function firstFxIntent(input: string): AgentAction | null {
  return parseFxIntent(input)[0] ?? null;
}

export type { SpatialMode };
