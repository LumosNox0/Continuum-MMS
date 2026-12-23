import { LanguagePackManifest, LanguagePackModule } from '../core/packRegistry';
import { parseMsls, serializeMsls } from './msls';

export const MSLS_PACK_MANIFEST: LanguagePackManifest = {
  id: 'msls',
  name: 'MSLS Standard Language Pack',
  extension: '.msls',
  version: '1.0.0',
  description: 'Modular block-structured FBMSL Standard (.msls) parser and serializer.',
  entry: './pack.mjs',
  cliEntry: './cli.mjs',
};

export const mslsLanguagePack: LanguagePackModule = {
  manifest: MSLS_PACK_MANIFEST,
  parse: (source) => parseMsls(source),
  serialize: (program) => serializeMsls(program),
};

export { parseMsls, serializeMsls };
export default mslsLanguagePack;
