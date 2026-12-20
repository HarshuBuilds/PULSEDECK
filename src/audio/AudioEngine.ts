/**
 * PulseDeck audio engine (v0.2).
 *
 *   lookahead scheduler (25 ms timer, 100 ms horizon)
 *      ├── drums ─────────────────────────────┐
 *      ├── bass808 → Titan808 (drive + 850 LPF) ─→ sidechainGain ─┤
 *      ├── hook    → MetallicHook ─────────────→ sidechainGain ─┤
 *      └── pad     → AtmosPad ────────────────→ sidechainGain ─┤
 *                                                              ▼
 *        master tape bus: warm soft-clip → DJ low-pass → limiter → analyser → out
 *
 * Everything is scheduled against `AudioContext.currentTime`, so UI work can
 * never make the groove stutter. Macros are live: tempo, swing, 808 drive,
 * sidechain depth and the master filter all update while the transport runs.
 *
 * Cut and drive have two writers — section automation and the user's knobs —
 * so they carry explicit ownership. A library card's targets sweep the bus on
 * entry; the moment a knob is moved it owns that macro, automation stops
 * writing it, and the rack reads the effective value from the snapshot.
 * `releaseAutomation()` hands the knob back. Loading a deck resets ownership.
 *
 * Snapshots are built from the last step that actually became audible — the
 * `playhead` cursor — never from the look-ahead scheduler cursor, so the rack
 * can never show the next block before its audio starts.
 */

import { hitSfxFor } from '../game/rhythmChart';
import { getSwingOffsetSec, stepDurationSec } from '../music/groove';
import { degreeToHz } from '../music/scales';
import {
  TRACK_IDS,
  trackLength,
  type PersonaId,
  type ScaleName,
  type SongProject,
  type SongSection,
  type StepEvent,
  type TrackId,
} from '../types/studio';
import type { HookVoice } from './voices/metallicHook';
import { DEFAULT_TITAN_PARAMS, type Titan808Params } from './voices/titan808';
import { LegacyLaneUnit } from './legacyLanes';
import {
  stepsPerBar as stepsInMeter,
  type AcousticSpace,
  type ArrangementAutomation,
  hasActiveMasterFx,
  normalizeFxRack,
  type ChannelBackend,
  type ChannelStrip,
  type MasterFxRack,
  type TimeSignature,
  type TrackChannel,
} from '../types/universal';
import {
  channelSwellAt,
  driveAt,
  filterHzAt,
  lastAutomationBar,
  masterDriveGain,
  normalizeAutomation,
} from './automation';
import { LEGACY_CHANNEL_IDS } from '../state/migrations';
import { ChannelRack } from './channelRack';
import { buildPingPongDelayBus, computeSidechainReleaseSec, type PingPongDelayBus } from './fxBuses';
import { buildSoftCeilingLimiter, prepareLimiterWorklet } from './limiter';
import { applyMasterGlue, buildMasterConditioning, type MasterConditioning } from './masterBus';
import { buildMasterFxChain, type MasterFxChain } from './masterFx';
import { buildReverbBus, createVelvetReverbImpulse, type ReverbBus } from './reverbImpulse';
import { ChannelInstrument } from './HybridVoiceManager';
import { SmplrLoader, type SampleLoadState } from './smplrLoader';
import { channelDefaultsFor, getInstrument } from './instrumentCatalog';
import { analyserRmsDb, shortTermLufs } from './loudness';
import { WorkerTicker } from './workerTicker';
import {
  planBarTransition,
  resolveDrumStepWithFill,
  triggerCrash,
  triggerDownlift,
  triggerImpact,
  triggerRiser,
} from './voices/transitions';

const LOOKAHEAD_SEC = 0.1;
const LOOKAHEAD_HIDDEN_SEC = 2.5;
const SCHEDULER_INTERVAL_MS = 25;
const STEPS_PER_BAR = 16;
const DEFAULT_PAD_HOLD_STEPS = 4;

/** v0.5 — the Warm Sampler skin runs a quiet vinyl bed under the beat. */
const CRACKLE_LEVEL = 0.11;
const CRACKLE_SECONDS = 2;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clamp01 = (value: number): number => clamp(value, 0, 1);

export const HOOK_VOICE_BY_PERSONA: Record<PersonaId, HookVoice> = {
  phonk: 'cowbell',
  lofi: 'fm',
  synthwave: 'saw',
  jazz: 'fm',
  orchestral: 'cowbell',
  world: 'cowbell',
};

const HOOK_VOICE_BY_SCALE: Partial<Record<ScaleName, HookVoice>> = {
  D_phrygian: 'cowbell',
  F_minor: 'fm',
  A_dorian: 'saw',
  C_minor_pentatonic: 'cowbell',
};

/** Lead character for a persona, falling back to the project's key. */
export function resolveHookVoice(persona: PersonaId, scale: ScaleName): HookVoice {
  return HOOK_VOICE_BY_PERSONA[persona] ?? HOOK_VOICE_BY_SCALE[scale] ?? 'fm';
}

/** A playhead/transport frame the UI can render without touching audio nodes. */
export interface EngineSnapshot {
  playing: boolean;
  contextState: AudioContextState | 'uninitialized';
  /** Step inside the current 16-step bar, or -1 when stopped. */
  step: number;
  sectionIndex: number;
  sectionName: string;
  /** 1-based bar inside the current section. */
  bar: number;
  sectionBars: number;
  totalBars: number;
  bpm: number;
  swing: number;
  sidechain: number;
  /** Effective bus values — what is actually audible right now. */
  filterHz: number;
  drive: number;
  /** What the current section's automation is asking for. */
  sectionFilterHz: number;
  sectionDrive: number;
  /** True once a knob has taken ownership away from section automation. */
  filterManual: boolean;
  driveManual: boolean;
  hookVoice: HookVoice;
  /** v1.4 — 16th steps in the active meter (16 for 4/4, 12 for 3/4 and 6/8). */
  stepsPerBar: number;
}

interface SectionLocation {
  sectionIndex: number;
  stepInBar: number;
  bar: number;
}

/** Live mute/solo state owned by the deck and honoured by the scheduler. */
export interface TrackMixState {
  muted: boolean;
  soloed: boolean;
}

export type TrackMix = Record<TrackId, TrackMixState>;

function createEmptyTrackMix(): TrackMix {
  return {
    drums: { muted: false, soloed: false },
    bass808: { muted: false, soloed: false },
    hook: { muted: false, soloed: false },
    pad: { muted: false, soloed: false },
  };
}

/** Deep-enough copy so the engine can never mutate a starter preset constant. */
function cloneProject(project: SongProject): SongProject {
  return {
    ...project,
    tracks: {
      drums: project.tracks.drums.map((event) => ({ ...event })),
      bass808: project.tracks.bass808.map((event) => ({ ...event })),
      hook: project.tracks.hook.map((event) => ({ ...event })),
      pad: project.tracks.pad.map((event) => ({ ...event })),
    },
    sections: project.sections.map((section) => ({
      ...section,
      activeTracks: [...section.activeTracks],
    })),
  };
}

