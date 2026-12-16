/**
 * PulseDeck — 20-Track Album builder.
 *
 *   node samples/20-track-album/build-album.mjs write
 *   node samples/20-track-album/build-album.mjs check  --from 1 --to 10
 *   node samples/20-track-album/build-album.mjs build  --from 1 --to 10
 *   node samples/20-track-album/build-album.mjs briefs
 *   node samples/20-track-album/build-album.mjs gates
 *   node samples/20-track-album/build-album.mjs report
 *
 * `write`  writes 20 SongScripts to samples/20-track-album/scripts/ and
 *          refreshes coverage.json.
 * `check`  validates + compiles each script (with --auto-repair) and audits it.
 * `build`  runs the full toolchain per track: validate-script, script
 *          (--auto-repair), inspect, audit --audio, improve, mix-doctor --fix,
 *          final audit --audio, render --midi. Writes reports/NN-slug.json.
 * `briefs` runs the brief path (compose + surgical edit) for all 20 tracks.
 * `gates`  writes final-gates.json from the saved reports.
 * `report` writes samples/20-track-album/README.md from the saved reports.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ALBUM = join(ROOT, 'samples', '20-track-album');
const SCRIPTS = join(ALBUM, 'scripts');
const SONGS = join(ALBUM, 'songs');
const REPORTS = join(ALBUM, 'reports');
const BRIEFS = join(ALBUM, 'briefs');
const RENDERS = join(ALBUM, 'renders');

const ROLE = {
  timpani: 'drums', jazz_kit: 'drums', acoustic_kit: 'drums', rock_kit: 'drums',
  world_percussion: 'drums', trap_drums: 'drums',
  double_bass: 'bass', upright_bass: 'bass', finger_bass: 'bass', pick_bass: 'bass',
  titan_808: 'bass', acid_303: 'bass',
  steinway_grand: 'keys', bright_piano: 'keys', harpsichord: 'keys', pipe_organ: 'keys',
  celesta: 'keys', rhodes: 'keys', wurlitzer: 'keys', rock_organ: 'keys',
  vibraphone: 'keys',
  tr808_cowbell: 'melody', supersaw: 'melody', fm_pluck: 'melody',
  jazz_guitar: 'guitars', nylon_guitar: 'guitars', steel_guitar: 'guitars',
  overdrive_guitar: 'guitars', distortion_guitar: 'guitars',
  violin: 'strings', viola: 'strings', cello: 'strings', string_ensemble: 'strings',
  slow_strings: 'strings',
  french_horn: 'brass', trumpet: 'brass', trombone: 'brass', tuba: 'brass',
  brass_section: 'brass', tenor_sax: 'brass', alto_sax: 'brass',
  choir_aah: 'choir', choir_ooh: 'choir', mellotron_choir: 'choir', soprano_lead: 'choir',
  warm_pad: 'pads', atmos_pad: 'pads',
  concert_harp: 'world', kalimba: 'world', flute: 'woodwinds', sitar: 'world', koto: 'world',
  shamisen: 'world', pan_flute: 'world', marimba: 'world', steel_drums: 'world',
};

const NAME = {
  steinway_grand: 'GRAND PIANO', bright_piano: 'BRIGHT PIANO', harpsichord: 'HARPSICHORD',
  pipe_organ: 'PIPE ORGAN', celesta: 'CELESTA', concert_harp: 'CONCERT HARP',
  violin: 'VIOLIN', viola: 'VIOLA', cello: 'CELLO', double_bass: 'DOUBLE BASS',
  string_ensemble: 'STRINGS', slow_strings: 'SLOW STRINGS', timpani: 'TIMPANI',
  choir_aah: 'CHOIR AAH', choir_ooh: 'CHOIR OOH', mellotron_choir: 'MELLOTRON',
  french_horn: 'FRENCH HORN', trumpet: 'TRUMPET', trombone: 'TROMBONE', tuba: 'TUBA',
  brass_section: 'BRASS SECTION', soprano_lead: 'SOPRANO', upright_bass: 'UPRIGHT BASS',
  rhodes: 'RHODES', wurlitzer: 'WURLITZER', vibraphone: 'VIBRAPHONE',
  jazz_guitar: 'JAZZ GUITAR', tenor_sax: 'TENOR SAX', alto_sax: 'ALTO SAX',
  jazz_kit: 'JAZZ KIT', nylon_guitar: 'NYLON GUITAR', steel_guitar: 'STEEL GUITAR',
  finger_bass: 'FINGER BASS', warm_pad: 'WARM PAD', kalimba: 'KALIMBA',
  acoustic_kit: 'ACOUSTIC KIT', flute: 'FLUTE', overdrive_guitar: 'OVERDRIVE',
  distortion_guitar: 'DISTORTION', pick_bass: 'PICK BASS', rock_organ: 'ROCK ORGAN',
  rock_kit: 'ROCK KIT', sitar: 'SITAR', koto: 'KOTO', shamisen: 'SHAMISEN',
  pan_flute: 'PAN FLUTE', marimba: 'MARIMBA', steel_drums: 'STEEL DRUMS',
  world_percussion: 'PERCUSSION', titan_808: 'TITAN 808', tr808_cowbell: 'COWBELL',
  supersaw: 'SUPERSAW', acid_303: 'ACID 303', fm_pluck: 'FM PLUCK',
  trap_drums: 'TRAP DRUMS', atmos_pad: 'ATMOS PAD',
};

/** P(cat, instrumentId, pattern, octave, density, [pan], [volume]) */
const P = (cat, inst, pat, oct, dens, pan = 0, vol = 0.82) => ({
  cat, inst, pat, oct, dens, pan, vol,
});

const BEATS = { '4/4': 4, '3/4': 3, '6/8': 3 };

/* ------------------------------------------------------------------ *
 * The 20 tracks — twenty different niches, each hand-designed.
 * ------------------------------------------------------------------ */
