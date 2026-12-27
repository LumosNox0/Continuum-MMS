import { FbmslExpr, FbmslProgram, FbmslSpan } from './types';

/**
 * TidalCycles-lite inline micro-score / tracker pattern compiler.
 * Compiles pattern strings directly into deterministic closed-form AST nodes
 * so CPU audio synthesis and WebGL2 GPU visuals stay sample-for-sample locked.
 *
 * Supported tokens:
 * - Rests: `.` `~` `-`
 * - Bars: `|` (separates equal-length measures)
 * - Subdivisions: `[a b c]` (recursively splits slot duration evenly)
 * - Hits / velocities: `x` / `X` (1.0), `o` / `O` (0.75), `*` (0.5), `0`..`9` (d/9)
 * - Musical notes: `c3`, `f#4`, `bb2`, `a4` -> Hz via equal temperament
 */

export interface PatternEvent {
  /** Normalized start position inside total cycle [0, 1) */
  start: number;
  /** Normalized duration inside total cycle (0, 1] */
  length: number;
  /** Velocity / amplitude in [0, 1] (0 for rest) */
  vel: number;
  /** Frequency in Hz (0 for non-note triggers or rests) */
  freq: number;
  /** Original token string */
  token: string;
}

const NOTE_SEMITONES: Record<string, number> = {
  c: 0,
  d: 2,
  e: 4,
  f: 5,
  g: 7,
  a: 9,
  b: 11,
};

function parseNoteToHz(tok: string): number | null {
  const m = tok.match(/^([a-gA-G])([#b]?)(-?\d)$/);
  if (!m) return null;
  const base = NOTE_SEMITONES[m[1].toLowerCase()];
  if (base === undefined) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const octave = Number(m[3]);
  const midi = (octave + 1) * 12 + base + acc;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

type RawNode =
  | { kind: 'tok'; value: string }
  | { kind: 'group'; children: RawNode[] };

function tokenizeGroup(input: string): RawNode[][] {
  const bars: RawNode[][] = [[]];
  let stack: RawNode[][] = [];

  const current = (): RawNode[] => (stack.length > 0 ? stack[stack.length - 1] : bars[bars.length - 1]);

  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch) || ch === ',') {
      i++;
      continue;
    }
    if (ch === '|') {
      if (stack.length === 0) {
        bars.push([]);
      }
      i++;
      continue;
    }
    if (ch === '[') {
      const child: RawNode[] = [];
      current().push({ kind: 'group', children: child });
      stack.push(child);
      i++;
      continue;
    }
    if (ch === ']') {
      if (stack.length > 0) stack.pop();
      i++;
      continue;
    }
    const start = i;
    while (i < input.length && !/[\s,|[\]]/.test(input[i])) i++;
    const tok = input.slice(start, i);
    if (tok) current().push({ kind: 'tok', value: tok });
  }

  return bars.filter((b) => b.length > 0);
}

export function parsePattern(patternStr: string): { events: PatternEvent[]; beats: number } {
  const bars = tokenizeGroup(patternStr);
  if (bars.length === 0) {
    return { events: [], beats: 1 };
  }

  const events: PatternEvent[] = [];
  const barDur = 1 / bars.length;

  const flatten = (nodes: RawNode[], start: number, span: number) => {
    if (nodes.length === 0) return;
    const step = span / nodes.length;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const s = start + i * step;
      if (node.kind === 'group') {
        flatten(node.children, s, step);
      } else {
        const tok = node.value;
        if (tok === '.' || tok === '~' || tok === '-') {
          events.push({ start: s, length: step, vel: 0, freq: 0, token: tok });
          continue;
        }
        const hz = parseNoteToHz(tok);
        if (hz !== null) {
          events.push({ start: s, length: step, vel: 1, freq: hz, token: tok });
          continue;
        }
        if (tok === 'x' || tok === 'X') {
          events.push({ start: s, length: step, vel: 1.0, freq: 0, token: tok });
        } else if (tok === 'o' || tok === 'O') {
          events.push({ start: s, length: step, vel: 0.75, freq: 0, token: tok });
        } else if (tok === '*') {
          events.push({ start: s, length: step, vel: 0.5, freq: 0, token: tok });
        } else if (/^\d$/.test(tok)) {
          events.push({ start: s, length: step, vel: Number(tok) / 9, freq: 0, token: tok });
        } else {
          const num = Number(tok);
          events.push({
            start: s,
            length: step,
            vel: Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : 1,
            freq: 0,
            token: tok,
          });
        }
      }
    }
  };

  for (let b = 0; b < bars.length; b++) {
    flatten(bars[b], b * barDur, barDur);
  }

  // Approximate beat count as average top-level steps per bar × bars
  const totalBeats = bars.reduce((acc, b) => acc + b.length, 0);
  return { events, beats: Math.max(1, totalBeats) };
}

function num(value: number, span: FbmslSpan): FbmslExpr {
  return { type: 'number', value, span };
}

function bin(
  op: '+' | '-' | '*' | '/' | '%' | '<' | '>=' | '&&',
  left: FbmslExpr,
  right: FbmslExpr,
  span: FbmslSpan
): FbmslExpr {
  return { type: 'binary', op, left, right, span };
}

