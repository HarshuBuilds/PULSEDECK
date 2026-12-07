/**
 * Background-safe scheduler ticker (adapted from Sudo Sequencer `timer.js`).
 *
 * Browsers throttle main-thread `setInterval` to ~1 Hz in hidden tabs, which
 * starves Web Audio lookahead schedulers. Running the interval inside a
 * dedicated Blob Worker avoids that throttling and falls back cleanly to
 * `setInterval` when Workers/Blob URLs are unavailable (tests, strict CSP).
 */

const WORKER_SOURCE =
  'let id=null;onmessage=e=>{if(id!==null){clearInterval(id);id=null;}' +
  'if(e.data&&e.data.ms>0){id=setInterval(()=>postMessage(0),e.data.ms);}};';

function workerSupported(): boolean {
  try {
    return (
      typeof Worker === 'function' &&
      typeof Blob === 'function' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    );
  } catch {
    return false;
  }
}

export class WorkerTicker {
  private worker: Worker | null = null;
  private workerUrl: string | null = null;
  private fallbackId: number | null = null;
  private onTick: (() => void) | null = null;
  private intervalMs = 25;

  start(intervalMs: number, onTick: () => void): void {
    this.stop();
    this.intervalMs = Math.max(5, Math.round(intervalMs));
    this.onTick = onTick;

    if (workerSupported()) {
      try {
        if (!this.worker) {
          this.workerUrl =
            this.workerUrl ?? URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
          const worker = new Worker(this.workerUrl);
          worker.onmessage = () => {
            this.onTick?.();
          };
          worker.onerror = () => {
            this.teardownWorker();
            this.armFallback();
          };
          this.worker = worker;
        }
        this.worker.postMessage({ ms: this.intervalMs });
        return;
      } catch {
        this.teardownWorker();
      }
    }

    this.armFallback();
  }

  stop(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ ms: 0 });
      } catch {
        // Ignore errors on a terminating worker.
      }
    }
    if (this.fallbackId !== null) {
      globalThis.clearInterval(this.fallbackId);
      this.fallbackId = null;
    }
  }

  dispose(): void {
    this.stop();
    this.onTick = null;
    this.teardownWorker();
  }

  /** True when running inside a dedicated Web Worker rather than fallback setInterval. */
  get usingWorker(): boolean {
    return this.worker !== null;
  }

  private armFallback(): void {
    if (this.fallbackId !== null) globalThis.clearInterval(this.fallbackId);
    this.fallbackId = globalThis.setInterval(() => {
      this.onTick?.();
    }, this.intervalMs) as unknown as number;
  }

  private teardownWorker(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Already terminated.
      }
      this.worker = null;
    }
    if (this.workerUrl) {
      try {
        URL.revokeObjectURL(this.workerUrl);
      } catch {
        // Ignore revoke failure.
      }
      this.workerUrl = null;
    }
  }
}
