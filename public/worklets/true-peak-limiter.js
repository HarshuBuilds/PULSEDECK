/**
 * PulseDeck — lookahead true-peak limiter worklet (v3.10).
 *
 * A 3 ms circular delay line holds the programme while every sample's required
 * gain (ceiling / peak) joins a monotonic queue. The queue's front is the
 * smallest requirement still inside the lookahead window, so the reduction is
 * already in force when the loud sample reaches the output — a true
 * forward-looking attack — and the release eases back exponentially. A 2x
 * midpoint estimate guards the inter-sample peaks the −1.0 dBTP ceiling is
 * meant to leave room for. Nothing allocates inside `process()`.
 *
 * Messages: { type: 'ceiling', db } to change the ceiling at runtime.
 */

const CEILING_DB = -1.0;
const LOOKAHEAD_SEC = 0.003;
const RELEASE_SEC = 0.08;

function dbToLinear(db) {
  return 10 ** (db / 20);
}

function catmullRom(y0, y1, y2, y3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * y1 +
      (-y0 + y2) * t +
      (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
      (-y0 + 3 * y1 - 3 * y2 + y3) * t3)
  );
}

function interpPeak4(y0, y1, y2, y3) {
  return Math.max(
    Math.abs(y1),
    Math.abs(y2),
    Math.abs(y3),
    Math.abs(catmullRom(y0, y1, y2, y3, 0.25)),
    Math.abs(catmullRom(y0, y1, y2, y3, 0.5)),
    Math.abs(catmullRom(y0, y1, y2, y3, 0.75)),
  );
}

class TruePeakLimiter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ceiling = dbToLinear(CEILING_DB);
    this.lookahead = Math.max(1, Math.round(LOOKAHEAD_SEC * sampleRate));
    // One extra slot, so the emitted sample is still inside the ring.
    this.size = this.lookahead + 1;
    this.left = new Float32Array(this.size);
    this.right = new Float32Array(this.size);
    this.write = 0;
    this.gain = 1;
    this.release = 1 - Math.exp(-1 / (RELEASE_SEC * sampleRate));

    // Pre-allocated 3-sample history per channel for 4x cubic inter-sample peaks.
    this.histL = new Float32Array(3);
    this.histR = new Float32Array(3);

    // Monotonic queue of the required gains, oldest first, values rising.
    // `capacity` is one slot larger than the window, so head never meets tail.
    this.capacity = this.size + 1;
    this.queueStamp = new Float64Array(this.capacity);
    this.queueValue = new Float32Array(this.capacity);
    this.queueHead = 0;
    this.queueTail = 0;
    this.stamp = 0;

    this.port.onmessage = (event) => {
      const message = event.data;
      if (message && message.type === 'ceiling') {
        this.ceiling = dbToLinear(Math.min(-0.1, Number(message.db) || CEILING_DB));
      }
    };
  }

  /** 4x Catmull-Rom inter-sample true peak across 4 consecutive samples. */
  peakOf(left, right, histL = this.histL, histR = this.histR) {
    const peakL = interpPeak4(histL[0], histL[1], histL[2], left);
    const peakR = interpPeak4(histR[0], histR[1], histR[2], right);
    return Math.max(peakL, peakR);
  }

  /** Smallest gain still required inside the lookahead window. */
  requiredGain(gain) {
    const stamp = this.stamp;
    this.stamp += 1;

    // Older entries that need at least this much gain can never be the window
    // minimum again, so they leave the back of the queue.
    while (this.queueTail > this.queueHead) {
      const back = (this.queueTail - 1) % this.capacity;
      if (this.queueValue[back] < gain) break;
      this.queueTail -= 1;
    }
    const slot = this.queueTail % this.capacity;
    this.queueStamp[slot] = stamp;
    this.queueValue[slot] = gain;
    this.queueTail += 1;

    // Anything older than the window has already left the delay line.
    while (this.queueStamp[this.queueHead % this.capacity] <= stamp - this.size) {
      this.queueHead += 1;
    }
    return this.queueValue[this.queueHead % this.capacity];
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outLeft = output[0];
    const outRight = output.length > 1 ? output[1] : output[0];
    const inLeft = input && input[0] ? input[0] : null;
    const inRight = input && input[1] ? input[1] : inLeft;

    for (let index = 0; index < outLeft.length; index += 1) {
      const sampleL = inLeft ? inLeft[index] : 0;
      const sampleR = inRight ? inRight[index] : sampleL;

      const peak = this.peakOf(sampleL, sampleR, this.histL, this.histR);
      this.histL[0] = this.histL[1];
      this.histL[1] = this.histL[2];
      this.histL[2] = sampleL;
      this.histR[0] = this.histR[1];
      this.histR[1] = this.histR[2];
      this.histR[2] = sampleR;

      this.left[this.write] = sampleL;
      this.right[this.write] = sampleR;
      const target = this.requiredGain(peak > this.ceiling ? this.ceiling / peak : 1);

      if (target < this.gain) {
        // Attack: land on the target the lookahead already knows about.
        this.gain = target;
      } else {
        // Release: ease back to unity, never past the current target.
        this.gain += this.release * (target - this.gain);
        if (this.gain > target) this.gain = target;
      }

      const read = (this.write + 1) % this.size;
      outLeft[index] = this.left[read] * this.gain;
      outRight[index] = this.right[read] * this.gain;
      this.write = read;
    }

    return true;
  }
}

registerProcessor('pulse-true-peak-limiter', TruePeakLimiter);
