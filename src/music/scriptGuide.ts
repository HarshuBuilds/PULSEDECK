/**
 * PulseDeck v2.4 — Music Scripter guide (P3).
 *
 * One source of truth for how an agent should turn a request into a SongScript:
 * when to use a brief versus a script, the authoring workflow, the pattern
 * matrix, complete starting recipes, mix guidance and hard guardrails.
 *
 * It is plain data so the CLI, MCP server, HTTP server, docs and tests all
 * expose exactly the same advice.
 */

import { EXAMPLE_SCRIPT, SONG_SCRIPT_SCHEMA, type SongScript } from './script';

export interface GuideRecipe {
  name: string;
  useWhen: string;
  tempo: string;
  formSummary: string;
  script: SongScript;
}

export const SCRIPT_GUIDE = {
  version: '2.4',
  name: 'PulseDeck Music Scripter',
  summary:
    'Write a SongScript when the request names a form, a groove, a chord feeling, a section contrast or an instrument combination. Compile it into one through-composed performance, then render and report the real files.',

  choose: [
    {
      request: 'A genre, mood and rough length ("make me a warm jazz loop")',
      path: 'brief',
      why: 'pulsedeck_compose already picks a curated ensemble, key, tempo and arrangement. One call, fewer decisions.',
    },
    {
      request: 'A named form, tempo, key, chord movement or exact instrumentation',
      path: 'script',
      why: 'A SongScript controls sections, casts, harmony, patterns and mix explicitly and still compiles deterministically.',
    },
    {
      request: 'A revision of an existing script',
      path: 'script-edit',
      why: 'Edit the JSON (bars, energy, cast, pattern, progression), re-validate, recompile. Do not hand-edit compiled notes.',
    },
  ],

  workflow: [
    {
      step: 1,
      name: 'Translate the request',
      detail:
        'Extract style, mood, tempo, meter, key, length, must-have instruments and the emotional arc. If the user gave a reference, describe its tempo feel, instrumentation and section shape in words before choosing numbers.',
    },
    {
      step: 2,
      name: 'Choose the path',
      detail:
        'Use pulsedeck_compose for an open brief. Use a SongScript when the user specified structure, chords or parts. Never invent instrument ids: call pulsedeck_instruments.',
    },
    {
      step: 3,
      name: 'Draft the form',
      detail:
        'Give every section a job and an energy. Opening 0.4–0.55, main 0.75–0.9, breakdown 0.45–0.6, final 0.85–0.95. Casts should add or remove at least one part at each transition.',
    },
    {
      step: 4,
      name: 'Set harmony',
      detail:
        'Pick a short progression of diatonic degrees (0 is the tonic). [0,5,3,4] is a strong default; [0,3,5,4] is warmer; [0,4,5,3] is more cinematic. Use seventh=true for jazz, lo-fi and soul.',
    },
    {
      step: 5,
      name: 'Assign parts and patterns',
      detail:
        'One part per musical job: drums, bass, comping, pad/strings, lead. Match patterns to roles (see patternMatrix). Keep the lead out of the first section unless the user asks for a through-line.',
    },
    {
      step: 6,
      name: 'Mix for the room',
      detail:
        'Choose an acoustic space, then set drive, sidechain and swing. Keep filterHz open unless the section is meant to feel small. The compiler adds section energy on top.',
    },
    {
      step: 7,
      name: 'Validate and compile',
      detail:
        'Always validate first and read every warning. Compile, then inspect the summary: every section should have notes, casts should differ, and density should be plausible (roughly 8–28 notes per bar).',
    },
    {
      step: 8,
      name: 'Render and report',
      detail:
        'Render the WAV and beats.json. Report title, style, key, tempo, meter, bars, duration, peak/RMS and absolute paths. State clearly that you did not listen to the audio.',
    },
  ],

  patternMatrix: [
    { pattern: 'kick_snare', role: 'drums', feel: 'Backbeat', useFor: 'rock, pop, lo-fi, cinematic pulse' },
    { pattern: 'four_on_floor', role: 'drums', feel: 'Steady pulse', useFor: 'house, disco, anthemic pop' },
    { pattern: 'breakbeat', role: 'drums', feel: 'Syncopated', useFor: 'drum & bass, funk, tension' },
    { pattern: 'shuffle', role: 'drums', feel: 'Swung', useFor: 'jazz, blues, lo-fi' },
    { pattern: 'root', role: 'bass', feel: 'Anchored', useFor: 'simple vamps, cinematic low end' },
    { pattern: 'eighths', role: 'bass', feel: 'Driving', useFor: 'rock, pop, synthwave' },
    { pattern: 'walking', role: 'bass', feel: 'Moving', useFor: 'jazz, soul, lo-fi' },
    { pattern: 'comp', role: 'keys/guitar', feel: 'Chord stabs', useFor: 'jazz, funk, rock organ' },
    { pattern: 'pad', role: 'pads/keys', feel: 'Sustained', useFor: 'ambient, pop, cinematic' },
    { pattern: 'sustain', role: 'strings/brass/choir', feel: 'Long lines', useFor: 'orchestral, opera, pads' },
    { pattern: 'arp', role: 'keys/harp', feel: 'Rolling (density thins steps)', useFor: 'synthwave, cinematic, dream pop' },
    { pattern: 'power', role: 'guitar', feel: 'Root + fifth', useFor: 'rock, punk, metal' },
    { pattern: 'strum', role: 'guitar', feel: 'Rolled chords', useFor: 'acoustic, indie, ballad' },
    { pattern: 'lead', role: 'melody', feel: 'Chord-tone line', useFor: 'solos, hooks, countermelodies' },
    { pattern: 'counter', role: 'melody', feel: 'Sustained tone', useFor: 'sparse answering lines' },
  ],

  arrangementRecipes: [
    {
      name: 'Verse / chorus lift',
      form: 'Verse 8 (0.55, hold back) → Chorus 8 (0.9, add lead + pad) → Verse 8 (0.6) → Chorus 8 (0.95, add harmony) → Outro 4 (0.5, remove lead)',
      trick: 'Remove the lead and one harmonic part in verses; add both in choruses. Keep the bass and drums constant so the lift is timbral and melodic.',
    },
    {
      name: 'Cinematic rise',
      form: 'Opening 6 (0.4, strings only) → Theme 8 (0.55, add low brass) → Rise 6 (0.7, add timpani) → Theme 8 (0.9, full orchestra) → Coda 6 (0.5, strings and harp)',
      trick: 'Keep the harmony slow (one chord per bar or per two bars) and let the cast, not the note count, create the crescendo.',
    },
    {
      name: 'Lo-fi study loop',
      form: 'Intro 4 (keys + bass) → A 8 (add shuffled drums) → B 8 (add vibraphone lead) → A2 8 (drop lead) → Outro 4 (keys only)',
      trick: 'Use seventh chords, swing 0.2–0.3, a room space and restrained velocities. Density around 0.5 sounds intentional; busier feels cluttered.',
    },
    {
      name: 'Club edit',
      form: 'Intro 8 (drums + pad) → Build 8 (add bass, filter opens) → Drop 16 (all parts) → Break 8 (remove drums) → Drop 16 (all parts) → Outro 8 (drums + pad)',
      trick: 'Four-on-the-floor drums, eighth-note bass, short chord stabs. Use the Drop cast to add the lead instead of raising every velocity.',
    },
  ],

  recipes: [
    {
      name: 'Lo-fi study loop',
      useWhen: 'The user wants calm, warm, dusty or study music.',
      tempo: '76–88 BPM, swung, room space',
      formSummary: 'Intro 4 → A 8 → B 8 → A2 8 → Outro 4',
      script: {
        id: 'lofi-night-tape',
        title: 'NIGHT TAPE',
        style: 'lofi',
        bpm: 82,
        meter: '4/4',
        key: 'F',
        seed: 831,
        notes: 'Dusty Rhodes loop with a walking bass, shuffled brushes and a vibraphone answer.',
        harmony: { progression: [0, 5, 3, 4], chordsPerBar: 2, seventh: true },
        form: [
          { name: 'Intro', bars: 4, energy: 0.42, parts: ['keys', 'bass'] },
          { name: 'A', bars: 8, energy: 0.62, parts: ['keys', 'bass', 'drums'] },
          { name: 'B', bars: 8, energy: 0.72, parts: ['keys', 'bass', 'drums', 'lead'] },
          { name: 'A2', bars: 8, energy: 0.6, parts: ['keys', 'bass', 'drums'] },
          { name: 'Outro', bars: 4, energy: 0.4, parts: ['keys', 'bass'] },
        ],
        parts: [
          { id: 'keys', name: 'RHODES', role: 'keys', instrumentId: 'rhodes', pattern: 'comp', octave: 0, density: 0.6 },
          { id: 'bass', name: 'UPRIGHT', role: 'bass', instrumentId: 'upright_bass', pattern: 'walking', octave: -1, density: 0.7 },
          { id: 'drums', name: 'BRUSHES', role: 'drums', instrumentId: 'jazz_kit', pattern: 'shuffle', density: 0.55 },
          { id: 'lead', name: 'VIBES', role: 'melody', instrumentId: 'vibraphone', pattern: 'lead', octave: 0, density: 0.4 },
        ],
        mix: { space: 'room', filterHz: 8_200, drive: 0.3, sidechain: 0.12, swing: 0.24 },
        humanize: 0.5,
      },
    },
    {
      name: 'Cinematic cue',
      useWhen: 'The user wants a soundtrack, trailer bed, orchestral swell or emotional score.',
      tempo: '66–80 BPM, 3/4 or 4/4, hall',
      formSummary: 'Opening 6 → Theme 8 → Rise 6 → Theme 8 → Coda 6',
      script: {
        id: 'cinematic-first-light',
        title: 'FIRST LIGHT',
        style: 'orchestral',
        bpm: 72,
        meter: '3/4',
        key: 'D',
        seed: 77,
        notes: 'Slow orchestral build from solo strings to full theme, then a quiet coda.',
        harmony: { progression: [0, 5, 3, 4], chordsPerBar: 1, seventh: false },
        form: [
          { name: 'Opening', bars: 6, energy: 0.38, parts: ['strings', 'harp'] },
          { name: 'Theme', bars: 8, energy: 0.58, parts: ['strings', 'harp', 'horn', 'bass'] },
          { name: 'Rise', bars: 6, energy: 0.74, parts: ['strings', 'harp', 'horn', 'bass', 'timpani'] },
          { name: 'Theme II', bars: 8, energy: 0.9, parts: ['strings', 'harp', 'horn', 'bass', 'timpani', 'lead'] },
          { name: 'Coda', bars: 6, energy: 0.46, parts: ['strings', 'harp', 'bass'] },
        ],
        parts: [
          { id: 'strings', name: 'STRINGS', role: 'strings', instrumentId: 'string_ensemble', pattern: 'sustain', octave: 0, density: 0.8 },
          { id: 'harp', name: 'HARP', role: 'world', instrumentId: 'concert_harp', pattern: 'arp', octave: 1, density: 0.6 },
          { id: 'horn', name: 'HORN', role: 'brass', instrumentId: 'french_horn', pattern: 'sustain', octave: 0, density: 0.5 },
          { id: 'bass', name: 'CONTRABASS', role: 'bass', instrumentId: 'double_bass', pattern: 'root', octave: -1, density: 0.7 },
          { id: 'timpani', name: 'TIMPANI', role: 'drums', instrumentId: 'timpani', pattern: 'four_on_floor', density: 0.45 },
          { id: 'lead', name: 'SOLO VIOLIN', role: 'melody', instrumentId: 'violin', pattern: 'lead', octave: 1, density: 0.55 },
        ],
        mix: { space: 'hall', filterHz: 12_000, drive: 0.12, sidechain: 0.05, swing: 0 },
        humanize: 0.45,
      },
    },
  ] satisfies GuideRecipe[],

  mixRecipes: [
    { name: 'Tight studio', space: 'studio', drive: '0.35–0.55', sidechain: '0.2–0.35', swing: '0–0.08', useFor: 'rock, pop, synthwave' },
    { name: 'Dusty room', space: 'room', drive: '0.25–0.4', sidechain: '0.1–0.2', swing: '0.18–0.3', useFor: 'lo-fi, soul, boom-bap' },
    { name: 'Concert hall', space: 'hall', drive: '0.1–0.2', sidechain: '0–0.1', swing: '0–0.05', useFor: 'orchestral, opera, cinematic' },
    { name: 'Small room', space: 'room', drive: '0.2–0.35', sidechain: '0.1–0.25', swing: '0.05–0.15', useFor: 'jazz, acoustic, singer-songwriter' },
    { name: 'Wide stage', space: 'hall', drive: '0.3–0.5', sidechain: '0.15–0.3', swing: '0–0.1', useFor: 'live band, world, festival' },
  ],

  guardrails: [
    'Never invent an instrument id. Call pulsedeck_instruments or use a recipe above.',
    'Any of the 96 root_mode keys is legal (12 roots × 8 modes, e.g. F#_minor). Invalid keys fall back with a warning.',
    'Total form length must be 1–256 bars; each section is 1–64 bars.',
    'A cast may only name part ids declared in "parts".',
    'Diatonic degrees are scale steps, not semitones: 0 is the tonic, 5 is the sixth, 6 is the seventh.',
    'Validate before compiling. Treat warnings as data, not noise.',
    'Do not edit compiled notes by hand; change the script and recompile.',
    'Never claim you listened to the render. Report measurable facts only.',
    'Do not overwrite a user song unless they asked; choose a new title or path.',
    'Lead and counter parts need role "melody"; other roles are excluded from melody coverage.',
    'density thins arp and eighths steps, but strong beats and chords still add up: a full-cast chorus with arp or 6/8 power/comp can exceed 600 notes. Lower density or cast.',
    'improve keeps the original song when repair adds gate failures or breaks a passing song. Read pass and keptOriginal, and run audit --audio on the exact song you render.',
  ],

  qa: [
    {
      symptom: 'A section is silent',
      fix: 'Its cast probably names no parts or names ids that do not exist. Check the validation warnings and the part ids.',
    },
    {
      symptom: 'The song sounds like a short loop',
      fix: 'The script form is too short or the casts never change. Use at least four sections, 24+ bars and a different cast per section.',
    },
    {
      symptom: 'Notes are missing or clamped',
      fix: 'The part is outside its instrument range. Move the octave toward 0 or pick a wider-range instrument; read the range warnings.',
    },
    {
      symptom: 'The lead fights the vocal or the pad',
      fix: 'Lower lead density, move the lead up an octave, or keep it out of the first section.',
    },
    {
      symptom: 'The mix is harsh or muddy',
      fix: 'Lower drive, open filterHz slightly, reduce reverbSend on bass and drums, or choose a smaller space.',
    },
    {
      symptom: 'The groove feels stiff',
      fix: 'Raise swing a little (0.08–0.2) and humanize (0.4–0.6). Do not exceed 0.3 swing on straight styles.',
    },
    {
      symptom: 'The note count or clash is too high after improve',
      fix: 'Read pass and keptOriginal. Lower density on arp/eighths/lead, remove a doubling part from the full-cast section, or spread pan. Recompile with --auto-repair and audit again.',
    },
    {
      symptom: 'Melody coverage is 0 even with a solo line',
      fix: 'Set role "melody" on the lead or counter part; type-based roles do not count toward melody coverage.',
    },
  ],

  examples: [
    { path: 'examples/rock-script.json', title: 'SIGNAL FIRE', style: 'rock', difficulty: 'full arrangement' },
    { path: 'examples/lofi-script.json', title: 'NIGHT TAPE', style: 'lo-fi', difficulty: 'swung and warm' },
    { path: 'examples/cinematic-script.json', title: 'FIRST LIGHT', style: 'orchestral 3/4', difficulty: 'dynamic build' },
  ],

  skillPath: 'skills/pulsedeck-scripter/SKILL.md',
  docsPath: 'docs/SONG-SCRIPT.md',
};

/** The complete payload returned by the CLI, MCP and HTTP guide surfaces. */
export function scriptGuidePayload(): Record<string, unknown> {
  return {
    ok: true,
    ...SCRIPT_GUIDE,
    schema: SONG_SCRIPT_SCHEMA,
    example: EXAMPLE_SCRIPT,
  };
}
