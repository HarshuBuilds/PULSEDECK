/**
 * PulseDeck — Standard MIDI File (Format 1, 960 PPQ) exporter.
 *
 * Adapted from Sudo Sequencer `midi.js` (`vlq`, `midiBytes`) and expanded for
 * PulseDeck's dual schema: exports both the 4-lane deck (`SongProject`) and
 * polyphonic `UniversalProject` dynamic channels, with tempo, meter, key
 * signature, section markers, GM program changes, swing and section casts.
 *
 * Pure TypeScript (no DOM, no AudioContext) so it runs identically in browser
 * downloads, headless CLI (`deck render --midi`), and MCP tools.
 */

import { getInstrument } from './instrumentCatalog';
import { DRUM_BANDS } from './voices/drums';
import { degreeToMidi, keyMode, keyRoot } from '../music/scales';
import { expandTrackerEvent, strumSecOf } from '../music/trackerExpression';
import { articulationShape } from '../music/articulation';
import { projectToLegacy } from '../state/migrations';
import {
  TRACK_IDS,
  trackLength,
  type ScaleMode,
  type ScaleRoot,
  type SongProject,
  type StepEvent,
  type TrackId,
} from '../types/studio';
import {
  DRUM_MIDI,
  TICKS_PER_QUARTER,
  TICKS_PER_STEP,
  channelLoopSteps,
  meterOf,
  stepsPerBar,
  ticksPerBar,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';

export const MIDI_PPQ = TICKS_PER_QUARTER;

interface RawMidiEvent {
  tick: number;
  order: number;
  bytes: number[];
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(Number.isFinite(value) ? value : 0, 0, 1);

function asciiBytes(text: string): number[] {
  return Array.from(text, (ch) => ch.charCodeAt(0) & 0x7f);
}

/** Variable-length quantity encoding for Standard MIDI delta times & lengths. */
export function encodeVlq(value: number): number[] {
  let n = Math.max(0, Math.round(value));
  const out = [n & 0x7f];
  while ((n >>= 7) > 0) {
    out.unshift((n & 0x7f) | 0x80);
  }
  return out;
}

function metaEvent(tick: number, type: number, data: number[]): RawMidiEvent {
  return {
    tick: Math.max(0, Math.round(tick)),
    order: 0,
    bytes: [0xff, type, ...encodeVlq(data.length), ...data],
  };
}

function encodeMidiTracks(tracks: RawMidiEvent[][], ppq = MIDI_PPQ): Uint8Array {
  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // header length = 6
    0x00, 0x01,             // format 1 (multi-track synchronous)
    (tracks.length >> 8) & 0xff,
    tracks.length & 0xff,
    (ppq >> 8) & 0xff,
    ppq & 0xff,
  ];

  const chunks: number[] = [...header];

  for (const rawEvents of tracks) {
    const events = [...rawEvents].sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = [];
    let lastTick = 0;

    for (const event of events) {
      const tick = Math.max(lastTick, Math.round(event.tick));
      body.push(...encodeVlq(tick - lastTick), ...event.bytes);
      lastTick = tick;
    }

    // End of Track meta event
    body.push(0x00, 0xff, 0x2f, 0x00);

    const len = body.length;
    chunks.push(
      0x4d, 0x54, 0x72, 0x6b, // MTrk
      (len >>> 24) & 0xff,
      (len >>> 16) & 0xff,
      (len >>> 8) & 0xff,
      len & 0xff,
      ...body,
    );
  }

  return new Uint8Array(chunks);
}

/** Map root + mode to MIDI Key Signature meta payload: [sf (-7..7), mi (0=maj,1=min)]. */
function midiKeySignature(root: ScaleRoot, mode: ScaleMode): [number, number] {
  const isMinor = mode !== 'major' && mode !== 'mixolydian';
  const majorSf: Record<ScaleRoot, number> = {
    C: 0, 'C#': -5, D: 2, 'D#': -3, E: 4, F: -1, 'F#': 6, G: 1, 'G#': -4, A: 3, 'A#': -2, B: 5,
  };
  const minorSf: Record<ScaleRoot, number> = {
    A: 0, 'A#': -5, B: 2, C: -3, 'C#': 4, D: -1, 'D#': 6, E: 1, F: -4, 'F#': 3, G: -2, 'G#': 5,
  };
  const sf = isMinor ? minorSf[root] : majorSf[root];
  return [(sf + 256) & 0xff, isMinor ? 1 : 0];
}

function swingTicksForStep(stepIndex: number, swing: number): number {
  const amount = clamp01(swing);
  if (amount === 0 || stepIndex % 2 === 0) return 0;
  return Math.round((TICKS_PER_STEP / 3) * amount);
}

/** The tracker columns a step or note can carry into the MIDI file. */
interface TrackerFields {
  microOffset?: number;
  probability?: number;
  ratchet?: number;
  ratchetSlope?: 'flat' | 'up' | 'down';
  strumMs?: number;
}

/**
 * v3.10 — expand the tracker columns into concrete MIDI hits with the same
 * `expandTrackerEvent()` the live rack and the WAV bounce use, so a laid-back
 * step, a probability and a ratchet land on the same beat in every output.
 */
function trackerHits(
  fields: TrackerFields,
  context: {
    trackId: string;
    stepInSong: number;
    barSteps: number;
    seed: number;
    groove: UniversalProject['musical']['grooveTemplate'] | null;
    humanize: number;
    stepSeconds: number;
    baseTick: number;
    performance?: 'legacy' | 'v2';
  },
): { tick: number; velocityScale: number }[] {
  const expanded = expandTrackerEvent(
    {
      microOffset: fields.microOffset,
      probability: fields.probability,
      ratchet: fields.ratchet,
      ratchetSlope: fields.ratchetSlope,
    },
    {
      songSeed: context.seed,
      barIndex: Math.floor(context.stepInSong / context.barSteps),
      stepInBar: context.stepInSong % context.barSteps,
      trackId: context.trackId,
      stepSeconds: context.stepSeconds,
      groove: context.groove ?? null,
      humanize: context.humanize,
      performance: context.performance,
    },
  );
  if (!expanded.fires) return [];

  const toTicks = (seconds: number): number =>
    Math.round((seconds / context.stepSeconds) * TICKS_PER_STEP);
  return expanded.triggers.map((trigger) => ({
    tick: context.baseTick + toTicks(trigger.timeOffsetSec),
    velocityScale: trigger.velocityScale,
  }));
}

/** Strum spacing between chord voices, in ticks. */
function strumTicks(strumMs: number | undefined, stepSeconds: number): number {
  return Math.round((strumSecOf(strumMs) / stepSeconds) * TICKS_PER_STEP);
}

function pushNote(
  track: RawMidiEvent[],
  channel: number,
  pitch: number,
  velocity01: number,
  startTick: number,
  durationTicks: number,
): void {
  const note = clamp(Math.round(pitch), 0, 127);
  const vel = clamp(Math.round(clamp01(velocity01) * 127), 1, 127);
  const start = Math.max(0, Math.round(startTick));
  const end = Math.max(start + 1, Math.round(startTick + Math.max(12, durationTicks)));

  track.push(
    { tick: start, order: 3, bytes: [0x90 | (channel & 0x0f), note, vel] },
    { tick: end, order: 1, bytes: [0x80 | (channel & 0x0f), note, 0] },
  );
}

function stepsUntilNextHit(pattern: StepEvent[], currentStep: number, length: number): number {
  for (let offset = 1; offset <= length; offset += 1) {
    if (pattern[(currentStep + offset) % length]?.active) return offset;
  }
  return 4;
}

function legacyDrumMidiPitch(event: StepEvent): number {
  if (event.velocity > DRUM_BANDS.clapMax) return DRUM_MIDI.kick;
  if (event.velocity >= DRUM_BANDS.hatMax) return 39; // Hand Clap (GM 39)
  return event.accent ? DRUM_MIDI.openHat : DRUM_MIDI.closedHat;
}

const LEGACY_GM_PROGRAM: Record<Exclude<TrackId, 'drums'>, { name: string; program: number }> = {
  bass808: { name: 'Titan 808', program: 38 }, // Synth Bass 1
  hook: { name: 'Lead Hook', program: 80 },    // Lead 1 (square)
  pad: { name: 'Atmos Pad', program: 89 },     // Pad 2 (warm)
};

export interface MidiExportOptions {
  /** Optional explicit 4-lane deck state (otherwise projected from universal). */
  legacy?: SongProject;
}

/**
 * Export a PulseDeck song (`UniversalProject`, optionally paired with live
 * 4-lane `SongProject` state) to a Format 1 Standard MIDI byte array.
 */
export function exportProjectToMidi(
  universal: UniversalProject,
  options: MidiExportOptions = {},
): Uint8Array {
  const legacy = options.legacy ?? projectToLegacy(universal);
  const bpm = clamp(Math.round(universal.musical.bpm || legacy.bpm || 120), 20, 300);
  const meter = meterOf(universal.musical.timeSignature);
  const barTicks = ticksPerBar(universal.musical.timeSignature);
  const barSteps = stepsPerBar(universal.musical.timeSignature);
  const swing = universal.musical.swing ?? legacy.swing ?? 0;
  // Tracker expression context, identical to the live rack and the WAV bounce.
  const groove = universal.musical.grooveTemplate ?? null;
  const humanize = clamp01(universal.musical.humanize ?? 0);
  const performance = universal.performance ?? legacy.performance ?? 'legacy';
  const seed = Math.max(1, Math.round(universal.variationSeed ?? 1));
  const stepSeconds = 60 / bpm / (TICKS_PER_QUARTER / TICKS_PER_STEP);

  const tempoUs = Math.round(60_000_000 / bpm);
  const denomPow = Math.max(0, Math.round(Math.log2(Math.max(1, meter.denominator))));
  const [sf, mi] = midiKeySignature(keyRoot(universal.musical.scale), keyMode(universal.musical.scale));

  // Track 0: Conductor (title, tempo, time sig, key sig, section markers)
  const conductor: RawMidiEvent[] = [
    metaEvent(0, 0x03, asciiBytes(universal.title || legacy.title || 'PULSEDECK')),
    metaEvent(0, 0x51, [(tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff]),
    metaEvent(0, 0x58, [meter.numerator & 0xff, denomPow & 0xff, 24, 8]),
    metaEvent(0, 0x59, [sf, mi]),
  ];

  let barCursor = 0;
  for (const section of universal.sections) {
    conductor.push(metaEvent(barCursor * barTicks, 0x06, asciiBytes(section.name)));
    barCursor += section.bars;
  }

  const tracks: RawMidiEvent[][] = [conductor];
  let nextMelodicChannel = 0;
  const allocChannel = (isDrums: boolean): number => {
    if (isDrums) return 9;
    if (nextMelodicChannel === 9) nextMelodicChannel = 10;
    const ch = nextMelodicChannel % 16;
    nextMelodicChannel = (nextMelodicChannel + 1) % 16;
    if (ch === 9) return allocChannel(false);
    return ch;
  };

  // 1. Legacy 4 lanes (whenever they carry active steps)
  for (const trackId of TRACK_IDS) {
    const pattern = legacy.tracks[trackId];
    const hasHits = pattern.some((event) => event.active && event.velocity > 0);
    if (!hasHits) continue;

    const isDrums = trackId === 'drums';
    const midiCh = allocChannel(isDrums);
    const meta = isDrums ? { name: 'Deck Drums', program: -1 } : LEGACY_GM_PROGRAM[trackId];
    const evs: RawMidiEvent[] = [metaEvent(0, 0x03, asciiBytes(meta.name))];
    if (meta.program >= 0) {
      evs.push({ tick: 0, order: 1, bytes: [0xc0 | midiCh, meta.program & 0x7f] });
    }

    const length = Math.max(1, trackLength(legacy, trackId));
    let sectionBarOffset = 0;

    for (const section of legacy.sections) {
      const audible = section.activeTracks.includes(trackId);
      if (audible) {
        for (let bar = 0; bar < section.bars; bar += 1) {
          const barStartTick = (sectionBarOffset + bar) * barTicks;
          for (let stepInBar = 0; stepInBar < barSteps; stepInBar += 1) {
            const stepIndex = stepInBar % length;
            const event = pattern[stepIndex];
            if (!event?.active) continue;

            const startTick = barStartTick + stepInBar * TICKS_PER_STEP + swingTicksForStep(stepInBar, swing);
            const hits = trackerHits(event, {
              trackId,
              stepInSong: Math.round(barStartTick / TICKS_PER_STEP) + stepInBar,
              barSteps,
              seed,
              groove,
              humanize,
              stepSeconds,
              baseTick: startTick,
              performance,
            });
            if (hits.length === 0) continue;
            // A ratchet hit only sounds while its own sub-step lasts.
            const ratchetGate =
              hits.length > 1 ? Math.max(12, Math.round((TICKS_PER_STEP / hits.length) * 0.8)) : 0;

            if (isDrums) {
              for (const hit of hits) {
                pushNote(
                  evs,
                  midiCh,
                  legacyDrumMidiPitch(event),
                  event.velocity * hit.velocityScale,
                  hit.tick,
                  ratchetGate || Math.round(TICKS_PER_STEP * 0.5),
                );
              }
            } else if (trackId === 'bass808') {
              const gateSteps = Math.max(1, event.length ?? 1);
              const midi = degreeToMidi(legacy.scale, event.degree ?? 0);
              const duration = ratchetGate || gateSteps * TICKS_PER_STEP * 0.92;
              for (const hit of hits) {
                pushNote(evs, midiCh, midi, event.velocity * hit.velocityScale, hit.tick, duration);
              }
            } else if (trackId === 'hook') {
              const midi = degreeToMidi(legacy.scale, event.degree ?? 7);
              const duration = ratchetGate || Math.round(TICKS_PER_STEP * 0.9);
              for (const hit of hits) {
                pushNote(evs, midiCh, midi, event.velocity * hit.velocityScale, hit.tick, duration);
              }
            } else {
              const holdSteps = stepsUntilNextHit(pattern, stepIndex, length);
              const rootDegree = event.degree ?? 0;
              const voices = event.accent ? 4 : 3;
              const duration = ratchetGate || holdSteps * TICKS_PER_STEP * 0.95;
              const strum = strumTicks(event.strumMs, stepSeconds);
              for (const hit of hits) {
                for (let v = 0; v < voices; v += 1) {
                  const midi = degreeToMidi(legacy.scale, rootDegree + v * 2);
                  pushNote(
                    evs,
                    midiCh,
                    midi,
                    event.velocity * 0.85 * hit.velocityScale,
                    hit.tick + v * strum,
                    duration,
                  );
                }
              }
            }
          }
        }
      }
      sectionBarOffset += section.bars;
    }

    if (evs.length > 2 || (isDrums && evs.length > 1)) {
      tracks.push(evs);
    }
  }

  // 2. Dynamic TrackChannels (Schema 2 polyphonic tracks)
  const dynamicTracks: TrackChannel[] = universal.tracks
    .filter((channel) => !channel.legacyTrackId && channel.notes.length > 0)
    .sort((a, b) => a.order - b.order);

  const anySolo = dynamicTracks.some((channel) => channel.solo);

  for (const channel of dynamicTracks) {
    if (channel.mute || (anySolo && !channel.solo)) continue;

    const isDrums = channel.role === 'drums' || channel.category === 'drums';
    const midiCh = allocChannel(isDrums);
    const inst = getInstrument(channel.instrumentId);
    const program = !isDrums ? (inst?.gmProgram ?? 0) : -1;

    const evs: RawMidiEvent[] = [metaEvent(0, 0x03, asciiBytes(channel.name || inst?.name || channel.instrumentId))];
    if (program >= 0) {
      evs.push({ tick: 0, order: 1, bytes: [0xc0 | midiCh, program & 0x7f] });
    }
    const ccVol = clamp(Math.round((channel.volume / 1.5) * 127), 0, 127);
    const ccPan = clamp(Math.round(((channel.pan + 1) / 2) * 127), 0, 127);
    evs.push(
      { tick: 0, order: 2, bytes: [0xb0 | midiCh, 7, ccVol] },
      { tick: 0, order: 2, bytes: [0xb0 | midiCh, 10, ccPan] },
    );

    const loopTicks = Math.max(TICKS_PER_STEP, Math.round(channelLoopSteps(channel) * TICKS_PER_STEP));
    const totalSongTicks = barCursor * barTicks;
    const passes = Math.max(1, Math.ceil(totalSongTicks / loopTicks));

    // Precompute section tick ranges for fast cast checks
    const sectionRanges: Array<{ start: number; end: number; audible: boolean }> = [];
    let cursor = 0;
    for (const section of universal.sections) {
      const len = section.bars * barTicks;
      sectionRanges.push({
        start: cursor,
        end: cursor + len,
        audible: section.activeTrackIds.includes(channel.id),
      });
      cursor += len;
    }

    for (let pass = 0; pass < passes; pass += 1) {
      const offset = pass * loopTicks;
      for (const note of channel.notes) {
        const rawTick = note.tick + offset;
        if (rawTick < 0 || rawTick >= totalSongTicks) continue;

        const sec = sectionRanges.find((range) => rawTick >= range.start && rawTick < range.end);
        if (sec && !sec.audible) continue;

        const stepInSong = Math.floor(rawTick / TICKS_PER_STEP);
        const startTick = rawTick + swingTicksForStep(stepInSong, swing);
        const hits = trackerHits(note.expression ?? {}, {
          trackId: channel.id,
          stepInSong,
          barSteps,
          seed,
          groove,
          humanize,
          stepSeconds,
          baseTick: startTick,
          performance,
        });
        if (hits.length === 0) continue;

        const dur =
          hits.length > 1
            ? Math.max(12, Math.round((TICKS_PER_STEP / hits.length) * 0.8))
            : Math.max(Math.round(TICKS_PER_STEP * 0.5), note.durationTicks);
        const strum = strumTicks(note.expression?.strumMs, stepSeconds);
        const shape = articulationShape(note.expression?.articulation);
        const shapedDur = Math.max(12, Math.round(dur * shape.durationScale));

        for (const hit of hits) {
          note.pitch.forEach((pitch, idx) => {
            const vel =
              (note.velocity[idx] ?? note.velocity[0] ?? 0.8) *
              hit.velocityScale *
              shape.velocityScale;
            pushNote(evs, midiCh, pitch, vel, hit.tick + idx * strum, shapedDur);
          });
        }
      }
    }

    tracks.push(evs);
  }

  return encodeMidiTracks(tracks, MIDI_PPQ);
}

/** Wrap MIDI bytes into a browser-downloadable Blob. */
export function midiBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'audio/midi' });
}
