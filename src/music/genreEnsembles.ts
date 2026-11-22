/**
 * PulseDeck v1.5 — curated genre ensembles.
 *
 * Each ensemble is a complete, playable arrangement built from the instrument
 * catalog: real notes, a meter, tempo, swing and an acoustic space. Adding one
 * never deletes existing tracks; replacing one clears only the dynamic tracks
 * and mutes the legacy lanes, so the 1.0 deck remains recoverable.
 */

import {
  ACOUSTIC_SPACES,
  TICKS_PER_STEP,
  dynamicChannels,
  ticksPerBar,
  type NoteEvent,
  type TrackRole,
  type UniversalProject,
  type AcousticSpaceId,
  type TimeSignature,
} from '../types/universal';
import type { ScaleName } from '../types/studio';
import { getInstrument } from '../audio/instrumentCatalog';
import type { GenreId } from '../types/instruments';
import { addTrackChannel, removeTrackChannel, updateTrackChannel } from '../state/universalProject';
import { buildChord, type ChordQuality } from '../music/theory';
import { keyTonic } from './scales';

export type EnsembleId =
  | 'romantic_orchestra'
  | 'opera_house'
  | 'jazz_quartet'
  | 'acoustic_ballad'
  | 'phonk_rig'
  | 'rock_band'
  | 'world_ensemble';

export interface EnsembleTrackSpec {
  key: string;
  name: string;
  instrumentId: string;
  role: TrackRole;
  notes: NoteEvent[];
  volume?: number;
  pan?: number;
  reverbSend?: number;
  sidechainAmount?: number;
}

export interface EnsembleSectionSpec {
  name: string;
  bars: number;
  /** Track keys audible in this section; omitted means every track. */
  tracks?: string[];
}

export interface GenreEnsemble {
  id: EnsembleId;
  name: string;
  genre: GenreId;
  tagline: string;
  bpm: number;
  timeSignature: TimeSignature;
  swing: number;
  scale: ScaleName;
  acoustics: AcousticSpaceId;
  rootMidi: number;
  /** Bars the ensemble's note content spans before it loops. */
  loopBars: number;
  tracks: EnsembleTrackSpec[];
  sections: EnsembleSectionSpec[];
}

let eventSequence = 0;

function event(
  key: string,
  tick: number,
  pitches: number[],
  durationTicks: number,
  velocity = 0.72,
): NoteEvent {
  eventSequence += 1;
  return {
    id: `${key}-${eventSequence.toString(36)}`,
    tick,
    pitch: [...pitches],
    velocity: pitches.map((_, index) =>
      Math.max(0.05, Math.min(1, velocity - index * 0.02)),
    ),
    durationTicks: Math.max(TICKS_PER_STEP, Math.round(durationTicks)),
  };
}

const S = TICKS_PER_STEP; // 240
const Q = 960;

/** Chord event from a MIDI root + quality. */
function chordEvent(
  key: string,
  tick: number,
  root: number,
  quality: ChordQuality,
  durationTicks: number,
  velocity = 0.62,
): NoteEvent {
  return event(key, tick, buildChord(root, quality), durationTicks, velocity);
}

const ROMANTIC_ROOT = 53; // F3
const romanticBar = ticksPerBar('3/4');

