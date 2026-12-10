/**
 * PulseDeck v1.3 — universal instrument catalog.
 *
 * 56 curated defs across the seven roadmap categories plus electronic, each
 * with a real (validated-by-construction) sound path:
 *
 *   • sampled  → smplr Soundfont preset, cached locally, with a generated
 *               local sample pack as the offline/fallback voice
 *   • procedural → the existing 1.0 DSP voices (Titan 808, cowbell, pad, kit)
 *
 * Availability is never assumed: `validated` instruments have a generated local
 * sample pack (all sampled defs), and the runtime loading status reports whether
 * the higher-quality soundfont is actually ready.
 */

import type { GenreId, InstrumentDefinition } from '../types/instruments';
import { GENRE_IDS } from '../types/instruments';

/**
 * v3.9 — semantic catalog metadata. Aliases are extra names, tags are timbre or
 * use-case words. Both are searched by the vault, the quick palette and every
 * agent `instruments` query, so "warm rhodes" or "fiddle" finds the right sound.
 */
export const INSTRUMENT_ALIASES: Record<string, string[]> = {
  steinway_grand: ['grand piano', 'piano', 'concert piano'],
  bright_piano: ['upright piano', 'pop piano', 'piano'],
  harpsichord: ['baroque', 'clavichord', 'plucked keys'],
  pipe_organ: ['church organ', 'organ', 'cathedral'],
  celesta: ['bells', 'bell keyboard', 'twinkle'],
  concert_harp: ['harp', 'glissando'],
  violin: ['fiddle', 'strings', 'bowed'],
  viola: ['strings', 'bowed', 'inner voice'],
  cello: ['strings', 'bowed', 'low strings'],
  double_bass: ['contrabass', 'standup bass', 'upright'],
  string_ensemble: ['strings', 'section', 'orchestra'],
  slow_strings: ['string pad', 'strings', 'legato'],
  timpani: ['kettle drums', 'orchestral drums'],
  choir_aah: ['choir', 'voices', 'vocal', 'aah'],
  choir_ooh: ['choir', 'voices', 'vocal', 'ooh'],
  mellotron_choir: ['mellotron', 'tape choir', 'choir'],
  french_horn: ['horn', 'brass'],
  trumpet: ['brass', 'horn', 'lead brass'],
  trombone: ['brass', 'low brass'],
  tuba: ['brass', 'bass brass'],
  brass_section: ['brass', 'horns', 'stabs'],
  soprano_lead: ['soprano', 'opera vocal', 'female vocal'],
  upright_bass: ['standup bass', 'jazz bass', 'double bass'],
  rhodes: ['epiano', 'fender', 'neo soul', 'electric piano'],
  wurlitzer: ['epiano', 'electric piano', 'reed piano'],
  vibraphone: ['vibes', 'mallet', 'jazz bells'],
  jazz_guitar: ['hollow body', 'comping guitar', 'jazz'],
  tenor_sax: ['sax', 'saxophone', 'jazz lead'],
  alto_sax: ['sax', 'saxophone', 'bright sax'],
  jazz_kit: ['brushes', 'jazz drums', 'kit'],
  nylon_guitar: ['classical guitar', 'fingerstyle', 'acoustic'],
  steel_guitar: ['acoustic guitar', 'strum', 'folk'],
  finger_bass: ['electric bass', 'fingerstyle bass', 'bass'],
  warm_pad: ['pad', 'analog pad', 'chords'],
  kalimba: ['thumb piano', 'mbira', 'mallet'],
  acoustic_kit: ['drums', 'acoustic drums', 'kit'],
  flute: ['woodwind', 'air', 'breathy'],
  overdrive_guitar: ['crunch guitar', 'rhythm guitar', 'rock'],
  distortion_guitar: ['lead guitar', 'heavy guitar', 'rock'],
  pick_bass: ['electric bass', 'picked bass', 'rock bass'],
  rock_organ: ['organ', 'drawbar', 'rock'],
  rock_kit: ['drums', 'rock drums', 'kit'],
  sitar: ['india', 'raga', 'plucked strings'],
  koto: ['japan', 'zither', 'plucked strings'],
  shamisen: ['japan', 'lute', 'plucked strings'],
  pan_flute: ['panpipes', 'flute', 'andes'],
  marimba: ['mallet', 'wooden percussion'],
  steel_drums: ['steel pans', 'caribbean', 'mallet'],
  world_percussion: ['hand drums', 'frame drum', 'percussion'],
  titan_808: ['808', 'sub', 'phonk', 'trap', 'heavy'],
  tr808_cowbell: ['cowbell', '808', 'phonk hook'],
  supersaw: ['saw', 'synthwave', 'lead'],
  acid_303: ['303', 'acid', 'squelch', 'bass'],
  fm_pluck: ['fm', 'bell pluck', 'lofi lead'],
  trap_drums: ['trap', 'drums', 'phonk kit', 'hi hats'],
  atmos_pad: ['pad', 'atmosphere', 'wide chords'],
};

