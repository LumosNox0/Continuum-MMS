import { FbmslExpr, FbmslFunctionDecl, FbmslProgram, FbmslSpan } from './types';

/**
 * First-class symbolic differentiation & vector calculus compiler pass.
 *
 * Supported compile-time operators (zero runtime overhead):
 * - `deriv(f, varName)` -> df / d(varName)
 * - `ddx(f)` / `ddy(f)` -> partial derivatives w.r.t. x / y
 * - `grad(f)` / `grad(f, v1, v2)` / `grad(f, v1, v2, v3)` -> vec2(df/dx, df/dy) or vec3(...)
 * - `div(fx, fy)` / `div(fx, fy, fz)` -> divergence
 * - `curl(f)` -> divergence-free 2D curl-noise vector vec2(df/dy, -df/dx)
 * - `lap(f)` -> 2D Laplacian d2f/dx2 + d2f/dy2
 *
 * Uses exact symbolic calculus rules for arithmetic, trig, hyperbolic, exp, log,
 * sqrt, abs, pow, min/max, clamp, mix, smoothstep, hypot, and inlines user fns.
 * Falls back cleanly to central finite differences for black-box noise/samplers.
 */

const EPS_FD = 0.001;

const n = (v: number, span: FbmslSpan): FbmslExpr => ({ type: 'number', value: v, span });
const id = (name: string, span: FbmslSpan): FbmslExpr => ({ type: 'ident', name, span });

const isZero = (e: FbmslExpr): boolean => e.type === 'number' && e.value === 0;
const isOne = (e: FbmslExpr): boolean => e.type === 'number' && e.value === 1;

function add(a: FbmslExpr, b: FbmslExpr, span: FbmslSpan): FbmslExpr {
  if (isZero(a)) return b;
  if (isZero(b)) return a;
  if (a.type === 'number' && b.type === 'number') return n(a.value + b.value, span);
  return { type: 'binary', op: '+', left: a, right: b, span };
}

function sub(a: FbmslExpr, b: FbmslExpr, span: FbmslSpan): FbmslExpr {
  if (isZero(b)) return a;
  if (isZero(a)) return neg(b, span);
  if (a.type === 'number' && b.type === 'number') return n(a.value - b.value, span);
  return { type: 'binary', op: '-', left: a, right: b, span };
}

function mul(a: FbmslExpr, b: FbmslExpr, span: FbmslSpan): FbmslExpr {
  if (isZero(a) || isZero(b)) return n(0, span);
  if (isOne(a)) return b;
  if (isOne(b)) return a;
  if (a.type === 'number' && b.type === 'number') return n(a.value * b.value, span);
  return { type: 'binary', op: '*', left: a, right: b, span };
}

function div(a: FbmslExpr, b: FbmslExpr, span: FbmslSpan): FbmslExpr {
  if (isZero(a)) return n(0, span);
  if (isOne(b)) return a;
  if (a.type === 'number' && b.type === 'number' && b.value !== 0) return n(a.value / b.value, span);
  return { type: 'binary', op: '/', left: a, right: b, span };
}

function neg(a: FbmslExpr, span: FbmslSpan): FbmslExpr {
  if (isZero(a)) return a;
  if (a.type === 'number') return n(-a.value, span);
  if (a.type === 'unary' && a.op === '-') return a.operand;
  return { type: 'unary', op: '-', operand: a, span };
}

function call(name: string, args: FbmslExpr[], span: FbmslSpan): FbmslExpr {
  return { type: 'call', name, args, span };
}