const TRACKS = [
  // 01 — Neo-soul
  {
    slug: 'velvet-pocket', title: 'VELVET POCKET', niche: 'Neo-soul pocket groove', style: 'blues_hall', mood: 'warm',
    bpm: 88, meter: '4/4', key: 'E_dorian', space: 'room', prog: [0, 3, 5, 4], progBridge: [5, 4, 3, 0], cpb: 2, seventh: true,
    swing: 0.24, drive: 0.24, sidechain: 0.16, filterHz: 10500, humanize: 0.52, targetSec: 82, shape: 'arch',
    parts: [
      P('comp', 'rhodes', 'comp', 0, 0.6, -0.3, 0.72),
      P('comp', 'jazz_guitar', 'arp', 0, 0.44, 0.38, 0.58),
      P('bass', 'finger_bass', 'walking', -1, 0.74, 0.0, 0.86),
      P('drums', 'acoustic_kit', 'shuffle', 0, 0.64, 0.0, 0.76),
      P('lead', 'vibraphone', 'lead', 0, 0.52, 0.2, 0.7),
      P('extra', 'tenor_sax', 'counter', 0, 0.42, 0.44, 0.64),
      P('pad', 'warm_pad', 'pad', 0, 0.5, -0.12, 0.54),
    ],
  },
  // 02 — Nordic folk lullaby
  {
    slug: 'snowfall-caravan', title: 'SNOWFALL CARAVAN', niche: 'Nordic folk lullaby', style: 'acoustic_ballad', mood: 'calm',
    bpm: 78, meter: '3/4', key: 'D_major', space: 'hall', prog: [0, 3, 1, 4], progBridge: [5, 3, 0, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.1, sidechain: 0.03, filterHz: 12500, humanize: 0.46, targetSec: 84, shape: 'ternary',
    parts: [
      P('comp', 'concert_harp', 'arp', 0, 0.56, -0.28, 0.64),
      P('comp', 'nylon_guitar', 'strum', 0, 0.5, 0.32, 0.62),
      P('pad', 'slow_strings', 'sustain', 0, 0.56, -0.1, 0.56),
      P('pad', 'french_horn', 'sustain', 0, 0.4, 0.42, 0.54),
      P('bass', 'double_bass', 'root', -1, 0.6, 0.0, 0.78),
      P('lead', 'flute', 'lead', 1, 0.54, 0.18, 0.72),
      P('extra', 'celesta', 'counter', 0, 0.4, 0.44, 0.58),
    ],
  },
  // 03 — Desert surf rock
  {
    slug: 'mirage-runner', title: 'MIRAGE RUNNER', niche: 'Desert surf rock', style: 'rock_band', mood: 'energetic',
    bpm: 136, meter: '4/4', key: 'A_bhairav', space: 'studio', prog: [0, 1, 4, 0], progBridge: [5, 4, 1, 0], cpb: 2, seventh: false,
    swing: 0.05, drive: 0.4, sidechain: 0.18, filterHz: 13500, humanize: 0.4, targetSec: 70, shape: 'arch',
    parts: [
      P('comp', 'overdrive_guitar', 'strum', 0, 0.62, -0.44, 0.7),
      P('comp', 'bright_piano', 'comp', 0, 0.48, 0.34, 0.64),
      P('bass', 'pick_bass', 'eighths', -1, 0.64, 0.0, 0.86),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.8, 0.0, 0.84),
      P('lead', 'tenor_sax', 'lead', 0, 0.56, 0.2, 0.76),
      P('extra', 'trumpet', 'counter', 0, 0.44, 0.46, 0.66),
    ],
  },
  // 04 — Baroque organ toccata
  {
    slug: 'cathedral-clockwork', title: 'CATHEDRAL CLOCKWORK', niche: 'Baroque organ toccata', style: 'romantic_orchestra', mood: 'bright',
    bpm: 104, meter: '4/4', key: 'C_harmonic_minor', space: 'hall', prog: [0, 3, 4, 0], progBridge: [5, 4, 3, 0], cpb: 2, seventh: false,
    swing: 0, drive: 0.08, sidechain: 0.02, filterHz: 15000, humanize: 0.34, targetSec: 78, shape: 'ternary',
    parts: [
      P('comp', 'harpsichord', 'arp', 0, 0.66, -0.32, 0.7),
      P('comp', 'pipe_organ', 'comp', 0, 0.54, 0.34, 0.62),
      P('bass', 'cello', 'walking', -1, 0.64, 0.0, 0.78),
      P('drums', 'timpani', 'root', 0, 0.42, -0.1, 0.6),
      P('lead', 'violin', 'lead', 1, 0.56, 0.2, 0.78),
      P('extra', 'viola', 'counter', 0, 0.46, 0.44, 0.62),
    ],
  },
  // 05 — Liquid drum & bass
  {
    slug: 'glass-rain', title: 'GLASS RAIN', niche: 'Liquid drum & bass', style: 'house_club', mood: 'dark',
    bpm: 172, meter: '4/4', key: 'F_minor', space: 'plate', prog: [0, 5, 3, 4], progBridge: [1, 4, 0, 5], cpb: 2, seventh: true,
    swing: 0, drive: 0.38, sidechain: 0.34, filterHz: 15000, humanize: 0.3, targetSec: 62, shape: 'club',
    parts: [
      P('drums', 'trap_drums', 'breakbeat', 0, 0.56, 0.0, 0.86),
      P('bass', 'titan_808', 'eighths', -1, 0.3, 0.0, 0.86),
      P('pad', 'atmos_pad', 'pad', 0, 0.42, -0.32, 0.6),
      P('comp', 'fm_pluck', 'arp', 0, 0.28, 0.34, 0.64),
      P('lead', 'supersaw', 'lead', 0, 0.4, 0.16, 0.72),
      P('extra', 'acid_303', 'counter', -1, 0.3, 0.36, 0.64),
    ],
  },
  // 06 — Gospel soul stampede
  {
    slug: 'morning-train', title: 'MORNING TRAIN', niche: 'Gospel soul stampede', style: 'blues_hall', mood: 'bright',
    bpm: 96, meter: '4/4', key: 'Bb_major', space: 'hall', prog: [0, 3, 4, 0], progBridge: [5, 4, 3, 4], cpb: 1, seventh: true,
    swing: 0.2, drive: 0.26, sidechain: 0.12, filterHz: 12500, humanize: 0.48, targetSec: 82, shape: 'arch',
    parts: [
      P('comp', 'pipe_organ', 'comp', 0, 0.6, -0.34, 0.68),
      P('pad', 'choir_aah', 'sustain', 0, 0.56, 0.34, 0.6),
      P('pad', 'choir_ooh', 'sustain', 0, 0.48, -0.1, 0.56),
      P('bass', 'finger_bass', 'walking', -1, 0.7, 0.0, 0.84),
      P('drums', 'acoustic_kit', 'shuffle', 0, 0.64, 0.0, 0.78),
      P('lead', 'soprano_lead', 'lead', 1, 0.54, 0.2, 0.78),
      P('extra', 'brass_section', 'counter', 0, 0.42, 0.46, 0.62),
    ],
  },
  // 07 — Jazz waltz noir
  {
    slug: 'midnight-carousel', title: 'MIDNIGHT CAROUSEL', niche: 'Jazz waltz noir', style: 'jazz_quartet', mood: 'dark',
    bpm: 92, meter: '3/4', key: 'C_minor', space: 'studio', prog: [0, 5, 3, 4], progBridge: [4, 3, 5, 0], cpb: 1, seventh: true,
    swing: 0.22, drive: 0.24, sidechain: 0.06, filterHz: 9500, humanize: 0.46, targetSec: 84, shape: 'ternary',
    parts: [
      P('comp', 'rhodes', 'comp', 0, 0.56, -0.3, 0.68),
      P('pad', 'slow_strings', 'sustain', 0, 0.46, 0.38, 0.54),
      P('bass', 'upright_bass', 'walking', -1, 0.66, 0.0, 0.8),
      P('drums', 'jazz_kit', 'shuffle', 0, 0.5, 0.08, 0.68),
      P('lead', 'trumpet', 'lead', 1, 0.54, 0.22, 0.74),
      P('extra', 'vibraphone', 'counter', 0, 0.44, 0.44, 0.62),
    ],
  },
  // 08 — Bollywood strings disco
  {
    slug: 'mirchi-disco', title: 'MIRCHI DISCO', niche: 'Bollywood strings disco', style: 'house_club', mood: 'energetic',
    bpm: 124, meter: '4/4', key: 'D_mixolydian', space: 'studio', prog: [0, 3, 5, 4], progBridge: [1, 4, 3, 0], cpb: 2, seventh: false,
    swing: 0.04, drive: 0.32, sidechain: 0.3, filterHz: 14500, humanize: 0.36, targetSec: 74, shape: 'club',
    parts: [
      P('pad', 'string_ensemble', 'sustain', 0, 0.56, -0.36, 0.62),
      P('comp', 'sitar', 'arp', 0, 0.46, 0.34, 0.66),
      P('drums', 'world_percussion', 'shuffle', 0, 0.56, 0.32, 0.72),
      P('drums', 'acoustic_kit', 'four_on_floor', 0, 0.74, 0.0, 0.8),
      P('bass', 'finger_bass', 'walking', -1, 0.72, 0.0, 0.86),
      P('lead', 'violin', 'lead', 1, 0.56, 0.18, 0.78),
      P('extra', 'marimba', 'counter', 0, 0.42, 0.46, 0.62),
    ],
  },
  // 09 — Ambient whale song
  {
    slug: 'deep-blue-hush', title: 'DEEP BLUE HUSH', niche: 'Ambient whale song', style: 'romantic_orchestra', mood: 'calm',
    bpm: 64, meter: '4/4', key: 'G_major', space: 'cathedral', prog: [0, 4, 5, 3], progBridge: [3, 5, 4, 0], cpb: 1, seventh: false,
    swing: 0, drive: 0.06, sidechain: 0.02, filterHz: 11000, humanize: 0.42, targetSec: 98, shape: 'slowbuild',
    parts: [
      P('pad', 'atmos_pad', 'pad', 0, 0.62, -0.34, 0.58),
      P('pad', 'warm_pad', 'pad', 0, 0.56, 0.34, 0.56),
      P('pad', 'choir_ooh', 'sustain', 0, 0.52, 0.12, 0.54),
      P('pad', 'slow_strings', 'sustain', 0, 0.52, -0.16, 0.52),
      P('bass', 'double_bass', 'root', -1, 0.56, 0.0, 0.74),
      P('comp', 'celesta', 'arp', 0, 0.62, 0.26, 0.64),
      P('lead', 'pan_flute', 'lead', 1, 0.56, 0.1, 0.68),
      P('extra', 'kalimba', 'counter', 1, 0.4, 0.46, 0.56),
    ],
  },
  // 10 — Afro-Cuban son montuno
  {
    slug: 'sol-de-miami', title: 'SOL DE MIAMI', niche: 'Afro-Cuban son montuno', style: 'world_ensemble', mood: 'warm',
    bpm: 104, meter: '4/4', key: 'F_major', space: 'studio', prog: [0, 3, 4, 0], progBridge: [5, 4, 3, 4], cpb: 2, seventh: false,
    swing: 0.08, drive: 0.28, sidechain: 0.14, filterHz: 13000, humanize: 0.44, targetSec: 76, shape: 'rondo',
    parts: [
      P('comp', 'bright_piano', 'comp', 0, 0.6, -0.34, 0.7),
      P('bass', 'tuba', 'root', -1, 0.62, 0.0, 0.82),
      P('drums', 'world_percussion', 'breakbeat', 0, 0.66, -0.25, 0.78),
      P('drums', 'acoustic_kit', 'shuffle', 0, 0.56, 0.25, 0.7),
      P('lead', 'brass_section', 'lead', 0, 0.54, 0.18, 0.76),
      P('extra', 'marimba', 'counter', 0, 0.5, 0.44, 0.64),
    ],
  },
  // 11 — Cyberpunk industrial techno
  {
    slug: 'chrome-district', title: 'CHROME DISTRICT', niche: 'Cyberpunk industrial techno', style: 'trap_night', mood: 'dark',
    bpm: 138, meter: '4/4', key: 'G_phrygian', space: 'studio', prog: [0, 1, 5, 0], progBridge: [4, 1, 5, 0], cpb: 2, seventh: false,
    swing: 0, drive: 0.5, sidechain: 0.4, filterHz: 13000, humanize: 0.28, targetSec: 64, shape: 'club',
    parts: [
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.76, 0.0, 0.86),
      P('bass', 'titan_808', 'root', -1, 0.6, 0.0, 0.88),
      P('bass', 'acid_303', 'eighths', -1, 0.32, -0.34, 0.72),
      P('pad', 'atmos_pad', 'pad', 0, 0.45, 0.34, 0.58),
      P('lead', 'supersaw', 'lead', 0, 0.4, 0.16, 0.72),
      P('comp', 'fm_pluck', 'arp', 0, 0.26, 0.4, 0.62),
      P('extra', 'tr808_cowbell', 'counter', 0, 0.3, 0.44, 0.58),
    ],
  },
  // 12 — Bluegrass barn burner
  {
    slug: 'creek-runner', title: 'CREEK RUNNER', niche: 'Bluegrass barn burner', style: 'acoustic_ballad', mood: 'bright',
    bpm: 144, meter: '4/4', key: 'A_major', space: 'dry', prog: [0, 4, 5, 3], progBridge: [1, 4, 0, 5], cpb: 2, seventh: false,
    swing: 0.06, drive: 0.2, sidechain: 0.08, filterHz: 12500, humanize: 0.42, targetSec: 66, shape: 'rondo',
    parts: [
      P('comp', 'steel_guitar', 'strum', 0, 0.46, -0.34, 0.7),
      P('comp', 'nylon_guitar', 'arp', 0, 0.32, 0.36, 0.62),
      P('bass', 'upright_bass', 'walking', -1, 0.56, 0.0, 0.84),
      P('drums', 'acoustic_kit', 'kick_snare', 0, 0.62, 0.0, 0.76),
      P('lead', 'violin', 'lead', 1, 0.44, 0.18, 0.78),
      P('extra', 'kalimba', 'counter', 1, 0.3, 0.44, 0.58),
    ],
  },
  // 13 — Spy thriller brass chase
  {
    slug: 'blue-crowbar', title: 'BLUE CROWBAR', niche: 'Spy thriller brass chase', style: 'jazz_quartet', mood: 'dark',
    bpm: 118, meter: '4/4', key: 'G_harmonic_minor', space: 'studio', prog: [0, 4, 1, 5], progBridge: [5, 3, 4, 0], cpb: 2, seventh: true,
    swing: 0.16, drive: 0.26, sidechain: 0.1, filterHz: 10500, humanize: 0.42, targetSec: 78, shape: 'arch',
    parts: [
      P('lead', 'alto_sax', 'lead', 0, 0.56, 0.2, 0.78),
      P('comp', 'brass_section', 'comp', 0, 0.48, -0.34, 0.66),
      P('extra', 'trombone', 'counter', 0, 0.44, 0.44, 0.64),
      P('comp', 'wurlitzer', 'comp', 0, 0.48, -0.12, 0.62),
      P('bass', 'upright_bass', 'walking', -1, 0.68, 0.0, 0.82),
      P('drums', 'jazz_kit', 'shuffle', 0, 0.56, 0.06, 0.72),
    ],
  },
  // 14 — Dream-pop waltz
  {
    slug: 'starburst-lullaby', title: 'STARBURST LULLABY', niche: 'Dream-pop waltz', style: 'pop_stage', mood: 'calm',
    bpm: 96, meter: '3/4', key: 'F#_major', space: 'cathedral', prog: [0, 4, 3, 5], progBridge: [5, 3, 0, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.36, sidechain: 0.14, filterHz: 12000, humanize: 0.42, targetSec: 82, shape: 'ternary',
    parts: [
      P('comp', 'overdrive_guitar', 'strum', 0, 0.56, -0.36, 0.66),
      P('comp', 'steinway_grand', 'arp', 0, 0.52, -0.12, 0.64),
      P('pad', 'warm_pad', 'pad', 0, 0.56, 0.34, 0.58),
      P('pad', 'slow_strings', 'sustain', 0, 0.56, 0.16, 0.56),
      P('bass', 'finger_bass', 'root', -1, 0.64, 0.0, 0.82),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.52, 0.0, 0.7),
      P('lead', 'mellotron_choir', 'lead', 0, 0.5, 0.22, 0.7),
      P('extra', 'vibraphone', 'counter', 0, 0.38, 0.46, 0.58),
    ],
  },
  // 15 — Flamenco rumba
  {
    slug: 'cordoba-ember', title: 'CORDOBA EMBER', niche: 'Flamenco rumba', style: 'world_ensemble', mood: 'warm',
    bpm: 112, meter: '4/4', key: 'E_phrygian', space: 'room', prog: [0, 3, 4, 0], progBridge: [1, 4, 3, 0], cpb: 2, seventh: false,
    swing: 0.08, drive: 0.24, sidechain: 0.1, filterHz: 12000, humanize: 0.44, targetSec: 70, shape: 'rondo',
    parts: [
      P('comp', 'nylon_guitar', 'strum', 0, 0.52, -0.34, 0.74),
      P('comp', 'steel_guitar', 'arp', 0, 0.38, 0.36, 0.62),
      P('pad', 'cello', 'sustain', 0, 0.4, 0.12, 0.6),
      P('bass', 'double_bass', 'root', -1, 0.64, 0.0, 0.82),
      P('drums', 'world_percussion', 'shuffle', 0, 0.62, 0.0, 0.78),
      P('lead', 'violin', 'lead', 1, 0.56, 0.18, 0.78),
      P('extra', 'flute', 'counter', 1, 0.32, 0.44, 0.6),
    ],
  },
  // 16 — Lo-fi cosmic bossa
  {
    slug: 'orbital-bossa', title: 'ORBITAL BOSSA', niche: 'Lo-fi cosmic bossa', style: 'lofi_den', mood: 'calm',
    bpm: 80, meter: '4/4', key: 'B_minor', space: 'room', prog: [0, 3, 5, 4], progBridge: [5, 4, 3, 0], cpb: 2, seventh: true,
    swing: 0.22, drive: 0.28, sidechain: 0.12, filterHz: 9000, humanize: 0.54, targetSec: 90, shape: 'arch',
    parts: [
      P('comp', 'jazz_guitar', 'comp', 0, 0.56, -0.3, 0.7),
      P('pad', 'warm_pad', 'pad', 0, 0.5, 0.34, 0.56),
      P('bass', 'upright_bass', 'walking', -1, 0.66, 0.0, 0.82),
      P('drums', 'jazz_kit', 'shuffle', 0, 0.52, 0.0, 0.7),
      P('lead', 'flute', 'lead', 1, 0.5, 0.2, 0.7),
      P('extra', 'vibraphone', 'counter', 0, 0.42, 0.44, 0.62),
    ],
  },
  // 17 — Trance cathedral euphoria
  {
    slug: 'cathedral-light', title: 'CATHEDRAL LIGHT', niche: 'Trance cathedral euphoria', style: 'house_club', mood: 'energetic',
    bpm: 136, meter: '4/4', key: 'A_minor', space: 'plate', prog: [0, 5, 3, 4], progBridge: [3, 4, 0, 5], cpb: 1, seventh: false,
    swing: 0, drive: 0.34, sidechain: 0.36, filterHz: 15500, humanize: 0.28, targetSec: 76, shape: 'club',
    parts: [
      P('comp', 'supersaw', 'comp', 0, 0.58, -0.34, 0.68),
      P('comp', 'fm_pluck', 'arp', 0, 0.54, 0.34, 0.66),
      P('pad', 'choir_aah', 'sustain', 0, 0.5, 0.12, 0.58),
      P('bass', 'acid_303', 'root', -1, 0.72, 0.0, 0.84),
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.8, 0.0, 0.84),
      P('lead', 'supersaw', 'lead', 0, 0.54, 0.18, 0.76),
      P('extra', 'tr808_cowbell', 'counter', 0, 0.4, 0.46, 0.58),
    ],
  },
  // 18 — Japanese koto & shamisen chamber
  {
    slug: 'kyoto-rain-garden', title: 'KYOTO RAIN GARDEN', niche: 'Japanese koto & shamisen chamber', style: 'world_ensemble', mood: 'calm',
    bpm: 84, meter: '4/4', key: 'A_minor_pentatonic', space: 'hall', prog: [0, 2, 5, 3], progBridge: [3, 0, 4, 2], cpb: 1, seventh: false,
    swing: 0.03, drive: 0.12, sidechain: 0.05, filterHz: 11500, humanize: 0.46, targetSec: 84, shape: 'ternary',
    parts: [
      P('comp', 'koto', 'arp', 0, 0.6, -0.32, 0.7),
      P('pad', 'slow_strings', 'sustain', 0, 0.54, 0.34, 0.56),
      P('bass', 'cello', 'walking', -1, 0.58, 0.0, 0.76),
      P('lead', 'shamisen', 'lead', 0, 0.56, 0.18, 0.74),
      P('extra', 'flute', 'counter', 1, 0.44, 0.42, 0.62),
      P('extra', 'viola', 'sustain', 0, 0.42, -0.14, 0.56),
    ],
  },
  // 19 — Melodic hardcore anthem
  {
    slug: 'flashpoint', title: 'FLASHPOINT', niche: 'Melodic hardcore anthem', style: 'rock_band', mood: 'energetic',
    bpm: 174, meter: '4/4', key: 'D_minor', space: 'studio', prog: [0, 5, 3, 4], progBridge: [3, 5, 4, 0], cpb: 1, seventh: false,
    swing: 0, drive: 0.52, sidechain: 0.22, filterHz: 14000, humanize: 0.36, targetSec: 64, shape: 'arch',
    parts: [
      P('comp', 'distortion_guitar', 'power', 0, 0.54, -0.44, 0.8),
      P('comp', 'overdrive_guitar', 'strum', 0, 0.34, 0.4, 0.66),
      P('bass', 'pick_bass', 'root', -1, 0.8, 0.0, 0.88),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.82, 0.0, 0.86),
      P('pad', 'rock_organ', 'comp', 0, 0.3, -0.2, 0.6),
      P('pad', 'string_ensemble', 'sustain', 0, 0.36, 0.26, 0.56),
      P('lead', 'overdrive_guitar', 'lead', 0, 0.42, 0.16, 0.8),
    ],
  },
  // 20 — West African highlife 6/8
  {
    slug: 'river-of-drums', title: 'RIVER OF DRUMS', niche: 'West African highlife 6/8', style: 'world_ensemble', mood: 'energetic',
    bpm: 112, meter: '6/8', key: 'G_major', space: 'hall', prog: [0, 4, 5, 3], progBridge: [3, 4, 0, 5], cpb: 2, seventh: false,
    swing: 0.08, drive: 0.26, sidechain: 0.12, filterHz: 13000, humanize: 0.44, targetSec: 70, shape: 'rondo',
    parts: [
      P('comp', 'marimba', 'arp', 0, 0.5, -0.34, 0.68),
      P('comp', 'steel_drums', 'comp', 0, 0.48, 0.34, 0.66),
      P('bass', 'finger_bass', 'walking', -1, 0.64, 0.0, 0.86),
      P('drums', 'world_percussion', 'shuffle', 0, 0.62, 0.28, 0.78),
      P('drums', 'acoustic_kit', 'kick_snare', 0, 0.56, -0.2, 0.72),
      P('lead', 'flute', 'lead', 1, 0.5, 0.18, 0.74),
      P('extra', 'kalimba', 'counter', 1, 0.36, 0.46, 0.6),
    ],
  },
];

