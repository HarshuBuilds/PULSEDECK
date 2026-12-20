/**
 * PulseDeck v2.7 — genre template library (P2/P3).
 *
 * Thirteen complete, through-composed SongScripts, each built from the same
 * harmony/groove/phrase/energy libraries and each carrying a `why` note per
 * section. These are the starting points an agent adapts instead of inventing
 * a song from scratch. `templates/genres/*.json` is generated from this file.
 */

import type { ScriptPart, ScriptSection, SongScript } from '../script';

const part = (
  id: string,
  role: ScriptPart['role'],
  instrumentId: string,
  pattern: ScriptPart['pattern'],
  extra: Partial<ScriptPart> = {},
): ScriptPart => ({ id, role, instrumentId, pattern, ...extra });

const section = (
  name: string,
  bars: number,
  energy: number,
  parts: string[],
  why: string,
): ScriptSection => ({ name, bars, energy, parts, why });

export interface GenreTemplate {
  id: string;
  name: string;
  family: string;
  signature: string;
  script: SongScript;
}

const JAZZ: SongScript = {
  id: 'jazz-smoke',
  title: 'SMOKE & SWING',
  style: 'jazz',
  bpm: 128,
  meter: '4/4',
  key: 'F_minor',
  seed: 2026,
  notes: 'Hard-bop quartet: walking bass, rootless Rhodes, tenor solo, shout chorus.',
  harmony: { progression: [1, 4, 0, 0], chordsPerBar: 1, seventh: true },
  form: [
    section('HEAD', 8, 0.62, ['bass', 'piano', 'sax', 'kit'], 'State the ii–V–I theme; everyone plays, no solo.'),
    section('SOLOS', 16, 0.82, ['bass', 'piano', 'sax', 'kit'], 'Tenor takes the solo over the same changes; bass walks under it.'),
    section('SHOUT', 8, 0.95, ['piano', 'sax', 'kit'], 'Piano and sax shout the theme; the bass drops out for lift.'),
    section('OUT HEAD', 8, 0.55, ['bass', 'piano', 'sax', 'kit'], 'Recap the head quietly and end the tune.'),
  ],
  parts: [
    part('bass', 'bass', 'upright_bass', 'walking', { octave: -1, density: 0.8 }),
    part('piano', 'keys', 'rhodes', 'comp', { density: 0.7 }),
    part('sax', 'melody', 'tenor_sax', 'lead', { octave: -1, density: 0.7 }),
    part('kit', 'drums', 'jazz_kit', 'shuffle', { density: 0.75 }),
  ],
  mix: { space: 'room', filterHz: 12_000, drive: 0.28, sidechain: 0.1, swing: 0.28, transitions: true },
  humanize: 0.55,
};

const CINEMATIC: SongScript = {
  id: 'cinematic-rise',
  title: 'FIRST LIGHT',
  style: 'orchestral',
  bpm: 72,
  meter: '3/4',
  key: 'D_minor',
  seed: 77,
  notes: 'Slow orchestral build from solo strings to a full theme, then a quiet coda.',
  harmony: { progression: [0, 5, 3, 4], chordsPerBar: 1, seventh: false },
  form: [
    section('OPENING', 6, 0.4, ['strings', 'harp'], 'Strings alone establish the key; no rhythm section yet.'),
    section('THEME', 8, 0.6, ['strings', 'harp', 'horn', 'bass', 'lead'], 'Horn, contrabass and violin enter with the theme.'),
    section('RISE', 6, 0.8, ['strings', 'harp', 'horn', 'bass', 'timpani', 'lead'], 'Timpani joins; the violin rises with the swell.'),
    section('THEME II', 8, 0.96, ['strings', 'harp', 'horn', 'bass', 'timpani', 'lead'], 'Full orchestra with the violin lead on top.'),
    section('CODA', 6, 0.44, ['strings', 'harp', 'bass', 'lead'], 'Strip back to strings, harp and a last violin line.'),
  ],
  parts: [
    part('strings', 'strings', 'string_ensemble', 'sustain', { density: 0.8 }),
    part('harp', 'world', 'concert_harp', 'arp', { octave: 1, density: 0.55 }),
    part('horn', 'brass', 'french_horn', 'sustain', { density: 0.5 }),
    part('bass', 'bass', 'double_bass', 'root', { octave: -1, density: 0.7 }),
    part('timpani', 'drums', 'timpani', 'four_on_floor', { density: 0.4 }),
    part('lead', 'melody', 'violin', 'lead', { octave: 1, density: 0.6 }),
  ],
  mix: { space: 'hall', filterHz: 12_000, drive: 0.12, sidechain: 0.05, swing: 0, transitions: true },
  humanize: 0.45,
};

