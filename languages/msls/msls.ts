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
import {
  normalizeLayerBlend,
} from '../core/layersDict';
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
  FbmslMediaKind,
  FbmslObjectDecl,
  FbmslOperation,
  FbmslPaletteDecl,
  FbmslPaletteStop,
  FbmslParamScale,
  FbmslParseResult,
  FbmslPluginDecl,
  FbmslPostBlock,
  FbmslPostStage,
  FbmslProcessBlock,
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

function parseRes(raw: string): [number, number] | null {
  const m = raw.trim().match(/^(\d+)\s*[xX×,]\s*(\d+)$/);
  if (!m) return null;
  return [Math.max(16, Math.min(2048, Number(m[1]))), Math.max(16, Math.min(2048, Number(m[2])))];
}

/**
 * Parses an MSLS (.msls) Standard source file into the shared FBMSL semantic IR.
 * Top-level modular blocks:
 *   program Name
 *   init { identity { ... } plugins { ... } define { ... } }
 *   process { functions { ... } execute { ... } }
 *   render { ... }
 */
export function parseMsls(
  source: string,
  registry: ColorSpaceRegistry = defaultColorSpaceRegistry
): FbmslParseResult {
  const lexed = lexFbmsl(source, 'msls', { allowSemicolonComment: false });
  const diagnostics: FbmslDiagnostic[] = [...lexed.diagnostics];
  const cursor = new FbmslTokenCursor(lexed.tokens, 'msls');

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
  let initSpan = undefined as FbmslInitBlock['span'];
  let processPresent = false;
  let processSpan = undefined as FbmslProcessBlock['span'];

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

  const parseSignedNumber = (): number => {
    let sign = 1;
    if (cursor.match('operator', '-')) sign = -1;
    else if (cursor.match('operator', '+')) sign = 1;
    const tok = cursor.expect('number', undefined, 'MSLS_EXPECTED_NUMBER', 'Expected numeric value.');
    return sign * Number(tok.value);
  };

  const parseValueToken = (): string => {
    const t = cursor.peek();
    if (t.kind === 'string') return unquoteString(cursor.advance().value);
    if (t.kind === 'operator' && t.value === '-') {
      cursor.advance();
      return '-' + cursor.expect('number').value;
    }
    if (t.kind === 'number' || t.kind === 'identifier') {
      const first = cursor.advance().value;
      // Handle `256x256` (lexed as `256` + `x256`) or `256 x 256`
      if (t.kind === 'number') {
        const nextVal = cursor.peek().value;
        if (nextVal.toLowerCase() === 'x' && cursor.peek(1).kind === 'number') {
          cursor.advance();
          return `${first}x${cursor.advance().value}`;
        }
        if (cursor.peek().kind === 'identifier' && /^[xX]\d+$/.test(nextVal)) {
          cursor.advance();
          return `${first}${nextVal}`;
        }
      }
      return first;
    }
    throw new FbmslParseError(
      'MSLS_EXPECTED_VALUE',
      `Expected value, found '${t.value}'.`,
      t.span.line,
      t.span.column
    );
  };

  const parseIdentityBlock = () => {
    cursor.expect('punctuation', '{', 'MSLS_IDENTITY_LBRACE', "Expected '{' to open identity sub-block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_IDENTITY', "Unterminated identity sub-block. Expected '}'.", 1, 1);
      }
      const keyTok = cursor.expect('identifier', undefined, 'MSLS_IDENTITY_KEY', 'Expected identity property name.');
      const key = keyTok.value.toLowerCase();
      if (!cursor.match('punctuation', ':') && !cursor.match('operator', '=')) {
        throw new FbmslParseError('MSLS_IDENTITY_SEP', "Expected ':' or '=' after identity key.", keyTok.span.line, keyTok.span.column);
      }

      if (key === 'colorspace' || key === 'colourspace' || key === 'color_space' || key === 'cs') {
        identity.colorSpace = parseValueToken().toUpperCase();
        identity.colorSpaceExplicit = true;
      } else if (key === 'fps') {
        identity.fps = Math.max(1, Math.min(240, Number(parseValueToken())));
      } else if (key === 'resolution' || key === 'res' || key === 'dimensions' || key === 'size') {
        const val = parseValueToken();
        const parsed = parseRes(val);
        if (parsed) {
          identity.width = parsed[0];
          identity.height = parsed[1];
        } else {
          diagnostics.push({
            severity: 'error',
            code: 'MSLS_BAD_RESOLUTION',
            message: `Invalid resolution '${val}'. Use WxH format such as 256x256.`,
            line: keyTok.span.line,
            column: keyTok.span.column,
            variant: 'msls',
            stage: 'parser',
          });
        }
      } else if (key === 'width') {
        identity.width = Math.max(16, Math.min(2048, Number(parseValueToken())));
      } else if (key === 'height') {
        identity.height = Math.max(16, Math.min(2048, Number(parseValueToken())));
      } else if (key === 'frame_offset' || key === 'frameoffset') {
        identity.frameOffset = Number(parseValueToken());
      } else if (key === 'time_offset' || key === 'timeoffset') {
        identity.timeOffset = Number(parseValueToken());
      } else if (key === 'x_offset' || key === 'xoffset') {
        identity.xOffset = Number(parseValueToken());
      } else if (key === 'y_offset' || key === 'yoffset') {
        identity.yOffset = Number(parseValueToken());
      } else if (key === 'duration' || key === 'dur') {
        identity.duration = Math.max(0.05, Math.min(60, Number(parseValueToken())));
        identity.durationExplicit = true;
        identity.lengthMode = 'duration';
      } else if (key === 'frames' || key === 'frame_count' || key === 'framecount') {
        const count = Math.max(1, Math.min(36000, Math.round(Number(parseValueToken()))));
        identity.frameCount = count;
        identity.frameCountExplicit = true;
        identity.lengthMode = 'frames';
        identity.duration = count / Math.max(1, identity.fps);
      } else if (key === 'sample_rate' || key === 'samplerate' || key === 'sr') {
        identity.sampleRate = Math.max(8000, Math.min(96000, Number(parseValueToken())));
      } else if (key === 'depth' || key === 'res_z' || key === 'resz') {
        const val = Math.max(1, Math.min(2048, Number(parseValueToken())));
        if (Number.isFinite(val)) {
          identity.depth = val;
          identity.resZ = val;
        }
      } else if (key === 'res_x' || key === 'resx') {
        const val = Math.max(1, Math.min(4096, Number(parseValueToken())));
        if (Number.isFinite(val)) {
          identity.resX = val;
          identity.width = Math.max(16, Math.min(4096, Math.round(val)));
        }
      } else if (key === 'res_y' || key === 'resy') {
        const val = Math.max(1, Math.min(4096, Number(parseValueToken())));
        if (Number.isFinite(val)) {
          identity.resY = val;
          identity.height = Math.max(16, Math.min(4096, Math.round(val)));
        }
      } else if (key === 'res_t' || key === 'rest') {
        const val = Math.max(1, Math.min(96000, Number(parseValueToken())));
        if (Number.isFinite(val)) identity.resT = val;
      } else if (key === 'sr_x' || key === 'srx') {
        const val = Number(parseValueToken());
        if (Number.isFinite(val) && val > 0) identity.srX = val;
      } else if (key === 'sr_y' || key === 'sry') {
        const val = Number(parseValueToken());
        if (Number.isFinite(val) && val > 0) identity.srY = val;
      } else if (key === 'sr_z' || key === 'srz') {
        const val = Number(parseValueToken());
        if (Number.isFinite(val) && val > 0) identity.srZ = val;
      } else if (key === 'sr_t' || key === 'srt') {
        const val = Number(parseValueToken());
        if (Number.isFinite(val) && val > 0) identity.srT = val;
      } else if (key === 'title') {
        title = parseValueToken();
      } else {
        const v = parseValueToken();
        const num = Number(v);
        identity.extra[keyTok.value] = Number.isFinite(num) && v !== '' ? num : v;
        rawDirectives.push({ key: keyTok.value, value: v, span: keyTok.span });
      }
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parsePluginsBlock = () => {
    cursor.expect('punctuation', '{', 'MSLS_PLUGINS_LBRACE', "Expected '{' to open plugins sub-block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_PLUGINS', "Unterminated plugins sub-block. Expected '}'.", 1, 1);
      }
      const start = cursor.peek();
      if (start.kind === 'identifier' && (start.value === 'use' || start.value === 'import')) {
        cursor.advance();
      }
      const modTok = cursor.expect('identifier', undefined, 'MSLS_PLUGIN_NAME', 'Expected plugin module identifier.');
      let modName = modTok.value;
      while (cursor.match('punctuation', '.')) {
        modName += '.' + cursor.expect('identifier', undefined, 'MSLS_PLUGIN_NAME', "Expected identifier after '.' in plugin name.").value;
      }
      let alias: string | undefined;
      if (cursor.peek().kind === 'identifier' && cursor.peek().value === 'as') {
        cursor.advance();
        alias = cursor.expect('identifier', undefined, 'MSLS_PLUGIN_ALIAS', "Expected alias identifier after 'as'.").value;
      }
      plugins.push({ module: modName, alias, span: start.span });
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parseSamplesBlock = () => {
    cursor.expect('punctuation', '{', 'MSLS_SAMPLES_LBRACE', "Expected '{' to open samples sub-block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_SAMPLES', "Unterminated samples sub-block. Expected '}'.", 1, 1);
      }
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_SAMPLE_NAME', 'Expected sample binding name.');
      if (!cursor.match('operator', '=') && !cursor.match('punctuation', ':')) {
        throw new FbmslParseError('MSLS_SAMPLE_SEP', "Expected '=' or ':' after sample name.", nameTok.span.line, nameTok.span.column);
      }
      const uriTok = cursor.expect('string', undefined, 'MSLS_SAMPLE_URI', 'Expected quoted sample URI string (e.g. "sample:zone-plate").');
      samples.push({ name: nameTok.value, uri: unquoteString(uriTok.value), span: nameTok.span });
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parseDefineBlock = () => {
    cursor.expect('punctuation', '{', 'MSLS_DEFINE_LBRACE', "Expected '{' to open define sub-block.");
    cursor.skipSeparators();
    const csSpec = registry.get(identity.colorSpace) ?? registry.get('RGB')!;
    let nextChannelSlot = 0;

    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_DEFINE', "Unterminated define sub-block. Expected '}'.", 1, 1);
      }
      const start = cursor.peek();

      // Palette declaration inside define block
      if (start.kind === 'identifier' && (start.value === 'palette' || start.value === 'gradient')) {
        cursor.advance();
        parsePaletteDecl(start.span);
      }
      // Interactive parameter: param freq = 6.0 in [1.0, 20.0] step 0.2
      else if (start.kind === 'identifier' && start.value === 'param') {
        cursor.advance();
        const nameTok = cursor.expect('identifier', undefined, 'MSLS_PARAM_NAME', 'Expected parameter name.');
        cursor.expect('operator', '=', 'MSLS_PARAM_EQ', "Expected '=' after parameter name.");
        const defVal = parseSignedNumber();
        let min = Math.min(0, defVal - 1);
        let max = Math.max(1, defVal + 1);
        let step = 0.01;
        if (cursor.peek().kind === 'identifier' && cursor.peek().value === 'in') {
          cursor.advance();
          cursor.expect('punctuation', '[');
          min = parseSignedNumber();
          if (!cursor.match('punctuation', ',') && !cursor.match('operator', '..')) {
            throw new FbmslParseError('MSLS_PARAM_RANGE', "Expected ',' between parameter min and max.", cursor.peek().span.line, cursor.peek().span.column);
          }
          max = parseSignedNumber();
          cursor.expect('punctuation', ']');
        }
        if (cursor.peek().kind === 'identifier' && cursor.peek().value === 'step') {
          cursor.advance();
          step = Math.abs(parseSignedNumber()) || 0.01;
        }
        let scale: FbmslParamScale | undefined;
        if (cursor.peek().kind === 'identifier' && (cursor.peek().value === 'log' || cursor.peek().value === 'exp')) {
          const kind = cursor.advance().value as 'log' | 'exp';
          let rawArg: string | number | undefined;
          if (cursor.match('punctuation', '(')) {
            const at = cursor.peek();
            if (at.kind === 'number') rawArg = Number(cursor.advance().value);
            else if (at.kind === 'identifier' || at.kind === 'string') rawArg = unquoteString(cursor.advance().value);
            cursor.expect('punctuation', ')');
          }
          scale = resolveParamScalePreset(kind, rawArg);
        }
        params.push({ name: nameTok.value, defaultValue: defVal, min, max, step, ...(scale ? { scale } : {}), span: start.span });
      }
      // Persistent state field: state pos = vec2(0.0, 0.0);
      else if (start.kind === 'identifier' && start.value === 'state') {
        cursor.advance();
        const nameTok = cursor.expect('identifier', undefined, 'MSLS_STATE_NAME', 'Expected state variable name.');
        cursor.expect('operator', '=', 'MSLS_STATE_EQ', "Expected '=' after state variable name.");
        const initial = parseFbmslExpr(cursor, false);
        const dim: 1 | 2 | 3 | 4 =
          initial.type === 'call' && initial.name === 'vec4'
            ? 4
            : initial.type === 'call' && (initial.name === 'vec3' || initial.name === 'rgb' || initial.name === 'hsv' || initial.name === 'hsl')
            ? 3
            : initial.type === 'call' && initial.name === 'vec2'
            ? 2
            : 1;
        states.push({ name: nameTok.value, initial, dim, span: start.span });
      }
      // Ordered channel list: channels: luma, chroma_u, chroma_v
      else if (start.kind === 'identifier' && (start.value === 'channels' || start.value === 'channel')) {
        cursor.advance();
        if (!cursor.match('punctuation', ':') && !cursor.match('operator', '=')) {
          throw new FbmslParseError('MSLS_CHANNELS_SEP', "Expected ':' or '=' after channels.", start.span.line, start.span.column);
        }
        const names: string[] = [];
        do {
          names.push(cursor.expect('identifier', undefined, 'MSLS_CHANNEL_NAME', 'Expected channel variable name.').value);
        } while (cursor.match('punctuation', ','));
        if (names.length !== csSpec.defaultChannels.length) {
          diagnostics.push({
            severity: 'error',
            code: 'MSLS_CHANNEL_COUNT',
            message: `Colour space ${csSpec.id} requires ${csSpec.defaultChannels.length} channel name(s), got ${names.length}.`,
            line: start.span.line,
            column: start.span.column,
            variant: 'msls',
            stage: 'semantic',
          });
        }
        names.forEach((n, idx) => {
          if (idx < csSpec.defaultChannels.length) customChannels.set(idx, n);
        });
      }
      // Explicit component alias: luma = Y  (maps canonical Y slot to variable `luma`)
      // OR constant/variable def: scale = 2.0
      else if (start.kind === 'identifier') {
        const nameTok = cursor.advance();
        if (!cursor.match('operator', '=') && !cursor.match('punctuation', ':')) {
          // Bare channel name in sequence
          if (nextChannelSlot < csSpec.defaultChannels.length) {
            customChannels.set(nextChannelSlot++, nameTok.value);
          } else {
            throw new FbmslParseError('MSLS_DEFINE_ASSIGN', "Expected '=' in definition.", nameTok.span.line, nameTok.span.column);
          }
        } else {
          // Check if RHS is a bare canonical component name of current colour space
          const rhsTok = cursor.peek();
          const slotIdx =
            rhsTok.kind === 'identifier'
              ? csSpec.defaultChannels.findIndex((c) => c === rhsTok.value)
              : -1;
          const afterRhs = cursor.peek(1);
          const isSingleIdent =
            slotIdx >= 0 &&
            (afterRhs.kind === 'newline' ||
              (afterRhs.kind === 'punctuation' && (afterRhs.value === ';' || afterRhs.value === '}' || afterRhs.value === ',')));

          if (isSingleIdent) {
            cursor.advance();
            customChannels.set(slotIdx, nameTok.value);
          } else {
            const expr = parseFbmslExpr(cursor, false);
            variables.push({ name: nameTok.value, expr, span: nameTok.span });
          }
        }
      } else {
        throw new FbmslParseError(
          'MSLS_DEFINE_SYNTAX',
          `Unexpected token '${start.value}' in define sub-block.`,
          start.span.line,
          start.span.column
        );
      }

      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parsePaletteColor = (): [number, number, number] => {
    const t = cursor.peek();
    if (t.kind === 'string') {
      const str = unquoteString(cursor.advance().value);
      const parsed = parseHexColor(str);
      if (parsed) return parsed;
      throw new FbmslParseError('MSLS_BAD_HEX_COLOR', `Invalid hex color '${str}'. Expected #RRGGBB or #RGB.`, t.span.line, t.span.column);
    }
    if (t.kind === 'identifier' && t.value === 'rgb') {
      cursor.advance();
      cursor.expect('punctuation', '(', 'MSLS_PALETTE_LPAREN', "Expected '(' after rgb.");
      const r = parseSignedNumber();
      cursor.expect('punctuation', ',', 'MSLS_PALETTE_COMMA', "Expected ',' between rgb components.");
      const g = parseSignedNumber();
      cursor.expect('punctuation', ',', 'MSLS_PALETTE_COMMA', "Expected ',' between rgb components.");
      const b = parseSignedNumber();
      cursor.expect('punctuation', ')', 'MSLS_PALETTE_RPAREN', "Expected ')' closing rgb(...).");
      return [
        Math.max(0, Math.min(1, r)),
        Math.max(0, Math.min(1, g)),
        Math.max(0, Math.min(1, b)),
      ];
    }
    throw new FbmslParseError(
      'MSLS_PALETTE_COLOR',
      `Expected color literal (quoted "#rrggbb" or rgb(r, g, b)), found '${t.value}'.`,
      t.span.line,
      t.span.column
    );
  };

  const parsePaletteDecl = (startSpan: FbmslInitBlock['span']) => {
    const nameTok = cursor.expect('identifier', undefined, 'MSLS_PALETTE_NAME', 'Expected palette name.');
    cursor.expect('punctuation', '{', 'MSLS_PALETTE_LBRACE', "Expected '{' to open palette declaration.");
    cursor.skipSeparators();
    const stops: FbmslPaletteStop[] = [];
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_PALETTE', "Unterminated palette block. Expected '}'.", nameTok.span.line, nameTok.span.column);
      }
      const stopSpan = cursor.peek().span;
      const pos = Math.max(0, Math.min(1, parseSignedNumber()));
      if (!cursor.match('punctuation', ':') && !cursor.match('operator', '=')) {
        throw new FbmslParseError('MSLS_PALETTE_SEP', "Expected ':' or '=' after palette stop position.", stopSpan.line, stopSpan.column);
      }
      const [r, g, b] = parsePaletteColor();
      stops.push({ pos, r, g, b, span: stopSpan });
      cursor.skipSeparators();
      cursor.match('punctuation', ',');
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
    palettes.push({ name: nameTok.value, stops, span: startSpan ?? nameTok.span });
  };

  const parseInitBlock = () => {
    initPresent = true;
    initSpan = cursor.peek().span;
    cursor.expect('punctuation', '{', 'MSLS_INIT_LBRACE', "Expected '{' to open init block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_INIT', "Unterminated init block. Expected '}'.", initSpan.line, initSpan.column);
      }
      const kw = cursor.expect('identifier', undefined, 'MSLS_INIT_SUBBLOCK', 'Expected init sub-block (identity, plugins, define).');
      if (kw.value === 'identity') {
        parseIdentityBlock();
      } else if (kw.value === 'plugins' || kw.value === 'plugin') {
        parsePluginsBlock();
      } else if (kw.value === 'samples' || kw.value === 'sample') {
        parseSamplesBlock();
      } else if (kw.value === 'define' || kw.value === 'definitions' || kw.value === 'channels') {
        parseDefineBlock();
      } else if (kw.value === 'palette' || kw.value === 'gradient') {
        parsePaletteDecl(kw.span);
      } else if (kw.value === 'param') {
        // Allow top-level param convenience inside init
        const nameTok = cursor.expect('identifier');
        cursor.expect('operator', '=');
        const defVal = parseSignedNumber();
        let min = Math.min(0, defVal - 1);
        let max = Math.max(1, defVal + 1);
        let step = 0.01;
        if (cursor.peek().kind === 'identifier' && cursor.peek().value === 'in') {
          cursor.advance();
          cursor.expect('punctuation', '[');
          min = parseSignedNumber();
          if (!cursor.match('punctuation', ',') && !cursor.match('operator', '..')) {
            throw new FbmslParseError('MSLS_PARAM_RANGE', "Expected ',' between min and max.", cursor.peek().span.line, cursor.peek().span.column);
          }
          max = parseSignedNumber();
          cursor.expect('punctuation', ']');
        }
        if (cursor.peek().kind === 'identifier' && cursor.peek().value === 'step') {
          cursor.advance();
          step = Math.abs(parseSignedNumber()) || 0.01;
        }
        let scale: FbmslParamScale | undefined;
        if (cursor.peek().kind === 'identifier' && (cursor.peek().value === 'log' || cursor.peek().value === 'exp')) {
          const kind = cursor.advance().value as 'log' | 'exp';
          let rawArg: string | number | undefined;
          if (cursor.match('punctuation', '(')) {
            const at = cursor.peek();
            if (at.kind === 'number') rawArg = Number(cursor.advance().value);
            else if (at.kind === 'identifier' || at.kind === 'string') rawArg = unquoteString(cursor.advance().value);
            cursor.expect('punctuation', ')');
          }
          scale = resolveParamScalePreset(kind, rawArg);
        }
        params.push({ name: nameTok.value, defaultValue: defVal, min, max, step, ...(scale ? { scale } : {}), span: kw.span });
      } else if (kw.value === 'state') {
        const nameTok = cursor.expect('identifier', undefined, 'MSLS_STATE_NAME', 'Expected state variable name.');
        cursor.expect('operator', '=', 'MSLS_STATE_EQ', "Expected '=' after state variable name.");
        const initial = parseFbmslExpr(cursor, false);
        const dim: 1 | 2 | 3 | 4 =
          initial.type === 'call' && initial.name === 'vec4'
            ? 4
            : initial.type === 'call' && (initial.name === 'vec3' || initial.name === 'rgb' || initial.name === 'hsv' || initial.name === 'hsl')
            ? 3
            : initial.type === 'call' && initial.name === 'vec2'
            ? 2
            : 1;
        states.push({ name: nameTok.value, initial, dim, span: kw.span });
      } else if (kw.value === 'glyph') {
        const chTok = cursor.expect('string', undefined, 'MSLS_GLYPH_CHAR', 'Expected quoted character for glyph declaration.');
        const glyphChar = unquoteString(chTok.value).charAt(0) || '@';
        cursor.expect('punctuation', '{', 'MSLS_GLYPH_LBRACE', "Expected '{' to open glyph body.");
        cursor.skipSeparators();
        const body: FbmslOperation[] = [];
        while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
          if (cursor.peek().kind === 'eof') {
            throw new FbmslParseError('MSLS_UNCLOSED_GLYPH', "Unterminated glyph block. Expected '}'.", chTok.span.line, chTok.span.column);
          }
          const gt = cursor.peek();
          const nextTok = cursor.peek(1);
          if (gt.kind === 'identifier' && gt.value === 'output') {
            cursor.advance();
            const expr = parseFbmslExpr(cursor, true);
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
          } else if (gt.kind === 'identifier' && gt.value === 'let') {
            cursor.advance();
            const nameTok = cursor.expect('identifier', undefined, 'MSLS_GLYPH_VAR', 'Expected variable name after let.');
            cursor.expect('operator', '=', 'MSLS_GLYPH_EQ', "Expected '=' in glyph body.");
            const expr = parseFbmslExpr(cursor, true);
            body.push({
              kind: 'variable',
              target: nameTok.value,
              coords: [],
              expr,
              dependencies: [],
              references: [],
              orderIndex: orderCounter++,
              executionStrategy: 'pointwise-simd',
              span: gt.span,
            });
          } else if (gt.kind === 'identifier' && nextTok.kind === 'operator' && nextTok.value === '=') {
            const nameTok = cursor.advance();
            cursor.advance();
            const expr = parseFbmslExpr(cursor, true);
            body.push({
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
          } else {
            const expr = parseFbmslExpr(cursor, true);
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
          cursor.skipSeparators();
        }
        cursor.expect('punctuation', '}');
        glyphs.push({ char: glyphChar, operations: body, span: kw.span });
      } else if (kw.value === 'colorspace' || kw.value === 'colourspace') {
        cursor.match('punctuation', ':') || cursor.match('operator', '=');
        identity.colorSpace = parseValueToken().toUpperCase();
        identity.colorSpaceExplicit = true;
      } else {
        // Preserve unknown sub-block / directive instead of silently dropping
        const raw = `${kw.value} ${cursor.peek().value}`;
        diagnostics.push({
          severity: 'warning',
          code: 'MSLS_UNKNOWN_INIT_DIRECTIVE',
          message: `Unknown init entry '${kw.value}'. Preserved without execution.`,
          line: kw.span.line,
          column: kw.span.column,
          variant: 'msls',
          stage: 'structure',
        });
        preservedUnknown.push({ section: 'init', raw, span: kw.span });
        while (
          cursor.peek().kind !== 'newline' &&
          !(cursor.peek().kind === 'punctuation' && (cursor.peek().value === ';' || cursor.peek().value === '}')) &&
          cursor.peek().kind !== 'eof'
        ) {
          cursor.advance();
        }
      }
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parseFunctionDecl = (scope: 'block' | 'inline') => {
    const start = cursor.peek();
    if (start.kind === 'identifier' && (start.value === 'fn' || start.value === 'func' || start.value === 'function')) {
      cursor.advance();
    }
    const nameTok = cursor.expect('identifier', undefined, 'MSLS_FN_NAME', 'Expected function name.');
    cursor.expect('punctuation', '(', 'MSLS_FN_LPAREN', "Expected '(' starting function parameter list.");
    const fnParams: string[] = [];
    if (!cursor.match('punctuation', ')')) {
      do {
        fnParams.push(cursor.expect('identifier', undefined, 'MSLS_FN_PARAM', 'Expected parameter name.').value);
      } while (cursor.match('punctuation', ','));
      cursor.expect('punctuation', ')', 'MSLS_FN_RPAREN', "Expected ')' closing function parameter list.");
    }
    if (!cursor.match('operator', '=') && !cursor.match('operator', '=>')) {
      throw new FbmslParseError('MSLS_FN_EQ', "Expected '=' or '=>' before function body.", cursor.peek().span.line, cursor.peek().span.column);
    }
    const body = parseFbmslExpr(cursor, true);
    functions.push({
      name: nameTok.value,
      params: fnParams,
      body,
      scope,
      orderIndex: scope === 'block' ? -1 : orderCounter++,
      span: nameTok.span,
    });
  };

  const parseExecBlock = (): FbmslOperation[] => {
    const body: FbmslOperation[] = [];
    cursor.expect('punctuation', '{', 'MSLS_BLOCK_LBRACE', "Expected '{' to open statement block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_BLOCK', "Unterminated statement block. Expected '}'.", 1, 1);
      }
      const prevLen = operations.length;
      parseExecItem(body);
      if (operations.length > prevLen) {
        // Guard in case anything pushed to root
        while (operations.length > prevLen) body.push(operations.pop()!);
      }
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
    return body;
  };

  const parseExecItem = (targetList: FbmslOperation[] = operations) => {
    const start = cursor.peek();

    // Conditional statement: if cond { ... } else if cond { ... } else { ... }
    // OR inline: if cond then stmt else stmt
    if (start.kind === 'identifier' && start.value === 'if') {
      cursor.advance();
      const cond = parseFbmslExpr(cursor, false);
      cursor.skipNewlines();
      const usedThen = cursor.match('identifier', 'then') !== null;
      cursor.skipNewlines();

      const parseBranchBody = (): FbmslOperation[] => {
        if (cursor.peek().kind === 'punctuation' && cursor.peek().value === '{') {
          return parseExecBlock();
        }
        const single: FbmslOperation[] = [];
        parseExecItem(single);
        return single;
      };

      const branches: FbmslIfBranch[] = [{ condition: cond, body: parseBranchBody(), span: start.span }];
      let elseBody: FbmslOperation[] | undefined;

      while (true) {
        const savedPos = cursor.pos;
        cursor.skipNewlines();
        if (cursor.match('identifier', 'else')) {
          cursor.skipNewlines();
          if (cursor.peek().kind === 'identifier' && cursor.peek().value === 'if') {
            const elifTok = cursor.advance();
            const elifCond = parseFbmslExpr(cursor, false);
            cursor.skipNewlines();
            if (usedThen) cursor.match('identifier', 'then');
            else cursor.match('identifier', 'then');
            cursor.skipNewlines();
            branches.push({ condition: elifCond, body: parseBranchBody(), span: elifTok.span });
            continue;
          }
          elseBody = parseBranchBody();
          break;
        }
        cursor.pos = savedPos;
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
        span: start.span,
        branches,
        elseBody,
      });
      return;
    }

    // Bounded loop: for k = start to end [step s] { ... }
    // OR count loop: loop(n) { ... } / repeat(n) { ... }
    if (
      start.kind === 'identifier' &&
      (start.value === 'for' || start.value === 'loop' || start.value === 'repeat')
    ) {
      const kw = cursor.advance();
      const zeroNum = { type: 'number' as const, value: 0, span: kw.span };

      if ((kw.value === 'loop' || kw.value === 'repeat') && cursor.match('punctuation', '(')) {
        const countExpr = parseFbmslExpr(cursor, false);
        cursor.expect('punctuation', ')', 'MSLS_LOOP_RPAREN', `Expected ')' after ${kw.value} count.`);
        cursor.skipNewlines();
        const body = parseExecBlock();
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

      const hasParen = cursor.match('punctuation', '(') !== null;
      const varTok = cursor.expect('identifier', undefined, 'MSLS_FOR_VAR', 'Expected loop variable name.');
      cursor.expect('operator', '=', 'MSLS_FOR_EQ', "Expected '=' after loop variable.");
      const startExpr = parseFbmslExpr(cursor, false);
      cursor.expect('identifier', 'to', 'MSLS_FOR_TO', "Expected 'to' in loop header.");
      const endExpr = parseFbmslExpr(cursor, false);
      let stepExpr: typeof startExpr | null = null;
      if (cursor.match('identifier', 'step')) {
        stepExpr = parseFbmslExpr(cursor, false);
      }
      if (hasParen) {
        cursor.expect('punctuation', ')', 'MSLS_FOR_RPAREN', "Expected ')' closing loop header.");
      }
      cursor.skipNewlines();
      const body = parseExecBlock();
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

    // Inline function declaration inside execute sub-block
    if (start.kind === 'identifier' && (start.value === 'fn' || start.value === 'func' || start.value === 'function')) {
      parseFunctionDecl('inline');
      return;
    }

    // Loop control statements: break / continue
    if (start.kind === 'identifier' && (start.value === 'break' || start.value === 'continue')) {
      cursor.advance();
      targetList.push({
        kind: start.value,
        target: start.value,
        coords: [],
        expr: { type: 'number', value: 0, span: start.span },
        dependencies: [],
        references: [],
        orderIndex: orderCounter++,
        executionStrategy: 'pointwise-simd',
        span: start.span,
      });
      return;
    }

    // Explicit output statement: output expr
    if (start.kind === 'identifier' && start.value === 'output') {
      cursor.advance();
      const expr = parseFbmslExpr(cursor, true);
      targetList.push({
        kind: 'output',
        target: 'output',
        coords: [],
        expr,
        dependencies: [],
        references: [],
        orderIndex: orderCounter++,
        executionStrategy: 'pointwise-simd',
        span: start.span,
      });
      return;
    }

    // Persistent state update: next pos = vec2(pos.x + vel.x, pos.y + vel.y);
    if (start.kind === 'identifier' && start.value === 'next') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_NEXT_STATE', 'Expected state variable name after next.');
      cursor.expect('operator', '=', 'MSLS_NEXT_EQ', "Expected '=' after state variable name in next statement.");
      const expr = parseFbmslExpr(cursor, true);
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

    // Shared mask declaration: mask name = expr
    if (start.kind === 'identifier' && start.value === 'mask') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_MASK_NAME', 'Expected mask name after mask.');
      if (!cursor.match('operator', '=') && !cursor.match('punctuation', ':')) {
        throw new FbmslParseError('MSLS_MASK_EQ', "Expected '=' or ':' after mask name.", nameTok.span.line, nameTok.span.column);
      }
      const expr = parseFbmslExpr(cursor, true);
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

    // Kernel / fixed-array declaration: kernel name = expr
    if (start.kind === 'identifier' && start.value === 'kernel') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_KERNEL_NAME', 'Expected kernel name after kernel.');
      if (!cursor.match('operator', '=') && !cursor.match('punctuation', ':')) {
        throw new FbmslParseError('MSLS_KERNEL_EQ', "Expected '=' or ':' after kernel name.", nameTok.span.line, nameTok.span.column);
      }
      const expr = parseFbmslExpr(cursor, true);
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

    // Local variable binding: let name = expr
    if (start.kind === 'identifier' && start.value === 'let') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_LET_NAME', 'Expected variable name after let.');
      cursor.expect('operator', '=', 'MSLS_LET_EQ', "Expected '=' after variable name.");
      const expr = parseFbmslExpr(cursor, true);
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

    const targetTok = cursor.expect('identifier', undefined, 'MSLS_EXEC_TARGET', 'Expected channel or variable identifier.');
    let coords: string[] = [];

    // Optional coordinate signature: R(x, y, t) = expr
    if (cursor.match('punctuation', '(')) {
      if (!cursor.match('punctuation', ')')) {
        do {
          coords.push(cursor.expect('identifier').value);
        } while (cursor.match('punctuation', ','));
        cursor.expect('punctuation', ')');
      }
    }

    // Ordered composition directly attached: R { x, y, t; ... }
    if (cursor.peek().kind === 'punctuation' && cursor.peek().value === '{') {
      const expr = parseComposeBlock(cursor);
      const activeChannels = resolveChannelBindings(identity.colorSpace, customChannels, registry);
      const isChannel = activeChannels.some((c) => c.variableName === targetTok.value);
      targetList.push({
        kind: isChannel ? 'channel' : 'variable',
        target: targetTok.value,
        coords,
        expr,
        dependencies: [],
        references: [],
        orderIndex: orderCounter++,
        executionStrategy: 'pointwise-simd',
        span: targetTok.span,
      });
      return;
    }

    if (!cursor.match('operator', '=') && !cursor.match('operator', ':=')) {
      throw new FbmslParseError(
        'MSLS_EXEC_ASSIGN',
        `Expected '=', ':=', or '{...}' composition after '${targetTok.value}'.`,
        targetTok.span.line,
        targetTok.span.column
      );
    }

    const expr = parseFbmslExpr(cursor, true);
    const activeChannels = resolveChannelBindings(identity.colorSpace, customChannels, registry);
    const isChannel = activeChannels.some((c) => c.variableName === targetTok.value);
    targetList.push({
      kind: isChannel ? 'channel' : 'variable',
      target: targetTok.value,
      coords,
      expr,
      dependencies: [],
      references: [],
      orderIndex: orderCounter++,
      executionStrategy: 'pointwise-simd',
      span: targetTok.span,
    });
  };

  const tryParseProcessAxisDirective = (): boolean => {
    const kw = cursor.peek();
    if (kw.kind !== 'identifier') return false;
    const next = cursor.peek(1);
    if (!((next.kind === 'punctuation' && next.value === ':') || (next.kind === 'operator' && next.value === '='))) {
      return false;
    }
    const key = kw.value.toLowerCase();
    const axisKeys = new Set([
      'res', 'resolution', 'res_x', 'resx', 'res_y', 'resy', 'res_z', 'resz', 'depth', 'res_t', 'rest',
      'sr_x', 'srx', 'sr_y', 'sry', 'sr_z', 'srz', 'sr_t', 'srt',
    ]);
    if (!axisKeys.has(key)) return false;
    cursor.advance();
    cursor.advance();
    if (key === 'res' || key === 'resolution') {
      const first = parseValueToken();
      if (cursor.match('punctuation', ',')) {
        const second = parseValueToken();
        const w = Math.max(16, Math.min(4096, Math.round(Number(first))));
        const h = Math.max(16, Math.min(4096, Math.round(Number(second))));
        if (Number.isFinite(w) && Number.isFinite(h)) {
          identity.width = w;
          identity.height = h;
          identity.resX = w;
          identity.resY = h;
        }
      } else {
        const pair = parseResolutionPair(first);
        if (pair) {
          identity.width = pair[0];
          identity.height = pair[1];
          identity.resX = pair[0];
          identity.resY = pair[1];
        } else {
          const sq = Math.max(16, Math.min(4096, Math.round(Number(first))));
          if (Number.isFinite(sq)) {
            identity.width = sq;
            identity.height = sq;
            identity.resX = sq;
            identity.resY = sq;
          }
        }
      }
      return true;
    }
    const num = Number(parseValueToken());
    if (!Number.isFinite(num) || num <= 0) return true;
    if (key === 'res_x' || key === 'resx') {
      identity.resX = num;
      identity.width = Math.max(16, Math.min(4096, Math.round(num)));
    } else if (key === 'res_y' || key === 'resy') {
      identity.resY = num;
      identity.height = Math.max(16, Math.min(4096, Math.round(num)));
    } else if (key === 'res_z' || key === 'resz' || key === 'depth') {
      identity.resZ = num;
      identity.depth = Math.max(1, Math.min(2048, Math.round(num)));
    } else if (key === 'res_t' || key === 'rest') {
      identity.resT = num;
    } else if (key === 'sr_x' || key === 'srx') {
      identity.srX = num;
    } else if (key === 'sr_y' || key === 'sry') {
      identity.srY = num;
    } else if (key === 'sr_z' || key === 'srz') {
      identity.srZ = num;
    } else if (key === 'sr_t' || key === 'srt') {
      identity.srT = num;
    }
    return true;
  };

  const parseDictionaryBlock = () => {
    dictionaryPresent = true;
    dictionarySpan = cursor.peek().span;
    cursor.expect('punctuation', '{', 'MSLS_DICT_LBRACE', "Expected '{' to open dictionary block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_DICT', "Unterminated dictionary block. Expected '}'.", dictionarySpan.line, dictionarySpan.column);
      }
      const kw = cursor.peek();
      if (kw.kind === 'identifier' && (kw.value === 'object' || kw.value === 'obj')) {
        cursor.advance();
        const nameTok = cursor.expect('identifier', undefined, 'MSLS_OBJECT_NAME', 'Expected object name after object.');
        cursor.expect('punctuation', '{', 'MSLS_OBJECT_LBRACE', `Expected '{' to open object '${nameTok.value}'.`);
        const properties: FbmslObjectDecl['properties'] = {};
        let activeStart: number | undefined;
        let activeEnd: number | undefined;
        cursor.skipSeparators();
        while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
          if (cursor.peek().kind === 'eof') {
            throw new FbmslParseError('MSLS_UNCLOSED_OBJECT', `Unterminated object '${nameTok.value}'. Expected '}'.`, nameTok.span.line, nameTok.span.column);
          }
          const propTok = cursor.expect('identifier', undefined, 'MSLS_OBJECT_PROP', `Expected property name inside object '${nameTok.value}'.`);
          if (!cursor.match('punctuation', ':') && !cursor.match('operator', '=') && !cursor.match('operator', ':=')) {
            throw new FbmslParseError('MSLS_OBJECT_SEP', `Expected ':' or '=' after property '${propTok.value}'.`, propTok.span.line, propTok.span.column);
          }
          if (propTok.value === 'active') {
            const pk = cursor.peek();
            if (pk.kind === 'punctuation' && pk.value === '[') {
              cursor.advance();
              activeStart = parseSignedNumber();
              if (!cursor.match('operator', '..') && !cursor.match('punctuation', ',')) {
                throw new FbmslParseError('MSLS_ACTIVE_SEP', "Expected '..' or ',' in active range.", pk.span.line, pk.span.column);
              }
              activeEnd = parseSignedNumber();
              cursor.expect('punctuation', ']');
            } else {
              activeStart = parseSignedNumber();
              if (cursor.match('operator', '..')) {
                activeEnd = parseSignedNumber();
              } else {
                activeEnd = activeStart;
              }
            }
          } else {
            properties[propTok.value] = parseFbmslExpr(cursor, true);
          }
          cursor.skipSeparators();
        }
        cursor.expect('punctuation', '}');
        dictionaryObjects.push({
          name: nameTok.value,
          ...(activeStart !== undefined ? { activeStart } : {}),
          ...(activeEnd !== undefined ? { activeEnd } : {}),
          properties,
          span: nameTok.span,
        });
      } else {
        throw new FbmslParseError('MSLS_DICT_ENTRY', `Expected 'object' declaration inside dictionary block, found '${kw.value}'.`, kw.span.line, kw.span.column);
      }
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parseProcessBlock = () => {
    processPresent = true;
    processSpan = cursor.peek().span;
    cursor.expect('punctuation', '{', 'MSLS_PROCESS_LBRACE', "Expected '{' to open process block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_PROCESS', "Unterminated process block. Expected '}'.", processSpan.line, processSpan.column);
      }
      const kw = cursor.peek();
      if (kw.kind === 'identifier' && (kw.value === 'functions' || kw.value === 'fn') && cursor.peek(1).value === '{') {
        cursor.advance();
        cursor.expect('punctuation', '{');
        cursor.skipSeparators();
        while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
          if (cursor.peek().kind === 'eof') {
            throw new FbmslParseError('MSLS_UNCLOSED_FUNCTIONS', "Unterminated functions sub-block. Expected '}'.", kw.span.line, kw.span.column);
          }
          parseFunctionDecl('block');
          cursor.skipSeparators();
        }
        cursor.expect('punctuation', '}');
      } else if (kw.kind === 'identifier' && (kw.value === 'execute' || kw.value === 'exec') && cursor.peek(1).value === '{') {
        cursor.advance();
        cursor.expect('punctuation', '{');
        cursor.skipSeparators();
        while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
          if (cursor.peek().kind === 'eof') {
            throw new FbmslParseError('MSLS_UNCLOSED_EXECUTE', "Unterminated execute sub-block. Expected '}'.", kw.span.line, kw.span.column);
          }
          if (!tryParseProcessAxisDirective()) {
            parseExecItem();
          }
          cursor.skipSeparators();
        }
        cursor.expect('punctuation', '}');
      } else if (kw.kind === 'identifier' && kw.value === 'buffer') {
        cursor.advance();
        const nameTok = cursor.expect('identifier', undefined, 'MSLS_BUFFER_NAME', 'Expected buffer pass name.');
        const body = parseExecBlock();
        buffers.push({
          name: nameTok.value,
          operations: body,
          span: nameTok.span,
        });
      } else if (kw.kind === 'identifier' && kw.value === 'layer') {
        cursor.advance();
        const nameTok = cursor.expect('identifier', undefined, 'MSLS_LAYER_NAME', 'Expected layer name after layer.');
        let isMask = false;
        let blend: FbmslLayerBlendMode | undefined;
        let opacity: FbmslMaskDecl['expr'] | undefined;
        let maskExpr: FbmslMaskDecl['expr'] | undefined;
        let resX: number | undefined;
        let resY: number | undefined;
        let enabled: boolean | undefined;
        let audio: boolean | undefined;
        while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '{') && cursor.peek().kind !== 'eof') {
          cursor.skipNewlines();
          const mod = cursor.peek();
          if (mod.kind === 'identifier' && mod.value === 'mask') {
            const nxt = cursor.peek(1);
            if ((nxt.kind === 'punctuation' && nxt.value === ':') || (nxt.kind === 'operator' && nxt.value === '=')) {
              cursor.advance();
              cursor.advance();
              maskExpr = parseFbmslExpr(cursor, false);
            } else {
              cursor.advance();
              isMask = true;
              blend = 'mask';
            }
          } else if (mod.kind === 'identifier' && mod.value === 'blend') {
            cursor.advance();
            if (!cursor.match('punctuation', ':') && !cursor.match('operator', '=')) {
              throw new FbmslParseError('MSLS_LAYER_BLEND', "Expected ':' or '=' after blend.", mod.span.line, mod.span.column);
            }
            const raw = parseValueToken();
            const norm = normalizeLayerBlend(raw);
            if (norm) {
              blend = norm;
              if (norm === 'mask') isMask = true;
            } else {
              diagnostics.push({
                severity: 'warning',
                code: 'MSLS_UNKNOWN_LAYER_BLEND',
                message: `Unknown layer blend mode '${raw}'. Defaulting to 'normal'.`,
                line: mod.span.line,
                column: mod.span.column,
                variant: 'msls',
                stage: 'structure',
              });
            }
          } else if (mod.kind === 'identifier' && mod.value === 'opacity') {
            cursor.advance();
            cursor.match('punctuation', ':');
            cursor.match('operator', '=');
            opacity = parseFbmslExpr(cursor, false);
          } else if (mod.kind === 'identifier' && (mod.value === 'res' || mod.value === 'resolution')) {
            cursor.advance();
            cursor.match('punctuation', ':');
            cursor.match('operator', '=');
            const pair = parseResolutionPair(parseValueToken());
            if (pair) {
              resX = pair[0];
              resY = pair[1];
            }
          } else if (mod.kind === 'identifier' && mod.value === 'enabled') {
            cursor.advance();
            cursor.match('punctuation', ':');
            cursor.match('operator', '=');
            const v = parseValueToken().toLowerCase();
            enabled = v !== 'false' && v !== '0' && v !== 'off';
          } else if (mod.kind === 'identifier' && mod.value === 'audio') {
            cursor.advance();
            cursor.match('punctuation', ':');
            cursor.match('operator', '=');
            const v = parseValueToken().toLowerCase();
            audio = v !== 'false' && v !== '0' && v !== 'off';
          } else {
            break;
          }
        }
        const body = parseExecBlock();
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
      } else if (!tryParseProcessAxisDirective()) {
        parseExecItem();
      }
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parsePostItemsInto = (targetItems: FbmslPostStage[]) => {
    const kw = cursor.peek();
    if (kw.kind === 'identifier' && kw.value === 'mask') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_MASK_NAME', 'Expected mask name.');
      if (!cursor.match('operator', '=') && !cursor.match('punctuation', ':')) {
        throw new FbmslParseError('MSLS_MASK_EQ', "Expected '=' or ':' after mask name.", nameTok.span.line, nameTok.span.column);
      }
      const expr = parseFbmslExpr(cursor, true);
      const maskDecl: FbmslMaskDecl = { name: nameTok.value, expr, orderIndex: orderCounter++, span: nameTok.span };
      targetItems.push({ kind: 'mask', name: nameTok.value, mask: maskDecl, span: kw.span });
    } else if (kw.kind === 'identifier' && kw.value === 'kernel') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_KERNEL_NAME', 'Expected kernel name.');
      if (!cursor.match('operator', '=') && !cursor.match('punctuation', ':')) {
        throw new FbmslParseError('MSLS_KERNEL_EQ', "Expected '=' or ':' after kernel name.", nameTok.span.line, nameTok.span.column);
      }
      const expr = parseFbmslExpr(cursor, true);
      const kernelDecl: FbmslKernelDecl = { name: nameTok.value, expr, orderIndex: orderCounter++, span: nameTok.span };
      targetItems.push({ kind: 'kernel', name: nameTok.value, kernel: kernelDecl, span: kw.span });
    } else if (kw.kind === 'identifier' && (kw.value === 'layer' || kw.value === 'layers')) {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_POST_LAYER', 'Expected layer name after layer.');
      const innerItems: FbmslPostStage[] = [];
      cursor.expect('punctuation', '{', 'MSLS_POST_LAYER_LBRACE', "Expected '{' to open post layer sub-block.");
      cursor.skipSeparators();
      while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
        if (cursor.peek().kind === 'eof') {
          throw new FbmslParseError('MSLS_UNCLOSED_POST_LAYER', `Unterminated post layer block '${nameTok.value}'. Expected '}'.`, nameTok.span.line, nameTok.span.column);
        }
        parsePostItemsInto(innerItems);
        cursor.skipSeparators();
      }
      cursor.expect('punctuation', '}');
      targetItems.push({ kind: 'layer', name: nameTok.value, items: innerItems, span: nameTok.span });
    } else if (kw.kind === 'identifier' && kw.value === 'stage') {
      cursor.advance();
      const nameTok = cursor.expect('identifier', undefined, 'MSLS_STAGE_NAME', 'Expected stage name after stage.');
      let maskExpr: FbmslMaskDecl['expr'] | undefined;
      let maskMode: 'blend' | 'isolate' | undefined;
      let channels: string[] | undefined;
      let targetLayers: string[] | undefined;
      while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '{') && cursor.peek().kind !== 'eof') {
        cursor.skipNewlines();
        const mod = cursor.peek();
        if (mod.kind === 'identifier' && mod.value === 'mask') {
          cursor.advance();
          cursor.match('operator', '=');
          cursor.match('punctuation', ':');
          maskExpr = parseFbmslExpr(cursor, false);
        } else if (mod.kind === 'identifier' && (mod.value === 'channels' || mod.value === 'ch')) {
          cursor.advance();
          cursor.match('operator', '=');
          cursor.match('punctuation', ':');
          channels = [];
          channels.push(cursor.expect('identifier', undefined, 'MSLS_POST_CHANNEL', 'Expected channel name.').value);
          while (cursor.match('punctuation', ',')) {
            channels.push(cursor.expect('identifier', undefined, 'MSLS_POST_CHANNEL', 'Expected channel name.').value);
          }
        } else if (mod.kind === 'identifier' && (mod.value === 'layer' || mod.value === 'layers')) {
          cursor.advance();
          cursor.match('operator', '=');
          cursor.match('punctuation', ':');
          targetLayers = [];
          targetLayers.push(cursor.expect('identifier', undefined, 'MSLS_POST_LAYER', 'Expected layer name.').value);
          while (cursor.match('punctuation', ',')) {
            targetLayers.push(cursor.expect('identifier', undefined, 'MSLS_POST_LAYER', 'Expected layer name.').value);
          }
        } else if (mod.kind === 'identifier' && (mod.value === 'isolate' || mod.value === 'blend')) {
          cursor.advance();
          maskMode = mod.value;
        } else {
          break;
        }
      }
      const body = parseExecBlock();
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
      parseExecItem(tmp);
      for (const op of tmp) {
        targetItems.push({ kind: 'op', op, span: op.span });
      }
    }
  };

  const parsePostBlock = () => {
    postPresent = true;
    postSpan = cursor.peek().span;
    cursor.expect('punctuation', '{', 'MSLS_POST_LBRACE', "Expected '{' to open post block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_POST', "Unterminated post block. Expected '}'.", postSpan.line, postSpan.column);
      }
      parsePostItemsInto(postItems);
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  const parseRenderBlock = () => {
    render.present = true;
    render.span = cursor.peek().span;
    cursor.expect('punctuation', '{', 'MSLS_RENDER_LBRACE', "Expected '{' to open render block.");
    cursor.skipSeparators();
    while (!(cursor.peek().kind === 'punctuation' && cursor.peek().value === '}')) {
      if (cursor.peek().kind === 'eof') {
        throw new FbmslParseError('MSLS_UNCLOSED_RENDER', "Unterminated render block. Expected '}'.", render.span.line, render.span.column);
      }
      const keyTok = cursor.expect('identifier', undefined, 'MSLS_RENDER_KEY', 'Expected render option key.');
      const key = keyTok.value.toLowerCase();
      if (!cursor.match('punctuation', ':') && !cursor.match('operator', '=')) {
        throw new FbmslParseError('MSLS_RENDER_SEP', "Expected ':' or '=' after render option.", keyTok.span.line, keyTok.span.column);
      }
      if (key === 'mode' || key === 'domain') {
        let val = parseValueToken().toLowerCase();
        if (
          val === 'audio' &&
          cursor.peek().kind === 'operator' &&
          cursor.peek().value === '+' &&
          cursor.peek(1).kind === 'identifier' &&
          cursor.peek(1).value.toLowerCase() === 'visual'
        ) {
          cursor.advance();
          cursor.advance();
          val = 'audio+visual';
        }
        if (val === 'visual' || val === 'field') render.mode = 'visual';
        else if (val === 'audio' || val === 'signal') render.mode = 'audio';
        else if (val === 'curve' || val === 'parametric') render.mode = 'curve';
        else if (val === 'av' || val === 'audiovisual' || val === 'audio_visual' || val === 'audio+visual') {
          render.mode = 'av';
        } else {
          diagnostics.push({
            severity: 'warning',
            code: 'MSLS_UNKNOWN_RENDER_MODE',
            message: `Unknown render mode '${val}'. Expected visual, audio, curve, or av.`,
            line: keyTok.span.line,
            column: keyTok.span.column,
            variant: 'msls',
            stage: 'structure',
          });
        }
      } else if (key === 'format' || key === 'fmt') {
        const raw = parseValueToken();
        const fmt = normalizeRenderFormat(raw);
        if (fmt) {
          render.format = fmt;
          render.formatExplicit = true;
        } else {
          render.options[key] = raw.toLowerCase();
        }
      } else if (key === 'name' || key === 'filename' || key === 'file') {
        render.filename = parseValueToken();
      } else if (key === 'location' || key === 'out' || key === 'out_dir' || key === 'dir' || key === 'path') {
        render.location = parseValueToken();
      } else if (key === 'codec') {
        const raw = parseValueToken();
        const c = normalizeVideoCodec(raw);
        if (c) render.codec = c;
        else render.options[key] = raw;
      } else if (key === 'quality') {
        const raw = parseValueToken().toLowerCase();
        if (raw === 'standard' || raw === 'high' || raw === 'ultra') {
          render.quality = raw;
        } else {
          const num = Number(raw);
          if (Number.isFinite(num)) render.quality = num;
        }
      } else if (key === 'bitrate' || key === 'mp3_bitrate') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num) && num > 0) render.mp3Bitrate = Math.round(num);
      } else if (key === 'supersample' || key === 'ssaa') {
        const num = Number(parseValueToken());
        if (num === 1 || num === 2 || num === 4) render.supersample = num;
      } else if (key === 'scale' || key === 'scale_filter' || key === 'filter') {
        const raw = parseValueToken().toLowerCase();
        if (raw === 'pixelated' || raw === 'standard' || raw === 'high') {
          render.scaleFilter = raw;
        }
      } else if (key === 'bg' || key === 'background') {
        const tok = cursor.peek();
        if (tok.value === '#') {
          cursor.advance();
          const hexParts: string[] = [];
          const startLine = tok.span.line;
          while (
            cursor.peek().kind !== 'eof' &&
            cursor.peek().kind !== 'newline' &&
            cursor.peek().span.line === startLine &&
            !(cursor.peek().kind === 'punctuation' && (cursor.peek().value === ';' || cursor.peek().value === '}'))
          ) {
            hexParts.push(cursor.advance().value);
          }
          render.background = `#${hexParts.join('')}`;
        } else {
          render.background = parseValueToken();
        }
      } else if (key === 'audio' || key === 'include_audio') {
        const val = parseValueToken().toLowerCase();
        render.includeAudio = val !== 'false' && val !== '0' && val !== 'off' && val !== 'none';
      } else if (key === 'post' || key === 'post_mode') {
        const val = parseValueToken().toLowerCase();
        if (val === 'inline' || val === 'separate' || val === 'none') {
          render.postMode = val;
        } else if (val === 'off' || val === 'false') {
          render.postMode = 'none';
        }
      } else if (key === 'audio_post') {
        const val = parseValueToken().toLowerCase();
        render.applyAudioPost = val !== 'false' && val !== '0' && val !== 'off' && val !== 'none';
      } else if (key === 'start' || key === 'range_start') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num)) render.rangeStart = Math.max(0, num);
      } else if (key === 'end' || key === 'range_end') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num)) render.rangeEnd = Math.max(0, num);
      } else if (key === 'range') {
        const tok = cursor.peek();
        if (tok.kind === 'number' && cursor.peek(1).value === '..') {
          const s = Number(cursor.advance().value);
          cursor.advance();
          const e = Number(cursor.expect('number').value);
          if (Number.isFinite(s) && Number.isFinite(e)) {
            render.rangeStart = Math.max(0, s);
            render.rangeEnd = Math.max(0, e);
          }
        } else {
          const parsed = parseRenderRange(parseValueToken());
          if (parsed?.start !== undefined) render.rangeStart = parsed.start;
          if (parsed?.end !== undefined) render.rangeEnd = parsed.end;
        }
      } else if (key === 'hw' || key === 'hardware' || key === 'hw_accel') {
        let raw = parseValueToken().toLowerCase();
        while (cursor.peek().kind === 'operator' && cursor.peek().value === '-' && cursor.peek(1).kind === 'identifier') {
          cursor.advance();
          raw += '-' + cursor.advance().value.toLowerCase();
        }
        if (raw === 'auto' || raw === 'prefer-hardware' || raw === 'prefer-software') {
          render.hardwareAcceleration = raw;
        } else if (raw === 'gpu' || raw === 'on' || raw === 'true') {
          render.hardwareAcceleration = 'prefer-hardware';
        } else if (raw === 'cpu' || raw === 'sw' || raw === 'off' || raw === 'false') {
          render.hardwareAcceleration = 'prefer-software';
        }
      } else if (key === 'sprite_frames') {
        const num = Math.round(Number(parseValueToken()));
        if (Number.isFinite(num) && num >= 2) render.spriteFrames = Math.min(256, num);
      } else if (key === 'disp' || key === 'display') {
        const tokens: string[] = [];
        const startLine = keyTok.span.line;
        while (cursor.peek().kind !== 'eof' && cursor.peek().kind !== 'newline') {
          const pk = cursor.peek();
          if (pk.span.line !== startLine && tokens.length > 0) break;
          if (pk.kind === 'punctuation' && (pk.value === ';' || pk.value === '}')) break;
          if (pk.kind === 'punctuation' && pk.value === ',') {
            cursor.advance();
            continue;
          }
          if (pk.kind === 'string') {
            tokens.push(unquoteString(cursor.advance().value));
          } else if (pk.kind === 'identifier') {
            // Stop if this looks like the start of the next `key: val` directive on the same line
            const nxt = cursor.peek(1);
            if (tokens.length > 0 && ((nxt.kind === 'punctuation' && nxt.value === ':') || (nxt.kind === 'operator' && nxt.value === '='))) {
              break;
            }
            tokens.push(cursor.advance().value);
          } else {
            break;
          }
        }
        render.disp = normalizeDispTokens(tokens);
      } else if (key === 'fps') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num) && num > 0) identity.fps = Math.max(1, Math.min(240, num));
      } else if (key === 'sr' || key === 'sample_rate' || key === 'samplerate') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num) && num > 0) identity.sampleRate = Math.max(8000, Math.min(96000, num));
      } else if (key === 'res' || key === 'resolution' || key === 'size') {
        const pair = parseResolutionPair(parseValueToken());
        if (pair) {
          identity.width = pair[0];
          identity.height = pair[1];
          identity.resX = pair[0];
          identity.resY = pair[1];
        }
      } else if (key === 'width') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num) && num >= 16) identity.width = Math.max(16, Math.min(4096, Math.round(num)));
      } else if (key === 'height') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num) && num >= 16) identity.height = Math.max(16, Math.min(4096, Math.round(num)));
      } else if (key === 'duration' || key === 'dur') {
        const num = Number(parseValueToken());
        if (Number.isFinite(num) && num > 0) {
          identity.duration = Math.max(0.05, Math.min(600, num));
          identity.durationExplicit = true;
          identity.lengthMode = 'duration';
        }
      } else if (key === 'gamma') {
        render.gamma = Math.max(0.1, Math.min(4.0, Number(parseValueToken()) || 1.0));
      } else if (key === 'exposure') {
        render.exposure = Math.max(0.05, Math.min(8.0, Number(parseValueToken()) || 1.0));
      } else if (key === 'clamp') {
        const val = parseValueToken().toLowerCase();
        render.clampOutput = val !== 'false' && val !== '0' && val !== 'off';
      } else if (key === 'fast_math' || key === 'fastmath') {
        const val = parseValueToken().toLowerCase();
        render.fastMath = val !== 'false' && val !== '0' && val !== 'off';
      } else if (key === 'targets' || key === 'output' || key === 'channels') {
        const list: string[] = [];
        list.push(parseValueToken());
        while (cursor.match('punctuation', ',')) {
          list.push(parseValueToken());
        }
        render.outputTargets = list;
      } else {
        const v = parseValueToken();
        const num = Number(v);
        render.options[keyTok.value] = Number.isFinite(num) && v !== '' ? num : v;
      }
      cursor.skipSeparators();
    }
    cursor.expect('punctuation', '}');
  };

  try {
    cursor.skipSeparators();
    while (cursor.peek().kind !== 'eof') {
      const t = cursor.peek();
      if (t.kind === 'identifier' && t.value === 'program') {
        cursor.advance();
        programName = cursor.expect('identifier', undefined, 'MSLS_PROGRAM_NAME', 'Expected program name.').value;
        if (cursor.peek().kind === 'string') {
          title = unquoteString(cursor.advance().value);
        }
      } else if (t.kind === 'identifier' && t.value === 'init') {
        cursor.advance();
        parseInitBlock();
      } else if (t.kind === 'identifier' && t.value === 'dictionary') {
        cursor.advance();
        parseDictionaryBlock();
      } else if (t.kind === 'identifier' && t.value === 'process') {
        cursor.advance();
        parseProcessBlock();
      } else if (t.kind === 'identifier' && t.value === 'post') {
        cursor.advance();
        parsePostBlock();
      } else if (t.kind === 'identifier' && t.value === 'render') {
        cursor.advance();
        parseRenderBlock();
      } else if (t.kind === 'directive' && (t.value === '@' || t.value === '#')) {
        throw new FbmslParseError(
          'MSLS_MSLC_SYNTAX',
          `Compact MSLC directive '${t.value}' is not valid in MSLS. Use an .mslc file or MSLS init/dictionary/process/render blocks.`,
          t.span.line,
          t.span.column
        );
      } else {
        throw new FbmslParseError(
          'MSLS_TOP_LEVEL',
          `Unexpected top-level statement '${t.value}'. Expected 'program', 'init', 'dictionary', 'process', 'post', or 'render'.`,
          t.span.line,
          t.span.column
        );
      }
      cursor.skipSeparators();
    }
  } catch (err) {
    pushParseError(diagnostics, err, 'msls');
    return { variant: 'msls', program: null, diagnostics, rawSource: source };
  }

  // Recompute duration from frame count using final parsed fps (regardless of property order)
  if (identity.frameCountExplicit && !identity.durationExplicit && identity.frameCount !== null) {
    identity.duration = identity.frameCount / Math.max(1, identity.fps);
  }

  // Apply default RGB initialisation when init is omitted or colour space is unset
  const channels = resolveChannelBindings(identity.colorSpace, customChannels, registry);

  const program: FbmslProgram = {
    schema: 'fbmsl/1',
    variant: 'msls',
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
      span: initSpan ?? makeZeroSpan(),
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
      span: processSpan ?? makeZeroSpan(),
    },
    ...(postPresent ? { post: { present: true, items: postItems, span: postSpan ?? makeZeroSpan() } } : {}),
    render,
    comments: lexed.comments,
    preservedUnknown,
  };

  resolveNamedArgsInProgram(program);
  expandPatternsInProgram(program);
  expandAutodiffInProgram(program);
  diagnostics.push(...validateAndClassifyFbmsl(program, registry));

  return {
    variant: 'msls',
    program,
    diagnostics,
    rawSource: source,
  };
}

