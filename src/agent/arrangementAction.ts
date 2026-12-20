/**
 * PulseDeck v3.18 — validated arrangement variation applier.
 *
 * Shared by the browser dispatcher (`useStudioDeck.ts`) and the headless agent
 * session (`session.ts`) so `develop_section` and `add_response` behave
 * identically in the studio, the bridge, the CLI and MCP.
 */

import {
  answerPhrase,
  varyBassline,
  varyDrums,
  varyLane,
  type SectionVariation,
} from '../music/arrangement';
import { getInstrument } from '../audio/instrumentCatalog';
import { ticksPerBar, type NoteEvent, type UniversalProject } from '../types/universal';

export interface SectionVariationSpec {
  sectionIndex: number;
  variation: SectionVariation;
  trackId?: string;
}

export interface SectionVariationResult {
  project: UniversalProject;
  sectionIndex: number;
  variation: SectionVariation;
  /** Number of channels actually transformed. */
  channels: number;
  /** Number of notes written back into the section. */
  notesChanged: number;
}

/**
 * Transform the notes of one section on every cast channel (or only `trackId`).
 * Notes outside the section are preserved; pitch stays inside instrument range
 * and the function never mutates the input document.
 */
export function applySectionVariation(
  project: UniversalProject,
  spec: SectionVariationSpec,
): SectionVariationResult {
  if (!Number.isFinite(spec.sectionIndex) || spec.sectionIndex < 0) {
    throw new Error('sectionIndex must be ≥ 0.');
  }
  const index = Math.floor(spec.sectionIndex);
  if (index >= project.sections.length) {
    throw new Error(
      `No section ${index}; the project has ${project.sections.length} section(s).`,
    );
  }
  const section = project.sections[index]!;
  const barTicks = ticksPerBar(project.musical.timeSignature);
  let startBar = 0;
  for (let cursor = 0; cursor < index; cursor += 1) {
    startBar += project.sections[cursor]!.bars;
  }
  const startTick = startBar * barTicks;
  const endTick = startTick + section.bars * barTicks;
  let prevStart = 0;
  let prevEnd = 0;
  if (index > 0) {
    const previous = project.sections[index - 1]!;
    prevEnd = startBar * barTicks;
    prevStart = prevEnd - previous.bars * barTicks;
  }
  const variation = spec.variation;
  const cast = new Set(section.activeTrackIds);

  let channels = 0;
  let notesChanged = 0;
  const tracks = project.tracks.map((channel) => {
    if (spec.trackId && channel.id !== spec.trackId) return channel;
    if (cast.size > 0 && !cast.has(channel.id)) return channel;
    const inside = channel.notes.filter((note) => note.tick >= startTick && note.tick < endTick);
    if (inside.length === 0 || variation === 'repeat') return channel;

    const instrument = getInstrument(channel.instrumentId);
    const isDrums = channel.role === 'drums' || channel.role === 'percussion';
    const isBass = channel.role === 'bass';
    const options = {
      scale: project.musical.scale,
      barTicks,
      startTick,
      spanTicks: Math.max(barTicks, endTick - startTick),
      range: instrument?.noteRange,
      idPrefix: `agent-var-${channel.id}-${index}`,
    };

    let transformed: NoteEvent[];
    if (variation === 'answer') {
      const previous = channel.notes
        .filter((note) => prevEnd > prevStart && note.tick >= prevStart && note.tick < prevEnd)
        .map((note) => ({ ...note, tick: note.tick - prevStart + startTick }));
      const source = previous.length > 0 ? previous : inside;
      transformed = isDrums
        ? varyDrums(source, { ...options, degreeShift: 1 })
        : isBass
          ? varyBassline(source, { ...options, degreeShift: 1 })
          : answerPhrase(source, { ...options, degreeShift: 1 });
    } else if (isDrums) {
      transformed = varyDrums(inside, options);
    } else if (isBass && variation !== 'thin') {
      transformed = varyBassline(inside, { ...options, degreeShift: 2 });
    } else {
      transformed = varyLane(inside, variation, options);
    }

    const kept = channel.notes.filter((note) => note.tick < startTick || note.tick >= endTick);
    channels += 1;
    notesChanged += transformed.length;
    return {
      ...channel,
      notes: [...kept, ...transformed].sort((a, b) => a.tick - b.tick),
    };
  });

  return {
    project: {
      ...project,
      tracks,
      metadata: { ...project.metadata, updatedAt: Date.now() },
    },
    sectionIndex: index,
    variation,
    channels,
    notesChanged,
  };
}
