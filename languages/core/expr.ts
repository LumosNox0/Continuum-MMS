import {
  FbmslComposeStep,
  FbmslDiagnostic,
  FbmslExpr,
  FbmslSpan,
  FbmslVariant,
} from './types';
import { FbmslToken } from './lexer';

export class FbmslParseError extends Error {
  code: string;
  line: number;
  column: number;
  constructor(code: string, message: string, line: number, column: number) {
    super(message);
    this.code = code;
    this.line = line;
    this.column = column;
  }
}

export class FbmslTokenCursor {
  readonly tokens: FbmslToken[];
  readonly variant: FbmslVariant;
  pos = 0;

  constructor(tokens: FbmslToken[], variant: FbmslVariant) {
    this.tokens = tokens;
    this.variant = variant;
  }

  peek(offset = 0): FbmslToken {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  advance(): FbmslToken {
    const t = this.tokens[this.pos];
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }

  skipNewlines(): void {
    while (this.peek().kind === 'newline') this.advance();
  }

  skipSeparators(): void {
    while (
      this.peek().kind === 'newline' ||
      (this.peek().kind === 'punctuation' && this.peek().value === ';')
    ) {
      this.advance();
    }
  }

  match(kind: FbmslToken['kind'], value?: string): FbmslToken | null {
    const t = this.peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      return this.advance();
    }
    return null;
  }

  expect(kind: FbmslToken['kind'], value?: string, code = 'FBMSL_EXPECTED', msg?: string): FbmslToken {
    const t = this.peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      return this.advance();
    }
    throw new FbmslParseError(
      code,
      msg ?? `Expected ${value ? `'${value}'` : kind}, found '${t.value || 'end of file'}'.`,
      t.span.line,
      t.span.column
    );
  }
}

