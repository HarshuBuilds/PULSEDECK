/**
 * PulseDeck — headless master render (v2.1).
 *
 * The browser's export path is reused verbatim: the same voices, the same
 * sidechain bus, the same tape chain and the same WAV encoder. Under node the
 * only missing piece is `OfflineAudioContext`, which `web-audio-engine`
 * supplies. Renders are seeded, so the same song file always produces the same
 * noise bed and reverb tail.
 *
 * Output goes to disk — an agent gets absolute paths, not a browser download.
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import {
  exportBaseName,
  hasAudibleContent,
  renderUniversalExport,
} from '../src/audio/wavExporter';
import { exportProjectToMidi } from '../src/audio/midiExporter';
import { seedFrom } from '../src/music/random';
import { projectToLegacy } from '../src/state/migrations';
import { dynamicChannels, type UniversalProject } from '../src/types/universal';

let installed = false;

/** Install the pure-JS Web Audio backend exactly once per process. */
export function installOfflineContext(): void {
  if (installed) return;
  (globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
    EngineOfflineAudioContext;
  installed = true;
}

export interface WavAnalysis {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  frames: number;
  durationSec: number;
  peak: number;
  rms: number;
  silent: boolean;
}

/** Parse our own 16-bit PCM WAV well enough to prove it is real audio. */
export function analyzeWav(bytes: Uint8Array): WavAnalysis {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number): string =>
    String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    throw new Error('Render did not produce a RIFF/WAVE file.');
  }

  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let cursor = 12;
  while (cursor + 8 <= bytes.length) {
    const id = tag(cursor);
    const size = view.getUint32(cursor + 4, true);
    if (id === 'fmt ') {
      channels = view.getUint16(cursor + 10, true);
      sampleRate = view.getUint32(cursor + 12, true);
      bitsPerSample = view.getUint16(cursor + 22, true);
    } else if (id === 'data') {
      dataOffset = cursor + 8;
      dataSize = Math.min(size, bytes.length - dataOffset);
      break;
    }
    cursor += 8 + size + (size % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16 || channels < 1) {
    throw new Error('Render produced an unsupported WAV layout.');
  }

  let peak = 0;
  let sumSquares = 0;
  let samples = 0;
  for (let offset = dataOffset; offset + 1 < dataOffset + dataSize; offset += 2) {
    const value = view.getInt16(offset, true) / 32768;
    peak = Math.max(peak, Math.abs(value));
    sumSquares += value * value;
    samples += 1;
  }

  const frames = samples / channels;

  return {
    channels,
    sampleRate,
    bitsPerSample,
    frames,
    durationSec: Number((frames / sampleRate).toFixed(3)),
    peak: Number(peak.toFixed(4)),
    rms: Number(Math.sqrt(sumSquares / Math.max(1, samples)).toFixed(4)),
    silent: peak < 0.0005,
  };
}

export interface WavSamples {
  /** Mono mix of every channel, −1…1. */
  mono: Float32Array;
  /** Per-channel samples, in file order. */
  channels: Float32Array[];
  sampleRate: number;
}

/**
 * Decode a 16-bit PCM WAV (the layout `encodeWav` writes) into float samples,
 * so a headless pass can inspect the rendered audio without a browser. Only
 * 16-bit is supported: that is the default bounce, and 24-bit renders are
 * decoded by the browser path instead.
 */
export function decodeWavSamples(bytes: Uint8Array): WavSamples {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number): string =>
    String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    throw new Error('Not a RIFF/WAVE file.');
  }

  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;
  let cursor = 12;
  while (cursor + 8 <= bytes.length) {
    const id = tag(cursor);
    const size = view.getUint32(cursor + 4, true);
    if (id === 'fmt ') {
      channels = view.getUint16(cursor + 10, true);
      sampleRate = view.getUint32(cursor + 12, true);
      bitsPerSample = view.getUint16(cursor + 22, true);
    } else if (id === 'data') {
      dataOffset = cursor + 8;
      dataSize = Math.min(size, bytes.length - dataOffset);
      break;
    }
    cursor += 8 + size + (size % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16 || channels < 1 || sampleRate <= 0) {
    throw new Error('WAV is not 16-bit PCM; only the default bounce can be decoded here.');
  }

  const frames = Math.floor(dataSize / (2 * channels));
  const channelData: Float32Array[] = Array.from({ length: channels }, () => new Float32Array(frames));
  const mono = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      const offset = dataOffset + (frame * channels + channel) * 2;
      const value = view.getInt16(offset, true) / 32768;
      channelData[channel]![frame] = value;
      sum += value;
    }
    mono[frame] = sum / channels;
  }
  return { mono, channels: channelData, sampleRate };
}

