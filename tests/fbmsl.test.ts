import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildExportFilename,
  compileFbmsl,
  compileFbmslToGlsl,
  convertFbmsl,
  createFbmslExecutor,
  defaultColorSpaceRegistry,
  extractTimelineCuts,
  importFbmslSource,
  isFbmslProgramStatic,
  parseMslc,
  parseMsls,
  serializeMslc,
  serializeMsls,
  createDefaultLanguagePackRegistry,
  kBox,
  kGauss,
  kGauss2D,
  kMotion,
  kSobelX,
  kSobelY,
  kSharpen,
  sumArray,
  meanArray,
  dotArrays,
  transposeArray,
  outerArray,
  normalizeArray,
  makeArray1D,
  makeArray2D,
  buildAsciiAtlas,
  sampleAsciiCoverage,
  classifyPostBlock,
  convolveRgbaBuffer,
  analyzeDeterminismAndCost,
  applySeamCrossfade,
  findZeroCrossingOffset,
  splitThreeBands,
  programUsesStereoPost,
} from '../languages/index.ts';
import { mslsLanguagePack } from '../languages/msls/pack.ts';
import { mslcLanguagePack } from '../languages/mslc/pack.ts';
import { PRESET_PROGRAMS } from '../ide/src/data/presets.ts';
import { SAMPLE_CATEGORIES, defaultSampleLibrary } from '../ide/src/library/samples.ts';
import { encodeCurveSvg, encodeMp3, encodeWav16Bit } from '../ide/src/engine/mediaExport.ts';
import {
  EMMET_CATALOG,
  expandEmmetAbbreviation,
  getEmmetSuggestions,
  getEmmetTokenBeforeCaret,
} from '../ide/src/editor/emmet.ts';
import {
  createDirectoryInDirectory,
  filterFolderEntries,
  isFbmslFilename,
  joinRelativePath,
  moveEntryInDirectory,
  readDirectoryTree,
  readFileFromDirectory,
  removeEntryFromDirectory,
  renameEntryInDirectory,
  sortFolderEntries,
  splitParentAndName,
  syncWorkspaceToDirectory,
  writeFileToDirectory,
} from '../ide/src/platform/folderAccess.ts';
import {
  canMoveNode,
  computeWorkspaceFilter,
  deleteFolderCascade,
  generateUniqueCopyFilename,
  getFileRelativePath,
  getFolderRelativePath,
  migrateWorkspaceStorage,
  validateNodeName,
  WorkspaceFolder,
} from '../ide/src/workspace/tree.ts';
import {
  DEFAULT_PREFERENCES,
  MONO_FONT_OPTIONS,
  sanitizePreferences,
  THEME_CATEGORIES,
  THEME_PRESETS,
  UI_FONT_OPTIONS,
} from '../ide/src/platform/preferences.ts';

test('1. Implicit RGB initialisation when init block is omitted', () => {
  const src = `
process {
  execute {
    R(x, y, t) = 0.25;
    G(x, y, t) = 0.5;
    B(x, y, t) = 0.75;
  }
}`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const prog = res.parseResult.program!;
  assert.equal(prog.init.present, false);
  assert.equal(prog.init.identity.colorSpace, 'RGB');
  assert.deepEqual(
    prog.init.channels.map((c) => c.variableName),
    ['R', 'G', 'B']
  );
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.25) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.5) < 1e-6);
  assert.ok(Math.abs(out[2] - 0.75) < 1e-6);
});

test('2. Explicit colour space selection uses canonical default channel names', () => {
  const mslsHsv = `
program HsvDefault
init {
  identity {
    colorspace: HSV;
    fps: 30;
    resolution: 128x128;
  }
}
process {
  execute {
    H = 0.0;
    S = 1.0;
    V = 1.0;
  }
}`;
  const res = compileFbmsl(mslsHsv, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.parseResult.program!.init.identity.colorSpace, 'HSV');
  assert.deepEqual(
    res.parseResult.program!.init.channels.map((c) => c.variableName),
    ['H', 'S', 'V']
  );
  // HSV(0, 1, 1) -> pure red (1, 0, 0)
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 1.0) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.0) < 1e-6);
  assert.ok(Math.abs(out[2] - 0.0) < 1e-6);
});

test('3. Custom channel naming overrides defaults while preserving colour space identity', () => {
  const src = `
program CustomYuv
init {
  identity {
    colorspace: YUV;
  }
  define {
    luma = Y;
    chroma_u = U;
    chroma_v = V;
  }
}
process {
  execute {
    luma = 0.6;
    chroma_u = 0.0;
    chroma_v = 0.0;
  }
}`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const channels = res.parseResult.program!.init.channels;
  assert.equal(res.parseResult.program!.init.identity.colorSpace, 'YUV');
  assert.deepEqual(
    channels.map((c) => ({ slot: c.slot, canonical: c.canonicalName, var: c.variableName, custom: c.isCustomName })),
    [
      { slot: 0, canonical: 'Y', var: 'luma', custom: true },
      { slot: 1, canonical: 'U', var: 'chroma_u', custom: true },
      { slot: 2, canonical: 'V', var: 'chroma_v', custom: true },
    ]
  );
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.6) < 1e-6);
  assert.ok(Math.abs(out[2] - 0.6) < 1e-6);
});

test('4. MSLS modular init/process/render blocks with plugins and offsets', () => {
  const src = `
program FullMsls "Full Test"
init {
  identity {
    colorspace: RGBA;
    fps: 48;
    resolution: 320x240;
    frame_offset: 10;
    time_offset: 1.5;
    x_offset: 0.25;
    y_offset: -0.5;
  }
  plugins {
    use math.noise as noise;
  }
  define {
    param gain = 1.0 in [0.1, 2.0] step 0.1;
  }
}
process {
  functions {
    fn boost(v) = v * gain;
  }
  execute {
    R = clamp(boost(x), 0.0, 1.0);
    G = clamp(boost(u), 0.0, 1.0);
    B = clamp(boost(v), 0.0, 1.0);
    A = 1.0;
  }
}
render {
  mode: visual;
  format: png;
  gamma: 1.0;
  clamp: true;
}`;
  const res = parseMsls(src);
  assert.equal(res.diagnostics.filter((d) => d.severity === 'error').length, 0);
  const p = res.program!;
  assert.equal(p.init.identity.fps, 48);
  assert.equal(p.init.identity.width, 320);
  assert.equal(p.init.identity.height, 240);
  assert.equal(p.init.identity.frameOffset, 10);
  assert.equal(p.init.identity.xOffset, 0.25);
  assert.equal(p.init.plugins.length, 1);
  assert.equal(p.init.plugins[0].module, 'math.noise');
  assert.equal(p.init.plugins[0].alias, 'noise');
  assert.equal(p.render.format, 'png');
});

test('5. MSLC strict paragraph ordering rejects out-of-order and MSLS block syntax', () => {
  const validMslc = `@init
cs=RGB fps=60 res=128x128

@process
R=0.5
G=0.5
B=0.5

@render
out=visual fmt=png`;
  const ok = parseMslc(validMslc);
  assert.equal(ok.diagnostics.filter((d) => d.severity === 'error').length, 0);

  const badOrder = `@process
R=0.5

@init
cs=RGB

@render
out=visual`;
  const badRes = parseMslc(badOrder);
  assert.ok(badRes.diagnostics.some((d) => d.code === 'MSLC_PARAGRAPH_ORDER'));

  const dupStage = `@init
cs=RGB

@process
R=0.5

@process
G=0.5`;
  const dupRes = parseMslc(dupStage);
  assert.ok(dupRes.diagnostics.some((d) => d.code === 'MSLC_DUPLICATE_PARAGRAPH'));

  const mslsInMslc = `init { identity { colorspace: RGB; } }`;
  const mixRes = parseMslc(mslsInMslc);
  assert.ok(mixRes.diagnostics.some((d) => d.code === 'MSLC_MSLS_BLOCK_SYNTAX'));
});

test('6. Function hoisting in functions block vs strict ordering for inline functions', () => {
  const hoistedOk = `
process {
  functions {
    fn first(a) = second(a) + 0.1;
    fn second(b) = b * 2.0;
  }
  execute {
    R = first(0.2);
    G = 0.0;
    B = 0.0;
  }
}`;
  const r1 = compileFbmsl(hoistedOk, 'msls');
  assert.equal(r1.success, true, JSON.stringify(r1.diagnostics));
  const out = new Float64Array(3);
  r1.executor!.evaluateField(0, 0, 0, 0, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);

  const inlineTooEarly = `
process {
  execute {
    R = late(0.2);
    fn late(b) = b * 2.0;
    G = 0.0;
    B = 0.0;
  }
}`;
  const r2 = compileFbmsl(inlineTooEarly, 'msls');
  assert.equal(r2.success, false);
  assert.ok(r2.diagnostics.some((d) => d.code === 'FBMSL_INLINE_FN_ORDER'));
});

test('7. Ordered expression composition preserves strict sequential evaluation order', () => {
  // Seed: 0.2, then + 0.3 -> 0.5, then * 1.5 -> 0.75 (NOT 0.2 + 0.3 * 1.5 = 0.65!)
  const src = `
process {
  execute {
    R(x, y, t) = { x, y, t;
      0.2;
      + 0.3;
      * 1.5
    };
    G = 0.0;
    B = 0.0;
  }
}`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0, 0, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.75) < 1e-6, `Expected 0.75, got ${out[0]}`);

  // Also test ** exponentiation inside composition
  const powSrc = `
process {
  execute {
    R(x, y, t) = { x, y, t;
      0.5;
      ** 2;
      + 0.1
    };
    G = 0.0;
    B = 0.0;
  }
}`;
  const powRes = compileFbmsl(powSrc, 'msls');
  assert.equal(powRes.success, true, JSON.stringify(powRes.diagnostics));
  powRes.executor!.evaluateField(0, 0, 0, 0, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.35) < 1e-6, `Expected 0.35, got ${out[0]}`);
});

test('8. Dependency classification detects spatial, temporal, and multi-channel ops', () => {
  const src = `
init { identity { duration: 2.0; } }
process {
  execute {
    R(x, y, t) = 0.5 + 0.5 * sin(x + t);
    G(x, y, t) = sample(R, 1, 0);
    B(x, y, t) = prev(B) * 0.5 + R * 0.5;
  }
}`;
  const res = parseMsls(src);
  assert.equal(res.diagnostics.filter((d) => d.severity === 'error').length, 0);
  const ops = res.program!.process.operations;
  assert.ok(ops[0].dependencies.includes('channel-wide'));
  assert.ok(ops[0].dependencies.includes('temporal'));
  assert.ok(ops[1].dependencies.includes('spatial'));
  assert.ok(ops[1].dependencies.includes('multi-channel'));
  assert.equal(ops[1].executionStrategy, 'stencil-spatial');
  assert.equal(ops[2].executionStrategy, 'history-temporal');
});

test('9. Comments are captured cleanly and do not affect evaluation', () => {
  const src = `// Top comment
@init
;; Double semicolon comment in MSLC
cs=RGB
/* Block comment
   spanning lines */
@process
R=0.4 // trailing comment
G=0.6
B=0.8`;
  const res = compileFbmsl(src, 'mslc');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.parseResult.program!.comments.length, 4);
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0, 0, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.4) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.6) < 1e-6);
  assert.ok(Math.abs(out[2] - 0.8) < 1e-6);
});

test('10. Native import/export routing, round-trips, and explicit conversion warnings', () => {
  const mslsSrc = `// Preserved comment
program RoundTrip
init {
  identity {
    colorspace: HSV;
    fps: 60;
    resolution: 256x256;
  }
}
process {
  functions {
    fn half(v) = v * 0.5;
  }
  execute {
    H = half(u);
    S = 0.8;
    V = 0.9;
  }
}`;
  const imp = importFbmslSource('test.msls', mslsSrc);
  assert.equal(imp.variant, 'msls');
  assert.equal(imp.rawSource, mslsSrc);
  assert.equal(imp.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.equal(buildExportFilename('My Scene', 'msls'), 'my-scene.msls');
  assert.equal(buildExportFilename('My Scene.mslc', 'mslc'), 'my-scene.mslc');

  // Bad extension rejected with clear diagnostic
  const badExt = importFbmslSource('notes.txt', 'hello');
  assert.ok(badExt.diagnostics.some((d) => d.code === 'FBMSL_INVALID_EXTENSION'));

  // Explicit conversion reports fidelity warnings for comments and hoisted functions
  const conv = convertFbmsl(mslsSrc, 'msls', 'mslc');
  assert.equal(conv.success, true);
  assert.ok(conv.output !== null);
  assert.ok(conv.diagnostics.some((d) => d.code === 'CONVERT_COMMENTS_LOSSY'));
  assert.ok(conv.diagnostics.some((d) => d.code === 'CONVERT_FN_HOISTING'));

  // Re-parse converted MSLC cleanly
  const back = parseMslc(conv.output!);
  assert.equal(back.diagnostics.filter((d) => d.severity === 'error').length, 0);

  // Serialize round-trips
  const serMsls = serializeMsls(imp.parseResult.program!);
  assert.equal(parseMsls(serMsls).diagnostics.filter((d) => d.severity === 'error').length, 0);
  const serMslc = serializeMslc(back.program!);
  assert.equal(parseMslc(serMslc).diagnostics.filter((d) => d.severity === 'error').length, 0);
});

test('11. Invalid syntax and semantic errors yield actionable diagnostics', () => {
  const badCs = `init { identity { colorspace: UNKNOWN_CS; } }`;
  assert.ok(
    parseMsls(badCs).diagnostics.some((d) => d.code === 'FBMSL_UNKNOWN_COLORSPACE')
  );

  const badChanCount = `init { identity { colorspace: RGB; } define { channels: a, b; } }`;
  assert.ok(
    parseMsls(badChanCount).diagnostics.some((d) => d.code === 'MSLS_CHANNEL_COUNT')
  );

  const undef = `process { execute { R = doesNotExist + 1; } }`;
  assert.ok(
    parseMsls(undef).diagnostics.some((d) => d.code === 'FBMSL_UNDEFINED_SYMBOL')
  );

  const badComment = `/* never closed`;
  assert.ok(
    parseMsls(badComment).diagnostics.some((d) => d.code === 'FBMSL_UNTERMINATED_COMMENT')
  );

  // ColorSpaceRegistry is extensible
  assert.equal(defaultColorSpaceRegistry.has('RGB'), true);
  assert.equal(defaultColorSpaceRegistry.has('YUV'), true);
});

test('12. All built-in IDE presets compile cleanly with zero errors and produce non-blank output', () => {
  for (const preset of PRESET_PROGRAMS) {
    const res = compileFbmsl(preset.code, preset.variant);
    assert.equal(
      res.success,
      true,
      `Preset '${preset.filename}' failed: ${JSON.stringify(res.diagnostics)}`
    );
    assert.ok(res.executor, `Preset '${preset.filename}' missing executor`);

    if (preset.domain === 'visual') {
      const px = new Uint8ClampedArray(32 * 32 * 4);
      res.executor.renderFieldBuffer(32, 32, 0.35, {}, px);
      let min = 255;
      let max = 0;
      for (let i = 0; i < px.length; i += 4) {
        const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
        if (lum < min) min = lum;
        if (lum > max) max = lum;
      }
      assert.ok(max - min >= 5, `Visual preset '${preset.filename}' rendered blank (range ${min}..${max})`);
    } else if (preset.domain === 'audio') {
      const buf = res.executor.renderAudioBuffer(2205, 44100, {});
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
      }
      assert.ok(peak >= 0.01, `Audio preset '${preset.filename}' rendered silent (peak ${peak})`);
    } else if (preset.domain === 'av') {
      const px = new Uint8ClampedArray(32 * 32 * 4);
      res.executor.renderFieldBuffer(32, 32, 0.35, {}, px);
      let min = 255;
      let max = 0;
      for (let i = 0; i < px.length; i += 4) {
        const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
        if (lum < min) min = lum;
        if (lum > max) max = lum;
      }
      assert.ok(max - min >= 5, `AV preset '${preset.filename}' rendered blank visual (range ${min}..${max})`);
      const buf = res.executor.renderAudioBuffer(2205, 44100, {});
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
      }
      assert.ok(peak >= 0.01, `AV preset '${preset.filename}' rendered silent audio (peak ${peak})`);
    } else {
      const pts = res.executor.renderCurvePoints(64, 0.35, {});
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < pts.length; i += 2) {
        minX = Math.min(minX, pts[i]);
        maxX = Math.max(maxX, pts[i]);
        minY = Math.min(minY, pts[i + 1]);
        maxY = Math.max(maxY, pts[i + 1]);
      }
      assert.ok(
        maxX - minX >= 0.01 || maxY - minY >= 0.01,
        `Curve preset '${preset.filename}' rendered degenerate points`
      );
    }
  }
});

test('13. Explicit multiplication works in ordinary and parenthesised expressions', () => {
  const src = `
init { identity { duration: 2.0; } }
process {
  execute {
    R = 2 * x + 3 * (x + y);
    G = (x + y) * t;
    B = x * y * t;
  }
}`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0.2, 0.3, 0.5, 0.5, 0.5, {}, out);
  // R = 2*0.2 + 3*(0.5) = 1.9 -> clamped to 1.0 by RGB output
  assert.ok(Math.abs(out[0] - 1.0) < 1e-6);
  // G = (0.2+0.3)*0.5 = 0.25
  assert.ok(Math.abs(out[1] - 0.25) < 1e-6);
  // B = 0.2*0.3*0.5 = 0.03
  assert.ok(Math.abs(out[2] - 0.03) < 1e-6);
});

test('14. Implicit multiplication is rejected with explicit * diagnostic in MSLS and MSLC', () => {
  const cases = [
    { v: 'msls' as const, code: 'process { execute { R = 2x; } }' },
    { v: 'msls' as const, code: 'process { execute { R = (x + y)t; } }' },
    { v: 'msls' as const, code: 'process { execute { R = xyt; } }' },
    { v: 'msls' as const, code: 'process { execute { R = xy; } }' },
    { v: 'msls' as const, code: 'process { execute { R = 2(x + 1); } }' },
    { v: 'msls' as const, code: 'process { execute { R = (x + 1)(y + 1); } }' },
    { v: 'mslc' as const, code: '@process\nR=2x' },
    { v: 'mslc' as const, code: '@process\nR=xyt' },
  ];
  for (const c of cases) {
    const res = compileFbmsl(c.code, c.v);
    assert.equal(res.success, false, `Expected failure for: ${c.code}`);
    assert.ok(
      res.diagnostics.some((d) => d.code === 'FBMSL_IMPLICIT_MULTIPLICATION'),
      `Expected FBMSL_IMPLICIT_MULTIPLICATION for '${c.code}', got: ${JSON.stringify(res.diagnostics)}`
    );
  }
});

test('15. Source-code rendering config: FPS, dimensions, duration vs frame_count conflict, offsets, round-trip', () => {
  // Duration-based config in MSLS
  const durMsls = `
program DurTest
init {
  identity {
    colorspace: RGB;
    fps: 24;
    resolution: 640x360;
    duration: 3.5;
    frame_offset: 12;
    time_offset: 0.5;
    x_offset: 0.1;
    y_offset: -0.2;
  }
  samples {
    ref_img = "sample:image/zone-plate";
  }
}
process {
  execute {
    R = clamp(x, 0, 1);
    G = clamp(y, 0, 1);
    B = 0.5;
  }
}`;
  const rDur = parseMsls(durMsls);
  assert.equal(rDur.diagnostics.filter((d) => d.severity === 'error').length, 0);
  const id1 = rDur.program!.init.identity;
  assert.equal(id1.fps, 24);
  assert.equal(id1.width, 640);
  assert.equal(id1.height, 360);
  assert.equal(id1.lengthMode, 'duration');
  assert.equal(id1.duration, 3.5);
  assert.equal(id1.frameOffset, 12);
  assert.equal(id1.timeOffset, 0.5);
  assert.equal(id1.xOffset, 0.1);
  assert.equal(id1.yOffset, -0.2);
  assert.equal(rDur.program!.init.samples[0].uri, 'sample:image/zone-plate');

  // Round-trip save/reopen preserves all config fields
  const savedMsls = serializeMsls(rDur.program!);
  const reopenedMsls = parseMsls(savedMsls);
  assert.equal(reopenedMsls.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.equal(reopenedMsls.program!.init.identity.width, 640);
  assert.equal(reopenedMsls.program!.init.identity.height, 360);
  assert.equal(reopenedMsls.program!.init.identity.fps, 24);
  assert.equal(reopenedMsls.program!.init.identity.duration, 3.5);
  assert.equal(reopenedMsls.program!.init.samples.length, 1);

  // Frame-count-based config in MSLC
  const framesMslc = `@init
#FramesTest
cs=RGB fps=30 res=320x240 frames=90 off=5,0.25,0.1,-0.1
load plate="sample:image/zone-plate"

@process
R=0.5
G=0.5
B=0.5`;
  const rFr = parseMslc(framesMslc);
  assert.equal(rFr.diagnostics.filter((d) => d.severity === 'error').length, 0);
  const id2 = rFr.program!.init.identity;
  assert.equal(id2.fps, 30);
  assert.equal(id2.width, 320);
  assert.equal(id2.height, 240);
  assert.equal(id2.lengthMode, 'frames');
  assert.equal(id2.frameCount, 90);
  assert.ok(Math.abs(id2.duration - 3.0) < 1e-6);

  // MSLC round-trip
  const savedMslc = serializeMslc(rFr.program!);
  const reopenedMslc = parseMslc(savedMslc);
  assert.equal(reopenedMslc.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.equal(reopenedMslc.program!.init.identity.frameCount, 90);
  assert.equal(reopenedMslc.program!.init.identity.fps, 30);

  // Conflict: specifying BOTH duration and frames MUST error
  const conflict = `
init {
  identity {
    fps: 30;
    duration: 2.0;
    frames: 60;
  }
}`;
  const rConf = parseMsls(conflict);
  assert.ok(rConf.diagnostics.some((d) => d.code === 'FBMSL_OUTPUT_LENGTH_CONFLICT'));

  const conflictMslc = `@init
fps=30 dur=2.0 frames=60`;
  const rConfC = parseMslc(conflictMslc);
  assert.ok(rConfC.diagnostics.some((d) => d.code === 'FBMSL_OUTPUT_LENGTH_CONFLICT'));
});

test('16. Spatial and temporal offsets shift evaluated coordinates accurately', () => {
  const src = `
program Offsets
init {
  identity {
    colorspace: RGB;
    duration: 2.0;
    x_offset: 0.25;
    y_offset: -0.1;
    time_offset: 0.3;
  }
}
process {
  execute {
    R = x;
    G = clamp(0.5 + y, 0, 1);
    B = t;
  }
}`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0.1, 0.2, 0.5, 0.5, 0.2, {}, out);
  assert.ok(Math.abs(out[0] - 0.35) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.6) < 1e-6);
  assert.ok(Math.abs(out[2] - 0.5) < 1e-6);
});

test('17. Unified Sample Files library points strictly to real, non-empty project files and valid FBMSL refs', () => {
  const all = defaultSampleLibrary.list();
  assert.ok(all.length >= 25, `Expected expanded sample-file library, got ${all.length}`);

  const seenUris = new Set<string>();
  const seenUrls = new Set<string>();
  for (const cat of SAMPLE_CATEGORIES) {
    const inCat = defaultSampleLibrary.listByCategory(cat.id);
    assert.ok(inCat.length >= 5, `Expected >= 5 real files in '${cat.label}', got ${inCat.length}`);
  }

  for (const entry of all) {
    assert.equal(seenUris.has(entry.uri), false, `Duplicate URI: ${entry.uri}`);
    assert.equal(seenUrls.has(entry.url), false, `Duplicate URL: ${entry.url}`);
    seenUris.add(entry.uri);
    seenUrls.add(entry.url);

    // Confirm real file exists under top-level samples/ with matching byte size
    const diskPath = path.join(process.cwd(), entry.url.replace(/^\//, ''));
    assert.equal(fs.existsSync(diskPath), true, `Missing sample file on disk: ${diskPath}`);
    const stat = fs.statSync(diskPath);
    assert.ok(stat.size > 0, `Empty sample file: ${diskPath}`);
    const isTextSample = /\.(svg|csv)$/i.test(entry.filename);
    if (isTextSample && stat.size !== entry.sizeBytes) {
      const normalized = fs.readFileSync(diskPath, 'utf8').replace(/\r\n/g, '\n');
      assert.equal(
        Buffer.byteLength(normalized, 'utf8'),
        entry.sizeBytes,
        `Byte size mismatch for ${entry.filename}`
      );
    } else {
      assert.equal(stat.size, entry.sizeBytes, `Byte size mismatch for ${entry.filename}`);
    }

    // Confirm variant-aware FBMSL insertion compiles cleanly in both MSLS and MSLC
    const mslsSnippet = defaultSampleLibrary.formatInsertion(entry, 'msls');
    const mslsSrc = `init { samples { ${mslsSnippet} } }\nprocess { execute { R = 0.5; G = 0.5; B = 0.5; } }`;
    const mslsRes = compileFbmsl(mslsSrc, 'msls');
    assert.equal(mslsRes.success, true, `MSLS sample ref failed for ${entry.filename}: ${JSON.stringify(mslsRes.diagnostics)}`);

    const mslcSnippet = defaultSampleLibrary.formatInsertion(entry, 'mslc');
    const mslcSrc = `@init\n${mslcSnippet}\n\n@process\nR=0.5\nG=0.5\nB=0.5`;
    const mslcRes = compileFbmsl(mslcSrc, 'mslc');
    assert.equal(mslcRes.success, true, `MSLC sample ref failed for ${entry.filename}: ${JSON.stringify(mslcRes.diagnostics)}`);
  }
});

test('18. All visual field presets compile cleanly to GLSL ES 3.00 GPU fragment shaders', () => {
  const visualPresets = PRESET_PROGRAMS.filter((p) => p.domain === 'visual');
  assert.ok(visualPresets.length >= 10);

  for (const preset of visualPresets) {
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `Preset failed parse: ${preset.filename}`);
    const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
    assert.equal(glsl.success, true, `GLSL compile failed for ${preset.filename}: ${glsl.error}`);
    assert.ok(glsl.fragmentShader !== null);
    assert.ok(glsl.fragmentShader!.startsWith('#version 300 es'));
    assert.ok(glsl.fragmentShader!.includes('void main()'));
    assert.ok(glsl.fragmentShader!.includes('fragColor = vec4('));
    // Every declared interactive param should have a corresponding uniform
    const expectedParams = compiled.parseResult.program!.init.params.map((p) => p.name);
    assert.deepEqual(glsl.paramNames, expectedParams);
    for (let i = 0; i < expectedParams.length; i++) {
      assert.ok(glsl.fragmentShader!.includes(`uniform float u_p${i};`));
    }
  }
});

test('19. Non-square resolutions preserve isotropic aspect ratio (expand area, no stretching)', () => {
  const src = `
process {
  execute {
    let disc = step(r, 0.5);
    R = disc;
    G = disc;
    B = disc;
  }
}`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true);

  const w = 201;
  const h = 101;
  const px = new Uint8ClampedArray(w * h * 4);
  res.executor!.renderFieldBuffer(w, h, 0, {}, px);

  // Measure horizontal white span across center row y=50
  const midY = 50;
  let horizCount = 0;
  for (let x = 0; x < w; x++) {
    if (px[(midY * w + x) * 4] > 128) horizCount++;
  }
  // Measure vertical white span down center col x=100
  const midX = 100;
  let vertCount = 0;
  for (let y = 0; y < h; y++) {
    if (px[(y * w + midX) * 4] > 128) vertCount++;
  }
  // A circle of radius 0.5 must be ~51px wide AND ~51px tall (NOT stretched 2:1 to 101px wide!)
  assert.ok(Math.abs(horizCount - vertCount) <= 1, `Expected isotropic circle, got ${horizCount}x${vertCount}px`);
  assert.ok(horizCount >= 49 && horizCount <= 53, `Expected ~51px diameter, got ${horizCount}px`);
});

test('20. Audiovisual (av) presets parse, round-trip, compile to GLSL ES 3.00, and separate audio output from visual channels', () => {
  const avPresets = PRESET_PROGRAMS.filter((p) => p.domain === 'av');
  assert.ok(avPresets.length >= 4, `Expected >= 4 audiovisual presets, got ${avPresets.length}`);

  for (const preset of avPresets) {
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `AV preset failed: ${preset.filename} -> ${JSON.stringify(compiled.diagnostics)}`);
    const prog = compiled.parseResult.program!;
    assert.equal(prog.render.mode, 'av', `Expected mode 'av' for ${preset.filename}`);

    // Round-trip serialization preserves mode: av, duration, and sampleRate
    const reserialized = preset.variant === 'msls' ? serializeMsls(prog) : serializeMslc(prog);
    const reparsed = preset.variant === 'msls' ? parseMsls(reserialized) : parseMslc(reserialized);
    assert.equal(reparsed.diagnostics.filter((d) => d.severity === 'error').length, 0, `AV round-trip failed for ${preset.filename}`);
    assert.equal(reparsed.program!.render.mode, 'av');
    assert.equal(reparsed.program!.init.identity.sampleRate, prog.init.identity.sampleRate);

    // GLSL shader compiles cleanly for visual half of A/V program
    const glsl = compileFbmslToGlsl(prog);
    assert.equal(glsl.success, true, `AV GLSL compile failed for ${preset.filename}: ${glsl.error}`);
    assert.ok(glsl.fragmentShader!.startsWith('#version 300 es'));
    assert.ok(glsl.fragmentShader!.includes('float v_dur ='));
    assert.ok(glsl.fragmentShader!.includes('float v_sr ='));
  }

  // Verify evaluateAllAudio returns the explicit audio output op, NOT the last visual channel (B)
  const isolationSrc = `
program AvIsolation
init {
  identity {
    colorspace: RGB;
    duration: 1.0;
    sample_rate: 44100;
  }
}
process {
  execute {
    R = 0.1;
    G = 0.2;
    B = 0.9;
    output -0.42;
  }
}
render {
  mode: av;
}`;
  const iso = compileFbmsl(isolationSrc, 'msls');
  assert.equal(iso.success, true, JSON.stringify(iso.diagnostics));
  const audioVal = iso.executor!.evaluateAudio(0.1, 4410, 44100, 1.0, {});
  assert.ok(Math.abs(audioVal - -0.42) < 1e-6, `Expected audio output -0.42, got ${audioVal}`);
  const rgbOut = new Float64Array(3);
  iso.executor!.evaluateField(0, 0, 0.5, 0.5, 0.1, {}, rgbOut);
  assert.ok(Math.abs(rgbOut[2] - 0.9) < 1e-6, `Expected visual B channel 0.9, got ${rgbOut[2]}`);

  // Also test no-output fallback in av mode returns 0 (never visual B=0.9)
  const noOutSrc = `
@init
#NoAudioOut
cs=RGB dur=1.0 sr=44100
@process
R=0.1
G=0.2
B=0.9
@render
out=av`;
  const noOut = compileFbmsl(noOutSrc, 'mslc');
  assert.equal(noOut.success, true, JSON.stringify(noOut.diagnostics));
  assert.equal(noOut.executor!.evaluateAudio(0.1, 4410, 44100, 1.0, {}), 0);
});

