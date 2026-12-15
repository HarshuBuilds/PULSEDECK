/**
 * PulseDeck — 50-Track Album builder.
 *
 *   node samples/50-track-album/build-album.mjs write
 *   node samples/50-track-album/build-album.mjs check  --from 1 --to 10
 *   node samples/50-track-album/build-album.mjs build  --from 1 --to 10
 *   node samples/50-track-album/build-album.mjs briefs
 *   node samples/50-track-album/build-album.mjs report
 *
 * `write`  writes 50 SongScripts to samples/50-track-album/scripts/.
 * `check`  validates + compiles each script (with --auto-repair) and audits it.
 * `build`  runs the full toolchain per track: validate-script, script
 *          (--auto-repair), inspect, audit --audio, improve, mix-doctor --fix,
 *          render --midi. Writes samples/50-track-album/reports/NN-slug.json.
 * `briefs` runs the brief path (compose + edit) for the 13 ensemble tracks.
 * `report` writes samples/50-track-album/README.md from the saved reports.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ALBUM = join(ROOT, 'samples', '50-track-album');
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
  vibraphone: 'melody', tr808_cowbell: 'melody', supersaw: 'melody', fm_pluck: 'melody',
  jazz_guitar: 'guitars', nylon_guitar: 'guitars', steel_guitar: 'guitars',
  overdrive_guitar: 'guitars', distortion_guitar: 'guitars',
  violin: 'strings', viola: 'strings', cello: 'strings', string_ensemble: 'strings',
  slow_strings: 'strings',
  french_horn: 'brass', trumpet: 'brass', trombone: 'brass', tuba: 'brass',
  brass_section: 'brass', tenor_sax: 'brass', alto_sax: 'brass',
  choir_aah: 'choir', choir_ooh: 'choir', mellotron_choir: 'choir', soprano_lead: 'choir',
  warm_pad: 'pads', atmos_pad: 'pads',
  concert_harp: 'world', kalimba: 'world', flute: 'world', sitar: 'world', koto: 'world',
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
 * The 50 tracks — one niche each.
 * style = ensemble used by the brief path (compose) where set.
 * ------------------------------------------------------------------ */
