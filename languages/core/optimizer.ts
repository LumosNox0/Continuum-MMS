import { collectExprRefs } from './expr';
import { MATH_CONSTANTS, SCALAR_FUNCTIONS, safeMod, safePow } from './stdlib';
import {
  FbmslComposeStep,
  FbmslExpr,
  FbmslFunctionDecl,
  FbmslOperation,
  FbmslProgram,
  FbmslSpan,
  OptimizationStats,
} from './types';

export interface OptimizedProgramResult {
  program: FbmslProgram;
  stats: OptimizationStats;
  staticVarNames: Set<string>;
  frameUniformVarNames: Set<string>;
}

const ZERO_SPAN: FbmslSpan = { line: 1, column: 1, offset: 0, length: 0 };
const SPATIAL_PSEUDO_FUNCS = new Set(['sample', 'neighbor', 'gradx', 'grady', 'laplace', 'sample_img', 'sample_buf', 'sample_buf_uv']);
const TEMPORAL_PSEUDO_FUNCS = new Set(['prev', 'history', 'frame_prev', 'prev_frame', 'prev_frame_uv']);
const NON_DETERMINISTIC_OR_STATEFUL = new Set([...SPATIAL_PSEUDO_FUNCS, ...TEMPORAL_PSEUDO_FUNCS]);
const SPATIAL_VARS = new Set(['x', 'y', 'u', 'v', 'r', 'theta', 's', 'i', 'sr']);
const TEMPORAL_VARS = new Set(['t', 'time', 'frame']);
const COLOR_OUT_NAMES = new Set(['rgb', 'rgba', 'gray', 'hsv', 'hsl', 'yuv', 'cmyk', 'hex']);
const CURVE_OUT_NAMES = new Set(['vec2', 'polar', 'stroke']);
const OUTPUT_CTORS = new Set([...COLOR_OUT_NAMES, ...CURVE_OUT_NAMES, 'stereo', 'pan']);

function cloneExpr(expr: FbmslExpr): FbmslExpr {
  switch (expr.type) {
    case 'number':
      return { type: 'number', value: expr.value, span: expr.span };
    case 'string':
      return { type: 'string', value: expr.value, span: expr.span };
    case 'ident':
      return { type: 'ident', name: expr.name, span: expr.span };
    case 'unary':
      return { type: 'unary', op: expr.op, operand: cloneExpr(expr.operand), span: expr.span };
    case 'binary':
      return {
        type: 'binary',
        op: expr.op,
        left: cloneExpr(expr.left),
        right: cloneExpr(expr.right),
        span: expr.span,
      };
    case 'ternary':
      return {
        type: 'ternary',
        condition: cloneExpr(expr.condition),
        consequent: cloneExpr(expr.consequent),
        alternate: cloneExpr(expr.alternate),
        span: expr.span,
      };
    case 'call':
      return {
        type: 'call',
        name: expr.name,
        args: expr.args.map(cloneExpr),
        span: expr.span,
      };
    case 'array':
      return {
        type: 'array',
        elements: expr.elements.map(cloneExpr),
        span: expr.span,
      };
    case 'index':
      return {
        type: 'index',
        target: cloneExpr(expr.target),
        index: cloneExpr(expr.index),
        span: expr.span,
      };
    case 'member':
      return {
        type: 'member',
        object: cloneExpr(expr.object),
        property: expr.property,
        span: expr.span,
      };
    case 'compose':
      return {
        type: 'compose',
        params: [...expr.params],
        steps: expr.steps.map((s) => ({ op: s.op, expr: cloneExpr(s.expr), span: s.span })),
        span: expr.span,
      };
  }
}

function cloneOp(op: FbmslOperation): FbmslOperation {
  return {
    ...op,
    coords: [...op.coords],
    dependencies: [...op.dependencies],
    references: [...op.references],
    expr: cloneExpr(op.expr),
    branches: op.branches?.map((br) => ({
      condition: cloneExpr(br.condition),
      body: br.body.map(cloneOp),
      span: br.span,
    })),
    elseBody: op.elseBody?.map(cloneOp),
    loop: op.loop
      ? {
          varName: op.loop.varName,
          start: cloneExpr(op.loop.start),
          end: cloneExpr(op.loop.end),
          step: op.loop.step ? cloneExpr(op.loop.step) : null,
          isCountLoop: op.loop.isCountLoop,
        }
      : undefined,
    body: op.body?.map(cloneOp),
  };
}

function cloneProgram(program: FbmslProgram): FbmslProgram {
  return {
    ...program,
    init: {
      ...program.init,
      identity: { ...program.init.identity, extra: { ...program.init.identity.extra } },
      plugins: program.init.plugins.map((p) => ({ ...p })),
      samples: program.init.samples.map((s) => ({ ...s })),
      channels: program.init.channels.map((c) => ({ ...c })),
      variables: program.init.variables.map((v) => ({ ...v, expr: cloneExpr(v.expr) })),
      params: program.init.params.map((p) => ({ ...p })),
      palettes: program.init.palettes?.map((p) => ({ ...p, stops: p.stops.map((s) => ({ ...s })) })),
      rawDirectives: program.init.rawDirectives.map((d) => ({ ...d })),
    },
    process: {
      ...program.process,
      functions: program.process.functions.map((f) => ({
        ...f,
        params: [...f.params],
        body: cloneExpr(f.body),
      })),
      buffers: program.process.buffers?.map((b) => ({
        ...b,
        operations: b.operations.map(cloneOp),
      })),
      masks: program.process.masks?.map((m) => ({ ...m, expr: cloneExpr(m.expr) })),
      operations: program.process.operations.map(cloneOp),
    },
    ...(program.post
      ? {
          post: {
            present: program.post.present,
            span: program.post.span,
            items: program.post.items.map((it) => ({
              ...it,
              ...(it.maskExpr ? { maskExpr: cloneExpr(it.maskExpr) } : {}),
              ...(it.channels ? { channels: [...it.channels] } : {}),
              ...(it.operations ? { operations: it.operations.map(cloneOp) } : {}),
              ...(it.op ? { op: cloneOp(it.op) } : {}),
              ...(it.mask ? { mask: { ...it.mask, expr: cloneExpr(it.mask.expr) } } : {}),
              ...(it.kernel ? { kernel: { ...it.kernel, expr: cloneExpr(it.kernel.expr) } } : {}),
            })),
          },
        }
      : {}),
    render: {
      ...program.render,
      outputTargets: [...program.render.outputTargets],
      options: { ...program.render.options },
    },
    comments: [...program.comments],
    preservedUnknown: [...program.preservedUnknown],
  };
}

function countExprNodes(expr: FbmslExpr): number {
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'ident':
      return 1;
    case 'unary':
      return 1 + countExprNodes(expr.operand);
    case 'binary':
      return 1 + countExprNodes(expr.left) + countExprNodes(expr.right);
    case 'ternary':
      return (
        1 +
        countExprNodes(expr.condition) +
        countExprNodes(expr.consequent) +
        countExprNodes(expr.alternate)
      );
    case 'call': {
      let sum = 1;
      for (let i = 0; i < expr.args.length; i++) sum += countExprNodes(expr.args[i]);
      return sum;
    }
    case 'array': {
      let sum = 1;
      for (let i = 0; i < expr.elements.length; i++) sum += countExprNodes(expr.elements[i]);
      return sum;
    }
    case 'index':
      return 1 + countExprNodes(expr.target) + countExprNodes(expr.index);
    case 'member':
      return 1 + countExprNodes(expr.object);
    case 'compose': {
      let sum = 1;
      for (let i = 0; i < expr.steps.length; i++) sum += countExprNodes(expr.steps[i].expr);
      return sum;
    }
  }
}

