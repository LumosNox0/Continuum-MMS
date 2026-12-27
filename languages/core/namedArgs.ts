import { FbmslExpr, FbmslProgram } from './types';

/**
 * Optional named-argument signature table for multi-argument FBMSL functions.
 * Positional calls never pay any syntax or runtime overhead; named args are
 * resolved strictly at compile/parse time into positional `args` arrays.
 */
export interface NamedArgSpec {
  names: string[];
  defaults?: Record<string, number | string>;
}

export const BUILTIN_ARG_SPECS: Record<string, NamedArgSpec> = {
  // Shaping & math
  clamp: { names: ['x', 'lo', 'hi'], defaults: { lo: 0, hi: 1 } },
  mix: { names: ['a', 'b', 't'], defaults: { t: 0.5 } },
  lerp: { names: ['a', 'b', 't'], defaults: { t: 0.5 } },
  smoothstep: { names: ['edge0', 'edge1', 'x'] },
  remap: { names: ['x', 'in_min', 'in_max', 'out_min', 'out_max'], defaults: { out_min: 0, out_max: 1 } },
  env: { names: ['t', 'attack', 'decay', 'sustain', 'release', 'dur'], defaults: { attack: 0.01, decay: 0.15, sustain: 0.7, release: 0.25, dur: 1.0 } },
  env_ar: { names: ['t', 'attack', 'release'], defaults: { attack: 0.01, release: 0.3 } },
  fm_osc: { names: ['t', 'fc', 'fm', 'idx'], defaults: { idx: 1.0 } },
  fof: { names: ['tau', 'freq', 'bw', 'att'], defaults: { att: 0.002 } },
  formant_bank: {
    names: ['phase', 'f0', 'f1', 'f2', 'f3', 'bw1', 'bw2', 'bw3', 'a1', 'a2', 'a3', 'attScale'],
    defaults: { bw1: 80, bw2: 110, bw3: 140, a1: 1, a2: 0.6, a3: 0.35, attScale: 1 },
  },
  band_noise: { names: ['t', 'freq', 'bw'], defaults: { bw: 200 } },
  fbm: { names: ['x', 'y', 'octaves'], defaults: { octaves: 4 } },
  // Post-processing visual
  convolve: { names: ['src', 'kernel', 'edge'], defaults: { edge: 'clamp' } },
  convolve_x: { names: ['src', 'kernel', 'edge'], defaults: { edge: 'clamp' } },
  convolve_y: { names: ['src', 'kernel', 'edge'], defaults: { edge: 'clamp' } },
  convolve_luma: { names: ['src', 'kernel', 'edge'], defaults: { edge: 'clamp' } },
  blur: { names: ['src', 'radius', 'sigma'], defaults: { radius: 2, sigma: 1.2 } },
  motion_blur: { names: ['src', 'length', 'angle'], defaults: { length: 5, angle: 0 } },
  dilate: { names: ['src', 'radius'], defaults: { radius: 1 } },
  erode: { names: ['src', 'radius'], defaults: { radius: 1 } },
  median: { names: ['src', 'radius'], defaults: { radius: 1 } },
  bilateral: { names: ['src', 'radius', 'sigmaSpace', 'sigmaColor'], defaults: { radius: 2, sigmaSpace: 2.0, sigmaColor: 0.15 } },
  chroma_ab: { names: ['src', 'amount', 'angle'], defaults: { amount: 0.004, angle: 0 } },
  dither: { names: ['src', 'levels', 'strength'], defaults: { levels: 4, strength: 1.0 } },
  blue_dither: { names: ['src', 'levels', 'strength'], defaults: { levels: 4, strength: 1.0 } },
  grad_map: { names: ['src', 'c0', 'c1', 'c2', 'c3'] },
  lut: { names: ['src', 'c0', 'c1', 'c2', 'c3'] },
  ascii_mask: { names: ['ramp', 'value', 'size', 'invert'], defaults: { size: 8, invert: 0 } },
  ascii_mask_at: { names: ['ramp', 'value', 'size', 'u', 'v', 'invert'], defaults: { size: 8, invert: 0 } },
  k_gauss: { names: ['radius', 'sigma'], defaults: { radius: 2, sigma: 1.2 } },
  k_gauss2d: { names: ['radius', 'sigma'], defaults: { radius: 2, sigma: 1.2 } },
  k_motion: { names: ['length', 'angle'], defaults: { length: 5, angle: 0 } },
  k_sharpen: { names: ['amount'], defaults: { amount: 1.0 } },
  // Post-processing audio
  convolve_audio: { names: ['sig', 'kernel'] },
  lowpass: { names: ['sig', 'cutoffHz'], defaults: { cutoffHz: 2200 } },
  highpass: { names: ['sig', 'cutoffHz'], defaults: { cutoffHz: 120 } },
  bandpass: { names: ['sig', 'centerHz', 'q'], defaults: { centerHz: 900, q: 1.4 } },
  delay_echo: { names: ['sig', 'delaySec', 'feedback', 'mix'], defaults: { delaySec: 0.22, feedback: 0.42, mix: 0.35 } },
  delay_wrap: { names: ['sig', 'delaySec', 'feedback', 'mix'], defaults: { delaySec: 0.25, feedback: 0.42, mix: 0.35 } },
  delay_sync: { names: ['sig', 'division', 'bpm', 'feedback', 'mix', 'wrap'], defaults: { division: '1/8d', bpm: 120, feedback: 0.42, mix: 0.35, wrap: 1 } },
  ping_pong: { names: ['sig', 'delaySec', 'feedback', 'mix', 'wrap'], defaults: { delaySec: 0.25, feedback: 0.48, mix: 0.36, wrap: 1 } },
  reverb: { names: ['sig', 'roomSize', 'damping', 'mix', 'wrap'], defaults: { roomSize: 0.72, damping: 0.35, mix: 0.28, wrap: 1 } },
  chorus: { names: ['sig', 'rateHz', 'depthMs', 'mix'], defaults: { rateHz: 0.85, depthMs: 4.5, mix: 0.42 } },
  flanger: { names: ['sig', 'rateHz', 'depthMs', 'feedback', 'mix'], defaults: { rateHz: 0.35, depthMs: 2.8, feedback: 0.45, mix: 0.45 } },
  phaser: { names: ['sig', 'rateHz', 'feedback', 'mix'], defaults: { rateHz: 0.45, feedback: 0.5, mix: 0.48 } },
  sidechain: { names: ['sig', 'bpm', 'depth', 'releaseMs'], defaults: { bpm: 128, depth: 0.65, releaseMs: 220 } },
  stereo_width: { names: ['sig', 'width'], defaults: { width: 1.35 } },
  ladder_lp: { names: ['sig', 'cutoffHz', 'resonance', 'modHz', 'modDepth'], defaults: { cutoffHz: 900, resonance: 0.55, modHz: 0, modDepth: 0 } },
  svf_lp: { names: ['sig', 'cutoffHz', 'q', 'modHz', 'modDepth'], defaults: { cutoffHz: 1600, q: 2.0, modHz: 0, modDepth: 0 } },
  seam_crossfade: { names: ['sig', 'fadeMs'], defaults: { fadeMs: 18 } },
  saturate: { names: ['sig', 'drive'], defaults: { drive: 1.6 } },
  limiter: { names: ['sig', 'ceiling'], defaults: { ceiling: 0.92 } },
  acid_saw: { names: ['phase', 'cutoff', 'res'], defaults: { cutoff: 0.45, res: 0.65 } },
  karplus: { names: ['tau', 'freq', 'damping', 'brightness'], defaults: { damping: 0.55, brightness: 0.7 } },
  section_at: { names: ['t', 'bpm', 'barsPerSection'], defaults: { bpm: 120, barsPerSection: 4 } },
  scale_note: { names: ['scale', 'degree', 'rootMidi'], defaults: { rootMidi: 60 } },
  chord_hz: { names: ['chord', 'voiceIdx', 'rootMidi'], defaults: { rootMidi: 60 } },
  sample_audio: { names: ['t', 'pitch', 'loop'], defaults: { pitch: 1, loop: 1 } },
  pan: { names: ['sig', 'pos'], defaults: { pos: 0 } },
  stereo: { names: ['left', 'right'] },
  // Optics / physical transport
  spectrum: { names: ['nm'] },
  thin_film: { names: ['thickness', 'cosTheta', 'ior'], defaults: { ior: 1.38 } },
  fresnel: { names: ['cosTheta', 'f0'], defaults: { f0: 0.04 } },
  caustics: { names: ['x', 'y', 't', 'scale'], defaults: { scale: 2.0 } },
  dispersion: { names: ['src', 'amount', 'angle'], defaults: { amount: 0.008, angle: 0 } },
  refract_post: { names: ['src', 'height', 'strength'], defaults: { strength: 0.03 } },
  bokeh: { names: ['src', 'radius', 'blades'], defaults: { radius: 4, blades: 6 } },
  halftone_cmyk: { names: ['src', 'cell', 'angle'], defaults: { cell: 8, angle: 0 } },
  // Cross-domain / audio-is-geometry
  sonify: { names: ['src', 'row'], defaults: { row: 0.5 } },
  sonify_col: { names: ['src', 'col'], defaults: { col: 0.5 } },
  wavetable: { names: ['src', 'phase', 'row'], defaults: { row: 0.5 } },
  // History / optical flow
  history: { names: ['k', 'x', 'y'], defaults: { k: 1 } },
  history_uv: { names: ['k', 'u', 'v'], defaults: { k: 1 } },
  flow_warp: { names: ['u', 'v', 'strength'], defaults: { strength: 1.0 } },
  // Patterns
  pat: { names: ['pattern', 't', 'bpm', 'decay'], defaults: { bpm: 120, decay: 10.0 } },
  pat_gate: { names: ['pattern', 't', 'bpm'], defaults: { bpm: 120 } },
  pat_note: { names: ['pattern', 't', 'bpm'], defaults: { bpm: 120 } },
  pat_vel: { names: ['pattern', 't', 'bpm'], defaults: { bpm: 120 } },
  // SDF / audio view
  audio_view: { names: ['u', 'v', 'style'], defaults: { style: 0 } },
  smin: { names: ['a', 'b', 'k'], defaults: { k: 0.1 } },
  smax: { names: ['a', 'b', 'k'], defaults: { k: 0.1 } },
  s_sub: { names: ['d1', 'd2', 'k'], defaults: { k: 0.1 } },
};