const romanticTracks: EnsembleTrackSpec[] = [
  {
    key: 'piano',
    name: 'WALTZ PIANO',
    instrumentId: 'steinway_grand',
    role: 'keys',
    pan: -0.18,
    reverbSend: 0.38,
    notes: [
      event('piano', 0, [41, 48], Q * 0.9, 0.66),
      event('piano', 0, [65, 69, 72], Q * 0.85, 0.55),
      event('piano', Q, [67, 72, 77], Q * 0.6, 0.44),
      event('piano', Q * 2, [65, 69, 72], Q * 0.6, 0.48),
      event('piano', romanticBar, [46, 53], Q * 0.9, 0.62),
      event('piano', romanticBar, [65, 70, 74], Q * 0.85, 0.52),
      event('piano', romanticBar + Q, [69, 74, 77], Q * 0.6, 0.42),
      event('piano', romanticBar + Q * 2, [65, 70, 74], Q * 0.6, 0.46),
    ],
  },
  {
    key: 'violins',
    name: 'VIOLIN LEAD',
    instrumentId: 'violin',
    role: 'strings',
    pan: 0.24,
    reverbSend: 0.46,
    notes: [
      event('violin', 0, [72], Q * 2.1, 0.62),
      event('violin', romanticBar, [74], Q * 1.4, 0.58),
      event('violin', romanticBar + Q * 2, [72], Q * 0.8, 0.54),
      event('violin', romanticBar * 2, [70], Q * 2, 0.6),
      event('violin', romanticBar * 3, [69], Q * 1.5, 0.56),
      event('violin', romanticBar * 3 + Q * 2, [67], Q * 0.8, 0.5),
    ],
  },
  {
    key: 'cello',
    name: 'CELLO',
    instrumentId: 'cello',
    role: 'strings',
    pan: 0.08,
    reverbSend: 0.4,
    notes: [
      event('cello', 0, [41], romanticBar, 0.58),
      event('cello', romanticBar, [46], romanticBar, 0.55),
      event('cello', romanticBar * 2, [43], romanticBar, 0.56),
      event('cello', romanticBar * 3, [48], romanticBar, 0.54),
    ],
  },
  {
    key: 'horns',
    name: 'FRENCH HORNS',
    instrumentId: 'french_horn',
    role: 'brass',
    pan: -0.32,
    reverbSend: 0.5,
    notes: [
      chordEvent('horn', 0, 41, 'major', romanticBar * 2, 0.42),
      chordEvent('horn', romanticBar * 2, 48, 'major', romanticBar * 2, 0.4),
    ],
  },
  {
    key: 'timpani',
    name: 'TIMPANI',
    instrumentId: 'timpani',
    role: 'drums',
    pan: 0.05,
    reverbSend: 0.36,
    notes: [
      event('timp', 0, [41], S * 2, 0.7),
      event('timp', romanticBar * 2, [43], S * 2, 0.62),
      event('timp', romanticBar * 3, [36], S * 2, 0.5),
    ],
  },
];

const OPERA_ROOT = 50; // D3
const operaBar = ticksPerBar('6/8');

const operaTracks: EnsembleTrackSpec[] = [
  {
    key: 'choir',
    name: 'OPERA CHOIR',
    instrumentId: 'choir_aah',
    role: 'choir',
    reverbSend: 0.52,
    notes: [
      chordEvent('choir', 0, 50, 'minor', operaBar * 2, 0.5),
      chordEvent('choir', operaBar * 2, 46, 'major', operaBar, 0.46),
      chordEvent('choir', operaBar * 3, 43, 'major', operaBar, 0.5),
    ],
  },
  {
    key: 'strings',
    name: 'STRING SECTION',
    instrumentId: 'string_ensemble',
    role: 'strings',
    pan: -0.16,
    reverbSend: 0.44,
    notes: [
      event('ostr', 0, [62, 65, 69], operaBar * 1.8, 0.44),
      event('ostr', operaBar * 2, [58, 62, 65], operaBar * 0.9, 0.42),
      event('ostr', operaBar * 3, [55, 58, 62], operaBar * 0.9, 0.46),
    ],
  },
  {
    key: 'organ',
    name: 'CATHEDRAL ORGAN',
    instrumentId: 'pipe_organ',
    role: 'keys',
    pan: 0.1,
    reverbSend: 0.55,
    notes: [
      event('organ', 0, [38, 50], operaBar * 2, 0.52),
      event('organ', operaBar * 2, [34, 46], operaBar, 0.46),
      event('organ', operaBar * 3, [31, 43], operaBar, 0.5),
    ],
  },
  {
    key: 'brass',
    name: 'HERALD BRASS',
    instrumentId: 'brass_section',
    role: 'brass',
    pan: 0.3,
    reverbSend: 0.4,
    notes: [
      event('obrass', operaBar * 2, [62, 65, 69], S * 2, 0.58),
      event('obrass', operaBar * 2 + S * 2, [65, 69, 74], S * 2, 0.5),
      event('obrass', operaBar * 3 + S * 2, [62, 67, 70], S * 2, 0.54),
    ],
  },
  {
    key: 'timpani',
    name: 'TIMBALI',
    instrumentId: 'timpani',
    role: 'drums',
    reverbSend: 0.4,
    notes: [
      event('otimp', 0, [38], S * 2, 0.72),
      event('otimp', operaBar * 2, [34], S * 2, 0.62),
      event('otimp', operaBar * 3 + S * 2, [36], S, 0.48),
    ],
  },
];

