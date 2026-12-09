/**
 * PulseDeck v3.3 — user `.vrm` avatars in IndexedDB.
 *
 * A dropped file is checked (glTF binary magic, size) and stored as raw bytes,
 * so the avatar survives a reload next to the built-in SUDO and OPTIMUS. When
 * IndexedDB is missing the library keeps the same records in memory instead of
 * throwing, which is also how the node suite exercises it.
 */

const DB_NAME = 'pulsedeck-avatars';
const STORE_NAME = 'avatars';
const DB_VERSION = 1;

/** A `.vrm` is a glTF binary; anything much larger is a mistake, not a model. */
export const MAX_AVATAR_BYTES = 24 * 1024 * 1024;

const GLB_MAGIC = 0x46546c67; // "glTF" little-endian

export interface CustomAvatarRecord {
  id: string;
  label: string;
  bytes: ArrayBuffer;
  savedAt: number;
}

export interface CustomAvatarSummary {
  id: string;
  label: string;
  bytes: number;
  savedAt: number;
}

/** True when the bytes start with the glTF binary magic. */
export function isVrmBytes(bytes: ArrayBuffer): boolean {
  if (!bytes || bytes.byteLength < 12) return false;
  const view = new DataView(bytes);
  return view.getUint32(0, true) === GLB_MAGIC;
}

/** `my dj.vrm` → `MY DJ`, trimmed and bounded for a stage chip. */
export function avatarLabelFromFilename(filename: string): string {
  const base = (filename || '').replace(/\.[^.]*$/, '');
  const cleaned = base
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 16)
    .trim();
  return cleaned || 'CUSTOM VRM';
}

/** Stable id from the file name plus a short hash of the bytes. */
export function avatarIdFromFilename(filename: string, bytes: ArrayBuffer): string {
  const slug =
    (filename || 'avatar')
      .replace(/\.[^.]*$/, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 24) || 'avatar';
  const view = new Uint8Array(bytes);
  let hash = 0x811c9dc5;
  for (let index = 0; index < view.length; index += 1) {
    hash ^= view[index]!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `custom-${slug}-${hash.toString(36)}`;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

/** Small promise wrapper over one object store, with an in-memory fallback. */
export class AvatarLibrary {
  private db: IDBDatabase | null = null;
  private opening: Promise<boolean> | null = null;
  private readonly databaseName: string;
  private readonly memory = new Map<string, CustomAvatarRecord>();

  constructor(databaseName = DB_NAME) {
    this.databaseName = databaseName;
  }

  get available(): boolean {
    try {
      return typeof indexedDB !== 'undefined' && indexedDB !== null;
    } catch {
      return false;
    }
  }

  private open(): Promise<boolean> {
    if (this.db) return Promise.resolve(true);
    if (this.opening) return this.opening;
    if (!this.available) return Promise.resolve(false);

    this.opening = new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      try {
        const req = indexedDB.open(this.databaseName, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => {
          this.db = req.result;
          finish(true);
        };
        req.onerror = () => finish(false);
        req.onblocked = () => finish(false);
      } catch {
        finish(false);
      }
    });

    return this.opening;
  }

  /** Validate and store one uploaded avatar. Throws a readable error. */
  async add(filename: string, bytes: ArrayBuffer): Promise<CustomAvatarRecord> {
    if (!bytes || bytes.byteLength === 0) {
      throw new Error('That file is empty.');
    }
    if (bytes.byteLength > MAX_AVATAR_BYTES) {
      throw new Error('That avatar is larger than 24 MB.');
    }
    if (!isVrmBytes(bytes)) {
      throw new Error('That is not a .vrm avatar (glTF binary expected).');
    }

    const record: CustomAvatarRecord = {
      id: avatarIdFromFilename(filename, bytes),
      label: avatarLabelFromFilename(filename),
      bytes,
      savedAt: Date.now(),
    };

    if (!(await this.open()) || !this.db) {
      this.memory.set(record.id, record);
      return record;
    }
    try {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      await request(tx.objectStore(STORE_NAME).put(record));
      return record;
    } catch {
      this.memory.set(record.id, record);
      return record;
    }
  }

  async list(): Promise<CustomAvatarSummary[]> {
    if (!(await this.open()) || !this.db) {
      return [...this.memory.values()]
        .map((record) => ({
          id: record.id,
          label: record.label,
          bytes: record.bytes.byteLength,
          savedAt: record.savedAt,
        }))
        .sort((a, b) => a.savedAt - b.savedAt);
    }
    try {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const all = await request<CustomAvatarRecord[]>(tx.objectStore(STORE_NAME).getAll());
      return all
        .map((record) => ({
          id: record.id,
          label: record.label,
          bytes: record.bytes.byteLength,
          savedAt: record.savedAt,
        }))
        .sort((a, b) => a.savedAt - b.savedAt);
    } catch {
      return [];
    }
  }

  async get(id: string): Promise<CustomAvatarRecord | null> {
    if (this.memory.has(id)) return this.memory.get(id) ?? null;
    if (!(await this.open()) || !this.db) return null;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const record = await request<CustomAvatarRecord | undefined>(
        tx.objectStore(STORE_NAME).get(id),
      );
      return record ?? null;
    } catch {
      return null;
    }
  }

  async remove(id: string): Promise<void> {
    this.memory.delete(id);
    if (!(await this.open()) || !this.db) return;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      await request(tx.objectStore(STORE_NAME).delete(id));
    } catch {
      // Already gone.
    }
  }
}

/** The app-wide avatar library. */
export const avatarLibrary = new AvatarLibrary();
