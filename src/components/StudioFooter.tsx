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
    <footer className="mt-3 flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1 border-t border-hairline pt-1.5 text-sm text-ink-3">
      <span className="font-medium" style={{ color: footerAccent }}>
        {personaName} deck · {visualizerLabel}
      </span>
      <span>
        {livePlaying ? (
          <>
            {liveSectionName} · bar{' '}
            <span className="pd-num">
              {liveBar}/{liveSectionBars}
            </span>
          </>
        ) : (
          'Ready'
        )}
      </span>
      <span>
        Kept motifs <span className="pd-num">{keeps}</span>
      </span>
      <span>
        Projects <span className="pd-num">{projects}</span>
      </span>
      <span>
        {bridgeStatus === 'online'
          ? 'Agent bridge live'
          : bridgeStatus === 'connecting'
            ? 'Agent bridge linking'
            : bridgeStatus === 'hosted'
              ? 'Static build · demo ready'
              : 'Agent bridge offline'}
      </span>
      <span className="ml-auto">
        <span className="pd-num">v2.0</span> · Universal Studio
      </span>
    </footer>
  );
}