const JAZZ_ROOT = 57; // A3
const jazzBar = ticksPerBar('4/4');

const jazzTracks: EnsembleTrackSpec[] = [
  {
    key: 'upright',
    name: 'UPRIGHT BASS',
    instrumentId: 'upright_bass',
    role: 'bass',
    pan: 0.04,
    reverbSend: 0.14,
    notes: [
      event('jbass', 0, [45], Q * 0.8, 0.66),
      event('jbass', Q, [52], Q * 0.7, 0.58),
      event('jbass', Q * 2, [57], Q * 0.7, 0.62),
      event('jbass', Q * 3, [55], Q * 0.7, 0.56),
      event('jbass', jazzBar, [45], Q * 0.8, 0.64),
      event('jbass', jazzBar + Q, [52], Q * 0.7, 0.56),
      event('jbass', jazzBar + Q * 2, [59], Q * 0.7, 0.6),
      event('jbass', jazzBar + Q * 3, [55], Q * 0.7, 0.54),
    ],
  },
  {
    key: 'rhodes',
    name: 'RHODES COMP',
    instrumentId: 'rhodes',
    role: 'keys',
    pan: -0.22,
    reverbSend: 0.26,
    notes: [
      chordEvent('rhodes', 0, 57, 'minor7', Q * 1.6, 0.48),
      chordEvent('rhodes', Q * 2.5, 60, 'dominant7', Q * 1.2, 0.42),
      chordEvent('rhodes', jazzBar, 47, 'minor7', Q * 1.6, 0.46),
      chordEvent('rhodes', jazzBar + Q * 2.5, 55, 'dominant7', Q * 1.2, 0.4),
    ],
  },
  {
    key: 'sax',
    name: 'TENOR SAX',
    instrumentId: 'tenor_sax',
    role: 'melody',
    pan: 0.22,
    reverbSend: 0.32,
    notes: [
      event('sax', 0, [69], Q * 0.9, 0.6),
      event('sax', Q * 1.5, [72], Q * 0.6, 0.55),
      event('sax', Q * 2, [76], Q * 1.1, 0.58),
      event('sax', Q * 3.5, [74], Q * 0.5, 0.5),
      event('sax', jazzBar, [72], Q * 0.9, 0.58),
      event('sax', jazzBar + Q * 1.5, [69], Q * 0.6, 0.52),
      event('sax', jazzBar + Q * 2, [67], Q * 1.4, 0.55),
    ],
  },
  {
    key: 'kit',
    name: 'BRUSH KIT',
    instrumentId: 'jazz_kit',
    role: 'drums',
    reverbSend: 0.2,
    notes: [
      ...Array.from({ length: 8 }, (_, index) =>
        event('jhat', index * Q * 0.5, [42], S * 0.4, index % 2 === 0 ? 0.34 : 0.22),
      ),
      event('jkick', 0, [36], S, 0.66),
      event('jkick', Q * 2.5, [36], S, 0.5),
      event('jsnare', Q, [38], S * 0.9, 0.48),
      event('jsnare', Q * 3, [38], S * 0.9, 0.44),
      event('jride', Q * 0.5, [51], Q * 0.7, 0.3),
      event('jride', Q * 1.5, [51], Q * 0.7, 0.28),
      event('jride', Q * 2.5, [51], Q * 0.7, 0.3),
      event('jride', Q * 3.5, [51], Q * 0.7, 0.26),
    ],
  },
];

const ACOUSTIC_ROOT = 55; // G3
const acousticBar = ticksPerBar('4/4');

