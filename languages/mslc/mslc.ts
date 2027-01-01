import {
  ColorSpaceRegistry,
  createDefaultIdentity,
  defaultColorSpaceRegistry,
  resolveChannelBindings,
} from '../core/colorSpaces';
import {
  FbmslParseError,
  FbmslTokenCursor,
  formatFbmslExpr,
  makeZeroSpan,
  parseComposeBlock,
  parseFbmslExpr,
  pushParseError,
  unquoteString,
} from '../core/expr';
import { lexFbmsl } from '../core/lexer';
import {
  normalizeDispTokens,
  normalizeRenderFormat,
  normalizeVideoCodec,
  parseRenderRange,
  parseResolutionPair,
} from '../core/renderSpec';
import { parseHexColor } from '../core/stdlib';
import { normalizeLayerBlend } from '../core/layersDict';
import {
  FbmslBufferPass,
  FbmslDiagnostic,
  FbmslDictionaryBlock,
  FbmslFunctionDecl,
  FbmslGlyphDecl,
  FbmslIfBranch,
  FbmslInitBlock,
  FbmslKernelDecl,
  FbmslLayerBlendMode,
  FbmslLayerDecl,
  FbmslMaskDecl,
  FbmslObjectDecl,
  FbmslOperation,
  FbmslPaletteDecl,
  FbmslPaletteStop,
  FbmslParamScale,
  FbmslParseResult,
  FbmslPluginDecl,
  FbmslPostBlock,
  FbmslPostStage,
  FbmslProgram,
  FbmslRenderBlock,
  FbmslSampleDecl,
  FbmslSpan,
  FbmslStateDecl,
} from '../core/types';
import { validateAndClassifyFbmsl } from '../core/validator';
import { expandAutodiffInProgram } from '../core/autodiff';
import { resolveNamedArgsInProgram } from '../core/namedArgs';
import { formatParamScaleSyntax, resolveParamScalePreset } from '../core/paramScale';
import { expandPatternsInProgram } from '../core/pattern';

type Stage = 'init' | 'dictionary' | 'process' | 'post' | 'render';
const STAGE_ORDER: Record<Stage, number> = { init: 0, dictionary: 1, process: 2, post: 3, render: 4 };

interface RawParagraph {
  stage: Stage | null;
  explicitHeader: boolean;
  startLine: number;
  text: string;
}

/**
 * Splits compact MSLC source into paragraphs separated by blank lines or explicit @init/@process/@render markers.
 * Enforces MSLC's strict paragraph ordering rule: init -> process -> render.
 */
function splitParagraphs(source: string): RawParagraph[] {
  const lines = source.split('\n');
  const paragraphs: RawParagraph[] = [];
  let current: RawParagraph | null = null;

  const flush = () => {
    if (current && current.text.trim().length > 0) {
      paragraphs.push(current);
    }
    current = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (trimmed === '') {
      flush();
      continue;
    }

    const headerMatch = trimmed.match(/^@(init|dictionary|process|post|render)\b(.*)$/i);
    if (headerMatch) {
      flush();
      const stage = headerMatch[1].toLowerCase() as Stage;
      const rest = headerMatch[2].trim();
      current = {
        stage,
        explicitHeader: true,
        startLine: idx + 1,
        text: rest ? `${rest}\n` : '',
      };
      continue;
    }

    // Comment-only line at top level: keep attached inside paragraph if open, or start comment buffer
    if (!current) {
      current = {
        stage: null,
        explicitHeader: false,
        startLine: idx + 1,
        text: rawLine + '\n',
      };
    } else {
      current.text += rawLine + '\n';
    }
  }
  flush();

  return paragraphs;
}

function stripCommentsForDetection(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/;;.*$/gm, '')
    .trim();
}

