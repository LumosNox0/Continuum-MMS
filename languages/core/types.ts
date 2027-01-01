export type FbmslVariant = 'msls' | 'mslc';
export type FbmslMediaKind = 'visual' | 'audio' | 'curve' | 'av';
export type FbmslDiagnosticSeverity = 'error' | 'warning' | 'info';

export type FbmslDependencyTag =
  | 'channel-wide'
  | 'pixel-level'
  | 'spatial'
  | 'temporal'
  | 'multi-channel';

export interface FbmslSpan {
  line: number;
  column: number;
  offset: number;
  length: number;
}

export interface FbmslDiagnostic {
  severity: FbmslDiagnosticSeverity;
  code: string;
  message: string;
  line: number;
  column: number;
  variant: FbmslVariant | 'fbmsl';
  stage: 'lexer' | 'parser' | 'structure' | 'semantic' | 'convert' | 'io';
}

export interface FbmslComment {
  kind: 'line' | 'block';
  text: string;
  raw: string;
  span: FbmslSpan;
  section?: 'top' | 'init' | 'dictionary' | 'process' | 'post' | 'render';
}

export interface FbmslColorSpaceSpec {
  id: string;
  label: string;
  defaultChannels: string[];
  hasAlpha: boolean;
  /** Convert normalized components [c0, c1, c2, c3?] to sRGB [r, g, b, a] in [0, 1] */
  toRgba: (c: number[]) => [number, number, number, number];
}

export interface FbmslIdentity {
  colorSpace: string;
  colorSpaceExplicit: boolean;
  fps: number;
  width: number;
  height: number;
  frameOffset: number;
  timeOffset: number;
  xOffset: number;
  yOffset: number;
  duration: number;
  durationExplicit: boolean;
  frameCount: number | null;
  frameCountExplicit: boolean;
  lengthMode: 'duration' | 'frames' | 'default';
  sampleRate: number;
  /** Optional Z/depth axis resolution for 3D volumetric/field programs. */
  depth?: number;
  /** Optional per-axis resolution overrides (also settable inside process block). */
  resX?: number;
  resY?: number;
  resZ?: number;
  resT?: number;
  /** Optional per-axis sample-rate controls (e.g. spatial or temporal sampling density). */
  srX?: number;
  srY?: number;
  srZ?: number;
  srT?: number;
  extra: Record<string, string | number>;
}

export interface FbmslSampleDecl {
  name: string;
  uri: string;
  span: FbmslSpan;
}

export interface FbmslPluginDecl {
  module: string;
  alias?: string;
  symbols?: string[];
  span: FbmslSpan;
}

export interface FbmslChannelBinding {
  /** Zero-based index inside the colour space (e.g. 0=R, 1=G, 2=B) */
  slot: number;
  /** Colour-space canonical component name (e.g. 'R', 'H', 'Y') */
  canonicalName: string;
  /** Active programmer-facing identifier (custom or default) */
  variableName: string;
  isCustomName: boolean;
  span?: FbmslSpan;
}

export interface FbmslParamScale {
  kind: 'linear' | 'log' | 'exp';
  base?: number;
  preset?: string;
}

export interface FbmslParamDecl {
  name: string;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  scale?: FbmslParamScale;
  span: FbmslSpan;
}

export interface FbmslStateDecl {
  name: string;
  initial: FbmslExpr;
  dim: 1 | 2 | 3 | 4;
  span: FbmslSpan;
}

export interface FbmslGlyphDecl {
  char: string;
  operations: FbmslOperation[];
  span: FbmslSpan;
}

export interface FbmslUserDef {
  name: string;
  expr: FbmslExpr;
  span: FbmslSpan;
}

export interface FbmslPaletteStop {
  pos: number;
  r: number;
  g: number;
  b: number;
  span?: FbmslSpan;
}

export interface FbmslPaletteDecl {
  name: string;
  stops: FbmslPaletteStop[];
  span: FbmslSpan;
}

export interface FbmslInitBlock {
  present: boolean;
  identity: FbmslIdentity;
  plugins: FbmslPluginDecl[];
  samples: FbmslSampleDecl[];
  channels: FbmslChannelBinding[];
  variables: FbmslUserDef[];
  params: FbmslParamDecl[];
  palettes?: FbmslPaletteDecl[];
  states?: FbmslStateDecl[];
  glyphs?: FbmslGlyphDecl[];
  rawDirectives: Array<{ key: string; value: string; span: FbmslSpan }>;
  span?: FbmslSpan;
}

