/**
 * PulseDeck — high-frequency playhead hook + pure lane-activity helper.
 *
 * Components that render per-16th-note playheads (`VisualStage`,
 * `ArrangementTimeline`, `TrackMixer`, `MasterOutput`, `StudioFooter`,
 * `PracticeTools`, `PianoRoll`, `Bass808Editor`) subscribe here so the top-level
 * `App` shell does not re-render 8–12 times per second during playback.
 */

import { useEffect, useState } from 'react';
import type { AudioEngine, EngineSnapshot, TrackMix } from '../audio/AudioEngine';
import { TRACK_IDS, trackLength, type SongProject, type TrackId } from '../types/studio';

export interface EnginePlayhead {
  playing: boolean;
  step: number;
  bar: number;
  sectionIndex: number;
  sectionName: string;
  sectionBars: number;
  totalBars: number;
  bpm: number;
  stepsPerBar: number;
}

export function pickPlayhead(snapshot: EngineSnapshot): EnginePlayhead {
  return {
    playing: snapshot.playing,
    step: snapshot.step,
    bar: snapshot.bar,
    sectionIndex: snapshot.sectionIndex,
    sectionName: snapshot.sectionName,
    sectionBars: snapshot.sectionBars,
    totalBars: snapshot.totalBars,
    bpm: snapshot.bpm,
    stepsPerBar: snapshot.stepsPerBar,
  };
}

export function playheadEquals(a: EnginePlayhead, b: EnginePlayhead): boolean {
  return (
    a.playing === b.playing &&
    a.step === b.step &&
    a.bar === b.bar &&
    a.sectionIndex === b.sectionIndex &&
    a.sectionName === b.sectionName &&
    a.sectionBars === b.sectionBars &&
    a.totalBars === b.totalBars &&
    a.bpm === b.bpm &&
    a.stepsPerBar === b.stepsPerBar
  );
}

/**
 * Pure helper computing audible lane LEDs + kick/note hits for a given step.
 * Shared between `useStudioDeck` and `VisualStage`.
 */
export function computeLaneActivity(
  project: SongProject,
  trackMix: TrackMix,
  step: number,
  sectionIndex: number,
  playing: boolean,
): {
  laneActivity: Record<TrackId, boolean>;
  kickNow: boolean;
  noteNow: boolean;
} {
  const activeSection = project.sections[sectionIndex] ?? project.sections[0];
  const anySolo = TRACK_IDS.some((trackId) => trackMix[trackId].soloed);
  const laneAudible = (trackId: TrackId): boolean =>
    Boolean(activeSection?.activeTracks.includes(trackId)) &&
    !trackMix[trackId].muted &&
    (!anySolo || trackMix[trackId].soloed);
  const playedStep = (trackId: TrackId) => step % trackLength(project, trackId);

  const active = playing && step >= 0;
  const laneActivity: Record<TrackId, boolean> = {
    drums:
      active &&
      laneAudible('drums') &&
      (project.tracks.drums[playedStep('drums')]?.velocity ?? 0) > 0,
    bass808:
      active &&
      laneAudible('bass808') &&
      Boolean(project.tracks.bass808[playedStep('bass808')]?.active),
    hook:
      active &&
      laneAudible('hook') &&
      Boolean(project.tracks.hook[playedStep('hook')]?.active),
    pad:
      active &&
      laneAudible('pad') &&
      Boolean(project.tracks.pad[playedStep('pad')]?.active),
  };

  const kickNow =
    active &&
    laneAudible('drums') &&
    (project.tracks.drums[playedStep('drums')]?.velocity ?? 0) > 0.75;
  const noteNow = laneActivity.bass808 || laneActivity.hook || laneActivity.pad;

  return { laneActivity, kickNow, noteNow };
}

export function useEnginePlayhead(engine: AudioEngine): EnginePlayhead;
export function useEnginePlayhead(engine?: AudioEngine | null): EnginePlayhead | null;
export function useEnginePlayhead(engine?: AudioEngine | null): EnginePlayhead | null {
  const [playhead, setPlayhead] = useState<EnginePlayhead | null>(() =>
    engine ? pickPlayhead(engine.getSnapshot()) : null,
  );

  useEffect(() => {
    if (!engine) {
      setPlayhead(null);
      return;
    }
    setPlayhead((current) => {
      const next = pickPlayhead(engine.getSnapshot());
      return current && playheadEquals(current, next) ? current : next;
    });
    return engine.subscribe((snapshot) => {
      const next = pickPlayhead(snapshot);
      setPlayhead((current) => (current && playheadEquals(current, next) ? current : next));
    });
  }, [engine]);

  return playhead;
}