const OPERA: SongScript = {
  id: 'opera-finale',
  title: 'THE LAST DOOR',
  style: 'opera',
  bpm: 84,
  meter: '6/8',
  key: 'A_harmonic_minor',
  seed: 1810,
  notes: 'Choir, organ and strings in 6/8, building to a soprano finale on a harmonic-minor cadence.',
  harmony: { progression: [0, 3, 4, 0], chordsPerBar: 1, seventh: false },
  form: [
    section('OVERTURE', 8, 0.42, ['organ', 'strings'], 'Organ and strings state the harmonic-minor world.'),
    section('ARIA', 12, 0.64, ['organ', 'strings', 'choir', 'soprano'], 'Choir enters under the soprano aria.'),
    section('DUET', 10, 0.82, ['organ', 'strings', 'choir', 'timpani', 'soprano'], 'Timpani and full choir push the duet.'),
    section('FINALE', 10, 1, ['organ', 'strings', 'choir', 'timpani', 'soprano'], 'Everything sounds at once for the final cadence.'),
  ],
  parts: [
    part('organ', 'keys', 'pipe_organ', 'comp', { density: 0.6, volume: 0.7 }),
    part('strings', 'strings', 'string_ensemble', 'sustain', { density: 0.68, volume: 0.75 }),
    part('choir', 'choir', 'choir_aah', 'sustain', { density: 0.5, volume: 0.7 }),
    part('timpani', 'drums', 'timpani', 'four_on_floor', { density: 0.45, volume: 0.6 }),
    part('soprano', 'melody', 'soprano_lead', 'lead', { octave: 0, density: 0.65, volume: 0.8 }),
  ],
  mix: { space: 'cathedral', filterHz: 11_000, drive: 0.1, sidechain: 0.03, swing: 0.06, transitions: true },
  humanize: 0.4,
};

const ACOUSTIC: SongScript = {
  id: 'acoustic-dusk',
  title: 'DUSK ON THE PORCH',
  style: 'ballad',
  bpm: 78,
  meter: '4/4',
  key: 'G_major',
  seed: 505,
  notes: 'Fingerpicked guitar, grand piano, cello counterline and a flute melody.',
  harmony: { progression: [0, 4, 5, 3], chordsPerBar: 1, seventh: false },
  form: [
    section('INTRO', 4, 0.36, ['guitar', 'piano'], 'Guitar and piano alone set the porch atmosphere.'),
    section('VERSE', 8, 0.55, ['guitar', 'piano', 'bass', 'cello', 'lead'], 'Bass, cello and a low flute line enter; the vocal space stays open.'),
    section('CHORUS', 8, 0.84, ['guitar', 'piano', 'bass', 'cello', 'lead'], 'Flute doubles the hook for the chorus lift.'),
    section('VERSE 2', 8, 0.6, ['guitar', 'piano', 'bass', 'cello', 'lead'], 'Flute answers between phrases.'),
    section('OUTRO', 4, 0.42, ['guitar', 'piano', 'cello', 'lead'], 'Drop the bass; cello and flute close.'),
  ],
  parts: [
    part('guitar', 'guitars', 'steel_guitar', 'strum', { density: 0.7 }),
    part('piano', 'keys', 'steinway_grand', 'comp', { density: 0.6 }),
    part('bass', 'bass', 'finger_bass', 'root', { octave: -1, density: 0.65 }),
    part('cello', 'strings', 'cello', 'counter', { density: 0.5 }),
    part('lead', 'melody', 'flute', 'lead', { octave: 1, density: 0.5 }),
  ],
  mix: { space: 'room', filterHz: 11_000, drive: 0.18, sidechain: 0.06, swing: 0.08, transitions: true },
  humanize: 0.6,
};

