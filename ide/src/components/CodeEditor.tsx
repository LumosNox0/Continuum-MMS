import React, { useMemo, useRef } from 'react';
import { lexFbmsl } from '@languages/core/lexer';
import { FbmslDiagnostic, FbmslVariant } from '@languages/core/types';
import { MATH_CONSTANTS, OUTPUT_CONSTRUCTORS, SCALAR_FUNCTIONS } from '@languages/core/stdlib';

interface CodeEditorProps {
  value: string;
  onChange?: (val: string) => void;
  variant?: FbmslVariant;
  readOnly?: boolean;
  diagnostics?: FbmslDiagnostic[];
  placeholder?: string;
  label?: string;
  rightSlot?: React.ReactNode;
  fontSize?: number;
  tabSize?: 2 | 4;
  wordWrap?: boolean;
  showLineNumbers?: boolean;
}

const FBMSL_KEYWORDS = new Set([
  'program', 'init', 'identity', 'plugins', 'plugin', 'define', 'definitions',
  'channels', 'process', 'functions', 'fn', 'func', 'function', 'execute',
  'exec', 'render', 'use', 'import', 'as', 'param', 'in', 'step', 'let',
  'output', 'colorspace', 'colourspace', 'fps', 'resolution', 'frame_offset',
  'time_offset', 'x_offset', 'y_offset', 'samples', 'sample', 'load',
  'duration', 'dur', 'frames', 'frame_count', 'framecount', 'sample_rate',
  'res', 'off', 'map', 'cs', 'mode', 'format', 'gamma', 'exposure', 'clamp',
  'if', 'then', 'else', 'for', 'to', 'loop', 'repeat', 'end',
]);

const COLOR_SPACES = new Set(['RGB', 'RGBA', 'HSV', 'HSL', 'YUV', 'GRAY']);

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
      if (val in OUTPUT_CONSTRUCTORS || val === 'sample' || val === 'prev') {
        return { color: 'var(--syntax-builtin)', fontWeight: 500 };
      }
      if (val in SCALAR_FUNCTIONS) return { color: 'var(--syntax-fn)' };
      if (val in MATH_CONSTANTS) return { color: 'var(--syntax-type)' };
      return { color: 'var(--text-primary)' };
    default:
      return { color: 'var(--text-primary)' };
  }
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  variant = 'msls',
  readOnly = false,
  diagnostics = [],
  placeholder,
  label,
  rightSlot,
  fontSize = 13,
  tabSize = 2,
  wordWrap = false,
  showLineNumbers = true,
}) => {
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lines = useMemo(() => value.split('\n'), [value]);

  const errorLines = useMemo(() => {
    const map = new Map<number, FbmslDiagnostic>();
    for (const d of diagnostics) {
      if (d.severity === 'error' && !map.has(d.line)) map.set(d.line, d);
    }
    return map;
  }, [diagnostics]);

  const highlighted = useMemo(() => {
    const { tokens, comments } = lexFbmsl(value, variant, {
      allowSemicolonComment: variant === 'mslc',
    });

    type SpanItem = { offset: number; length: number; style: React.CSSProperties; text: string };
    const items: SpanItem[] = [];

    for (const t of tokens) {
      if (t.kind === 'eof' || t.kind === 'newline') continue;
      items.push({
        offset: t.span.offset,
        length: t.span.length,
        style: getTokenStyle(t.kind, t.value),
        text: value.slice(t.span.offset, t.span.offset + t.span.length),
      });
    }
    for (const c of comments) {
      items.push({
        offset: c.span.offset,
        length: c.span.length,
        style: { color: 'var(--syntax-comment)', fontStyle: 'italic' },
        text: c.raw,
      });
    }
    items.sort((a, b) => a.offset - b.offset);

    const segments: React.ReactNode[] = [];
    let cursor = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.offset < cursor) continue;
      if (it.offset > cursor) {
        segments.push(value.slice(cursor, it.offset));
      }
      segments.push(
        <span key={i} style={it.style}>
          {it.text}
        </span>
      );
      cursor = it.offset + it.length;
    }
    if (cursor < value.length) {
      segments.push(value.slice(cursor));
    }
    if (value.endsWith('\n')) {
      segments.push(' ');
    }
    return segments;
  }, [value, variant]);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || !onChange) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const indent = ' '.repeat(tabSize);
      const next = value.slice(0, start) + indent + value.slice(end);
      onChange(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + tabSize;
      });
    }
  };

  const editorMetricsStyle: React.CSSProperties = {
    fontSize: `${fontSize}px`,
    lineHeight: 1.6,
    tabSize,
  };

  const wrapClass = wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre';

  return (
    <div
      className="flex flex-col h-full min-h-0"
      style={{ backgroundColor: 'var(--bg-editor)' }}
    >
      {(label || rightSlot) && (
        <div
          className="flex items-center justify-between px-3 h-9 border-b shrink-0"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span
            className="text-xs font-medium whitespace-nowrap shrink-0 truncate"
            style={{ color: 'var(--text-secondary)' }}
          >
            {label}
          </span>
          <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>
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
              return (
                <div
                  key={lineNum}
                  title={diag?.message}
                  className={
                    diag ? 'text-[#f43f5e] font-semibold bg-[#f43f5e]/10 pr-1 -mr-2' : ''
                  }
                >
                  {lineNum}
                </div>
              );
            })}
          </div>
        )}

        <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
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
            onChange={(e) => onChange?.(e.target.value)}
            onScroll={handleScroll}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            placeholder={placeholder}
            aria-label={label ?? 'Code editor'}
            style={{ ...editorMetricsStyle, caretColor: 'var(--text-primary)' }}
            className={`absolute inset-0 w-full h-full m-0 py-3 px-4 resize-none overflow-auto bg-transparent font-mono-code text-transparent focus:outline-none ${wrapClass}`}
          />
        </div>
      </div>
    </div>
  );
};
