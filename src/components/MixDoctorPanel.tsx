import { useEffect, useMemo, useRef, useState } from 'react';
import { ScanLine, Sparkles } from 'lucide-react';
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
import { CHANNEL_HUE, hueForRole } from './LevelMeter';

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
  /** The spectrum is this source's signal, so it takes the source's hue. */
  const hueKey = channel ? hueForRole(channel.role) : 'aux';
  const hue = CHANNEL_HUE[hueKey];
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
        // The spectrum is the source's own signal, so it carries the source's
        // hue — never the interaction accent, which belongs to one action only.
        const hueHex =
          getComputedStyle(canvas).getPropertyValue(`--ch-${hueKey}`).trim() || '#c9ceda';
        const fill = ctx2d.createLinearGradient(0, plotTop, 0, plotBottom);
        fill.addColorStop(0, `${hueHex}59`);
        fill.addColorStop(1, `${hueHex}08`);
        ctx2d.fillStyle = fill;
        ctx2d.fill();
        ctx2d.strokeStyle = `${hueHex}cc`;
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
        // The applied curve is machined ink, not a third hue: it reads on top of
        // the tinted spectrum without competing with the fault lamps.
        ctx2d.strokeStyle = 'rgba(242,243,247,0.65)';
        ctx2d.globalAlpha = 1;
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

      // Frequency ticks sit below the plot, like a rack faceplate.
      ctx2d.fillStyle = 'rgba(255,255,255,0.38)';
      ctx2d.font = '10px "JetBrains Mono", ui-monospace, monospace';
      for (const hz of GRID_FREQS) {
        const x = xForHz(hz);
        if (x < 12 || x > width - 14) continue;
        ctx2d.fillText(formatHz(hz), x + 3, height - 3);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, channel, playing, pins, hueKey]);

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
  const faultColor = (pin: MixFaultPin): string => {
    const result = verdicts[pin.id];
    if (result?.verdict === 'resolved') return 'var(--signal-live)';
    if (result?.verdict === 'worsened') return 'var(--signal-danger)';
    return pin.severity === 'warn' ? 'var(--signal-warn)' : 'var(--ink-2)';
  };

  const faultState = hasScanned
    ? pins.length > 0
      ? `${pins.length} fault${pins.length === 1 ? '' : 's'} on ${sourceLabel}`
      : `${sourceLabel} is clean`
    : `${sourceLabel} · not scanned`;
  const scanLabel = isMaster ? 'Scan master bus' : `Scan ${sourceLabel}`;

  const emptySentence = isMaster
    ? channels.length > 0
      ? 'Scan the master bus to find what is wrong across the whole mix, then open the channel that carries it.'
      : 'The master bus is analysed here. Scan it for mud, harshness and rumble before a bounce.'
    : playing
      ? `Scan ${sourceLabel} to see its EQ balance and the faults worth fixing.`
      : `Press play, then scan ${sourceLabel} to see its EQ balance and faults.`;

  return (
    <section aria-label="Mix Doctor" className="rounded-card border border-hairline bg-surface-raised p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="pd-lamp shrink-0" style={{ background: hue }} aria-hidden />
          <h3 className="pd-head shrink-0">Mix Doctor</h3>
          <span className="pd-hint min-w-0 truncate">
            {faultState}
            {!playing ? ' · press play to arm' : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={channel?.id ?? MASTER_ID}
            onChange={(event) => setSelectedId(event.target.value)}
            aria-label="Mix Doctor channel"
            className="pd-well h-8 max-w-[184px] rounded-control px-2.5 text-sm text-ink-1 outline-none"
          >
            {channels.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
            <option value={MASTER_ID}>Master bus</option>
          </select>
          {hasScanned ? (
            <button
              type="button"
              onClick={() => void scanSource()}
              disabled={scanning || !playing}
              className="pd-btn pd-btn-secondary"
              title={playing ? `Scan ${sourceLabel} again` : 'Press play to scan'}
            >
              <ScanLine size={14} />
              {scanning ? 'Listening…' : 'Scan again'}
            </button>
          ) : null}
        </div>
      </div>

      {!hasScanned ? (
        <div className="pd-well mt-3 flex flex-wrap items-center justify-between gap-3 px-4 py-5">
          <p className="pd-body max-w-[58ch] text-ink-2">{emptySentence}</p>
          <button
            type="button"
            onClick={() => void scanSource()}
            disabled={scanning || !playing}
            className="pd-btn pd-btn-secondary"
            title={playing ? `Scan ${sourceLabel} for mix faults` : 'Press play to scan'}
          >
            <ScanLine size={14} />
            {scanning ? 'Listening…' : scanLabel}
          </button>
        </div>
      ) : (
        <>
          <div className="relative mt-3">
            <canvas
              ref={canvasRef}
              className="pd-well block h-[148px] w-full sm:h-[168px]"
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
                      className="absolute z-10 flex h-7 min-w-7 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize items-center justify-center gap-1 rounded-control border border-hairline bg-surface-raised px-1.5 text-label uppercase tracking-[0.12em] text-ink-1"
                      style={{
                        left: `${freqToRatio(handle.hz) * 100}%`,
                        top: `${50 - (clamp(gain, -18, 18) / 18) * 38}%`,
                        touchAction: 'none',
                      }}
                      aria-label={`${handle.label} EQ at ${formatHz(handle.hz)} Hz: ${formatSigned(gain)} dB. Drag up or down.`}
                      title={`${handle.label} ${formatHz(handle.hz)} Hz · ${formatSigned(gain)} dB`}
                    >
                      <span className="pd-lamp shrink-0" style={{ background: hue }} aria-hidden />
                      {handle.label}
                    </button>
                  );
                })
              : null}
            <span className="pd-hint pointer-events-none absolute left-3 top-2 flex items-center gap-1.5">
              <span
                className={`pd-lamp ${playing ? 'pd-lamp-live' : ''}`}
                aria-hidden
              />
              {playing ? 'Live' : 'Idle'} · {channel ? 'EQ ±18 dB' : 'master output'}
            </span>
          </div>

          {pins.length === 0 ? (
            <p className="pd-hint mt-2.5 flex items-center gap-2">
              <span className="pd-lamp pd-lamp-live" aria-hidden />
              No faults found. Scan again after you change the mix.
            </p>
          ) : (
            <ul aria-label={`Faults on ${sourceLabel}`} className="mt-2 space-y-0.5">
              {pins.map((pin) => {
                const result = verdicts[pin.id];
                const color = faultColor(pin);
                return (
                  <li
                    key={pin.id}
                    className="flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-control px-2 py-1 hover:bg-surface-raised"
                    title={pin.patchPrompt}
                  >
                    <span className="pd-lamp shrink-0" style={{ background: color }} aria-hidden />
                    <span className="pd-body font-semibold text-ink-1">{pin.shortLabel}</span>
                    <span className="pd-num">
                      {formatHz(pin.hz)} Hz · {formatSigned(pin.fixDeltaDb)} dB
                    </span>
                    {result ? (
                      <span className="pd-hint">
                        {result.verdict} {formatSigned(result.moveDb)} dB
                      </span>
                    ) : null}
                    <span className="ml-auto flex items-center gap-2">
                      {isMaster ? (
                        suspects[pin.id] ? (
                          <button
                            type="button"
                            onClick={() => setSelectedId(suspects[pin.id]!.channelId)}
                            className="pd-btn pd-btn-secondary h-7 px-2.5 text-sm"
                            aria-label={`Open ${suspects[pin.id]!.channelName} in Mix Doctor`}
                            title={`${suspects[pin.id]!.channelName} carries this fault at ${formatSigned(suspects[pin.id]!.levelDb)} dBFS. Open its strip to fix it.`}
                          >
                            Open {suspects[pin.id]!.channelName}
                          </button>
                        ) : (
                          <span className="pd-hint">no single channel carries it</span>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => applyFix(pin)}
                          className="pd-btn pd-btn-ghost h-7 px-2.5 text-sm"
                          aria-label={`Fix ${pin.label} on ${sourceLabel}`}
                        >
                          <Sparkles size={13} aria-hidden />
                          Fix
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {!isMaster && pins.length > 1 && Object.keys(verdicts).length === 0 ? (
            <button type="button" onClick={applyFixAll} className="pd-btn pd-btn-secondary mt-2">
              <Sparkles size={14} aria-hidden />
              Fix all {pins.length}
            </button>
          ) : null}

          {channel ? (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="inline-flex items-center gap-0.5 rounded-control border border-hairline bg-surface-well p-0.5" role="group" aria-label="Listen switch">
                  {(['saved', 'raw', 'fixed'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void applyListen(mode)}
                      disabled={mode === 'fixed' && pins.length === 0}
                      aria-pressed={listen === mode}
                      className={`h-7 rounded-tag px-2.5 text-sm font-medium transition-colors ${
                        listen === mode
                          ? 'bg-surface-raised text-ink-1'
                          : 'text-ink-2 hover:text-ink-1'
                      }`}
                      title={
                        mode === 'saved'
                          ? 'Play the saved strip'
                          : mode === 'raw'
                            ? 'Bypass the strip and hear the raw channel'
                            : pins.length === 0
                              ? 'Scan first to preview a fix'
                              : 'Preview the merged fault fixes (not saved)'
                      }
                    >
                      {mode === 'saved' ? 'Saved' : mode === 'raw' ? 'Raw' : 'Fix'}
                    </button>
                  ))}
                </span>
                {listen === 'fixed' ? (
                  <span className="pd-hint">Preview only — nothing is saved yet</span>
                ) : null}
                {listen !== 'saved' && levelMatch ? (
                  <span
                    className="pd-hint flex items-center gap-1.5"
                    title={
                      levelMatch.matched
                        ? `Loudness-matched preview (${levelMatch.sourceLufs} → ${levelMatch.targetLufs} LUFS, trim applied to the monitor path only)`
                        : 'No level match: one side is silent or below the loudness floor'
                    }
                    aria-label="Level match status"
                  >
                    <span
                      className={`pd-lamp ${levelMatch.matched ? 'pd-lamp-live' : ''}`}
                      aria-hidden
                    />
                    {describeLevelMatch(levelMatch)}
                  </span>
                ) : null}
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-4">
                {HANDLES.map((handle) => (
                  <label key={handle.key} title={`${handle.label} ${formatHz(handle.hz)} Hz`}>
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="pd-hint">
                        {handle.label === 'LOW' ? 'Low' : handle.label === 'MID' ? 'Mid' : 'High'}
                      </span>
                      <span className="pd-num text-ink-1">
                        {formatHz(handle.hz)} Hz · {formatSigned(strip[handle.key])} dB
                      </span>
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
                      className="mt-1 h-6 w-full"
                      style={{ accentColor: hue }}
                      aria-label={`${channel.name} ${handle.label} band gain`}
                    />
                  </label>
                ))}
              </div>

              <p className="pd-hint mt-2">
                High-pass {strip.hpfHz > 0 ? `${Math.round(strip.hpfHz)} Hz` : 'off'} · low{' '}
                <span className="pd-num text-ink-1">{formatSigned(strip.lowDb)}</span> · mid{' '}
                <span className="pd-num text-ink-1">{formatSigned(strip.midDb)}</span> · high{' '}
                <span className="pd-num text-ink-1">{formatSigned(strip.highDb)}</span> · post-strip
                tap
              </p>
            </>
          ) : (
            <p className="pd-hint mt-2">
              Master bus · analysis only. Pick a channel above to take the fix to its strip.
            </p>
          )}
        </>
      )}
    </section>
  );
}
