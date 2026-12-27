export class ContinuumAudioEngine {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private startTime = 0;
  private startOffset = 0;
  private duration = 0;
  private playbackRate = 1;
  private isPlayingState = false;
  private onEndCallback: (() => void) | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  play(
    samples: Float32Array,
    sampleRate: number,
    volume = 0.6,
    loop = true,
    onEnd?: () => void,
    offsetSeconds = 0,
    rate = 1
  ) {
    this.stop();
    if (!samples || samples.length === 0) return;
    const ctx = this.ensureContext();
    let bufSr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : ctx.sampleRate;
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = ctx.createBuffer(1, samples.length, bufSr);
    } catch {
      bufSr = ctx.sampleRate;
      audioBuffer = ctx.createBuffer(1, samples.length, bufSr);
    }
    audioBuffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);

    const safeRate = Math.max(0.25, Math.min(4, Number.isFinite(rate) ? rate : 1));
    const safeVol = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.6;
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.loop = loop;
    src.playbackRate.value = safeRate;

    const gain = ctx.createGain();
    gain.gain.value = safeVol;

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

    const dur = samples.length / bufSr;
    const safeOffset =
      dur > 0 && Number.isFinite(offsetSeconds)
        ? ((offsetSeconds % dur) + dur) % dur
        : 0;

    this.source = src;
    this.gain = gain;
    this.startOffset = safeOffset;
    this.startTime = ctx.currentTime;
    this.duration = dur;
    this.playbackRate = safeRate;
    this.isPlayingState = true;
    src.start(0, safeOffset);
  }

  playStereo(
    left: Float32Array,
    right: Float32Array,
    sampleRate: number,
    volume = 0.6,
    loop = true,
    onEnd?: () => void,
    offsetSeconds = 0,
    rate = 1
  ) {
    this.stop();
    const len = Math.min(left.length, right.length);
    if (len === 0) return;
    const ctx = this.ensureContext();
    let bufSr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : ctx.sampleRate;
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = ctx.createBuffer(2, len, bufSr);
    } catch {
      bufSr = ctx.sampleRate;
      audioBuffer = ctx.createBuffer(2, len, bufSr);
    }
    audioBuffer.copyToChannel((len === left.length ? left : left.slice(0, len)) as Float32Array<ArrayBuffer>, 0);
    audioBuffer.copyToChannel((len === right.length ? right : right.slice(0, len)) as Float32Array<ArrayBuffer>, 1);

    const safeRate = Math.max(0.25, Math.min(4, Number.isFinite(rate) ? rate : 1));
    const safeVol = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.6;
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.loop = loop;
    src.playbackRate.value = safeRate;

    const gain = ctx.createGain();
    gain.gain.value = safeVol;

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

    const dur = len / bufSr;
    const safeOffset =
      dur > 0 && Number.isFinite(offsetSeconds)
        ? ((offsetSeconds % dur) + dur) % dur
        : 0;

    this.source = src;
    this.gain = gain;
    this.startOffset = safeOffset;
    this.startTime = ctx.currentTime;
    this.duration = dur;
    this.playbackRate = safeRate;
    this.isPlayingState = true;
    src.start(0, safeOffset);
  }

  setVolume(volume: number) {
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.02);
    }
  }

  setPlaybackRate(rate: number) {
    const safeRate = Math.max(0.25, Math.min(4, Number.isFinite(rate) ? rate : 1));
    if (this.isPlayingState && this.ctx && this.duration > 0) {
      const elapsed = (this.ctx.currentTime - this.startTime) * this.playbackRate;
      this.startOffset = (((this.startOffset + elapsed) % this.duration) + this.duration) % this.duration;
      this.startTime = this.ctx.currentTime;
    }
    this.playbackRate = safeRate;
    if (this.source && this.ctx) {
      this.source.playbackRate.setTargetAtTime(safeRate, this.ctx.currentTime, 0.015);
    }
  }

  getProgress(): number {
    if (!this.isPlayingState || !this.ctx || this.duration <= 0) return 0;
    const elapsed = this.startOffset + (this.ctx.currentTime - this.startTime) * this.playbackRate;
    return (((elapsed % this.duration) + this.duration) % this.duration) / this.duration;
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
    this.startOffset = 0;
    this.isPlayingState = false;
  }
}

export const audioEngine = new ContinuumAudioEngine();