/* ------------------------------------------------------------------ *
 * Form builder — six contrasting sections per track. The shape chooses
 * names and energy arc; casts follow the part categories so instruments
 * enter and leave at every transition.
 * ------------------------------------------------------------------ */
const SHAPES = {
  arch: [
    { name: 'Intro', energy: 0.38, cast: 'intro' },
    { name: 'Verse', energy: 0.62, cast: 'verse' },
    { name: 'Chorus', energy: 0.9, cast: 'all' },
    { name: 'Bridge', energy: 0.5, cast: 'break' },
    { name: 'Finale', energy: 0.96, cast: 'all' },
    { name: 'Outro', energy: 0.38, cast: 'intro' },
  ],
  club: [
    { name: 'Intro', energy: 0.42, cast: 'intro' },
    { name: 'Build', energy: 0.64, cast: 'verse' },
    { name: 'Drop', energy: 0.9, cast: 'all' },
    { name: 'Break', energy: 0.52, cast: 'break' },
    { name: 'Drop II', energy: 0.96, cast: 'all' },
    { name: 'Outro', energy: 0.42, cast: 'intro' },
  ],
  ternary: [
    { name: 'Intro', energy: 0.38, cast: 'intro' },
    { name: 'A', energy: 0.62, cast: 'verse' },
    { name: 'B', energy: 0.88, cast: 'all' },
    { name: 'Bridge', energy: 0.5, cast: 'break' },
    { name: 'A\'', energy: 0.95, cast: 'all' },
    { name: 'Outro', energy: 0.38, cast: 'intro' },
  ],
  slowbuild: [
    { name: 'Opening', energy: 0.36, cast: 'intro' },
    { name: 'Theme', energy: 0.58, cast: 'verse' },
    { name: 'Rise', energy: 0.76, cast: 'all' },
    { name: 'Stillness', energy: 0.5, cast: 'break' },
    { name: 'Tide', energy: 0.95, cast: 'all' },
    { name: 'Coda', energy: 0.36, cast: 'intro' },
  ],
  rondo: [
    { name: 'Intro', energy: 0.4, cast: 'intro' },
    { name: 'A', energy: 0.64, cast: 'verse' },
    { name: 'B', energy: 0.86, cast: 'all' },
    { name: 'A II', energy: 0.68, cast: 'verse' },
    { name: 'Bridge', energy: 0.5, cast: 'break' },
    { name: 'Finale', energy: 0.96, cast: 'all' },
    { name: 'Outro', energy: 0.38, cast: 'intro' },
  ],
};