const acousticTracks: EnsembleTrackSpec[] = [
  {
    key: 'guitar',
    name: 'STEEL GUITAR',
    instrumentId: 'steel_guitar',
    role: 'guitars',
    pan: -0.3,
    reverbSend: 0.24,
    notes: Array.from({ length: 8 }, (_, index) => {
      const shape = [55, 59, 62, 67, 62, 59, 55, 59];
      return event('gtr', index * S * 2, [shape[index] ?? 55], S * 1.8, 0.5);
    }).concat(
      Array.from({ length: 8 }, (_, index) => {
        const shape = [53, 57, 60, 65, 60, 57, 53, 57];
        return event('gtr2', acousticBar + index * S * 2, [shape[index] ?? 53], S * 1.8, 0.46);
      }),
    ),
  },
  {
    key: 'piano',
    name: 'SOFT PIANO',
    instrumentId: 'steinway_grand',
    role: 'keys',
    pan: 0.12,
    reverbSend: 0.3,
    notes: [
      chordEvent('apiano', 0, 55, 'major', Q * 2, 0.4),
      chordEvent('apiano', Q * 2.5, 60, 'minor7', Q * 1.4, 0.36),
      chordEvent('apiano', acousticBar, 53, 'major', Q * 2, 0.38),
      chordEvent('apiano', acousticBar + Q * 2.5, 57, 'minor7', Q * 1.4, 0.34),
    ],
  },
  {
    key: 'cello',
    name: 'CELLO',
    instrumentId: 'cello',
    role: 'strings',
    pan: 0.26,
    reverbSend: 0.34,
    notes: [
      event('acello', 0, [43], acousticBar * 1.8, 0.48),
      event('acello', acousticBar * 2, [45], acousticBar * 1.8, 0.44),
    ],
  },
  {
    key: 'kalimba',
    name: 'KALIMBA',
    instrumentId: 'kalimba',
    role: 'world',
    pan: 0.3,
    reverbSend: 0.42,
    notes: [
      event('kal', S * 2, [74], S * 1.6, 0.5),
      event('kal', S * 5, [79], S * 1.2, 0.44),
      event('kal', S * 9, [81], S * 1.4, 0.48),
      event('kal', S * 12, [79], S * 2.4, 0.42),
      event('kal', acousticBar + S * 2, [77], S * 1.6, 0.46),
      event('kal', acousticBar + S * 6, [74], S * 2.2, 0.44),
    ],
  },
  {
    key: 'kit',
    name: 'ACOUSTIC KIT',
    instrumentId: 'acoustic_kit',
    role: 'drums',
    reverbSend: 0.16,
    notes: [
      event('akick', 0, [36], S, 0.62),
      event('akick', Q * 2, [36], S, 0.48),
      event('asnare', Q, [38], S * 0.9, 0.52),
      event('asnare', Q * 3, [38], S * 0.9, 0.48),
      ...Array.from({ length: 8 }, (_, index) =>
        event('ahat', index * Q * 0.5, [42], S * 0.35, index % 2 === 0 ? 0.3 : 0.18),
      ),
    ],
  },
];

const PHONK_ROOT = 50; // D3
const phonkBar = ticksPerBar('4/4');

