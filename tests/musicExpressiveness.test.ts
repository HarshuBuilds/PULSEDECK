/**
 * Expressiveness, theory & groove-pocket suite covering:
 *   • step-grid tick safety (microOffset replaces cross-boundary tick jitter)
 *   • SongScript arp negative modulo safety
 *   • grooveTemplate + humanize + v3.10 expression wiring (glide, ratchet, probability, strumMs, vibrato)
 *   • drum grooves (open hat, ghost snare, shuffle ride+chick, entry crash, turnaround fills)
 *   • voice leading mud penalty + SongScript multi-chord voice leading & colourChord + 5th-first thinning
 *   • harmony-aware leads, call-and-response counter, varied cadences, transitions & automation
 */

import { composeSong } from '../src/music/composer';
import { phraseMotif } from '../src/music/melody/phrase';
import { refineComposedProject, thinMaskedParts } from '../src/music/patternSearch';
import { compileSongScript } from '../src/music/script';
import { voiceLeadChord } from '../src/music/voiceLeading';
import { TICKS_PER_STEP, ticksPerBar, type TrackChannel } from '../src/types/universal';
import { equal, notEqual, ok, run, test } from './harness';

test('[EXPRESSIVE] throughCompose and SongScript keep notes on step grid via microOffset', () => {
  const composed = composeSong({ style: 'lofi', bars: 8, seed: 42 }).project;
  equal(composed.musical.grooveTemplate, 'dilla_pocket', 'lofi maps to dilla_pocket');
  ok((composed.musical.humanize ?? 0) > 0.4, 'lofi populates humanize');

  const barTicks = ticksPerBar(composed.musical.timeSignature);
  for (const channel of composed.tracks) {
    if (channel.legacyTrackId || channel.notes.length === 0) continue;
    for (const note of channel.notes) {
      equal(
        note.tick % TICKS_PER_STEP,
        0,
        `${channel.name} note tick ${note.tick} stays aligned to step grid`,
      );
      ok(
        note.tick >= 0 && note.tick < barTicks * 8,
        `${channel.name} stays within song bounds`,
      );
    }
  }

  const hasMicro = composed.tracks.some(
    (c) => !c.legacyTrackId && c.notes.some((n) => typeof n.expression?.microOffset === 'number'),
  );
  ok(hasMicro, 'composed project stores humanize drift in expression.microOffset');

  const refined = refineComposedProject(composed, 'lofi_den', 42);
  for (const channel of refined.tracks) {
    if (channel.legacyTrackId) continue;
    for (const note of channel.notes) {
      equal(note.tick % TICKS_PER_STEP, 0, 'refineComposedProject never shifts tick off step grid');
    }
  }
});

test('[EXPRESSIVE] SongScript arp handles negative inverted motif degrees safely', () => {
  const compiled = compileSongScript({
    id: 'arp-neg',
    title: 'ARP SAFETY',
    key: 'A_minor',
    bpm: 120,
    meter: '4/4',
    seed: 19,
    form: [
      { name: 'A', bars: 4, energy: 0.6 },
      { name: 'B', bars: 4, energy: 0.85 },
    ],
    parts: [
      { id: 'arp', role: 'synth', instrumentId: 'supersaw', pattern: 'arp', density: 0.9 },
    ],
  }).project;

  const arp = compiled.tracks.find((c) => c.instrumentId === 'supersaw')!;
  ok(arp.notes.length >= 32, 'arp emits notes across all 8 bars including inverted bars');
  ok(
    arp.notes.every((n) => n.pitch.length === 1 && Number.isFinite(n.pitch[0])),
    'all arp pitches are valid finite MIDI numbers',
  );
});

test('[EXPRESSIVE] SongScript arp density thins steps and keeps each bar downbeat', () => {
  const build = (density: number) =>
    compileSongScript({
      id: `arp-density-${density}`,
      title: 'ARP DENSITY',
      key: 'A_minor',
      bpm: 120,
      meter: '4/4',
      seed: 23,
      form: [
        { name: 'A', bars: 4, energy: 0.6 },
        { name: 'B', bars: 4, energy: 0.85 },
      ],
      parts: [
        { id: 'arp', role: 'synth', instrumentId: 'supersaw', pattern: 'arp', density },
      ],
    }).project.tracks.find((c) => c.instrumentId === 'supersaw')!;

  const sparse = build(0.25);
  const dense = build(0.9);
  ok(sparse.notes.length < dense.notes.length, `lower density emits fewer notes (${sparse.notes.length} < ${dense.notes.length})`);
  const barTicks = ticksPerBar('4/4');
  for (let bar = 0; bar < 8; bar += 1) {
    ok(
      sparse.notes.some((note) => note.tick === bar * barTicks),
      `arp keeps the downbeat in bar ${bar}`,
    );
  }
});

