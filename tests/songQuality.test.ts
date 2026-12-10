/**
 * v3.8 / v3.9 — musicality, instrumentation and prompt checks.
 *
 * Voice leading, motif development, non-destructive masking repair, semantic
 * instrument search, multi-instrument prompt casting and iterative edits.
 */

import { composeSong } from '../src/music/composer';
import { buildChord, voiceLeadChord } from '../src/music/theory';
import { createMotif, developMotif, motifPlan, phrasePlan } from '../src/music/melody/phrase';
import { refineComposedProject, thinMaskedParts } from '../src/music/patternSearch';
import { searchInstruments } from '../src/audio/instrumentCatalog';
import {
  applyPromptEdits,
  briefFromPrompt,
  isEditPrompt,
  parsePromptInstruments,
} from '../src/music/promptComposer';
import { createPreferences, rememberInstrument } from '../src/dna/adaptivePreferences';
import { ticksPerBar } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

const movement = (a: number[], b: number[]): number =>
  a.reduce((total, note) => total + Math.min(...b.map((other) => Math.abs(note - other))), 0);

test('[V3.8] voiceLeadChord chooses a close inversion inside the range', () => {
  const previous = buildChord(60, 'major'); // C E G
  const target = [5, 9, 0]; // F A C pitch classes
  const voiced = voiceLeadChord(previous, target, [48, 84]);

  equal(
    voiced.map((note) => ((note % 12) + 12) % 12).sort((a, b) => a - b),
    [0, 5, 9],
    'the voicing keeps every pitch class',
  );
  ok(voiced.every((note) => note >= 48 && note <= 84), 'the voicing stays inside the range');
  ok(
    [...voiced].sort((a, b) => a - b).join(',') === voiced.join(','),
    'the voicing is ordered low to high',
  );
  const rootPosition = [53, 57, 60];
  ok(
    movement(previous, voiced) <= movement(previous, rootPosition),
    `voice leading (${movement(previous, voiced)}) beats root position (${movement(previous, rootPosition)})`,
  );
});

test('[V3.8] motifs are deterministic and develop by sequence, inversion and lift', () => {
  const motif = createMotif(41, { length: 5 });
  equal(createMotif(41, { length: 5 }).degrees, motif.degrees, 'the seed motif is deterministic');
  equal(motif.degrees.length, motif.rhythms.length, 'each degree carries one rhythm');

  const sequence = developMotif(motif, 'sequence', 1);
  equal(
    sequence.degrees,
    motif.degrees.map((degree) => degree + 1),
    'sequence moves the motif one step',
  );
  const inversion = developMotif(motif, 'invert');
  const anchor = motif.degrees[0]!;
  equal(
    inversion.degrees,
    motif.degrees.map((degree) => anchor - (degree - anchor)),
    'inversion mirrors around the first note',
  );
  const lift = developMotif(motif, 'octave_lift');
  equal(lift.degrees[0], motif.degrees[0]! + 7, 'octave lift adds seven degrees');
  equal(developMotif(motif, 'rhythmic_var', 1).rhythms.length, motif.rhythms.length, 'rhythm variation keeps the note count');

  const plan = motifPlan(5, 9);
  equal(plan.length, 5, 'every section gets a development step');
  equal(plan[0], 'repeat', 'the first section states the motif');
  equal(plan[4], 'repeat', 'the last section returns home');
  ok(phrasePlan(8, 1).every((bar) => bar.weight >= 0 && bar.weight <= 1), 'phrase weights stay normalised');
});

test('[V3.8] the masking pass never deletes melody and separates inner parts', () => {
  const composed = composeSong({ style: 'rock', bars: 16, seed: 2024 });
  const barTicks = ticksPerBar(composed.project.musical.timeSignature);
  const refined = thinMaskedParts(composed.project.tracks, barTicks);
  const melody = composed.project.tracks.filter((channel) => channel.role === 'melody');

  for (const lead of melody) {
    const next = refined.find((channel) => channel.id === lead.id);
    equal(next?.notes.length, lead.notes.length, 'melody notes are never thinned');
  }
  for (const channel of refined) {
    ok(channel.pan >= -1 && channel.pan <= 1, 'pan stays legal');
    if (channel.strip?.hpfHz) ok(channel.strip.hpfHz <= 1200, 'the high-pass stays gentle');
  }

  const again = refineComposedProject(composed.project, 'rock_band', 2024);
  equal(again.tracks.length, composed.project.tracks.length, 'refinement keeps every part');
});

