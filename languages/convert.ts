import { parseMslc, serializeMslc } from './mslc/mslc';
import { parseMsls, serializeMsls } from './msls/msls';
import { LanguagePackModule } from './core/packRegistry';
import { FbmslDiagnostic, FbmslParseResult, FbmslProgram, FbmslVariant } from './core/types';

export interface ConversionResult {
  success: boolean;
  from: FbmslVariant;
  to: FbmslVariant;
  output: string | null;
  diagnostics: FbmslDiagnostic[];
}

function runConversion(
  source: string,
  from: FbmslVariant,
  to: FbmslVariant,
  parseFn: (src: string) => FbmslParseResult,
  serializeFn: (prog: FbmslProgram) => string
): ConversionResult {
  const parsed = parseFn(source);
  const diagnostics: FbmslDiagnostic[] = [...parsed.diagnostics];

  if (!parsed.program || diagnostics.some((d) => d.severity === 'error')) {
    return { success: false, from, to, output: null, diagnostics };
  }

  if (from === to) {
    return { success: true, from, to, output: source, diagnostics };
  }

  const prog = parsed.program;

  // Report explicit fidelity limitations instead of silently discarding
  if (prog.comments.length > 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'CONVERT_COMMENTS_LOSSY',
      message: `${prog.comments.length} comment(s) exist in the source. Cross-format conversion emits canonical syntax and does not preserve exact inline comment positions.`,
      line: 1,
      column: 1,
      variant: to,
      stage: 'convert',
    });
  }

  if (prog.preservedUnknown.length > 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'CONVERT_UNKNOWN_CONSTRUCTS',
      message: `${prog.preservedUnknown.length} unrecognized directive(s) cannot be converted losslessly: ${prog.preservedUnknown
        .map((u) => u.raw)
        .join(', ')}.`,
      line: prog.preservedUnknown[0].span.line,
      column: prog.preservedUnknown[0].span.column,
      variant: to,
      stage: 'convert',
    });
  }

  if (from === 'msls' && to === 'mslc') {
    const hoistedFns = prog.process.functions.filter((f) => f.scope === 'block');
    if (hoistedFns.length > 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'CONVERT_FN_HOISTING',
        message: `${hoistedFns.length} hoisted function(s) from the MSLS 'functions' sub-block were flattened to the top of the @process paragraph in MSLC.`,
        line: hoistedFns[0].span.line,
        column: hoistedFns[0].span.column,
        variant: 'mslc',
        stage: 'convert',
      });
    }
    if (Object.keys(prog.init.identity.extra).length > 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'CONVERT_EXTRA_IDENTITY',
        message: `Custom identity metadata (${Object.keys(prog.init.identity.extra).join(', ')}) has no direct compact MSLC shorthand.`,
        line: 1,
        column: 1,
        variant: 'mslc',
        stage: 'convert',
      });
    }
  }

  const output = serializeFn(prog);
  return { success: true, from, to, output, diagnostics };
}

/**
 * Runtime pack-aware conversion between installed language packs.
 */
export function convertWithPacks(
  source: string,
  fromPack: LanguagePackModule,
  toPack: LanguagePackModule
): ConversionResult {
  return runConversion(
    source,
    fromPack.manifest.id,
    toPack.manifest.id,
    fromPack.parse,
    toPack.serialize
  );
}

/**
 * Explicit cross-format conversion between MSLS (.msls) and MSLC (.mslc).
 * Never runs silently. Reports fidelity limitations when constructs cannot be
 * represented identically in the target variant.
 */
export function convertFbmsl(
  source: string,
  from: FbmslVariant,
  to: FbmslVariant
): ConversionResult {
  return runConversion(
    source,
    from,
    to,
    from === 'msls' ? parseMsls : parseMslc,
    to === 'msls' ? serializeMsls : serializeMslc
  );
}
