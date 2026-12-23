import { LanguagePackManifest, LanguagePackModule } from '../core/packRegistry';
import { parseMslc, serializeMslc } from './mslc';

export const MSLC_PACK_MANIFEST: LanguagePackManifest = {
  id: 'mslc',
  name: 'MSLC Compact Language Pack',
  extension: '.mslc',
  version: '1.0.0',
  description: 'Compact paragraph-ordered FBMSL Compact (.mslc) parser and serializer.',
  entry: './pack.mjs',
  cliEntry: './cli.mjs',
};

export const mslcLanguagePack: LanguagePackModule = {
  manifest: MSLC_PACK_MANIFEST,
  parse: (source) => parseMslc(source),
  serialize: (program) => serializeMslc(program),
};

export { parseMslc, serializeMslc };
export default mslcLanguagePack;
