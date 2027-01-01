import {
  FbmslComposeStep,
  FbmslDiagnostic,
  FbmslExpr,
  FbmslSpan,
  FbmslVariant,
} from './types';
import { FbmslToken } from './lexer';
import { BUILTIN_ARG_SPECS, resolveNamedCallArgs } from './namedArgs';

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
  private readonly lastIdx: number;
  pos = 0;

  constructor(tokens: FbmslToken[], variant: FbmslVariant) {
    this.tokens = tokens;
    this.variant = variant;
    this.lastIdx = tokens.length - 1;
  }

  peek(offset = 0): FbmslToken {
    if (offset === 0) return this.tokens[this.pos];
    const idx = this.pos + offset;
    return this.tokens[idx < this.lastIdx ? idx : this.lastIdx];
  }

  advance(): FbmslToken {
    const t = this.tokens[this.pos];
    if (this.pos < this.lastIdx) this.pos++;
    return t;
  }

  skipNewlines(): void {
    const toks = this.tokens;
    const last = this.lastIdx;
    while (this.pos < last && toks[this.pos].kind === 'newline') this.pos++;
  }

  skipSeparators(): void {
    const toks = this.tokens;
    const last = this.lastIdx;
    while (this.pos < last) {
      const t = toks[this.pos];
      if (t.kind === 'newline' || (t.kind === 'punctuation' && t.value === ';')) {
        this.pos++;
      } else {
        break;
      }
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
  return parsePipe(cursor, allowCompose);
}

/**
 * Left-associative pipe operator:
 *   in |> blur(2) |> chroma_ab(0.004) |> dither(4)
 *   x |> sin
 * Desugars directly into standard nested `call` AST nodes so CPU, WebGL2,
 * optimizer, and autodiff all handle pipes with zero runtime overhead.
 */
function parsePipe(c: FbmslTokenCursor, allowCompose: boolean): FbmslExpr {
  let left = parseTernary(c, allowCompose);
  while (true) {
    // Fast path: next token is neither newline nor '|>' (99%+ of expressions)
    const first = c.peek();
    if (first.kind === 'operator' && first.value === '|>') {
      c.advance();
    } else if (first.kind === 'newline') {
      let look = 1;
      while (c.peek(look).kind === 'newline') look++;
      const tok = c.peek(look);
      if (!(tok.kind === 'operator' && tok.value === '|>')) break;
      c.pos += look + 1;
    } else {
      break;
    }
    c.skipNewlines();
    const rhs = parseTernary(c, allowCompose);
    if (rhs.type === 'call') {
      left = {
        type: 'call',
        name: rhs.name,
        args: [left, ...rhs.args],
        ...(rhs.namedArgs ? { namedArgs: rhs.namedArgs } : {}),
        span: left.span,
      };
    } else if (rhs.type === 'ident') {
      left = { type: 'call', name: rhs.name, args: [left], span: left.span };
    } else {
      throw new FbmslParseError(
        'FBMSL_BAD_PIPE_TARGET',
        "Expected function name or call on the right-hand side of '|>'.",
        rhs.span.line,
        rhs.span.column
      );
    }
  }
  return left;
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
  'post',
  'stage',
  'mask',
  'kernel',
  'channels',
  'ch',
  'isolate',
  'blend',
  'buffer',
  'piecewise',
  'pw',
  'when',
  'smooth',
  'fade',
  'default',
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

  if (t.kind === 'string') {
    c.advance();
    return { type: 'string', value: unquoteString(t.value), span: t.span };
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
    if (
      (t.value === 'piecewise' || t.value === 'pw' || t.value === 'when') &&
      (
        (c.peek(1).kind === 'punctuation' && c.peek(1).value === '(') ||
        (c.peek(1).kind === 'punctuation' && c.peek(1).value === '{')
      )
    ) {
      return parsePiecewiseExpr(c);
    }
    if (
      t.value === 'pat' &&
      c.peek(1).kind === 'string'
    ) {
      c.advance();
      const strTok = c.advance();
      return {
        type: 'call',
        name: 'pat',
        args: [
          { type: 'string', value: unquoteString(strTok.value), span: strTok.span },
          { type: 'ident', name: 't', span: strTok.span },
          { type: 'number', value: 120, span: strTok.span },
        ],
        span: t.span,
      };
    }
    c.advance();
    if (c.match('punctuation', '(')) {
      const args: FbmslExpr[] = [];
      const namedArgs: Array<{ name: string; value: FbmslExpr }> = [];
      c.skipNewlines();
      if (!c.match('punctuation', ')')) {
        do {
          c.skipNewlines();
          // Optional named argument: `name = expr` (strictly optional; zero bloat when unused)
          const p0 = c.peek();
          const p1 = c.peek(1);
          if (p0.kind === 'identifier' && p1.kind === 'operator' && p1.value === '=') {
            const argName = c.advance().value;
            c.advance(); // consume '='
            c.skipNewlines();
            const val = parseFbmslExpr(c, allowCompose);
            namedArgs.push({ name: argName, value: val });
          } else {
            args.push(parseFbmslExpr(c, allowCompose));
          }
          c.skipNewlines();
        } while (c.match('punctuation', ','));
        c.expect(
          'punctuation',
          ')',
          'FBMSL_UNCLOSED_CALL',
          `Expected ')' to close call to '${t.value}'.`
        );
      }
      if (namedArgs.length > 0 && t.value in BUILTIN_ARG_SPECS) {
        const res = resolveNamedCallArgs(t.value, args, namedArgs, undefined, t.span);
        if (res.error) {
          throw new FbmslParseError('FBMSL_NAMED_ARG', res.error.message, t.span.line, t.span.column);
        }
        return { type: 'call', name: t.value, args: res.args, span: t.span };
      }
      return {
        type: 'call',
        name: t.value,
        args,
        ...(namedArgs.length > 0 ? { namedArgs } : {}),
        span: t.span,
      };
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
 * Parses a piecewise / jump-cut / transition expression:
 *   piecewise(t) { < 2.0 : a; < 5.0 : b; else : c; }
 *   piecewise(t, smooth = 0.25) { < 2.0 : a; < 5.0 : b; else : c; }
 *   pw(t, 0.25) { <2.0: a; <5.0: b; _: c }
 *   when { t < 2.0 && r < 0.5 : a; else : b; }
 * Desugars cleanly into nested ternary (or smooth mix/smoothstep) AST nodes so
 * optimizer, CPU executor, GLSL ES 3.00 compiler, post masks, and MSLS↔MSLC
 * transpiler all support piecewise transitions automatically.
 */
function parsePiecewiseExpr(c: FbmslTokenCursor): FbmslExpr {
  const startTok = c.advance(); // piecewise | pw | when
  let selector: FbmslExpr | null = null;
  let smoothExpr: FbmslExpr | null = null;

  c.skipNewlines();
  if (c.match('punctuation', '(')) {
    c.skipNewlines();
    if (!c.match('punctuation', ')')) {
      selector = parseFbmslExpr(c, false);
      c.skipNewlines();
      if (c.match('punctuation', ',')) {
        c.skipNewlines();
        // Accept optional `smooth = expr` / `fade = expr` or positional fade width
        const maybeKey = c.peek();
        if (
          maybeKey.kind === 'identifier' &&
          (maybeKey.value === 'smooth' || maybeKey.value === 'fade') &&
          c.peek(1).kind === 'operator' &&
          c.peek(1).value === '='
        ) {
          c.advance();
          c.advance();
          c.skipNewlines();
        }
        smoothExpr = parseFbmslExpr(c, false);
        c.skipNewlines();
      }
      c.expect('punctuation', ')', 'FBMSL_PW_CLOSE', `Expected ')' after ${startTok.value} selector.`);
    }
  }

  c.skipNewlines();
  c.expect('punctuation', '{', 'FBMSL_PW_LBRACE', `Expected '{' to begin ${startTok.value} branches.`);
  c.skipSeparators();

  type PwBranch = {
    isElse: boolean;
    cmpOp?: '<' | '<=' | '>' | '>=' | '==' | '!=';
    boundExpr?: FbmslExpr;
    condExpr?: FbmslExpr;
    valueExpr: FbmslExpr;
    span: FbmslSpan;
  };
  const branches: PwBranch[] = [];

  while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
    if (c.peek().kind === 'eof') {
      throw new FbmslParseError(
        'FBMSL_PW_UNCLOSED',
        `Unterminated ${startTok.value} block. Expected '}'.`,
        startTok.span.line,
        startTok.span.column
      );
    }
    const bStart = c.peek();
    let isElse = false;
    let cmpOp: PwBranch['cmpOp'];
    let boundExpr: FbmslExpr | undefined;
    let condExpr: FbmslExpr | undefined;

    if (
      bStart.kind === 'identifier' &&
      (bStart.value === 'else' || bStart.value === '_' || bStart.value === 'default') &&
      c.peek(1).kind === 'punctuation' &&
      c.peek(1).value === ':'
    ) {
      c.advance();
      isElse = true;
    } else if (
      selector &&
      bStart.kind === 'operator' &&
      ['<', '<=', '>', '>=', '==', '!='].includes(bStart.value)
    ) {
      cmpOp = c.advance().value as PwBranch['cmpOp'];
      c.skipNewlines();
      boundExpr = parseFbmslExpr(c, false);
      condExpr = {
        type: 'binary',
        op: cmpOp!,
        left: structuredClone(selector),
        right: boundExpr,
        span: bStart.span,
      };
    } else if (selector) {
      const candidate = parseFbmslExpr(c, false);
      // If branch expression is already a comparison or boolean expression, keep it as-is;
      // otherwise treat bare expression as `selector == candidate`
      const isBool =
        (candidate.type === 'binary' &&
          ['<', '<=', '>', '>=', '==', '!=', '&&', '||'].includes(candidate.op)) ||
        (candidate.type === 'unary' && candidate.op === '!');
      if (isBool) {
        condExpr = candidate;
      } else {
        cmpOp = '==';
        boundExpr = candidate;
        condExpr = {
          type: 'binary',
          op: '==',
          left: structuredClone(selector),
          right: candidate,
          span: bStart.span,
        };
      }
    } else {
      condExpr = parseFbmslExpr(c, false);
    }

    c.skipNewlines();
    c.expect('punctuation', ':', 'FBMSL_PW_COLON', `Expected ':' after ${startTok.value} branch condition.`);
    c.skipNewlines();
    const valueExpr = parseFbmslExpr(c, true);
    branches.push({ isElse, cmpOp, boundExpr, condExpr, valueExpr, span: bStart.span });
    c.skipSeparators();
    while (c.match('punctuation', ',')) {
      c.skipSeparators();
    }
  }
  c.expect('punctuation', '}', 'FBMSL_PW_RBRACE', `Expected '}' to close ${startTok.value} block.`);

  if (branches.length === 0) {
    return { type: 'number', value: 0, span: startTok.span };
  }

  // Fold right-to-left into nested ternary (or smooth mix/smoothstep when smooth width given)
  const elseIdx = branches.findIndex((b) => b.isElse);
  let acc: FbmslExpr =
    elseIdx >= 0 ? branches[elseIdx].valueExpr : branches[branches.length - 1].valueExpr;
  const active = branches.filter((_, idx) => idx !== elseIdx);
  if (elseIdx < 0) active.pop();

  for (let i = active.length - 1; i >= 0; i--) {
    const br = active[i];
    if (!br.condExpr) continue;
    if (
      smoothExpr &&
      selector &&
      br.boundExpr &&
      (br.cmpOp === '<' || br.cmpOp === '<=' || br.cmpOp === '>' || br.cmpOp === '>=')
    ) {
      const lo: FbmslExpr = {
        type: 'binary',
        op: '-',
        left: structuredClone(br.boundExpr),
        right: structuredClone(smoothExpr),
        span: br.span,
      };
      const hi: FbmslExpr = {
        type: 'binary',
        op: '+',
        left: structuredClone(br.boundExpr),
        right: structuredClone(smoothExpr),
        span: br.span,
      };
      const ramp: FbmslExpr = {
        type: 'call',
        name: 'smoothstep',
        args: [lo, hi, structuredClone(selector)],
        span: br.span,
      };
      // For `< bound`: weight=0 (keep br.valueExpr) below bound, weight=1 (acc) above bound
      // For `> bound`: invert so weight=1 (acc) below bound, weight=0 (br.valueExpr) above bound
      const mixArg =
        br.cmpOp === '>' || br.cmpOp === '>='
          ? ({ type: 'binary', op: '-', left: { type: 'number', value: 1, span: br.span }, right: ramp, span: br.span } as FbmslExpr)
          : ramp;
      acc = {
        type: 'call',
        name: 'mix',
        args: [br.valueExpr, acc, mixArg],
        span: br.span,
      };
    } else {
      acc = {
        type: 'ternary',
        condition: br.condExpr,
        consequent: br.valueExpr,
        alternate: acc,
        span: br.span,
      };
    }
  }
  return acc;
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
    case 'string':
      return `"${expr.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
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
    case 'call': {
      const sep = compact ? ',' : ', ';
      const posStrs = expr.args.map((a) => formatFbmslExpr(a, compact, 0));
      const namedStrs = (expr.namedArgs ?? []).map((n) => `${n.name}${compact ? '=' : ' = '}${formatFbmslExpr(n.value, compact, 0)}`);
      return `${expr.name}(${[...posStrs, ...namedStrs].join(sep)})`;
    }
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
    case 'string':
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
      expr.namedArgs?.forEach((n) => collectExprRefs(n.value, refs, calls));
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