test('21. if/then/else, bounded for/repeat loops, static visual detection, and SVG/MP3 encoders', async () => {
  // Static MSLS using expression if/then/else, block if/else if/else, and for loop with step
  const mslsSrc = `
program ControlFlowStatic
init {
  identity {
    colorspace: RGB;
    resolution: 128x128;
  }
}
process {
  execute {
    let acc = 0;
    for k = 1 to 5 step 2 {
      acc = acc + k;
    }
    // acc = 1 + 3 + 5 = 9
    let cond = if x > 0 then 0.8 else 0.2;
    if y > 0 then {
      R = acc / 10;
    } else if y < -0.5 then {
      R = 0.1;
    } else {
      R = 0.4;
    }
    G = cond;
    B = 0.0;
  }
}
render {
  mode: visual;
}`;
  const res = compileFbmsl(mslsSrc, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const prog = res.parseResult.program!;
  assert.equal(isFbmslProgramStatic(prog), true, 'Expected static visual with no t reference');

  const out = new Float64Array(3);
  res.executor!.evaluateField(0.5, 0.2, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.9) < 1e-6, `Expected R=0.9 from loop sum/10, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.8) < 1e-6, `Expected G=0.8 from if/then/else expr, got ${out[1]}`);

  res.executor!.evaluateField(-0.5, -0.7, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.1) < 1e-6, `Expected R=0.1 from else if branch, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.2) < 1e-6, `Expected G=0.2 from if/then/else expr, got ${out[1]}`);

  // Round-trip & GLSL compile
  const rt = parseMsls(serializeMsls(prog));
  assert.equal(rt.diagnostics.filter((d) => d.severity === 'error').length, 0);
  const glsl = compileFbmslToGlsl(prog);
  assert.equal(glsl.success, true, glsl.error);
  assert.ok(
    glsl.fragmentShader!.includes('for (int fb_i_0 = 1; fb_i_0 <= 5; fb_i_0 += 2)'),
    `Expected native constant-bound int loop, got:\n${glsl.fragmentShader}`
  );

  // Animated visual must NOT be flagged static
  const anim = compileFbmsl('process { execute { R = sin(t) * 0.5 + 0.5; G = 0; B = 0; } }', 'msls');
  assert.equal(isFbmslProgramStatic(anim.parseResult.program), false);

  // Audio/AV must NOT be flagged static even without t
  const av = compileFbmsl('@init\ncs=RGB dur=1\n@process\nR=0.5\nG=0.5\nB=0.5\n=> 0.2\n@render\nout=av', 'mslc');
  assert.equal(isFbmslProgramStatic(av.parseResult.program), false);

  // Verify static preset (mandelbrot-static.mslc)
  for (const id of ['preset-mslc-mandelbrot-static']) {
    const p = PRESET_PROGRAMS.find((x) => x.id === id);
    assert.ok(p, `Missing preset ${id}`);
    const cp = compileFbmsl(p!.code, p!.variant);
    assert.equal(cp.success, true, JSON.stringify(cp.diagnostics));
    assert.equal(isFbmslProgramStatic(cp.parseResult.program), true, `${id} should be static`);
    const g = compileFbmslToGlsl(cp.parseResult.program!);
    assert.equal(g.success, true);
    if (id === 'preset-mslc-mandelbrot-static') {
      // Ensure local let/loop variables resolve properly in GLSL (never silently replaced with 0.0)
      for (const ident of ['v_cr', 'v_ci', 'v_zr', 'v_zi', 'v_escaped', 'v_iters', 'v_nr', 'v_ni', 'v_k', 'v_s']) {
        assert.ok(g.fragmentShader!.includes(ident), `Expected ${ident} in Mandelbrot GLSL shader`);
      }
      assert.ok(
        g.fragmentShader!.includes('if ((v_escaped == 1.0 ? 1.0 : 0.0) != 0.0)') ||
          g.fragmentShader!.includes('((v_escaped) == (1.0)'),
        'Expected escaped check to reference v_escaped in GLSL'
      );
      // Confirm CPU render shows both dark set interior and colored exterior
      const w = 64;
      const h = 48;
      const px = new Uint8ClampedArray(w * h * 4);
      cp.executor!.renderFieldBuffer(w, h, 0, {}, px);
      let dark = 0;
      let bright = 0;
      for (let i = 0; i < px.length; i += 4) {
        const lum = px[i] + px[i + 1] + px[i + 2];
        if (lum < 60) dark++;
        if (lum > 180) bright++;
      }
      assert.ok(dark > 100 && bright > 100, `Expected Mandelbrot interior and exterior, got dark=${dark}, bright=${bright}`);
    }
  }

  // Verify real curve SVG & MP3 encoders produce valid non-empty outputs
  const svgRes = encodeCurveSvg(new Float32Array([0, 0, 0.5, 0.5, 1, 0]), 320, 240, 'Test Curve');
  const svgText = await svgRes.blob.text();
  assert.ok(svgText.includes('<svg') && svgText.includes('<path d="M'));

  const pcm = new Float32Array(22050);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.sin((i / 44100) * Math.PI * 2 * 440) * 0.5;
  const mp3Res = await encodeMp3(pcm, 44100, 128);
  assert.equal(mp3Res.ext, 'mp3');
  assert.ok(mp3Res.blob.size > 1000, `Expected non-empty MP3 blob, got ${mp3Res.blob.size} bytes`);
});

test('22. Loops and if/then/else (including nested output) work in audio, curve, and audiovisual modes', () => {
  // 1) All showcase loop/if presets compile cleanly and produce active output
  for (const id of [
    'preset-mslc-art-acid-arp',
    'preset-mslc-art-aurora-symphony',
    'preset-mslc-tracker-pulse',
  ]) {
    const p = PRESET_PROGRAMS.find((x) => x.id === id);
    assert.ok(p, `Missing preset ${id}`);
    const cp = compileFbmsl(p!.code, p!.variant);
    assert.equal(cp.success, true, `${id} failed: ${JSON.stringify(cp.diagnostics)}`);
  }

  // 2) Nested output vec2(...) inside if/else in curve mode
  const curveRes = compileFbmsl(
    `process {
      execute {
        if u < 0.5 then {
          output vec2(u, 0.25);
        } else {
          output vec2(u, -0.75);
        }
      }
    }
    render { mode: curve; }`,
    'msls'
  );
  assert.equal(curveRes.success, true, JSON.stringify(curveRes.diagnostics));
  const xy = new Float64Array(2);
  curveRes.executor!.evaluateCurve(0.2, 0, 0, {}, xy);
  assert.equal(xy[1], 0.25);
  curveRes.executor!.evaluateCurve(0.8, 0, 0, {}, xy);
  assert.equal(xy[1], -0.75);

  // 3) Nested output rgb(...) inside if/else AND nested audio output in AV mode (CPU + GLSL)
  const avRes = compileFbmsl(
    `init { identity { colorspace: RGB; duration: 1.0; } }
    process {
      execute {
        if x < 0.0 then {
          output rgb(0.9, 0.1, 0.2);
          output 0.4;
        } else {
          output rgb(0.1, 0.8, 0.3);
          output -0.4;
        }
      }
    }
    render { mode: av; }`,
    'msls'
  );
  assert.equal(avRes.success, true, JSON.stringify(avRes.diagnostics));
  const rgb = new Float64Array(3);
  avRes.executor!.evaluateField(-0.5, 0, 0.25, 0.5, 0, {}, rgb);
  assert.ok(Math.abs(rgb[0] - 0.9) < 1e-6 && Math.abs(rgb[2] - 0.2) < 1e-6);
  avRes.executor!.evaluateField(0.5, 0, 0.75, 0.5, 0, {}, rgb);
  assert.ok(Math.abs(rgb[1] - 0.8) < 1e-6 && Math.abs(rgb[2] - 0.3) < 1e-6);

  // Verify GLSL emits fb_has_out_color / fb_out_color for nested color output
  const glsl = compileFbmslToGlsl(avRes.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.ok(glsl.fragmentShader!.includes('fb_has_out_color = true;'));
  assert.ok(glsl.fragmentShader!.includes('fb_out_color = vec4(0.9, 0.1, 0.2, 1.0);'));
  assert.ok(glsl.fragmentShader!.includes('fb_out_color = vec4(0.1, 0.8, 0.3, 1.0);'));

  // 4) Audio nested output inside if/else with for loop
  const audioRes = compileFbmsl(
    `init { identity { duration: 1.0; sample_rate: 44100; } }
    process {
      execute {
        let sum = 0.0;
        for k = 1 to 3 {
          sum = sum + k;
        }
        if t < 0.5 then {
          output sum / 10.0;
        } else {
          output -sum / 10.0;
        }
      }
    }
    render { mode: audio; }`,
    'msls'
  );
  assert.equal(audioRes.success, true, JSON.stringify(audioRes.diagnostics));
  assert.ok(Math.abs(audioRes.executor!.evaluateAudio(0.1, 0, 44100, 1.0, {}) - 0.6) < 1e-6);
  assert.ok(Math.abs(audioRes.executor!.evaluateAudio(0.8, 0, 44100, 1.0, {}) - -0.6) < 1e-6);

  // 5) Nested output inside a loop captures loop-var value immediately
  const loopOutCurve = compileFbmsl(
    `process {
      execute {
        for k = 1 to 4 {
          if k == 2 then {
            output vec2(k / 4.0, 0.5);
          }
        }
      }
    }
    render { mode: curve; }`,
    'msls'
  );
  assert.equal(loopOutCurve.success, true, JSON.stringify(loopOutCurve.diagnostics));
  loopOutCurve.executor!.evaluateCurve(0, 0, 0, {}, xy);
  assert.ok(Math.abs(xy[0] - 0.5) < 1e-6 && Math.abs(xy[1] - 0.5) < 1e-6);

  // 6) Verify AV preset audio output matches expected non-zero amplitude and GLSL preserves output rgb(...) despite trailing audio output
  const seqPreset = PRESET_PROGRAMS.find((x) => x.id === 'preset-mslc-tracker-pulse')!;
  const seqCompiled = compileFbmsl(seqPreset.code, seqPreset.variant);
  const seqAudio = seqCompiled.executor!.renderAudioBuffer(1000, 44100, {});
  const maxAmp = seqAudio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(maxAmp > 0.05, `Expected non-silent AV audio, got maxAmp=${maxAmp}`);
  const rgbAvProg = compileFbmsl(
    `@init
#AvRgbTest "AV RGB Test"
cs=RGB res=64x64 dur=2.0 sr=44100
@process
cr=0.2+0.6*u
cg=0.3+0.5*v
cb=0.7
=> rgb(cr,cg,cb)
=> sin(TAU*220.0*t)*0.5
@render
out=av fmt=png clamp=on`,
    'mslc'
  );
  const seqGlsl = compileFbmslToGlsl(rgbAvProg.parseResult.program!);
  assert.equal(seqGlsl.success, true, seqGlsl.error ?? 'Expected AV GLSL compile');
  assert.ok(
    seqGlsl.fragmentShader!.includes('fb_out_color = vec4(') &&
      seqGlsl.fragmentShader!.includes('fb_has_out_color ? fb_out_color'),
    'Expected AV GLSL shader to preserve output rgb(...) despite trailing audio output'
  );
});

test('23. App-first core isolation, GLSL camera uniforms, and Cathedral n-fold symmetry (odd & even)', () => {
  // 1) Platform-agnostic core: languages/ must have zero DOM or browser download imports
  const walkTs = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTs(full));
      else if (entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const langDir = path.join(process.cwd(), 'languages');
  for (const fullPath of walkTs(langDir)) {
    const text = fs.readFileSync(fullPath, 'utf8');
    const rel = path.relative(process.cwd(), fullPath);
    assert.equal(
      /\b(document\.createElement|window\.localStorage|URL\.createObjectURL)\b/.test(text),
      false,
      `Expected zero DOM globals inside platform-agnostic ${rel}`
    );
    assert.equal(
      text.includes('mediaExport'),
      false,
      `Expected ${rel} not to import browser mediaExport`
    );
  }

  // 2) GLSL camera uniforms exist for crisp GPU zoom & pan on still/paused frames
  const rose = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-art-rose-window')!;
  assert.ok(rose, 'Missing Cathedral Rose Window preset');
  const compiled = compileFbmsl(rose.code, rose.variant);
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const prog = compiled.parseResult.program!;
  const nParam = prog.init.params.find((p) => p.name === 'n');
  assert.ok(nParam, 'Expected explicit @n symmetry parameter on Cathedral Rose Window');
  assert.equal(nParam!.min, 3);
  assert.equal(nParam!.max, 24);
  assert.equal(nParam!.step, 1);

  const glsl = compileFbmslToGlsl(prog);
  assert.equal(glsl.success, true, glsl.error);
  assert.ok(glsl.fragmentShader!.includes('uniform float u_viewZoom;'));
  assert.ok(glsl.fragmentShader!.includes('uniform vec2 u_viewCenter;'));
  assert.ok(glsl.fragmentShader!.includes('u_viewCenter.x'));
  assert.ok(glsl.fragmentShader!.includes('u_viewCenter.y'));

  // 3) Cathedral Rose Window renders rich non-blank contrast for odd AND even n orders
  for (const nVal of [3, 5, 7, 12, 18, 24]) {
    const px = new Uint8ClampedArray(48 * 36 * 4);
    compiled.executor!.renderFieldBuffer(48, 36, 0, { n: nVal }, px);
    let min = 255;
    let max = 0;
    for (let i = 0; i < px.length; i += 4) {
      const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
      if (lum < min) min = lum;
      if (lum > max) max = lum;
    }
    assert.ok(
      max - min >= 40,
      `Expected rich contrast for Cathedral n=${nVal}, got range ${min}..${max}`
    );
  }
});

test('24. Mandatory video duration in init, exact IR optimizer parity, dead-helper GLSL pruning, and benchmarks', () => {
  // 1) Animated visual/AV missing duration or frames MUST error with FBMSL_VIDEO_DURATION_REQUIRED
  const missingCases = [
    { v: 'msls' as const, code: 'process { execute { R = sin(t); G = 0; B = 0; } }' },
    { v: 'msls' as const, code: 'init { identity { colorspace: RGB; fps: 60; } }\nprocess { execute { R = 0.5 + 0.5 * sin(x + t); G = 0; B = 0; } }' },
    { v: 'mslc' as const, code: '@init\ncs=HSV fps=60 res=128x128\n@process\nH=fract(t)\nS=1\nV=1' },
    { v: 'msls' as const, code: 'init { identity { colorspace: RGB; fps: 30; } }\nprocess { execute { R = 0.5; G = 0.5; B = 0.5; output sin(TAU * 440 * t); } }\nrender { mode: av; }' },
    { v: 'mslc' as const, code: '@init\ncs=RGB fps=30\n@process\nR=0.5\nG=0.5\nB=0.5\n=> 0.2\n@render\nout=av' },
  ];
  for (const c of missingCases) {
    const res = compileFbmsl(c.code, c.v);
    assert.equal(res.success, false, `Expected duration error for: ${c.code}`);
    assert.ok(
      res.diagnostics.some((d) => d.code === 'FBMSL_VIDEO_DURATION_REQUIRED'),
      `Expected FBMSL_VIDEO_DURATION_REQUIRED, got ${JSON.stringify(res.diagnostics)}`
    );
  }

  // 2) Specifying EITHER duration OR frames succeeds; specifying BOTH fails with conflict; static omits freely
  const okDur = compileFbmsl('init { identity { duration: 2.5; } }\nprocess { execute { R = sin(t)*0.5+0.5; G = 0; B = 0; } }', 'msls');
  assert.equal(okDur.success, true, JSON.stringify(okDur.diagnostics));
  const okFrames = compileFbmsl('@init\ncs=RGB fps=24 frames=48\n@process\nR=fract(t)\nG=0\nB=0', 'mslc');
  assert.equal(okFrames.success, true, JSON.stringify(okFrames.diagnostics));
  const badBoth = compileFbmsl('@init\ncs=RGB dur=2.0 frames=48\n@process\nR=fract(t)\nG=0\nB=0', 'mslc');
  assert.equal(badBoth.success, false);
  assert.ok(badBoth.diagnostics.some((d) => d.code === 'FBMSL_OUTPUT_LENGTH_CONFLICT'));
  const okStatic = compileFbmsl('init { identity { colorspace: RGB; } }\nprocess { execute { R = u; G = v; B = 0.5; } }', 'msls');
  assert.equal(okStatic.success, true, JSON.stringify(okStatic.diagnostics));

  // 3) Every animated preset explicitly declares duration or frames
  for (const preset of PRESET_PROGRAMS) {
    const res = compileFbmsl(preset.code, preset.variant);
    assert.equal(res.success, true, `Preset '${preset.filename}' failed: ${JSON.stringify(res.diagnostics)}`);
    const prog = res.parseResult.program!;
    const isStatic = isFbmslProgramStatic(prog);
    if (!isStatic) {
      assert.ok(
        prog.init.identity.durationExplicit || prog.init.identity.frameCountExplicit,
        `Animated preset '${preset.filename}' must explicitly declare duration or frames`
      );
      assert.notEqual(
        prog.init.identity.durationExplicit && prog.init.identity.frameCountExplicit,
        true,
        `Preset '${preset.filename}' must not specify both duration and frames`
      );
    }
  }

  // 4) Exact numerical parity: unoptimized vs optimized executor across key presets
  const parityIds = [
    'preset-msls-harmonic',
    'preset-mslc-mandelbrot-static',
    'preset-mslc-art-rose-window',
    'preset-mslc-art-domain-nebula',
    'preset-mslc-art-kifs-relic',
    'preset-mslc-art-acid-arp',
  ];

  let totalReduction = 0;
  for (const id of parityIds) {
    const preset = PRESET_PROGRAMS.find((p) => p.id === id)!;
    const parsed = preset.variant === 'msls' ? parseMsls(preset.code) : parseMslc(preset.code);
    const prog = parsed.program!;
    const rawExec = createFbmslExecutor(prog, { disableOptimization: true });
    const optExec = createFbmslExecutor(prog);
    assert.ok(optExec.optimization, `Expected optimization stats for ${id}`);
    totalReduction += Math.max(0, optExec.optimization!.beforeNodes - optExec.optimization!.afterNodes);

    if (preset.domain === 'visual' || preset.domain === 'av') {
      const pxRaw = new Uint8ClampedArray(32 * 24 * 4);
      const pxOpt = new Uint8ClampedArray(32 * 24 * 4);
      rawExec.renderFieldBuffer(32, 24, 0.42, {}, pxRaw);
      optExec.renderFieldBuffer(32, 24, 0.42, {}, pxOpt);
      let maxDiff = 0;
      for (let i = 0; i < pxRaw.length; i++) {
        const d = Math.abs(pxRaw[i] - pxOpt[i]);
        if (d > maxDiff) maxDiff = d;
      }
      assert.ok(maxDiff <= 1, `Parity mismatch for ${id}: max byte diff = ${maxDiff}`);
    }
    if (preset.domain === 'audio' || preset.domain === 'av') {
      const aRaw = rawExec.renderAudioBuffer(1024, 44100, {});
      const aOpt = optExec.renderAudioBuffer(1024, 44100, {});
      let maxDiff = 0;
      for (let i = 0; i < aRaw.length; i++) {
        const d = Math.abs(aRaw[i] - aOpt[i]);
        if (d > maxDiff) maxDiff = d;
      }
      assert.ok(maxDiff < 1e-5, `Audio parity mismatch for ${id}: max diff = ${maxDiff}`);
    }
    if (preset.domain === 'curve') {
      const cRaw = rawExec.renderCurvePoints(128, 0.42, {});
      const cOpt = optExec.renderCurvePoints(128, 0.42, {});
      let maxDiff = 0;
      for (let i = 0; i < cRaw.length; i++) {
        const d = Math.abs(cRaw[i] - cOpt[i]);
        if (d > maxDiff) maxDiff = d;
      }
      assert.ok(maxDiff < 1e-5, `Curve parity mismatch for ${id}: max diff = ${maxDiff}`);
    }
  }
  assert.ok(totalReduction > 0, `Expected optimizer to reduce AST node counts across presets, got totalReduction=${totalReduction}`);

  // 5) GLSL dead-helper elimination + Mandelbrot early exit
  const mandel = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-mandelbrot-static')!;
  const mandelProg = parseMslc(mandel.code).program!;
  const mandelGlsl = compileFbmslToGlsl(mandelProg);
  assert.equal(mandelGlsl.success, true);
  assert.equal(mandelGlsl.fragmentShader!.includes('fb_fbm'), false, 'Unused fb_fbm should be pruned from Mandelbrot shader');
  assert.equal(mandelGlsl.fragmentShader!.includes('fb_noise'), false, 'Unused fb_noise should be pruned from Mandelbrot shader');
  assert.equal(mandelGlsl.fragmentShader!.includes('fb_yuv_to_rgb'), false, 'Unused fb_yuv_to_rgb should be pruned');
  assert.ok(
    mandelGlsl.fragmentShader!.includes('== 0.0) break;') ||
      /if \(\(\(v_escaped\)\s*!=\s*\(0\.0\)\)\) break;/.test(mandelGlsl.fragmentShader!),
    'Expected exact early-exit break in Mandelbrot loop'
  );

  const rose = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-art-rose-window')!;
  const roseGlsl = compileFbmslToGlsl(parseMslc(rose.code).program!);
  assert.equal(roseGlsl.success, true);
  assert.ok(roseGlsl.fragmentShader!.includes('float fb_fbm('), 'Used fb_fbm must be retained in Cathedral shader');
  assert.equal(roseGlsl.fragmentShader!.includes('fb_hsv_to_rgb'), false, 'Unused fb_hsv_to_rgb should be pruned from Cathedral shader');
  assert.equal(roseGlsl.fragmentShader!.includes('fb_env'), false, 'Unused fb_env should be pruned from Cathedral shader');

  // 6) Verify quick CPU benchmark runs faster with optimizer
  const benchBuf = new Uint8ClampedArray(96 * 72 * 4);
  const tRaw0 = performance.now();
  createFbmslExecutor(mandelProg, { disableOptimization: true }).renderFieldBuffer(96, 72, 0, {}, benchBuf);
  const rawMs = performance.now() - tRaw0;
  const tOpt0 = performance.now();
  createFbmslExecutor(mandelProg).renderFieldBuffer(96, 72, 0, {}, benchBuf);
  const optMs = performance.now() - tOpt0;
  console.log(`[bench] Mandelbrot 96x72 unopt=${rawMs.toFixed(1)}ms opt=${optMs.toFixed(1)}ms nodeSavings=${totalReduction}`);
});

test('25. Workspace Explorer tree model: nesting, validation, cycle-free move, filter, cascade delete, migration', () => {
  const folders: WorkspaceFolder[] = [
    { id: 'f-root', name: 'Shaders', parentId: null, createdAt: 1 },
    { id: 'f-child', name: 'Fractals', parentId: 'f-root', createdAt: 2 },
    { id: 'f-other', name: 'Audio', parentId: null, createdAt: 3 },
  ];
  const files = [
    {
      id: 'p1',
      name: 'Julia',
      filename: 'julia.msls',
      variant: 'msls' as const,
      domain: 'visual' as const,
      code: '',
      parentId: 'f-child',
      updatedAt: 1,
    },
    {
      id: 'p2',
      name: 'Bell',
      filename: 'bell.mslc',
      variant: 'mslc' as const,
      domain: 'audio' as const,
      code: '',
      parentId: 'f-other',
      updatedAt: 2,
    },
  ];

  // Validation rejects reserved root name "Presets", illegal chars, and sibling collisions
  assert.equal(validateNodeName('Presets', 'folder', null, folders, files).valid, false);
  assert.equal(validateNodeName('bad/name', 'folder', null, folders, files).valid, false);
  assert.equal(validateNodeName('shaders', 'folder', null, folders, files).valid, false);
  assert.equal(validateNodeName('julia.msls', 'file', 'f-child', folders, files).valid, false);
  assert.equal(validateNodeName('julia.msls', 'file', 'f-other', folders, files).valid, true);

  // Cycle prevention blocks dropping folder into itself or descendant
  assert.equal(canMoveNode('folder', 'f-root', 'f-root', folders, files).ok, false);
  assert.equal(canMoveNode('folder', 'f-root', 'f-child', folders, files).ok, false);
  assert.equal(canMoveNode('folder', 'f-child', 'f-other', folders, files).ok, true);
  assert.equal(canMoveNode('file', 'p1', 'f-other', folders, files).ok, true);

  // Filter auto-expands ancestor folders for nested matches
  const filtered = computeWorkspaceFilter('julia', folders, files);
  assert.equal(filtered.active, true);
  assert.equal(filtered.visibleFileIds.has('p1'), true);
  assert.equal(filtered.visibleFileIds.has('p2'), false);
  assert.equal(filtered.visibleFolderIds.has('f-root'), true);
  assert.equal(filtered.visibleFolderIds.has('f-child'), true);
  assert.equal(filtered.autoExpandIds.has('f-root'), true);

  // Unique copy name generation
  assert.equal(generateUniqueCopyFilename('julia.msls', 'f-child', files), 'julia-copy.msls');

  // Cascade delete removes subfolder and nested files while leaving siblings intact
  const del = deleteFolderCascade('f-root', folders, files);
  assert.equal(del.folders.length, 1);
  assert.equal(del.folders[0].id, 'f-other');
  assert.equal(del.files.length, 1);
  assert.equal(del.files[0].id, 'p2');

  // Legacy flat v1 migration preserves all user files at root
  const migrated = migrateWorkspaceStorage(null, JSON.stringify([{ id: 'old1', name: 'Old', filename: 'old.msls', variant: 'msls', domain: 'visual', code: 'x', updatedAt: 1 }]));
  assert.equal(migrated.version, 2);
  assert.equal(migrated.folders.length, 0);
  assert.equal(migrated.files.length, 1);
  assert.equal(migrated.files[0].parentId, null);
});

test('26. Runtime LanguagePackRegistry isolates MSLS & MSLC packs and handles missing pack gracefully', () => {
  const reg = createDefaultLanguagePackRegistry();
  assert.equal(reg.has('msls'), false);
  assert.equal(reg.has('mslc'), false);

  // Missing pack yields actionable diagnostic without throwing
  const missing = reg.createUnavailableParseResult('mslc', '@init\n@process\n');
  assert.equal(missing.program, null);
  assert.equal(missing.diagnostics[0].code, 'FBMSL_PACK_NOT_INSTALLED');

  // Register only MSLS and verify MSLC remains absent
  reg.register(mslsLanguagePack);
  assert.equal(reg.has('msls'), true);
  assert.equal(reg.has('mslc'), false);
  const mslsOk = reg.get('msls')!.parse('process { execute { R = 0.2; G = 0.4; B = 0.6; } }');
  assert.equal(mslsOk.diagnostics.some((d) => d.severity === 'error'), false);

  // Register MSLC independently
  reg.register(mslcLanguagePack);
  assert.deepEqual(reg.listInstalledIds().sort(), ['mslc', 'msls']);
  const mslcOk = reg.get('mslc')!.parse('@process\nR=0.2\nG=0.4\nB=0.6');
  assert.equal(mslcOk.diagnostics.some((d) => d.severity === 'error'), false);
});

test('27. Modular top-level folders, WiX v4 MSI FeatureTree, and GitHub workflow are valid', () => {
  const root = process.cwd();
  for (const dir of ['ide/src', 'languages/core', 'languages/msls', 'languages/mslc', 'samples', 'installer']) {
    assert.equal(fs.existsSync(path.join(root, dir)), true, `Missing required folder: ${dir}`);
  }

  const wxs = fs.readFileSync(path.join(root, 'installer', 'Package.wxs'), 'utf8');
  assert.ok(wxs.includes('xmlns="http://wixtoolset.org/schemas/v4/wxs"'), 'Expected WiX v4 namespace');
  assert.ok(wxs.includes('WixUI_FeatureTree'), 'Expected custom setup FeatureTree UI');
  assert.ok(wxs.includes('Id="IDEFeature"') && wxs.includes('AllowAbsent="no"'), 'Expected required IDE feature');
  assert.ok(wxs.includes('Id="MSLSFeature"') && wxs.includes('AllowAbsent="yes"'), 'Expected optional MSLS feature');
  assert.ok(wxs.includes('Id="MSLCFeature"') && wxs.includes('AllowAbsent="yes"'), 'Expected optional MSLC feature');
  assert.ok(wxs.includes('Id="SamplesFeature"') && wxs.includes('Level="1"') && wxs.includes('AllowAbsent="yes"'), 'Expected optional Samples feature checked by default');

  const wfPath = path.join(root, '.github', 'workflows', 'build-windows-msi.yml');
  assert.equal(fs.existsSync(wfPath), true, 'Missing .github/workflows/build-windows-msi.yml');
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('windows-latest'), 'Expected windows-latest runner');
  assert.ok(wf.includes('ContinuumMMS.wixproj'), 'Expected WiX v4 project build step');
  assert.ok(wf.includes('actions/checkout@v7'), 'Expected actions/checkout@v7 for SHA-256 repository support');
  if (!fs.existsSync(path.join(root, 'package-lock.json'))) {
    assert.equal(wf.includes("cache: 'npm'"), false, 'setup-node cache: npm requires package-lock.json');
  }
  const stageScript = fs.readFileSync(path.join(root, 'scripts', 'stage-msi.mjs'), 'utf8');
  assert.equal(stageScript.includes('npm.cmd'), false, 'Do not spawn npm.cmd without shell on Windows Node 22');
  assert.ok(wxs.includes('Advertise="yes"'), 'Expected pure perMachine advertised Start Menu shortcut');

  // Tauri desktop app: the installer ships the native executable, not a Node.js launcher
  assert.ok(wxs.includes('Continuum-MMS.exe'), 'Expected the Tauri desktop app in the MSI');
  assert.equal(/launch\.mjs|run-ide\.cmd/.test(wxs + stageScript), false, 'Desktop app must not need the Node.js launcher');
  const tauriConf = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  assert.equal(tauriConf.version, '../package.json', 'Desktop app version must follow package.json');
  if (fs.existsSync(path.join(root, 'src-tauri', 'Cargo.lock'))) {
    assert.ok(stageScript.includes('--locked'), 'Expected --locked when Cargo.lock is committed');
  } else {
    assert.ok(
      stageScript.includes('Cargo.lock'),
      'stage-msi.mjs must guard --locked on Cargo.lock existence when lockfile is absent'
    );
    assert.ok(
      wf.includes('cargo generate-lockfile'),
      'CI workflow must run cargo generate-lockfile when src-tauri/Cargo.lock is absent'
    );
  }
  const hostSource = fs.readFileSync(path.join(root, 'src-tauri', 'src', 'main.rs'), 'utf8');
  assert.ok(hostSource.includes('.disable_drag_drop_handler()'), 'Workspace Explorer drag and drop needs HTML5 drag events');
});

test('27b. Cancelling a native Save dialog marks the export cancelled, not failed', async () => {
  const { exportJobStore } = await import('../ide/src/engine/exportJobs.ts');
  const latest = () => {
    let status = '';
    exportJobStore.subscribe((jobs) => (status = jobs[0]?.status ?? ''))();
    return status;
  };
  const cancelled = exportJobStore.startJob({ filename: 'a.png', format: 'png' });
  cancelled.fail(new DOMException('Save cancelled.', 'AbortError'));
  assert.equal(latest(), 'cancelled');
  exportJobStore.dismiss(cancelled.id);

  const failed = exportJobStore.startJob({ filename: 'b.png', format: 'png' });
  failed.fail(new Error('Disk full'));
  assert.equal(latest(), 'error');
  exportJobStore.dismiss(failed.id);
});

