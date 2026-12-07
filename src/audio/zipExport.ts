/**
 * PulseDeck v3.2 — zero-dependency ZIP writer for stem bundles.
 *
 * Stored (method 0) entries only: a stem bundle is already-compressed PCM, so
 * inflation would cost CPU for nothing, and a stored archive is the simplest
 * thing a DAW, `unzip(1)` or macOS Archive Utility can all read. The central
 * directory is written properly, so the archive is valid rather than merely
 * parseable by one tool.
 *
 * Pure: no DOM, no Node APIs. `createZip` produces bytes, and `readZip` parses
 * them back for verification in the browser and in the test suite.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

export interface ZipDirectoryEntry {
  name: string;
  crc32: number;
  size: number;
  offset: number;
  method: number;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** Standard CRC-32 (the ZIP polynomial). */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Fixed MS-DOS timestamp (1980-01-01 00:00) so a bundle is reproducible. */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Build a ZIP archive from in-memory entries. Names are UTF-8; the general
 * purpose flag advertises it, so non-ASCII file names survive.
 */
export function createZip(entries: ZipEntry[]): Uint8Array {
  if (entries.length === 0) throw new Error('A ZIP archive needs at least one file.');
  if (entries.length > 0xffff) throw new Error('Too many files for a ZIP archive.');

  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name.replace(/^\/+/, '').slice(0, 255));
    const data = entry.data;
    const crc = crc32(data);

    const local = new Uint8Array(30 + name.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true); // local file header
    localView.setUint16(4, 20, true); // version needed
    localView.setUint16(6, 0x0800, true); // UTF-8 names
    localView.setUint16(8, 0, true); // stored
    localView.setUint16(10, DOS_TIME, true);
    localView.setUint16(12, DOS_DATE, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    locals.push(local);

    const record = new Uint8Array(46 + name.length);
    const recordView = new DataView(record.buffer);
    recordView.setUint32(0, 0x02014b50, true); // central directory header
    recordView.setUint16(4, 20, true); // version made by
    recordView.setUint16(6, 20, true); // version needed
    recordView.setUint16(8, 0x0800, true); // UTF-8 names
    recordView.setUint16(10, 0, true); // stored
    recordView.setUint16(12, DOS_TIME, true);
    recordView.setUint16(14, DOS_DATE, true);
    recordView.setUint32(16, crc, true);
    recordView.setUint32(20, data.length, true);
    recordView.setUint32(24, data.length, true);
    recordView.setUint16(28, name.length, true);
    recordView.setUint16(30, 0, true); // extra length
    recordView.setUint16(32, 0, true); // comment length
    recordView.setUint16(34, 0, true); // disk
    recordView.setUint16(36, 0, true); // internal attributes
    recordView.setUint32(38, 0, true); // external attributes
    recordView.setUint32(42, offset, true); // relative offset of local header
    record.set(name, 46);
    central.push(record);

    offset += local.length;
  }

  const centralSize = central.reduce((total, chunk) => total + chunk.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true); // end of central directory
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);

  return concat([...locals, ...central, end], offset + centralSize + end.length);
}

/**
 * Parse an archive's central directory. Used by the export receipt and by the
 * test suite, which extracts every member and checks its CRC.
 */
export function readZip(bytes: Uint8Array): ZipDirectoryEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endOffset = -1;
  for (let index = bytes.length - 22; index >= 0; index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      endOffset = index;
      break;
    }
  }
  if (endOffset < 0) throw new Error('Not a ZIP archive: no end of central directory.');

  const count = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const entries: ZipDirectoryEntry[] = [];

  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Corrupt central directory entry.');
    }
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));

    entries.push({
      name,
      crc32: view.getUint32(cursor + 16, true),
      size: view.getUint32(cursor + 24, true),
      offset: view.getUint32(cursor + 42, true),
      method: view.getUint16(cursor + 10, true),
    });

    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

/** Extract one entry by name (stored entries only). */
export function extractZipEntry(bytes: Uint8Array, name: string): Uint8Array {
  const entry = readZip(bytes).find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`No ZIP entry named ${name}.`);
  if (entry.method !== 0) throw new Error(`Entry ${name} is compressed; only stored entries are read.`);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLength = view.getUint16(entry.offset + 26, true);
  const extraLength = view.getUint16(entry.offset + 28, true);
  const start = entry.offset + 30 + nameLength + extraLength;
  return bytes.slice(start, start + entry.size);
}
