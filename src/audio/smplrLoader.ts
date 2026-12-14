/**
 * PulseDeck v1.2 — smplr loading, caching and lifecycle (internal adapter).
 *
 * The rest of PulseDeck never imports smplr: this module owns the third-party
 * API. Samples are cached in the browser (`CacheStorage`) so a successful load
 * keeps working offline; failures are reported with retry support instead of
 * silently falling back to silence. Instruments without a soundfont use the
 * locally generated packs in `localSamples.ts`.
 */

import {
  CacheStorage,
  Soundfont,
  type LoadProgress,
  type Smplr,
  type Storage as SmplrStorage,
  type StorageResponse,
} from 'smplr';
import type { InstrumentDefinition } from '../types/instruments';
import {
  indexedDbAvailable,
  soundfontCache,
  type SoundfontCache,
} from './soundfontCache';

export type SampleStatus = 'unloaded' | 'loading' | 'ready' | 'failed';

export interface SampleLoadState {
  instrumentId: string;
  status: SampleStatus;
  loaded: number;
  total: number;
  error?: string;
  /** True once the smplr sample set is cached for offline reuse. */
  cached: boolean;
}

export interface SampleProgressEvent {
  instrumentId: string;
  loaded: number;
  total: number;
}

type Listener = (state: SampleLoadState) => void;

const CACHE_NAME = 'pulsedeck-samples-v1';
const LOAD_TIMEOUT_MS = 25_000;

function sampleCache(): SmplrStorage {
  try {
    return CacheStorage(CACHE_NAME);
  } catch {
    // Cache API is absent in some private modes; smplr still works over HTTP.
    return {
      fetch: (url: string) => fetch(url),
    } as SmplrStorage;
  }
}

export interface SmplrLoaderOptions {
  /**
   * v2.1 — skip soundfont downloads entirely and use the local packs. Used by
   * the headless renderer, where network access must never gate a bounce.
   */
  offline?: boolean;
  /**
   * v3.2 — IndexedDB byte cache in front of (and behind) smplr's CacheStorage.
   * Pass `null` to disable it; defaults to the shared cache when IndexedDB
   * exists.
   */
  soundfontCache?: SoundfontCache | null;
}

/**
 * v3.2 — storage adapter that reads raw soundfont bytes from IndexedDB first,
 * then falls back to smplr's CacheStorage/network and writes what it fetches.
 */
function responseOf(status: number, bytes: ArrayBuffer): StorageResponse {
  const decoder = new TextDecoder();
  return {
    status,
    arrayBuffer: async () => bytes,
    json: async () => JSON.parse(decoder.decode(bytes)),
    text: async () => decoder.decode(bytes),
  };
}

function hybridStorage(cache: SoundfontCache | null, fallback: SmplrStorage): SmplrStorage {
  if (!cache) return fallback;
  return {
    async fetch(url: string): Promise<StorageResponse> {
      const hit = await cache.get(url);
      if (hit) return responseOf(200, hit.bytes.slice(0));

      const response = await fallback.fetch(url);
      let bytes: ArrayBuffer;
      try {
        bytes = await response.arrayBuffer();
      } catch {
        return response;
      }
      if (response.status >= 200 && response.status < 300) {
        void cache.put(url, bytes);
      }
      return responseOf(response.status, bytes);
    },
  };
}

export class SmplrLoader {
  private readonly offline: boolean;
  private readonly instances = new WeakMap<BaseAudioContext, Map<string, Promise<Smplr | null>>>();
  private readonly states = new Map<string, SampleLoadState>();
  private readonly listeners = new Set<Listener>();
  private readonly storage: SmplrStorage;
  private readonly cache: SoundfontCache | null;

  constructor(options: SmplrLoaderOptions = {}) {
    this.offline = options.offline === true;
    this.cache =
      options.soundfontCache === null
        ? null
        : options.soundfontCache ?? (indexedDbAvailable() ? soundfontCache : null);
    this.storage = hybridStorage(this.cache, sampleCache());
  }

  /** True when soundfont bytes are being kept in IndexedDB. */
  get indexedCacheEnabled(): boolean {
    return this.cache !== null;
  }

