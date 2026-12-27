import { FbmslExpr, FbmslOperation, FbmslProgram } from './types';

/**
 * First-class algebraic determinism & cost verifier for FBMSL programs.
 * Checks:
 * - NaN / division / domain risks (div, sqrt, log, tan, pow)
 * - Loop seamlessness across `duration`
 * - Per-pixel ALU instruction & texture/post tap cost estimate
 * - Actionable auto-optimization hints (cell-rate ASCII, separable kernels, const kernels)
 */
export interface VerifierFinding {
  severity: 'info' | 'warning';
  code: string;
  message: string;
  suggestion?: string;
}

export interface AudioLoopInfo {
  bpm: number;
  bars: number;
  exactDuration: number;
  isBarAligned: boolean;
}

export interface VerifierReport {
  loopStatus: 'static' | 'seamless' | 'non-seamless';
  estimatedAluOps: number;
  estimatedTextureTaps: number;
  estimatedLoopMaxIters: number;
  costTier: 'Light' | 'Moderate' | 'Heavy' | 'Very Heavy';
  findings: VerifierFinding[];
  audioLoopInfo?: AudioLoopInfo;
}

export function analyzeDeterminismAndCost(program: FbmslProgram): VerifierReport {
  const findings: VerifierFinding[] = [];
  const seenCodes = new Set<string>();
  const addFinding = (f: VerifierFinding) => {
    const key = `${f.code}:${f.message}`;
    if (!seenCodes.has(key)) {
      seenCodes.add(key);
      findings.push(f);
    }
  };

  let aluOps = 0;
  let texTaps = 0;
  let loopMaxIters = 0;
  let usesTime = false;
  let usesAscii = false;
  let usesTimeLoopSafe = false;
  let unsafeTimeLinear = false;

  const isConst = (e: FbmslExpr): boolean => e.type === 'number';
  const isKnownPositive = (e: FbmslExpr): boolean => {
    if (e.type === 'number') return e.value > 0;
    if (e.type === 'call' && (e.name === 'abs' || e.name === 'exp' || e.name === 'hypot' || e.name === 'len2' || e.name === 'len3')) {
      return true;
    }
    if (e.type === 'call' && e.name === 'max' && e.args.some((a) => a.type === 'number' && a.value > 0)) {
      return true;
    }
    if (e.type === 'binary' && e.op === '+' && ((e.left.type === 'number' && e.left.value > 0) || (e.right.type === 'number' && e.right.value > 0))) {
      return true;
    }
    return false;
  };

  const inspectExpr = (e: FbmslExpr, depth = 0, weight = 1) => {
    if (depth > 40) return;
    switch (e.type) {
      case 'number':
      case 'string':
        break;
      case 'ident':
        if (e.name === 't' || e.name === 'time' || e.name === 'frame') {
          usesTime = true;
          unsafeTimeLinear = true;
        }
        break;
      case 'unary':
        aluOps += weight;
        inspectExpr(e.operand, depth + 1, weight);
        break;
      case 'binary':
        aluOps += weight;
        if (e.op === '/') {
          if (e.right.type === 'number' && e.right.value === 0) {
            addFinding({
              severity: 'warning',
              code: 'VERIFY_DIV_ZERO',
              message: 'Literal division by zero detected (may yield NaN/Inf).',
              suggestion: 'Guard the denominator with max(abs(d), 1e-4).',
            });
          } else if (!isKnownPositive(e.right) && e.right.type !== 'number') {
            addFinding({
              severity: 'warning',
              code: 'VERIFY_DIV_RISK',
              message: 'Unprotected division by a dynamic expression.',
              suggestion: 'Use max(d, 1e-4) or check abs(d) > 1e-4 to guarantee NaN-free output.',
            });
          }
        }
        if (e.op === '^' && e.left.type === 'number' && e.left.value < 0 && e.right.type !== 'number') {
          addFinding({
            severity: 'warning',
            code: 'VERIFY_POW_DOMAIN',
            message: 'Exponentiation with a negative base and dynamic exponent can produce NaN.',
            suggestion: 'Wrap base in abs() before applying fractional power.',
          });
        }
        if (e.op === '*' && ((e.left.type === 'ident' && e.left.name === 't') || (e.right.type === 'ident' && e.right.name === 't'))) {
          usesTime = true;
        }
        inspectExpr(e.left, depth + 1, weight);
        inspectExpr(e.right, depth + 1, weight);
        break;
      case 'ternary':
        aluOps += 2 * weight;
        inspectExpr(e.condition, depth + 1, weight);
        inspectExpr(e.consequent, depth + 1, weight);
        inspectExpr(e.alternate, depth + 1, weight);
        break;
      case 'array':
        e.elements.forEach((el) => inspectExpr(el, depth + 1, weight));
        break;
      case 'index':
        aluOps += weight;
        inspectExpr(e.target, depth + 1, weight);
        inspectExpr(e.index, depth + 1, weight);
        break;
      case 'member':
        inspectExpr(e.object, depth + 1, weight);
        break;
      case 'compose':
        e.steps.forEach((s) => inspectExpr(s.expr, depth + 1, weight));
        break;
      case 'call': {
        const nm = e.name;
        if (nm === 'sin' || nm === 'cos' || nm === 'tan' || nm === 'exp' || nm === 'log' || nm === 'sqrt' || nm === 'pow' || nm === 'atan2' || nm === 'tanh') {
          aluOps += 4 * weight;
        } else if (nm === 'fbm') {
          const oct = e.args[2] && e.args[2].type === 'number' ? Math.max(1, Math.min(8, e.args[2].value)) : 4;
          aluOps += 24 * oct * weight;
        } else if (nm === 'noise' || nm === 'perlin' || nm === 'snoise') {
          aluOps += 20 * weight;
        } else if (nm === 'convolve' || nm === 'convolve_luma') {
          texTaps += 25 * weight;
        } else if (nm === 'convolve_x' || nm === 'convolve_y') {
          texTaps += 7 * weight;
        } else if (nm === 'blur' || nm === 'motion_blur' || nm === 'dilate' || nm === 'erode') {
          const rad = e.args[1] && e.args[1].type === 'number' ? Math.max(1, Math.min(12, e.args[1].value)) : 3;
          texTaps += Math.round(rad * 2 + 1) * 2 * weight;
        } else if (nm === 'median') {
          const rad = e.args[1] && e.args[1].type === 'number' ? Math.round(e.args[1].value) : 1;
          texTaps += (rad >= 2 ? 25 : 9) * weight;
        } else if (nm === 'bilateral' || nm === 'bokeh') {
          texTaps += 25 * weight;
        } else if (nm === 'dispersion') {
          texTaps += 5 * weight;
        } else if (nm === 'refract_post' || nm === 'chroma_ab') {
          texTaps += 4 * weight;
        } else if (nm === 'sample_img' || nm === 'sample_buf' || nm === 'sample_buf_uv' || nm === 'prev_frame' || nm === 'prev_frame_uv' || nm === 'history' || nm === 'history_uv') {
          texTaps += weight;
        } else if (nm === 'ascii_mask' || nm === 'ascii_mask_at') {
          usesAscii = true;
          texTaps += weight;
        } else if (nm === 'k_gauss2d' && e.args[0] && e.args[0].type === 'number' && e.args[0].value >= 3) {
          addFinding({
            severity: 'info',
            code: 'VERIFY_SEPARABLE_KERNEL',
            message: `Large 2D Gaussian kernel (radius ${e.args[0].value}) detected.`,
            suggestion: 'Use separable 1D k_gauss() or blur() to cut taps from (2r+1)² to 2×(2r+1).',
          });
        } else {
          aluOps += 2 * weight;
        }

        // Domain risk checks
        if (nm === 'sqrt' && e.args[0] && !isKnownPositive(e.args[0]) && !isConst(e.args[0])) {
          addFinding({
            severity: 'warning',
            code: 'VERIFY_SQRT_DOMAIN',
            message: 'sqrt() argument is not statically proven non-negative.',
            suggestion: 'Guard with sqrt(max(v, 0.0)).',
          });
        }
        if ((nm === 'log' || nm === 'log10' || nm === 'log2') && e.args[0] && !isKnownPositive(e.args[0]) && !isConst(e.args[0])) {
          addFinding({
            severity: 'warning',
            code: 'VERIFY_LOG_DOMAIN',
            message: `${nm}() argument is not statically proven positive.`,
            suggestion: `Guard with ${nm}(max(v, 1e-6)).`,
          });
        }
        if (nm === 'tan') {
          addFinding({
            severity: 'info',
            code: 'VERIFY_TAN_POLE',
            message: 'tan() has vertical asymptotes near odd multiples of PI/2.',
            suggestion: 'Clamp output if used directly for brightness or displacement.',
          });
        }

        // Seamlessness heuristic (handles both sin(t * TAU) and sin(r * 10 - t * TAU))
        if (nm === 'sin' || nm === 'cos') {
          const arg = e.args[0];
          if (arg) {
            const rawStr = JSON.stringify(arg);
            if ((rawStr.includes('"TAU"') || rawStr.includes('"PI"')) && (rawStr.includes('"t"') || rawStr.includes('"time"'))) {
              usesTimeLoopSafe = true;
            }
          }
        }
        if (nm === 'fract' || nm === 'mod') {
          usesTimeLoopSafe = true;
        }

        e.args.forEach((a) => inspectExpr(a, depth + 1, weight));
        break;
      }
    }
  };

  const inspectOp = (op: FbmslOperation, weight = 1) => {
    inspectExpr(op.expr, 0, weight);
    if (op.branches) {
      for (const b of op.branches) {
        inspectExpr(b.condition, 0, weight);
        b.body.forEach((sub) => inspectOp(sub, weight));
      }
    }
    if (op.elseBody) op.elseBody.forEach((sub) => inspectOp(sub, weight));
    if (op.loop) {
      let iters = 16;
      if (op.loop.start.type === 'number' && op.loop.end.type === 'number') {
        const stepVal = op.loop.step && op.loop.step.type === 'number' && op.loop.step.value !== 0 ? Math.abs(op.loop.step.value) : 1;
        iters = Math.min(256, Math.max(1, Math.ceil(Math.abs(op.loop.end.value - op.loop.start.value) / stepVal) + 1));
      }
      loopMaxIters = Math.max(loopMaxIters, iters);
      op.body?.forEach((sub) => inspectOp(sub, weight * Math.min(iters, 32)));
    }
  };

  for (const fn of program.process.functions) inspectExpr(fn.body, 0, 1);
  for (const buf of program.process.buffers ?? []) buf.operations.forEach((op) => inspectOp(op, 1));
  for (const m of program.process.masks ?? []) inspectExpr(m.expr, 0, 1);
  program.process.operations.forEach((op) => inspectOp(op, 1));
  if (program.post) {
    for (const item of program.post.items) {
      if (item.mask) inspectExpr(item.mask.expr, 0, 1);
      if (item.maskExpr) inspectExpr(item.maskExpr, 0, 1);
      if (item.op) inspectOp(item.op, 1);
      if (item.operations) item.operations.forEach((op) => inspectOp(op, 1));
    }
  }

  if (usesAscii && aluOps >= 40) {
    addFinding({
      severity: 'info',
      code: 'VERIFY_ASCII_CELL_RATE',
      message: 'Heavy per-pixel synthesis feeds an ASCII mask.',
      suggestion: 'Snap coordinates to cell centres (or use asciiCellSize) so @process evaluates once per glyph cell.',
    });
  }

  const loopStatus: VerifierReport['loopStatus'] = !usesTime
    ? 'static'
    : usesTimeLoopSafe && program.init.identity.duration > 0
    ? 'seamless'
    : unsafeTimeLinear
    ? 'non-seamless'
    : 'static';

  const totalScore = aluOps + texTaps * 3;
  const costTier: VerifierReport['costTier'] =
    totalScore < 60
      ? 'Light'
      : totalScore < 220
      ? 'Moderate'
      : totalScore < 800
      ? 'Heavy'
      : 'Very Heavy';

  // Audio seamless-loop static checks (bar alignment, raw-t phase drift, unwrapped post delay)
  let audioLoopInfo: AudioLoopInfo | undefined;
  const isAudioProgram = program.render.mode === 'audio' || program.render.mode === 'av';
  const bpmParam = program.init.params.find((p) => p.name.toLowerCase() === 'bpm' || p.name.toLowerCase() === 'tempo');
  const dur = program.init.identity.duration;
  if (bpmParam && bpmParam.defaultValue > 0 && dur > 0) {
    const bpm = bpmParam.defaultValue;
    const bars = (dur * bpm) / (60 * 4);
    const nearestBars = Math.max(1, Math.round(bars));
    const exactDuration = (nearestBars * 60 * 4) / bpm;
    const isBarAligned = Math.abs(bars - nearestBars) < 0.015;
    audioLoopInfo = {
      bpm,
      bars: Number(bars.toFixed(2)),
      exactDuration: Number(exactDuration.toFixed(3)),
      isBarAligned,
    };
    if (isAudioProgram && !isBarAligned) {
      addFinding({
        severity: 'warning',
        code: 'VERIFY_LOOP_BAR_MISMATCH',
        message: `Duration (${dur}s) is ${bars.toFixed(2)} bars at ${bpm} BPM (not a whole number of bars).`,
        suggestion: `Set duration to ${exactDuration.toFixed(3)}s for an exact ${nearestBars}-bar seamless loop.`,
      });
    }
  }
  if (isAudioProgram && program.post?.present) {
    const hasUnwrappedDelay = program.post.items.some((item) => {
      const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
      return ops.some((op) => op.expr.type === 'call' && op.expr.name === 'delay_echo');
    });
    if (hasUnwrappedDelay) {
      addFinding({
        severity: 'info',
        code: 'VERIFY_POST_DELAY_UNWRAPPED',
        message: 'delay_echo() does not wrap wet tails across the loop boundary.',
        suggestion: 'Use delay_wrap() or delay_sync(..., wrap=1) for seamless looping echoes.',
      });
    }
  }

  return {
    loopStatus,
    estimatedAluOps: Math.round(aluOps),
    estimatedTextureTaps: Math.round(texTaps),
    estimatedLoopMaxIters: loopMaxIters,
    costTier,
    findings: findings.slice(0, 14),
    audioLoopInfo,
  };
}