test('28. Language edge-case fixes: lexer exponent, safeMod/safePow, re-entrant f(f(x)), mutual recursion, output arity, and envAdsr', () => {
  // 1) Trailing exponent without digits produces lexer error FBMSL_BAD_NUMBER
  const badExp = compileFbmsl('process { execute { R = 1e+; G = 0; B = 0; } }', 'msls');
  assert.equal(badExp.success, false);
  assert.ok(badExp.diagnostics.some((d) => d.code === 'FBMSL_BAD_NUMBER'), JSON.stringify(badExp.diagnostics));

  // 2) Negative integer pow, safeMod in [0, |b|), and right-assoc 2^3^2 = 512
  const mathSrc = `
program MathEdge
process {
  execute {
    let p_neg_odd = (-2) ^ 3;
    let p_neg_even = (-2) ^ 4;
    let p_neg_frac = (-2) ^ 0.5;
    let p_chain = 2 ^ 3 ^ 2;
    let m_neg = (-0.1) % 1.0;
    R = clamp((p_neg_odd + 8) + (p_neg_even - 16) + p_neg_frac, 0, 1);
    G = clamp(p_chain / 1000, 0, 1);
    B = m_neg;
  }
}`;
  const mathRes = compileFbmsl(mathSrc, 'msls');
  assert.equal(mathRes.success, true, JSON.stringify(mathRes.diagnostics));
  const out = new Float64Array(3);
  mathRes.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0) < 1e-6, `Expected R=0 from (-2)^3=-8, (-2)^4=16, (-2)^0.5=0, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.512) < 1e-6, `Expected G=0.512 from 2^3^2=512, got ${out[1]}`);
  assert.ok(Math.abs(out[2] - 0.9) < 1e-6, `Expected B=0.9 from (-0.1)%1.0, got ${out[2]}`);

  // 3) Re-entrant user function calls f(f(x)) do not clobber parameter scratch
  const reentSrc = `
program Reentrant
process {
  functions {
    fn f(a) = a * 2 + 0.1;
  }
  execute {
    R = f(f(0.1));
    G = 0;
    B = 0;
  }
}`;
  const reent = compileFbmsl(reentSrc, 'msls');
  assert.equal(reent.success, true, JSON.stringify(reent.diagnostics));
  reent.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.7) < 1e-6, `Expected f(f(0.1)) = 0.7, got ${out[0]}`);

  // 4) Mutual recursion cycle across block functions produces FBMSL_FN_RECURSION
  const mutRecSrc = `
process {
  functions {
    fn a(x) = b(x) + 1;
    fn b(x) = a(x) + 1;
  }
  execute {
    R = a(0.1);
    G = 0;
    B = 0;
  }
}`;
  const mutRec = compileFbmsl(mutRecSrc, 'msls');
  assert.equal(mutRec.success, false);
  assert.ok(mutRec.diagnostics.some((d) => d.code === 'FBMSL_FN_RECURSION'), JSON.stringify(mutRec.diagnostics));

  // 5) Output constructor arity validation rejects wrong arg counts
  const badRgb = compileFbmsl('process { execute { output rgb(0.1, 0.2); } }', 'msls');
  assert.equal(badRgb.success, false);
  assert.ok(badRgb.diagnostics.some((d) => d.severity === 'error'), JSON.stringify(badRgb.diagnostics));

  // 6) Short-duration envAdsr scales smoothly without NaN or abrupt step
  const envSrc = `
init { identity { duration: 0.1; sample_rate: 44100; } }
process {
  execute {
    output env(t, 0.2, 0.2, 0.5, 0.2, dur);
  }
}
render { mode: audio; }`;
  const envRes = compileFbmsl(envSrc, 'msls');
  assert.equal(envRes.success, true, JSON.stringify(envRes.diagnostics));
  const peak = envRes.executor!.evaluateAudio(0.033, 0, 44100, 0.1, {});
  const tail = envRes.executor!.evaluateAudio(0.099, 0, 44100, 0.1, {});
  assert.ok(Number.isFinite(peak) && peak > 0.7, `Expected scaled ADSR peak near 1.0, got ${peak}`);
  assert.ok(Number.isFinite(tail) && tail >= 0 && tail < 0.15, `Expected scaled ADSR tail near 0, got ${tail}`);
});

test('29. Five new language features (short-circuit/ternary, break/continue, vectors, palettes, arrays) + 28 full-character themes', () => {
  // 1) break / continue outside loops are rejected
  const badBreak = compileFbmsl('process { execute { break; R = 0; G = 0; B = 0; } }', 'msls');
  assert.ok(badBreak.diagnostics.some((d) => d.code === 'FBMSL_BREAK_OUTSIDE_LOOP'));
  const badCont = compileFbmsl('@process\ncontinue\nR=0\nG=0\nB=0', 'mslc');
  assert.ok(badCont.diagnostics.some((d) => d.code === 'FBMSL_CONTINUE_OUTSIDE_LOOP'));

  // 2) Full MSLS program exercising ALL 5 new features simultaneously (CPU + GLSL + round-trip)
  const mslsAll = `
program AllFiveFeatures
init {
  identity {
    colorspace: RGB;
    resolution: 128x128;
  }
  palette sunset {
    0.0: "#000000";
    0.5: rgb(1.0, 0.5, 0.0);
    1.0: "#ffffff";
  }
}
process {
  execute {
    let acc = 0.0;
    for k = 1 to 10 step 1 {
      if k % 2 == 0 then continue;
      if k > 5 then break;
      acc = acc + k;
    }
    // acc = 1 + 3 + 5 = 9

    let weights = [0.1, 0.2, 0.3, 0.4];
    let w_idx = 2;
    let w = weights[w_idx]; // 0.3
    let wlen = weights.length; // 4

    let pos = vec2(3.0, 4.0);
    let plen = pos.len; // 5.0
    let nx = norm2x(pos.x, pos.y); // 0.6
    let ny = norm2y(pos.x, pos.y); // 0.8
    let dp = dot2(nx, ny, 1.0, 0.0); // 0.6

    let safeCheck = (0 && (1 / 0 > 0)) ? 1.0 : 0.0; // short-circuit false -> 0.0
    let c = palette(sunset, 0.5); // (1.0, 0.5, 0.0)

    R = (acc / 10.0) + safeCheck; // 0.9
    G = c.g; // 0.5
    B = clamp(w + (wlen == 4 ? 0.0 : 1.0) + (plen == 5 ? 0.1 : 0.0) + dp * 0.1, 0, 1); // 0.46
  }
}
render {
  mode: visual;
}`;
  const compiled = compileFbmsl(mslsAll, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const out = new Float64Array(3);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.9) < 1e-6, `Expected R=0.9 (break/continue + short-circuit), got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.5) < 1e-6, `Expected G=0.5 (palette sunset mid-stop), got ${out[1]}`);
  assert.ok(Math.abs(out[2] - 0.46) < 1e-6, `Expected B=0.46 (array + vec2 + dot2), got ${out[2]}`);

  // Round-trip MSLS serialize -> reparse
  const rt = parseMsls(serializeMsls(compiled.parseResult.program!));
  assert.equal(rt.diagnostics.filter((d) => d.severity === 'error').length, 0, JSON.stringify(rt.diagnostics));

  // GLSL compilation retains palette helper, array literal, break/continue with loop increment
  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.ok(glsl.fragmentShader!.includes('vec3 fb_pal_sunset(float t)'), 'Missing GLSL palette helper');
  assert.ok(glsl.fragmentShader!.includes('continue;') && glsl.fragmentShader!.includes('break;'), 'Missing GLSL break/continue');

  // 3) MSLC palette + array + break/continue + round-trip
  const mslcSrc = `@init
#CompactAll
cs=RGB res=64x64
palette ocean=(0.0:"#002244", 1.0:"#00ffff")

@process
arr=[0.2,0.5,0.8]
s=0
for k=1 to 6{if k==2{continue};if k==5{break};s=s+k}
p=palette(ocean,0.5)
=> rgb(arr[1],p.g,s/10)

@render
out=visual`;
  const mslcRes = compileFbmsl(mslcSrc, 'mslc');
  assert.equal(mslcRes.success, true, JSON.stringify(mslcRes.diagnostics));
  mslcRes.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6, `Expected MSLC R=0.5, got ${out[0]}`);
  assert.ok(Math.abs(out[2] - 0.8) < 1e-6, `Expected MSLC B=0.8 (1+3+4=8), got ${out[2]}`);

  const mslcRt = parseMslc(serializeMslc(mslcRes.parseResult.program!));
  assert.equal(mslcRt.diagnostics.filter((d) => d.severity === 'error').length, 0, JSON.stringify(mslcRt.diagnostics));

  // 4) Validate all 36 full-character themes & font registries
  assert.ok(THEME_PRESETS.length >= 30, `Expected >= 30 themes, got ${THEME_PRESETS.length}`);
  assert.equal(THEME_PRESETS.length, 36);
  const ids = new Set<string>();
  const requiredTokens = [
    '--bg-canvas', '--bg-panel', '--bg-editor', '--border-subtle', '--border-strong',
    '--border-width', '--border-style', '--radius-sm', '--radius-md', '--radius-lg',
    '--shadow-panel', '--shadow-floating', '--font-sans', '--font-heading', '--font-mono',
    '--weight-heading', '--weight-body', '--tracking-heading', '--text-primary', '--text-secondary',
  ];
  for (const t of THEME_PRESETS) {
    assert.equal(ids.has(t.id), false, `Duplicate theme id: ${t.id}`);
    ids.add(t.id);
    assert.ok(THEME_CATEGORIES.includes(t.category), `Invalid category on ${t.id}`);
    assert.equal(t.swatches.length, 3, `Theme ${t.id} must have 3 showcase swatches`);
    for (const tok of requiredTokens) {
      assert.ok(typeof t.vars[tok] === 'string' && t.vars[tok].length > 0, `Theme ${t.id} missing token ${tok}`);
    }
    const san = sanitizePreferences({ theme: t.id });
    assert.equal(san.isDark, t.isDark, `sanitizePreferences must sync isDark for ${t.id}`);
  }
  assert.ok(UI_FONT_OPTIONS.length >= 10 && UI_FONT_OPTIONS[0].id === 'theme');
  assert.ok(MONO_FONT_OPTIONS.length >= 6 && MONO_FONT_OPTIONS[0].id === 'theme');
  assert.equal(DEFAULT_PREFERENCES.editorLigatures, true);
  assert.equal(sanitizePreferences({ editorLigatures: false }).editorLigatures, false);
  assert.equal(sanitizePreferences({}).editorLigatures, true);
});

