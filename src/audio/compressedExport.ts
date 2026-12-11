/**
 * PulseDeck v3.10 — small compressed audio export.
 *
 * WAV is the master format, but it is large. This module re-encodes a rendered
 * WAV into the browser's Opus/WebM encoder through `MediaRecorder`, so a short
 * song can be shared as a small file without adding a codec dependency.
 * Encoding runs in real time (the browser encoder consumes a live stream).
 */

/** Encoder candidates, best first. */
export const COMPRESSED_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export function compressedSupport(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const check = (MediaRecorder as unknown as { isTypeSupported?: (type: string) => boolean })
    .isTypeSupported;
  for (const mime of COMPRESSED_MIME_CANDIDATES) {
    if (!check || check(mime)) return mime;
  }
  return null;
}

export function compressedExtension(mime: string): 'webm' | 'ogg' {
  return mime.includes('ogg') ? 'ogg' : 'webm';
}

export function compressedFileName(baseName: string, mime: string): string {
  return `${baseName}.${compressedExtension(mime)}`;
}

/**
 * Decode a rendered WAV and encode it to Opus. Returns a smaller audio blob.
 * Throws a readable error when the browser has no encoder or the audio cannot
 * be decoded.
 */
export async function encodeCompressedFromWav(
  wav: Blob,
  options: { mime?: string; onProgress?: (fraction: number) => void } = {},
): Promise<{ blob: Blob; mime: string }> {
  const mime = options.mime ?? compressedSupport();
  if (!mime) throw new Error('This browser has no Opus/WebM audio encoder.');
  if (typeof AudioContext === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Compressed export needs a browser audio context.');
  }

  const context = new AudioContext();
  try {
    const data = await wav.arrayBuffer();
    const buffer = await context.decodeAudioData(data.slice(0));
    const destination = context.createMediaStreamDestination();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);

    const recorder = new MediaRecorder(destination.stream, { mimeType: mime });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const finished = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    await context.resume();
    const startedAt = performance.now();
    recorder.start();
    source.start();

    const progress = setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      options.onProgress?.(Math.min(1, elapsed / Math.max(0.1, buffer.duration)));
    }, 250);

    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
    });
    recorder.stop();
    await finished;
    clearInterval(progress);
    options.onProgress?.(1);

    const blob = new Blob(chunks, { type: mime });
    if (blob.size === 0) throw new Error('The encoder produced an empty file.');
    return { blob, mime };
  } finally {
    void context.close();
  }
}
