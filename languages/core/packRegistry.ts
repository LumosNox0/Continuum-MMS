import { FbmslParseResult, FbmslProgram, FbmslVariant } from './types';

export interface LanguagePackManifest {
  id: FbmslVariant;
  name: string;
  extension: `.${FbmslVariant}`;
  version: string;
  description: string;
  entry: string;
  cliEntry?: string;
}

export interface LanguagePackModule {
  manifest: LanguagePackManifest;
  parse: (source: string) => FbmslParseResult;
  serialize: (program: FbmslProgram) => string;
}

export type PackLoadStatus = 'loading' | 'installed' | 'missing' | 'error';

export interface RuntimePackDescriptor {
  id: FbmslVariant;
  installed: boolean;
  manifest?: LanguagePackManifest;
  moduleUrl?: string;
  error?: string;
}

export interface RuntimeCapabilities {
  mode: 'dev' | 'desktop-hosted' | 'web-bundle';
  packs: Record<FbmslVariant, RuntimePackDescriptor>;
  samplesAvailable: boolean;
}

/**
 * Pure, DOM-free registry holding dynamically loaded language packs.
 * Ensures the IDE never hard-couples to MSLS or MSLC when one is omitted at install time.
 */
export class LanguagePackRegistry {
  private readonly packs = new Map<FbmslVariant, LanguagePackModule>();

  register(pack: LanguagePackModule): void {
    this.packs.set(pack.manifest.id, pack);
  }

  unregister(id: FbmslVariant): void {
    this.packs.delete(id);
  }

  has(id: FbmslVariant): boolean {
    return this.packs.has(id);
  }

  get(id: FbmslVariant): LanguagePackModule | undefined {
    return this.packs.get(id);
  }

  list(): LanguagePackModule[] {
    return Array.from(this.packs.values());
  }

  listInstalledIds(): FbmslVariant[] {
    return Array.from(this.packs.keys());
  }

  createUnavailableParseResult(id: FbmslVariant, source: string): FbmslParseResult {
    return {
      variant: id,
      program: null,
      rawSource: source,
      diagnostics: [
        {
          severity: 'error',
          code: 'FBMSL_PACK_NOT_INSTALLED',
          message: `${id.toUpperCase()} language pack is not installed. Re-run Setup and enable the ${id.toUpperCase()} Language Pack feature to compile .${id} files.`,
          line: 1,
          column: 1,
          variant: id,
          stage: 'io',
        },
      ],
    };
  }
}

export function createDefaultLanguagePackRegistry(): LanguagePackRegistry {
  return new LanguagePackRegistry();
}