const LOFI: SongScript = {
  id: 'lofi-rain',
  title: 'RAIN ON THE TAPE',
  style: 'lofi',
  bpm: 82,
  meter: '4/4',
  key: 'F_minor',
  seed: 831,
  notes: 'Dusty Rhodes, walking upright bass, brushed kit and a vibraphone lead.',
  harmony: { progression: [1, 4, 0, 5], chordsPerBar: 2, seventh: true },
  form: [
    section('INTRO', 4, 0.4, ['keys', 'bass'], 'Keys and bass only; let the room breathe.'),
    section('A', 8, 0.6, ['keys', 'bass', 'drums', 'lead'], 'Drums enter with the brushed shuffle; vibes answer.'),
    section('B', 8, 0.72, ['keys', 'bass', 'drums', 'lead'], 'Vibraphone answer joins for the B section.'),
    section('A2', 8, 0.58, ['keys', 'bass', 'drums', 'lead'], 'Settle back with the vibes still answering.'),
    section('OUTRO', 4, 0.42, ['keys', 'bass'], 'Keys and bass fade the loop out.'),
  ],
  parts: [
    part('keys', 'keys', 'rhodes', 'comp', { density: 0.6 }),
    part('bass', 'bass', 'upright_bass', 'walking', { octave: -1, density: 0.7 }),
    part('drums', 'drums', 'jazz_kit', 'shuffle', { density: 0.55 }),
    part('lead', 'melody', 'vibraphone', 'lead', { density: 0.45 }),
  ],
  mix: { space: 'room', filterHz: 8_200, drive: 0.3, sidechain: 0.12, swing: 0.24, transitions: true },
  humanize: 0.55,
};

const PHONK: SongScript = {
  id: 'phonk-drift',
  title: 'NIGHT DRIFT',
  style: 'phonk',
  bpm: 140,
  meter: '4/4',
  key: 'D_phrygian',
  seed: 666,
  notes: 'Cowbell hook, gliding 808 and trap drums in D Phrygian.',
  harmony: { progression: [0, 1, 0, 6], chordsPerBar: 1, seventh: false },
  form: [
    section('INTRO', 4, 0.45, ['808', 'pad'], '808 and pad establish the dark key.'),
    section('VERSE', 12, 0.65, ['808', 'pad', 'drums', 'hook'], 'Drums and cowbell hook enter.'),
    section('HOOK', 12, 0.92, ['808', 'pad', 'drums', 'hook'], 'Full energy: hook on top of the 808.'),
    section('VERSE 2', 8, 0.7, ['808', 'pad', 'drums', 'hook'], 'Hold the groove but thin the pad.'),
    section('OUTRO', 4, 0.5, ['808', 'pad'], 'Drums out; 808 and pad close.'),
  ],
  parts: [
    part('808', 'bass', 'titan_808', 'eighths', { octave: -1, density: 0.55 }),
    part('pad', 'pads', 'warm_pad', 'pad', { density: 0.5 }),
    part('drums', 'drums', 'trap_drums', 'kick_snare', { density: 0.85 }),
    part('hook', 'melody', 'tr808_cowbell', 'lead', { density: 0.6 }),
  ],
  mix: { space: 'studio', filterHz: 9_000, drive: 0.5, sidechain: 0.35, swing: 0.04, transitions: true },
  humanize: 0.25,
};

const TRAP: SongScript = {
  id: 'trap-night',
  title: 'COLD PLATE',
  style: 'trap',
  bpm: 130,
  meter: '4/4',
  key: 'D_phrygian',
  seed: 909,
  notes: 'Hi-hat rolls, sparse 808, dark pad and a cowbell line.',
  harmony: { progression: [0, 0, 1, 6], chordsPerBar: 1, seventh: false },
  form: [
    section('INTRO', 4, 0.4, ['808', 'pad'], 'Sparse intro: 808 and pad only.'),
    section('NIGHT', 12, 0.62, ['808', 'pad', 'stab', 'drums', 'hook'], 'Hats, stab and hook enter.'),
    section('DROP', 12, 0.94, ['808', 'pad', 'stab', 'drums', 'hook'], 'All parts, highest energy.'),
    section('NIGHT 2', 8, 0.66, ['808', 'pad', 'stab', 'drums', 'hook'], 'Keep the hook but thin the pad for the last drop.'),
    section('OUTRO', 4, 0.44, ['808', 'pad'], 'Return to the intro texture.'),
  ],
  parts: [
    part('808', 'bass', 'titan_808', 'eighths', { octave: -1, density: 0.5 }),
    part('pad', 'pads', 'atmos_pad', 'pad', { density: 0.45 }),
    part('stab', 'keys', 'rhodes', 'comp', { density: 0.5 }),
    part('drums', 'drums', 'trap_drums', 'breakbeat', { density: 0.8 }),
    part('hook', 'melody', 'tr808_cowbell', 'lead', { density: 0.6 }),
  ],
  mix: { space: 'studio', filterHz: 8_000, drive: 0.45, sidechain: 0.4, swing: 0, transitions: true },
  humanize: 0.25,
};

