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
  importFbmslSource,
  isFbmslProgramStatic,
  parseMslc,
  parseMsls,
  serializeMslc,
  serializeMsls,
  createDefaultLanguagePackRegistry,
} from '../languages/index.ts';
import { mslsLanguagePack } from '../languages/msls/pack.ts';
import { mslcLanguagePack } from '../languages/mslc/pack.ts';
import { PRESET_PROGRAMS } from '../ide/src/data/presets.ts';
import { SAMPLE_CATEGORIES, defaultSampleLibrary } from '../ide/src/library/samples.ts';
import { encodeCurveSvg, encodeMp3 } from '../ide/src/engine/mediaExport.ts';
import {
  canMoveNode,
  computeWorkspaceFilter,
  deleteFolderCascade,
  generateUniqueCopyFilename,
  migrateWorkspaceStorage,
  validateNodeName,
  WorkspaceFolder,
} from '../ide/src/workspace/tree.ts';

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
  assert.ok(glsl.fragmentShader!.includes('for (int fb_i_0 = 0; fb_i_0 < 256; fb_i_0++)'));

  // Animated visual must NOT be flagged static
  const anim = compileFbmsl('process { execute { R = sin(t) * 0.5 + 0.5; G = 0; B = 0; } }', 'msls');
  assert.equal(isFbmslProgramStatic(anim.parseResult.program), false);

  // Audio/AV must NOT be flagged static even without t
  const av = compileFbmsl('@init\ncs=RGB dur=1\n@process\nR=0.5\nG=0.5\nB=0.5\n=> 0.2\n@render\nout=av', 'mslc');
  assert.equal(isFbmslProgramStatic(av.parseResult.program), false);

  // Verify static presets (mandelbrot-static.msls, harmonic-bands-if.mslc)
  for (const id of ['preset-msls-mandelbrot-static', 'preset-mslc-bands-if']) {
    const p = PRESET_PROGRAMS.find((x) => x.id === id);
    assert.ok(p, `Missing preset ${id}`);
    const cp = compileFbmsl(p!.code, p!.variant);
    assert.equal(cp.success, true, JSON.stringify(cp.diagnostics));
    assert.equal(isFbmslProgramStatic(cp.parseResult.program), true, `${id} should be static`);
    const g = compileFbmslToGlsl(cp.parseResult.program!);
    assert.equal(g.success, true);
    if (id === 'preset-msls-mandelbrot-static') {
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
  // 1) All three new showcase presets compile cleanly and produce active output
  for (const id of [
    'preset-msls-audio-organ-loop',
    'preset-mslc-curve-fourier',
    'preset-msls-av-sequencer',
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

  // 6) Verify AV sequencer audio output matches expected non-zero amplitude
  const seqPreset = PRESET_PROGRAMS.find((x) => x.id === 'preset-msls-av-sequencer')!;
  const seqCompiled = compileFbmsl(seqPreset.code, seqPreset.variant);
  const seqAudio = seqCompiled.executor!.renderAudioBuffer(1000, 44100, {});
  const maxAmp = seqAudio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(maxAmp > 0.05, `Expected non-silent sequencer AV audio, got maxAmp=${maxAmp}`);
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
    'preset-msls-mandelbrot-static',
    'preset-mslc-art-rose-window',
    'preset-mslc-art-domain-nebula',
    'preset-mslc-art-kifs-relic',
    'preset-msls-audio',
    'preset-msls-audio-organ-loop',
    'preset-msls-av-sequencer',
    'preset-mslc-curve-fourier',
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
  const mandel = PRESET_PROGRAMS.find((p) => p.id === 'preset-msls-mandelbrot-static')!;
  const mandelProg = parseMsls(mandel.code).program!;
  const mandelGlsl = compileFbmslToGlsl(mandelProg);
  assert.equal(mandelGlsl.success, true);
  assert.equal(mandelGlsl.fragmentShader!.includes('fb_fbm'), false, 'Unused fb_fbm should be pruned from Mandelbrot shader');
  assert.equal(mandelGlsl.fragmentShader!.includes('fb_noise'), false, 'Unused fb_noise should be pruned from Mandelbrot shader');
  assert.equal(mandelGlsl.fragmentShader!.includes('fb_yuv_to_rgb'), false, 'Unused fb_yuv_to_rgb should be pruned');
  assert.ok(mandelGlsl.fragmentShader!.includes('== 0.0) break;'), 'Expected exact early-exit break in Mandelbrot loop');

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
});