export interface NamedArgError {
  message: string;
}

export function resolveNamedCallArgs(
  fnName: string,
  positionalArgs: FbmslExpr[],
  namedArgs: Array<{ name: string; value: FbmslExpr }>,
  userParamNames?: string[],
  span?: FbmslExpr['span']
): { args: FbmslExpr[]; error?: NamedArgError } {
  if (namedArgs.length === 0) return { args: positionalArgs };

  const spec: NamedArgSpec | undefined = userParamNames
    ? { names: userParamNames }
    : BUILTIN_ARG_SPECS[fnName];

  if (!spec) {
    return {
      args: [...positionalArgs, ...namedArgs.map((n) => n.value)],
      error: { message: `Function '${fnName}' does not define named parameter signatures.` },
    };
  }

  const out: Array<FbmslExpr | undefined> = [...positionalArgs];
  let maxIndex = out.length - 1;

  for (const na of namedArgs) {
    const idx = spec.names.indexOf(na.name);
    if (idx < 0) {
      return {
        args: [...positionalArgs, ...namedArgs.map((n) => n.value)],
        error: {
          message: `Unknown named argument '${na.name}' for '${fnName}'. Valid: ${spec.names.join(', ')}.`,
        },
      };
    }
    out[idx] = na.value;
    if (idx > maxIndex) maxIndex = idx;
  }

  const fallbackSpan = span ?? { line: 1, column: 1, offset: 0, length: 0 };
  const resolved: FbmslExpr[] = [];
  for (let i = 0; i <= maxIndex; i++) {
    const existing = out[i];
    if (existing) {
      resolved.push(existing);
      continue;
    }
    const pName = spec.names[i];
    const def = spec.defaults?.[pName];
    if (typeof def === 'string') {
      resolved.push({ type: 'string', value: def, span: fallbackSpan });
    } else if (typeof def === 'number') {
      resolved.push({ type: 'number', value: def, span: fallbackSpan });
    } else {
      resolved.push({ type: 'number', value: 0, span: fallbackSpan });
    }
  }
  return { args: resolved };
}