function uniqueIds(parts) {
  const seen = {};
  return parts.map((part) => {
    const base = part.id ?? part.cat;
    const count = (seen[base] ?? 0) + 1;
    seen[base] = count;
    return count === 1 ? base : `${base}-${count}`;
  });
}

function castIds(parts, uids, mode) {
  const all = parts.map((part, i) => ({ part, id: uids[i] }));
  const pick = (predicate) => all.filter(({ part }) => predicate(part)).map(({ id }) => id);
  if (mode === 'all') return all.map(({ id }) => id);
  if (mode === 'verse') {
    const ids = pick((p) => p.cat !== 'extra');
    return ids.length > 0 ? ids : all.map(({ id }) => id);
  }
  if (mode === 'break') {
    const ids = pick((p) => ['comp', 'bass', 'pad', 'lead'].includes(p.cat));
    return ids.length > 0 ? ids : all.map(({ id }) => id);
  }
  // intro/outro: rhythm bed and harmony, no lead or colour parts.
  const bed = pick((p) => ['comp', 'bass', 'pad', 'drums'].includes(p.cat) && p.cat !== 'drums');
  if (bed.length > 0) return bed;
  const harmony = pick((p) => p.cat !== 'lead' && p.cat !== 'extra');
  return harmony.length > 0 ? harmony : all.map(({ id }) => id);
}