const phonkTracks: EnsembleTrackSpec[] = [
  {
    key: 'drums',
    name: 'TRAP DRUMS',
    instrumentId: 'trap_drums',
    role: 'drums',
    notes: [
      event('pkick', 0, [36], S, 0.9),
      event('pkick', S * 6, [36], S, 0.72),
      event('pkick', S * 10, [36], S, 0.78),
      event('psnare', S * 4, [38], S * 0.8, 0.6),
      event('psnare', S * 12, [38], S * 0.8, 0.58),
      ...Array.from({ length: 16 }, (_, index) =>
        event('phat', index * S, [42], S * 0.28, index % 4 === 0 ? 0.3 : 0.18),
      ),
      event('popen', S * 14, [46], S * 0.6, 0.26),
    ],
  },
  {
    key: 'bass',
    name: 'DRIFT 808',
    instrumentId: 'titan_808',
    role: 'bass',
    notes: [
      event('p808', 0, [38], Q * 1.4, 0.82),
      event('p808', S * 6, [38], Q * 0.8, 0.7),
      event('p808', S * 10, [41], Q * 1, 0.76),
      event('p808', S * 14, [36], Q * 0.7, 0.66),
    ],
  },
  {
    key: 'cowbell',
    name: 'PHONK COWBELL',
    instrumentId: 'tr808_cowbell',
    role: 'melody',
    pan: 0.18,
    reverbSend: 0.24,
    notes: [
      event('pcow', 0, [62], S * 1.4, 0.56),
      event('pcow', S * 3, [65], S * 1.2, 0.5),
      event('pcow', S * 6, [69], S * 1.6, 0.54),
      event('pcow', S * 10, [65], S * 1.4, 0.48),
      event('pcow', S * 12, [62], S * 1.8, 0.52),
    ],
  },
  {
    key: 'pad',
    name: 'VHS PAD',
    instrumentId: 'warm_pad',
    role: 'pads',
    pan: -0.2,
    reverbSend: 0.44,
    notes: [
      chordEvent('ppad', 0, 50, 'minor', phonkBar, 0.3),
      chordEvent('ppad', phonkBar * 2, 46, 'major', phonkBar, 0.28),
      chordEvent('ppad', phonkBar * 3, 48, 'major', phonkBar, 0.3),
    ],
  },
];

const ROCK_ROOT = 40; // E2
const rockBar = ticksPerBar('4/4');

const rockTracks: EnsembleTrackSpec[] = [
  {
    key: 'guitar',
    name: 'DISTORTION GUITAR',
    instrumentId: 'distortion_guitar',
    role: 'guitars',
    pan: -0.24,
    reverbSend: 0.2,
    notes: [
      event('rgtr', 0, [40, 47, 52], Q * 1.4, 0.6),
      event('rgtr', Q * 2, [40, 47, 52], Q * 0.8, 0.56),
      event('rgtr', rockBar, [45, 52, 57], Q * 1.4, 0.58),
      event('rgtr', rockBar + Q * 2, [43, 50, 55], Q * 0.9, 0.55),
    ],
  },
  {
    key: 'bass',
    name: 'PICK BASS',
    instrumentId: 'pick_bass',
    role: 'bass',
    notes: Array.from({ length: 8 }, (_, index) => {
      const roots = [40, 40, 45, 47, 40, 40, 43, 45];
      return event('rbass', index * Q, [roots[index] ?? 40], Q * 0.7, index % 2 === 0 ? 0.66 : 0.55);
    }).concat(
      Array.from({ length: 8 }, (_, index) => {
        const roots = [40, 40, 45, 47, 40, 40, 43, 45];
        return event('rbass2', rockBar + index * Q, [roots[index] ?? 40], Q * 0.7, index % 2 === 0 ? 0.64 : 0.53);
      }),
    ),
  },
  {
    key: 'organ',
    name: 'ROCK ORGAN',
    instrumentId: 'rock_organ',
    role: 'keys',
    pan: 0.2,
    reverbSend: 0.3,
    notes: [
      chordEvent('rorgan', 0, 40, 'power', rockBar, 0.34),
      chordEvent('rorgan', rockBar, 45, 'major', rockBar * 0.6, 0.32),
      chordEvent('rorgan', rockBar + Q * 2.5, 43, 'major', rockBar * 0.5, 0.3),
    ],
  },
  {
    key: 'kit',
    name: 'ROCK KIT',
    instrumentId: 'rock_kit',
    role: 'drums',
    // A complete three-bar groove. Before v2.2 this only wrote bar 1, which
    // went unnoticed because the rack replayed that first bar forever.
    notes: [
      ...Array.from({ length: 3 }, (_, barIndex) => {
        const base = barIndex * rockBar;
        const kicks = barIndex === 1 ? [0, Q * 2] : [0, Q * 1.5, Q * 2.5];
        return [
          ...kicks.map((offset, hit) =>
            event(
              `rkick-${barIndex}`,
              base + offset,
              [36],
              S,
              hit === 0 ? 0.8 : 0.62,
            ),
          ),
          event(`rsnare-${barIndex}a`, base + Q, [38], S * 0.9, 0.66),
          event(`rsnare-${barIndex}b`, base + Q * 3, [38], S * 0.9, 0.64),
          ...Array.from({ length: 8 }, (_, index) =>
            event(
              `rhat-${barIndex}`,
              base + index * Q * 0.5,
              [42],
              S * 0.3,
              index % 2 === 0 ? 0.3 : 0.16,
            ),
          ),
        ];
      }).flat(),
      event('rcrash', 0, [49], Q, 0.4),
      event('rcrash', rockBar * 2, [49], Q, 0.38),
    ],
  },
];