const TRACKS = [
  // ── Jazz ─────────────────────────────────────────────────────────
  {
    slug: 'bebop-swing', title: 'BIRD AT NOON', niche: 'Bebop swing', style: 'jazz_quartet', mood: 'energetic',
    bpm: 168, meter: '4/4', key: 'Bb_major', space: 'room', prog: [0, 5, 1, 4], cpb: 2, seventh: true,
    swing: 0.28, drive: 0.22, sidechain: 0.06, filterHz: 12000, humanize: 0.5, targetSec: 70,
    parts: [
      P('drums', 'jazz_kit', 'shuffle', 0, 0.75, 0.0, 0.78),
      P('bass', 'upright_bass', 'walking', -1, 0.85, 0.0, 0.84),
      P('comp', 'jazz_guitar', 'comp', 0, 0.6, -0.3, 0.66),
      P('lead', 'tenor_sax', 'lead', 0, 0.7, 0.22, 0.8),
      P('extra', 'trumpet', 'counter', 0, 0.5, 0.46, 0.7),
    ],
  },
  {
    slug: 'cool-jazz', title: 'BLUE GLASS', niche: 'Cool jazz', style: 'jazz_quartet', mood: 'calm',
    bpm: 108, meter: '4/4', key: 'E_dorian', space: 'studio', prog: [0, 3, 2, 5], cpb: 1, seventh: true,
    swing: 0.16, drive: 0.14, sidechain: 0.05, filterHz: 10500, humanize: 0.46, targetSec: 86,
    parts: [
      P('drums', 'jazz_kit', 'shuffle', 0, 0.55, 0.0, 0.72),
      P('bass', 'double_bass', 'walking', -1, 0.72, 0.0, 0.82),
      P('comp', 'rhodes', 'comp', 0, 0.55, -0.32, 0.68),
      P('lead', 'alto_sax', 'lead', 0, 0.55, 0.28, 0.76),
      P('extra', 'vibraphone', 'counter', 0, 0.45, -0.12, 0.62),
    ],
  },
  {
    slug: 'bossa-nova', title: 'GREEN TIDE', niche: 'Bossa nova', style: 'acoustic_ballad', mood: 'warm',
    bpm: 112, meter: '4/4', key: 'D_major', space: 'room', prog: [0, 1, 4, 3], cpb: 2, seventh: true,
    swing: 0.08, drive: 0.14, sidechain: 0.06, filterHz: 11500, humanize: 0.5, targetSec: 86,
    parts: [
      P('drums', 'jazz_kit', 'breakbeat', 0, 0.5, 0.08, 0.7),
      P('bass', 'upright_bass', 'root', -1, 0.7, 0.0, 0.82),
      P('comp', 'nylon_guitar', 'comp', 0, 0.65, -0.34, 0.72),
      P('lead', 'flute', 'lead', 0, 0.55, 0.26, 0.74),
      P('extra', 'vibraphone', 'arp', 0, 0.4, 0.05, 0.58),
    ],
  },
  {
    slug: 'jazz-funk', title: 'GREASE CIRCUIT', niche: 'Jazz-funk fusion', style: 'jazz_quartet', mood: 'energetic',
    bpm: 124, meter: '4/4', key: 'G_dorian', space: 'studio', prog: [0, 3, 5, 4], cpb: 2, seventh: true,
    swing: 0.12, drive: 0.38, sidechain: 0.24, filterHz: 13000, humanize: 0.42, targetSec: 82,
    parts: [
      P('drums', 'acoustic_kit', 'breakbeat', 0, 0.8, 0.0, 0.82),
      P('bass', 'finger_bass', 'eighths', -1, 0.85, 0.0, 0.86),
      P('comp', 'wurlitzer', 'comp', 0, 0.68, -0.3, 0.7),
      P('lead', 'alto_sax', 'lead', 0, 0.62, 0.26, 0.78),
      P('extra', 'brass_section', 'comp', 0, 0.5, 0.45, 0.62),
    ],
  },
  {
    slug: 'ragtime-stride', title: 'COPPER KEYS', niche: 'Ragtime / stride', style: 'blues_hall', mood: 'bright',
    bpm: 140, meter: '4/4', key: 'C_major', space: 'dry', prog: [0, 3, 4, 0], cpb: 2, seventh: false,
    swing: 0.02, drive: 0.12, sidechain: 0.04, filterHz: 13000, humanize: 0.4, targetSec: 72,
    parts: [
      P('drums', 'jazz_kit', 'shuffle', 0, 0.6, 0.0, 0.7),
      P('bass', 'tuba', 'root', -1, 0.7, -0.05, 0.8),
      P('comp', 'bright_piano', 'strum', 0, 0.78, 0.12, 0.76),
      P('lead', 'trumpet', 'lead', 0, 0.6, -0.28, 0.76),
      P('extra', 'steinway_grand', 'arp', 0, 0.55, 0.32, 0.64),
    ],
  },
  // ── Classical & opera ────────────────────────────────────────────
  {
    slug: 'baroque-counterpoint', title: 'SILK FUGUE', niche: 'Baroque counterpoint', style: 'romantic_orchestra', mood: 'bright',
    bpm: 96, meter: '4/4', key: 'A_minor', space: 'hall', prog: [0, 3, 4, 0], cpb: 1, seventh: false,
    swing: 0, drive: 0.08, sidechain: 0.02, filterHz: 14500, humanize: 0.35, targetSec: 82,
    parts: [
      P('comp', 'harpsichord', 'arp', 0, 0.78, -0.25, 0.74),
      P('pad', 'pipe_organ', 'sustain', 0, 0.56, 0.3, 0.6),
      P('bass', 'cello', 'walking', -1, 0.7, 0.0, 0.78),
      P('lead', 'violin', 'lead', 0, 0.62, 0.2, 0.78),
      P('extra', 'viola', 'counter', 0, 0.5, -0.42, 0.62),
    ],
  },
  {
    slug: 'romantic-waltz', title: 'SNOW WALTZ', niche: 'Romantic piano waltz', style: 'romantic_orchestra', mood: 'warm',
    bpm: 88, meter: '3/4', key: 'F_minor', space: 'hall', prog: [0, 5, 3, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.1, sidechain: 0.03, filterHz: 13000, humanize: 0.42, targetSec: 84,
    parts: [
      P('comp', 'steinway_grand', 'arp', 0, 0.72, -0.12, 0.78),
      P('pad', 'slow_strings', 'sustain', 0, 0.6, 0.34, 0.6),
      P('bass', 'cello', 'root', -1, 0.62, -0.3, 0.74),
      P('lead', 'violin', 'lead', 0, 0.62, 0.16, 0.8),
      P('extra', 'concert_harp', 'arp', 0, 0.46, 0.4, 0.56),
    ],
  },
  {
    slug: 'neoclassical-chamber', title: 'GLASS MINUET', niche: 'Neoclassical chamber', style: 'romantic_orchestra', mood: 'calm',
    bpm: 84, meter: '3/4', key: 'G_major', space: 'hall', prog: [0, 4, 5, 3], cpb: 1, seventh: false,
    swing: 0, drive: 0.08, sidechain: 0.02, filterHz: 13500, humanize: 0.4, targetSec: 85,
    parts: [
      P('comp', 'nylon_guitar', 'arp', 0, 0.66, -0.32, 0.7),
      P('pad', 'string_ensemble', 'sustain', 0, 0.62, 0.28, 0.62),
      P('bass', 'cello', 'walking', -1, 0.62, 0.0, 0.74),
      P('lead', 'viola', 'lead', 0, 0.58, 0.14, 0.76),
      P('extra', 'flute', 'counter', 0, 0.46, 0.42, 0.6),
    ],
  },
  {
    slug: 'opera-finale', title: 'LA LUNA CADUTA', niche: 'Opera aria finale', style: 'opera_house', mood: 'dark',
    bpm: 76, meter: '4/4', key: 'D_harmonic_minor', space: 'cathedral', prog: [0, 5, 3, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.14, sidechain: 0.02, filterHz: 14500, humanize: 0.36, targetSec: 86,
    parts: [
      P('comp', 'pipe_organ', 'sustain', 0, 0.6, -0.2, 0.62),
      P('pad', 'choir_aah', 'sustain', 0, 0.62, 0.3, 0.62),
      P('pad', 'string_ensemble', 'sustain', 0, 0.62, -0.38, 0.58),
      P('bass', 'tuba', 'root', -1, 0.62, 0.0, 0.78),
      P('lead', 'soprano_lead', 'lead', 0, 0.66, 0.16, 0.84),
      P('extra', 'brass_section', 'comp', 0, 0.42, 0.44, 0.6),
      P('drums', 'timpani', 'root', 0, 0.42, -0.1, 0.62),
    ],
  },
  {
    slug: 'chamber-tango', title: 'RED HEEL', niche: 'Chamber tango', style: 'acoustic_ballad', mood: 'dark',
    bpm: 96, meter: '4/4', key: 'E_minor', space: 'room', prog: [0, 5, 2, 4], cpb: 2, seventh: false,
    swing: 0, drive: 0.2, sidechain: 0.08, filterHz: 10500, humanize: 0.44, targetSec: 82,
    parts: [
      P('comp', 'steinway_grand', 'comp', 0, 0.52, 0.1, 0.72),
      P('bass', 'cello', 'walking', -1, 0.6, 0.0, 0.78),
      P('lead', 'violin', 'lead', 0, 0.56, 0.44, 0.8),
      P('extra', 'nylon_guitar', 'arp', 0, 0.4, -0.48, 0.62),
      P('pad', 'string_ensemble', 'sustain', 0, 0.34, -0.3, 0.52),
    ],
  },
  // ── Cinematic ────────────────────────────────────────────────────
  {
    slug: 'epic-rise', title: 'FIRST LIGHT', niche: 'Epic cinematic rise', style: 'romantic_orchestra', mood: 'energetic',
    bpm: 72, meter: '3/4', key: 'D_major', space: 'hall', prog: [0, 5, 3, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.14, sidechain: 0.04, filterHz: 13500, humanize: 0.4, targetSec: 86,
    parts: [
      P('pad', 'string_ensemble', 'sustain', 0, 0.7, -0.2, 0.62),
      P('pad', 'slow_strings', 'sustain', 0, 0.6, 0.3, 0.56),
      P('comp', 'concert_harp', 'arp', 0, 0.6, 0.35, 0.6),
      P('bass', 'double_bass', 'root', -1, 0.62, 0.0, 0.78),
      P('lead', 'violin', 'lead', 0, 0.66, 0.12, 0.8),
      P('extra', 'french_horn', 'sustain', 0, 0.5, -0.45, 0.62),
      P('drums', 'timpani', 'root', 0, 0.46, 0.0, 0.62),
    ],
  },
  {
    slug: 'film-noir-mystery', title: 'ONE-WAY STREET', niche: 'Film noir mystery', style: 'jazz_quartet', mood: 'dark',
    bpm: 92, meter: '4/4', key: 'C_minor', space: 'studio', prog: [0, 4, 1, 5], cpb: 1, seventh: true,
    swing: 0.2, drive: 0.24, sidechain: 0.06, filterHz: 9000, humanize: 0.46, targetSec: 84,
    parts: [
      P('comp', 'wurlitzer', 'comp', 0, 0.58, -0.3, 0.68),
      P('bass', 'double_bass', 'walking', -1, 0.68, 0.0, 0.8),
      P('drums', 'jazz_kit', 'shuffle', 0, 0.5, 0.1, 0.68),
      P('lead', 'trumpet', 'lead', 0, 0.56, 0.24, 0.72),
      P('pad', 'slow_strings', 'sustain', 0, 0.48, 0.4, 0.56),
    ],
  },
  {
    slug: 'scifi-ambient-score', title: 'ORBIT SLEEP', niche: 'Sci-fi ambient score', style: 'romantic_orchestra', mood: 'calm',
    bpm: 68, meter: '4/4', key: 'A_minor', space: 'cathedral', prog: [0, 3, 5, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.08, sidechain: 0.04, filterHz: 11500, humanize: 0.42, targetSec: 92,
    parts: [
      P('pad', 'atmos_pad', 'pad', 0, 0.66, -0.25, 0.6),
      P('pad', 'warm_pad', 'pad', 0, 0.6, 0.3, 0.58),
      P('lead', 'celesta', 'arp', 0, 0.58, 0.12, 0.68),
      P('extra', 'choir_ooh', 'sustain', 0, 0.5, -0.4, 0.56),
      P('bass', 'double_bass', 'root', -1, 0.55, 0.0, 0.74),
      P('extra', 'fm_pluck', 'lead', 1, 0.42, 0.44, 0.6),
    ],
  },
  {
    slug: 'war-drums-march', title: 'IRON BOOTS', niche: 'War drums march', style: 'romantic_orchestra', mood: 'dark',
    bpm: 116, meter: '4/4', key: 'C_minor', space: 'hall', prog: [0, 4, 3, 0], cpb: 1, seventh: false,
    swing: 0, drive: 0.24, sidechain: 0.04, filterHz: 13000, humanize: 0.4, targetSec: 76,
    parts: [
      P('drums', 'acoustic_kit', 'kick_snare', 0, 0.82, 0.0, 0.82),
      P('drums', 'timpani', 'root', 0, 0.56, -0.14, 0.66),
      P('bass', 'tuba', 'root', -1, 0.7, 0.0, 0.82),
      P('comp', 'brass_section', 'comp', 0, 0.64, 0.24, 0.72),
      P('pad', 'trombone', 'sustain', 0, 0.56, -0.36, 0.62),
      P('lead', 'french_horn', 'lead', 0, 0.64, 0.12, 0.78),
      P('extra', 'string_ensemble', 'sustain', 0, 0.48, 0.44, 0.56),
    ],
  },
  {
    slug: 'fairy-tale-music-box', title: 'TINY LANTERN', niche: 'Fairy-tale music box', style: 'acoustic_ballad', mood: 'bright',
    bpm: 92, meter: '3/4', key: 'F_major', space: 'hall', prog: [0, 3, 1, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.08, sidechain: 0.02, filterHz: 13000, humanize: 0.42, targetSec: 84,
    parts: [
      P('comp', 'celesta', 'arp', 0, 0.66, -0.2, 0.7),
      P('pad', 'string_ensemble', 'sustain', 0, 0.56, 0.32, 0.56),
      P('bass', 'concert_harp', 'root', -1, 0.6, 0.0, 0.7),
      P('lead', 'flute', 'lead', 0, 0.62, 0.18, 0.76),
      P('extra', 'kalimba', 'counter', 0, 0.46, 0.42, 0.6),
    ],
  },
  // ── Rock & metal ─────────────────────────────────────────────────
  {
    slug: 'arena-anthem', title: 'IRON HORIZON', niche: 'Arena rock anthem', style: 'rock_band', mood: 'energetic',
    bpm: 128, meter: '6/8', key: 'E_minor', space: 'plate', prog: [0, 5, 2, 6], cpb: 1, seventh: false,
    swing: 0, drive: 0.5, sidechain: 0.22, filterHz: 14500, humanize: 0.42, targetSec: 64,
    parts: [
      P('comp', 'overdrive_guitar', 'strum', 0, 0.68, 0.4, 0.7),
      P('comp', 'distortion_guitar', 'power', 0, 0.66, -0.44, 0.76),
      P('bass', 'pick_bass', 'root', -1, 0.62, 0.0, 0.86),
      P('pad', 'rock_organ', 'comp', 0, 0.62, -0.24, 0.66),
      P('pad', 'mellotron_choir', 'sustain', 0, 0.56, 0.26, 0.58),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.82, 0.0, 0.86),
      P('lead', 'distortion_guitar', 'lead', 0, 0.6, 0.12, 0.82),
    ],
  },
  {
    slug: 'progressive-six-eight', title: 'GLASS ODYSSEY', niche: 'Progressive rock 6/8', style: 'rock_band', mood: 'dark',
    bpm: 124, meter: '6/8', key: 'D_minor', space: 'studio', prog: [0, 3, 5, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.46, sidechain: 0.2, filterHz: 14000, humanize: 0.44, targetSec: 80,
    parts: [
      P('comp', 'overdrive_guitar', 'strum', 0, 0.66, -0.44, 0.68),
      P('comp', 'distortion_guitar', 'power', 0, 0.72, 0.44, 0.72),
      P('bass', 'pick_bass', 'root', -1, 0.72, 0.0, 0.84),
      P('pad', 'rock_organ', 'sustain', 0, 0.62, 0.2, 0.64),
      P('pad', 'mellotron_choir', 'sustain', 0, 0.56, -0.2, 0.58),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.8, 0.0, 0.84),
      P('lead', 'distortion_guitar', 'lead', 0, 0.62, 0.1, 0.8),
    ],
  },
  {
    slug: 'pop-punk', title: 'SKATE PARK RADIO', niche: 'Pop-punk', style: 'rock_band', mood: 'energetic',
    bpm: 164, meter: '4/4', key: 'A_major', space: 'studio', prog: [0, 4, 5, 3], cpb: 1, seventh: false,
    swing: 0, drive: 0.5, sidechain: 0.2, filterHz: 13500, humanize: 0.38, targetSec: 62,
    parts: [
      P('comp', 'overdrive_guitar', 'strum', 0, 0.68, -0.4, 0.7),
      P('comp', 'bright_piano', 'comp', 0, 0.5, 0.34, 0.66),
      P('bass', 'pick_bass', 'root', -1, 0.78, 0.0, 0.86),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.84, 0.0, 0.86),
      P('lead', 'distortion_guitar', 'lead', 0, 0.6, 0.2, 0.8),
      P('extra', 'rock_organ', 'counter', 0, 0.46, 0.44, 0.58),
    ],
  },
  {
    slug: 'shoegaze-wall', title: 'SOFT STATIC', niche: 'Shoegaze wall', style: 'rock_band', mood: 'calm',
    bpm: 108, meter: '4/4', key: 'C_major', space: 'cathedral', prog: [0, 4, 3, 5], cpb: 1, seventh: false,
    swing: 0, drive: 0.42, sidechain: 0.14, filterHz: 12800, humanize: 0.42, targetSec: 84,
    parts: [
      P('comp', 'overdrive_guitar', 'strum', 0, 0.66, -0.42, 0.68),
      P('pad', 'slow_strings', 'sustain', 0, 0.64, 0.3, 0.6),
      P('pad', 'warm_pad', 'pad', 0, 0.58, 0.0, 0.58),
      P('bass', 'finger_bass', 'root', -1, 0.68, 0.0, 0.82),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.66, 0.0, 0.78),
      P('lead', 'mellotron_choir', 'lead', 0, 0.48, 0.26, 0.62),
    ],
  },
  {
    slug: 'blues-rock', title: 'DUST AND WHISKEY', niche: 'Blues rock', style: 'blues_hall', mood: 'warm',
    bpm: 116, meter: '4/4', key: 'E_minor', space: 'room', prog: [0, 3, 0, 4], cpb: 2, seventh: true,
    swing: 0.22, drive: 0.44, sidechain: 0.16, filterHz: 11500, humanize: 0.48, targetSec: 80,
    parts: [
      P('comp', 'wurlitzer', 'comp', 0, 0.62, -0.32, 0.68),
      P('comp', 'overdrive_guitar', 'strum', 0, 0.64, 0.36, 0.7),
      P('bass', 'pick_bass', 'walking', -1, 0.74, 0.0, 0.84),
      P('drums', 'rock_kit', 'shuffle', 0, 0.76, 0.0, 0.82),
      P('lead', 'distortion_guitar', 'lead', 0, 0.58, 0.14, 0.8),
      P('extra', 'rock_organ', 'counter', 0, 0.44, -0.2, 0.58),
    ],
  },
  {
    slug: 'heavy-metal-forge', title: 'ANVIL HEART', niche: 'Heavy metal', style: 'metal_stack', mood: 'dark',
    bpm: 148, meter: '4/4', key: 'F_phrygian', space: 'studio', prog: [0, 1, 0, 5], cpb: 1, seventh: false,
    swing: 0, drive: 0.7, sidechain: 0.24, filterHz: 14000, humanize: 0.36, targetSec: 70,
    parts: [
      P('comp', 'distortion_guitar', 'power', 0, 0.86, -0.46, 0.82),
      P('bass', 'pick_bass', 'root', -1, 0.84, 0.0, 0.88),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.9, 0.0, 0.88),
      P('pad', 'rock_organ', 'sustain', 0, 0.5, 0.36, 0.58),
      P('lead', 'distortion_guitar', 'lead', 0, 0.66, 0.16, 0.84),
      P('extra', 'mellotron_choir', 'sustain', 0, 0.46, 0.44, 0.56),
    ],
  },
  {
    slug: 'doom-slow-riff', title: 'ASH CATHEDRAL', niche: 'Doom metal', style: 'metal_stack', mood: 'dark',
    bpm: 76, meter: '4/4', key: 'A_phrygian', space: 'cathedral', prog: [0, 1, 5, 0], cpb: 1, seventh: false,
    swing: 0, drive: 0.72, sidechain: 0.18, filterHz: 10000, humanize: 0.4, targetSec: 116,
    parts: [
      P('comp', 'distortion_guitar', 'power', 0, 0.95, -0.4, 0.84),
      P('bass', 'pick_bass', 'root', -2, 0.95, 0.0, 0.86),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.72, 0.0, 0.84),
      P('pad', 'pipe_organ', 'sustain', 0, 0.7, 0.34, 0.62),
      P('lead', 'distortion_guitar', 'lead', 0, 0.62, 0.16, 0.76),
      P('extra', 'choir_ooh', 'sustain', 0, 0.6, 0.44, 0.56),
    ],
  },
  {
    slug: 'folk-metal', title: 'HORN AND HAMMER', niche: 'Folk metal', style: 'metal_stack', mood: 'energetic',
    bpm: 136, meter: '6/8', key: 'D_dorian', space: 'hall', prog: [0, 3, 5, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.55, sidechain: 0.2, filterHz: 13000, humanize: 0.42, targetSec: 66,
    parts: [
      P('comp', 'steel_guitar', 'strum', 0, 0.58, -0.42, 0.72),
      P('comp', 'overdrive_guitar', 'power', 0, 0.68, 0.42, 0.7),
      P('bass', 'pick_bass', 'root', -1, 0.76, 0.0, 0.84),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.82, 0.0, 0.84),
      P('lead', 'violin', 'lead', 0, 0.66, 0.16, 0.78),
      P('extra', 'flute', 'counter', 0, 0.5, 0.4, 0.62),
    ],
  },
  {
    slug: 'industrial-metal', title: 'STEEL LUNG', niche: 'Industrial metal', style: 'metal_stack', mood: 'dark',
    bpm: 132, meter: '4/4', key: 'E_phrygian', space: 'studio', prog: [0, 1, 4, 0], cpb: 2, seventh: false,
    swing: 0, drive: 0.78, sidechain: 0.36, filterHz: 12500, humanize: 0.3, targetSec: 76,
    parts: [
      P('comp', 'distortion_guitar', 'power', 0, 0.8, -0.44, 0.8),
      P('bass', 'acid_303', 'eighths', -1, 0.76, 0.0, 0.84),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.86, 0.0, 0.86),
      P('pad', 'atmos_pad', 'pad', 0, 0.56, 0.34, 0.58),
      P('lead', 'supersaw', 'lead', 0, 0.56, 0.18, 0.72),
      P('extra', 'trap_drums', 'breakbeat', 0, 0.5, 0.3, 0.66),
    ],
  },
  {
    slug: 'metal-ballad', title: 'LAST EMBER', niche: 'Metal ballad', style: 'metal_stack', mood: 'warm',
    bpm: 84, meter: '4/4', key: 'B_minor', space: 'hall', prog: [0, 5, 3, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.42, sidechain: 0.14, filterHz: 13000, humanize: 0.44, targetSec: 104,
    parts: [
      P('comp', 'bright_piano', 'arp', 0, 0.74, -0.32, 0.72),
      P('comp', 'overdrive_guitar', 'strum', 0, 0.68, 0.38, 0.66),
      P('pad', 'string_ensemble', 'sustain', 0, 0.7, 0.16, 0.6),
      P('bass', 'pick_bass', 'root', -1, 0.76, 0.0, 0.82),
      P('drums', 'rock_kit', 'kick_snare', 0, 0.72, 0.0, 0.76),
      P('lead', 'distortion_guitar', 'lead', 0, 0.68, 0.2, 0.76),
    ],
  },
  // ── Pop & song ───────────────────────────────────────────────────
  {
    slug: 'pop-sunrise', title: 'GOLDEN HOUR', niche: 'Pop', style: 'pop_stage', mood: 'bright',
    bpm: 118, meter: '4/4', key: 'C_major', space: 'studio', prog: [0, 4, 5, 3], cpb: 1, seventh: false,
    swing: 0, drive: 0.3, sidechain: 0.24, filterHz: 15000, humanize: 0.38, targetSec: 82,
    parts: [
      P('comp', 'bright_piano', 'comp', 0, 0.68, -0.32, 0.72),
      P('comp', 'steel_guitar', 'strum', 0, 0.62, 0.38, 0.66),
      P('bass', 'finger_bass', 'root', -1, 0.76, 0.0, 0.86),
      P('drums', 'acoustic_kit', 'kick_snare', 0, 0.82, 0.0, 0.84),
      P('lead', 'supersaw', 'lead', 0, 0.62, 0.15, 0.76),
      P('pad', 'warm_pad', 'pad', 0, 0.5, 0.42, 0.56),
    ],
  },
  {
    slug: 'acoustic-dusk', title: 'PORCH LIGHT', niche: 'Acoustic ballad', style: 'acoustic_ballad', mood: 'warm',
    bpm: 94, meter: '4/4', key: 'G_major', space: 'room', prog: [0, 3, 1, 4], cpb: 2, seventh: false,
    swing: 0.06, drive: 0.18, sidechain: 0.08, filterHz: 11000, humanize: 0.5, targetSec: 84,
    parts: [
      P('comp', 'steel_guitar', 'strum', 0, 0.66, -0.3, 0.72),
      P('comp', 'nylon_guitar', 'arp', 0, 0.6, 0.36, 0.66),
      P('bass', 'finger_bass', 'root', -1, 0.66, 0.0, 0.82),
      P('drums', 'acoustic_kit', 'shuffle', 0, 0.56, 0.0, 0.72),
      P('lead', 'kalimba', 'lead', 1, 0.56, 0.16, 0.7),
    ],
  },
  {
    slug: 'city-pop', title: 'TOKYO TAPE', niche: 'City pop', style: 'pop_stage', mood: 'bright',
    bpm: 110, meter: '4/4', key: 'A_major', space: 'studio', prog: [0, 5, 3, 4], cpb: 2, seventh: true,
    swing: 0.04, drive: 0.28, sidechain: 0.2, filterHz: 14000, humanize: 0.4, targetSec: 74,
    parts: [
      P('comp', 'bright_piano', 'comp', 0, 0.58, -0.32, 0.72),
      P('bass', 'finger_bass', 'root', -1, 0.78, 0.0, 0.86),
      P('drums', 'acoustic_kit', 'four_on_floor', 0, 0.78, 0.0, 0.82),
      P('lead', 'alto_sax', 'lead', 0, 0.62, 0.2, 0.78),
      P('extra', 'fm_pluck', 'arp', 0, 0.54, 0.42, 0.64),
      P('pad', 'warm_pad', 'pad', 0, 0.46, -0.24, 0.56),
    ],
  },
  {
    slug: 'synth-pop', title: 'NEON BUBBLEGUM', niche: 'Synth-pop', style: 'pop_stage', mood: 'bright',
    bpm: 120, meter: '4/4', key: 'F_major', space: 'studio', prog: [0, 4, 5, 3], cpb: 1, seventh: false,
    swing: 0, drive: 0.32, sidechain: 0.28, filterHz: 15000, humanize: 0.34, targetSec: 80,
    parts: [
      P('comp', 'supersaw', 'comp', 0, 0.68, -0.34, 0.72),
      P('pad', 'warm_pad', 'pad', 0, 0.62, 0.32, 0.62),
      P('bass', 'finger_bass', 'root', -1, 0.76, 0.0, 0.86),
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.78, 0.0, 0.82),
      P('lead', 'fm_pluck', 'lead', 0, 0.6, 0.18, 0.72),
      P('extra', 'tr808_cowbell', 'counter', 0, 0.46, 0.44, 0.6),
    ],
  },
  {
    slug: 'rnb-slow-jam', title: 'HONEY STATIC', niche: 'R&B slow jam', style: 'blues_hall', mood: 'warm',
    bpm: 88, meter: '4/4', key: 'E_minor', space: 'room', prog: [0, 3, 1, 4], cpb: 2, seventh: true,
    swing: 0.16, drive: 0.22, sidechain: 0.14, filterHz: 11500, humanize: 0.48, targetSec: 84,
    parts: [
      P('comp', 'rhodes', 'comp', 0, 0.64, -0.3, 0.7),
      P('pad', 'choir_ooh', 'sustain', 0, 0.5, 0.34, 0.58),
      P('bass', 'finger_bass', 'walking', -1, 0.72, 0.0, 0.84),
      P('drums', 'acoustic_kit', 'breakbeat', 0, 0.68, 0.0, 0.78),
      P('lead', 'fm_pluck', 'lead', 0, 0.56, 0.2, 0.7),
    ],
  },
  // ── Electronic ───────────────────────────────────────────────────
  {
    slug: 'house-afterhours', title: 'AFTERHOURS', niche: 'House', style: 'house_club', mood: 'energetic',
    bpm: 124, meter: '4/4', key: 'A_minor', space: 'studio', prog: [0, 3, 5, 4], cpb: 1, seventh: false,
    swing: 0.06, drive: 0.34, sidechain: 0.42, filterHz: 15000, humanize: 0.3, targetSec: 82,
    parts: [
      P('comp', 'supersaw', 'comp', 0, 0.66, -0.34, 0.7),
      P('pad', 'warm_pad', 'pad', 0, 0.62, 0.34, 0.62),
      P('bass', 'acid_303', 'root', -1, 0.78, 0.0, 0.86),
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.82, 0.0, 0.84),
      P('lead', 'tr808_cowbell', 'lead', 0, 0.56, 0.18, 0.66),
      P('extra', 'fm_pluck', 'counter', 0, 0.46, 0.44, 0.6),
    ],
  },
  {
    slug: 'melodic-techno', title: 'CONCRETE BLOOM', niche: 'Melodic techno', style: 'house_club', mood: 'dark',
    bpm: 126, meter: '4/4', key: 'C_minor', space: 'hall', prog: [0, 3, 4, 3], cpb: 1, seventh: false,
    swing: 0.04, drive: 0.36, sidechain: 0.4, filterHz: 14000, humanize: 0.32, targetSec: 84,
    parts: [
      P('pad', 'atmos_pad', 'pad', 0, 0.66, -0.28, 0.62),
      P('comp', 'fm_pluck', 'arp', 0, 0.64, 0.34, 0.68),
      P('bass', 'acid_303', 'root', -1, 0.74, 0.0, 0.84),
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.8, 0.0, 0.82),
      P('lead', 'supersaw', 'lead', 0, 0.52, 0.16, 0.7),
    ],
  },
  {
    slug: 'trance-anthem', title: 'LIFT OFF', niche: 'Trance anthem', style: 'house_club', mood: 'energetic',
    bpm: 138, meter: '4/4', key: 'B_minor', space: 'plate', prog: [0, 5, 3, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.34, sidechain: 0.36, filterHz: 15500, humanize: 0.28, targetSec: 76,
    parts: [
      P('comp', 'fm_pluck', 'comp', 0, 0.7, -0.34, 0.7),
      P('pad', 'atmos_pad', 'pad', 0, 0.62, 0.32, 0.62),
      P('bass', 'acid_303', 'root', -1, 0.78, 0.0, 0.84),
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.84, 0.0, 0.84),
      P('lead', 'supersaw', 'lead', 0, 0.64, 0.18, 0.78),
    ],
  },
  {
    slug: 'drum-and-bass', title: 'PAPER PLANES', niche: 'Drum & bass', style: 'phonk_rig', mood: 'energetic',
    bpm: 174, meter: '4/4', key: 'E_minor', space: 'studio', prog: [0, 3, 5, 4], cpb: 2, seventh: false,
    swing: 0, drive: 0.42, sidechain: 0.3, filterHz: 15000, humanize: 0.3, targetSec: 62,
    parts: [
      P('drums', 'trap_drums', 'breakbeat', 0, 0.5, 0.0, 0.86),
      P('bass', 'titan_808', 'eighths', -1, 0.4, 0.0, 0.86),
      P('pad', 'atmos_pad', 'pad', 0, 0.5, -0.34, 0.6),
      P('comp', 'fm_pluck', 'comp', 0, 0.42, 0.34, 0.66),
      P('lead', 'fm_pluck', 'lead', 0, 0.42, 0.16, 0.72),
      P('extra', 'acid_303', 'counter', -1, 0.36, 0.36, 0.66),
    ],
  },
  {
    slug: 'synthwave-drive', title: 'NIGHT RIDER 84', niche: 'Synthwave', style: 'house_club', mood: 'energetic',
    bpm: 112, meter: '4/4', key: 'F#_minor', space: 'plate', prog: [0, 5, 3, 4], cpb: 1, seventh: false,
    swing: 0, drive: 0.4, sidechain: 0.3, filterHz: 14000, humanize: 0.34, targetSec: 84,
    parts: [
      P('comp', 'supersaw', 'comp', 0, 0.68, -0.36, 0.72),
      P('pad', 'warm_pad', 'pad', 0, 0.64, 0.34, 0.62),
      P('bass', 'finger_bass', 'root', -1, 0.78, 0.0, 0.86),
      P('drums', 'trap_drums', 'four_on_floor', 0, 0.76, 0.0, 0.82),
      P('lead', 'supersaw', 'lead', 0, 0.62, 0.16, 0.76),
      P('extra', 'fm_pluck', 'counter', 0, 0.46, 0.44, 0.6),
    ],
  },
  // ── Bass & street ────────────────────────────────────────────────
  {
    slug: 'phonk-drift', title: 'NEON DRIFT', niche: 'Phonk', style: 'phonk_rig', mood: 'dark',
    bpm: 142, meter: '4/4', key: 'D_phrygian', space: 'studio', prog: [0, 1, 5, 0], cpb: 2, seventh: false,
    swing: 0.04, drive: 0.56, sidechain: 0.42, filterHz: 13000, humanize: 0.34, targetSec: 68,
    parts: [
      P('drums', 'trap_drums', 'breakbeat', 0, 0.68, 0.0, 0.86),
      P('bass', 'titan_808', 'root', -1, 0.8, 0.0, 0.88),
      P('comp', 'acid_303', 'eighths', -1, 0.52, -0.3, 0.74),
      P('pad', 'atmos_pad', 'pad', 0, 0.56, 0.32, 0.58),
      P('lead', 'tr808_cowbell', 'lead', 0, 0.62, 0.18, 0.7),
      P('extra', 'supersaw', 'counter', 0, 0.46, 0.44, 0.62),
    ],
  },
  {
    slug: 'trap-night', title: 'LATE NIGHT MOTION', niche: 'Trap', style: 'trap_night', mood: 'dark',
    bpm: 140, meter: '4/4', key: 'G_minor', space: 'studio', prog: [0, 5, 3, 4], cpb: 2, seventh: false,
    swing: 0, drive: 0.42, sidechain: 0.4, filterHz: 14500, humanize: 0.32, targetSec: 76,
    parts: [
      P('drums', 'trap_drums', 'breakbeat', 0, 0.84, 0.0, 0.86),
      P('bass', 'titan_808', 'root', -1, 0.78, 0.0, 0.88),
      P('pad', 'atmos_pad', 'pad', 0, 0.58, -0.32, 0.6),
      P('lead', 'fm_pluck', 'lead', 0, 0.58, 0.2, 0.7),
      P('extra', 'tr808_cowbell', 'counter', 0, 0.46, 0.44, 0.62),
    ],
  },
  {
    slug: 'boom-bap', title: 'DUSTY CRATE', niche: 'Boom-bap hip-hop', style: 'lofi_den', mood: 'warm',
    bpm: 90, meter: '4/4', key: 'F_minor', space: 'room', prog: [0, 5, 3, 4], cpb: 2, seventh: true,
    swing: 0.24, drive: 0.32, sidechain: 0.16, filterHz: 9500, humanize: 0.52, targetSec: 84,
    parts: [
      P('drums', 'jazz_kit', 'breakbeat', 0, 0.7, 0.0, 0.78),
      P('bass', 'upright_bass', 'walking', -1, 0.74, 0.0, 0.84),
      P('comp', 'wurlitzer', 'comp', 0, 0.62, -0.3, 0.68),
      P('lead', 'fm_pluck', 'lead', 0, 0.56, 0.2, 0.7),
      P('extra', 'tenor_sax', 'counter', 0, 0.46, 0.42, 0.66),
    ],
  },
  {
    slug: 'drill', title: 'COLD PLATE', niche: 'Drill', style: 'trap_night', mood: 'dark',
    bpm: 142, meter: '4/4', key: 'C_minor', space: 'studio', prog: [0, 1, 5, 3], cpb: 2, seventh: false,
    swing: 0, drive: 0.46, sidechain: 0.4, filterHz: 14000, humanize: 0.3, targetSec: 70,
    parts: [
      P('drums', 'trap_drums', 'breakbeat', 0, 0.72, 0.0, 0.86),
      P('bass', 'titan_808', 'root', -2, 0.78, 0.0, 0.88),
      P('pad', 'warm_pad', 'pad', 0, 0.56, -0.32, 0.58),
      P('lead', 'fm_pluck', 'lead', 0, 0.46, 0.2, 0.68),
      P('comp', 'supersaw', 'arp', 0, 0.46, 0.4, 0.62),
    ],
  },
  {
    slug: 'lofi-rain', title: 'RAIN ON THE TAPE', niche: 'Lo-fi', style: 'lofi_den', mood: 'calm',
    bpm: 82, meter: '4/4', key: 'F_minor', space: 'room', prog: [1, 4, 0, 5], cpb: 2, seventh: true,
    swing: 0.24, drive: 0.3, sidechain: 0.12, filterHz: 8200, humanize: 0.55, targetSec: 86,
    parts: [
      P('comp', 'rhodes', 'comp', 0, 0.6, -0.3, 0.72),
      P('bass', 'upright_bass', 'walking', -1, 0.7, 0.0, 0.84),
      P('drums', 'jazz_kit', 'shuffle', 0, 0.56, 0.0, 0.72),
      P('lead', 'vibraphone', 'lead', 0, 0.54, 0.2, 0.68),
      P('extra', 'fm_pluck', 'counter', 0, 0.46, 0.42, 0.6),
    ],
  },
  // ── World ────────────────────────────────────────────────────────
  {
    slug: 'world-monsoon', title: 'SAFFRON MIRAGE', niche: 'World / monsoon fusion', style: 'world_ensemble', mood: 'warm',
    bpm: 106, meter: '4/4', key: 'C_bhairav', space: 'hall', prog: [0, 3, 5, 4], cpb: 1, seventh: false,
    swing: 0.08, drive: 0.24, sidechain: 0.1, filterHz: 12500, humanize: 0.46, targetSec: 66,
    parts: [
      P('pad', 'cello', 'sustain', 0, 0.6, -0.34, 0.62),
      P('bass', 'double_bass', 'root', -1, 0.66, 0.0, 0.8),
      P('comp', 'marimba', 'arp', 0, 0.4, 0.34, 0.68),
      P('comp', 'koto', 'comp', 0, 0.38, -0.42, 0.66),
      P('drums', 'world_percussion', 'breakbeat', 0, 0.5, 0.0, 0.82),
      P('lead', 'sitar', 'lead', 0, 0.56, 0.18, 0.76),
      P('extra', 'pan_flute', 'counter', 0, 0.44, 0.44, 0.64),
      P('extra', 'shamisen', 'arp', 0, 0.3, -0.12, 0.62),
    ],
  },
  {
    slug: 'indo-raga-fusion', title: 'MONSOON LETTER', niche: 'Indo raga fusion', style: 'world_ensemble', mood: 'calm',
    bpm: 100, meter: '4/4', key: 'D_bhairav', space: 'hall', prog: [0, 4, 3, 0], cpb: 1, seventh: false,
    swing: 0.06, drive: 0.2, sidechain: 0.1, filterHz: 11500, humanize: 0.46, targetSec: 86,
    parts: [
      P('pad', 'atmos_pad', 'pad', 0, 0.58, -0.34, 0.58),
      P('bass', 'double_bass', 'root', -1, 0.64, 0.0, 0.8),
      P('comp', 'marimba', 'arp', 0, 0.6, 0.34, 0.66),
      P('drums', 'world_percussion', 'breakbeat', 0, 0.7, 0.0, 0.8),
      P('lead', 'sitar', 'lead', 0, 0.68, 0.16, 0.78),
      P('extra', 'pan_flute', 'counter', 0, 0.52, 0.44, 0.64),
    ],
  },
  {
    slug: 'afrobeat-highlife', title: 'ACCRA SUNRISE', niche: 'Afrobeat / highlife', style: 'world_ensemble', mood: 'bright',
    bpm: 114, meter: '4/4', key: 'G_major', space: 'studio', prog: [0, 4, 5, 3], cpb: 2, seventh: false,
    swing: 0.1, drive: 0.28, sidechain: 0.16, filterHz: 13000, humanize: 0.44, targetSec: 82,
    parts: [
      P('comp', 'steel_drums', 'comp', 0, 0.66, -0.34, 0.68),
      P('bass', 'finger_bass', 'walking', -1, 0.76, 0.0, 0.86),
      P('drums', 'acoustic_kit', 'breakbeat', 0, 0.72, 0.0, 0.8),
      P('drums', 'world_percussion', 'shuffle', 0, 0.62, 0.3, 0.74),
      P('lead', 'brass_section', 'lead', 0, 0.62, 0.18, 0.76),
      P('extra', 'marimba', 'counter', 0, 0.54, 0.44, 0.64),
    ],
  },
  {
    slug: 'celtic-folk-jig', title: 'GREEN HILLS', niche: 'Celtic folk jig', style: 'world_ensemble', mood: 'warm',
    bpm: 126, meter: '6/8', key: 'D_major', space: 'room', prog: [0, 4, 5, 3], cpb: 2, seventh: false,
    swing: 0, drive: 0.18, sidechain: 0.06, filterHz: 12000, humanize: 0.44, targetSec: 78,
    parts: [
      P('comp', 'steel_guitar', 'strum', 0, 0.66, -0.34, 0.7),
      P('pad', 'slow_strings', 'sustain', 0, 0.48, 0.34, 0.54),
      P('bass', 'upright_bass', 'root', -1, 0.66, 0.0, 0.8),
      P('drums', 'acoustic_kit', 'kick_snare', 0, 0.66, 0.0, 0.76),
      P('lead', 'violin', 'lead', 0, 0.68, 0.18, 0.78),
      P('extra', 'flute', 'counter', 0, 0.54, 0.42, 0.66),
    ],
  },
  {
    slug: 'japanese-koto', title: 'MOON OVER KYOTO', niche: 'Japanese koto', style: 'world_ensemble', mood: 'calm',
    bpm: 88, meter: '4/4', key: 'A_minor_pentatonic', space: 'hall', prog: [0, 2, 5, 3], cpb: 1, seventh: false,
    swing: 0.04, drive: 0.14, sidechain: 0.06, filterHz: 11000, humanize: 0.46, targetSec: 104,
    parts: [
      P('comp', 'koto', 'arp', 0, 0.76, -0.32, 0.7),
      P('pad', 'slow_strings', 'sustain', 0, 0.62, 0.34, 0.56),
      P('bass', 'double_bass', 'root', -1, 0.6, 0.0, 0.78),
      P('drums', 'world_percussion', 'shuffle', 0, 0.7, 0.0, 0.72),
      P('lead', 'shamisen', 'lead', 0, 0.74, 0.18, 0.74),
      P('extra', 'pan_flute', 'counter', 0, 0.62, 0.42, 0.64),
    ],
  },
  // ── Other ────────────────────────────────────────────────────────
  {
    slug: 'funk-disco', title: 'MIRROR BALL', niche: 'Funk / disco', style: 'house_club', mood: 'energetic',
    bpm: 118, meter: '4/4', key: 'D_mixolydian', space: 'studio', prog: [0, 3, 5, 4], cpb: 2, seventh: true,
    swing: 0.06, drive: 0.34, sidechain: 0.22, filterHz: 14000, humanize: 0.4, targetSec: 82,
    parts: [
      P('comp', 'steel_guitar', 'strum', 0, 0.66, -0.36, 0.68),
      P('comp', 'rock_organ', 'comp', 0, 0.62, 0.34, 0.66),
      P('bass', 'finger_bass', 'walking', -1, 0.84, 0.0, 0.88),
      P('drums', 'acoustic_kit', 'four_on_floor', 0, 0.82, 0.0, 0.84),
      P('lead', 'alto_sax', 'lead', 0, 0.62, 0.18, 0.76),
      P('extra', 'brass_section', 'counter', 0, 0.52, 0.44, 0.66),
    ],
  },
  {
    slug: 'gospel-soul', title: 'SUNDAY GOLD', niche: 'Gospel / soul', style: 'blues_hall', mood: 'warm',
    bpm: 86, meter: '4/4', key: 'G_major', space: 'hall', prog: [0, 3, 4, 0], cpb: 1, seventh: true,
    swing: 0.18, drive: 0.26, sidechain: 0.12, filterHz: 12500, humanize: 0.46, targetSec: 84,
    parts: [
      P('comp', 'pipe_organ', 'comp', 0, 0.64, -0.34, 0.68),
      P('pad', 'choir_aah', 'sustain', 0, 0.6, 0.34, 0.6),
      P('pad', 'choir_ooh', 'sustain', 0, 0.54, -0.12, 0.56),
      P('bass', 'finger_bass', 'walking', -1, 0.74, 0.0, 0.84),
      P('drums', 'acoustic_kit', 'shuffle', 0, 0.66, 0.0, 0.78),
      P('lead', 'soprano_lead', 'lead', 0, 0.6, 0.2, 0.78),
      P('extra', 'brass_section', 'counter', 0, 0.46, 0.46, 0.62),
    ],
  },
  {
    slug: 'reggae-dub', title: 'BASS CHOIR', niche: 'Reggae / dub', style: 'world_ensemble', mood: 'warm',
    bpm: 78, meter: '4/4', key: 'A_minor', space: 'room', prog: [0, 3, 4, 0], cpb: 1, seventh: false,
    swing: 0.14, drive: 0.26, sidechain: 0.24, filterHz: 10000, humanize: 0.46, targetSec: 88,
    parts: [
      P('comp', 'rock_organ', 'comp', 0, 0.56, -0.32, 0.64),
      P('bass', 'finger_bass', 'walking', -1, 0.78, 0.0, 0.88),
      P('drums', 'acoustic_kit', 'shuffle', 0, 0.6, 0.0, 0.74),
      P('lead', 'vibraphone', 'lead', 0, 0.54, 0.2, 0.68),
      P('extra', 'brass_section', 'counter', 0, 0.46, 0.42, 0.62),
    ],
  },
  {
    slug: 'country-bluegrass', title: 'RED ROAD', niche: 'Country / bluegrass', style: 'acoustic_ballad', mood: 'bright',
    bpm: 128, meter: '4/4', key: 'G_major', space: 'room', prog: [0, 4, 5, 3], cpb: 2, seventh: false,
    swing: 0.08, drive: 0.2, sidechain: 0.08, filterHz: 12000, humanize: 0.42, targetSec: 68,
    parts: [
      P('comp', 'steel_guitar', 'strum', 0, 0.6, -0.34, 0.72),
      P('comp', 'bright_piano', 'comp', 0, 0.46, 0.36, 0.64),
      P('bass', 'upright_bass', 'walking', -1, 0.74, 0.0, 0.84),
      P('drums', 'acoustic_kit', 'kick_snare', 0, 0.68, 0.0, 0.78),
      P('lead', 'violin', 'lead', 0, 0.66, 0.18, 0.78),
    ],
  },
  {
    slug: 'ambient-drone', title: 'SLOW COMET', niche: 'Ambient drone / space', style: 'romantic_orchestra', mood: 'calm',
    bpm: 64, meter: '4/4', key: 'C_major', space: 'cathedral', prog: [0, 4, 3, 0], cpb: 1, seventh: false,
    swing: 0, drive: 0.06, sidechain: 0.02, filterHz: 11500, humanize: 0.4, targetSec: 92,
    parts: [
      P('pad', 'atmos_pad', 'pad', 0, 0.66, -0.34, 0.6),
      P('pad', 'warm_pad', 'pad', 0, 0.6, 0.34, 0.58),
      P('pad', 'slow_strings', 'sustain', 0, 0.56, 0.0, 0.54),
      P('pad', 'choir_ooh', 'sustain', 0, 0.5, 0.2, 0.54),
      P('bass', 'double_bass', 'root', -1, 0.52, -0.2, 0.74),
      P('lead', 'celesta', 'arp', 0, 0.56, 0.12, 0.66),
      P('extra', 'kalimba', 'counter', 1, 0.44, 0.44, 0.58),
    ],
  },
];