export function unquoteString(raw: string): string {
  if (raw.length >= 2 && (raw[0] === '"' || raw[0] === "'")) {
    return raw.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return raw;
}

/**
 * Shared FBMSL mathematical expression parser.
 * Supports:
 * - Standard operator precedence (ternary, ||, &&, comparisons, +-, * / %, unary, ^ / **)
 * - Note: both `^` and `**` parse to right-associative exponentiation `^`.
 * - Function calls including spatial/temporal primitives `sample(ch, dx, dy)` and `prev(ch)`
 * - Ordered composition blocks:
 *   `{ x, y, t; seed_expr; + expr; * expr; ... }`
 *   preserving exact sequential evaluation order!
 */
export function parseFbmslExpr(cursor: FbmslTokenCursor, allowCompose = true): FbmslExpr {
  return parseTernary(cursor, allowCompose);
}

function parseTernary(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  const start = c.peek();
  if (start.kind === 'identifier' && start.value === 'if') {
    c.advance();
    c.skipNewlines();
    const cond = parseFbmslExpr(c, false);
    c.skipNewlines();
    c.expect('identifier', 'then', 'FBMSL_IF_THEN', "Expected 'then' after condition in if expression.");
    c.skipNewlines();
    const consequent = parseFbmslExpr(c, allowCompose);
    c.skipNewlines();
    c.expect('identifier', 'else', 'FBMSL_IF_ELSE', "Expected 'else' branch in if expression.");
    c.skipNewlines();
    const alternate = parseFbmslExpr(c, allowCompose);
    return { type: 'ternary', condition: cond, consequent, alternate, span: start.span };
  }

  const cond = parseLogicalOr(c, allowCompose);
  if (c.match('operator', '?')) {
    c.skipNewlines();
    const consequent = parseFbmslExpr(c, allowCompose);
    c.skipNewlines();
    c.expect('punctuation', ':', 'FBMSL_TERNARY_COLON', "Expected ':' in conditional expression.");
    c.skipNewlines();
    const alternate = parseFbmslExpr(c, allowCompose);
    return { type: 'ternary', condition: cond, consequent, alternate, span: cond.span };
  }
  return cond;
}

function parseLogicalOr(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let left = parseLogicalAnd(c, allowCompose);
  while (c.match('operator', '||')) {
    c.skipNewlines();
    const right = parseLogicalAnd(c, allowCompose);
    left = { type: 'binary', op: '||', left, right, span: left.span };
  }
  return left;
}

function parseLogicalAnd(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let left = parseComparison(c, allowCompose);
  while (c.match('operator', '&&')) {
    c.skipNewlines();
    const right = parseComparison(c, allowCompose);
    left = { type: 'binary', op: '&&', left, right, span: left.span };
  }
  return left;
}

function parseComparison(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let left = parseAdditive(c, allowCompose);
  while (
    c.peek().kind === 'operator' &&
    ['<', '<=', '>', '>=', '==', '!='].includes(c.peek().value)
  ) {
    const op = c.advance().value as '<' | '<=' | '>' | '>=' | '==' | '!=';
    c.skipNewlines();
    const right = parseAdditive(c, allowCompose);
    left = { type: 'binary', op, left, right, span: left.span };
  }
  return left;
}

function parseAdditive(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let left = parseMultiplicative(c, allowCompose);
  while (c.peek().kind === 'operator' && (c.peek().value === '+' || c.peek().value === '-')) {
    const op = c.advance().value as '+' | '-';
    c.skipNewlines();
    const right = parseMultiplicative(c, allowCompose);
    left = { type: 'binary', op, left, right, span: left.span };
  }
  return left;
}

function parseMultiplicative(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let left = parseUnary(c, allowCompose);
  while (
    c.peek().kind === 'operator' &&
    (c.peek().value === '*' || c.peek().value === '/' || c.peek().value === '%')
  ) {
    const op = c.advance().value as '*' | '/' | '%';
    c.skipNewlines();
    const right = parseUnary(c, allowCompose);
    left = { type: 'binary', op, left, right, span: left.span };
  }
  return left;
}

function parseUnary(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  const t = c.peek();
  if (t.kind === 'operator' && (t.value === '-' || t.value === '!')) {
    c.advance();
    const operand = parseUnary(c, allowCompose);
    return { type: 'unary', op: t.value as '-' | '!', operand, span: t.span };
  }
  if (c.match('operator', '+')) {
    return parseUnary(c, allowCompose);
  }
  return parsePower(c, allowCompose);
}

const NON_IMPLICIT_FOLLOWERS = new Set([
  'in',
  'step',
  'as',
  'program',
  'init',
  'process',
  'render',
  'identity',
  'plugins',
  'define',
  'samples',
  'functions',
  'execute',
  'fn',
  'let',
  'output',
  'param',
  'use',
  'if',
  'then',
  'else',
  'for',
  'to',
  'loop',
  'repeat',
  'end',
  'break',
  'continue',
  'palette',
  'gradient',
]);

function checkNoImplicitMultiplication(c: FbmslTokenCursor, prevTokKind: string, prevLine: number): void {
  const next = c.peek();
  if (next.kind === 'eof' || next.kind === 'newline' || next.span.line !== prevLine) return;

  if (next.kind === 'identifier' && NON_IMPLICIT_FOLLOWERS.has(next.value)) {
    return;
  }

  // Case 1: number followed directly by identifier or '('  e.g. `2x`, `2(x+y)`
  if (prevTokKind === 'number' && (next.kind === 'identifier' || (next.kind === 'punctuation' && next.value === '('))) {
    throw new FbmslParseError(
      'FBMSL_IMPLICIT_MULTIPLICATION',
      `Implicit multiplication is not permitted before '${next.value}'. Use an explicit '*' operator.`,
      next.span.line,
      next.span.column
    );
  }

  // Case 2: closing ')' followed directly by identifier, number, or '('  e.g. `(x+y)t`, `(x+y)(a+b)`, `(x)2`
  if (prevTokKind === 'rparen' && (next.kind === 'identifier' || next.kind === 'number' || (next.kind === 'punctuation' && next.value === '('))) {
    throw new FbmslParseError(
      'FBMSL_IMPLICIT_MULTIPLICATION',
      `Implicit multiplication is not permitted before '${next.value}'. Use an explicit '*' operator.`,
      next.span.line,
      next.span.column
    );
  }

  // Case 3: identifier followed directly by another identifier or number (same line) e.g. `x y`
  if (prevTokKind === 'ident' && (next.kind === 'identifier' || next.kind === 'number')) {
    throw new FbmslParseError(
      'FBMSL_IMPLICIT_MULTIPLICATION',
      `Implicit multiplication is not permitted between adjacent terms before '${next.value}'. Use an explicit '*' operator.`,
      next.span.line,
      next.span.column
    );
  }
}

function parsePostfix(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let expr = parsePrimary(c, allowCompose);
  while (true) {
    if (c.match('punctuation', '[')) {
      c.skipNewlines();
      const index = parseFbmslExpr(c, allowCompose);
      c.skipNewlines();
      c.expect('punctuation', ']', 'FBMSL_UNCLOSED_INDEX', "Expected closing ']' in index expression.");
      expr = { type: 'index', target: expr, index, span: expr.span };
      continue;
    }
    if (c.match('punctuation', '.')) {
      const prop = c.expect(
        'identifier',
        undefined,
        'FBMSL_EXPECTED_MEMBER',
        "Expected property name after '.'."
      );
      expr = { type: 'member', object: expr, property: prop.value, span: expr.span };
      continue;
    }
    break;
  }
  return expr;
}

function parsePower(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  const base = parsePostfix(c, allowCompose);
  const prevIdx = Math.max(0, c.pos - 1);
  const prevTok = c.tokens[prevIdx];
  const prevLine = prevTok.span.line;
  const prevKind =
    base.type === 'number'
      ? 'number'
      : base.type === 'ident' || base.type === 'member'
      ? 'ident'
      : prevTok.kind === 'punctuation' && (prevTok.value === ')' || prevTok.value === ']')
      ? 'rparen'
      : 'other';

  const t = c.peek();
  if (t.kind === 'operator' && (t.value === '^' || t.value === '**')) {
    c.advance();
    c.skipNewlines();
    const exp = parseUnary(c, allowCompose);
    return { type: 'binary', op: '^', left: base, right: exp, span: base.span };
  }

  checkNoImplicitMultiplication(c, prevKind, prevLine);
  return base;
}

function parsePrimary(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  const t = c.peek();

  if (t.kind === 'number') {
    c.advance();
    return { type: 'number', value: Number(t.value), span: t.span };
  }

  if (t.kind === 'punctuation' && t.value === '[') {
    c.advance();
    const elements: FbmslExpr[] = [];
    c.skipNewlines();
    if (!c.match('punctuation', ']')) {
      do {
        c.skipNewlines();
        if (c.peek().kind === 'punctuation' && c.peek().value === ']') break;
        elements.push(parseFbmslExpr(c, false));
        c.skipNewlines();
      } while (c.match('punctuation', ','));
      c.expect('punctuation', ']', 'FBMSL_UNCLOSED_ARRAY', "Expected closing ']' in array literal.");
    }
    return { type: 'array', elements, span: t.span };
  }

  if (t.kind === 'punctuation' && t.value === '(') {
    c.advance();
    c.skipNewlines();
    const expr = parseFbmslExpr(c, allowCompose);
    c.skipNewlines();
    c.expect('punctuation', ')', 'FBMSL_UNCLOSED_PAREN', "Expected closing ')'.");
    return expr;
  }

  if (allowCompose && t.kind === 'punctuation' && t.value === '{') {
    return parseComposeBlock(c);
  }

  if (t.kind === 'identifier') {
    c.advance();
    if (c.match('punctuation', '(')) {
      const args: FbmslExpr[] = [];
      c.skipNewlines();
      if (!c.match('punctuation', ')')) {
        do {
          c.skipNewlines();
          args.push(parseFbmslExpr(c, allowCompose));
          c.skipNewlines();
        } while (c.match('punctuation', ','));
        c.expect(
          'punctuation',
          ')',
          'FBMSL_UNCLOSED_CALL',
          `Expected ')' to close call to '${t.value}'.`
        );
      }
      return { type: 'call', name: t.value, args, span: t.span };
    }
    return { type: 'ident', name: t.value, span: t.span };
  }

  throw new FbmslParseError(
    'FBMSL_BAD_EXPR',
    `Unexpected token '${t.value || 'end of file'}' in expression.`,
    t.span.line,
    t.span.column
  );
}

/**
 * Parses an ordered expression composition block:
 *   { x, y, t;
 *     x^2 - sin(y);
 *     + x * y * t;
 *     * (x + y) / (t + 1)
 *   }
 * Also supports optional leading `:` as in `{ :x, y, t; ... }`.
 */
export function parseComposeBlock(c: FbmslTokenCursor): FbmslExpr {
  const startTok = c.expect('punctuation', '{', 'FBMSL_EXPECTED_LBRACE', "Expected '{' to begin composition block.");
  c.skipNewlines();

  let params: string[] = [];

  // Detect optional parameter header ending with `;` where all items are bare identifiers
  const savedPos = c.pos;
  const hasColon = c.match('punctuation', ':') !== null;
  if (c.peek().kind === 'identifier' || hasColon) {
    const candidate: string[] = [];
    let ok = true;
    while (c.peek().kind === 'identifier') {
      candidate.push(c.advance().value);
      if (c.match('punctuation', ',')) {
        continue;
      }
      break;
    }
    if (ok && candidate.length > 0 && c.match('punctuation', ';')) {
      params = candidate;
    } else if (hasColon) {
      throw new FbmslParseError(
        'FBMSL_COMPOSE_HEADER',
        "Expected coordinate list followed by ';' after '{:' in composition block.",
        startTok.span.line,
        startTok.span.column
      );
    } else {
      c.pos = savedPos;
    }
  }

  c.skipSeparators();
  const steps: FbmslComposeStep[] = [];

  while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
    if (c.peek().kind === 'eof') {
      throw new FbmslParseError(
        'FBMSL_UNCLOSED_COMPOSE',
        "Unterminated composition block. Expected '}'.",
        startTok.span.line,
        startTok.span.column
      );
    }

    let op: FbmslComposeStep['op'] = null;
    const stepTok = c.peek();
    if (steps.length > 0) {
      if (stepTok.kind === 'operator' && ['+', '-', '*', '/', '%', '^', '**'].includes(stepTok.value)) {
        const rawOp = c.advance().value;
        op = rawOp === '**' ? '^' : (rawOp as '+' | '-' | '*' | '/' | '%' | '^');
        c.skipNewlines();
      } else {
        throw new FbmslParseError(
          'FBMSL_COMPOSE_OP',
          `Composition step ${steps.length + 1} must begin with an operator (+, -, *, /, %, ^, **). Found '${stepTok.value}'.`,
          stepTok.span.line,
          stepTok.span.column
        );
      }
    }

    const expr = parseFbmslExpr(c, false);
    steps.push({ op, expr, span: stepTok.span });

    c.skipSeparators();
  }

  c.expect('punctuation', '}', 'FBMSL_EXPECTED_RBRACE', "Expected '}' closing composition block.");

  if (steps.length === 0) {
    throw new FbmslParseError(
      'FBMSL_EMPTY_COMPOSE',
      'Composition block must contain at least one initial expression.',
      startTok.span.line,
      startTok.span.column
    );
  }

  return { type: 'compose', params, steps, span: startTok.span };
}

