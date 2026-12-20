import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ScanLine, Sparkles } from 'lucide-react';
import type { AudioEngine } from '../audio/AudioEngine';
import { STRIP_HIGH_HZ, STRIP_LOW_HZ, STRIP_MID_HZ } from '../audio/channelStrip';
import {
  MIX_MAX_HZ,
  MIX_MIN_HZ,
  analyzeMixFaults,
  eqTransferDbAt,
  faultFixPatch,
  faultVerdict,
  fixMoveDb,
  masterFaultSuspect,
  type MasterFaultSuspect,
  type MixFaultPin,
  type MixFixVerdict,
} from '../audio/mixDoctor';
import { channelStripOf, NEUTRAL_CHANNEL_STRIP, type ChannelStrip, type TrackChannel } from '../types/universal';
import { computeLevelMatch, describeLevelMatch, type LevelMatchResult } from '../audio/levelMatch';

const LOG_MIN = Math.log10(MIX_MIN_HZ);
const LOG_MAX = Math.log10(MIX_MAX_HZ);
const GRID_FREQS = [60, 180, 500, 1400, 3500, 6500, 12000];
const EQ_RANGE_DB = 18;
/** Selector value for the master bus: analysis only, no strip to fix. */
const MASTER_ID = '__master__';

type BandKey = keyof Pick<ChannelStrip, 'lowDb' | 'midDb' | 'highDb'>;
type Verdict = { moveDb: number; verdict: MixFixVerdict };

const HANDLES: Array<{ key: BandKey; hz: number; label: string }> = [
  { key: 'lowDb', hz: STRIP_LOW_HZ, label: 'LOW' },
  { key: 'midDb', hz: STRIP_MID_HZ, label: 'MID' },
  { key: 'highDb', hz: STRIP_HIGH_HZ, label: 'HIGH' },
];

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function freqToRatio(hz: number): number {
  const value = clamp(hz, MIX_MIN_HZ, MIX_MAX_HZ);
  return (Math.log10(value) - LOG_MIN) / (LOG_MAX - LOG_MIN);
}

