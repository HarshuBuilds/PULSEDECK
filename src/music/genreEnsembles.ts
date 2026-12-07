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
  | 'world_ensemble'
  // v3.1 — the remaining genre recipes, so every template has its own band.
  | 'lofi_den'
  | 'trap_night'
  | 'metal_stack'
  | 'pop_stage'
  | 'house_club'
  | 'blues_hall';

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

/* ------------------------------------------------------------------ *
 * v3.1 — six more ensembles, one per remaining genre recipe
 * ------------------------------------------------------------------ */

const LOFI_ROOT = 45; // A2
const lofiBar = ticksPerBar('4/4');

const lofiTracks: EnsembleTrackSpec[] = [
  {
    key: 'rhodes',
    name: 'DUSTY RHODES',
    instrumentId: 'rhodes',
    role: 'keys',
    pan: -0.12,
    reverbSend: 0.36,
    notes: [
      chordEvent('lofi', 0, 57, 'minor', lofiBar * 2, 0.44),
      chordEvent('lofi', lofiBar * 2, 53, 'major', lofiBar, 0.4),
      chordEvent('lofi', lofiBar * 3, 55, 'minor', lofiBar, 0.38),
    ],
  },
  {
    key: 'bass',
    name: 'UPRIGHT BASS',
    instrumentId: 'upright_bass',
    role: 'bass',
    pan: 0.04,
    reverbSend: 0.08,
    sidechainAmount: 0.5,
    notes: [
      event('lofi-bass', 0, [33], Q * 1.6, 0.56),
      event('lofi-bass', Q * 2, [36], Q * 0.9, 0.48),
      event('lofi-bass', lofiBar, [38], Q * 1.4, 0.52),
      event('lofi-bass', lofiBar + Q * 2, [35], Q, 0.46),
    ],
  },
  {
    key: 'kit',
    name: 'BRUSH KIT',
    instrumentId: 'jazz_kit',
    role: 'drums',
    reverbSend: 0.16,
    notes: [
      event('lofi-kit', 0, [36], S, 0.66),
      event('lofi-kit', S * 4, [38], S, 0.5),
      event('lofi-kit', S * 8, [36], S, 0.6),
      event('lofi-kit', S * 12, [38], S, 0.48),
      ...Array.from({ length: 8 }, (_, i) =>
        event('lofi-hat', S * (i * 2 + 1), [42], S * 0.4, 0.24),
      ),
    ],
  },
  {
    key: 'vibe',
    name: 'VIBE TOP',
    instrumentId: 'vibraphone',
    role: 'melody',
    pan: 0.18,
    reverbSend: 0.4,
    notes: [
      event('lofi-vibe', Q * 1.5, [69], Q, 0.4),
      event('lofi-vibe', Q * 3, [72], Q * 0.8, 0.38),
      event('lofi-vibe', lofiBar + Q, [76], Q, 0.42),
      event('lofi-vibe', lofiBar + Q * 3, [74], Q * 0.7, 0.36),
    ],
  },
];

const TRAP_ROOT = 38; // D2
const trapBar = ticksPerBar('4/4');