const ROCK: SongScript = {
  id: 'rock-anthem',
  title: 'SIGNAL FIRE',
  style: 'rock',
  bpm: 140,
  meter: '4/4',
  key: 'F_minor',
  seed: 2027,
  notes: 'Driving rock: power chords, eighth-note bass, organ and a guitar lead.',
  harmony: { progression: [0, 3, 4, 0], chordsPerBar: 1, seventh: false },
  form: [
    section('INTRO', 4, 0.5, ['guitar', 'kit'], 'Guitar and kit alone state the riff.'),
    section('VERSE', 8, 0.62, ['guitar', 'bass', 'organ', 'kit', 'lead'], 'Band enters; lead guitar doubles the riff.'),
    section('CHORUS', 8, 0.9, ['guitar', 'bass', 'organ', 'kit', 'lead'], 'Lead takes the hook.'),
    section('VERSE 2', 8, 0.64, ['guitar', 'bass', 'organ', 'kit', 'lead'], 'Lead answers the vocal.'),
    section('CHORUS 2', 8, 0.96, ['guitar', 'bass', 'organ', 'kit', 'lead'], 'Full arrangement, highest energy.'),
    section('OUTRO', 4, 0.6, ['guitar', 'bass', 'kit', 'lead'], 'Riff and lead close the song.'),
  ],
  parts: [
    part('guitar', 'guitars', 'distortion_guitar', 'power', { density: 0.75 }),
    part('bass', 'bass', 'pick_bass', 'eighths', { octave: -1, density: 0.75 }),
    part('organ', 'keys', 'rock_organ', 'comp', { density: 0.6 }),
    part('kit', 'drums', 'rock_kit', 'kick_snare', { density: 0.85 }),
    part('lead', 'melody', 'distortion_guitar', 'lead', { density: 0.55 }),
  ],
  mix: { space: 'studio', filterHz: 14_000, drive: 0.5, sidechain: 0.2, swing: 0, transitions: true },
  humanize: 0.35,
};

const METAL: SongScript = {
  id: 'metal-forge',
  title: 'IRON CHOIR',
  style: 'metal',
  bpm: 160,
  meter: '4/4',
  key: 'F_phrygian',
  seed: 1312,
  notes: 'Double-kick pattern, palm-muted power chords and a low lead in F Phrygian.',
  harmony: { progression: [0, 0, 3, 1], chordsPerBar: 1, seventh: false },
  form: [
    section('INTRO', 4, 0.55, ['guitar', 'kit'], 'Guitar and double kick set the forge.'),
    section('FORGE', 12, 0.8, ['guitar', 'bass', 'kit', 'lead'], 'Bass and lead enter.'),
    section('BREAK', 6, 0.5, ['guitar', 'bass'], 'Drums out; the riff carries the break.'),
    section('FORGE II', 16, 0.98, ['guitar', 'bass', 'kit', 'organ', 'lead'], 'Everything at once.'),
    section('OUTRO', 6, 0.62, ['guitar', 'bass', 'kit', 'lead'], 'Close on the forge riff with the lead answering.'),
  ],
  parts: [
    part('guitar', 'guitars', 'distortion_guitar', 'power', { octave: -1, density: 0.85 }),
    part('bass', 'bass', 'pick_bass', 'eighths', { octave: -1, density: 0.8 }),
    part('organ', 'keys', 'rock_organ', 'comp', { density: 0.45 }),
    part('kit', 'drums', 'rock_kit', 'breakbeat', { density: 0.9 }),
    part('lead', 'melody', 'distortion_guitar', 'lead', { density: 0.6 }),
  ],
  mix: { space: 'plate', filterHz: 13_000, drive: 0.6, sidechain: 0.25, swing: 0, transitions: true },
  humanize: 0.3,
};