function countOpStats(ops: FbmslOperation[]): { nodes: number; ops: number } {
  let nodes = 0;
  let count = 0;
  for (const op of ops) {
    count++;
    if (op.kind === 'if' && op.branches) {
      for (const br of op.branches) {
        nodes += countExprNodes(br.condition);
        const inner = countOpStats(br.body);
        nodes += inner.nodes;
        count += inner.ops;
      }
      if (op.elseBody) {
        const inner = countOpStats(op.elseBody);
        nodes += inner.nodes;
        count += inner.ops;
      }
    } else if (op.kind === 'for' && op.loop) {
      nodes += countExprNodes(op.loop.start) + countExprNodes(op.loop.end);
      if (op.loop.step) nodes += countExprNodes(op.loop.step);
      if (op.body) {
        const inner = countOpStats(op.body);
        nodes += inner.nodes;
        count += inner.ops;
      }
    } else {
      nodes += countExprNodes(op.expr);
    }
  }
  return { nodes, ops: count };
}

function makeNum(value: number, span: FbmslSpan = ZERO_SPAN): FbmslExpr {
  return { type: 'number', value: Object.is(value, -0) ? 0 : value, span };
}

function makeIdent(name: string, span: FbmslSpan = ZERO_SPAN): FbmslExpr {
  return { type: 'ident', name, span };
}

function makeBin(
  op: Extract<FbmslExpr, { type: 'binary' }>['op'],
  left: FbmslExpr,
  right: FbmslExpr,
  span: FbmslSpan = ZERO_SPAN
): FbmslExpr {
  return { type: 'binary', op, left, right, span };
}

function makeCall(name: string, args: FbmslExpr[], span: FbmslSpan = ZERO_SPAN): FbmslExpr {
  return { type: 'call', name, args, span };
}

const keyCache = new WeakMap<FbmslExpr, string>();
function exprKey(expr: FbmslExpr): string {
  const cached = keyCache.get(expr);
  if (cached !== undefined) return cached;
  let k: string;
  switch (expr.type) {
    case 'number':
      k = `N:${expr.value}`;
      break;
    case 'string':
      k = `S:${JSON.stringify(expr.value)}`;
      break;
    case 'ident':
      k = `I:${expr.name}`;
      break;
    case 'unary':
      k = `U:${expr.op}(${exprKey(expr.operand)})`;
      break;
    case 'binary':
      k = `B:${expr.op}(${exprKey(expr.left)},${exprKey(expr.right)})`;
      break;
    case 'ternary':
      k = `T:(${exprKey(expr.condition)}?${exprKey(expr.consequent)}:${exprKey(expr.alternate)})`;
      break;
    case 'call':
      k = `C:${expr.name}(${expr.args.map(exprKey).join(',')})`;
      break;
    case 'array':
      k = `A:[${expr.elements.map(exprKey).join(',')}]`;
      break;
    case 'index':
      k = `X:${exprKey(expr.target)}[${exprKey(expr.index)}]`;
      break;
    case 'member':
      k = `M:${exprKey(expr.object)}.${expr.property}`;
      break;
    case 'compose':
      k = `P:(${expr.steps.map((s) => `${s.op ?? ''}${exprKey(s.expr)}`).join(';')})`;
      break;
  }
  keyCache.set(expr, k);
  return k;
}

const costCache = new WeakMap<FbmslExpr, number>();
function exprCost(expr: FbmslExpr): number {
  const cached = costCache.get(expr);
  if (cached !== undefined) return cached;
  let cost: number;
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'ident':
      cost = 0;
      break;
    case 'unary':
      cost = 1 + exprCost(expr.operand);
      break;
    case 'binary':
      cost = (expr.op === '/' || expr.op === '%' || expr.op === '^' ? 3 : 1) + exprCost(expr.left) + exprCost(expr.right);
      break;
    case 'ternary':
      cost = 2 + exprCost(expr.condition) + exprCost(expr.consequent) + exprCost(expr.alternate);
      break;
    case 'call': {
      let base = 2;
      if (expr.name === 'fbm') base = 28;
      else if (expr.name === 'noise') base = 10;
      else if (expr.name === 'env') base = 5;
      else if (
        expr.name === 'sin' ||
        expr.name === 'cos' ||
        expr.name === 'tan' ||
        expr.name === 'asin' ||
        expr.name === 'acos' ||
        expr.name === 'atan' ||
        expr.name === 'atan2' ||
        expr.name === 'sinh' ||
        expr.name === 'cosh' ||
        expr.name === 'tanh' ||
        expr.name === 'exp' ||
        expr.name === 'log' ||
        expr.name === 'pow' ||
        expr.name === 'hypot' ||
        expr.name === 'sqrt' ||
        expr.name === 'hash' ||
        expr.name === 'smoothstep'
      ) {
        base = 4;
      }
      let sum = base;
      for (let i = 0; i < expr.args.length; i++) sum += exprCost(expr.args[i]);
      cost = sum;
      break;
    }
    case 'array': {
      let sum = 1;
      for (let i = 0; i < expr.elements.length; i++) sum += exprCost(expr.elements[i]);
      cost = sum;
      break;
    }
    case 'index':
      cost = 2 + exprCost(expr.target) + exprCost(expr.index);
      break;
    case 'member':
      cost = 1 + exprCost(expr.object);
      break;
    case 'compose': {
      let sum = 2;
      for (let i = 0; i < expr.steps.length; i++) sum += exprCost(expr.steps[i].expr);
      cost = sum;
      break;
    }
  }
  costCache.set(expr, cost);
  return cost;
}

function isProvablyNonNegative(expr: FbmslExpr): boolean {
  if (expr.type === 'number') return expr.value >= 0;
  if (expr.type === 'ident') return expr.name === 'r' || expr.name in MATH_CONSTANTS;
  if (expr.type === 'call') {
    if (
      expr.name === 'abs' ||
      expr.name === 'hypot' ||
      expr.name === 'sqrt' ||
      expr.name === 'exp' ||
      expr.name === 'fract' ||
      expr.name === 'hash' ||
      expr.name === 'noise' ||
      expr.name === 'fbm'
    ) {
      return true;
    }
    if (expr.name === 'max' && expr.args.some(isProvablyNonNegative)) return true;
  }
  return false;
}

function evalBinaryLiteral(
  op: Extract<FbmslExpr, { type: 'binary' }>['op'],
  l: number,
  r: number
): number | null {
  let out: number;
  switch (op) {
    case '+': out = l + r; break;
    case '-': out = l - r; break;
    case '*': out = l * r; break;
    case '/': out = r === 0 ? 0 : l / r; break;
    case '%': out = safeMod(l, r); break;
    case '^': out = safePow(l, r); break;
    case '<': out = l < r ? 1 : 0; break;
    case '<=': out = l <= r ? 1 : 0; break;
    case '>': out = l > r ? 1 : 0; break;
    case '>=': out = l >= r ? 1 : 0; break;
    case '==': out = l === r ? 1 : 0; break;
    case '!=': out = l !== r ? 1 : 0; break;
    case '&&': out = l !== 0 && r !== 0 ? 1 : 0; break;
    case '||': out = l !== 0 || r !== 0 ? 1 : 0; break;
    default: return null;
  }
  return Number.isFinite(out) ? out : null;
}

function collectMutatedVars(ops: FbmslOperation[], out: Set<string>): void {
  for (const op of ops) {
    if (op.kind === 'variable' || op.kind === 'channel') {
      out.add(op.target);
    } else if (op.kind === 'if') {
      if (op.branches) {
        for (const br of op.branches) collectMutatedVars(br.body, out);
      }
      if (op.elseBody) collectMutatedVars(op.elseBody, out);
    } else if (op.kind === 'for' && op.loop) {
      out.add(op.loop.varName);
      if (op.body) collectMutatedVars(op.body, out);
    }
  }
}