export const INSTRUMENT_TAGS: Record<string, string[]> = {
  steinway_grand: ['warm', 'acoustic', 'classical', 'expressive'],
  bright_piano: ['bright', 'acoustic', 'pop'],
  harpsichord: ['bright', 'vintage', 'baroque'],
  pipe_organ: ['sustained', 'sacred', 'big'],
  celesta: ['bright', 'delicate', 'bells'],
  concert_harp: ['soft', 'arpeggio', 'romantic'],
  violin: ['expressive', 'lead', 'legato'],
  viola: ['warm', 'mid', 'legato'],
  cello: ['warm', 'low', 'cinematic'],
  double_bass: ['low', 'acoustic', 'jazz'],
  string_ensemble: ['wide', 'cinematic', 'lush'],
  slow_strings: ['soft', 'pad', 'cinematic'],
  timpani: ['low', 'impact', 'orchestral'],
  choir_aah: ['vocal', 'lush', 'cinematic'],
  choir_ooh: ['vocal', 'soft', 'bed'],
  mellotron_choir: ['vintage', 'vocal', 'tape'],
  french_horn: ['warm', 'noble', 'cinematic'],
  trumpet: ['bright', 'lead', 'brass'],
  trombone: ['warm', 'low', 'brass'],
  tuba: ['low', 'heavy', 'brass'],
  brass_section: ['loud', 'stabs', 'cinematic'],
  soprano_lead: ['vocal', 'high', 'dramatic'],
  upright_bass: ['warm', 'jazz', 'walking'],
  rhodes: ['warm', 'electric', 'soul', 'mellow'],
  wurlitzer: ['gritty', 'electric', 'vintage'],
  vibraphone: ['bright', 'jazz', 'shimmer'],
  jazz_guitar: ['warm', 'comping', 'jazz'],
  tenor_sax: ['smoky', 'jazz', 'lead'],
  alto_sax: ['bright', 'jazz', 'lead'],
  jazz_kit: ['soft', 'swing', 'brushes'],
  nylon_guitar: ['soft', 'acoustic', 'fingerstyle'],
  steel_guitar: ['bright', 'acoustic', 'strum'],
  finger_bass: ['round', 'electric', 'bass'],
  warm_pad: ['warm', 'wide', 'analog'],
  kalimba: ['bright', 'organic', 'pluck'],
  acoustic_kit: ['natural', 'drums', 'room'],
  flute: ['airy', 'breathy', 'lead'],
  overdrive_guitar: ['crunch', 'rock', 'rhythm'],
  distortion_guitar: ['heavy', 'rock', 'lead'],
  pick_bass: ['bright', 'rock', 'bass'],
  rock_organ: ['driven', 'rock', 'organ'],
  rock_kit: ['punchy', 'rock', 'drums'],
  sitar: ['india', 'buzz', 'pluck'],
  koto: ['japan', 'pluck', 'delicate'],
  shamisen: ['japan', 'percussive', 'pluck'],
  pan_flute: ['airy', 'world', 'lead'],
  marimba: ['wooden', 'warm', 'mallet'],
  steel_drums: ['bright', 'caribbean', 'tropical'],
  world_percussion: ['organic', 'hand', 'rhythm'],
  titan_808: ['sub', 'heavy', 'dark', 'distorted'],
  tr808_cowbell: ['metallic', 'hook', 'vintage'],
  supersaw: ['wide', 'bright', 'synth'],
  acid_303: ['resonant', 'squelch', 'dark'],
  fm_pluck: ['bright', 'bell', 'lofi'],
  trap_drums: ['dark', 'tight', 'hi hats'],
  atmos_pad: ['wide', 'dark', 'atmosphere'],
};

