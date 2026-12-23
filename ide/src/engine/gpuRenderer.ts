import { VERTEX_SHADER_SOURCE } from '@languages/core/glslCompiler';

export interface GpuDrawUniforms {
  width: number;
  height: number;
  time: number;
  fps: number;
  xOffset: number;
  yOffset: number;
  timeOffset: number;
  frameOffset: number;
  exposure: number;
  gamma: number;
  viewZoom?: number;
  viewCenterX?: number;
  viewCenterY?: number;
  rms?: number;
  bass?: number;
  mid?: number;
  high?: number;
  mx?: number;
  my?: number;
  md?: number;
  params: Record<string, number>;
}

interface CachedProgram {
  program: WebGLProgram;
  uniforms: UniformLocations;
  usesFeedback: boolean;
  lastUsed: number;
}

interface UniformLocations {
  res: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
  fps: WebGLUniformLocation | null;
  offsets: WebGLUniformLocation | null;
  exposure: WebGLUniformLocation | null;
  gamma: WebGLUniformLocation | null;
  viewZoom: WebGLUniformLocation | null;
  viewCenter: WebGLUniformLocation | null;
  rms: WebGLUniformLocation | null;
  bass: WebGLUniformLocation | null;
  mid: WebGLUniformLocation | null;
  high: WebGLUniformLocation | null;
  prevFrame: WebGLUniformLocation | null;
  mx: WebGLUniformLocation | null;
  my: WebGLUniformLocation | null;
  md: WebGLUniformLocation | null;
  userTex: WebGLUniformLocation | null;
  hasUserTex: WebGLUniformLocation | null;
  params: (WebGLUniformLocation | null)[];
}

const MAX_CACHED_PROGRAMS = 16;

