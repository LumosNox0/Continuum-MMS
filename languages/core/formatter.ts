import { FbmslVariant } from './types';

/**
 * Clean, deterministic, comment-preserving formatter for FBMSL Standard (.msls)
 * and Compact (.mslc) programs. Zero-eval and DOM-free.
 */

function countBraceDelta(line: string): { leadingClose: number; net: number } {
  // Strip line comments and strings before counting braces
  let cleaned = '';
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      continue;
    }
    if (ch === '/' && line[i + 1] === '/') break;
    if (ch === '/' && line[i + 1] === '*') {
      const end = line.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    cleaned += ch;
  }

  let leadingClose = 0;
  const trimmed = cleaned.trimStart();
  while (leadingClose < trimmed.length && trimmed[leadingClose] === '}') {
    leadingClose++;
  }

  let net = 0;
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === '{') net++;
    else if (cleaned[i] === '}') net--;
  }
  return { leadingClose, net };
}

function normalizeInlineSpacing(line: string): string {
  const t = line.trim();
  if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') || t.startsWith(';;')) {
    return t;
  }
  let out = '';
  let inStr: string | null = null;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < t.length) {
        out += t[++i];
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && t[i + 1] === '/') {
      out += t.slice(i);
      break;
    }
    if (ch === ',') {
      out += ', ';
      while (i + 1 < t.length && t[i + 1] === ' ') i++;
      continue;
    }
    if (ch === '{' && out.length > 0 && out[out.length - 1] !== ' ' && out[out.length - 1] !== '(') {
      out += ' {';
      continue;
    }
    if (ch === ';') {
      out = out.replace(/ +$/, '') + ';';
      continue;
    }
    out += ch;
  }
  return out;
}

function formatMsls(source: string, indentSize = 2): string {
  const unit = ' '.repeat(indentSize);
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let depth = 0;
  let blankStreak = 0;
  let inBlockComment = false;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      blankStreak++;
      if (blankStreak === 1 && out.length > 0) out.push('');
      continue;
    }
    blankStreak = 0;

    if (inBlockComment) {
      out.push(unit.repeat(depth) + (trimmed.startsWith('*') ? ' ' + trimmed : trimmed));
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*') && !trimmed.includes('*/')) {
      out.push(unit.repeat(depth) + trimmed);
      inBlockComment = true;
      continue;
    }

    const { leadingClose, net } = countBraceDelta(trimmed);
    const lineDepth = Math.max(0, depth - leadingClose);
    const formatted = normalizeInlineSpacing(trimmed);
    out.push(unit.repeat(lineDepth) + formatted);
    depth = Math.max(0, depth + net);
  }

  // Collapse trailing empty lines
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n') + '\n';
}

function formatMslc(source: string): string {
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let blankStreak = 0;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      blankStreak++;
      if (blankStreak === 1 && out.length > 0) out.push('');
      continue;
    }
    blankStreak = 0;

    // Ensure a single blank line before @process / @post / @render section headers
    if ((trimmed === '@process' || trimmed === '@post' || trimmed === '@render') && out.length > 0 && out[out.length - 1] !== '') {
      out.push('');
    }
    out.push(trimmed);
  }

  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n') + '\n';
}

export function formatFbmsl(source: string, variant: FbmslVariant, tabSize: 2 | 4 = 2): string {
  if (variant === 'mslc') return formatMslc(source);
  return formatMsls(source, tabSize);
}