function buildForm(spec) {
  const beats = BEATS[spec.meter];
  const total = Math.max(24, Math.min(64, Math.round((spec.targetSec * spec.bpm) / (beats * 60))));
  const shape = SHAPES[spec.shape ?? 'arch'];
  const intro = Math.max(2, Math.round(total * 0.1));
  const outro = Math.max(2, Math.round(total * 0.08));
  const middle = total - intro - outro;
  const inner = shape.slice(1, -1);
  const weights = inner.length === 4 ? [0.24, 0.28, 0.2, 0.28] : [0.17, 0.23, 0.14, 0.18, 0.28];
  const raw = weights.map((w) => Math.max(2, Math.round(middle * w)));
  const diff = middle - raw.reduce((a, b) => a + b, 0);
  raw[raw.length - 1] += diff;
  const uids = uniqueIds(spec.parts);
  const sections = [];
  sections.push({
    name: shape[0].name, bars: intro, energy: shape[0].energy,
    parts: castIds(spec.parts, uids, shape[0].cast),
  });
  let innerIndex = 0;
  for (let i = 1; i < shape.length - 1; i += 1) {
    const def = shape[i];
    const section = {
      name: def.name, bars: raw[innerIndex], energy: def.energy,
      parts: castIds(spec.parts, uids, def.cast),
    };
    if (def.cast === 'break' && spec.progBridge) section.progression = spec.progBridge;
    if (def.cast === 'all' && def.energy >= 0.94 && spec.progFinale) section.progression = spec.progFinale;
    sections.push(section);
    innerIndex += 1;
  }
  sections.push({
    name: shape[shape.length - 1].name, bars: outro, energy: shape[shape.length - 1].energy,
    parts: castIds(spec.parts, uids, shape[shape.length - 1].cast),
  });
  return sections;
}