function substituteVar(expr: FbmslExpr, target: string, replacement: FbmslExpr): FbmslExpr {
  switch (expr.type) {
    case 'number':
    case 'string':
      return expr;
    case 'ident':
      return expr.name === target ? replacement : expr;
    case 'unary':
      return { ...expr, operand: substituteVar(expr.operand, target, replacement) };
    case 'binary':
      return {
        ...expr,
        left: substituteVar(expr.left, target, replacement),
        right: substituteVar(expr.right, target, replacement),
      };
    case 'ternary':
      return {
        ...expr,
        condition: substituteVar(expr.condition, target, replacement),
        consequent: substituteVar(expr.consequent, target, replacement),
        alternate: substituteVar(expr.alternate, target, replacement),
      };
    case 'call':
      return { ...expr, args: expr.args.map((a) => substituteVar(a, target, replacement)) };
    case 'array':
      return { ...expr, elements: expr.elements.map((a) => substituteVar(a, target, replacement)) };
    case 'index':
      return {
        ...expr,
        target: substituteVar(expr.target, target, replacement),
        index: substituteVar(expr.index, target, replacement),
      };
    case 'member':
      return { ...expr, object: substituteVar(expr.object, target, replacement) };
    case 'compose':
      return {
        ...expr,
        steps: expr.steps.map((s) => ({ ...s, expr: substituteVar(s.expr, target, replacement) })),
      };
  }
}

function centralDiff(expr: FbmslExpr, varName: string, span: FbmslSpan): FbmslExpr {
  const plus = substituteVar(expr, varName, add(id(varName, span), n(EPS_FD, span), span));
  const minus = substituteVar(expr, varName, sub(id(varName, span), n(EPS_FD, span), span));
  return div(sub(plus, minus, span), n(2 * EPS_FD, span), span);
}

function dependsOnVar(expr: FbmslExpr, varName: string): boolean {
  switch (expr.type) {
    case 'number':
    case 'string':
      return false;
    case 'ident':
      return expr.name === varName || (varName === 'x' || varName === 'y' ? expr.name === 'r' || expr.name === 'theta' : false);
    case 'unary':
      return dependsOnVar(expr.operand, varName);
    case 'binary':
      return dependsOnVar(expr.left, varName) || dependsOnVar(expr.right, varName);
    case 'ternary':
      return (
        dependsOnVar(expr.condition, varName) ||
        dependsOnVar(expr.consequent, varName) ||
        dependsOnVar(expr.alternate, varName)
      );
    case 'call':
      return expr.args.some((a) => dependsOnVar(a, varName));
    case 'array':
      return expr.elements.some((a) => dependsOnVar(a, varName));
    case 'index':
      return dependsOnVar(expr.target, varName) || dependsOnVar(expr.index, varName);
    case 'member':
      return dependsOnVar(expr.object, varName);
    case 'compose':
      return expr.steps.some((s) => dependsOnVar(s.expr, varName));
  }
}

/**
 * Computes symbolic derivative df/d(varName), falling back to central finite differences
 * for black-box noise/texture/external samplers.
 */