export interface FbmslComposeStep {
  /** Leading operator for step >= 1; null for initial seed expression (step 0) */
  op: null | '+' | '-' | '*' | '/' | '%' | '^';
  expr: FbmslExpr;
  span: FbmslSpan;
}

export type FbmslExpr =
  | { type: 'number'; value: number; span: FbmslSpan }
  | { type: 'string'; value: string; span: FbmslSpan }
  | { type: 'ident'; name: string; span: FbmslSpan }
  | { type: 'unary'; op: '-' | '!'; operand: FbmslExpr; span: FbmslSpan }
  | {
      type: 'binary';
      op:
        | '+'
        | '-'
        | '*'
        | '/'
        | '%'
        | '^'
        | '<'
        | '<='
        | '>'
        | '>='
        | '=='
        | '!='
        | '&&'
        | '||';
      left: FbmslExpr;
      right: FbmslExpr;
      span: FbmslSpan;
    }
  | {
      type: 'ternary';
      condition: FbmslExpr;
      consequent: FbmslExpr;
      alternate: FbmslExpr;
      span: FbmslSpan;
    }
  | {
      type: 'call';
      name: string;
      args: FbmslExpr[];
      namedArgs?: Array<{ name: string; value: FbmslExpr }>;
      span: FbmslSpan;
    }
  | { type: 'array'; elements: FbmslExpr[]; span: FbmslSpan }
  | { type: 'index'; target: FbmslExpr; index: FbmslExpr; span: FbmslSpan }
  | { type: 'member'; object: FbmslExpr; property: string; span: FbmslSpan }
  | {
      type: 'compose';
      params: string[];
      steps: FbmslComposeStep[];
      span: FbmslSpan;
    };

export interface FbmslFunctionDecl {
  name: string;
  params: string[];
  body: FbmslExpr;
  /** 'block' = declared in fn/functions sub-block (hoisted); 'inline' = declared in exec stream */
  scope: 'block' | 'inline';
  orderIndex: number;
  span: FbmslSpan;
}

export interface FbmslIfBranch {
  condition: FbmslExpr;
  body: FbmslOperation[];
  span: FbmslSpan;
}

export interface FbmslLoopSpec {
  varName: string;
  start: FbmslExpr;
  end: FbmslExpr;
  step: FbmslExpr | null;
  isCountLoop: boolean;
}

export interface FbmslMaskDecl {
  name: string;
  expr: FbmslExpr;
  orderIndex: number;
  span: FbmslSpan;
}

export interface FbmslKernelDecl {
  name: string;
  expr: FbmslExpr;
  orderIndex: number;
  span: FbmslSpan;
}

export interface FbmslOperation {
  kind: 'channel' | 'variable' | 'output' | 'if' | 'for' | 'break' | 'continue' | 'mask' | 'kernel' | 'next';
  target: string;
  /** Optional explicit coordinate signature e.g. ['x','y','t'] */
  coords: string[];
  expr: FbmslExpr;
  dependencies: FbmslDependencyTag[];
  /** Referenced identifiers for static analysis / optimization planning */
  references: string[];
  orderIndex: number;
  executionStrategy: 'pointwise-simd' | 'stencil-spatial' | 'history-temporal' | 'multi-pass';
  span: FbmslSpan;
  /** Present when kind === 'if' */
  branches?: FbmslIfBranch[];
  elseBody?: FbmslOperation[];
  /** Present when kind === 'for' */
  loop?: FbmslLoopSpec;
  body?: FbmslOperation[];
}

export interface FbmslBufferPass {
  name: string;
  operations: FbmslOperation[];
  span: FbmslSpan;
}

export type FbmslLayerBlendMode =
  | 'normal'
  | 'add'
  | 'screen'
  | 'multiply'
  | 'overlay'
  | 'subtract'
  | 'max'
  | 'min'
  | 'mask';

export interface FbmslObjectDecl {
  name: string;
  /** Optional active time window [start, end] in seconds */
  activeStart?: number;
  activeEnd?: number;
  /** Arbitrary declarative key -> expression properties (pos, radius, color, sdf, freq, etc.) */
  properties: Record<string, FbmslExpr>;
  span: FbmslSpan;
}