export function formatFbmslExpr(expr: FbmslExpr, compact: boolean, parentPrec = 0): string {
  const sp = compact ? '' : ' ';
  const precMap: Record<string, number> = {
    '||': 1,
    '&&': 2,
    '<': 3,
    '<=': 3,
    '>': 3,
    '>=': 3,
    '==': 3,
    '!=': 3,
    '+': 4,
    '-': 4,
    '*': 5,
    '/': 5,
    '%': 5,
    '^': 7,
  };

  switch (expr.type) {
    case 'number':
      return Number.isInteger(expr.value) ? `${expr.value}` : `${Number(expr.value.toFixed(6))}`;
    case 'ident':
      return expr.name;
    case 'unary':
      return `${expr.op}${formatFbmslExpr(expr.operand, compact, 6)}`;
    case 'binary': {
      const prec = precMap[expr.op] ?? 0;
      const rightPrec = expr.op === '^' ? prec : prec + 1;
      const l = formatFbmslExpr(expr.left, compact, prec);
      const r = formatFbmslExpr(expr.right, compact, rightPrec);
      const out = `${l}${sp}${expr.op}${sp}${r}`;
      return prec < parentPrec ? `(${out})` : out;
    }
    case 'ternary': {
      const out = `${formatFbmslExpr(expr.condition, compact, 0)}${sp}?${sp}${formatFbmslExpr(expr.consequent, compact, 0)}${sp}:${sp}${formatFbmslExpr(expr.alternate, compact, 0)}`;
      return parentPrec > 0 ? `(${out})` : out;
    }
    case 'call':
      return `${expr.name}(${expr.args.map((a) => formatFbmslExpr(a, compact, 0)).join(compact ? ',' : ', ')})`;
    case 'array':
      return `[${expr.elements.map((a) => formatFbmslExpr(a, compact, 0)).join(compact ? ',' : ', ')}]`;
    case 'index':
      return `${formatFbmslExpr(expr.target, compact, 8)}[${formatFbmslExpr(expr.index, compact, 0)}]`;
    case 'member':
      return `${formatFbmslExpr(expr.object, compact, 8)}.${expr.property}`;
    case 'compose': {
      const header = expr.params.length > 0 ? `${expr.params.join(compact ? ',' : ', ')}; ` : '';
      const stepStrs = expr.steps.map((s) =>
        s.op ? `${s.op}${compact ? '' : ' '}${formatFbmslExpr(s.expr, compact, 0)}` : formatFbmslExpr(s.expr, compact, 0)
      );
      if (compact) {
        return `{${header}${stepStrs.join('; ')}}`;
      }
      return `{\n      ${expr.params.length > 0 ? expr.params.join(', ') + ';\n      ' : ''}${stepStrs.join(';\n      ')}\n    }`;
    }
  }
}