function toScript(spec, index) {
  const n = String(index + 1).padStart(2, '0');
  const uids = uniqueIds(spec.parts);
  return {
    id: `${n}-${spec.slug}`,
    title: spec.title,
    style: spec.style,
    bpm: spec.bpm,
    meter: spec.meter,
    key: spec.key,
    seed: 2000 + index * 53,
    notes: `${spec.niche}: ${spec.title} — SongScript authored for the PulseDeck 20-track album.`,
    harmony: { progression: spec.prog, chordsPerBar: spec.cpb, seventh: spec.seventh },
    form: buildForm(spec),
    parts: spec.parts.map((part, i) => ({
      id: uids[i],
      name: NAME[part.inst],
      role: part.cat === 'lead' || (part.cat === 'extra' && part.pat === 'counter') ? 'melody' : ROLE[part.inst],
      instrumentId: part.inst,
      pattern: part.pat,
      octave: part.oct,
      density: part.dens,
      volume: part.vol,
      pan: part.pan,
      reverbSend: Math.min(0.6, 0.1 + Math.abs(part.pan) * 0.4 + (part.cat === 'pad' ? 0.2 : 0)),
    })),
    mix: {
      space: spec.space,
      filterHz: spec.filterHz,
      drive: spec.drive,
      sidechain: spec.sidechain,
      swing: spec.swing,
      transitions: true,
    },
    humanize: spec.humanize,
  };
}

/* ------------------------------------------------------------------ *
 * CLI helpers
 * ------------------------------------------------------------------ */
