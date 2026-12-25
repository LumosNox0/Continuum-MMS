import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Replace,
  Search,
  Wand2,
  X,
} from 'lucide-react';
import { lexFbmsl } from '@languages/core/lexer';
import { FbmslDiagnostic, FbmslVariant } from '@languages/core/types';
import {
  MATH_CONSTANTS,
  OUTPUT_CONSTRUCTORS,
  SCALAR_FUNCTIONS,
  STDLIB_DOCS,
} from '@languages/core/stdlib';
import {
  expandEmmetAbbreviation,
  getEmmetSuggestions,
  getEmmetTokenBeforeCaret,
  isEmmetTokenChar,
} from '../editor/emmet';

export interface CodeEditorParamHint {
  name: string;
  min: number;
  max: number;
  defaultValue: number;
}

export interface CodeEditorHandle {
  jumpTo: (line: number, column?: number) => void;
  openFind: () => void;
}

interface CodeEditorProps {
  value: string;
  onChange?: (val: string) => void;
  variant?: FbmslVariant;
  readOnly?: boolean;
  diagnostics?: FbmslDiagnostic[];
  declaredParams?: CodeEditorParamHint[];
  placeholder?: string;
  label?: string;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  fontSize?: number;
  tabSize?: 2 | 4;
  wordWrap?: boolean;
  showLineNumbers?: boolean;
  ligatures?: boolean;
  onFormat?: () => void;
}

interface CompletionItem {
  label: string;
  kind: 'emmet' | 'var' | 'fn' | 'kw' | 'const' | 'cs' | 'param' | 'uniform';
  signature: string;
  description: string;
  emmetAbbr?: string;
}

const FBMSL_KEYWORDS = new Set([
  'program', 'init', 'identity', 'plugins', 'plugin', 'define', 'definitions',
  'channels', 'process', 'functions', 'fn', 'func', 'function', 'execute',
  'exec', 'render', 'use', 'import', 'as', 'param', 'in', 'step', 'let',
  'output', 'colorspace', 'colourspace', 'fps', 'resolution', 'frame_offset',
  'time_offset', 'x_offset', 'y_offset', 'samples', 'sample', 'load',
  'duration', 'dur', 'frames', 'frame_count', 'framecount', 'sample_rate',
  'res', 'off', 'map', 'cs', 'mode', 'format', 'gamma', 'exposure', 'clamp',
  'if', 'then', 'else', 'for', 'to', 'loop', 'repeat', 'break', 'continue',
  'piecewise', 'pw', 'when', 'smooth', 'fade', 'default',
  'palette', 'gradient', 'end',
  'post', 'stage', 'mask', 'kernel', 'ch', 'isolate', 'blend', 'buffer',
]);

const COLOR_SPACES = new Set(['RGB', 'RGBA', 'HSV', 'HSL', 'YUV', 'CMYK', 'HEX', 'GRAY']);

const AUDIO_UNIFORM_DOCS: Record<string, { sig: string; desc: string }> = {
  rms: { sig: 'rms', desc: 'Live audio RMS loudness energy [0..1] (GPU uniform).' },
  bass: { sig: 'bass', desc: 'Live low-frequency band energy (~20–250 Hz) [0..1].' },
  mid: { sig: 'mid', desc: 'Live mid-frequency band energy (~250–2500 Hz) [0..1].' },
  high: { sig: 'high', desc: 'Live high-frequency band energy (~2.5–12 kHz) [0..1].' },
};

const INTERACTIVE_UNIFORM_DOCS: Record<string, { sig: string; desc: string }> = {
  mx: { sig: 'mx', desc: 'Interactive pointer X coordinate in isotropic viewport space.' },
  my: { sig: 'my', desc: 'Interactive pointer Y coordinate in isotropic viewport space.' },
  md: { sig: 'md', desc: 'Pointer button state (1.0 while pressed, 0.0 otherwise).' },
  mvx: { sig: 'mvx', desc: 'Smoothed pointer horizontal velocity in isotropic units/sec.' },
  mvy: { sig: 'mvy', desc: 'Smoothed pointer vertical velocity in isotropic units/sec.' },
  click_x: { sig: 'click_x', desc: 'Isotropic X coordinate of the most recent pointer click.' },
  click_y: { sig: 'click_y', desc: 'Isotropic Y coordinate of the most recent pointer click.' },
  click_t: { sig: 'click_t', desc: 'Seconds elapsed since the most recent click (999 before first click).' },
  hold_t: { sig: 'hold_t', desc: 'Seconds the pointer button has been held down (0 when released).' },
  wheel: { sig: 'wheel', desc: 'Accumulated scroll-wheel offset for interactive zoom/morphing.' },
  key_num: { sig: 'key_num', desc: 'Last pressed digit key 0–9 (-1 when none pressed).' },
  has_img: { sig: 'has_img', desc: '1.0 when a local image texture is loaded for sample_img(u, v), else 0.0.' },
};

const BUILTIN_VAR_DOCS: Record<string, { sig: string; desc: string }> = {
  x: { sig: 'x', desc: 'Normalized isotropic horizontal coordinate (centered at 0).' },
  y: { sig: 'y', desc: 'Normalized isotropic vertical coordinate (centered at 0).' },
  u: { sig: 'u', desc: 'Horizontal UV coordinate in [0, 1].' },
  v: { sig: 'v', desc: 'Vertical UV coordinate in [0, 1].' },
  t: { sig: 't', desc: 'Elapsed time in seconds.' },
  r: { sig: 'r', desc: 'Radial distance from origin hypot(x, y).' },
  theta: { sig: 'theta', desc: 'Polar angle atan2(y, x) in [-PI, PI].' },
  s: { sig: 's', desc: 'Curve parameter in [0, TAU].' },
  i: { sig: 'i', desc: 'Current audio sample index.' },
  sr: { sig: 'sr', desc: 'Audio sample rate in Hz.' },
  dur: { sig: 'dur', desc: 'Program duration in seconds.' },
};

const BRACKET_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
};
const OPEN_TO_CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const CLOSE_TO_OPEN: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
const CLOSING_BRACKETS = new Set([')', ']', '}']);

