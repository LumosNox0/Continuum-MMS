import type { CompiledExecutor } from '../../../languages/core/types';

const WORKLET_CODE = `
class ContinuumStreamProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 65536;
    this.bufL = new Float32Array(this.capacity);
    this.bufR = new Float32Array(this.capacity);
    this.readPos = 0;
    this.writePos = 0;
    this.queued = 0;
    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'reset') {
        this.readPos = 0;
        this.writePos = 0;
        this.queued = 0;
        return;
      }
      if (msg.type === 'push' && msg.left && msg.right) {
        const l = msg.left;
        const r = msg.right;
        const n = Math.min(l.length, r.length);
        for (let i = 0; i < n; i++) {
          if (this.queued >= this.capacity) break;
          this.bufL[this.writePos] = l[i];
          this.bufR[this.writePos] = r[i];
          this.writePos = (this.writePos + 1) % this.capacity;
          this.queued++;
        }
      }
    };
  }
  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out[1] || outL;
    for (let i = 0; i < outL.length; i++) {
      if (this.queued > 0) {
        outL[i] = this.bufL[this.readPos];
        outR[i] = this.bufR[this.readPos];
        this.readPos = (this.readPos + 1) % this.capacity;
        this.queued--;
      } else {
        outL[i] = 0;
        outR[i] = 0;
      }
    }
    if (this.queued < 16384) {
      this.port.postMessage({ type: 'need', queued: this.queued });
    }
    return true;
  }
}
registerProcessor('continuum-stream-processor', ContinuumStreamProcessor);
`;

/**
 * Real-time chunked AudioWorklet streamer for instant audio playback,
 * live slider parameter updates while listening, and arbitrary song lengths.
 */
export class ContinuumStreamEngine {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private gain: GainNode | null = null;
  private moduleLoaded = false;
  private playing = false;
  private executor: CompiledExecutor | null = null;
  private params: Record<string, number> = {};
  private sampleIdx = 0;
  private totalSamples = 44100 * 8;
  private durationSec = 8;
  private loop = true;
  private pumpTimer: number | null = null;
  private chunkSize = 2048;

  static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof AudioWorkletNode !== 'undefined' &&
      typeof (window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext) === 'function'
    );
  }

  private async ensureReady(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.moduleLoaded = false;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (!this.moduleLoaded) {
      const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await this.ctx.audioWorklet.addModule(url);
        this.moduleLoaded = true;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return this.ctx;
  }

  async start(opts: {
    executor: CompiledExecutor;
    params: Record<string, number>;
    durationSec: number;
    volume?: number;
    loop?: boolean;
    offsetSec?: number;
  }): Promise<boolean> {
    this.stop();
    if (!ContinuumStreamEngine.isSupported()) return false;
    try {
      const ctx = await this.ensureReady();
      this.executor = opts.executor;
      this.params = { ...opts.params };
      this.durationSec = Math.max(0.1, opts.durationSec);
      this.totalSamples = Math.max(1, Math.round(this.durationSec * ctx.sampleRate));
      this.loop = opts.loop ?? true;
      this.sampleIdx = Math.max(
        0,
        Math.min(this.totalSamples - 1, Math.round((opts.offsetSec ?? 0) * ctx.sampleRate))
      );

      const node = new AudioWorkletNode(ctx, 'continuum-stream-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, opts.volume ?? 0.6));
      node.connect(gain);
      gain.connect(ctx.destination);

      node.port.onmessage = (e) => {
        if (this.playing && e.data?.type === 'need') {
          this.pushAhead(2);
        }
      };

      this.node = node;
      this.gain = gain;
      this.playing = true;
      // Prime ring buffer immediately for click-free instant start
      this.pushAhead(6);
      this.pumpTimer = window.setInterval(() => {
        if (this.playing) this.pushAhead(2);
      }, 35);
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  private pushAhead(chunks: number) {
    if (!this.playing || !this.ctx || !this.node || !this.executor) return;
    const sr = this.ctx.sampleRate;
    const exec = this.executor;
    for (let c = 0; c < chunks; c++) {
      const left = new Float32Array(this.chunkSize);
      const right = new Float32Array(this.chunkSize);
      let written = 0;
      while (written < this.chunkSize) {
        const remInLoop = this.totalSamples - this.sampleIdx;
        if (remInLoop <= 0) {
          if (this.loop) {
            this.sampleIdx = 0;
            continue;
          }
          break;
        }
        const n = Math.min(this.chunkSize - written, remInLoop);
        if (typeof exec.renderAudioStereoChunk === 'function') {
          // renderAudioStereoChunk indexes outLeft/outRight by absolute offset, so synthesize a slice starting at 0
          const tmpL = new Float32Array(n);
          const tmpR = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            const idx = this.sampleIdx + i;
            const s = exec.evaluateAudio(idx / sr, idx, sr, this.durationSec, this.params);
            tmpL[i] = s;
            tmpR[i] = s;
          }
          left.set(tmpL, written);
          right.set(tmpR, written);
        } else {
          for (let i = 0; i < n; i++) {
            const idx = this.sampleIdx + i;
            const s = exec.evaluateAudio(idx / sr, idx, sr, this.durationSec, this.params);
            left[written + i] = s;
            right[written + i] = s;
          }
        }
        this.sampleIdx += n;
        written += n;
      }
      if (written > 0) {
        this.node.port.postMessage(
          { type: 'push', left: left.subarray(0, written), right: right.subarray(0, written) },
          [left.buffer, right.buffer]
        );
      }
      if (!this.loop && this.sampleIdx >= this.totalSamples) break;
    }
  }

  updateParams(params: Record<string, number>) {
    this.params = { ...params };
  }

  setVolume(volume: number) {
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.02);
    }
  }

  getProgress(): number {
    if (!this.playing || this.totalSamples <= 0) return 0;
    return (((this.sampleIdx % this.totalSamples) + this.totalSamples) % this.totalSamples) / this.totalSamples;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  stop() {
    this.playing = false;
    if (this.pumpTimer !== null) {
      window.clearInterval(this.pumpTimer);
      this.pumpTimer = null;
    }
    if (this.node) {
      try {
        this.node.port.postMessage({ type: 'reset' });
        this.node.disconnect();
      } catch {
        // Ignore already-stopped node
      }
      this.node = null;
    }
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch {
        // Ignore
      }
      this.gain = null;
    }
  }
}

export const audioStreamEngine = new ContinuumStreamEngine();
