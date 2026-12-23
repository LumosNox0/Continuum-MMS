import { createFbmslExecutor } from './core/executor';
import {
  CompiledExecutor,
  FbmslDiagnostic,
  FbmslParseResult,
  FbmslVariant,
  OptimizationStats,
} from './core/types';
import { LanguagePackModule } from './core/packRegistry';
import { parseMslc, serializeMslc } from './mslc/mslc';
import { parseMsls, serializeMsls } from './msls/msls';

export interface FbmslCompileResult {
  variant: FbmslVariant;
  success: boolean;
  parseResult: FbmslParseResult;
  executor: CompiledExecutor | null;
  optimization: OptimizationStats | null;
  diagnostics: FbmslDiagnostic[];
  compileMs: number;
}

/**
 * Compiles FBMSL source using a specific runtime language pack module.
 * Used by the IDE when packs are dynamically detected and loaded at runtime.
 */
export function compileWithPack(
  source: string,
  pack: LanguagePackModule
): FbmslCompileResult {
  const t0 = performance.now();
  const parseResult = pack.parse(source);
  const hasErrors = parseResult.diagnostics.some((d) => d.severity === 'error');
  const executor =
    parseResult.program && !hasErrors ? createFbmslExecutor(parseResult.program) : null;

  return {
    variant: pack.manifest.id,
    success: Boolean(parseResult.program) && !hasErrors,
    parseResult,
    executor,
    optimization: executor?.optimization ?? null,
    diagnostics: parseResult.diagnostics,
    compileMs: performance.now() - t0,
  };
}

/**
 * Compiles FBMSL source using the explicit language variant pipeline.
 * Never conflates MSLS and MSLC syntax parsers.
 */
export function compileFbmsl(source: string, variant: FbmslVariant): FbmslCompileResult {
  const t0 = performance.now();
  const parseResult = variant === 'msls' ? parseMsls(source) : parseMslc(source);
  const hasErrors = parseResult.diagnostics.some((d) => d.severity === 'error');
  const executor =
    parseResult.program && !hasErrors ? createFbmslExecutor(parseResult.program) : null;

  return {
    variant,
    success: Boolean(parseResult.program) && !hasErrors,
    parseResult,
    executor,
    optimization: executor?.optimization ?? null,
    diagnostics: parseResult.diagnostics,
    compileMs: performance.now() - t0,
  };
}

export { parseMsls, serializeMsls, parseMslc, serializeMslc, createFbmslExecutor };
export * from './core';
export * from './convert';
export * from './fileIO';
