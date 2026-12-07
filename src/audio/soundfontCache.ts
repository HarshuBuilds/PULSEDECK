/**
 * PulseDeck v3.2 — offline SoundFont cache in IndexedDB.
 *
 * The Cache API already backs smplr's own file store; this is the second,
 * explicit layer the roadmap asks for: raw soundfont bytes keyed by URL in
 * IndexedDB, readable after a reload even when CacheStorage was evicted or the
 * page is offline. Everything is feature-detected, so a browser without
 * IndexedDB (or a jsdom test) degrades to a no-op instead of throwing.
 */

const DB_NAME = 'pulsedeck-soundfonts';
const STORE_NAME = 'samples';
const DB_VERSION = 1;

export interface CachedSoundfont {
  url: string;
  bytes: ArrayBuffer;
  contentType: string;
  savedAt: number;
}

export interface CacheEntry {
  url: string;
  bytes: number;
  savedAt: number;
}

/** Is a usable IndexedDB available in this environment? */
export function indexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

/**
 * Small promise wrapper over one object store. `open()` resolves `false` when
 * IndexedDB is missing or blocked, after which every method is a safe no-op.
 */
export class SoundfontCache {
  private db: IDBDatabase | null = null;
  private opening: Promise<boolean> | null = null;
  private readonly databaseName: string;

  constructor(databaseName = DB_NAME) {
    this.databaseName = databaseName;
  }

  get available(): boolean {
    return indexedDbAvailable();
  }

  private open(): Promise<boolean> {
    if (this.db) return Promise.resolve(true);
    if (this.opening) return this.opening;
    if (!indexedDbAvailable()) return Promise.resolve(false);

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
            db.createObjectStore(STORE_NAME, { keyPath: 'url' });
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

  /** Raw bytes for a soundfont URL, or null on a miss. */
  async get(url: string): Promise<CachedSoundfont | null> {
    if (!(await this.open()) || !this.db) return null;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const record = await request<CachedSoundfont | undefined>(
        tx.objectStore(STORE_NAME).get(url),
      );
      return record ?? null;
    } catch {
      return null;
    }
  }

  async put(url: string, bytes: ArrayBuffer, contentType = 'application/octet-stream'): Promise<boolean> {
    if (!(await this.open()) || !this.db) return false;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      const record: CachedSoundfont = { url, bytes, contentType, savedAt: Date.now() };
      await request(tx.objectStore(STORE_NAME).put(record));
      return true;
    } catch {
      return false;
    }
  }

  async has(url: string): Promise<boolean> {
    return (await this.get(url)) !== null;
  }

  async entries(): Promise<CacheEntry[]> {
    if (!(await this.open()) || !this.db) return [];
    try {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const all = await request<CachedSoundfont[]>(tx.objectStore(STORE_NAME).getAll());
      return all.map((entry) => ({
        url: entry.url,
        bytes: entry.bytes.byteLength,
        savedAt: entry.savedAt,
      }));
    } catch {
      return [];
    }
  }

  async clear(): Promise<void> {
    if (!(await this.open()) || !this.db) return;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      await request(tx.objectStore(STORE_NAME).clear());
    } catch {
      // Nothing to clear.
    }
  }

  close(): void {
    this.db?.close();
    this.db = null;
    this.opening = null;
  }
}

/** The app-wide cache, shared by the live rack and the instrument vault. */
export const soundfontCache = new SoundfontCache();