function call(name: string, args: FbmslExpr[], span: FbmslSpan): FbmslExpr {
  return { type: 'call', name, args, span };
}

/**
 * Compiles `pat`, `pat_gate`, `pat_note`, or `pat_vel` into a closed-form AST expression.
 */
export function compilePatternCallToExpr(
  fnName: 'pat' | 'pat_gate' | 'pat_note' | 'pat_vel',
  args: FbmslExpr[],
  span: FbmslSpan
): FbmslExpr | null {
  const patArg = args[0];
  if (!patArg || patArg.type !== 'string') return null;
  const { events, beats } = parsePattern(patArg.value);
  if (events.length === 0) return num(0, span);

  const tExpr: FbmslExpr = args[1] ?? { type: 'ident', name: 't', span };
  const bpmExpr: FbmslExpr = args[2] ?? num(120, span);
  const decayExpr: FbmslExpr = args[3] ?? num(10.0, span);

  // cycleDur = (60 / max(bpm, 1)) * beats
  const beatDur = bin('/', num(60, span), call('max', [bpmExpr, num(1, span)], span), span);
  const cycleDur = bin('*', beatDur, num(beats, span), span);
  // phase in [0, 1)
  const phase = call('fract', [bin('/', tExpr, cycleDur, span)], span);

  // Build balanced/chained ternary over events (from last to first)
  let acc: FbmslExpr = num(0, span);
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    let valExpr: FbmslExpr;
    if (ev.vel <= 0) {
      valExpr = num(0, span);
    } else if (fnName === 'pat_note') {
      valExpr = num(ev.freq, span);
    } else if (fnName === 'pat_vel') {
      valExpr = num(ev.vel, span);
    } else if (fnName === 'pat_gate') {
      valExpr = num(1, span);
    } else {
      // Decaying trigger envelope: vel * exp(-localTime * decay)
      const localSec = bin('*', bin('-', phase, num(ev.start, span), span), cycleDur, span);
      const env = call('exp', [bin('*', { type: 'unary', op: '-', operand: localSec, span }, decayExpr, span)], span);
      valExpr = ev.vel === 1 ? env : bin('*', num(ev.vel, span), env, span);
    }
    if (i === events.length - 1) {
      acc = valExpr;
    } else {
      const cond = bin('<', phase, num(ev.start + ev.length, span), span);
      acc = {
        type: 'ternary',
        condition: cond,
        consequent: valExpr,
        alternate: acc,
        span,
      };
    }
  }
  return acc;
}

export function expandPatternsInExpr(expr: FbmslExpr): FbmslExpr {
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'ident':
      return expr;
    case 'unary':
      return { ...expr, operand: expandPatternsInExpr(expr.operand) };
    case 'binary':
      return { ...expr, left: expandPatternsInExpr(expr.left), right: expandPatternsInExpr(expr.right) };
    case 'ternary':
      return {
        ...expr,
        condition: expandPatternsInExpr(expr.condition),
        consequent: expandPatternsInExpr(expr.consequent),
        alternate: expandPatternsInExpr(expr.alternate),
      };
    case 'array':
      return { ...expr, elements: expr.elements.map(expandPatternsInExpr) };
    case 'index':
      return { ...expr, target: expandPatternsInExpr(expr.target), index: expandPatternsInExpr(expr.index) };
    case 'member':
      return { ...expr, object: expandPatternsInExpr(expr.object) };
    case 'compose':
      return {
        ...expr,
        steps: expr.steps.map((s) => ({ ...s, expr: expandPatternsInExpr(s.expr) })),
      };
    case 'call': {
      const args = expr.args.map(expandPatternsInExpr);
      if (
        expr.name === 'pat' ||
        expr.name === 'pat_gate' ||
        expr.name === 'pat_note' ||
        expr.name === 'pat_vel'
      ) {
        const expanded = compilePatternCallToExpr(expr.name, args, expr.span);
        if (expanded) return expanded;
      }
      return { ...expr, args };
    }
  }
}

export function expandPatternsInProgram(program: FbmslProgram): void {
  const visitOp = (op: FbmslProgram['process']['operations'][number]) => {
    op.expr = expandPatternsInExpr(op.expr);
    if (op.branches) {
      for (const b of op.branches) {
        b.condition = expandPatternsInExpr(b.condition);
        b.body.forEach(visitOp);
      }
    }
    if (op.elseBody) op.elseBody.forEach(visitOp);
    if (op.body) op.body.forEach(visitOp);
  };
  for (const fn of program.process.functions) fn.body = expandPatternsInExpr(fn.body);
  for (const buf of program.process.buffers ?? []) buf.operations.forEach(visitOp);
  for (const m of program.process.masks ?? []) m.expr = expandPatternsInExpr(m.expr);
  program.process.operations.forEach(visitOp);
  if (program.post) {
    for (const item of program.post.items) {
      if (item.mask) item.mask.expr = expandPatternsInExpr(item.mask.expr);
      if (item.maskExpr) item.maskExpr = expandPatternsInExpr(item.maskExpr);
      if (item.op) visitOp(item.op);
      if (item.operations) item.operations.forEach(visitOp);
    }
  }
}