test('[EXPRESSIVE] v3.10 expression: trap ratchets, bass glide, guitar strumMs, and lead vibrato', () => {
  const trap = composeSong({ style: 'trap', bars: 8, seed: 77, lead: { instrumentId: 'supersaw', density: 0.7 } }).project;
  equal(trap.musical.grooveTemplate, 'mpc54', 'trap maps to mpc54 pocket');

  const drums = trap.tracks.find((c) => !c.legacyTrackId && c.role === 'drums')!;
  ok(
    drums.notes.some((n) => (n.expression?.ratchet ?? 1) >= 2),
    'trap drums emit hi-hat ratchets',
  );
  ok(
    drums.notes.some((n) => typeof n.expression?.probability === 'number' && n.expression.probability < 1),
    'trap drums emit hi-hat probability variations',
  );

  const bass = trap.tracks.find((c) => !c.legacyTrackId && c.role === 'bass')!;
  ok(
    bass.notes.some((n) => n.glide === true),
    'titan_808 emits glide: true on octave/approach jumps',
  );

  const lead = trap.tracks.find((c) => c.instrumentId === 'supersaw')!;
  ok(
    lead.notes.some((n) => (n.expression?.vibratoDepth ?? 0) > 0),
    'generated lead emits vibratoDepth on sustained notes',
  );
  ok(
    lead.notes.some((n) => n.expression?.articulation === 'accent'),
    'generated lead emits accent articulation on strong hits',
  );

  const ballad = compileSongScript({
    id: 'strum-test',
    title: 'STRUM TEST',
    style: 'ballad',
    bpm: 84,
    meter: '4/4',
    key: 'G_major',
    seed: 12,
    form: [
      { name: 'INTRO', bars: 4, energy: 0.45, parts: ['gtr', 'kit'] },
      { name: 'CHORUS', bars: 4, energy: 0.9, parts: ['gtr', 'kit'] },
    ],
    parts: [
      { id: 'gtr', role: 'guitars', instrumentId: 'steel_guitar', pattern: 'strum' },
      { id: 'kit', role: 'drums', instrumentId: 'acoustic_kit', pattern: 'kick_snare', density: 0.85 },
    ],
  }).project;

  const gtr = ballad.tracks.find((c) => c.instrumentId === 'steel_guitar')!;
  ok(
    gtr.notes.every((n) => n.pitch.length >= 3),
    'strum emits full chord NoteEvents instead of split tick+6 fragments',
  );
  ok(
    gtr.notes.every((n) => {
      const s = n.expression?.strumMs ?? 0;
      return s >= 14 && s <= 26;
    }),
    'strum emits expression.strumMs in 14-26 ms',
  );
});

test('[EXPRESSIVE] SongScript drum grooves emit open hats, ghost snares, shuffle ride+chick, entry crashes & turnaround fills', () => {
  const jazz = compileSongScript({
    id: 'drums-jazz',
    title: 'JAZZ GROOVE',
    style: 'jazz',
    bpm: 124,
    meter: '4/4',
    key: 'F_minor',
    seed: 88,
    form: [
      { name: 'HEAD', bars: 4, energy: 0.65 },
      { name: 'SOLO', bars: 4, energy: 0.9 },
    ],
    parts: [
      { id: 'kit', role: 'drums', instrumentId: 'jazz_kit', pattern: 'shuffle', density: 0.85 },
      { id: 'bass', role: 'bass', instrumentId: 'upright_bass', pattern: 'walking' },
    ],
  }).project;

  const jazzKit = jazz.tracks.find((c) => c.instrumentId === 'jazz_kit')!;
  ok(jazzKit.notes.some((n) => n.pitch.includes(51)), 'shuffle uses swing ride (51)');
  ok(jazzKit.notes.some((n) => n.pitch.includes(42)), 'shuffle includes beat-2/4 hat chick (42)');
  ok(jazzKit.notes.some((n) => n.pitch.includes(49)), 'section entry emits crash (49)');
  ok(jazzKit.notes.some((n) => n.id.startsWith('script-fill-')), 'uses turnaround fills at section boundary');

  const rock = compileSongScript({
    id: 'drums-rock',
    title: 'ROCK GROOVE',
    style: 'rock',
    bpm: 132,
    meter: '4/4',
    key: 'E_minor',
    seed: 99,
    form: [
      { name: 'VERSE', bars: 4, energy: 0.65 },
      { name: 'CHORUS', bars: 4, energy: 0.9 },
    ],
    parts: [
      { id: 'kit', role: 'drums', instrumentId: 'rock_kit', pattern: 'kick_snare', density: 0.9 },
      { id: 'bass', role: 'bass', instrumentId: 'pick_bass', pattern: 'eighths' },
    ],
  }).project;

  const rockKit = rock.tracks.find((c) => c.instrumentId === 'rock_kit')!;
  ok(rockKit.notes.some((n) => n.pitch.includes(46)), 'kick_snare emits open hi-hats (46)');
  ok(
    rockKit.notes.some((n) => n.pitch.includes(38) && (n.velocity[0] ?? 1) < 0.35),
    'kick_snare emits low-velocity snare ghost notes',
  );
});