  getStatus(instrumentId: string): SampleLoadState {
    return (
      this.states.get(instrumentId) ?? {
        instrumentId,
        status: 'unloaded',
        loaded: 0,
        total: 0,
        cached: false,
      }
    );
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(state: SampleLoadState): void {
    this.states.set(state.instrumentId, state);
    for (const listener of this.listeners) listener(state);
  }

  /**
   * Load (or reuse) the soundfont for an instrument in this audio context.
   * Never throws; a failed load resolves `null` and records the reason.
   */
  load(
    ctx: BaseAudioContext,
    instrument: InstrumentDefinition,
    onProgress?: (event: SampleProgressEvent) => void,
  ): Promise<Smplr | null> {
    if (!instrument.soundfont) return Promise.resolve(null);
    if (this.offline) return Promise.resolve(null);

    let byContext = this.instances.get(ctx);
    if (!byContext) {
      byContext = new Map();
      this.instances.set(ctx, byContext);
    }

    const existing = byContext.get(instrument.instrumentId);
    if (existing) return existing;

    this.emit({
      instrumentId: instrument.instrumentId,
      status: 'loading',
      loaded: 0,
      total: 0,
      cached: false,
    });

    // Held so a timeout can dispose the in-flight sampler.
    let samplerRef: Smplr | null = null;

    const task = new Promise<Smplr | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.emit({
          instrumentId: instrument.instrumentId,
          status: 'failed',
          loaded: 0,
          total: 0,
          error: 'Sample download timed out.',
          cached: false,
        });
        try {
          samplerRef?.dispose();
        } catch {
          // Already disposed.
        }
        resolve(null);
      }, LOAD_TIMEOUT_MS);

      const finish = (value: Smplr | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };

      try {
        const sampler = Soundfont(ctx, {
          instrument: instrument.soundfont ?? undefined,
          storage: this.storage,
          onLoadProgress: (progress: LoadProgress) => {
            onProgress?.({
              instrumentId: instrument.instrumentId,
              loaded: progress.loaded,
              total: progress.total,
            });
            this.emit({
              instrumentId: instrument.instrumentId,
              status: 'loading',
              loaded: progress.loaded,
              total: progress.total,
              cached: false,
            });
          },
          // v3.10 — major-3rd zones (16 notes, C2…C7) instead of octaves, so a
          // pitch shift never exceeds ±2 semitones and formants stay natural.
          notesToLoad: {
            notes: [
              'C2', 'E2', 'G#2', 'C3', 'E3', 'G#3', 'C4', 'E4',
              'G#4', 'C5', 'E5', 'G#5', 'C6', 'E6', 'G#6', 'C7',
            ],
          },
          volume: 100,
        });
        samplerRef = sampler;

        void sampler.ready
          .then(() => {
            this.emit({
              instrumentId: instrument.instrumentId,
              status: 'ready',
              loaded: 1,
              total: 1,
              cached: true,
            });
            finish(sampler);
          })
          .catch((error: unknown) => {
            this.emit({
              instrumentId: instrument.instrumentId,
              status: 'failed',
              loaded: 0,
              total: 0,
              error: error instanceof Error ? error.message : 'Samples could not be loaded.',
              cached: false,
            });
            try {
              sampler.dispose();
            } catch {
              // Already disposed.
            }
            samplerRef = null;
            finish(null);
          });
      } catch (error) {
        this.emit({
          instrumentId: instrument.instrumentId,
          status: 'failed',
          loaded: 0,
          total: 0,
          error: error instanceof Error ? error.message : 'Sampler could not start.',
          cached: false,
        });
        finish(null);
      }
    });

    byContext.set(instrument.instrumentId, task);
    // A failed load must not stay cached, or one network hiccup breaks the
    // instrument for the life of this AudioContext.
    void task.then((sampler) => {
      if (sampler === null && byContext?.get(instrument.instrumentId) === task) {
        byContext.delete(instrument.instrumentId);
      }
    });
    return task;
  }

  /**
   * v3.9 — start loading these soundfonts before the user plays or auditions
   * them, so the first note is not a cold network fetch. Failures fall back to
   * the local pack exactly like a normal load.
   */
  prewarm(ctx: BaseAudioContext, instruments: readonly InstrumentDefinition[]): void {
    for (const instrument of instruments) {
      if (!instrument.soundfont || this.offline) continue;
      if (this.getStatus(instrument.instrumentId).status !== 'unloaded') continue;
      void this.load(ctx, instrument);
    }
  }

  /** Retry a failed instrument on the next prepare. */
  retry(ctx: BaseAudioContext, instrument: InstrumentDefinition): Promise<Smplr | null> {
    this.instances.get(ctx)?.delete(instrument.instrumentId);
    this.states.delete(instrument.instrumentId);
    return this.load(ctx, instrument);
  }

  dispose(ctx: BaseAudioContext): void {
    const byContext = this.instances.get(ctx);
    if (!byContext) return;
    for (const task of byContext.values()) {
      void task.then((sampler) => {
        if (!sampler) return;
        try {
          sampler.dispose();
        } catch {
          // Already disposed.
        }
      });
    }
    byContext.clear();
  }
}
