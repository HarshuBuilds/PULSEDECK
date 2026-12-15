/**
 * PulseDeck — export, repair, MIDI import, and share-link actions.
 *
 * Extracted from `useStudioDeck` to keep the main deck hook focused on core
 * studio state orchestration.
 */

import { useCallback, useState, type MutableRefObject } from 'react';
import type { AudioEngine } from '../audio/AudioEngine';
import { compressedFileName, encodeCompressedFromWav } from '../audio/compressedExport';
import { exportProjectToMidi, midiBlob } from '../audio/midiExporter';
import { importMidiIntoProject, parseMidiFile } from '../audio/midiImporter';
import type { Titan808Params } from '../audio/voices/titan808';
import {
  downloadBlob,
  exportBaseName,
  exportFileNames,
  hasAudibleContent,
  renderStemBundle,
  renderUniversalExport,
} from '../audio/wavExporter';
import type { ExportOptions } from '../components/ExportDialog';
import type { ShareMode } from '../components/TopBar';
import { autoRepairProject } from '../music/repair';
import { buildShareUrlForProject } from '../share/shareLink';
import { projectToLegacy } from '../state/migrations';
import { syncUniversalFromLegacy } from '../state/universalProject';
import type { ChannelMix, NarrationTone, PersonaId, SongProject } from '../types/studio';
import {
  PROJECT_SCHEMA_VERSION,
  dynamicChannels as selectDynamicChannels,
  type TrackChannel,
  type UniversalProject,
} from '../types/universal';

export interface ExportActionsInput {
  engine: AudioEngine;
  projectRef: MutableRefObject<SongProject>;
  universalRef: MutableRefObject<UniversalProject>;
  channelsRef: MutableRefObject<ChannelMix>;
  deckPersonaRef: MutableRefObject<PersonaId>;
  bassParamsRef: MutableRefObject<Titan808Params>;
  bassAutomationRef: MutableRefObject<number[] | null>;
  cloneProject: (project: SongProject) => SongProject;
  setProject: (project: SongProject) => void;
  applyUniversalDocument: (
    next: UniversalProject,
    options?: { mixOnly?: boolean; record?: string; coalesceKey?: string },
  ) => TrackChannel[];
  pushPill: (message: string, tone?: NarrationTone) => void;
}

export function useExportActions(input: ExportActionsInput) {
  const {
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
  } = input;

  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{
    name: string;
    renderMs: number;
    kicks: number;
  } | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [repairs, setRepairs] = useState<string[]>([]);
  const [compressing, setCompressing] = useState(false);

  const exportStems = useCallback(
    async (options: ExportOptions) => {
      const channels = channelsRef.current;
      const deckPersona = deckPersonaRef.current;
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
          bassParams: bassParamsRef.current,
          bassAutomation: bassAutomationRef.current,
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
    },
    [
      bassAutomationRef,
      bassParamsRef,
      channelsRef,
      deckPersonaRef,
      projectRef,
      pushPill,
      universalRef,
    ],
  );

  const exportMaster = useCallback(
    async (options: ExportOptions) => {
      if (exporting) return;
      const channels = channelsRef.current;
      const deckPersona = deckPersonaRef.current;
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

      if (options.includeStems) {
        await exportStems(options);
        return;
      }

      setExporting(true);
      setExportError(null);

      try {
        const result = await renderUniversalExport(document, {
          persona: deckPersona,
          bassParams: bassParamsRef.current,
          bassAutomation: bassAutomationRef.current,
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
    },
    [
      bassAutomationRef,
      bassParamsRef,
      channelsRef,
      deckPersonaRef,
      exportStems,
      exporting,
      projectRef,
      pushPill,
      universalRef,
    ],
  );

  const exportMidiOnly = useCallback(
    (fileName: string) => {
      const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
        channels: channelsRef.current,
        persona: deckPersonaRef.current,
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
    },
    [channelsRef, deckPersonaRef, engine, projectRef, pushPill, universalRef],
  );

  const repairSong = useCallback(() => {
    if (repairing || exporting) return;
    const deckPersona = deckPersonaRef.current;
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels: channelsRef.current,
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
  }, [
    applyUniversalDocument,
    channelsRef,
    cloneProject,
    deckPersonaRef,
    engine,
    exporting,
    projectRef,
    pushPill,
    repairing,
    setProject,
    universalRef,
  ]);

  const importMidiFiles = useCallback(
    async (file: File) => {
      try {
        const deckPersona = deckPersonaRef.current;
        const parsed = parseMidiFile(await file.arrayBuffer());
        const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
          channels: channelsRef.current,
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
    },
    [
      applyUniversalDocument,
      channelsRef,
      cloneProject,
      deckPersonaRef,
      engine,
      projectRef,
      pushPill,
      setProject,
      universalRef,
    ],
  );

  const exportCompressed = useCallback(async () => {
    if (compressing || exporting) return;
    const deckPersona = deckPersonaRef.current;
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels: channelsRef.current,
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
        bassParams: bassParamsRef.current,
        bassAutomation: bassAutomationRef.current,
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
  }, [
    bassAutomationRef,
    bassParamsRef,
    channelsRef,
    compressing,
    deckPersonaRef,
    exporting,
    projectRef,
    pushPill,
    universalRef,
  ]);

  const shareProject = useCallback(async (): Promise<ShareMode | null> => {
    const document = syncUniversalFromLegacy(universalRef.current, projectRef.current, {
      channels: channelsRef.current,
      persona: deckPersonaRef.current,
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
  }, [channelsRef, deckPersonaRef, projectRef, pushPill, universalRef]);

  return {
    exporting,
    exportOpen,
    setExportOpen,
    exportError,
    lastExport,
    repairing,
    repairs,
    compressing,
    exportMaster,
    exportStems,
    exportMidiOnly,
    exportCompressed,
    repairSong,
    importMidiFiles,
    shareProject,
  };
}