test('30. CMYK and HEX color spaces, 0x hex literals, GLSL pruning, and sample presets', () => {
  // 1) Registry specs
  assert.equal(defaultColorSpaceRegistry.has('CMYK'), true);
  assert.equal(defaultColorSpaceRegistry.has('HEX'), true);
  assert.deepEqual(defaultColorSpaceRegistry.get('CMYK')!.defaultChannels, ['C', 'M', 'Y', 'K']);
  assert.deepEqual(defaultColorSpaceRegistry.get('HEX')!.defaultChannels, ['H']);

  // Direct conversion checks
  const cyan = defaultColorSpaceRegistry.get('CMYK')!.toRgba([1, 0, 0, 0]);
  assert.deepEqual(cyan, [0, 1, 1, 1]);
  const black = defaultColorSpaceRegistry.get('CMYK')!.toRgba([0, 0, 0, 1]);
  assert.deepEqual(black, [0, 0, 0, 1]);
  const red = defaultColorSpaceRegistry.get('CMYK')!.toRgba([0, 1, 1, 0]);
  assert.deepEqual(red, [1, 0, 0, 1]);
  const orange = defaultColorSpaceRegistry.get('HEX')!.toRgba([0xff8000]);
  assert.ok(Math.abs(orange[0] - 1) < 1e-6);
  assert.ok(Math.abs(orange[1] - 128 / 255) < 1e-6);
  assert.ok(Math.abs(orange[2] - 0) < 1e-6);
  assert.equal(orange[3], 1);

  // 2) Bad hex literal fails cleanly with FBMSL_BAD_NUMBER
  const badHex = compileFbmsl(
    `init { identity { colorspace: HEX; } }
process { execute { H = 0x; } }
render { mode: visual; }`,
    'msls'
  );
  assert.equal(badHex.success, false);
  assert.ok(
    badHex.diagnostics.some((d) => d.code === 'FBMSL_BAD_NUMBER'),
    `Expected FBMSL_BAD_NUMBER, got ${JSON.stringify(badHex.diagnostics)}`
  );

  // 3) Output constructor arity validation
  const badCmykArity = compileFbmsl(
    `process { execute { output cmyk(1.0, 0.0, 0.0); } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(badCmykArity.success, false);
  const badHexArity = compileFbmsl(
    `process { execute { output hex(0xff0000, 0.5); } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(badHexArity.success, false);

  // 4) Member access on inline + local cmyk() / hex() and output constructors
  const out = new Float32Array(4);
  const ctorSrc = `
init { identity { colorspace: RGB; res: 32x32; } }
process {
  execute {
    let ink = cmyk(0.0, 1.0, 1.0, 0.0);
    let col = hex(0x0080ff);
    R = ink.r;
    G = col.g;
    B = hex(0x0000cc).b;
  }
}
render { mode: visual; }`;
  const ctorRes = compileFbmsl(ctorSrc, 'msls');
  assert.equal(ctorRes.success, true, JSON.stringify(ctorRes.diagnostics));
  ctorRes.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 1) < 1e-6, `Expected R=1.0, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 128 / 255) < 1e-6, `Expected G=128/255, got ${out[1]}`);
  assert.ok(Math.abs(out[2] - 0xcc / 255) < 1e-6, `Expected B=204/255, got ${out[2]}`);

  const ctorGlsl = compileFbmslToGlsl(ctorRes.parseResult.program!);
  assert.equal(ctorGlsl.success, true, ctorGlsl.error);
  assert.ok(ctorGlsl.fragmentShader!.includes('fb_cmyk_to_rgb('), 'Expected fb_cmyk_to_rgb helper');
  assert.ok(ctorGlsl.fragmentShader!.includes('fb_hex_to_rgb('), 'Expected fb_hex_to_rgb helper');

  // 5) Dead-helper elimination: plain RGB shader omits CMYK & HEX helpers
  const rgbOnly = compileFbmsl(`process { execute { R = u; G = v; B = 0.5; } } render { mode: visual; }`, 'msls');
  const rgbGlsl = compileFbmslToGlsl(rgbOnly.parseResult.program!);
  assert.equal(rgbGlsl.success, true);
  assert.ok(!rgbGlsl.fragmentShader!.includes('fb_cmyk_to_rgb'), 'fb_cmyk_to_rgb should be pruned');
  assert.ok(!rgbGlsl.fragmentShader!.includes('fb_hex_to_rgb'), 'fb_hex_to_rgb should be pruned');

  // 6) Verify output cmyk(...) and output hex(...) in MSLC + round-trip serialization
  const outMslc = compileFbmsl(
    `@init
cs=CMYK res=32x32
@process
=> cmyk(1, 0, 0, 0)
@render
out=visual`,
    'mslc'
  );
  assert.equal(outMslc.success, true, JSON.stringify(outMslc.diagnostics));
  outMslc.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.deepEqual([out[0], out[1], out[2]], [0, 1, 1]);
  const outMslcRt = parseMslc(serializeMslc(outMslc.parseResult.program!));
  assert.equal(outMslcRt.diagnostics.filter((d) => d.severity === 'error').length, 0);

  // 7) Verify CMYK & HEX programs compile on CPU & GLSL, round-trip, and render non-blank frames
  const cmykPreset = {
    id: 'inline-cmyk-test',
    variant: 'msls' as const,
    code: `program CmykTest "CMYK Test"
init { identity { colorspace: CMYK; res: 64x64; duration: 1.0; } }
process { execute { C = u; M = v; Y = 1.0 - u; K = 0.1; } }
render { mode: visual; format: canvas; clamp: true; }`,
  };
  const hexPreset = {
    id: 'inline-hex-test',
    variant: 'mslc' as const,
    code: `@init
#HexTest "HEX Test"
cs=HEX res=64x64 dur=1.0
@process
H=u>0.5 ? 0x06b6d4 : 0xf59e0b
@render
out=visual fmt=canvas clamp=on`,
  };

  for (const preset of [cmykPreset, hexPreset]) {
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `${preset.id}: ${JSON.stringify(compiled.diagnostics)}`);
    const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
    assert.equal(glsl.success, true, `${preset.id}: ${glsl.error}`);
    const expectedHelper = preset.id === 'inline-cmyk-test' ? 'fb_cmyk_to_rgb' : 'fb_hex_to_rgb';
    assert.ok(glsl.fragmentShader!.includes(expectedHelper), `${preset.id} missing ${expectedHelper}`);
    let energy = 0;
    for (let gy = 0; gy < 8; gy++) {
      for (let gx = 0; gx < 8; gx++) {
        compiled.executor!.evaluateField((gx / 7) * 2 - 1, (gy / 7) * 2 - 1, gx / 7, gy / 7, 0.5, {}, out);
        energy += out[0] + out[1] + out[2];
      }
    }
    assert.ok(energy > 1, `${preset.id} rendered blank frame (energy=${energy})`);
    const rt =
      preset.variant === 'msls'
        ? parseMsls(serializeMsls(compiled.parseResult.program!))
        : parseMslc(serializeMslc(compiled.parseResult.program!));
    assert.equal(
      rt.diagnostics.filter((d) => d.severity === 'error').length,
      0,
      `${preset.id} round-trip failed: ${JSON.stringify(rt.diagnostics)}`
    );
  }
});

test('31. Hybrid parametric curve + audio mode detects scalar outputs and synthesizes both streams', () => {
  // Plain curve without scalar audio output reports hasAudio === false
  const plainCurve = compileFbmsl(
    `init { identity { res: 128x128; dur: 2.0; } }
process { execute { output vec2(cos(s), sin(s)); } }
render { mode: curve; }`,
    'msls'
  );
  assert.equal(plainCurve.success, true, JSON.stringify(plainCurve.diagnostics));
  assert.equal(plainCurve.executor!.hasAudio, false);

  // All remaining hybrid curve+audio presets emit both non-degenerate XY points and non-silent audio
  const hybridIds = [
    'preset-mslc-art-harmonograph',
    'preset-mslc-art-lorenz-knot',
  ];
  for (const id of hybridIds) {
    const preset = PRESET_PROGRAMS.find((p) => p.id === id);
    assert.ok(preset, `Missing hybrid preset ${id}`);
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `${id}: ${JSON.stringify(compiled.diagnostics)}`);
    assert.equal(compiled.executor!.hasAudio, true, `${id} should report executor.hasAudio === true`);

    const pts = compiled.executor!.renderCurvePoints(64, 0.5, {});
    let curveEnergy = 0;
    for (let i = 0; i < pts.length; i++) curveEnergy += Math.abs(pts[i]);
    assert.ok(curveEnergy > 1, `${id} curve output appears blank (energy=${curveEnergy})`);

    const audio = compiled.executor!.renderAudioBuffer(1024, 44100, {});
    let peak = 0;
    for (let i = 0; i < audio.length; i++) {
      assert.ok(Number.isFinite(audio[i]), `${id} audio emitted non-finite sample at ${i}`);
      peak = Math.max(peak, Math.abs(audio[i]));
    }
    assert.ok(peak > 0.01, `${id} audio output appears silent (peak=${peak})`);

    const rt =
      preset.variant === 'msls'
        ? parseMsls(serializeMsls(compiled.parseResult.program!))
        : parseMslc(serializeMslc(compiled.parseResult.program!));
    assert.equal(
      rt.diagnostics.filter((d) => d.severity === 'error').length,
      0,
      `${id} round-trip failed: ${JSON.stringify(rt.diagnostics)}`
    );
  }
});

test('32. Audio-reactive uniforms & multi-pass feedback dead-prune cleanly and respect local shadowing', () => {
  // Plain shader must NOT emit audio-reactive uniforms or u_prevFrame
  const plain = compileFbmsl(
    `process { execute { R = u; G = v; B = 0.2; } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(plain.success, true);
  const plainGlsl = compileFbmslToGlsl(plain.parseResult.program!);
  assert.equal(plainGlsl.success, true);
  assert.ok(!plainGlsl.usesAudioReactive, 'usesAudioReactive should be false when unused');
  assert.ok(!plainGlsl.usesFeedback, 'usesFeedback should be false when unused');
  assert.ok(!plainGlsl.fragmentShader!.includes('u_rms'));
  assert.ok(!plainGlsl.fragmentShader!.includes('u_prevFrame'));

  // Shader referencing bass/mid/high/rms + prev_frame emits uniforms and flags
  const reactive = compileFbmsl(
    `init { identity { duration: 2.0; } }
    process { execute {
      let trail = prev_frame(x * 0.98, y * 0.98);
      R = clamp(trail * 0.8 + bass * 0.5, 0, 1);
      G = clamp(mid + rms * 0.2, 0, 1);
      B = clamp(high, 0, 1);
    } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(reactive.success, true, JSON.stringify(reactive.diagnostics));
  const reactGlsl = compileFbmslToGlsl(reactive.parseResult.program!);
  assert.equal(reactGlsl.success, true, reactGlsl.error);
  assert.equal(reactGlsl.usesAudioReactive, true);
  assert.equal(reactGlsl.usesFeedback, true);
  assert.ok(reactGlsl.fragmentShader!.includes('uniform float u_rms;'));
  assert.ok(reactGlsl.fragmentShader!.includes('uniform float u_bass;'));
  assert.ok(reactGlsl.fragmentShader!.includes('uniform float u_mid;'));
  assert.ok(reactGlsl.fragmentShader!.includes('uniform float u_high;'));
  assert.ok(reactGlsl.fragmentShader!.includes('uniform sampler2D u_prevFrame;'));

  // CPU fallback evaluates safely with finite values
  const out = new Float64Array(3);
  reactive.executor!.evaluateField(0, 0, 0.5, 0.5, 0.1, {}, out);
  assert.ok(Number.isFinite(out[0]) && Number.isFinite(out[1]) && Number.isFinite(out[2]));

  // Local variable named `rms` must shadow uniform rather than collide
  const shadow = compileFbmsl(
    `process { execute { let rms = 0.7; R = rms; G = rms; B = rms; } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(shadow.success, true, JSON.stringify(shadow.diagnostics));
  const shadowGlsl = compileFbmslToGlsl(shadow.parseResult.program!);
  assert.equal(shadowGlsl.success, true);
  assert.ok(!shadowGlsl.usesAudioReactive, 'shadowed local rms should not trigger u_rms uniform');
  assert.ok(!shadowGlsl.fragmentShader!.includes('uniform float u_rms;'));
});

test('33. computeAudioBands detects low-frequency sine energy in bass band', async () => {
  const { computeAudioBands } = await import('../ide/src/engine/mediaAnalysis');
  const sr = 44100;
  const n = 4096;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    samples[i] = Math.sin((2 * Math.PI * 100 * i) / sr) * 0.8;
  }
  const bands = computeAudioBands(samples, sr, 0.04);
  assert.ok(bands.rms > 0.3 && bands.rms <= 1, `Expected strong rms, got ${bands.rms}`);
  assert.ok(bands.bass > bands.mid, `Expected bass (${bands.bass}) > mid (${bands.mid}) for 100 Hz sine`);
  assert.ok(bands.bass > bands.high, `Expected bass (${bands.bass}) > high (${bands.high}) for 100 Hz sine`);
  assert.ok(bands.bins.length > 0);
});

test('34. shareLink encodes/decodes UTF-8 snapshots and rejects malformed hashes', async () => {
  const { encodeShareSnapshot, decodeShareSnapshot, buildShareUrl } = await import(
    '../ide/src/engine/shareLink'
  );
  const hash = encodeShareSnapshot({
    name: 'Nebula — Study #1',
    code: 'process { execute { R = u; G = v; B = 0.5; } }',
    params: { freq: 4.5, warp: 1.25 },
  });
  assert.ok(hash.startsWith('#s='));
  const decoded = decodeShareSnapshot(hash);
  assert.ok(decoded);
  assert.equal(decoded!.name, 'Nebula — Study #1');
  assert.equal(decoded!.params.freq, 4.5);
  assert.equal(decoded!.params.warp, 1.25);

  const url = buildShareUrl('https://example.com/studio#old', {
    name: 'Test',
    code: 'R=1',
    params: {},
  });
  assert.ok(url.startsWith('https://example.com/studio#s='));

  assert.equal(decodeShareSnapshot(''), null);
  assert.equal(decodeShareSnapshot('#other=123'), null);
  assert.equal(decodeShareSnapshot('#s=!!!notbase64!!!'), null);
});

test('35. encodeAnimatedGifBytes produces valid GIF89a header, NETSCAPE2.0 loop, and trailer', async () => {
  const { encodeAnimatedGifBytes } = await import('../ide/src/engine/gifEncoder');
  const w = 8;
  const h = 8;
  const frameA = new Uint8ClampedArray(w * h * 4);
  const frameB = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    frameA[i * 4] = 255;
    frameA[i * 4 + 3] = 255;
    frameB[i * 4 + 2] = 255;
    frameB[i * 4 + 3] = 255;
  }
  const bytes = encodeAnimatedGifBytes({
    width: w,
    height: h,
    frames: [{ rgba: frameA }, { rgba: frameB }],
    defaultDelayCs: 10,
    loopCount: 0,
  });
  const header = String.fromCharCode(...bytes.slice(0, 6));
  assert.equal(header, 'GIF89a');
  const asAscii = String.fromCharCode(...bytes);
  assert.ok(asAscii.includes('NETSCAPE2.0'), 'Expected NETSCAPE2.0 looping extension');
  assert.equal(bytes[bytes.length - 1], 0x3b, 'Expected GIF trailer byte 0x3b');
});

test('36. Interactive pointer/key globals are stripped while image input (sample_img/has_img) still dead-prunes cleanly', () => {
  // Plain shader emits no image texture uniforms
  const plain = compileFbmsl(`process { execute { R = u; G = v; B = 0.3; } } render { mode: visual; }`, 'msls');
  assert.equal(plain.success, true);
  const plainGlsl = compileFbmslToGlsl(plain.parseResult.program!);
  assert.equal(plainGlsl.success, true);
  assert.ok(!plainGlsl.usesImageInput);
  assert.ok(!plainGlsl.fragmentShader!.includes('uniform sampler2D u_userTex;'));

  // Stripped interactive input globals now fail semantic validation
  const stripped = compileFbmsl(
    `init { identity { duration: 2.0; } }
    process { execute { R = clamp(mx + my + md, 0, 1); G = 0; B = 0; } }
    render { mode: visual; }`,
    'msls'
  );
  assert.equal(stripped.success, false, 'Stripped pointer globals must not compile');
  assert.ok(stripped.diagnostics.some((d) => d.code === 'FBMSL_UNDEFINED_IDENT' || d.severity === 'error'));

  // Image input (has_img + sample_img) still emits uniforms cleanly
  const imgProg = compileFbmsl(
    `init { identity { duration: 2.0; } }
    process { execute {
      let tex = sample_img(u, v);
      R = clamp(has_img > 0.5 ? tex.r : u, 0, 1);
      G = clamp(tex.g, 0, 1);
      B = clamp(tex.b, 0, 1);
    } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(imgProg.success, true, JSON.stringify(imgProg.diagnostics));
  const imgGlsl = compileFbmslToGlsl(imgProg.parseResult.program!);
  assert.equal(imgGlsl.success, true, imgGlsl.error);
  assert.equal(imgGlsl.usesImageInput, true);
  assert.ok(imgGlsl.fragmentShader!.includes('uniform sampler2D u_userTex;'));
  assert.ok(imgGlsl.fragmentShader!.includes('uniform float u_hasUserTex;'));
  assert.ok(imgGlsl.fragmentShader!.includes('fb_sample_img('));

  // Local variable named has_img shadows built-in uniform
  const shadow = compileFbmsl(
    `process { execute { let has_img = 0.0; R = has_img; G = 0.25; B = 0.5; } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(shadow.success, true, JSON.stringify(shadow.diagnostics));
  const shadowGlsl = compileFbmslToGlsl(shadow.parseResult.program!);
  assert.equal(shadowGlsl.success, true);
  assert.ok(!shadowGlsl.usesImageInput, 'shadowed local has_img must not trigger u_userTex');
});

test('37. Post-FX grading helpers detect active settings and build safe CSS filters', async () => {
  const { DEFAULT_POST_FX, isPostFxActive, buildCssFilterForPostFx } = await import(
    '../ide/src/engine/postFx'
  );
  assert.equal(isPostFxActive(DEFAULT_POST_FX), false);
  assert.equal(buildCssFilterForPostFx(DEFAULT_POST_FX), undefined);

  const graded = {
    ...DEFAULT_POST_FX,
    enabled: true,
    exposure: 1.25,
    saturation: 1.4,
    bloom: 0.3,
  };
  assert.equal(isPostFxActive(graded), true);
  const css = buildCssFilterForPostFx(graded);
  assert.ok(css && css.includes('brightness(') && css.includes('saturate('));
});

test('38. Keyframe automation tracks evaluate linear/smooth/step easing and mutate cleanly', async () => {
  const {
    evaluateKeyframeTrack,
    upsertKeyframe,
    toggleKeyframeAt,
    cycleKeyframeEase,
  } = await import('../ide/src/engine/keyframes');

  assert.equal(evaluateKeyframeTrack([], 0.5), null);
  let track = upsertKeyframe(undefined, 0, 0, 'linear');
  track = upsertKeyframe(track, 1, 10, 'linear');
  assert.ok(Math.abs((evaluateKeyframeTrack(track, 0.25) ?? 0) - 2.5) < 1e-6);

  // Switch first keyframe to smoothstep (at u=0.25, s = 0.0625 * 2.5 = 0.15625)
  track = cycleKeyframeEase(track, 0, 0.02)!; // linear -> step
  assert.equal(track[0].ease, 'step');
  assert.equal(evaluateKeyframeTrack(track, 0.9), 0);

  track = toggleKeyframeAt(track, 0.5, 5, 'smooth');
  assert.equal(track.length, 3);
  // Toggling again near 0.5 removes it
  track = toggleKeyframeAt(track, 0.505, 5, 'smooth');
  assert.equal(track.length, 2);
});

test('39. formatFbmsl formats MSLS/MSLC deterministically, preserves strings/comments, and is idempotent', async () => {
  const { formatFbmsl } = await import('../languages/core/formatter');

  const messyMsls = `program Test "a,b"
init{
identity{
colorspace:RGB;
res:64x64;
}
}
process {
execute {
// keep comment,with,comma
R=u;   
G=clamp(v,0,1);
B=0.5 ;
}
}`;
  const formattedMsls = formatFbmsl(messyMsls, 'msls', 2);
  assert.ok(formattedMsls.includes('program Test "a,b"'), 'Comma inside string literal must be preserved');
  assert.ok(formattedMsls.includes('// keep comment,with,comma'), 'Comment must be preserved verbatim');
  assert.ok(formattedMsls.includes('  execute {'));
  assert.ok(formattedMsls.includes('    G=clamp(v, 0, 1);'));
  assert.ok(formattedMsls.includes('    B=0.5;'));
  assert.equal(formatFbmsl(formattedMsls, 'msls', 2), formattedMsls, 'MSLS formatting must be idempotent');
  assert.equal(compileFbmsl(formattedMsls, 'msls').success, true);

  const messyMslc = `@init
#Compact
cs=RGB res=64x64
@process
R=u
G=v
B=0.5
@render
out=visual`;
  const formattedMslc = formatFbmsl(messyMslc, 'mslc');
  assert.ok(formattedMslc.includes('\n\n@process\n'));
  assert.ok(formattedMslc.includes('\n\n@render\n'));
  assert.equal(formatFbmsl(formattedMslc, 'mslc'), formattedMslc, 'MSLC formatting must be idempotent');
  assert.equal(compileFbmsl(formattedMslc, 'mslc').success, true);
});

test('40. Reactive presets & inline feedback programs compile, round-trip, expose expected uniforms, and render non-blank output', () => {
  const expected: Array<{
    id: string;
    flag: 'usesFeedback' | 'usesAudioReactive' | 'usesImageInput';
    inline?: { code: string; variant: 'mslc' | 'msls' };
  }> = [
    {
      id: 'inline-feedback',
      flag: 'usesFeedback',
      inline: {
        variant: 'mslc',
        code: `@init
#FbCheck "Feedback Check"
cs=RGB res=64x64 dur=2.0
@process
p=prev_frame(x*0.98,y*0.98)
R=clamp(p.r*0.9+exp(-r*4.0),0.0,1.0)
G=clamp(p.g*0.9+0.25,0.0,1.0)
B=clamp(p.b*0.9+0.6,0.0,1.0)
@render
out=visual fmt=png clamp=on`,
      },
    },
    { id: 'preset-mslc-audio-reactor', flag: 'usesAudioReactive' },
    { id: 'preset-mslc-image-prism', flag: 'usesImageInput' },
  ];

  for (const spec of expected) {
    const preset = spec.inline ?? PRESET_PROGRAMS.find((p) => p.id === spec.id);
    assert.ok(preset, `Missing showcase preset ${spec.id}`);
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `${spec.id} failed: ${JSON.stringify(compiled.diagnostics)}`);

    const rt =
      preset.variant === 'msls'
        ? parseMsls(serializeMsls(compiled.parseResult.program!))
        : parseMslc(serializeMslc(compiled.parseResult.program!));
    assert.equal(
      rt.diagnostics.filter((d) => d.severity === 'error').length,
      0,
      `${spec.id} round-trip failed: ${JSON.stringify(rt.diagnostics)}`
    );

    if (spec.flag) {
      const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
      assert.equal(glsl.success, true, `${spec.id} GLSL error: ${glsl.error}`);
      assert.equal(glsl[spec.flag], true, `${spec.id} expected ${spec.flag} === true`);
      const out = new Float64Array(3);
      let energy = 0;
      for (let gy = 0; gy < 6; gy++) {
        for (let gx = 0; gx < 6; gx++) {
          compiled.executor!.evaluateField((gx / 5) * 2 - 1, (gy / 5) * 2 - 1, gx / 5, gy / 5, 0.35, {}, out);
          energy += Math.abs(out[0]) + Math.abs(out[1]) + Math.abs(out[2]);
        }
      }
      assert.ok(energy > 0.5, `${spec.id} rendered blank frame (energy=${energy})`);
    } else {
      const pts = compiled.executor!.renderCurvePoints(128, 0.35, {});
      let curveEnergy = 0;
      for (let i = 0; i < pts.length; i++) curveEnergy += Math.abs(pts[i]);
      assert.ok(curveEnergy > 1, `${spec.id} curve output appears blank (energy=${curveEnergy})`);
    }
  }
});

test('41. 3D SDF and audio DSP stdlib primitives evaluate accurately and emit GLSL helpers', () => {
  const sdfProg = `program SdfCheck "SDF Check"
init { identity { colorspace: RGB; res: 64x64; duration: 1.0; } }
process {
  execute {
    let sp = sd_sphere(x, y, 0.0, 0.5);
    let bx = sd_round_box(x, y, 0.0, 0.3, 0.3, 0.3, 0.05);
    let tr = sd_torus(rot2x(x, y, 0.5), rot2y(x, y, 0.5), 0.0, 0.45, 0.15);
    let d = smin(sp, smin(bx, tr, 0.1), 0.1);
    let g = smoothstep(0.05, -0.05, d);
    R = g; G = clamp(op_rep(x, 0.5) + 0.5, 0.0, 1.0); B = max(0.0, sd_octahedron(x, y, 0.0, 0.4));
  }
}
render { mode: visual; format: png; clamp: true; }`;
  const sdfCompiled = compileFbmsl(sdfProg, 'msls');
  assert.equal(sdfCompiled.success, true, JSON.stringify(sdfCompiled.diagnostics));
  const out = new Float64Array(3);
  sdfCompiled.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(out[0] > 0.9, 'Center of SDF sphere should be inside (R > 0.9)');
  const sdfGlsl = compileFbmslToGlsl(sdfCompiled.parseResult.program!);
  assert.equal(sdfGlsl.success, true, sdfGlsl.error);
  assert.ok(sdfGlsl.fragmentShader!.includes('fb_sd_sphere('));
  assert.ok(sdfGlsl.fragmentShader!.includes('fb_sd_torus('));
  assert.ok(sdfGlsl.fragmentShader!.includes('fb_smin('));

  const dspProg = `@init
#DspCheck "DSP Check"
cs=GRAY sr=44100 dur=0.5
@process
hz=midi_hz(69.0)
gate=euclid(0.0,3.0,8.0)
s1=fold(fm_osc(t,hz,hz*2.0,1.2),1.5)*env_ar(t,0.005,0.2)*gate
A(t)=bitcrush(soft_clip(cheby(s1,2.0),2.0),8.0)
@render
out=audio fmt=wav clamp=on`;
  const dspCompiled = compileFbmsl(dspProg, 'mslc');
  assert.equal(dspCompiled.success, true, JSON.stringify(dspCompiled.diagnostics));
  const buf = dspCompiled.executor!.renderAudioBuffer(1024, 44100, {});
  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  assert.ok(peak > 0.05 && peak <= 1.001, `Unexpected DSP peak=${peak}`);
});

test('42. Multi-pass buffer blocks parse, round-trip, validate errors, and compile to ordered GLSL passes', () => {
  const mpMsls = `program MpTest "MP Test"
init { identity { colorspace: RGB; res: 64x64; duration: 2.0; } }
process {
  buffer trail {
    let p = sample_buf(trail, x, y);
    R = p.r * 0.9 + exp(-r * r * 10.0);
    G = p.g * 0.9;
    B = p.b * 0.9 + 0.1;
  }
  execute {
    let c = sample_buf(trail, x, y);
    R = c.r; G = c.g; B = c.b;
  }
}
render { mode: visual; format: png; clamp: true; }`;
  const compiled = compileFbmsl(mpMsls, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const prog = compiled.parseResult.program!;
  assert.equal(prog.process.buffers?.length, 1);
  assert.equal(isFbmslProgramStatic(prog), false, 'Multi-pass buffer program must be dynamic');

  const rt = parseMsls(serializeMsls(prog));
  assert.equal(rt.diagnostics.filter((d) => d.severity === 'error').length, 0, JSON.stringify(rt.diagnostics));
  assert.equal(rt.program?.process.buffers?.length, 1);

  const glsl = compileFbmslToGlsl(prog);
  assert.equal(glsl.success, true, glsl.error);
  assert.equal(glsl.usesMultiPass, true);
  assert.equal(glsl.passes?.length, 2);
  assert.equal(glsl.passes![0].name, 'trail');
  assert.equal(glsl.passes![1].isMain, true);
  assert.ok(glsl.passes![1].fragmentShader.includes('u_buf_0'));

  // Duplicate buffer error
  const dupProg = mpMsls.replace(
    '  execute {',
    '  buffer trail {\n    R = 0.0; G = 0.0; B = 0.0;\n  }\n  execute {'
  );
  const dupRes = compileFbmsl(dupProg, 'msls');
  assert.equal(dupRes.success, false);
  assert.ok(dupRes.diagnostics.some((d) => d.code === 'FBMSL_DUPLICATE_BUFFER'));

  // Unknown buffer error
  const unkProg = mpMsls.replace('sample_buf(trail, x, y);', 'sample_buf(missingBuf, x, y);');
  const unkRes = compileFbmsl(unkProg, 'msls');
  assert.equal(unkRes.success, false);
  assert.ok(unkRes.diagnostics.some((d) => d.code === 'FBMSL_UNKNOWN_BUFFER'));
});

test('43. Colored multi-stroke curves render distinct strokes and encode colored SVG paths', async () => {
  const { encodeCurveStrokesSvg } = await import('../ide/src/engine/mediaExport');
  const curveProg = `@init
#MultiStroke "Multi Stroke"
cs=RGB res=400x400 dur=2.0
@process
sid=s<3.14159 ? 0.0 : 1.0
ang=s*2.0
px=cos(ang)*(sid<0.5 ? 0.7 : 0.4)
py=sin(ang)*(sid<0.5 ? 0.7 : 0.4)
=> stroke(px,py,sid,sid<0.5 ? 1.0 : 0.0,sid<0.5 ? 0.2 : 0.9,sid<0.5 ? 0.3 : 1.0,2.2)
@render
out=curve fmt=svg clamp=off`;
  const compiled = compileFbmsl(curveProg, 'mslc');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.executor!.hasColoredStrokes, true);
  const strokes = compiled.executor!.renderCurveStrokes!(120, 0, {});
  assert.ok(strokes.length >= 2, `Expected >= 2 strokes, got ${strokes.length}`);

  const svg = encodeCurveStrokesSvg(strokes, 400, 400, 'Multi Stroke');
  const text = await svg.blob.text();
  const pathCount = (text.match(/<path\b/g) ?? []).length;
  assert.ok(pathCount >= 2, `Expected >= 2 <path> elements in SVG, got ${pathCount}`);
  assert.ok(text.includes('#ff334d') || text.includes('#00e6ff'), 'Expected stroke hex colors in SVG');
});

test('44. computeExportDimensions supports source, 2x, 1080p, 4K, even alignment, and GPU clamping', async () => {
  const { computeExportDimensions } = await import('../ide/src/engine/mediaExport');
  const src = computeExportDimensions(512, 512, { preset: 'source', supersample: 1 }, 4096, false);
  assert.equal(src.targetWidth, 512);
  assert.equal(src.renderWidth, 512);

  const twoX = computeExportDimensions(512, 512, { preset: '2x', supersample: 2 }, 4096, false);
  assert.equal(twoX.targetWidth, 1024);
  assert.equal(twoX.renderWidth, 2048);
  assert.equal(twoX.effectiveSupersample, 2);

  const hd = computeExportDimensions(640, 360, { preset: '1080p', supersample: 1 }, 4096, true);
  assert.equal(hd.targetWidth, 1920);
  assert.equal(hd.targetHeight, 1080);

  const fourK = computeExportDimensions(513, 513, { preset: '4k', supersample: 4 }, 4096, true);
  assert.equal(fourK.targetWidth % 2, 0);
  assert.equal(fourK.targetHeight % 2, 0);
  assert.equal(fourK.effectiveSupersample, 1);
  assert.equal(fourK.clampedByGpu, true);
});

test('45. All 4 new showcase presets (SDF, Euclidean DSP, Multi-Pass Bloom, Prismatic Spirograph) compile and round-trip', () => {
  const showcaseIds = [
    'preset-mslc-sdf-sculpture',
    'preset-mslc-euclid-wavefold',
    'preset-mslc-multipass-bloom',
    'preset-mslc-prismatic-spirograph',
  ];
  for (const id of showcaseIds) {
    const preset = PRESET_PROGRAMS.find((p) => p.id === id);
    assert.ok(preset, `Missing showcase preset ${id}`);
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `${id} failed: ${JSON.stringify(compiled.diagnostics)}`);

    const rt =
      preset.variant === 'msls'
        ? parseMsls(serializeMsls(compiled.parseResult.program!))
        : parseMslc(serializeMslc(compiled.parseResult.program!));
    assert.equal(
      rt.diagnostics.filter((d) => d.severity === 'error').length,
      0,
      `${id} round-trip failed: ${JSON.stringify(rt.diagnostics)}`
    );

    if (preset.domain === 'visual') {
      const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
      assert.equal(glsl.success, true, `${id} GLSL failed: ${glsl.error}`);
      if (id === 'preset-mslc-multipass-bloom') {
        assert.equal(glsl.usesMultiPass, true);
        assert.equal(glsl.passes?.length, 5);
      }
    } else if (preset.domain === 'curve') {
      assert.equal(compiled.executor!.hasColoredStrokes, true);
      const strokes = compiled.executor!.renderCurveStrokes!(240, 0.25, {});
      assert.ok(strokes.length >= 3, `${id} expected >= 3 colored strokes, got ${strokes.length}`);
    } else if (preset.domain === 'audio') {
      const samples = compiled.executor!.renderAudioBuffer(4096, 44100, {});
      let energy = 0;
      for (let i = 0; i < samples.length; i++) energy += Math.abs(samples[i]);
      assert.ok(energy > 5, `${id} audio rendered near-silent (energy=${energy})`);
    }
  }
});

test('46. Emmet boilerplates expand to valid zero-error programs in both MSLS and MSLC', () => {
  const boilerplates = ['!', 'fbmsl', 'vis', 'vis:hsv:640x360', 'vis:gray:256x256', 'aud', 'aud:48000', 'av', 'av:rgb:320x240', 'curve', 'curve:stroke', 'sdf', 'mp', 'fb'];
  for (const variant of ['msls', 'mslc'] as const) {
    for (const abbr of boilerplates) {
      const exp = expandEmmetAbbreviation(abbr, variant);
      assert.ok(exp, `Expected expansion for ${abbr} (${variant})`);
      assert.ok(exp!.selStart >= 0 && exp!.selEnd >= exp!.selStart && exp!.selEnd <= exp!.text.length, `Invalid tabstop range for ${abbr} (${variant})`);
      const compiled = compileFbmsl(exp!.text, variant);
      const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
      assert.equal(
        errors.length,
        0,
        `Emmet ${abbr} (${variant}) failed to compile: ${JSON.stringify(errors)}\n${exp!.text}`
      );
    }
  }
});

test('47. Emmet block/output/DSP abbreviations, modifiers, and autocomplete suggestions work cleanly', () => {
  const mslsBuf = expandEmmetAbbreviation('buf:glow', 'msls');
  assert.ok(mslsBuf && mslsBuf.text.includes('buffer glow {') && mslsBuf.text.includes('sample_buf(glow'));

  const mslcFn = expandEmmetAbbreviation('fn:wave(x,t)', 'mslc');
  assert.ok(mslcFn && mslcFn.text.startsWith('wave(x,t)='));

  const mslsParam = expandEmmetAbbreviation('param:speed=1.5[0..5:0.1]', 'msls');
  assert.equal(mslsParam?.text, 'param speed = 1.5 in [0, 5] step 0.1;');

  const mslcParam = expandEmmetAbbreviation('p:gain=0.8[0..2:0.05]', 'mslc');
  assert.equal(mslcParam?.text, '@gain=0.8[0..2:0.05]');

  const tok = getEmmetTokenBeforeCaret('  vis:hsv:512x512', 17);
  assert.equal(tok.token, 'vis:hsv:512x512');
  assert.equal(tok.indent, '  ');

  const suggestions = getEmmetSuggestions('vis:hsv', 'msls');
  assert.ok(suggestions.length > 0 && suggestions[0].abbr === 'vis:hsv');

  const allSuggestions = getEmmetSuggestions('', 'mslc');
  assert.ok(allSuggestions.length === EMMET_CATALOG.length);

  assert.equal(expandEmmetAbbreviation('not_an_emmet_token_xyz', 'msls'), null);
  assert.ok(expandEmmetAbbreviation('out:stroke', 'mslc')?.text.includes('stroke('));
  assert.ok(expandEmmetAbbreviation('euclid', 'msls')?.text.includes('euclid('));
  assert.ok(expandEmmetAbbreviation('fm', 'mslc')?.text.includes('fm_osc('));
});

test('48. Folder helper sorts directories first and detects FBMSL source files', () => {
  const sorted = sortFolderEntries([
    { name: 'zeta.msls', kind: 'file', relativePath: 'zeta.msls' },
    { name: 'sketches', kind: 'directory', relativePath: 'sketches', children: [] },
    { name: 'alpha.mslc', kind: 'file', relativePath: 'alpha.mslc' },
    { name: 'Audio', kind: 'directory', relativePath: 'Audio', children: [] },
  ]);
  assert.deepEqual(
    sorted.map((e) => e.name),
    ['Audio', 'sketches', 'alpha.mslc', 'zeta.msls']
  );
  assert.equal(isFbmslFilename('wave.msls'), true);
  assert.equal(isFbmslFilename('synth.MSLC'), true);
  assert.equal(isFbmslFilename('notes.txt'), false);
});

test('49. HSL Emmet abbreviations (vis:hsl, av:hsl, out:hsl, hsl) and HSL Iridescent Silk preset work cleanly', () => {
  for (const variant of ['msls', 'mslc'] as const) {
    for (const abbr of ['vis:hsl', 'vis:hsl:512x512', 'hsl:vis', 'av:hsl']) {
      const exp = expandEmmetAbbreviation(abbr, variant);
      assert.ok(exp, `Expected expansion for ${abbr} (${variant})`);
      assert.ok(exp!.text.includes('L'), `Expected L channel in ${abbr} (${variant}):\n${exp!.text}`);
      assert.ok(!/\bV\s*[\(=]/.test(exp!.text), `Unexpected V channel in HSL template ${abbr} (${variant}):\n${exp!.text}`);
      const compiled = compileFbmsl(exp!.text, variant);
      const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
      assert.equal(errors.length, 0, `${abbr} (${variant}) failed: ${JSON.stringify(errors)}`);
    }
    const outHsl = expandEmmetAbbreviation('out:hsl', variant);
    assert.ok(outHsl && outHsl.text.includes('H') && outHsl.text.includes('S') && outHsl.text.includes('L'));
    const hslCtor = expandEmmetAbbreviation('hsl', variant);
    assert.ok(hslCtor && hslCtor.text.includes('hsl('));
  }

  const preset = {
    variant: 'mslc' as const,
    code: `@init
#HslTest "HSL Test"
cs=HSL res=64x64 dur=2.0
@process
H(x,y,t)=fract(u+t*0.1)
S(x,y,t)=0.85
L(x,y,t)=clamp(0.1+0.8*v,0.05,0.95)
@render
out=visual fmt=png clamp=on`,
  };
  const compiled = compileFbmsl(preset.code, preset.variant);
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.parseResult.program!.init.identity.colorSpace, 'HSL');

  const rt = parseMslc(serializeMslc(compiled.parseResult.program!));
  assert.equal(rt.diagnostics.filter((d) => d.severity === 'error').length, 0);

  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.ok(glsl.fragmentShader!.includes('fb_hsl_to_rgb('), 'Expected fb_hsl_to_rgb in GLSL output');

  const px = new Uint8ClampedArray(32 * 32 * 4);
  compiled.executor!.renderFieldBuffer(32, 32, 0.5, {}, px);
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }
  assert.ok(maxLum - minLum > 80, `Expected vivid HSL Silk contrast, got ${minLum}..${maxLum}`);
});

test('50. Nested folder/file path resolution and full disk CRUD + workspace sync work cleanly', async () => {
  // Pure path helpers
  const folders: WorkspaceFolder[] = [
    { id: 'f1', name: 'shaders', parentId: null, createdAt: 1 },
    { id: 'f2', name: 'sdf', parentId: 'f1', createdAt: 2 },
  ];
  assert.equal(getFolderRelativePath('f1', folders), 'shaders');
  assert.equal(getFolderRelativePath('f2', folders), 'shaders/sdf');
  assert.equal(
    getFileRelativePath({ filename: 'orb.mslc', parentId: 'f2', isPreset: false }, folders),
    'shaders/sdf/orb.mslc'
  );
  assert.equal(
    getFileRelativePath({ filename: 'orb2.mslc', parentId: null, diskPath: 'ext/old/orb.mslc', isPreset: false }, folders),
    'ext/old/orb2.mslc'
  );
  assert.deepEqual(splitParentAndName('a/b/c.mslc'), { parentPath: 'a/b', name: 'c.mslc' });
  assert.equal(joinRelativePath('a/b/', '/c.mslc'), 'a/b/c.mslc');

  // Minimal in-memory FileSystemDirectoryHandle mock verifying full CRUD & sync
  type MockFile = { kind: 'file'; name: string; content: string };
  type MockDir = { kind: 'directory'; name: string; map: Map<string, MockFile | MockDir> };
  const makeFileHandle = (node: MockFile) => ({
    kind: 'file' as const,
    name: node.name,
    getFile: async () => new Blob([node.content], { type: 'text/plain' }),
    createWritable: async () => {
      let buf = '';
      return {
        write: async (data: string | Blob) => {
          buf = typeof data === 'string' ? data : await data.text();
        },
        close: async () => {
          node.content = buf;
        },
      };
    },
  });
  const makeDirHandle = (node: MockDir): FileSystemDirectoryHandle =>
    ({
      kind: 'directory' as const,
      name: node.name,
      async *values() {
        for (const child of node.map.values()) {
          yield child.kind === 'directory' ? makeDirHandle(child) : makeFileHandle(child);
        }
      },
      async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
        const existing = node.map.get(name);
        if (existing) {
          if (existing.kind !== 'directory') throw new Error(`Not a directory: ${name}`);
          return makeDirHandle(existing);
        }
        if (!opts?.create) throw new Error(`Directory not found: ${name}`);
        const created: MockDir = { kind: 'directory', name, map: new Map() };
        node.map.set(name, created);
        return makeDirHandle(created);
      },
      async getFileHandle(name: string, opts?: { create?: boolean }) {
        const existing = node.map.get(name);
        if (existing) {
          if (existing.kind !== 'file') throw new Error(`Not a file: ${name}`);
          return makeFileHandle(existing);
        }
        if (!opts?.create) throw new Error(`File not found: ${name}`);
        const created: MockFile = { kind: 'file', name, content: '' };
        node.map.set(name, created);
        return makeFileHandle(created);
      },
      async removeEntry(name: string, opts?: { recursive?: boolean }) {
        const target = node.map.get(name);
        if (!target) throw new Error(`Not found: ${name}`);
        if (target.kind === 'directory' && target.map.size > 0 && !opts?.recursive) {
          throw new Error('Directory not empty');
        }
        node.map.delete(name);
      },
    }) as unknown as FileSystemDirectoryHandle;

  const rootNode: MockDir = { kind: 'directory', name: 'project', map: new Map() };
  const root = makeDirHandle(rootNode);

  // Sync full nested workspace
  const summary = await syncWorkspaceToDirectory(root, folders, [
    {
      id: 'p1',
      name: 'Orb',
      filename: 'orb.mslc',
      variant: 'mslc',
      domain: 'visual',
      parentId: 'f2',
      code: '@init\ncs=RGB\n@process\nR=1\nG=0\nB=0\n@render\nout=visual',
      updatedAt: 1,
    },
  ]);
  assert.equal(summary.folderCount, 2);
  assert.equal(summary.fileCount, 1);
  assert.ok((await readFileFromDirectory(root, 'shaders/sdf/orb.mslc')).includes('R=1'));

  // Create empty subfolder + rename file + move file + rename dir + delete
  await createDirectoryInDirectory(root, 'archive');
  const renamed = await renameEntryInDirectory(root, 'shaders/sdf/orb.mslc', 'sphere.mslc', 'file');
  assert.equal(renamed, 'shaders/sdf/sphere.mslc');
  await moveEntryInDirectory(root, 'shaders/sdf/sphere.mslc', 'archive/sphere.mslc', 'file');
  assert.ok((await readFileFromDirectory(root, 'archive/sphere.mslc')).includes('R=1'));
  await renameEntryInDirectory(root, 'archive', 'saved', 'directory');
  assert.ok((await readFileFromDirectory(root, 'saved/sphere.mslc')).includes('R=1'));
  const tree = await readDirectoryTree(root);
  assert.deepEqual(
    tree.map((e) => e.name),
    ['saved', 'shaders']
  );
  await removeEntryFromDirectory(root, 'saved', 'directory');
  assert.deepEqual(
    (await readDirectoryTree(root)).map((e) => e.name),
    ['shaders']
  );

  // Filter disk tree matches nested files and auto-expands ancestors
  const filtered = filterFolderEntries(
    [
      {
        name: 'fractals',
        kind: 'directory',
        relativePath: 'fractals',
        children: [{ name: 'kifs.mslc', kind: 'file', relativePath: 'fractals/kifs.mslc' }],
      },
      { name: 'wave.msls', kind: 'file', relativePath: 'wave.msls' },
    ],
    'kifs'
  );
  assert.equal(filtered.entries.length, 1);
  assert.equal(filtered.entries[0].name, 'fractals');
  assert.equal(filtered.entries[0].children?.length, 1);
  assert.equal(filtered.entries[0].children![0].name, 'kifs.mslc');
  assert.equal(filtered.autoExpandPaths.has('fractals'), true);
});

test('52. Post block parsing, round-trip serialization, and MSLS <-> MSLC conversion preserve stages, masks, and kernels', () => {
  const mslsSrc = `program PostDemo "Post Pipeline Demo"
init {
  identity {
    colorspace: RGB;
    resolution: 64x64;
  }
}
process {
  execute {
    mask hi = smoothstep(0.4, 0.9, u);
    R = u;
    G = v;
    B = 0.25;
  }
}
post {
  kernel g = k_gauss(1, 0.9);
  mask lum = luma(in);
  stage halo mask hi channels R, G blend {
    out = in + convolve(in, g) * 0.25;
  }
  stage tint isolate {
    out = rgb(lum, lum, 1.0);
  }
}
render {
  mode: visual;
  format: png;
  clamp: true;
}`;
  const parsed = parseMsls(mslsSrc);
  const errs = parsed.diagnostics.filter((d) => d.severity === 'error');
  assert.equal(errs.length, 0, JSON.stringify(errs));
  assert.ok(parsed.program?.post?.present);
  assert.equal(parsed.program!.process.masks?.length, 1);
  assert.equal(parsed.program!.post!.items.length, 4);

  const info = classifyPostBlock(parsed.program!);
  assert.equal(info.hasPost, true);
  assert.equal(info.hasVisualPost, true);
  assert.ok(info.maskNames.includes('hi'));
  assert.ok(info.maskNames.includes('lum'));

  // Round-trip MSLS
  const rtMsls = parseMsls(serializeMsls(parsed.program!));
  assert.equal(rtMsls.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.equal(rtMsls.program!.post!.items.length, 4);

  // Convert MSLS -> MSLC -> parse -> serialize
  const toMslc = convertFbmsl(mslsSrc, 'msls', 'mslc');
  assert.equal(toMslc.success, true, JSON.stringify(toMslc.diagnostics));
  assert.ok(toMslc.output.includes('@post'), 'Expected @post paragraph in converted MSLC');
  const parsedMslc = parseMslc(toMslc.output);
  assert.equal(parsedMslc.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.equal(parsedMslc.program!.post!.items.length, 4);
});

test('53. Fixed 1D/2D array math, reductions, and convolution kernel generators produce exact results', () => {
  const a = makeArray1D([1, 2, 3]);
  const b = makeArray1D([4, 5, 6]);
  assert.equal(sumArray(a), 6);
  assert.equal(meanArray(a), 2);
  assert.equal(dotArrays(a, b), 32);

  const m = makeArray2D(2, 3, [1, 2, 3, 4, 5, 6]);
  const mt = transposeArray(m);
  assert.deepEqual(mt.dims, [3, 2]);
  assert.deepEqual(mt.data, [1, 4, 2, 5, 3, 6]);

  const g1 = kGauss(2, 1.0);
  assert.deepEqual(g1.dims, [5]);
  assert.ok(Math.abs(sumArray(g1) - 1.0) < 1e-6);

  const g2 = kGauss2D(1, 0.9);
  assert.deepEqual(g2.dims, [3, 3]);
  assert.ok(Math.abs(sumArray(g2) - 1.0) < 1e-5);
  assert.deepEqual(outerArray(makeArray1D([1, 2]), makeArray1D([3, 4])).data, [3, 4, 6, 8]);

  assert.ok(Math.abs(sumArray(kBox(3)) - 1.0) < 1e-6);
  assert.ok(Math.abs(sumArray(kMotion(5, 0.35)) - 1.0) < 1e-6);
  assert.equal(sumArray(kSobelX()), 0);
  assert.equal(sumArray(kSobelY()), 0);
  assert.ok(Math.abs(sumArray(kSharpen(0.8)) - 1.0) < 1e-6);
  assert.ok(Math.abs(sumArray(normalizeArray(makeArray1D([2, 6, 2]))) - 1.0) < 1e-6);
});

test('54. Deterministic procedural ASCII glyph atlas and coverage masking work without fonts', () => {
  const atlas = buildAsciiAtlas('dense');
  assert.equal(atlas.height, 8);
  assert.equal(atlas.width, atlas.glyphCount * 8);
  assert.equal(atlas.data.length, atlas.width * atlas.height * 4);

  // Space (value=0) should be blank everywhere; '@' (value=1) should have ink coverage
  const spaceCov = sampleAsciiCoverage('dense', 0.0, 0.5, 0.5, false);
  assert.equal(spaceCov, 0);
  let blockInk = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      blockInk += sampleAsciiCoverage('blocks', 1.0, (x + 0.5) / 8, (y + 0.5) / 8, false);
    }
  }
  assert.ok(blockInk > 20, `Expected solid full-block glyph ink, got ${blockInk}`);

  // Invert flips blank <-> solid
  const invCov = sampleAsciiCoverage('blocks', 0.0, 0.5, 0.5, true);
  assert.ok(invCov > 0.5);

  // Custom glyph literal works
  const custom = buildAsciiAtlas(' .+#@');
  assert.equal(custom.glyphCount, 5);
});

test('55. Visual post-processing supports separable convolution parity, channel targeting, and skipPost bypass', () => {
  // Separable 1D Gaussian equals 2D outer-product Gaussian on a 16x16 impulse image
  const w = 16;
  const h = 16;
  const src = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) src[i * 4 + 3] = 1;
  const centerIdx = (8 * w + 8) * 4;
  src[centerIdx] = 1;
  src[centerIdx + 1] = 0.5;
  src[centerIdx + 2] = 0.25;

  const g1 = kGauss(1, 0.85);
  const g2 = outerArray(g1, g1);
  const outSep = convolveRgbaBuffer(src, w, h, g1, 'clamp');
  const out2d = convolveRgbaBuffer(src, w, h, g2, 'clamp');
  for (let i = 0; i < src.length; i += 4) {
    assert.ok(Math.abs(outSep[i] - out2d[i]) < 1e-4);
    assert.ok(Math.abs(outSep[i + 1] - out2d[i + 1]) < 1e-4);
  }

  // Channel targeting (ch=R only modifies R, leaves G/B untouched) + skipPost bypass
  const prog = parseMsls(`program ChMask "Channel Mask Test"
init {
  identity { colorspace: RGB; resolution: 16x16; }
}
process {
  execute {
    R = 0.2;
    G = 0.4;
    B = 0.8;
  }
}
post {
  stage red_only channels R blend {
    out = rgb(0.9, 0.0, 0.0);
  }
}
render { mode: visual; clamp: true; }`);
  assert.equal(prog.diagnostics.filter((d) => d.severity === 'error').length, 0);
  const exec = createFbmslExecutor(prog.program!);
  assert.equal(exec.hasVisualPost, true);

  const wet = new Uint8ClampedArray(16 * 16 * 4);
  const dry = new Uint8ClampedArray(16 * 16 * 4);
  exec.renderFieldBuffer(16, 16, 0, {}, wet);
  exec.renderFieldBuffer(16, 16, 0, {}, dry, { skipPost: true });

  // Dry buffer keeps R=0.2 (~51), G=0.4 (~102), B=0.8 (~204)
  assert.ok(Math.abs(dry[0] - 51) <= 2);
  assert.ok(Math.abs(dry[1] - 102) <= 2);
  assert.ok(Math.abs(dry[2] - 204) <= 2);
  // Wet buffer updates ONLY R to ~229, leaving G/B untouched
  assert.ok(Math.abs(wet[0] - 229) <= 2);
  assert.ok(Math.abs(wet[1] - 102) <= 2);
  assert.ok(Math.abs(wet[2] - 204) <= 2);
});