function collectReadVarsInOps(ops: FbmslOperation[], out: Set<string>): void {
  const addExpr = (e: FbmslExpr) => {
    const { refs } = collectExprRefs(e);
    refs.forEach((r) => out.add(r));
  };
  for (const op of ops) {
    if (op.kind === 'if' && op.branches) {
      for (const br of op.branches) {
        addExpr(br.condition);
        collectReadVarsInOps(br.body, out);
      }
      if (op.elseBody) collectReadVarsInOps(op.elseBody, out);
    } else if (op.kind === 'for' && op.loop) {
      addExpr(op.loop.start);
      addExpr(op.loop.end);
      if (op.loop.step) addExpr(op.loop.step);
      if (op.body) collectReadVarsInOps(op.body, out);
    } else if (op.kind === 'break' || op.kind === 'continue') {
      continue;
    } else {
      addExpr(op.expr);
    }
  }
}

function substituteParams(expr: FbmslExpr, map: Map<string, FbmslExpr>): FbmslExpr {
  switch (expr.type) {
    case 'number':
      return { type: 'number', value: expr.value, span: expr.span };
    case 'string':
      return { type: 'string', value: expr.value, span: expr.span };
    case 'ident': {
      const rep = map.get(expr.name);
      return rep ? cloneExpr(rep) : { type: 'ident', name: expr.name, span: expr.span };
    }
    case 'unary':
      return {
        type: 'unary',
        op: expr.op,
        operand: substituteParams(expr.operand, map),
        span: expr.span,
      };
    case 'binary':
      return {
        type: 'binary',
        op: expr.op,
        left: substituteParams(expr.left, map),
        right: substituteParams(expr.right, map),
        span: expr.span,
      };
    case 'ternary':
      return {
        type: 'ternary',
        condition: substituteParams(expr.condition, map),
        consequent: substituteParams(expr.consequent, map),
        alternate: substituteParams(expr.alternate, map),
        span: expr.span,
      };
    case 'call':
      return {
        type: 'call',
        name: expr.name,
        args: expr.args.map((a) => substituteParams(a, map)),
        span: expr.span,
      };
    case 'array':
      return {
        type: 'array',
        elements: expr.elements.map((a) => substituteParams(a, map)),
        span: expr.span,
      };
    case 'index':
      return {
        type: 'index',
        target: substituteParams(expr.target, map),
        index: substituteParams(expr.index, map),
        span: expr.span,
      };
    case 'member':
      return {
        type: 'member',
        object: substituteParams(expr.object, map),
        property: expr.property,
        span: expr.span,
      };
    case 'compose': {
      const nextMap = new Map(map);
      for (const p of expr.params) nextMap.delete(p);
      return {
        type: 'compose',
        params: [...expr.params],
        steps: expr.steps.map((s) => ({
          op: s.op,
          expr: substituteParams(s.expr, nextMap),
          span: s.span,
        })),
        span: expr.span,
      };
    }
  }
}

function replaceSubexpr(expr: FbmslExpr, targetKey: string, replacement: FbmslExpr): FbmslExpr {
  if (exprKey(expr) === targetKey) {
    return cloneExpr(replacement);
  }
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'ident':
      return expr;
    case 'unary':
      return { ...expr, operand: replaceSubexpr(expr.operand, targetKey, replacement) };
    case 'binary':
      return {
        ...expr,
        left: replaceSubexpr(expr.left, targetKey, replacement),
        right: replaceSubexpr(expr.right, targetKey, replacement),
      };
    case 'ternary':
      return {
        ...expr,
        condition: replaceSubexpr(expr.condition, targetKey, replacement),
        consequent: replaceSubexpr(expr.consequent, targetKey, replacement),
        alternate: replaceSubexpr(expr.alternate, targetKey, replacement),
      };
    case 'call':
      return {
        ...expr,
        args: expr.args.map((a) => replaceSubexpr(a, targetKey, replacement)),
      };
    case 'array':
      return {
        ...expr,
        elements: expr.elements.map((a) => replaceSubexpr(a, targetKey, replacement)),
      };
    case 'index':
      return {
        ...expr,
        target: replaceSubexpr(expr.target, targetKey, replacement),
        index: replaceSubexpr(expr.index, targetKey, replacement),
      };
    case 'member':
      return {
        ...expr,
        object: replaceSubexpr(expr.object, targetKey, replacement),
      };
    case 'compose':
      return {
        ...expr,
        steps: expr.steps.map((s) => ({
          ...s,
          expr: replaceSubexpr(s.expr, targetKey, replacement),
        })),
      };
  }
}

function countParamUses(expr: FbmslExpr, name: string): number {
  switch (expr.type) {
    case 'number':
    case 'string':
      return 0;
    case 'ident':
      return expr.name === name ? 1 : 0;
    case 'unary':
      return countParamUses(expr.operand, name);
    case 'binary':
      return countParamUses(expr.left, name) + countParamUses(expr.right, name);
    case 'ternary':
      return (
        countParamUses(expr.condition, name) +
        countParamUses(expr.consequent, name) +
        countParamUses(expr.alternate, name)
      );
    case 'call':
      return expr.args.reduce((sum, a) => sum + countParamUses(a, name), 0);
    case 'array':
      return expr.elements.reduce((sum, a) => sum + countParamUses(a, name), 0);
    case 'index':
      return countParamUses(expr.target, name) + countParamUses(expr.index, name);
    case 'member':
      return countParamUses(expr.object, name);
    case 'compose':
      if (expr.params.includes(name)) return 0;
      return expr.steps.reduce((sum, s) => sum + countParamUses(s.expr, name), 0);
  }
}

function hasStatefulCalls(expr: FbmslExpr): boolean {
  const { calls } = collectExprRefs(expr);
  for (const c of calls) {
    if (NON_DETERMINISTIC_OR_STATEFUL.has(c)) return true;
  }
  return false;
}

/**
 * Runs exact semantics-preserving compiler optimization passes on a validated
 * FBMSL program AST (without mutating the caller's original AST).
 *
 * Passes:
 * 1. Small pure user-function inlining (with temp bindings for non-trivial multi-use args)
 * 2. Constant folding & propagation (math constants, pure stdlib calls, literal control flow)
 * 3. Algebraic & identity simplification
 * 4. Loop-invariant code motion (LICM)
 * 5. Common subexpression elimination (CSE)
 * 6. Dead-code & unused-variable elimination (DCE)
 * 7. Static & frame-uniform binding classification
 */