function deck(args) {
  const out = execFileSync(process.execPath, [join(ROOT, 'scripts', 'deck.mjs'), ...args, '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const start = out.indexOf('{');
  const end = out.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error(`No JSON from deck ${args[0]}: ${out.slice(0, 300)}`);
  return JSON.parse(out.slice(start, end + 1));
}

function ensureDirs() {
  for (const dir of [SCRIPTS, SONGS, REPORTS, BRIEFS, RENDERS]) mkdirSync(dir, { recursive: true });
}

function argRange() {
  const argv = process.argv.slice(2);
  const val = (flag, fallback) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? Number(argv[at + 1]) : fallback;
  };
  return { from: val('--from', 1), to: val('--to', TRACKS.length) };
}

/* ------------------------------------------------------------------ *
 * Commands
 * ------------------------------------------------------------------ */
function cmdWrite() {
  ensureDirs();
  TRACKS.forEach((spec, index) => {
    const script = toScript(spec, index);
    const file = join(SCRIPTS, `${script.id}.json`);
    writeFileSync(file, `${JSON.stringify(script, null, 2)}\n`);
  });
  console.log(`Wrote ${TRACKS.length} scripts to samples/20-track-album/scripts/`);
  coverageFromScripts();
}

function coverageFromScripts() {
  const scripts = readdirSync(SCRIPTS).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(readFileSync(join(SCRIPTS, f), 'utf8')));
  const instruments = new Set();
  const patterns = new Set();
  const modes = new Set();
  const meters = new Set();
  const spaces = new Set();
  const niches = [];
  for (const s of scripts) {
    meters.add(s.meter);
    modes.add(String(s.key).split('_').slice(1).join('_'));
    spaces.add(s.mix.space);
    for (const p of s.parts) {
      instruments.add(p.instrumentId);
      patterns.add(p.pattern);
    }
    niches.push(s.notes);
  }
  const ALL_INSTR = Object.keys(ROLE);
  const ALL_PATTERNS = ['kick_snare', 'four_on_floor', 'breakbeat', 'shuffle', 'root', 'eighths', 'walking',
    'comp', 'pad', 'arp', 'power', 'strum', 'sustain', 'lead', 'counter'];
  const ALL_MODES = ['major', 'minor', 'dorian', 'phrygian', 'mixolydian', 'harmonic_minor',
    'minor_pentatonic', 'bhairav'];
  const report = {
    scripts: scripts.length,
    instruments: { used: instruments.size, total: ALL_INSTR.length, missing: ALL_INSTR.filter((i) => !instruments.has(i)) },
    patterns: { used: patterns.size, missing: ALL_PATTERNS.filter((p) => !patterns.has(p)) },
    modes: { used: [...modes].sort(), missing: ALL_MODES.filter((m) => !modes.has(m)) },
    meters: [...meters].sort(),
    spaces: [...spaces].sort(),
    ensembles: [...new Set(scripts.map((s) => s.style).filter(Boolean))].sort(),
  };
  writeFileSync(join(ALBUM, 'coverage.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  return report;
}

function cmdCheck() {
  ensureDirs();
  const { from, to } = argRange();
  let failed = 0;
  for (let n = from; n <= to; n += 1) {
    const spec = TRACKS[n - 1];
    if (!spec) continue;
    const scriptFile = join(SCRIPTS, `${String(n).padStart(2, '0')}-${spec.slug}.json`);
    const songFile = join(SONGS, `${String(n).padStart(2, '0')}-${spec.slug}.json`);
    try {
      const validated = deck(['validate-script', scriptFile]);
      const compiled = deck(['script', scriptFile, '--out', songFile, '--auto-repair']);
      const audit = deck(['audit', songFile]);
      const a = audit.audit;
      const bad = audit.pass && (audit.failures ?? []).length === 0;
      if (!bad) failed += 1;
      console.log(
        `${String(n).padStart(2, '0')} ${spec.slug.padEnd(22)} ${bad ? 'PASS' : 'FAIL'} ` +
        `sec=${a.seconds} notes=${a.notes} mel=${a.melodyCoverage} ` +
        `energy=${a.energyDelta} clash=${a.clash} fails=${(audit.failures ?? []).map((f) => `${f.gate}:${f.actual}`).join(',') || '-'} ` +
        `warn=${(validated.warnings ?? []).length} repairs=${(compiled.repairs ?? []).length}`,
      );
    } catch (error) {
      failed += 1;
      console.log(`${String(n).padStart(2, '0')} ${spec.slug.padEnd(22)} ERROR ${String(error.message).split('\n')[0]}`);
    }
  }
  console.log(`check done: ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
}

function cmdBuild() {
  ensureDirs();
  const { from, to } = argRange();
  const force = process.argv.includes('--force');
  for (let n = from; n <= to; n += 1) {
    const spec = TRACKS[n - 1];
    if (!spec) continue;
    const nn = String(n).padStart(2, '0');
    const base = `${nn}-${spec.slug}`;
    const scriptFile = join(SCRIPTS, `${base}.json`);
    const songFile = join(SONGS, `${base}.json`);
    const reportFile = join(REPORTS, `${base}.json`);
    if (!force && existsSync(reportFile)) {
      const prev = JSON.parse(readFileSync(reportFile, 'utf8'));
      if (prev.ok) {
        console.log(`${base} cached`);
        continue;
      }
    }
    const report = { track: base, title: spec.title, niche: spec.niche, steps: {} };
    try {
      report.steps.validate = deck(['validate-script', scriptFile]);
      report.steps.compile = deck(['script', scriptFile, '--out', songFile, '--auto-repair']);
      report.steps.inspect = deck(['inspect', songFile]);
      report.steps.audit = deck(['audit', songFile]);
      report.steps.improve = deck(['improve', songFile, '--style', spec.style]);
      // Gate the improve result: the rendered song must pass every audit gate.
      // If the improve phrase pass regresses a gate (note count > 600, clash > 0.45
      // and so on), keep the compiled, auto-repaired version that passed above.
      if (report.steps.improve.pass !== true) {
        report.improveKeep = false;
        report.improveFallbackReason = (report.steps.improve.after?.failures ?? []).length
          ? report.steps.improve.after.failures.map((f) => `${f.gate}:${f.actual}`).join(',')
          : `clash:${report.steps.improve.after?.audit?.clash}`;
        report.steps.recompile = deck(['script', scriptFile, '--out', songFile, '--auto-repair']);
      } else {
        report.improveKeep = true;
      }
      report.steps.mixDoctor = deck(['mix-doctor', songFile, '--fix']);
      report.steps.finalAudit = deck(['audit', songFile, '--audio']);
      const finalGatePass =
        report.steps.finalAudit.pass === true && (report.steps.finalAudit.failures ?? []).length === 0;
      report.finalGate = {
        pass: finalGatePass,
        seconds: report.steps.finalAudit.audit.seconds,
        notes: report.steps.finalAudit.audit.notes,
        melodyCoverage: report.steps.finalAudit.audit.melodyCoverage,
        energyDelta: report.steps.finalAudit.audit.energyDelta,
        silentBars: report.steps.finalAudit.audit.silentBars,
        outOfRange: report.steps.finalAudit.audit.outOfRange,
        clash: report.steps.finalAudit.audit.clash,
        failures: report.steps.finalAudit.failures ?? [],
        peak: report.steps.finalAudit.audio?.peak,
        rms: report.steps.finalAudit.audio?.rms,
        clipping: report.steps.finalAudit.audio?.clipping,
      };
      if (!finalGatePass) {
        throw new Error(`Final audit failed: ${JSON.stringify(report.finalGate)}`);
      }
      report.steps.render = deck(['render', songFile, '--out', RENDERS, '--name', base, '--midi']);
      report.ok = true;
      console.log(
        `${base} OK sec=${report.steps.finalAudit.audit.seconds} notes=${report.steps.finalAudit.audit.notes} ` +
        `peak=${report.steps.finalAudit.audio?.peak} rms=${report.steps.finalAudit.audio?.rms} ` +
        `clash=${report.steps.finalAudit.audit.clash} improveKept=${report.improveKeep}`,
      );
    } catch (error) {
      report.ok = false;
      report.error = String(error.message ?? error).slice(0, 2000);
      console.log(`${base} ERROR ${report.error.split('\n')[0]}`);
    }
    writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  }
}

function cmdBriefs() {
  ensureDirs();
  const composed = [];
  for (let n = 1; n <= TRACKS.length; n += 1) {
    const spec = TRACKS[n - 1];
    if (!spec.style) continue;
    const nn = String(n).padStart(2, '0');
    const base = `${nn}-${spec.slug}`;
    const out = join(BRIEFS, `${base}-brief.json`);
    try {
      const res = deck([
        'compose', '--style', spec.style,
        '--mood', spec.mood ?? 'warm', '--bpm', String(spec.bpm), '--meter', spec.meter,
        '--key', spec.key, '--bars', spec.meter === '6/8' ? '44' : '34',
        '--title', `${spec.title} BRIEF`, '--seed', String(4000 + n), '--auto-repair',
        '--out', out,
      ]);
      // Deliberate surgical edits through the edit tool: title, space and a
      // section energy lift on the opening block.
      const edited = deck(['edit', out, '--ops', JSON.stringify([
        { op: 'set_title', title: `${spec.title} BRIEF` },
        { op: 'set_space', space: spec.space },
        { op: 'set_section_energy', sectionId: 'section-1', energy: 0.34 },
      ])]);
      composed.push({
        base, ok: true, path: res.path, warnings: (res.warnings ?? []).length,
        repairCount: (res.repairs ?? []).length, applied: edited.applied ?? [],
        editOk: edited.ok === true,
      });
      console.log(`${base} brief OK ${res.path}`);
    } catch (error) {
      composed.push({ base, ok: false, error: String(error.message ?? error).slice(0, 500) });
      console.log(`${base} brief ERROR ${String(error.message).split('\n')[0]}`);
    }
  }
  writeFileSync(join(ALBUM, 'briefs-report.json'), `${JSON.stringify(composed, null, 2)}\n`);
}

function readReports() {
  const rows = [];
  for (let n = 1; n <= TRACKS.length; n += 1) {
    const spec = TRACKS[n - 1];
    const nn = String(n).padStart(2, '0');
    const base = `${nn}-${spec.slug}`;
    const reportFile = join(REPORTS, `${base}.json`);
    if (!existsSync(reportFile)) continue;
    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    const finalAudit = report.steps?.finalAudit;
    const audit = finalAudit?.audit ?? report.steps?.audit?.audit ?? {};
    const render = report.steps?.render ?? {};
    rows.push({
      n, base, spec, report,
      bars: audit.bars,
      seconds: audit.seconds ?? render.durationSec,
      notes: audit.notes,
      melodyCoverage: audit.melodyCoverage,
      energyDelta: audit.energyDelta,
      clash: audit.clash,
      peak: finalAudit?.audio?.peak ?? report.steps?.audit?.audio?.peak,
      rms: finalAudit?.audio?.rms ?? report.steps?.audit?.audio?.rms,
      gatePass: report.finalGate?.pass === true,
      wav: render.wavPath, beats: render.beatsPath, midi: render.midiPath,
      ok: report.ok === true,
    });
  }
  return rows;
}

function cmdGates() {
  const rows = readReports();
  const gates = {};
  for (const r of rows) {
    const WAV = r.wav && existsSync(r.wav);
    const BEATS = r.beats && existsSync(r.beats);
    const MIDI = r.midi && existsSync(r.midi);
    gates[r.base] = {
      pass: r.gatePass && WAV && BEATS && MIDI,
      failures: r.report.finalGate?.failures ?? [],
      bars: r.bars,
      seconds: r.seconds,
      notes: r.notes,
      melodyCoverage: r.melodyCoverage,
      energyDelta: r.energyDelta,
      silentBars: r.report.finalGate?.silentBars ?? 0,
      outOfRange: r.report.finalGate?.outOfRange ?? 0,
      clash: r.clash,
      peak: r.peak,
      rms: r.rms,
      wav: WAV,
      beats: BEATS,
      midi: MIDI,
    };
  }
  writeFileSync(join(ALBUM, 'final-gates.json'), `${JSON.stringify(gates, null, 2)}\n`);
  const passed = Object.values(gates).filter((g) => g.pass).length;
  console.log(`Wrote final-gates.json: ${passed}/${Object.keys(gates).length} tracks pass with all files present`);
  process.exitCode = passed === TRACKS.length ? 0 : 1;
}

function cmdReport() {
  const rows = readReports();
  const lines = [];
  lines.push('# PulseDeck — 20-Track Album (Sample Tracks)');
  lines.push('');
  lines.push('Twenty original instrumental sample tracks, one niche each, built with the PulseDeck toolchain.');
  lines.push('These are sample music tracks kept under `samples/`; the WAV, beats and MIDI renders are tracked in `renders/`.');
  lines.push('');
  lines.push('- `scripts/` — 20 SongScripts (source of truth)');
  lines.push('- `songs/` — 20 compiled songs after `--auto-repair`, `improve` and `mix-doctor --fix`');
  lines.push('- `reports/` — per-track toolchain receipts (validate, compile, inspect, audit, improve, mix-doctor, final audit, render)');
  lines.push('- `briefs/` — 20 ensemble briefs composed through the `compose` path and edited with `edit`');
  lines.push('- `coverage.json` — instrument, pattern, mode, meter and space coverage');
  lines.push('- `final-gates.json` — measured gate values, peak and file checks for all 20 tracks');
  lines.push('- `renders/` — 20 WAV renders, 20 `_beats.json` sync files and 20 `.mid` MIDI files (tracked, not git-ignored)');
  lines.push('');
  lines.push('Rebuild one track: `npm run deck -- script samples/20-track-album/scripts/NN-slug.json --out samples/20-track-album/songs/NN-slug.json --auto-repair && npm run deck -- render samples/20-track-album/songs/NN-slug.json --out samples/20-track-album/renders --name NN-slug --midi`.');
  lines.push('');
  lines.push('Rebuild everything: `node samples/20-track-album/build-album.mjs build --from 1 --to 20 --force`.');
  lines.push('');
  lines.push('| # | Title | Niche | Key | Meter | BPM | Bars | Sec | Notes | Melody | Energy Δ | Clash | Peak | RMS | Final gate |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const gate = r.gatePass ? 'PASS' : 'FAIL';
    lines.push(`| ${r.n} | ${r.spec.title} | ${r.spec.niche} | ${r.spec.key} | ${r.spec.meter} | ${r.spec.bpm} | ${r.bars ?? '-'} | ${r.seconds ?? '-'} | ${r.notes ?? '-'} | ${r.melodyCoverage ?? '-'} | ${r.energyDelta ?? '-'} | ${r.clash ?? '-'} | ${r.peak ?? '-'} | ${r.rms ?? '-'} | ${gate} |`);
  }
  lines.push('');
  lines.push('All renders were checked by measurement (duration, peak, RMS, clash, melody coverage, energy contrast, gates). None were checked by ear.');
  writeFileSync(join(ALBUM, 'README.md'), `${lines.join('\n')}\n`);
  console.log(`Wrote samples/20-track-album/README.md with ${rows.length} tracks`);
}

const command = process.argv[2] ?? 'write';
if (command === 'write') cmdWrite();
else if (command === 'check') cmdCheck();
else if (command === 'build') cmdBuild();
else if (command === 'briefs') cmdBriefs();
else if (command === 'gates') cmdGates();
else if (command === 'report') cmdReport();
else throw new Error(`Unknown command ${command}`);