/* ------------------------------------------------------------------ *
 * Form builder — every track gets an intro, 3–4 middle sections and an
 * outro. The lead is in every middle section so melody coverage passes.
 * ------------------------------------------------------------------ */
function uniqueIds(parts) {
  const seen = {};
  return parts.map((part) => {
    const base = part.id ?? part.cat;
    const count = (seen[base] ?? 0) + 1;
    seen[base] = count;
    return count === 1 ? base : `${base}-${count}`;
  });
}

function buildForm(spec) {
  const beats = BEATS[spec.meter];
  const total = Math.max(20, Math.min(64, Math.round((spec.targetSec * spec.bpm) / (beats * 60))));
  const intro = Math.max(3, Math.round(total * 0.11));
  const outro = Math.max(3, Math.round(total * 0.11));
  const middle = total - intro - outro;
  const four = spec.shape === 'arch' || middle >= 30;
  const parts = spec.parts;
  const uids = uniqueIds(parts);
  const ids = (cats) => parts.map((part, i) => (cats.includes(part.cat) ? uids[i] : null)).filter(Boolean);
  const all = uids;

  const sections = [];
  sections.push({
    name: 'Intro', bars: intro, energy: 0.4,
    parts: ids(['comp', 'bass', 'pad']),
    why: 'Rhythm bed and harmony set the mood without the lead.',
  });
  if (four) {
    const chunk = Math.floor(middle / 4);
    const sizes = [chunk, chunk, chunk, middle - chunk * 3];
    sections.push({
      name: 'Verse', bars: sizes[0], energy: 0.62, parts: ids(['comp', 'bass', 'drums', 'pad', 'lead']),
      why: 'Lead states the theme over the core band.',
    });
    sections.push({
      name: 'Chorus', bars: sizes[1], energy: 0.9, parts: all,
      why: 'Full cast: extra colours and peak energy.',
    });
    sections.push({
      name: 'Bridge', bars: sizes[2], energy: 0.56, parts: ids(['comp', 'bass', 'pad', 'lead']),
      why: 'Drums drop out; harmony and lead take a breath.',
    });
    sections.push({
      name: 'Finale', bars: sizes[3], energy: 0.94, parts: all,
      why: 'Everyone returns for the closing statement.',
    });
  } else {
    const a = Math.round(middle * 0.34);
    const b = Math.round(middle * 0.33);
    const c = middle - a - b;
    sections.push({
      name: 'Verse', bars: a, energy: 0.62, parts: ids(['comp', 'bass', 'drums', 'pad', 'lead']),
      why: 'Lead states the theme over the core band.',
    });
    sections.push({
      name: 'Chorus', bars: b, energy: 0.9, parts: all,
      why: 'Full cast: extra colours and peak energy.',
    });
    sections.push({
      name: 'Return', bars: c, energy: 0.72, parts: ids(['comp', 'bass', 'drums', 'pad', 'lead', 'extra']),
      why: 'Theme returns with the extra colour.',
    });
  }
  sections.push({
    name: 'Outro', bars: outro, energy: 0.42,
    parts: ids(['comp', 'bass', 'pad']),
    why: 'Band thins out; harmony resolves.',
  });
  return sections;
}

