import { composeSong } from '../src/music/composer';
import { colourChord, getProgression } from '../src/music/harmony/progressions';
import { phraseMotif } from '../src/music/melody/phrase';
import { voiceLeadChord } from '../src/music/voiceLeading';
import { TICKS_PER_STEP as step } from '../src/types/universal';
import { equal, notEqual, ok, run, test } from './harness';

const brief = { bars: 8, structure: ['intro', 'verse', 'bridge', 'ending'], seed: 42 };

test('kit turnarounds follow the cast and stay on the last beat in 3/4', () => {
  const fills = (style: string, bars = 8) => {
    const { project } = composeSong({ ...brief, style, bars, timeSignature: '3/4' });
    return project.tracks.flatMap(t => t.notes).filter(n => n.id.startsWith('fill-'));
  };
  const trap = fills('trap');
  ok(trap.length > 0 && trap.every(n => n.tick >= 44 * step && n.tick % (24 * step) >= 20 * step),
    'no fills during the silent intro or before the last beat');
  const ending = (style: string) => fills(style).filter(n => n.tick >= 92 * step).map(n => n.pitch);
  notEqual(ending('trap'), ending('jazz'), 'hat rolls and brush answers differ');
  equal(fills('trap', 4), [], 'single bars keep their original groove');
});

test('bass locks to performed kicks, jumps and approaches without overlapping', () => {
  const { project } = composeSong({ ...brief, style: 'trap' });
  const bass = project.tracks.find(t => !t.legacyTrackId && t.role === 'bass')!.notes;
  const kicks = project.tracks.filter(t => t.role === 'drums').flatMap(t => t.notes)
    .filter(n => n.pitch[0] === 36 && Math.round(n.tick / step) % 4 !== 0);
  ok(kicks.some(k => bass.some(b => b.tick === k.tick)), 'syncopated attack matches actual kick');
  ok(bass.every((n, i) => !i || bass[i - 1]!.tick + bass[i - 1]!.durationTicks <= n.tick), 'monophonic');
  ok(bass.every(n => n.durationTicks >= step), 'humanization leaves a playable gate');
  const jumps = bass.slice(1).map((n, i) => n.pitch[0]! - bass[i]!.pitch[0]!);
  ok(jumps.includes(7) && jumps.includes(12), 'fifths and octaves');
  ok(bass.some((n, i) => Math.round(n.tick / step) % 16 === 15 && [1, 2].includes(jumps[i]!)), 'pickup resolves upward');
});

test('jazz ninths survive voice leading; suspensions replace thirds', () => {
  const { project } = composeSong({ ...brief, style: 'jazz' });
  const chords = project.tracks.find(t => t.instrumentId === 'rhodes')!.notes;
  ok(chords.some(n => n.pitch.length === 5 && n.velocity.length === 5), 'voiced ninth');
  ok(chords.some(n => n.pitch.length === 4), 'seventh');
  const pop = getProgression('pop_axis');
  equal(colourChord([60, 64, 67], pop, 1, () => true), [60, 62, 67], 'sus2');
  equal(colourChord([60, 64, 67], pop, 3, () => true), [60, 65, 67], 'sus4');
  equal(voiceLeadChord(null, [0, 4, 7, 11, 2], [59, 67]), [59, 60, 62, 64, 67], 'compact inversion');
});

test('answers invert the call, widen gates and return to the anchor', () => {
  const call = { degrees: [2, 3, 5, 4], rhythms: [1, 2, 1, 2] };
  const answer = phraseMotif(call, 1);
  equal(answer.degrees, [2, 1, -1, 0], 'contrary motion');
  notEqual(answer.rhythms, call.rhythms, 'rhythmic variation');
  equal(phraseMotif(call, 3).degrees.at(-1), 2, 'cadence');
  notEqual(phraseMotif(call, 4).degrees, call.degrees, 'next phrase evolves');
});

void run();