const POP: SongScript = {
  id: 'pop-sunrise',
  title: 'SUNRISE RADIO',
  style: 'pop',
  bpm: 120,
  meter: '4/4',
  key: 'C_major',
  seed: 1999,
  notes: 'I–V–vi–IV pop with piano, picked bass, four-on-the-floor and a trumpet hook.',
  harmony: { progression: [0, 4, 5, 3], chordsPerBar: 2, seventh: false },
  form: [
    section('INTRO', 4, 0.45, ['piano', 'pad'], 'Piano and pad set the lift.'),
    section('VERSE', 8, 0.6, ['piano', 'bass', 'pad', 'kit'], 'Band enters under the verse.'),
    section('CHORUS', 8, 0.88, ['piano', 'bass', 'pad', 'kit', 'lead'], 'Trumpet hook enters.'),
    section('VERSE 2', 8, 0.62, ['piano', 'bass', 'pad', 'kit', 'lead'], 'Hook answers the vocal.'),
    section('CHORUS 2', 8, 0.95, ['piano', 'bass', 'pad', 'kit', 'lead'], 'Final chorus at full energy.'),
    section('OUTRO', 4, 0.5, ['piano', 'pad', 'lead'], 'Piano and hook close.'),
  ],
  parts: [
    part('piano', 'keys', 'steinway_grand', 'comp', { density: 0.65 }),
    part('bass', 'bass', 'pick_bass', 'eighths', { octave: -1, density: 0.7 }),
    part('pad', 'pads', 'supersaw', 'pad', { density: 0.5 }),
    part('kit', 'drums', 'acoustic_kit', 'four_on_floor', { density: 0.7 }),
    part('lead', 'melody', 'trumpet', 'lead', { octave: 0, density: 0.55 }),
  ],
  mix: { space: 'studio', filterHz: 15_000, drive: 0.3, sidechain: 0.22, swing: 0, transitions: true },
  humanize: 0.3,
};

const HOUSE: SongScript = {
  id: 'house-afterhours',
  title: 'AFTER HOURS',
  style: 'house',
  bpm: 124,
  meter: '4/4',
  key: 'A_minor',
  seed: 404,
  notes: 'Four-on-the-floor, offbeat bass, seventh-chord stabs and an acid lead.',
  harmony: { progression: [0, 5, 3, 4], chordsPerBar: 2, seventh: true },
  form: [
    section('INTRO', 8, 0.5, ['drums', 'pad'], 'Kick and pad only; the filter is closed.'),
    section('BUILD', 8, 0.68, ['drums', 'pad', 'bass', 'lead'], 'Bass and lead enter as the build opens.'),
    section('DROP', 16, 0.95, ['drums', 'pad', 'bass', 'stab', 'lead'], 'Full drop with chord stabs.'),
    section('BREAK', 8, 0.45, ['pad', 'bass', 'lead'], 'Drums out; pads and lead carry the break.'),
    section('DROP 2', 8, 0.92, ['drums', 'pad', 'bass', 'stab', 'lead'], 'Second drop.'),
    section('OUTRO', 4, 0.55, ['drums', 'pad'], 'Kick and pad close the night.'),
  ],
  parts: [
    part('drums', 'drums', 'acoustic_kit', 'four_on_floor', { density: 0.8 }),
    part('bass', 'bass', 'pick_bass', 'eighths', { octave: -1, density: 0.7 }),
    part('pad', 'pads', 'warm_pad', 'pad', { density: 0.5 }),
    part('stab', 'keys', 'rhodes', 'comp', { density: 0.55 }),
    part('lead', 'melody', 'fm_pluck', 'lead', { density: 0.5 }),
  ],
  mix: { space: 'studio', filterHz: 10_000, drive: 0.45, sidechain: 0.45, swing: 0.03, transitions: true },
  humanize: 0.2,
};