test('[EXPRESSIVE] voiceLeadChord avoids muddy low 2nds and thinMaskedParts drops 5th before guide tones', () => {
  // In a wide register [44, 84], Cmaj9 [0, 4, 7, 11, 2] should avoid squeezing C-D or B-C (< 60) semitone/tone mud.
  const wideVoicing = voiceLeadChord(null, [0, 4, 7, 11, 2], [44, 84]);
  let lowMud = false;
  for (let i = 1; i < wideVoicing.length; i += 1) {
    if (wideVoicing[i - 1]! < 60 && wideVoicing[i]! - wideVoicing[i - 1]! <= 2) lowMud = true;
  }
  equal(lowMud, false, `wide-range voicing ${wideVoicing.join(',')} avoids <60 2nd clusters`);

  // Thinning dense 5-note Cmaj9 [60, 64, 67, 71, 74] drops 5th (67) and keeps guide tones 3rd (64) and 7th/9th (71, 74).
  const denseChannel: TrackChannel = {
    id: 'keys-dense',
    name: 'KEYS',
    instrumentId: 'rhodes',
    category: 'keys',
    role: 'keys',
    volume: 0.85,
    pan: 0,
    reverbSend: 0.3,
    sidechainAmount: 0.3,
    mute: false,
    solo: false,
    notes: Array.from({ length: 8 }, (_, idx) => ({
      id: `d-${idx}`,
      tick: idx * 480,
      pitch: [60, 64, 67, 71, 74],
      velocity: [0.95, 0.5, 0.9, 0.55, 0.52], // 5th has high velocity, yet guide tones must survive!
      durationTicks: 480,
    })),
    steps: [],
    loopTicks: 3840,
    instrumentSettings: { backend: 'sampled', voice: 'pad' },
    order: 0,
  };
  const twinChannel: TrackChannel = { ...denseChannel, id: 'keys-twin', order: 1 };
  const thinned = thinMaskedParts([denseChannel, twinChannel], 3840);
  const firstChord = thinned[0]!.notes[0]!.pitch;
  const firstPcs = new Set(firstChord.map((p) => ((p % 12) + 12) % 12));
  equal(firstChord.length, 3, 'dense chord thinned to 3 tones');
  ok(!firstPcs.has(7), '5th (G=7) is dropped first despite higher velocity');
  ok(firstPcs.has(4) && firstPcs.has(11), '3rd (E=4) and 7th (B=11) guide tones are preserved');
});

test('[EXPRESSIVE] varied cadences, call-and-response counter, transitions and section automation', () => {
  const call = { degrees: [0, 2, 4, 3], rhythms: [1, 2, 1, 2] };
  const cad1 = phraseMotif(call, 3).degrees;
  const cad2 = phraseMotif(call, 7).degrees;
  const cad3 = phraseMotif(call, 11).degrees;
  notEqual(cad1, cad2, 'phrase 1 and phrase 2 use different bar-4 cadences');
  notEqual(cad2, cad3, 'phrase 2 and phrase 3 use different bar-4 cadences');

  const compiled = compileSongScript({
    id: 'auto-test',
    title: 'AUTO & COUNTER',
    style: 'house',
    bpm: 124,
    meter: '4/4',
    key: 'A_minor',
    seed: 55,
    form: [
      { name: 'INTRO', bars: 4, energy: 0.45 },
      { name: 'BUILD', bars: 4, energy: 0.7 },
      { name: 'DROP', bars: 4, energy: 0.95 },
    ],
    parts: [
      { id: 'pad', role: 'pads', instrumentId: 'warm_pad', pattern: 'pad' },
      { id: 'counter', role: 'strings', instrumentId: 'cello', pattern: 'counter' },
      { id: 'lead', role: 'melody', instrumentId: 'violin', pattern: 'lead' },
    ],
  }).project;

  equal(compiled.master.transitions, true, 'compileSongScript enables transitions by default');
  ok(
    Boolean(compiled.automation && compiled.automation.filterHz.length === 12),
    'per-bar filterHz automation matches total bar count',
  );
  // Build section bars 4..7 should sweep filterHz upward into drop.
  const buildStart = compiled.automation!.filterHz[4]!;
  const buildEnd = compiled.automation!.filterHz[7]!;
  ok(buildEnd > buildStart, `build sweeps filterHz upward (${buildStart} -> ${buildEnd})`);

  const counter = compiled.tracks.find((c) => c.instrumentId === 'cello')!;
  const barTicks = ticksPerBar('4/4');
  const rhythmicCounter = counter.notes.filter((n) => n.durationTicks < barTicks * 0.6).length;
  ok(
    rhythmicCounter >= counter.notes.length * 0.7,
    `counter plays rhythmic call-and-response answers (${rhythmicCounter}/${counter.notes.length})`,
  );

  const composed = composeSong({ style: 'house', bars: 12, structure: ['intro', 'build', 'drop'], seed: 55 }).project;
  equal(composed.master.transitions, true, 'composeSong enables transitions by default');
  ok(
    Boolean(composed.automation && composed.automation.drive.length === 12),
    'composeSong populates ArrangementAutomation',
  );
});

void run();
