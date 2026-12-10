/**
 * PulseDeck v1.2 — instrument definitions.
 *
 * A PulseDeck instrument id is ours. It may map to an smplr soundfont preset,
 * to a procedural DSP voice, or to a locally generated sample pack, but no
 * other module in the app depends on a third-party sampler name.
 */

import type { AudioBackend, InstrumentCategory, TrackRole } from './universal';

/** Curated genres the catalog can filter by. */
export type GenreId =
  | 'classical'
  | 'opera'
  | 'jazz'
  | 'melodic'
  | 'phonk'
  | 'rock'
  | 'world'
  | 'electronic';

export const GENRE_IDS: readonly GenreId[] = [
  'classical',
  'opera',
  'jazz',
  'melodic',
  'phonk',
  'rock',
  'world',
  'electronic',
];

export const GENRE_LABELS: Record<GenreId, string> = {
  classical: 'Classical',
  opera: 'Opera',
  jazz: 'Jazz',
  melodic: 'Melodic',
  phonk: 'Phonk & Bass',
  rock: 'Rock',
  world: 'World',
  electronic: 'Electronic',
};

/** Timbre family used by the local (offline) sample generator. */
export type SampleProfile =
  | 'piano'
  | 'epiano'
  | 'strings'
  | 'choir'
  | 'brass'
  | 'sax'
  | 'flute'
  | 'organ'
  | 'guitar'
  | 'bass'
  | 'mallet'
  | 'world'
  | 'drum'
  | 'synth';

/** Runtime availability of the sampled backend for one instrument. */
export type InstrumentAvailability = 'procedural' | 'unloaded' | 'loading' | 'ready' | 'failed';

export interface InstrumentDefinition {
  instrumentId: string;
  name: string;
  category: InstrumentCategory;
  role: TrackRole;
  genres: GenreId[];
  backend: AudioBackend;
  /** smplr Soundfont preset name, when the sampled backend can load it. */
  soundfont: string | null;
  /** Procedural fallback voice (always available offline). */
  voice: 'titan808' | 'cowbell' | 'fm' | 'saw' | 'pad' | 'drums';
  /** Timbre used by the local generated sample pack. */
  localProfile: SampleProfile;
  /** Playable MIDI range. */
  noteRange: [number, number];
  defaultVolume: number;
  defaultPan: number;
  reverbSend: number;
  sidechainAmount: number;
  description: string;
  /**
   * v3.9 — plain-language names an agent or a person may use for this timbre
   * ("rhodes" → epiano, fender, neo soul). Searched before the description.
   */
  aliases?: string[];
  /** v3.9 — timbre and use-case tags ("warm", "sub", "bowed", "fiddle"). */
  tags?: string[];
  /** GM bank id, for documentation/export compatibility. */
  gmProgram?: number;
}

export type InstrumentCatalog = readonly InstrumentDefinition[];