test('56. Audio post-processing DSP chain processes FIR, echo, filter, and limiter with dry/wet bypass', () => {
  const src = `@init
#AudioPostDemo "Audio Post Demo"
cs=GRAY dur=0.5 sr=16000
@process
=> sin(TAU*440*t)*0.95
@post
kernel smooth=norm([1,2,3,2,1])
stage fir blend {
  out=convolve_audio(sig,smooth)
}
stage echo blend {
  out=delay_echo(sig,0.08,0.4,0.35)
}
stage lp blend {
  out=lowpass(sig,1800)
}
stage lim blend {
  out=limiter(sig,0.8)
}
@render
out=audio fmt=wav clamp=on`;
  const compiled = compileFbmsl(src, 'mslc');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.executor!.hasAudioPost, true);

  const wet = compiled.executor!.renderAudioBuffer(8000, 16000, {});
  const dry = compiled.executor!.renderAudioBuffer(8000, 16000, {}, { skipPost: true });
  let diffSum = 0;
  let maxWet = 0;
  for (let i = 0; i < wet.length; i++) {
    diffSum += Math.abs(wet[i] - dry[i]);
    if (Math.abs(wet[i]) > maxWet) maxWet = Math.abs(wet[i]);
  }
  assert.ok(diffSum > 50, `Expected audible difference between wet and dry buffers, got ${diffSum}`);
  assert.ok(maxWet <= 1.0, `Expected bounded limited output, got ${maxWet}`);
});