export interface RenderOptions {
  /** Directory for the WAV + beats JSON. Defaults to `.pulsedeck/renders`. */
  outDir?: string;
  /** Base file name (no extension). Defaults to the song title slug. */
  name?: string;
  /** Noise seed; defaults to a stable hash of title + persona. */
  seed?: number;
  /** Also write `{name}_beats.json`. Default true. */
  beats?: boolean;
  /** Also write `{name}.mid`. Default false. */
  midi?: boolean;
  /** Extra release room after the last step, seconds. */
  tailSec?: number;
}

export interface RenderResult {
  wavPath: string;
  beatsPath: string | null;
  midiPath: string | null;
  baseName: string;
  durationSec: number;
  renderMs: number;
  bytes: number;
  sha256: string;
  analysis: WavAnalysis;
  beats: {
    kicks: number;
    snares: number;
    drops: number;
    fps: number;
  };
}

function defaultRenderDir(): string {
  return resolve(process.env.PULSEDECK_HOME ?? '.pulsedeck', 'renders');
}

/**
 * Render a schema-2 song to disk. Throws when the song has no audible content,
 * so a tool call can never return a "successful" silent file.
 */
export async function renderProjectToFiles(
  project: UniversalProject,
  options: RenderOptions = {},
): Promise<RenderResult> {
  installOfflineContext();

  const legacy = projectToLegacy(project);
  const channels = dynamicChannels(project);
  if (!hasAudibleContent(legacy, channels)) {
    throw new Error('Nothing to render: every lane and channel is silent.');
  }

  const outDir = resolve(options.outDir ?? defaultRenderDir());
  const baseName = exportBaseName(options.name ?? project.title);
  const seed = options.seed ?? seedFrom(`${project.title}:${project.metadata.persona}`);

  // v3.0 — one document in, one arrangement out: the renderer derives every
  // cast, the meter and the channels itself, so the headless bounce is the
  // same contract the browser and the live engine use.
  const exportResult = await renderUniversalExport(project, {
    seed,
    headless: true,
    tailSec: options.tailSec,
  });

  const wavBytes = new Uint8Array(await exportResult.wav.arrayBuffer());
  const analysis = analyzeWav(wavBytes);

  await mkdir(outDir, { recursive: true });
  const wavPath = resolve(outDir, `${baseName}.wav`);
  await mkdir(dirname(wavPath), { recursive: true });
  await writeFile(wavPath, wavBytes);

  let beatsPath: string | null = null;
  if (options.beats !== false) {
    beatsPath = resolve(outDir, `${baseName}_beats.json`);
    await writeFile(beatsPath, `${JSON.stringify(exportResult.beats, null, 2)}\n`, 'utf8');
  }

  let midiPath: string | null = null;
  if (options.midi === true) {
    midiPath = resolve(outDir, `${baseName}.mid`);
    const midiBytes = exportProjectToMidi(project, { legacy });
    await writeFile(midiPath, midiBytes);
  }

  return {
    wavPath,
    beatsPath,
    midiPath,
    baseName,
    durationSec: exportResult.durationSec,
    renderMs: exportResult.renderMs,
    bytes: wavBytes.byteLength,
    sha256: createHash('sha256').update(wavBytes).digest('hex').slice(0, 16),
    analysis,
    beats: {
      kicks: exportResult.beats.kicks.length,
      snares: exportResult.beats.snares.length,
      drops: exportResult.beats.drops.length,
      fps: 60,
    },
  };
}