export function collectExprRefs(expr: FbmslExpr, refs = new Set<string>(), calls = new Set<string>()): { refs: Set<string>; calls: Set<string> } {
  switch (expr.type) {
    case 'number':
      break;
    case 'ident':
      refs.add(expr.name);
      break;
    case 'unary':
      collectExprRefs(expr.operand, refs, calls);
      break;
    case 'binary':
      collectExprRefs(expr.left, refs, calls);
      collectExprRefs(expr.right, refs, calls);
      break;
    case 'ternary':
      collectExprRefs(expr.condition, refs, calls);
      collectExprRefs(expr.consequent, refs, calls);
      collectExprRefs(expr.alternate, refs, calls);
      break;
    case 'call':
      calls.add(expr.name);
      expr.args.forEach((a) => collectExprRefs(a, refs, calls));
      break;
    case 'array':
      expr.elements.forEach((a) => collectExprRefs(a, refs, calls));
      break;
    case 'index':
      collectExprRefs(expr.target, refs, calls);
      collectExprRefs(expr.index, refs, calls);
      break;
    case 'member':
      collectExprRefs(expr.object, refs, calls);
      break;
    case 'compose':
      expr.steps.forEach((s) => collectExprRefs(s.expr, refs, calls));
      break;
  }
  return { refs, calls };
}

export function pushParseError(
  diagnostics: FbmslDiagnostic[],
  err: unknown,
  variant: FbmslVariant
): void {
  if (err instanceof FbmslParseError) {
    diagnostics.push({
      severity: 'error',
      code: err.code,
      message: err.message,
      line: err.line,
      column: err.column,
      variant,
      stage: 'parser',
    });
    return;
  }
  throw err;
}

export function makeZeroSpan(): FbmslSpan {
  return { line: 1, column: 1, offset: 0, length: 0 };
}