function formatHz(hz: number): string {
  if (hz >= 1000) {
    const k = hz / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `${Math.round(hz)}`;
}

function formatSigned(db: number): string {
  const rounded = Math.round(db * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

/** Read a longer window than one analyser frame, so 60 Hz is measurable. */
async function collectSamples(analyser: AnalyserNode): Promise<Float32Array> {
  const chunk = new Float32Array(analyser.fftSize);
  const windows = 8;
  const out = new Float32Array(chunk.length * windows);
  for (let index = 0; index < windows; index += 1) {
    analyser.getFloatTimeDomainData(chunk);
    out.set(chunk, index * chunk.length);
    if (index < windows - 1) {
      // Give the graph time to advance between windows (~0.3 s in total).
      await new Promise<void>((resolve) => window.setTimeout(resolve, 45));
    }
  }
  return out;
}

export function MixDoctorPanel({
  engine,
  playing,
  accent,
  channels,
  onStrip,
}: {
  engine: AudioEngine;
  playing: boolean;
  accent: string;
  channels: TrackChannel[];
  onStrip: (channelId: string, patch: Partial<ChannelStrip>) => void;
}) {
  const [selectedId, setSelectedId] = useState(() => channels[0]?.id ?? MASTER_ID);
  /** `null` means this source has not been scanned yet. */
  const [scan, setScan] = useState<MixFaultPin[] | null>(null);
  /** v3.14 — per-pin master suspect channel (master view only). */
  const [suspects, setSuspects] = useState<Record<string, MasterFaultSuspect | null>>({});
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  /** v3.14 — A/B listen: 'saved' plays the saved strip, 'raw' bypasses it,
   * 'fixed' previews the merged fault fixes without writing them. */
  const [listen, setListen] = useState<'saved' | 'raw' | 'fixed'>('saved');
  /** Loudness-matched A/B trim (monitor side only; saved strip never changes). */
  const [levelMatch, setLevelMatch] = useState<LevelMatchResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const binsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const pins = scan ?? [];
  const hasScanned = scan !== null;
  const channel = useMemo(
    () => channels.find((entry) => entry.id === selectedId),
    [channels, selectedId],
  );
  const isMaster = !channel;
  const sourceLabel = channel?.name ?? 'Master bus';
  const strip = channelStripOf(channel);
  const stripRef = useRef(strip);
  stripRef.current = strip;
  const analyserOf = (): AnalyserNode | null =>
    channel ? engine.getChannelAnalyser(channel.id) : engine.getMasterAnalyser();

  // A removed channel falls back to the master view, never to a blank panel.
  useEffect(() => {
    if (selectedId !== MASTER_ID && !channels.some((entry) => entry.id === selectedId)) {
      setSelectedId(channels[0]?.id ?? MASTER_ID);
    }
  }, [channels, selectedId]);

  // A new source means the old pins and verdicts do not apply any more.
  useEffect(() => {
    setScan(null);
    setVerdicts({});
    setSuspects({});
  }, [selectedId]);

  /** Merged fix spec for the pins on screen, or null when there is nothing to preview. */
  const fixedPreviewSpec = (): ChannelStrip | null => {
    if (!channel || pins.length === 0) return null;
    const merged: ChannelStrip = { ...strip };
    for (const pin of pins) Object.assign(merged, faultFixPatch(pin));
    return merged;
  };

  const applyListen = async (mode: 'saved' | 'raw' | 'fixed') => {
    setListen(mode);
    if (!channel) return;
    if (mode === 'saved') {
      engine.setChannelStripPreview(channel.id, null, 0);
      setLevelMatch(null);
      return;
    }
    const spec =
      mode === 'raw'
        ? { ...NEUTRAL_CHANNEL_STRIP, drive: strip.drive, delaySend: strip.delaySend }
        : fixedPreviewSpec();
    // Measure the saved strip first, then the preview, and trim only the
    // monitor path so the A/B comparison is fair without touching the mix.
    engine.setChannelStripPreview(channel.id, null, 0);
    const savedLufs =
      typeof engine.measureChannelLoudness === 'function'
        ? await engine.measureChannelLoudness(channel.id)
        : null;
    engine.setChannelStripPreview(channel.id, spec, 0);
    const previewLufs =
      typeof engine.measureChannelLoudness === 'function'
        ? await engine.measureChannelLoudness(channel.id)
        : null;
    const match = computeLevelMatch(previewLufs, savedLufs);
    engine.setChannelStripPreview(channel.id, spec, match.matched ? match.trimDb : 0);
    setLevelMatch(match);
  };

  // Leave no preview behind: pick the master, or unmount the panel.
  useEffect(() => {
    if (isMaster) setListen('saved');
  }, [isMaster]);
  useEffect(() => {
    const id = channel?.id;
    return () => {
      if (id) engine.setChannelStripPreview(id, null, 0);
    };
  }, [engine, channel?.id]);

  // One animation loop: bars from the live analyser, curve from the strip math.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx2d.clearRect(0, 0, width, height);

      const plotTop = 16;
      const plotBottom = height - 14;
      const plotHeight = Math.max(1, plotBottom - plotTop);
      const xForHz = (hz: number) => freqToRatio(hz) * width;
      const dbToY = (db: number) =>
        plotTop +
        plotHeight / 2 -
        (clamp(db, -EQ_RANGE_DB, EQ_RANGE_DB) / EQ_RANGE_DB) * (plotHeight / 2);

      // Grid: log frequency plus the ±18 dB EQ midline.
      ctx2d.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx2d.lineWidth = 1;
      for (const hz of GRID_FREQS) {
        const x = Math.round(xForHz(hz)) + 0.5;
        ctx2d.beginPath();
        ctx2d.moveTo(x, plotTop);
        ctx2d.lineTo(x, plotBottom);
        ctx2d.stroke();
      }
      ctx2d.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx2d.beginPath();
      ctx2d.moveTo(0, Math.round(dbToY(0)) + 0.5);
      ctx2d.lineTo(width, Math.round(dbToY(0)) + 0.5);
      ctx2d.stroke();

      const analyser = channel
        ? engine.getChannelAnalyser(channel.id)
        : engine.getMasterAnalyser();
      if (analyser && playing) {
        if (!binsRef.current || binsRef.current.length !== analyser.frequencyBinCount) {
          binsRef.current = new Uint8Array(analyser.frequencyBinCount);
        }
        const bins = binsRef.current;
        analyser.getByteFrequencyData(bins);
        const binHz = analyser.context.sampleRate / analyser.fftSize;
        const steps = Math.max(48, Math.floor(width / 3));
        ctx2d.beginPath();
        ctx2d.moveTo(0, plotBottom);
        for (let step = 0; step <= steps; step += 1) {
          const fromHz = 10 ** (LOG_MIN + (step / steps) * (LOG_MAX - LOG_MIN));
          const toHz = 10 ** (LOG_MIN + ((step + 1) / steps) * (LOG_MAX - LOG_MIN));
          const from = Math.max(1, Math.floor(fromHz / binHz));
          const to = Math.max(from, Math.min(bins.length - 1, Math.ceil(toHz / binHz)));
          let peak = 0;
          for (let bin = from; bin <= to; bin += 1) peak = Math.max(peak, bins[bin] ?? 0);
          const norm = Math.min(1, (peak / 255) * 1.15);
          ctx2d.lineTo((step / steps) * width, plotBottom - norm * plotHeight);
        }
        ctx2d.lineTo(width, plotBottom);
        ctx2d.closePath();
        const fill = ctx2d.createLinearGradient(0, plotTop, 0, plotBottom);
        fill.addColorStop(0, `${accent}66`);
        fill.addColorStop(1, `${accent}05`);
        ctx2d.fillStyle = fill;
        ctx2d.fill();
        ctx2d.strokeStyle = `${accent}cc`;
        ctx2d.lineWidth = 1.2;
        ctx2d.stroke();
      } else {
        ctx2d.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx2d.setLineDash([3, 5]);
        ctx2d.beginPath();
        ctx2d.moveTo(0, plotBottom - 2);
        ctx2d.lineTo(width, plotBottom - 2);
        ctx2d.stroke();
        ctx2d.setLineDash([]);
      }

      // The master bus has no strip, so only a channel draws the EQ curve.
      if (channel) {
        const current = stripRef.current;
        ctx2d.beginPath();
        for (let x = 0; x <= width; x += 2) {
          const hz = 10 ** (LOG_MIN + (x / Math.max(1, width)) * (LOG_MAX - LOG_MIN));
          const y = dbToY(eqTransferDbAt(current, hz));
          if (x === 0) ctx2d.moveTo(x, y);
          else ctx2d.lineTo(x, y);
        }
        // Processed curve in mint, like the rack's "after" trace: it reads on
        // top of the orange spectrum without competing with the handle accent.
        ctx2d.strokeStyle = '#7ee2b8';
        ctx2d.globalAlpha = 0.9;
        ctx2d.lineWidth = 1.4;
        ctx2d.stroke();
        ctx2d.globalAlpha = 1;
      }

      // Fault pins: a hairline at the frequency and a small LED at the top.
      for (const pin of pins) {
        const x = Math.round(xForHz(pin.hz)) + 0.5;
        const color = pin.severity === 'warn' ? '#e5b04f' : '#7dd3fc';
        ctx2d.strokeStyle = `${color}88`;
        ctx2d.setLineDash([2, 4]);
        ctx2d.beginPath();
        ctx2d.moveTo(x, plotTop);
        ctx2d.lineTo(x, plotBottom);
        ctx2d.stroke();
        ctx2d.setLineDash([]);
        ctx2d.fillStyle = color;
        ctx2d.beginPath();
        ctx2d.arc(x, plotTop - 5, 2.4, 0, Math.PI * 2);
        ctx2d.fill();
      }

      // Frequency labels sit below the plot, like a rack faceplate.
      ctx2d.fillStyle = 'rgba(255,255,255,0.32)';
      ctx2d.font = '9px ui-monospace, monospace';
      for (const hz of GRID_FREQS) {
        const x = xForHz(hz);
        if (x < 12 || x > width - 14) continue;
        ctx2d.fillText(formatHz(hz), x + 3, height - 3);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, channel, playing, pins, accent]);

  const scanSource = async () => {
    if (scanning) return;
    const analyser = analyserOf();
    if (!analyser) return;
    setScanning(true);
    try {
      const samples = await collectSamples(analyser);
      const found = analyzeMixFaults(samples, analyser.context.sampleRate);
      setScan(found);
      setVerdicts({});
      // Master view (item 4): sweep every channel with the same rules so a
      // master fault can name its likely worst offender. Sequential, like
      // the scan itself; master has no strip to fix, only suspects.
      if (!channel && found.length > 0 && channels.length > 0) {
        const channelScans: Array<Parameters<typeof masterFaultSuspect>[1][number]> = [];
        for (const entry of channels) {
          const tap = engine.getChannelAnalyser(entry.id);
          if (!tap) continue;
          const tapSamples = await collectSamples(tap);
          channelScans.push({
            channelId: entry.id,
            channelName: entry.name,
            samples: tapSamples,
            sampleRate: tap.context.sampleRate,
          });
        }
        const byPin: Record<string, MasterFaultSuspect | null> = {};
        for (const pin of found) byPin[pin.id] = masterFaultSuspect(pin, channelScans);
        setSuspects(byPin);
      } else {
        setSuspects({});
      }
    } finally {
      setScanning(false);
    }
  };

  const applyFix = (pin: MixFaultPin) => {
    if (!channel) return;
    const patch = faultFixPatch(pin);
    const moveDb = fixMoveDb(strip, { ...strip, ...patch }, pin.hz);
    setVerdicts((current) => ({ ...current, [pin.id]: { moveDb, verdict: faultVerdict(pin, moveDb) } }));
    onStrip(channel.id, patch);
  };

  const applyFixAll = () => {
    if (!channel || pins.length === 0) return;
    const merged: ChannelStrip = { ...strip };
    for (const pin of pins) Object.assign(merged, faultFixPatch(pin));
    const results: Record<string, Verdict> = {};
    for (const pin of pins) {
      const moveDb = fixMoveDb(strip, merged, pin.hz);
      results[pin.id] = { moveDb, verdict: faultVerdict(pin, moveDb) };
    }
    setVerdicts(results);
    onStrip(channel.id, {
      lowDb: merged.lowDb,
      midDb: merged.midDb,
      highDb: merged.highDb,
      hpfHz: merged.hpfHz,
    });
  };

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>, key: BandKey) => {
    if (!channel) return;
    event.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const height = Math.max(1, canvas.getBoundingClientRect().height);
    const startY = event.clientY;
    const startGain = strip[key];
    event.currentTarget.setPointerCapture(event.pointerId);

    const onMove = (move: PointerEvent) => {
      const deltaDb = (-(move.clientY - startY) / height) * EQ_RANGE_DB * 2;
      // Snap to the slider's 0.5 dB step so the handle, the slider and the
      // footer never show three different numbers.
      onStrip(channel.id, { [key]: Math.round(clamp(startGain + deltaDb, -18, 18) * 2) / 2 });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const emptyText = hasScanned
    ? `Scan found no faults · ${channel ? 'this channel is already clean' : 'the master bus is clean'}`
    : isMaster
      ? channels.length > 0
        ? 'No scan yet · press SCAN · pick a channel to fix its mix'
        : 'No dynamic channel yet · the master bus is analysed here'
      : playing
        ? 'No scan yet · press SCAN to inspect this channel'
        : 'Press play, then SCAN to inspect this channel';

  return (
    <div className="rounded-xl border border-white/[0.08] bg-deck-950/70 p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[12px] font-semibold tracking-tight text-ink">
          <Activity size={12} style={{ color: accent }} /> Mix Doctor
        </h3>
        <span
          className="flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.16em]"
          style={{ borderColor: `${accent}55`, color: accent }}
        >
          Spectrum
        </span>
        <span className="min-w-0 truncate font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
          {sourceLabel}
          {pins.length > 0
            ? ` · ${pins.length} fault${pins.length === 1 ? '' : 's'}`
            : hasScanned
              ? ' · clean'
              : ' · no scan'}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <select
            value={channel?.id ?? MASTER_ID}
            onChange={(event) => setSelectedId(event.target.value)}
            aria-label="Mix Doctor channel"
            className="max-w-[132px] rounded-md border border-white/[0.12] bg-deck-900 px-2 py-1 font-mono text-[10px] text-ink outline-none"
          >
            {channels.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
            <option value={MASTER_ID}>Master bus</option>
          </select>
          <button
            type="button"
            onClick={() => void scanSource()}
            disabled={scanning || !playing}
            className="flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              color: playing ? accent : 'var(--color-muted)',
              borderColor: playing ? `${accent}66` : 'rgba(255,255,255,0.12)',
              backgroundColor: playing ? `${accent}12` : 'transparent',
            }}
            title={playing ? `Scan ${sourceLabel} for mix faults` : 'Press play to scan'}
          >
            <ScanLine size={11} /> {scanning ? 'listening' : 'scan'}
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {channel ? (
          <span className="flex items-center gap-1" role="group" aria-label="Listen switch">
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted">listen</span>
            {(['saved', 'raw', 'fixed'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void applyListen(mode)}
                disabled={mode === 'fixed' && pins.length === 0}
                className="rounded-full border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                style={{
                  borderColor: listen === mode ? `${accent}99` : 'rgba(255,255,255,0.14)',
                  backgroundColor: listen === mode ? `${accent}1f` : 'transparent',
                  color: listen === mode ? accent : 'var(--color-muted)',
                }}
                title={
                  mode === 'saved'
                    ? 'Play the saved strip'
                    : mode === 'raw'
                      ? 'Bypass the strip and hear the raw channel'
                      : pins.length === 0
                        ? 'Scan first to preview a fix'
                        : 'Preview the merged fault fixes (not saved)'
                }
                aria-pressed={listen === mode}
              >
                {mode}
              </button>
            ))}
            {listen === 'fixed' ? (
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-warn">preview only</span>
            ) : null}
            {listen !== 'saved' && levelMatch ? (
              <span
                className="font-mono text-[9px] uppercase tracking-[0.1em]"
                style={{ color: levelMatch.matched ? 'var(--color-ok)' : 'var(--color-muted)' }}
                title={
                  levelMatch.matched
                    ? `Loudness-matched preview (${levelMatch.sourceLufs} → ${levelMatch.targetLufs} LUFS, trim applied to monitor path only)`
                    : 'No level match: one side is silent or below the loudness floor'
                }
                aria-label="Level match status"
              >
                {describeLevelMatch(levelMatch)}
              </span>
            ) : null}
          </span>
        ) : null}
        {pins.length === 0 ? (
          <span className="font-mono text-[10px] leading-relaxed text-muted">{emptyText}</span>
        ) : (
          <>
            {pins.map((pin) => {
              const result = verdicts[pin.id];
              const color =
                result?.verdict === 'resolved'
                  ? 'var(--color-ok)'
                  : result?.verdict === 'worsened'
                    ? '#fca5a5'
                    : pin.severity === 'warn'
                      ? 'var(--color-warn)'
                      : '#7dd3fc';
              return (
                <span
                  key={pin.id}
                  className="flex items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[10px]"
                  style={{ borderColor: `${color}66`, backgroundColor: `${color}12`, color }}
                  title={pin.patchPrompt}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
                  <span className="uppercase tracking-[0.08em]">{pin.shortLabel}</span>
                  <span className="text-muted">{formatSigned(pin.fixDeltaDb)} dB</span>
                  {result ? (
                    <span className="uppercase">
                      {result.verdict} {formatSigned(result.moveDb)}
                    </span>
                  ) : isMaster ? (
                    suspects[pin.id] ? (
                      <button
                        type="button"
                        onClick={() => setSelectedId(suspects[pin.id]!.channelId)}
                        className="rounded-full border border-current/40 px-1 uppercase transition-opacity hover:opacity-80"
                        aria-label={`Open ${suspects[pin.id]!.channelName} in Mix Doctor`}
                        title={`${suspects[pin.id]!.channelName} carries this fault at ${formatSigned(suspects[pin.id]!.levelDb)} dBFS. Open its strip to fix it.`}
                      >
                        likely {suspects[pin.id]!.channelName}
                      </button>
                    ) : (
                      <span className="uppercase text-muted">no single channel</span>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => applyFix(pin)}
                      className="flex items-center gap-0.5 rounded-full border border-current/40 px-1 uppercase transition-opacity hover:opacity-80"
                      aria-label={`Fix ${pin.label} on ${sourceLabel}`}
                    >
                      <Sparkles size={9} /> fix
                    </button>
                  )}
                </span>
              );
            })}
            {!isMaster && Object.keys(verdicts).length === 0 && pins.length > 1 ? (
              <button
                type="button"
                onClick={applyFixAll}
                className="rounded-full border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] transition-opacity hover:opacity-80"
                style={{
                  borderColor: `${accent}66`,
                  color: accent,
                  backgroundColor: `${accent}12`,
                }}
              >
                fix all
              </button>
            ) : null}
          </>
        )}
      </div>

      <div className="relative mt-2">
        <canvas
          ref={canvasRef}
          className="block h-[150px] w-full rounded-lg border border-white/[0.06] bg-black/35 sm:h-[184px]"
          aria-label={`Spectrum and EQ for ${sourceLabel}`}
        />
        {channel
          ? HANDLES.map((handle) => {
              const gain = strip[handle.key];
              return (
                <button
                  key={handle.key}
                  type="button"
                  onPointerDown={(event) => startDrag(event, handle.key)}
                  className="absolute z-10 flex h-5 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize items-center gap-1 rounded-full border px-1.5 font-mono text-[8px] font-semibold uppercase tracking-[0.08em]"
                  style={{
                    left: `${freqToRatio(handle.hz) * 100}%`,
                    top: `${50 - (clamp(gain, -18, 18) / 18) * 38}%`,
                    borderColor: accent,
                    backgroundColor: 'var(--color-deck-900)',
                    color: accent,
                    boxShadow: `0 0 10px ${accent}55`,
                    touchAction: 'none',
                  }}
                  aria-label={`${handle.label} EQ at ${formatHz(handle.hz)} Hz: ${formatSigned(gain)} dB. Drag up or down.`}
                  title={`${handle.label} ${formatHz(handle.hz)} Hz · ${formatSigned(gain)} dB`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: accent }}
                  />
                  {handle.label}
                </button>
              );
            })
          : null}
        <span className="pointer-events-none absolute left-1.5 top-1 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: playing ? accent : 'var(--color-muted)',
              boxShadow: playing ? `0 0 6px ${accent}` : undefined,
            }}
          />
          {playing ? 'live' : 'idle'}
          <span className="text-white/20">|</span> {channel ? 'EQ ±18 dB' : 'output'}
        </span>
      </div>

      {channel ? (
        <div className="mt-2 grid max-w-xl grid-cols-3 gap-1.5 sm:gap-3">
          {HANDLES.map((handle) => (
            <label
              key={handle.key}
              title={`${handle.label} ${formatHz(handle.hz)} Hz`}
              className="border-l border-white/[0.08] pl-1.5 first:border-0 first:pl-0 sm:pl-2.5"
            >
              <span className="flex items-baseline justify-between font-mono text-[9px] text-muted">
                <span>{handle.label}</span>
                <span className="tabular-nums text-ink">{formatSigned(strip[handle.key])} dB</span>
              </span>
              <input
                type="range"
                min={-18}
                max={18}
                step={0.5}
                value={strip[handle.key]}
                onChange={(event) =>
                  onStrip(channel.id, { [handle.key]: Number(event.target.value) })
                }
                className="mt-1 w-full"
                style={{ accentColor: accent }}
                aria-label={`${channel.name} ${handle.label} band gain`}
              />
            </label>
          ))}
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-white/[0.07] pt-2">
        <span
          className="min-w-0 font-mono text-[10px] uppercase tracking-[0.1em]"
          style={{ color: accent }}
        >
          {channel ? (
            <>
              Mix Doctor · {channel.name} · HPF{' '}
              {strip.hpfHz > 0 ? Math.round(strip.hpfHz) : 'off'} · LOW{' '}
              {formatSigned(strip.lowDb)} / MID {formatSigned(strip.midDb)} / HIGH{' '}
              {formatSigned(strip.highDb)}
            </>
          ) : (
            <>Mix Doctor · master bus · analysis only</>
          )}
        </span>
        <span className="font-mono text-[10px] text-muted">
          {playing
            ? channel
              ? 'post-strip tap · live'
              : 'master analyser · live'
            : 'press play to arm'}
        </span>
      </div>
    </div>
  );
}