test('57. All 36 curated presets are sorted alphabetically, parse cleanly, compile to GLSL where visual/av, and showcase new features', () => {
  assert.equal(PRESET_PROGRAMS.length, 36);
  assert.ok(PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-ascii-mask-lab'), 'Expected ASCII Luminance & Mask Lab');
  assert.ok(PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-declarative-audio'), 'Expected Declarative Audio Export');
  assert.ok(PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-layered-dictionary'), 'Expected Layered Scene Dictionary');
  assert.ok(PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-synthwave-fuji'), 'Expected Synthwave Fuji Sunset');
  assert.ok(PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-voronoi-noise'), 'Expected Voronoi & Warped Noise');
  // Assert alphabetical sorting by display name (case-insensitive)
  for (let i = 1; i < PRESET_PROGRAMS.length; i++) {
    const prev = PRESET_PROGRAMS[i - 1].name;
    const curr = PRESET_PROGRAMS[i].name;
    assert.ok(
      prev.localeCompare(curr, 'en', { sensitivity: 'base' }) <= 0,
      `Presets not sorted alphabetically at index ${i}: "${prev}" should come after "${curr}"`
    );
  }
  assert.equal(
    PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-synthwave-drive'),
    undefined,
    'Outrun Midnight Drive should be removed'
  );
  const asciiAvPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-ascii-invert-pulse');
  const customKernelPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-custom-kernel-studio');
  const fxLabPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-post-fx-lab');
  const speechPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-speech-synth');
  const humanVoicePreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-human-voice');
  const opticsPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-spectral-optics');
  const trackerPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-tracker-pulse');
  const temporalPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-temporal-flow');
  const macroGlyphPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-macro-glyph-av');
  const reliefPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-autodiff-relief');
  const liquidPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-liquid-tank');
  const raymarchPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-formula-raymarch');
  const geoSynthPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-geometry-synth');
  const phonkPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-midnight-phonk');
  const brPhonkPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-brazilian-phonk');
  const dnbPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-liquid-dnb');
  assert.ok(
    asciiAvPreset && customKernelPreset && fxLabPreset && speechPreset && humanVoicePreset &&
    opticsPreset && trackerPreset && temporalPreset && macroGlyphPreset && reliefPreset && liquidPreset &&
    raymarchPreset && geoSynthPreset && phonkPreset && brPhonkPreset && dnbPreset,
    'Expected all curated showcase presets'
  );

  for (const preset of PRESET_PROGRAMS) {
    const compiled = compileFbmsl(preset.code, preset.variant);
    const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
    assert.equal(errors.length, 0, `${preset.id} errors: ${JSON.stringify(errors)}`);
    const allowsOmittedPost = preset.id === 'preset-msls-voronoi-noise' || preset.id === 'preset-mslc-synthwave-fuji';
    if (!allowsOmittedPost) {
      assert.ok(compiled.parseResult.program?.post?.present, `${preset.id} should include a post block`);
    } else {
      assert.equal(compiled.parseResult.program?.post?.present ?? false, false, `${preset.id} intentionally omits post`);
    }
    if (preset.domain === 'visual' || preset.domain === 'av') {
      const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
      assert.equal(glsl.success, true, `${preset.id} GLSL error: ${glsl.error}`);
      if (!allowsOmittedPost) {
        assert.equal(glsl.hasVisualPost, true, `${preset.id} should compile visual post passes`);
        assert.ok((glsl.passes?.length ?? 0) >= 2, `${preset.id} should emit dry + post passes`);
        assert.equal(typeof glsl.dryPassIndex, 'number');
      }
    }
  }
  const asciiGlsl = compileFbmslToGlsl(compileFbmsl(asciiAvPreset!.code, asciiAvPreset!.variant).parseResult.program!);
  assert.ok((asciiGlsl.asciiAtlases?.length ?? 0) >= 1, 'Expected procedural ASCII atlas in GPU compile result');
});

test('58. ASCII mask fractional size (0 < size < 1) scales proportionally with resolution and raises px cap to 256', () => {
  const src = `
@init
#AsciiScale "ASCII Scale"
cs=RGB res=128x128 dur=1.0
@sz=0.25[0.01..200.0:0.01]

@process
R=0.8
G=0.8
B=0.8

@post
mask m=ascii_mask("blocks",0.9,sz,0.0)
stage s blend {
  out=rgb(m,m,m)
}

@render
out=visual fmt=png clamp=on
`;
  const compiled = compileFbmsl(src, 'mslc');
  assert.equal(compiled.diagnostics.filter((d) => d.severity === 'error').length, 0);

  // At 64x64 with sz=0.25 -> 16px cells; at 128x128 with sz=0.25 -> 32px cells
  const pxSmall = new Uint8ClampedArray(64 * 64 * 4);
  const pxLarge = new Uint8ClampedArray(128 * 128 * 4);
  compiled.executor!.renderFieldBuffer(64, 64, 0, { sz: 0.25 }, pxSmall);
  compiled.executor!.renderFieldBuffer(128, 128, 0, { sz: 0.25 }, pxLarge);

  // Compare exact same normalized sample position (pxSmall[x, y] vs pxLarge[2x, 2y])
  let matches = 0;
  let total = 0;
  for (let y = 0; y < 64; y += 2) {
    for (let x = 0; x < 64; x += 2) {
      const a = pxSmall[(y * 64 + x) * 4];
      const b = pxLarge[((y * 2) * 128 + x * 2) * 4];
      if (a === b) matches++;
      total++;
    }
  }
  assert.ok(matches / total > 0.95, `Expected fractional ASCII grid to match across 2x resolution, got ${matches}/${total}`);

  // Verify GLSL emits u_res scaling and 256.0 clamp
  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true);
  const postSrc = glsl.passes!.map((p) => p.fragmentShader).join('\n');
  assert.ok(postSrc.includes('clamp(rawCs, 2.0, 256.0)'), 'Expected raised 256px clamp in GLSL');
  assert.ok(postSrc.includes('cellSize * min(res.x, res.y)'), 'Expected resolution-relative sizing in GLSL');
});

test('59. Large 11x11+ kernels use RGBA32F GPU kernelTextures and new post primitives match CPU execution', () => {
  const src = `
program PostFxPrimitivesTest "Post-FX Primitives"
init {
  identity { colorspace: RGB; fps: 60; resolution: 64x64; duration: 1.0; }
}
process {
  execute {
    let dot = exp(-((x - 0.0) * (x - 0.0) + (y - 0.0) * (y - 0.0)) * 45.0);
    R = clamp(0.15 + dot * 0.85, 0.0, 1.0);
    G = clamp(0.20 + dot * 0.65, 0.0, 1.0);
    B = clamp(0.25 + dot * 0.55, 0.0, 1.0);
  }
}
post {
  kernel big_box = k_box(11);
  stage big_conv blend {
    out = convolve(in, big_box);
  }
  stage sep_dil blend {
    out = dilate(in, 2);
  }
  stage sep_ero blend {
    out = erode(in, 1);
  }
  stage med blend {
    out = median(in, 1);
  }
  stage bilat blend {
    out = bilateral(in, 2, 1.8, 0.2);
  }
  stage ca blend {
    out = chroma_ab(in, 0.02, 0.0);
  }
  stage lut_stage blend {
    out = grad_map(in, rgb(0.05, 0.05, 0.15), rgb(0.2, 0.8, 0.9), rgb(1.0, 0.9, 0.5));
  }
  stage dith blend {
    out = blue_dither(in, 6.0, 0.8);
  }
}
render { mode: visual; format: png; clamp: true; }
`;
  const compiled = compileFbmsl(src, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true);
  assert.ok((glsl.kernelTextures?.length ?? 0) >= 1, 'Expected RGBA32F kernel texture for 11x11 box kernel');
  assert.equal(glsl.kernelTextures![0].width, 11);
  assert.equal(glsl.kernelTextures![0].height, 11);
  const convPass = glsl.passes!.find((p) => p.name === 'big_conv');
  assert.ok(convPass?.fragmentShader.includes('texelFetch(u_kernel_0'), 'Expected texelFetch loop instead of unrolling 121 taps');
  assert.ok(glsl.passes!.some((p) => p.name === 'sep_dil_h') && glsl.passes!.some((p) => p.name === 'sep_dil_v'), 'Expected separable dilate H+V passes');
  assert.ok(glsl.passes!.some((p) => p.name === 'sep_ero_h') && glsl.passes!.some((p) => p.name === 'sep_ero_v'), 'Expected separable erode H+V passes');

  // Verify CPU execution produces valid finite distinct wet vs dry output
  const dry = new Uint8ClampedArray(32 * 32 * 4);
  const wet = new Uint8ClampedArray(32 * 32 * 4);
  compiled.executor!.renderFieldBuffer(32, 32, 0, {}, dry, { skipPost: true });
  compiled.executor!.renderFieldBuffer(32, 32, 0, {}, wet);
  let diff = 0;
  for (let i = 0; i < dry.length; i += 4) diff += Math.abs(wet[i] - dry[i]) + Math.abs(wet[i + 1] - dry[i + 1]) + Math.abs(wet[i + 2] - dry[i + 2]);
  assert.ok(diff > 1000, `Expected visible wet vs dry post-FX difference, got ${diff}`);
});

test('60. A/V Showcase "Hello from Continuum." narrates 6 scenes with pure-math speech, piecewise cuts, live masks, and audio_view', () => {
  const speechPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-speech-synth')!;
  assert.ok(speechPreset);
  assert.equal(speechPreset.domain, 'av', 'Hello from Continuum showcase must be in A/V domain');
  const compiled = compileFbmsl(speechPreset.code, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.parseResult.program!.render.mode, 'av');
  assert.equal(compiled.executor!.hasAudioPost, true);

  // Verify GLSL compiles cleanly with audio scope textures & audio-reactive uniforms (no pointer uniforms)
  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.equal(glsl.usesAudioScope, true, 'Expected usesAudioScope=true for audio_view(u, v, 2.0)');
  assert.equal(glsl.usesAudioReactive, true, 'Expected usesAudioReactive=true for rms/bass/mid/high');
  assert.equal(glsl.hasVisualPost, true, 'Expected visual post pass stack for Scene 4 split mask');
  assert.ok(glsl.fragmentShader!.includes('u_audioDataTex'), 'Missing u_audioDataTex');
  assert.ok(glsl.fragmentShader!.includes('u_audioStftTex'), 'Missing u_audioStftTex');
  assert.ok(glsl.fragmentShader!.includes('u_time + u_offsets.z'), 'fb_audio_view must use global u_time');
  assert.ok(!glsl.fragmentShader!.includes('clamp(v_t / max(v_dur'), 'fb_audio_view must not reference local v_t/v_dur');
  // Dead audio-only speech synthesis must be pruned from the visual GLSL fragment shader
  assert.ok(glsl.fragmentShader!.length < 28000, `Expected pruned shader < 28 KB, got ${glsl.fragmentShader!.length}`);
  for (const deadVar of ['v_lt_s', 'v_f0_base', 'v_f0_int', 'v_bw1', 'v_voiced', 'v_n_air', 'v_inhale', 'v_vf_buzz']) {
    assert.ok(!glsl.fragmentShader!.includes(deadVar), `Expected dead audio var ${deadVar} to be pruned from GLSL`);
  }

  // Verify piecewise cut extraction finds the 5 scene cuts
  const cuts = extractTimelineCuts(compiled.parseResult.program!);
  for (const expected of [2.45, 5.15, 8.05, 10.85, 13.45]) {
    assert.ok(cuts.some((c) => Math.abs(c - expected) < 0.05), `Expected cut near ${expected}s, got ${JSON.stringify(cuts)}`);
  }

  // Verify full 15.5s speech synthesis is fast, finite, bounded, and voiced across all 6 scenes
  const sr = 22050;
  const n = Math.floor(15.5 * sr);
  const params: Record<string, number> = {};
  for (const pm of compiled.parseResult.program!.init.params) params[pm.name] = pm.defaultValue;
  const t0 = Date.now();
  const wet = compiled.executor!.renderAudioBuffer(n, sr, params);
  const dry = compiled.executor!.renderAudioBuffer(n, sr, params, { skipPost: true });
  const synthMs = Date.now() - t0;
  assert.ok(synthMs < 24000, `Speech synth took too long: ${synthMs}ms`);

  let peak = 0;
  let diff2 = 0;
  for (let i = 0; i < n; i++) {
    assert.ok(Number.isFinite(wet[i]), `Non-finite sample at ${i}`);
    const a = Math.abs(wet[i]);
    if (a > peak) peak = a;
    const d = wet[i] - dry[i];
    diff2 += d * d;
  }
  assert.ok(peak > 0.35 && peak <= 0.98, `Expected healthy bounded speech peak, got ${peak}`);
  assert.ok(Math.sqrt(diff2 / n) > 0.015, 'Expected audible vocal post-processing wet/dry difference');

  const rmsWindow = (tStart: number, tEnd: number) => {
    const s = Math.max(0, Math.floor(tStart * sr));
    const e = Math.min(n, Math.floor(tEnd * sr));
    let s2 = 0;
    for (let i = s; i < e; i++) s2 += wet[i] * wet[i];
    return Math.sqrt(s2 / Math.max(1, e - s));
  };
  // All 6 narrated phrases have clear speech energy
  assert.ok(rmsWindow(0.15, 2.05) > 0.10, 'Scene 0 speech energy too low');
  assert.ok(rmsWindow(2.60, 4.90) > 0.09, 'Scene 1 speech energy too low');
  assert.ok(rmsWindow(5.30, 7.80) > 0.09, 'Scene 2 speech energy too low');
  assert.ok(rmsWindow(8.20, 10.60) > 0.09, 'Scene 3 speech energy too low');
  assert.ok(rmsWindow(11.00, 13.25) > 0.09, 'Scene 4 speech energy too low');
  assert.ok(rmsWindow(13.60, 15.10) > 0.09, 'Scene 5 speech energy too low');
  // Quiet opening and tail
  assert.ok(rmsWindow(15.42, 15.50) < 0.04, 'Expected clean decay tail');
});

test('61. Piecewise expressions (piecewise / pw / when) support jump cuts, smooth crossfades, MSLC, round-trip, and cut extraction', () => {
  const src = `
program PwDemo "Piecewise Demo"
init { identity { colorspace: RGB; res: 64x64; dur: 12.0; } }
process {
  execute {
    let jump = piecewise(t) { < 3.0: 0.1, < 7.5: 0.5, else: 0.9 };
    let faded = pw(t, smooth=0.5) { < 5.0: 0.0, else: 1.0 };
    let cond = when { t > 8.0: 1.0, _: 0.0 };
    R = jump;
    G = faded;
    B = cond;
  }
}
render { mode: visual; }`;
  const compiled = compileFbmsl(src, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const out = new Float32Array(4);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 1.0, {}, out);
  assert.ok(Math.abs(out[0] - 0.1) < 1e-5 && Math.abs(out[1] - 0.0) < 1e-5 && Math.abs(out[2] - 0.0) < 1e-5);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 5.0, {}, out);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-5 && Math.abs(out[1] - 0.5) < 1e-4 && Math.abs(out[2] - 0.0) < 1e-5);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 10.0, {}, out);
  assert.ok(Math.abs(out[0] - 0.9) < 1e-5 && Math.abs(out[1] - 1.0) < 1e-5 && Math.abs(out[2] - 1.0) < 1e-5);

  // MSLS -> serialize -> reparse round-trip
  const rt = parseMsls(serializeMsls(compiled.parseResult.program!));
  assert.equal(rt.diagnostics.filter((d) => d.severity === 'error').length, 0);

  // Extract timeline cut points
  const cuts = extractTimelineCuts(compiled.parseResult.program!);
  assert.ok(cuts.some((c) => Math.abs(c - 3.0) < 0.05), `Missing cut at 3.0 in ${JSON.stringify(cuts)}`);
  assert.ok(cuts.some((c) => Math.abs(c - 7.5) < 0.05), `Missing cut at 7.5 in ${JSON.stringify(cuts)}`);
  assert.ok(cuts.some((c) => Math.abs(c - 5.0) < 0.05), `Missing cut at 5.0 in ${JSON.stringify(cuts)}`);

  // MSLC support
  const mslc = `@init\n#PwCompact\ncs=RGB res=32x32 dur=6.0\n@process\nv=pw(t){<2.0:0.2,<4.0:0.6,default:1.0}\n=> rgb(v,v,v)\n@render\nout=visual`;
  const mRes = compileFbmsl(mslc, 'mslc');
  assert.equal(mRes.success, true, JSON.stringify(mRes.diagnostics));
  mRes.executor!.evaluateField(0, 0, 0.5, 0.5, 3.0, {}, out);
  assert.ok(Math.abs(out[0] - 0.6) < 1e-5);
});

test('62. All 11 stripped interactive globals (mx..key_num) are rejected as undefined identifiers', () => {
  const strippedGlobals = [
    'mx', 'my', 'md', 'mvx', 'mvy',
    'click_x', 'click_y', 'click_t', 'hold_t', 'wheel', 'key_num',
  ];
  for (const name of strippedGlobals) {
    const src = `
program Reject_${name} "Reject"
init { identity { colorspace: RGB; res: 64x64; dur: 2.0; } }
process { execute { R = clamp(${name}, 0.0, 1.0); G = 0.0; B = 0.0; } }
render { mode: visual; }`;
    const compiled = compileFbmsl(src, 'msls');
    assert.equal(compiled.success, false, `Expected stripped global '${name}' to fail compilation`);
  }
});

test('63. A/V audio_view and audio_* built-ins compile to valid GLSL with usesAudioScope=true', () => {
  const src = `
program AvScopeTest "AV Scope"
init { identity { colorspace: RGB; res: 128x72; dur: 3.0; sampleRate: 22050; } }
process {
  execute {
    let av = audio_view(u, v, 2.0);
    let e = audio_env_max(u) - audio_env_min(u);
    let sp = audio_stft(u, v);
    let wf = audio_fft(u) + audio_wave(u) * 0.1;
    R = clamp(av.r + e * 0.01, 0.0, 1.0);
    G = clamp(av.g + sp * 0.01, 0.0, 1.0);
    B = clamp(av.b + wf * 0.01, 0.0, 1.0);
    out = sin(TAU * 220.0 * t) * 0.4;
  }
}
render { mode: av; }`;
  const compiled = compileFbmsl(src, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(isFbmslProgramStatic(compiled.parseResult.program!), false);
  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.equal(glsl.usesAudioScope, true);
  assert.ok(glsl.fragmentShader!.includes('fb_audio_view('));
  assert.ok(glsl.fragmentShader!.includes('fb_audio_env_max('));
  assert.ok(glsl.fragmentShader!.includes('fb_audio_stft('));
  assert.ok(glsl.fragmentShader!.includes('fb_audio_fft('));
  assert.ok(glsl.fragmentShader!.includes('fb_audio_wave('));
});

test('64. Video export codec ladder, bitrate scaling, linear audio resampling, and 4K dimensions', async () => {
  const {
    computeExportDimensions,
    computeVideoBitrate,
    pickVideoCodecCandidates,
    resampleLinear,
  } = await import('../ide/src/engine/mediaExport');

  // True 4K export dims from 640x360 source (not clamped down to 2048!)
  const d4k = computeExportDimensions(640, 360, { preset: '4k', supersample: 1, quality: 'high' }, 4096, true);
  assert.equal(d4k.targetWidth, 3840);
  assert.equal(d4k.targetHeight, 2160);
  assert.equal(d4k.renderWidth, 3840);
  assert.equal(d4k.renderHeight, 2160);
  assert.equal(d4k.clampedByGpu, false);

  // Bitrate must scale substantially above the old 8 Mbps cap for 1080p/1440p/4K
  const br720 = computeVideoBitrate(1280, 720, 60, 'mp4', 'high');
  const br1080 = computeVideoBitrate(1920, 1080, 60, 'mp4', 'high');
  const br4k = computeVideoBitrate(3840, 2160, 60, 'mp4', 'high');
  const br4kMaster = computeVideoBitrate(3840, 2160, 60, 'mp4', 'master');
  assert.ok(br1080 > br720 && br4k > br1080, `Expected scaling bitrates: ${br720} < ${br1080} < ${br4k}`);
  assert.ok(br4k >= 60_000_000, `4K60 high bitrate too low: ${br4k}`);
  assert.ok(br4kMaster > br4k, `Expected master > high: ${br4kMaster} > ${br4k}`);
  assert.ok(computeVideoBitrate(1920, 1080, 60, 'mp4', 'balanced') < br1080);

  // Codec ladder must select High Profile L5.2/5.1 for 4K (NOT Baseline L3.1 avc1.42001f!)
  const mp4_4k = pickVideoCodecCandidates('mp4', 3840, 2160, 60);
  assert.ok(mp4_4k[0].startsWith('avc1.64003'), `Expected High Profile L5.x for 4K, got ${mp4_4k[0]}`);
  assert.ok(!mp4_4k.includes('avc1.42001f'), 'Must not pick Baseline L3.1 for 4K');

  const webm_4k = pickVideoCodecCandidates('webm', 3840, 2160, 60);
  assert.ok(webm_4k[0].startsWith('vp09.'), `Expected VP9 first for WebM 4K, got ${webm_4k[0]}`);

  // Linear resampling produces smooth intermediate values (no step/nearest-neighbor hold)
  const src = new Float32Array([0, 1, 0, -1]);
  const up = resampleLinear(src, 22050, 44100);
  assert.equal(up.length, 8);
  assert.ok(Math.abs(up[1] - 0.5) < 1e-5, `Expected smooth midpoint 0.5, got ${up[1]}`);
});

test('65. Audio-only Human Voice & Breath preset synthesizes inhale, speech, lip-part, sigh, and warm hum', () => {
  const voicePreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-human-voice')!;
  assert.ok(voicePreset, 'Expected human-voice preset');
  assert.equal(voicePreset.domain, 'audio');
  const compiled = compileFbmsl(voicePreset.code, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const prog = compiled.parseResult.program!;
  assert.equal(prog.render.mode, 'audio');
  assert.equal(prog.init.identity.sampleRate, 44100);
  assert.equal(compiled.executor!.hasAudioPost, true);

  const sr = 22050;
  const n = Math.floor(9.0 * sr);
  const params: Record<string, number> = {};
  for (const pm of prog.init.params) params[pm.name] = pm.defaultValue;
  const wet = compiled.executor!.renderAudioBuffer(n, sr, params);
  const dry = compiled.executor!.renderAudioBuffer(n, sr, params, { skipPost: true });

  let peak = 0;
  let diff2 = 0;
  for (let i = 0; i < n; i++) {
    assert.ok(Number.isFinite(wet[i]), `Non-finite sample at ${i}`);
    const a = Math.abs(wet[i]);
    if (a > peak) peak = a;
    const d = wet[i] - dry[i];
    diff2 += d * d;
  }
  assert.ok(peak > 0.35 && peak <= 0.98, `Expected bounded healthy peak, got ${peak}`);
  assert.ok(Math.sqrt(diff2 / n) > 0.015, 'Expected audible close-mic post-processing difference');

  const rmsWindow = (tStart: number, tEnd: number) => {
    const s = Math.max(0, Math.floor(tStart * sr));
    const e = Math.min(n, Math.floor(tEnd * sr));
    let s2 = 0;
    for (let i = s; i < e; i++) s2 += wet[i] * wet[i];
    return Math.sqrt(s2 / Math.max(1, e - s));
  };

  assert.ok(rmsWindow(0.10, 0.38) > 0.04, 'Expected audible opening inhale breath');
  assert.ok(rmsWindow(0.55, 2.50) > 0.10, 'Expected voiced energy for phrase 1');
  assert.ok(rmsWindow(2.68, 3.04) > 0.02, 'Expected subtle lip-part / bridge breath');
  assert.ok(rmsWindow(3.18, 5.85) > 0.09, 'Expected voiced energy for phrase 2');
  assert.ok(rmsWindow(6.12, 6.62) > 0.04, 'Expected audible exhale sigh');
  assert.ok(rmsWindow(6.75, 8.15) > 0.05, 'Expected warm closed-mouth hum');
  assert.ok(rmsWindow(8.88, 9.00) < 0.03, 'Expected clean decay tail');
});

test('66. exportVideo fails loudly with explicit error when WebCodecs is unavailable (no silent broken fallback)', async () => {
  const { exportVideo } = await import('../ide/src/engine/mediaExport');
  await assert.rejects(
    () =>
      exportVideo({
        format: 'mp4',
        width: 640,
        height: 360,
        fps: 30,
        duration: 15.5,
        renderFrameAt: () => null,
      }),
    /WebCodecs/i
  );
});

test('67. exportVideo defers encoder configure until ready, closes video before audio init, and retries with prefer-software on codec reclamation', async () => {
  const { exportVideo, isCodecReclaimedError } = await import('../ide/src/engine/mediaExport');

  assert.equal(isCodecReclaimedError(new Error('Codec reclaimed due to inactivity.')), true);
  assert.equal(isCodecReclaimedError({ name: 'QuotaExceededError', message: 'busy' }), true);
  assert.equal(isCodecReclaimedError(new Error('Invalid codec string')), false);
  assert.equal(isCodecReclaimedError(null), false);

  const g = globalThis as Record<string, unknown>;
  const origVE = g.VideoEncoder;
  const origVF = g.VideoFrame;
  const origAE = g.AudioEncoder;
  const origAD = g.AudioData;
  const origEVC = g.EncodedVideoChunk;
  const origEAC = g.EncodedAudioChunk;
  const origWarn = console.warn;

  const events: string[] = [];
  const videoConfigs: VideoEncoderConfig[] = [];
  let attempt = 0;

  class FakeEncodedChunk {
    type: string;
    timestamp: number;
    duration: number;
    byteLength: number;
    private payload: Uint8Array;
    constructor(init: { type: string; timestamp: number; duration: number; data: Uint8Array }) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.duration = init.duration;
      this.payload = init.data;
      this.byteLength = init.data.byteLength;
    }
    copyTo(dest: Uint8Array) {
      dest.set(this.payload);
    }
  }

  class FakeVideoFrame {
    timestamp: number;
    duration: number;
    constructor(_src: unknown, init: { timestamp: number; duration: number }) {
      this.timestamp = init.timestamp;
      this.duration = init.duration;
    }
    close() { /* noop */ }
  }

  class FakeAudioData {
    timestamp: number;
    numberOfFrames: number;
    constructor(init: { timestamp: number; numberOfFrames: number }) {
      this.timestamp = init.timestamp;
      this.numberOfFrames = init.numberOfFrames;
    }
    close() { /* noop */ }
  }

  class FakeVideoEncoder {
    state = 'unconfigured';
    encodeQueueSize = 0;
    private outCb: (chunk: unknown, meta?: unknown) => void;
    private errCb: (err: unknown) => void;
    private myAttempt: number;

    static async isConfigSupported(cfg: VideoEncoderConfig) {
      return { supported: true, config: cfg };
    }

    constructor(init: { output: (chunk: unknown, meta?: unknown) => void; error: (err: unknown) => void }) {
      this.outCb = init.output;
      this.errCb = init.error;
      this.myAttempt = ++attempt;
    }
    configure(cfg: VideoEncoderConfig) {
      this.state = 'configured';
      videoConfigs.push(cfg);
      events.push(`ve:configure:${this.myAttempt}:${cfg.hardwareAcceleration ?? 'default'}`);
    }
    encode(frame: FakeVideoFrame, opts?: { keyFrame?: boolean }) {
      if (this.myAttempt === 1) {
        this.state = 'closed';
        this.errCb(new Error('Codec reclaimed due to inactivity.'));
        return;
      }
      const payload = new Uint8Array(256);
      payload[0] = 0x00;
      this.outCb(
        new FakeEncodedChunk({
          type: opts?.keyFrame ? 'key' : 'delta',
          timestamp: frame.timestamp,
          duration: frame.duration,
          data: payload,
        }),
        opts?.keyFrame
          ? {
              decoderConfig: {
                codec: 'avc1.64002a',
                codedWidth: 64,
                codedHeight: 64,
                description: new Uint8Array([1, 0x64, 0, 0x2a, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x2a, 1, 0, 2, 0x68, 0xce]),
              },
            }
          : undefined
      );
    }
    async flush() {
      events.push(`ve:flush:${this.myAttempt}`);
    }
    close() {
      this.state = 'closed';
      events.push(`ve:close:${this.myAttempt}`);
    }
    addEventListener() { /* noop */ }
  }

  class FakeAudioEncoder {
    state = 'unconfigured';
    encodeQueueSize = 0;
    private outCb: (chunk: unknown, meta?: unknown) => void;

    static async isConfigSupported(cfg: AudioEncoderConfig) {
      return { supported: true, config: cfg };
    }

    constructor(init: { output: (chunk: unknown, meta?: unknown) => void; error: (err: unknown) => void }) {
      this.outCb = init.output;
    }
    configure() {
      this.state = 'configured';
      events.push('ae:configure');
    }
    encode(data: FakeAudioData) {
      const payload = new Uint8Array(64);
      this.outCb(
        new FakeEncodedChunk({
          type: 'key',
          timestamp: data.timestamp,
          duration: 23220,
          data: payload,
        }),
        {
          decoderConfig: {
            codec: 'mp4a.40.2',
            sampleRate: 44100,
            numberOfChannels: 1,
            description: new Uint8Array([0x12, 0x08]),
          },
        }
      );
    }
    async flush() {
      events.push('ae:flush');
    }
    close() {
      this.state = 'closed';
      events.push('ae:close');
    }
    addEventListener() { /* noop */ }
  }

  g.VideoEncoder = FakeVideoEncoder;
  g.VideoFrame = FakeVideoFrame;
  g.AudioEncoder = FakeAudioEncoder;
  g.AudioData = FakeAudioData;
  g.EncodedVideoChunk = FakeEncodedChunk;
  g.EncodedAudioChunk = FakeEncodedChunk;
  console.warn = () => { /* suppress expected retry warn in test */ };

  try {
    const fakeCanvas = { width: 64, height: 64 } as HTMLCanvasElement;
    const pcm = new Float32Array(2048);
    const res = await exportVideo({
      format: 'mp4',
      width: 64,
      height: 64,
      fps: 10,
      duration: 0.3,
      audioBuffer: pcm,
      sampleRate: 44100,
      renderFrameAt: (t) => {
        if (t === 0) events.push(`render:0:${attempt + 1}`);
        return fakeCanvas;
      },
    });

    assert.ok(res.blob.size >= 512, `Expected valid MP4 output, got ${res.blob.size} bytes`);
    assert.equal(videoConfigs.length, 2, 'Expected initial attempt + 1 prefer-software retry');
    assert.equal(videoConfigs[1].hardwareAcceleration, 'prefer-software');

    // Frame 0 must be rendered BEFORE VideoEncoder.configure on both attempts
    assert.ok(
      events.indexOf('render:0:1') < events.indexOf('ve:configure:1:default'),
      `Expected render:0 before ve:configure on attempt 1: ${events.join(', ')}`
    );
    assert.ok(
      events.indexOf('render:0:2') < events.indexOf('ve:configure:2:prefer-software'),
      `Expected render:0 before ve:configure on attempt 2: ${events.join(', ')}`
    );

    // AudioEncoder must only be configured AFTER VideoEncoder flush & close
    assert.ok(
      events.indexOf('ve:close:2') < events.indexOf('ae:configure'),
      `Expected AudioEncoder configured only after VideoEncoder closed: ${events.join(', ')}`
    );
  } finally {
    g.VideoEncoder = origVE;
    g.VideoFrame = origVF;
    g.AudioEncoder = origAE;
    g.AudioData = origAD;
    g.EncodedVideoChunk = origEVC;
    g.EncodedAudioChunk = origEAC;
    console.warn = origWarn;
  }
});

test('68. audioSpectrum and mediaAnalysis handle NaN, Infinity, empty buffers, and invalid sampleRate without poisoning output', async () => {
  const {
    computeLogSpectrumDb,
    buildAudioEnvelopeRow,
    updateAudioLiveRow,
    buildAudioStftTexture,
  } = await import('../ide/src/engine/audioSpectrum');
  const { analyzeAudioBuffer, computeAudioBands } = await import('../ide/src/engine/mediaAnalysis');

  const dirty = new Float32Array(2048);
  dirty.fill(NaN);
  dirty[10] = Infinity;
  dirty[20] = -Infinity;
  dirty[100] = 0.5;
  dirty[101] = -0.5;

  // computeLogSpectrumDb: finite outputs with valid and invalid sampleRate
  const spec = new Float32Array(64);
  spec.fill(99);
  computeLogSpectrumDb(dirty, 100, 1024, 64, 75, 7200, 44100, spec);
  for (let i = 0; i < spec.length; i++) {
    assert.ok(Number.isFinite(spec[i]) && spec[i] >= 0 && spec[i] <= 1, `spec[${i}]=${spec[i]}`);
  }
  computeLogSpectrumDb(dirty, NaN, 1024, 64, 75, 7200, 0, spec);
  for (let i = 0; i < spec.length; i++) {
    assert.equal(spec[i], 0, `expected 0 on sampleRate=0 at ${i}`);
  }

  // buildAudioEnvelopeRow: all-NaN bucket must collapse to 0, not stuck -1/1 or NaN
  const allNan = new Float32Array(64).fill(NaN);
  const scopeOut = new Float32Array(16 * 2 * 4);
  buildAudioEnvelopeRow(allNan, allNan, scopeOut, 16);
  for (let i = 0; i < 16 * 4; i++) {
    assert.equal(scopeOut[i], 0, `expected 0 in all-NaN envelope slot ${i}, got ${scopeOut[i]}`);
  }

  // updateAudioLiveRow: finite outputs even with NaN/Infinity samples & bad playhead/sampleRate
  updateAudioLiveRow(dirty, allNan, 0, NaN, 1, scopeOut, 16);
  for (let i = 16 * 4; i < scopeOut.length; i++) {
    assert.ok(Number.isFinite(scopeOut[i]), `non-finite live row value at ${i}: ${scopeOut[i]}`);
  }

  // buildAudioStftTexture: produces valid RGBA8 bytes on dirty buffer
  const stft = buildAudioStftTexture(dirty, 44100, 8, 8);
  assert.equal(stft.length, 8 * 8 * 4);

  // analyzeAudioBuffer: finite metrics on dirty buffer and safe zeros on sampleRate <= 0
  const mDirty = analyzeAudioBuffer(dirty, 44100);
  assert.ok(Number.isFinite(mDirty.peak) && Math.abs(mDirty.peak - 0.5) < 1e-6);
  assert.ok(Number.isFinite(mDirty.rms));
  assert.ok(Number.isFinite(mDirty.rmsDb));
  assert.ok(Number.isFinite(mDirty.crestFactor));
  assert.ok(Number.isFinite(mDirty.zeroCrossingRate));
  assert.ok(Number.isFinite(mDirty.spectralCentroidHz));
  assert.ok(Number.isFinite(mDirty.estimatedFreqHz));
  for (let i = 0; i < mDirty.spectrum.length; i++) {
    assert.ok(Number.isFinite(mDirty.spectrum[i]), `non-finite spectrum[${i}]`);
  }

  const mZeroSr = analyzeAudioBuffer(dirty, 0);
  assert.equal(mZeroSr.zeroCrossingRate, 0);
  assert.equal(mZeroSr.peak, 0);

  // computeAudioBands: finite metrics on dirty buffer & non-finite time
  const bands = computeAudioBands(dirty, 44100, NaN);
  assert.ok(Number.isFinite(bands.rms));
  assert.ok(Number.isFinite(bands.bass));
  assert.ok(Number.isFinite(bands.mid));
  assert.ok(Number.isFinite(bands.high));
  for (let i = 0; i < bands.bins.length; i++) {
    assert.ok(Number.isFinite(bands.bins[i]), `non-finite bands.bins[${i}]`);
  }
});

test('69. RenderExportSettings defaults, custom dimensions, range clamping, and size estimation work reliably', async () => {
  const {
    DEFAULT_RENDER_EXPORT_SETTINGS,
    clampRenderRange,
    computeExportDimensions,
    estimateExportSizeBytes,
  } = await import('../ide/src/engine/mediaExport');

  assert.equal(DEFAULT_RENDER_EXPORT_SETTINGS.postProcessMode, 'inline');
  assert.equal(DEFAULT_RENDER_EXPORT_SETTINGS.applyAudioPost, true);
  assert.equal(DEFAULT_RENDER_EXPORT_SETTINGS.includeAudio, true);
  assert.equal(DEFAULT_RENDER_EXPORT_SETTINGS.preset, 'source');

  const customDims = computeExportDimensions(
    1280,
    720,
    {
      preset: 'custom',
      customWidth: 1601,
      customHeight: 901,
      supersample: 2,
      lockAspect: false,
    },
    4096,
    true
  );
  assert.equal(customDims.targetWidth % 2, 0);
  assert.equal(customDims.targetHeight % 2, 0);
  assert.ok(customDims.targetWidth >= 1600 && customDims.targetWidth <= 1602);
  assert.ok(customDims.targetHeight >= 900 && customDims.targetHeight <= 902);
  assert.equal(customDims.renderWidth, customDims.targetWidth * 2);

  const clamped = clampRenderRange(-5, 999, 6.0);
  assert.equal(clamped.start, 0);
  assert.equal(clamped.end, 6.0);
  assert.equal(clamped.duration, 6.0);

  const inverted = clampRenderRange(5, 2, 6.0);
  assert.ok(inverted.end > inverted.start);
  assert.ok(inverted.duration >= 0.1);

  const wavEst = estimateExportSizeBytes('wav', 512, 512, 60, 4.0, {}, 44100);
  assert.ok(wavEst > 350000 && wavEst < 360000, `unexpected wav estimate ${wavEst}`);
  const mp4Est = estimateExportSizeBytes('mp4', 1920, 1080, 60, 5.0, { quality: 'high' }, 44100);
  assert.ok(mp4Est > 1_000_000, `unexpected mp4 estimate ${mp4Est}`);
  const pngEst = estimateExportSizeBytes('png', 1024, 1024, 60, 1.0, {}, 44100);
  assert.ok(pngEst > 10_000, `unexpected png estimate ${pngEst}`);
});

test('70. 1440p60 MP4 export includes OpenH264 Baseline, HEVC, VP9, and AV1 fallbacks and muxes VP9+Opus when H.264/AAC are unavailable', async () => {
  const { exportVideo, pickVideoCodecCandidates } = await import('../ide/src/engine/mediaExport');

  const ladder = pickVideoCodecCandidates('mp4', 2560, 1440, 60);
  assert.ok(ladder.some((c) => c.startsWith('avc1.64003')), 'Expected H.264 High L5.x');
  assert.ok(ladder.some((c) => c.startsWith('avc1.42e03')), 'Expected OpenH264 Constrained Baseline L5.x');
  assert.ok(ladder.some((c) => c.startsWith('hvc1.')), 'Expected HEVC fallback');
  assert.ok(ladder.some((c) => c.startsWith('vp09.')), 'Expected VP9 fallback inside MP4');
  assert.ok(ladder.some((c) => c.startsWith('av01.')), 'Expected AV1 fallback inside MP4');

  const g = globalThis as Record<string, unknown>;
  const origVE = g.VideoEncoder;
  const origVF = g.VideoFrame;
  const origAE = g.AudioEncoder;
  const origAD = g.AudioData;
  const origEVC = g.EncodedVideoChunk;
  const origEAC = g.EncodedAudioChunk;

  let chosenVideoCodec = '';
  let chosenAudioCodec = '';

  class FakeEncodedChunk {
    type: string;
    timestamp: number;
    duration: number;
    byteLength: number;
    private buf: Uint8Array;
    constructor(init: { type: string; timestamp: number; duration?: number; data: Uint8Array }) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.duration = init.duration ?? 0;
      this.buf = init.data;
      this.byteLength = init.data.byteLength;
    }
    copyTo(dest: ArrayBufferLike | ArrayBufferView) {
      const target =
        dest instanceof ArrayBuffer
          ? new Uint8Array(dest)
          : new Uint8Array((dest as ArrayBufferView).buffer, (dest as ArrayBufferView).byteOffset, (dest as ArrayBufferView).byteLength);
      target.set(this.buf);
    }
  }
  class FakeVideoFrame {
    timestamp: number;
    duration: number;
    constructor(_src: unknown, init: { timestamp: number; duration?: number }) {
      this.timestamp = init.timestamp;
      this.duration = init.duration ?? 0;
    }
    close() { /* noop */ }
  }
  class FakeAudioData {
    timestamp: number;
    constructor(init: { timestamp: number }) {
      this.timestamp = init.timestamp;
    }
    close() { /* noop */ }
  }
  class FakeVideoEncoder {
    state = 'configured';
    encodeQueueSize = 0;
    private outCb: (chunk: FakeEncodedChunk, meta?: unknown) => void;
    static async isConfigSupported(cfg: VideoEncoderConfig) {
      // Simulate a browser/runtime with NO H.264/HEVC encoder for 1440p60, only software VP9 <= 25 Mbps
      const supported =
        cfg.codec === 'vp09.00.51.08' &&
        cfg.hardwareAcceleration === 'prefer-software' &&
        (cfg.bitrate ?? Infinity) <= 25_000_000;
      return { supported, config: cfg };
    }
    constructor(init: { output: (chunk: FakeEncodedChunk, meta?: unknown) => void }) {
      this.outCb = init.output;
    }
    configure(cfg: VideoEncoderConfig) {
      chosenVideoCodec = cfg.codec;
    }
    encode(frame: FakeVideoFrame) {
      this.outCb(
        new FakeEncodedChunk({
          type: 'key',
          timestamp: frame.timestamp,
          duration: frame.duration,
          data: new Uint8Array(128),
        }),
        {
          decoderConfig: {
            codec: chosenVideoCodec,
            codedWidth: 2560,
            codedHeight: 1440,
            description: new Uint8Array([0x01, 0x01, 0x08, 0x08]),
          },
        }
      );
    }
    async flush() { /* noop */ }
    close() { this.state = 'closed'; }
    addEventListener() { /* noop */ }
  }
  class FakeAudioEncoder {
    state = 'configured';
    encodeQueueSize = 0;
    private outCb: (chunk: FakeEncodedChunk, meta?: unknown) => void;
    static async isConfigSupported(cfg: AudioEncoderConfig) {
      // Simulate Linux Chromium without AAC encoder, only Opus
      return { supported: cfg.codec === 'opus', config: cfg };
    }
    constructor(init: { output: (chunk: FakeEncodedChunk, meta?: unknown) => void }) {
      this.outCb = init.output;
    }
    configure(cfg: AudioEncoderConfig) {
      chosenAudioCodec = cfg.codec;
    }
    encode(data: FakeAudioData) {
      this.outCb(
        new FakeEncodedChunk({
          type: 'key',
          timestamp: data.timestamp,
          duration: 21333,
          data: new Uint8Array(64),
        }),
        {
          decoderConfig: {
            codec: 'opus',
            sampleRate: 48000,
            numberOfChannels: 1,
            description: new Uint8Array([
              0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64,
              1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0,
            ]),
          },
        }
      );
    }
    async flush() { /* noop */ }
    close() { this.state = 'closed'; }
    addEventListener() { /* noop */ }
  }

  g.VideoEncoder = FakeVideoEncoder;
  g.VideoFrame = FakeVideoFrame;
  g.AudioEncoder = FakeAudioEncoder;
  g.AudioData = FakeAudioData;
  g.EncodedVideoChunk = FakeEncodedChunk;
  g.EncodedAudioChunk = FakeEncodedChunk;

  try {
    const fakeCanvas = { width: 2560, height: 1440 } as HTMLCanvasElement;
    const res = await exportVideo({
      format: 'mp4',
      width: 2560,
      height: 1440,
      fps: 60,
      duration: 0.2,
      quality: 'high',
      audioBuffer: new Float32Array(4096),
      sampleRate: 44100,
      renderFrameAt: () => fakeCanvas,
    });
    assert.equal(chosenVideoCodec, 'vp09.00.51.08');
    assert.equal(chosenAudioCodec, 'opus');
    assert.equal(res.ext, 'mp4');
    assert.ok(res.blob.size >= 512, `Expected valid MP4 blob, got ${res.blob.size} bytes`);
  } finally {
    g.VideoEncoder = origVE;
    g.VideoFrame = origVF;
    g.AudioEncoder = origAE;
    g.AudioData = origAD;
    g.EncodedVideoChunk = origEVC;
    g.EncodedAudioChunk = origEAC;
  }
});

test('71. Stress-test edge guards: resampleLinear, export math, formatByteSize, and job progress clamping', async () => {
  const {
    resampleLinear,
    computeExportDimensions,
    computeVideoBitrate,
    estimateExportSizeBytes,
  } = await import('../ide/src/engine/mediaExport');
  const { exportJobStore, formatByteSize } = await import('../ide/src/engine/exportJobs');

  const input = new Float32Array([0.1, 0.2, 0.3]);
  assert.equal(resampleLinear(input, 0, 48000), input);
  assert.equal(resampleLinear(input, 44100, 0), input);
  assert.equal(resampleLinear(input, NaN, 48000), input);
  assert.equal(resampleLinear(input, -44100, 48000), input);

  const dNaN = computeExportDimensions(NaN, -50, { preset: 'custom', customWidth: NaN, customHeight: -10 }, NaN);
  assert.ok(Number.isFinite(dNaN.targetWidth) && dNaN.targetWidth >= 16);
  assert.ok(Number.isFinite(dNaN.targetHeight) && dNaN.targetHeight >= 16);
  assert.ok(Number.isFinite(dNaN.renderWidth) && dNaN.renderWidth >= 16);
  assert.ok(Number.isFinite(dNaN.renderHeight) && dNaN.renderHeight >= 16);

  const br = computeVideoBitrate(NaN, -10, 0, 'mp4', 'high');
  assert.ok(Number.isFinite(br) && br >= 5_000_000);

  const est = estimateExportSizeBytes('mp4', NaN, Infinity, NaN, -5, { mp3Bitrate: NaN as never, audioSampleRate: -1 as never }, -10);
  assert.ok(est !== null && Number.isFinite(est) && est > 0);
  const estWav = estimateExportSizeBytes('wav', 640, 360, 30, 2, {}, NaN);
  assert.ok(estWav !== null && Number.isFinite(estWav) && estWav > 44);

  assert.equal(formatByteSize(-100), '0 B');
  assert.equal(formatByteSize(NaN), '');
  assert.equal(formatByteSize(Infinity), '');

  const job = exportJobStore.startJob({ filename: 'stress.mp4', format: 'mp4', cancellable: true });
  let latest: Array<{ id: string; progress: number }> = [];
  const unsub = exportJobStore.subscribe((list) => {
    latest = list;
  });
  try {
    job.update({ progress: -50, status: 'rendering' });
    assert.equal(latest.find((j) => j.id === job.id)?.progress, 0);
    job.update({ progress: 250, status: 'postprocessing' });
    assert.equal(latest.find((j) => j.id === job.id)?.progress, 100);
    job.update({ progress: NaN, status: 'saving' });
    assert.equal(latest.find((j) => j.id === job.id)?.progress, 100);
  } finally {
    unsub();
    exportJobStore.dismiss(job.id);
  }
});

test('72. renderAudioChunk + applyAudioPost matches renderAudioBuffer even with interleaved field renders', () => {
  const source = `@init
#ChunkParity "Chunk Parity"
cs=RGB fps=24 res=32x32 dur=0.25 sr=8000
@freq=220[50..880:1]
@gain=0.5[0..1:0.05]

@process
R=clamp(0.5+0.5*sin(x*4+t*2),0,1)
G=clamp(0.5+0.5*cos(y*4),0,1)
B=0.25
=> gain*sin(TAU*freq*t)

@post
stage lp blend {
  out=lowpass(sig,1600)
}
stage lim blend {
  out=limiter(sig,0.7)
}

@render
out=av fmt=png clamp=on`;
  const compiled = compileFbmsl(source, 'mslc');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const executor = compiled.executor!;
  assert.equal(executor.hasAudioPost, true);
  assert.equal(typeof executor.renderAudioChunk, 'function');
  assert.equal(typeof executor.applyAudioPost, 'function');

  const sampleRate = 8000;
  const total = 2000;
  const params = { freq: 330, gain: 0.65 };

  const expectedDry = executor.renderAudioBuffer(total, sampleRate, params, { skipPost: true });
  const expectedWet = executor.renderAudioBuffer(total, sampleRate, params);

  const chunkedDry = new Float32Array(total);
  const chunkSize = 257; // intentionally non-aligned chunk size
  for (let offset = 0; offset < total; offset += chunkSize) {
    const count = Math.min(chunkSize, total - offset);
    executor.renderAudioChunk!(offset, count, total, sampleRate, params, chunkedDry);
    // Interleave a pixel render with different params to verify baseRegs are reset per chunk
    executor.renderFieldBuffer(8, 8, 0.1, { freq: 999, gain: 0.01 }, new Uint8ClampedArray(8 * 8 * 4));
  }
  const chunkedWet = executor.applyAudioPost!(chunkedDry, sampleRate, params);

  for (let i = 0; i < total; i++) {
    assert.equal(chunkedDry[i], expectedDry[i], `dry mismatch at sample ${i}`);
    assert.equal(chunkedWet[i], expectedWet[i], `wet mismatch at sample ${i}`);
  }
  // Ensure applyAudioPost did not mutate chunkedDry in place
  for (let i = 0; i < total; i++) {
    assert.equal(chunkedDry[i], expectedDry[i], `chunkedDry mutated at sample ${i}`);
  }
});

test('73. ASCII cell-rate grid calculation, executor asciiCellSize optimization, and ASCII Invert Pulse A/V preset', async () => {
  const { computeAsciiCellGrid, resolveAsciiCellSizePx } = await import('../languages/core/asciiMask');

  assert.equal(resolveAsciiCellSizePx(16, 640, 360), 16);
  assert.equal(resolveAsciiCellSizePx(0.1, 640, 360), 36);
  assert.equal(resolveAsciiCellSizePx(1, 640, 360), 2);
  assert.equal(resolveAsciiCellSizePx(999, 640, 360), 256);

  const grid = computeAsciiCellGrid(640, 360, 16);
  assert.equal(grid.cols, 40);
  assert.equal(grid.rows, 23);
  assert.ok(grid.reductionFactor > 200, `Expected >200x fewer cell samples, got ${grid.reductionFactor}`);

  const grid1080 = computeAsciiCellGrid(1920, 1080, 42);
  assert.equal(grid1080.cols, 46);
  assert.equal(grid1080.rows, 26);
  assert.ok(grid1080.reductionFactor > 1500, `Expected >1500x fewer cell samples at 1080p/42px, got ${grid1080.reductionFactor}`);

  const preset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-ascii-invert-pulse');
  assert.ok(preset, 'Expected preset-mslc-ascii-invert-pulse');
  assert.equal(preset!.domain, 'av');
  const compiled = compileFbmsl(preset!.code, preset!.variant);
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const parsed = compiled.parseResult.program!;
  assert.equal(parsed.init.identity.width, 1920);
  assert.equal(parsed.init.identity.height, 1080);
  const cellParam = parsed.init.params.find((p) => p.name === 'cell_px');
  assert.ok(cellParam, 'Expected cell_px param');
  assert.equal(cellParam!.defaultValue, 42);
  assert.equal(cellParam!.min, 18);
  assert.equal(cellParam!.max, 108);
  assert.equal(cellParam!.step, 6);
  const exec = compiled.executor!;
  assert.equal(exec.hasVisualPost, true);
  assert.equal(exec.hasAudioPost, true);

  // Verify GLSL includes procedural ASCII atlas and compiles cleanly
  const glsl = compileFbmslToGlsl(parsed);
  assert.equal(glsl.success, true, glsl.error);
  assert.ok((glsl.asciiAtlases?.length ?? 0) >= 1, 'Expected ASCII atlas in GLSL output');

  // Verify audio buffer is finite and non-silent
  const audio = exec.renderAudioBuffer(8000, 16000, { bpm: 120 });
  let peak = 0;
  for (let i = 0; i < audio.length; i++) {
    assert.ok(Number.isFinite(audio[i]), `non-finite audio sample at ${i}`);
    const a = Math.abs(audio[i]);
    if (a > peak) peak = a;
  }
  assert.ok(peak > 0.05 && peak <= 1.0, `Expected musical bounded audio, got peak=${peak}`);

  // Verify cell-rate rendering differs properly between normal and inverted mask modes
  const w = 128;
  const h = 64;
  const pxNorm = new Uint8ClampedArray(w * h * 4);
  const pxInv = new Uint8ClampedArray(w * h * 4);
  exec.renderFieldBuffer(w, h, 0.05, { cell_px: 14, split_compare: 0, invert_mask: 0, cell_snap: 1 }, pxNorm, { asciiCellSize: 14 });
  exec.renderFieldBuffer(w, h, 0.05, { cell_px: 14, split_compare: 0, invert_mask: 1, cell_snap: 1 }, pxInv, { asciiCellSize: 14 });

  let diffSum = 0;
  for (let i = 0; i < pxNorm.length; i += 4) {
    diffSum += Math.abs(pxNorm[i] - pxInv[i]) + Math.abs(pxNorm[i + 1] - pxInv[i + 1]) + Math.abs(pxNorm[i + 2] - pxInv[i + 2]);
  }
  assert.ok(diffSum > 50_000, `Expected strong contrast between normal and inverted ASCII mask, got ${diffSum}`);
});

test('74. Chained pipe operator (|>) works in MSLS/MSLC, bare identifiers, multiline, and post stages', () => {
  const msls = `program PipeDemo "Pipe Demo"
init { identity { colorspace: RGB; res: 64x64; duration: 1.0; } }
process {
  execute {
    let s = u |> sin |> abs;
    R = s;
    G = v |> clamp(0.2, 0.8);
    B = 0.5;
  }
}
post {
  stage chain blend {
    out = in
      |> blur(1)
      |> chroma_ab(0.004)
      |> dither(4);
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(msls, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0.5, 0.05, 0, {}, out);
  assert.ok(Math.abs(out[0] - Math.abs(Math.sin(0.5))) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.2) < 1e-6);

  const px = new Uint8ClampedArray(16 * 16 * 4);
  res.executor!.renderFieldBuffer(16, 16, 0, {}, px);
  let nonZero = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 0 || px[i + 1] > 0) nonZero++;
  assert.ok(nonZero > 100);

  const glsl = compileFbmslToGlsl(res.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
});

test('75. Vector & colour swizzling (.rg, .bgr, .xyx, .yx, .rgba, .len) works across CPU, post, and GLSL', () => {
  const src = `program SwizzleDemo "Swizzle"
init { identity { colorspace: RGB; res: 32x32; } }
process {
  execute {
    let c = rgb(0.2, 0.5, 0.9);
    let flipped = c.bgr;
    let p = vec2(0.3, 0.4);
    let swapped = p.yx;
    let mag = p.len;
    let dup = c.xyx;
    output vec3(flipped.r, swapped.x + dup.z * 0.0, mag);
  }
}
post {
  stage swap blend {
    out = in.bgra;
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.9) < 1e-5, `expected R=0.9 from c.bgr, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.4) < 1e-5, `expected G=0.4 from p.yx.x, got ${out[1]}`);
  assert.ok(Math.abs(out[2] - 0.5) < 1e-5, `expected B=0.5 from p.len, got ${out[2]}`);

  const px = new Uint8ClampedArray(8 * 8 * 4);
  res.executor!.renderFieldBuffer(8, 8, 0, {}, px);
  // After post in.bgra, red channel receives original B (0.5 -> ~128) and blue receives original R (0.9 -> ~230)
  assert.ok(Math.abs(px[0] - 128) <= 3, `expected post R~128, got ${px[0]}`);
  assert.ok(Math.abs(px[2] - 230) <= 3, `expected post B~230, got ${px[2]}`);

  const glsl = compileFbmslToGlsl(res.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  const allGlsl = [glsl.fragmentShader ?? '', ...(glsl.passes ?? []).map((p) => p.fragmentShader)].join('\n');
  assert.ok(allGlsl.includes('.bgr') || allGlsl.includes('.bgra') || allGlsl.includes('.zyxw'));
});

test('76. Optional named function arguments and defaults work for built-ins and user functions', () => {
  const src = `program NamedArgsDemo "Named"
init { identity { colorspace: RGB; res: 64x64; } }
process {
  functions {
    fn blend3(a, b, k) = a * (1.0 - k) + b * k;
  }
  execute {
    let v = blend3(0.0, 1.0, k = 0.75);
    R = v; G = u; B = v;
  }
}
post {
  stage mask_it blend {
    let m = ascii_mask("dense", luma(in), size = 0.12, invert = 1);
    out = mix(in, rgb(0.1, 0.2, 0.3), m);
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0, 0, 0.5, 0.5, 0, {}, out);
  assert.ok(Math.abs(out[0] - 0.75) < 1e-6, `expected named arg k=0.75 -> 0.75, got ${out[0]}`);

  // Positional call still compiles unchanged
  const posRes = compileFbmsl(`process { execute { R = clamp(u, 0, 1); G = 0; B = 0; } } render { mode: visual; }`, 'msls');
  assert.equal(posRes.success, true, JSON.stringify(posRes.diagnostics));
});

test('77. Logarithmic & exponential param scaling presets parse, round-trip, and invert bijectively', async () => {
  const {
    formatParamScaleBadge,
    paramValueToSlider,
    sliderToParamValue,
  } = await import('../languages/core/paramScale.ts');

  const msls = `program ScaleDemo "Scale"
init {
  define {
    param cutoff = 200 in [20, 20000] step 1 log(music);
    param ratio = 2 in [1, 8] step 0.1 log(2);
    param drive = 0.2 in [0, 1] step 0.01 exp(e);
    param steep = 0.0 in [-1, 1] step 0.01 exp(10);
  }
}
process { execute { R = 0.5; G = 0.5; B = 0.5; } }
render { mode: visual; }`;
  const p = parseMsls(msls);
  assert.equal(p.diagnostics.filter((d) => d.severity === 'error').length, 0, JSON.stringify(p.diagnostics));
  const cutoff = p.program!.init.params.find((x) => x.name === 'cutoff')!;
  const drive = p.program!.init.params.find((x) => x.name === 'drive')!;
  assert.equal(cutoff.scale?.kind, 'log');
  assert.equal(cutoff.scale?.base, 10);
  assert.equal(drive.scale?.kind, 'exp');
  assert.equal(formatParamScaleBadge(cutoff.scale), 'log₁₀');
  assert.equal(formatParamScaleBadge(drive.scale), 'expₑ');

  // Geometric midpoint of [20, 20000] under log(10) is sqrt(20*20000) = 632.4555...
  const midLog = sliderToParamValue(0.5, cutoff);
  assert.ok(Math.abs(midLog - Math.sqrt(20 * 20000)) < 1e-2, `expected ~632.46, got ${midLog}`);
  assert.ok(Math.abs(paramValueToSlider(midLog, cutoff) - 0.5) < 1e-6);

  // Exp curve concentrates precision near min (s=0.5 < linear midpoint 0.5)
  const midExp = sliderToParamValue(0.5, drive);
  assert.ok(midExp > 0 && midExp < 0.35, `expected exp midpoint < 0.35, got ${midExp}`);
  assert.ok(Math.abs(paramValueToSlider(midExp, drive) - 0.5) < 1e-6);

  // Round-trip serialization in MSLS & MSLC preserves scale metadata
  const rtMsls = parseMsls(serializeMsls(p.program!));
  assert.equal(rtMsls.program!.init.params[0].scale?.kind, 'log');

  const mslc = `@init
@freq=440[20..20000:1] log(10)
@gain=0[0..1:0.01] exp(e)
@process
R=0.5
G=0.5
B=0.5
@render
out=visual`;
  const pm = parseMslc(mslc);
  assert.equal(pm.diagnostics.filter((d) => d.severity === 'error').length, 0, JSON.stringify(pm.diagnostics));
  assert.equal(pm.program!.init.params[0].scale?.kind, 'log');
  assert.equal(pm.program!.init.params[1].scale?.kind, 'exp');
  const rtMslc = parseMslc(serializeMslc(pm.program!));
  assert.equal(rtMslc.program!.init.params[0].scale?.kind, 'log');
});

test('78. First-class autodiff (deriv, ddx, ddy, grad, div, curl, lap) computes exact and FD derivatives', () => {
  const src = `program DiffDemo "Diff"
init { identity { colorspace: RGB; res: 32x32; } }
process {
  execute {
    let f = x * x + y * y;
    let dx = deriv(f, x);
    let dy = ddy(f);
    let g = grad(f);
    let d = div(x * 0.25, y * 0.35);
    let c = curl(x * y);
    let lp = lap(f);
    let nf = ddx(fbm(x * 2.0, y * 2.0, 2));
    output vec3(dx * 0.5 + g.x * 0.0 + nf * 0.0, dy * 0.5 + 0.5 + c.x * 0.0 + c.y * 0.0, d + lp * 0.0);
  }
}
render { mode: visual; clamp: false; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const out = new Float64Array(3);
  res.executor!.evaluateField(0.5, -0.25, 0.75, 0.375, 0, {}, out);
  // dx = 2*0.5 = 1.0 -> *0.5 = 0.5; dy = 2*(-0.25) = -0.5 -> *0.5 + 0.5 = 0.25; d = 0.25 + 0.35 = 0.6
  assert.ok(Math.abs(out[0] - 0.5) < 1e-4, `expected 0.5 from dx*0.5, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.25) < 1e-4, `expected 0.25 from dy*0.5+0.5 (dy=-0.5), got ${out[1]}`);
  assert.ok(Math.abs(out[2] - 0.6) < 1e-4, `expected 0.6 from div(0.25x, 0.35y), got ${out[2]}`);

  const glsl = compileFbmslToGlsl(res.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
});

test('79. Persistent simulation state (state / next) evolves across frames and resets cleanly', () => {
  const src = `program StateDemo "State"
init {
  identity { colorspace: RGB; res: 16x16; duration: 2.0; }
  state counter = 0.0;
  state pos = vec2(0.0, 0.0);
}
process {
  execute {
    next counter = counter + 0.1;
    next pos = vec2(pos.x + 0.05, pos.y + 0.02);
    R = clamp(counter, 0.0, 1.0);
    G = clamp(pos.x, 0.0, 1.0);
    B = clamp(pos.y, 0.0, 1.0);
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.executor!.hasState, true);

  const px = new Uint8ClampedArray(8 * 8 * 4);
  res.executor!.renderFieldBuffer(8, 8, 0.0, {}, px);
  const f1 = px[0];
  res.executor!.renderFieldBuffer(8, 8, 0.1, {}, px);
  const f2 = px[0];
  res.executor!.renderFieldBuffer(8, 8, 0.2, {}, px);
  const f3 = px[0];
  assert.ok(f3 > f2 && f2 > f1, `Expected persistent state counter to advance across frames: ${f1} -> ${f2} -> ${f3}`);

  res.executor!.resetState?.();
  res.executor!.renderFieldBuffer(8, 8, 0.0, {}, px);
  assert.equal(px[0], f1, 'resetState() should restore initial state value');

  const rt = parseMsls(serializeMsls(res.parseResult.program!));
  assert.equal(rt.program!.init.states?.length, 2);
});

test('80. Cross-domain audio/geometry (sonify, sonify_col, wavetable, curve_audio) synthesize cleanly', () => {
  const src = `@init
cs=RGB res=16x16 dur=1.0
@process
R=u
G=v
B=0.5
a=sonify(u,0.5)
b=sonify_col(v,0.5)
c=wavetable(u,t*4.0,0.5)
d=curve_audio(cos(t*TAU),sin(t*TAU),0.0)
=>(a+b+c+d)*0.15
@render
out=av`;
  const res = compileFbmsl(src, 'mslc');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.executor!.hasAudio, true);
  // Seed frame buffer so scanline reads see live visual gradient
  res.executor!.renderFieldBuffer(16, 16, 0.1, {}, new Uint8ClampedArray(16 * 16 * 4));
  const audio = res.executor!.renderAudioBuffer(512, 8000, {});
  let energy = 0;
  for (let i = 0; i < audio.length; i++) {
    assert.ok(Number.isFinite(audio[i]));
    energy += Math.abs(audio[i]);
  }
  assert.ok(energy > 0.5, `Expected non-silent sonified audio, got energy=${energy}`);
});

test('81. Tracker micro-score patterns (pat, pat_gate, pat_note, pat_vel) parse nested subdivisions and notes', async () => {
  const { parsePattern } = await import('../languages/core/pattern.ts');
  const parsed = parsePattern('x . o x | [x x] . c4 .');
  assert.ok(parsed.events.length >= 8);
  assert.ok(parsed.beats >= 2);

  const src = `@init
cs=RGB res=16x16 dur=2.0
@process
pulse=pat("x . o x | [x x] . o .",t,120,8.0)
gate=pat_gate("x . . x",t,120)
vel=pat_vel("X . o .",t,120)
freq=pat_note("c3 e3 g3 c4",t,120)
R=pulse
G=gate
B=vel
=>sin(TAU*freq*t)*pulse*0.3
@render
out=av`;
  const res = compileFbmsl(src, 'mslc');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const audio = res.executor!.renderAudioBuffer(4000, 8000, {});
  let peak = 0;
  for (let i = 0; i < audio.length; i++) {
    assert.ok(Number.isFinite(audio[i]));
    peak = Math.max(peak, Math.abs(audio[i]));
  }
  assert.ok(peak > 0.05, `Expected tracker pattern audio output, got peak=${peak}`);

  const glsl = compileFbmslToGlsl(res.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
});

test('82. Physical optics primitives (spectrum, thin_film, fresnel, caustics, dispersion, refract_post, bokeh, halftone_cmyk)', () => {
  const src = `program OpticsDemo "Optics"
init { identity { colorspace: RGB; res: 32x32; duration: 1.0; } }
process {
  execute {
    let sp = spectrum(450.0 + u * 220.0);
    let tf = thin_film(250.0 + v * 350.0, clamp(1.0 - r * 0.5, 0.1, 1.0), 1.45);
    let fr = fresnel(clamp(1.0 - r, 0.0, 1.0), 0.04);
    let ca = caustics(x, y, t, 3.0);
    output vec3(
      clamp(sp.r * 0.5 + tf.r * 0.3 + fr + ca * 0.2, 0.0, 1.0),
      clamp(sp.g * 0.5 + tf.g * 0.3 + fr, 0.0, 1.0),
      clamp(sp.b * 0.5 + tf.b * 0.3 + ca * 0.3, 0.0, 1.0)
    );
  }
}
post {
  stage optics blend {
    let d = dispersion(in, 0.008, 0.0);
    let rf = refract_post(d, luma(orig), 0.02);
    let bk = bokeh(rf, 2, 6);
    out = halftone_cmyk(bk, 6, 0.2);
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  const px = new Uint8ClampedArray(24 * 24 * 4);
  res.executor!.renderFieldBuffer(24, 24, 0.2, {}, px);
  let energy = 0;
  for (let i = 0; i < px.length; i += 4) energy += px[i] + px[i + 1] + px[i + 2];
  assert.ok(energy > 500, `Expected non-blank optical output, got energy=${energy}`);

  const glsl = compileFbmslToGlsl(res.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  const allGlsl = [glsl.fragmentShader ?? '', ...(glsl.passes ?? []).map((p) => p.fragmentShader)].join('\n');
  assert.ok(allGlsl.includes('fb_spectrum'));
  assert.ok(allGlsl.includes('fb_thin_film'));
  assert.ok(allGlsl.includes('fb_halftone_cmyk'));
});

test('83. Multi-frame temporal history(k), history_uv, optical_flow, and flow_warp work on CPU and GLSL', () => {
  const src = `program HistoryDemo "History"
init { identity { colorspace: RGB; res: 16x16; duration: 2.0; } }
process {
  execute {
    let h = history(2, x, y);
    let hu = history_uv(1, u, v);
    let fl = optical_flow(u, v);
    let fw = flow_warp(u, v, 0.01);
    let dot = smoothstep(0.3, 0.0, hypot(x - t * 0.4, y));
    output vec3(clamp(dot + h.r * 0.5, 0.0, 1.0), clamp(hu.g * 0.5 + abs(fl.x), 0.0, 1.0), clamp(fw.b * 0.5 + 0.1, 0.0, 1.0));
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.executor!.usesHistory, true);
  const px = new Uint8ClampedArray(16 * 16 * 4);
  res.executor!.renderFieldBuffer(16, 16, 0.0, {}, px);
  res.executor!.renderFieldBuffer(16, 16, 0.25, {}, px);
  res.executor!.renderFieldBuffer(16, 16, 0.5, {}, px);
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  assert.ok(sum > 50);

  const glsl = compileFbmslToGlsl(res.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.equal(glsl.usesHistory, true);
  assert.equal(glsl.usesFeedback, true);
});

test('84. Custom macro-glyph declarations and live audio_wave ramp update ASCII coverage', async () => {
  const { clearMacroGlyphs, getMacroGlyphVersion, setAudioWaveGlyphRamp } = await import(
    '../languages/core/asciiMask.ts'
  );
  clearMacroGlyphs();
  const vBefore = getMacroGlyphVersion();

  const src = `program GlyphDemo "Glyph"
init {
  identity { colorspace: RGB; res: 64x64; }
  glyph '@' { abs(x) + abs(y) < 0.72 ? 1.0 : 0.0 }
}
process { execute { R = u; G = v; B = 0.5; } }
post {
  stage g blend {
    let m = ascii_mask("@", 1.0, 16.0, 0.0);
    let w = ascii_mask("audio_wave", u, 16.0, 0.0);
    out = mix(in, rgb(1.0, 1.0, 1.0), max(m, w * 0.2));
  }
}
render { mode: visual; }`;
  const res = compileFbmsl(src, 'msls');
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.parseResult.program!.init.glyphs?.length, 1);
  assert.ok(getMacroGlyphVersion() > vBefore, 'Macro glyph registration should bump glyph version');

  const wave = new Float32Array(256);
  for (let i = 0; i < wave.length; i++) wave[i] = Math.sin((i / 256) * Math.PI * 8);
  setAudioWaveGlyphRamp(wave);

  const px = new Uint8ClampedArray(32 * 32 * 4);
  res.executor!.renderFieldBuffer(32, 32, 0.0, {}, px);
  let bright = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 200) bright++;
  assert.ok(bright > 50, `Expected custom macro-glyph pixels, got bright=${bright}`);
  clearMacroGlyphs();
});

test('85. Determinism & cost verifier detects NaN risks, seamless loops, cost tiers, and optimization hints', async () => {
  const { analyzeDeterminismAndCost } = await import('../languages/core/verifier.ts');

  const risky = compileFbmsl(
    `init { identity { res: 64x64; duration: 2.0; } }
     process { execute { R = sqrt(x) / y; G = sin(t); B = log(x); } }
     post { stage s blend { out = convolve(in, k_gauss2d(4, 1.5), "clamp"); } }
     render { mode: visual; }`,
    'msls'
  );
  assert.equal(risky.success, true);
  const vr = analyzeDeterminismAndCost(risky.parseResult.program!);
  assert.ok(vr.findings.some((f) => f.code === 'VERIFY_DIV_RISK'));
  assert.ok(vr.findings.some((f) => f.code === 'VERIFY_SQRT_DOMAIN'));
  assert.ok(vr.findings.some((f) => f.code === 'VERIFY_LOG_DOMAIN'));
  assert.ok(vr.findings.some((f) => f.code === 'VERIFY_SEPARABLE_KERNEL'));
  assert.equal(vr.loopStatus, 'non-seamless');
  assert.ok(vr.estimatedTextureTaps >= 25);

  const seamless = compileFbmsl(
    `init { identity { res: 64x64; duration: 2.0; } }
     process { execute { let p = 0.5 + 0.5 * sin(t * TAU); R = p; G = p; B = 0.2; } }
     render { mode: visual; }`,
    'msls'
  );
  assert.equal(seamless.success, true);
  const vs = seamless.executor!.verifier!;
  assert.equal(vs.loopStatus, 'seamless');
  assert.equal(vs.costTier, 'Light');
});

test('86. All 5 new extended-language showcase presets render non-blank frames, audio, and expected metadata', () => {
  const newIds = [
    'preset-msls-spectral-optics',
    'preset-mslc-tracker-pulse',
    'preset-msls-temporal-flow',
    'preset-mslc-macro-glyph-av',
    'preset-msls-autodiff-relief',
  ];

  for (const id of newIds) {
    const preset = PRESET_PROGRAMS.find((p) => p.id === id);
    assert.ok(preset, `Missing preset ${id}`);
    const compiled = compileFbmsl(preset!.code, preset!.variant);
    assert.equal(compiled.success, true, `${id} failed: ${JSON.stringify(compiled.diagnostics)}`);
    const exec = compiled.executor!;
    const px = new Uint8ClampedArray(32 * 32 * 4);
    exec.renderFieldBuffer(32, 32, 0.25, {}, px);
    let energy = 0;
    for (let i = 0; i < px.length; i += 4) energy += px[i] + px[i + 1] + px[i + 2];
    assert.ok(energy > 5000, `${id} rendered near-blank frame (energy=${energy})`);

    if (preset!.domain === 'av') {
      const audio = exec.renderAudioBuffer(4000, 8000, {});
      let peak = 0;
      for (let i = 0; i < audio.length; i++) {
        assert.ok(Number.isFinite(audio[i]), `${id} non-finite audio at ${i}`);
        peak = Math.max(peak, Math.abs(audio[i]));
      }
      assert.ok(peak > 0.03 && peak <= 1.0, `${id} unexpected audio peak=${peak}`);
    }
  }

  const optics = compileFbmsl(PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-spectral-optics')!.code, 'msls');
  assert.ok(optics.parseResult.program!.init.params.some((p) => p.scale?.kind === 'log'));
  assert.ok(optics.parseResult.program!.init.params.some((p) => p.scale?.kind === 'exp'));

  const tracker = compileFbmsl(PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-tracker-pulse')!.code, 'mslc');
  assert.equal(tracker.executor!.hasState, true);
  assert.ok(tracker.parseResult.program!.init.params.some((p) => p.scale?.kind === 'log'));

  const temporal = compileFbmsl(PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-temporal-flow')!.code, 'msls');
  assert.equal(temporal.executor!.hasState, true);
  assert.equal(temporal.executor!.usesHistory, true);
  const temporalGlsl = compileFbmslToGlsl(temporal.parseResult.program!);
  assert.equal(temporalGlsl.usesHistory, true);

  const glyphAv = compileFbmsl(PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-macro-glyph-av')!.code, 'mslc');
  assert.equal(glyphAv.parseResult.program!.init.glyphs?.length, 3);

  const relief = compileFbmsl(PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-autodiff-relief')!.code, 'msls');
  assert.equal(relief.executor!.verifier?.loopStatus, 'seamless');
});

test('87. Liquid Tank Simulation fills over time, stays flat solid without PP, shades with caustics with PP, and synthesizes water audio', () => {
  const preset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-liquid-tank');
  assert.ok(preset, 'Expected preset-msls-liquid-tank');
  assert.equal(preset!.domain, 'av');
  const compiled = compileFbmsl(preset!.code, preset!.variant);
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  const exec = compiled.executor!;
  assert.equal(exec.hasVisualPost, true);
  assert.equal(exec.hasAudioPost, true);

  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  assert.equal(glsl.hasVisualPost, true);
  assert.ok((glsl.passes?.length ?? 0) >= 5, `Expected separable blur + shade + refract + finish passes, got ${glsl.passes?.length}`);

  // 1. Measure liquid mass (blue-dominant pixels) across the pouring cycle
  const w = 96;
  const h = 54;
  const countLiquid = (tSec: number, skipPost: boolean) => {
    const px = new Uint8ClampedArray(w * h * 4);
    exec.renderFieldBuffer(w, h, tSec, { drain_mode: 1, flow: 1.0, splash: 1.0 }, px, { skipPost });
    let blueCount = 0;
    const unique = new Set<number>();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 2] - px[i] > 90) blueCount++;
      const q = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
      unique.add(q);
    }
    return { blueCount, uniqueColors: unique.size, px };
  };

  const early = countLiquid(0.4, true);
  const mid = countLiquid(2.2, true);
  const late = countLiquid(4.2, true);
  assert.ok(mid.blueCount > early.blueCount, `Expected rising pool (mid=${mid.blueCount} > early=${early.blueCount})`);
  assert.ok(late.blueCount > mid.blueCount, `Expected rising pool (late=${late.blueCount} > mid=${mid.blueCount})`);

  // 2. PP OFF should be simplistic solid-colored; PP ON should add rich depth/caustics/Fresnel tones
  const dry = countLiquid(2.6, true);
  const wet = countLiquid(2.6, false);
  assert.ok(
    wet.uniqueColors > dry.uniqueColors * 2,
    `Expected PP shading to vastly increase tonal richness (wet=${wet.uniqueColors}, dry=${dry.uniqueColors})`
  );
  let diffSum = 0;
  for (let i = 0; i < dry.px.length; i += 4) {
    diffSum += Math.abs(wet.px[i] - dry.px[i]) + Math.abs(wet.px[i + 1] - dry.px[i + 1]) + Math.abs(wet.px[i + 2] - dry.px[i + 2]);
  }
  assert.ok(diffSum > 40_000, `Expected clear visual difference between PP ON and PP OFF, got ${diffSum}`);

  // 3. Water-physics-driven audio should be finite, bounded, and respond to flow parameter
  const aLow = exec.renderAudioBuffer(8000, 16000, { flow: 0.35, splash: 0.5 });
  const aHigh = exec.renderAudioBuffer(8000, 16000, { flow: 1.6, splash: 1.3 });
  let peakHigh = 0;
  let rmsLow = 0;
  let rmsHigh = 0;
  for (let i = 0; i < aHigh.length; i++) {
    assert.ok(Number.isFinite(aLow[i]) && Number.isFinite(aHigh[i]));
    peakHigh = Math.max(peakHigh, Math.abs(aHigh[i]));
    rmsLow += aLow[i] * aLow[i];
    rmsHigh += aHigh[i] * aHigh[i];
  }
  rmsLow = Math.sqrt(rmsLow / aLow.length);
  rmsHigh = Math.sqrt(rmsHigh / aHigh.length);
  assert.ok(peakHigh > 0.05 && peakHigh <= 1.0, `Expected bounded water audio peak, got ${peakHigh}`);
  assert.ok(rmsHigh > rmsLow * 1.4, `Expected louder water physics audio at higher flow (high=${rmsHigh}, low=${rmsLow})`);
});

test('88. No reserved GLSL double-underscore identifiers, showcase presets render cleanly, stepState/getStateValues work, and fullscreenSidebarWidth clamps', async () => {
  // 1. No generated GLSL identifier across all 41 presets may contain reserved "__"
  const identDoubleUnderscore = /\b[A-Za-z_][A-Za-z0-9_]*__[A-Za-z0-9_]*\b/;
  for (const preset of PRESET_PROGRAMS) {
    if (preset.domain !== 'visual' && preset.domain !== 'av') continue;
    const compiled = compileFbmsl(preset.code, preset.variant);
    assert.equal(compiled.success, true, `${preset.id} compile failed: ${JSON.stringify(compiled.diagnostics)}`);
    const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
    assert.equal(glsl.success, true, `${preset.id} GLSL failed: ${glsl.error}`);
    for (const pass of glsl.passes ?? []) {
      const m = pass.fragmentShader.match(identDoubleUnderscore);
      assert.equal(m, null, `${preset.id} pass "${pass.name}" emitted reserved GLSL identifier "${m?.[0]}"`);
    }
  }

  // 2. 3D Formula Raymarcher renders non-blank imagery across shape modes
  const rayPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-formula-raymarch')!;
  const rayCompiled = compileFbmsl(rayPreset.code, rayPreset.variant);
  assert.equal(rayCompiled.success, true, JSON.stringify(rayCompiled.diagnostics));
  const rayPx = new Uint8ClampedArray(64 * 64 * 4);
  rayCompiled.executor!.renderFieldBuffer(64, 64, 1.0, { shape: 0 }, rayPx);
  const rayColors = new Set<number>();
  for (let i = 0; i < rayPx.length; i += 4) {
    rayColors.add(((rayPx[i] >> 4) << 8) | ((rayPx[i + 1] >> 4) << 4) | (rayPx[i + 2] >> 4));
  }
  assert.ok(rayColors.size > 12, `Expected rich 3D raymarcher frame, got ${rayColors.size} quantized colors`);

  // 3. Geometry-to-Sound Synth renders non-blank visuals and finite bounded audio
  const geoPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-geometry-synth')!;
  const geoCompiled = compileFbmsl(geoPreset.code, geoPreset.variant);
  assert.equal(geoCompiled.success, true, JSON.stringify(geoCompiled.diagnostics));
  const geoPx = new Uint8ClampedArray(64 * 36 * 4);
  geoCompiled.executor!.renderFieldBuffer(64, 36, 0.5, {}, geoPx);
  let geoBright = 0;
  for (let i = 0; i < geoPx.length; i += 4) {
    if (geoPx[i] + geoPx[i + 1] + geoPx[i + 2] > 180) geoBright++;
  }
  assert.ok(geoBright > 20, `Expected glowing waveform/Lissajous pixels, got ${geoBright}`);
  const geoAudio = geoCompiled.executor!.renderAudioBuffer(8000, 16000, {});
  let geoPeak = 0;
  for (let i = 0; i < geoAudio.length; i++) {
    assert.ok(Number.isFinite(geoAudio[i]));
    geoPeak = Math.max(geoPeak, Math.abs(geoAudio[i]));
  }
  assert.ok(geoPeak > 0.05 && geoPeak <= 1.0, `Expected bounded geometry synth peak, got ${geoPeak}`);

  // 4. CompiledExecutor.stepState & getStateValues advance persistent state with interaction injection
  const stateSrc = `
program StateStepTest "State Step"
init {
  identity { colorspace: RGB; res: 32x32; dur: 4.0; }
  state pos = vec2(0.0, 0.0);
  state acc = 1.0;
}
process {
  next pos = vec2(pos.x + 0.2, pos.y + 0.05);
  next acc = acc + 0.5;
  execute {
    R = clamp(abs(pos.x), 0.0, 1.0);
    G = clamp(abs(pos.y), 0.0, 1.0);
    B = clamp(acc * 0.1, 0.0, 1.0);
  }
}
render { mode: visual; }`;
  const stCompiled = compileFbmsl(stateSrc, 'msls');
  assert.equal(stCompiled.success, true, JSON.stringify(stCompiled.diagnostics));
  const stExec = stCompiled.executor!;
  assert.equal(stExec.hasState, true);
  assert.equal(typeof stExec.getStateValues, 'function');
  assert.equal(typeof stExec.stepState, 'function');
  const s0 = stExec.getStateValues!();
  assert.ok(Math.abs(s0.pos[0] - 0.0) < 1e-5 && Math.abs(s0.acc[0] - 1.0) < 1e-5);
  const s1 = stExec.stepState!(0.1, {}, 1);
  assert.ok(Math.abs(s1.pos[0] - 0.2) < 1e-5, `Expected pos.x=0.2 after deterministic step, got ${s1.pos[0]}`);
  assert.ok(Math.abs(s1.acc[0] - 1.5) < 1e-5, `Expected acc=1.5 after step, got ${s1.acc[0]}`);
  stExec.resetState?.();
  const sr = stExec.getStateValues!();
  assert.ok(Math.abs(sr.pos[0] - 0.0) < 1e-5 && Math.abs(sr.acc[0] - 1.0) < 1e-5);

  // 5. sanitizePreferences clamps fullscreenSidebarWidth to [260, 620]
  const { sanitizePreferences, DEFAULT_PREFERENCES } = await import('../ide/src/platform/preferences');
  assert.equal(DEFAULT_PREFERENCES.fullscreenSidebarWidth, 360);
  assert.equal(sanitizePreferences({ fullscreenSidebarWidth: 120 }).fullscreenSidebarWidth, 260);
  assert.equal(sanitizePreferences({ fullscreenSidebarWidth: 999 }).fullscreenSidebarWidth, 620);
  assert.equal(sanitizePreferences({ fullscreenSidebarWidth: 420.6 }).fullscreenSidebarWidth, 421);
  assert.equal(sanitizePreferences({ fullscreenSidebarWidth: NaN }).fullscreenSidebarWidth, 360);
});

test('89. Acid Arp loops seamlessly and the 3 longer music/phonk presets render bounded, energetic audio', () => {
  // 1. Acid Arp exact 4-bar 7.5s seamless loop check
  const acidPreset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-art-acid-arp')!;
  const acidCompiled = compileFbmsl(acidPreset.code, acidPreset.variant);
  assert.equal(acidCompiled.success, true, JSON.stringify(acidCompiled.diagnostics));
  const acidProg = acidCompiled.parseResult.program!;
  assert.equal(acidProg.init.identity.duration, 7.5);
  const acidExec = acidCompiled.executor!;
  const sr = 11025;
  const acidStart = acidExec.evaluateAudio(0.0, 0, sr, 7.5, {});
  const acidWrap = acidExec.evaluateAudio(7.5, Math.round(7.5 * sr), sr, 7.5, {});
  assert.ok(
    Math.abs(acidStart - acidWrap) < 1e-4,
    `Expected Acid Arp exact seamless loop wrap (start=${acidStart}, wrap=${acidWrap})`
  );
  // Check sample 0.05s past wrap matches sample 0.05s into loop (full continuity incl. delay & filter!)
  const acidMidA = acidExec.evaluateAudio(0.05, Math.round(0.05 * sr), sr, 7.5, {});
  const acidMidB = acidExec.evaluateAudio(7.55, Math.round(7.55 * sr), sr, 7.5, {});
  assert.ok(
    Math.abs(acidMidA - acidMidB) < 1e-4,
    `Expected Acid Arp periodic continuity across bar boundary (a=${acidMidA}, b=${acidMidB})`
  );
  // Ensure no artificial silence gap at the very end of the loop
  const acidBuf = acidExec.renderAudioBuffer(Math.round(7.5 * sr), sr, {});
  let endRms = 0;
  const tailN = Math.round(0.25 * sr);
  for (let i = acidBuf.length - tailN; i < acidBuf.length; i++) endRms += acidBuf[i] * acidBuf[i];
  endRms = Math.sqrt(endRms / tailN);
  assert.ok(endRms > 0.05, `Expected active groove right through end of loop, got tail RMS ${endRms}`);

  // 2. All 3 kept longer music & phonk presets
  const newAudioIds = [
    'preset-msls-midnight-phonk',
    'preset-msls-brazilian-phonk',
    'preset-msls-liquid-dnb',
  ];
  for (const id of newAudioIds) {
    const preset = PRESET_PROGRAMS.find((p) => p.id === id);
    assert.ok(preset, `Missing preset ${id}`);
    assert.equal(preset!.domain, 'audio');
    const compiled = compileFbmsl(preset!.code, preset!.variant);
    assert.equal(compiled.success, true, `${id} errors: ${JSON.stringify(compiled.diagnostics)}`);
    const prog = compiled.parseResult.program!;
    const dur = prog.init.identity.duration;
    assert.ok(dur >= 12.0, `${id} should be >= 12s long, got ${dur}s`);
    const exec = compiled.executor!;
    const buf = exec.renderAudioBuffer(Math.round(dur * sr), sr, {});
    let peak = 0;
    let sum2 = 0;
    for (let i = 0; i < buf.length; i++) {
      assert.ok(Number.isFinite(buf[i]), `${id} non-finite sample at ${i}`);
      const a = Math.abs(buf[i]);
      if (a > peak) peak = a;
      sum2 += buf[i] * buf[i];
    }
    const rms = Math.sqrt(sum2 / buf.length);
    assert.ok(peak > 0.35 && peak <= 1.0, `${id} unexpected peak=${peak}`);
    assert.ok(rms > 0.08, `${id} audio too quiet (rms=${rms})`);
    // Verify dry periodic wrap matches seamlessly
    const s0 = exec.evaluateAudio(0.05, Math.round(0.05 * sr), sr, dur, {});
    const sW = exec.evaluateAudio(dur + 0.05, Math.round((dur + 0.05) * sr), sr, dur, {});
    assert.ok(Math.abs(s0 - sW) < 1e-4, `${id} not periodic across loop boundary (s0=${s0}, sW=${sW})`);
  }
});

test('90. Audio engine upgrades: stereo output, 12 DSP post-FX ops, seam crossfade, synth/sample primitives, verifier loop checks', async () => {
  const sr = 11025;

  // 1. True stereo output via `output stereo(l, r)` and `output pan(sig, p)`
  const stereoSrc = `
program StereoTest "Stereo Test"
init {
  identity {
    colorspace: GRAY;
    duration: 2.0;
    sr: ${sr};
  }
}
process {
  execute {
    let l = sin(TAU * 220 * t) * 0.5;
    let r = sin(TAU * 440 * t) * 0.5;
    output stereo(l, r);
  }
}
render {
  mode: audio;
  format: wav;
  clamp: true;
}
`;
  const stereoCompiled = compileFbmsl(stereoSrc, 'msls');
  assert.equal(stereoCompiled.success, true, JSON.stringify(stereoCompiled.diagnostics));
  const stExec = stereoCompiled.executor!;
  assert.equal(stExec.hasStereo, true, 'Expected executor.hasStereo === true for output stereo()');
  const pair = stExec.renderAudioStereoBuffer!(Math.round(sr * 1.0), sr, {});
  assert.equal(pair.left.length, sr);
  assert.equal(pair.right.length, sr);
  let stereoDiff = 0;
  for (let i = 0; i < 1000; i++) stereoDiff += Math.abs(pair.left[i] - pair.right[i]);
  assert.ok(stereoDiff > 50, `Expected distinct L/R channels, diff=${stereoDiff}`);

  // Verify 2-channel stereo WAV header (`numChannels === 2` at byte 22)
  const wavBlob = encodeWav16Bit(pair.left, sr, pair.right);
  const wavBytes = new DataView(await wavBlob.arrayBuffer());
  assert.equal(wavBytes.getUint16(22, true), 2, 'Expected 2-channel stereo WAV header');
  assert.equal(wavBytes.getUint32(24, true), sr, 'Expected WAV sampleRate match');

  // Verify `output pan(sig, p)` hard-left vs hard-right
  const panSrc = `
program PanTest "Pan Test"
init {
  identity {
    colorspace: GRAY;
    duration: 1.0;
    sr: ${sr};
  }
}
process {
  execute {
    output pan(sin(TAU * 330 * t) * 0.6, 0.85);
  }
}
render {
  mode: audio;
  format: wav;
  clamp: true;
}
`;
  const panCompiled = compileFbmsl(panSrc, 'msls');
  assert.equal(panCompiled.success, true, JSON.stringify(panCompiled.diagnostics));
  const panExec = panCompiled.executor!;
  assert.equal(panExec.hasStereo, true);
  const panPair = panExec.renderAudioStereoBuffer!(2048, sr, {});
  let lE = 0;
  let rE = 0;
  for (let i = 0; i < 2048; i++) {
    lE += panPair.left[i] * panPair.left[i];
    rE += panPair.right[i] * panPair.right[i];
  }
  assert.ok(rE > lE * 20, `Expected hard-right pan to dominate R channel (lE=${lE}, rE=${rE})`);

  // 2. All 12 new DSP post-FX ops compile and run cleanly in stereo pipeline
  const postSrc = `
program PostRackTest "Post Rack Test"
init {
  identity {
    colorspace: GRAY;
    duration: 2.0;
    sr: ${sr};
  }
  define {
    param bpm = 120.0 in [60.0, 200.0] step 1.0;
  }
}
process {
  execute {
    let s = sin(TAU * 110 * t) * exp(-mod(t, 0.5) * 6);
    output s;
  }
}
post {
  stage fx blend {
    out = sig
      |> delay_wrap(0.25, 0.35, 0.35)
      |> delay_sync(bpm, "1/8d", 0.3, 0.3)
      |> ping_pong(0.25, 0.35, 0.4)
      |> reverb(0.55, 0.4, 0.25)
      |> chorus(1.2, 0.3, 0.25)
      |> flanger(0.5, 0.4, 0.35, 0.2)
      |> phaser(0.6, 0.4, 0.3, 0.25)
      |> sidechain(bpm, 0.4, 0.15)
      |> stereo_width(1.35)
      |> ladder_lp(1400, 0.35)
      |> svf_lp(2200, 0.25)
      |> seam_crossfade(15);
  }
}
render {
  mode: audio;
  format: wav;
  clamp: true;
}
`;
  const postCompiled = compileFbmsl(postSrc, 'msls');
  assert.equal(postCompiled.success, true, JSON.stringify(postCompiled.diagnostics));
  const postProg = postCompiled.parseResult.program!;
  assert.equal(programUsesStereoPost(postProg), true, 'Expected ping_pong/reverb/chorus/stereo_width to trigger stereo post');
  const postExec = postCompiled.executor!;
  const nPost = Math.round(sr * 2.0);
  const dry = postExec.renderAudioBuffer(nPost, sr, { bpm: 120 }, { skipPost: true });
  const wetPair = postExec.applyAudioPostStereo!(dry, dry.slice(), sr, { bpm: 120 });
  assert.equal(wetPair.left.length, nPost);
  assert.equal(wetPair.right.length, nPost);
  let lrDiverge = 0;
  let maxAbs = 0;
  for (let i = 0; i < nPost; i++) {
    assert.ok(Number.isFinite(wetPair.left[i]) && Number.isFinite(wetPair.right[i]));
    lrDiverge += Math.abs(wetPair.left[i] - wetPair.right[i]);
    maxAbs = Math.max(maxAbs, Math.abs(wetPair.left[i]), Math.abs(wetPair.right[i]));
  }
  assert.ok(maxAbs > 0.05, `Expected audible DSP post output, maxAbs=${maxAbs}`);
  assert.ok(lrDiverge > 5, `Expected stereo DSP post rack to widen L/R, diverge=${lrDiverge}`);

  // 3. Seamless loop crossfade, zero-crossing snap, and 3-band stem splitter
  const jagged = new Float32Array(2048);
  for (let i = 0; i < jagged.length; i++) jagged[i] = Math.sin((i / 2048) * Math.PI * 2 * 13.37);
  const rawJump = Math.abs(jagged[jagged.length - 1] - jagged[0]);
  assert.ok(rawJump > 0.2, `Expected unaligned sine seam jump > 0.2, got ${rawJump}`);
  const xfed = applySeamCrossfade(jagged, sr, 20);
  const fixedJump = Math.abs(xfed[xfed.length - 1] - xfed[0]);
  assert.ok(fixedJump < 1e-6, `Expected applySeamCrossfade to eliminate seam discontinuity, got ${fixedJump}`);

  const zc = findZeroCrossingOffset(jagged, 500, 128);
  assert.ok(Math.abs(jagged[zc]) < 0.1, `Expected zero-crossing near amplitude 0, got ${jagged[zc]}`);

  const combo = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    const t = i / sr;
    combo[i] = Math.sin(2 * Math.PI * 90 * t) + Math.sin(2 * Math.PI * 900 * t) + Math.sin(2 * Math.PI * 4200 * t);
  }
  const bands = splitThreeBands(combo, sr, 220, 2600);
  let errSum = 0;
  for (let i = 0; i < sr; i++) errSum += Math.abs(bands.low[i] + bands.mid[i] + bands.high[i] - combo[i]);
  assert.ok(errSum / sr < 1e-4, `Expected 3-band split to reconstruct input exactly, mean err=${errSum / sr}`);

  // 4. New synth / music theory / section / sample primitives (`acid_saw`, `karplus`, `scale_note`, `chord_hz`, `section_at`, `sample_audio`)
  const synthSrc = `
program SynthTest "Synth Test"
init {
  identity {
    colorspace: GRAY;
    duration: 2.0;
    sr: ${sr};
  }
}
process {
  execute {
    let f = 220 * pow(2, (scale_note(2, 3, 45) - 57) / 12);
    let c = chord_hz(3, 1, 45);
    let a = acid_saw(t * f, 0.7) * 0.2;
    let k = karplus(mod(t, 0.5), f * 2, 0.992) * 0.2;
    let s = section_at(t, 1.0, 2);
    let u = sample_audio(t, 1.0, 1) * 0.2;
    output (a + k + u + sin(TAU * c * t) * 0.05) * (0.5 + 0.5 * s);
  }
}
render {
  mode: audio;
  format: wav;
  clamp: true;
}
`;
  const synthCompiled = compileFbmsl(synthSrc, 'msls');
  assert.equal(synthCompiled.success, true, JSON.stringify(synthCompiled.diagnostics));
  const synthExec = synthCompiled.executor!;
  // Inject a constant 0.5 user audio sample and verify `sample_audio` reads it
  const sampleBuf = new Float32Array(256).fill(0.5);
  synthExec.setUserAudioSample!(sampleBuf, sr);
  const sBuf = synthExec.renderAudioBuffer(2048, sr, {});
  let peak = 0;
  for (let i = 0; i < sBuf.length; i++) {
    assert.ok(Number.isFinite(sBuf[i]));
    peak = Math.max(peak, Math.abs(sBuf[i]));
  }
  assert.ok(peak > 0.1, `Expected audible output from new synth/sample primitives, peak=${peak}`);

  // 5. Verifier loop alignment & unwrapped delay diagnostics
  const badLoopSrc = `
program BadLoopTest "Bad Loop Test"
init {
  identity {
    colorspace: GRAY;
    duration: 5.0;
    sr: 44100;
  }
  define {
    param bpm = 128.0 in [60.0, 200.0] step 1.0;
  }
}
process {
  execute {
    output sin(TAU * 110 * t);
  }
}
post {
  stage fx blend {
    out = delay_echo(sig, 0.25, 0.4, 0.3);
  }
}
render {
  mode: audio;
  format: wav;
  clamp: true;
}
`;
  const badLoopCompiled = compileFbmsl(badLoopSrc, 'msls');
  assert.equal(badLoopCompiled.success, true, JSON.stringify(badLoopCompiled.diagnostics));
  const report = analyzeDeterminismAndCost(badLoopCompiled.parseResult.program!);
  assert.ok(report.audioLoopInfo, 'Expected verifier audioLoopInfo when bpm param is present');
  assert.equal(report.audioLoopInfo!.isBarAligned, false, '5.0s at 128 BPM should be flagged as non-bar-aligned');
  assert.ok(
    report.findings.some((d) => d.code === 'VERIFY_LOOP_BAR_MISMATCH'),
    'Expected VERIFY_LOOP_BAR_MISMATCH diagnostic'
  );
  assert.ok(
    report.findings.some((d) => d.code === 'VERIFY_POST_DELAY_UNWRAPPED'),
    'Expected VERIFY_POST_DELAY_UNWRAPPED diagnostic'
  );
});

test('91. Declarative render/@render block, disp shorthand, MSLS<->MSLC round-trip, and plain Render readiness', async () => {
  const { hasDeclarativeRenderSpec, resolveDeclarativeExportFormat, resolveRenderSettingsFromProgram } =
    await import('../ide/src/engine/renderResolve');
  const { dispTokensToAudioVisuals, audioVisualsToDispTokens } =
    await import('../ide/src/engine/audioVideoVisuals');

  // Program with NO explicit export target keeps Render button disabled
  const minimal = compileFbmsl(
    `process { execute { R = u; G = v; B = 0.2; } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(minimal.success, true);
  assert.equal(hasDeclarativeRenderSpec(minimal.parseResult.program), false);

  // Full declarative audio render block with CSS-shorthand disp:
  const mslsSrc = `
program FullRenderSpec "Full Spec"
init {
  identity {
    colorspace: RGB;
    resolution: 1280x720;
    fps: 30;
    duration: 4.0;
    sample_rate: 48000;
    depth: 32;
    sr_x: 1.5;
    sr_y: 2.0;
    sr_z: 0.5;
    sr_t: 60;
  }
}
process {
  execute {
    output sin(t * TAU * 220.0) * 0.4;
  }
}
render {
  mode: audio;
  format: mp4;
  name: "synth_demo";
  location: "./exports";
  codec: h264;
  quality: ultra;
  bitrate: 256;
  supersample: 2;
  scale: high;
  bg: #101820;
  audio: true;
  post: separate;
  audio_post: true;
  range: 0.5..3.5;
  hw: prefer-software;
  sprite_frames: 24;
  disp: spectrogram fft beats;
}
`;
  const parsed = compileFbmsl(mslsSrc, 'msls');
  assert.equal(parsed.success, true, JSON.stringify(parsed.diagnostics));
  const prog = parsed.parseResult.program!;
  assert.equal(hasDeclarativeRenderSpec(prog), true);
  assert.equal(resolveDeclarativeExportFormat(prog), 'mp4');
  assert.equal(prog.render.filename, 'synth_demo');
  assert.equal(prog.render.location, './exports');
  assert.equal(prog.render.codec, 'h264');
  assert.equal(prog.render.quality, 'ultra');
  assert.equal(prog.render.mp3Bitrate, 256);
  assert.equal(prog.render.supersample, 2);
  assert.equal(prog.render.scaleFilter, 'high');
  assert.equal(prog.render.background, '#101820');
  assert.equal(prog.render.postMode, 'separate');
  assert.equal(prog.render.rangeStart, 0.5);
  assert.equal(prog.render.rangeEnd, 3.5);
  assert.equal(prog.render.hardwareAcceleration, 'prefer-software');
  assert.equal(prog.render.spriteFrames, 24);
  assert.deepEqual(prog.render.disp, ['spectrogram', 'fft', 'beats']);
  assert.equal(prog.init.identity.depth, 32);
  assert.equal(prog.init.identity.srX, 1.5);
  assert.equal(prog.init.identity.srY, 2.0);
  assert.equal(prog.init.identity.srZ, 0.5);
  assert.equal(prog.init.identity.srT, 60);

  // Round-trip MSLS -> MSLC -> parse
  const conv = convertFbmsl(mslsSrc, 'msls', 'mslc');
  assert.equal(conv.success, true, JSON.stringify(conv.diagnostics));
  assert.ok(conv.output!.includes('disp: spectrogram fft beats'), `Expected disp shorthand in MSLC:\n${conv.output}`);
  const back = compileFbmsl(conv.output!, 'mslc');
  assert.equal(back.success, true, JSON.stringify(back.diagnostics));
  assert.equal(back.parseResult.program!.render.format, 'mp4');
  assert.equal(back.parseResult.program!.render.codec, 'h264');
  assert.equal(back.parseResult.program!.render.filename, 'synth_demo');
  assert.equal(back.parseResult.program!.render.location, './exports');
  assert.deepEqual(back.parseResult.program!.render.disp, ['spectrogram', 'fft', 'beats']);
  assert.equal(back.parseResult.program!.init.identity.depth, 32);

  // resolveRenderSettingsFromProgram applies all declarative settings
  const resolved = resolveRenderSettingsFromProgram(prog);
  assert.equal(resolved.filenameBase, 'synth_demo');
  assert.equal(resolved.videoCodec, 'h264');
  assert.equal(resolved.quality, 'master');
  assert.equal(resolved.mp3Bitrate, 256);
  assert.equal(resolved.supersample, 2);
  assert.equal(resolved.scaleFilter, 'high');
  assert.equal(resolved.backgroundColor, '#101820');
  assert.equal(resolved.postProcessMode, 'after');
  assert.equal(resolved.rangeStart, 0.5);
  assert.equal(resolved.rangeEnd, 3.5);
  assert.equal(resolved.audioVideoVisuals.spectrogram, true);
  assert.equal(resolved.audioVideoVisuals.fftSpectrum, true);
  assert.equal(resolved.audioVideoVisuals.barRuler, true);
  assert.equal(resolved.audioVideoVisuals.waveform, false);

  // disp: none disables every visual overlay cleanly
  const noneVis = dispTokensToAudioVisuals(['none']);
  assert.equal(noneVis.waveform, false);
  assert.equal(noneVis.spectrogram, false);
  assert.equal(noneVis.fftSpectrum, false);
  assert.equal(noneVis.playhead, false);
  assert.equal(noneVis.barRuler, false);
  assert.equal(noneVis.labels, false);
  assert.deepEqual(audioVisualsToDispTokens(noneVis), ['none']);

  // Order-insensitive disp: beats spectrogram parses identically in effect
  const reordered = dispTokensToAudioVisuals(['beats', 'spectrogram']);
  assert.equal(reordered.spectrogram, true);
  assert.equal(reordered.barRuler, true);
  assert.equal(reordered.waveform, false);
});

test('92. process block accepts separate and combined resolution & axis sample-rate parameters', () => {
  const msls = compileFbmsl(
    `process {
      res_x: 640;
      res_y: 360;
      res_z: 16;
      res_t: 120;
      sr_x: 2.0;
      sr_y: 0.5;
      execute { R = u; G = v; B = 0.5; }
    } render { mode: visual; }`,
    'msls'
  );
  assert.equal(msls.success, true, JSON.stringify(msls.diagnostics));
  const id = msls.parseResult.program!.init.identity;
  assert.equal(id.width, 640);
  assert.equal(id.height, 360);
  assert.equal(id.depth, 16);
  assert.equal(id.resT, 120);
  assert.equal(id.srX, 2.0);
  assert.equal(id.srY, 0.5);

  const combined = compileFbmsl(
    `process {
      resolution: 512x256;
      execute { R = u; G = v; B = 0.5; }
    } render { mode: visual; }`,
    'msls'
  );
  assert.equal(combined.success, true, JSON.stringify(combined.diagnostics));
  assert.equal(combined.parseResult.program!.init.identity.width, 512);
  assert.equal(combined.parseResult.program!.init.identity.height, 256);
});

test('93. post block is strictly optional (omitted or empty produces zero errors/warnings)', () => {
  const omitted = compileFbmsl(
    `init { identity { res: 32x32; } } process { execute { R = u; G = v; B = 0.4; } } render { mode: visual; }`,
    'msls'
  );
  assert.equal(omitted.success, true);
  assert.equal(omitted.diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning').length, 0);

  const emptyPost = compileFbmsl(
    `init { identity { res: 32x32; } } process { execute { R = u; G = v; B = 0.4; } } post {} render { mode: visual; }`,
    'msls'
  );
  assert.equal(emptyPost.success, true);
  assert.equal(emptyPost.diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning').length, 0);
});

test('94. Deterministic randomness, noise families, and Voronoi/cellular functions run on CPU & emit GLSL', () => {
  const src = `
program NoiseLab "Noise Lab"
init { identity { colorspace: RGB; res: 32x32; dur: 2.0; } }
process {
  execute {
    let h = hash3(x, y, t);
    let rn = rand(x, y, 7.0);
    let rr = rand_range(0.2, 0.8, x, y, 3.0);
    let n3 = noise3(x * 3.0, y * 3.0, t);
    let p2 = perlin(x * 4.0, y * 4.0);
    let p3 = perlin3(x * 2.0, y * 2.0, t);
    let s2 = simplex(x * 3.0, y * 3.0);
    let s3 = simplex3(x * 2.0, y * 2.0, t);
    let f3 = fbm3(x * 2.0, y * 2.0, t, 3);
    let rg = ridged(x * 3.0, y * 3.0, 3);
    let tb = turbulence(x * 3.0, y * 3.0, 3);
    let v1 = voronoi(x * 4.0, y * 4.0, 1.0);
    let w1 = worley(x * 4.0, y * 4.0, 0.8);
    let ve = voronoi_edge(x * 4.0, y * 4.0, 1.0);
    let vi = voronoi_id(x * 4.0, y * 4.0, 1.0);
    let wp = warp_noise(x * 2.0, y * 2.0, 1.1, 3);
    R = clamp((h + rn + rr + n3 + f3 + rg) / 6.0, 0.0, 1.0);
    G = clamp((p2 * 0.5 + 0.5 + p3 * 0.5 + 0.5 + s2 * 0.5 + 0.5 + s3 * 0.5 + 0.5 + tb) / 5.0, 0.0, 1.0);
    B = clamp((v1 + w1 + ve + vi + wp) / 5.0, 0.0, 1.0);
  }
}
render { mode: visual; }`;
  const compiled = compileFbmsl(src, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));

  const outA = new Float64Array(3);
  const outB = new Float64Array(3);
  compiled.executor!.evaluateField(0.35, -0.22, 0.67, 0.39, 0.5, {}, outA);
  compiled.executor!.evaluateField(0.35, -0.22, 0.67, 0.39, 0.5, {}, outB);
  assert.ok(Number.isFinite(outA[0]) && Number.isFinite(outA[1]) && Number.isFinite(outA[2]));
  assert.equal(outA[0], outB[0], 'Noise evaluation must be deterministic');
  assert.equal(outA[1], outB[1]);
  assert.equal(outA[2], outB[2]);

  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);
  for (const fn of ['fb_hash3(', 'fb_rand(', 'fb_rand_range(', 'fb_noise3(', 'fb_perlin(', 'fb_perlin3(', 'fb_simplex(', 'fb_simplex3(', 'fb_fbm3(', 'fb_ridged(', 'fb_turbulence(', 'fb_voronoi_core(', 'fb_warp_noise(']) {
    assert.ok(glsl.fragmentShader!.includes(fn), `Missing GLSL helper ${fn}`);
  }
});

test('96. Dictionary objects, active windows, vector components, and MSLS <-> MSLC round-trip', () => {
  const msls = `program DictTest "Dictionary Test"
init {
  identity { colorspace: RGB; res: 32x32; dur: 4.0; }
}
dictionary {
  object hero {
    active: 1..3;
    pos: [0.5, 0.25, 0];
    radius: 0.2;
  }
}
process {
  execute {
    let px = hero.pos.x;
    let active_mul = hero.active;
    R = clamp(px * active_mul, 0, 1);
    G = clamp(hero.radius * active_mul, 0, 1);
    B = clamp(hero.pos.y * active_mul, 0, 1);
  }
}
render { mode: visual; format: png; }`;

  const compiled = compileFbmsl(msls, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.parseResult.program?.dictionary?.objects.length, 1);

  const outOff = new Float64Array(3);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 0.5, {}, outOff);
  assert.ok(Math.abs(outOff[0]) < 1e-6, 'hero should be inactive at t=0.5');

  const outOn = new Float64Array(3);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 2.0, {}, outOn);
  assert.ok(Math.abs(outOn[0] - 0.5) < 1e-4, `Expected R=0.5 at t=2.0, got ${outOn[0]}`);
  assert.ok(Math.abs(outOn[1] - 0.2) < 1e-4, `Expected G=0.2 at t=2.0, got ${outOn[1]}`);
  assert.ok(Math.abs(outOn[2] - 0.25) < 1e-4, `Expected B=0.25 at t=2.0, got ${outOn[2]}`);

  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);

  const mslcText = convertFbmsl(msls, 'msls', 'mslc').output;
  assert.ok(mslcText.includes('@dictionary'), 'Expected @dictionary paragraph in MSLC output');
  const mslcParsed = compileFbmsl(mslcText, 'mslc');
  assert.equal(mslcParsed.success, true, JSON.stringify(mslcParsed.diagnostics));
  assert.equal(mslcParsed.parseResult.program?.dictionary?.objects.length, 1);
});

test('97. Layers, mask layers, cross-layer reads, compositing blends, and selective vs global post', () => {
  const msls = `program LayerTest "Layer Test"
init {
  identity { colorspace: RGB; res: 32x32; dur: 2.0; }
}
process {
  layer base {
    R = 0.2;
    G = 0.4;
    B = 0.6;
  }
  layer m mask {
    out = 0.5;
  }
  layer fg blend: add opacity: 1.0 mask: m {
    R = 0.4;
    G = base.luma;
    B = m.mask * 0.2;
  }
}
post {
  layer fg {
    stage boost {
      out = clamp(in + rgb(0.2, 0.0, 0.0), 0.0, 1.0);
    }
  }
  stage global_tint layer all {
    out = clamp(in * 1.0, 0.0, 1.0);
  }
}
render { mode: visual; format: png; }`;

  const compiled = compileFbmsl(msls, 'msls');
  assert.equal(compiled.success, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.parseResult.program?.process.layers?.length, 3);

  const out = new Float64Array(3);
  compiled.executor!.evaluateField(0, 0, 0.5, 0.5, 0.5, {}, out);
  // base.r=0.2; fg pre-post r=0.4, selective boost -> 0.6; masked by m=0.5 add -> 0.2 + 0.5*0.6 = 0.5
  assert.ok(Math.abs(out[0] - 0.5) < 1e-3, `Expected R≈0.5 after selective post + mask add blend, got ${out[0]}`);
  assert.ok(out[1] > 0.4 && out[1] < 0.8, `Expected G boosted via base.luma cross-layer read, got ${out[1]}`);

  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.equal(glsl.success, true, glsl.error);

  // Round-trip MSLS -> MSLC -> MSLS
  const mslc = convertFbmsl(msls, 'msls', 'mslc').output;
  assert.ok(mslc.includes('layer fg'), 'Expected layer fg in MSLC');
  const mslcRes = compileFbmsl(mslc, 'mslc');
  assert.equal(mslcRes.success, true, JSON.stringify(mslcRes.diagnostics));
  assert.equal(mslcRes.parseResult.program?.process.layers?.length, 3);
  const backMsls = convertFbmsl(mslc, 'mslc', 'msls').output;
  const backRes = compileFbmsl(backMsls, 'msls');
  assert.equal(backRes.success, true, JSON.stringify(backRes.diagnostics));
});

test('98. Dictionary and layer diagnostics emit errors for cycles/invalid members and warnings for unbounded scale', () => {
  // Cycle & unknown member errors
  const badLayerSrc = `init { identity { res: 16x16; } }
process {
  layer a { R = b.r; G = 0; B = 0; }
  layer b { R = a.r; G = 0; B = 0; }
  layer c { R = a.nonexistent; G = 0; B = 0; }
}
render { mode: visual; }`;
  const badRes = compileFbmsl(badLayerSrc, 'msls');
  const codes = new Set(badRes.diagnostics.map((d) => d.code));
  assert.ok(codes.has('FBMSL_LAYER_CYCLE'), `Expected FBMSL_LAYER_CYCLE, got ${[...codes].join(',')}`);
  assert.ok(codes.has('FBMSL_LAYER_UNKNOWN_MEMBER'), `Expected FBMSL_LAYER_UNKNOWN_MEMBER, got ${[...codes].join(',')}`);
  assert.ok(codes.has('FBMSL_LAYER_FORWARD_REF'), `Expected FBMSL_LAYER_FORWARD_REF, got ${[...codes].join(',')}`);

  // Dictionary cycle error
  const badDictSrc = `init { identity { res: 16x16; } }
dictionary {
  object o1 { v: o2.v + 1; }
  object o2 { v: o1.v + 1; }
}
process { execute { R = o1.v; G = o1.missing; B = 0; } }
render { mode: visual; }`;
  const badDictRes = compileFbmsl(badDictSrc, 'msls');
  const dCodes = new Set(badDictRes.diagnostics.map((d) => d.code));
  assert.ok(dCodes.has('FBMSL_DICT_CYCLE'), `Expected FBMSL_DICT_CYCLE, got ${[...dCodes].join(',')}`);
  assert.ok(dCodes.has('FBMSL_OBJECT_UNKNOWN_PROP'), `Expected FBMSL_OBJECT_UNKNOWN_PROP, got ${[...dCodes].join(',')}`);

  // Unbounded high-count layers & objects emit warnings, NOT hard errors
  const manyObjs = Array.from({ length: 26 }, (_, i) => `  object obj_${i} { v: ${i * 0.01}; }`).join('\n');
  const manyLayers = Array.from({ length: 10 }, (_, i) => `  layer lyr_${i} blend: add opacity: 0.05 { R = obj_${i}.v; G = 0; B = 0; }`).join('\n');
  const bigSrc = `init { identity { res: 16x16; } }
dictionary {
${manyObjs}
}
process {
${manyLayers}
}
post {
  stage s layer missing_layer { out = in; }
}
render { mode: visual; }`;
  const bigRes = compileFbmsl(bigSrc, 'msls');
  const bigErrs = bigRes.diagnostics.filter((d) => d.severity === 'error');
  const bigWarnCodes = new Set(bigRes.diagnostics.filter((d) => d.severity === 'warning').map((d) => d.code));
  assert.equal(bigErrs.length, 0, `Unbounded layers/objects should not hard-error: ${JSON.stringify(bigErrs)}`);
  assert.ok(bigWarnCodes.has('FBMSL_DICT_COUNT_HIGH'), 'Expected FBMSL_DICT_COUNT_HIGH warning');
  assert.ok(bigWarnCodes.has('FBMSL_LAYER_COUNT_HIGH'), 'Expected FBMSL_LAYER_COUNT_HIGH warning');
  assert.ok(bigWarnCodes.has('FBMSL_POST_UNKNOWN_LAYER'), 'Expected FBMSL_POST_UNKNOWN_LAYER warning');
});

test('99. Synthwave Fuji Sunset (MSLC) parses cleanly, compiles to GLSL, and animates grid/sun/clouds', () => {
  const preset = PRESET_PROGRAMS.find((p) => p.id === 'preset-mslc-synthwave-fuji');
  assert.ok(preset, 'Expected preset-mslc-synthwave-fuji');
  assert.equal(preset.variant, 'mslc');
  const compiled = compileFbmsl(preset.code, preset.variant);
  const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
  assert.equal(errors.length, 0, `Errors: ${JSON.stringify(errors)}`);
  assert.ok(compiled.executor, 'Expected executor');

  const glsl = compileFbmslToGlsl(compiled.parseResult.program!);
  assert.ok(glsl.success && glsl.fragmentShader && glsl.fragmentShader.length > 200, `GLSL failed: ${glsl.error}`);

  const a = new Float64Array(4);
  const b = new Float64Array(4);

  // Lower perspective grid must animate with time
  let gridDiff = 0;
  for (let i = -3; i <= 3; i++) {
    const px = i * 0.25;
    compiled.executor.evaluateField(px, -0.55, 0.5, 0.5, 0.0, {}, a);
    compiled.executor.evaluateField(px, -0.55, 0.5, 0.5, 1.3, {}, b);
    gridDiff += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  }
  assert.ok(gridDiff > 0.1, `Expected perspective grid to animate across time, gridDiff=${gridDiff}`);

  // Upper sky/sun/fuji/clouds must evaluate finite bounded colors
  compiled.executor.evaluateField(-0.75, 0.4, 0.5, 0.5, 0.5, {}, a);
  assert.ok(Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2]), 'Expected finite sun pixel');
  compiled.executor.evaluateField(0.75, 0.15, 0.5, 0.5, 0.5, {}, b);
  assert.ok(Number.isFinite(b[0]) && Number.isFinite(b[1]) && Number.isFinite(b[2]), 'Expected finite fuji pixel');

  // Battery param defaults to 1.0 and reduces saturation/intensity when lowered
  const hi = new Float64Array(4);
  const lo = new Float64Array(4);
  compiled.executor.evaluateField(0.1, -0.2, 0.5, 0.5, 0.0, { battery: 1.0 }, hi);
  compiled.executor.evaluateField(0.1, -0.2, 0.5, 0.5, 0.0, { battery: 0.0 }, lo);
  assert.ok(
    Math.abs(hi[0] - lo[0]) + Math.abs(hi[1] - lo[1]) + Math.abs(hi[2] - lo[2]) > 0.05,
    'Expected battery parameter to modulate image'
  );
});

test('100. Language-level optimizations: pure fn hoisting, range analysis + fast_math, constant loops, bool locals, branchless palettes, in-bounds indexing, frame uniforms, and pointwise post fusion', () => {
  // 1) Pure user function hoisting drastically shrinks multi-call shaders (3D Formula Raymarcher)
  const rayPreset = PRESET_PROGRAMS.find((p) => p.name === '3D Formula Raymarcher');
  assert.ok(rayPreset, 'Missing 3D Formula Raymarcher preset');
  const rayCompiled = compileFbmsl(rayPreset!.code, rayPreset!.variant);
  assert.equal(rayCompiled.success, true);
  const rayGlsl = compileFbmslToGlsl(rayCompiled.parseResult.program!);
  assert.equal(rayGlsl.success, true);
  assert.ok(rayGlsl.fragmentShader!.includes('float fb_fn_'), 'Expected hoisted fb_fn_ pure function in raymarcher');
  assert.ok(
    rayGlsl.fragmentShader!.length < 18000,
    `Expected hoisted raymarcher GLSL < 18KB (was 46KB), got ${rayGlsl.fragmentShader!.length} B`
  );

  // 2) Optional fast_math round-trips in MSLS <-> MSLC and removes safety guards
  const fmMsls = `
program FastMathDemo
init {
  identity { colorspace: RGB; resolution: 128x128; duration: 2; }
  palette grad { 0.0: "#000000"; 0.5: "#ff8800"; 1.0: "#ffffff"; }
  define {
    phase = sin(t * 2.0) + cos(t * 3.0);
    safe_r = sqrt(x * x + y * y);
    tbl = [0.1, 0.4, 0.7, 1.0];
  }
}
process {
  execute {
    let flag = x > 0 && y > 0;
    let a = sqrt(x * x + 1.0);
    let b = tbl[2];
    let c = log(abs(phase) + 1.0);
    let d = a / (abs(phase) + 0.5);
    let val = flag ? b : 0.0;
    let pal = palette(grad, clamp(val + c * 0.1 + d * 0.1 + safe_r * 0.1, 0.0, 1.0));
    R = pal.r;
    G = pal.g;
    B = pal.b;
  }
}
post {
  stage gain blend { out = in * 1.1; }
  stage curve blend { out = pow(max(in, 0.0), 0.9); }
  stage bias blend { out = in + 0.02; }
}
render {
  mode: visual;
  clamp: true;
  fast_math: true;
}`;
  const fmParsed = compileFbmsl(fmMsls, 'msls');
  assert.equal(fmParsed.success, true, JSON.stringify(fmParsed.diagnostics));
  assert.equal(fmParsed.parseResult.program!.render.fastMath, true);
  // MSLS <-> MSLC round-trip preserves fast_math
  const asMslc = serializeMslc(fmParsed.parseResult.program!);
  assert.ok(asMslc.includes('fast_math=on'), `Expected fast_math=on in MSLC:\n${asMslc}`);
  const fmMslcParsed = compileFbmsl(asMslc, 'mslc');
  assert.equal(fmMslcParsed.success, true);
  assert.equal(fmMslcParsed.parseResult.program!.render.fastMath, true);
  const backToMsls = serializeMsls(fmMslcParsed.parseResult.program!);
  assert.ok(backToMsls.includes('fast_math: true;'), `Expected fast_math: true; in MSLS:\n${backToMsls}`);

  // Safe default mode (fast_math off) still drops proven-safe guards, in-bounds clamps, bool round-trips, branches in 3-stop palettes, and fuses pointwise post passes
  const safeProg = { ...fmParsed.parseResult.program!, render: { ...fmParsed.parseResult.program!.render, fastMath: false } };
  const safeGlsl = compileFbmslToGlsl(safeProg, { hoistFrameUniforms: true });
  assert.equal(safeGlsl.success, true);
  const mainSrc = safeGlsl.fragmentShader!;
  assert.ok(!mainSrc.includes('fb_div('), 'Expected proven non-zero divisor to skip fb_div');
  assert.ok(!mainSrc.includes('sqrt(max('), 'Expected proven non-negative sqrt to skip max(..., 0.0)');
  assert.ok(!mainSrc.includes('log(max('), 'Expected proven positive log to skip max(..., 1e-9)');
  assert.ok(!mainSrc.includes('clamp(floor('), 'Expected constant in-bounds array index to skip clamp(floor(...))');
  assert.ok(mainSrc.includes('bool v_flag ='), 'Expected native GLSL bool local for pure-bool var');
  assert.ok(!mainSrc.includes('if (tt <= '), 'Expected branchless 3-stop palette helper');
  assert.ok(mainSrc.includes('uniform float u_fu0;'), 'Expected hoisted frame uniform u_fu0');
  assert.ok(safeGlsl.frameUniforms && safeGlsl.frameUniforms.length >= 1, 'Expected frameUniforms metadata');

  // Verify pointwise post-FX fusion collapses 3 consecutive pointwise stages into 1 pass
  const postPasses = (safeGlsl.passes ?? []).filter((p) => p.postMeta?.isPost);
  assert.equal(postPasses.length, 1, `Expected 3 pointwise post stages fused into 1 pass, got ${postPasses.length}`);
  assert.ok(postPasses[0].name.startsWith('fused_'), `Expected fused pass name, got ${postPasses[0].name}`);

  // Verify fast_math mode emits raw unguarded ops even when inputs are unknown
  const unguardedSrc = `
@init
cs=RGB
@p=0.5[-2..2:0.1]
@process
v = sqrt(p) + log(p) + (x / p)
R = v
G = v
B = v
@render
out=visual fast_math=on`;
  const ugRes = compileFbmsl(unguardedSrc, 'mslc');
  assert.equal(ugRes.success, true);
  const ugGlsl = compileFbmslToGlsl(ugRes.parseResult.program!);
  assert.equal(ugGlsl.success, true);
  assert.ok(!ugGlsl.fragmentShader!.includes('fb_div('), 'fast_math should skip fb_div');
  assert.ok(!ugGlsl.fragmentShader!.includes('sqrt(max('), 'fast_math should skip sqrt(max)');
  assert.ok(!ugGlsl.fragmentShader!.includes('log(max('), 'fast_math should skip log(max)');
});





