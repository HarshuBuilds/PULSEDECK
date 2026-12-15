import type { AudioEngine } from '../audio/AudioEngine';
import { useEnginePlayhead } from '../hooks/useEnginePlayhead';
import type { BridgeStatus } from './TopBar';

interface StudioFooterProps {
  engine?: AudioEngine;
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
  engine,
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
  const playhead = useEnginePlayhead(engine);
  const livePlaying = playhead ? playhead.playing : playing;
  const liveSectionName = playhead?.sectionName || sectionName;
  const liveBar = playhead?.bar || bar;
  const liveSectionBars = playhead?.sectionBars || sectionBars;

  return (
    <footer className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/[0.06] pt-3 text-[11px] text-muted">
      <span className="font-medium" style={{ color: footerAccent }}>
        {personaName} deck · {visualizerLabel}
      </span>
      <span className="font-mono tabular-nums">
        {livePlaying ? `${liveSectionName} · bar ${liveBar}/${liveSectionBars}` : 'Ready'}
      </span>
      <span className="font-mono tabular-nums">Kept motifs ×{keeps}</span>
      <span className="font-mono tabular-nums">Projects ×{projects}</span>
      <span>
        {bridgeStatus === 'online'
          ? 'Agent bridge live'
          : bridgeStatus === 'connecting'
            ? 'Agent bridge linking'
            : bridgeStatus === 'hosted'
              ? 'Static build · demo ready'
              : 'Agent bridge offline'}
      </span>
      <span className="ml-auto font-mono text-[10px]">v2.0 · Universal Studio</span>
    </footer>
  );
}
