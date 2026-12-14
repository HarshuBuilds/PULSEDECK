/**
 * PulseDeck v3.0 — the studio deck state machine.
 *
 * Lifted verbatim from the v2.x `App.tsx` component body so the app shell is a
 * shell again. The same state, effects, engine calls, history stack and agent
 * pipeline run in the same order; `App.tsx` only destructures and renders.
 */

import { useEffect, useRef, useState } from 'react';
import { useDeckHistory } from './useDeckHistory';
import { ActionDispatcher, basslineFromDegrees, describeAction, drumPatternFromEuclidean, hookFromDegrees, normalizeSteps, padFromDegrees, sanitizeSections, targetForAction } from '.././agent/actionDispatcher';
import { demoScenarioFor } from '.././agent/demoAgent';
import { retuneProject } from '.././music/composer';
import { AudioEngine, type EngineSnapshot, type TrackMix, type TrackMixState } from '.././audio/AudioEngine';
import { downloadBlob, exportBaseName, exportFileNames, hasAudibleContent, renderStemBundle, renderUniversalExport } from '.././audio/wavExporter';
import { autoRepairProject } from '.././music/repair';
import { importMidiIntoProject, parseMidiFile } from '.././audio/midiImporter';
import { compressedFileName, encodeCompressedFromWav } from '.././audio/compressedExport';
import { deleteVersion, getVersion, listVersions, saveVersion, type SongVersion } from '.././state/versions';
import {
  channelStripOf,
  type ArrangementAutomation,
  type ChannelStrip,
} from '.././types/universal';
import { exportProjectToMidi, midiBlob } from '.././audio/midiExporter';
import { evolveLanePattern } from '.././music/patternSearch';
import type { Titan808Params } from '.././audio/voices/titan808';
import type { HookVoice } from '.././audio/voices/metallicHook';
import { type ExportOptions } from '.././components/ExportDialog';
import { type VaultMode } from '.././components/InstrumentVault';
import { type AgentEvent, type AgentEventStatus, type AgentChange } from '.././components/GhostProducerPanel';
import { type MacroId, type MacroKnob } from '.././components/MacroRack';
import { type BridgeStatus, type PresetChip, type ShareMode } from '.././components/TopBar';
import { mutatePattern } from '.././components/TrackMixer';
import { type StagePill } from '.././components/VisualStage';
import { BPM_LISTEN_THRESHOLD_SEC, KEEP_BONUS, SKINS, clearStoredDna, createDefaultDna, dominantPersona, keepPattern, learnFromListening, loadDna, saveDna, type DnaSample } from '.././dna/sonicDna';
import { channelDefaultsFor, getInstrument } from '.././audio/instrumentCatalog';
import { applyEnsemble, getEnsemble, type EnsembleId, type EnsembleMode } from '.././music/genreEnsembles';
import { stepDurationSec } from '.././music/groove';
import { applyPromptEdits, composeFromPrompt } from '.././music/promptComposer';
import { STARTER_PRESETS } from '.././music/presets';
import { getScale } from '.././music/scales';
import { buildShareUrlForProject, readShareFromLocation } from '.././share/shareLink';
import { clearSession, hydrateLibrary, libraryStorageMode, loadProjects, loadSession, newProjectId, parseProjectFile, persistProjects, pruneTrash, saveSession, serializeProjectFile, subscribeLibrary, type SavedProject, type SavedSession, type TrashEntry } from '.././state/projectLibrary';
import {
  bridgeAuthHeaders,
  deleteDiskProject,
  fetchDiskLibrary,
  pushLibraryToDisk,
  syncLibraryWithDisk,
  type DiskConflict,
  type DiskSyncState,
} from '.././state/librarySync';
import { channelMixFromUniversal, migrateProject, projectToLegacy } from '.././state/migrations';
import { addTrackChannel, removeTrackChannel, syncUniversalFromLegacy, updateTrackChannel } from '.././state/universalProject';
import { loadFavorites, loadRecents, rememberRecent, saveFavorites } from '.././state/vaultPrefs';
import { loadPreferences, rememberGenre, rememberInstrument, savePreferences, type AdaptivePreferences } from '.././dna/adaptivePreferences';
import { ACOUSTIC_SPACES, PROJECT_SCHEMA_VERSION, dynamicChannels as selectDynamicChannels, type TrackChannel, type UniversalProject } from '.././types/universal';
import { TRACK_IDS, createEmptyLocks, trackLength, type AgentAction, type ChannelMix, type ChannelState, type GrooveTemplateId, type NarrationTone, type PersonaId, type ScaleName, type SongProject, type SonicDNA, type StepEvent, type StudioLocks, type TrackId, type WorkspaceId } from '.././types/studio';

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