export interface FbmslDictionaryBlock {
  present: boolean;
  objects: FbmslObjectDecl[];
  span?: FbmslSpan;
}

export interface FbmslLayerDecl {
  name: string;
  isMask?: boolean;
  blend?: FbmslLayerBlendMode;
  opacity?: FbmslExpr;
  maskExpr?: FbmslExpr;
  resX?: number;
  resY?: number;
  enabled?: boolean;
  audio?: boolean;
  operations: FbmslOperation[];
  span: FbmslSpan;
}

export interface FbmslPostStage {
  kind: 'stage' | 'op' | 'mask' | 'kernel' | 'layer';
  name?: string;
  maskExpr?: FbmslExpr;
  maskMode?: 'blend' | 'isolate';
  /** Optional colour-space channel targets (empty/undefined = all channels) */
  channels?: string[];
  /** Optional process layer names this post stage/block applies to (undefined/empty or ['all'] = global) */
  targetLayers?: string[];
  operations?: FbmslOperation[];
  items?: FbmslPostStage[];
  op?: FbmslOperation;
  mask?: FbmslMaskDecl;
  kernel?: FbmslKernelDecl;
  span: FbmslSpan;
}

export interface FbmslPostBlock {
  present: boolean;
  items: FbmslPostStage[];
  span?: FbmslSpan;
}

export interface FbmslProcessBlock {
  present: boolean;
  functions: FbmslFunctionDecl[];
  buffers?: FbmslBufferPass[];
  masks?: FbmslMaskDecl[];
  layers?: FbmslLayerDecl[];
  operations: FbmslOperation[];
  span?: FbmslSpan;
}

export type FbmslRenderFormat =
  | 'canvas'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'svg'
  | 'mp4'
  | 'webm'
  | 'gif'
  | 'spritesheet'
  | 'glsl'
  | 'wav'
  | 'mp3'
  | 'csv';

export type FbmslVideoCodec = 'h264' | 'hevc' | 'vp9' | 'vp8' | 'av1';

export interface FbmslRenderBlock {
  present: boolean;
  mode: FbmslMediaKind;
  format: FbmslRenderFormat;
  formatExplicit?: boolean;
  filename?: string;
  location?: string;
  codec?: FbmslVideoCodec;
  quality?: 'standard' | 'high' | 'ultra' | number;
  mp3Bitrate?: number;
  supersample?: 1 | 2 | 4;
  scaleFilter?: 'pixelated' | 'standard' | 'high';
  background?: string;
  includeAudio?: boolean;
  postMode?: 'inline' | 'separate' | 'none';
  applyAudioPost?: boolean;
  rangeStart?: number;
  rangeEnd?: number;
  hardwareAcceleration?: 'auto' | 'prefer-hardware' | 'prefer-software';
  spriteFrames?: number;
  /** CSS-shorthand audio visualization layers (e.g. ['spectrogram', 'fft', 'beats'] or ['none']). */
  disp?: string[];
  gamma: number;
  exposure: number;
  clampOutput: boolean;
  /** Optional zero-guard fast-math mode (emits raw GLSL /, pow, sqrt, exp, log, mod). */
  fastMath?: boolean;
  outputTargets: string[];
  options: Record<string, string | number | boolean>;
  span?: FbmslSpan;
}

export interface FbmslProgram {
  schema: 'fbmsl/1';
  variant: FbmslVariant;
  name: string;
  title?: string;
  init: FbmslInitBlock;
  dictionary?: FbmslDictionaryBlock;
  process: FbmslProcessBlock;
  post?: FbmslPostBlock;
  render: FbmslRenderBlock;
  comments: FbmslComment[];
  /** Unsupported constructs preserved rather than silently discarded */
  preservedUnknown: Array<{ section: string; raw: string; span: FbmslSpan }>;
}

export interface FbmslParseResult {
  variant: FbmslVariant;
  program: FbmslProgram | null;
  diagnostics: FbmslDiagnostic[];
  /** Original raw source preserved faithfully */
  rawSource: string;
}

export type MediaDomain = 'field' | 'audio' | 'curve' | 'av';

export interface OptimizationStats {
  beforeNodes: number;
  afterNodes: number;
  beforeOps: number;
  afterOps: number;
  foldedConstants: number;
  algebraicSimplifications: number;
  eliminatedDeadCode: number;
  inlinedCalls: number;
  hoistedInvariants: number;
  cseCount: number;
  staticBindings: number;
  frameUniformBindings: number;
}

