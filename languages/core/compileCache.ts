import { lowerDictionaryAndLayers } from './layersDict';
import { optimizeFbmslProgram, type OptimizedProgramResult } from './optimizer';
import type { FbmslProgram } from './types';

interface CachedCompileEntry {
  lowered: FbmslProgram;
  optimized: OptimizedProgramResult | null;
}

const programCache = new WeakMap<FbmslProgram, CachedCompileEntry>();

/**
 * Returns the lowered AST for `inputProgram`, memoized by object identity via WeakMap.
 * Callers must treat the returned AST as immutable.
 */
export function getLoweredProgram(inputProgram: FbmslProgram): FbmslProgram {
  let entry = programCache.get(inputProgram);
  if (!entry) {
    entry = { lowered: lowerDictionaryAndLayers(inputProgram), optimized: null };
    programCache.set(inputProgram, entry);
  }
  return entry.lowered;
}

/**
 * Returns both the lowered AST and its optimized IR result for `inputProgram`,
 * memoized by object identity so CPU executor compilation and GLSL shader compilation
 * never run `lowerDictionaryAndLayers` or `optimizeFbmslProgram` twice on the same AST.
 * Callers must treat both returned programs as immutable.
 */
export function getLoweredAndOptimized(
  inputProgram: FbmslProgram
): { lowered: FbmslProgram; optimized: OptimizedProgramResult } {
  let entry = programCache.get(inputProgram);
  if (!entry) {
    entry = { lowered: lowerDictionaryAndLayers(inputProgram), optimized: null };
    programCache.set(inputProgram, entry);
  }
  if (!entry.optimized) {
    entry.optimized = optimizeFbmslProgram(entry.lowered);
  }
  return { lowered: entry.lowered, optimized: entry.optimized };
}
