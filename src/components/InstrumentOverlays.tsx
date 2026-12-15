import { InstrumentPalette, type PaletteCommand } from './InstrumentPalette';
import { InstrumentVault, type VaultMode } from './InstrumentVault';
import type { SampleLoadState } from '../audio/smplrLoader';

interface InstrumentOverlaysProps {
  palette: { mode: VaultMode; channelId?: string } | null;
  vault: { mode: VaultMode; channelId?: string } | null;
  channels: Array<{ id: string; name: string }>;
  accent: string;
  favorites: string[];
  recents: string[];
  getStatus: (instrumentId: string) => SampleLoadState;
  commands?: PaletteCommand[];
  onClosePalette: () => void;
  onCloseVault: () => void;
  onToggleFavorite: (instrumentId: string) => void;
  onAudition: (instrumentId: string) => void;
  onChoosePalette: (instrumentId: string) => void;
  onChooseVault: (instrumentId: string) => void;
}

/**
 * v3.9 — both instrument pickers in one mount: the Cmd/Ctrl+K quick palette and
 * the full vault. Keeps `App.tsx` a workspace shell.
 */
export function InstrumentOverlays({
  palette,
  vault,
  channels,
  accent,
  favorites,
  recents,
  getStatus,
  commands,
  onClosePalette,
  onCloseVault,
  onToggleFavorite,
  onAudition,
  onChoosePalette,
  onChooseVault,
}: InstrumentOverlaysProps) {
  const nameFor = (channelId?: string): string | undefined =>
    channelId ? channels.find((channel) => channel.id === channelId)?.name : undefined;

  return (
    <>
      <InstrumentPalette
        open={palette !== null}
        mode={palette?.mode ?? 'add'}
        targetName={nameFor(palette?.channelId)}
        accent={accent}
        favorites={favorites}
        getStatus={getStatus}
        commands={commands}
        onClose={onClosePalette}
        onAudition={onAudition}
        onChoose={onChoosePalette}
      />

      <InstrumentVault
        open={vault !== null}
        mode={vault?.mode ?? 'add'}
        targetName={nameFor(vault?.channelId)}
        accent={accent}
        favorites={favorites}
        recents={recents}
        getStatus={getStatus}
        onClose={onCloseVault}
        onToggleFavorite={onToggleFavorite}
        onAudition={onAudition}
        onChoose={onChooseVault}
      />
    </>
  );
}