const BLUES: SongScript = {
  id: 'blues-midnight',
  title: 'MIDNIGHT CROSSROADS',
  style: 'blues',
  bpm: 96,
  meter: '4/4',
  key: 'F_mixolydian',
  seed: 1951,
  notes: '12-bar blues: shuffle kit, walking bass, dominant sevenths and a tenor call-and-response.',
  harmony: { progression: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4], chordsPerBar: 1, seventh: true },
  form: [
    section('HEAD', 12, 0.6, ['guitar', 'bass', 'kit', 'sax'], 'State the 12-bar theme.'),
    section('SOLO', 12, 0.8, ['guitar', 'bass', 'kit', 'sax'], 'Sax solo over the same form.'),
    section('SHOUT', 12, 0.94, ['guitar', 'bass', 'kit', 'organ', 'sax'], 'Organ joins for the shout chorus.'),
    section('OUT', 8, 0.55, ['guitar', 'bass', 'kit', 'sax'], 'Turnaround and close.'),
  ],
  parts: [
    part('guitar', 'guitars', 'jazz_guitar', 'comp', { density: 0.6 }),
    part('bass', 'bass', 'upright_bass', 'walking', { octave: -1, density: 0.75 }),
    part('kit', 'drums', 'jazz_kit', 'shuffle', { density: 0.7 }),
    part('organ', 'keys', 'rock_organ', 'sustain', { density: 0.5 }),
    part('sax', 'melody', 'tenor_sax', 'lead', { octave: -1, density: 0.6 }),
  ],
  mix: { space: 'room', filterHz: 10_000, drive: 0.35, sidechain: 0.1, swing: 0.25, transitions: true },
  humanize: 0.6,
};

const WORLD: SongScript = {
  id: 'world-monsoon',
  title: 'MONSOON GATE',
  style: 'world',
  bpm: 104,
  meter: '4/4',
  key: 'D_bhairav',
  seed: 108,
  notes: 'Bhairav sitar and koto over tabla, pan flute and a drone bass.',
  harmony: { progression: [0, 1, 4, 0], chordsPerBar: 1, seventh: false },
  form: [
    section('INTRO', 6, 0.4, ['sitar', 'bass'], 'Sitar and drone introduce the raga cell.'),
    section('MONSOON', 10, 0.65, ['sitar', 'koto', 'bass', 'tabla', 'flute'], 'Tabla, koto and flute enter.'),
    section('PEAK', 10, 0.9, ['sitar', 'koto', 'bass', 'tabla', 'flute'], 'Pan flute takes the melody.'),
    section('BREAK', 6, 0.5, ['sitar', 'bass', 'flute'], 'Tabla out; sitar and flute trade phrases.'),
    section('PEAK II', 10, 0.96, ['sitar', 'koto', 'bass', 'tabla', 'flute'], 'Full ensemble.'),
    section('OUTRO', 4, 0.45, ['sitar', 'bass'], 'Return to sitar and drone.'),
  ],
  parts: [
    part('sitar', 'world', 'sitar', 'comp', { density: 0.6 }),
    part('koto', 'world', 'koto', 'arp', { octave: 0, density: 0.55 }),
    part('bass', 'bass', 'double_bass', 'root', { octave: -1, density: 0.65 }),
    part('tabla', 'percussion', 'world_percussion', 'kick_snare', { density: 0.7 }),
    part('flute', 'melody', 'pan_flute', 'lead', { octave: 1, density: 0.55 }),
  ],
  mix: { space: 'hall', filterHz: 11_000, drive: 0.2, sidechain: 0.08, swing: 0.05, transitions: true },
  humanize: 0.5,
};

export const GENRE_TEMPLATES: GenreTemplate[] = [
  { id: 'jazz_smoke', name: 'Smoke & Swing', family: 'jazz', signature: 'ride swing, walking bass, ii–V–I, tenor solo', script: JAZZ },
  { id: 'cinematic_rise', name: 'First Light', family: 'orchestral', signature: '3/4, ostinato build, brass swell, timpani', script: CINEMATIC },
  { id: 'opera_finale', name: 'The Last Door', family: 'opera', signature: '6/8, choir + organ, harmonic-minor cadence', script: OPERA },
  { id: 'acoustic_dusk', name: 'Dusk on the Porch', family: 'acoustic', signature: 'fingerpicked guitar, piano, cello counterline', script: ACOUSTIC },
  { id: 'lofi_rain', name: 'Rain on the Tape', family: 'lofi', signature: 'brushed kit, sevenths, tape-filter room', script: LOFI },
  { id: 'phonk_drift', name: 'Night Drift', family: 'phonk', signature: 'cowbell hook, 808 glides, phrygian', script: PHONK },
  { id: 'trap_night', name: 'Cold Plate', family: 'phonk', signature: 'hat rolls, sparse 808, dark pad', script: TRAP },
  { id: 'rock_anthem', name: 'Signal Fire', family: 'rock', signature: 'power chords, driving kit, chorus lift', script: ROCK },
  { id: 'metal_forge', name: 'Iron Choir', family: 'rock', signature: 'double kick, palm-muted riff, low lead', script: METAL },
  { id: 'pop_sunrise', name: 'Sunrise Radio', family: 'pop', signature: 'I–V–vi–IV, four-on-floor, hook in the chorus', script: POP },
  { id: 'house_afterhours', name: 'After Hours', family: 'house', signature: 'four-on-floor, offbeat bass, filtered stabs', script: HOUSE },
  { id: 'blues_midnight', name: 'Midnight Crossroads', family: 'blues', signature: '12-bar form, shuffle, dominant sevenths', script: BLUES },
  { id: 'world_monsoon', name: 'Monsoon Gate', family: 'world', signature: 'Bhairav, tabla, sitar/koto interplay', script: WORLD },
];