export function useStudioDeck() {
  // A share link is read before any state exists, so the first render is
  // already the shared beat. Otherwise the autosaved session is recovered.
  const [sharedSong] = useState(() => readShareFromLocation());
  const [bootSession] = useState<SavedSession | null>(() => loadSession());

  // v1.1 — every entry point goes through the schema migration: share links,
  // autosaved sessions, saved library entries and starter decks. Unknown or
  // older documents are upgraded to schema 2, then projected onto the deck.
  const [bootDocument] = useState(() =>
    migrateProject(
      sharedSong?.universal ?? sharedSong?.project ?? bootSession?.universal ?? bootSession?.project ?? STARTER_PRESETS[0].project,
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

  const [project, setProject] = useState<SongProject>(() => cloneProject(startProject));
  const projectRef = useRef(project);

  // v1.1 — canonical schema-2 document behind the four-lane deck projection.
  const universalRef = useRef<UniversalProject>(bootDocument.project);
  const [dynamicChannels, setDynamicChannels] = useState<TrackChannel[]>(() =>
    selectDynamicChannels(bootDocument.project),
  );

  const engineRef = useRef<AudioEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new AudioEngine(project, deckPersona);
  }
  const engine = engineRef.current;

  const [snapshot, setSnapshot] = useState<EngineSnapshot>(() => engine.getSnapshot());
  const [trackMix, setTrackMix] = useState<TrackMix>(() => emptyTrackMix());
  const [channels, setChannels] = useState<ChannelMix>(() => emptyChannels());

  // v1.1 — workspaces, history and the human's gates.
  const [workspace, setWorkspace] = useState<WorkspaceId>('studio');
  const { history, record: recordHistory, clear: clearHistory, takeUndo, takeRedo } = useDeckHistory();
  /** When this tab opened the bridge dashboard's session clock. */
  const sessionStarted = useRef(Date.now());

  const [saveState, setSaveState] = useState<'saved' | 'dirty'>('saved');
  const [motion, setMotion] = useState<'full' | 'reduced'>('full');
  // Docked beside the workspace on wide screens; a drawer the user opens below xl.
  const [ghostOpen, setGhostOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches,
  );
  const [locks, setLocks] = useState<StudioLocks>(() => createEmptyLocks());
  const [selectedTrack, setSelectedTrack] = useState<TrackId | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    project.sections[0]?.id ?? null,
  );
  const [stageExpanded, setStageExpanded] = useState(false);
  const [agentFlash, setAgentFlash] = useState<{
    trackId: TrackId;
    steps: number[];
    at: number;
  } | null>(null);
  const flashTimer = useRef<number | null>(null);
  const [macroTouch, setMacroTouch] = useState<Record<MacroId, number>>({
    drive: 0,
    sidechain: 0,
    swing: 0,
    filter: 0,
  });
  const touchMacro = (id: MacroId) =>
    setMacroTouch((current) => ({ ...current, [id]: current[id] + 1 }));

  const flashTrack = (trackId: TrackId, steps: StepEvent[]) => {
    setAgentFlash({
      trackId,
      steps: steps.filter((event) => event.active).map((event) => event.step),
      at: Date.now(),
    });
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setAgentFlash(null), 1800);
  };

  // v1.1 — projects library. v3.4 — IndexedDB is the library, no 24-entry cap.
  const [projects, setProjects] = useState<SavedProject[]>(() => loadProjects());
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [session, setSession] = useState<SavedSession | null>(bootSession);
  const [libraryMode] = useState(() => libraryStorageMode());
  const [diskSync, setDiskSync] = useState<DiskSyncState>({
    status: 'idle',
    message: 'Not synced this session. The disk library lives in .pulsedeck/songs/.',
    diskCount: 0,
  });
  /**
   * v3.5 — the bridge token, kept in this tab's memory only. The server never
   * sends its secret to the page, so a token-protected bridge needs the user to
   * paste it once before disk sync or a disk delete can run.
   */
  const [bridgeToken, setBridgeToken] = useState('');
  /** The saved copy that the last "Update project" replaced, so it can come back. */
  const [replacedProject, setReplacedProject] = useState<SavedProject | null>(null);
  /** The last deleted row, kept in memory so a delete has an undo. */
  const [deletedProject, setDeletedProject] = useState<SavedProject | null>(null);
  /** v3.6 — deleted rows stay recoverable for a week, not only until the tab closes. */
  const [trash, setTrash] = useState<TrashEntry[]>([]);
  /** v3.6 — what replaced the last saved copy, so the undo bar names the right action. */
  const [replacedReason, setReplacedReason] = useState<'update' | 'import'>('update');
  /** v3.6 — songs that changed on both sides during the last sync. */
  const [diskConflicts, setDiskConflicts] = useState<DiskConflict[]>([]);

  // v0.5 — the learned profile: persisted here and mirrored to /agent/dna.
  const [dna, setDna] = useState<SonicDNA>(() => loadDna());
  const dominant = dominantPersona(dna);
  const [skinPreview, setSkinPreview] = useState<PersonaId | null>(
    sharedSong?.persona ?? null,
  );
  const skinPersona = skinPreview ?? dominant.persona;
  const skin = SKINS[skinPersona];
  const [dnaPulse, setDnaPulse] = useState(0);

  // v1.0 — creator utilities.
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{
    name: string;
    renderMs: number;
    kicks: number;
  } | null>(null);
  const [uiSounds, setUiSounds] = useState(true);

  // v3.10 — human repair, named versions, MIDI import and small exports.
  const [repairing, setRepairing] = useState(false);
  const [repairs, setRepairs] = useState<string[]>([]);
  const [versions, setVersions] = useState<SongVersion[]>(() => listVersions());
  const [compressing, setCompressing] = useState(false);

  // v1.1 — 808 editor + hook voice.
  const [bassParams, setBassParams] = useState<Titan808Params>(() => engine.getBassParams());
  const [bassAutomation, setBassAutomation] = useState<number[] | null>(null);
  const [hookVoice, setHookVoice] = useState<HookVoice>(() => engine.getSnapshot().hookVoice);

  // v1.3–1.5 — instrument rack, vault, note editing, ensembles and preferences.
  const [vault, setVault] = useState<{ mode: VaultMode; channelId?: string } | null>(null);
  /** v3.9 — Cmd/Ctrl+K quick instrument palette (add, or swap the selected track). */
  const [palette, setPalette] = useState<{ mode: VaultMode; channelId?: string } | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [pianoRollOpen, setPianoRollOpen] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [preferences, setPreferences] = useState<AdaptivePreferences>(() => loadPreferences());

  // v1.1 — Ghost Producer telemetry.
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [agentPaused, setAgentPaused] = useState(false);
  const [agentQueue, setAgentQueue] = useState(0);
  const [demoRunning, setDemoRunning] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>('connecting');
  const [activeSource, setActiveSource] = useState<'bridge' | 'demo' | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [stageFeedback, setStageFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSnapshot(engine.getSnapshot());
    return engine.subscribe(setSnapshot);
  }, [engine]);

  /** v1.4/1.5 — boot the engine with the project's real meter and space. */
  useEffect(() => {
    const document = universalRef.current;
    engine.setTimeSignature(document.musical.timeSignature);
    engine.setAcousticSpace(document.acoustics);
  }, [engine]);

  /* ---------------- project history ---------------- */

  /**
   * v3.0 — one history entry carries both documents. Every mutation (lane step,
   * macro, dynamic channel, note, arrangement block) therefore restores exactly
   * the state it replaced, instead of only the four-lane projection.
   */
  const commitProject = (
    next: SongProject,
    label: string,
    coalesceKey?: string,
    universalBefore: UniversalProject = universalRef.current,
  ) => {
    recordHistory(label, projectRef.current, universalBefore, coalesceKey);

    projectRef.current = next;
    setProject(next);
    setSaveState('dirty');
  };

  /**
   * v1.3 — fold a schema-2 document back into the live studio. Mix-only edits
   * skip the voice rebuild so faders never cut a sustaining instrument.
   */
  const applyUniversalDocument = (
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

    if (options.mixOnly) {
      engine.applyDynamicChannelMix(extras);
    } else {
      engine.setDynamicChannels(extras);
      engine.setDynamicSectionActivity(next.sections);
    }

    // v3.2 — the drawn envelopes are part of the document, so undo/redo, a
    // project load and a bridge sync all hand the engine the same curves.
    engine.setArrangementAutomation(next.automation ?? null);

    if (previous.musical.timeSignature !== next.musical.timeSignature) {
      engine.setTimeSignature(next.musical.timeSignature);
    }
    if (previous.acoustics.id !== next.acoustics.id) {
      engine.setAcousticSpace(next.acoustics);
    }
    setSaveState('dirty');
    return extras;
  };

  const rememberPreference = (update: (current: AdaptivePreferences) => AdaptivePreferences) => {
    setPreferences((current) => {
      const next = update(current);
      savePreferences(next);
      return next;
    });
  };

  const toggleFavorite = (instrumentId: string) => {
    setFavorites((current) => {
      const next = current.includes(instrumentId)
        ? current.filter((id) => id !== instrumentId)
        : [...current, instrumentId];
      saveFavorites(next);
      return next;
    });
  };

  const auditionInstrument = (instrumentId: string) => {
    void engine.previewInstrument(instrumentId).then((played) => {
      if (!played) pushPill('⚠️ That instrument is not in the catalog', 'warn');
    });
  };

  const addInstrument = (instrumentId: string) => {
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
  };

  const swapInstrument = (channelId: string, instrumentId: string) => {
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
  };

  const removeInstrument = (channelId: string) => {
    const channel = universalRef.current.tracks.find((track) => track.id === channelId);
    if (!channel) return;
    applyUniversalDocument(removeTrackChannel(universalRef.current, channelId), {
      record: `Removed ${channel.name}`,
    });
    setSelectedChannelId((current) => (current === channelId ? null : current));
    if (pianoRollOpen) setPianoRollOpen(false);
    pushPill(`🗑 Removed ${channel.name}`, 'warn');
  };

  const editChannelNotes = (channelId: string, notes: TrackChannel['notes'], label: string) => {
    applyUniversalDocument(updateTrackChannel(universalRef.current, channelId, { notes }), {
      record: label || 'Edited notes',
      coalesceKey: `notes-${channelId}`,
    });
  };

  const mixDynamicChannel = (
    channelId: string,
    patch: { volume?: number; pan?: number; mute?: boolean; solo?: boolean },
  ) => {
    applyUniversalDocument(updateTrackChannel(universalRef.current, channelId, patch), {
      mixOnly: true,
      record: 'Moved a channel fader',
      coalesceKey: `dynamic-mix-${channelId}`,
    });
  };

  /** v3.2 — draw a filter / drive / swell envelope on the bar grid. */
  const drawAutomation = (next: ArrangementAutomation, label: string) => {
    applyUniversalDocument(
      { ...universalRef.current, automation: next },
      { record: label, coalesceKey: 'draw-automation' },
    );
  };

  /** v3.2 — per-channel EQ, filters, delay send and saturation. */
  const changeChannelStrip = (channelId: string, patch: Partial<ChannelStrip>) => {
    const document = universalRef.current;
    const channel = document.tracks.find((entry) => entry.id === channelId);
    if (!channel) return;
    const strip = { ...channelStripOf(channel), ...patch };
    applyUniversalDocument(updateTrackChannel(document, channelId, { strip }), {
      mixOnly: true,
      record: `Adjusted ${channel.name} strip`,
      coalesceKey: `strip-${channelId}`,
    });
  };

  /** v3.2 — retry a channel's soundfont load from the mixer badge. */
  const retryChannelSamples = (channelId: string) => {
    void engine.retryChannelSamples(channelId).then((retried) => {
      pushPill(
        retried ? '🎛 Retrying samples for that channel…' : '⚠️ That channel has no sampler to retry',
        retried ? 'info' : 'warn',
      );
    });
  };

  const loadEnsemble = (id: EnsembleId, mode: EnsembleMode) => {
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
  };

  /**
   * v3.1 — compose a plain-English brief straight into the open studio. The
   * same composer the CLI and MCP server call builds the document; the four
   * legacy lanes are cleared (undo restores them) so the composed arrangement
   * is exactly what plays.
   */
  const composePrompt = (prompt: string) => {
    // v3.8 — an edit sentence changes the open song instead of replacing it.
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
      result = composeFromPrompt(prompt, { persona: deckPersona }, preferences);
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
  };

  const changeMeter = (signature: UniversalProject['musical']['timeSignature']) => {
    const next: UniversalProject = {
      ...universalRef.current,
      musical: { ...universalRef.current.musical, timeSignature: signature },
      metadata: { ...universalRef.current.metadata, updatedAt: Date.now() },
    };
    applyUniversalDocument(next, { record: `Meter · ${signature}` });
    pushPill(`🎚 Meter · ${signature}`, 'info');
  };

  /**
   * v3.10 — groove pocket and humanise are live musical settings. They live in
   * the canonical document, so the deck projection and the engine both get the
   * new value in the same commit.
   */
  const commitMusical = (
    musical: UniversalProject['musical'],
    label: string,
    coalesceKey?: string,
  ) => {
    const previousUniversal = universalRef.current;
    // Fold the deck's current lane steps in first: the canonical document can
    // be one debounce behind, and a musical-only edit must not revert them.
    const merged = syncUniversalFromLegacy(previousUniversal, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    const next: UniversalProject = {
      ...merged,
      musical,
      metadata: { ...merged.metadata, updatedAt: Date.now() },
    };
    applyUniversalDocument(next);
    const legacy = projectToLegacy(next);
    commitProject(legacy, label, coalesceKey, previousUniversal);
    engine.syncProject(legacy, deckPersona);
  };

  const changeGroove = (template: GrooveTemplateId) => {
    commitMusical(
      { ...universalRef.current.musical, grooveTemplate: template },
      `Groove · ${template}`,
    );
    pushPill(`🥁 Groove · ${template}`, 'info');
  };

  const changeHumanize = (amount: number) => {
    const humanize = Math.min(1, Math.max(0, amount));
    commitMusical(
      { ...universalRef.current.musical, humanize },
      `Humanise · ${Math.round(humanize * 100)}%`,
      'humanize',
    );
  };

  const changeAcousticSpace = (spaceId: UniversalProject['acoustics']['id']) => {
    applyUniversalDocument(
      {
        ...universalRef.current,
        acoustics: { ...ACOUSTIC_SPACES[spaceId] },
        metadata: { ...universalRef.current.metadata, updatedAt: Date.now() },
      },
      { record: `Space · ${ACOUSTIC_SPACES[spaceId].name}` },
    );
    pushPill(`🏛 Space · ${ACOUSTIC_SPACES[spaceId].name}`, 'info');
  };

  /** v3.8 — the diff card's read-only preview of a prompt edit. */
  const previewPrompt = (prompt: string): string[] | null =>
    applyPromptEdits(prompt, universalRef.current)?.changes ?? null;

  const undo = () => {
    const entry = takeUndo(projectRef.current, universalRef.current);
    if (!entry) return;
    projectRef.current = entry.value;
    setProject(entry.value);
    setSaveState('dirty');
    // Restore the canonical document too (dynamic tracks, notes, meter, space),
    // so undoing a channel edit never needs a retune guess.
    applyUniversalDocument(entry.universal);
    engine.syncProject(entry.value, deckPersona);
    pushPill(`↺ Undone · ${entry.label}`, 'info');
  };

  const redo = () => {
    const entry = takeRedo(projectRef.current, universalRef.current);
    if (!entry) return;
    projectRef.current = entry.value;
    setProject(entry.value);
    setSaveState('dirty');
    applyUniversalDocument(entry.universal);
    engine.syncProject(entry.value, deckPersona);
    pushPill(`↻ Redone · ${entry.label}`, 'info');
  };

  /* ---------------- sonic dna learning ---------------- */

  const sampleNow = (): DnaSample => {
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
  };

  const learn = (heardSeconds = 0) => {
    const sample = sampleNow();
    setDna((current) => learnFromListening(current, sample, heardSeconds));
  };

  const lastManualFold = useRef(0);
  const noteManualSignal = () => {
    const now = performance.now();
    if (now - lastManualFold.current < 600) return;
    lastManualFold.current = now;
    learn(3);
  };

  useEffect(() => {
    saveDna(dna);
  }, [dna]);

  useEffect(() => {
    document.documentElement.dataset.persona = skinPersona;
  }, [skinPersona]);

  useEffect(() => {
    document.documentElement.dataset.motion = motion;
  }, [motion]);

  useEffect(() => {
    engine.setVinylCrackle(skinPersona === 'lofi');
  }, [engine, skinPersona]);

  useEffect(() => {
    engine.setUiSounds(uiSounds);
  }, [engine, uiSounds]);

  /** Keep the engine's real mixer nodes in step with the UI channel state. */
  useEffect(() => {
    for (const trackId of TRACK_IDS) {
      engine.setTrackVolume(trackId, channels[trackId].volume);
      engine.setTrackPan(trackId, channels[trackId].pan);
    }
  }, [engine, channels]);

  /** v1.1 — dynamic tracks (anything beyond the four shipped lanes) are real. */
  useEffect(() => {
    engine.setDynamicChannels(dynamicChannels);
    engine.setDynamicSectionActivity(universalRef.current.sections);
  }, [engine, dynamicChannels]);

  /**
   * Autosave the whole deck: canonical schema-2 document, 1.0 projection, mix
   * and persona. Extra dynamic tracks survive every debounce because they live
   * on the canonical document, not on the four legacy lanes.
   */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
        channels,
        persona: deckPersona,
      });
      universalRef.current = document;
      engine.setDynamicSectionActivity(document.sections);

      const payload: SavedSession = {
        savedAt: Date.now(),
        persona: deckPersona,
        project: projectRef.current,
        channels,
        universal: document,
        schemaVersion: PROJECT_SCHEMA_VERSION,
      };
      saveSession(payload);
      setSession(payload);
      setSaveState('saved');
    }, 900);

    return () => window.clearTimeout(timer);
  }, [project, deckPersona, channels, dynamicChannels, engine]);

  /**
   * v3.4 — hydrate the full IndexedDB library over the boot mirror.
   * v3.6 — read the trash too, and re-read when another tab writes, so two
   * open tabs cannot drop each other's rows.
   */
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void hydrateLibrary().then((record) => {
        if (cancelled) return;
        setProjects(record.projects);
        setTrash(record.trash);
      });
    };
    load();
    const stop = subscribeLibrary(load);
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  // v3.6 — an agent reads /agent, so the locks must live there too.
  useEffect(() => {
    if (bridgeStatus !== 'online' || typeof fetch !== 'function') return;
    const timer = window.setTimeout(() => {
      void fetch('/agent/locks', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bridgeAuthHeaders(bridgeToken) },
        body: JSON.stringify({ tracks: locks.tracks, arrangement: locks.arrangement }),
      }).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [locks, bridgeStatus, bridgeToken]);

  const listened = useRef({ bpm: 0, seconds: 0 });
  useEffect(() => {
    if (!snapshot.playing) {
      listened.current = { bpm: 0, seconds: 0 };
      return;
    }

    const state = listened.current;
    if (state.bpm !== snapshot.bpm) {
      state.bpm = snapshot.bpm;
      state.seconds = 0;
    }

    const timer = window.setInterval(() => {
      state.seconds += 1;
      if (state.seconds % BPM_LISTEN_THRESHOLD_SEC === 0) {
        learn(BPM_LISTEN_THRESHOLD_SEC);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [snapshot.playing, snapshot.bpm]);

  /* ---------------- narration, cursor and queue ---------------- */

  const [pills, setPills] = useState<StagePill[]>([]);
  const pillSeq = useRef(0);
  const pillTimers = useRef(new Set<number>());

  const [cursor, setCursor] = useState<{ target: string; label: string } | null>(null);
  const cursorTimer = useRef<number | null>(null);
  const feedbackTimer = useRef<number | null>(null);

  const applyRef = useRef<(action: AgentAction, remaining: number) => void>(() => undefined);
  const dispatcherRef = useRef<ActionDispatcher | null>(null);
  if (dispatcherRef.current === null) {
    dispatcherRef.current = new ActionDispatcher({
      apply: (action, remaining) => applyRef.current(action, remaining),
      onIdle: () => {
        setDemoRunning(false);
        setAgentQueue(0);
      },
    });
  }
  const dispatcher = dispatcherRef.current;

  const pushPill = (message: string, tone: NarrationTone = 'info') => {
    pillSeq.current += 1;
    const id = pillSeq.current;
    setPills((current) => [...current.slice(-2), { id, message, tone }]);

    const timer = window.setTimeout(() => {
      pillTimers.current.delete(timer);
      setPills((current) => current.filter((pill) => pill.id !== id));
    }, 4600);
    pillTimers.current.add(timer);
  };

  const showFeedback = (message: string | null) => {
    setStageFeedback(message);
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    if (message) {
      feedbackTimer.current = window.setTimeout(() => setStageFeedback(null), 6000);
    }
  };

  const showCursor = (target: string | null, label: string) => {
    if (!target) return;
    setCursor({ target, label });
    if (cursorTimer.current !== null) window.clearTimeout(cursorTimer.current);
    cursorTimer.current = window.setTimeout(() => setCursor(null), 1800);
  };

  useEffect(
    () => () => {
      for (const timer of pillTimers.current) window.clearTimeout(timer);
      pillTimers.current.clear();
      if (cursorTimer.current !== null) window.clearTimeout(cursorTimer.current);
      if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  /* ---------------- agent event log ---------------- */

  const eventSeq = useRef(0);
  const pendingRef = useRef(new Map<AgentAction, { id: number; source: 'bridge' | 'demo' }>());
  const demoRunningRef = useRef(false);
  demoRunningRef.current = demoRunning;
  const agentPausedRef = useRef(false);
  agentPausedRef.current = agentPaused;
  const bufferedRef = useRef<AgentAction[]>([]);

  const recordEvent = (
    action: AgentAction,
    source: 'bridge' | 'demo',
    status: AgentEventStatus,
    changes: AgentChange[] = [],
    message?: string,
  ): number => {
    const narration = describeAction(action);
    eventSeq.current += 1;
    const id = eventSeq.current;
    setEvents((current) => [
      ...current.slice(-79),
      {
        id,
        at: Date.now(),
        label: narration.label,
        message: message ?? narration.message,
        status,
        source,
        action,
        changes,
      },
    ]);
    return id;
  };

  const queueAction = (action: AgentAction, source: 'bridge' | 'demo') => {
    const id = recordEvent(action, source, 'pending');
    pendingRef.current.set(action, { id, source });
    setAgentQueue(dispatcher.remaining + 1);
    dispatcher.enqueue([action]);
  };

  const persona = { name: skin.name, accent: skin.accent };
  const scale = getScale(project.scale);
  const activeSection = project.sections[snapshot.sectionIndex] ?? project.sections[0];
  const stepMs = stepDurationSec(snapshot.bpm) * 1000;
  const presetDefaults = STARTER_PRESETS[presetIndex]?.project ?? STARTER_PRESETS[0].project;

  const anySolo = TRACK_IDS.some((trackId) => trackMix[trackId].soloed);
  const laneAudible = (trackId: TrackId): boolean =>
    Boolean(activeSection?.activeTracks.includes(trackId)) &&
    !trackMix[trackId].muted &&
    (!anySolo || trackMix[trackId].soloed);
  /** The pattern slot a lane is actually reading at this played step. */
  const playedStep = (trackId: TrackId) => snapshot.step % trackLength(project, trackId);

  const kickNow =
    snapshot.playing &&
    snapshot.step >= 0 &&
    laneAudible('drums') &&
    (project.tracks.drums[playedStep('drums')]?.velocity ?? 0) > 0.75;

  const laneActivity = {
    drums: snapshot.playing && snapshot.step >= 0 && laneAudible('drums') &&
      (project.tracks.drums[playedStep('drums')]?.velocity ?? 0) > 0,
    bass808: snapshot.playing && snapshot.step >= 0 && laneAudible('bass808') &&
      Boolean(project.tracks.bass808[playedStep('bass808')]?.active),
    hook: snapshot.playing && snapshot.step >= 0 && laneAudible('hook') &&
      Boolean(project.tracks.hook[playedStep('hook')]?.active),
    pad: snapshot.playing && snapshot.step >= 0 && laneAudible('pad') &&
      Boolean(project.tracks.pad[playedStep('pad')]?.active),
  };
  const noteNow = laneActivity.bass808 || laneActivity.hook || laneActivity.pad;
  const selectedChannel = dynamicChannels.find((channel) => channel.id === selectedChannelId) ?? null;

  /* ---------------- edits ---------------- */

  const selectPreset = (index: number) => {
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

    dispatcher.clear();
    cancelTweens();
    setPresetIndex(index);
    setDeckPersona(entry.persona);
    clearHistory();
    projectRef.current = next;
    setProject(next);
    setTrackMix(cleared);
    setChannels(nextChannels);
    setSelectedTrack(null);
    setSelectedSectionId(next.sections[0]?.id ?? null);
    setCurrentProjectId(null);
    setBassAutomation(null);
    engine.setBassAutomation(null);
    engine.loadProject(next, entry.persona);
    engine.setTrackMix(cleared);
    setHookVoice(engine.getSnapshot().hookVoice);
    setBassParams(engine.getBassParams());
    pushPill(`🎛 Loaded ${next.title} · ${SKINS[entry.persona].short}`, 'info');
  };

  /**
   * Retune the schema-2 document (dynamic channels keep absolute pitches, so a
   * key change must transpose them) and leave the four legacy lanes, which are
   * stored as scale degrees, to `engine.setScale`.
   */
  const retuneDynamicChannels = (next: ScaleName) => {
    const result = retuneProject(universalRef.current, next);
    if (result.project === universalRef.current) return;
    applyUniversalDocument({
      ...result.project,
      metadata: { ...result.project.metadata, updatedAt: Date.now() },
    });
  };

  const changeScale = (next: ScaleName) => {
    const previousUniversal = universalRef.current;
    retuneDynamicChannels(next);
    commitProject({ ...projectRef.current, scale: next }, 'Changed key', undefined, previousUniversal);
    engine.setScale(next);
    setDna((current) => ({ ...current, preferredScale: next, updatedAt: Date.now() }));
  };

  const editStep = (trackId: TrackId, step: number, patch: Partial<StepEvent>) => {
    engine.playUiClick('pad');
    const current = projectRef.current;
    const steps = current.tracks[trackId].map((event) =>
      event.step === step ? { ...event, ...patch } : event,
    );
    const next: SongProject = { ...current, tracks: { ...current.tracks, [trackId]: steps } };
    commitProject(next, `Edited ${trackId}`, `step-${trackId}`);
    engine.setTrackPattern(trackId, steps);
  };

  const replacePattern = (trackId: TrackId, steps: StepEvent[], label = `Edited ${trackId}`) => {
    const current = projectRef.current;
    const next: SongProject = { ...current, tracks: { ...current.tracks, [trackId]: steps } };
    commitProject(next, label);
    engine.setTrackPattern(trackId, steps);
  };

  const changeMix = (trackId: TrackId, patch: Partial<TrackMixState>) => {
    engine.playUiClick('toggle');
    const next: TrackMix = {
      ...trackMix,
      [trackId]: { ...trackMix[trackId], ...patch },
    };
    setTrackMix(next);
    engine.setTrackMix(next);
  };

  const changeChannel = (trackId: TrackId, patch: Partial<ChannelState>) => {
    setChannels((current) => ({
      ...current,
      [trackId]: { ...current[trackId], ...patch },
    }));
    if (patch.volume !== undefined) engine.setTrackVolume(trackId, patch.volume);
    if (patch.pan !== undefined) engine.setTrackPan(trackId, patch.pan);
  };

  const toggleTransport = () => {
    if (engine.isPlaying) engine.stop();
    else void engine.start();
  };

  const commitSections = (sections: SongProject['sections'], label: string, key?: string) => {
    commitProject({ ...projectRef.current, sections }, label, key);
    engine.setSections(sections);
    if (!sections.some((section) => section.id === selectedSectionId)) {
      setSelectedSectionId(sections[0]?.id ?? null);
    }
  };

  const changeBassParams = (patch: Partial<Titan808Params>) => {
    setBassParams((current) => ({ ...current, ...patch }));
    engine.setBassParams(patch);
    noteManualSignal();
  };

  const changeAutomation = (points: number[] | null) => {
    setBassAutomation(points);
    engine.setBassAutomation(points);
  };

  const changeHookVoice = (voice: HookVoice) => {
    setHookVoice(voice);
    engine.setHookVoice(voice);
    pushPill(`🎹 Lead voice · ${voice}`, 'info');
  };

  const toggleTrackLock = (trackId: TrackId) => {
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
  };

  const toggleMacroLock = (macro: keyof StudioLocks['macros']) => {
    setLocks((current) => ({
      ...current,
      macros: { ...current.macros, [macro]: !current.macros[macro] },
    }));
  };

  const toggleArrangementLock = () => {
    setLocks((current) => ({ ...current, arrangement: !current.arrangement }));
  };

  // Macro labels and hints are printed by the active skin (v0.5).
  const knobs: MacroKnob[] = [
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
  ];

  /* ---------------- agent execution ---------------- */

  const tweens = useRef(new Map<string, number>());

  const cancelTweens = () => {
    for (const frame of tweens.current.values()) cancelAnimationFrame(frame);
    tweens.current.clear();
  };

  const tweenMacro = (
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
  };

  useEffect(
    () => () => {
      for (const frame of tweens.current.values()) cancelAnimationFrame(frame);
      tweens.current.clear();
    },
    [],
  );

  const hitsOf = (pattern: StepEvent[] | undefined): number =>
    pattern?.filter((event) => event.active).length ?? 0;

  /**
   * Perform one AgentAction on the live deck. This is the only place an agent
   * can change the studio, and every branch checks the human's locks first.
   */
  const applyAction = (action: AgentAction, remaining: number) => {
    setAgentQueue(remaining);

    const pending = pendingRef.current.get(action);
    const source: 'bridge' | 'demo' =
      pending?.source ?? (demoRunningRef.current ? 'demo' : 'bridge');
    setActiveSource(source);

    const narration = describeAction(action);
    const finish = (
      status: AgentEventStatus,
      changes: AgentChange[] = [],
      message?: string,
    ) => {
      const text = message ?? narration.message;
      if (pending) {
        pendingRef.current.delete(action);
        setEvents((current) =>
          current.map((event) =>
            event.id === pending.id
              ? { ...event, status, changes, message: text }
              : event,
          ),
        );
      } else {
        recordEvent(action, source, status, changes, text);
      }
      if (status === 'completed') {
        showFeedback(`${narration.label} · ${text}`);
        pushPill(narration.message, action.type === 'narrate' ? action.tone ?? 'info' : narration.tone);
        showCursor(targetForAction(action, projectRef.current.sections), narration.label);
      } else {
        showFeedback(text);
        pushPill(text, 'warn');
      }
    };

    const blocked = (reason: string) => finish('blocked', [], reason);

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
        if (locks.tracks.drums) {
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
        if (locks.tracks.bass808) {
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
        if (locks.tracks.hook) {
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
        if (locks.tracks.pad) {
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
          if (locks.macros.drive) changes.push({ label: '808 drive', from: 'locked', to: 'kept' });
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
          if (locks.macros.sidechain)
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
          if (locks.macros.swing) changes.push({ label: 'Swing', from: 'locked', to: 'kept' });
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
          if (locks.macros.filter) changes.push({ label: 'Cut', from: 'locked', to: 'kept' });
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

        // A refused write must not leak into project state either: the engine
        // kept the human's value, so persistence has to keep it too.
        commitProject(
          {
            ...projectRef.current,
            drive:
              locks.macros.drive || current.driveManual
                ? projectRef.current.drive
                : action.drive ?? projectRef.current.drive,
            sidechain: locks.macros.sidechain
              ? projectRef.current.sidechain
              : action.sidechain ?? projectRef.current.sidechain,
            swing: locks.macros.swing
              ? projectRef.current.swing
              : action.swing ?? projectRef.current.swing,
            filterHz:
              locks.macros.filter || current.filterManual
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

      case 'arrange_timeline': {
        if (locks.arrangement) {
          blocked('🔒 Blocked · the arrangement is locked by you');
          return;
        }
        const sections = sanitizeSections(action.sections);
        // Capture the old counts before `commitProject` replaces the song.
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
        // v3.7 — an agent may hand the studio a whole validated document.
        if (locks.arrangement) {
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

  applyRef.current = applyAction;

  /* ---------------- bridge wiring ---------------- */

  useEffect(() => {
    setBridgeStatus('connecting');
    // The local bridge exists only while the dev server is serving loopback.
    // A hosted build has no SSE endpoint, so it falls back to the demo agent.
    const localDev =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === '[::1]');

    // EventSource cannot send headers, so a bridge token rides in the query.
    const streamUrl = bridgeToken
      ? `/agent/stream?token=${encodeURIComponent(bridgeToken)}`
      : '/agent/stream';
    let source: EventSource;
    try {
      source = new EventSource(streamUrl);
    } catch {
      setBridgeStatus(localDev ? 'offline' : 'hosted');
      return;
    }

    source.onopen = () => setBridgeStatus('online');
    source.onerror = () => {
      if (localDev) {
        setBridgeStatus('offline');
        return;
      }
      source.close();
      // A LAN address or reverse proxy can still serve the bridge; ask the
      // health route before treating this build as hosted.
      void fetch('/api/health')
        .then((response) => setBridgeStatus(response.ok ? 'offline' : 'hosted'))
        .catch(() => setBridgeStatus('hosted'));
    };

    const handleFrame = (event: Event) => {
      const frame = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(frame.data) as { action?: AgentAction };
        if (!payload.action) return;
        if (agentPausedRef.current) {
          bufferedRef.current.push(payload.action);
          setAgentQueue(dispatcher.remaining + bufferedRef.current.length);
          return;
        }
        queueAction(payload.action, 'bridge');
      } catch {
        // A malformed frame is never allowed to break the deck.
      }
    };

    // v3.7 — POST /agent/load (or a live MCP compose) resolves a song and the
    // bridge pushes the whole document here, so the open stage follows along.
    const handleProjectFrame = (event: Event) => {
      const frame = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(frame.data) as { project?: unknown };
        if (!payload.project) return;
        const document = migrateProject(payload.project, { source: 'bridge-load' }).project;
        const extras = applyUniversalDocument(document);
        engine.setBpm(document.musical.bpm);
        engine.setSwing(document.musical.swing);
        engine.setScale(document.musical.scale);
        engine.setSections(projectToLegacy(document).sections);
        setSelectedSectionId(document.sections[0]?.id ?? null);
        setSelectedChannelId(extras[0]?.id ?? null);
        setDeckPersona(document.metadata.persona);
        pushPill(`📥 Agent loaded ${document.title}`, 'success');
      } catch {
        // A malformed document is never allowed to break the deck.
      }
    };

    source.addEventListener('action', handleFrame);
    source.addEventListener('project', handleProjectFrame);
    source.addEventListener('hello', () => setBridgeStatus('online'));

    return () => {
      source.removeEventListener('action', handleFrame);
      source.removeEventListener('project', handleProjectFrame);
      source.close();
    };
  }, [dispatcher, bridgeToken]);

  /** Keep the bridge's copy of the studio in sync, so `curl /agent` is live. */
  useEffect(() => {
    if (bridgeStatus !== 'online') return;

    const timer = window.setTimeout(() => {
      void fetch('/agent/dna', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bridgeAuthHeaders(bridgeToken) },
        body: JSON.stringify({ dna, project, universal: universalRef.current }),
      })
        .then((response) => {
          if (response.ok) setLastSync(Date.now());
        })
        .catch(() => undefined);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [bridgeStatus, dna, project, dynamicChannels, bridgeToken]);

  const runDemo = () => {
    setDemoRunning(true);
    setAgentPaused(false);
    const scenario = demoScenarioFor(dominant.persona);
    const actions = scenario.steps.flatMap((step) => step.actions);
    for (const action of actions) {
      const id = recordEvent(action, 'demo', 'pending');
      pendingRef.current.set(action, { id, source: 'demo' });
    }
    setAgentQueue(actions.length);
    dispatcher.enqueue(actions);
    pushPill(`🤖 ${scenario.name} demo taking the deck`, 'action');
  };

  const pauseAgent = () => {
    setAgentPaused(true);
    dispatcher.clear();
    setDemoRunning(false);
    setAgentQueue(bufferedRef.current.length);
    pushPill('⏸ Agent paused · new bridge actions are held', 'warn');
  };

  const resumeAgent = () => {
    setAgentPaused(false);
    const buffered = bufferedRef.current;
    bufferedRef.current = [];
    setAgentQueue(buffered.length);
    for (const action of buffered) queueAction(action, 'bridge');
    pushPill(`▶️ Agent resumed · ${buffered.length} held actions queued`, 'info');
  };

  const stopAgent = () => {
    dispatcher.clear();
    bufferedRef.current = [];
    pendingRef.current.clear();
    setDemoRunning(false);
    setAgentPaused(false);
    setAgentQueue(0);
    setEvents((current) =>
      current.map((event) =>
        event.status === 'pending' ? { ...event, status: 'cancelled' as const } : event,
      ),
    );
    pushPill('⏹ Agent queue cleared', 'warn');
  };

  /* ---------------- sonic dna controls ---------------- */

  const keepTrack = (trackId: TrackId) => {
    const pattern = projectRef.current.tracks[trackId].map((event) => ({ ...event }));
    setDna((current) => keepPattern(current, { trackId, pattern, persona: deckPersona }));
    setDnaPulse((value) => value + 1);
    pushPill(
      `🔥 Kept this ${trackId} pattern · ${SKINS[deckPersona].short} +${KEEP_BONUS}`,
      'success',
    );
  };

  const previewDna = (next: PersonaId | null) => {
    setSkinPreview(next);
    pushPill(
      next ? `🎛 Previewing the ${SKINS[next].name} deck` : '🎛 Following your Sonic DNA',
      'info',
    );
  };

  const resetDna = () => {
    clearStoredDna();
    setDna(createDefaultDna());
    setSkinPreview(null);
    setDnaPulse((value) => value + 1);
    pushPill('🤖 Sonic DNA reset · clean baseline profile', 'warn');
  };

  /* ---------------- v1.0 creator utilities ---------------- */

  const toggleUiSounds = () => {
    const next = !uiSounds;
    setUiSounds(next);
    engine.setUiSounds(next);
    if (next) engine.playUiClick('toggle');
  };

  /**
   * Human variation: seeded, so the same project state + seed always renders the
   * same pattern. Each press advances the seed, which is saved with the project.
   */
  const mutateTrack = (trackId: TrackId = selectedTrack ?? 'drums') => {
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
    pushPill(
      `🎲 Mutated ${trackId} · seed ${seed} · ${getScale(key).label}`,
      'info',
    );
  };

  const evolveTrack = (trackId: TrackId = selectedTrack ?? 'drums') => {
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
  };

  const toggleTransitions = () => {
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
      nextEnabled
        ? '⚡ Transition FX & bar-4/8 fills enabled'
        : 'Transition FX & fills disabled',
      'info',
    );
  };

  /** Cycle a lane's loop length: 16 → 8 → 4 → 2 → 1 steps. Real playback fold. */
  const cycleTrackLength = (trackId: TrackId) => {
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
  };

  const exportMaster = async (options: ExportOptions) => {
    if (exporting) return;
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    universalRef.current = document;
    const extras = selectDynamicChannels(document);

    if (!hasAudibleContent(projectRef.current, extras)) {
      setExportError('Nothing to export — every lane is silent.');
      return;
    }

    // v3.2 — stem mode produces one ZIP (master included), not loose files.
    if (options.includeStems) {
      await exportStems(options);
      return;
    }

    setExporting(true);
    setExportError(null);

    try {
      // v3.0 — hand the canonical document to the renderer: it derives the
      // meter, the channels and the section casts itself, so the bounce can
      // never disagree with the arrangement the deck is playing.
      const result = await renderUniversalExport(document, {
        persona: deckPersona,
        bassParams,
        bassAutomation,
        bitDepth: options.bitDepth,
        normalizeLufs: options.normalizeLufs,
      });
      const base = exportBaseName(options.name);
      const names = exportFileNames(base);
      downloadBlob(result.wav, names.wav);

      if (options.includeBeats) {
        await new Promise((resolve) => window.setTimeout(resolve, 400));
        downloadBlob(result.beatsJson, names.beats);
      }

      if (options.includeMidi) {
        await new Promise((resolve) => window.setTimeout(resolve, 400));
        const bytes = exportProjectToMidi(document, { legacy: projectRef.current });
        downloadBlob(midiBlob(bytes), `${base}.mid`);
      }

      if (options.includeProject) {
        await new Promise((resolve) => window.setTimeout(resolve, 400));
        const payload = {
          format: 'pulsedeck-project',
          version: PROJECT_SCHEMA_VERSION,
          schemaVersion: PROJECT_SCHEMA_VERSION,
          title: options.name,
          persona: deckPersona,
          channels,
          project: projectRef.current,
          universal: document,
        };
        downloadBlob(
          new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
          `${base}.pulsedeck.json`,
        );
      }

      setLastExport({
        name: names.wav,
        renderMs: result.renderMs,
        kicks: result.beats.kicks.length,
      });
      pushPill(
        `✅ ${names.wav}${options.includeBeats ? ' + beats.json' : ''}${
          options.includeMidi ? ' + .mid' : ''
        } · ${(result.renderMs / 1000).toFixed(2)}s render`,
        'success',
      );
    } catch (error) {
      console.error('PulseDeck export failed', error);
      setExportError(error instanceof Error ? error.message : 'Export failed.');
      pushPill('⚠️ Export failed — the deck kept playing', 'warn');
    } finally {
      setExporting(false);
    }
  };

  /** v3.2 — per-channel stems + master + beats + MIDI in one ZIP. */
  const exportStems = async (options: ExportOptions) => {
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    universalRef.current = document;

    setExporting(true);
    setExportError(null);
    try {
      const bundle = await renderStemBundle(document, {
        persona: deckPersona,
        bassParams,
        bassAutomation,
        bitDepth: options.bitDepth,
        normalizeLufs: options.normalizeLufs,
      });
      downloadBlob(bundle.zip, `${bundle.baseName}-stems.zip`);
      setLastExport({
        name: `${bundle.baseName}-stems.zip`,
        renderMs: bundle.renderMs,
        kicks: bundle.stems.length,
      });
      pushPill(
        `✅ ${bundle.files.length} files · ${bundle.stems.length} stems · ${bundle.bitDepth}-bit ZIP`,
        'success',
      );
    } catch (error) {
      console.error('PulseDeck stem export failed', error);
      setExportError(error instanceof Error ? error.message : 'Stem export failed.');
      pushPill('⚠️ Stem export failed — the deck kept playing', 'warn');
    } finally {
      setExporting(false);
    }
  };

  const exportMidiOnly = (fileName: string) => {
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    universalRef.current = document;
    const extras = selectDynamicChannels(document);
    if (!hasAudibleContent(projectRef.current, extras)) {
      setExportError('Nothing to export — every lane is silent.');
      return;
    }
    const base = exportBaseName(fileName);
    const bytes = exportProjectToMidi(document, { legacy: projectRef.current });
    downloadBlob(midiBlob(bytes), `${base}.mid`);
    engine.playUiClick('toggle');
    pushPill(`🎹 Exported ${base}.mid`, 'success');
  };

  /** v3.10 — let a human run the same bounded repair an agent can. */
  const repairSong = () => {
    if (repairing || exporting) return;
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    setRepairing(true);
    setExportError(null);
    try {
      const result = autoRepairProject(document, 'house_club', 1);
      const legacy = cloneProject(projectToLegacy(result.project));
      applyUniversalDocument(result.project, { record: 'Auto-repaired song' });
      projectRef.current = legacy;
      setProject(legacy);
      engine.syncProject(legacy, deckPersona);
      setRepairs(result.repairs);
      pushPill(
        result.repairs.length > 0
          ? `🔧 ${result.repairs.length} repair${result.repairs.length === 1 ? '' : 's'} applied`
          : '✅ The song already passes the audit',
        result.repairs.length > 0 ? 'success' : 'info',
      );
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Repair failed.');
      pushPill('⚠️ Auto-repair failed — the song was not changed', 'warn');
    } finally {
      setRepairing(false);
    }
  };

  /** v3.10 — import a Standard MIDI File as dynamic channels. */
  const importMidiFiles = async (file: File) => {
    try {
      const parsed = parseMidiFile(await file.arrayBuffer());
      const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
        channels,
        persona: deckPersona,
      });
      const result = importMidiIntoProject(document, parsed);
      const legacy = cloneProject(projectToLegacy(result.project));
      applyUniversalDocument(result.project, { record: `Imported ${file.name}` });
      projectRef.current = legacy;
      setProject(legacy);
      engine.syncProject(legacy, deckPersona);
      pushPill(
        `🎹 ${file.name} · ${result.imported.length} track${result.imported.length === 1 ? '' : 's'} · ${parsed.bpm} BPM in the file`,
        'success',
      );
    } catch (error) {
      pushPill(
        `⚠️ ${error instanceof Error ? error.message : 'That MIDI file could not be imported'}`,
        'warn',
      );
    }
  };

  /** v3.10 — save a named snapshot of the open document. */
  const saveCurrentVersion = (name: string) => {
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    universalRef.current = document;
    setVersions(saveVersion(document, name));
    pushPill(`💾 Version saved · ${name.trim() || 'snapshot'}`, 'success');
  };

  /** v3.10 — restore a saved snapshot as the open song. */
  const restoreSongVersion = (id: string) => {
    const version = getVersion(id);
    if (!version) {
      pushPill('⚠️ That version is no longer stored', 'warn');
      return;
    }
    const legacy = cloneProject(projectToLegacy(version.project));
    applyUniversalDocument(version.project, { record: `Restored ${version.name}` });
    projectRef.current = legacy;
    setProject(legacy);
    setSelectedSectionId(legacy.sections[0]?.id ?? null);
    engine.loadProject(legacy, deckPersona);
    engine.setDynamicChannels(selectDynamicChannels(version.project));
    pushPill(`↺ Restored version ${version.name}`, 'success');
  };

  const deleteSongVersion = (id: string) => {
    setVersions(deleteVersion(id));
  };

  /** v3.10 — change tempo live (practice speed, reference match). */
  const changeTempo = (nextBpm: number) => {
    const bpm = Math.max(40, Math.min(240, Math.round(nextBpm)));
    commitProject({ ...projectRef.current, bpm }, 'Changed tempo', 'tempo');
    universalRef.current = {
      ...universalRef.current,
      musical: { ...universalRef.current.musical, bpm },
    };
    engine.setBpm(bpm);
  };

  /** v3.10 — match a reference track's tempo and key. */
  const applyReference = (bpm: number, key: ScaleName) => {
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
  };

  /** v3.10 — encode the master into a small Opus/WebM file. */
  const exportCompressed = async () => {
    if (compressing || exporting) return;
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    universalRef.current = document;
    const extras = selectDynamicChannels(document);
    if (!hasAudibleContent(projectRef.current, extras)) {
      setExportError('Nothing to export — every lane is silent.');
      return;
    }
    setCompressing(true);
    setExportError(null);
    try {
      const result = await renderUniversalExport(document, {
        persona: deckPersona,
        bassParams,
        bassAutomation,
        bitDepth: 16,
      });
      const encoded = await encodeCompressedFromWav(result.wav);
      const base = exportBaseName(document.title);
      const name = compressedFileName(base, encoded.mime);
      downloadBlob(encoded.blob, name);
      setLastExport({ name, renderMs: result.renderMs, kicks: 0 });
      pushPill(`🎧 ${name} · ${(encoded.blob.size / 1024).toFixed(0)} KB`, 'success');
    } catch (error) {
      console.error('PulseDeck compressed export failed', error);
      setExportError(error instanceof Error ? error.message : 'Compressed export failed.');
      pushPill('⚠️ Small export failed — the WAV master is still available', 'warn');
    } finally {
      setCompressing(false);
    }
  };

  const shareProject = async (): Promise<ShareMode | null> => {
    // v2 — share the canonical document, so dynamic tracks, polyphonic notes,
    // meter and acoustic space travel with the link. Oversized songs fall back
    // to the four-lane link and say so instead of dropping data silently.
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    const share = buildShareUrlForProject(document);
    window.history.replaceState(null, '', share.url);
    pushPill(
      share.mode === 'universal'
        ? '🔗 Link carries the full song, tracks, meter and persona'
        : `⚠️ ${share.warnings[0] ?? 'Song too large for a lossless link.'}`,
      share.mode === 'universal' ? 'success' : 'warn',
    );

    try {
      await navigator.clipboard.writeText(share.url);
      return share.mode;
    } catch {
      pushPill('🔗 Clipboard blocked — copy the link from the address bar', 'warn');
      return null;
    }
  };

  /* ---------------- projects ---------------- */

  const saveProject = (name: string, options: { restorePoint?: boolean } = {}) => {
    // Rename before the snapshot, so the saved document carries the new title.
    // Otherwise a later disk sync would read the old title from the file and
    // rename the row back (v3.5).
    if (name !== projectRef.current.title) {
      commitProject({ ...projectRef.current, title: name }, 'Renamed project');
    }
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels,
      persona: deckPersona,
    });
    universalRef.current = document;
    const entry: SavedProject = {
      id: currentProjectId ?? newProjectId(),
      name,
      savedAt: Date.now(),
      persona: deckPersona,
      project: cloneProject(projectRef.current),
      channels,
      universal: document,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      restorePoint: options.restorePoint ? true : undefined,
    };
    const previous = projects.find((item) => item.id === entry.id) ?? null;
    // A re-save keeps the row's disk path and pin, or the next sync forks a copy.
    const kept: SavedProject = {
      ...entry,
      diskPath: previous?.diskPath,
      pinned: previous?.pinned,
    };
    const next = [kept, ...projects.filter((item) => item.id !== entry.id)];
    setProjects(next);
    persistProjects(next);
    setCurrentProjectId(entry.id);
    setReplacedProject(previous);
    setReplacedReason('update');
    pushPill(`💾 ${name} saved in this browser`, 'success');
  };

  const openSavedProject = (entry: SavedProject) => {
    dispatcher.clear();
    cancelTweens();
    // Prefer the schema-2 document (it carries every dynamic track); fall back
    // to the 1.0 lanes so pre-1.1 library entries keep opening.
    const document = migrateProject(entry.universal ?? entry.project, {
      persona: entry.persona,
      source: 'library',
    }).project;
    const next = cloneProject(projectToLegacy(document));
    const nextChannels = entry.channels ?? channelMixFromUniversal(document);
    const extras = selectDynamicChannels(document);
    universalRef.current = document;
    setDynamicChannels(extras);
    engine.setDynamicChannels(extras);
    engine.setDynamicSectionActivity(document.sections);
    projectRef.current = next;
    setProject(next);
    clearHistory();
    setCurrentProjectId(entry.id);
    setPresetIndex(-1);
    setDeckPersona(entry.persona);
    setChannels(nextChannels);
    setSelectedTrack(null);
    setSelectedSectionId(next.sections[0]?.id ?? null);
    engine.loadProject(next, entry.persona);
    engine.setTrackMix(trackMix);
    setHookVoice(engine.getSnapshot().hookVoice);
    setBassAutomation(null);
    engine.setBassAutomation(null);
    pushPill(`📂 Opened ${entry.name}`, 'success');
  };

  /**
   * v3.5 — delete the row and its disk file together. If the file cannot go,
   * the row stays: a half delete would let the next sync import it again.
   */
  const deleteProject = async (id: string) => {
    const entry = projects.find((item) => item.id === id);
    if (!entry) return;
    // The stored path can be stale after a rename on disk, so the id rides along.
    let deleted = entry;
    if (entry.diskPath) {
      const removed = await deleteDiskProject(entry.diskPath, bridgeToken, entry.id);
      if (!removed.ok) {
        setDiskSync((current) => ({
          ...current,
          status: 'error',
          message: `Could not remove the disk file: ${removed.error ?? 'unknown error'}`,
          needsToken: removed.unauthorized || current.needsToken,
        }));
        pushPill(`⚠️ ${entry.name} stayed — its disk file could not be removed`, 'warn');
        return;
      }
      // The bridge may have found the file under another name; keep that path.
      if (removed.removedPath) deleted = { ...entry, diskPath: removed.removedPath };
    }
    const next = projects.filter((item) => item.id !== id);
    const nextTrash = pruneTrash([{ entry: deleted, deletedAt: Date.now() }, ...trash]);
    setProjects(next);
    setTrash(nextTrash);
    persistProjects(next, nextTrash);
    if (currentProjectId === id) setCurrentProjectId(null);
    // The bar undoes this now; the trash keeps it recoverable after a reload.
    setDeletedProject(deleted);
    pushPill(
      entry.diskPath
        ? '🗑 Removed from this browser and from disk · Undo is above the list'
        : '🗑 Project removed from this browser · Undo is above the list',
      'warn',
    );
  };

  /**
   * Put a deleted row and its song file back, from the bar or from the trash.
   * A restore counts as a save, so the trash record cannot hide the row.
   */
  const restoreEntry = async (entry: SavedProject) => {
    const restored: SavedProject = { ...entry, savedAt: Date.now() };
    const next = [restored, ...projects.filter((item) => item.id !== restored.id)];
    const nextTrash = trash.filter((item) => item.entry.id !== restored.id);
    setProjects(next);
    setTrash(nextTrash);
    persistProjects(next, nextTrash);
    setDeletedProject(null);

    if (!restored.diskPath) {
      pushPill(`↺ ${restored.name} restored to the library`, 'success');
      return;
    }

    // Only the restored row is new; pushing the whole library fails above 200.
    const pushed = await pushLibraryToDisk([restored], bridgeToken);
    if (!pushed.ok) {
      setDiskSync((current) => ({
        ...current,
        status: 'error',
        message: `${restored.name} is back in the library, but its disk file was not written: ${pushed.error ?? 'unknown error'}`,
        needsToken: pushed.unauthorized || current.needsToken,
      }));
      pushPill(`⚠️ ${restored.name} is back, but the disk file was not written`, 'warn');
      return;
    }
    setDiskSync((current) => ({
      ...current,
      status: 'synced',
      message: `${restored.name} restored · its file is written back to .pulsedeck/songs`,
    }));
    pushPill(`↺ ${restored.name} restored, file written back to disk`, 'success');
  };

  const restoreDeletedProject = async () => {
    if (deletedProject) await restoreEntry(deletedProject);
  };

  const dismissDeletedProject = () => setDeletedProject(null);

  /** Restore a row from the saved trash. */
  const restoreTrashed = (id: string) => {
    const item = trash.find((row) => row.entry.id === id);
    if (item) void restoreEntry(item.entry);
  };

  const purgeTrash = () => {
    setTrash([]);
    persistProjects(projects, []);
    pushPill('🧹 Deleted projects cleared for good', 'info');
  };

  /** v3.6 — rename a row in place; a disk-backed row writes its new title too. */
  const renameProject = async (id: string, rawName: string) => {
    const entry = projects.find((item) => item.id === id);
    const name = rawName.trim().slice(0, 48);
    if (!entry || !name || name === entry.name) return;
    const renamed: SavedProject = {
      ...entry,
      name,
      project: { ...entry.project, title: name },
      universal: entry.universal ? { ...entry.universal, title: name } : undefined,
      savedAt: Date.now(),
    };
    const next = projects.map((item) => (item.id === id ? renamed : item));
    setProjects(next);
    persistProjects(next);
    if (!renamed.diskPath) {
      pushPill(`✏️ Renamed to ${name}`, 'success');
      return;
    }
    const pushed = await pushLibraryToDisk([renamed], bridgeToken);
    pushPill(
      pushed.ok ? `✏️ Renamed to ${name} and written to disk` : `⚠️ Renamed here; the disk write failed`,
      pushed.ok ? 'success' : 'warn',
    );
  };

  const togglePinnedProject = (id: string) => {
    const next = projects.map((item) =>
      item.id === id ? { ...item, pinned: !item.pinned } : item,
    );
    setProjects(next);
    persistProjects(next);
  };

  /** v3.6 — snapshot the deck before an agent session; it is a normal saved project. */
  const saveRestorePoint = () => {
    const stamp = new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
    const name = `${project.title} · restore ${stamp}`.slice(0, 48);
    saveProject(name, { restorePoint: true });
    pushPill('🕒 Restore point saved', 'success');
  };

  /** Put back the saved copy that the last update overwrote. */
  const restoreReplacedProject = () => {
    if (!replacedProject) return;
    const next = [replacedProject, ...projects.filter((item) => item.id !== replacedProject.id)];
    setProjects(next);
    persistProjects(next);
    setReplacedProject(null);
    pushPill(`↺ ${replacedProject.name} restored to the earlier saved copy`, 'success');
  };

  const dismissReplacedProject = () => setReplacedProject(null);

  const duplicateProject = (entry: SavedProject) => {
    const copy: SavedProject = {
      ...entry,
      id: newProjectId(),
      name: `${entry.name} copy`.slice(0, 48),
      savedAt: Date.now(),
      channels: entry.channels ?? emptyChannels(),
    };
    const next = [copy, ...projects];
    setProjects(next);
    persistProjects(next);
    pushPill(`📑 Duplicated ${entry.name}`, 'success');
  };

  const newProject = () => {
    selectPreset(0);
    setCurrentProjectId(null);
    clearSession();
    pushPill('🆕 New project · MIDNIGHT PHONK', 'info');
  };

  /* ---------------- v3.4 library files and disk sync ---------------- */

  const exportProjectFile = (entry: SavedProject) => {
    try {
      const blob = new Blob([serializeProjectFile(entry)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${entry.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'pulsedeck'}.pulsedeck.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      pushPill(`⬇ ${entry.name} exported as .pulsedeck.json`, 'success');
    } catch {
      pushPill('⚠️ The project file could not be created', 'warn');
    }
  };

  const importProjectFiles = async (file: File) => {
    try {
      const entry = parseProjectFile(await file.text());
      if (!entry) {
        pushPill('⚠️ That file is not a PulseDeck project', 'warn');
        return;
      }
      const previous = projects.find((item) => item.id === entry.id) ?? null;
      const next = [entry, ...projects.filter((item) => item.id !== entry.id)];
      setProjects(next);
      persistProjects(next);
      if (previous) {
        // The file carried an existing id, so this replaced a saved row.
        setReplacedProject(previous);
        setReplacedReason('import');
        pushPill(`📥 ${entry.name} imported and replaced the earlier copy · Undo is above the list`, 'warn');
      } else {
        pushPill(`📥 ${entry.name} imported into the library`, 'success');
      }
    } catch {
      pushPill('⚠️ The project file could not be read', 'warn');
    }
  };

  const syncLibrary = async () => {
    setDiskSync({ status: 'syncing', message: 'Reading .pulsedeck/songs…', diskCount: diskSync.diskCount });
    const result = await syncLibraryWithDisk(projects, bridgeToken);
    setProjects(result.projects);
    persistProjects(result.projects);
    setDiskConflicts(result.conflicts);
    setDiskSync(result.state);
    pushPill(
      result.state.status === 'synced'
        ? `⇅ Disk library synced · ${result.state.message}`
        : `⚠️ ${result.state.message}`,
      result.state.status === 'synced' ? 'success' : 'warn',
    );
  };

  /**
   * v3.6 — read the disk library when the panel opens. This is a read only:
   * the songs directory is never written until the user presses Sync.
   */
  const checkDisk = async () => {
    const listing = await fetchDiskLibrary(bridgeToken);
    if (!listing.ok) {
      setDiskSync((current) => ({
        ...current,
        status: 'unavailable',
        message: listing.error ?? 'No disk library.',
        needsToken: listing.unauthorized || current.needsToken,
      }));
      return;
    }
    setDiskSync((current) => ({
      ...current,
      message: `${listing.songs.length} song file${listing.songs.length === 1 ? '' : 's'} in .pulsedeck/songs · press Sync to import or write the changes`,
      diskCount: listing.songs.length,
    }));
  };

  // Read the disk once per visit; the token only affects a sync, not this read.
  useEffect(() => {
    if (workspace === 'projects') void checkDisk();
  }, [workspace]);

  const restoreSession = () => {
    if (!session) return;
    dispatcher.clear();
    const document = migrateProject(session.universal ?? session.project, {
      persona: session.persona,
      source: 'autosave',
    }).project;
    const next = cloneProject(projectToLegacy(document));
    const nextChannels = session.channels ?? channelMixFromUniversal(document);
    const extras = selectDynamicChannels(document);
    universalRef.current = document;
    setDynamicChannels(extras);
    engine.setDynamicChannels(extras);
    engine.setDynamicSectionActivity(document.sections);
    projectRef.current = next;
    setProject(next);
    clearHistory();
    setPresetIndex(-1);
    setDeckPersona(session.persona);
    setChannels(nextChannels);
    setSelectedSectionId(next.sections[0]?.id ?? null);
    engine.loadProject(next, session.persona);
    setHookVoice(engine.getSnapshot().hookVoice);
    pushPill('♻️ Autosaved session restored', 'success');
  };

  /* ---------------- keyboard ---------------- */

  const shortcutRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  shortcutRef.current = (event) => {
    if (event.defaultPrevented || event.repeat) return;

    const mod = event.metaKey || event.ctrlKey;

    // v3.9 — the palette toggle must also fire while its search box has focus,
    // so it runs before the text-input guard. Shift swaps the selected track.
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (palette) {
        setPalette(null);
        return;
      }
      setPalette(
        event.shiftKey && selectedChannelId
          ? { mode: 'swap', channelId: selectedChannelId }
          : { mode: 'add' },
      );
      return;
    }

    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return;
    }

    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveProject(projectRef.current.title);
      return;
    }
    if (mod) return;

    if (event.code === 'Space') {
      event.preventDefault();
      toggleTransport();
      return;
    }

    const laneIndex = ['1', '2', '3', '4'].indexOf(event.key);
    if (laneIndex >= 0) {
      event.preventDefault();
      const trackId = TRACK_IDS[laneIndex];
      changeMix(trackId, { muted: !trackMix[trackId].muted });
      return;
    }

    if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      mutateTrack();
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => shortcutRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /** A shared link announces itself once, after the pill tray exists. */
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
  }, [sharedSong]);


  return {
    PRESET_CHIPS,
    QUICK_START_PROMPT,
    activeSection,
    activeSource,
    addInstrument,
    agentFlash,
    agentPaused,
    agentQueue,
    auditionInstrument,
    bassAutomation,
    bassParams,
    bridgeStatus,
    changeAcousticSpace,
    changeAutomation,
    changeBassParams,
    changeChannel,
    changeChannelStrip,
    changeGroove,
    changeHookVoice,
    changeHumanize,
    changeMeter,
    changeMix,
    changeScale,
    changeTempo,
    channels,
    commitProject,
    commitSections,
    composePrompt,
    currentProjectId,
    cursor,
    cycleTrackLength,
    deckPersona,
    bridgeToken,
    deletedProject,
    deleteProject,
    dismissDeletedProject,
    restoreDeletedProject,
    demoRunning,
    diskSync,
    diskConflicts,
    purgeTrash,
    renameProject,
    replacedReason,
    restoreTrashed,
    saveRestorePoint,
    togglePinnedProject,
    trash,
    dna,
    dnaPulse,
    dominant,
    drawAutomation,
    duplicateProject,
    dynamicChannels,
    editChannelNotes,
    editStep,
    engine,
    events,
    evolveTrack,
    exportCompressed,
    exportError,
    exportMaster,
    exportMidiOnly,
    compressing,
    repairing,
    repairs,
    repairSong,
    importMidiFiles,
    versions,
    saveCurrentVersion,
    restoreSongVersion,
    deleteSongVersion,
    applyReference,
    exportProjectFile,
    exportOpen,
    exportStems,
    exporting,
    favorites,
    ghostOpen,
    history,
    hookVoice,
    importProjectFiles,
    keepTrack,
    kickNow,
    knobs,
    laneActivity,
    lastExport,
    lastSync,
    libraryMode,
    loadEnsemble,
    locks,
    mixDynamicChannel,
    motion,
    mutateTrack,
    newProject,
    noteManualSignal,
    noteNow,
    openSavedProject,
    pauseAgent,
    persona,
    pianoRollOpen,
    pills,
    preferences,
    presetIndex,
    previewDna,
    project,
    projectRef,
    projects,
    pushPill,
    queueAction,
    recents,
    redo,
    removeInstrument,
    replacePattern,
    resetDna,
    restoreSession,
    retryChannelSamples,
    resumeAgent,
    replacedProject,
    restoreReplacedProject,
    dismissReplacedProject,
    runDemo,
    saveProject,
    saveState,
    scale,
    selectPreset,
    selectedChannel,
    selectedChannelId,
    selectedSectionId,
    selectedTrack,
    session,
    sessionStarted,
    setBridgeToken,
    setExportOpen,
    setGhostOpen,
    setMotion,
    setPianoRollOpen,
    setSelectedChannelId,
    setSelectedSectionId,
    setSelectedTrack,
    setStageExpanded,
    setVault,
    setWorkspace,
    shareProject,
    skin,
    skinPersona,
    skinPreview, snapshot, stageExpanded,
    stageFeedback,
    stepMs,
    stopAgent,
    swapInstrument,
    syncLibrary,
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
    setPalette,
    previewPrompt,
    previewEnsembleSamples: (instrumentIds: string[]) =>
      engine.prewarmInstruments(instrumentIds),
    workspace,
  };
}
