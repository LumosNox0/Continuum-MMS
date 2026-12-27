import { GlslPassSpec, VERTEX_SHADER_SOURCE } from '@languages/core/glslCompiler';
import type { GlslAsciiAtlasSpec, GlslKernelTextureSpec } from '@languages/core/glslPostCompiler';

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
  mvx?: number;
  mvy?: number;
  clickX?: number;
  clickY?: number;
  clickT?: number;
  holdT?: number;
  wheel?: number;
  keyNum?: number;
  skipPost?: boolean;
  states?: Record<string, [number, number, number, number]>;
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
  mvx: WebGLUniformLocation | null;
  mvy: WebGLUniformLocation | null;
  clickX: WebGLUniformLocation | null;
  clickY: WebGLUniformLocation | null;
  clickT: WebGLUniformLocation | null;
  holdT: WebGLUniformLocation | null;
  wheel: WebGLUniformLocation | null;
  keyNum: WebGLUniformLocation | null;
  audioDataTex: WebGLUniformLocation | null;
  audioStftTex: WebGLUniformLocation | null;
  userTex: WebGLUniformLocation | null;
  hasUserTex: WebGLUniformLocation | null;
  postPrev: WebGLUniformLocation | null;
  postOrig: WebGLUniformLocation | null;
  postMasks: (WebGLUniformLocation | null)[];
  postAscii: (WebGLUniformLocation | null)[];
  postKernels: (WebGLUniformLocation | null)[];
  buffers: (WebGLUniformLocation | null)[];
  states: Record<string, WebGLUniformLocation | null>;
  params: (WebGLUniformLocation | null)[];
}

interface BufferPair {
  tex: [WebGLTexture, WebGLTexture];
  fbo: [WebGLFramebuffer, WebGLFramebuffer];
  readIdx: number;
}

interface ActivePass {
  spec: GlslPassSpec;
  cached: CachedProgram;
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
  private stateNames: string[] = [];
  private fbTex: [WebGLTexture | null, WebGLTexture | null] = [null, null];
  private fb: [WebGLFramebuffer | null, WebGLFramebuffer | null] = [null, null];
  private fbWidth = 0;
  private fbHeight = 0;
  private fbReadIdx = 0;
  private activePasses: ActivePass[] | null = null;
  private dryPassIndex = -1;
  private bufTargets = new Map<string, BufferPair>();
  private bufWidth = 0;
  private bufHeight = 0;
  private postColorTex: [WebGLTexture | null, WebGLTexture | null, WebGLTexture | null] = [null, null, null];
  private postColorFbo: [WebGLFramebuffer | null, WebGLFramebuffer | null, WebGLFramebuffer | null] = [null, null, null];
  private postMaskTargets = new Map<string, { tex: WebGLTexture; fbo: WebGLFramebuffer }>();
  private postWidth = 0;
  private postHeight = 0;
  private asciiTextures = new Map<number, WebGLTexture>();
  private kernelTextures = new Map<number, WebGLTexture>();
  private supportsHalfFloat = false;
  private userTex: WebGLTexture | null = null;
  private hasUserImageFlag = false;
  private audioDataTex: WebGLTexture | null = null;
  private audioDataW = 0;
  private audioDataH = 0;
  private audioStftTex: WebGLTexture | null = null;
  private maxTextureSize = 2048;
  private contextLost = false;
  private readonly onContextLost: (e: Event) => void;
  private readonly onContextRestored: () => void;

