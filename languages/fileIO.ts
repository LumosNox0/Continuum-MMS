import { parseMslc } from './mslc/mslc';
import { parseMsls } from './msls/msls';
import { FbmslDiagnostic, FbmslParseResult, FbmslVariant } from './core/types';

export interface ImportedFbmslFile {
  filename: string;
  variant: FbmslVariant;
  rawSource: string;
  parseResult: FbmslParseResult;
  diagnostics: FbmslDiagnostic[];
}

export interface NativeExportPayload {
  filename: string;
  content: string;
  mime: string;
}

export function detectVariantFromFilename(filename: string): FbmslVariant | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.msls')) return 'msls';
  if (lower.endsWith('.mslc')) return 'mslc';
  return null;
}

/**
 * Strictly dispatches file content through the parser pipeline matching its native extension:
 *   .msls -> parseMsls
 *   .mslc -> parseMslc
 * Preserves exact raw source (including comments and formatting) even if invalid.
 */
export function importFbmslSource(filename: string, rawSource: string): ImportedFbmslFile {
  const extVariant = detectVariantFromFilename(filename);
  const diagnostics: FbmslDiagnostic[] = [];

  if (!extVariant) {
    diagnostics.push({
      severity: 'error',
      code: 'FBMSL_INVALID_EXTENSION',
      message: `Unsupported file extension for '${filename}'. Expected '.msls' or '.mslc'.`,
      line: 1,
      column: 1,
      variant: 'fbmsl',
      stage: 'io',
    });
    return {
      filename,
      variant: 'msls',
      rawSource,
      parseResult: { variant: 'msls', program: null, diagnostics, rawSource },
      diagnostics,
    };
  }

  const parseResult = extVariant === 'msls' ? parseMsls(rawSource) : parseMslc(rawSource);
  return {
    filename,
    variant: extVariant,
    rawSource,
    parseResult,
    diagnostics: [...diagnostics, ...parseResult.diagnostics],
  };
}

export function buildExportFilename(baseName: string, variant: FbmslVariant): string {
  const clean = baseName
    .trim()
    .replace(/\.(msls|mslc)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${clean || 'untitled'}.${variant}`;
}

/**
 * Pure, platform-agnostic builder for saving native .msls / .mslc source files.
 * Keeps the FBMSL language core free of browser DOM dependencies.
 */
export function buildNativeExportPayload(
  baseName: string,
  variant: FbmslVariant,
  rawSource: string
): NativeExportPayload {
  return {
    filename: buildExportFilename(baseName, variant),
    content: rawSource,
    mime: 'text/plain;charset=utf-8',
  };
}