function inferParagraphStage(text: string): Stage | null {
  const clean = stripCommentsForDetection(text);
  if (!clean) return null;
  if (/^(cs|fps|res|off|dur|duration|frames|frame_count|sr|use|map|name)\s*=|^use\s+|^load\s+|^palette\s+|^gradient\s+|^#\w+/m.test(clean)) return 'init';
  if (/^(object|obj)\s+\w+/m.test(clean)) return 'dictionary';
  if (/^(out|mode|fmt|gamma|exposure|clamp)\s*=|^=>\s*/m.test(clean)) return 'render';
  return 'process';
}

/**
 * Parses an MSLC (.mslc) Compact source file into the shared FBMSL semantic IR.
 * Distinct paragraph-based syntax with STRICT fixed order: init -> process -> render.
 */
export function parseMslc(
  source: string,
  registry: ColorSpaceRegistry = defaultColorSpaceRegistry
): FbmslParseResult {
  const fullLex = lexFbmsl(source, 'mslc', { allowSemicolonComment: true });
  const diagnostics: FbmslDiagnostic[] = [...fullLex.diagnostics];

  // Guard against MSLS block syntax inside MSLC
  const mslsBlockPattern = /\b(identity|plugins|functions|execute)\s*\{/;
  const mslsMatch = source.match(mslsBlockPattern);
  if (mslsMatch) {
    const offset = mslsMatch.index ?? 0;
    const lineNum = source.slice(0, offset).split('\n').length;
    diagnostics.push({
      severity: 'error',
      code: 'MSLC_MSLS_BLOCK_SYNTAX',
      message: `MSLS sub-block '${mslsMatch[1]} { ... }' is not permitted in compact MSLC. Use @init / @process / @render paragraphs instead.`,
      line: lineNum,
      column: 1,
      variant: 'mslc',
      stage: 'structure',
    });
    return { variant: 'mslc', program: null, diagnostics, rawSource: source };
  }

  const identity = createDefaultIdentity();
  const plugins: FbmslPluginDecl[] = [];
  const samples: FbmslSampleDecl[] = [];
  const customChannels = new Map<number, string>();
  const variables: FbmslInitBlock['variables'] = [];
  const params: FbmslInitBlock['params'] = [];
  const palettes: FbmslPaletteDecl[] = [];
  const states: FbmslStateDecl[] = [];
  const glyphs: FbmslGlyphDecl[] = [];
  const rawDirectives: FbmslInitBlock['rawDirectives'] = [];
  const preservedUnknown: FbmslProgram['preservedUnknown'] = [];
  const dictionaryObjects: FbmslObjectDecl[] = [];
  let dictionaryPresent = false;
  let dictionarySpan = undefined as FbmslSpan | undefined;
  const functions: FbmslFunctionDecl[] = [];
  const buffers: FbmslBufferPass[] = [];
  const processMasks: FbmslMaskDecl[] = [];
  const layers: FbmslLayerDecl[] = [];
  const operations: FbmslOperation[] = [];
  const postItems: FbmslPostStage[] = [];
  let postPresent = false;
  let postSpan = undefined as FbmslPostBlock['span'];
  let orderCounter = 0;

  let programName = 'Untitled';
  let title: string | undefined;
  let initPresent = false;
  let processPresent = false;
  const seenStages = new Set<Stage>();
  let lastStageOrder = -1;

  const render: FbmslRenderBlock = {
    present: false,
    mode: 'visual',
    format: 'canvas',
    gamma: 1.0,
    exposure: 1.0,
    clampOutput: true,
    outputTargets: [],
    options: {},
  };

  const rawParagraphs = splitParagraphs(source);

  const resolvedParagraphs: Array<RawParagraph & { resolvedStage: Stage }> = [];
  for (const p of rawParagraphs) {
    const stripped = stripCommentsForDetection(p.text);
    if (!p.explicitHeader && !stripped) {
      continue; // Pure comment paragraph preserved in fullLex.comments
    }
    const stage = p.stage ?? inferParagraphStage(p.text) ?? 'process';
    resolvedParagraphs.push({ ...p, resolvedStage: stage });
  }

  // Enforce strict fixed order: init -> process -> render
  for (const p of resolvedParagraphs) {
    const order = STAGE_ORDER[p.resolvedStage];
    if (seenStages.has(p.resolvedStage)) {
      diagnostics.push({
        severity: 'error',
        code: 'MSLC_DUPLICATE_PARAGRAPH',
        message: `Duplicate '${p.resolvedStage}' paragraph at line ${p.startLine}. MSLC allows at most one paragraph per stage in order: init -> dictionary -> process -> post -> render.`,
        line: p.startLine,
        column: 1,
        variant: 'mslc',
        stage: 'structure',
      });
    } else if (order < lastStageOrder) {
      diagnostics.push({
        severity: 'error',
        code: 'MSLC_PARAGRAPH_ORDER',
        message: `Paragraph '${p.resolvedStage}' at line ${p.startLine} is out of order. MSLC enforces fixed paragraph order: init -> dictionary -> process -> post -> render.`,
        line: p.startLine,
        column: 1,
        variant: 'mslc',
        stage: 'structure',
      });
    }
    seenStages.add(p.resolvedStage);
    lastStageOrder = Math.max(lastStageOrder, order);
  }

  if (diagnostics.some((d) => d.severity === 'error')) {
    return { variant: 'mslc', program: null, diagnostics, rawSource: source };
  }

  const parseParagraphTokens = (text: string, lineOffset: number) => {
    const lexed = lexFbmsl(text, 'mslc', { allowSemicolonComment: true });
    // Shift line numbers to match original file
    const shifted = lexed.tokens.map((t) => ({
      ...t,
      span: { ...t.span, line: t.span.line + lineOffset - 1 },
    }));
    return new FbmslTokenCursor(shifted, 'mslc');
  };

  try {
    for (const p of resolvedParagraphs) {
      const c = parseParagraphTokens(p.text, p.startLine);
      c.skipSeparators();

      if (p.resolvedStage === 'init') {
        initPresent = true;
        while (c.peek().kind !== 'eof') {
          const t = c.peek();
          // Compact header: #Name "Optional Title"
          if (t.kind === 'directive' && t.value === '#') {
            c.advance();
            programName = c.expect('identifier', undefined, 'MSLC_NAME', 'Expected program name after #.').value;
            if (c.peek().kind === 'string') {
              title = unquoteString(c.advance().value);
            }
          }
          // Compact param: @p=1.0[0.0..5.0:0.1]
          else if (t.kind === 'directive' && t.value === '@') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_PARAM_NAME', 'Expected parameter name after @.');
            c.expect('operator', '=');
            const parseNum = () => {
              let s = 1;
              if (c.match('operator', '-')) s = -1;
              return s * Number(c.expect('number').value);
            };
            const defVal = parseNum();
            let min = Math.min(0, defVal - 1);
            let max = Math.max(1, defVal + 1);
            let step = 0.01;
            if (c.match('punctuation', '[')) {
              min = parseNum();
              c.expect('operator', '..');
              max = parseNum();
              if (c.match('punctuation', ':')) {
                step = Math.abs(parseNum()) || 0.01;
              }
              c.expect('punctuation', ']');
            }
            let scale: FbmslParamScale | undefined;
            if (c.peek().kind === 'identifier' && (c.peek().value === 'log' || c.peek().value === 'exp')) {
              const kind = c.advance().value as 'log' | 'exp';
              let rawArg: string | number | undefined;
              if (c.match('punctuation', '(')) {
                const at = c.peek();
                if (at.kind === 'number') rawArg = Number(c.advance().value);
                else if (at.kind === 'identifier' || at.kind === 'string') rawArg = unquoteString(c.advance().value);
                c.expect('punctuation', ')');
              }
              scale = resolveParamScalePreset(kind, rawArg);
            }
            params.push({ name: nameTok.value, defaultValue: defVal, min, max, step, ...(scale ? { scale } : {}), span: nameTok.span });
          }
          // Persistent state declaration: state pos=vec2(0,0)
          else if (t.kind === 'identifier' && t.value === 'state') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_STATE_NAME', 'Expected state variable name.');
            c.expect('operator', '=', 'MSLC_STATE_EQ', "Expected '=' after state variable name.");
            const initial = parseFbmslExpr(c, false);
            const dim: 1 | 2 | 3 | 4 =
              initial.type === 'call' && initial.name === 'vec4'
                ? 4
                : initial.type === 'call' && (initial.name === 'vec3' || initial.name === 'rgb' || initial.name === 'hsv' || initial.name === 'hsl')
                ? 3
                : initial.type === 'call' && initial.name === 'vec2'
                ? 2
                : 1;
            states.push({ name: nameTok.value, initial, dim, span: nameTok.span });
          }
          // Procedural macro-glyph declaration: glyph "@" { => ... }
          else if (t.kind === 'identifier' && t.value === 'glyph') {
            c.advance();
            const chTok = c.expect('string', undefined, 'MSLC_GLYPH_CHAR', 'Expected quoted character for glyph declaration.');
            const glyphChar = unquoteString(chTok.value).charAt(0) || '@';
            const body: FbmslOperation[] = [];
            c.expect('punctuation', '{', 'MSLC_GLYPH_LBRACE', "Expected '{' to open glyph body.");
            c.skipSeparators();
            while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
              if (c.peek().kind === 'eof') {
                throw new FbmslParseError('MSLC_UNCLOSED_GLYPH', "Unterminated glyph block. Expected '}'.", chTok.span.line, chTok.span.column);
              }
              const gt = c.peek();
              if (gt.kind === 'operator' && gt.value === '=>') {
                c.advance();
                const expr = parseFbmslExpr(c, true);
                body.push({
                  kind: 'output',
                  target: 'output',
                  coords: [],
                  expr,
                  dependencies: [],
                  references: [],
                  orderIndex: orderCounter++,
                  executionStrategy: 'pointwise-simd',
                  span: gt.span,
                });
              } else if (gt.kind === 'identifier' && c.peek(1).kind === 'operator' && c.peek(1).value === '=') {
                const gn = c.advance();
                c.advance();
                const expr = parseFbmslExpr(c, true);
                body.push({
                  kind: 'variable',
                  target: gn.value,
                  coords: [],
                  expr,
                  dependencies: [],
                  references: [],
                  orderIndex: orderCounter++,
                  executionStrategy: 'pointwise-simd',
                  span: gn.span,
                });
              } else {
                const expr = parseFbmslExpr(c, true);
                body.push({
                  kind: 'output',
                  target: 'output',
                  coords: [],
                  expr,
                  dependencies: [],
                  references: [],
                  orderIndex: orderCounter++,
                  executionStrategy: 'pointwise-simd',
                  span: gt.span,
                });
              }
              c.skipSeparators();
            }
            c.expect('punctuation', '}');
            glyphs.push({ char: glyphChar, operations: body, span: t.span });
          }
          // Sample reference: load img="sample:zone-plate"
          else if (t.kind === 'identifier' && t.value === 'load') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_SAMPLE_NAME', 'Expected sample binding name after load.');
            c.expect('operator', '=', 'MSLC_SAMPLE_EQ', "Expected '=' after sample binding name.");
            const uriTok = c.expect('string', undefined, 'MSLC_SAMPLE_URI', 'Expected quoted sample URI.');
            samples.push({ name: nameTok.value, uri: unquoteString(uriTok.value), span: nameTok.span });
          }
          // Palette declaration: palette sunset = (0.0:"#120c28", 0.5:rgb(0.9,0.3,0.4), 1.0:"#ffe4a1")
          else if (t.kind === 'identifier' && (t.value === 'palette' || t.value === 'gradient')) {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_PALETTE_NAME', 'Expected palette name.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_PALETTE_EQ', "Expected '=' or ':' after palette name.", nameTok.span.line, nameTok.span.column);
            }
            c.expect('punctuation', '(', 'MSLC_PALETTE_LPAREN', "Expected '(' opening palette stop list.");
            const parseNum = () => {
              let s = 1;
              if (c.match('operator', '-')) s = -1;
              return s * Number(c.expect('number').value);
            };
            const stops: FbmslPaletteStop[] = [];
            c.skipNewlines();
            while (!(c.peek().kind === 'punctuation' && c.peek().value === ')')) {
              const stopSpan = c.peek().span;
              const pos = Math.max(0, Math.min(1, parseNum()));
              if (!c.match('punctuation', ':') && !c.match('operator', '=')) {
                throw new FbmslParseError('MSLC_PALETTE_SEP', "Expected ':' after stop position.", stopSpan.line, stopSpan.column);
              }
              const ct = c.peek();
              let rgb: [number, number, number];
              if (ct.kind === 'string') {
                const str = unquoteString(c.advance().value);
                const parsed = parseHexColor(str);
                if (!parsed) {
                  throw new FbmslParseError('MSLC_BAD_HEX_COLOR', `Invalid hex color '${str}'.`, ct.span.line, ct.span.column);
                }
                rgb = parsed;
              } else if (ct.kind === 'identifier' && ct.value === 'rgb') {
                c.advance();
                c.expect('punctuation', '(');
                const r = Math.max(0, Math.min(1, parseNum()));
                c.expect('punctuation', ',');
                const g = Math.max(0, Math.min(1, parseNum()));
                c.expect('punctuation', ',');
                const b = Math.max(0, Math.min(1, parseNum()));
                c.expect('punctuation', ')');
                rgb = [r, g, b];
              } else {
                throw new FbmslParseError('MSLC_PALETTE_COLOR', `Expected quoted "#rrggbb" or rgb(r,g,b), found '${ct.value}'.`, ct.span.line, ct.span.column);
              }
              stops.push({ pos, r: rgb[0], g: rgb[1], b: rgb[2], span: stopSpan });
              c.skipNewlines();
              if (!c.match('punctuation', ',')) break;
              c.skipNewlines();
            }
            c.expect('punctuation', ')', 'MSLC_PALETTE_RPAREN', "Expected ')' closing palette stop list.");
            palettes.push({ name: nameTok.value, stops, span: t.span });
          }
          // Plugin import: use math.noise as noise
          else if (t.kind === 'identifier' && t.value === 'use') {
            c.advance();
            let modName = c.expect('identifier', undefined, 'MSLC_PLUGIN_MOD', 'Expected plugin name after use.').value;
            while (c.match('punctuation', '.')) {
              modName += '.' + c.expect('identifier', undefined, 'MSLC_PLUGIN_MOD', "Expected identifier after '.' in plugin name.").value;
            }
            let alias: string | undefined;
            if (c.peek().kind === 'identifier' && c.peek().value === 'as') {
              c.advance();
              alias = c.expect('identifier').value;
            }
            plugins.push({ module: modName, alias, span: t.span });
          }
          // Compact key=value directives
          else if (t.kind === 'identifier') {
            const keyTok = c.advance();
            const key = keyTok.value.toLowerCase();
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_INIT_EQ', `Expected '=' after '${keyTok.value}' in @init paragraph.`, keyTok.span.line, keyTok.span.column);
            }
            if (key === 'cs' || key === 'colorspace') {
              identity.colorSpace = c.expect('identifier').value.toUpperCase();
              identity.colorSpaceExplicit = true;
            } else if (key === 'name') {
              programName = c.peek().kind === 'string' ? unquoteString(c.advance().value) : c.expect('identifier').value;
            } else if (key === 'fps') {
              identity.fps = Math.max(1, Math.min(240, Number(c.expect('number').value)));
            } else if (key === 'res') {
              const first = c.expect('number').value;
              const mid = c.peek();
              if (mid.value === 'x' || mid.value === 'X') {
                c.advance();
                const h = c.expect('number').value;
                identity.width = Math.max(16, Math.min(2048, Number(first)));
                identity.height = Math.max(16, Math.min(2048, Number(h)));
              } else if (mid.value.startsWith('x')) {
                c.advance();
                identity.width = Math.max(16, Math.min(2048, Number(first)));
                identity.height = Math.max(16, Math.min(2048, Number(mid.value.slice(1))));
              }
            } else if (key === 'dur' || key === 'duration') {
              identity.duration = Math.max(0.05, Math.min(60, Number(c.expect('number').value)));
              identity.durationExplicit = true;
              identity.lengthMode = 'duration';
            } else if (key === 'frames' || key === 'frame_count') {
              const count = Math.max(1, Math.min(36000, Math.round(Number(c.expect('number').value))));
              identity.frameCount = count;
              identity.frameCountExplicit = true;
              identity.lengthMode = 'frames';
              identity.duration = count / Math.max(1, identity.fps);
            } else if (key === 'sr') {
              identity.sampleRate = Math.max(8000, Math.min(96000, Number(c.expect('number').value)));
            } else if (key === 'depth' || key === 'res_z' || key === 'resz') {
              const v = Math.max(1, Math.min(2048, Number(c.expect('number').value)));
              if (Number.isFinite(v)) { identity.depth = v; identity.resZ = v; }
            } else if (key === 'res_x' || key === 'resx') {
              const v = Math.max(1, Math.min(4096, Number(c.expect('number').value)));
              if (Number.isFinite(v)) { identity.resX = v; identity.width = Math.max(16, Math.min(4096, Math.round(v))); }
            } else if (key === 'res_y' || key === 'resy') {
              const v = Math.max(1, Math.min(4096, Number(c.expect('number').value)));
              if (Number.isFinite(v)) { identity.resY = v; identity.height = Math.max(16, Math.min(4096, Math.round(v))); }
            } else if (key === 'res_t' || key === 'rest') {
              const v = Math.max(1, Math.min(96000, Number(c.expect('number').value)));
              if (Number.isFinite(v)) identity.resT = v;
            } else if (key === 'sr_x' || key === 'srx') {
              const v = Number(c.expect('number').value);
              if (Number.isFinite(v) && v > 0) identity.srX = v;
            } else if (key === 'sr_y' || key === 'sry') {
              const v = Number(c.expect('number').value);
              if (Number.isFinite(v) && v > 0) identity.srY = v;
            } else if (key === 'sr_z' || key === 'srz') {
              const v = Number(c.expect('number').value);
              if (Number.isFinite(v) && v > 0) identity.srZ = v;
            } else if (key === 'sr_t' || key === 'srt') {
              const v = Number(c.expect('number').value);
              if (Number.isFinite(v) && v > 0) identity.srT = v;
            } else if (key === 'off') {
              // off=frame,time,x,y
              const nums: number[] = [];
              const readNum = () => {
                let s = 1;
                if (c.match('operator', '-')) s = -1;
                return s * Number(c.expect('number').value);
              };
              nums.push(readNum());
              while (c.match('punctuation', ',')) nums.push(readNum());
              if (nums[0] !== undefined) identity.frameOffset = nums[0];
              if (nums[1] !== undefined) identity.timeOffset = nums[1];
              if (nums[2] !== undefined) identity.xOffset = nums[2];
              if (nums[3] !== undefined) identity.yOffset = nums[3];
            } else if (key === 'map') {
              // map=luma,chroma_u,chroma_v
              const csSpec = registry.get(identity.colorSpace) ?? registry.get('RGB')!;
              const names: string[] = [];
              names.push(c.expect('identifier').value);
              while (c.match('punctuation', ',')) {
                names.push(c.expect('identifier').value);
              }
              if (names.length !== csSpec.defaultChannels.length) {
                diagnostics.push({
                  severity: 'error',
                  code: 'MSLC_CHANNEL_COUNT',
                  message: `Colour space ${csSpec.id} requires ${csSpec.defaultChannels.length} channel name(s), got ${names.length}.`,
                  line: keyTok.span.line,
                  column: keyTok.span.column,
                  variant: 'mslc',
                  stage: 'semantic',
                });
              }
              names.forEach((n, idx) => {
                if (idx < csSpec.defaultChannels.length) customChannels.set(idx, n);
              });
            } else {
              const expr = parseFbmslExpr(c, false);
              variables.push({ name: keyTok.value, expr, span: keyTok.span });
            }
          } else {
            throw new FbmslParseError(
              'MSLC_INIT_TOKEN',
              `Unexpected token '${t.value}' in @init paragraph.`,
              t.span.line,
              t.span.column
            );
          }
          c.skipSeparators();
        }
      } else if (p.resolvedStage === 'dictionary') {
        dictionaryPresent = true;
        dictionarySpan = { line: p.startLine, column: 1, offset: 0, length: 0 };
        const readSignedNum = () => {
          let s = 1;
          if (c.match('operator', '-')) s = -1;
          return s * Number(c.expect('number', undefined, 'MSLC_NUM', 'Expected numeric value.').value);
        };
        while (c.peek().kind !== 'eof') {
          const t = c.peek();
          if (t.kind === 'identifier' && (t.value === 'object' || t.value === 'obj')) {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_OBJECT_NAME', 'Expected object name after object.');
            c.expect('punctuation', '{', 'MSLC_OBJECT_LBRACE', `Expected '{' to open object '${nameTok.value}'.`);
            const properties: FbmslObjectDecl['properties'] = {};
            let activeStart: number | undefined;
            let activeEnd: number | undefined;
            c.skipSeparators();
            while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
              if (c.peek().kind === 'eof') {
                throw new FbmslParseError('MSLC_UNCLOSED_OBJECT', `Unterminated object '${nameTok.value}'. Expected '}'.`, nameTok.span.line, nameTok.span.column);
              }
              const propTok = c.expect('identifier', undefined, 'MSLC_OBJECT_PROP', `Expected property name inside object '${nameTok.value}'.`);
              if (!c.match('punctuation', ':') && !c.match('operator', '=') && !c.match('operator', ':=')) {
                throw new FbmslParseError('MSLC_OBJECT_SEP', `Expected ':' or '=' after property '${propTok.value}'.`, propTok.span.line, propTok.span.column);
              }
              if (propTok.value === 'active') {
                const pk = c.peek();
                if (pk.kind === 'punctuation' && pk.value === '[') {
                  c.advance();
                  activeStart = readSignedNum();
                  if (!c.match('operator', '..') && !c.match('punctuation', ',')) {
                    throw new FbmslParseError('MSLC_ACTIVE_SEP', "Expected '..' or ',' in active range.", pk.span.line, pk.span.column);
                  }
                  activeEnd = readSignedNum();
                  c.expect('punctuation', ']');
                } else {
                  activeStart = readSignedNum();
                  if (c.match('operator', '..')) {
                    activeEnd = readSignedNum();
                  } else {
                    activeEnd = activeStart;
                  }
                }
              } else {
                properties[propTok.value] = parseFbmslExpr(c, true);
              }
              c.skipSeparators();
            }
            c.expect('punctuation', '}');
            dictionaryObjects.push({
              name: nameTok.value,
              ...(activeStart !== undefined ? { activeStart } : {}),
              ...(activeEnd !== undefined ? { activeEnd } : {}),
              properties,
              span: nameTok.span,
            });
          } else {
            throw new FbmslParseError('MSLC_DICT_TOKEN', `Unexpected token '${t.value}' in @dictionary paragraph. Expected 'object'.`, t.span.line, t.span.column);
          }
          c.skipSeparators();
        }
      } else if (p.resolvedStage === 'process') {
        processPresent = true;
        const activeChannels = resolveChannelBindings(identity.colorSpace, customChannels, registry);

        const parseProcessStmt = (targetList: FbmslOperation[]) => {
          const t = c.peek();
          // Output shorthand: => expr
          if (t.kind === 'operator' && t.value === '=>') {
            c.advance();
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'output',
              target: 'output',
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: t.span,
            });
            return;
          }

          const parseStmtBlock = (): FbmslOperation[] => {
            const body: FbmslOperation[] = [];
            c.expect('punctuation', '{', 'MSLC_BLOCK_LBRACE', "Expected '{' to open block.");
            c.skipSeparators();
            while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
              if (c.peek().kind === 'eof') {
                throw new FbmslParseError('MSLC_UNCLOSED_BLOCK', "Unterminated block. Expected '}'.", 1, 1);
              }
              parseProcessStmt(body);
              c.skipSeparators();
            }
            c.expect('punctuation', '}');
            return body;
          };

          // Conditional: if cond then stmt else stmt OR if cond { ... } else { ... }
          if (t.kind === 'identifier' && t.value === 'if') {
            c.advance();
            const cond = parseFbmslExpr(c, false);
            c.skipNewlines();
            c.match('identifier', 'then');
            c.skipNewlines();

            const parseBranchBody = (): FbmslOperation[] => {
              if (c.peek().kind === 'punctuation' && c.peek().value === '{') return parseStmtBlock();
              const single: FbmslOperation[] = [];
              parseProcessStmt(single);
              return single;
            };

            const branches: FbmslIfBranch[] = [{ condition: cond, body: parseBranchBody(), span: t.span }];
            let elseBody: FbmslOperation[] | undefined;

            while (true) {
              const saved = c.pos;
              c.skipNewlines();
              if (c.match('identifier', 'else')) {
                c.skipNewlines();
                if (c.peek().kind === 'identifier' && c.peek().value === 'if') {
                  const elifTok = c.advance();
                  const elifCond = parseFbmslExpr(c, false);
                  c.skipNewlines();
                  c.match('identifier', 'then');
                  c.skipNewlines();
                  branches.push({ condition: elifCond, body: parseBranchBody(), span: elifTok.span });
                  continue;
                }
                elseBody = parseBranchBody();
                break;
              }
              c.pos = saved;
              break;
            }

            targetList.push({
              kind: 'if',
              target: 'if',
              coords: [],
              expr: cond,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: t.span,
              branches,
              elseBody,
            });
            return;
          }

          // Persistent state update: next pos=vec2(pos.x+vel.x,pos.y+vel.y)
          if (t.kind === 'identifier' && t.value === 'next') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_NEXT_STATE', 'Expected state variable name after next.');
            c.expect('operator', '=', 'MSLC_NEXT_EQ', "Expected '=' after state variable name in next.");
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'next',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: ['temporal'],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'history-temporal',
              span: nameTok.span,
            });
            return;
          }

          // Shared mask declaration: mask name=expr
          if (t.kind === 'identifier' && t.value === 'mask') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_MASK_NAME', 'Expected mask name after mask.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_MASK_EQ', "Expected '=' or ':' after mask name.", nameTok.span.line, nameTok.span.column);
            }
            const expr = parseFbmslExpr(c, true);
            const ord = orderCounter++;
            if (targetList === operations) {
              processMasks.push({ name: nameTok.value, expr, orderIndex: ord, span: nameTok.span });
            }
            targetList.push({
              kind: 'mask',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: ord,
              executionStrategy: 'pointwise-simd',
              span: nameTok.span,
            });
            return;
          }

          // Kernel / fixed-array declaration: kernel name=expr
          if (t.kind === 'identifier' && t.value === 'kernel') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_KERNEL_NAME', 'Expected kernel name after kernel.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_KERNEL_EQ', "Expected '=' or ':' after kernel name.", nameTok.span.line, nameTok.span.column);
            }
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'kernel',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: nameTok.span,
            });
            return;
          }

          // Bounded loop: for k=0 to 6 [step s] { ... } OR repeat(n){...} / loop(n){...}
          if (t.kind === 'identifier' && (t.value === 'for' || t.value === 'loop' || t.value === 'repeat')) {
            const kw = c.advance();
            const zeroNum = { type: 'number' as const, value: 0, span: kw.span };
            if ((kw.value === 'loop' || kw.value === 'repeat') && c.match('punctuation', '(')) {
              const countExpr = parseFbmslExpr(c, false);
              c.expect('punctuation', ')', 'MSLC_LOOP_RPAREN', `Expected ')' after ${kw.value} count.`);
              c.skipNewlines();
              const body = parseStmtBlock();
              targetList.push({
                kind: 'for',
                target: kw.value,
                coords: [],
                expr: countExpr,
                dependencies: [],
                references: [],
                orderIndex: orderCounter++,
                executionStrategy: 'pointwise-simd',
                span: kw.span,
                loop: {
                  varName: '__loop',
                  start: zeroNum,
                  end: countExpr,
                  step: { type: 'number', value: 1, span: kw.span },
                  isCountLoop: true,
                },
                body,
              });
              return;
            }

            const hasParen = c.match('punctuation', '(') !== null;
            const varTok = c.expect('identifier', undefined, 'MSLC_FOR_VAR', 'Expected loop variable name.');
            c.expect('operator', '=', 'MSLC_FOR_EQ', "Expected '=' after loop variable.");
            const startExpr = parseFbmslExpr(c, false);
            c.expect('identifier', 'to', 'MSLC_FOR_TO', "Expected 'to' in loop header.");
            const endExpr = parseFbmslExpr(c, false);
            let stepExpr: typeof startExpr | null = null;
            if (c.match('identifier', 'step')) {
              stepExpr = parseFbmslExpr(c, false);
            }
            if (hasParen) c.expect('punctuation', ')');
            c.skipNewlines();
            const body = parseStmtBlock();
            targetList.push({
              kind: 'for',
              target: varTok.value,
              coords: [],
              expr: endExpr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: kw.span,
              loop: {
                varName: varTok.value,
                start: startExpr,
                end: endExpr,
                step: stepExpr,
                isCountLoop: false,
              },
              body,
            });
            return;
          }

          // Loop control: break / continue
          if (t.kind === 'identifier' && (t.value === 'break' || t.value === 'continue')) {
            c.advance();
            targetList.push({
              kind: t.value,
              target: t.value,
              coords: [],
              expr: { type: 'number', value: 0, span: t.span },
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: t.span,
            });
            return;
          }

          // Multi-pass buffer block: buffer trail { ... }
          if (t.kind === 'identifier' && t.value === 'buffer' && targetList === operations) {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_BUFFER_NAME', 'Expected buffer pass name.');
            const body = parseStmtBlock();
            buffers.push({
              name: nameTok.value,
              operations: body,
              span: nameTok.span,
            });
            return;
          }

          // Layer sub-block: layer name [mask] [blend:add] [opacity:0.8] [mask:m] [res:512x512] [enabled:false] [audio:false] { ... }
          if (t.kind === 'identifier' && t.value === 'layer' && targetList === operations) {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_LAYER_NAME', 'Expected layer name after layer.');
            let isMask = false;
            let blend: FbmslLayerBlendMode | undefined;
            let opacity: FbmslMaskDecl['expr'] | undefined;
            let maskExpr: FbmslMaskDecl['expr'] | undefined;
            let resX: number | undefined;
            let resY: number | undefined;
            let enabled: boolean | undefined;
            let audio: boolean | undefined;
            while (!(c.peek().kind === 'punctuation' && c.peek().value === '{') && c.peek().kind !== 'eof') {
              c.skipNewlines();
              const mod = c.peek();
              if (mod.kind === 'identifier' && mod.value === 'mask') {
                const nxt = c.peek(1);
                if ((nxt.kind === 'punctuation' && nxt.value === ':') || (nxt.kind === 'operator' && nxt.value === '=')) {
                  c.advance();
                  c.advance();
                  maskExpr = parseFbmslExpr(c, false);
                } else {
                  c.advance();
                  isMask = true;
                  blend = 'mask';
                }
              } else if (mod.kind === 'identifier' && mod.value === 'blend') {
                c.advance();
                if (!c.match('punctuation', ':') && !c.match('operator', '=')) {
                  throw new FbmslParseError('MSLC_LAYER_BLEND', "Expected ':' or '=' after blend.", mod.span.line, mod.span.column);
                }
                const raw = c.advance().value;
                const norm = normalizeLayerBlend(raw);
                if (norm) {
                  blend = norm;
                  if (norm === 'mask') isMask = true;
                } else {
                  diagnostics.push({
                    severity: 'warning',
                    code: 'MSLC_UNKNOWN_LAYER_BLEND',
                    message: `Unknown layer blend mode '${raw}'. Defaulting to 'normal'.`,
                    line: mod.span.line,
                    column: mod.span.column,
                    variant: 'mslc',
                    stage: 'structure',
                  });
                }
              } else if (mod.kind === 'identifier' && mod.value === 'opacity') {
                c.advance();
                c.match('punctuation', ':');
                c.match('operator', '=');
                opacity = parseFbmslExpr(c, false);
              } else if (mod.kind === 'identifier' && (mod.value === 'res' || mod.value === 'resolution')) {
                c.advance();
                c.match('punctuation', ':');
                c.match('operator', '=');
                const pair = parseResolutionPair(c.advance().value);
                if (pair) {
                  resX = pair[0];
                  resY = pair[1];
                }
              } else if (mod.kind === 'identifier' && mod.value === 'enabled') {
                c.advance();
                c.match('punctuation', ':');
                c.match('operator', '=');
                const v = c.advance().value.toLowerCase();
                enabled = v !== 'false' && v !== '0' && v !== 'off';
              } else if (mod.kind === 'identifier' && mod.value === 'audio') {
                c.advance();
                c.match('punctuation', ':');
                c.match('operator', '=');
                const v = c.advance().value.toLowerCase();
                audio = v !== 'false' && v !== '0' && v !== 'off';
              } else {
                break;
              }
            }
            const body = parseStmtBlock();
            layers.push({
              name: nameTok.value,
              ...(isMask ? { isMask: true } : {}),
              ...(blend ? { blend } : {}),
              ...(opacity ? { opacity } : {}),
              ...(maskExpr ? { maskExpr } : {}),
              ...(resX !== undefined ? { resX } : {}),
              ...(resY !== undefined ? { resY } : {}),
              ...(enabled !== undefined ? { enabled } : {}),
              ...(audio !== undefined ? { audio } : {}),
              operations: body,
              span: nameTok.span,
            });
            return;
          }

          // Compact inline function vs channel op vs variable
          if (t.kind === 'identifier') {
            const nameTok = c.advance();
            let coords: string[] = [];
            const hasParens = c.match('punctuation', '(') !== null;
            if (hasParens) {
              if (!c.match('punctuation', ')')) {
                do {
                  coords.push(c.expect('identifier').value);
                } while (c.match('punctuation', ','));
                c.expect('punctuation', ')');
              }
            }

            // Ordered composition attached: R{x,y,t; x^2-sin(y); +x*y*t}
            if (c.peek().kind === 'punctuation' && c.peek().value === '{') {
              const expr = parseComposeBlock(c);
              const isChannel = activeChannels.some((ch) => ch.variableName === nameTok.value);
              targetList.push({
                kind: isChannel ? 'channel' : 'variable',
                target: nameTok.value,
                coords,
                expr,
                dependencies: [],
                references: [],
                orderIndex: orderCounter++,
                executionStrategy: 'pointwise-simd',
                span: nameTok.span,
              });
              return;
            }

            const isAssign = c.match('operator', '=') || c.match('operator', ':=');
            if (!isAssign) {
              throw new FbmslParseError(
                'MSLC_PROCESS_ASSIGN',
                `Expected '=', ':=', or '{...}' composition after '${nameTok.value}'.`,
                nameTok.span.line,
                nameTok.span.column
              );
            }

            const expr = parseFbmslExpr(c, true);
            const isChannel = activeChannels.some((ch) => ch.variableName === nameTok.value);

            // Axis resolution / sample-rate directives written inside @process
            const pKey = nameTok.value.toLowerCase();
            if (!hasParens && !isChannel && expr.type === 'number' && Number.isFinite(expr.value) && expr.value > 0) {
              if (pKey === 'res_x' || pKey === 'resx') {
                identity.resX = expr.value;
                identity.width = Math.max(16, Math.min(4096, Math.round(expr.value)));
                return;
              } else if (pKey === 'res_y' || pKey === 'resy') {
                identity.resY = expr.value;
                identity.height = Math.max(16, Math.min(4096, Math.round(expr.value)));
                return;
              } else if (pKey === 'res_z' || pKey === 'resz' || pKey === 'depth') {
                identity.resZ = expr.value;
                identity.depth = Math.max(1, Math.min(2048, Math.round(expr.value)));
                return;
              } else if (pKey === 'res_t' || pKey === 'rest') {
                identity.resT = expr.value;
                return;
              } else if (pKey === 'sr_x' || pKey === 'srx') {
                identity.srX = expr.value;
                return;
              } else if (pKey === 'sr_y' || pKey === 'sry') {
                identity.srY = expr.value;
                return;
              } else if (pKey === 'sr_z' || pKey === 'srz') {
                identity.srZ = expr.value;
                return;
              } else if (pKey === 'sr_t' || pKey === 'srt') {
                identity.srT = expr.value;
                return;
              } else if (pKey === 'res' || pKey === 'resolution') {
                const sq = Math.max(16, Math.min(4096, Math.round(expr.value)));
                identity.width = sq;
                identity.height = sq;
                identity.resX = sq;
                identity.resY = sq;
                return;
              }
            }

            // In MSLC, `name(a, b) = expr` where `name` is NOT a channel defines a compact inline function
            if (hasParens && !isChannel && targetList === operations) {
              functions.push({
                name: nameTok.value,
                params: coords,
                body: expr,
                scope: 'inline',
                orderIndex: orderCounter++,
                span: nameTok.span,
              });
            } else {
              targetList.push({
                kind: isChannel ? 'channel' : 'variable',
                target: nameTok.value,
                coords,
                expr,
                dependencies: [],
                references: [],
                orderIndex: orderCounter++,
                executionStrategy: 'pointwise-simd',
                span: nameTok.span,
              });
            }
          } else {
            throw new FbmslParseError(
              'MSLC_PROCESS_TOKEN',
              `Unexpected token '${t.value}' in @process paragraph.`,
              t.span.line,
              t.span.column
            );
          }
        };

        while (c.peek().kind !== 'eof') {
          parseProcessStmt(operations);
          c.skipSeparators();
        }
      } else if (p.resolvedStage === 'post') {
        postPresent = true;
        postSpan = { line: p.startLine, column: 1, offset: 0, length: 0 };
        const parsePostSimpleOp = (targetList: FbmslOperation[]) => {
          const t = c.peek();
          if (t.kind === 'identifier' && t.value === 'mask') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_MASK_NAME', 'Expected mask name.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_MASK_EQ', "Expected '=' or ':' after mask name.", nameTok.span.line, nameTok.span.column);
            }
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'mask',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: nameTok.span,
            });
            return;
          }
          if (t.kind === 'identifier' && t.value === 'kernel') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_KERNEL_NAME', 'Expected kernel name.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_KERNEL_EQ', "Expected '=' or ':' after kernel name.", nameTok.span.line, nameTok.span.column);
            }
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'kernel',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: nameTok.span,
            });
            return;
          }
          if (t.kind === 'identifier' && t.value === 'let') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_LET_NAME', 'Expected variable name after let.');
            c.expect('operator', '=', 'MSLC_LET_EQ', "Expected '=' after variable name.");
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'variable',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: nameTok.span,
            });
            return;
          }
          if (t.kind === 'operator' && t.value === '=>') {
            c.advance();
            const expr = parseFbmslExpr(c, true);
            targetList.push({
              kind: 'output',
              target: 'output',
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: t.span,
            });
            return;
          }
          const nameTok = c.expect('identifier', undefined, 'MSLC_POST_TARGET', 'Expected target identifier in @post.');
          const coords: string[] = [];
          if (c.match('punctuation', '(')) {
            if (!c.match('punctuation', ')')) {
              do {
                coords.push(c.expect('identifier').value);
              } while (c.match('punctuation', ','));
              c.expect('punctuation', ')');
            }
          }
          if (!c.match('operator', '=') && !c.match('operator', ':=')) {
            throw new FbmslParseError('MSLC_POST_EQ', `Expected '=' after '${nameTok.value}' in @post.`, nameTok.span.line, nameTok.span.column);
          }
          const expr = parseFbmslExpr(c, true);
          targetList.push({
            kind: ['R', 'G', 'B', 'A', 'H', 'S', 'L', 'V', 'Y', 'U', 'C', 'M', 'K'].includes(nameTok.value) ? 'channel' : 'variable',
            target: nameTok.value,
            coords,
            expr,
            dependencies: [],
            references: [],
            orderIndex: orderCounter++,
            executionStrategy: 'pointwise-simd',
            span: nameTok.span,
          });
        };

        const parsePostBlockBody = (): FbmslOperation[] => {
          const body: FbmslOperation[] = [];
          c.expect('punctuation', '{', 'MSLC_POST_LBRACE', "Expected '{' to open stage block.");
          c.skipSeparators();
          while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
            if (c.peek().kind === 'eof') {
              throw new FbmslParseError('MSLC_UNCLOSED_STAGE', "Unterminated stage block in @post. Expected '}'.", p.startLine, 1);
            }
            parsePostSimpleOp(body);
            c.skipSeparators();
          }
          c.expect('punctuation', '}');
          return body;
        };

        const parsePostItemInto = (targetItems: FbmslPostStage[]) => {
          const kw = c.peek();
          if (kw.kind === 'identifier' && kw.value === 'mask') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_MASK_NAME', 'Expected mask name.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_MASK_EQ', "Expected '=' or ':' after mask name.", nameTok.span.line, nameTok.span.column);
            }
            const expr = parseFbmslExpr(c, true);
            const maskDecl: FbmslMaskDecl = { name: nameTok.value, expr, orderIndex: orderCounter++, span: nameTok.span };
            targetItems.push({ kind: 'mask', name: nameTok.value, mask: maskDecl, span: kw.span });
          } else if (kw.kind === 'identifier' && kw.value === 'kernel') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_KERNEL_NAME', 'Expected kernel name.');
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_KERNEL_EQ', "Expected '=' or ':' after kernel name.", nameTok.span.line, nameTok.span.column);
            }
            const expr = parseFbmslExpr(c, true);
            const kernelDecl: FbmslKernelDecl = { name: nameTok.value, expr, orderIndex: orderCounter++, span: nameTok.span };
            targetItems.push({ kind: 'kernel', name: nameTok.value, kernel: kernelDecl, span: kw.span });
          } else if (kw.kind === 'identifier' && (kw.value === 'layer' || kw.value === 'layers')) {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_POST_LAYER', 'Expected layer name after layer.');
            const innerItems: FbmslPostStage[] = [];
            c.expect('punctuation', '{', 'MSLC_POST_LAYER_LBRACE', "Expected '{' to open post layer sub-block.");
            c.skipSeparators();
            while (!(c.peek().kind === 'punctuation' && c.peek().value === '}')) {
              if (c.peek().kind === 'eof') {
                throw new FbmslParseError('MSLC_UNCLOSED_POST_LAYER', `Unterminated post layer block '${nameTok.value}'. Expected '}'.`, nameTok.span.line, nameTok.span.column);
              }
              parsePostItemInto(innerItems);
              c.skipSeparators();
            }
            c.expect('punctuation', '}');
            targetItems.push({ kind: 'layer', name: nameTok.value, items: innerItems, span: nameTok.span });
          } else if (kw.kind === 'identifier' && kw.value === 'stage') {
            c.advance();
            const nameTok = c.expect('identifier', undefined, 'MSLC_STAGE_NAME', 'Expected stage name.');
            let maskExpr: FbmslMaskDecl['expr'] | undefined;
            let maskMode: 'blend' | 'isolate' | undefined;
            let channels: string[] | undefined;
            let targetLayers: string[] | undefined;
            while (!(c.peek().kind === 'punctuation' && c.peek().value === '{') && c.peek().kind !== 'eof') {
              c.skipNewlines();
              const mod = c.peek();
              if (mod.kind === 'identifier' && mod.value === 'mask') {
                c.advance();
                c.match('operator', '=');
                c.match('punctuation', ':');
                maskExpr = parseFbmslExpr(c, false);
              } else if (mod.kind === 'identifier' && (mod.value === 'ch' || mod.value === 'channels')) {
                c.advance();
                c.match('operator', '=');
                c.match('punctuation', ':');
                channels = [];
                channels.push(c.expect('identifier', undefined, 'MSLC_POST_CHANNEL', 'Expected channel name.').value);
                while (c.match('punctuation', ',')) {
                  channels.push(c.expect('identifier', undefined, 'MSLC_POST_CHANNEL', 'Expected channel name.').value);
                }
              } else if (mod.kind === 'identifier' && (mod.value === 'layer' || mod.value === 'layers')) {
                c.advance();
                c.match('operator', '=');
                c.match('punctuation', ':');
                targetLayers = [];
                targetLayers.push(c.expect('identifier', undefined, 'MSLC_POST_LAYER', 'Expected layer name.').value);
                while (c.match('punctuation', ',')) {
                  targetLayers.push(c.expect('identifier', undefined, 'MSLC_POST_LAYER', 'Expected layer name.').value);
                }
              } else if (mod.kind === 'identifier' && (mod.value === 'isolate' || mod.value === 'blend')) {
                c.advance();
                maskMode = mod.value;
              } else {
                break;
              }
            }
            const body = parsePostBlockBody();
            targetItems.push({
              kind: 'stage',
              name: nameTok.value,
              ...(maskExpr ? { maskExpr } : {}),
              ...(maskMode ? { maskMode } : {}),
              ...(channels && channels.length > 0 ? { channels } : {}),
              ...(targetLayers && targetLayers.length > 0 ? { targetLayers } : {}),
              operations: body,
              span: nameTok.span,
            });
          } else {
            const tmp: FbmslOperation[] = [];
            parsePostSimpleOp(tmp);
            for (const op of tmp) targetItems.push({ kind: 'op', op, span: op.span });
          }
        };

        while (c.peek().kind !== 'eof') {
          parsePostItemInto(postItems);
          c.skipSeparators();
        }
      } else if (p.resolvedStage === 'render') {
        render.present = true;
        render.span = { line: p.startLine, column: 1, offset: 0, length: 0 };
        while (c.peek().kind !== 'eof') {
          const t = c.peek();
          if (t.kind === 'operator' && t.value === '=>') {
            c.advance();
            let target = c.expect('identifier').value.toLowerCase();
            if (
              target === 'audio' &&
              c.peek().kind === 'operator' &&
              c.peek().value === '+' &&
              c.peek(1).kind === 'identifier' &&
              c.peek(1).value.toLowerCase() === 'visual'
            ) {
              c.advance();
              c.advance();
              target = 'audio+visual';
            }
            if (target === 'av' || target === 'audiovisual' || target === 'audio_visual' || target === 'audio+visual') {
              render.mode = 'av';
            } else if (target === 'audio' || target === 'wav') render.mode = 'audio';
            else if (target === 'curve' || target === 'svg') render.mode = 'curve';
            else render.mode = 'visual';
            if (target === 'png' || target === 'wav' || target === 'svg' || target === 'canvas') {
              render.format = target;
            }
          } else if (t.kind === 'identifier') {
            const keyTok = c.advance();
            const key = keyTok.value.toLowerCase();
            if (!c.match('operator', '=') && !c.match('punctuation', ':')) {
              throw new FbmslParseError('MSLC_RENDER_EQ', `Expected '=' or ':' after '${keyTok.value}' in @render paragraph.`, keyTok.span.line, keyTok.span.column);
            }
            const readStrOrVal = () => {
              const pk = c.peek();
              return pk.kind === 'string' ? unquoteString(c.advance().value) : c.advance().value;
            };
            const valTok = c.peek();
            if (key === 'out' || key === 'mode') {
              let v = c.advance().value.toLowerCase();
              if (
                v === 'audio' &&
                c.peek().kind === 'operator' &&
                c.peek().value === '+' &&
                c.peek(1).kind === 'identifier' &&
                c.peek(1).value.toLowerCase() === 'visual'
              ) {
                c.advance();
                c.advance();
                v = 'audio+visual';
              }
              if (v === 'av' || v === 'audiovisual' || v === 'audio_visual' || v === 'audio+visual') {
                render.mode = 'av';
              } else if (v === 'audio' || v === 'signal') render.mode = 'audio';
              else if (v === 'curve' || v === 'parametric') render.mode = 'curve';
              else render.mode = 'visual';
            } else if (key === 'fmt' || key === 'format') {
              const v = readStrOrVal();
              const fmt = normalizeRenderFormat(v);
              if (fmt) {
                render.format = fmt;
                render.formatExplicit = true;
              } else {
                render.options[key] = v.toLowerCase();
              }
            } else if (key === 'name' || key === 'filename' || key === 'file') {
              render.filename = readStrOrVal();
            } else if (key === 'location' || key === 'dir' || key === 'out_dir' || key === 'path') {
              render.location = readStrOrVal();
            } else if (key === 'codec') {
              const raw = readStrOrVal();
              const cd = normalizeVideoCodec(raw);
              if (cd) render.codec = cd;
              else render.options[key] = raw;
            } else if (key === 'quality') {
              const raw = readStrOrVal().toLowerCase();
              if (raw === 'standard' || raw === 'high' || raw === 'ultra') render.quality = raw;
              else {
                const n = Number(raw);
                if (Number.isFinite(n)) render.quality = n;
              }
            } else if (key === 'bitrate' || key === 'mp3_bitrate') {
              const n = Number(c.expect('number').value);
              if (Number.isFinite(n) && n > 0) render.mp3Bitrate = Math.round(n);
            } else if (key === 'supersample' || key === 'ssaa') {
              const n = Number(c.expect('number').value);
              if (n === 1 || n === 2 || n === 4) render.supersample = n;
            } else if (key === 'scale' || key === 'scale_filter' || key === 'filter') {
              const raw = readStrOrVal().toLowerCase();
              if (raw === 'pixelated' || raw === 'standard' || raw === 'high') render.scaleFilter = raw;
            } else if (key === 'bg' || key === 'background') {
              if (valTok.value === '#') {
                c.advance();
                const startLine = valTok.span.line;
                const parts: string[] = [];
                while (c.peek().kind !== 'eof' && c.peek().kind !== 'newline' && c.peek().span.line === startLine) {
                  if (c.peek().kind === 'punctuation' && c.peek().value === ';') break;
                  const nxt = c.peek(1);
                  if (parts.length > 0 && ((nxt.kind === 'operator' && nxt.value === '=') || (nxt.kind === 'punctuation' && nxt.value === ':'))) break;
                  parts.push(c.advance().value);
                }
                render.background = `#${parts.join('')}`;
              } else {
                render.background = readStrOrVal();
              }
            } else if (key === 'audio' || key === 'include_audio') {
              const v = readStrOrVal().toLowerCase();
              render.includeAudio = v !== 'off' && v !== 'false' && v !== '0' && v !== 'none';
            } else if (key === 'post' || key === 'post_mode') {
              const v = readStrOrVal().toLowerCase();
              if (v === 'inline' || v === 'separate' || v === 'none') render.postMode = v;
              else if (v === 'off' || v === 'false') render.postMode = 'none';
            } else if (key === 'audio_post') {
              const v = readStrOrVal().toLowerCase();
              render.applyAudioPost = v !== 'off' && v !== 'false' && v !== '0' && v !== 'none';
            } else if (key === 'start' || key === 'range_start') {
              const n = Number(c.expect('number').value);
              if (Number.isFinite(n)) render.rangeStart = Math.max(0, n);
            } else if (key === 'end' || key === 'range_end') {
              const n = Number(c.expect('number').value);
              if (Number.isFinite(n)) render.rangeEnd = Math.max(0, n);
            } else if (key === 'range') {
              if (valTok.kind === 'number' && c.peek(1).value === '..') {
                const s = Number(c.advance().value);
                c.advance();
                const e = Number(c.expect('number').value);
                if (Number.isFinite(s) && Number.isFinite(e)) {
                  render.rangeStart = Math.max(0, s);
                  render.rangeEnd = Math.max(0, e);
                }
              } else {
                const parsed = parseRenderRange(readStrOrVal());
                if (parsed?.start !== undefined) render.rangeStart = parsed.start;
                if (parsed?.end !== undefined) render.rangeEnd = parsed.end;
              }
            } else if (key === 'hw' || key === 'hardware' || key === 'hw_accel') {
              let raw = readStrOrVal().toLowerCase();
              while (c.peek().kind === 'operator' && c.peek().value === '-' && c.peek(1).kind === 'identifier') {
                c.advance();
                raw += '-' + c.advance().value.toLowerCase();
              }
              if (raw === 'auto' || raw === 'prefer-hardware' || raw === 'prefer-software') render.hardwareAcceleration = raw;
              else if (raw === 'gpu' || raw === 'on' || raw === 'true') render.hardwareAcceleration = 'prefer-hardware';
              else if (raw === 'cpu' || raw === 'sw' || raw === 'off' || raw === 'false') render.hardwareAcceleration = 'prefer-software';
            } else if (key === 'sprite_frames') {
              const n = Math.round(Number(c.expect('number').value));
              if (Number.isFinite(n) && n >= 2) render.spriteFrames = Math.min(256, n);
            } else if (key === 'disp' || key === 'display') {
              const tokens: string[] = [];
              const startLine = keyTok.span.line;
              while (c.peek().kind !== 'eof' && c.peek().kind !== 'newline') {
                const pk = c.peek();
                if (pk.span.line !== startLine && tokens.length > 0) break;
                if (pk.kind === 'punctuation' && pk.value === ';') break;
                if (pk.kind === 'punctuation' && pk.value === ',') { c.advance(); continue; }
                if (pk.kind === 'string') {
                  tokens.push(unquoteString(c.advance().value));
                } else if (pk.kind === 'identifier') {
                  const nxt = c.peek(1);
                  if (tokens.length > 0 && ((nxt.kind === 'operator' && nxt.value === '=') || (nxt.kind === 'punctuation' && nxt.value === ':'))) break;
                  tokens.push(c.advance().value);
                } else {
                  break;
                }
              }
              render.disp = normalizeDispTokens(tokens);
            } else if (key === 'res' || key === 'resolution') {
              const raw = readStrOrVal();
              const pair = parseResolutionPair(raw);
              if (pair) {
                identity.width = pair[0];
                identity.height = pair[1];
                identity.resX = pair[0];
                identity.resY = pair[1];
              }
            } else if (key === 'fps') {
              const n = Number(c.expect('number').value);
              if (Number.isFinite(n) && n > 0) identity.fps = Math.max(1, Math.min(240, n));
            } else if (key === 'sr' || key === 'sample_rate') {
              const n = Number(c.expect('number').value);
              if (Number.isFinite(n) && n > 0) identity.sampleRate = Math.max(8000, Math.min(96000, n));
            } else if (key === 'dur' || key === 'duration') {
              const n = Number(c.expect('number').value);
              if (Number.isFinite(n) && n > 0) {
                identity.duration = Math.max(0.05, Math.min(600, n));
                identity.durationExplicit = true;
                identity.lengthMode = 'duration';
              }
            } else if (key === 'gamma') {
              render.gamma = Math.max(0.1, Math.min(4.0, Number(c.expect('number').value) || 1.0));
            } else if (key === 'exposure') {
              render.exposure = Math.max(0.05, Math.min(8.0, Number(c.expect('number').value) || 1.0));
            } else if (key === 'clamp') {
              if (valTok.kind === 'number') {
                const lo = Number(c.advance().value);
                if (c.match('operator', '..')) c.expect('number');
                render.clampOutput = lo >= 0;
              } else {
                const v = c.advance().value.toLowerCase();
                render.clampOutput = v !== 'off' && v !== 'false' && v !== '0';
              }
            } else if (key === 'fast_math' || key === 'fastmath') {
              const v = c.advance().value.toLowerCase();
              render.fastMath = v !== 'off' && v !== 'false' && v !== '0';
            } else {
              const v = readStrOrVal();
              render.options[keyTok.value] = v;
            }
          } else {
            throw new FbmslParseError(
              'MSLC_RENDER_TOKEN',
              `Unexpected token '${t.value}' in @render paragraph.`,
              t.span.line,
              t.span.column
            );
          }
          c.skipSeparators();
        }
      }
    }
  } catch (err) {
    pushParseError(diagnostics, err, 'mslc');
    return { variant: 'mslc', program: null, diagnostics, rawSource: source };
  }

  if (identity.frameCountExplicit && !identity.durationExplicit && identity.frameCount !== null) {
    identity.duration = identity.frameCount / Math.max(1, identity.fps);
  }

  const channels = resolveChannelBindings(identity.colorSpace, customChannels, registry);
  const program: FbmslProgram = {
    schema: 'fbmsl/1',
    variant: 'mslc',
    name: programName,
    title,
    init: {
      present: initPresent,
      identity,
      plugins,
      samples,
      channels,
      variables,
      params,
      palettes,
      ...(states.length > 0 ? { states } : {}),
      ...(glyphs.length > 0 ? { glyphs } : {}),
      rawDirectives,
      span: makeZeroSpan(),
    },
    ...(dictionaryPresent || dictionaryObjects.length > 0
      ? {
          dictionary: {
            present: true,
            objects: dictionaryObjects,
            span: dictionarySpan ?? makeZeroSpan(),
          } as FbmslDictionaryBlock,
        }
      : {}),
    process: {
      present: processPresent,
      functions,
      ...(buffers.length > 0 ? { buffers } : {}),
      ...(processMasks.length > 0 ? { masks: processMasks } : {}),
      ...(layers.length > 0 ? { layers } : {}),
      operations,
      span: makeZeroSpan(),
    },
    ...(postPresent ? { post: { present: true, items: postItems, span: postSpan ?? makeZeroSpan() } } : {}),
    render,
    comments: fullLex.comments,
    preservedUnknown,
  };

  resolveNamedArgsInProgram(program);
  expandPatternsInProgram(program);
  expandAutodiffInProgram(program);
  diagnostics.push(...validateAndClassifyFbmsl(program, registry));

  return {
    variant: 'mslc',
    program,
    diagnostics,
    rawSource: source,
  };
}