const def = (
  instrumentId: string,
  name: string,
  category: InstrumentDefinition['category'],
  role: InstrumentDefinition['role'],
  genres: GenreId[],
  options: Partial<InstrumentDefinition> & {
    backend?: InstrumentDefinition['backend'];
    soundfont?: string | null;
    localProfile?: InstrumentDefinition['localProfile'];
  },
): InstrumentDefinition => ({
  instrumentId,
  name,
  category,
  role,
  genres,
  aliases: INSTRUMENT_ALIASES[instrumentId] ?? [],
  tags: INSTRUMENT_TAGS[instrumentId] ?? [],
  backend: options.backend ?? 'sampled',
  soundfont: options.soundfont ?? null,
  voice: options.voice ?? 'pad',
  localProfile: options.localProfile ?? 'piano',
  noteRange: options.noteRange ?? [36, 96],
  defaultVolume: options.defaultVolume ?? 1,
  defaultPan: options.defaultPan ?? 0,
  reverbSend: options.reverbSend ?? 0.3,
  sidechainAmount: options.sidechainAmount ?? 0.35,
  description: options.description ?? '',
  gmProgram: options.gmProgram,
});

export const INSTRUMENT_CATALOG: readonly InstrumentDefinition[] = [
  /* ---------------------------------------------------------------- *
   * Classical
   * ---------------------------------------------------------------- */
  def('steinway_grand', 'Grand Piano', 'keys', 'keys', ['classical', 'opera', 'melodic'], {
    soundfont: 'acoustic_grand_piano',
    localProfile: 'piano',
    reverbSend: 0.36,
    sidechainAmount: 0.2,
    noteRange: [21, 108],
    gmProgram: 0,
    description: 'Concert grand, four velocity layers, wide dynamic range.',
  }),
  def('bright_piano', 'Bright Piano', 'keys', 'keys', ['classical', 'rock', 'melodic'], {
    soundfont: 'bright_acoustic_piano',
    localProfile: 'piano',
    noteRange: [24, 103],
    gmProgram: 1,
    description: 'Forward upright piano for pop and rock arrangements.',
  }),
  def('harpsichord', 'Harpsichord', 'keys', 'keys', ['classical', 'opera'], {
    soundfont: 'harpsichord',
    localProfile: 'piano',
    noteRange: [29, 89],
    gmProgram: 6,
    reverbSend: 0.42,
    description: 'Baroque plucked keyboard with a brittle attack.',
  }),
  def('pipe_organ', 'Pipe Organ', 'keys', 'keys', ['classical', 'opera'], {
    soundfont: 'church_organ',
    localProfile: 'organ',
    noteRange: [36, 96],
    gmProgram: 19,
    reverbSend: 0.55,
    description: 'Sustained church organ for opera and sacred music.',
  }),
  def('celesta', 'Celesta', 'keys', 'keys', ['classical', 'melodic'], {
    soundfont: 'celesta',
    localProfile: 'mallet',
    noteRange: [48, 108],
    gmProgram: 8,
    description: 'Bell-like keyboard for delicate melodic lines.',
  }),
  def('concert_harp', 'Concert Harp', 'world', 'world', ['classical', 'melodic'], {
    soundfont: 'orchestral_harp',
    localProfile: 'piano',
    noteRange: [24, 103],
    gmProgram: 46,
    reverbSend: 0.48,
    description: 'Arpeggiated harp for romantic and operatic textures.',
  }),
  def('violin', 'Violin', 'strings', 'strings', ['classical', 'opera', 'melodic'], {
    soundfont: 'violin',
    localProfile: 'strings',
    noteRange: [55, 103],
    gmProgram: 40,
    reverbSend: 0.42,
    sidechainAmount: 0.2,
    description: 'Solo violin, sustained bowing, legato-friendly.',
  }),
  def('viola', 'Viola', 'strings', 'strings', ['classical', 'opera'], {
    soundfont: 'viola',
    localProfile: 'strings',
    noteRange: [48, 93],
    gmProgram: 41,
    reverbSend: 0.42,
    description: 'Warm inner voice of the string section.',
  }),
  def('cello', 'Cello', 'strings', 'strings', ['classical', 'opera', 'melodic'], {
    soundfont: 'cello',
    localProfile: 'strings',
    noteRange: [36, 81],
    gmProgram: 42,
    reverbSend: 0.44,
    description: 'Sustained low strings for romantic and cinematic parts.',
  }),
  def('double_bass', 'Double Bass', 'strings', 'bass', ['classical', 'jazz'], {
    soundfont: 'contrabass',
    localProfile: 'bass',
    noteRange: [28, 67],
    gmProgram: 43,
    reverbSend: 0.26,
    description: 'Bowed or plucked orchestral contrabass.',
  }),
  def('string_ensemble', 'String Ensemble', 'strings', 'strings', ['classical', 'opera'], {
    soundfont: 'string_ensemble_1',
    localProfile: 'strings',
    noteRange: [36, 96],
    gmProgram: 48,
    reverbSend: 0.5,
    sidechainAmount: 0.15,
    description: 'Full orchestral string section.',
  }),
  def('slow_strings', 'Slow Strings', 'strings', 'strings', ['classical', 'opera'], {
    soundfont: 'string_ensemble_2',
    localProfile: 'strings',
    noteRange: [36, 96],
    gmProgram: 49,
    reverbSend: 0.55,
    description: 'Long-bowed string pad for dramatic scoring.',
  }),
  def('timpani', 'Timpani', 'drums', 'drums', ['classical', 'opera'], {
    soundfont: 'timpani',
    localProfile: 'drum',
    noteRange: [36, 57],
    gmProgram: 47,
    reverbSend: 0.46,
    sidechainAmount: 0,
    description: 'Tuned orchestral kettle drums.',
  }),

  /* ---------------------------------------------------------------- *
   * Opera
   * ---------------------------------------------------------------- */
  def('choir_aah', 'Choir Aah', 'choir', 'choir', ['opera', 'classical'], {
    soundfont: 'choir_aahs',
    localProfile: 'choir',
    noteRange: [36, 84],
    gmProgram: 52,
    reverbSend: 0.55,
    sidechainAmount: 0.15,
    description: 'Mixed choir on an open vowel, sustained.',
  }),
  def('choir_ooh', 'Choir Ooh', 'choir', 'choir', ['opera', 'classical'], {
    soundfont: 'voice_oohs',
    localProfile: 'choir',
    noteRange: [36, 84],
    gmProgram: 53,
    reverbSend: 0.55,
    description: 'Soft rounded choir for harmonic beds.',
  }),
  def('mellotron_choir', 'Mellotron Choir', 'choir', 'choir', ['opera', 'rock', 'melodic'], {
    soundfont: 'choir_aahs',
    localProfile: 'choir',
    noteRange: [36, 84],
    reverbSend: 0.48,
    description: 'Tape choir character with a vintage wobble.',
  }),
  def('french_horn', 'French Horn', 'brass', 'brass', ['classical', 'opera'], {
    soundfont: 'french_horn',
    localProfile: 'brass',
    noteRange: [36, 77],
    gmProgram: 60,
    reverbSend: 0.44,
    description: 'Dark noble horn, ideal for slow themes.',
  }),
  def('trumpet', 'Trumpet', 'brass', 'brass', ['classical', 'opera', 'jazz', 'rock'], {
    soundfont: 'trumpet',
    localProfile: 'brass',
    noteRange: [52, 82],
    gmProgram: 56,
    reverbSend: 0.36,
    description: 'Bright solo trumpet with a quick attack.',
  }),
  def('trombone', 'Trombone', 'brass', 'brass', ['classical', 'opera', 'jazz'], {
    soundfont: 'trombone',
    localProfile: 'brass',
    noteRange: [40, 72],
    gmProgram: 57,
    reverbSend: 0.4,
    description: 'Tenor trombone for brass chorales.',
  }),
  def('tuba', 'Tuba', 'brass', 'brass', ['classical', 'opera'], {
    soundfont: 'tuba',
    localProfile: 'brass',
    noteRange: [28, 58],
    gmProgram: 58,
    reverbSend: 0.4,
    description: 'Low brass foundation.',
  }),
  def('brass_section', 'Brass Section', 'brass', 'brass', ['opera', 'jazz', 'rock'], {
    soundfont: 'brass_section',
    localProfile: 'brass',
    noteRange: [36, 84],
    gmProgram: 61,
    reverbSend: 0.42,
    description: 'Ensemble brass stabs and swells.',
  }),
  def('soprano_lead', 'Soprano Lead', 'choir', 'choir', ['opera'], {
    soundfont: 'soprano_sax',
    localProfile: 'choir',
    noteRange: [60, 91],
    reverbSend: 0.58,
    description: 'Solo soprano line for dramatic opera moments.',
  }),

  /* ---------------------------------------------------------------- *
   * Jazz
   * ---------------------------------------------------------------- */
  def('upright_bass', 'Upright Bass', 'bass', 'bass', ['jazz', 'melodic'], {
    soundfont: 'acoustic_bass',
    localProfile: 'bass',
    noteRange: [28, 67],
    gmProgram: 32,
    reverbSend: 0.2,
    sidechainAmount: 0.9,
    description: 'Pizzicato upright walking bass.',
  }),
  def('rhodes', 'Rhodes Piano', 'keys', 'keys', ['jazz', 'melodic'], {
    soundfont: 'electric_piano_1',
    localProfile: 'epiano',
    noteRange: [28, 96],
    gmProgram: 4,
    reverbSend: 0.34,
    description: 'Tine electric piano with a bell attack.',
  }),
  def('wurlitzer', 'Wurlitzer', 'keys', 'keys', ['jazz', 'rock'], {
    soundfont: 'electric_piano_2',
    localProfile: 'epiano',
    noteRange: [28, 96],
    gmProgram: 5,
    reverbSend: 0.3,
    description: 'Reed electric piano, gritty when pushed.',
  }),
  def('vibraphone', 'Vibraphone', 'keys', 'melody', ['jazz'], {
    soundfont: 'vibraphone',
    localProfile: 'mallet',
    noteRange: [48, 89],
    gmProgram: 11,
    reverbSend: 0.4,
    description: 'Motor-driven vibes with a long shimmer.',
  }),
  def('jazz_guitar', 'Jazz Guitar', 'guitars', 'guitars', ['jazz'], {
    soundfont: 'electric_guitar_jazz',
    localProfile: 'guitar',
    noteRange: [40, 86],
    gmProgram: 26,
    reverbSend: 0.32,
    description: 'Hollow-body comping guitar.',
  }),
  def('tenor_sax', 'Tenor Sax', 'brass', 'brass', ['jazz'], {
    soundfont: 'tenor_sax',
    localProfile: 'sax',
    noteRange: [44, 79],
    gmProgram: 66,
    reverbSend: 0.34,
    description: 'Smoky tenor lead for quartet lines.',
  }),
  def('alto_sax', 'Alto Sax', 'brass', 'brass', ['jazz'], {
    soundfont: 'alto_sax',
    localProfile: 'sax',
    noteRange: [49, 84],
    gmProgram: 65,
    reverbSend: 0.34,
    description: 'Bright alto saxophone.',
  }),
  def('jazz_kit', 'Jazz Brush Kit', 'drums', 'drums', ['jazz'], {
    soundfont: 'taiko_drum',
    localProfile: 'drum',
    noteRange: [36, 57],
    reverbSend: 0.24,
    sidechainAmount: 0,
    description: 'Brushed jazz kit with soft cymbals.',
  }),

  /* ---------------------------------------------------------------- *
   * Melodic / acoustic
   * ---------------------------------------------------------------- */
  def('nylon_guitar', 'Nylon Guitar', 'guitars', 'guitars', ['melodic', 'classical'], {
    soundfont: 'acoustic_guitar_nylon',
    localProfile: 'guitar',
    noteRange: [40, 88],
    gmProgram: 24,
    reverbSend: 0.34,
    description: 'Fingerstyle classical guitar.',
  }),
  def('steel_guitar', 'Steel Guitar', 'guitars', 'guitars', ['melodic', 'rock'], {
    soundfont: 'acoustic_guitar_steel',
    localProfile: 'guitar',
    noteRange: [40, 88],
    gmProgram: 25,
    reverbSend: 0.32,
    description: 'Steel-string acoustic strum and fingerpick.',
  }),
  def('finger_bass', 'Finger Bass', 'bass', 'bass', ['melodic', 'rock'], {
    soundfont: 'electric_bass_finger',
    localProfile: 'bass',
    noteRange: [28, 67],
    gmProgram: 33,
    reverbSend: 0.16,
    description: 'Round electric fingerstyle bass.',
  }),
  def('warm_pad', 'Warm Pad', 'pads', 'pads', ['melodic', 'electronic'], {
    soundfont: 'pad_2_warm',
    localProfile: 'synth',
    voice: 'pad',
    noteRange: [36, 96],
    gmProgram: 90,
    reverbSend: 0.4,
    description: 'Soft analogue pad, wide and slow.',
  }),
  def('kalimba', 'Kalimba', 'world', 'world', ['melodic', 'world'], {
    soundfont: 'kalimba',
    localProfile: 'mallet',
    noteRange: [48, 89],
    gmProgram: 108,
    reverbSend: 0.38,
    description: 'Thumb piano with a bright metallic tine.',
  }),
  def('acoustic_kit', 'Acoustic Kit', 'drums', 'drums', ['melodic', 'rock'], {
    soundfont: 'taiko_drum',
    localProfile: 'drum',
    noteRange: [36, 57],
    reverbSend: 0.26,
    sidechainAmount: 0,
    description: 'Natural acoustic drum kit.',
  }),
  def('flute', 'Flute', 'world', 'world', ['melodic', 'classical'], {
    soundfont: 'flute',
    localProfile: 'flute',
    noteRange: [55, 96],
    gmProgram: 73,
    reverbSend: 0.36,
    description: 'Breathy concert flute.',
  }),

  /* ---------------------------------------------------------------- *
   * Rock
   * ---------------------------------------------------------------- */
  def('overdrive_guitar', 'Overdrive Guitar', 'guitars', 'guitars', ['rock'], {
    soundfont: 'overdriven_guitar',
    localProfile: 'guitar',
    noteRange: [40, 88],
    gmProgram: 29,
    reverbSend: 0.28,
    description: 'Crunch rhythm guitar.',
  }),
  def('distortion_guitar', 'Distortion Guitar', 'guitars', 'guitars', ['rock'], {
    soundfont: 'distortion_guitar',
    localProfile: 'guitar',
    noteRange: [40, 88],
    gmProgram: 30,
    reverbSend: 0.26,
    description: 'High-gain lead and rhythm guitar.',
  }),
  def('pick_bass', 'Pick Bass', 'bass', 'bass', ['rock'], {
    soundfont: 'electric_bass_pick',
    localProfile: 'bass',
    noteRange: [28, 67],
    gmProgram: 34,
    reverbSend: 0.16,
    description: 'Bright picked electric bass.',
  }),
  def('rock_organ', 'Rock Organ', 'keys', 'keys', ['rock'], {
    soundfont: 'rock_organ',
    localProfile: 'organ',
    noteRange: [36, 96],
    gmProgram: 18,
    reverbSend: 0.32,
    description: 'Driven drawbar organ.',
  }),
  def('rock_kit', 'Rock Kit', 'drums', 'drums', ['rock'], {
    soundfont: 'taiko_drum',
    localProfile: 'drum',
    noteRange: [36, 57],
    reverbSend: 0.28,
    sidechainAmount: 0,
    description: 'Punchy rock drums.',
  }),

  /* ---------------------------------------------------------------- *
   * Indian & world
   * ---------------------------------------------------------------- */
  def('sitar', 'Sitar', 'world', 'world', ['world'], {
    soundfont: 'sitar',
    localProfile: 'world',
    noteRange: [40, 84],
    gmProgram: 104,
    reverbSend: 0.4,
    description: 'Buzzing sympathetic strings.',
  }),
  def('koto', 'Koto', 'world', 'world', ['world'], {
    soundfont: 'koto',
    localProfile: 'world',
    noteRange: [48, 89],
    gmProgram: 107,
    reverbSend: 0.4,
    description: 'Japanese plucked zither.',
  }),
  def('shamisen', 'Shamisen', 'world', 'world', ['world'], {
    soundfont: 'shamisen',
    localProfile: 'world',
    noteRange: [48, 89],
    gmProgram: 106,
    reverbSend: 0.38,
    description: 'Percussive three-string lute.',
  }),
  def('pan_flute', 'Pan Flute', 'world', 'world', ['world'], {
    soundfont: 'pan_flute',
    localProfile: 'flute',
    noteRange: [55, 96],
    gmProgram: 77,
    reverbSend: 0.44,
    description: 'Airy pan pipes.',
  }),
  def('marimba', 'Marimba', 'world', 'world', ['world', 'melodic'], {
    soundfont: 'marimba',
    localProfile: 'mallet',
    noteRange: [36, 89],
    gmProgram: 12,
    reverbSend: 0.36,
    description: 'Wooden mallet percussion.',
  }),
  def('steel_drums', 'Steel Drums', 'world', 'world', ['world', 'melodic'], {
    soundfont: 'steel_drums',
    localProfile: 'mallet',
    noteRange: [48, 89],
    gmProgram: 114,
    reverbSend: 0.38,
    description: 'Caribbean tuned steel pans.',
  }),
  def('world_percussion', 'World Percussion', 'drums', 'drums', ['world'], {
    soundfont: 'taiko_drum',
    localProfile: 'drum',
    noteRange: [36, 57],
    reverbSend: 0.34,
    sidechainAmount: 0,
    description: 'Frame drums and hand percussion.',
  }),

  /* ---------------------------------------------------------------- *
   * Electronic (procedural, keeps the Redline identity)
   * ---------------------------------------------------------------- */
  def('titan_808', 'Titan 808', 'bass', 'bass', ['phonk', 'electronic'], {
    backend: 'procedural',
    voice: 'titan808',
    localProfile: 'synth',
    noteRange: [24, 60],
    reverbSend: 0.02,
    sidechainAmount: 1,
    description: 'The 1.0 sub-bass engine: click, glide and tanh drive.',
  }),
  def('tr808_cowbell', 'TR-808 Cowbell', 'melody', 'melody', ['phonk', 'electronic'], {
    backend: 'procedural',
    voice: 'cowbell',
    noteRange: [48, 84],
    reverbSend: 0.24,
    description: 'Metallic 1:1.4815 cowbell hook.',
  }),
  def('supersaw', 'Supersaw', 'melody', 'melody', ['electronic', 'melodic'], {
    backend: 'procedural',
    voice: 'saw',
    noteRange: [36, 96],
    reverbSend: 0.34,
    description: 'Detuned saw lead for synthwave hooks.',
  }),
  def('acid_303', 'Acid 303', 'bass', 'bass', ['electronic'], {
    backend: 'procedural',
    voice: 'titan808',
    noteRange: [24, 60],
    reverbSend: 0.18,
    description: 'Resonant squelching bass line.',
  }),
  def('fm_pluck', 'FM Pluck', 'melody', 'melody', ['melodic', 'electronic'], {
    backend: 'procedural',
    voice: 'fm',
    noteRange: [48, 96],
    reverbSend: 0.32,
    description: 'Bell-like FM pluck for lo-fi melodies.',
  }),
  def('trap_drums', 'Trap Drum DSP', 'drums', 'drums', ['phonk', 'electronic'], {
    backend: 'procedural',
    voice: 'drums',
    noteRange: [36, 57],
    reverbSend: 0.08,
    sidechainAmount: 0,
    description: 'Synthesised kick, clap and hat stack.',
  }),
  def('atmos_pad', 'Atmos Pad', 'pads', 'pads', ['electronic', 'phonk', 'melodic'], {
    backend: 'procedural',
    voice: 'pad',
    noteRange: [36, 96],
    reverbSend: 0.42,
    description: 'Wide detuned chord bed.',
  }),
];