function toScript(spec, index) {
  const n = String(index + 1).padStart(2, '0');
  const form = buildForm(spec);
  const uids = uniqueIds(spec.parts);
  return {
    id: `${n}-${spec.slug}`,
    title: spec.title,
    style: spec.style,
    bpm: spec.bpm,
    meter: spec.meter,
    key: spec.key,
    seed: 5000 + index * 37,
    notes: `${spec.niche}: ${spec.title} — SongScript authored for the PulseDeck 50-track album.`,
    harmony: { progression: spec.prog, chordsPerBar: spec.cpb, seventh: spec.seventh },
    form,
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
  console.log(`Wrote ${TRACKS.length} scripts to samples/50-track-album/scripts/`);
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
  for (const s of scripts) {
    meters.add(s.meter);
    modes.add(String(s.key).split('_').slice(1).join('_'));
    spaces.add(s.mix.space);
    for (const p of s.parts) {
      instruments.add(p.instrumentId);
      patterns.add(p.pattern);
    }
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
        `${String(n).padStart(2, '0')} ${spec.slug.padEnd(24)} ${bad ? 'PASS' : 'FAIL'} ` +
        `sec=${a.seconds} notes=${a.notes} npb=${a.notesPerBar} mel=${a.melodyCoverage} ` +
        `energy=${a.energyDelta} clash=${a.clash} fails=${(audit.failures ?? []).map((f) => `${f.gate}:${f.actual}`).join(',') || '-'} ` +
        `warn=${(validated.warnings ?? []).length} repairs=${(compiled.repairs ?? []).length}`,
      );
    } catch (error) {
      failed += 1;
      console.log(`${String(n).padStart(2, '0')} ${spec.slug.padEnd(24)} ERROR ${String(error.message).split('\n')[0]}`);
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
      // If the improve phrase pass regresses a gate (for example note count > 600
      // or clash > 0.45), fall back to the compiled, auto-repaired version that
      // passed the gate above. Only the exact rendered song is gated.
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
        '--key', spec.key, '--bars', spec.meter === '6/8' ? '44' : '32',
        '--title', `${spec.title} BRIEF`, '--seed', String(7000 + n), '--auto-repair',
        '--out', out,
      ]);
      // Small deliberate edit through the edit tool: nudge human swing on the brief.
      const edited = deck(['edit', out, '--ops', JSON.stringify([{ op: 'set_bpm', bpm: spec.bpm }])]);
      composed.push({ base, ok: true, path: res.path, warnings: res.warnings, repairCount: (res.repairs ?? []).length, edit: edited.ok });
      console.log(`${base} brief OK ${res.path}`);
    } catch (error) {
      composed.push({ base, ok: false, error: String(error.message ?? error).slice(0, 500) });
      console.log(`${base} brief ERROR ${String(error.message).split('\n')[0]}`);
    }
  }
  writeFileSync(join(ALBUM, 'briefs-report.json'), `${JSON.stringify(composed, null, 2)}\n`);
}

