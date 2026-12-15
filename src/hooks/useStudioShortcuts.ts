/**
 * PulseDeck — studio keyboard shortcuts & modal-gating helpers.
 *
 * Extracted from `useStudioDeck` and extended with:
 * - `[role="dialog"][aria-modal="true"]` gating for single-key shortcuts
 * - `Shift+1..4` track soloing, `Shift+Space` stop & rewind
 * - `L` lock toggle, `[` / `]` section navigation, `Cmd/Ctrl+E` export, `?` help
 */

import { useEffect, useRef } from 'react';
import { TRACK_IDS, type TrackId } from '../types/studio';
import type { TrackMix } from '../audio/AudioEngine';
import type { VaultMode } from '../components/InstrumentVault';

export function isModalDialogOpen(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false;
  return doc.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

export function resolveLaneShortcutIndex(event: Pick<KeyboardEvent, 'key' | 'code'>): number {
  const byKey = ['1', '2', '3', '4'].indexOf(event.key);
  if (byKey >= 0) return byKey;
  const byShiftSymbol = ['!', '@', '#', '$'].indexOf(event.key);
  if (byShiftSymbol >= 0) return byShiftSymbol;
  if (event.code) {
    const byCode = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(event.code);
    if (byCode >= 0) return byCode;
  }
  return -1;
}

export interface StudioShortcutsInput {
  palette: { mode: VaultMode; channelId?: string } | null;
  setPalette: (next: { mode: VaultMode; channelId?: string } | null) => void;
  selectedChannelId: string | null;
  selectedTrack: TrackId | null;
  trackMix: TrackMix;
  undo: () => void;
  redo: () => void;
  saveCurrentProject: () => void;
  openExport: () => void;
  toggleTransport: () => void;
  stopAndRewind: () => void;
  changeMix: (trackId: TrackId, patch: { muted?: boolean; soloed?: boolean }) => void;
  mutateTrack: () => void;
  toggleTrackLock: (trackId: TrackId) => void;
  toggleArrangementLock: () => void;
  stepSection: (delta: -1 | 1) => void;
  toggleShortcutsHelp?: () => void;
}

export function useStudioShortcuts(input: StudioShortcutsInput): void {
  const handlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);

  handlerRef.current = (event) => {
    if (event.defaultPrevented || event.repeat) return;

    const mod = event.metaKey || event.ctrlKey;

    // Cmd/Ctrl+K toggles the quick palette even when its own search box has focus.
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (input.palette) {
        input.setPalette(null);
        return;
      }
      input.setPalette(
        event.shiftKey && input.selectedChannelId
          ? { mode: 'swap', channelId: input.selectedChannelId }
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
      if (event.shiftKey) input.redo();
      else input.undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      input.redo();
      return;
    }
    if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      input.saveCurrentProject();
      return;
    }
    if (mod && event.key.toLowerCase() === 'e') {
      if (isModalDialogOpen()) return;
      event.preventDefault();
      input.openExport();
      return;
    }
    if (mod || event.altKey) return;

    if (isModalDialogOpen()) return;

    if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      if (event.shiftKey) input.stopAndRewind();
      else input.toggleTransport();
      return;
    }

    const laneIndex = resolveLaneShortcutIndex(event);
    if (laneIndex >= 0) {
      event.preventDefault();
      const trackId = TRACK_IDS[laneIndex]!;
      if (event.shiftKey) {
        input.changeMix(trackId, { soloed: !input.trackMix[trackId].soloed });
      } else {
        input.changeMix(trackId, { muted: !input.trackMix[trackId].muted });
      }
      return;
    }

    const lower = event.key.toLowerCase();
    if (lower === 'm') {
      event.preventDefault();
      input.mutateTrack();
      return;
    }

    if (lower === 'l') {
      event.preventDefault();
      if (input.selectedTrack) input.toggleTrackLock(input.selectedTrack);
      else input.toggleArrangementLock();
      return;
    }

    if (event.key === '[') {
      event.preventDefault();
      input.stepSection(-1);
      return;
    }

    if (event.key === ']') {
      event.preventDefault();
      input.stepSection(1);
      return;
    }

    if (event.key === '?' && input.toggleShortcutsHelp) {
      event.preventDefault();
      input.toggleShortcutsHelp();
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handlerRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
