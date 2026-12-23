export class ContinuumAudioEngine {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private startTime = 0;
  private duration = 0;
  private isPlayingState = false;
  private onEndCallback: (() => void) | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  play(samples: Float32Array, sampleRate: number, volume = 0.6, loop = true, onEnd?: () => void) {
    this.stop();
    const ctx = this.ensureContext();
    const audioBuffer = ctx.createBuffer(1, samples.length, sampleRate);
    audioBuffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.loop = loop;

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, volume));

    src.connect(gain);
    gain.connect(ctx.destination);

    this.onEndCallback = onEnd ?? null;
    src.onended = () => {
      if (this.source === src) {
        this.isPlayingState = false;
        this.source = null;
        this.onEndCallback?.();
      }
    };

    this.source = src;
    this.gain = gain;
    this.startTime = ctx.currentTime;
    this.duration = samples.length / sampleRate;
    this.isPlayingState = true;
    src.start(0);
  }

  setVolume(volume: number) {
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.02);
    }
  }

  getProgress(): number {
    if (!this.isPlayingState || !this.ctx || this.duration <= 0) return 0;
    const elapsed = this.ctx.currentTime - this.startTime;
    return (elapsed % this.duration) / this.duration;
  }

  isPlaying(): boolean {
    return this.isPlayingState;
  }

  stop() {
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {
        // Ignore already-stopped node
      }
      this.source = null;
    }
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch {
        // Ignore
      }
      this.gain = null;
    }
    this.isPlayingState = false;
  }
}

export const audioEngine = new ContinuumAudioEngine();