export function optimizeFbmslProgram(input: FbmslProgram): OptimizedProgramResult {
  const program = cloneProgram(input);
  const before = countOpStats(program.process.operations);
  const stats: OptimizationStats = {
    beforeNodes: before.nodes,
    afterNodes: before.nodes,
    beforeOps: before.ops,
    afterOps: before.ops,
    foldedConstants: 0,
    algebraicSimplifications: 0,
    eliminatedDeadCode: 0,
    inlinedCalls: 0,
    hoistedInvariants: 0,
    cseCount: 0,
    staticBindings: 0,
    frameUniformBindings: 0,
  };

  const fnMap = new Map<string, FbmslFunctionDecl>();
  const userFnNames = new Set<string>();
  const fnInlineable = new Map<string, boolean>();
  const fnParamUses = new Map<string, Map<string, number>>();
  for (const fn of program.process.functions) {
    fnMap.set(fn.name, fn);
    userFnNames.add(fn.name);
    const canInline = countExprNodes(fn.body) <= 18 && !hasStatefulCalls(fn.body);
    fnInlineable.set(fn.name, canInline);
    if (canInline) {
      const uses = new Map<string, number>();
      for (const p of fn.params) uses.set(p, countParamUses(fn.body, p));
      fnParamUses.set(fn.name, uses);
    }
  }

  // Per-optimize purity & refs caches (AST nodes are replaced on rewrite, never mutated in-place)
  const purityCache = new WeakMap<FbmslExpr, boolean>();
  const isPureCached = (expr: FbmslExpr): boolean => {
    const hit = purityCache.get(expr);
    if (hit !== undefined) return hit;
    let ok: boolean;
    switch (expr.type) {
      case 'number':
      case 'string':
      case 'ident':
        ok = true;
        break;
      case 'unary':
        ok = isPureCached(expr.operand);
        break;
      case 'binary':
        ok = isPureCached(expr.left) && isPureCached(expr.right);
        break;
      case 'ternary':
        ok = isPureCached(expr.condition) && isPureCached(expr.consequent) && isPureCached(expr.alternate);
        break;
      case 'compose':
        ok = expr.steps.every((s) => isPureCached(s.expr));
        break;
      case 'array':
      case 'index':
      case 'member':
        ok = false;
        break;
      case 'call':
        if (NON_DETERMINISTIC_OR_STATEFUL.has(expr.name) || OUTPUT_CTORS.has(expr.name)) {
          ok = false;
        } else if (expr.name === 'palette' || expr.name === 'gradient' || expr.name === 'vec3') {
          ok = false;
        } else if (userFnNames.has(expr.name) || !(expr.name in SCALAR_FUNCTIONS)) {
          ok = false;
        } else {
          ok = expr.args.every(isPureCached);
        }
        break;
    }
    purityCache.set(expr, ok);
    return ok;
  };
  const refsCache = new WeakMap<FbmslExpr, { refs: Set<string>; calls: Set<string> }>();
  const getRefsCached = (expr: FbmslExpr): { refs: Set<string>; calls: Set<string> } => {
    const hit = refsCache.get(expr);
    if (hit) return hit;
    const res = collectExprRefs(expr);
    refsCache.set(expr, res);
    return res;
  };

  let tempId = 0;
  const freshTemp = (prefix: string): string => `opt_${prefix}_${tempId++}`;

  const makeVarOp = (
    name: string,
    expr: FbmslExpr,
    orderIndex: number,
    span: FbmslSpan = ZERO_SPAN
  ): FbmslOperation => ({
    kind: 'variable',
    target: name,
    coords: [],
    expr,
    dependencies: ['pixel-level'],
    references: Array.from(getRefsCached(expr).refs),
    orderIndex,
    executionStrategy: 'pointwise-simd',
    span,
  });

  // Pass 1: Constant folding + propagation + algebraic simplification
  const foldExpr = (expr: FbmslExpr, consts: Map<string, number>): FbmslExpr => {
    switch (expr.type) {
      case 'number':
      case 'string':
        return expr;
      case 'ident': {
        if (expr.name in MATH_CONSTANTS) {
          stats.foldedConstants++;
          return makeNum(MATH_CONSTANTS[expr.name], expr.span);
        }
        const cv = consts.get(expr.name);
        if (cv !== undefined) {
          stats.foldedConstants++;
          return makeNum(cv, expr.span);
        }
        return expr;
      }
      case 'unary': {
        const inner = foldExpr(expr.operand, consts);
        if (inner.type === 'number') {
          stats.foldedConstants++;
          return makeNum(expr.op === '-' ? -inner.value : inner.value === 0 ? 1 : 0, expr.span);
        }
        if (expr.op === '-' && inner.type === 'unary' && inner.op === '-') {
          stats.algebraicSimplifications++;
          return inner.operand;
        }
        return { ...expr, operand: inner };
      }
      case 'binary': {
        const l = foldExpr(expr.left, consts);
        const r = foldExpr(expr.right, consts);
        if (l.type === 'number' && r.type === 'number') {
          const val = evalBinaryLiteral(expr.op, l.value, r.value);
          if (val !== null) {
            stats.foldedConstants++;
            return makeNum(val, expr.span);
          }
        }
        // Algebraic identities (exact IEEE semantics)
        if (expr.op === '+') {
          if (r.type === 'number' && r.value === 0) {
            stats.algebraicSimplifications++;
            return l;
          }
          if (l.type === 'number' && l.value === 0) {
            stats.algebraicSimplifications++;
            return r;
          }
        } else if (expr.op === '-') {
          if (r.type === 'number' && r.value === 0) {
            stats.algebraicSimplifications++;
            return l;
          }
          if (l.type === 'number' && l.value === 0) {
            stats.algebraicSimplifications++;
            return { type: 'unary', op: '-', operand: r, span: expr.span };
          }
          if (l.type === 'ident' && r.type === 'ident' && l.name === r.name) {
            stats.algebraicSimplifications++;
            return makeNum(0, expr.span);
          }
        } else if (expr.op === '*') {
          if ((r.type === 'number' && r.value === 0) || (l.type === 'number' && l.value === 0)) {
            stats.algebraicSimplifications++;
            return makeNum(0, expr.span);
          }
          if (r.type === 'number' && r.value === 1) {
            stats.algebraicSimplifications++;
            return l;
          }
          if (l.type === 'number' && l.value === 1) {
            stats.algebraicSimplifications++;
            return r;
          }
          if (r.type === 'number' && r.value === -1) {
            stats.algebraicSimplifications++;
            return { type: 'unary', op: '-', operand: l, span: expr.span };
          }
          if (l.type === 'number' && l.value === -1) {
            stats.algebraicSimplifications++;
            return { type: 'unary', op: '-', operand: r, span: expr.span };
          }
        } else if (expr.op === '/') {
          if (r.type === 'number' && r.value === 1) {
            stats.algebraicSimplifications++;
            return l;
          }
          if (r.type === 'number' && r.value === -1) {
            stats.algebraicSimplifications++;
            return { type: 'unary', op: '-', operand: l, span: expr.span };
          }
          if (r.type === 'number' && r.value === 0) {
            stats.algebraicSimplifications++;
            return makeNum(0, expr.span);
          }
          if (l.type === 'number' && l.value === 0 && r.type === 'number' && r.value !== 0) {
            stats.algebraicSimplifications++;
            return makeNum(0, expr.span);
          }
          // Exact reciprocal multiplication for power-of-two constants (zero rounding loss!)
          if (r.type === 'number' && r.value !== 0 && Number.isFinite(r.value)) {
            const inv = 1 / r.value;
            if (Number.isFinite(inv) && inv * r.value === 1 && Math.abs(Math.log2(Math.abs(r.value)) % 1) === 0) {
              stats.algebraicSimplifications++;
              return makeBin('*', l, makeNum(inv, r.span), expr.span);
            }
          }
        } else if (expr.op === '^') {
          if (r.type === 'number' && r.value === 0) {
            stats.algebraicSimplifications++;
            return makeNum(1, expr.span);
          }
          if (r.type === 'number' && r.value === 1 && isProvablyNonNegative(l)) {
            stats.algebraicSimplifications++;
            return l;
          }
          if (r.type === 'number' && r.value === 0.5) {
            stats.algebraicSimplifications++;
            return makeCall('sqrt', [l], expr.span);
          }
          if (r.type === 'number' && r.value === 2 && (l.type === 'ident' || isProvablyNonNegative(l))) {
            stats.algebraicSimplifications++;
            return makeBin('*', l, cloneExpr(l), expr.span);
          }
          if (r.type === 'number' && r.value === 3 && l.type === 'ident') {
            stats.algebraicSimplifications++;
            return makeBin('*', makeBin('*', l, cloneExpr(l), expr.span), cloneExpr(l), expr.span);
          }
        } else if (expr.op === '&&') {
          if (l.type === 'number' && l.value === 0) {
            stats.algebraicSimplifications++;
            return makeNum(0, expr.span);
          }
        } else if (expr.op === '||') {
          if (l.type === 'number' && l.value !== 0) {
            stats.algebraicSimplifications++;
            return makeNum(1, expr.span);
          }
        }
        return { ...expr, left: l, right: r };
      }
      case 'ternary': {
        const c = foldExpr(expr.condition, consts);
        if (c.type === 'number') {
          stats.foldedConstants++;
          return foldExpr(c.value !== 0 ? expr.consequent : expr.alternate, consts);
        }
        return {
          ...expr,
          condition: c,
          consequent: foldExpr(expr.consequent, consts),
          alternate: foldExpr(expr.alternate, consts),
        };
      }
      case 'compose': {
        const steps: FbmslComposeStep[] = expr.steps.map((s) => ({
          ...s,
          expr: foldExpr(s.expr, consts),
        }));
        // Fold constant prefix steps in compose
        let acc = steps[0].expr.type === 'number' ? steps[0].expr.value : null;
        let idx = 1;
        while (acc !== null && idx < steps.length && steps[idx].expr.type === 'number' && steps[idx].op) {
          const nextVal = evalBinaryLiteral(
            steps[idx].op!,
            acc,
            (steps[idx].expr as Extract<FbmslExpr, { type: 'number' }>).value
          );
          if (nextVal === null) break;
          acc = nextVal;
          stats.foldedConstants++;
          idx++;
        }
        if (idx === steps.length && acc !== null) {
          return makeNum(acc, expr.span);
        }
        if (idx > 1 && acc !== null) {
          return {
            ...expr,
            steps: [{ op: null, expr: makeNum(acc, steps[0].span), span: steps[0].span }, ...steps.slice(idx)],
          };
        }
        return { ...expr, steps };
      }
      case 'call': {
        const args = expr.args.map((a) => foldExpr(a, consts));
        // Constant-fold pure stdlib calls
        if (
          !NON_DETERMINISTIC_OR_STATEFUL.has(expr.name) &&
          !OUTPUT_CTORS.has(expr.name) &&
          !userFnNames.has(expr.name) &&
          expr.name in SCALAR_FUNCTIONS &&
          args.every((a) => a.type === 'number')
        ) {
          const std = SCALAR_FUNCTIONS[expr.name];
          const numArgs = args.map((a) => (a as Extract<FbmslExpr, { type: 'number' }>).value);
          const val = std.fn(...numArgs);
          if (Number.isFinite(val)) {
            stats.foldedConstants++;
            return makeNum(val, expr.span);
          }
        }
        // Algebraic call simplifications
        if (expr.name === 'pow' && args.length === 2 && args[1].type === 'number') {
          const exp = args[1].value;
          if (exp === 0) {
            stats.algebraicSimplifications++;
            return makeNum(1, expr.span);
          }
          if (exp === 1 && isProvablyNonNegative(args[0])) {
            stats.algebraicSimplifications++;
            return args[0];
          }
          if (exp === 0.5) {
            stats.algebraicSimplifications++;
            return makeCall('sqrt', [args[0]], expr.span);
          }
          if (exp === 2 && (args[0].type === 'ident' || isProvablyNonNegative(args[0]))) {
            stats.algebraicSimplifications++;
            return makeBin('*', args[0], cloneExpr(args[0]), expr.span);
          }
          if (exp === 3 && args[0].type === 'ident') {
            stats.algebraicSimplifications++;
            return makeBin('*', makeBin('*', args[0], cloneExpr(args[0]), expr.span), cloneExpr(args[0]), expr.span);
          }
        }
        if ((expr.name === 'mix' || expr.name === 'lerp') && args.length === 3) {
          if (args[2].type === 'number' && args[2].value === 0) {
            stats.algebraicSimplifications++;
            return args[0];
          }
          if (args[2].type === 'number' && args[2].value === 1) {
            stats.algebraicSimplifications++;
            return args[1];
          }
          if (exprKey(args[0]) === exprKey(args[1])) {
            stats.algebraicSimplifications++;
            return args[0];
          }
        }
        if (expr.name === 'abs' && args.length === 1 && isProvablyNonNegative(args[0])) {
          stats.algebraicSimplifications++;
          return args[0];
        }
        if ((expr.name === 'min' || expr.name === 'max') && args.length === 2) {
          if (exprKey(args[0]) === exprKey(args[1])) {
            stats.algebraicSimplifications++;
            return args[0];
          }
        }
        return { ...expr, args };
      }
      case 'array':
        return { ...expr, elements: expr.elements.map((el) => foldExpr(el, consts)) };
      case 'index': {
        const target = foldExpr(expr.target, consts);
        const index = foldExpr(expr.index, consts);
        if (target.type === 'array' && index.type === 'number' && target.elements.length > 0) {
          const idx = Math.max(0, Math.min(target.elements.length - 1, Math.floor(index.value)));
          return target.elements[idx];
        }
        return { ...expr, target, index };
      }
      case 'member':
        return { ...expr, object: foldExpr(expr.object, consts) };
    }
  };

  // Pass 2: Small pure user-function inlining with safe temp binding for non-trivial multi-use args
  const inlineExpr = (
    expr: FbmslExpr,
    prelude: FbmslOperation[],
    orderIndex: number,
    depth = 0
  ): FbmslExpr => {
    if (depth > 2) return expr;
    switch (expr.type) {
      case 'number':
      case 'string':
      case 'ident':
        return expr;
      case 'unary':
        return { ...expr, operand: inlineExpr(expr.operand, prelude, orderIndex, depth) };
      case 'binary':
        return {
          ...expr,
          left: inlineExpr(expr.left, prelude, orderIndex, depth),
          right: inlineExpr(expr.right, prelude, orderIndex, depth),
        };
      case 'ternary':
        return {
          ...expr,
          condition: inlineExpr(expr.condition, prelude, orderIndex, depth),
          consequent: inlineExpr(expr.consequent, prelude, orderIndex, depth),
          alternate: inlineExpr(expr.alternate, prelude, orderIndex, depth),
        };
      case 'compose':
        return {
          ...expr,
          steps: expr.steps.map((s) => ({
            ...s,
            expr: inlineExpr(s.expr, prelude, orderIndex, depth),
          })),
        };
      case 'call': {
        const args = expr.args.map((a) => inlineExpr(a, prelude, orderIndex, depth));
        const userFn = fnMap.get(expr.name);
        if (userFn && fnInlineable.get(expr.name) && prelude.length < 32) {
          const subMap = new Map<string, FbmslExpr>();
          const useMap = fnParamUses.get(expr.name)!;
          for (let i = 0; i < userFn.params.length; i++) {
            const pName = userFn.params[i];
            const arg = args[i] ?? makeNum(0, expr.span);
            const uses = useMap.get(pName) ?? 0;
            if (uses > 1 && arg.type !== 'number' && arg.type !== 'ident') {
              const tName = freshTemp('arg');
              prelude.push(makeVarOp(tName, arg, orderIndex, expr.span));
              subMap.set(pName, makeIdent(tName, arg.span));
            } else {
              subMap.set(pName, arg);
            }
          }
          stats.inlinedCalls++;
          return inlineExpr(substituteParams(userFn.body, subMap), prelude, orderIndex, depth + 1);
        }
        return { ...expr, args };
      }
      case 'array':
        return { ...expr, elements: expr.elements.map((el) => inlineExpr(el, prelude, orderIndex, depth)) };
      case 'index':
        return {
          ...expr,
          target: inlineExpr(expr.target, prelude, orderIndex, depth),
          index: inlineExpr(expr.index, prelude, orderIndex, depth),
        };
      case 'member':
        return { ...expr, object: inlineExpr(expr.object, prelude, orderIndex, depth) };
    }
  };

  // Optimize init variables too
  const initConsts = new Map<string, number>();
  for (const v of program.init.variables) {
    v.expr = foldExpr(v.expr, initConsts);
    if (v.expr.type === 'number') {
      initConsts.set(v.name, v.expr.value);
    }
  }

  // Pass 2b: Inline functions across op list
  const inlineOps = (ops: FbmslOperation[]): FbmslOperation[] => {
    const out: FbmslOperation[] = [];
    for (const op of ops) {
      if (op.kind === 'if' && op.branches) {
        const prelude: FbmslOperation[] = [];
        const branches = op.branches.map((br) => ({
          ...br,
          condition: inlineExpr(br.condition, prelude, op.orderIndex),
          body: inlineOps(br.body),
        }));
        out.push(...prelude);
        out.push({
          ...op,
          branches,
          elseBody: op.elseBody ? inlineOps(op.elseBody) : undefined,
        });
      } else if (op.kind === 'for' && op.loop) {
        const prelude: FbmslOperation[] = [];
        const start = inlineExpr(op.loop.start, prelude, op.orderIndex);
        const end = inlineExpr(op.loop.end, prelude, op.orderIndex);
        const step = op.loop.step ? inlineExpr(op.loop.step, prelude, op.orderIndex) : null;
        out.push(...prelude);
        out.push({
          ...op,
          loop: { ...op.loop, start, end, step },
          body: op.body ? inlineOps(op.body) : [],
        });
      } else {
        const prelude: FbmslOperation[] = [];
        const expr = inlineExpr(op.expr, prelude, op.orderIndex);
        out.push(...prelude);
        out.push({ ...op, expr });
      }
    }
    return out;
  };

  // Pass 3: Constant folding + constant branch pruning over op list
  const foldOps = (ops: FbmslOperation[], incomingConsts: Map<string, number>): FbmslOperation[] => {
    const consts = new Map(incomingConsts);
    const out: FbmslOperation[] = [];
    for (const op of ops) {
      if (op.kind === 'if' && op.branches) {
        const mutated = new Set<string>();
        for (const br of op.branches) collectMutatedVars(br.body, mutated);
        if (op.elseBody) collectMutatedVars(op.elseBody, mutated);

        const remainingBranches: NonNullable<FbmslOperation['branches']> = [];
        let alwaysBranch: FbmslOperation[] | null = null;
        let prunedAny = false;

        for (const br of op.branches) {
          const cond = foldExpr(br.condition, consts);
          if (cond.type === 'number') {
            if (cond.value === 0) {
              stats.eliminatedDeadCode++;
              prunedAny = true;
              continue;
            }
            // Condition always true -> fold body and drop remaining branches
            alwaysBranch = foldOps(br.body, consts);
            stats.eliminatedDeadCode++;
            prunedAny = true;
            break;
          }
          remainingBranches.push({
            ...br,
            condition: cond,
            body: foldOps(br.body, consts),
          });
        }

        if (alwaysBranch !== null) {
          // If it's the first branch that became always-true, emit it directly
          if (remainingBranches.length === 0) {
            out.push(...alwaysBranch);
            for (const m of mutated) consts.delete(m);
            continue;
          }
          // Otherwise treat as the final elseBody
          out.push({ ...op, branches: remainingBranches, elseBody: alwaysBranch });
          for (const m of mutated) consts.delete(m);
          continue;
        }

        const foldedElse = op.elseBody ? foldOps(op.elseBody, consts) : undefined;
        if (remainingBranches.length === 0) {
          if (foldedElse && foldedElse.length > 0) {
            out.push(...foldedElse);
          } else if (prunedAny) {
            stats.eliminatedDeadCode++;
          }
          for (const m of mutated) consts.delete(m);
          continue;
        }
        const hasAnyBody =
          remainingBranches.some((b) => b.body.length > 0) ||
          Boolean(foldedElse && foldedElse.length > 0);
        if (!hasAnyBody) {
          stats.eliminatedDeadCode++;
          continue;
        }
        out.push({ ...op, branches: remainingBranches, elseBody: foldedElse });
        for (const m of mutated) consts.delete(m);
      } else if (op.kind === 'for' && op.loop) {
        const start = foldExpr(op.loop.start, consts);
        const end = foldExpr(op.loop.end, consts);
        const step = op.loop.step ? foldExpr(op.loop.step, consts) : null;
        const mutated = new Set<string>([op.loop.varName]);
        if (op.body) collectMutatedVars(op.body, mutated);
        // Inside the loop, mutated vars cannot be propagated as constants
        const loopConsts = new Map(consts);
        for (const m of mutated) loopConsts.delete(m);
        const body = op.body ? foldOps(op.body, loopConsts) : [];
        if (body.length === 0) {
          stats.eliminatedDeadCode++;
          continue;
        }
        // Check zero-iteration literal loop
        if (start.type === 'number' && end.type === 'number' && (!step || step.type === 'number')) {
          const sv = step ? (step as Extract<FbmslExpr, { type: 'number' }>).value : 1;
          const empty =
            Math.abs(sv) < 1e-9 ||
            (op.loop.isCountLoop
              ? start.value >= end.value
              : sv > 0
              ? start.value > end.value
              : start.value < end.value);
          if (empty) {
            stats.eliminatedDeadCode++;
            continue;
          }
        }
        out.push({
          ...op,
          loop: { ...op.loop, start, end, step },
          body,
        });
        for (const m of mutated) consts.delete(m);
      } else if (op.kind === 'break' || op.kind === 'continue') {
        out.push(op);
      } else {
        const expr = foldExpr(op.expr, consts);
        if (op.kind === 'variable' || op.kind === 'channel') {
          if (expr.type === 'number') consts.set(op.target, expr.value);
          else consts.delete(op.target);
        }
        out.push({ ...op, expr });
      }
    }
    return out;
  };

  // Pass 4: Loop-Invariant Code Motion (LICM)
  const licmOps = (ops: FbmslOperation[]): FbmslOperation[] => {
    const out: FbmslOperation[] = [];
    for (const op of ops) {
      if (op.kind === 'if' && op.branches) {
        out.push({
          ...op,
          branches: op.branches.map((br) => ({ ...br, body: licmOps(br.body) })),
          elseBody: op.elseBody ? licmOps(op.elseBody) : undefined,
        });
      } else if (op.kind === 'for' && op.loop && op.body) {
        const bodyMutated = new Set<string>([op.loop.varName]);
        collectMutatedVars(op.body, bodyMutated);
        const hoisted: FbmslOperation[] = [];
        const hoistedMap = new Map<string, string>(); // exprKey -> tempName

        const isInvariant = (e: FbmslExpr): boolean => {
          if (!isPureCached(e)) return false;
          const { refs } = getRefsCached(e);
          for (const r of refs) {
            if (bodyMutated.has(r)) return false;
          }
          return true;
        };

        const hoistInExpr = (e: FbmslExpr): FbmslExpr => {
          if (e.type === 'number' || e.type === 'ident') return e;
          if (e.type === 'compose') {
            return {
              ...e,
              steps: e.steps.map((s) => ({ ...s, expr: hoistInExpr(s.expr) })),
            };
          }
          // Try hoisting the whole subtree if it is invariant and non-trivial (cost >= 3)
          if (isInvariant(e) && exprCost(e) >= 3) {
            const k = exprKey(e);
            const existing = hoistedMap.get(k);
            if (existing) {
              stats.hoistedInvariants++;
              return makeIdent(existing, e.span);
            }
            const tName = freshTemp('inv');
            hoistedMap.set(k, tName);
            hoisted.push(makeVarOp(tName, e, op.orderIndex, e.span));
            stats.hoistedInvariants++;
            return makeIdent(tName, e.span);
          }
          if (e.type === 'unary') return { ...e, operand: hoistInExpr(e.operand) };
          if (e.type === 'binary') {
            return { ...e, left: hoistInExpr(e.left), right: hoistInExpr(e.right) };
          }
          if (e.type === 'ternary') {
            return {
              ...e,
              condition: hoistInExpr(e.condition),
              consequent: hoistInExpr(e.consequent),
              alternate: hoistInExpr(e.alternate),
            };
          }
          if (e.type === 'call') return { ...e, args: e.args.map(hoistInExpr) };
          if (e.type === 'array') return { ...e, elements: e.elements.map(hoistInExpr) };
          if (e.type === 'index') return { ...e, target: hoistInExpr(e.target), index: hoistInExpr(e.index) };
          if (e.type === 'member') return { ...e, object: hoistInExpr(e.object) };
          return e;
        };

        const hoistBodyList = (list: FbmslOperation[]): FbmslOperation[] =>
          list.map((inner) => {
            if (inner.kind === 'if' && inner.branches) {
              return {
                ...inner,
                branches: inner.branches.map((br) => ({
                  ...br,
                  condition: hoistInExpr(br.condition),
                  body: hoistBodyList(br.body),
                })),
                elseBody: inner.elseBody ? hoistBodyList(inner.elseBody) : undefined,
              };
            }
            if (inner.kind === 'for' && inner.loop && inner.body) {
              // Nested loop handled recursively outside
              return inner;
            }
            return { ...inner, expr: hoistInExpr(inner.expr) };
          });

        const nextBody = hoistBodyList(licmOps(op.body));
        out.push(...hoisted);
        out.push({ ...op, body: nextBody });
      } else {
        out.push(op);
      }
    }
    return out;
  };

  // Pass 5: Common Subexpression Elimination (CSE) within each basic block
  const cseBlock = (ops: FbmslOperation[]): FbmslOperation[] => {
    // Track available expressions mapped to variable names holding them
    const avail = new Map<string, { varName: string; deps: Set<string> }>();
    const invalidate = (mutatedName: string) => {
      for (const [k, info] of avail) {
        if (info.varName === mutatedName || info.deps.has(mutatedName)) {
          avail.delete(k);
        }
      }
    };

    // First: count repeated pure subexpressions inside single statements or straight-line spans
    const reuseFromAvail = (e: FbmslExpr): FbmslExpr => {
      if (e.type === 'number' || e.type === 'ident') return e;
      if (isPureCached(e) && exprCost(e) >= 2) {
        const k = exprKey(e);
        const hit = avail.get(k);
        if (hit) {
          stats.cseCount++;
          return makeIdent(hit.varName, e.span);
        }
      }
      if (e.type === 'unary') return { ...e, operand: reuseFromAvail(e.operand) };
      if (e.type === 'binary') {
        return { ...e, left: reuseFromAvail(e.left), right: reuseFromAvail(e.right) };
      }
      if (e.type === 'ternary') {
        return {
          ...e,
          condition: reuseFromAvail(e.condition),
          consequent: reuseFromAvail(e.consequent),
          alternate: reuseFromAvail(e.alternate),
        };
      }
      if (e.type === 'call') {
        return { ...e, args: e.args.map(reuseFromAvail) };
      }
      if (e.type === 'array') {
        return { ...e, elements: e.elements.map(reuseFromAvail) };
      }
      if (e.type === 'index') {
        return { ...e, target: reuseFromAvail(e.target), index: reuseFromAvail(e.index) };
      }
      if (e.type === 'member') {
        return { ...e, object: reuseFromAvail(e.object) };
      }
      if (e.type === 'string') {
        return e;
      }
      return {
        ...e,
        steps: e.steps.map((s) => ({ ...s, expr: reuseFromAvail(s.expr) })),
      };
    };

    // Intra-expression duplicate factoring (cost >= 4 occurring >= 2 times in a single expr)
    const factorLocalRepeats = (
      e: FbmslExpr,
      prelude: FbmslOperation[],
      orderIndex: number
    ): FbmslExpr => {
      const counts = new Map<string, { count: number; expr: FbmslExpr }>();
      const walk = (node: FbmslExpr) => {
        if (node.type === 'number' || node.type === 'ident') return;
        if (isPureCached(node) && exprCost(node) >= 4) {
          const k = exprKey(node);
          const cur = counts.get(k);
          if (cur) cur.count++;
          else counts.set(k, { count: 1, expr: node });
        }
        if (node.type === 'unary') walk(node.operand);
        else if (node.type === 'binary') {
          walk(node.left);
          walk(node.right);
        } else if (node.type === 'ternary') {
          walk(node.condition);
          walk(node.consequent);
          walk(node.alternate);
        } else if (node.type === 'call') node.args.forEach(walk);
        else if (node.type === 'array') node.elements.forEach(walk);
        else if (node.type === 'index') {
          walk(node.target);
          walk(node.index);
        } else if (node.type === 'member') walk(node.object);
      };
      walk(e);

      let curExpr = e;
      for (const [k, info] of counts) {
        if (info.count >= 2 && exprKey(curExpr) !== k) {
          const tName = freshTemp('cse');
          prelude.push(makeVarOp(tName, cloneExpr(info.expr), orderIndex, info.expr.span));
          curExpr = replaceSubexpr(curExpr, k, makeIdent(tName, info.expr.span));
          stats.cseCount++;
          break; // Re-run cleanly on next optimizer iteration if nested duplicates remain
        }
      }
      return curExpr;
    };

    const out: FbmslOperation[] = [];
    for (const op of ops) {
      if (op.kind === 'if' && op.branches) {
        const mutated = new Set<string>();
        for (const br of op.branches) collectMutatedVars(br.body, mutated);
        if (op.elseBody) collectMutatedVars(op.elseBody, mutated);
        const branches = op.branches.map((br) => ({
          ...br,
          condition: reuseFromAvail(br.condition),
          body: cseBlock(br.body),
        }));
        const elseBody = op.elseBody ? cseBlock(op.elseBody) : undefined;
        out.push({ ...op, branches, elseBody });
        for (const m of mutated) invalidate(m);
      } else if (op.kind === 'for' && op.loop) {
        const mutated = new Set<string>([op.loop.varName]);
        if (op.body) collectMutatedVars(op.body, mutated);
        const start = reuseFromAvail(op.loop.start);
        const end = reuseFromAvail(op.loop.end);
        const step = op.loop.step ? reuseFromAvail(op.loop.step) : null;
        const body = op.body ? cseBlock(op.body) : [];
        out.push({ ...op, loop: { ...op.loop, start, end, step }, body });
        for (const m of mutated) invalidate(m);
      } else if (op.kind === 'break' || op.kind === 'continue') {
        out.push(op);
      } else {
        const reused = reuseFromAvail(op.expr);
        const prelude: FbmslOperation[] = [];
        const factored = factorLocalRepeats(reused, prelude, op.orderIndex);
        out.push(...prelude);
        if (op.kind === 'variable' || op.kind === 'channel') {
          // Record any newly hoisted prelude temps into avail
          for (const p of prelude) {
            if (isPureCached(p.expr) && exprCost(p.expr) >= 2) {
              avail.set(exprKey(p.expr), {
                varName: p.target,
                deps: getRefsCached(p.expr).refs,
              });
            }
          }
          invalidate(op.target);
          const { refs } = getRefsCached(factored);
          if (
            op.kind === 'variable' &&
            isPureCached(factored) &&
            exprCost(factored) >= 2 &&
            !refs.has(op.target)
          ) {
            avail.set(exprKey(factored), { varName: op.target, deps: refs });
          }
        }
        out.push({ ...op, expr: factored });
      }
    }
    return out;
  };

  // Pass 6: Backward Dead-Code & Unused-Variable Elimination (DCE)
  const channelNames = new Set(program.init.channels.map((c) => c.variableName));
  const hasExplicitOutput = (ops: FbmslOperation[]): boolean => {
    for (const op of ops) {
      if (op.kind === 'output') return true;
      if (op.kind === 'if') {
        if (op.branches?.some((br) => hasExplicitOutput(br.body))) return true;
        if (op.elseBody && hasExplicitOutput(op.elseBody)) return true;
      }
      if (op.kind === 'for' && op.body && hasExplicitOutput(op.body)) return true;
    }
    return false;
  };

  const dceList = (
    ops: FbmslOperation[],
    liveAfter: Set<string>,
    protectLastAsResult: boolean
  ): { result: FbmslOperation[]; liveBefore: Set<string> } => {
    const live = new Set(liveAfter);
    const revOut: FbmslOperation[] = [];

    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i];
      if (op.kind === 'output') {
        const { refs } = getRefsCached(op.expr);
        refs.forEach((r) => live.add(r));
        revOut.push(op);
      } else if (op.kind === 'if' && op.branches) {
        const branchLiveUnion = new Set<string>(live);
        const newBranches: NonNullable<FbmslOperation['branches']> = [];
        for (const br of op.branches) {
          const { result: bBody, liveBefore } = dceList(br.body, live, false);
          liveBefore.forEach((r) => branchLiveUnion.add(r));
          getRefsCached(br.condition).refs.forEach((r) => branchLiveUnion.add(r));
          newBranches.push({ ...br, body: bBody });
        }
        let newElse: FbmslOperation[] | undefined;
        if (op.elseBody) {
          const { result: eBody, liveBefore } = dceList(op.elseBody, live, false);
          liveBefore.forEach((r) => branchLiveUnion.add(r));
          newElse = eBody;
        }
        if (
          newBranches.some((b) => b.body.length > 0) ||
          (newElse && newElse.length > 0)
        ) {
          revOut.push({ ...op, branches: newBranches, elseBody: newElse });
          live.clear();
          branchLiveUnion.forEach((r) => live.add(r));
        } else {
          stats.eliminatedDeadCode++;
        }
      } else if (op.kind === 'for' && op.loop && op.body) {
        // Compute fixpoint liveness across loop iterations (small body sizes, instant)
        const loopLiveOut = new Set(live);
        const bodyReads = new Set<string>();
        collectReadVarsInOps(op.body, bodyReads);
        bodyReads.forEach((r) => {
          if (r !== op.loop!.varName) loopLiveOut.add(r);
        });
        const { result: bBody, liveBefore } = dceList(op.body, loopLiveOut, false);
        if (bBody.length === 0) {
          stats.eliminatedDeadCode++;
          continue;
        }
        liveBefore.forEach((r) => {
          if (r !== op.loop!.varName) live.add(r);
        });
        getRefsCached(op.loop.start).refs.forEach((r) => live.add(r));
        getRefsCached(op.loop.end).refs.forEach((r) => live.add(r));
        if (op.loop.step) getRefsCached(op.loop.step).refs.forEach((r) => live.add(r));
        revOut.push({ ...op, body: bBody });
      } else if (op.kind === 'break' || op.kind === 'continue') {
        revOut.push(op);
      } else {
        const isLastAudioResult = protectLastAsResult && i === ops.length - 1;
        const isNeeded =
          op.kind === 'channel' ||
          op.kind === 'mask' ||
          op.kind === 'kernel' ||
          live.has(op.target) ||
          isLastAudioResult ||
          hasStatefulCalls(op.expr);
        if (!isNeeded) {
          stats.eliminatedDeadCode++;
          continue;
        }
        // Target is overwritten by this unconditional assignment before subsequent reads
        if (op.kind === 'variable') {
          live.delete(op.target);
        }
        const { refs } = getRefsCached(op.expr);
        refs.forEach((r) => live.add(r));
        revOut.push(op);
      }
    }

    revOut.reverse();
    return { result: revOut, liveBefore: live };
  };

  // Run optimization pipeline (fixed-point 2 rounds cleanly captures cascading gains)
  let ops = [...program.process.operations].sort((a, b) => a.orderIndex - b.orderIndex);
  ops = inlineOps(ops);
  const audioNeedsLast =
    program.render.mode === 'audio' && !hasExplicitOutput(ops);

  for (let pass = 0; pass < 2; pass++) {
    const snap =
      stats.foldedConstants +
      stats.algebraicSimplifications +
      stats.hoistedInvariants +
      stats.cseCount +
      stats.eliminatedDeadCode;
    ops = foldOps(ops, initConsts);
    ops = licmOps(ops);
    ops = cseBlock(ops);
    const liveAtExit = new Set<string>(channelNames);
    for (const m of program.process.masks ?? []) liveAtExit.add(m.name);
    if (program.render.mode === 'av') {
      liveAtExit.add('audio');
      liveAtExit.add('sound');
    }
    ops = dceList(ops, liveAtExit, audioNeedsLast).result;
    const afterSnap =
      stats.foldedConstants +
      stats.algebraicSimplifications +
      stats.hoistedInvariants +
      stats.cseCount +
      stats.eliminatedDeadCode;
    if (pass === 0 && afterSnap === snap) break;
  }

  // Reassign contiguous orderIndex for clean execution & display
  const reindex = (list: FbmslOperation[], start = 0): number => {
    let idx = start;
    for (const op of list) {
      op.orderIndex = idx++;
      if (op.kind === 'if' && op.branches) {
        for (const br of op.branches) idx = reindex(br.body, idx);
        if (op.elseBody) idx = reindex(op.elseBody, idx);
      } else if (op.kind === 'for' && op.body) {
        idx = reindex(op.body, idx);
      }
      if (op.kind === 'variable' || op.kind === 'channel') {
        op.references = Array.from(getRefsCached(op.expr).refs);
      }
    }
    return idx;
  };
  reindex(ops, 0);
  program.process.operations = ops;

  // Pass 7: Classify top-level pure single-assignment variable bindings as static or frame-uniform
  const staticVarNames = new Set<string>();
  const frameUniformVarNames = new Set<string>();

  const paramSet = new Set(program.init.params.map((p) => p.name));
  const initVarSet = new Set(program.init.variables.map((v) => v.name));
  const mutatedLater = new Map<string, number>();
  const countAssignments = (list: FbmslOperation[]) => {
    for (const op of list) {
      if (op.kind === 'variable' || op.kind === 'channel') {
        mutatedLater.set(op.target, (mutatedLater.get(op.target) ?? 0) + 1);
      }
      if (op.kind === 'if') {
        op.branches?.forEach((br) => countAssignments(br.body));
        if (op.elseBody) countAssignments(op.elseBody);
      } else if (op.kind === 'for' && op.loop) {
        mutatedLater.set(op.loop.varName, (mutatedLater.get(op.loop.varName) ?? 0) + 2);
        if (op.body) countAssignments(op.body);
      }
    }
  };
  countAssignments(ops);

  const knownStatic = new Set<string>([
    ...paramSet,
    ...initVarSet,
    ...Object.keys(MATH_CONSTANTS),
  ]);
  const knownFrameUniform = new Set<string>([...knownStatic, ...TEMPORAL_VARS]);

  for (const op of ops) {
    if (op.kind !== 'variable') continue;
    if ((mutatedLater.get(op.target) ?? 0) !== 1) continue;
    if (!isPureCached(op.expr)) continue;
    const { refs } = getRefsCached(op.expr);
    let allStatic = true;
    let allUniform = true;
    for (const r of refs) {
      if (SPATIAL_VARS.has(r)) {
        allStatic = false;
        allUniform = false;
        break;
      }
      if (!knownStatic.has(r)) allStatic = false;
      if (!knownFrameUniform.has(r)) allUniform = false;
    }
    if (allStatic) {
      staticVarNames.add(op.target);
      knownStatic.add(op.target);
      knownFrameUniform.add(op.target);
      stats.staticBindings++;
    } else if (allUniform) {
      frameUniformVarNames.add(op.target);
      knownFrameUniform.add(op.target);
      stats.frameUniformBindings++;
    }
  }

  const after = countOpStats(program.process.operations);
  stats.afterNodes = after.nodes;
  stats.afterOps = after.ops;

  return {
    program,
    stats,
    staticVarNames,
    frameUniformVarNames,
  };
}
