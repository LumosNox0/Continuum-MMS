import { FbmslComment, FbmslDiagnostic, FbmslSpan, FbmslVariant } from './types';

export type FbmslTokenKind =
  | 'number'
  | 'string'
  | 'identifier'
  | 'operator'
  | 'punctuation'
  | 'directive'
  | 'newline'
  | 'eof';

export interface FbmslToken {
  kind: FbmslTokenKind;
  value: string;
  span: FbmslSpan;
}

export interface FbmslLexResult {
  tokens: FbmslToken[];
  comments: FbmslComment[];
  diagnostics: FbmslDiagnostic[];
}

export function lexFbmsl(
  source: string,
  variant: FbmslVariant,
  options?: { allowSemicolonComment?: boolean }
): FbmslLexResult {
  const tokens: FbmslToken[] = [];
  const comments: FbmslComment[] = [];
  const diagnostics: FbmslDiagnostic[] = [];
  const allowSemicolonComment = options?.allowSemicolonComment ?? false;

  let i = 0;
  let line = 1;
  let col = 1;
  const len = source.length;

  const makeSpan = (offset: number, startLine: number, startCol: number, length: number): FbmslSpan => ({
    offset,
    line: startLine,
    column: startCol,
    length,
  });

  while (i < len) {
    const ch = source[i];

    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }

    if (ch === '\n') {
      tokens.push({ kind: 'newline', value: '\n', span: makeSpan(i, line, col, 1) });
      i++;
      line++;
      col = 1;
      continue;
    }

    // Line comment: // (and optional ;; in MSLC)
    if (ch === '/' && source[i + 1] === '/') {
      const start = i;
      const startCol = col;
      i += 2;
      col += 2;
      const bodyStart = i;
      while (i < len && source[i] !== '\n') {
        i++;
        col++;
      }
      const raw = source.slice(start, i);
      comments.push({
        kind: 'line',
        text: source.slice(bodyStart, i).trim(),
        raw,
        span: makeSpan(start, line, startCol, raw.length),
      });
      continue;
    }

    // Optional double-semicolon line comment in MSLC (single ; is statement/compose separator!)
    if (allowSemicolonComment && ch === ';' && source[i + 1] === ';') {
      const start = i;
      const startCol = col;
      i += 2;
      col += 2;
      const bodyStart = i;
      while (i < len && source[i] !== '\n') {
        i++;
        col++;
      }
      const raw = source.slice(start, i);
      comments.push({
        kind: 'line',
        text: source.slice(bodyStart, i).trim(),
        raw,
        span: makeSpan(start, line, startCol, raw.length),
      });
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && source[i + 1] === '*') {
      const start = i;
      const startLine = line;
      const startCol = col;
      i += 2;
      col += 2;
      const bodyStart = i;
      let closed = false;
      while (i < len) {
        if (source[i] === '*' && source[i + 1] === '/') {
          closed = true;
          break;
        }
        if (source[i] === '\n') {
          i++;
          line++;
          col = 1;
        } else {
          i++;
          col++;
        }
      }
      const bodyEnd = i;
      if (closed) {
        i += 2;
        col += 2;
      } else {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_UNTERMINATED_COMMENT',
          message: 'Unterminated block comment. Close with */.',
          line: startLine,
          column: startCol,
          variant,
          stage: 'lexer',
        });
      }
      const raw = source.slice(start, i);
      comments.push({
        kind: 'block',
        text: source.slice(bodyStart, bodyEnd).trim(),
        raw,
        span: makeSpan(start, startLine, startCol, raw.length),
      });
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      const startLine = line;
      const startCol = col;
      i++;
      col++;
      while (i < len && source[i] !== quote && source[i] !== '\n') {
        if (source[i] === '\\' && i + 1 < len) {
          i += 2;
          col += 2;
        } else {
          i++;
          col++;
        }
      }
      if (i < len && source[i] === quote) {
        i++;
        col++;
      } else {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_UNTERMINATED_STRING',
          message: 'Unterminated string literal.',
          line: startLine,
          column: startCol,
          variant,
          stage: 'lexer',
        });
      }
      const raw = source.slice(start, i);
      tokens.push({ kind: 'string', value: raw, span: makeSpan(start, startLine, startCol, raw.length) });
      continue;
    }

    // Numbers (including 0xRRGGBB hex integer literals)
    if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
      const start = i;
      const startCol = col;
      i += 2;
      col += 2;
      const hexStart = i;
      while (i < len) {
        const hc = source[i];
        if ((hc >= '0' && hc <= '9') || (hc >= 'a' && hc <= 'f') || (hc >= 'A' && hc <= 'F')) {
          i++;
          col++;
        } else {
          break;
        }
      }
      if (i === hexStart) {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_BAD_NUMBER',
          message: `Invalid hexadecimal literal '${source.slice(start, i)}'. Expected hex digits after '${source.slice(start, start + 2)}'.`,
          line,
          column: startCol,
          variant,
          stage: 'lexer',
        });
      }
      const raw = source.slice(start, i);
      tokens.push({ kind: 'number', value: raw, span: makeSpan(start, line, startCol, raw.length) });
      continue;
    }

    if (isDigit(ch) || (ch === '.' && isDigit(source[i + 1]))) {
      const start = i;
      const startCol = col;
      while (i < len && isDigit(source[i])) {
        i++;
        col++;
      }
      if (source[i] === '.' && source[i + 1] !== '.') {
        i++;
        col++;
        while (i < len && isDigit(source[i])) {
          i++;
          col++;
        }
      }
      if (source[i] === 'e' || source[i] === 'E') {
        const expStart = i;
        i++;
        col++;
        if (source[i] === '+' || source[i] === '-') {
          i++;
          col++;
        }
        const digitStart = i;
        while (i < len && isDigit(source[i])) {
          i++;
          col++;
        }
        if (i === digitStart) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_BAD_NUMBER',
            message: `Invalid numeric exponent in '${source.slice(start, i)}'. Expected digits after '${source.slice(expStart, i)}'.`,
            line,
            column: startCol,
            variant,
            stage: 'lexer',
          });
        }
      }
      const raw = source.slice(start, i);
      tokens.push({ kind: 'number', value: raw, span: makeSpan(start, line, startCol, raw.length) });
      continue;
    }

    // Unicode math constant aliases
    if (ch === 'π') {
      tokens.push({ kind: 'identifier', value: 'PI', span: makeSpan(i, line, col, 1) });
      i++;
      col++;
      continue;
    }
    if (ch === 'τ') {
      tokens.push({ kind: 'identifier', value: 'TAU', span: makeSpan(i, line, col, 1) });
      i++;
      col++;
      continue;
    }
    if (ch === 'φ') {
      tokens.push({ kind: 'identifier', value: 'PHI', span: makeSpan(i, line, col, 1) });
      i++;
      col++;
      continue;
    }

    // Directives (@, #)
    if (ch === '@' || ch === '#') {
      tokens.push({ kind: 'directive', value: ch, span: makeSpan(i, line, col, 1) });
      i++;
      col++;
      continue;
    }

    // Multi-character operators
    const two = source.slice(i, i + 2);
    if (
      two === '**' ||
      two === ':=' ||
      two === '=>' ||
      two === '..' ||
      two === '<=' ||
      two === '>=' ||
      two === '==' ||
      two === '!=' ||
      two === '&&' ||
      two === '||' ||
      two === '|>'
    ) {
      tokens.push({ kind: 'operator', value: two, span: makeSpan(i, line, col, 2) });
      i += 2;
      col += 2;
      continue;
    }

    // Single-character operators
    if ('+-*/%^<>=!?'.includes(ch)) {
      tokens.push({ kind: 'operator', value: ch, span: makeSpan(i, line, col, 1) });
      i++;
      col++;
      continue;
    }

    // Punctuation
    if ('(),[]{}:;.,'.includes(ch)) {
      tokens.push({ kind: 'punctuation', value: ch, span: makeSpan(i, line, col, 1) });
      i++;
      col++;
      continue;
    }

    // Identifier
    if (isIdentStart(ch)) {
      const start = i;
      const startCol = col;
      while (i < len && isIdentPart(source[i])) {
        i++;
        col++;
      }
      const raw = source.slice(start, i);
      tokens.push({ kind: 'identifier', value: raw, span: makeSpan(start, line, startCol, raw.length) });
      continue;
    }

    diagnostics.push({
      severity: 'error',
      code: 'FBMSL_UNEXPECTED_CHAR',
      message: `Unexpected character '${ch}'.`,
      line,
      column: col,
      variant,
      stage: 'lexer',
    });
    i++;
    col++;
  }

  tokens.push({ kind: 'eof', value: '', span: makeSpan(i, line, col, 0) });
  return { tokens, comments, diagnostics };
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string | undefined): boolean {
  if (!ch) return false;
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch: string | undefined): boolean {
  return isIdentStart(ch) || isDigit(ch);
}