export function differentiateExpr(
  expr: FbmslExpr,
  varName: string,
  fnMap?: Map<string, FbmslFunctionDecl>,
  depth = 0
): FbmslExpr {
  const sp = expr.span;
  if (depth > 18) return centralDiff(expr, varName, sp);
  if (!dependsOnVar(expr, varName)) return n(0, sp);

  switch (expr.type) {
    case 'number':
    case 'string':
      return n(0, sp);
    case 'ident': {
      if (expr.name === varName) return n(1, sp);
      // Handle implicit polar coordinates r = hypot(x, y), theta = atan2(y, x)
      if (expr.name === 'r' && varName === 'x') return div(id('x', sp), call('max', [id('r', sp), n(1e-5, sp)], sp), sp);
      if (expr.name === 'r' && varName === 'y') return div(id('y', sp), call('max', [id('r', sp), n(1e-5, sp)], sp), sp);
      if (expr.name === 'theta' && varName === 'x') {
        const r2 = call('max', [add(mul(id('x', sp), id('x', sp), sp), mul(id('y', sp), id('y', sp), sp), sp), n(1e-5, sp)], sp);
        return div(neg(id('y', sp), sp), r2, sp);
      }
      if (expr.name === 'theta' && varName === 'y') {
        const r2 = call('max', [add(mul(id('x', sp), id('x', sp), sp), mul(id('y', sp), id('y', sp), sp), sp), n(1e-5, sp)], sp);
        return div(id('x', sp), r2, sp);
      }
      return n(0, sp);
    }
    case 'unary':
      if (expr.op === '-') return neg(differentiateExpr(expr.operand, varName, fnMap, depth + 1), sp);
      return n(0, sp);
    case 'binary': {
      const f = expr.left;
      const g = expr.right;
      const df = differentiateExpr(f, varName, fnMap, depth + 1);
      const dg = differentiateExpr(g, varName, fnMap, depth + 1);
      switch (expr.op) {
        case '+': return add(df, dg, sp);
        case '-': return sub(df, dg, sp);
        case '*': return add(mul(df, g, sp), mul(f, dg, sp), sp);
        case '/': return div(sub(mul(df, g, sp), mul(f, dg, sp), sp), mul(g, g, sp), sp);
        case '^': {
          if (!dependsOnVar(g, varName)) {
            // d(f^c) = c * f^(c-1) * df
            const expMinus1 = sub(g, n(1, sp), sp);
            return mul(mul(g, { type: 'binary', op: '^', left: f, right: expMinus1, span: sp }, sp), df, sp);
          }
          // General f^g: f^g * (dg * log(max(abs(f), 1e-6)) + g * df / max(f, 1e-6))
          const lnF = call('log', [call('max', [call('abs', [f], sp), n(1e-6, sp)], sp)], sp);
          return mul(expr, add(mul(dg, lnF, sp), div(mul(g, df, sp), f, sp), sp), sp);
        }
        default:
          return n(0, sp);
      }
    }
    case 'ternary':
      return {
        type: 'ternary',
        condition: expr.condition,
        consequent: differentiateExpr(expr.consequent, varName, fnMap, depth + 1),
        alternate: differentiateExpr(expr.alternate, varName, fnMap, depth + 1),
        span: sp,
      };
    case 'call': {
      const args = expr.args;
      const a0 = args[0];
      const d0 = a0 ? differentiateExpr(a0, varName, fnMap, depth + 1) : n(0, sp);
      switch (expr.name) {
        case 'sin': return mul(call('cos', [a0], sp), d0, sp);
        case 'cos': return mul(neg(call('sin', [a0], sp), sp), d0, sp);
        case 'tan': {
          const c = call('cos', [a0], sp);
          return div(d0, call('max', [mul(c, c, sp), n(1e-5, sp)], sp), sp);
        }
        case 'exp': return mul(expr, d0, sp);
        case 'log': return div(d0, call('max', [call('abs', [a0], sp), n(1e-6, sp)], sp), sp);
        case 'sqrt': return div(d0, mul(n(2, sp), call('max', [expr, n(1e-5, sp)], sp), sp), sp);
        case 'abs': return mul(call('sign', [a0], sp), d0, sp);
        case 'tanh': {
          const th = expr;
          return mul(sub(n(1, sp), mul(th, th, sp), sp), d0, sp);
        }
        case 'pow': {
          if (args.length < 2) return n(0, sp);
          return differentiateExpr({ type: 'binary', op: '^', left: args[0], right: args[1], span: sp }, varName, fnMap, depth + 1);
        }
        case 'hypot':
        case 'len2': {
          if (args.length < 2) return n(0, sp);
          const a1 = args[1];
          const d1 = differentiateExpr(a1, varName, fnMap, depth + 1);
          const denom = call('max', [expr, n(1e-5, sp)], sp);
          return div(add(mul(a0, d0, sp), mul(a1, d1, sp), sp), denom, sp);
        }
        case 'len3': {
          if (args.length < 3) return n(0, sp);
          const a1 = args[1];
          const a2 = args[2];
          const d1 = differentiateExpr(a1, varName, fnMap, depth + 1);
          const d2 = differentiateExpr(a2, varName, fnMap, depth + 1);
          const denom = call('max', [expr, n(1e-5, sp)], sp);
          return div(add(add(mul(a0, d0, sp), mul(a1, d1, sp), sp), mul(a2, d2, sp), sp), denom, sp);
        }
        case 'mix':
        case 'lerp': {
          if (args.length < 3) return n(0, sp);
          const a1 = args[1];
          const a2 = args[2];
          const d1 = differentiateExpr(a1, varName, fnMap, depth + 1);
          const d2 = differentiateExpr(a2, varName, fnMap, depth + 1);
          return add(add(mul(sub(n(1, sp), a2, sp), d0, sp), mul(a2, d1, sp), sp), mul(sub(a1, a0, sp), d2, sp), sp);
        }
        case 'clamp': {
          if (args.length < 3) return d0;
          const lo = args[1];
          const hi = args[2];
          return {
            type: 'ternary',
            condition: {
              type: 'binary',
              op: '&&',
              left: { type: 'binary', op: '>', left: a0, right: lo, span: sp },
              right: { type: 'binary', op: '<', left: a0, right: hi, span: sp },
              span: sp,
            },
            consequent: d0,
            alternate: n(0, sp),
            span: sp,
          };
        }
        case 'min': {
          if (args.length < 2) return d0;
          const d1 = differentiateExpr(args[1], varName, fnMap, depth + 1);
          return {
            type: 'ternary',
            condition: { type: 'binary', op: '<', left: a0, right: args[1], span: sp },
            consequent: d0,
            alternate: d1,
            span: sp,
          };
        }
        case 'max': {
          if (args.length < 2) return d0;
          const d1 = differentiateExpr(args[1], varName, fnMap, depth + 1);
          return {
            type: 'ternary',
            condition: { type: 'binary', op: '>', left: a0, right: args[1], span: sp },
            consequent: d0,
            alternate: d1,
            span: sp,
          };
        }
        case 'floor':
        case 'ceil':
        case 'round':
        case 'sign':
        case 'step':
          return n(0, sp);
        default: {
          // Inline user-defined function if known, then differentiate analytically
          const ufn = fnMap?.get(expr.name);
          if (ufn && ufn.params.length === args.length) {
            let body = ufn.body;
            for (let i = 0; i < ufn.params.length; i++) {
              body = substituteVar(body, ufn.params[i], args[i]);
            }
            return differentiateExpr(body, varName, fnMap, depth + 1);
          }
          // Black-box fallback (fbm, noise, snoise, perlin, sd_*, sample_img, etc.)
          return centralDiff(expr, varName, sp);
        }
      }
    }
    default:
      return centralDiff(expr, varName, sp);
  }
}