  constructor(private readonly canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
    this.onContextLost = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestored = () => {
      this.contextLost = false;
      this.initGlState();
    };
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
      canvas.addEventListener('webglcontextlost', this.onContextLost, false);
      canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
      this.initGlState();
    }
  }

  private initGlState(): void {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;
    this.programCache.clear();
    this.activeProgram = null;
    this.activePasses = null;
    this.dryPassIndex = -1;
    this.fb = [null, null];
    this.fbTex = [null, null];
    this.fbWidth = 0;
    this.fbHeight = 0;
    this.fbReadIdx = 0;
    this.bufTargets.clear();
    this.bufWidth = 0;
    this.bufHeight = 0;
    this.postColorFbo = [null, null, null];
    this.postColorTex = [null, null, null];
    this.postMaskTargets.clear();
    this.postWidth = 0;
    this.postHeight = 0;
    this.asciiTextures.clear();
    this.kernelTextures.clear();
    this.userTex = null;
    this.hasUserImageFlag = false;
    this.audioDataTex = null;
    this.audioDataW = 0;
    this.audioDataH = 0;
    this.audioStftTex = null;

    this.vao = gl.createVertexArray();
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    this.vertexShader = vs.shader;
    const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
    const maxRb = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 2048;
    this.maxTextureSize = Math.max(512, Math.min(maxTex, maxRb));
    this.supportsHalfFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));
  }

  isContextLost(): boolean {
    return this.contextLost || !this.gl || this.gl.isContextLost();
  }

  isAvailable(): boolean {
    return this.gl !== null && this.vertexShader !== null && !this.contextLost && !this.gl.isContextLost();
  }

  getMaxTextureSize(): number {
    return this.maxTextureSize;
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

  private disposeNamedBuffers(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const pair of this.bufTargets.values()) {
      for (let i = 0; i < 2; i++) {
        gl.deleteFramebuffer(pair.fbo[i]);
        gl.deleteTexture(pair.tex[i]);
      }
    }
    this.bufTargets.clear();
    this.bufWidth = 0;
    this.bufHeight = 0;
  }

  private ensureNamedBuffers(names: string[], width: number, height: number): boolean {
    const gl = this.gl;
    if (!gl) return false;
    const sizeChanged = this.bufWidth !== width || this.bufHeight !== height;
    const missingAny = names.some((n) => !this.bufTargets.has(n));
    if (!sizeChanged && !missingAny) return true;
    this.disposeNamedBuffers();
    for (const name of names) {
      const texs: WebGLTexture[] = [];
      const fbos: WebGLFramebuffer[] = [];
      for (let i = 0; i < 2; i++) {
        const tex = gl.createTexture();
        const fbo = gl.createFramebuffer();
        if (!tex || !fbo) {
          if (tex) gl.deleteTexture(tex);
          if (fbo) gl.deleteFramebuffer(fbo);
          for (let j = 0; j < texs.length; j++) {
            gl.deleteFramebuffer(fbos[j]);
            gl.deleteTexture(texs[j]);
          }
          this.disposeNamedBuffers();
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
        texs.push(tex);
        fbos.push(fbo);
      }
      this.bufTargets.set(name, {
        tex: [texs[0], texs[1]],
        fbo: [fbos[0], fbos[1]],
        readIdx: 0,
      });
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bufWidth = width;
    this.bufHeight = height;
    return true;
  }

  private disposePostBuffers(): void {
    const gl = this.gl;
    if (!gl) return;
    for (let i = 0; i < 3; i++) {
      if (this.postColorFbo[i]) {
        gl.deleteFramebuffer(this.postColorFbo[i]);
        this.postColorFbo[i] = null;
      }
      if (this.postColorTex[i]) {
        gl.deleteTexture(this.postColorTex[i]);
        this.postColorTex[i] = null;
      }
    }
    for (const pair of this.postMaskTargets.values()) {
      gl.deleteFramebuffer(pair.fbo);
      gl.deleteTexture(pair.tex);
    }
    this.postMaskTargets.clear();
    this.postWidth = 0;
    this.postHeight = 0;
  }

  private ensurePostBuffers(maskNames: string[], width: number, height: number): boolean {
    const gl = this.gl;
    if (!gl) return false;
    const sizeChanged = this.postWidth !== width || this.postHeight !== height;
    const missingMask = maskNames.some((n) => !this.postMaskTargets.has(n));
    const missingColor = !this.postColorTex[0] || !this.postColorTex[1] || !this.postColorTex[2];
    if (!sizeChanged && !missingMask && !missingColor) return true;
    this.disposePostBuffers();

    const makeTarget = (useFloat: boolean): { tex: WebGLTexture; fbo: WebGLFramebuffer } | null => {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) {
        if (tex) gl.deleteTexture(tex);
        if (fbo) gl.deleteFramebuffer(fbo);
        return null;
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (useFloat) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        return null;
      }
      return { tex, fbo };
    };

    let useHalfFloat = this.supportsHalfFloat;
    let c0 = makeTarget(useHalfFloat);
    if (!c0 && useHalfFloat) {
      useHalfFloat = false;
      this.supportsHalfFloat = false;
      c0 = makeTarget(false);
    }
    const c1 = makeTarget(useHalfFloat);
    const c2 = makeTarget(useHalfFloat);
    if (!c0 || !c1 || !c2) {
      if (c0) { gl.deleteFramebuffer(c0.fbo); gl.deleteTexture(c0.tex); }
      if (c1) { gl.deleteFramebuffer(c1.fbo); gl.deleteTexture(c1.tex); }
      if (c2) { gl.deleteFramebuffer(c2.fbo); gl.deleteTexture(c2.tex); }
      return false;
    }
    this.postColorTex = [c0.tex, c1.tex, c2.tex];
    this.postColorFbo = [c0.fbo, c1.fbo, c2.fbo];

    for (const mn of maskNames) {
      const target = makeTarget(false);
      if (!target) {
        this.disposePostBuffers();
        return false;
      }
      this.postMaskTargets.set(mn, target);
    }

    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.postWidth = width;
    this.postHeight = height;
    return true;
  }

  private disposeAsciiTextures(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const tex of this.asciiTextures.values()) gl.deleteTexture(tex);
    this.asciiTextures.clear();
  }

  setAsciiAtlases(atlases: GlslAsciiAtlasSpec[] | undefined): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeAsciiTextures();
    if (!atlases || atlases.length === 0) return;
    for (const atlas of atlases) {
      const tex = gl.createTexture();
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, atlas.width, atlas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.asciiTextures.set(atlas.id, tex);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private disposeKernelTextures(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const tex of this.kernelTextures.values()) gl.deleteTexture(tex);
    this.kernelTextures.clear();
  }

  setKernelTextures(kernels: GlslKernelTextureSpec[] | undefined): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeKernelTextures();
    if (!kernels || kernels.length === 0) return;
    for (const k of kernels) {
      const tex = gl.createTexture();
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, k.width, k.height, 0, gl.RGBA, gl.FLOAT, k.data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.kernelTextures.set(k.id, tex);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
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
    for (const pair of this.bufTargets.values()) {
      for (let i = 0; i < 2; i++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, pair.fbo[i]);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      pair.readIdx = 0;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fbReadIdx = 0;
  }

  setUserImage(source: TexImageSource | null): void {
    const gl = this.gl;
    if (!gl || this.contextLost || gl.isContextLost()) return;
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
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.hasUserImageFlag = false;
      return;
    }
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

  /** Uploads/updates the `width x 2` RGBA32F audio envelope + live slice texture (unit 14). */
  setAudioScopeData(data: Float32Array, width = 512, height = 2): void {
    const gl = this.gl;
    if (!gl || data.length < width * height * 4) return;
    if (!this.audioDataTex) {
      this.audioDataTex = gl.createTexture();
      this.audioDataW = 0;
      this.audioDataH = 0;
    }
    if (!this.audioDataTex) return;
    gl.bindTexture(gl.TEXTURE_2D, this.audioDataTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    if (this.audioDataW !== width || this.audioDataH !== height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data);
      // NEAREST is universally valid for RGBA32F without OES_texture_float_linear
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.audioDataW = width;
      this.audioDataH = height;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, data);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Uploads the precomputed `cols x rows` RGBA8 STFT spectrogram heatmap texture (unit 15). */
  setAudioStftTexture(rgba: Uint8Array, cols: number, rows: number): void {
    const gl = this.gl;
    if (!gl || rgba.length < cols * rows * 4) return;
    if (!this.audioStftTex) {
      this.audioStftTex = gl.createTexture();
    }
    if (!this.audioStftTex) return;
    gl.bindTexture(gl.TEXTURE_2D, this.audioStftTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private compileOrGetProgram(
    fragmentSource: string,
    paramNames: string[],
    usesFeedback: boolean,
    inputBufferCount = 0,
    stateNames: string[] = []
  ): { entry: CachedProgram | null; error?: string; cached?: boolean } {
    const gl = this.gl;
    if (!gl || !this.vertexShader) return { entry: null, error: 'WebGL2 context unavailable.' };

    const key = `${hashShaderSource(fragmentSource)}:${paramNames.length}:${usesFeedback ? 1 : 0}:${inputBufferCount}:${stateNames.join(',')}`;
    const existing = this.programCache.get(key);
    if (existing) {
      existing.lastUsed = ++this.useCounter;
      return { entry: existing, cached: true };
    }

    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!fs.shader) {
      return { entry: null, error: fs.error };
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(fs.shader);
      return { entry: null, error: 'Failed to create WebGL2 program.' };
    }

    gl.attachShader(prog, this.vertexShader);
    gl.attachShader(prog, fs.shader);
    gl.linkProgram(prog);
    gl.deleteShader(fs.shader);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) ?? 'Shader link failed.';
      gl.deleteProgram(prog);
      return { entry: null, error: info };
    }

    const buffers: (WebGLUniformLocation | null)[] = [];
    for (let bi = 0; bi < inputBufferCount; bi++) {
      buffers.push(gl.getUniformLocation(prog, `u_buf_${bi}`));
    }

    const postMasks: (WebGLUniformLocation | null)[] = [];
    for (let mi = 0; mi < 12; mi++) {
      const loc = gl.getUniformLocation(prog, `u_mask_${mi}`);
      if (loc) postMasks[mi] = loc;
    }
    const postAscii: (WebGLUniformLocation | null)[] = [];
    for (let ai = 0; ai < 8; ai++) {
      const loc = gl.getUniformLocation(prog, `u_ascii_${ai}`);
      if (loc) postAscii[ai] = loc;
    }
    const postKernels: (WebGLUniformLocation | null)[] = [];
    for (let ki = 0; ki < 12; ki++) {
      const loc = gl.getUniformLocation(prog, `u_kernel_${ki}`);
      if (loc) postKernels[ki] = loc;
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
        mvx: gl.getUniformLocation(prog, 'u_mvx'),
        mvy: gl.getUniformLocation(prog, 'u_mvy'),
        clickX: gl.getUniformLocation(prog, 'u_click_x'),
        clickY: gl.getUniformLocation(prog, 'u_click_y'),
        clickT: gl.getUniformLocation(prog, 'u_click_t'),
        holdT: gl.getUniformLocation(prog, 'u_hold_t'),
        wheel: gl.getUniformLocation(prog, 'u_wheel'),
        keyNum: gl.getUniformLocation(prog, 'u_key_num'),
        audioDataTex: gl.getUniformLocation(prog, 'u_audioDataTex'),
        audioStftTex: gl.getUniformLocation(prog, 'u_audioStftTex'),
        userTex: gl.getUniformLocation(prog, 'u_userTex'),
        hasUserTex: gl.getUniformLocation(prog, 'u_hasUserTex'),
        postPrev: gl.getUniformLocation(prog, 'u_post_prev'),
        postOrig: gl.getUniformLocation(prog, 'u_post_orig'),
        postMasks,
        postAscii,
        postKernels,
        buffers,
        states: Object.fromEntries(
          stateNames.map((sn) => [
            sn,
            gl.getUniformLocation(prog, `u_state_${sn.replace(/[^a-zA-Z0-9_]/g, '_')}`),
          ])
        ),
        params: paramNames.map((_, idx) => gl.getUniformLocation(prog, `u_p${idx}`)),
      },
      lastUsed: ++this.useCounter,
    };

    if (this.programCache.size >= MAX_CACHED_PROGRAMS) {
      let oldestKey: string | null = null;
      let oldestTick = Infinity;
      for (const [k, v] of this.programCache) {
        const isInUse =
          v === this.activeProgram ||
          Boolean(this.activePasses?.some((p) => p.cached === v));
        if (!isInUse && v.lastUsed < oldestTick) {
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
    return { entry, cached: false };
  }

  setShader(
    fragmentSource: string,
    paramNames: string[],
    usesFeedback = false,
    stateNames: string[] = []
  ): { ok: boolean; error?: string; cached?: boolean } {
    const res = this.compileOrGetProgram(fragmentSource, paramNames, usesFeedback, 0, stateNames);
    if (!res.entry) return { ok: false, error: res.error };
    const switched = this.activeProgram !== res.entry || this.activePasses !== null;
    this.activePasses = null;
    this.activeProgram = res.entry;
    this.paramNames = [...paramNames];
    this.stateNames = [...stateNames];
    if (switched && usesFeedback) this.resetFeedback();
    return { ok: true, cached: res.cached };
  }

  setPasses(
    passes: GlslPassSpec[],
    dryPassIndex = -1,
    asciiAtlases?: GlslAsciiAtlasSpec[],
    kernelTextures?: GlslKernelTextureSpec[],
    stateNames: string[] = []
  ): { ok: boolean; error?: string } {
    const compiled: ActivePass[] = [];
    for (const spec of passes) {
      const res = this.compileOrGetProgram(
        spec.fragmentShader,
        spec.paramNames,
        spec.usesFeedback,
        spec.inputBuffers.length,
        stateNames
      );
      if (!res.entry) {
        return { ok: false, error: `[pass ${spec.name}] ${res.error ?? 'compile error'}` };
      }
      compiled.push({ spec, cached: res.entry });
    }
    this.activePasses = compiled;
    this.dryPassIndex = dryPassIndex;
    this.activeProgram = compiled[compiled.length - 1]?.cached ?? null;
    this.paramNames = [...(passes[passes.length - 1]?.paramNames ?? [])];
    this.stateNames = [...stateNames];
    this.setAsciiAtlases(asciiAtlases);
    this.setKernelTextures(kernelTextures);
    this.resetFeedback();
    return { ok: true };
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

  private bindCommonUniforms(locs: UniformLocations, u: GpuDrawUniforms): void {
    const gl = this.gl!;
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
    if (locs.mvx) gl.uniform1f(locs.mvx, u.mvx ?? 0.0);
    if (locs.mvy) gl.uniform1f(locs.mvy, u.mvy ?? 0.0);
    if (locs.clickX) gl.uniform1f(locs.clickX, u.clickX ?? 0.0);
    if (locs.clickY) gl.uniform1f(locs.clickY, u.clickY ?? 0.0);
    if (locs.clickT) gl.uniform1f(locs.clickT, u.clickT ?? 999.0);
    if (locs.holdT) gl.uniform1f(locs.holdT, u.holdT ?? 0.0);
    if (locs.wheel) gl.uniform1f(locs.wheel, u.wheel ?? 0.0);
    if (locs.keyNum) gl.uniform1f(locs.keyNum, u.keyNum ?? -1.0);
    if (locs.hasUserTex) gl.uniform1f(locs.hasUserTex, this.hasUserImageFlag ? 1.0 : 0.0);
    if (locs.userTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.hasUserImageFlag ? this.userTex : null);
      gl.uniform1i(locs.userTex, 1);
      gl.activeTexture(gl.TEXTURE0);
    }
    if (locs.audioDataTex) {
      gl.activeTexture(gl.TEXTURE14);
      gl.bindTexture(gl.TEXTURE_2D, this.audioDataTex);
      gl.uniform1i(locs.audioDataTex, 14);
      gl.activeTexture(gl.TEXTURE0);
    }
    if (locs.audioStftTex) {
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D, this.audioStftTex);
      gl.uniform1i(locs.audioStftTex, 15);
      gl.activeTexture(gl.TEXTURE0);
    }
    for (let i = 0; i < this.paramNames.length; i++) {
      const loc = locs.params[i];
      if (loc) gl.uniform1f(loc, u.params[this.paramNames[i]] ?? 0);
    }
    if (this.stateNames.length > 0 && u.states) {
      for (const sn of this.stateNames) {
        const loc = locs.states[sn];
        const v = u.states[sn];
        if (loc && v) gl.uniform4f(loc, v[0], v[1], v[2], v[3]);
      }
    }
  }

  hasPostPasses(): boolean {
    return Boolean(this.activePasses?.some((p) => Boolean(p.spec.postMeta?.isPost)));
  }

  private getPostPassPartition(): {
    prePasses: ActivePass[];
    postPasses: ActivePass[];
    maskNames: string[];
  } | null {
    if (!this.activePasses || this.activePasses.length === 0) return null;
    if (!this.activePasses.some((p) => Boolean(p.spec.postMeta?.isPost))) return null;
    const dryIdx =
      this.dryPassIndex >= 0 && this.dryPassIndex < this.activePasses.length
        ? this.dryPassIndex
        : this.activePasses.findIndex((p) => !p.spec.postMeta?.isPost && p.spec.name === 'main');
    const resolvedDryIdx = dryIdx >= 0 ? dryIdx : 0;
    const prePasses = this.activePasses.slice(0, resolvedDryIdx + 1);
    const postPasses = this.activePasses.slice(resolvedDryIdx + 1);
    const maskNames = postPasses
      .filter((p) => p.spec.postMeta?.passKind === 'mask' && p.spec.postMeta.maskName)
      .map((p) => p.spec.postMeta!.maskName!);
    return { prePasses, postPasses, maskNames };
  }

  /**
   * Executes only the pre-passes and dry main pass into postColorFbo[0] so
   * callers can explicitly run post-processing as a separate second phase.
   */
  drawDryToPostFbo(u: GpuDrawUniforms): boolean {
    const gl = this.gl;
    if (!gl || !this.vao || this.contextLost || gl.isContextLost()) return false;
    const part = this.getPostPassPartition();
    if (!part) return false;

    if (this.canvas.width !== u.width || this.canvas.height !== u.height) {
      this.canvas.width = u.width;
      this.canvas.height = u.height;
    }
    const namedBufNames = part.prePasses.slice(0, -1).map((p) => p.spec.name);
    if (namedBufNames.length > 0 && !this.ensureNamedBuffers(namedBufNames, u.width, u.height)) {
      return false;
    }
    if (!this.ensurePostBuffers(part.maskNames, u.width, u.height)) {
      return false;
    }

    const writtenThisFrame = new Set<string>();
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, u.width, u.height);

    for (let pi = 0; pi < part.prePasses.length; pi++) {
      const { spec, cached } = part.prePasses[pi];
      const locs = cached.uniforms;
      const isDryMain = pi === part.prePasses.length - 1;
      gl.useProgram(cached.program);

      const targetPair = !isDryMain ? this.bufTargets.get(spec.name) : undefined;
      const useFb = isDryMain && spec.usesFeedback && this.ensureFeedbackBuffers(u.width, u.height);
      const fbWriteIdx = 1 - this.fbReadIdx;

      if (targetPair) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetPair.fbo[1 - targetPair.readIdx]);
      } else if (useFb) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb[fbWriteIdx]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.fbTex[this.fbReadIdx]);
        if (locs.prevFrame) gl.uniform1i(locs.prevFrame, 0);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.postColorFbo[0]);
      }

      for (let bi = 0; bi < spec.inputBuffers.length; bi++) {
        const bName = spec.inputBuffers[bi];
        const pair = this.bufTargets.get(bName);
        const loc = locs.buffers[bi];
        if (pair && loc) {
          const unit = 2 + bi;
          gl.activeTexture(gl.TEXTURE0 + unit);
          const texIdx = writtenThisFrame.has(bName) ? 1 - pair.readIdx : pair.readIdx;
          gl.bindTexture(gl.TEXTURE_2D, pair.tex[texIdx]);
          gl.uniform1i(loc, unit);
        }
      }
      gl.activeTexture(gl.TEXTURE0);
      this.bindCommonUniforms(locs, u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (targetPair) {
        writtenThisFrame.add(spec.name);
      } else if (useFb) {
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fb[fbWriteIdx]);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.postColorFbo[0]);
        gl.blitFramebuffer(0, 0, u.width, u.height, 0, 0, u.width, u.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this.fbReadIdx = fbWriteIdx;
      }
    }

    gl.bindVertexArray(null);
    for (const bName of writtenThisFrame) {
      const pair = this.bufTargets.get(bName);
      if (pair) pair.readIdx = 1 - pair.readIdx;
    }
    return true;
  }

  /**
   * Executes only the post-processing stack reading from postColorFbo[0] and
   * presenting the final color output to the default canvas framebuffer.
   */
  drawPostFromFbo(u: GpuDrawUniforms): boolean {
    const gl = this.gl;
    if (!gl || !this.vao || this.contextLost || gl.isContextLost()) return false;
    const part = this.getPostPassPartition();
    if (!part || !this.postColorTex[0]) return false;

    const origTex = this.postColorTex[0]!;
    let readSlot = 0;
    let lastColorPassIdx = -1;
    for (let i = 0; i < part.postPasses.length; i++) {
      if (part.postPasses[i].spec.postMeta?.passKind === 'color') lastColorPassIdx = i;
    }
    const maskIndexByName = new Map<string, number>();
    part.maskNames.forEach((mn, idx) => maskIndexByName.set(mn, idx));

    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, u.width, u.height);

    for (let i = 0; i < part.postPasses.length; i++) {
      const { spec, cached } = part.postPasses[i];
      const meta = spec.postMeta!;
      const locs = cached.uniforms;
      gl.useProgram(cached.program);

      let writeSlot = 1;
      if (meta.passKind === 'mask' && meta.maskName) {
        const target = this.postMaskTargets.get(meta.maskName);
        if (!target) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      } else if (i === lastColorPassIdx) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      } else {
        writeSlot = readSlot === 1 ? 2 : 1;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.postColorFbo[writeSlot]);
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.postColorTex[readSlot]);
      if (locs.postPrev) gl.uniform1i(locs.postPrev, 0);

      if (locs.postOrig) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, origTex);
        gl.uniform1i(locs.postOrig, 2);
      }

      let nextUnit = 3;
      for (const mn of meta.inputMasks) {
        const mIdx = maskIndexByName.get(mn);
        const target = this.postMaskTargets.get(mn);
        if (mIdx !== undefined && target && locs.postMasks[mIdx] && nextUnit < 14) {
          gl.activeTexture(gl.TEXTURE0 + nextUnit);
          gl.bindTexture(gl.TEXTURE_2D, target.tex);
          gl.uniform1i(locs.postMasks[mIdx]!, nextUnit);
          nextUnit++;
        }
      }
      for (const aid of meta.asciiAtlasIds) {
        const atex = this.asciiTextures.get(aid);
        if (atex && locs.postAscii[aid] && nextUnit < 14) {
          gl.activeTexture(gl.TEXTURE0 + nextUnit);
          gl.bindTexture(gl.TEXTURE_2D, atex);
          gl.uniform1i(locs.postAscii[aid]!, nextUnit);
          nextUnit++;
        }
      }
      for (const kid of meta.kernelTextureIds ?? []) {
        const ktex = this.kernelTextures.get(kid);
        if (ktex && locs.postKernels[kid] && nextUnit < 14) {
          gl.activeTexture(gl.TEXTURE0 + nextUnit);
          gl.bindTexture(gl.TEXTURE_2D, ktex);
          gl.uniform1i(locs.postKernels[kid]!, nextUnit);
          nextUnit++;
        }
      }
      gl.activeTexture(gl.TEXTURE0);
      this.bindCommonUniforms(locs, u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (meta.passKind === 'color' && i !== lastColorPassIdx) {
        readSlot = writeSlot;
      }
    }
    if (lastColorPassIdx === -1 && this.postColorFbo[0]) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.postColorFbo[0]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, u.width, u.height, 0, 0, u.width, u.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.bindVertexArray(null);
    return true;
  }

  draw(u: GpuDrawUniforms): void {
    const gl = this.gl;
    if (!gl || !this.vao || this.contextLost || gl.isContextLost()) return;

    if (this.canvas.width !== u.width || this.canvas.height !== u.height) {
      this.canvas.width = u.width;
      this.canvas.height = u.height;
    }

    if (this.activePasses && this.activePasses.length > 0) {
      const part = this.getPostPassPartition();
      if (part) {
        if (u.skipPost) {
          const namedBufNames = part.prePasses.slice(0, -1).map((p) => p.spec.name);
          if (namedBufNames.length > 0 && !this.ensureNamedBuffers(namedBufNames, u.width, u.height)) {
            return;
          }
          const writtenThisFrame = new Set<string>();
          gl.bindVertexArray(this.vao);
          gl.viewport(0, 0, u.width, u.height);
          for (let pi = 0; pi < part.prePasses.length; pi++) {
            const { spec, cached } = part.prePasses[pi];
            const locs = cached.uniforms;
            const isDryMain = pi === part.prePasses.length - 1;
            gl.useProgram(cached.program);
            const targetPair = !isDryMain ? this.bufTargets.get(spec.name) : undefined;
            const useFb = isDryMain && spec.usesFeedback && this.ensureFeedbackBuffers(u.width, u.height);
            const fbWriteIdx = 1 - this.fbReadIdx;
            if (targetPair) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, targetPair.fbo[1 - targetPair.readIdx]);
            } else if (useFb) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb[fbWriteIdx]);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, this.fbTex[this.fbReadIdx]);
              if (locs.prevFrame) gl.uniform1i(locs.prevFrame, 0);
            } else {
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            }
            for (let bi = 0; bi < spec.inputBuffers.length; bi++) {
              const bName = spec.inputBuffers[bi];
              const pair = this.bufTargets.get(bName);
              const loc = locs.buffers[bi];
              if (pair && loc) {
                const unit = 2 + bi;
                gl.activeTexture(gl.TEXTURE0 + unit);
                const texIdx = writtenThisFrame.has(bName) ? 1 - pair.readIdx : pair.readIdx;
                gl.bindTexture(gl.TEXTURE_2D, pair.tex[texIdx]);
                gl.uniform1i(loc, unit);
              }
            }
            gl.activeTexture(gl.TEXTURE0);
            this.bindCommonUniforms(locs, u);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            if (targetPair) {
              writtenThisFrame.add(spec.name);
            } else if (useFb) {
              gl.bindTexture(gl.TEXTURE_2D, null);
              gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fb[fbWriteIdx]);
              gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
              gl.blitFramebuffer(0, 0, u.width, u.height, 0, 0, u.width, u.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              this.fbReadIdx = fbWriteIdx;
            }
          }
          gl.bindVertexArray(null);
          for (const bName of writtenThisFrame) {
            const pair = this.bufTargets.get(bName);
            if (pair) pair.readIdx = 1 - pair.readIdx;
          }
          return;
        }
        if (this.drawDryToPostFbo(u)) {
          this.drawPostFromFbo(u);
        }
        return;
      }

      const bufNames = this.activePasses.filter((p) => !p.spec.isMain).map((p) => p.spec.name);
      if (bufNames.length > 0 && !this.ensureNamedBuffers(bufNames, u.width, u.height)) {
        return;
      }
      const writtenThisFrame = new Set<string>();
      gl.bindVertexArray(this.vao);
      gl.viewport(0, 0, u.width, u.height);

      for (const pass of this.activePasses) {
        const { spec, cached } = pass;
        const locs = cached.uniforms;
        gl.useProgram(cached.program);

        const isMain = spec.isMain;
        const targetPair = !isMain ? this.bufTargets.get(spec.name) : undefined;
        const useMainPingPong = isMain && spec.usesFeedback && this.ensureFeedbackBuffers(u.width, u.height);
        const mainWriteIdx = 1 - this.fbReadIdx;

        if (targetPair) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, targetPair.fbo[1 - targetPair.readIdx]);
        } else if (useMainPingPong) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb[mainWriteIdx]);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.fbTex[this.fbReadIdx]);
          if (locs.prevFrame) gl.uniform1i(locs.prevFrame, 0);
        } else {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }

        // Bind input named buffers to TEXTURE2+
        for (let bi = 0; bi < spec.inputBuffers.length; bi++) {
          const bName = spec.inputBuffers[bi];
          const pair = this.bufTargets.get(bName);
          const loc = locs.buffers[bi];
          if (pair && loc) {
            const unit = 2 + bi;
            gl.activeTexture(gl.TEXTURE0 + unit);
            const texIdx = writtenThisFrame.has(bName) ? 1 - pair.readIdx : pair.readIdx;
            gl.bindTexture(gl.TEXTURE_2D, pair.tex[texIdx]);
            gl.uniform1i(loc, unit);
          }
        }
        gl.activeTexture(gl.TEXTURE0);
        this.bindCommonUniforms(locs, u);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        if (targetPair) {
          writtenThisFrame.add(spec.name);
        } else if (useMainPingPong) {
          gl.bindTexture(gl.TEXTURE_2D, null);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fb[mainWriteIdx]);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
          gl.blitFramebuffer(0, 0, u.width, u.height, 0, 0, u.width, u.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          this.fbReadIdx = mainWriteIdx;
        }
      }

      gl.bindVertexArray(null);
      for (const bName of writtenThisFrame) {
        const pair = this.bufTargets.get(bName);
        if (pair) pair.readIdx = 1 - pair.readIdx;
      }
      return;
    }

    const active = this.activeProgram;
    if (!active) return;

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
    this.bindCommonUniforms(locs, u);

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
    if (!gl || this.contextLost || gl.isContextLost() || out.length < width * height * 4) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const temp = new Uint8Array(out.buffer, out.byteOffset, width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, temp);
    return true;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    const gl = this.gl;
    if (!gl) return;
    this.disposeFeedbackBuffers();
    this.disposeNamedBuffers();
    this.disposePostBuffers();
    this.disposeAsciiTextures();
    this.disposeKernelTextures();
    this.activePasses = null;
    this.dryPassIndex = -1;
    if (this.userTex) {
      gl.deleteTexture(this.userTex);
      this.userTex = null;
    }
    this.hasUserImageFlag = false;
    if (this.audioDataTex) {
      gl.deleteTexture(this.audioDataTex);
      this.audioDataTex = null;
    }
    this.audioDataW = 0;
    this.audioDataH = 0;
    if (this.audioStftTex) {
      gl.deleteTexture(this.audioStftTex);
      this.audioStftTex = null;
    }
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