/**
 * Serializes an FBMSL semantic program to canonical MSLS (.msls) syntax.
 */
export function serializeMsls(program: FbmslProgram): string {
  const lines: string[] = [];
  const titleSuffix = program.title ? ` "${program.title.replace(/"/g, '\\"')}"` : '';
  lines.push(`program ${program.name}${titleSuffix}`);
  lines.push('');

  // Top comments
  for (const c of program.comments) {
    if (c.section === 'top') lines.push(c.raw);
  }

  // Init block
  const id = program.init.identity;
  lines.push('init {');
  lines.push('  identity {');
  lines.push(`    colorspace: ${id.colorSpace};`);
  lines.push(`    fps: ${id.fps};`);
  lines.push(`    resolution: ${id.width}x${id.height};`);
  if (id.frameOffset !== 0) lines.push(`    frame_offset: ${id.frameOffset};`);
  if (id.timeOffset !== 0) lines.push(`    time_offset: ${id.timeOffset};`);
  if (id.xOffset !== 0) lines.push(`    x_offset: ${id.xOffset};`);
  if (id.yOffset !== 0) lines.push(`    y_offset: ${id.yOffset};`);
  if (id.durationExplicit) {
    lines.push(`    duration: ${id.duration};`);
  } else if (id.frameCountExplicit && id.frameCount !== null) {
    lines.push(`    frames: ${id.frameCount};`);
  } else if (program.render.mode === 'audio' || program.render.mode === 'av') {
    lines.push(`    duration: ${id.duration};`);
  }
  if (program.render.mode === 'audio' || program.render.mode === 'av') {
    lines.push(`    sample_rate: ${id.sampleRate};`);
  }
  if (id.depth !== undefined) lines.push(`    depth: ${id.depth};`);
  if (id.resX !== undefined && id.resX !== id.width) lines.push(`    res_x: ${id.resX};`);
  if (id.resY !== undefined && id.resY !== id.height) lines.push(`    res_y: ${id.resY};`);
  if (id.resZ !== undefined && id.resZ !== id.depth) lines.push(`    res_z: ${id.resZ};`);
  if (id.resT !== undefined) lines.push(`    res_t: ${id.resT};`);
  if (id.srX !== undefined) lines.push(`    sr_x: ${id.srX};`);
  if (id.srY !== undefined) lines.push(`    sr_y: ${id.srY};`);
  if (id.srZ !== undefined) lines.push(`    sr_z: ${id.srZ};`);
  if (id.srT !== undefined) lines.push(`    sr_t: ${id.srT};`);
  lines.push('  }');

  if (program.init.plugins.length > 0) {
    lines.push('');
    lines.push('  plugins {');
    for (const p of program.init.plugins) {
      lines.push(`    use ${p.module}${p.alias ? ` as ${p.alias}` : ''};`);
    }
    lines.push('  }');
  }

  if (program.init.samples.length > 0) {
    lines.push('');
    lines.push('  samples {');
    for (const s of program.init.samples) {
      lines.push(`    ${s.name} = "${s.uri.replace(/"/g, '\\"')}";`);
    }
    lines.push('  }');
  }

  const hasCustomChannels = program.init.channels.some((c) => c.isCustomName);
  if (hasCustomChannels || program.init.params.length > 0 || program.init.variables.length > 0) {
    lines.push('');
    lines.push('  define {');
    if (hasCustomChannels) {
      for (const ch of program.init.channels) {
        if (ch.isCustomName) {
          lines.push(`    ${ch.variableName} = ${ch.canonicalName};`);
        }
      }
    }
    for (const p of program.init.params) {
      const sc = formatParamScaleSyntax(p.scale);
      lines.push(`    param ${p.name} = ${p.defaultValue} in [${p.min}, ${p.max}] step ${p.step}${sc ? ` ${sc}` : ''};`);
    }
    for (const v of program.init.variables) {
      lines.push(`    ${v.name} = ${formatFbmslExpr(v.expr, false)};`);
    }
    lines.push('  }');
  }

  for (const st of program.init.states ?? []) {
    lines.push(`  state ${st.name} = ${formatFbmslExpr(st.initial, false)};`);
  }
  for (const gl of program.init.glyphs ?? []) {
    lines.push(`  glyph "${gl.char.replace(/"/g, '\\"')}" {`);
    for (const op of gl.operations) {
      if (op.kind === 'output') lines.push(`    output ${formatFbmslExpr(op.expr, false)};`);
      else lines.push(`    let ${op.target} = ${formatFbmslExpr(op.expr, false)};`);
    }
    lines.push('  }');
  }

  const toHexByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  for (const pal of program.init.palettes ?? []) {
    lines.push('');
    lines.push(`  palette ${pal.name} {`);
    for (const stop of pal.stops) {
      lines.push(`    ${stop.pos}: "#${toHexByte(stop.r)}${toHexByte(stop.g)}${toHexByte(stop.b)}";`);
    }
    lines.push('  }');
  }
  lines.push('}');
  lines.push('');

  // Dictionary block
  if (program.dictionary?.present && program.dictionary.objects.length > 0) {
    lines.push('dictionary {');
    for (const obj of program.dictionary.objects) {
      lines.push(`  object ${obj.name} {`);
      if (obj.activeStart !== undefined && obj.activeEnd !== undefined) {
        lines.push(`    active: ${obj.activeStart}..${obj.activeEnd};`);
      }
      for (const [prop, expr] of Object.entries(obj.properties)) {
        lines.push(`    ${prop}: ${formatFbmslExpr(expr, false)};`);
      }
      lines.push('  }');
    }
    lines.push('}');
    lines.push('');
  }

  // Process block
  const blockFns = program.process.functions.filter((f) => f.scope === 'block');
  lines.push('process {');
  if (blockFns.length > 0) {
    lines.push('  functions {');
    for (const fn of blockFns) {
      lines.push(`    fn ${fn.name}(${fn.params.join(', ')}) = ${formatFbmslExpr(fn.body, false)};`);
    }
    lines.push('  }');
    lines.push('');
  }

  const processLayers = program.process.layers ?? [];
  const hasExecItems = program.process.functions.some((f) => f.scope === 'inline') || program.process.operations.length > 0;
  if (hasExecItems || processLayers.length === 0) {
    lines.push('  execute {');
  }
  type Item =
    | { kind: 'fn'; order: number; fn: FbmslFunctionDecl }
    | { kind: 'op'; order: number; op: FbmslOperation };
  const items: Item[] = [
    ...program.process.functions
      .filter((f) => f.scope === 'inline')
      .map((fn) => ({ kind: 'fn' as const, order: fn.orderIndex, fn })),
    ...program.process.operations.map((op) => ({ kind: 'op' as const, order: op.orderIndex, op })),
  ].sort((a, b) => a.order - b.order);

  const formatOp = (op: FbmslOperation, indent = '    '): string[] => {
    if (op.kind === 'if' && op.branches && op.branches.length > 0) {
      const out: string[] = [];
      op.branches.forEach((br, idx) => {
        const prefix = idx === 0 ? `${indent}if ` : `${indent}} else if `;
        out.push(`${prefix}${formatFbmslExpr(br.condition, false)} {`);
        for (const inner of br.body) out.push(...formatOp(inner, indent + '  '));
      });
      if (op.elseBody && op.elseBody.length > 0) {
        out.push(`${indent}} else {`);
        for (const inner of op.elseBody) out.push(...formatOp(inner, indent + '  '));
      }
      out.push(`${indent}}`);
      return out;
    }
    if (op.kind === 'for' && op.loop) {
      const out: string[] = [];
      if (op.loop.isCountLoop) {
        out.push(`${indent}repeat(${formatFbmslExpr(op.loop.end, false)}) {`);
      } else {
        const stepPart = op.loop.step ? ` step ${formatFbmslExpr(op.loop.step, false)}` : '';
        out.push(
          `${indent}for ${op.loop.varName} = ${formatFbmslExpr(op.loop.start, false)} to ${formatFbmslExpr(op.loop.end, false)}${stepPart} {`
        );
      }
      for (const inner of op.body ?? []) out.push(...formatOp(inner, indent + '  '));
      out.push(`${indent}}`);
      return out;
    }
    if (op.kind === 'break') return [`${indent}break;`];
    if (op.kind === 'continue') return [`${indent}continue;`];
    const coordStr = op.coords.length > 0 ? `(${op.coords.join(', ')})` : '';
    if (op.kind === 'output') {
      return [`${indent}output ${formatFbmslExpr(op.expr, false)};`];
    }
    if (op.kind === 'mask') {
      return [`${indent}mask ${op.target} = ${formatFbmslExpr(op.expr, false)};`];
    }
    if (op.kind === 'kernel') {
      return [`${indent}kernel ${op.target} = ${formatFbmslExpr(op.expr, false)};`];
    }
    if (op.kind === 'next') {
      return [`${indent}next ${op.target} = ${formatFbmslExpr(op.expr, false)};`];
    }
    if (op.kind === 'variable') {
      return [`${indent}let ${op.target} = ${formatFbmslExpr(op.expr, false)};`];
    }
    return [`${indent}${op.target}${coordStr} = ${formatFbmslExpr(op.expr, false)};`];
  };

  if (hasExecItems || processLayers.length === 0) {
    for (const item of items) {
      if (item.kind === 'fn') {
        lines.push(`    fn ${item.fn.name}(${item.fn.params.join(', ')}) = ${formatFbmslExpr(item.fn.body, false)};`);
      } else {
        lines.push(...formatOp(item.op, '    '));
      }
    }
    lines.push('  }');
  }
  for (const lyr of processLayers) {
    lines.push('');
    const mods: string[] = [];
    if (lyr.isMask) {
      mods.push('mask');
    } else if (lyr.blend && lyr.blend !== 'normal') {
      mods.push(`blend: ${lyr.blend}`);
    }
    if (lyr.opacity) mods.push(`opacity: ${formatFbmslExpr(lyr.opacity, false)}`);
    if (lyr.maskExpr) mods.push(`mask: ${formatFbmslExpr(lyr.maskExpr, false)}`);
    if (lyr.resX !== undefined && lyr.resY !== undefined) mods.push(`res: ${lyr.resX}x${lyr.resY}`);
    if (lyr.enabled === false) mods.push('enabled: false');
    if (lyr.audio === false) mods.push('audio: false');
    const hdr = mods.length > 0 ? `layer ${lyr.name} ${mods.join(' ')} {` : `layer ${lyr.name} {`;
    lines.push(`  ${hdr}`);
    for (const op of lyr.operations) {
      lines.push(...formatOp(op, '    '));
    }
    lines.push('  }');
  }
  for (const buf of program.process.buffers ?? []) {
    lines.push('');
    lines.push(`  buffer ${buf.name} {`);
    for (const op of buf.operations) {
      lines.push(...formatOp(op, '    '));
    }
    lines.push('  }');
  }
  lines.push('}');
  lines.push('');

  // Post block
  if (program.post?.present && program.post.items.length > 0) {
    const emitPostItem = (item: FbmslPostStage, indent: string) => {
      if (item.kind === 'mask' && item.mask) {
        lines.push(`${indent}mask ${item.mask.name} = ${formatFbmslExpr(item.mask.expr, false)};`);
      } else if (item.kind === 'kernel' && item.kernel) {
        lines.push(`${indent}kernel ${item.kernel.name} = ${formatFbmslExpr(item.kernel.expr, false)};`);
      } else if (item.kind === 'op' && item.op) {
        lines.push(...formatOp(item.op, indent));
      } else if (item.kind === 'layer') {
        lines.push(`${indent}layer ${item.name ?? 'all'} {`);
        for (const sub of item.items ?? []) emitPostItem(sub, indent + '  ');
        lines.push(`${indent}}`);
      } else if (item.kind === 'stage') {
        const mods: string[] = [];
        if (item.maskExpr) mods.push(`mask ${formatFbmslExpr(item.maskExpr, false)}`);
        if (item.channels && item.channels.length > 0) mods.push(`channels ${item.channels.join(', ')}`);
        if (item.targetLayers && item.targetLayers.length > 0) {
          mods.push(`${item.targetLayers.length > 1 ? 'layers' : 'layer'} ${item.targetLayers.join(', ')}`);
        }
        if (item.maskMode === 'isolate') mods.push('isolate');
        const header = mods.length > 0 ? `stage ${item.name} ${mods.join(' ')} {` : `stage ${item.name} {`;
        lines.push(`${indent}${header}`);
        for (const sop of item.operations ?? []) {
          lines.push(...formatOp(sop, indent + '  '));
        }
        lines.push(`${indent}}`);
      }
    };
    lines.push('post {');
    for (const item of program.post.items) {
      emitPostItem(item, '  ');
    }
    lines.push('}');
    lines.push('');
  }

  // Render block
  const r = program.render;
  lines.push('render {');
  lines.push(`  mode: ${r.mode};`);
  if (r.formatExplicit || r.format !== 'canvas') lines.push(`  format: ${r.format};`);
  if (r.filename) lines.push(`  name: "${r.filename.replace(/"/g, '\\"')}";`);
  if (r.location) lines.push(`  location: "${r.location.replace(/"/g, '\\"')}";`);
  if (r.codec) lines.push(`  codec: ${r.codec};`);
  if (r.quality !== undefined) lines.push(`  quality: ${r.quality};`);
  if (r.mp3Bitrate !== undefined) lines.push(`  bitrate: ${r.mp3Bitrate};`);
  if (r.supersample !== undefined) lines.push(`  supersample: ${r.supersample};`);
  if (r.scaleFilter) lines.push(`  scale: ${r.scaleFilter};`);
  if (r.background) lines.push(`  bg: ${r.background.startsWith('#') ? r.background : `"${r.background.replace(/"/g, '\\"')}"`};`);
  if (r.includeAudio !== undefined) lines.push(`  audio: ${r.includeAudio};`);
  if (r.postMode) lines.push(`  post: ${r.postMode};`);
  if (r.applyAudioPost !== undefined) lines.push(`  audio_post: ${r.applyAudioPost};`);
  if (r.rangeStart !== undefined || r.rangeEnd !== undefined) {
    lines.push(`  range: ${r.rangeStart ?? 0}..${r.rangeEnd ?? program.init.identity.duration};`);
  }
  if (r.hardwareAcceleration) lines.push(`  hw: ${r.hardwareAcceleration};`);
  if (r.spriteFrames !== undefined) lines.push(`  sprite_frames: ${r.spriteFrames};`);
  if (r.disp && r.disp.length > 0) lines.push(`  disp: ${r.disp.join(' ')};`);
  if (r.gamma !== 1.0) lines.push(`  gamma: ${r.gamma};`);
  if (r.exposure !== 1.0) lines.push(`  exposure: ${r.exposure};`);
  if (r.fastMath) lines.push(`  fast_math: true;`);
  lines.push(`  clamp: ${r.clampOutput};`);
  lines.push('}');

  return lines.join('\n');
}