/** Shared with `wavExporter` so the offline master uses the same tape curve. */
export function createTapeCurve(): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const curve = new Float32Array(samples);
  const norm = Math.tanh(1.45);

  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.45) / norm;
  }

  return curve;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private project: SongProject;
  private hookVoice: HookVoice;
  private trackMix: TrackMix = createEmptyTrackMix();

  private tapeShaper!: WaveShaperNode;
  private masterFilter!: BiquadFilterNode;
  private compressor!: DynamicsCompressorNode;
  /** v3.18 — optional master FX rack between the DJ filter and the glue comp. */
  private masterFxRack: MasterFxRack = { units: [] };
  private masterFxChain: MasterFxChain | null = null;
  /** v3.10 — soft-ceiling limiter right before the analyser (−1.0 dBTP). */
  private limiter!: WaveShaperNode;
  /** v3.10 — lookahead worklet that replaces the shaper when it loads. */
  private limiterNode: AudioWorkletNode | null = null;
  private limiterPath: 'worklet' | 'shaper' = 'shaper';
  private analyser!: AnalyserNode;
  /** Reused buffer for the stage oscilloscope (no per-frame allocations). */
  private waveBuffer: Float32Array<ArrayBuffer> | null = null;
  private sidechainGain!: GainNode;
  /** v3.2 — master drive automation sits before the fixed tape curve. */
  private masterDrive!: GainNode;
  /** v3.2 — shared per-channel delay bus. */
  private delaySend!: GainNode;
  /** v3.10 — tempo-synced stereo ping-pong delay, shared with the exporter. */
  private delayBus: PingPongDelayBus | null = null;
  /** v3.10 — velvet-noise reverb bus with pre-delay and a wet high-pass. */
  private reverbBus: ReverbBus | null = null;
  /** v3.10 — sub-sonic high-pass + bass-mono crossover before the tape chain. */
  private masterConditioning: MasterConditioning | null = null;
  /** v3.10 — sum of every music bus, before the master conditioning. */
  private musicSum!: GainNode;
  private trackGains!: Record<TrackId, GainNode>;
  /** v3.2 — per-lane swell from the arrangement's volume automation. */
  private legacySwell: Record<TrackId, number> = { drums: 1, bass808: 1, hook: 1, pad: 1 };
  /** v3.2 — drawable envelopes, mirrored from the canonical document. */
  private automation: ArrangementAutomation | null = null;
  private trackPanners!: Record<TrackId, StereoPannerNode>;
  private trackMeters!: Record<TrackId, AnalyserNode>;
  private masterGain!: GainNode;
  private splitter!: ChannelSplitterNode;
  private meterL!: AnalyserNode;
  private meterR!: AnalyserNode;
  private meterSink!: GainNode;

  /** v1.1 mixer state — per-lane level/pan and the master fader, all real nodes. */
  private trackVolume: Record<TrackId, number> = {
    drums: 1,
    bass808: 1,
    hook: 1,
    pad: 1,
  };
  private trackPan: Record<TrackId, number> = { drums: 0, bass808: 0, hook: 0, pad: 0 };
  private masterVolume = 1;
  /** 808 editor values, kept so an offline render can mirror the live voice. */
  private bassParams: Titan808Params = { ...DEFAULT_TITAN_PARAMS };
  /** 16-point filter automation curve drawn in the 808 editor, 0–1. */
  private bassAutomation: number[] | null = null;

  /** v3.0 — the four shipped lanes' DSP lives on the rack, not here. */
  private get legacy(): LegacyLaneUnit | null {
    return this.rack?.legacyLanes ?? null;
  }

  /** v1.1 — dynamic channels played on top of the four shipped lanes. */
  private dynamicChannels: TrackChannel[] = [];
  private dynamicSectionIds: string[][] | null = null;
  private rack: ChannelRack | null = null;
  /** Shared acoustic reverb send for dynamic channels. */
  private reverbSend!: GainNode;
  private reverbConvolver: ConvolverNode | null = null;
  /** v1.5 — acoustic space applied to the convolution return. */
  private acousticDecaySec = 2.4;
  private acousticDamping = 0.45;
  private acousticWidth = 0.85;
  /** v1.2 — shared sample loader (smplr cache + progress across channels). */
  private readonly sampleLoader = new SmplrLoader();
  /** v3.9 — ids requested before the graph exists; loaded once it starts. */
  private readonly pendingPrewarm = new Set<string>();
  /** v1.4 — meter-aware bar length, in 16th steps. */
  private stepsPerBar = 16;

  private playing = false;
  /** Pending "suspend after stop" timer, cancelled by any later sound. */
  private suspendTimer: number | null = null;
  private readonly ticker = new WorkerTicker();
  private visibilityListener: (() => void) | null = null;
  private nextNoteTime = 0;
  private absoluteStep = 0;
  private currentSectionIndex = -1;

  private filterHz: number;
  private drive: number;
  /** Last block whose step became audible; null before the first hit. */
  private playhead: SectionLocation | null = null;
  /** A moved knob owns its macro until the deck is reloaded or released. */
  private filterManual = false;
  private driveManual = false;
  /** Sidechain envelope bookkeeping, so an overlapping duck never snaps. */
  private duckUntil = 0;
  private lastDuckDepth = 1;

  private readonly listeners = new Set<(snapshot: EngineSnapshot) => void>();
  private readonly playheadTimers = new Set<number>();
  private levelBuffer: Float32Array<ArrayBuffer> | null = null;
  private meterBuffer: Float32Array<ArrayBuffer> | null = null;

  /** v1.0 — mechanical switch ticks, kept off the DJ filter so they stay crisp. */
  private uiGain!: GainNode;
  private uiSounds = true;
  private clickBuffer: AudioBuffer | null = null;

  /** v0.5 tape character: a looping crackle/hiss bed for the lo-fi skin. */
  private crackleSource: AudioBufferSourceNode | null = null;
  private crackleGain: GainNode | null = null;
  private crackleEnabled = false;

  constructor(project: SongProject, persona: PersonaId) {
    this.project = cloneProject(project);
    this.hookVoice = resolveHookVoice(persona, project.scale);
    this.filterHz = clamp(project.filterHz, 60, 18000);
    this.drive = clamp01(project.drive);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  subscribe(listener: (snapshot: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(): Promise<void> {
    if (this.playing) return;
    this.cancelSuspend();

    const ctx = this.ensureGraph();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    this.playing = true;
    this.absoluteStep = 0;
    this.currentSectionIndex = -1;
    this.legacy?.resetGlide();
    this.playhead = { sectionIndex: 0, stepInBar: 0, bar: 1 };
    this.nextNoteTime = now + 0.06;

    // Seed the block from the top; this also respects any knob the user owns.
    this.applySection(0, this.nextNoteTime);
    this.sidechainGain.gain.cancelScheduledValues(now);
    this.sidechainGain.gain.setValueAtTime(1, now);
    this.duckUntil = 0;
    this.lastDuckDepth = 1;

    for (const trackId of TRACK_IDS) {
      this.trackGains[trackId].gain.cancelScheduledValues(now);
      this.trackGains[trackId].gain.setTargetAtTime(1, now, 0.01);
      this.trackPanners[trackId]?.pan.setTargetAtTime(this.trackPan[trackId], now, 0.02);
    }

    this.masterDrive.gain.cancelScheduledValues(now);
    this.masterDrive.gain.setValueAtTime(1, now);
    this.legacySwell = { drums: 1, bass808: 1, hook: 1, pad: 1 };
    this.applyBarAutomation({ sectionIndex: 0, stepInBar: 0, bar: 1 }, this.nextNoteTime);

    this.rack?.wake();
    this.startScheduler();
    this.emit(this.getSnapshot());
  }

  /**
   * v1.1 — install the project's dynamic channels. Tracks added or removed by
   * the new universal model become audible without touching the four lanes.
   */
  setDynamicChannels(channels: TrackChannel[]): void {
    this.dynamicChannels = channels.map((channel) => ({
      ...channel,
      notes: channel.notes.map((note) => ({ ...note })),
    }));

    if (!this.ctx) return;
    if (this.rack) this.rack.setChannels(this.dynamicChannels);
  }

  /**
   * v1.3 — live mix update for dynamic channels without rebuilding voices, so
   * dragging a fader never cuts a sustained note.
   */
  applyDynamicChannelMix(channels: TrackChannel[]): void {
    this.dynamicChannels = channels.map((channel) => ({
      ...channel,
      notes: channel.notes.map((note) => ({ ...note })),
    }));
    if (!this.ctx || !this.rack) return;
    this.rack.applyMix(this.dynamicChannels);
  }

  /**
   * Which dynamic channel ids each arrangement block admits. Live playback and
   * the offline renderer read the same cast (`sectionCasting.sectionActivity`).
   */
  setDynamicSectionCasts(casts: readonly (readonly string[])[]): void {
    this.dynamicSectionIds = casts.map((cast) => [...cast]);
  }

  /** Convenience overload: take the casts straight off the document's sections. */
  setDynamicSectionActivity(sections: readonly { activeTrackIds: readonly string[] }[]): void {
    this.setDynamicSectionCasts(sections.map((section) => section.activeTrackIds));
  }

  stop(): void {
    if (!this.ctx) {
      this.emit(this.getSnapshot());
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.playing = false;
    this.stopScheduler();

    for (const trackId of TRACK_IDS) {
      this.trackGains[trackId].gain.cancelScheduledValues(now);
      this.trackGains[trackId].gain.setTargetAtTime(0, now, 0.004);
    }

    this.cancelSuspend();
    this.suspendTimer = window.setTimeout(() => {
      this.suspendTimer = null;
      if (!this.playing && ctx.state === 'running') {
        void ctx.suspend();
      }
    }, 80);

    this.absoluteStep = 0;
    this.currentSectionIndex = -1;
    this.legacy?.resetGlide();
    this.playhead = null;
    this.rack?.silence();

    this.emit(this.getSnapshot());
  }

  /** Fire an already-built project at the audio graph and re-sync the playhead. */
  loadProject(project: SongProject, persona: PersonaId): void {
    this.project = cloneProject(project);
    this.trackMix = createEmptyTrackMix();
    this.hookVoice = resolveHookVoice(persona, project.scale);
    this.legacy?.setScale(project.scale);
    this.legacy?.setHookVoice(this.hookVoice);
    this.legacy?.resetGlide();
    this.filterManual = false;
    this.driveManual = false;
    this.drive = clamp01(project.drive);
    this.filterHz = clamp(project.filterHz, 60, 18000);
    this.absoluteStep = 0;
    this.currentSectionIndex = -1;
    this.legacy?.resetGlide();
    this.playhead = null;

    // Drop every emit queued by the old deck. None of them may surface after
    // the switch with a stale block, bar or automated value.
    this.clearPlayheadTimers();

    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.legacy?.setDrive(this.drive, now);
      this.rack?.setBpm(this.project.bpm);
      this.syncExpressionContext();
      this.delayBus?.setBpm(this.project.bpm, now);
      this.masterFilter.frequency.cancelScheduledValues(now);
      this.masterFilter.frequency.setTargetAtTime(this.filterHz, now, 0.05);
      if (this.playing) this.nextNoteTime = now + 0.02;
    }

    this.emit(this.getSnapshot());
  }

  /**
   * v1.1 — apply a whole project (undo/redo, project load, recovery) without
   * stopping the transport or losing the audio graph. Unlike `loadProject` this
   * keeps the current playhead when the arrangement length still covers it.
   */
  syncProject(project: SongProject, persona?: PersonaId): void {
    const previous = this.project;
    this.project = cloneProject(project);
    if (persona) {
      this.hookVoice = resolveHookVoice(persona, project.scale);
      this.legacy?.setHookVoice(this.hookVoice);
    }
    this.legacy?.setScale(project.scale);
    this.drive = clamp01(project.drive);
    this.filterHz = clamp(project.filterHz, 60, 18000);

    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.legacy?.setDrive(this.drive, now);
      this.rack?.setBpm(this.project.bpm);
      this.syncExpressionContext();
      this.delayBus?.setBpm(this.project.bpm, now);
      this.masterFilter.frequency.cancelScheduledValues(now);
      this.masterFilter.frequency.setTargetAtTime(this.filterHz, now, 0.05);
    }

    const previousTotal = previous.sections.reduce((sum, section) => sum + section.bars, 0);
    const nextTotal = this.project.sections.reduce((sum, section) => sum + section.bars, 0);
    if (previousTotal !== nextTotal) {
      const total = nextTotal * this.stepsPerBar;
      if (this.absoluteStep >= Math.max(1, total)) {
        this.absoluteStep = 0;
        this.currentSectionIndex = -1;
        this.playhead = this.playing ? { sectionIndex: 0, stepInBar: 0, bar: 1 } : null;
      }
      this.clearPlayheadTimers();
      if (this.ctx && this.playing) {
        this.nextNoteTime = this.ctx.currentTime + 0.02;
      }
    }

    this.emit(this.getSnapshot());
  }

  /** v3.10 — push groove, humanise and seed into the rack. */
  private syncExpressionContext(): void {
    this.rack?.setExpressionContext({
      grooveTemplate: this.project.grooveTemplate ?? null,
      humanize: this.project.humanize ?? 0,
      seed: this.project.variationSeed ?? 1,
      stepsPerBar: this.stepsPerBar,
      performance: this.project.performance ?? 'legacy',
    });
  }

  setBpm(bpm: number): void {
    this.project.bpm = Math.round(clamp(bpm, 60, 200));
    // v3.10 — a new tempo re-syncs the delay tap while the song keeps playing.
    this.rack?.setBpm(this.project.bpm);
    if (this.ctx) this.delayBus?.setBpm(this.project.bpm, this.ctx.currentTime);
    this.emit(this.getSnapshot());
  }

  setSwing(swing: number): void {
    this.project.swing = clamp01(swing);
    this.emit(this.getSnapshot());
  }

  /** Enable or disable automatic transition FX & bar fills at runtime. */
  setTransitions(enabled: boolean): void {
    this.project.transitions = enabled;
    this.emit(this.getSnapshot());
  }

  /**
   * v3.2 — mirror the document's drawn automation into the live engine. The
   * same lanes are read by `renderSongExport`, so a sweep drawn in the timeline
   * is heard and bounced identically.
   */
  setArrangementAutomation(automation: ArrangementAutomation | null): void {
    this.automation = automation ? normalizeAutomation(automation) : null;
    if (this.ctx && this.playing) {
      this.applyBarAutomation(
        this.playhead ?? { sectionIndex: 0, stepInBar: 0, bar: 1 },
        this.ctx.currentTime,
      );
    }
    this.emit(this.getSnapshot());
  }

  /** Route masterFilter → FX rack (when active) → glue compressor. */
  private connectMasterFilter(ctx: BaseAudioContext): void {
    try {
      this.masterFilter.disconnect();
    } catch {
      // Not connected yet.
    }
    this.masterFxChain?.dispose();
    this.masterFxChain = null;
    if (hasActiveMasterFx(this.masterFxRack)) {
      this.masterFxChain = buildMasterFxChain(
        ctx,
        this.masterFxRack,
        this.project.bpm,
        this.project.variationSeed ?? 1,
      );
      this.masterFilter.connect(this.masterFxChain.input);
      this.masterFxChain.output.connect(this.compressor);
    } else {
      this.masterFilter.connect(this.compressor);
    }
  }

  /** v3.18 — replace the master FX rack live; empty/bypassed short-circuits. */
  setMasterFx(rack: MasterFxRack | null): void {
    this.masterFxRack = normalizeFxRack(rack);
    if (this.ctx) this.connectMasterFilter(this.ctx);
    this.emit(this.getSnapshot());
  }

  getArrangementAutomation(): ArrangementAutomation | null {
    return this.automation ? normalizeAutomation(this.automation) : null;
  }

  /**
   * v3.2 — one bar of automation, at a known audio time. Ids come from the
   * canonical document, so legacy lanes and dynamic channels swell alike.
   */
  private applyBarAutomation(location: SectionLocation, time: number): void {
    const automation = this.automation;
    const source = {
      automation: automation ?? undefined,
      sections: this.project.sections,
      master: { drive: this.project.drive },
    };

    let bar = 0;
    for (let index = 0; index < location.sectionIndex; index += 1) {
      bar += this.project.sections[index]?.bars ?? 0;
    }
    bar += Math.max(0, location.bar - 1);

    this.rack?.applyAutomation(source, bar, time);

    for (const trackId of TRACK_IDS) {
      this.legacySwell[trackId] = channelSwellAt(source, LEGACY_CHANNEL_IDS[trackId], bar);
    }

    if (!this.filterManual) {
      const hz = filterHzAt(source, bar);
      if (hz !== null) {
        this.filterHz = hz;
        this.masterFilter.frequency.setTargetAtTime(hz, time, 0.12);
      }
    }

    const driveLane = automation?.drive;
    if (!this.driveManual && driveLane && lastAutomationBar(driveLane) >= 0) {
      this.masterDrive.gain.setTargetAtTime(
        masterDriveGain(driveAt(source, bar)),
        time,
        0.12,
      );
    }
  }

  /** Current AudioContext time in seconds (0 before audio starts). */
  getAudioClock(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** Estimated speaker latency in seconds, for rhythm-game hit windows. */
  getOutputLatencySec(): number {
    if (!this.ctx) return 0;
    const anyCtx = this.ctx as AudioContext & { outputLatency?: number; baseLatency?: number };
    return Number(anyCtx.outputLatency ?? anyCtx.baseLatency ?? 0) || 0;
  }

  /** The live context, or null before the first gesture builds the graph. */
  getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  /**
   * Tap point for stage capture: the master gain that feeds the speakers.
   * A `MediaStreamAudioDestinationNode` connected here records exactly what the
   * room hears.
   */
  getMasterOutput(): AudioNode | null {
    return this.ctx ? this.masterGain : null;
  }

  /**
   * v3.3 — one short judged-hit SFX, scheduled on the audio clock so it lands
   * with the music. Plays through the UI bus, which the tape filter cannot
   * swallow.
   */
  playHitSfx(grade: 'perfect' | 'great' | 'good' | 'miss'): void {
    if (!this.uiSounds) return;
    this.cancelSuspend();
    const ctx = this.ensureGraph();
    if (ctx.state === 'suspended') void ctx.resume();

    const spec = hitSfxFor(grade);
    const now = ctx.currentTime + 0.002;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.exponentialRampToValueAtTime(spec.gain, now + 0.004);
    out.gain.exponentialRampToValueAtTime(0.0001, now + spec.decaySec);
    out.connect(this.uiGain);

    const osc = ctx.createOscillator();
    osc.type = grade === 'miss' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(spec.hz, now);
    if (grade !== 'miss') {
      osc.frequency.exponentialRampToValueAtTime(spec.hz * 1.5, now + spec.decaySec);
    }
    osc.connect(out);
    osc.start(now);
    osc.stop(now + spec.decaySec + 0.02);
  }

  /** Cancel a pending post-stop suspend so a new sound is not cut off. */
  private cancelSuspend(): void {
    if (this.suspendTimer === null) return;
    window.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
  }

  /**
   * Move the 808 drive macro. By default the user now owns the knob (no more
   * section sweeps); `{ manual: false }` lets an agent move it without locking
   * itself or the automation out.
   */
  setDrive(drive: number, options: { manual?: boolean } = {}): void {
    if (options.manual !== false) this.driveManual = true;
    this.drive = clamp01(drive);
    if (this.ctx) this.legacy?.setDrive(this.drive);
    this.emit(this.getSnapshot());
  }

  setSidechain(sidechain: number): void {
    this.project.sidechain = clamp01(sidechain);
    this.emit(this.getSnapshot());
  }

  /**
   * Move the master cut macro. By default the user now owns the knob;
   * `{ manual: false }` keeps section automation in control.
   */
  setFilterHz(filterHz: number, options: { manual?: boolean } = {}): void {
    if (options.manual !== false) this.filterManual = true;
    this.filterHz = clamp(filterHz, 60, 18000);
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.masterFilter.frequency.cancelScheduledValues(now);
      this.masterFilter.frequency.setTargetAtTime(this.filterHz, now, 0.04);
    }
    this.emit(this.getSnapshot());
  }

  /** Hand a macro back to section automation, returning to the block's target. */
  releaseAutomation(knob: 'filter' | 'drive'): void {
    const targets = this.sectionTargets(this.activeSectionIndex());

    if (knob === 'filter') {
      this.filterManual = false;
      this.filterHz = targets.filterHz;
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.masterFilter.frequency.cancelScheduledValues(now);
        this.masterFilter.frequency.setTargetAtTime(this.filterHz, now, 0.05);
      }
    } else {
      this.driveManual = false;
      this.drive = targets.drive;
      if (this.ctx) this.legacy?.setDrive(this.drive);
    }

    this.emit(this.getSnapshot());
  }

  /**
   * v1.4 — change the active meter. Bar length in 16th steps follows the
   * signature (16 / 12 / 12), so the arrangement, playhead and scheduler all
   * agree. Patterns stay 16 slots; the meter decides how many are played.
   */
  setTimeSignature(signature: TimeSignature): void {
    const next = stepsInMeter(signature);
    if (next === this.stepsPerBar) {
      this.emit(this.getSnapshot());
      return;
    }

    this.stepsPerBar = next;
    this.absoluteStep = 0;
    this.currentSectionIndex = -1;
    this.legacy?.resetGlide();
    this.playhead = this.playing ? { sectionIndex: 0, stepInBar: 0, bar: 1 } : null;
    this.clearPlayheadTimers();
    if (this.ctx && this.playing) this.nextNoteTime = this.ctx.currentTime + 0.02;
    this.emit(this.getSnapshot());
  }

  getStepsPerBar(): number {
    return this.stepsPerBar;
  }

  /** v1.5 — acoustic space controls the real convolution return. */
  setAcousticSpace(space: AcousticSpace): void {
    this.acousticDecaySec = space.decaySec;
    this.acousticDamping = space.damping;
    this.acousticWidth = 0.35 + space.width * 0.6;

    if (!this.ctx) return;
    if (this.reverbConvolver) {
      this.reverbConvolver.buffer = createVelvetReverbImpulse(this.ctx, {
        decaySec: space.decaySec,
        damping: space.damping,
        seed: 7,
      });
    }
    this.reverbBus?.return.gain.setTargetAtTime(this.acousticWidth, this.ctx.currentTime, 0.08);
  }

  /** v1.2 — sample status for the vault and rack badges. */
  getSampleStatus(instrumentId: string): SampleLoadState {
    return this.sampleLoader.getStatus(instrumentId);
  }

  /**
   * v3.9 — cache the soundfonts of a whole song or ensemble in the background.
   * Only runs once the audio graph exists; a page with no gesture stays silent.
   */
  prewarmInstruments(instrumentIds: readonly string[]): void {
    for (const instrumentId of instrumentIds) this.pendingPrewarm.add(instrumentId);
    if (!this.ctx) return;
    const pending = [...this.pendingPrewarm];
    this.pendingPrewarm.clear();
    const definitions = pending
      .map((instrumentId) => getInstrument(instrumentId))
      .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition));
    this.sampleLoader.prewarm(this.ctx, definitions);
  }

  /** v3.2 — SMPLR / LOCAL / DSP badge for a dynamic channel. */
  getChannelBackend(channelId: string): ChannelBackend {
    return this.rack?.getBackend(channelId) ?? 'DSP';
  }

  /** v3.13 — post-strip analyser for the Mix Doctor spectrum and EQ pins. */
  getChannelAnalyser(channelId: string): AnalyserNode | null {
    return this.rack?.getAnalyser(channelId) ?? null;
  }

  /**
   * v3.14 — Mix Doctor A/B listen switch. Applies only to the live graph;
   * the saved strip never changes. Null restores the saved strip.
   */
  setChannelStripPreview(channelId: string, spec: ChannelStrip | null, trimDb = 0): void {
    this.rack?.setStripPreview(channelId, spec, trimDb);
  }

  /**
   * Measure short-term loudness on a channel's post-strip tap, in LUFS.
   * Used by Mix Doctor A/B to compute a loudness-matched monitor trim.
   */
  async measureChannelLoudness(channelId: string, windows = 6): Promise<number | null> {
    const analyser = this.rack?.getAnalyser(channelId) ?? null;
    if (!analyser) return null;
    const chunk = new Float32Array(analyser.fftSize);
    const total = new Float32Array(chunk.length * Math.max(2, windows));
    let written = 0;
    for (let index = 0; index < Math.max(2, windows); index += 1) {
      analyser.getFloatTimeDomainData(chunk);
      total.set(chunk, index * chunk.length);
      written += chunk.length;
      if (index < Math.max(2, windows) - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 40));
      }
    }
    const sampleRate = analyser.context.sampleRate;
    const lufs = shortTermLufs([total.subarray(0, written)], sampleRate, written / sampleRate);
    return Number.isFinite(lufs) ? lufs : null;
  }

  /**
   * v3.14 — real per-strip RMS in dBFS for a dynamic channel, read from its
   * post-strip analyser (the same tap the Mix Doctor scans). −100 when the
   * channel or the graph does not exist yet.
   */
  getChannelLevelDb(channelId: string): number {
    const analyser = this.rack?.getAnalyser(channelId) ?? null;
    if (!analyser) return -100;
    if (!this.meterBuffer || this.meterBuffer.length !== analyser.fftSize) {
      this.meterBuffer = new Float32Array(analyser.fftSize);
    }
    return analyserRmsDb(analyser, this.meterBuffer);
  }

  /** v3.13 — FFT tap on the master output for the Mix Doctor's master view. */
  getMasterAnalyser(): AnalyserNode | null {
    return this.analyser ?? null;
  }

  /** v3.2 — retry a channel's soundfont load from the mixer strip. */
  async retryChannelSamples(channelId: string): Promise<boolean> {
    if (!this.ctx || !this.rack) return false;
    const retried = await this.rack.retryChannel(channelId);
    if (retried) this.emit(this.getSnapshot());
    return retried;
  }

  subscribeSampleStatus(listener: (state: SampleLoadState) => void): () => void {
    return this.sampleLoader.subscribe(listener);
  }

  /**
   * v1.2 — audition an instrument in the current master chain. Local packs are
   * instantly playable; the smplr soundfont upgrades the same preview once loaded.
   */
  async previewInstrument(instrumentId: string, rootMidi = 60): Promise<boolean> {
    const definition = getInstrument(instrumentId);
    if (!definition) return false;
    this.cancelSuspend();

    const ctx = this.ensureGraph();
    if (ctx.state === 'suspended') await ctx.resume();

    const defaults = channelDefaultsFor(definition);
    const channel: TrackChannel = {
      id: `preview-${instrumentId}`,
      name: definition.name.toUpperCase(),
      instrumentId,
      category: definition.category,
      role: definition.role,
      volume: 1,
      pan: 0,
      reverbSend: definition.reverbSend,
      sidechainAmount: 0,
      mute: false,
      solo: false,
      notes: [],
      steps: [],
      loopTicks: 3840,
      instrumentSettings: defaults.settings,
      order: 0,
    };

    const voice = new ChannelInstrument(ctx, this.tapeShaper, channel, this.sampleLoader, null);
    await Promise.race([
      voice.prepare(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
    ]);

    const now = ctx.currentTime + 0.04;
    const phrase = [0, 4, 7, 12];
    phrase.forEach((interval, index) => {
      voice.trigger({
        pitches: [rootMidi + interval],
        velocities: [0.72],
        time: now + index * 0.16,
        durationSec: 0.55,
        gateSteps: 2,
      });
    });

    window.setTimeout(() => voice.dispose(), 4200);
    return true;
  }

  /** Replace a lane's 16-step pattern while the transport keeps running. */
  setTrackPattern(trackId: TrackId, steps: StepEvent[]): void {
    this.project.tracks[trackId] = steps
      .slice(0, STEPS_PER_BAR)
      .map((event) => ({ ...event }));
    this.emit(this.getSnapshot());
  }

  /** Change the key without rebuilding the deck; existing degrees transpose. */
  setScale(scale: ScaleName): void {
    this.project.scale = scale;
    this.legacy?.setScale(scale);
    this.legacy?.resetGlide();
    this.emit(this.getSnapshot());
  }

  /** Replace the arrangement (agent `arrange_timeline`) mid-performance. */
  setSections(sections: SongSection[]): void {
    this.project.sections = sections.map((section) => ({
      ...section,
      activeTracks: [...section.activeTracks],
    }));

    this.absoluteStep = 0;
    this.currentSectionIndex = -1;
    this.legacy?.resetGlide();
    this.playhead = this.playing ? { sectionIndex: 0, stepInBar: 0, bar: 1 } : null;
    this.clearPlayheadTimers();

    if (this.ctx && this.playing) {
      this.nextNoteTime = this.ctx.currentTime + 0.02;
      this.applySection(0, this.nextNoteTime);
    }

    this.emit(this.getSnapshot());
  }

  /** Swap the lead voice (cowbell / FM / saw) without reloading the deck. */
  setHookVoice(voice: HookVoice): void {
    this.hookVoice = voice;
    this.legacy?.setHookVoice(voice);
    this.emit(this.getSnapshot());
  }

  /**
   * v0.5 — the Warm Sampler skin's audible tape character. A sparse crackle
   * and hiss bed is summed into the master tape bus, so it is filtered and
   * limited exactly like the music. Safe to call before the first play: the
   * flag is applied when the graph is built.
   */
  setVinylCrackle(enabled: boolean): void {
    this.crackleEnabled = enabled;
    if (!this.ctx) return;

    this.ensureCrackle();
    const gain = this.crackleGain;
    if (!gain) return;

    const now = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(enabled ? CRACKLE_LEVEL : 0, now, 0.3);
  }

  /**
   * v1.0 — tactile micro-audio. A short pitched tick plus a filtered noise
   * transient, 8 ms total, summed straight to the outputs so a closed DJ filter
   * never swallows it. Safe before the first play; the first gesture builds the
   * graph, just like pressing Play does.
   */
  playUiClick(kind: 'pad' | 'toggle' | 'section' = 'toggle'): void {
    if (!this.uiSounds) return;
    this.cancelSuspend();

    const ctx = this.ensureGraph();
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime + 0.004;
    const peak = kind === 'section' ? 0.07 : kind === 'pad' ? 0.055 : 0.05;
    const baseHz = kind === 'section' ? 1150 : kind === 'pad' ? 2400 : 1750;

    const out = ctx.createGain();
    out.connect(this.uiGain);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(baseHz, now);
    body.frequency.exponentialRampToValueAtTime(baseHz * 0.55, now + 0.008);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(peak, now + 0.0012);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.008);
    body.connect(bodyGain).connect(out);

    const tick = ctx.createBufferSource();
    tick.buffer = this.uiClickBuffer(ctx);

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 3200;
    highpass.Q.value = 0.7;

    const tickGain = ctx.createGain();
    tickGain.gain.setValueAtTime(peak * 2.1, now);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);
    tick.connect(highpass).connect(tickGain).connect(out);

    body.start(now);
    body.stop(now + 0.014);
    tick.start(now);
    tick.stop(now + 0.012);
  }

  /** Clean mute toggle for the tactile layer. */
  setUiSounds(enabled: boolean): void {
    this.uiSounds = enabled;
  }

  get uiSoundsEnabled(): boolean {
    return this.uiSounds;
  }

  private uiClickBuffer(ctx: BaseAudioContext): AudioBuffer {
    if (this.clickBuffer) return this.clickBuffer;

    const frames = Math.max(8, Math.round(ctx.sampleRate * 0.008));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let index = 0; index < frames; index += 1) {
      data[index] = (Math.random() * 2 - 1) * Math.exp(-index / (frames * 0.22));
    }

    this.clickBuffer = buffer;
    return buffer;
  }

  /** Mute/solo is deck state, but the scheduler has to honour it step by step. */
  setTrackMix(mix: TrackMix): void {
    const next = createEmptyTrackMix();
    for (const trackId of TRACK_IDS) {
      next[trackId] = {
        muted: Boolean(mix[trackId]?.muted),
        soloed: Boolean(mix[trackId]?.soloed),
      };
    }
    this.trackMix = next;
    this.applyMixGains();
    this.emit(this.getSnapshot());
  }

  /** Write the audible gain for every lane (mute/solo × fader). */
  private applyMixGains(): void {
    if (!this.ctx || !this.playing) return;
    const ctx = this.ctx;
    const section = this.project.sections[this.activeSectionIndex()];
    for (const trackId of TRACK_IDS) {
      const gain = this.trackGains[trackId].gain;
      gain.cancelScheduledValues(ctx.currentTime);
      gain.setTargetAtTime(
        this.isTrackAudible(trackId, section) ? this.trackVolume[trackId] : 0,
        ctx.currentTime,
        0.01,
      );
    }
  }

  /** Channel fader, 0–1.5 (up to +3.5 dB of real headroom). */
  setTrackVolume(trackId: TrackId, volume: number): void {
    this.trackVolume[trackId] = clamp(volume, 0, 1.5);
    this.applyMixGains();
  }

  getTrackVolume(trackId: TrackId): number {
    return this.trackVolume[trackId];
  }

  /** Stereo position, -1 (hard left) … 1 (hard right). */
  setTrackPan(trackId: TrackId, pan: number): void {
    const value = clamp(pan, -1, 1);
    this.trackPan[trackId] = value;
    if (this.ctx) {
      this.trackPanners[trackId]?.pan.setTargetAtTime(value, this.ctx.currentTime, 0.02);
    }
  }

  getTrackPan(trackId: TrackId): number {
    return this.trackPan[trackId];
  }

  /** Master fader, 0–1.5. */
  setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1.5);
    if (this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  /** Real per-lane RMS in dBFS, read from that lane's own analyser. */
  getTrackLevelDb(trackId: TrackId): number {
    const meter = this.trackMeters?.[trackId];
    if (!meter) return -100;
    if (!this.meterBuffer || this.meterBuffer.length !== meter.fftSize) {
      this.meterBuffer = new Float32Array(meter.fftSize);
    }
    meter.getFloatTimeDomainData(this.meterBuffer);
    let sum = 0;
    for (let index = 0; index < this.meterBuffer.length; index += 1) {
      const sample = this.meterBuffer[index] ?? 0;
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / this.meterBuffer.length);
    return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
  }

  /** Short-term master loudness from the master analyser tap (LUFS), or null. */
  getMasterLufs(): number | null {
    if (!this.analyser) return null;
    const buffer = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buffer);
    const sampleRate = this.analyser.context.sampleRate;
    const lufs = shortTermLufs([buffer], sampleRate, buffer.length / Math.max(1, sampleRate));
    return Number.isFinite(lufs) ? Math.round(lufs * 10) / 10 : null;
  }

  /** True peak of the master bus over the current window, linear 0…n. */
  getMasterPeak(): number {
    if (!this.analyser) return 0;
    if (!this.levelBuffer || this.levelBuffer.length !== this.analyser.fftSize) {
      this.levelBuffer = new Float32Array(this.analyser.fftSize);
    }
    this.analyser.getFloatTimeDomainData(this.levelBuffer);
    let peak = 0;
    for (let index = 0; index < this.levelBuffer.length; index += 1) {
      peak = Math.max(peak, Math.abs(this.levelBuffer[index] ?? 0));
    }
    return peak;
  }

  /** L/R RMS in dBFS for the master output meter. */
  getMasterLevels(): [number, number] {
    const read = (meter: AnalyserNode | undefined): number => {
      if (!meter) return -100;
      if (!this.meterBuffer || this.meterBuffer.length !== meter.fftSize) {
        this.meterBuffer = new Float32Array(meter.fftSize);
      }
      meter.getFloatTimeDomainData(this.meterBuffer);
      let sum = 0;
      for (let index = 0; index < this.meterBuffer.length; index += 1) {
        const sample = this.meterBuffer[index] ?? 0;
        sum += sample * sample;
      }
      const rms = Math.sqrt(sum / this.meterBuffer.length);
      return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
    };

    return [read(this.meterL), read(this.meterR)];
  }

  /** v1.1 — live 808 sound design from the instrument editor. */
  setBassParams(patch: Partial<Titan808Params>): void {
    this.bassParams = {
      ...this.bassParams,
      ...patch,
    };
    this.legacy?.setBassParams(this.bassParams);
  }

  getBassParams(): Titan808Params {
    return { ...this.bassParams };
  }

  /**
   * Per-step 808 filter automation. `null` clears it. The curve is applied at
   * the scheduled hit time, so it is sample-accurate and never fights a knob.
   */
  setBassAutomation(points: number[] | null): void {
    this.bassAutomation = points && points.length > 0 ? points.slice(0, STEPS_PER_BAR) : null;
    this.legacy?.setAutomation(this.bassAutomation);
  }

  getBassAutomation(): number[] | null {
    return this.bassAutomation ? [...this.bassAutomation] : null;
  }


  private isTrackAudible(trackId: TrackId, section: SongSection | undefined): boolean {
    if (section && !section.activeTracks.includes(trackId)) return false;

    const mix = this.trackMix[trackId];
    if (mix.muted) return false;

    const anySolo = TRACK_IDS.some((id) => this.trackMix[id].soloed);
    return !anySolo || mix.soloed;
  }

  /** Hard-jump to an arrangement block while keeping the transport running. */
  jumpToSection(index: number): void {
    const sections = this.project.sections;
    if (index < 0 || index >= sections.length) return;

    this.absoluteStep = this.sectionStartStep(index);
    this.currentSectionIndex = -1;
    this.legacy?.resetGlide();
    this.playhead = { sectionIndex: index, stepInBar: 0, bar: 1 };
    this.clearPlayheadTimers();

    if (this.ctx && this.playing) {
      this.nextNoteTime = this.ctx.currentTime + 0.02;
      this.applySection(index, this.nextNoteTime);
    }

    this.emit(this.getSnapshot());
  }

  getSnapshot(): EngineSnapshot {
    const location = this.playing ? this.playhead ?? this.locate(this.absoluteStep) : null;
    return this.buildSnapshot(location);
  }

  /**
   * Build the frame the UI should see. While playing, every automated value is
   * read from the block of `location` — the step being heard — so the rack
   * cannot run ahead of the audio into the scheduler's next block.
   */
  private buildSnapshot(location: SectionLocation | null): EngineSnapshot {
    const sections = this.project.sections;
    const playing = this.playing && sections.length > 0;
    const sectionIndex = playing
      ? location?.sectionIndex ?? 0
      : Math.max(0, this.currentSectionIndex);
    const section = sections[sectionIndex];
    const targets = this.sectionTargets(sectionIndex);

    return {
      playing,
      contextState: this.ctx?.state ?? 'uninitialized',
      step: playing ? location?.stepInBar ?? -1 : -1,
      sectionIndex,
      sectionName: section?.name ?? '—',
      bar: playing ? location?.bar ?? 1 : 0,
      sectionBars: section?.bars ?? 0,
      totalBars: sections.reduce((total, entry) => total + entry.bars, 0),
      bpm: this.project.bpm,
      swing: this.project.swing,
      sidechain: this.project.sidechain,
      filterHz: this.filterManual
        ? this.filterHz
        : playing
          ? targets.filterHz
          : this.filterHz,
      drive: this.driveManual ? this.drive : playing ? targets.drive : this.drive,
      sectionFilterHz: targets.filterHz,
      sectionDrive: targets.drive,
      filterManual: this.filterManual,
      driveManual: this.driveManual,
      hookVoice: this.hookVoice,
      stepsPerBar: this.stepsPerBar,
    };
  }

  /** Index of the block whose steps are audible, not the scheduler cursor. */
  private activeSectionIndex(): number {
    if (this.playing && this.playhead) return this.playhead.sectionIndex;
    return Math.max(0, this.currentSectionIndex);
  }

  /** Master bus RMS in dBFS — drives the output meter. */
  getLevelDb(): number {
    if (!this.analyser) return -100;

    if (!this.levelBuffer || this.levelBuffer.length !== this.analyser.fftSize) {
      this.levelBuffer = new Float32Array(this.analyser.fftSize);
    }
    this.analyser.getFloatTimeDomainData(this.levelBuffer);

    let sum = 0;
    for (let i = 0; i < this.levelBuffer.length; i += 1) {
      const sample = this.levelBuffer[i] ?? 0;
      sum += sample * sample;
    }

    const rms = Math.sqrt(sum / this.levelBuffer.length);
    return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
  }

  /** Live FFT bins for the visual stage (v0.3). */
  getAnalyserData(): Uint8Array | null {
    if (!this.analyser) return null;
    const bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(bins);
    return bins;
  }

  /**
   * v1.1 — normalised time-domain snapshot (1024 samples) for the stage
   * oscilloscope. The buffer is reused: the canvas only reads it.
   */
  getWaveform(): Float32Array | null {
    if (!this.analyser) return null;
    if (!this.waveBuffer) this.waveBuffer = new Float32Array(1024);
    this.analyser.getFloatTimeDomainData(this.waveBuffer);
    return this.waveBuffer;
  }

  /** v1.1 — bass / mid / high band energy, each 0–1, read from the master FFT. */
  getBands(): { bass: number; mid: number; high: number } | null {
    const bins = this.getAnalyserData();
    if (!bins || !this.ctx) return null;
    const hzPerBin = this.ctx.sampleRate / 2 / bins.length;
    const average = (fromHz: number, toHz: number): number => {
      const from = Math.max(0, Math.floor(fromHz / hzPerBin));
      const to = Math.min(bins.length - 1, Math.ceil(toHz / hzPerBin));
      let sum = 0;
      let count = 0;
      for (let index = from; index <= to; index += 1) {
        sum += bins[index] ?? 0;
        count += 1;
      }
      return count > 0 ? sum / count / 255 : 0;
    };
    return { bass: average(30, 160), mid: average(160, 2000), high: average(2000, 12000) };
  }

  private ensureGraph(): AudioContext {
    if (this.ctx) return this.ctx;

    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.tapeShaper = ctx.createWaveShaper();
    this.tapeShaper.oversample = '4x';
    this.tapeShaper.curve = createTapeCurve();

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = this.filterHz;
    this.masterFilter.Q.value = 0.7;

    this.compressor = ctx.createDynamicsCompressor();
    applyMasterGlue(this.compressor);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;

    this.sidechainGain = ctx.createGain();
    this.sidechainGain.gain.value = 1;

    // v3.2 — the music bus passes one drive pre-gain before the tape curve;
    // it stays at unity unless a drive lane is actually drawn.
    this.masterDrive = ctx.createGain();
    this.masterDrive.gain.value = 1;
    this.masterDrive.connect(this.tapeShaper);

    // v3.10 — every music bus is conditioned before the tape chain: a 25 Hz
    // sub-sonic guard and a < 120 Hz mono crossover keep the low end coherent.
    this.masterConditioning = buildMasterConditioning(ctx);
    this.masterConditioning.output.connect(this.masterDrive);

    // Every music bus sums here. The delay and reverb returns must not feed the
    // delay's own input, or the graph becomes one long feedback loop.
    this.musicSum = ctx.createGain();
    this.musicSum.gain.value = 1;
    this.musicSum.connect(this.masterConditioning.input);

    // Shared delay: tempo-synced stereo ping-pong with a damped feedback loop.
    this.delayBus = buildPingPongDelayBus(ctx, this.musicSum, this.project.bpm);
    this.delaySend = this.delayBus.input;
    this.delaySend.gain.value = 1;

    // UI ticks bypass the tape bus: they are hardware feedback, not music.
    this.uiGain = ctx.createGain();
    this.uiGain.gain.value = 0.55;
    this.uiGain.connect(ctx.destination);

    this.limiter = buildSoftCeilingLimiter(ctx);

    this.tapeShaper.connect(this.masterFilter);
    this.connectMasterFilter(ctx);
    this.compressor
      .connect(this.limiter)
      .connect(this.analyser)
      .connect(this.masterGain)
      .connect(ctx.destination);

    // v3.10 — swap the soft ceiling for the lookahead worklet when the host
    // has one. The shaper stays in place until the module reports ready, so a
    // refused or slow load never leaves the master bus unprotected.
    void this.upgradeLimiter(ctx);

    // Real stereo output metering: the master bus is split into L/R taps. The
    // taps end in a muted gain so the browser keeps pulling them.
    this.splitter = ctx.createChannelSplitter(2);
    this.meterL = ctx.createAnalyser();
    this.meterR = ctx.createAnalyser();
    this.meterL.fftSize = 1024;
    this.meterR.fftSize = 1024;
    this.meterSink = ctx.createGain();
    this.meterSink.gain.value = 0;
    this.analyser.connect(this.splitter);
    this.splitter.connect(this.meterL, 0);
    this.splitter.connect(this.meterR, 1);
    this.meterL.connect(this.meterSink);
    this.meterR.connect(this.meterSink);
    this.meterSink.connect(ctx.destination);

    this.trackGains = {
      drums: ctx.createGain(),
      bass808: ctx.createGain(),
      hook: ctx.createGain(),
      pad: ctx.createGain(),
    };
    this.trackPanners = {
      drums: ctx.createStereoPanner(),
      bass808: ctx.createStereoPanner(),
      hook: ctx.createStereoPanner(),
      pad: ctx.createStereoPanner(),
    };
    this.trackMeters = {
      drums: ctx.createAnalyser(),
      bass808: ctx.createAnalyser(),
      hook: ctx.createAnalyser(),
      pad: ctx.createAnalyser(),
    };

    for (const trackId of TRACK_IDS) {
      this.trackMeters[trackId].fftSize = 512;
      this.trackMeters[trackId].smoothingTimeConstant = 0.6;
      this.trackPanners[trackId].pan.value = this.trackPan[trackId];
      this.trackGains[trackId]
        .connect(this.trackPanners[trackId])
        .connect(this.trackMeters[trackId]);
    }

    // v3.10 — drums bypass the duck; the pitched lanes are ducked once by the
    // shared `sidechainGain` bus only.
    this.trackMeters.drums.connect(this.musicSum);
    for (const trackId of ['bass808', 'hook', 'pad'] as const) {
      this.trackMeters[trackId].connect(this.sidechainGain);
    }
    this.sidechainGain.connect(this.musicSum);

    // v1.1 — acoustic space for dynamic channels. The four shipped lanes keep
    // their exact 1.0 routing; only new tracks send here.
    const reverbBus = buildReverbBus(ctx, this.musicSum, {
      decaySec: this.acousticDecaySec,
      damping: this.acousticDamping,
      seed: 7,
      width: this.acousticWidth,
    });
    this.reverbBus = reverbBus;
    this.reverbSend = reverbBus.send;
    this.reverbConvolver = reverbBus.convolver;

    // v3.10 — dynamic channels are ducked exactly once, by their own strip's
    // `sidechainAmount` in `rack.duck()`; they must not also ride the shared
    // sidechain bus, which is what caused the double duck.
    this.rack = new ChannelRack(
      ctx,
      {
        dry: this.musicSum,
        sidechain: this.musicSum,
        reverb: this.reverbSend,
        delay: this.delaySend,
      },
      this.dynamicChannels,
      this.sampleLoader,
      (time) => this.duck(time),
    );

    this.rack.setBpm(this.project.bpm);
    this.rack.setExpressionContext({
      grooveTemplate: this.project.grooveTemplate ?? null,
      humanize: this.project.humanize ?? 0,
      seed: this.project.variationSeed ?? 1,
      stepsPerBar: this.stepsPerBar,
      performance: this.project.performance ?? 'legacy',
    });

    // v3.0 — the rack owns the four shipped lanes' procedural DSP, so live
    // playback and export share one dispatch surface.
    this.rack.attachLegacyLanes(
      new LegacyLaneUnit(
        ctx,
        {
          drums: this.trackGains.drums,
          bass808: this.trackGains.bass808,
          hook: this.trackGains.hook,
          pad: this.trackGains.pad,
        },
        {
          scale: this.project.scale,
          drive: this.drive,
          bassParams: this.bassParams,
          hookVoice: this.hookVoice,
          automation: this.bassAutomation,
        },
      ),
    );

    if (this.crackleEnabled) this.ensureCrackle();
    this.prewarmInstruments([]);

    return ctx;
  }

  /**
   * v3.10 — replace the soft-ceiling shaper with the lookahead limiter worklet.
   * Silent no-op on hosts without AudioWorklet (the shaper keeps the ceiling).
   */
  private async upgradeLimiter(ctx: AudioContext): Promise<void> {
    const node = await prepareLimiterWorklet(ctx);
    if (!node) return;
    if (this.ctx !== ctx) {
      node.disconnect();
      return;
    }

    try {
      this.compressor.disconnect(this.limiter);
      this.limiter.disconnect(this.analyser);
      this.compressor.connect(node);
      node.connect(this.analyser);
    } catch {
      node.disconnect();
      return;
    }

    this.limiterNode = node;
    this.limiterPath = 'worklet';
  }

  /**
   * v3.10 — which implementation the live graph actually runs. The lead is the
   * PolyBLEP worklet only while the `saw` hook voice is selected and ready;
   * the limiter is the worklet only after its module loaded.
   */
  getVoicePaths(): { lead: 'worklet' | 'native'; limiter: 'worklet' | 'shaper' } {
    return {
      lead: this.legacy?.leadUsesWorklet ? 'worklet' : 'native',
      limiter: this.limiterNode ? 'worklet' : this.limiterPath,
    };
  }

  /**
   * Build the looping vinyl bed once: low hiss with sparse decaying pops,
   * high-passed so it never muddies the 808, then summed into the tape bus.
   */
  private ensureCrackle(): void {
    const ctx = this.ctx;
    if (!ctx || this.crackleSource) return;

    const length = Math.floor(ctx.sampleRate * CRACKLE_SECONDS);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let index = 0; index < length; index += 1) {
      data[index] = (Math.random() * 2 - 1) * 0.05;
    }

    const pops = Math.round(length / 1600);
    for (let pop = 0; pop < pops; pop += 1) {
      const start = Math.floor(Math.random() * (length - 48));
      const amplitude = (0.2 + Math.random() * 0.8) * (Math.random() < 0.5 ? -1 : 1);
      for (let tap = 0; tap < 24; tap += 1) {
        const sample = start + tap;
        if (sample >= length) break;
        data[sample] = (data[sample] ?? 0) + amplitude * Math.exp(-tap / 4) * 0.45;
      }
    }

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 1100;
    highpass.Q.value = 0.6;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(highpass).connect(gain).connect(this.tapeShaper);
    source.start();

    this.crackleSource = source;
    this.crackleGain = gain;

    if (this.crackleEnabled) {
      gain.gain.setTargetAtTime(CRACKLE_LEVEL, ctx.currentTime, 0.3);
    }
  }

  private startScheduler(): void {
    this.stopScheduler();
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      const onVisibility = () => {
        if (!document.hidden && this.playing) {
          this.tick();
          this.emit(this.getSnapshot());
        }
      };
      this.visibilityListener = onVisibility;
      document.addEventListener('visibilitychange', onVisibility);
    }
    this.ticker.start(SCHEDULER_INTERVAL_MS, this.tick);
    this.tick();
  }

  private stopScheduler(): void {
    this.ticker.stop();
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    this.clearPlayheadTimers();
  }

  /** Drop every playhead emit queued for a step that has not sounded yet. */
  private clearPlayheadTimers(): void {
    for (const id of this.playheadTimers) window.clearTimeout(id);
    this.playheadTimers.clear();
  }

  private readonly tick = (): void => {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;

    const hidden = typeof document !== 'undefined' && document.hidden;
    const horizon = ctx.currentTime + (hidden ? LOOKAHEAD_HIDDEN_SEC : LOOKAHEAD_SEC);
    if (this.nextNoteTime < ctx.currentTime) {
      // The tab was throttled/paused: re-anchor instead of firing a burst of
      // late notes.
      this.nextNoteTime = ctx.currentTime + 0.01;
    }

    const maxSteps = hidden ? 256 : 32;
    let guard = 0;
    while (this.nextNoteTime < horizon && guard < maxSteps) {
      this.scheduleStep(this.absoluteStep, this.nextNoteTime);
      this.absoluteStep += 1;
      this.nextNoteTime += stepDurationSec(this.project.bpm);
      guard += 1;
    }
  };

  private scheduleStep(absoluteStep: number, time: number): void {
    const ctx = this.ctx;
    const sections = this.project.sections;
    if (!ctx || sections.length === 0) return;

    const location = this.locate(absoluteStep);
    const section = sections[location.sectionIndex];
    if (!section) return;

    if (location.sectionIndex !== this.currentSectionIndex) {
      this.applySection(location.sectionIndex, time);
    }

    // v3.2 — a drawn envelope is resolved once per bar, on the audio clock.
    if (location.stepInBar === 0) this.applyBarAutomation(location, time);

    const audible = new Set<TrackId>();
    for (const trackId of TRACK_IDS) {
      const on = this.isTrackAudible(trackId, section);
      if (on) audible.add(trackId);
      this.trackGains[trackId].gain.setTargetAtTime(
        on ? this.trackVolume[trackId] * this.legacySwell[trackId] : 0,
        time,
        0.012,
      );
    }

    const swingOffset = getSwingOffsetSec(location.stepInBar, this.project.bpm, this.project.swing);
    const hitTime = time + swingOffset;
    const { tracks, scale } = this.project;
    const stepSec = stepDurationSec(this.project.bpm);
    const activeDynamicIds =
      this.dynamicChannels.length > 0
        ? (() => {
            const sectionIds =
              this.dynamicSectionIds?.[location.sectionIndex] ??
              this.dynamicChannels.map((channel) => channel.id);
            const anySolo = this.dynamicChannels.some((channel) => channel.solo);
            return sectionIds.filter((id) => {
              if (!anySolo) return true;
              return Boolean(this.dynamicChannels.find((channel) => channel.id === id)?.solo);
            });
          })()
        : [];
    const hasDynamicDrums = this.dynamicChannels.some(
      (channel) =>
        activeDynamicIds.includes(channel.id) &&
        (channel.role === 'drums' || channel.category === 'drums' || channel.role === 'percussion') &&
        !channel.mute &&
        channel.notes.length > 0,
    );
    const transitionsOn = this.project.transitions === true;
    const transitionPlan = transitionsOn
      ? planBarTransition(
          sections,
          location.sectionIndex,
          location.bar - 1,
          this.stepsPerBar,
          audible.has('drums') || hasDynamicDrums,
        )
      : null;

    if (transitionPlan && location.stepInBar === 0) {
      const fxDest = this.musicSum;
      const rootHz = degreeToHz(scale, 0);
      if (transitionPlan.impact) triggerImpact(ctx, fxDest, time, rootHz);
      if (transitionPlan.crash > 0) triggerCrash(ctx, fxDest, time, transitionPlan.crash);
      if (transitionPlan.downlift) triggerDownlift(ctx, fxDest, time, Math.min(3, stepSec * this.stepsPerBar));
      if (transitionPlan.riser) {
        triggerRiser(ctx, fxDest, time, stepSec * Math.max(2, transitionPlan.gapFromStep), rootHz * 4);
      }
    }

    if (transitionPlan && location.stepInBar >= transitionPlan.gapFromStep) {
      this.emitAt(hitTime, location);
      return;
    }

    // A lane can loop shorter than the bar: fold its played step into the grid.
    const stepFor = (trackId: TrackId): number =>
      location.stepInBar % trackLength(this.project, trackId);

    const rawDrums = audible.has('drums') ? tracks.drums[stepFor('drums')] : undefined;
    const drums =
      transitionPlan && audible.has('drums')
        ? resolveDrumStepWithFill(
            rawDrums,
            location.stepInBar,
            this.stepsPerBar,
            transitionPlan.fillKind,
            transitionPlan.gapFromStep,
          )
        : rawDrums;
    // v3.0 — the legacy lanes are dispatched by the rack's LegacyLaneUnit. The
    // engine resolves the step (swing, cast, transition fill) and hands it over.
    const bassStep = stepFor('bass808');
    const padStep = stepFor('pad');
    const kick = this.rack?.triggerLegacy({
      time: hitTime,
      stepSeconds: stepSec,
      bassStep,
      drums,
      bass: audible.has('bass808') ? tracks.bass808[bassStep] : undefined,
      hook: audible.has('hook') ? tracks.hook[stepFor('hook')] : undefined,
      pad: audible.has('pad') ? tracks.pad[padStep] : undefined,
      padHoldSteps: this.stepsUntilNextHit(
        tracks.pad,
        padStep,
        trackLength(this.project, 'pad'),
      ),
    });
    if (kick) this.duck(hitTime);

    // v1.1 — dynamic channels ride the exact same lookahead and swing grid.
    if (this.dynamicChannels.length > 0) {
      this.rack?.scheduleStep(
        this.absoluteStep,
        hitTime,
        stepDurationSec(this.project.bpm),
        activeDynamicIds,
      );
    }

    this.emitAt(hitTime, location);
  }

  private applySection(index: number, time: number): void {
    const ctx = this.ctx;
    const section = this.project.sections[index];
    if (!ctx || !section) return;

    const filterTarget = clamp(section.filterTargetHz, 60, 18000);
    const driveTarget = clamp01(section.driveTarget);

    this.currentSectionIndex = index;

    // Automated values only land while the user has not taken the macro over.
    if (!this.filterManual) {
      this.filterHz = filterTarget;
      this.masterFilter.frequency.cancelScheduledValues(time);
      this.masterFilter.frequency.setTargetAtTime(this.filterHz, time, 0.3);
    }
    if (!this.driveManual) {
      this.drive = driveTarget;
      this.legacy?.setDrive(this.drive, time);
    }
  }

  /** Automated cut/drive for a section, clamped to their legal ranges. */
  private sectionTargets(index: number): { filterHz: number; drive: number } {
    const section = this.project.sections[index];
    return {
      filterHz: clamp(section?.filterTargetHz ?? this.project.filterHz, 60, 18000),
      drive: clamp01(section?.driveTarget ?? this.project.drive),
    };
  }

  /**
   * Automated sidechain duck: 4 ms down to the depth, then an exponential
   * recovery synced to an 8th note (110–280 ms), so it breathes with the tempo.
   */
  private duck(time: number): void {
    const depth = 1 - clamp01(this.project.sidechain) * 0.85;
    if (depth >= 0.999) return;

    const gain = this.sidechainGain.gain;
    const release = computeSidechainReleaseSec(this.project.bpm);
    // A duck arriving before the previous recovery ends cancels that ramp and
    // leaves the gain parked at the old depth. Re-anchor at exactly that value
    // instead of snapping back to 1, which would step the whole bus.
    const parked = time < this.duckUntil;
    gain.cancelScheduledValues(time);
    gain.setValueAtTime(parked ? this.lastDuckDepth : 1, time);
    gain.linearRampToValueAtTime(depth, time + 0.004);
    gain.setTargetAtTime(1, time + 0.004, release / 3);

    this.lastDuckDepth = depth;
    this.duckUntil = time + release;

    // Per-channel sidechain amounts are honoured on the dynamic rack.
    this.rack?.duck(time, this.project.sidechain);
  }

  private sectionStartStep(index: number): number {
    let step = 0;
    for (let i = 0; i < index; i += 1) {
      step += (this.project.sections[i]?.bars ?? 0) * this.stepsPerBar;
    }
    return step;
  }

  private locate(absoluteStep: number): SectionLocation {
    const sections = this.project.sections;
    const totalSteps = sections.reduce((total, section) => total + section.bars * this.stepsPerBar, 0);
    if (totalSteps <= 0) return { sectionIndex: 0, stepInBar: 0, bar: 1 };

    const wrapped = ((absoluteStep % totalSteps) + totalSteps) % totalSteps;
    let cursor = 0;

    for (let index = 0; index < sections.length; index += 1) {
      const sectionSteps = (sections[index]?.bars ?? 0) * this.stepsPerBar;
      if (wrapped < cursor + sectionSteps) {
        const within = wrapped - cursor;
        return {
          sectionIndex: index,
          stepInBar: within % this.stepsPerBar,
          bar: Math.floor(within / this.stepsPerBar) + 1,
        };
      }
      cursor += sectionSteps;
    }

    return { sectionIndex: 0, stepInBar: 0, bar: 1 };
  }

  private stepsUntilNextHit(
    pattern: StepEvent[],
    currentStep: number,
    length = this.stepsPerBar,
  ): number {
    for (let offset = 1; offset <= length; offset += 1) {
      if (pattern[(currentStep + offset) % length]?.active) return offset;
    }
    return DEFAULT_PAD_HOLD_STEPS;
  }

  /** Emit the playhead exactly when the step becomes audible, not when queued. */
  private emitAt(time: number, location: SectionLocation): void {
    const ctx = this.ctx;
    if (!ctx) return;

    if (typeof document !== 'undefined' && document.hidden) {
      this.playhead = location;
      return;
    }

    const delay = Math.max(0, (time - ctx.currentTime) * 1000);
    const id = window.setTimeout(() => {
      this.playheadTimers.delete(id);
      if (!this.playing) return;

      // This step is audible now, so it becomes the snapshot's source of truth.
      this.playhead = location;
      this.emit(this.getSnapshot());
    }, delay);

    this.playheadTimers.add(id);
  }

  private emit(snapshot: EngineSnapshot): void {
    for (const listener of this.listeners) listener(snapshot);
  }
}