const trapTracks: EnsembleTrackSpec[] = [
  {
    key: 'kit',
    name: 'TRAP KIT',
    instrumentId: 'trap_drums',
    role: 'drums',
    reverbSend: 0.12,
    notes: [
      event('trap-kit', 0, [36], S, 0.92),
      event('trap-kit', S * 3, [36], S * 0.8, 0.7),
      event('trap-kit', S * 6, [36], S, 0.86),
      event('trap-kit', S * 10, [36], S * 0.8, 0.76),
      event('trap-kit', S * 4, [38], S, 0.8),
      event('trap-kit', S * 12, [38], S, 0.8),
      ...Array.from({ length: 8 }, (_, i) =>
        event('trap-hat', S * i * 2, [42], S * 0.35, 0.3 + (i % 2) * 0.12),
      ),
    ],
  },
  {
    key: 'bass',
    name: 'TITAN 808',
    instrumentId: 'titan_808',
    role: 'bass',
    reverbSend: 0.02,
    sidechainAmount: 1,
    notes: [
      event('trap-808', 0, [26], Q, 0.9),
      event('trap-808', Q * 1.5, [26], Q * 0.6, 0.7),
      event('trap-808', trapBar, [29], Q * 0.9, 0.82),
      event('trap-808', trapBar + Q * 2, [24], Q, 0.75),
    ],
  },
  {
    key: 'cowbell',
    name: 'COWBELL HOOK',
    instrumentId: 'tr808_cowbell',
    role: 'melody',
    pan: 0.14,
    reverbSend: 0.24,
    notes: [
      event('trap-bell', Q * 0.5, [60], S, 0.5),
      event('trap-bell', Q * 1.5, [63], S, 0.46),
      event('trap-bell', trapBar + Q * 0.5, [65], S, 0.48),
      event('trap-bell', trapBar + Q * 2, [60], S * 0.8, 0.44),
    ],
  },
  {
    key: 'pad',
    name: 'VHS PAD',
    instrumentId: 'atmos_pad',
    role: 'pads',
    reverbSend: 0.42,
    sidechainAmount: 0.6,
    notes: [
      chordEvent('trap-pad', 0, 50, 'minor', trapBar * 2, 0.34),
    ],
  },
];

const METAL_ROOT = 41; // F2
const metalBar = ticksPerBar('4/4');

const metalTracks: EnsembleTrackSpec[] = [
  {
    key: 'guitar',
    name: 'DISTORTION GUITAR',
    instrumentId: 'distortion_guitar',
    role: 'guitars',
    pan: -0.24,
    reverbSend: 0.22,
    notes: [
      event('metal-gtr', 0, [41, 48], Q * 0.9, 0.9),
      event('metal-gtr', Q, [41, 48], Q * 0.9, 0.86),
      event('metal-gtr', Q * 2, [44, 51], Q * 0.9, 0.88),
      event('metal-gtr', Q * 3, [43, 50], Q * 0.9, 0.86),
      event('metal-gtr', metalBar, [41, 48], Q * 0.9, 0.9),
      event('metal-gtr', metalBar + Q * 2, [46, 53], Q * 0.9, 0.84),
    ],
  },
  {
    key: 'bass',
    name: 'PICK BASS',
    instrumentId: 'pick_bass',
    role: 'bass',
    pan: 0.06,
    reverbSend: 0.06,
    sidechainAmount: 0.7,
    notes: [
      event('metal-bass', 0, [29], Q, 0.86),
      event('metal-bass', Q * 2, [32], Q, 0.8),
      event('metal-bass', metalBar, [29], Q, 0.86),
      event('metal-bass', metalBar + Q * 2, [34], Q, 0.8),
    ],
  },
  {
    key: 'kit',
    name: 'ROCK KIT',
    instrumentId: 'rock_kit',
    role: 'drums',
    reverbSend: 0.14,
    notes: [
      event('metal-kit', 0, [36], S, 0.98),
      event('metal-kit', S * 4, [38], S, 0.9),
      event('metal-kit', S * 6, [36], S, 0.88),
      event('metal-kit', S * 8, [36], S, 0.95),
      event('metal-kit', S * 12, [38], S, 0.9),
      ...Array.from({ length: 8 }, (_, i) =>
        event('metal-hat', S * i * 2, [42], S * 0.3, 0.44),
      ),
    ],
  },
  {
    key: 'organ',
    name: 'ROCK ORGAN',
    instrumentId: 'rock_organ',
    role: 'keys',
    pan: 0.2,
    reverbSend: 0.3,
    notes: [
      chordEvent('metal-organ', metalBar, 53, 'minor', metalBar, 0.4),
    ],
  },
];

const POP_ROOT = 48; // C3
const popBar = ticksPerBar('4/4');