const STDLIB_DOC_MAP = new Map(STDLIB_DOCS.map((d) => [d.name, d]));

function getTokenStyle(kind: string, val: string): React.CSSProperties {
  switch (kind) {
    case 'directive':
      return { color: 'var(--syntax-directive)', fontWeight: 500 };
    case 'string':
      return { color: 'var(--syntax-string)' };
    case 'number':
      return { color: 'var(--syntax-number)' };
    case 'operator':
      return val === '**' || val === '^' || val === '=>' || val === ':='
        ? { color: 'var(--syntax-directive)', fontWeight: 500 }
        : { color: 'var(--text-secondary)' };
    case 'punctuation':
      return val === '{' || val === '}'
        ? { color: 'var(--text-primary)' }
        : { color: 'var(--text-muted)' };
    case 'identifier':
      if (FBMSL_KEYWORDS.has(val)) return { color: 'var(--syntax-keyword)', fontWeight: 500 };
      if (COLOR_SPACES.has(val.toUpperCase())) return { color: 'var(--syntax-type)', fontWeight: 500 };
      if (
        val in OUTPUT_CONSTRUCTORS ||
        val === 'sample' ||
        val === 'prev' ||
        val in AUDIO_UNIFORM_DOCS ||
        val in INTERACTIVE_UNIFORM_DOCS
      ) {
        return { color: 'var(--syntax-builtin)', fontWeight: 500 };
      }
      if (val in SCALAR_FUNCTIONS) return { color: 'var(--syntax-fn)' };
      if (val in MATH_CONSTANTS) return { color: 'var(--syntax-type)' };
      return { color: 'var(--text-primary)' };
    default:
      return { color: 'var(--text-primary)' };
  }
}

function computeCursorPosition(text: string, offset: number): { line: number; col: number } {
  const safeOffset = Math.max(0, Math.min(text.length, offset));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < safeOffset; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return { line, col: safeOffset - lastNewline };
}

function computeOffsetFromLineCol(text: string, targetLine: number, targetCol: number): number {
  const clampedLine = Math.max(1, targetLine);
  let curLine = 1;
  let lineStart = 0;
  for (let i = 0; i < text.length && curLine < clampedLine; i++) {
    if (text.charCodeAt(i) === 10) {
      curLine++;
      lineStart = i + 1;
    }
  }
  let lineEnd = text.indexOf('\n', lineStart);
  if (lineEnd === -1) lineEnd = text.length;
  const colOffset = Math.max(0, targetCol - 1);
  return Math.min(lineEnd, lineStart + colOffset);
}

function isIdentChar(ch: string): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 48 && c <= 57) || // 0-9
    (c >= 65 && c <= 90) || // A-Z
    (c >= 97 && c <= 122) || // a-z
    c === 95 // _
  );
}

function getWordAtOffset(text: string, offset: number): { word: string; start: number; end: number } {
  let start = offset;
  while (start > 0 && isIdentChar(text[start - 1])) start--;
  let end = offset;
  while (end < text.length && isIdentChar(text[end])) end++;
  return { word: text.slice(start, end), start, end };
}

function findMatchingBrackets(text: string, caret: number): [number, number] | null {
  const candidates = [caret - 1, caret];
  for (const idx of candidates) {
    if (idx < 0 || idx >= text.length) continue;
    const ch = text[idx];
    if (ch in OPEN_TO_CLOSE) {
      const target = OPEN_TO_CLOSE[ch];
      let depth = 0;
      for (let i = idx; i < text.length; i++) {
        const cur = text[i];
        if (cur === '"' || cur === "'") {
          const q = cur;
          i++;
          while (i < text.length && text[i] !== q) {
            if (text[i] === '\\') i++;
            i++;
          }
          continue;
        }
        if (cur === '/' && text[i + 1] === '/') {
          while (i < text.length && text[i] !== '\n') i++;
          continue;
        }
        if (cur === ch) depth++;
        else if (cur === target) {
          depth--;
          if (depth === 0) return [idx, i];
        }
      }
      return null;
    }
    if (ch in CLOSE_TO_OPEN) {
      const target = CLOSE_TO_OPEN[ch];
      let depth = 0;
      for (let i = idx; i >= 0; i--) {
        const cur = text[i];
        if (cur === ch) depth++;
        else if (cur === target) {
          depth--;
          if (depth === 0) return [i, idx];
        }
      }
      return null;
    }
  }
  return null;
}