export function expandAutodiffInExpr(
  expr: FbmslExpr,
  fnMap?: Map<string, FbmslFunctionDecl>
): FbmslExpr {
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'ident':
      return expr;
    case 'unary':
      return { ...expr, operand: expandAutodiffInExpr(expr.operand, fnMap) };
    case 'binary':
      return {
        ...expr,
        left: expandAutodiffInExpr(expr.left, fnMap),
        right: expandAutodiffInExpr(expr.right, fnMap),
      };
    case 'ternary':
      return {
        ...expr,
        condition: expandAutodiffInExpr(expr.condition, fnMap),
        consequent: expandAutodiffInExpr(expr.consequent, fnMap),
        alternate: expandAutodiffInExpr(expr.alternate, fnMap),
      };
    case 'array':
      return { ...expr, elements: expr.elements.map((e) => expandAutodiffInExpr(e, fnMap)) };
    case 'index':
      return {
        ...expr,
        target: expandAutodiffInExpr(expr.target, fnMap),
        index: expandAutodiffInExpr(expr.index, fnMap),
      };
    case 'member':
      return { ...expr, object: expandAutodiffInExpr(expr.object, fnMap) };
    case 'compose':
      return {
        ...expr,
        steps: expr.steps.map((s) => ({ ...s, expr: expandAutodiffInExpr(s.expr, fnMap) })),
      };
    case 'call': {
      const sp = expr.span;
      const nm = expr.name;
      if (nm === 'deriv' && expr.args.length >= 2) {
        const f = expandAutodiffInExpr(expr.args[0], fnMap);
        const vArg = expr.args[1];
        const vName = vArg.type === 'ident' ? vArg.name : vArg.type === 'string' ? vArg.value : 'x';
        return differentiateExpr(f, vName, fnMap);
      }
      if (nm === 'ddx' && expr.args.length >= 1) {
        return differentiateExpr(expandAutodiffInExpr(expr.args[0], fnMap), 'x', fnMap);
      }
      if (nm === 'ddy' && expr.args.length >= 1) {
        return differentiateExpr(expandAutodiffInExpr(expr.args[0], fnMap), 'y', fnMap);
      }
      if (nm === 'grad' && expr.args.length >= 1) {
        const f = expandAutodiffInExpr(expr.args[0], fnMap);
        const vars = expr.args.slice(1).map((a) => (a.type === 'ident' ? a.name : a.type === 'string' ? a.value : 'x'));
        if (vars.length === 3) {
          return call('vec3', [
            differentiateExpr(f, vars[0], fnMap),
            differentiateExpr(f, vars[1], fnMap),
            differentiateExpr(f, vars[2], fnMap),
          ], sp);
        }
        const vx = vars[0] ?? 'x';
        const vy = vars[1] ?? 'y';
        return call('vec2', [
          differentiateExpr(f, vx, fnMap),
          differentiateExpr(f, vy, fnMap),
        ], sp);
      }
      if (nm === 'curl' && expr.args.length >= 1) {
        const f = expandAutodiffInExpr(expr.args[0], fnMap);
        return call('vec2', [
          differentiateExpr(f, 'y', fnMap),
          neg(differentiateExpr(f, 'x', fnMap), sp),
        ], sp);
      }
      if (nm === 'div' && expr.args.length >= 2) {
        const fx = expandAutodiffInExpr(expr.args[0], fnMap);
        const fy = expandAutodiffInExpr(expr.args[1], fnMap);
        const base = add(differentiateExpr(fx, 'x', fnMap), differentiateExpr(fy, 'y', fnMap), sp);
        if (expr.args.length >= 3) {
          const fz = expandAutodiffInExpr(expr.args[2], fnMap);
          return add(base, differentiateExpr(fz, 'z', fnMap), sp);
        }
        return base;
      }
      if (nm === 'lap' && expr.args.length >= 1) {
        const f = expandAutodiffInExpr(expr.args[0], fnMap);
        const d2x = differentiateExpr(differentiateExpr(f, 'x', fnMap), 'x', fnMap);
        const d2y = differentiateExpr(differentiateExpr(f, 'y', fnMap), 'y', fnMap);
        return add(d2x, d2y, sp);
      }
      return { ...expr, args: expr.args.map((a) => expandAutodiffInExpr(a, fnMap)) };
    }
  }
}

