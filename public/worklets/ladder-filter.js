/**
 * PulseDeck — 4-pole ladder filter worklet (v3.18, Phase 6).
 *
 * Mirrors `src/audio/dsp/ladder.ts` (same coefficient, feedback and tanh
 * saturation) so the live worklet path matches the pure core. The offline
 * renderer falls back to the native 24 dB/oct chain in
 * `src/audio/voices/voicePolishChain.ts` when AudioWorklet is unavailable.
 *
 * Messages: { type: 'params', cutoffHz, resonance, drive }
 */

class LadderFilterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cutoffHz = 1800;
    this.resonance = 0.25;
    this.drive = 1;
    this.s1 = 0;
    this.s2 = 0;
    this.s3 = 0;
    this.s4 = 0;
    this.port.onmessage = (event) => {
      const message = event.data;
      if (!message || message.type !== 'params') return;
      if (Number.isFinite(message.cutoffHz)) this.cutoffHz = message.cutoffHz;
      if (Number.isFinite(message.resonance)) this.resonance = message.resonance;
      if (Number.isFinite(message.drive)) this.drive = message.drive;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output || !input[0]) return true;
    const coefficient = Math.tan((Math.PI * Math.min(this.cutoffHz, sampleRate * 0.45)) / sampleRate);
    const g = coefficient / (1 + coefficient);
    const k = Math.min(0.95, Math.max(0, this.resonance)) * 4;
    const drive = Math.min(8, Math.max(0.1, this.drive));
    const frames = input[0].length;
    for (let channel = 0; channel < output.length; channel += 1) {
      const source = input[Math.min(channel, input.length - 1)];
      const target = output[channel];
      if (!source) continue;
      for (let index = 0; index < frames; index += 1) {
        const driven = Math.tanh(source[index] * drive);
        const feedback = Math.tanh(driven - k * this.s4);
        this.s1 += g * (feedback - this.s1);
        this.s2 += g * (this.s1 - this.s2);
        this.s3 += g * (this.s2 - this.s3);
        this.s4 += g * (this.s3 - this.s4);
        target[index] = this.s4;
      }
    }
    return true;
  }
}

registerProcessor('pulse-ladder-filter', LadderFilterProcessor);
