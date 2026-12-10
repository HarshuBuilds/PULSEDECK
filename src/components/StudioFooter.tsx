import type { BridgeStatus } from './TopBar';

interface StudioFooterProps {
  personaName: string;
  visualizerLabel: string;
  footerAccent: string;
  playing: boolean;
  sectionName: string;
  bar: number;
  sectionBars: number;
  keeps: number;
  projects: number;
  bridgeStatus: BridgeStatus;
}

/** The deck's status strip. Extracted so `App.tsx` stays a workspace shell. */
export function StudioFooter({
  personaName,
  visualizerLabel,
  footerAccent,
  playing,
  sectionName,
  bar,
  sectionBars,
  keeps,
  projects,
  bridgeStatus,
}: StudioFooterProps) {
  return (
    <footer className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.05] pt-2 font-mono text-[7px] uppercase tracking-[0.14em] text-muted">
      <span style={{ color: footerAccent }}>
        {personaName} deck · {visualizerLabel}
      </span>
      <span>{playing ? `${sectionName} · bar ${bar}/${sectionBars}` : 'ready'}</span>
      <span>kept motifs ×{keeps}</span>
      <span>projects ×{projects}</span>
      <span>
        {bridgeStatus === 'online'
          ? 'agent bridge live'
          : bridgeStatus === 'connecting'
            ? 'agent bridge linking'
            : bridgeStatus === 'hosted'
              ? 'static build · demo ready'
              : 'agent bridge offline'}
      </span>
      <span className="ml-auto">v2.0 · universal studio</span>
    </footer>
  );
}