const byId = new Map(INSTRUMENT_CATALOG.map((instrument) => [instrument.instrumentId, instrument]));

export function getInstrument(instrumentId: string): InstrumentDefinition | undefined {
  return byId.get(instrumentId);
}

export function instrumentsByCategory(
  category: InstrumentDefinition['category'],
): InstrumentDefinition[] {
  return INSTRUMENT_CATALOG.filter((instrument) => instrument.category === category);
}

export function instrumentsByGenre(genre: GenreId): InstrumentDefinition[] {
  return INSTRUMENT_CATALOG.filter((instrument) => instrument.genres.includes(genre));
}

/* ------------------------------------------------------------------ *
 * v3.9 — semantic search and role-filtered discovery
 * ------------------------------------------------------------------ */

export interface InstrumentMatch {
  instrument: InstrumentDefinition;
  score: number;
  /** Human-readable reasons the result matched, strongest first. */
  matched: string[];
}

const norm = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/[^a-z0-9# ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Rank the catalog for a free-text query across id, name, aliases, tags and
 * genre. Exact id and name hits win, then aliases, then tags, then substrings.
 * An empty query returns the whole catalog in its curated order.
 */
export function searchInstruments(
  query: string,
  options: { role?: InstrumentDefinition['role']; genre?: GenreId; limit?: number } = {},
): InstrumentDefinition[] {
  return rankInstruments(query, options).map((match) => match.instrument);
}

export function rankInstruments(
  query: string,
  options: { role?: InstrumentDefinition['role']; genre?: GenreId; limit?: number } = {},
): InstrumentMatch[] {
  const needle = norm(query);
  const words = needle === '' ? [] : needle.split(' ');
  const limit = Math.max(1, Math.min(200, Math.round(options.limit ?? 200)));

  const matches: InstrumentMatch[] = [];
  for (const instrument of INSTRUMENT_CATALOG) {
    if (options.role && instrument.role !== options.role) continue;
    if (options.genre && !instrument.genres.includes(options.genre)) continue;

    if (needle === '') {
      matches.push({ instrument, score: 0, matched: [] });
      continue;
    }

    const id = norm(instrument.instrumentId);
    const name = norm(instrument.name);
    const aliases = (instrument.aliases ?? []).map(norm);
    const tags = (instrument.tags ?? []).map(norm);
    const genres = instrument.genres.map(norm);
    const description = norm(instrument.description);
    const haystack = `${id} ${name} ${aliases.join(' ')} ${tags.join(' ')} ${genres.join(' ')} ${description}`;

    // Every word must appear somewhere; this keeps "warm rhodes" specific.
    if (words.length > 0 && !words.every((word) => haystack.includes(word))) continue;

    let score = 0;
    const matched: string[] = [];
    if (id === needle) {
      score += 120;
      matched.push('id');
    } else if (id.includes(needle)) {
      score += 60;
      matched.push('id');
    }
    if (name === needle) {
      score += 110;
      matched.push('name');
    } else if (name.includes(needle)) {
      score += 55;
      matched.push('name');
    }
    if (aliases.some((alias) => alias === needle)) {
      score += 80;
      matched.push('alias');
    } else if (aliases.some((alias) => alias.includes(needle))) {
      score += 40;
      matched.push('alias');
    }
    const tagHits = tags.filter((tag) => needle.split(' ').includes(tag)).length;
    if (tagHits > 0) {
      score += 28 * tagHits;
      matched.push('tags');
    }
    if (genres.includes(needle)) {
      score += 22;
      matched.push('genre');
    }
    for (const word of words) {
      if (name.startsWith(word)) score += 6;
      if (aliases.some((alias) => alias.startsWith(word))) score += 3;
    }

    matches.push({ instrument, score, matched: [...new Set(matched)] });
  }

  return matches
    .sort((a, b) => b.score - a.score || a.instrument.name.localeCompare(b.instrument.name))
    .slice(0, limit);
}

/** Every curated genre that has at least one instrument. */
export function catalogGenres(): GenreId[] {
  return GENRE_IDS.filter((genre) => instrumentsByGenre(genre).length > 0);
}

/** Resolve an instrument id to the track patch a channel needs. */
export function channelDefaultsFor(instrument: InstrumentDefinition): {
  name: string;
  category: InstrumentDefinition['category'];
  role: InstrumentDefinition['role'];
  volume: number;
  pan: number;
  reverbSend: number;
  sidechainAmount: number;
  settings: { backend: 'procedural' | 'sampled'; voice: InstrumentDefinition['voice'] };
} {
  return {
    name: instrument.name.toUpperCase(),
    category: instrument.category,
    role: instrument.role,
    volume: instrument.defaultVolume,
    pan: instrument.defaultPan,
    reverbSend: instrument.reverbSend,
    sidechainAmount: instrument.sidechainAmount,
    settings: { backend: instrument.backend, voice: instrument.voice },
  };
}

/** One-line catalog receipt used by the vault and the docs. */
export function catalogSummary(): {
  total: number;
  sampled: number;
  procedural: number;
  categories: number;
  genres: number;
} {
  return {
    total: INSTRUMENT_CATALOG.length,
    sampled: INSTRUMENT_CATALOG.filter((instrument) => instrument.backend === 'sampled').length,
    procedural: INSTRUMENT_CATALOG.filter((instrument) => instrument.backend === 'procedural').length,
    categories: new Set(INSTRUMENT_CATALOG.map((instrument) => instrument.category)).size,
    genres: catalogGenres().length,
  };
}
