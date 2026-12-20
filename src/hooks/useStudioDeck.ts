/**
 * PulseDeck — the studio deck state machine.
 *
 * Composes focused sub-hooks (`useDeckHistory`, `useStageNarration`,
 * `useDeckEffects`, `useAgentBridge`, `useProjectLibraryState`,
 * `useExportActions`, `useStudioShortcuts`) and subscribes only to
 * low-frequency `EngineSnapshot` fields so 16th-note playhead ticks never
 * re-render the full `App` tree.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  basslineFromDegrees,
  describeAction,
  drumPatternFromEuclidean,
  hookFromDegrees,
  normalizeSteps,
  padFromDegrees,
  sanitizeSections,
  targetForAction,
} from '../agent/actionDispatcher';
import { applyWriteNotation } from '../agent/notationAction';
import { applySectionVariation } from '../agent/arrangementAction';
import { applyChannelStripPatch, applyFxAction } from '../agent/mixAction';
import { applySpatialAction } from '../agent/spatialAction';
import { AudioEngine, type EngineSnapshot, type TrackMix, type TrackMixState } from '../audio/AudioEngine';
import { channelDefaultsFor, getInstrument } from '../audio/instrumentCatalog';
import type { HookVoice } from '../audio/voices/metallicHook';
import type { Titan808Params } from '../audio/voices/titan808';
import { type AgentChange, type AgentEventStatus } from '../components/GhostProducerPanel';
import { type VaultMode } from '../components/InstrumentVault';
import { type MacroId, type MacroKnob } from '../components/MacroRack';
import type { PaletteCommand } from '../components/InstrumentPalette';
import { type PresetChip } from '../components/TopBar';
import { mutatePattern } from '../components/TrackMixer';
import { loadPreferences, rememberGenre, rememberInstrument, savePreferences, type AdaptivePreferences } from '../dna/adaptivePreferences';
import {
  BPM_LISTEN_THRESHOLD_SEC,
  KEEP_BONUS,
  SKINS,
  clearStoredDna,
  createDefaultDna,
  dominantPersona,
  effectiveSkin,
  keepPattern,
  learnFromListening,
  loadDna,
  loadSkinVariantId,
  saveSkinVariantId,
  type DnaSample,
  type SkinVariantId,
} from '../dna/sonicDna';
import { applyEnsemble, getEnsemble, type EnsembleId, type EnsembleMode } from '../music/genreEnsembles';
import { retuneProject } from '../music/composer';
import { stepDurationSec } from '../music/groove';
import { evolveLanePattern } from '../music/patternSearch';
import { STARTER_PRESETS } from '../music/presets';
import { applyPromptEdits, composeFromPrompt } from '../music/promptComposer';
import { getScale } from '../music/scales';
import { readShareFromLocation } from '../share/shareLink';
import { migrateProject, projectToLegacy } from '../state/migrations';
import { loadSession, type SavedSession } from '../state/projectLibrary';
import { addTrackChannel, removeTrackChannel, syncUniversalFromLegacy, updateTrackChannel } from '../state/universalProject';
import { loadFavorites, loadRecents, rememberRecent, saveFavorites } from '../state/vaultPrefs';
import {
  TRACK_IDS,
  createEmptyLocks,
  trackLength,
  type AgentAction,
  type ChannelMix,
  type ChannelState,
  type GrooveTemplateId,
  type PersonaId,
  type ScaleName,
  type SongProject,
  type SonicDNA,
  type StepEvent,
  type StudioLocks,
  type TrackId,
  type WorkspaceId,
} from '../types/studio';
import {
  ACOUSTIC_SPACES,
  channelStripOf,
  dynamicChannels as selectDynamicChannels,
  masterFxOf,
  spatialOf,
  normalizeCompressor,
  normalizeFxRack,
  type ArrangementAutomation,
  type ChannelStrip,
  type MasterFxRack,
  type SpatialConfig,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';
import { useDeckEffects } from './deckEffects';
import { useStageNarration } from './stageNarration';
import { useAgentBridge } from './useAgentBridge';
import { useDeckHistory } from './useDeckHistory';
import { computeLaneActivity } from './useEnginePlayhead';
import { useExportActions } from './useExportActions';
import { useProjectLibraryState } from './useProjectLibraryState';
import { useStudioShortcuts } from './useStudioShortcuts';

const PRESET_LABELS = ['Phonk', 'Lo-Fi', 'Synth', 'Trap'];

const PRESET_CHIPS: PresetChip[] = STARTER_PRESETS.map((entry, index) => ({
  title: entry.project.title,
  label: PRESET_LABELS[index] ?? entry.persona,
  accent: SKINS[entry.persona].accent,
}));

const QUICK_START_PROMPT =
  'Connect to PulseDeck at http://localhost:4400/agent and build a beat matching my Sonic DNA';

const FILTER_MIN = 60;
const FILTER_MAX = 18000;

function filterToSlider(hz: number): number {
  return Math.round((Math.log(hz / FILTER_MIN) / Math.log(FILTER_MAX / FILTER_MIN)) * 100);
}

function sliderToFilter(position: number): number {
  return FILTER_MIN * (FILTER_MAX / FILTER_MIN) ** (position / 100);
}

function formatHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${hz.toFixed(0)} Hz`;
}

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

function emptyTrackMix(): TrackMix {
  return {
    drums: { muted: false, soloed: false },
    bass808: { muted: false, soloed: false },
    hook: { muted: false, soloed: false },
    pad: { muted: false, soloed: false },
  };
}

function emptyChannels(): ChannelMix {
  return {
    drums: { volume: 1, pan: 0 },
    bass808: { volume: 1, pan: 0 },
    hook: { volume: 1, pan: 0 },
    pad: { volume: 1, pan: 0 },
  };
}

function lowFreqSnapshotChanged(a: EngineSnapshot, b: EngineSnapshot): boolean {
  return (
    a.playing !== b.playing ||
    a.contextState !== b.contextState ||
    a.bpm !== b.bpm ||
    a.swing !== b.swing ||
    a.sidechain !== b.sidechain ||
    a.filterHz !== b.filterHz ||
    a.drive !== b.drive ||
    a.sectionFilterHz !== b.sectionFilterHz ||
    a.sectionDrive !== b.sectionDrive ||
    a.filterManual !== b.filterManual ||
    a.driveManual !== b.driveManual ||
    a.hookVoice !== b.hookVoice ||
    a.stepsPerBar !== b.stepsPerBar ||
    a.sectionIndex !== b.sectionIndex ||
    a.sectionName !== b.sectionName ||
    a.sectionBars !== b.sectionBars ||
    a.totalBars !== b.totalBars
  );
}

export function useStudioDeck() {
  const [sharedSong] = useState(() => readShareFromLocation());
  const [bootSession] = useState<SavedSession | null>(() => loadSession());

  const [bootDocument] = useState(() =>
    migrateProject(
      sharedSong?.universal ??
        sharedSong?.project ??
        bootSession?.universal ??
        bootSession?.project ??
        STARTER_PRESETS[0].project,
      {
        persona: sharedSong?.persona ?? bootSession?.persona ?? STARTER_PRESETS[0].persona,
        source: sharedSong ? 'share-link' : bootSession ? 'autosave' : 'starter-deck',
      },
    ),
  );

  const startProject = projectToLegacy(bootDocument.project);
  const startPersona = bootDocument.project.metadata.persona;

  const [presetIndex, setPresetIndex] = useState(sharedSong || bootSession ? -1 : 0);
  const [deckPersona, setDeckPersona] = useState<PersonaId>(startPersona);
  const deckPersonaRef = useRef(deckPersona);
  deckPersonaRef.current = deckPersona;

  const [project, setProject] = useState<SongProject>(() => cloneProject(startProject));
  const projectRef = useRef(project);

  const universalRef = useRef<UniversalProject>(bootDocument.project);
  const [dynamicChannels, setDynamicChannels] = useState<TrackChannel[]>(() =>
    selectDynamicChannels(bootDocument.project),
  );
  const [masterFx, setMasterFxState] = useState<MasterFxRack>(() =>
    masterFxOf(bootDocument.project),
  );
  const [spatial, setSpatialState] = useState<SpatialConfig | null>(() =>
    spatialOf(bootDocument.project),
  );

  const engineRef = useRef<AudioEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new AudioEngine(project, deckPersona);
  }
  const engine = engineRef.current;

  const [snapshot, setSnapshot] = useState<EngineSnapshot>(() => engine.getSnapshot());
  const [trackMix, setTrackMix] = useState<TrackMix>(() => emptyTrackMix());
  const trackMixRef = useRef(trackMix);
  trackMixRef.current = trackMix;

  const [channels, setChannels] = useState<ChannelMix>(() => emptyChannels());
  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  const [workspace, setWorkspace] = useState<WorkspaceId>('studio');
  const { history, record: recordHistory, clear: clearHistory, takeUndo, takeRedo } = useDeckHistory();
  const sessionStarted = useRef(Date.now());

  const [saveState, setSaveState] = useState<'saved' | 'dirty'>('saved');
  const [motion, setMotion] = useState<'full' | 'reduced'>('full');
  const [ghostOpen, setGhostOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches,
  );
  const [locks, setLocks] = useState<StudioLocks>(() => createEmptyLocks());
  const locksRef = useRef(locks);
  locksRef.current = locks;

  const [selectedTrack, setSelectedTrack] = useState<TrackId | null>(null);
  const selectedTrackRef = useRef(selectedTrack);
  selectedTrackRef.current = selectedTrack;

  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    project.sections[0]?.id ?? null,
  );
  const selectedSectionIdRef = useRef(selectedSectionId);
  selectedSectionIdRef.current = selectedSectionId;

  const [stageExpanded, setStageExpanded] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
  const [bridgeToken, setBridgeToken] = useState('');
  const [macroTouch, setMacroTouch] = useState<Record<MacroId, number>>({
    drive: 0,
    sidechain: 0,
    swing: 0,
    filter: 0,
  });
  const touchMacro = useCallback(
    (id: MacroId) => setMacroTouch((current) => ({ ...current, [id]: current[id] + 1 })),
    [],
  );

  // Sonic DNA
  const [dna, setDna] = useState<SonicDNA>(() => loadDna());
  const dominant = dominantPersona(dna);
  const [skinPreview, setSkinPreview] = useState<PersonaId | null>(
    sharedSong?.persona ?? null,
  );
  const skinPersona = skinPreview ?? dominant.persona;
  const [skinVariant, setSkinVariant] = useState<SkinVariantId | null>(() => loadSkinVariantId());
  const skin = effectiveSkin(skinPersona, skinVariant);
  const [dnaPulse, setDnaPulse] = useState(0);

  const [uiSounds, setUiSounds] = useState(true);
  const uiSoundsRef = useRef(uiSounds);
  uiSoundsRef.current = uiSounds;

  // 808 editor + hook voice
  const [bassParams, setBassParams] = useState<Titan808Params>(() => engine.getBassParams());
  const bassParamsRef = useRef(bassParams);
  bassParamsRef.current = bassParams;

  const [bassAutomation, setBassAutomation] = useState<number[] | null>(null);
  const bassAutomationRef = useRef(bassAutomation);
  bassAutomationRef.current = bassAutomation;

  const [hookVoice, setHookVoice] = useState<HookVoice>(() => engine.getSnapshot().hookVoice);

  // Instrument rack, vault, note editing, ensembles & preferences
  const [vault, setVault] = useState<{ mode: VaultMode; channelId?: string } | null>(null);
  const [palette, setPalette] = useState<{ mode: VaultMode; channelId?: string } | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [pianoRollOpen, setPianoRollOpen] = useState(false);
  const pianoRollOpenRef = useRef(pianoRollOpen);
  pianoRollOpenRef.current = pianoRollOpen;

  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [preferences, setPreferences] = useState<AdaptivePreferences>(() => loadPreferences());
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;

  useEffect(() => {
    setSnapshot(engine.getSnapshot());
    return engine.subscribe((next) => {
      setSnapshot((current) => (lowFreqSnapshotChanged(current, next) ? next : current));
    });
  }, [engine]);

  useEffect(() => {
    const document = universalRef.current;
    engine.setTimeSignature(document.musical.timeSignature);
    engine.setAcousticSpace(document.acoustics);
    engine.setMasterFx(document.masterFx ?? null);
  }, [engine]);

  /* ---------------- narration ---------------- */

  const { pills, cursor, stageFeedback, agentFlash, pushPill, showFeedback, showCursor, flashTrack } =
    useStageNarration();

  /* ---------------- project history ---------------- */

  const commitProject = useCallback(
    (
      next: SongProject,
      label: string,
      coalesceKey?: string,
      universalBefore: UniversalProject = universalRef.current,
    ) => {
      recordHistory(label, projectRef.current, universalBefore, coalesceKey);
      projectRef.current = next;
      setProject(next);
      setSaveState('dirty');
    },
    [recordHistory],
  );

  const applyUniversalDocument = useCallback(
    (
      next: UniversalProject,
      options: { mixOnly?: boolean; record?: string; coalesceKey?: string } = {},
    ): TrackChannel[] => {
      const previous = universalRef.current;
      if (options.record) {
        recordHistory(options.record, projectRef.current, previous, options.coalesceKey);
      }
      universalRef.current = next;
      const extras = selectDynamicChannels(next);
      setDynamicChannels(extras);
      setMasterFxState(masterFxOf(next));
      setSpatialState(spatialOf(next));

      if (options.mixOnly) {
        engine.applyDynamicChannelMix(extras);
      } else {
        engine.setDynamicChannels(extras);
        engine.setDynamicSectionActivity(next.sections);
      }

      engine.setArrangementAutomation(next.automation ?? null);
      engine.setMasterFx(next.masterFx ?? null);

      if (previous.musical.timeSignature !== next.musical.timeSignature) {
        engine.setTimeSignature(next.musical.timeSignature);
      }
      if (previous.acoustics.id !== next.acoustics.id) {
        engine.setAcousticSpace(next.acoustics);
      }
      setSaveState('dirty');
      return extras;
    },
    [engine, recordHistory],
  );

  const rememberPreference = useCallback(
    (update: (current: AdaptivePreferences) => AdaptivePreferences) => {
      setPreferences((current) => {
        const next = update(current);
        savePreferences(next);
        return next;
      });
    },
    [],
  );

  const toggleFavorite = useCallback((instrumentId: string) => {
    setFavorites((current) => {
      const next = current.includes(instrumentId)
        ? current.filter((id) => id !== instrumentId)
        : [...current, instrumentId];
      saveFavorites(next);
      return next;
    });
  }, []);

  const auditionInstrument = useCallback(
    (instrumentId: string) => {
      void engine.previewInstrument(instrumentId).then((played) => {
        if (!played) pushPill('⚠️ That instrument is not in the catalog', 'warn');
      });
    },
    [engine, pushPill],
  );

  const addInstrument = useCallback(
    (instrumentId: string) => {
      const definition = getInstrument(instrumentId);
      if (!definition) return;

      const before = new Set(universalRef.current.tracks.map((track) => track.id));
      const next = addTrackChannel(universalRef.current, {
        role: definition.role,
        name: definition.name,
        instrumentId,
      });
      const extras = applyUniversalDocument(next, { record: `Added ${definition.name}` });
      const added = extras.find((channel) => !before.has(channel.id)) ?? extras[extras.length - 1];

      if (added) setSelectedChannelId(added.id);
      setRecents((current) => rememberRecent(current, instrumentId));
      rememberPreference((current) => rememberInstrument(current, instrumentId));
      setVault(null);
      pushPill(`🎹 Added ${definition.name} · ${definition.category}`, 'success');
    },
    [applyUniversalDocument, pushPill, rememberPreference],
  );

  const swapInstrument = useCallback(
    (channelId: string, instrumentId: string) => {
      const definition = getInstrument(instrumentId);
      if (!definition) return;
      const defaults = channelDefaultsFor(definition);
      const next = updateTrackChannel(universalRef.current, channelId, {
        instrumentId,
        category: defaults.category,
        role: defaults.role,
        reverbSend: defaults.reverbSend,
        sidechainAmount: defaults.sidechainAmount,
        instrumentSettings: { ...defaults.settings },
      });
      applyUniversalDocument(next, { record: `Swapped to ${definition.name}` });
      setSelectedChannelId(channelId);
      setRecents((current) => rememberRecent(current, instrumentId));
      rememberPreference((current) => rememberInstrument(current, instrumentId));
      setVault(null);
      pushPill(`🔁 Swapped to ${definition.name}`, 'success');
    },
    [applyUniversalDocument, pushPill, rememberPreference],
  );

  const removeInstrument = useCallback(
    (channelId: string) => {
      const channel = universalRef.current.tracks.find((track) => track.id === channelId);
      if (!channel) return;
      applyUniversalDocument(removeTrackChannel(universalRef.current, channelId), {
        record: `Removed ${channel.name}`,
      });
      setSelectedChannelId((current) => (current === channelId ? null : current));
      if (pianoRollOpenRef.current) setPianoRollOpen(false);
      pushPill(`🗑 Removed ${channel.name}`, 'warn');
    },
    [applyUniversalDocument, pushPill],
  );

  const editChannelNotes = useCallback(
    (channelId: string, notes: TrackChannel['notes'], label: string) => {
      applyUniversalDocument(updateTrackChannel(universalRef.current, channelId, { notes }), {
        record: label || 'Edited notes',
        coalesceKey: `notes-${channelId}`,
      });
    },
    [applyUniversalDocument],
  );

  const mixDynamicChannel = useCallback(
    (
      channelId: string,
      patch: { volume?: number; pan?: number; mute?: boolean; solo?: boolean },
    ) => {
      applyUniversalDocument(updateTrackChannel(universalRef.current, channelId, patch), {
        mixOnly: true,
        record: 'Moved a channel fader',
        coalesceKey: `dynamic-mix-${channelId}`,
      });
    },
    [applyUniversalDocument],
  );

  const drawAutomation = useCallback(
    (next: ArrangementAutomation, label: string) => {
      applyUniversalDocument(
        { ...universalRef.current, automation: next },
        { record: label, coalesceKey: 'draw-automation' },
      );
    },
    [applyUniversalDocument],
  );

  const changeChannelStrip = useCallback(
    (channelId: string, patch: Partial<ChannelStrip>) => {
      const document = universalRef.current;
      const channel = document.tracks.find((entry) => entry.id === channelId);
      if (!channel) return;
      const base = channelStripOf(channel);
      const strip: ChannelStrip = {
        ...base,
        ...patch,
        ...(patch.compressor !== undefined
          ? {
              compressor:
                normalizeCompressor({ ...(base.compressor ?? { enabled: true }), ...patch.compressor }) ??
                base.compressor,
            }
          : {}),
      };
      applyUniversalDocument(updateTrackChannel(document, channelId, { strip }), {
        mixOnly: true,
        record: `Adjusted ${channel.name} strip`,
        coalesceKey: `strip-${channelId}`,
      });
    },
    [applyUniversalDocument],
  );

  const changeMasterFx = useCallback(
    (next: MasterFxRack) => {
      const rack = normalizeFxRack(next);
      const document = universalRef.current;
      applyUniversalDocument(
        {
          ...document,
          ...(rack.units.length > 0 ? { masterFx: rack } : { masterFx: undefined }),
          metadata: { ...document.metadata, updatedAt: Date.now() },
        },
        { mixOnly: true, record: 'Changed master FX rack', coalesceKey: 'master-fx' },
      );
    },
    [applyUniversalDocument],
  );

  const changeSpatial = useCallback(
    (next: SpatialConfig | null) => {
      const document = universalRef.current;
      const active = next && next.mode !== 'off' ? next : undefined;
      applyUniversalDocument(
        {
          ...document,
          ...(active ? { spatial: active } : { spatial: undefined }),
          metadata: { ...document.metadata, updatedAt: Date.now() },
        },
        { mixOnly: true, record: 'Changed spatial stage', coalesceKey: 'spatial' },
      );
    },
    [applyUniversalDocument],
  );

  const retryChannelSamples = useCallback(
    (channelId: string) => {
      void engine.retryChannelSamples(channelId).then((retried) => {
        pushPill(
          retried ? '🎛 Retrying samples for that channel…' : '⚠️ That channel has no sampler to retry',
          retried ? 'info' : 'warn',
        );
      });
    },
    [engine, pushPill],
  );

  const loadEnsemble = useCallback(
    (id: EnsembleId, mode: EnsembleMode) => {
      const ensemble = getEnsemble(id);
      if (!ensemble) return;

      const previousUniversal = universalRef.current;
      const result = applyEnsemble(previousUniversal, id, mode);
      const extras = applyUniversalDocument(result.project);
      const legacy = projectToLegacy(result.project);

      if (mode === 'replace') {
        const cleared = { ...legacy.tracks };
        for (const trackId of TRACK_IDS) {
          cleared[trackId] = legacy.tracks[trackId].map((event) => ({ ...event, active: false }));
          engine.setTrackPattern(trackId, cleared[trackId]);
        }
        commitProject({ ...legacy, tracks: cleared }, `Loaded ${ensemble.name}`, undefined, previousUniversal);
      } else {
        commitProject(legacy, `Added ${ensemble.name}`, undefined, previousUniversal);
      }

      engine.setBpm(legacy.bpm);
      engine.setSwing(legacy.swing);
      engine.setScale(legacy.scale);
      engine.setSections(legacy.sections);
      setSelectedSectionId(legacy.sections[0]?.id ?? null);
      setSelectedChannelId(extras[0]?.id ?? null);
      rememberPreference((current) => rememberGenre(current, ensemble.genre));
      pushPill(
        `${mode === 'replace' ? '🎼 Replaced with' : '🎻 Added'} ${ensemble.name} · ${ensemble.bpm} BPM`,
        'success',
      );
    },
    [applyUniversalDocument, commitProject, engine, pushPill, rememberPreference],
  );

  const composePrompt = useCallback(
    (prompt: string) => {
      const edit = applyPromptEdits(prompt, universalRef.current);
      if (edit) {
        const previousUniversal = universalRef.current;
        applyUniversalDocument(edit.project, { record: 'Edited from prompt' });
        const legacy = projectToLegacy(edit.project);
        commitProject(legacy, 'Edited from prompt', undefined, previousUniversal);
        engine.setBpm(legacy.bpm);
        engine.setSwing(legacy.swing);
        engine.setScale(legacy.scale);
        engine.setSections(legacy.sections);
        engine.prewarmInstruments(edit.project.tracks.map((channel) => channel.instrumentId));
        pushPill(`✏️ ${edit.changes.join(' · ')}`, 'success');
        return;
      }

      let result: ReturnType<typeof composeFromPrompt>;
      try {
        result = composeFromPrompt(prompt, { persona: deckPersonaRef.current }, preferencesRef.current);
      } catch (error) {
        pushPill(
          `⚠️ Could not compose that brief — ${error instanceof Error ? error.message : 'unknown error'}`,
          'warn',
        );
        return;
      }

      const previousUniversal = universalRef.current;
      const extras = applyUniversalDocument(result.project);
      const cleared = { ...result.legacy.tracks };
      for (const trackId of TRACK_IDS) {
        cleared[trackId] = result.legacy.tracks[trackId].map((event) => ({ ...event, active: false }));
        engine.setTrackPattern(trackId, cleared[trackId]);
      }
      commitProject(
        { ...result.legacy, tracks: cleared },
        'Composed from prompt',
        undefined,
        previousUniversal,
      );
      engine.setBpm(result.legacy.bpm);
      engine.setSwing(result.legacy.swing);
      engine.setScale(result.legacy.scale);
      engine.setSections(result.legacy.sections);
      setSelectedSectionId(result.legacy.sections[0]?.id ?? null);
      setSelectedChannelId(extras[0]?.id ?? null);
      setDeckPersona(result.summary.persona);
      engine.prewarmInstruments(result.project.tracks.map((channel) => channel.instrumentId));
      pushPill(
        `🎼 ${result.summary.title} · ${result.summary.style} · ${result.summary.bpm} BPM · ${result.summary.bars} bars`,
        'success',
      );
      const warning = result.warnings[0];
      if (warning) pushPill(`⚠️ ${warning.message}`, 'warn');
    },
    [applyUniversalDocument, commitProject, engine, pushPill],
  );

  const changeMeter = useCallback(
    (signature: UniversalProject['musical']['timeSignature']) => {
      const next: UniversalProject = {
        ...universalRef.current,
        musical: { ...universalRef.current.musical, timeSignature: signature },
        metadata: { ...universalRef.current.metadata, updatedAt: Date.now() },
      };
      applyUniversalDocument(next, { record: `Meter · ${signature}` });
      pushPill(`🎚 Meter · ${signature}`, 'info');
    },
    [applyUniversalDocument, pushPill],
  );

  const commitMusical = useCallback(
    (musical: UniversalProject['musical'], label: string, coalesceKey?: string) => {
      const previousUniversal = universalRef.current;
      const merged = syncUniversalFromLegacy(previousUniversal, projectRef.current, {
        channels: channelsRef.current,
        persona: deckPersonaRef.current,
      });
      const next: UniversalProject = {
        ...merged,
        musical,
        metadata: { ...merged.metadata, updatedAt: Date.now() },
      };
      applyUniversalDocument(next);
      const legacy = projectToLegacy(next);
      commitProject(legacy, label, coalesceKey, previousUniversal);
      engine.syncProject(legacy, deckPersonaRef.current);
    },
    [applyUniversalDocument, commitProject, engine],
  );

  const changeGroove = useCallback(
    (template: GrooveTemplateId) => {
      commitMusical(
        { ...universalRef.current.musical, grooveTemplate: template },
        `Groove · ${template}`,
      );
      pushPill(`🥁 Groove · ${template}`, 'info');
    },
    [commitMusical, pushPill],
  );

  const changeHumanize = useCallback(
    (amount: number) => {
      const humanize = Math.min(1, Math.max(0, amount));
      commitMusical(
        { ...universalRef.current.musical, humanize },
        `Humanise · ${Math.round(humanize * 100)}%`,
        'humanize',
      );
    },
    [commitMusical],
  );

  const changeAcousticSpace = useCallback(
    (spaceId: UniversalProject['acoustics']['id']) => {
      applyUniversalDocument(
        {
          ...universalRef.current,
          acoustics: { ...ACOUSTIC_SPACES[spaceId] },
          metadata: { ...universalRef.current.metadata, updatedAt: Date.now() },
        },
        { record: `Space · ${ACOUSTIC_SPACES[spaceId].name}` },
      );
      pushPill(`🏛 Space · ${ACOUSTIC_SPACES[spaceId].name}`, 'info');
    },
    [applyUniversalDocument, pushPill],
  );

  const previewPrompt = useCallback(
    (prompt: string): string[] | null =>
      applyPromptEdits(prompt, universalRef.current)?.changes ?? null,
    [],
  );

  const undo = useCallback(() => {
    const entry = takeUndo(projectRef.current, universalRef.current);
    if (!entry) return;
    projectRef.current = entry.value;
    setProject(entry.value);
    setSaveState('dirty');
    applyUniversalDocument(entry.universal);
    engine.syncProject(entry.value, deckPersonaRef.current);
    pushPill(`↺ Undone · ${entry.label}`, 'info');
  }, [applyUniversalDocument, engine, pushPill, takeUndo]);

  const redo = useCallback(() => {
    const entry = takeRedo(projectRef.current, universalRef.current);
    if (!entry) return;
    projectRef.current = entry.value;
    setProject(entry.value);
    setSaveState('dirty');
    applyUniversalDocument(entry.universal);
    engine.syncProject(entry.value, deckPersonaRef.current);
    pushPill(`↻ Redone · ${entry.label}`, 'info');
  }, [applyUniversalDocument, engine, pushPill, takeRedo]);

  /* ---------------- sonic dna learning ---------------- */

  const sampleNow = useCallback((): DnaSample => {
    const snap = engine.getSnapshot();
    const padHits = projectRef.current.tracks.pad.filter((event) => event.active);
    const padWidth =
      padHits.length > 0 ? padHits.filter((event) => event.accent).length / padHits.length : 0;

    return {
      bpm: snap.bpm,
      drive: snap.drive,
      sidechain: snap.sidechain,
      swing: snap.swing,
      filterHz: snap.filterHz,
      padWidth,
    };
  }, [engine]);

  const learn = useCallback(
    (heardSeconds = 0) => {
      const sample = sampleNow();
      setDna((current) => learnFromListening(current, sample, heardSeconds));
    },
    [sampleNow],
  );

  const lastManualFold = useRef(0);
  const noteManualSignal = useCallback(() => {
    const now = performance.now();
    if (now - lastManualFold.current < 600) return;
    lastManualFold.current = now;
    learn(3);
  }, [learn]);

  useEffect(() => {
    if (!snapshot.playing) return;
    let seconds = 0;
    const timer = window.setInterval(() => {
      seconds += 1;
      if (seconds % BPM_LISTEN_THRESHOLD_SEC === 0) {
        learn(BPM_LISTEN_THRESHOLD_SEC);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [snapshot.playing, snapshot.bpm, learn]);

  /* ---------------- tweens ---------------- */

  const tweens = useRef(new Map<string, number>());

  const cancelTweens = useCallback(() => {
    for (const frame of tweens.current.values()) cancelAnimationFrame(frame);
    tweens.current.clear();
  }, []);

  const tweenMacro = useCallback(
    (
      key: string,
      from: number,
      to: number,
      apply: (value: number) => void,
      durationMs = 680,
    ) => {
      const running = tweens.current.get(key);
      if (running !== undefined) cancelAnimationFrame(running);

      if (!Number.isFinite(from) || Math.abs(to - from) < 0.002) {
        tweens.current.delete(key);
        apply(to);
        return;
      }

      const startedAt = performance.now();
      const frame = (now: number) => {
        const t = Math.min(1, (now - startedAt) / durationMs);
        const eased = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
        apply(from + (to - from) * eased);
        if (t < 1) tweens.current.set(key, requestAnimationFrame(frame));
        else tweens.current.delete(key);
      };

      tweens.current.set(key, requestAnimationFrame(frame));
    },
    [],
  );

  useEffect(
    () => () => {
      for (const frame of tweens.current.values()) cancelAnimationFrame(frame);
      tweens.current.clear();
    },
    [],
  );

  /* ---------------- agent bridge ---------------- */

  const bridge = useAgentBridge({
    engine,
    universalRef,
    project,
    dna,
    dominantPersona: dominant.persona,
    dynamicChannels,
    bridgeToken,
    applyUniversalDocument,
    setSelectedSectionId,
    setSelectedChannelId,
    setDeckPersona,
    pushPill,
  });

  /* ---------------- edits & presets ---------------- */

  const retuneDynamicChannels = useCallback(
    (next: ScaleName) => {
      const result = retuneProject(universalRef.current, next);
      if (result.project === universalRef.current) return;
      applyUniversalDocument({
        ...result.project,
        metadata: { ...result.project.metadata, updatedAt: Date.now() },
      });
    },
    [applyUniversalDocument],
  );

  const changeScale = useCallback(
    (next: ScaleName) => {
      const previousUniversal = universalRef.current;
      retuneDynamicChannels(next);
      commitProject({ ...projectRef.current, scale: next }, 'Changed key', undefined, previousUniversal);
      engine.setScale(next);
      setDna((current) => ({ ...current, preferredScale: next, updatedAt: Date.now() }));
    },
    [commitProject, engine, retuneDynamicChannels],
  );

  const editStep = useCallback(
    (trackId: TrackId, step: number, patch: Partial<StepEvent>) => {
      engine.playUiClick('pad');
      const current = projectRef.current;
      const steps = current.tracks[trackId].map((event) =>
        event.step === step ? { ...event, ...patch } : event,
      );
      const next: SongProject = { ...current, tracks: { ...current.tracks, [trackId]: steps } };
      commitProject(next, `Edited ${trackId}`, `step-${trackId}`);
      engine.setTrackPattern(trackId, steps);
    },
    [commitProject, engine],
  );

  const replacePattern = useCallback(
    (trackId: TrackId, steps: StepEvent[], label = `Edited ${trackId}`) => {
      const current = projectRef.current;
      const next: SongProject = { ...current, tracks: { ...current.tracks, [trackId]: steps } };
      commitProject(next, label);
      engine.setTrackPattern(trackId, steps);
    },
    [commitProject, engine],
  );

  const changeMix = useCallback(
    (trackId: TrackId, patch: Partial<TrackMixState>) => {
      engine.playUiClick('toggle');
      const next: TrackMix = {
        ...trackMixRef.current,
        [trackId]: { ...trackMixRef.current[trackId], ...patch },
      };
      trackMixRef.current = next;
      setTrackMix(next);
      engine.setTrackMix(next);
    },
    [engine],
  );

  const changeChannel = useCallback(
    (trackId: TrackId, patch: Partial<ChannelState>) => {
      setChannels((current) => ({
        ...current,
        [trackId]: { ...current[trackId], ...patch },
      }));
      if (patch.volume !== undefined) engine.setTrackVolume(trackId, patch.volume);
      if (patch.pan !== undefined) engine.setTrackPan(trackId, patch.pan);
    },
    [engine],
  );

  const toggleTransport = useCallback(() => {
    if (engine.isPlaying) engine.stop();
    else void engine.start();
  }, [engine]);

  const stopAndRewind = useCallback(() => {
    engine.stop();
    engine.jumpToSection(0);
    setSelectedSectionId(projectRef.current.sections[0]?.id ?? null);
  }, [engine]);

  const commitSections = useCallback(
    (sections: SongProject['sections'], label: string, key?: string) => {
      commitProject({ ...projectRef.current, sections }, label, key);
      engine.setSections(sections);
      if (!sections.some((section) => section.id === selectedSectionIdRef.current)) {
        setSelectedSectionId(sections[0]?.id ?? null);
      }
    },
    [commitProject, engine],
  );

  const changeBassParams = useCallback(
    (patch: Partial<Titan808Params>) => {
      setBassParams((current) => ({ ...current, ...patch }));
      engine.setBassParams(patch);
      noteManualSignal();
    },
    [engine, noteManualSignal],
  );

  const changeAutomation = useCallback(
    (points: number[] | null) => {
      setBassAutomation(points);
      engine.setBassAutomation(points);
    },
    [engine],
  );

  const changeHookVoice = useCallback(
    (voice: HookVoice) => {
      setHookVoice(voice);
      engine.setHookVoice(voice);
      pushPill(`🎹 Lead voice · ${voice}`, 'info');
    },
    [engine, pushPill],
  );

  const toggleTrackLock = useCallback(
    (trackId: TrackId) => {
      setLocks((current) => {
        const next = { ...current, tracks: { ...current.tracks, [trackId]: !current.tracks[trackId] } };
        pushPill(
          next.tracks[trackId]
            ? `🔒 ${trackId} locked — agent writes refused`
            : `🔓 ${trackId} open to the agent`,
          next.tracks[trackId] ? 'warn' : 'info',
        );
        return next;
      });
    },
    [pushPill],
  );

  const toggleMacroLock = useCallback((macro: keyof StudioLocks['macros']) => {
    setLocks((current) => ({
      ...current,
      macros: { ...current.macros, [macro]: !current.macros[macro] },
    }));
  }, []);

  const toggleArrangementLock = useCallback(() => {
    setLocks((current) => ({ ...current, arrangement: !current.arrangement }));
  }, []);

  const librarySetCurrentProjectIdRef = useRef<(id: string | null) => void>(() => undefined);

  const selectPreset = useCallback(
    (index: number) => {
      const entry = STARTER_PRESETS[index];
      if (!entry) return;

      const next = cloneProject(entry.project);
      const document = migrateProject(entry.project, {
        persona: entry.persona,
        source: 'starter-deck',
      }).project;
      const cleared = emptyTrackMix();
      const nextChannels = emptyChannels();

      universalRef.current = document;
      setDynamicChannels([]);
      engine.setDynamicChannels([]);
      engine.setDynamicSectionActivity(document.sections);

      bridge.dispatcher.clear();
      cancelTweens();
      setPresetIndex(index);
      setDeckPersona(entry.persona);
      clearHistory();
      projectRef.current = next;
      setProject(next);
      trackMixRef.current = cleared;
      setTrackMix(cleared);
      channelsRef.current = nextChannels;
      setChannels(nextChannels);
      setSelectedTrack(null);
      setSelectedSectionId(next.sections[0]?.id ?? null);
      librarySetCurrentProjectIdRef.current(null);
      setBassAutomation(null);
      engine.setBassAutomation(null);
      engine.loadProject(next, entry.persona);
      engine.setTrackMix(cleared);
      setHookVoice(engine.getSnapshot().hookVoice);
      setBassParams(engine.getBassParams());
      pushPill(`🎛 Loaded ${next.title} · ${SKINS[entry.persona].short}`, 'info');
    },
    [bridge.dispatcher, cancelTweens, clearHistory, engine, pushPill],
  );

  const library = useProjectLibraryState({
    bootSession,
    workspace,
    bridgeToken,
    engine,
    dispatcher: bridge.dispatcher,
    cancelTweens,
    projectRef,
    universalRef,
    channelsRef,
    deckPersonaRef,
    trackMixRef,
    cloneProject,
    emptyChannels,
    commitProject,
    applyUniversalDocument,
    setProject,
    setDynamicChannels,
    clearHistory,
    setPresetIndex,
    setDeckPersona,
    setChannels,
    setSelectedTrack,
    setSelectedSectionId,
    setHookVoice,
    setBassAutomation,
    selectPreset,
    pushPill,
  });
  librarySetCurrentProjectIdRef.current = library.setCurrentProjectId;

  useDeckEffects({
    engine,
    dna,
    skinPersona,
    skinVariant,
    motion,
    uiSounds,
    channels,
    dynamicChannels,
    project,
    deckPersona,
    universalRef,
    projectRef,
    onAutosaved: (payload) => {
      library.setSession(payload);
      setSaveState('saved');
    },
    setProjects: library.setProjects,
    setTrash: library.setTrash,
    locks,
    bridgeStatus: bridge.bridgeStatus,
    bridgeToken,
  });

  const exportActions = useExportActions({
    engine,
    projectRef,
    universalRef,
    channelsRef,
    deckPersonaRef,
    bassParamsRef,
    bassAutomationRef,
    cloneProject,
    setProject,
    applyUniversalDocument,
    pushPill,
  });

  /* ---------------- sonic dna controls ---------------- */

  const keepTrack = useCallback(
    (trackId: TrackId) => {
      const pattern = projectRef.current.tracks[trackId].map((event) => ({ ...event }));
      const personaId = deckPersonaRef.current;
      setDna((current) => keepPattern(current, { trackId, pattern, persona: personaId }));
      setDnaPulse((value) => value + 1);
      pushPill(
        `🔥 Kept this ${trackId} pattern · ${SKINS[personaId].short} +${KEEP_BONUS}`,
        'success',
      );
    },
    [pushPill],
  );

  const previewDna = useCallback(
    (next: PersonaId | null) => {
      setSkinPreview(next);
      pushPill(
        next ? `🎛 Previewing the ${SKINS[next].name} deck` : '🎛 Following your Sonic DNA',
        'info',
      );
    },
    [pushPill],
  );

  const resetDna = useCallback(() => {
    clearStoredDna();
    setDna(createDefaultDna());
    setSkinPreview(null);
    setDnaPulse((value) => value + 1);
    pushPill('🤖 Sonic DNA reset · clean baseline profile', 'warn');
  }, [pushPill]);

  /* ---------------- creator utilities ---------------- */

  const toggleUiSounds = useCallback(() => {
    const next = !uiSoundsRef.current;
    uiSoundsRef.current = next;
    setUiSounds(next);
    engine.setUiSounds(next);
    if (next) engine.playUiClick('toggle');
  }, [engine]);

  const mutateTrack = useCallback(
    (trackId: TrackId = selectedTrackRef.current ?? 'drums') => {
      const current = projectRef.current;
      const key = current.scale;
      const seed = ((current.variationSeed ?? 0) + 1) >>> 0;
      const next: SongProject = {
        ...current,
        variationSeed: seed,
        tracks: { ...current.tracks, [trackId]: mutatePattern(trackId, key, seed) },
      };
      commitProject(next, `Mutated ${trackId}`);
      engine.setTrackPattern(trackId, next.tracks[trackId]);
      engine.playUiClick('pad');
      pushPill(`🎲 Mutated ${trackId} · seed ${seed} · ${getScale(key).label}`, 'info');
    },
    [commitProject, engine, pushPill],
  );

  const evolveTrack = useCallback(
    (trackId: TrackId = selectedTrackRef.current ?? 'drums') => {
      const current = projectRef.current;
      const seed = ((current.variationSeed ?? 0) + 1) >>> 0;
      const evolved = evolveLanePattern(current, trackId, seed);
      const next: SongProject = {
        ...current,
        variationSeed: seed,
        tracks: { ...current.tracks, [trackId]: evolved.steps },
      };
      commitProject(next, `Evolved ${trackId}`);
      engine.setTrackPattern(trackId, next.tracks[trackId]);
      engine.playUiClick('pad');
      pushPill(
        `✨ Evolved ${trackId} · ${Math.round(evolved.score * 100)}% fit · ${getScale(current.scale).label}`,
        'success',
      );
    },
    [commitProject, engine, pushPill],
  );

  const toggleTransitions = useCallback(() => {
    const current = projectRef.current;
    const nextEnabled = !(current.transitions === true);
    const next: SongProject = {
      ...current,
      transitions: nextEnabled ? true : undefined,
    };
    commitProject(next, nextEnabled ? 'Enabled transition FX & fills' : 'Disabled transition FX & fills');
    engine.setTransitions(nextEnabled);
    engine.playUiClick('toggle');
    pushPill(
      nextEnabled ? '⚡ Transition FX & bar-4/8 fills enabled' : 'Transition FX & fills disabled',
      'info',
    );
  }, [commitProject, engine, pushPill]);

  const cycleTrackLength = useCallback(
    (trackId: TrackId) => {
      const current = projectRef.current;
      const options = [16, 8, 4, 2, 1];
      const now = trackLength(current, trackId);
      const nextLength = options[(options.indexOf(now) + 1) % options.length] ?? 16;
      const next: SongProject = {
        ...current,
        trackLengths: { ...current.trackLengths, [trackId]: nextLength },
      };
      commitProject(next, `Set ${trackId} loop length`, `length-${trackId}`);
      engine.playUiClick('toggle');
      pushPill(`🔁 ${trackId} loops every ${nextLength} step${nextLength === 1 ? '' : 's'}`, 'info');
    },
    [commitProject, engine, pushPill],
  );

  const changeTempo = useCallback(
    (nextBpm: number) => {
      const bpm = Math.max(40, Math.min(240, Math.round(nextBpm)));
      commitProject({ ...projectRef.current, bpm }, 'Changed tempo', 'tempo');
      universalRef.current = {
        ...universalRef.current,
        musical: { ...universalRef.current.musical, bpm },
      };
      engine.setBpm(bpm);
    },
    [commitProject, engine],
  );

  const applyReference = useCallback(
    (bpm: number, key: ScaleName) => {
      const rounded = Math.max(40, Math.min(240, Math.round(bpm)));
      const document = universalRef.current;
      const root = key.split('_')[0] as UniversalProject['musical']['key'];
      const nextDocument: UniversalProject = {
        ...document,
        musical: { ...document.musical, bpm: rounded, scale: key, key: root },
      };
      commitProject(
        { ...projectRef.current, bpm: rounded, scale: key },
        'Matched reference tempo and key',
        undefined,
        document,
      );
      universalRef.current = nextDocument;
      engine.setBpm(rounded);
      engine.setScale(key);
      pushPill(`🎯 Matched ${rounded} BPM · ${getScale(key).label}`, 'success');
    },
    [commitProject, engine, pushPill],
  );

  /* ---------------- agent action application ---------------- */

  const hitsOf = (pattern: StepEvent[] | undefined): number =>
    pattern?.filter((event) => event.active).length ?? 0;

  const applyAction = (action: AgentAction, remaining: number) => {
    bridge.setAgentQueue(remaining);

    const pending = bridge.pendingRef.current.get(action);
    const source: 'bridge' | 'demo' =
      pending?.source ?? (bridge.demoRunningRef.current ? 'demo' : 'bridge');
    bridge.setActiveSource(source);

    const narration = describeAction(action);
    const finish = (
      status: AgentEventStatus,
      changes: AgentChange[] = [],
      message?: string,
    ) => {
      const text = message ?? narration.message;
      if (pending) {
        bridge.pendingRef.current.delete(action);
        bridge.setEvents((current) =>
          current.map((event) =>
            event.id === pending.id
              ? { ...event, status, changes, message: text }
              : event,
          ),
        );
      } else {
        bridge.recordEvent(action, source, status, changes, text);
      }
      if (status === 'completed') {
        showFeedback(`${narration.label} · ${text}`);
        pushPill(
          narration.message,
          action.type === 'narrate' ? action.tone ?? 'info' : narration.tone,
        );
        showCursor(targetForAction(action, projectRef.current.sections), narration.label);
      } else {
        showFeedback(text);
        pushPill(text, 'warn');
      }
    };

    const blocked = (reason: string) => finish('blocked', [], reason);
    const currentLocks = locksRef.current;

    switch (action.type) {
      case 'set_stage': {
        const current = projectRef.current;
        let next = current;
        if (action.title) next = { ...next, title: action.title };
        if (action.bpm !== undefined) next = { ...next, bpm: action.bpm };
        if (action.scale) next = { ...next, scale: action.scale };
        if (action.swing !== undefined) next = { ...next, swing: action.swing };
        if (action.scale) retuneDynamicChannels(action.scale);
        commitProject(next, 'Agent set the stage');

        if (action.bpm !== undefined) engine.setBpm(action.bpm);
        if (action.scale) engine.setScale(action.scale);
        if (action.swing !== undefined) engine.setSwing(action.swing);
        break;
      }

      case 'sculpt_drums': {
        if (currentLocks.tracks.drums) {
          blocked('🔒 Blocked · kick & perc is locked by you');
          return;
        }
        const before = hitsOf(projectRef.current.tracks.drums);
        const steps = action.pattern
          ? normalizeSteps(action.pattern)
          : drumPatternFromEuclidean(action.euclidean?.pulses ?? 6, action.humanize ?? 0.15);
        replacePattern('drums', steps, 'Agent sculpted drums');
        flashTrack('drums', steps);
        finish('completed', [
          { label: 'Drum hits', from: String(before), to: String(hitsOf(steps)) },
        ]);
        return;
      }

      case 'lay_bassline': {
        if (currentLocks.tracks.bass808) {
          blocked('🔒 Blocked · Titan 808 is locked by you');
          return;
        }
        const before = hitsOf(projectRef.current.tracks.bass808);
        const steps = action.pattern
          ? normalizeSteps(action.pattern)
          : basslineFromDegrees(action.degrees ?? [0, -1, 0, 3, 0, -1], action.glideEvery ?? 0);
        replacePattern('bass808', steps, 'Agent laid a bassline');
        flashTrack('bass808', steps);
        finish('completed', [
          { label: '808 notes', from: String(before), to: String(hitsOf(steps)) },
        ]);
        return;
      }

      case 'add_hook': {
        if (currentLocks.tracks.hook) {
          blocked('🔒 Blocked · lead hook is locked by you');
          return;
        }
        const before = hitsOf(projectRef.current.tracks.hook);
        const steps = action.pattern
          ? normalizeSteps(action.pattern)
          : hookFromDegrees(action.degrees ?? [7, 10, 8, 12]);
        replacePattern('hook', steps, 'Agent wrote a hook');
        flashTrack('hook', steps);
        if (action.voice) changeHookVoice(action.voice);
        finish('completed', [
          { label: 'Hook hits', from: String(before), to: String(hitsOf(steps)) },
        ]);
        return;
      }

      case 'add_pad': {
        if (currentLocks.tracks.pad) {
          blocked('🔒 Blocked · atmos pad is locked by you');
          return;
        }
        const before = hitsOf(projectRef.current.tracks.pad);
        const steps = action.pattern
          ? normalizeSteps(action.pattern)
          : padFromDegrees(action.degrees ?? [0, 2, 4], action.voices ?? 3);
        replacePattern('pad', steps, 'Agent spread the pad');
        flashTrack('pad', steps);
        finish('completed', [
          { label: 'Pad hits', from: String(before), to: String(hitsOf(steps)) },
        ]);
        return;
      }

      case 'set_macros': {
        const current = engine.getSnapshot();
        const changes: AgentChange[] = [];
        let applied = 0;

        if (action.drive !== undefined) {
          if (currentLocks.macros.drive) changes.push({ label: '808 drive', from: 'locked', to: 'kept' });
          else if (current.driveManual)
            changes.push({ label: '808 drive', from: 'manual', to: 'kept' });
          else {
            changes.push({
              label: '808 drive',
              from: `${Math.round(current.drive * 100)}%`,
              to: `${Math.round(action.drive * 100)}%`,
            });
            tweenMacro('drive', current.drive, action.drive, (value) =>
              engine.setDrive(value, { manual: false }),
            );
            touchMacro('drive');
            applied += 1;
          }
        }
        if (action.sidechain !== undefined) {
          if (currentLocks.macros.sidechain)
            changes.push({ label: 'Pump', from: 'locked', to: 'kept' });
          else {
            changes.push({
              label: 'Pump',
              from: `${Math.round(current.sidechain * 100)}%`,
              to: `${Math.round(action.sidechain * 100)}%`,
            });
            tweenMacro('sidechain', current.sidechain, action.sidechain, (value) =>
              engine.setSidechain(value),
            );
            touchMacro('sidechain');
            applied += 1;
          }
        }
        if (action.swing !== undefined) {
          if (currentLocks.macros.swing) changes.push({ label: 'Swing', from: 'locked', to: 'kept' });
          else {
            changes.push({
              label: 'Swing',
              from: `${Math.round(current.swing * 100)}%`,
              to: `${Math.round(action.swing * 100)}%`,
            });
            tweenMacro('swing', current.swing, action.swing, (value) => engine.setSwing(value));
            touchMacro('swing');
            applied += 1;
          }
        }
        if (action.filterHz !== undefined) {
          if (currentLocks.macros.filter) changes.push({ label: 'Cut', from: 'locked', to: 'kept' });
          else if (current.filterManual)
            changes.push({ label: 'Cut', from: 'manual', to: 'kept' });
          else {
            changes.push({
              label: 'Cut',
              from: formatHz(current.filterHz),
              to: formatHz(action.filterHz),
            });
            tweenMacro(
              'filter',
              filterToSlider(current.filterHz) / 100,
              filterToSlider(action.filterHz) / 100,
              (value) => engine.setFilterHz(sliderToFilter(value * 100), { manual: false }),
            );
            touchMacro('filter');
            applied += 1;
          }
        }

        commitProject(
          {
            ...projectRef.current,
            drive:
              currentLocks.macros.drive || current.driveManual
                ? projectRef.current.drive
                : action.drive ?? projectRef.current.drive,
            sidechain: currentLocks.macros.sidechain
              ? projectRef.current.sidechain
              : action.sidechain ?? projectRef.current.sidechain,
            swing: currentLocks.macros.swing
              ? projectRef.current.swing
              : action.swing ?? projectRef.current.swing,
            filterHz:
              currentLocks.macros.filter || current.filterManual
                ? projectRef.current.filterHz
                : action.filterHz ?? projectRef.current.filterHz,
          },
          'Agent moved macros',
        );

        if (applied === 0 && changes.length > 0) {
          const anyLocked = changes.some((change) => change.from === 'locked');
          finish(
            anyLocked ? 'blocked' : 'completed',
            changes,
            anyLocked
              ? '🔒 Blocked · every requested macro is locked'
              : '🎛️ Kept your manual macro positions',
          );
          return;
        }
        finish(
          'completed',
          changes,
          applied < changes.length ? '🎛️ Moved the unlocked macros · manual/locked ones kept' : undefined,
        );
        return;
      }

      case 'add_track': {
        try {
          const document = addTrackChannel(universalRef.current, {
            role: action.role,
            name: action.name,
            instrumentId: action.instrumentId,
            notes: action.notes,
          });
          recordHistory('Agent added a track', projectRef.current, universalRef.current);
          universalRef.current = document;
          const extras = selectDynamicChannels(document);
          setDynamicChannels(extras);
          engine.setDynamicChannels(extras);
          engine.setDynamicSectionActivity(document.sections);
          setSaveState('dirty');
          finish('completed', [
            {
              label: 'Tracks',
              from: String(document.tracks.length - 1),
              to: String(document.tracks.length),
            },
          ]);
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Could not add that track.');
        }
        return;
      }

      case 'remove_track': {
        const document = universalRef.current;
        if (!document.tracks.some((channel) => channel.id === action.trackId)) {
          blocked(`No track with id ${action.trackId} — nothing removed.`);
          return;
        }
        const next = removeTrackChannel(document, action.trackId);
        recordHistory('Agent removed a track', projectRef.current, document);
        universalRef.current = next;
        const extras = selectDynamicChannels(next);
        setDynamicChannels(extras);
        engine.setDynamicChannels(extras);
        engine.setDynamicSectionActivity(next.sections);
        setSaveState('dirty');
        finish('completed', [
          { label: 'Tracks', from: String(document.tracks.length), to: String(next.tracks.length) },
        ]);
        return;
      }

      case 'add_instrument': {
        const definition = getInstrument(action.instrumentId);
        if (!definition) {
          blocked(`Unknown instrument "${action.instrumentId}" — the catalog is authoritative.`);
          return;
        }
        try {
          const before = new Set(universalRef.current.tracks.map((track) => track.id));
          const next = addTrackChannel(universalRef.current, {
            role: definition.role,
            name: action.name ?? definition.name,
            instrumentId: definition.instrumentId,
            notes: action.notes,
          });
          const extras = applyUniversalDocument(next);
          const added = extras.find((channel) => !before.has(channel.id));
          if (added) setSelectedChannelId(added.id);
          setRecents((current) => rememberRecent(current, definition.instrumentId));
          rememberPreference((current) => rememberInstrument(current, definition.instrumentId));
          finish('completed', [
            { label: 'Instrument', from: '—', to: definition.name },
            { label: 'Tracks', from: String(before.size), to: String(extras.length + 4) },
          ]);
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Could not add that instrument.');
        }
        return;
      }

      case 'swap_instrument': {
        const channel = universalRef.current.tracks.find((track) => track.id === action.trackId);
        const definition = getInstrument(action.instrumentId);
        if (!channel) {
          blocked(`No track with id ${action.trackId}.`);
          return;
        }
        if (!definition) {
          blocked(`Unknown instrument "${action.instrumentId}".`);
          return;
        }
        const defaults = channelDefaultsFor(definition);
        const from = channel.instrumentId;
        const next = updateTrackChannel(universalRef.current, action.trackId, {
          instrumentId: definition.instrumentId,
          category: defaults.category,
          role: defaults.role,
          reverbSend: defaults.reverbSend,
          sidechainAmount: defaults.sidechainAmount,
          instrumentSettings: { ...defaults.settings },
        });
        applyUniversalDocument(next);
        rememberPreference((current) => rememberInstrument(current, definition.instrumentId));
        finish('completed', [{ label: 'Voice', from, to: definition.name }]);
        return;
      }

      case 'load_ensemble': {
        const ensemble = getEnsemble(action.ensembleId);
        if (!ensemble) {
          blocked(`Unknown ensemble "${action.ensembleId}".`);
          return;
        }
        loadEnsemble(ensemble.id, action.mode ?? 'add');
        finish('completed', [
          { label: 'Ensemble', from: '—', to: ensemble.name },
          { label: 'Tracks', from: '—', to: String(ensemble.tracks.length) },
        ]);
        return;
      }

      case 'set_meter': {
        changeMeter(action.timeSignature);
        finish('completed', [{ label: 'Meter', from: '—', to: action.timeSignature }]);
        return;
      }

      case 'set_acoustics': {
        changeAcousticSpace(action.space);
        finish('completed', [{ label: 'Space', from: '—', to: action.space }]);
        return;
      }

      case 'write_notation': {
        try {
          const next = applyWriteNotation(universalRef.current, {
            trackId: action.trackId,
            score: action.score,
            kind: action.kind,
            startBar: action.startBar,
            bars: action.bars,
            replace: action.replace,
          });
          applyUniversalDocument(next.project);
          finish('completed', [
            { label: 'Channel', from: action.trackId, to: action.trackId },
            { label: 'Notes added', from: '—', to: String(next.notesAdded) },
            { label: 'Bars', from: String(next.startBar), to: String(next.startBar + next.bars) },
          ]);
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Could not write that notation.');
        }
        return;
      }

      case 'set_channel_strip': {
        const locked = currentLocks.mix?.strips?.[action.trackId] === true;
        if (locked) {
          blocked('🔒 Blocked · this channel strip is locked by you');
          return;
        }
        try {
          const result = applyChannelStripPatch(universalRef.current, action.trackId, action.strip);
          applyUniversalDocument(result.project, { mixOnly: true, record: 'Agent updated a channel strip' });
          finish('completed', [
            { label: 'Channel', from: action.trackId, to: action.trackId },
            { label: 'Fields', from: '—', to: Object.keys(action.strip).join(', ') },
          ]);
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Could not update that strip.');
        }
        return;
      }

      case 'set_fx': {
        if (currentLocks.mix?.fx) {
          blocked('🔒 Blocked · the master FX rack is locked by you');
          return;
        }
        try {
          const result = applyFxAction(universalRef.current, action);
          applyUniversalDocument(result.project, { mixOnly: true, record: 'Agent updated the FX rack' });
          finish('completed', [
            { label: 'FX', from: '—', to: action.op },
            { label: 'Units', from: '—', to: String(result.rack.units.length) },
          ]);
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Could not update the FX rack.');
        }
        return;
      }

      case 'direct_show': {
        applyUniversalDocument(
          { ...universalRef.current, show: { preset: action.preset } },
          { mixOnly: true, record: `Cued ${action.preset} stage show` },
        );
        pushPill(action.note ?? `🎬 Cueing the ${action.preset} stage show`, 'info');
        return;
      }
      case 'set_spatial': {
        if (currentLocks.mix?.spatial) {
          blocked('🔒 Blocked · the spatial stage is locked by you');
          return;
        }
        try {
          const result = applySpatialAction(universalRef.current, action);
          applyUniversalDocument(result.project, {
            mixOnly: true,
            record: 'Agent updated the spatial stage',
          });
          pushPill(action.note ?? '🌌 Spatial stage updated', 'info');
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Spatial change failed');
        }
        return;
      }
      case 'develop_section':
      case 'add_response': {
        try {
          const variation = action.type === 'add_response' ? 'answer' : action.variation;
          const result = applySectionVariation(universalRef.current, {
            sectionIndex: action.sectionIndex,
            variation,
            trackId: action.trackId,
          });
          applyUniversalDocument(result.project);
          finish('completed', [
            { label: 'Section', from: String(result.sectionIndex + 1), to: String(result.sectionIndex + 1) },
            { label: 'Variation', from: '—', to: result.variation },
            { label: 'Notes', from: '—', to: String(result.notesChanged) },
          ]);
        } catch (error) {
          blocked(error instanceof Error ? error.message : 'Could not vary that section.');
        }
        return;
      }

      case 'arrange_timeline': {
        if (currentLocks.arrangement) {
          blocked('🔒 Blocked · the arrangement is locked by you');
          return;
        }
        const sections = sanitizeSections(action.sections);
        const beforeSections = projectRef.current.sections.length;
        const beforeBars = projectRef.current.sections.reduce(
          (sum, section) => sum + section.bars,
          0,
        );
        engine.setSections(sections);
        commitProject({ ...projectRef.current, sections }, 'Agent arranged the timeline');
        setSelectedSectionId(sections[0]?.id ?? null);
        finish('completed', [
          { label: 'Sections', from: String(beforeSections), to: String(sections.length) },
          {
            label: 'Bars',
            from: String(beforeBars),
            to: String(sections.reduce((sum, section) => sum + section.bars, 0)),
          },
        ]);
        return;
      }

      case 'load_project': {
        if (currentLocks.arrangement) {
          blocked('🔒 Blocked · the arrangement is locked by you');
          return;
        }
        const previousTitle = projectRef.current.title;
        const extras = applyUniversalDocument(action.project);
        engine.setBpm(action.project.musical.bpm);
        engine.setSwing(action.project.musical.swing);
        engine.setScale(action.project.musical.scale);
        engine.setSections(projectToLegacy(action.project).sections);
        setSelectedSectionId(action.project.sections[0]?.id ?? null);
        setSelectedChannelId(extras[0]?.id ?? null);
        setDeckPersona(action.project.metadata.persona);
        finish('completed', [
          { label: 'Song', from: previousTitle, to: action.project.title },
          { label: 'Tracks', from: '—', to: String(action.project.tracks.length) },
        ]);
        return;
      }

      case 'transport': {
        if (action.command === 'play') {
          void engine.start();
        } else if (action.command === 'pause' || action.command === 'stop') {
          engine.stop();
        } else {
          const index = action.sectionId
            ? projectRef.current.sections.findIndex((section) => section.id === action.sectionId)
            : 0;
          const target = index >= 0 ? index : 0;
          if (engine.isPlaying) engine.jumpToSection(target);
          else void engine.start().then(() => engine.jumpToSection(target));
        }
        break;
      }

      case 'narrate':
        break;
    }

    finish('completed');
  };

  bridge.applyRef.current = applyAction;

  /* ---------------- derived studio state ---------------- */

  const persona = useMemo(
    () => ({ name: skin.name, accent: skin.accent }),
    [skin.name, skin.accent],
  );
  const scale = useMemo(() => getScale(project.scale), [project.scale]);
  const activeSection = project.sections[snapshot.sectionIndex] ?? project.sections[0];
  const stepMs = stepDurationSec(snapshot.bpm) * 1000;
  const presetDefaults = STARTER_PRESETS[presetIndex]?.project ?? STARTER_PRESETS[0].project;

  const { laneActivity, kickNow, noteNow } = computeLaneActivity(
    project,
    trackMix,
    snapshot.step,
    snapshot.sectionIndex,
    snapshot.playing,
  );
  const selectedChannel = dynamicChannels.find((channel) => channel.id === selectedChannelId) ?? null;

  const knobs: MacroKnob[] = useMemo(
    () => [
      {
        id: 'drive',
        label: skin.macroLabels.drive,
        hint: skin.macroHints.drive,
        target: 'Titan 808 drive',
        value: snapshot.drive,
        display: `${Math.round(snapshot.drive * 100)}%`,
        accent: persona.accent,
        manual: snapshot.driveManual,
        autoTarget: `${Math.round(snapshot.sectionDrive * 100)}%`,
        locked: locks.macros.drive,
        agentTouch: macroTouch.drive,
        onChange: (value) => {
          engine.setDrive(value);
          commitProject({ ...projectRef.current, drive: value }, 'Moved drive', 'macro-drive');
          noteManualSignal();
        },
        onReset: () => engine.releaseAutomation('drive'),
        onRelease: () => engine.releaseAutomation('drive'),
        onToggleLock: () => toggleMacroLock('drive'),
      },
      {
        id: 'sidechain',
        label: skin.macroLabels.sidechain,
        hint: skin.macroHints.sidechain,
        target: 'Kick ducker depth',
        value: snapshot.sidechain,
        display: `${Math.round(snapshot.sidechain * 100)}%`,
        accent: persona.accent,
        locked: locks.macros.sidechain,
        agentTouch: macroTouch.sidechain,
        onChange: (value) => {
          engine.setSidechain(value);
          commitProject(
            { ...projectRef.current, sidechain: value },
            'Moved pump',
            'macro-sidechain',
          );
          noteManualSignal();
        },
        onReset: () => engine.setSidechain(presetDefaults.sidechain),
        onToggleLock: () => toggleMacroLock('sidechain'),
      },
      {
        id: 'swing',
        label: skin.macroLabels.swing,
        hint: skin.macroHints.swing,
        target: '16th swing',
        value: snapshot.swing,
        display: `${Math.round(snapshot.swing * 100)}%`,
        accent: persona.accent,
        locked: locks.macros.swing,
        agentTouch: macroTouch.swing,
        onChange: (value) => {
          engine.setSwing(value);
          commitProject({ ...projectRef.current, swing: value }, 'Moved swing', 'macro-swing');
          noteManualSignal();
        },
        onReset: () => engine.setSwing(presetDefaults.swing),
        onToggleLock: () => toggleMacroLock('swing'),
      },
      {
        id: 'filter',
        label: skin.macroLabels.filter,
        hint: skin.macroHints.filter,
        target: 'Master low-pass',
        value: filterToSlider(snapshot.filterHz) / 100,
        display: formatHz(snapshot.filterHz),
        accent: persona.accent,
        manual: snapshot.filterManual,
        autoTarget: formatHz(snapshot.sectionFilterHz),
        locked: locks.macros.filter,
        agentTouch: macroTouch.filter,
        onChange: (value) => {
          engine.setFilterHz(sliderToFilter(value * 100));
          commitProject(
            { ...projectRef.current, filterHz: sliderToFilter(value * 100) },
            'Moved cut',
            'macro-filter',
          );
          noteManualSignal();
        },
        onReset: () => engine.releaseAutomation('filter'),
        onRelease: () => engine.releaseAutomation('filter'),
        onToggleLock: () => toggleMacroLock('filter'),
      },
    ],
    [
      commitProject,
      engine,
      locks.macros.drive,
      locks.macros.filter,
      locks.macros.sidechain,
      locks.macros.swing,
      macroTouch.drive,
      macroTouch.filter,
      macroTouch.sidechain,
      macroTouch.swing,
      noteManualSignal,
      persona.accent,
      presetDefaults.sidechain,
      presetDefaults.swing,
      skin.macroHints.drive,
      skin.macroHints.filter,
      skin.macroHints.sidechain,
      skin.macroHints.swing,
      skin.macroLabels.drive,
      skin.macroLabels.filter,
      skin.macroLabels.sidechain,
      skin.macroLabels.swing,
      snapshot.drive,
      snapshot.driveManual,
      snapshot.filterHz,
      snapshot.filterManual,
      snapshot.sectionDrive,
      snapshot.sectionFilterHz,
      snapshot.sidechain,
      snapshot.swing,
      toggleMacroLock,
    ],
  );

  /* ---------------- keyboard ---------------- */

  const stepSection = useCallback(
    (delta: -1 | 1) => {
      const sections = projectRef.current.sections;
      if (sections.length === 0) return;
      const currentIdx = engine.getSnapshot().sectionIndex;
      const targetIdx = Math.max(0, Math.min(sections.length - 1, currentIdx + delta));
      engine.playUiClick('section');
      engine.jumpToSection(targetIdx);
      setSelectedSectionId(sections[targetIdx]?.id ?? null);
    },
    [engine],
  );

  useStudioShortcuts({
    palette,
    setPalette,
    selectedChannelId,
    selectedTrack,
    trackMix,
    undo,
    redo,
    saveCurrentProject: () => library.saveProject(projectRef.current.title),
    openExport: () => exportActions.setExportOpen(true),
    toggleTransport,
    stopAndRewind,
    changeMix,
    mutateTrack,
    toggleTrackLock,
    toggleArrangementLock,
    stepSection,
    toggleShortcutsHelp: () => setShortcutsHelpOpen((open) => !open),
  });

  const sharedAnnounced = useRef(false);
  useEffect(() => {
    if (!sharedSong || sharedAnnounced.current) return;
    sharedAnnounced.current = true;
    pushPill(
      `🔗 Shared beat loaded · ${sharedSong.project.title}${
        sharedSong.persona ? ` · ${SKINS[sharedSong.persona].short}` : ''
      }`,
      'success',
    );
  }, [pushPill, sharedSong]);

  const setSkinVariantAndSave = useCallback((variant: SkinVariantId | null) => {
    setSkinVariant(variant);
    saveSkinVariantId(variant);
  }, []);

  const previewEnsembleSamples = useCallback(
    (instrumentIds: string[]) => engine.prewarmInstruments(instrumentIds),
    [engine],
  );

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      { id: 'ws-studio', label: 'Go to Studio', hint: 'Stage, arrangement & tracks', group: 'Workspace', keywords: ['workspace', 'home'], perform: () => setWorkspace('studio') },
      { id: 'ws-mixer', label: 'Go to Mixer', hint: 'Faders, EQ, loudness & mix doctor', group: 'Workspace', keywords: ['workspace', 'eq', 'bus'], perform: () => setWorkspace('mixer') },
      { id: 'ws-library', label: 'Go to Sound library', hint: 'Starter decks, kept motifs & voices', group: 'Workspace', keywords: ['workspace', 'presets'], perform: () => setWorkspace('library') },
      { id: 'ws-dna', label: 'Go to Sonic DNA', hint: 'Taste profile & studio skin', group: 'Workspace', keywords: ['workspace', 'theme', 'persona'], perform: () => setWorkspace('dna') },
      { id: 'ws-bridge', label: 'Go to Agent bridge', hint: 'Local endpoint, locks & restore points', group: 'Workspace', keywords: ['workspace', 'mcp', 'agent'], perform: () => setWorkspace('bridge') },
      { id: 'ws-projects', label: 'Go to Projects', hint: 'Library, disk sync & versions', group: 'Workspace', keywords: ['workspace', 'save', 'load'], perform: () => setWorkspace('projects') },
      { id: 'tx-toggle', label: snapshot.playing ? 'Pause playback' : 'Play deck', hint: 'Toggle live transport', group: 'Transport', shortcut: 'Space', keywords: ['play', 'pause', 'transport'], perform: toggleTransport },
      { id: 'tx-rewind', label: 'Stop & rewind', hint: 'Stop transport and jump to section 1', group: 'Transport', shortcut: '⇧Space', keywords: ['stop', 'rewind'], perform: stopAndRewind },
      { id: 'deck-export', label: 'Open Export dialog', hint: 'WAV master, stems, MIDI & beats.json', group: 'Deck', shortcut: '⌘E', keywords: ['wav', 'stems', 'bounce'], perform: () => exportActions.setExportOpen(true) },
      { id: 'deck-ghost', label: ghostOpen ? 'Hide Ghost producer' : 'Show Ghost producer', hint: 'Toggle agent activity drawer', group: 'Deck', keywords: ['agent', 'drawer'], perform: () => setGhostOpen((v) => !v) },
      { id: 'deck-demo', label: 'Run Demo agent', hint: 'Watch the Ghost Producer compose live', group: 'Deck', keywords: ['agent', 'demo'], perform: bridge.runDemo },
      { id: 'deck-save', label: 'Save project', hint: 'Save current beat to browser library', group: 'Deck', shortcut: '⌘S', keywords: ['save'], perform: () => library.saveProject(projectRef.current.title) },
      { id: 'deck-shortcuts', label: 'Keyboard shortcuts', hint: 'View all studio keybindings', group: 'Deck', shortcut: '?', keywords: ['help', 'keys'], perform: () => setShortcutsHelpOpen(true) },
      ...(selectedChannel
        ? [{ id: 'deck-roll', label: `Edit ${selectedChannel.name} in Piano roll`, hint: 'Open polyphonic note editor', group: 'Deck' as const, keywords: ['notes', 'midi', 'piano'], perform: () => setPianoRollOpen(true) }]
        : []),
    ],
    [bridge.runDemo, exportActions, ghostOpen, library, selectedChannel, snapshot.playing, stopAndRewind, toggleTransport],
  );

  return {
    PRESET_CHIPS,
    QUICK_START_PROMPT,
    activeSection,
    activeSource: bridge.activeSource,
    addInstrument,
    agentFlash,
    agentPaused: bridge.agentPaused,
    agentQueue: bridge.agentQueue,
    auditionInstrument,
    bassAutomation,
    bassParams,
    bridgeStatus: bridge.bridgeStatus,
    changeAcousticSpace,
    changeAutomation,
    changeBassParams,
    changeChannel,
    changeChannelStrip,
    changeGroove,
    changeHookVoice,
    changeHumanize,
    changeMeter,
    changeMasterFx,
    changeMix,
    changeSpatial,
    changeScale,
    changeTempo,
    channels,
    commitProject,
    commitSections,
    composePrompt,
    currentProjectId: library.currentProjectId,
    cursor,
    cycleTrackLength,
    deckPersona,
    bridgeToken,
    deletedProject: library.deletedProject,
    deleteProject: library.deleteProject,
    dismissDeletedProject: library.dismissDeletedProject,
    restoreDeletedProject: library.restoreDeletedProject,
    demoRunning: bridge.demoRunning,
    diskSync: library.diskSync,
    diskConflicts: library.diskConflicts,
    purgeTrash: library.purgeTrash,
    renameProject: library.renameProject,
    replacedReason: library.replacedReason,
    restoreTrashed: library.restoreTrashed,
    saveRestorePoint: library.saveRestorePoint,
    togglePinnedProject: library.togglePinnedProject,
    trash: library.trash,
    dna,
    dnaPulse,
    dominant,
    drawAutomation,
    duplicateProject: library.duplicateProject,
    dynamicChannels,
    masterFx,
    spatial,
    editChannelNotes,
    editStep,
    engine,
    events: bridge.events,
    evolveTrack,
    exportCompressed: exportActions.exportCompressed,
    exportError: exportActions.exportError,
    exportMaster: exportActions.exportMaster,
    exportMidiOnly: exportActions.exportMidiOnly,
    compressing: exportActions.compressing,
    repairing: exportActions.repairing,
    repairs: exportActions.repairs,
    repairSong: exportActions.repairSong,
    importMidiFiles: exportActions.importMidiFiles,
    versions: library.versions,
    saveCurrentVersion: library.saveCurrentVersion,
    restoreSongVersion: library.restoreSongVersion,
    deleteSongVersion: library.deleteSongVersion,
    applyReference,
    exportProjectFile: library.exportProjectFile,
    exportOpen: exportActions.exportOpen,
    exportStems: exportActions.exportStems,
    exporting: exportActions.exporting,
    favorites,
    ghostOpen,
    history,
    hookVoice,
    importProjectFiles: library.importProjectFiles,
    keepTrack,
    kickNow,
    knobs,
    laneActivity,
    lastExport: exportActions.lastExport,
    lastSync: bridge.lastSync,
    libraryMode: library.libraryMode,
    loadEnsemble,
    locks,
    mixDynamicChannel,
    motion,
    mutateTrack,
    newProject: library.newProject,
    noteManualSignal,
    noteNow,
    openSavedProject: library.openSavedProject,
    pauseAgent: bridge.pauseAgent,
    persona,
    pianoRollOpen,
    pills,
    preferences,
    presetIndex,
    previewDna,
    project,
    projectRef,
    projects: library.projects,
    pushPill,
    queueAction: bridge.queueAction,
    recents,
    redo,
    removeInstrument,
    replacePattern,
    resetDna,
    restoreSession: library.restoreSession,
    retryChannelSamples,
    resumeAgent: bridge.resumeAgent,
    replacedProject: library.replacedProject,
    restoreReplacedProject: library.restoreReplacedProject,
    dismissReplacedProject: library.dismissReplacedProject,
    runDemo: bridge.runDemo,
    saveProject: library.saveProject,
    saveState,
    scale,
    selectPreset,
    selectedChannel,
    selectedChannelId,
    selectedSectionId,
    selectedTrack,
    session: library.session,
    sessionStarted,
    setBridgeToken,
    setExportOpen: exportActions.setExportOpen,
    setGhostOpen,
    setMotion,
    setPianoRollOpen,
    setSelectedChannelId,
    setSelectedSectionId,
    setSelectedTrack,
    setStageExpanded,
    setVault,
    setWorkspace,
    shareProject: exportActions.shareProject,
    shortcutsHelpOpen,
    setShortcutsHelpOpen,
    skin,
    skinPersona,
    skinVariant,
    setSkinVariant: setSkinVariantAndSave,
    skinPreview,
    snapshot,
    stageExpanded,
    stageFeedback,
    stepMs,
    stopAgent: bridge.stopAgent,
    stopAndRewind,
    swapInstrument,
    syncLibrary: library.syncLibrary,
    toggleArrangementLock,
    toggleFavorite,
    toggleMacroLock,
    toggleTrackLock,
    toggleTransitions,
    toggleTransport,
    toggleUiSounds,
    arrangementAutomation: universalRef.current.automation ?? null,
    trackMix,
    uiSounds,
    undo,
    universalRef,
    vault,
    palette,
    paletteCommands,
    setPalette,
    previewPrompt,
    previewEnsembleSamples,
    workspace,
  };
}