function inlineVarBindings(
  expr: FbmslExpr,
  varMap: Map<string, FbmslExpr>,
  varName: string,
  depth = 0
): FbmslExpr {
  if (depth > 8 || varMap.size === 0) return expr;
  switch (expr.type) {
    case 'number':
    case 'string':
      return expr;
    case 'ident': {
      if (expr.name === varName) return expr;
      const bound = varMap.get(expr.name);
      if (!bound) return expr;
      return inlineVarBindings(bound, varMap, varName, depth + 1);
    }
    case 'unary':
      return { ...expr, operand: inlineVarBindings(expr.operand, varMap, varName, depth + 1) };
    case 'binary':
      return {
        ...expr,
        left: inlineVarBindings(expr.left, varMap, varName, depth + 1),
        right: inlineVarBindings(expr.right, varMap, varName, depth + 1),
      };
    case 'ternary':
      return {
        ...expr,
        condition: inlineVarBindings(expr.condition, varMap, varName, depth + 1),
        consequent: inlineVarBindings(expr.consequent, varMap, varName, depth + 1),
        alternate: inlineVarBindings(expr.alternate, varMap, varName, depth + 1),
      };
    case 'call':
      return {
        ...expr,
        args: expr.args.map((a) => inlineVarBindings(a, varMap, varName, depth + 1)),
      };
    case 'array':
      return { ...expr, elements: expr.elements.map((e) => inlineVarBindings(e, varMap, varName, depth + 1)) };
    case 'index':
      return {
        ...expr,
        target: inlineVarBindings(expr.target, varMap, varName, depth + 1),
        index: inlineVarBindings(expr.index, varMap, varName, depth + 1),
      };
    case 'member':
      return { ...expr, object: inlineVarBindings(expr.object, varMap, varName, depth + 1) };
    case 'compose':
      return { ...expr, steps: expr.steps.map((s) => ({ ...s, expr: inlineVarBindings(s.expr, varMap, varName, depth + 1) })) };
  }
}