interface HighlightRange {
  start: number;
  end: number;
  bg: string;
  outline?: string;
}

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(
  (
    {
      value,
      onChange,
      variant = 'msls',
      readOnly = false,
      diagnostics = [],
      declaredParams = [],
      placeholder,
      label,
      leftSlot,
      rightSlot,
      fontSize = 13,
      tabSize = 2,
      wordWrap = false,
      showLineNumbers = true,
      ligatures = true,
      onFormat,
    },
    ref
  ) => {
    const preRef = useRef<HTMLPreElement>(null);
    const gutterRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const activeLineRef = useRef<HTMLDivElement>(null);
    const findInputRef = useRef<HTMLInputElement>(null);
    const scrollTopRef = useRef(0);
    const copyTimerRef = useRef<number | null>(null);

    const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
    const [caretOffset, setCaretOffset] = useState<number>(0);
    const [copied, setCopied] = useState(false);

    // Find & Replace state
    const [findOpen, setFindOpen] = useState(false);
    const [findQuery, setFindQuery] = useState('');
    const [replaceQuery, setReplaceQuery] = useState('');
    const [findCaseSensitive, setFindCaseSensitive] = useState(false);
    const [activeMatchIdx, setActiveMatchIdx] = useState(0);

    // Autocomplete state
    const [acOpen, setAcOpen] = useState(false);
    const [acIndex, setAcIndex] = useState(0);
    const [acForced, setAcForced] = useState(false);

    const lineHeightPx = fontSize * 1.6;
    const verticalPadPx = 12; // matches py-3

    const lines = useMemo(() => value.split('\n'), [value]);

    const errorLines = useMemo(() => {
      const map = new Map<number, FbmslDiagnostic>();
      for (const d of diagnostics) {
        if (d.severity === 'error' && !map.has(d.line)) map.set(d.line, d);
      }
      return map;
    }, [diagnostics]);

    // Local variable bindings extracted from current document for context-aware autocomplete
    const localVars = useMemo<string[]>(() => {
      const found = new Set<string>();
      const letRegex = /\blet\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/g;
      const mslcAssignRegex = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/gm;
      let m: RegExpExecArray | null;
      while ((m = letRegex.exec(value)) !== null) found.add(m[1]);
      if (variant === 'mslc') {
        while ((m = mslcAssignRegex.exec(value)) !== null) {
          if (!FBMSL_KEYWORDS.has(m[1])) found.add(m[1]);
        }
      }
      return Array.from(found).filter((n) => n.length >= 1 && !declaredParams.some((p) => p.name === n));
    }, [value, variant, declaredParams]);

    // Build full completion catalog
    const allCompletions = useMemo<CompletionItem[]>(() => {
      const seen = new Set<string>();
      const out: CompletionItem[] = [];
      const push = (item: CompletionItem) => {
        const key = `${item.kind}:${item.label}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(item);
      };

      for (const p of declaredParams) {
        push({
          label: p.name,
          kind: 'param',
          signature: `param ${p.name}`,
          description: `Range [${p.min}..${p.max}] (default ${p.defaultValue})`,
        });
      }
      for (const v of localVars) {
        push({
          label: v,
          kind: 'var',
          signature: `let ${v}`,
          description: 'Local variable in this file.',
        });
      }
      for (const [name, info] of Object.entries(AUDIO_UNIFORM_DOCS)) {
        push({ label: name, kind: 'uniform', signature: info.sig, description: info.desc });
      }
      for (const [name, info] of Object.entries(INTERACTIVE_UNIFORM_DOCS)) {
        push({ label: name, kind: 'uniform', signature: info.sig, description: info.desc });
      }
      for (const doc of STDLIB_DOCS) {
        push({
          label: doc.name,
          kind: 'fn',
          signature: doc.signature,
          description: doc.description,
        });
      }
      for (const name of Object.keys(SCALAR_FUNCTIONS)) {
        push({ label: name, kind: 'fn', signature: `${name}(...)`, description: 'Built-in scalar math function.' });
      }
      for (const name of Object.keys(OUTPUT_CONSTRUCTORS)) {
        push({ label: name, kind: 'fn', signature: `${name}(...)`, description: 'Built-in output / color constructor.' });
      }
      for (const name of Object.keys(MATH_CONSTANTS)) {
        push({
          label: name,
          kind: 'const',
          signature: `${name} = ${MATH_CONSTANTS[name].toFixed(5)}`,
          description: 'Mathematical constant.',
        });
      }
      for (const cs of COLOR_SPACES) {
        push({ label: cs, kind: 'cs', signature: `colorspace: ${cs}`, description: `${cs} color space.` });
      }
      for (const kw of FBMSL_KEYWORDS) {
        push({ label: kw, kind: 'kw', signature: kw, description: 'FBMSL keyword.' });
      }
      return out;
    }, [declaredParams, localVars]);

    // Active word prefix before caret (plus Emmet token span)
    const activePrefixInfo = useMemo(() => {
      let start = caretOffset;
      while (start > 0 && isIdentChar(value[start - 1])) start--;
      return { prefix: value.slice(start, caretOffset), start };
    }, [value, caretOffset]);

    const activeEmmetInfo = useMemo(
      () => getEmmetTokenBeforeCaret(value, caretOffset),
      [value, caretOffset]
    );

    const acSuggestions = useMemo(() => {
      if (!acOpen) return [];
      const emmetToken = activeEmmetInfo.token;
      const p = activePrefixInfo.prefix.toLowerCase();
      const emmetMatches =
        acForced || emmetToken.length >= 1
          ? getEmmetSuggestions(emmetToken, variant).map<CompletionItem>((e) => ({
              label: e.abbr,
              kind: 'emmet',
              signature: e.syntaxExample,
              description: `${e.previewLabel} — Tab to expand`,
              emmetAbbr: e.abbr,
            }))
          : [];

      const showEmmetOnly = emmetToken === '!' || emmetToken.includes(':');
      if (showEmmetOnly) {
        return emmetMatches.slice(0, 8);
      }

      if (!acForced && p.length < 2) {
        // Show exact/prefix Emmet shortcuts on single character (e.g. '!' or 'p' -> param)
        return emmetMatches.filter((m) => m.label.toLowerCase() === emmetToken.toLowerCase()).slice(0, 4);
      }

      const symbolMatches = allCompletions.filter((it) => {
        const l = it.label.toLowerCase();
        if (!p) return acForced;
        if (l === p && !acForced) return false;
        return l.startsWith(p) || (p.length >= 2 && l.includes(p));
      });
      symbolMatches.sort((a, b) => {
        const aStarts = a.label.toLowerCase().startsWith(p) ? 0 : 1;
        const bStarts = b.label.toLowerCase().startsWith(p) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        const rank = (k: CompletionItem['kind']) =>
          k === 'param'
            ? 0
            : k === 'var'
            ? 1
            : k === 'uniform'
            ? 2
            : k === 'fn'
            ? 3
            : k === 'const'
            ? 4
            : k === 'cs'
            ? 5
            : 6;
        return rank(a.kind) - rank(b.kind) || a.label.localeCompare(b.label);
      });

      // Place exact Emmet abbreviations first, then symbols, then remaining Emmet matches
      const exactEmmet = emmetMatches.filter((m) => m.label.toLowerCase() === emmetToken.toLowerCase());
      const otherEmmet = emmetMatches.filter((m) => m.label.toLowerCase() !== emmetToken.toLowerCase());
      const merged = [...exactEmmet, ...otherEmmet.slice(0, acForced ? 3 : 2), ...symbolMatches];
      const seen = new Set<string>();
      const finalOut: CompletionItem[] = [];
      for (const item of merged) {
        const key = `${item.kind}:${item.label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        finalOut.push(item);
        if (finalOut.length >= 8) break;
      }
      return finalOut;
    }, [acOpen, acForced, activePrefixInfo.prefix, activeEmmetInfo.token, allCompletions, variant]);

    useEffect(() => {
      setAcIndex(0);
    }, [activePrefixInfo.prefix, acOpen]);

    // Token doc hint under cursor
    const hoverHint = useMemo<{ sig: string; desc: string } | null>(() => {
      const { word } = getWordAtOffset(value, caretOffset);
      if (!word) return null;
      const param = declaredParams.find((p) => p.name === word);
      if (param) {
        return {
          sig: `param ${param.name} = ${param.defaultValue}`,
          desc: `Range [${param.min}..${param.max}]`,
        };
      }
      if (word in AUDIO_UNIFORM_DOCS) return AUDIO_UNIFORM_DOCS[word];
      if (word in INTERACTIVE_UNIFORM_DOCS) return INTERACTIVE_UNIFORM_DOCS[word];
      if (word in BUILTIN_VAR_DOCS) return BUILTIN_VAR_DOCS[word];
      const doc = STDLIB_DOC_MAP.get(word);
      if (doc) return { sig: doc.signature, desc: doc.description };
      if (word in MATH_CONSTANTS) {
        return { sig: word, desc: `Constant = ${MATH_CONSTANTS[word].toFixed(6)}` };
      }
      if (word in SCALAR_FUNCTIONS) {
        return { sig: `${word}(...)`, desc: 'Built-in math function.' };
      }
      if (COLOR_SPACES.has(word.toUpperCase())) {
        return { sig: word.toUpperCase(), desc: 'Supported color space.' };
      }
      return null;
    }, [value, caretOffset, declaredParams]);

    // Find matches
    const findMatches = useMemo<Array<{ start: number; end: number }>>(() => {
      if (!findOpen || !findQuery) return [];
      const hay = findCaseSensitive ? value : value.toLowerCase();
      const needle = findCaseSensitive ? findQuery : findQuery.toLowerCase();
      const res: Array<{ start: number; end: number }> = [];
      let idx = 0;
      while (idx <= hay.length - needle.length) {
        const hit = hay.indexOf(needle, idx);
        if (hit === -1) break;
        res.push({ start: hit, end: hit + needle.length });
        idx = hit + Math.max(1, needle.length);
        if (res.length > 500) break;
      }
      return res;
    }, [findOpen, findQuery, findCaseSensitive, value]);

    useEffect(() => {
      if (findMatches.length === 0) setActiveMatchIdx(0);
      else if (activeMatchIdx >= findMatches.length) setActiveMatchIdx(0);
    }, [findMatches.length, activeMatchIdx]);

    const scrollToOffset = useCallback(
      (offset: number, selectEnd?: number) => {
        const ta = textareaRef.current;
        if (!ta) return;
        const pos = computeCursorPosition(value, offset);
        const desiredScroll = Math.max(
          0,
          verticalPadPx + (pos.line - 1) * lineHeightPx - ta.clientHeight * 0.35
        );
        ta.scrollTop = desiredScroll;
        scrollTopRef.current = desiredScroll;
        if (preRef.current) {
          preRef.current.scrollTop = desiredScroll;
          preRef.current.scrollLeft = ta.scrollLeft;
        }
        if (gutterRef.current) {
          gutterRef.current.scrollTop = desiredScroll;
        }
        if (selectEnd !== undefined) {
          ta.selectionStart = offset;
          ta.selectionEnd = selectEnd;
        }
        setCursor(pos);
        setCaretOffset(offset);
      },
      [value, lineHeightPx]
    );

    const openFindBar = useCallback(() => {
      setFindOpen(true);
      const ta = textareaRef.current;
      if (ta && ta.selectionStart !== ta.selectionEnd) {
        const selected = value.slice(ta.selectionStart, ta.selectionEnd);
        if (!selected.includes('\n') && selected.length <= 80) {
          setFindQuery(selected);
        }
      }
      requestAnimationFrame(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      });
    }, [value]);

    const stepMatch = useCallback(
      (delta: number) => {
        if (findMatches.length === 0) return;
        const nextIdx = (activeMatchIdx + delta + findMatches.length) % findMatches.length;
        setActiveMatchIdx(nextIdx);
        const m = findMatches[nextIdx];
        scrollToOffset(m.start);
      },
      [findMatches, activeMatchIdx, scrollToOffset]
    );

    const handleReplaceCurrent = () => {
      if (readOnly || !onChange || findMatches.length === 0) return;
      const m = findMatches[activeMatchIdx] ?? findMatches[0];
      const next = value.slice(0, m.start) + replaceQuery + value.slice(m.end);
      onChange(next);
    };

    const handleReplaceAll = () => {
      if (readOnly || !onChange || !findQuery || findMatches.length === 0) return;
      let out = '';
      let cursorIdx = 0;
      for (const m of findMatches) {
        out += value.slice(cursorIdx, m.start) + replaceQuery;
        cursorIdx = m.end;
      }
      out += value.slice(cursorIdx);
      onChange(out);
      setActiveMatchIdx(0);
    };

    const syncActiveLineBar = useCallback(
      (lineNum: number, scrollTop: number) => {
        const el = activeLineRef.current;
        if (!el) return;
        const y = verticalPadPx + (lineNum - 1) * lineHeightPx - scrollTop;
        el.style.transform = `translateY(${y}px)`;
      },
      [lineHeightPx]
    );

    useEffect(() => {
      syncActiveLineBar(cursor.line, scrollTopRef.current);
    }, [cursor.line, lineHeightPx, syncActiveLineBar]);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      };
    }, []);

    const updateCursorFromElement = useCallback(
      (ta: HTMLTextAreaElement, sourceText: string = value) => {
        const nextOffset = ta.selectionStart;
        setCaretOffset(nextOffset);
        const next = computeCursorPosition(sourceText, nextOffset);
        setCursor((prev) =>
          prev.line === next.line && prev.col === next.col ? prev : next
        );
        syncActiveLineBar(next.line, ta.scrollTop);
      },
      [syncActiveLineBar, value]
    );

    useImperativeHandle(
      ref,
      () => ({
        jumpTo(line: number, column: number = 1) {
          const ta = textareaRef.current;
          if (!ta) return;
          const totalLines = value.split('\n').length;
          const clampedLine = Math.max(1, Math.min(totalLines, line));
          const offset = computeOffsetFromLineCol(value, clampedLine, column);
          ta.focus();
          ta.selectionStart = offset;
          ta.selectionEnd = offset;

          const desiredScroll = Math.max(
            0,
            verticalPadPx + (clampedLine - 1) * lineHeightPx - ta.clientHeight * 0.35
          );
          ta.scrollTop = desiredScroll;
          scrollTopRef.current = desiredScroll;
          if (preRef.current) {
            preRef.current.scrollTop = desiredScroll;
            preRef.current.scrollLeft = ta.scrollLeft;
          }
          if (gutterRef.current) {
            gutterRef.current.scrollTop = desiredScroll;
          }

          const nextPos = computeCursorPosition(value, offset);
          setCursor(nextPos);
          setCaretOffset(offset);
          syncActiveLineBar(nextPos.line, desiredScroll);
        },
        openFind: openFindBar,
      }),
      [lineHeightPx, syncActiveLineBar, value, openFindBar]
    );

    // Matching brackets for caret
    const bracketPair = useMemo(
      () => findMatchingBrackets(value, caretOffset),
      [value, caretOffset]
    );

    const highlighted = useMemo(() => {
      const { tokens, comments } = lexFbmsl(value, variant, {
        allowSemicolonComment: variant === 'mslc',
      });

      // Build background highlight ranges (find matches + bracket match)
      const bgRanges: HighlightRange[] = [];
      if (findOpen && findMatches.length > 0) {
        findMatches.forEach((m, idx) => {
          bgRanges.push({
            start: m.start,
            end: m.end,
            bg: idx === activeMatchIdx ? 'rgba(245, 158, 11, 0.42)' : 'rgba(245, 158, 11, 0.20)',
            outline: idx === activeMatchIdx ? '1px solid rgba(245, 158, 11, 0.9)' : undefined,
          });
        });
      }
      if (bracketPair) {
        bgRanges.push({
          start: bracketPair[0],
          end: bracketPair[0] + 1,
          bg: 'var(--accent-soft)',
          outline: '1px solid var(--accent-primary)',
        });
        bgRanges.push({
          start: bracketPair[1],
          end: bracketPair[1] + 1,
          bg: 'var(--accent-soft)',
          outline: '1px solid var(--accent-primary)',
        });
      }
      bgRanges.sort((a, b) => a.start - b.start);

      type StyledPiece = { start: number; end: number; style: React.CSSProperties };
      const items: StyledPiece[] = [];

      for (const t of tokens) {
        if (t.kind === 'eof' || t.kind === 'newline') continue;
        items.push({
          start: t.span.offset,
          end: t.span.offset + t.span.length,
          style: getTokenStyle(t.kind, t.value),
        });
      }
      for (const c of comments) {
        items.push({
          start: c.span.offset,
          end: c.span.offset + c.span.length,
          style: { color: 'var(--syntax-comment)', fontStyle: 'italic' },
        });
      }
      items.sort((a, b) => a.start - b.start);

      // Fast path when no highlight ranges exist
      const segments: React.ReactNode[] = [];
      const pushWithBg = (start: number, end: number, baseStyle: React.CSSProperties | undefined, keyPrefix: string) => {
        if (bgRanges.length === 0) {
          const text = value.slice(start, end);
          segments.push(
            baseStyle ? (
              <span key={keyPrefix} style={baseStyle}>
                {text}
              </span>
            ) : (
              text
            )
          );
          return;
        }
        let pos = start;
        for (let rIdx = 0; rIdx < bgRanges.length; rIdx++) {
          const r = bgRanges[rIdx];
          if (r.end <= pos) continue;
          if (r.start >= end) break;
          if (r.start > pos) {
            const plain = value.slice(pos, r.start);
            segments.push(
              baseStyle ? (
                <span key={`${keyPrefix}-p-${pos}`} style={baseStyle}>
                  {plain}
                </span>
              ) : (
                plain
              )
            );
          }
          const hiStart = Math.max(pos, r.start);
          const hiEnd = Math.min(end, r.end);
          if (hiEnd > hiStart) {
            segments.push(
              <span
                key={`${keyPrefix}-h-${hiStart}`}
                style={{
                  ...(baseStyle ?? {}),
                  backgroundColor: r.bg,
                  outline: r.outline,
                  borderRadius: '2px',
                }}
              >
                {value.slice(hiStart, hiEnd)}
              </span>
            );
          }
          pos = hiEnd;
        }
        if (pos < end) {
          const tail = value.slice(pos, end);
          segments.push(
            baseStyle ? (
              <span key={`${keyPrefix}-t-${pos}`} style={baseStyle}>
                {tail}
              </span>
            ) : (
              tail
            )
          );
        }
      };

      let cursorIdx = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.start < cursorIdx) continue;
        if (it.start > cursorIdx) {
          pushWithBg(cursorIdx, it.start, undefined, `g${i}`);
        }
        pushWithBg(it.start, it.end, it.style, `t${i}`);
        cursorIdx = it.end;
      }
      if (cursorIdx < value.length) {
        pushWithBg(cursorIdx, value.length, undefined, 'end');
      }
      if (value.endsWith('\n')) {
        segments.push(' ');
      }
      return segments;
    }, [value, variant, findOpen, findMatches, activeMatchIdx, bracketPair]);

    const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
      const { scrollTop, scrollLeft } = e.currentTarget;
      scrollTopRef.current = scrollTop;
      if (preRef.current) {
        preRef.current.scrollTop = scrollTop;
        preRef.current.scrollLeft = scrollLeft;
      }
      if (gutterRef.current) {
        gutterRef.current.scrollTop = scrollTop;
      }
      syncActiveLineBar(cursor.line, scrollTop);
    };

    const handleCopy = async () => {
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        const ta = textareaRef.current;
        if (ta) {
          const prevStart = ta.selectionStart;
          const prevEnd = ta.selectionEnd;
          ta.select();
          try {
            document.execCommand('copy');
          } catch {
            // ignore
          }
          ta.selectionStart = prevStart;
          ta.selectionEnd = prevEnd;
        }
      }
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    };

    const applyEdit = (
      ta: HTMLTextAreaElement,
      nextValue: string,
      selStart: number,
      selEnd: number = selStart
    ) => {
      onChange?.(nextValue);
      const nextPos = computeCursorPosition(nextValue, selStart);
      setCursor(nextPos);
      setCaretOffset(selStart);
      syncActiveLineBar(nextPos.line, ta.scrollTop);
      requestAnimationFrame(() => {
        ta.selectionStart = selStart;
        ta.selectionEnd = selEnd;
      });
    };

    const acceptCompletion = (item: CompletionItem) => {
      const ta = textareaRef.current;
      if (!ta || readOnly || !onChange) return;
      if (item.kind === 'emmet') {
        const tokenInfo = getEmmetTokenBeforeCaret(value, ta.selectionStart);
        const abbr = item.emmetAbbr ?? item.label;
        const expanded = expandEmmetAbbreviation(abbr, variant, tokenInfo.indent);
        if (expanded) {
          const replaceStart =
            tokenInfo.token.toLowerCase() === abbr.toLowerCase() || tokenInfo.token.length > 0
              ? tokenInfo.start
              : ta.selectionStart;
          const nextVal = value.slice(0, replaceStart) + expanded.text + value.slice(ta.selectionEnd);
          setAcOpen(false);
          setAcForced(false);
          applyEdit(
            ta,
            nextVal,
            replaceStart + expanded.selStart,
            replaceStart + expanded.selEnd
          );
          ta.focus();
          return;
        }
      }
      const start = activePrefixInfo.start;
      const end = ta.selectionEnd;
      const nextVal = value.slice(0, start) + item.label + value.slice(end);
      setAcOpen(false);
      setAcForced(false);
      applyEdit(ta, nextVal, start + item.label.length);
      ta.focus();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Find & Replace (Ctrl/Cmd + F) works even when readOnly
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFindBar();
        return;
      }

      if (readOnly || !onChange) return;
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;

      // Auto-format document (Shift + Alt + F)
      if (onFormat && e.shiftKey && e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        onFormat();
        return;
      }

      // Manual Autocomplete trigger (Ctrl + Space)
      if (e.ctrlKey && e.code === 'Space') {
        e.preventDefault();
        setAcForced(true);
        setAcOpen(true);
        return;
      }

      // Active autocomplete popover navigation
      if (acSuggestions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setAcIndex((i) => (i + 1) % acSuggestions.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setAcIndex((i) => (i - 1 + acSuggestions.length) % acSuggestions.length);
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          acceptCompletion(acSuggestions[acIndex] ?? acSuggestions[0]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setAcOpen(false);
          setAcForced(false);
          return;
        }
      }

      // Close find bar with Escape from editor
      if (e.key === 'Escape' && findOpen) {
        setFindOpen(false);
        return;
      }

      // Toggle line comment (Ctrl/Cmd + /)
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        const commentToken = variant === 'mslc' ? ';; ' : '// ';
        const commentBare = variant === 'mslc' ? ';;' : '//';
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        let lineEnd = value.indexOf('\n', end);
        if (lineEnd === -1) lineEnd = value.length;

        const block = value.slice(lineStart, lineEnd);
        const blockLines = block.split('\n');
        const allCommented = blockLines.every(
          (l) => l.trim().length === 0 || l.trimStart().startsWith(commentBare)
        );

        let deltaStart = 0;
        let deltaEnd = 0;
        const updatedLines = blockLines.map((l, idx) => {
          if (l.trim().length === 0) return l;
          if (allCommented) {
            const match = l.match(/^(\s*)(?:\/\/|;;)\s?/);
            if (!match) return l;
            const removed = match[0].length - match[1].length;
            if (idx === 0) deltaStart -= removed;
            deltaEnd -= removed;
            return match[1] + l.slice(match[0].length);
          } else {
            if (idx === 0) deltaStart += commentToken.length;
            deltaEnd += commentToken.length;
            return commentToken + l;
          }
        });

        const nextBlock = updatedLines.join('\n');
        const nextVal = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
        const nextStart = Math.max(lineStart, start + deltaStart);
        const nextEnd = Math.max(nextStart, end + deltaEnd);
        applyEdit(ta, nextVal, nextStart, nextEnd);
        return;
      }

      // Tab / Shift+Tab indentation + Emmet expansion
      if (e.key === 'Tab') {
        e.preventDefault();
        if (!e.shiftKey && start === end) {
          const tokenInfo = getEmmetTokenBeforeCaret(value, start);
          if (tokenInfo.token) {
            const expanded = expandEmmetAbbreviation(tokenInfo.token, variant, tokenInfo.indent);
            if (expanded) {
              const nextVal =
                value.slice(0, tokenInfo.start) + expanded.text + value.slice(end);
              setAcOpen(false);
              setAcForced(false);
              applyEdit(
                ta,
                nextVal,
                tokenInfo.start + expanded.selStart,
                tokenInfo.start + expanded.selEnd
              );
              return;
            }
          }
        }
        const indent = ' '.repeat(tabSize);
        if (e.shiftKey) {
          const lineStart = value.lastIndexOf('\n', start - 1) + 1;
          const lineSlice = value.slice(lineStart);
          const leadingSpaces = lineSlice.match(/^ +/)?.[0].length ?? 0;
          const removeCount = Math.min(tabSize, leadingSpaces);
          if (removeCount === 0) return;
          const nextVal = value.slice(0, lineStart) + value.slice(lineStart + removeCount);
          applyEdit(
            ta,
            nextVal,
            Math.max(lineStart, start - removeCount),
            Math.max(lineStart, end - removeCount)
          );
          return;
        }
        const nextVal = value.slice(0, start) + indent + value.slice(end);
        applyEdit(ta, nextVal, start + tabSize);
        return;
      }

      // Auto-indent on Enter
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const currentLineBefore = value.slice(lineStart, start);
        const baseIndent = currentLineBefore.match(/^\s*/)?.[0] ?? '';
        const opensBlock = currentLineBefore.trimEnd().endsWith('{');
        const extra = opensBlock ? ' '.repeat(tabSize) : '';
        const insertion = '\n' + baseIndent + extra;
        const nextVal = value.slice(0, start) + insertion + value.slice(end);
        applyEdit(ta, nextVal, start + insertion.length);
        return;
      }

      // Skip over auto-inserted closing bracket
      if (CLOSING_BRACKETS.has(e.key) && start === end && value[start] === e.key) {
        e.preventDefault();
        ta.selectionStart = ta.selectionEnd = start + 1;
        updateCursorFromElement(ta);
        return;
      }

      // Auto-pair opening brackets (and wrap selections)
      const closeChar = BRACKET_PAIRS[e.key];
      if (closeChar && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (start !== end) {
          e.preventDefault();
          const selected = value.slice(start, end);
          const nextVal = value.slice(0, start) + e.key + selected + closeChar + value.slice(end);
          applyEdit(ta, nextVal, start + 1, end + 1);
          return;
        }
        const nextChar = value[start] ?? '';
        if (!nextChar || /[\s),;\]}]/.test(nextChar)) {
          e.preventDefault();
          const nextVal = value.slice(0, start) + e.key + closeChar + value.slice(end);
          applyEdit(ta, nextVal, start + 1);
        }
      }
    };

    const editorMetricsStyle: React.CSSProperties = {
      fontSize: `${fontSize}px`,
      lineHeight: 1.6,
      tabSize,
      fontVariantLigatures: ligatures ? 'normal' : 'none',
      fontFeatureSettings: ligatures ? '"liga" 1, "calt" 1' : '"liga" 0, "calt" 0',
    };

    const wrapClass = wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre';
    const showHeader = Boolean(label || leftSlot || rightSlot);

    return (
      <div
        className="flex flex-col h-full min-h-0"
        style={{ backgroundColor: 'var(--bg-editor)' }}
      >
        {showHeader && (
          <div
            className="flex items-center justify-between gap-2 px-3 h-9 border-b shrink-0"
            style={{
              backgroundColor: 'var(--bg-panel)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {leftSlot}
              <span
                className="text-xs font-medium whitespace-nowrap truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                {label}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className="hidden sm:inline font-mono-code text-[10.5px] tabular-nums whitespace-nowrap shrink-0 mr-0.5"
                style={{ color: 'var(--text-muted)' }}
                title="Cursor position (Ctrl/Cmd+/ toggles comments)"
              >
                Ln {cursor.line}, Col {cursor.col}
              </span>
              {onFormat && !readOnly && (
                <button
                  type="button"
                  onClick={onFormat}
                  aria-label="Format code"
                  title="Format code (Shift+Alt+F)"
                  className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-1"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Wand2 className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={openFindBar}
                aria-label="Find and Replace"
                title="Find & Replace (Ctrl/Cmd+F)"
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-1"
                style={{
                  backgroundColor: findOpen ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: findOpen ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: findOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <Search className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                aria-label={copied ? 'Copied' : 'Copy code'}
                title={copied ? 'Copied to clipboard' : 'Copy code'}
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-1"
                style={{
                  backgroundColor: copied ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: copied ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: copied ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
              {rightSlot}
            </div>
          </div>
        )}

        {/* Inline Find & Replace Bar */}
        {findOpen && (
          <div
            className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b shrink-0 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-header)',
              borderColor: 'var(--border-subtle)',
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
                textareaRef.current?.focus();
              } else if (e.key === 'Enter' && e.target === findInputRef.current) {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              }
            }}
          >
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              placeholder="Find..."
              aria-label="Find text"
              className="h-6 px-2 rounded border text-[11px] font-mono-code w-36 focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-editor)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => setFindCaseSensitive((v) => !v)}
              title="Match case"
              className="h-6 px-1.5 rounded border font-mono-code text-[10px] cursor-pointer"
              style={{
                backgroundColor: findCaseSensitive ? 'var(--accent-soft)' : 'var(--bg-surface)',
                borderColor: findCaseSensitive ? 'var(--accent-primary)' : 'var(--border-subtle)',
                color: findCaseSensitive ? 'var(--accent-primary)' : 'var(--text-muted)',
              }}
            >
              Aa
            </button>
            <span
              className="font-mono-code text-[10px] tabular-nums min-w-[44px] text-center"
              style={{ color: 'var(--text-muted)' }}
            >
              {findMatches.length > 0 ? `${activeMatchIdx + 1}/${findMatches.length}` : findQuery ? '0/0' : '—'}
            </span>
            <button
              type="button"
              onClick={() => stepMatch(-1)}
              disabled={findMatches.length === 0}
              aria-label="Previous match"
              className="flex items-center justify-center w-6 h-6 rounded border disabled:opacity-40 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <ChevronUp className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => stepMatch(1)}
              disabled={findMatches.length === 0}
              aria-label="Next match"
              className="flex items-center justify-center w-6 h-6 rounded border disabled:opacity-40 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <ChevronDown className="w-3 h-3" />
            </button>
            {!readOnly && (
              <>
                <input
                  type="text"
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  placeholder="Replace..."
                  aria-label="Replace text"
                  className="h-6 px-2 rounded border text-[11px] font-mono-code w-32 focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-editor)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={handleReplaceCurrent}
                  disabled={findMatches.length === 0}
                  title="Replace current match"
                  className="flex items-center gap-1 h-6 px-2 rounded border text-[10.5px] disabled:opacity-40 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Replace className="w-3 h-3" />
                  One
                </button>
                <button
                  type="button"
                  onClick={handleReplaceAll}
                  disabled={findMatches.length === 0}
                  title="Replace all matches"
                  className="h-6 px-2 rounded border text-[10.5px] disabled:opacity-40 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  All
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setFindOpen(false);
                textareaRef.current?.focus();
              }}
              aria-label="Close find bar"
              className="ml-auto flex items-center justify-center w-6 h-6 rounded cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="relative flex flex-1 min-h-0 overflow-hidden">
          {showLineNumbers && (
            <div
              ref={gutterRef}
              className="w-11 shrink-0 overflow-hidden border-r py-3 select-none text-right pr-2 font-mono-code"
              style={{
                ...editorMetricsStyle,
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              {lines.map((_, idx) => {
                const lineNum = idx + 1;
                const diag = errorLines.get(lineNum);
                const isActive = lineNum === cursor.line;
                return (
                  <div
                    key={lineNum}
                    title={diag?.message}
                    className={
                      diag
                        ? 'text-[#f43f5e] font-semibold bg-[#f43f5e]/10 pr-1 -mr-2'
                        : isActive
                        ? 'font-medium'
                        : ''
                    }
                    style={
                      !diag && isActive
                        ? { color: 'var(--text-primary)' }
                        : undefined
                    }
                  >
                    {lineNum}
                  </div>
                );
              })}
            </div>
          )}

          <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
            {!wordWrap && (
              <div
                ref={activeLineRef}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 right-0"
                style={{
                  height: `${lineHeightPx}px`,
                  backgroundColor: 'var(--accent-soft)',
                  opacity: 0.35,
                  transform: `translateY(${verticalPadPx}px)`,
                }}
              />
            )}
            <pre
              ref={preRef}
              aria-hidden="true"
              style={{ ...editorMetricsStyle, color: 'var(--text-primary)' }}
              className={`pointer-events-none absolute inset-0 m-0 py-3 px-4 overflow-hidden font-mono-code ${wrapClass}`}
            >
              {highlighted}
            </pre>
            <textarea
              ref={textareaRef}
              value={value}
              readOnly={readOnly}
              onChange={(e) => {
                const next = e.target.value;
                onChange?.(next);
                updateCursorFromElement(e.currentTarget, next);
                const prevCh = next[e.currentTarget.selectionStart - 1] ?? '';
                if (isIdentChar(prevCh) || prevCh === '!' || prevCh === ':' || isEmmetTokenChar(prevCh)) {
                  const em = getEmmetTokenBeforeCaret(next, e.currentTarget.selectionStart);
                  if (isIdentChar(prevCh) || prevCh === '!' || prevCh === ':' || em.token.includes(':')) {
                    setAcForced(false);
                    setAcOpen(true);
                  } else {
                    setAcOpen(false);
                    setAcForced(false);
                  }
                } else {
                  setAcOpen(false);
                  setAcForced(false);
                }
              }}
              onSelect={(e) => updateCursorFromElement(e.currentTarget)}
              onClick={(e) => {
                updateCursorFromElement(e.currentTarget);
                setAcOpen(false);
              }}
              onKeyUp={(e) => updateCursorFromElement(e.currentTarget)}
              onScroll={handleScroll}
              onKeyDown={handleKeyDown}
              onBlur={() => {
                window.setTimeout(() => setAcOpen(false), 120);
              }}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              placeholder={placeholder}
              aria-label={label ?? 'Code editor'}
              style={{ ...editorMetricsStyle, caretColor: 'var(--text-primary)' }}
              className={`continuum-code-input selection:text-transparent absolute inset-0 w-full h-full m-0 py-3 px-4 resize-none overflow-auto bg-transparent font-mono-code text-transparent focus:outline-none ${wrapClass}`}
            />

            {/* Floating Autocomplete Popover */}
            {acSuggestions.length > 0 && (
              <div
                className="absolute left-4 bottom-2 z-30 w-96 max-w-[calc(100%-2rem)] rounded-lg border shadow-xl overflow-hidden"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                {acSuggestions.map((it, idx) => {
                  const selected = idx === acIndex;
                  const badgeColor =
                    it.kind === 'emmet'
                      ? 'var(--syntax-directive)'
                      : it.kind === 'param' || it.kind === 'uniform'
                      ? 'var(--syntax-builtin)'
                      : it.kind === 'var'
                      ? 'var(--text-primary)'
                      : it.kind === 'fn'
                      ? 'var(--syntax-fn)'
                      : it.kind === 'kw'
                      ? 'var(--syntax-keyword)'
                      : 'var(--syntax-type)';
                  return (
                    <button
                      key={`${it.kind}-${it.label}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        acceptCompletion(it);
                      }}
                      onMouseEnter={() => setAcIndex(idx)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1 text-left text-[11px] cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-mono-code text-[9.5px] uppercase px-1 rounded shrink-0"
                          style={{
                            color: badgeColor,
                            backgroundColor: 'var(--bg-canvas)',
                          }}
                        >
                          {it.kind}
                        </span>
                        <span className="font-mono-code font-medium truncate">{it.label}</span>
                      </span>
                      <span className="text-[10px] truncate max-w-[180px]" style={{ color: 'var(--text-muted)' }}>
                        {it.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Quiet Single-Line Doc Hint Bar */}
        <div
          className="h-6 px-3 border-t shrink-0 flex items-center justify-between gap-3 text-[10.5px] overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <div className="min-w-0 truncate font-mono-code">
            {hoverHint ? (
              <>
                <span style={{ color: 'var(--syntax-fn)' }}>{hoverHint.sig}</span>
                <span> — {hoverHint.desc}</span>
              </>
            ) : (
              <span>Tab Emmet · Ctrl+Space complete</span>
            )}
          </div>
          <span className="hidden md:inline whitespace-nowrap shrink-0 font-mono-code text-[10px]">
            {onFormat && !readOnly ? 'Shift+Alt+F · ' : ''}Ctrl+S · Ctrl+K · Ctrl+F
          </span>
        </div>
      </div>
    );
  }
);

CodeEditor.displayName = 'CodeEditor';
