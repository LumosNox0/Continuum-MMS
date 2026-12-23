#!/usr/bin/env node
/**
 * Compiles standalone runtime language packs for MSLS and MSLC.
 * Outputs:
 *   dist-packs/languages/msls/{pack.mjs, cli.mjs, pack.json}
 *   dist-packs/languages/mslc/{pack.mjs, cli.mjs, pack.json}
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT_ROOT = path.join(ROOT_DIR, 'dist-packs', 'languages');

const PACKS = [
  {
    id: 'msls',
    name: 'MSLS Standard Language Pack',
    extension: '.msls',
    version: '1.0.0',
    description: 'Modular block-structured FBMSL Standard (.msls) parser, serializer, and CLI.',
    packEntry: path.join(ROOT_DIR, 'languages', 'msls', 'pack.ts'),
    cliEntry: path.join(ROOT_DIR, 'languages', 'msls', 'cli.ts'),
  },
  {
    id: 'mslc',
    name: 'MSLC Compact Language Pack',
    extension: '.mslc',
    version: '1.0.0',
    description: 'Compact paragraph-ordered FBMSL Compact (.mslc) parser, serializer, and CLI.',
    packEntry: path.join(ROOT_DIR, 'languages', 'mslc', 'pack.ts'),
    cliEntry: path.join(ROOT_DIR, 'languages', 'mslc', 'cli.ts'),
  },
];

async function main() {
  fs.rmSync(OUT_ROOT, { recursive: true, force: true });

  for (const pack of PACKS) {
    const outDir = path.join(OUT_ROOT, pack.id);
    fs.mkdirSync(outDir, { recursive: true });

    // Browser + runtime ES module pack loaded dynamically by the IDE
    await build({
      entryPoints: [pack.packEntry],
      outfile: path.join(outDir, 'pack.mjs'),
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'es2022',
      minify: true,
      sourcemap: false,
      logLevel: 'warning',
    });

    // Standalone Node.js CLI pack
    await build({
      entryPoints: [pack.cliEntry],
      outfile: path.join(outDir, 'cli.mjs'),
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
      minify: false,
      sourcemap: false,
      logLevel: 'warning',
    });

    const manifest = {
      id: pack.id,
      name: pack.name,
      extension: pack.extension,
      version: pack.version,
      description: pack.description,
      entry: './pack.mjs',
      cliEntry: './cli.mjs',
    };
    fs.writeFileSync(path.join(outDir, 'pack.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    const packBytes = fs.statSync(path.join(outDir, 'pack.mjs')).size;
    const cliBytes = fs.statSync(path.join(outDir, 'cli.mjs')).size;
    console.log(
      `Built ${pack.id} pack: pack.mjs (${(packBytes / 1024).toFixed(1)} KB), cli.mjs (${(cliBytes / 1024).toFixed(1)} KB)`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