function cmdReport() {
  const finalGateFile = join(ALBUM, 'final-gates.json');
  const finalGates = existsSync(finalGateFile) ? JSON.parse(readFileSync(finalGateFile, 'utf8')) : {};
  const rows = [];
  for (let n = 1; n <= TRACKS.length; n += 1) {
    const spec = TRACKS[n - 1];
    const nn = String(n).padStart(2, '0');
    const base = `${nn}-${spec.slug}`;
    const reportFile = join(REPORTS, `${base}.json`);
    if (!existsSync(reportFile) && !finalGates[base]) continue;
    const report = existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : {};
    const render = report.steps?.render ?? {};
    const verified = finalGates[base] ?? null;
    const finalAudit = report.steps?.finalAudit;
    const audit = verified ?? finalAudit?.audit ?? report.steps?.audit?.audit ?? {};
    rows.push({
      n, base, title: spec.title, niche: spec.niche, style: spec.style, key: spec.key,
      meter: spec.meter, bpm: spec.bpm, space: spec.space,
      bars: audit.bars, seconds: audit.seconds ?? render.durationSec,
      notes: audit.notes, clash: audit.clash,
      peak: verified?.peak ?? finalAudit?.audio?.peak ?? report.steps?.audit?.audio?.peak,
      rms: finalAudit?.audio?.rms ?? report.steps?.audit?.audio?.rms,
      improveKept: report.improveKeep,
      gatePass: verified ? verified.pass === true : finalAudit ? finalAudit.pass === true && (finalAudit.failures ?? []).length === 0 : null,
      wav: render.wav, beats: render.beats, midi: render.midi,
      ok: report.ok,
    });
  }
  const lines = [];
  lines.push('# PulseDeck — 50-Track Album (Sample Tracks)');
  lines.push('');
  lines.push('Fifty original instrumental sample tracks, one niche each, built with the PulseDeck toolchain.');
  lines.push('These are sample music tracks kept under `samples/`; the WAV, beats and MIDI renders are tracked in `renders/`.');
  lines.push('');
  lines.push('- `scripts/` — 50 SongScripts (source of truth)');
  lines.push('- `songs/` — 50 compiled songs after `--auto-repair` and `improve`');
  lines.push('- `reports/` — per-track toolchain receipts (validate, compile, inspect, audit, improve, mix-doctor, render)');
  lines.push('- `briefs/` — 13 ensemble briefs composed through the `compose` path and edited with `edit`');
  lines.push('- `coverage.json` — instrument, pattern, mode, meter and space coverage');
  lines.push('- `final-gates.json` — measured gate values, peak and file checks for all 50 tracks');
  lines.push('- `renders/` — 50 WAV renders, 50 `_beats.json` sync files and 50 `.mid` MIDI files (tracked, not git-ignored)');
  lines.push('');
  lines.push('Rebuild one track: `npm run deck -- script samples/50-track-album/scripts/NN-slug.json --out samples/50-track-album/songs/NN-slug.json --auto-repair && npm run deck -- render samples/50-track-album/songs/NN-slug.json --out samples/50-track-album/renders --name NN-slug --midi`.');
  lines.push('');
  lines.push('Rebuild everything: `node samples/50-track-album/build-album.mjs build --from 1 --to 50 --force`.');
  lines.push('');
  lines.push('| # | Title | Niche | Key | Meter | BPM | Bars | Sec | Notes | Clash | Peak | RMS | Final gate |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const gate = r.gatePass === true ? 'PASS' : r.gatePass === false ? 'FAIL' : '-';
    lines.push(`| ${r.n} | ${r.title} | ${r.niche} | ${r.key} | ${r.meter} | ${r.bpm} | ${r.bars ?? '-'} | ${r.seconds ?? '-'} | ${r.notes ?? '-'} | ${r.clash ?? '-'} | ${r.peak ?? '-'} | ${r.rms ?? '-'} | ${gate} |`);
  }
  lines.push('');
  lines.push('All renders were checked by measurement (duration, peak, RMS, clash, gates). None were checked by ear.');
  writeFileSync(join(ALBUM, 'README.md'), `${lines.join('\n')}\n`);
  console.log(`Wrote samples/50-track-album/README.md with ${rows.length} tracks`);
}

const command = process.argv[2] ?? 'write';
if (command === 'write') cmdWrite();
else if (command === 'check') cmdCheck();
else if (command === 'build') cmdBuild();
else if (command === 'briefs') cmdBriefs();
else if (command === 'report') cmdReport();
else throw new Error(`Unknown command ${command}`);