export interface CurveStroke {
  id: number;
  points: Float32Array;
  color: [number, number, number];
  width?: number;
  /** Optional per-point RGB triples (length = (points.length / 2) * 3) */
  pointColors?: Float32Array;
}

export interface CompiledExecutor {
  optimization?: OptimizationStats;
  /** True for audio, av, or curve programs that also emit a scalar audio output. */
  hasAudio?: boolean;
  /** True when program declares a post-processing block with visual or audio stages. */
  hasPost?: boolean;
  hasVisualPost?: boolean;
  hasAudioPost?: boolean;
  /** True when curve program emits explicit color/stroke metadata. */
  hasColoredStrokes?: boolean;
  /** True when program declares persistent simulation `state` variables. */
  hasState?: boolean;
  /** True when program reads temporal `history(k)` frames. */
  usesHistory?: boolean;
  /** Reset persistent simulation state & frame history ring buffer. */
  resetState?: () => void;
  /** Read current persistent `state` values packed as vec4 tuples (for GPU uniform upload). */
  getStateValues?: () => Record<string, [number, number, number, number]>;
  /** Advance persistent `state` / `next` transitions by one frame and return updated vec4 values. */
  stepState?: (
    t: number,
    params: Record<string, number>,
    frameIdx?: number
  ) => Record<string, [number, number, number, number]>;
  /** Static determinism & GPU cost analysis report. */
  verifier?: import('./verifier').VerifierReport;
  program: {
    type: 'program';
    name: string;
    domain: MediaDomain;
    title?: string;
    duration?: number;
    params: Array<{
      type: 'param';
      name: string;
      defaultValue: number;
      min: number;
      max: number;
      step: number;
      scale?: FbmslParamScale;
    }>;
    bindings: unknown[];
    output: unknown;
    sourceDialect: FbmslVariant;
  };
  evaluateField: (
    x: number,
    y: number,
    u: number,
    v: number,
    t: number,
    params: Record<string, number>,
    outRgb: Float64Array
  ) => void;
  evaluateAudio: (
    t: number,
    i: number,
    sr: number,
    dur: number,
    params: Record<string, number>
  ) => number;
  evaluateCurve: (
    u: number,
    s: number,
    t: number,
    params: Record<string, number>,
    outXY: Float64Array
  ) => void;
  prepareParams: (params: Record<string, number>) => void;
  renderFieldBuffer: (
    width: number,
    height: number,
    t: number,
    params: Record<string, number>,
    pixels: Uint8ClampedArray,
    options?: { skipPost?: boolean; asciiCellSize?: number }
  ) => void;
  hasStereo?: boolean;
  setUserAudioSample?: (samples: Float32Array | null, sampleRate?: number) => void;
  renderAudioBuffer: (
    sampleCount: number,
    sampleRate: number,
    params: Record<string, number>,
    options?: { skipPost?: boolean }
  ) => Float32Array;
  renderAudioStereoBuffer?: (
    sampleCount: number,
    sampleRate: number,
    params: Record<string, number>,
    options?: { skipPost?: boolean }
  ) => { left: Float32Array; right: Float32Array };
  renderAudioChunk?: (
    offset: number,
    count: number,
    totalSamples: number,
    sampleRate: number,
    params: Record<string, number>,
    out: Float32Array
  ) => void;
  renderAudioStereoChunk?: (
    offset: number,
    count: number,
    totalSamples: number,
    sampleRate: number,
    params: Record<string, number>,
    outLeft: Float32Array,
    outRight: Float32Array
  ) => void;
  applyAudioPost?: (
    drySamples: Float32Array,
    sampleRate: number,
    params: Record<string, number>
  ) => Float32Array;
  applyAudioPostStereo?: (
    left: Float32Array,
    right: Float32Array,
    sampleRate: number,
    params: Record<string, number>
  ) => { left: Float32Array; right: Float32Array };
  renderCurvePoints: (
    sampleCount: number,
    t: number,
    params: Record<string, number>
  ) => Float32Array;
  renderCurveStrokes?: (
    sampleCount: number,
    t: number,
    params: Record<string, number>
  ) => CurveStroke[];
}
