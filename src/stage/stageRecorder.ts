/**
 * PulseDeck v3.3 — synced stage video capture.
 *
 * One `MediaStream` carries the stage canvas at 60 fps and the master bus from a
 * `MediaStreamAudioDestinationNode`, so the picture and the music in the file
 * come from the same moment of the song. `MediaRecorder` encodes WebM; the
 * recorder refuses with a clear message where the API is missing.
 */

export const STAGE_RECORDER_MIMES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

/** First container the browser can encode, or null when none is supported. */
export function pickRecorderMime(supported: (mime: string) => boolean): string | null {
  for (const mime of STAGE_RECORDER_MIMES) {
    if (supported(mime)) return mime;
  }
  return null;
}

/** `Night Tape` at 2026-12-09 14:05 → `pulsedeck-stage-night-tape-20261209-1405.webm`. */
export function recorderFilename(title: string, at: Date = new Date()): string {
  const slug =
    (title || 'stage')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'stage';
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(
    at.getHours(),
  )}${pad(at.getMinutes())}`;
  return `pulsedeck-stage-${slug}-${stamp}.webm`;
}

/** Is WebM capture possible in this environment? */
export function recorderSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined';
}

export interface StageRecorderOptions {
  canvas: HTMLCanvasElement;
  /** The live graph's context; its destination carries the audio into the file. */
  audioContext?: AudioContext | null;
  /** Master node to tap. Null records video only. */
  master?: AudioNode | null;
  fps?: number;
}

export class StageRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private tap: MediaStreamAudioDestinationNode | null = null;
  private master: AudioNode | null = null;
  private chunks: Blob[] = [];
  private stopped: Promise<Blob> | null = null;
  private startedAt = 0;
  private mime = 'video/webm';

  get active(): boolean {
    return this.recorder?.state === 'recording';
  }

  get mimeType(): string {
    return this.mime;
  }

  /** Seconds since `start()`, 0 before it. */
  get seconds(): number {
    if (this.startedAt === 0) return 0;
    return Math.max(0, (performance.now() - this.startedAt) / 1000);
  }

  start(options: StageRecorderOptions): void {
    if (this.recorder) throw new Error('A stage recording is already running.');
    if (!recorderSupported()) {
      throw new Error('This browser cannot record WebM video (MediaRecorder is missing).');
    }
    const { canvas, audioContext, master, fps = 60 } = options;
    if (!canvas || typeof canvas.captureStream !== 'function') {
      throw new Error('This canvas cannot be captured as a video stream.');
    }

    const mime = pickRecorderMime((candidate) =>
      typeof MediaRecorder.isTypeSupported === 'function'
        ? MediaRecorder.isTypeSupported(candidate)
        : true,
    );
    if (!mime) throw new Error('This browser has no WebM encoder.');

    const stream = canvas.captureStream(fps);
    if (master && audioContext) {
      this.tap = audioContext.createMediaStreamDestination();
      master.connect(this.tap);
      for (const track of this.tap.stream.getAudioTracks()) stream.addTrack(track);
      this.master = master;
    }

    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 8_000_000,
      audioBitsPerSecond: 192_000,
    });
    this.chunks = [];
    this.mime = mime;
    this.stopped = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error('The WebM encoder stopped with an error.'));
      recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: mime });
        this.cleanup();
        resolve(blob);
      };
    });

    this.stream = stream;
    this.recorder = recorder;
    this.startedAt = performance.now();
    recorder.start(250);
  }

  /** Stop and resolve the encoded file. */
  async stop(): Promise<Blob> {
    const recorder = this.recorder;
    const stopped = this.stopped;
    if (!recorder || !stopped) throw new Error('No stage recording is running.');
    if (recorder.state !== 'inactive') recorder.stop();
    this.startedAt = 0;
    const blob = await stopped;
    this.recorder = null;
    this.stopped = null;
    if (blob.size === 0) throw new Error('The stage recording came back empty.');
    return blob;
  }

  /** Stop without a file (unmount, navigation). */
  abort(): void {
    const recorder = this.recorder;
    this.recorder = null;
    this.stopped = null;
    this.startedAt = 0;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    this.cleanup();
  }

  private cleanup(): void {
    if (this.master && this.tap) {
      try {
        this.master.disconnect(this.tap);
      } catch {
        // The graph may already be torn down.
      }
    }
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.tap = null;
    this.master = null;
    this.stream = null;
  }
}