test('[V3.9] semantic search finds aliases, tags and genres, ranked', () => {
  const fiddle = searchInstruments('fiddle');
  ok(fiddle.some((instrument) => instrument.instrumentId === 'violin'), '"fiddle" finds the violin');

  const rhodes = searchInstruments('warm rhodes');
  ok(rhodes[0]?.instrumentId === 'rhodes', `"warm rhodes" ranks rhodes first (${rhodes[0]?.instrumentId})`);

  const sub = searchInstruments('sub');
  ok(sub.some((instrument) => instrument.instrumentId === 'titan_808'), '"sub" finds the 808');

  const drums = searchInstruments('drums', { role: 'drums' });
  ok(drums.length > 0 && drums.every((instrument) => instrument.role === 'drums'), 'role filters apply');

  equal(searchInstruments('zzzz-nothing').length, 0, 'an impossible query returns nothing');
});

test('[V3.9] a prompt casts several instruments into their tracks', () => {
  const parsed = parsePromptInstruments('warm lofi with rhodes, upright bass, and flute lead');
  equal(parsed.lead, 'flute', 'the instrument next to "lead" is the lead');
  ok(parsed.extraInstruments.includes('rhodes'), 'rhodes is cast as an extra track');
  ok(parsed.extraInstruments.includes('upright_bass'), 'upright bass is cast as an extra track');

  const without = parsePromptInstruments('warm lofi with rhodes without cello');
  ok(without.excludeInstruments.includes('cello'), '"without cello" excludes the cello');
  ok(!without.extraInstruments.includes('cello'), 'an excluded instrument is not cast');

  const brief = briefFromPrompt('dark phonk with cello and trumpet lead');
  const lead = brief.lead && typeof brief.lead === 'object' ? brief.lead.instrumentId : undefined;
  equal(lead, 'trumpet', 'the parsed lead reaches the brief');
  ok((brief.instruments ?? []).includes('cello'), 'extra instruments reach the brief');

  const prefs = rememberInstrument(createPreferences(1), 'rhodes');
  const taste = briefFromPrompt('calm 80 bpm 8 bars', {}, prefs);
  ok((taste.instruments ?? []).includes('rhodes'), 'taste memory breaks a tie the prompt left open');
});

test('[V3.8] a prompt edit changes the open song instead of replacing it', () => {
  const base = composeSong({
    style: 'lofi',
    bars: 8,
    structure: ['intro', 'theme', 'outro'],
    seed: 77,
  }).project;
  ok(isEditPrompt('make it faster and darker'), 'edit intent is recognised');
  ok(!isEditPrompt('dark phonk 140 bpm 24 bars'), 'a fresh brief is not an edit');

  const faster = applyPromptEdits('make it faster and darker', base);
  ok(Boolean(faster), 'the edit applies');
  equal(faster!.project.musical.bpm, Math.min(200, base.musical.bpm + 8), 'faster raises the tempo');
  ok(faster!.project.master.filterHz < base.master.filterHz, 'darker lowers the master filter');
  equal(faster!.project.title, base.title, 'the song title is preserved');

  const added = applyPromptEdits('add cello', base);
  ok(Boolean(added), 'add is an edit');
  ok(added!.project.tracks.some((channel) => channel.instrumentId === 'cello'), 'the cello becomes a track');

  const swapped = applyPromptEdits('swap lead to warm rhodes', base);
  ok(Boolean(swapped), 'swap is an edit');
  ok(
    swapped!.project.tracks.some((channel) => channel.role === 'melody' && channel.instrumentId === 'rhodes'),
    'the lead voice changed to rhodes',
  );

  const dropped = applyPromptEdits('drop drums in the intro', base);
  ok(Boolean(dropped), 'a section edit applies');
  const intro = dropped!.project.sections.find((section) => section.name.toLowerCase().includes('intro'));
  if (intro) {
    ok(
      intro.activeTrackIds.every((id) => {
        const channel = dropped!.project.tracks.find((track) => track.id === id);
        return channel ? channel.role !== 'drums' && channel.category !== 'drums' : true;
      }),
      'no drum channel is active in the intro',
    );
  }
});

void run();