const WORLD_ROOT = 62; // D4
const worldBar = ticksPerBar('4/4');

const worldTracks: EnsembleTrackSpec[] = [
  {
    key: 'sitar',
    name: 'SITAR',
    instrumentId: 'sitar',
    role: 'world',
    pan: -0.22,
    reverbSend: 0.34,
    notes: [
      event('sitar', 0, [62], S * 3, 0.56),
      event('sitar', S * 3, [63], S * 2, 0.48),
      event('sitar', S * 5, [67], S * 3, 0.54),
      event('sitar', S * 9, [69], S * 2, 0.5),
      event('sitar', S * 12, [67], S * 4, 0.46),
      event('sitar', worldBar, [62], S * 4, 0.5),
    ],
  },
  {
    key: 'koto',
    name: 'KOTO',
    instrumentId: 'koto',
    role: 'world',
    pan: 0.26,
    reverbSend: 0.4,
    notes: [
      event('koto', S * 2, [74], S * 2, 0.44),
      event('koto', S * 6, [75], S * 1.6, 0.4),
      event('koto', S * 10, [79], S * 2, 0.42),
      event('koto', worldBar + S * 4, [81], S * 2, 0.38),
      event('koto', worldBar + S * 8, [79], S * 3, 0.4),
    ],
  },
  {
    key: 'flute',
    name: 'PAN FLUTE',
    instrumentId: 'pan_flute',
    role: 'melody',
    pan: 0.06,
    reverbSend: 0.46,
    notes: [
      event('flute', 0, [74], worldBar * 1.6, 0.4),
      event('flute', worldBar + Q * 2, [75], worldBar * 0.8, 0.38),
    ],
  },
  {
    key: 'percussion',
    name: 'TABLA & FRAME',
    instrumentId: 'world_percussion',
    role: 'drums',
    reverbSend: 0.22,
    notes: [
      event('tabla', 0, [36], S, 0.66),
      event('tabla', S * 2, [38], S * 0.6, 0.5),
      event('tabla', S * 4, [36], S * 0.8, 0.6),
      event('tabla', S * 6, [38], S * 0.5, 0.46),
      event('tabla', S * 8, [36], S, 0.62),
      event('tabla', S * 11, [38], S * 0.5, 0.44),
      event('tabla', S * 13, [36], S * 0.8, 0.56),
    ],
  },
  {
    key: 'marimba',
    name: 'MARIMBA',
    instrumentId: 'marimba',
    role: 'keys',
    pan: -0.1,
    reverbSend: 0.3,
    notes: [
      event('mar', 0, [50, 62], worldBar * 1.9, 0.4),
      event('mar', worldBar * 2, [51, 63], worldBar * 1.9, 0.38),
    ],
  },
];

const ensembleSection = (
  name: string,
  bars: number,
  tracks?: string[],
): EnsembleSectionSpec => ({ name, bars, tracks });