/**
 * Serializes an FBMSL semantic program to canonical MSLC (.mslc) paragraph syntax.
 * Always emits strict paragraph order: @init -> @process -> @render.
 */
export function serializeMslc(program: FbmslProgram): string {
  const paragraphs: string[] = [];

  // @init paragraph
  const initLines: string[] = ['@init'];
  initLines.push(`#${program.name}${program.title ? ` "${program.title.replace(/"/g, '\\"')}"` : ''}`);
  const id = program.init.identity;
  const metaParts = [`cs=${id.colorSpace}`, `fps=${id.fps}`, `res=${id.width}x${id.height}`];
  if (id.frameOffset || id.timeOffset || id.xOffset || id.yOffset) {
    metaParts.push(`off=${id.frameOffset},${id.timeOffset},${id.xOffset},${id.yOffset}`);
  }
  if (id.durationExplicit) {
    metaParts.push(`dur=${id.duration}`);
  } else if (id.frameCountExplicit && id.frameCount !== null) {
    metaParts.push(`frames=${id.frameCount}`);
  } else if (program.render.mode === 'audio' || program.render.mode === 'av') {
    metaParts.push(`dur=${id.duration}`);
  }
  if (program.render.mode === 'audio' || program.render.mode === 'av') {
    metaParts.push(`sr=${id.sampleRate}`);
  }
  if (id.depth !== undefined) metaParts.push(`depth=${id.depth}`);
  if (id.resX !== undefined && id.resX !== id.width) metaParts.push(`res_x=${id.resX}`);
  if (id.resY !== undefined && id.resY !== id.height) metaParts.push(`res_y=${id.resY}`);
  if (id.resZ !== undefined && id.resZ !== id.depth) metaParts.push(`res_z=${id.resZ}`);
  if (id.resT !== undefined) metaParts.push(`res_t=${id.resT}`);
  if (id.srX !== undefined) metaParts.push(`sr_x=${id.srX}`);
  if (id.srY !== undefined) metaParts.push(`sr_y=${id.srY}`);
  if (id.srZ !== undefined) metaParts.push(`sr_z=${id.srZ}`);
  if (id.srT !== undefined) metaParts.push(`sr_t=${id.srT}`);
  initLines.push(metaParts.join(' '));
  for (const pl of program.init.plugins) {
    initLines.push(`use ${pl.module}${pl.alias ? ` as ${pl.alias}` : ''}`);
  }
  for (const s of program.init.samples) {
    initLines.push(`load ${s.name}="${s.uri.replace(/"/g, '\\"')}"`);
  }
  if (program.init.channels.some((ch) => ch.isCustomName)) {
    initLines.push(`map=${program.init.channels.map((ch) => ch.variableName).join(',')}`);
  }
  for (const p of program.init.params) {
    const sc = formatParamScaleSyntax(p.scale);
    initLines.push(`@${p.name}=${p.defaultValue}[${p.min}..${p.max}:${p.step}]${sc ? ` ${sc}` : ''}`);
  }
  const toHexByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  for (const pal of program.init.palettes ?? []) {
    const stops = pal.stops.map((s) => `${s.pos}:"#${toHexByte(s.r)}${toHexByte(s.g)}${toHexByte(s.b)}"`).join(', ');
    initLines.push(`palette ${pal.name}=(${stops})`);
  }
  for (const st of program.init.states ?? []) {
    initLines.push(`state ${st.name}=${formatFbmslExpr(st.initial, true)}`);
  }
  for (const gl of program.init.glyphs ?? []) {
    const inner = gl.operations
      .map((op) => (op.kind === 'output' ? `=> ${formatFbmslExpr(op.expr, true)}` : `${op.target}=${formatFbmslExpr(op.expr, true)}`))
      .join(';');
    initLines.push(`glyph "${gl.char.replace(/"/g, '\\"')}" { ${inner} }`);
  }
  for (const v of program.init.variables) {
    initLines.push(`${v.name}=${formatFbmslExpr(v.expr, true)}`);
  }
  paragraphs.push(initLines.join('\n'));

  // @dictionary paragraph
  if (program.dictionary?.present && program.dictionary.objects.length > 0) {
    const dictLines: string[] = ['@dictionary'];
    for (const obj of program.dictionary.objects) {
      const entries: string[] = [];
      if (obj.activeStart !== undefined && obj.activeEnd !== undefined) {
        entries.push(`active:${obj.activeStart}..${obj.activeEnd}`);
      }
      for (const [prop, expr] of Object.entries(obj.properties)) {
        entries.push(`${prop}:${formatFbmslExpr(expr, true)}`);
      }
      dictLines.push(`object ${obj.name}{${entries.join('; ')}}`);
    }
    paragraphs.push(dictLines.join('\n'));
  }

  // @process paragraph
  const procLines: string[] = ['@process'];
  const allFns = [...program.process.functions].sort((a, b) => a.orderIndex - b.orderIndex);
  const blockFns = allFns.filter((f) => f.scope === 'block');
  for (const fn of blockFns) {
    procLines.push(`${fn.name}(${fn.params.join(',')})=${formatFbmslExpr(fn.body, true)}`);
  }
  type Item =
    | { kind: 'fn'; order: number; fn: FbmslFunctionDecl }
    | { kind: 'op'; order: number; op: FbmslOperation };
  const items: Item[] = [
    ...allFns
      .filter((f) => f.scope === 'inline')
      .map((fn) => ({ kind: 'fn' as const, order: fn.orderIndex, fn })),
    ...program.process.operations.map((op) => ({ kind: 'op' as const, order: op.orderIndex, op })),
  ].sort((a, b) => a.order - b.order);

  const formatOpCompact = (op: FbmslOperation): string => {
    if (op.kind === 'if' && op.branches && op.branches.length > 0) {
      const parts = op.branches.map((br, idx) => {
        const inner = br.body.map(formatOpCompact).join(';');
        return `${idx === 0 ? 'if' : 'else if'} ${formatFbmslExpr(br.condition, true)}{${inner}}`;
      });
      if (op.elseBody && op.elseBody.length > 0) {
        parts.push(`else{${op.elseBody.map(formatOpCompact).join(';')}}`);
      }
      return parts.join(' ');
    }
    if (op.kind === 'for' && op.loop) {
      const inner = (op.body ?? []).map(formatOpCompact).join(';');
      if (op.loop.isCountLoop) {
        return `repeat(${formatFbmslExpr(op.loop.end, true)}){${inner}}`;
      }
      const stepPart = op.loop.step ? ` step ${formatFbmslExpr(op.loop.step, true)}` : '';
      return `for ${op.loop.varName}=${formatFbmslExpr(op.loop.start, true)} to ${formatFbmslExpr(op.loop.end, true)}${stepPart}{${inner}}`;
    }
    if (op.kind === 'break') return 'break';
    if (op.kind === 'continue') return 'continue';
    const coordStr = op.coords.length > 0 ? `(${op.coords.join(',')})` : '';
    if (op.kind === 'output') return `=> ${formatFbmslExpr(op.expr, true)}`;
    if (op.kind === 'mask') return `mask ${op.target}=${formatFbmslExpr(op.expr, true)}`;
    if (op.kind === 'kernel') return `kernel ${op.target}=${formatFbmslExpr(op.expr, true)}`;
    if (op.kind === 'next') return `next ${op.target}=${formatFbmslExpr(op.expr, true)}`;
    return `${op.target}${coordStr}=${formatFbmslExpr(op.expr, true)}`;
  };

  for (const buf of program.process.buffers ?? []) {
    procLines.push(`buffer ${buf.name}{`);
    for (const op of buf.operations) {
      procLines.push(formatOpCompact(op));
    }
    procLines.push('}');
  }
  for (const lyr of program.process.layers ?? []) {
    const mods: string[] = [];
    if (lyr.isMask) mods.push('mask');
    else if (lyr.blend && lyr.blend !== 'normal') mods.push(`blend=${lyr.blend}`);
    if (lyr.opacity) mods.push(`opacity=${formatFbmslExpr(lyr.opacity, true)}`);
    if (lyr.maskExpr) mods.push(`mask=${formatFbmslExpr(lyr.maskExpr, true)}`);
    if (lyr.resX !== undefined && lyr.resY !== undefined) mods.push(`res=${lyr.resX}x${lyr.resY}`);
    if (lyr.enabled === false) mods.push('enabled=false');
    if (lyr.audio === false) mods.push('audio=false');
    const modStr = mods.length > 0 ? ` ${mods.join(' ')}` : '';
    procLines.push(`layer ${lyr.name}${modStr}{`);
    for (const op of lyr.operations) {
      procLines.push(formatOpCompact(op));
    }
    procLines.push('}');
  }
  for (const item of items) {
    if (item.kind === 'fn') {
      procLines.push(`${item.fn.name}(${item.fn.params.join(',')})=${formatFbmslExpr(item.fn.body, true)}`);
    } else {
      procLines.push(formatOpCompact(item.op));
    }
  }
  paragraphs.push(procLines.join('\n'));

  // @post paragraph
  if (program.post?.present && program.post.items.length > 0) {
    const emitPostCompact = (item: FbmslPostStage): string => {
      if (item.kind === 'mask' && item.mask) {
        return `mask ${item.mask.name}=${formatFbmslExpr(item.mask.expr, true)}`;
      }
      if (item.kind === 'kernel' && item.kernel) {
        return `kernel ${item.kernel.name}=${formatFbmslExpr(item.kernel.expr, true)}`;
      }
      if (item.kind === 'op' && item.op) {
        return formatOpCompact(item.op);
      }
      if (item.kind === 'layer') {
        const inner = (item.items ?? []).map(emitPostCompact).join('; ');
        return `layer ${item.name ?? 'all'}{${inner}}`;
      }
      const mods: string[] = [];
      if (item.maskExpr) mods.push(`mask=${formatFbmslExpr(item.maskExpr, true)}`);
      if (item.channels && item.channels.length > 0) mods.push(`ch=${item.channels.join(',')}`);
      if (item.targetLayers && item.targetLayers.length > 0) {
        mods.push(`${item.targetLayers.length > 1 ? 'layers' : 'layer'}=${item.targetLayers.join(',')}`);
      }
      if (item.maskMode === 'isolate') mods.push('isolate');
      const modStr = mods.length > 0 ? ` ${mods.join(' ')}` : '';
      const body = (item.operations ?? []).map(formatOpCompact).join(';');
      return `stage ${item.name}${modStr}{${body}}`;
    };
    const postLines: string[] = ['@post'];
    for (const item of program.post.items) {
      postLines.push(emitPostCompact(item));
    }
    paragraphs.push(postLines.join('\n'));
  }

  // @render paragraph
  const r = program.render;
  const renLines: string[] = ['@render'];
  const renParts = [`out=${r.mode}`];
  if (r.formatExplicit || r.format !== 'canvas') renParts.push(`fmt=${r.format}`);
  if (r.filename) renParts.push(`name="${r.filename.replace(/"/g, '\\"')}"`);
  if (r.location) renParts.push(`location="${r.location.replace(/"/g, '\\"')}"`);
  if (r.codec) renParts.push(`codec=${r.codec}`);
  if (r.quality !== undefined) renParts.push(`quality=${r.quality}`);
  if (r.mp3Bitrate !== undefined) renParts.push(`bitrate=${r.mp3Bitrate}`);
  if (r.supersample !== undefined) renParts.push(`supersample=${r.supersample}`);
  if (r.scaleFilter) renParts.push(`scale=${r.scaleFilter}`);
  if (r.background) renParts.push(`bg=${r.background.startsWith('#') ? r.background : `"${r.background.replace(/"/g, '\\"')}"`}`);
  if (r.includeAudio !== undefined) renParts.push(`audio=${r.includeAudio ? 'on' : 'off'}`);
  if (r.postMode) renParts.push(`post=${r.postMode}`);
  if (r.applyAudioPost !== undefined) renParts.push(`audio_post=${r.applyAudioPost ? 'on' : 'off'}`);
  if (r.rangeStart !== undefined || r.rangeEnd !== undefined) {
    renParts.push(`range=${r.rangeStart ?? 0}..${r.rangeEnd ?? program.init.identity.duration}`);
  }
  if (r.hardwareAcceleration) renParts.push(`hw=${r.hardwareAcceleration}`);
  if (r.spriteFrames !== undefined) renParts.push(`sprite_frames=${r.spriteFrames}`);
  renParts.push(`clamp=${r.clampOutput ? 'on' : 'off'}`);
  if (r.fastMath) renParts.push('fast_math=on');
  if (r.gamma !== 1.0) renParts.push(`gamma=${r.gamma}`);
  if (r.exposure !== 1.0) renParts.push(`exposure=${r.exposure}`);
  renLines.push(renParts.join(' '));
  if (r.disp && r.disp.length > 0) {
    renLines.push(`disp: ${r.disp.join(' ')}`);
  }
  paragraphs.push(renLines.join('\n'));

  return paragraphs.join('\n\n');
}