export const GENRE_TEMPLATE_IDS = GENRE_TEMPLATES.map((template) => template.id);

export function genreTemplate(id: string): GenreTemplate | undefined {
  return GENRE_TEMPLATES.find((template) => template.id === id);
}

export function genreTemplateScript(id: string): SongScript | undefined {
  return genreTemplate(id)?.script;
}


/**
 * v3.18 — original motif + answer starter lines (fresh for PulseDeck, not
 * sourced from any third-party songbook). Each entry pairs a compact call
 * `score` with its `answer`; drop them into a SongScript part to seed a hook
 * and then develop it with `form[].variation` or `develop_section`.
 */
export interface MotifAnswerStarter {
  style: string;
  title: string;
  score: string;
  answer: string;
  why: string;
}

export const MOTIF_ANSWER_STARTERS: readonly MotifAnswerStarter[] = [
  {
    style: 'jazz',
    title: 'Smoke Ring Turnaround',
    score: 'C5:2 E5 D5 | G4:2 A4 Bb4 | A4:2 C5 E5 | D5 C5 Bb4 G4',
    answer: 'G5:2 E5 D5 | C5:2 E5 G5 | A4:2 C5 D5 | E5 D5 C5 G4',
    why: 'ii-V colour notes with a falling answer that resolves to the fifth.',
  },
  {
    style: 'lofi',
    title: 'Rainy Window Loop',
    score: 'E4:2 G4 B4 | A4:2 C5 B4 | G4:2 E4 D4 | E4:2 G4 A4',
    answer: 'B4:2 G4 E4 | D4:2 E4 G4 | A4:2 B4 C5 | B4 G4 E4 D4',
    why: 'Small pentatonic cell; the answer inverts and lands an octave lower.',
  },
  {
    style: 'phonk',
    title: 'Night Drive Bell',
    score: 'C4 G4 C5 G4 | Bb3 F4 Bb4 F4 | Ab3 Eb4 Ab4 Eb4 | G3 D4 G4 D4',
    answer: 'G4 C5 G4 E4 | F4 Bb4 F4 D4 | Eb4 Ab4 Eb4 C4 | D4 G4 D4 B3',
    why: 'Four-chord minor bell hook; response shifts each hit to the third.',
  },
  {
    style: 'house',
    title: 'Strobe Chorus',
    score: 'A4:2 C5 E5 | D5:2 C5 A4 | F4:2 A4 C5 | E5:2 D5 B4',
    answer: 'E5:2 C5 A4 | A4:2 C5 E5 | C5:2 A4 F4 | B4:2 D5 E5',
    why: 'Minor hook with a call in bars 1–2 and a rising answer in 3–4.',
  },
  {
    style: 'rock',
    title: 'Open Road Riff',
    score: 'D4:2 A4 D5 | C5:2 A4 G4 | F4:2 G4 A4 | C5:2 A4 D4',
    answer: 'A4:2 D5 A4 | G4:2 C5 A4 | A4:2 F4 G4 | D5:2 C5 A4',
    why: 'Root-fifth riff with a descending answer that keeps the same rhythm.',
  },
  {
    style: 'pop',
    title: 'Neon Chorus Lift',
    score: 'G4 A4 C5:2 | D5:2 C5 A4 | F4 G4 A4:2 | C5:2 D5 E5',
    answer: 'C5:2 A4 G4 | G4:2 A4 C5 | A4:2 G4 F4 | E5:2 D5 C5',
    why: 'Stepwise verse motif answered by a mirrored chorus contour.',
  },
] as const;
