import { FbmslProgram } from '@languages/core/types';

export type PaletteMode =
  | 'all'
  | 'recents'
  | 'actions'
  | 'files'
  | 'symbols'
  | 'docs'
  | 'line'
  | 'math'
  | 'themes';

export interface ParsedPaletteQuery {
  mode: PaletteMode;
  term: string;
}

export function parsePaletteQuery(raw: string): ParsedPaletteQuery {
  const trimmedStart = raw.trimStart();
  if (trimmedStart.startsWith('~')) return { mode: 'recents', term: trimmedStart.slice(1).trim() };
  if (trimmedStart.startsWith('>')) return { mode: 'actions', term: trimmedStart.slice(1).trim() };
  if (trimmedStart.startsWith('#')) return { mode: 'files', term: trimmedStart.slice(1).trim() };
  if (trimmedStart.startsWith('@')) return { mode: 'symbols', term: trimmedStart.slice(1).trim() };
  if (trimmedStart.startsWith('?')) return { mode: 'docs', term: trimmedStart.slice(1).trim() };
  if (trimmedStart.startsWith(':')) return { mode: 'line', term: trimmedStart.slice(1).trim() };
  if (trimmedStart.startsWith('=')) return { mode: 'math', term: trimmedStart.slice(1).trim() };
  return { mode: 'all', term: raw.trim() };
}

export function parseLineJump(term: string, maxLines: number): { line: number; column: number } | null {
  const cleaned = term.trim();
  if (!cleaned) return null;
  const match = /^(\d+)(?:\s*:\s*(\d+))?$/.exec(cleaned);
  if (!match) return null;
  const rawLine = Number.parseInt(match[1], 10);
  const rawCol = match[2] ? Number.parseInt(match[2], 10) : 1;
  if (!Number.isFinite(rawLine) || rawLine < 1) return null;
  const safeMax = Math.max(1, maxLines);
  return {
    line: Math.min(safeMax, rawLine),
    column: Number.isFinite(rawCol) && rawCol >= 1 ? rawCol : 1,
  };
}

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
  phi: (1 + Math.sqrt(5)) / 2,
};

const MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  trunc: Math.trunc,
  sign: Math.sign,
  log: Math.log,
  ln: Math.log,
  log2: Math.log2,
  log10: Math.log10,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  hypot: Math.hypot,
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  rad: (deg) => (deg * Math.PI) / 180,
  deg: (rad) => (rad * 180) / Math.PI,
};