function hashShaderSource(src: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < src.length; i++) {
    const ch = src.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${src.length}`;
}

/**
 * WebGL2 fullscreen-quad renderer for compiled FBMSL fragment shaders.
 * Includes an LRU shader program cache, presentation-only camera uniforms
 * (u_viewZoom / u_viewCenter), audio-reactive FFT uniforms, optional ping-pong
 * feedback framebuffers (u_prevFrame), and direct canvas access for zero-copy exports.
 */
export class WebGl2FieldRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private vertexShader: WebGLShader | null = null;
  private activeProgram: CachedProgram | null = null;
  private programCache = new Map<string, CachedProgram>();
  private useCounter = 0;
  private vao: WebGLVertexArrayObject | null = null;
  private paramNames: string[] = [];
  private fbTex: [WebGLTexture | null, WebGLTexture | null] = [null, null];
  private fb: [WebGLFramebuffer | null, WebGLFramebuffer | null] = [null, null];
  private fbWidth = 0;
  private fbHeight = 0;
  private fbReadIdx = 0;
  private userTex: WebGLTexture | null = null;
  private hasUserImageFlag = false;

  constructor(private readonly canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
      stencil: false,
      alpha: false,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    });
    if (gl) {
      this.gl = gl;
      this.vao = gl.createVertexArray();
      const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
      this.vertexShader = vs.shader;
    }
  }

  isAvailable(): boolean {
    return this.gl !== null && this.vertexShader !== null;
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  private ensureFeedbackBuffers(width: number, height: number): boolean {
    const gl = this.gl;
    if (!gl) return false;
    if (
      this.fb[0] &&
      this.fb[1] &&
      this.fbTex[0] &&
      this.fbTex[1] &&
      this.fbWidth === width &&
      this.fbHeight === height
    ) {
      return true;
    }
    this.disposeFeedbackBuffers();
    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) {
        if (tex) gl.deleteTexture(tex);
        if (fbo) gl.deleteFramebuffer(fbo);
        this.disposeFeedbackBuffers();
        return false;
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.fbTex[i] = tex;
      this.fb[i] = fbo;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fbWidth = width;
    this.fbHeight = height;
    this.fbReadIdx = 0;
    return true;
  }

  private disposeFeedbackBuffers(): void {
    const gl = this.gl;
    if (!gl) return;
    for (let i = 0; i < 2; i++) {
      if (this.fb[i]) {
        gl.deleteFramebuffer(this.fb[i]);
        this.fb[i] = null;
      }
      if (this.fbTex[i]) {
        gl.deleteTexture(this.fbTex[i]);
        this.fbTex[i] = null;
      }
    }
    this.fbWidth = 0;
    this.fbHeight = 0;
    this.fbReadIdx = 0;
  }

  resetFeedback(): void {
    const gl = this.gl;
    if (!gl) return;
    for (let i = 0; i < 2; i++) {
      if (this.fb[i]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb[i]);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fbReadIdx = 0;
  }

  setUserImage(source: TexImageSource | null): void {
    const gl = this.gl;
    if (!gl) return;
    if (!source) {
      if (this.userTex) {
        gl.deleteTexture(this.userTex);
        this.userTex = null;
      }
      this.hasUserImageFlag = false;
      return;
    }
    if (!this.userTex) {
      this.userTex = gl.createTexture();
    }
    if (!this.userTex) return;
    gl.bindTexture(gl.TEXTURE_2D, this.userTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.hasUserImageFlag = true;
  }

  hasUserImage(): boolean {
    return this.hasUserImageFlag;
  }

  setShader(
    fragmentSource: string,
    paramNames: string[],
    usesFeedback = false
  ): { ok: boolean; error?: string; cached?: boolean } {
    const gl = this.gl;
    if (!gl || !this.vertexShader) return { ok: false, error: 'WebGL2 context unavailable.' };

    const key = `${hashShaderSource(fragmentSource)}:${paramNames.length}:${usesFeedback ? 1 : 0}`;
    const existing = this.programCache.get(key);
    if (existing) {
      const switched = this.activeProgram !== existing;
      existing.lastUsed = ++this.useCounter;
      this.activeProgram = existing;
      this.paramNames = [...paramNames];
      if (switched && existing.usesFeedback) this.resetFeedback();
      return { ok: true, cached: true };
    }

    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!fs.shader) {
      return { ok: false, error: fs.error };
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(fs.shader);
      return { ok: false, error: 'Failed to create WebGL2 program.' };
    }

    gl.attachShader(prog, this.vertexShader);
    gl.attachShader(prog, fs.shader);
    gl.linkProgram(prog);
    gl.deleteShader(fs.shader);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) ?? 'Shader link failed.';
      gl.deleteProgram(prog);
      return { ok: false, error: info };
    }

    const entry: CachedProgram = {
      program: prog,
      usesFeedback,
      uniforms: {
        res: gl.getUniformLocation(prog, 'u_res'),
        time: gl.getUniformLocation(prog, 'u_time'),
        fps: gl.getUniformLocation(prog, 'u_fps'),
        offsets: gl.getUniformLocation(prog, 'u_offsets'),
        exposure: gl.getUniformLocation(prog, 'u_exposure'),
        gamma: gl.getUniformLocation(prog, 'u_gamma'),
        viewZoom: gl.getUniformLocation(prog, 'u_viewZoom'),
        viewCenter: gl.getUniformLocation(prog, 'u_viewCenter'),
        rms: gl.getUniformLocation(prog, 'u_rms'),
        bass: gl.getUniformLocation(prog, 'u_bass'),
        mid: gl.getUniformLocation(prog, 'u_mid'),
        high: gl.getUniformLocation(prog, 'u_high'),
        prevFrame: gl.getUniformLocation(prog, 'u_prevFrame'),
        mx: gl.getUniformLocation(prog, 'u_mx'),
        my: gl.getUniformLocation(prog, 'u_my'),
        md: gl.getUniformLocation(prog, 'u_md'),
        userTex: gl.getUniformLocation(prog, 'u_userTex'),
        hasUserTex: gl.getUniformLocation(prog, 'u_hasUserTex'),
        params: paramNames.map((_, idx) => gl.getUniformLocation(prog, `u_p${idx}`)),
      },
      lastUsed: ++this.useCounter,
    };

    // Evict least-recently-used shader program if cache exceeds capacity
    if (this.programCache.size >= MAX_CACHED_PROGRAMS) {
      let oldestKey: string | null = null;
      let oldestTick = Infinity;
      for (const [k, v] of this.programCache) {
        if (v !== this.activeProgram && v.lastUsed < oldestTick) {
          oldestTick = v.lastUsed;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        const evicted = this.programCache.get(oldestKey);
        if (evicted) gl.deleteProgram(evicted.program);
        this.programCache.delete(oldestKey);
      }
    }

    this.programCache.set(key, entry);
    this.activeProgram = entry;
    this.paramNames = [...paramNames];
    if (usesFeedback) this.resetFeedback();
    return { ok: true, cached: false };
  }

  private compileShader(
    gl: WebGL2RenderingContext,
    type: number,
    src: string
  ): { shader: WebGLShader | null; error?: string } {
    const shader = gl.createShader(type);
    if (!shader) return { shader: null, error: 'Failed to allocate shader.' };
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(shader) ?? 'Shader compile error.';
      gl.deleteShader(shader);
      return { shader: null, error: err };
    }
    return { shader };
  }

  draw(u: GpuDrawUniforms): void {
    const gl = this.gl;
    const active = this.activeProgram;
    if (!gl || !active || !this.vao) return;

    if (this.canvas.width !== u.width || this.canvas.height !== u.height) {
      this.canvas.width = u.width;
      this.canvas.height = u.height;
    }

    const usePingPong = active.usesFeedback && this.ensureFeedbackBuffers(u.width, u.height);
    const writeIdx = 1 - this.fbReadIdx;

    const locs = active.uniforms;
    gl.useProgram(active.program);
    gl.bindVertexArray(this.vao);

    if (usePingPong) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb[writeIdx]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbTex[this.fbReadIdx]);
      if (locs.prevFrame) gl.uniform1i(locs.prevFrame, 0);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, u.width, u.height);

    if (locs.res) gl.uniform2f(locs.res, u.width, u.height);
    if (locs.time) gl.uniform1f(locs.time, u.time);
    if (locs.fps) gl.uniform1f(locs.fps, u.fps);
    if (locs.offsets) {
      gl.uniform4f(locs.offsets, u.xOffset, u.yOffset, u.timeOffset, u.frameOffset);
    }
    if (locs.exposure) gl.uniform1f(locs.exposure, u.exposure);
    if (locs.gamma) gl.uniform1f(locs.gamma, u.gamma);
    if (locs.viewZoom) gl.uniform1f(locs.viewZoom, u.viewZoom ?? 1.0);
    if (locs.viewCenter) {
      gl.uniform2f(locs.viewCenter, u.viewCenterX ?? 0.0, u.viewCenterY ?? 0.0);
    }
    if (locs.rms) gl.uniform1f(locs.rms, u.rms ?? 0.0);
    if (locs.bass) gl.uniform1f(locs.bass, u.bass ?? 0.0);
    if (locs.mid) gl.uniform1f(locs.mid, u.mid ?? 0.0);
    if (locs.high) gl.uniform1f(locs.high, u.high ?? 0.0);
    if (locs.mx) gl.uniform1f(locs.mx, u.mx ?? 0.0);
    if (locs.my) gl.uniform1f(locs.my, u.my ?? 0.0);
    if (locs.md) gl.uniform1f(locs.md, u.md ?? 0.0);
    if (locs.hasUserTex) gl.uniform1f(locs.hasUserTex, this.hasUserImageFlag ? 1.0 : 0.0);
    if (locs.userTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.hasUserImageFlag ? this.userTex : null);
      gl.uniform1i(locs.userTex, 1);
      gl.activeTexture(gl.TEXTURE0);
    }

    for (let i = 0; i < this.paramNames.length; i++) {
      const loc = locs.params[i];
      if (loc) gl.uniform1f(loc, u.params[this.paramNames[i]] ?? 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    if (usePingPong) {
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fb[writeIdx]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, u.width, u.height, 0, 0, u.width, u.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.fbReadIdx = writeIdx;
    }
  }

  /** Reads rendered pixels back for inspector luminance/color metrics (call throttled). */
  readPixels(width: number, height: number, out: Uint8ClampedArray): boolean {
    const gl = this.gl;
    if (!gl || out.length < width * height * 4) return false;
    const temp = new Uint8Array(out.buffer, out.byteOffset, width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, temp);
    return true;
  }

  dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeFeedbackBuffers();
    if (this.userTex) {
      gl.deleteTexture(this.userTex);
      this.userTex = null;
    }
    this.hasUserImageFlag = false;
    for (const entry of this.programCache.values()) {
      gl.deleteProgram(entry.program);
    }
    this.programCache.clear();
    this.activeProgram = null;
    if (this.vertexShader) {
      gl.deleteShader(this.vertexShader);
      this.vertexShader = null;
    }
    if (this.vao) {
      gl.deleteVertexArray(this.vao);
      this.vao = null;
    }
    this.gl = null;
  }
}
