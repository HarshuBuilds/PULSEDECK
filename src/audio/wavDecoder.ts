/**
 * PulseDeck v3.18 — minimal PCM/float WAV decoder (Phase 10 optional).
 *
 * Pure (no DOM, no Node), used by audio reference transcription for
 * user-owned WAV files. Supports mono/stereo, 8/16/24/32-bit PCM and 32-bit
 * float WAV on PulseDeck's 960-tick grid input side.
 */

export interface DecodedWav {
  sampleRate: number;
  channels: Float32Array<ArrayBuffer>[];
  bitDepth: number;
}

const readU16 = (bytes: Uint8Array, offset: number): number =>
  (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);

const readU32 = (bytes: Uint8Array, offset: number): number =>
  ((bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16) |
    ((bytes[offset + 3] ?? 0) << 24)) >>>
  0;

const readAscii = (bytes: Uint8Array, offset: number, length: number): string => {
  let out = '';
  for (let index = 0; index < length; index += 1) out += String.fromCharCode(bytes[offset + index] ?? 0);
  return out;
};

/** Decode PCM (8/16/24/32-bit) or 32-bit float WAV bytes into deinterleaved channels. */
export function decodeWav(input: Uint8Array | ArrayBuffer): DecodedWav {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    throw new Error('That file is not a RIFF/WAVE audio file.');
  }
  let audioFormat = 1;
  let channelsCount = 1;
  let sampleRate = 44100;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLength = 0;

  let cursor = 12;
  while (cursor + 8 <= bytes.length) {
    const id = readAscii(bytes, cursor, 4);
    const size = readU32(bytes, cursor + 4);
    const body = cursor + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      audioFormat = readU16(bytes, body);
      channelsCount = Math.max(1, readU16(bytes, body + 2));
      sampleRate = Math.max(1, readU32(bytes, body + 4));
      bitsPerSample = readU16(bytes, body + 14);
    } else if (id === 'data') {
      dataStart = body;
      dataLength = Math.min(size, bytes.length - body);
      break;
    }
    cursor = body + size + (size % 2);
  }

  if (dataStart < 0) throw new Error('WAV file has no data chunk.');
  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new Error(`Unsupported WAV format ${audioFormat}; export PCM or 32-bit float.`);
  }
  const bytesPerSample = Math.max(1, Math.round(bitsPerSample / 8));
  const frameBytes = bytesPerSample * channelsCount;
  const frames = Math.floor(dataLength / Math.max(1, frameBytes));
  const channels: Float32Array<ArrayBuffer>[] = [];
  for (let channel = 0; channel < channelsCount; channel += 1) {
    channels.push(new Float32Array(new ArrayBuffer(frames * 4)));
  }

  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channelsCount; channel += 1) {
      const at = dataStart + frame * frameBytes + channel * bytesPerSample;
      let sample = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        const view = new DataView(bytes.buffer, bytes.byteOffset + at, 4);
        sample = view.getFloat32(0, true);
      } else if (bitsPerSample === 8) {
        sample = ((bytes[at] ?? 128) - 128) / 128;
      } else if (bitsPerSample === 16) {
        sample = ((readU16(bytes, at) << 16) >> 16) / 32768;
      } else if (bitsPerSample === 24) {
        const raw = (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16);
        sample = ((raw << 8) >> 8) / 8388608;
      } else if (bitsPerSample === 32) {
        sample = readU32(bytes, at) / 4294967296;
        if (sample >= 1) sample -= 1;
      }
      channels[channel]![frame] = Number.isFinite(sample) ? Math.max(-1.5, Math.min(1.5, sample)) : 0;
    }
  }

  return { sampleRate, channels, bitDepth: bitsPerSample };
}