const popTracks: EnsembleTrackSpec[] = [
  {
    key: 'piano',
    name: 'POP PIANO',
    instrumentId: 'bright_piano',
    role: 'keys',
    pan: -0.16,
    reverbSend: 0.3,
    notes: [
      chordEvent('pop-piano', 0, 60, 'major', popBar, 0.6),
      chordEvent('pop-piano', popBar, 55, 'major', popBar, 0.58),
      chordEvent('pop-piano', popBar * 2, 57, 'minor', popBar, 0.58),
      chordEvent('pop-piano', popBar * 3, 53, 'major', popBar, 0.56),
    ],
  },
  {
    key: 'bass',
    name: 'FINGER BASS',
    instrumentId: 'finger_bass',
    role: 'bass',
    reverbSend: 0.04,
    sidechainAmount: 0.8,
    notes: [
      event('pop-bass', 0, [36], Q, 0.8),
      event('pop-bass', Q * 2, [43], Q * 0.7, 0.7),
      event('pop-bass', popBar, [31], Q, 0.78),
      event('pop-bass', popBar + Q * 2, [38], Q * 0.7, 0.7),
    ],
  },
  {
    key: 'kit',
    name: 'POP KIT',
    instrumentId: 'acoustic_kit',
    role: 'drums',
    reverbSend: 0.18,
    notes: [
      event('pop-kit', 0, [36], S, 0.9),
      event('pop-kit', S * 4, [38], S, 0.8),
      event('pop-kit', S * 8, [36], S, 0.86),
      event('pop-kit', S * 12, [38], S, 0.82),
      ...Array.from({ length: 16 }, (_, i) =>
        event('pop-hat', S * i, [42], S * 0.3, 0.22 + (i % 2) * 0.1),
      ),
    ],
  },
  {
    key: 'synth',
    name: 'SUPERSAW TOP',
    instrumentId: 'supersaw',
    role: 'synth',
    pan: 0.16,
    reverbSend: 0.34,
    notes: [
      chordEvent('pop-saw', Q, 72, 'major', Q * 1.4, 0.42),
      chordEvent('pop-saw', popBar + Q, 67, 'major', Q * 1.4, 0.4),
    ],
  },
  {
    key: 'strings',
    name: 'STRING LIFT',
    instrumentId: 'string_ensemble',
    role: 'strings',
    reverbSend: 0.44,
    notes: [
      chordEvent('pop-strings', popBar * 2, 60, 'minor', popBar * 2, 0.36),
    ],
  },
];

const HOUSE_ROOT = 45; // A2
const houseBar = ticksPerBar('4/4');

const houseTracks: EnsembleTrackSpec[] = [
  {
    key: 'kit',
    name: 'CLUB KIT',
    instrumentId: 'acoustic_kit',
    role: 'drums',
    reverbSend: 0.12,
    notes: [
      ...Array.from({ length: 4 }, (_, i) => event('house-kick', S * i * 4, [36], S, 0.94)),
      event('house-clap', S * 4, [38], S, 0.7),
      event('house-clap', S * 12, [38], S, 0.7),
      ...Array.from({ length: 8 }, (_, i) =>
        event('house-hat', S * (i * 2 + 1), [42], S * 0.4, 0.34),
      ),
    ],
  },
  {
    key: 'bass',
    name: 'HOUSE BASS',
    instrumentId: 'finger_bass',
    role: 'bass',
    reverbSend: 0.03,
    sidechainAmount: 0.95,
    notes: [
      event('house-bass', S * 2, [33], S * 1.6, 0.8),
      event('house-bass', S * 6, [33], S * 1.6, 0.76),
      event('house-bass', S * 10, [36], S * 1.6, 0.8),
      event('house-bass', S * 14, [31], S * 1.6, 0.74),
    ],
  },
  {
    key: 'keys',
    name: 'CLUB RHODES',
    instrumentId: 'rhodes',
    role: 'keys',
    pan: -0.14,
    reverbSend: 0.32,
    notes: [
      chordEvent('house-keys', S * 2, 57, 'minor', S * 2.5, 0.4),
      chordEvent('house-keys', S * 6, 53, 'major', S * 2.5, 0.38),
      chordEvent('house-keys', S * 10, 55, 'minor', S * 2.5, 0.4),
      chordEvent('house-keys', S * 14, 60, 'major', S * 1.8, 0.36),
    ],
  },
  {
    key: 'synth',
    name: 'STAB SAW',
    instrumentId: 'supersaw',
    role: 'synth',
    pan: 0.18,
    reverbSend: 0.28,
    notes: [
      chordEvent('house-stab', S * 4, 69, 'minor', S, 0.44),
      chordEvent('house-stab', S * 12, 69, 'minor', S, 0.44),
    ],
  },
  {
    key: 'pad',
    name: 'WARM PAD',
    instrumentId: 'warm_pad',
    role: 'pads',
    reverbSend: 0.46,
    sidechainAmount: 0.6,
    notes: [chordEvent('house-pad', 0, 45, 'minor', houseBar * 2, 0.28)],
  },
];