export const GENRE_ENSEMBLES: Record<EnsembleId, GenreEnsemble> = {
  romantic_orchestra: {
    id: 'romantic_orchestra',
    name: 'Romantic Orchestra',
    genre: 'classical',
    tagline: 'F-minor waltz · strings, horns and timpani in 3/4.',
    bpm: 96,
    timeSignature: '3/4',
    swing: 0,
    scale: 'F_minor',
    acoustics: 'hall',
    rootMidi: ROMANTIC_ROOT,
    loopBars: 4,
    tracks: romanticTracks,
    sections: [
      ensembleSection('Overture', 4, ['piano', 'cello', 'horns']),
      ensembleSection('Waltz', 8),
      ensembleSection('Trio', 4, ['violins', 'piano', 'timpani']),
      ensembleSection('Finale', 8),
    ],
  },
  opera_house: {
    id: 'opera_house',
    name: 'Opera House',
    genre: 'classical',
    tagline: 'D-minor drama · choir, organ and herald brass in 6/8.',
    bpm: 72,
    timeSignature: '6/8',
    swing: 0,
    scale: 'D_phrygian',
    acoustics: 'cathedral',
    rootMidi: OPERA_ROOT,
    loopBars: 4,
    tracks: operaTracks,
    sections: [
      ensembleSection('Prelude', 4, ['organ', 'strings']),
      ensembleSection('Aria', 8, ['choir', 'strings', 'brass']),
      ensembleSection('Procession', 4),
      ensembleSection('Finale', 8),
    ],
  },
  jazz_quartet: {
    id: 'jazz_quartet',
    name: 'Jazz Quartet',
    genre: 'jazz',
    tagline: 'A-minor swing · walking bass, Rhodes and tenor sax.',
    bpm: 132,
    timeSignature: '4/4',
    swing: 0.62,
    scale: 'A_dorian',
    acoustics: 'studio',
    rootMidi: JAZZ_ROOT,
    loopBars: 2,
    tracks: jazzTracks,
    sections: [
      ensembleSection('Head', 8, ['upright', 'rhodes', 'sax']),
      ensembleSection('Solos', 8),
      ensembleSection('Shout', 4, ['rhodes', 'sax', 'kit']),
      ensembleSection('Out Head', 8),
    ],
  },
  acoustic_ballad: {
    id: 'acoustic_ballad',
    name: 'Acoustic Ballad',
    genre: 'melodic',
    tagline: 'G-major warmth · steel guitar, felt piano, cello and kalimba.',
    bpm: 84,
    timeSignature: '4/4',
    swing: 0.08,
    scale: 'A_dorian',
    acoustics: 'room',
    rootMidi: ACOUSTIC_ROOT,
    loopBars: 2,
    tracks: acousticTracks,
    sections: [
      ensembleSection('Verse', 8, ['guitar', 'piano', 'cello']),
      ensembleSection('Chorus', 8),
      ensembleSection('Bridge', 4, ['piano', 'kalimba']),
      ensembleSection('Outro', 8),
    ],
  },
  phonk_rig: {
    id: 'phonk_rig',
    name: 'Phonk Rig',
    genre: 'phonk',
    tagline: 'D-minor drift · trap drums, Titan 808, cowbell and VHS pad.',
    bpm: 140,
    timeSignature: '4/4',
    swing: 0.12,
    scale: 'D_phrygian',
    acoustics: 'studio',
    rootMidi: PHONK_ROOT,
    loopBars: 4,
    tracks: phonkTracks,
    sections: [
      ensembleSection('Intro', 4, ['pad', 'cowbell']),
      ensembleSection('Drop', 8),
      ensembleSection('Break', 4, ['pad', 'bass']),
      ensembleSection('Drop 2', 8),
    ],
  },
  rock_band: {
    id: 'rock_band',
    name: 'Rock Band',
    genre: 'rock',
    tagline: 'E-minor drive · distortion guitar, pick bass and rock kit.',
    bpm: 126,
    timeSignature: '4/4',
    swing: 0,
    scale: 'F_minor',
    acoustics: 'studio',
    rootMidi: ROCK_ROOT,
    loopBars: 3,
    tracks: rockTracks,
    sections: [
      ensembleSection('Verse', 8, ['guitar', 'bass', 'kit']),
      ensembleSection('Chorus', 8),
      ensembleSection('Solo', 4, ['guitar', 'organ', 'kit']),
      ensembleSection('Outro', 8),
    ],
  },
  world_ensemble: {
    id: 'world_ensemble',
    name: 'World Ensemble',
    genre: 'world',
    tagline: 'D Bhairav · sitar, koto, pan flute, tabla and marimba.',
    bpm: 104,
    timeSignature: '4/4',
    swing: 0.18,
    scale: 'C_minor_pentatonic',
    acoustics: 'hall',
    rootMidi: WORLD_ROOT,
    loopBars: 2,
    tracks: worldTracks,
    sections: [
      ensembleSection('Alap', 4, ['sitar', 'koto']),
      ensembleSection('Gat', 8),
      ensembleSection('Laya', 4, ['percussion', 'flute', 'marimba']),
      ensembleSection('Finale', 8),
    ],
  },
};

