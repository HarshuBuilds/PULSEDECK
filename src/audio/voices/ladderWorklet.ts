/**
 * PulseDeck v3.18 — live AudioWorklet wrapper for the 4-pole ladder filter.
 *
 * Loads `public/worklets/ladder-filter.js`; until it is ready (or when the
 * host has no AudioWorklet, such as the headless offline renderer) audio keeps
 * flowing through a native 24 dB/oct biquad fallback.
 */

export interface LadderWorkletParams {
  cutoffHz: number;
  resonance: number;
  drive?: number;
}

const WORKLET_URL = '/worklets/ladder-filter.js';
const WORKLET_NAME = 'pulse-ladder-filter';

export class LadderFilterWorklet {
  private readonly ctx: BaseAudioContext;
  private readonly input: GainNode;
  private readonly output: GainNode;
  private readonly fallback: BiquadFilterNode[];
  private node: AudioWorkletNode | null = null;
  private prepareTask: Promise<void> | null = null;
  private params: LadderWorkletParams = { cutoffHz: 1800, resonance: 0.25, drive: 1 };

  constructor(ctx: BaseAudioContext, destination: AudioNode, params?: Partial<LadderWorkletParams>) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.fallback = [0, 1].map(() => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.707;
      return filter;
    });
    this.input.connect(this.fallback[0]!);
    this.fallback[0]!.connect(this.fallback[1]!).connect(this.output);
    this.output.connect(destination);
    if (params) this.setParams(params);
  }

  get usesWorklet(): boolean {
    return this.node !== null;
  }

  get inputNode(): AudioNode {
    return this.input;
  }

  prepare(): Promise<void> {
    if (this.node) return Promise.resolve();
    if (this.prepareTask) return this.prepareTask;
    const ctx = this.ctx as AudioContext & { audioWorklet?: { addModule(url: string): Promise<void> } };
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return Promise.resolve();
    this.prepareTask = ctx.audioWorklet
      .addModule(WORKLET_URL)
      .then(() => {
        const node = new AudioWorkletNode(ctx, WORKLET_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
        try {
          this.input.disconnect();
          this.fallback[0]?.disconnect();
        } catch {
          // Fallback already rewired.
        }
        this.input.connect(node).connect(this.output);
        this.node = node;
        this.pushParams();
      })
      .catch(() => undefined)
      .finally(() => {
        this.prepareTask = null;
      });
    return this.prepareTask;
  }

  setParams(params: Partial<LadderWorkletParams>): void {
    const cutoff = Number(params.cutoffHz ?? this.params.cutoffHz);
    const resonance = Number(params.resonance ?? this.params.resonance);
    const drive = Number(params.drive ?? this.params.drive ?? 1);
    this.params = {
      cutoffHz: Number.isFinite(cutoff) ? Math.min(12000, Math.max(40, cutoff)) : 1800,
      resonance: Number.isFinite(resonance) ? Math.min(0.95, Math.max(0, resonance)) : 0.25,
      drive: Number.isFinite(drive) ? Math.min(8, Math.max(0.1, drive)) : 1,
    };
    const maxHz = Math.max(100, this.ctx.sampleRate * 0.45);
    for (const filter of this.fallback) {
      filter.frequency.value = Math.min(maxHz, this.params.cutoffHz);
      filter.Q.value = 0.707 + this.params.resonance * 9;
    }
    this.pushParams();
  }

  private pushParams(): void {
    this.node?.port.postMessage({ type: 'params', ...this.params });
  }

  dispose(): void {
    try {
      this.input.disconnect();
      this.output.disconnect();
      this.node?.disconnect();
      for (const filter of this.fallback) filter.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}
