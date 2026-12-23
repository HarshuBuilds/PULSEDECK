import { Suspense, lazy, useEffect, type CSSProperties } from 'react';
import { useStudioDeck } from './hooks/useStudioDeck';
import { exportBaseName } from './audio/wavExporter';
import { AppHeader, WORKSPACES } from './components/AppHeader';
import { ArrangementTimeline } from './components/ArrangementTimeline';
import { Bass808Editor } from './components/Bass808Editor';
import { EnsembleBar } from './components/EnsembleBar';
import { GhostCursor } from './components/GhostCursor';
import { InstrumentRack } from './components/InstrumentRack';
import { LaneEditor } from './components/LaneEditor';
import { MacroRack } from './components/MacroRack';
import { MasterOutput } from './components/MasterOutput';
import { MelodyStrip } from './components/MelodyStrip';
import { PracticeTools } from './components/PracticeTools';
import { PromptComposerBar } from './components/PromptComposerBar';
import { SongAuditBadge } from './components/SongAuditBadge';
import { StudioFooter } from './components/StudioFooter';
import { TopBar } from './components/TopBar';
import { TrackMixer } from './components/TrackMixer';
import { VisualStage } from './components/VisualStage';
import { trackLength } from './types/studio';
import { beatsPerBar, dynamicChannels as selectDynamicChannels, stepsPerBar } from './types/universal';

const ExportDialog = lazy(() => import('./components/ExportDialog').then((m) => ({ default: m.ExportDialog })));
const GhostProducerPanel = lazy(() => import('./components/GhostProducerPanel').then((m) => ({ default: m.GhostProducerPanel })));
const InstrumentOverlays = lazy(() => import('./components/InstrumentOverlays').then((m) => ({ default: m.InstrumentOverlays })));
const PianoRoll = lazy(() => import('./components/PianoRoll').then((m) => ({ default: m.PianoRoll })));
const BridgeWorkspace = lazy(() => import('./workspaces/BridgeWorkspace').then((m) => ({ default: m.BridgeWorkspace })));
const DnaWorkspace = lazy(() => import('./workspaces/DnaWorkspace').then((m) => ({ default: m.DnaWorkspace })));
const LibraryWorkspace = lazy(() => import('./workspaces/LibraryWorkspace').then((m) => ({ default: m.LibraryWorkspace })));
const MixerWorkspace = lazy(() => import('./workspaces/MixerWorkspace').then((m) => ({ default: m.MixerWorkspace })));
const ProjectsWorkspace = lazy(() => import('./workspaces/ProjectsWorkspace').then((m) => ({ default: m.ProjectsWorkspace })));