export const ENSEMBLE_IDS = Object.keys(GENRE_ENSEMBLES) as EnsembleId[];

export function getEnsemble(id: string): GenreEnsemble | undefined {
  return GENRE_ENSEMBLES[id as EnsembleId];
}

export type EnsembleMode = 'add' | 'replace';

/**
 * Load an ensemble into a project.
 *
 *   add     → append every ensemble track, keep the current arrangement
 *   replace → remove dynamic tracks, mute legacy lanes, then install the
 *             ensemble's own sections. Nothing is deleted from saved projects.
 */
export function applyEnsemble(
  project: UniversalProject,
  ensembleId: EnsembleId,
  mode: EnsembleMode = 'add',
): { project: UniversalProject; addedChannelIds: string[] } {
  const ensemble = getEnsemble(ensembleId);
  if (!ensemble) return { project, addedChannelIds: [] };

  const barTicks = ticksPerBar(ensemble.timeSignature);
  let next: UniversalProject = {
    ...project,
    musical: {
      ...project.musical,
      bpm: ensemble.bpm,
      timeSignature: ensemble.timeSignature,
      swing: ensemble.swing,
      scale: ensemble.scale,
      key: keyTonic(ensemble.scale),
    },
    acoustics: { ...ACOUSTIC_SPACES[ensemble.acoustics] },
    metadata: { ...project.metadata, updatedAt: Date.now() },
  };

  if (mode === 'replace') {
    for (const channel of dynamicChannels(project)) {
      next = removeTrackChannel(next, channel.id);
    }
    for (const channel of next.tracks) {
      if (channel.legacyTrackId) {
        next = updateTrackChannel(next, channel.id, { mute: true });
      }
    }
  }

  const addedChannelIds: string[] = [];
  for (const track of ensemble.tracks) {
    const before = new Set(next.tracks.map((channel) => channel.id));
    next = addTrackChannel(next, {
      role: track.role,
      name: track.name,
      instrumentId: track.instrumentId,
      notes: track.notes.map((note) => ({ ...note, pitch: [...note.pitch], velocity: [...note.velocity] })),
      loopTicks: barTicks * ensemble.loopBars,
      volume: track.volume ?? 0.9,
      pan: track.pan ?? 0,
      reverbSend: track.reverbSend,
      sidechainAmount: track.sidechainAmount,
    });
    const added = next.tracks.find((channel) => !before.has(channel.id));
    if (added) addedChannelIds.push(added.id);
  }

  if (mode === 'replace') {
    const keyToId = new Map<string, string>();
    ensemble.tracks.forEach((track, index) => {
      const id = addedChannelIds[index];
      if (id) keyToId.set(track.key, id);
    });

    next = {
      ...next,
      sections: ensemble.sections.map((section, index) => {
        const active = section.tracks
          ? section.tracks
              .map((key) => keyToId.get(key))
              .filter((id): id is string => Boolean(id))
          : [...addedChannelIds];
        return {
          id: `ensemble-section-${index}`,
          name: section.name,
          bars: section.bars,
          activeTrackIds: active,
          filterTargetHz: index === 0 ? 4200 : 18_000,
          driveTarget: index === 0 ? 0.35 : 0.6,
        };
      }),
    };
  }

  return { project: next, addedChannelIds };
}

/** Genres an ensemble can recommend, for the vault filter. */
export function ensembleGenres(): GenreId[] {
  return Array.from(new Set(ENSEMBLE_IDS.map((id) => GENRE_ENSEMBLES[id].genre)));
}

/** Human-readable summary for the agent handbook. */
export function describeEnsemble(ensemble: GenreEnsemble): string {
  return `${ensemble.name} — ${ensemble.tagline} ${ensemble.bpm} BPM, ${ensemble.timeSignature}, ${ensemble.tracks.length} tracks.`;
}

export function trackInstrumentName(instrumentId: string): string {
  return getInstrument(instrumentId)?.name ?? instrumentId;
}