export function expandAutodiffInProgram(program: FbmslProgram): void {
  const fnMap = new Map<string, FbmslFunctionDecl>();
  for (const fn of program.process.functions) fnMap.set(fn.name, fn);

  const expandCallWithVars = (expr: FbmslExpr, varMap: Map<string, FbmslExpr>): FbmslExpr => {
    switch (expr.type) {
      case 'number':
      case 'string':
      case 'ident':
        return expr;
      case 'unary':
        return { ...expr, operand: expandCallWithVars(expr.operand, varMap) };
      case 'binary':
        return {
          ...expr,
          left: expandCallWithVars(expr.left, varMap),
          right: expandCallWithVars(expr.right, varMap),
        };
      case 'ternary':
        return {
          ...expr,
          condition: expandCallWithVars(expr.condition, varMap),
          consequent: expandCallWithVars(expr.consequent, varMap),
          alternate: expandCallWithVars(expr.alternate, varMap),
        };
      case 'array':
        return { ...expr, elements: expr.elements.map((e) => expandCallWithVars(e, varMap)) };
      case 'index':
        return {
          ...expr,
          target: expandCallWithVars(expr.target, varMap),
          index: expandCallWithVars(expr.index, varMap),
        };
      case 'member':
        return { ...expr, object: expandCallWithVars(expr.object, varMap) };
      case 'compose':
        return { ...expr, steps: expr.steps.map((s) => ({ ...s, expr: expandCallWithVars(s.expr, varMap) })) };
      case 'call': {
        const sp = expr.span;
        const nm = expr.name;
        if (nm === 'deriv' && expr.args.length >= 2) {
          const vArg = expr.args[1];
          const vName = vArg.type === 'ident' ? vArg.name : vArg.type === 'string' ? vArg.value : 'x';
          const f = inlineVarBindings(expandCallWithVars(expr.args[0], varMap), varMap, vName);
          return differentiateExpr(f, vName, fnMap);
        }
        if (nm === 'ddx' && expr.args.length >= 1) {
          const f = inlineVarBindings(expandCallWithVars(expr.args[0], varMap), varMap, 'x');
          return differentiateExpr(f, 'x', fnMap);
        }
        if (nm === 'ddy' && expr.args.length >= 1) {
          const f = inlineVarBindings(expandCallWithVars(expr.args[0], varMap), varMap, 'y');
          return differentiateExpr(f, 'y', fnMap);
        }
        if (nm === 'grad' && expr.args.length >= 1) {
          const rawF = expandCallWithVars(expr.args[0], varMap);
          const vars = expr.args.slice(1).map((a) => (a.type === 'ident' ? a.name : a.type === 'string' ? a.value : 'x'));
          if (vars.length === 3) {
            return call('vec3', [
              differentiateExpr(inlineVarBindings(rawF, varMap, vars[0]), vars[0], fnMap),
              differentiateExpr(inlineVarBindings(rawF, varMap, vars[1]), vars[1], fnMap),
              differentiateExpr(inlineVarBindings(rawF, varMap, vars[2]), vars[2], fnMap),
            ], sp);
          }
          const vx = vars[0] ?? 'x';
          const vy = vars[1] ?? 'y';
          return call('vec2', [
            differentiateExpr(inlineVarBindings(rawF, varMap, vx), vx, fnMap),
            differentiateExpr(inlineVarBindings(rawF, varMap, vy), vy, fnMap),
          ], sp);
        }
        if (nm === 'curl' && expr.args.length >= 1) {
          const rawF = expandCallWithVars(expr.args[0], varMap);
          return call('vec2', [
            differentiateExpr(inlineVarBindings(rawF, varMap, 'y'), 'y', fnMap),
            neg(differentiateExpr(inlineVarBindings(rawF, varMap, 'x'), 'x', fnMap), sp),
          ], sp);
        }
        if (nm === 'div' && expr.args.length >= 2) {
          const fx = inlineVarBindings(expandCallWithVars(expr.args[0], varMap), varMap, 'x');
          const fy = inlineVarBindings(expandCallWithVars(expr.args[1], varMap), varMap, 'y');
          const base = add(differentiateExpr(fx, 'x', fnMap), differentiateExpr(fy, 'y', fnMap), sp);
          if (expr.args.length >= 3) {
            const fz = inlineVarBindings(expandCallWithVars(expr.args[2], varMap), varMap, 'z');
            return add(base, differentiateExpr(fz, 'z', fnMap), sp);
          }
          return base;
        }
        if (nm === 'lap' && expr.args.length >= 1) {
          const rawF = expandCallWithVars(expr.args[0], varMap);
          const fx = inlineVarBindings(rawF, varMap, 'x');
          const fy = inlineVarBindings(rawF, varMap, 'y');
          const d2x = differentiateExpr(differentiateExpr(fx, 'x', fnMap), 'x', fnMap);
          const d2y = differentiateExpr(differentiateExpr(fy, 'y', fnMap), 'y', fnMap);
          return add(d2x, d2y, sp);
        }
        return { ...expr, args: expr.args.map((a) => expandCallWithVars(a, varMap)) };
      }
    }
  };

  const visitOpList = (ops: FbmslProgram['process']['operations'], parentVars: Map<string, FbmslExpr>) => {
    const localVars = new Map<string, FbmslExpr>(parentVars);
    for (const op of ops) {
      op.expr = expandCallWithVars(op.expr, localVars);
      if (op.branches) {
        for (const b of op.branches) {
          b.condition = expandCallWithVars(b.condition, localVars);
          visitOpList(b.body, localVars);
        }
      }
      if (op.elseBody) visitOpList(op.elseBody, localVars);
      if (op.body) visitOpList(op.body, localVars);
      if ((op.kind === 'variable' || op.kind === 'mask') && op.target) {
        localVars.set(op.target, op.expr);
      }
    }
  };

  for (const fn of program.process.functions) fn.body = expandAutodiffInExpr(fn.body, fnMap);
  const emptyVars = new Map<string, FbmslExpr>();
  for (const buf of program.process.buffers ?? []) visitOpList(buf.operations, emptyVars);
  for (const m of program.process.masks ?? []) m.expr = expandCallWithVars(m.expr, emptyVars);
  visitOpList(program.process.operations, emptyVars);
  if (program.post) {
    const postVars = new Map<string, FbmslExpr>();
    for (const item of program.post.items) {
      if (item.mask) {
        item.mask.expr = expandCallWithVars(item.mask.expr, postVars);
        postVars.set(item.mask.name, item.mask.expr);
      }
      if (item.maskExpr) item.maskExpr = expandCallWithVars(item.maskExpr, postVars);
      if (item.op) visitOpList([item.op], postVars);
      if (item.operations) visitOpList(item.operations, postVars);
    }
  }
}