type MathToken =
  | { kind: 'num'; value: number }
  | { kind: 'id'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' };

function tokenizeMath(input: string): MathToken[] | null {
  const tokens: MathToken[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let sawDot = false;
      while (j < input.length && (/[0-9]/.test(input[j]) || (input[j] === '.' && !sawDot))) {
        if (input[j] === '.') sawDot = true;
        j++;
      }
      if (j < input.length && (input[j] === 'e' || input[j] === 'E')) {
        let k = j + 1;
        if (input[k] === '+' || input[k] === '-') k++;
        if (k < input.length && /[0-9]/.test(input[k])) {
          j = k;
          while (j < input.length && /[0-9]/.test(input[j])) j++;
        }
      }
      const num = Number(input.slice(i, j));
      if (!Number.isFinite(num)) return null;
      tokens.push({ kind: 'num', value: num });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i + 1;
      while (j < input.length && /[a-zA-Z0-9_]/.test(input[j])) j++;
      tokens.push({ kind: 'id', value: input.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (ch === '*' && input[i + 1] === '*') {
      tokens.push({ kind: 'op', value: '^' });
      i += 2;
      continue;
    }
    if ('+-*/%^'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

export function formatMathResult(value: number): string {
  if (Object.is(value, -0)) return '0';
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e12 || abs < 1e-7)) {
    return value.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Number(value.toPrecision(12));
  return String(rounded);
}

/**
 * Pure, safe recursive-descent arithmetic/math evaluator (never calls eval or Function).
 */
export function evaluatePaletteMath(raw: string): { value: number; formatted: string } | null {
  const input = raw.trim();
  if (!input || input.length > 160) return null;
  const tokens = tokenizeMath(input);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseAdd = (): number | null => {
    let left = parseMul();
    if (left === null) return null;
    while (peek()?.kind === 'op' && (peek() as { kind: 'op'; value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { kind: 'op'; value: string }).value;
      const right = parseMul();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseMul = (): number | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (peek()?.kind === 'op' && '*/%'.includes((peek() as { kind: 'op'; value: string }).value)) {
      const op = (consume() as { kind: 'op'; value: string }).value;
      const right = parseUnary();
      if (right === null) return null;
      if ((op === '/' || op === '%') && right === 0) return null;
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  };

  const parseUnary = (): number | null => {
    if (peek()?.kind === 'op') {
      const op = (peek() as { kind: 'op'; value: string }).value;
      if (op === '+' || op === '-') {
        consume();
        const inner = parseUnary();
        if (inner === null) return null;
        return op === '-' ? -inner : inner;
      }
    }
    return parsePow();
  };

  const parsePow = (): number | null => {
    const base = parsePrimary();
    if (base === null) return null;
    if (peek()?.kind === 'op' && (peek() as { kind: 'op'; value: string }).value === '^') {
      consume();
      const exp = parseUnary();
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.kind === 'num') {
      consume();
      return tok.value;
    }
    if (tok.kind === 'lparen') {
      consume();
      const val = parseAdd();
      if (val === null || peek()?.kind !== 'rparen') return null;
      consume();
      return val;
    }
    if (tok.kind === 'id') {
      consume();
      if (peek()?.kind === 'lparen') {
        const fn = MATH_FUNCTIONS[tok.value];
        if (!fn) return null;
        consume();
        const args: number[] = [];
        if (peek()?.kind !== 'rparen') {
          while (true) {
            const arg = parseAdd();
            if (arg === null) return null;
            args.push(arg);
            if (peek()?.kind === 'comma') {
              consume();
              continue;
            }
            break;
          }
        }
        if (peek()?.kind !== 'rparen') return null;
        consume();
        if (args.length === 0) return null;
        if (tok.value === 'clamp' && args.length !== 3) return null;
        if ((tok.value === 'pow' || tok.value === 'atan2') && args.length !== 2) return null;
        return fn(...args);
      }
      if (tok.value in MATH_CONSTANTS) return MATH_CONSTANTS[tok.value];
      return null;
    }
    return null;
  };

  const result = parseAdd();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return { value: result, formatted: formatMathResult(result) };
}

/**
 * Returns true only for queries that look like intentional inline math expressions
 * (so bare words like "e" or single numbers don't clutter normal search).
 */
export function looksLikeMathExpr(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) return false;
  if (!/[+\-*/%^()]/.test(s)) return false;
  return evaluatePaletteMath(s) !== null;
}

export interface ProgramSymbol {
  id: string;
  kind: 'param' | 'fn' | 'buffer' | 'mask' | 'layer' | 'object' | 'palette' | 'state' | 'glyph' | 'stage';
  name: string;
  detail: string;
  line: number;
  column: number;
}

export function extractProgramSymbols(program: FbmslProgram | null): ProgramSymbol[] {
  if (!program) return [];
  const out: ProgramSymbol[] = [];

  for (const p of program.init.params ?? []) {
    out.push({
      id: `sym-param-${p.name}-${p.span.line}`,
      kind: 'param',
      name: p.name,
      detail: `param ${p.defaultValue} [${p.min}..${p.max}] · L${p.span.line}`,
      line: p.span.line,
      column: p.span.column,
    });
  }

  for (const pal of program.init.palettes ?? []) {
    out.push({
      id: `sym-palette-${pal.name}-${pal.span.line}`,
      kind: 'palette',
      name: pal.name,
      detail: `palette (${pal.stops.length} stops) · L${pal.span.line}`,
      line: pal.span.line,
      column: pal.span.column,
    });
  }

  for (const st of program.init.states ?? []) {
    out.push({
      id: `sym-state-${st.name}-${st.span.line}`,
      kind: 'state',
      name: st.name,
      detail: `state (vec${st.dim}) · L${st.span.line}`,
      line: st.span.line,
      column: st.span.column,
    });
  }

  for (const g of program.init.glyphs ?? []) {
    out.push({
      id: `sym-glyph-${g.char}-${g.span.line}`,
      kind: 'glyph',
      name: `'${g.char}'`,
      detail: `macro-glyph · L${g.span.line}`,
      line: g.span.line,
      column: g.span.column,
    });
  }

  for (const obj of program.dictionary?.objects ?? []) {
    out.push({
      id: `sym-obj-${obj.name}-${obj.span.line}`,
      kind: 'object',
      name: obj.name,
      detail: `object (${Object.keys(obj.properties).length} props) · L${obj.span.line}`,
      line: obj.span.line,
      column: obj.span.column,
    });
  }

  for (const fn of program.process.functions ?? []) {
    out.push({
      id: `sym-fn-${fn.name}-${fn.span.line}`,
      kind: 'fn',
      name: `${fn.name}(${fn.params.join(', ')})`,
      detail: `function · L${fn.span.line}`,
      line: fn.span.line,
      column: fn.span.column,
    });
  }

  for (const buf of program.process.buffers ?? []) {
    out.push({
      id: `sym-buf-${buf.name}-${buf.span.line}`,
      kind: 'buffer',
      name: buf.name,
      detail: `buffer pass · L${buf.span.line}`,
      line: buf.span.line,
      column: buf.span.column,
    });
  }

  for (const mask of program.process.masks ?? []) {
    out.push({
      id: `sym-mask-${mask.name}-${mask.span.line}`,
      kind: 'mask',
      name: mask.name,
      detail: `mask · L${mask.span.line}`,
      line: mask.span.line,
      column: mask.span.column,
    });
  }

  for (const layer of program.process.layers ?? []) {
    out.push({
      id: `sym-layer-${layer.name}-${layer.span.line}`,
      kind: 'layer',
      name: layer.name,
      detail: `${layer.isMask ? 'mask layer' : `layer (${layer.blend ?? 'normal'})`} · L${layer.span.line}`,
      line: layer.span.line,
      column: layer.span.column,
    });
  }

  for (const item of program.post?.items ?? []) {
    if (item.kind === 'stage' && item.name) {
      out.push({
        id: `sym-stage-${item.name}-${item.span.line}`,
        kind: 'stage',
        name: item.name,
        detail: `post stage · L${item.span.line}`,
        line: item.span.line,
        column: item.span.column,
      });
    }
  }

  return out;
}