/**
 * Resolves any deferred `namedArgs` on user-defined function calls across an entire program.
 */
export function resolveNamedArgsInProgram(program: FbmslProgram): void {
  const userFnParams = new Map<string, string[]>();
  for (const fn of program.process.functions) {
    userFnParams.set(fn.name, fn.params);
  }

  const visitExpr = (expr: FbmslExpr): FbmslExpr => {
    switch (expr.type) {
      case 'number':
      case 'string':
      case 'ident':
        return expr;
      case 'unary':
        return { ...expr, operand: visitExpr(expr.operand) };
      case 'binary':
        return { ...expr, left: visitExpr(expr.left), right: visitExpr(expr.right) };
      case 'ternary':
        return {
          ...expr,
          condition: visitExpr(expr.condition),
          consequent: visitExpr(expr.consequent),
          alternate: visitExpr(expr.alternate),
        };
      case 'array':
        return { ...expr, elements: expr.elements.map(visitExpr) };
      case 'index':
        return { ...expr, target: visitExpr(expr.target), index: visitExpr(expr.index) };
      case 'member':
        return { ...expr, object: visitExpr(expr.object) };
      case 'compose':
        return {
          ...expr,
          steps: expr.steps.map((s) => ({ ...s, expr: visitExpr(s.expr) })),
        };
      case 'call': {
        const args = expr.args.map(visitExpr);
        const named = expr.namedArgs?.map((n) => ({ name: n.name, value: visitExpr(n.value) }));
        if (!named || named.length === 0) {
          return { ...expr, args };
        }
        const res = resolveNamedCallArgs(expr.name, args, named, userFnParams.get(expr.name), expr.span);
        return { type: 'call', name: expr.name, args: res.args, span: expr.span };
      }
    }
  };

  const visitOp = (op: FbmslProgram['process']['operations'][number]) => {
    op.expr = visitExpr(op.expr);
    if (op.branches) {
      for (const b of op.branches) {
        b.condition = visitExpr(b.condition);
        b.body.forEach(visitOp);
      }
    }
    if (op.elseBody) op.elseBody.forEach(visitOp);
    if (op.loop) {
      op.loop.start = visitExpr(op.loop.start);
      op.loop.end = visitExpr(op.loop.end);
      if (op.loop.step) op.loop.step = visitExpr(op.loop.step);
    }
    if (op.body) op.body.forEach(visitOp);
  };

  for (const fn of program.process.functions) fn.body = visitExpr(fn.body);
  for (const buf of program.process.buffers ?? []) buf.operations.forEach(visitOp);
  for (const m of program.process.masks ?? []) m.expr = visitExpr(m.expr);
  for (const s of program.init.states ?? []) s.initial = visitExpr(s.initial);
  program.process.operations.forEach(visitOp);
  if (program.post) {
    for (const item of program.post.items) {
      if (item.mask) item.mask.expr = visitExpr(item.mask.expr);
      if (item.kernel) item.kernel.expr = visitExpr(item.kernel.expr);
      if (item.maskExpr) item.maskExpr = visitExpr(item.maskExpr);
      if (item.op) visitOp(item.op);
      if (item.operations) item.operations.forEach(visitOp);
    }
  }
}