/** PulseDeck — workspace shell powered by `hooks/useStudioDeck.ts`. */
export default function App() {
  const {
    PRESET_CHIPS, QUICK_START_PROMPT, activeSection, activeSource, addInstrument, agentFlash, agentPaused, agentQueue, auditionInstrument, bassAutomation,
    bassParams, bridgeStatus, bridgeToken, changeAcousticSpace, changeAutomation, changeBassParams, changeChannel, changeChannelStrip, changeMasterFx, changeSpatial, changeHookVoice, changeHumanize, changeGroove, changeMeter, changeMix, changeScale, changeTempo,
    channels, commitProject, commitSections, composePrompt, currentProjectId, cursor, cycleTrackLength, deckPersona, deletedProject, deleteProject, demoRunning, diskSync, dismissDeletedProject, dismissReplacedProject, dna, dnaPulse, dominant,
    duplicateProject, dynamicChannels, drawAutomation, editChannelNotes, editStep, engine, events, evolveTrack, applyReference, compressing, deleteSongVersion, exportCompressed, exportError, exportMaster, exportMidiOnly, exportOpen,
    exportProjectFile, exportStems, exporting, importMidiFiles, repairs, repairing, repairSong, restoreSongVersion, saveCurrentVersion, versions, favorites, ghostOpen, history, hookVoice, importProjectFiles, keepTrack, kickNow, knobs,
    laneActivity, lastExport, lastSync, libraryMode, masterFx, spatial, loadEnsemble, locks, mixDynamicChannel, motion, mutateTrack, newProject, noteManualSignal, noteNow, openSavedProject, pauseAgent, persona, pianoRollOpen, pills, preferences,
    presetIndex, previewDna, project, projectRef, projects, pushPill, queueAction, recents, redo, removeInstrument, replacePattern, replacedProject, resetDna, restoreDeletedProject, restoreReplacedProject, restoreSession, resumeAgent,
    retryChannelSamples, runDemo, saveProject, saveRestorePoint, diskConflicts, purgeTrash, trash, renameProject, replacedReason, restoreTrashed, togglePinnedProject, saveState, scale, selectPreset, selectedChannel,
    selectedChannelId, selectedSectionId, selectedTrack, session, sessionStarted, setExportOpen, setBridgeToken, setGhostOpen, setMotion, setPianoRollOpen, setSelectedChannelId, setSelectedSectionId, setSelectedTrack, setStageExpanded,
    setVault, setWorkspace, shareProject, shortcutsHelpOpen, setShortcutsHelpOpen, skin, skinPersona, skinVariant, setSkinVariant, skinPreview, snapshot, stageExpanded, stageFeedback, stepMs, stopAgent, swapInstrument, syncLibrary, toggleArrangementLock, toggleFavorite, toggleMacroLock,
    toggleTrackLock, toggleTransitions, toggleTransport, toggleUiSounds, trackMix, uiSounds, undo, universalRef, arrangementAutomation, vault, palette, paletteCommands, setPalette, previewPrompt, previewEnsembleSamples, workspace,
  } = useStudioDeck();

  // The Ghost rail is a 272px column on a wide screen and a full overlay below 1280.
  // Collapse it when the viewport cannot hold it, so it never covers the shell.
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 1279px)');
    const sync = () => {
      if (narrow.matches) setGhostOpen(false);
    };
    sync();
    narrow.addEventListener('change', sync);
    return () => narrow.removeEventListener('change', sync);
  }, [setGhostOpen]);

  const editor = selectedTrack ? (
    selectedTrack === 'bass808' ? (
      <Bass808Editor
        steps={project.tracks.bass808}
        scale={project.scale}
        accent={persona.accent}
        playing={snapshot.playing}
        liveStep={snapshot.step}
        engine={engine}
        loopLength={trackLength(project, 'bass808')}
        params={bassParams}
        automation={bassAutomation}
        drive={snapshot.drive}
        onSteps={(steps, label) => replacePattern('bass808', steps, label)}
        onParams={changeBassParams}
        onDrive={(value) => {
          engine.setDrive(value);
          commitProject({ ...projectRef.current, drive: value }, 'Moved drive', 'macro-drive');
        }}
        onAutomation={changeAutomation}
        onClose={() => setSelectedTrack(null)}
      />
    ) : (
      <LaneEditor
        trackId={selectedTrack}
        steps={project.tracks[selectedTrack]}
        scale={project.scale}
        accent={persona.accent}
        hookVoice={hookVoice}
        onSteps={(steps, label) => replacePattern(selectedTrack, steps, label)}
        onHookVoice={changeHookVoice}
        onClose={() => setSelectedTrack(null)}
      />
    )
  ) : null;

  return (
    <div
      className="deck-skin relative min-h-screen"
      data-persona={skinPersona}
      data-skin-variant={skinVariant ?? undefined}
      style={{ '--accent': skin.accent } as CSSProperties}
    >
      <GhostCursor target={cursor?.target ?? null} label={cursor?.label ?? null} accent={persona.accent} />

      <AppHeader
        title={project.title}
        accent={persona.accent}
        personaLabel={persona.name}
        workspace={workspace}
        onWorkspace={setWorkspace}
        saveState={saveState}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={undo}
        onRedo={redo}
        onRename={(title) => commitProject({ ...projectRef.current, title }, 'Renamed project')}
        uiSounds={uiSounds}
        onToggleUiSounds={toggleUiSounds}
        motion={motion}
        onToggleMotion={() => setMotion((value) => (value === 'full' ? 'reduced' : 'full'))}
        ghostOpen={ghostOpen}
        onToggleGhost={() => setGhostOpen((value) => !value)}
        agentBusy={agentQueue > 0}
        shortcutsHelpOpen={shortcutsHelpOpen}
        onToggleShortcutsHelp={() => setShortcutsHelpOpen((open) => !open)}
      />

      <div
        className="mx-auto max-w-[1680px] px-3 sm:px-5"
        style={{ paddingBottom: 'calc(var(--master-bar-h) + 2.25rem)' }}
      >
        <TopBar
          accent={persona.accent}
          engineState={snapshot.contextState}
          bpm={snapshot.bpm}
          meter={universalRef.current.musical.timeSignature}
          scale={project.scale}
          playing={snapshot.playing}
          presetIndex={presetIndex}
          presets={PRESET_CHIPS}
          onToggleTransport={toggleTransport}
          onStop={() => engine.stop()}
          onBpmChange={(bpm) => {
            engine.setBpm(bpm);
            commitProject({ ...projectRef.current, bpm }, 'Changed tempo', 'bpm');
            noteManualSignal();
          }}
          onScaleChange={changeScale}
          onSelectPreset={selectPreset}
          bridgeStatus={bridgeStatus}
          demoRunning={demoRunning}
          agentQueue={agentQueue}
          promptText={QUICK_START_PROMPT}
          onRunDemo={runDemo}
          exporting={exporting}
          onExport={() => setExportOpen(true)}
          onShare={shareProject}
          uiSounds={uiSounds}
          onToggleUiSounds={toggleUiSounds}
          dna={{
            persona: dominant.persona,
            confidence: dominant.confidence,
            scores: dna.scores,
            keeps: dna.signals.keeps,
            gravityBpm: dna.signals.bpmWeight > 0 ? Math.round(dna.signals.bpmAverage) : null,
            skin: skinPersona,
            skinVariant,
            previewing: skinPreview !== null,
          }}
          dnaPulse={dnaPulse}
          onPreviewDna={previewDna}
          onSelectSkinVariant={setSkinVariant}
          onResetDna={resetDna}
        />

        <div className="mt-3 flex flex-col gap-3.5 xl:flex-row">
          <main className="min-w-0 flex-1">
            <h1 className="sr-only">
              {WORKSPACES.find((entry) => entry.id === workspace)?.label ?? 'PulseDeck'} —{' '}
              {project.title}
            </h1>
            {workspace === 'studio' ? (
              <div className="space-y-4">
                <PromptComposerBar
                  accent={persona.accent}
                  busy={exporting}
                  onCompose={composePrompt}
                  onPreview={previewPrompt}
                />

                <VisualStage
                  engine={engine}
                  playing={snapshot.playing}
                  bpm={snapshot.bpm}
                  scaleLabel={scale.label}
                  sectionName={snapshot.sectionName}
                  step={snapshot.step}
                  stepsPerBar={stepsPerBar(universalRef.current.musical.timeSignature)}
                  beatsPerBar={beatsPerBar(universalRef.current.musical.timeSignature)}
                  bar={snapshot.bar}
                  sectionBars={snapshot.sectionBars}
                  totalBars={snapshot.totalBars}
                  laneActivity={laneActivity}
                  agentFeedback={stageFeedback}
                  agentBusy={agentQueue > 0}
                  expanded={stageExpanded}
                  onToggleExpand={() => setStageExpanded((value) => !value)}
                  motion={motion}
                  kickNow={kickNow}
                  noteNow={noteNow}
                  accent={persona.accent}
                  accentAlt={skin.accentAlt}
                  visualizer={skin.visualizer}
                  persona={skinPersona}
                  title={project.title}
                  pills={pills}
                  project={project}
                  trackMix={trackMix}
                  dynamicChannels={selectDynamicChannels(universalRef.current)}
                  timeSignature={universalRef.current.musical.timeSignature}
                  sectionIndex={snapshot.sectionIndex}
                  onPracticeTempo={changeTempo}
                />

                <div className="mt-6 space-y-4">
                <ArrangementTimeline
                  sections={project.sections}
                  selectedId={selectedSectionId}
                  activeIndex={snapshot.sectionIndex}
                  bar={snapshot.bar}
                  step={snapshot.step}
                  meter={universalRef.current.musical.timeSignature}
                  playing={snapshot.playing}
                  accent={persona.accent}
                  stepMs={stepMs}
                  locked={locks.arrangement}
                  engine={engine}
                  transitions={project.transitions === true}
                  onToggleTransitions={toggleTransitions}
                  onJump={(index) => {
                    engine.playUiClick('section');
                    engine.jumpToSection(index);
                    setSelectedSectionId(project.sections[index]?.id ?? null);
                  }}
                  onSelect={setSelectedSectionId}
                  onChange={commitSections}
                  automation={arrangementAutomation ?? undefined}
                  onAutomationChange={drawAutomation}
                  automationChannelId={selectedChannel?.id ?? null}
                />

                <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1fr)_272px]">
                  <TrackMixer
                    tracks={project.tracks}
                    scale={project.scale}
                    accent={persona.accent}
                    playing={snapshot.playing}
                    liveStep={snapshot.step}
                    activeSection={activeSection}
                    mix={trackMix}
                    channels={channels}
                    engine={engine}
                    locks={locks.tracks}
                    lengths={{
                      drums: trackLength(project, 'drums'),
                      bass808: trackLength(project, 'bass808'),
                      hook: trackLength(project, 'hook'),
                      pad: trackLength(project, 'pad'),
                    }}
                    selected={selectedTrack}
                    flash={agentFlash}
                    onStepEdit={editStep}
                    onMutate={mutateTrack}
                    onEvolve={evolveTrack}
                    onCycleLength={cycleTrackLength}
                    onMixChange={changeMix}
                    onChannelChange={changeChannel}
                    onKeep={keepTrack}
                    onSelect={(trackId) => setSelectedTrack(trackId)}
                    onToggleLock={toggleTrackLock}
                    onOpenEditor={(trackId) => setSelectedTrack(trackId)}
                    onClear={(trackId) =>
                      replacePattern(
                        trackId,
                        project.tracks[trackId].map((event) => ({ ...event, active: false })),
                        `Cleared ${trackId}`,
                      )
                    }
                  />
                  <MacroRack
                    knobs={knobs}
                    accent={persona.accent}
                    groove={{
                      groove: project.grooveTemplate ?? 'straight',
                      humanize: project.humanize ?? 0,
                      onGroove: changeGroove,
                      onHumanize: changeHumanize,
                    }}
                  />
                </div>
                </div>

                <div className="mt-8 space-y-3">
                <EnsembleBar
                  accent={persona.accent}
                  meter={universalRef.current.musical.timeSignature}
                  acoustic={universalRef.current.acoustics.id}
                  onMeter={changeMeter}
                  onAcoustic={changeAcousticSpace}
                  onEnsemble={loadEnsemble}
                  onPreviewInstruments={previewEnsembleSamples}
                />

                <SongAuditBadge
                  project={universalRef.current}
                  accent={persona.accent}
                  onRepair={repairSong}
                  repairing={repairing}
                  repairs={repairs}
                />

                <PracticeTools
                  engine={engine}
                  accent={persona.accent}
                  playing={snapshot.playing}
                  bpm={snapshot.bpm}
                  step={snapshot.step}
                  stepsPerBar={stepsPerBar(universalRef.current.musical.timeSignature)}
                  onToggleTransport={toggleTransport}
                />

                <InstrumentRack
                  channels={dynamicChannels}
                  accent={persona.accent}
                  selectedId={selectedChannelId}
                  getStatus={(instrumentId) => engine.getSampleStatus(instrumentId)}
                  onSelect={setSelectedChannelId}
                  onAdd={() => setVault({ mode: 'add' })}
                  onSwap={(channelId) => setVault({ mode: 'swap', channelId })}
                  onRemove={removeInstrument}
                  onEdit={(channelId) => {
                    setSelectedChannelId(channelId);
                    setPianoRollOpen(true);
                  }}
                  onMix={mixDynamicChannel}
                  onAudition={(channelId) => {
                    const channel = dynamicChannels.find((entry) => entry.id === channelId);
                    if (channel) auditionInstrument(channel.instrumentId);
                  }}
                  onQuickSwap={swapInstrument}
                  favorites={favorites}
                />

                {selectedChannel ? (
                  <MelodyStrip
                    channel={selectedChannel}
                    scale={project.scale}
                    accent={persona.accent}
                    onNotes={(notes) => editChannelNotes(selectedChannel.id, notes, 'Edited melody')}
                    onOpen={() => setPianoRollOpen(true)}
                  />
                ) : null}

                {editor}
                </div>
              </div>
            ) : null}

            <Suspense fallback={<SurfaceSkeleton />}>
              {workspace === 'mixer' ? (
                <MixerWorkspace
                  engine={engine}
                  playing={snapshot.playing}
                  accent={persona.accent}
                  mix={trackMix}
                  channels={channels}
                  locks={locks}
                  drive={snapshot.drive}
                  sidechain={snapshot.sidechain}
                  filterHz={snapshot.filterHz}
                  onMixChange={changeMix}
                  onChannelChange={changeChannel}
                  onToggleTrackLock={toggleTrackLock}
                  onDynamicStrip={changeChannelStrip}
                  masterFx={masterFx}
                  onMasterFx={changeMasterFx}
                  spatial={spatial}
                  onSpatial={changeSpatial}
                  onDynamicRetry={retryChannelSamples}
                  onDrive={(value) => {
                    engine.setDrive(value);
                    commitProject({ ...projectRef.current, drive: value }, 'Moved drive', 'macro-drive');
                  }}
                  onSidechain={(value) => {
                    engine.setSidechain(value);
                    commitProject(
                      { ...projectRef.current, sidechain: value },
                      'Moved pump',
                      'macro-sidechain',
                    );
                  }}
                  onFilter={(hz) => {
                    engine.setFilterHz(hz);
                    commitProject({ ...projectRef.current, filterHz: hz }, 'Moved cut', 'macro-filter');
                  }}
                  dynamicChannels={dynamicChannels}
                  onDynamicMix={mixDynamicChannel}
                  onDynamicRemove={removeInstrument}
                />
              ) : null}

              {workspace === 'library' ? (
                <LibraryWorkspace
                  dna={dna}
                  accent={persona.accent}
                  currentPreset={presetIndex}
                  titanParams={bassParams}
                  hookVoice={hookVoice}
                  onLoadPreset={selectPreset}
                  onLoadKept={(pattern) => {
                    const steps = pattern.pattern.map((event) => ({ ...event }));
                    replacePattern(pattern.trackId, steps, 'Loaded kept motif');
                    setSelectedTrack(pattern.trackId);
                    pushPill(`🔥 Loaded kept ${pattern.trackId} motif`, 'success');
                  }}
                  onSelectTrack={(trackId) => {
                    setSelectedTrack(trackId);
                    setWorkspace('studio');
                  }}
                  onHookVoice={changeHookVoice}
                />
              ) : null}

              {workspace === 'dna' ? (
                <DnaWorkspace
                  project={project}
                  dna={dna}
                  accent={persona.accent}
                  dominant={dominant}
                  skinPersona={skinPersona}
                  previewing={skinPreview !== null}
                  skinVariant={skinVariant}
                  onSelectSkinVariant={setSkinVariant}
                  currentPreset={presetIndex}
                  onPreview={previewDna}
                  onReset={resetDna}
                  onLoadPreset={(index) => {
                    selectPreset(index);
                    setWorkspace('studio');
                  }}
                  preferences={preferences}
                />
              ) : null}

              {workspace === 'bridge' ? (
                <BridgeWorkspace
                  bridgeStatus={bridgeStatus}
                  endpoint={`${typeof window === 'undefined' ? 'http://localhost:4400' : window.location.origin}/agent`}
                  queue={agentQueue}
                  events={events}
                  locks={locks}
                  lastSync={lastSync}
                  engineState={snapshot.contextState}
                  sessionStartedAt={sessionStarted.current}
                  onToggleTrackLock={toggleTrackLock}
                  onToggleArrangementLock={toggleArrangementLock}
                  onOpenWorkspace={setWorkspace}
                  restorePoints={projects.filter((entry) => entry.restorePoint)}
                  onSaveRestorePoint={saveRestorePoint}
                  onOpenRestorePoint={(id) => {
                    const point = projects.find((entry) => entry.id === id);
                    if (point) {
                      openSavedProject(point);
                      setWorkspace('studio');
                    }
                  }}
                />
              ) : null}

              {workspace === 'projects' ? (
                <ProjectsWorkspace
                  projects={projects} currentId={currentProjectId} currentTitle={project.title} currentPersona={deckPersona}
                  session={session} accent={persona.accent} storageMode={libraryMode} diskSync={diskSync}
                  token={bridgeToken} onTokenChange={setBridgeToken}
                  overwritten={replacedProject} onRestoreOverwritten={restoreReplacedProject} onDismissOverwritten={dismissReplacedProject}
                  deleted={deletedProject} onRestoreDeleted={restoreDeletedProject} onDismissDeleted={dismissDeletedProject}
                  trash={trash} replacedReason={replacedReason} conflicts={diskConflicts}
                  onPurgeTrash={purgeTrash} onRestoreTrashed={(id) => void restoreTrashed(id)}
                  onRename={(id, name) => void renameProject(id, name)} onTogglePinned={togglePinnedProject}
                  onOpenWorkspace={setWorkspace} onSave={saveProject} onOpen={openSavedProject}
                  onDelete={deleteProject} onDuplicate={duplicateProject} onNew={newProject}
                  onRestoreSession={restoreSession} onExportProject={exportProjectFile} onImportProjects={importProjectFiles}
                  onImportMidi={(file) => void importMidiFiles(file)} versions={versions} onSaveVersion={saveCurrentVersion}
                  onRestoreVersion={restoreSongVersion} onDeleteVersion={deleteSongVersion}
                  onApplyReference={applyReference} onSyncDisk={() => void syncLibrary()}
                />
              ) : null}
            </Suspense>
          </main>

          {ghostOpen ? (
            <Suspense fallback={null}>
              <div aria-hidden onClick={() => setGhostOpen(false)} className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] xl:hidden" />
              <GhostProducerPanel
                events={events} bridgeStatus={bridgeStatus} paused={agentPaused} busy={agentQueue > 0}
                queue={agentQueue} projectTitle={project.title} accent={persona.accent} locks={locks}
                activeSource={activeSource} onPause={pauseAgent} onResume={resumeAgent} onStop={stopAgent} onUndo={undo}
                onReplay={(event) => {
                  if (!event.action) return;
                  queueAction(event.action, event.source);
                  pushPill(`↻ Replaying ${event.label}`, 'action');
                }}
                onToggleTrackLock={toggleTrackLock} onToggleMacroLock={toggleMacroLock}
                onToggleArrangementLock={toggleArrangementLock} onClose={() => setGhostOpen(false)}
              />
            </Suspense>
          ) : null}
        </div>

        <MasterOutput
          engine={engine} playing={snapshot.playing} sectionName={snapshot.sectionName}
          bar={snapshot.bar} sectionBars={snapshot.sectionBars} accent={persona.accent} bridgeStatus={bridgeStatus}
        />

        <StudioFooter
          engine={engine} personaName={persona.name} visualizerLabel={skin.visualizerLabel}
          footerAccent="var(--footer-accent)" playing={snapshot.playing} sectionName={snapshot.sectionName}
          bar={snapshot.bar} sectionBars={snapshot.sectionBars} keeps={dna.signals.keeps}
          projects={projects.length} bridgeStatus={bridgeStatus}
        />
      </div>

      <Suspense fallback={null}>
        {exportOpen ? (
          <ExportDialog
            open={exportOpen} accent={persona.accent} baseName={exportBaseName(project.title)}
            exporting={exporting} lastResult={lastExport} error={exportError}
            onClose={() => setExportOpen(false)} onExport={(options) => void exportMaster(options)}
            onExportMidi={exportMidiOnly} onExportStems={(options) => void exportStems(options)}
            onExportCompressed={() => void exportCompressed()} compressing={compressing}
          />
        ) : null}

        {palette !== null || vault !== null ? (
          <InstrumentOverlays
            palette={palette} vault={vault} channels={dynamicChannels} accent={persona.accent}
            favorites={favorites} recents={recents} getStatus={(instrumentId) => engine.getSampleStatus(instrumentId)}
            commands={paletteCommands} onClosePalette={() => setPalette(null)} onCloseVault={() => setVault(null)}
            onToggleFavorite={toggleFavorite} onAudition={auditionInstrument}
            onChoosePalette={(instrumentId) => {
              if (palette?.mode === 'swap' && palette.channelId) swapInstrument(palette.channelId, instrumentId);
              else addInstrument(instrumentId);
              setPalette(null);
            }}
            onChooseVault={(instrumentId) => {
              if (vault?.mode === 'swap' && vault.channelId) swapInstrument(vault.channelId, instrumentId);
              else addInstrument(instrumentId);
            }}
          />
        ) : null}

        {pianoRollOpen && selectedChannel ? (
          <PianoRoll
            open={pianoRollOpen} channel={selectedChannel} scale={project.scale} meterSteps={snapshot.stepsPerBar}
            accent={persona.accent} engine={engine} playing={snapshot.playing} liveStep={snapshot.step}
            onClose={() => setPianoRollOpen(false)}
            onChange={(notes, label) => { if (selectedChannel) editChannelNotes(selectedChannel.id, notes, label); }}
            onPreview={(pitch) => { if (selectedChannel) void engine.previewInstrument(selectedChannel.instrumentId, pitch); }}
          />
        ) : null}
      </Suspense>
    </div>
  );
}

/** A 120ms skeleton so a workspace chunk load never paints an empty frame. */
function SurfaceSkeleton() {
  return (
    <div aria-hidden className="pd-panel p-4">
      <div className="h-4 w-44 rounded-tag bg-surface-raised" />
      <div className="mt-3 h-24 rounded-card bg-surface-raised/60" />
    </div>
  );
}
