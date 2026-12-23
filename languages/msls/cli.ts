#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createFbmslExecutor } from '../core/executor';
import { optimizeFbmslProgram } from '../core/optimizer';
import { compileFbmslToGlsl } from '../core/glslCompiler';
import { parseMsls, serializeMsls } from './msls';
import { MSLS_PACK_MANIFEST } from './pack';

function printHelp(): void {
  console.log(`${MSLS_PACK_MANIFEST.name} v${MSLS_PACK_MANIFEST.version}
Usage:
  node cli.mjs <check|ast|format|glsl> <file.msls>

Commands:
  check   Parse, validate, and optimize an .msls source file
  ast     Output parsed program JSON
  format  Serialize canonical .msls source to stdout
  glsl    Compile visual/av program to GLSL ES 3.00 fragment shader
`);
}

function main(): void {
  const [command, fileArg] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h' || !fileArg) {
    printHelp();
    process.exit(command === '--help' || command === '-h' ? 0 : 1);
  }

  const fullPath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(fullPath)) {
    console.error(`File not found: ${fullPath}`);
    process.exit(1);
  }

  const source = fs.readFileSync(fullPath, 'utf8');
  const parsed = parseMsls(source);
  const errors = parsed.diagnostics.filter((d) => d.severity === 'error');

  if (command === 'ast') {
    console.log(JSON.stringify(parsed, null, 2));
    process.exit(errors.length > 0 ? 1 : 0);
  }

  const program = parsed.program;
  if (errors.length > 0 || !program) {
    for (const d of parsed.diagnostics) {
      console.error(`[${d.severity}] ${d.code} (${d.line}:${d.column}): ${d.message}`);
    }
    process.exit(1);
  }

  if (command === 'format') {
    process.stdout.write(serializeMsls(program));
    return;
  }

  if (command === 'glsl') {
    const glsl = compileFbmslToGlsl(program);
    if (!glsl.success || !glsl.fragmentShader) {
      console.error(glsl.error ?? 'GLSL compilation failed.');
      process.exit(1);
    }
    process.stdout.write(glsl.fragmentShader);
    return;
  }

  if (command === 'check') {
    const opt = optimizeFbmslProgram(program);
    const exec = createFbmslExecutor(program);
    console.log(
      JSON.stringify(
        {
          pack: MSLS_PACK_MANIFEST.id,
          program: exec.program.name,
          domain: exec.program.domain,
          diagnostics: parsed.diagnostics,
          optimization: opt.stats,
        },
        null,
        2
      )
    );
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

main();
