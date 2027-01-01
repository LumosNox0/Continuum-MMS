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

  while (i < len) {
    const code = source.charCodeAt(i);

    // Space (32), Tab (9), CR (13)
    if (code === 32 || code === 9 || code === 13) {
      i++;
      col++;
      continue;
    }

    // LF (10)
    if (code === 10) {
      tokens.push({ kind: 'newline', value: '\n', span: { offset: i, line, column: col, length: 1 } });
      i++;
      line++;
      col = 1;
      continue;
    }

    // '/' (47): line comment, block comment, or division operator
    if (code === 47) {
      const next = i + 1 < len ? source.charCodeAt(i + 1) : 0;
      if (next === 47) {
        const start = i;
        const startCol = col;
        i += 2;
        col += 2;
        const bodyStart = i;
        while (i < len && source.charCodeAt(i) !== 10) {
          i++;
          col++;
        }
        const raw = source.slice(start, i);
        comments.push({
          kind: 'line',
          text: source.slice(bodyStart, i).trim(),
          raw,
          span: { offset: start, line, column: startCol, length: raw.length },
        });
        continue;
      }
      if (next === 42) {
        const start = i;
        const startLine = line;
        const startCol = col;
        i += 2;
        col += 2;
        const bodyStart = i;
        let closed = false;
        while (i < len) {
          const bc = source.charCodeAt(i);
          if (bc === 42 && i + 1 < len && source.charCodeAt(i + 1) === 47) {
            closed = true;
            break;
          }
          if (bc === 10) {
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
          span: { offset: start, line: startLine, column: startCol, length: raw.length },
        });
        continue;
      }
      tokens.push({ kind: 'operator', value: '/', span: { offset: i, line, column: col, length: 1 } });
      i++;
      col++;
      continue;
    }

    // Optional ';;' (59) line comment in MSLC
    if (code === 59) {
      if (allowSemicolonComment && i + 1 < len && source.charCodeAt(i + 1) === 59) {
        const start = i;
        const startCol = col;
        i += 2;
        col += 2;
        const bodyStart = i;
        while (i < len && source.charCodeAt(i) !== 10) {
          i++;
          col++;
        }
        const raw = source.slice(start, i);
        comments.push({
          kind: 'line',
          text: source.slice(bodyStart, i).trim(),
          raw,
          span: { offset: start, line, column: startCol, length: raw.length },
        });
        continue;
      }
      tokens.push({ kind: 'punctuation', value: ';', span: { offset: i, line, column: col, length: 1 } });
      i++;
      col++;
      continue;
    }

    // Identifier fast path (a-z, A-Z, _)
    if ((code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95) {
      const start = i;
      const startCol = col;
      i++;
      while (i < len) {
        const ic = source.charCodeAt(i);
        if (
          (ic >= 97 && ic <= 122) ||
          (ic >= 65 && ic <= 90) ||
          (ic >= 48 && ic <= 57) ||
          ic === 95
        ) {
          i++;
        } else {
          break;
        }
      }
      const length = i - start;
      tokens.push({
        kind: 'identifier',
        value: source.slice(start, i),
        span: { offset: start, line, column: startCol, length },
      });
      col += length;
      continue;
    }

    // Numbers (0-9 or leading '.')
    if ((code >= 48 && code <= 57) || (code === 46 && i + 1 < len && isDigitCode(source.charCodeAt(i + 1)))) {
      const start = i;
      const startCol = col;
      if (code === 48 && i + 1 < len) {
        const nx = source.charCodeAt(i + 1);
        if (nx === 120 || nx === 88) {
          i += 2;
          const hexStart = i;
          while (i < len) {
            const hc = source.charCodeAt(i);
            if ((hc >= 48 && hc <= 57) || (hc >= 97 && hc <= 102) || (hc >= 65 && hc <= 70)) {
              i++;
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
          const length = i - start;
          tokens.push({
            kind: 'number',
            value: source.slice(start, i),
            span: { offset: start, line, column: startCol, length },
          });
          col += length;
          continue;
        }
      }
      while (i < len && isDigitCode(source.charCodeAt(i))) i++;
      if (i < len && source.charCodeAt(i) === 46 && (i + 1 >= len || source.charCodeAt(i + 1) !== 46)) {
        i++;
        while (i < len && isDigitCode(source.charCodeAt(i))) i++;
      }
      if (i < len && (source.charCodeAt(i) === 101 || source.charCodeAt(i) === 69)) {
        const expStart = i;
        i++;
        if (i < len && (source.charCodeAt(i) === 43 || source.charCodeAt(i) === 45)) i++;
        const digitStart = i;
        while (i < len && isDigitCode(source.charCodeAt(i))) i++;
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
      const length = i - start;
      tokens.push({
        kind: 'number',
        value: source.slice(start, i),
        span: { offset: start, line, column: startCol, length },
      });
      col += length;
      continue;
    }

    // String literal ('"' = 34, "'" = 39)
    if (code === 34 || code === 39) {
      const start = i;
      const startLine = line;
      const startCol = col;
      i++;
      while (i < len) {
        const sc = source.charCodeAt(i);
        if (sc === code || sc === 10) break;
        if (sc === 92 && i + 1 < len) {
          i += 2;
        } else {
          i++;
        }
      }
      if (i < len && source.charCodeAt(i) === code) {
        i++;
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
      const length = i - start;
      tokens.push({
        kind: 'string',
        value: source.slice(start, i),
        span: { offset: start, line: startLine, column: startCol, length },
      });
      col += length;
      continue;
    }

    // Operators & punctuation via direct charCode switch (zero string allocs / includes scans)
    const next = i + 1 < len ? source.charCodeAt(i + 1) : 0;
    switch (code) {
      case 40: tokens.push({ kind: 'punctuation', value: '(', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 41: tokens.push({ kind: 'punctuation', value: ')', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 44: tokens.push({ kind: 'punctuation', value: ',', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 91: tokens.push({ kind: 'punctuation', value: '[', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 93: tokens.push({ kind: 'punctuation', value: ']', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 123: tokens.push({ kind: 'punctuation', value: '{', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 125: tokens.push({ kind: 'punctuation', value: '}', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 43: tokens.push({ kind: 'operator', value: '+', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 45: tokens.push({ kind: 'operator', value: '-', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 37: tokens.push({ kind: 'operator', value: '%', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 94: tokens.push({ kind: 'operator', value: '^', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 63: tokens.push({ kind: 'operator', value: '?', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 64: tokens.push({ kind: 'directive', value: '@', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 35: tokens.push({ kind: 'directive', value: '#', span: { offset: i, line, column: col, length: 1 } }); i++; col++; continue;
      case 42: // '*' or '**'
        if (next === 42) {
          tokens.push({ kind: 'operator', value: '**', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'operator', value: '*', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 58: // ':' or ':='
        if (next === 61) {
          tokens.push({ kind: 'operator', value: ':=', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'punctuation', value: ':', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 61: // '=', '==', or '=>'
        if (next === 61) {
          tokens.push({ kind: 'operator', value: '==', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        if (next === 62) {
          tokens.push({ kind: 'operator', value: '=>', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'operator', value: '=', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 46: // '.' or '..'
        if (next === 46) {
          tokens.push({ kind: 'operator', value: '..', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'punctuation', value: '.', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 60: // '<' or '<='
        if (next === 61) {
          tokens.push({ kind: 'operator', value: '<=', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'operator', value: '<', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 62: // '>' or '>='
        if (next === 61) {
          tokens.push({ kind: 'operator', value: '>=', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'operator', value: '>', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 33: // '!' or '!='
        if (next === 61) {
          tokens.push({ kind: 'operator', value: '!=', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        tokens.push({ kind: 'operator', value: '!', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 38: // '&&'
        if (next === 38) {
          tokens.push({ kind: 'operator', value: '&&', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        break;
      case 124: // '||' or '|>'
        if (next === 124) {
          tokens.push({ kind: 'operator', value: '||', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        if (next === 62) {
          tokens.push({ kind: 'operator', value: '|>', span: { offset: i, line, column: col, length: 2 } });
          i += 2; col += 2; continue;
        }
        break;
      case 960: // 'π'
        tokens.push({ kind: 'identifier', value: 'PI', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 964: // 'τ'
        tokens.push({ kind: 'identifier', value: 'TAU', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
      case 966: // 'φ'
        tokens.push({ kind: 'identifier', value: 'PHI', span: { offset: i, line, column: col, length: 1 } });
        i++; col++; continue;
    }

    diagnostics.push({
      severity: 'error',
      code: 'FBMSL_UNEXPECTED_CHAR',
      message: `Unexpected character '${source[i]}'.`,
      line,
      column: col,
      variant,
      stage: 'lexer',
    });
    i++;
    col++;
  }

  tokens.push({ kind: 'eof', value: '', span: { offset: i, line, column: col, length: 0 } });
  return { tokens, comments, diagnostics };
}

function isDigitCode(code: number): boolean {
  return code >= 48 && code <= 57;
}