const BLUES_ROOT = 45; // A2
const bluesBar = ticksPerBar('4/4');

const bluesTracks: EnsembleTrackSpec[] = [
  {
    key: 'guitar',
    name: 'BLUES GUITAR',
    instrumentId: 'jazz_guitar',
    role: 'guitars',
    pan: -0.2,
    reverbSend: 0.3,
    notes: [
      chordEvent('blues-gtr', Q * 1, 45, 'major', Q * 1.2, 0.5),
      chordEvent('blues-gtr', Q * 4, 45, 'major', Q * 1.2, 0.48),
      chordEvent('blues-gtr', bluesBar + Q * 1, 50, 'major', Q * 1.2, 0.5),
      chordEvent('blues-gtr', bluesBar + Q * 4, 48, 'major', Q * 1.2, 0.46),
    ],
  },
  {
    key: 'bass',
    name: 'WALKING BASS',
    instrumentId: 'upright_bass',
    role: 'bass',
    reverbSend: 0.06,
    sidechainAmount: 0.4,
    notes: [
      event('blues-bass', 0, [33], Q, 0.62),
      event('blues-bass', Q, [36], Q, 0.58),
      event('blues-bass', Q * 2, [38], Q, 0.6),
      event('blues-bass', Q * 3, [40], Q, 0.56),
      event('blues-bass', bluesBar, [38], Q, 0.6),
      event('blues-bass', bluesBar + Q * 2, [35], Q, 0.56),
    ],
  },
  {
    key: 'kit',
    name: 'BRUSH KIT',
    instrumentId: 'jazz_kit',
    role: 'drums',
    reverbSend: 0.18,
    notes: [
      event('blues-kit', 0, [36], S, 0.6),
      event('blues-kit', S * 4, [38], S, 0.5),
      event('blues-kit', S * 8, [36], S, 0.56),
      event('blues-kit', S * 12, [38], S, 0.48),
      ...Array.from({ length: 8 }, (_, i) =>
        event('blues-ride', S * (i * 2 + 1), [46], S * 0.5, 0.26),
      ),
    ],
  },
  {
    key: 'sax',
    name: 'TENOR SAX',
    instrumentId: 'tenor_sax',
    role: 'melody',
    pan: 0.12,
    reverbSend: 0.4,
    notes: [
      event('blues-sax', Q * 1.5, [69], Q * 0.8, 0.56),
      event('blues-sax', Q * 2.5, [72], Q * 0.6, 0.5),
      event('blues-sax', bluesBar + Q, [74], Q, 0.54),
      event('blues-sax', bluesBar + Q * 3, [71], Q * 0.8, 0.5),
    ],
  },
  {
    key: 'organ',
    name: 'HAMMOND COMP',
    instrumentId: 'rock_organ',
    role: 'keys',
    pan: 0.22,
    reverbSend: 0.26,
    notes: [chordEvent('blues-organ', bluesBar, 45, 'major', bluesBar, 0.32)],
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
  lofi_den: {
    id: 'lofi_den',
    name: 'Lo-Fi Den',
    genre: 'melodic',
    tagline: 'A-dorian dust · Rhodes, upright bass, brushes and vibes.',
    bpm: 84,
    timeSignature: '4/4',
    swing: 0.18,
    scale: 'A_dorian',
    acoustics: 'room',
    rootMidi: LOFI_ROOT,
    loopBars: 2,
    tracks: lofiTracks,
    sections: [
      ensembleSection('Dust', 4, ['rhodes', 'bass']),
      ensembleSection('Groove', 8),
      ensembleSection('Break', 4, ['vibe', 'rhodes']),
      ensembleSection('Outro', 8),
    ],
  },
  trap_night: {
    id: 'trap_night',
    name: 'Trap Night',
    genre: 'phonk',
    tagline: 'D-phrygian pressure · trap kit, Titan 808, cowbell and VHS pad.',
    bpm: 140,
    timeSignature: '4/4',
    swing: 0.06,
    scale: 'D_phrygian',
    acoustics: 'studio',
    rootMidi: TRAP_ROOT,
    loopBars: 2,
    tracks: trapTracks,
    sections: [
      ensembleSection('Intro', 4, ['pad', 'cowbell']),
      ensembleSection('Drop', 8),
      ensembleSection('Roll', 4, ['bass', 'kit']),
      ensembleSection('Drop 2', 8),
    ],
  },
  metal_stack: {
    id: 'metal_stack',
    name: 'Metal Stack',
    genre: 'rock',
    tagline: 'F-minor wall · distortion guitars, pick bass and a rock kit.',
    bpm: 152,
    timeSignature: '4/4',
    swing: 0,
    scale: 'F_minor',
    acoustics: 'studio',
    rootMidi: METAL_ROOT,
    loopBars: 2,
    tracks: metalTracks,
    sections: [
      ensembleSection('Intro', 4, ['guitar', 'kit']),
      ensembleSection('Riff', 8),
      ensembleSection('Breakdown', 4, ['guitar', 'bass']),
      ensembleSection('Outro', 8),
    ],
  },
  pop_stage: {
    id: 'pop_stage',
    name: 'Pop Stage',
    genre: 'electronic',
    tagline: 'C-major lift · bright piano, finger bass, pop kit and a supersaw top.',
    bpm: 118,
    timeSignature: '4/4',
    swing: 0.02,
    scale: 'C_minor_pentatonic',
    acoustics: 'room',
    rootMidi: POP_ROOT,
    loopBars: 2,
    tracks: popTracks,
    sections: [
      ensembleSection('Verse', 4, ['piano', 'bass', 'kit']),
      ensembleSection('Chorus', 8),
      ensembleSection('Bridge', 4, ['synth', 'strings']),
      ensembleSection('Final Chorus', 8),
    ],
  },
  house_club: {
    id: 'house_club',
    name: 'House Club',
    genre: 'electronic',
    tagline: 'A-dorian club · four-on-the-floor, offbeat bass, Rhodes stabs and a supersaw.',
    bpm: 124,
    timeSignature: '4/4',
    swing: 0.05,
    scale: 'A_dorian',
    acoustics: 'studio',
    rootMidi: HOUSE_ROOT,
    loopBars: 2,
    tracks: houseTracks,
    sections: [
      ensembleSection('Intro', 4, ['kit', 'pad']),
      ensembleSection('Build', 8),
      ensembleSection('Drop', 4),
      ensembleSection('Outro', 8),
    ],
  },
  blues_hall: {
    id: 'blues_hall',
    name: 'Blues Hall',
    genre: 'jazz',
    tagline: 'A-major shuffle · jazz guitar, walking bass, brush kit and tenor sax.',
    bpm: 96,
    timeSignature: '4/4',
    swing: 0.6,
    scale: 'A_dorian',
    acoustics: 'room',
    rootMidi: BLUES_ROOT,
    loopBars: 2,
    tracks: bluesTracks,
    sections: [
      ensembleSection('Head', 4, ['guitar', 'bass', 'kit']),
      ensembleSection('Solo', 8),
      ensembleSection('Shout', 4, ['sax', 'organ']),
      ensembleSection('Out Head', 8),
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

