/**
 * PulseDeck — Agent Bridge SSE, demo producer, and event log state.
 *
 * Extracted from `useStudioDeck` to separate bridge transport & queuing from
 * musical editing state.
 */

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { ActionDispatcher, describeAction } from '../agent/actionDispatcher';
import { demoScenarioFor } from '../agent/demoAgent';
import type { AudioEngine } from '../audio/AudioEngine';
import type { HookVoice } from '../audio/voices/metallicHook';
import type { AgentChange, AgentEvent, AgentEventStatus } from '../components/GhostProducerPanel';
import type { BridgeStatus } from '../components/TopBar';
import { bridgeAuthHeaders } from '../state/librarySync';
import { migrateProject, projectToLegacy } from '../state/migrations';
import type {
  AgentAction,
  NarrationTone,
  PersonaId,
  SongProject,
  SonicDNA,
} from '../types/studio';
import type { TrackChannel, UniversalProject } from '../types/universal';

export interface AgentBridgeInput {
  engine: AudioEngine;
  universalRef: MutableRefObject<UniversalProject>;
  project: SongProject;
  dna: SonicDNA;
  dominantPersona: PersonaId;
  dynamicChannels: TrackChannel[];
  bridgeToken: string;
  applyUniversalDocument: (
    next: UniversalProject,
    options?: { mixOnly?: boolean; record?: string; coalesceKey?: string },
  ) => TrackChannel[];
  setSelectedSectionId: (id: string | null) => void;
  setSelectedChannelId: (id: string | null) => void;
  setDeckPersona: (persona: PersonaId) => void;
  setHookVoice?: (voice: HookVoice) => void;
  pushPill: (message: string, tone?: NarrationTone) => void;
}

export function useAgentBridge(input: AgentBridgeInput) {
  const {
    engine,
    universalRef,
    project,
    dna,
    dominantPersona,
    dynamicChannels,
    bridgeToken,
    applyUniversalDocument,
    setSelectedSectionId,
    setSelectedChannelId,
    setDeckPersona,
    pushPill,
  } = input;

  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [agentPaused, setAgentPaused] = useState(false);
  const [agentQueue, setAgentQueue] = useState(0);
  const [demoRunning, setDemoRunning] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>('connecting');
  const [activeSource, setActiveSource] = useState<'bridge' | 'demo' | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);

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

  const eventSeq = useRef(0);
  const pendingRef = useRef(new Map<AgentAction, { id: number; source: 'bridge' | 'demo' }>());
  const demoRunningRef = useRef(false);
  demoRunningRef.current = demoRunning;
  const agentPausedRef = useRef(false);
  agentPausedRef.current = agentPaused;
  const bufferedRef = useRef<AgentAction[]>([]);

  const recordEvent = useCallback(
    (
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
    },
    [],
  );

  const queueAction = useCallback(
    (action: AgentAction, source: 'bridge' | 'demo') => {
      const id = recordEvent(action, source, 'pending');
      pendingRef.current.set(action, { id, source });
      setAgentQueue(dispatcher.remaining + 1);
      dispatcher.enqueue([action]);
    },
    [dispatcher, recordEvent],
  );

  useEffect(() => {
    setBridgeStatus('connecting');
    const localDev =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === '[::1]');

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
        // Malformed SSE frames are ignored safely.
      }
    };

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
        // Malformed documents are ignored safely.
      }
    };

    const handleHello = () => setBridgeStatus('online');

    source.addEventListener('action', handleFrame);
    source.addEventListener('project', handleProjectFrame);
    source.addEventListener('hello', handleHello);

    return () => {
      source.removeEventListener('action', handleFrame);
      source.removeEventListener('project', handleProjectFrame);
      source.removeEventListener('hello', handleHello);
      source.close();
    };
  }, [
    applyUniversalDocument,
    bridgeToken,
    dispatcher,
    engine,
    pushPill,
    queueAction,
    setDeckPersona,
    setSelectedChannelId,
    setSelectedSectionId,
  ]);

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
  }, [bridgeStatus, dna, project, dynamicChannels, bridgeToken, universalRef]);

  // v3.18 — post live analyser levels to the bridge for `ws://.../agent/meters`.
  useEffect(() => {
    if (bridgeStatus !== 'online') return;
    let disposed = false;
    const postMeters = () => {
      if (disposed) return;
      const snapshot = engine.getSnapshot();
      const channels = universalRef.current.tracks.slice(0, 64).map((track) => ({
        id: track.id,
        name: track.name,
        levelDb: engine.getChannelLevelDb(track.id),
        volume: track.volume,
        pan: track.pan,
      }));
      const tracks = {
        drums: { levelDb: engine.getTrackLevelDb('drums') },
        bass808: { levelDb: engine.getTrackLevelDb('bass808') },
        hook: { levelDb: engine.getTrackLevelDb('hook') },
        pad: { levelDb: engine.getTrackLevelDb('pad') },
      };
      const payload = {
        meters: {
          playing: snapshot.playing,
          masterPeak: engine.getMasterPeak(),
          masterLufs: engine.getMasterLufs(),
          bpm: snapshot.bpm,
          bar: snapshot.bar,
          section: snapshot.sectionName,
          channels,
          tracks,
        },
      };
      void fetch('/agent/meters', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bridgeAuthHeaders(bridgeToken) },
        body: JSON.stringify(payload),
      }).catch(() => undefined);
    };
    const timer = window.setInterval(postMeters, 250);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [bridgeStatus, bridgeToken, engine, universalRef]);

  const runDemo = useCallback(() => {
    setDemoRunning(true);
    setAgentPaused(false);
    const scenario = demoScenarioFor(dominantPersona);
    const actions = scenario.steps.flatMap((step) => step.actions);
    for (const action of actions) {
      const id = recordEvent(action, 'demo', 'pending');
      pendingRef.current.set(action, { id, source: 'demo' });
    }
    setAgentQueue(actions.length);
    dispatcher.enqueue(actions);
    pushPill(`🤖 ${scenario.name} demo taking the deck`, 'action');
  }, [dispatcher, dominantPersona, pushPill, recordEvent]);

  const pauseAgent = useCallback(() => {
    setAgentPaused(true);
    dispatcher.clear();
    setDemoRunning(false);
    setAgentQueue(bufferedRef.current.length);
    pushPill('⏸ Agent paused · new bridge actions are held', 'warn');
  }, [dispatcher, pushPill]);

  const resumeAgent = useCallback(() => {
    setAgentPaused(false);
    const buffered = bufferedRef.current;
    bufferedRef.current = [];
    setAgentQueue(buffered.length);
    for (const action of buffered) queueAction(action, 'bridge');
    pushPill(`▶️ Agent resumed · ${buffered.length} held actions queued`, 'info');
  }, [pushPill, queueAction]);

  const stopAgent = useCallback(() => {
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
  }, [dispatcher, pushPill]);

  return {
    events,
    setEvents,
    agentPaused,
    agentQueue,
    setAgentQueue,
    demoRunning,
    bridgeStatus,
    activeSource,
    setActiveSource,
    lastSync,
    dispatcher,
    applyRef,
    pendingRef,
    demoRunningRef,
    recordEvent,
    queueAction,
    runDemo,
    pauseAgent,
    resumeAgent,
    stopAgent,
  };
}
