import { MATH_CONSTANTS, OUTPUT_CONSTRUCTORS, SCALAR_FUNCTIONS } from './stdlib';
import { ColorSpaceRegistry, defaultColorSpaceRegistry } from './colorSpaces';
import { collectExprRefs } from './expr';
import {
  FbmslDependencyTag,
  FbmslDiagnostic,
  FbmslExpr,
  FbmslFunctionDecl,
  FbmslProgram,
} from './types';
import { validateDictionaryAndLayers } from './layersDict';

import {
  ARRAY_MATH_FUNCS,
  KERNEL_GENERATORS,
  POST_AUDIO_FUNCS,
  POST_VISUAL_FUNCS,
  evalConstArrayOrScalar,
  inferArrayShape,
  isArrayValue,
} from './arrayMath';

const SPATIAL_FUNCS = new Set([
  'sample',
  'neighbor',
  'gradx',
  'grady',
  'laplace',
  'sample_img',
  'sample_buf',
  'sample_buf_uv',
  'convolve',
  'convolve_x',
  'convolve_y',
  'convolve_luma',
  'blur',
  'motion_blur',
  'edge_mag',
  'ascii_mask',
  'ascii_mask_at',
  'dispersion',
  'refract_post',
  'bokeh',
  'halftone_cmyk',
  'optical_flow',
  'flow_warp',
  'sonify',
  'sonify_col',
  'wavetable',
]);
const TEMPORAL_FUNCS = new Set(['prev', 'history', 'history_uv', 'frame_prev', 'prev_frame', 'prev_frame_uv', 'optical_flow', 'flow_warp']);
const AUTODIFF_FUNCS = new Set(['deriv', 'ddx', 'ddy', 'grad', 'div', 'curl', 'lap']);
const PATTERN_FUNCS = new Set(['pat', 'pat_gate', 'pat_note', 'pat_vel']);
const TEMPORAL_VARS = new Set(['t', 'time', 'frame', 'dur']);
const COORD_VARS = new Set([
  'x', 'y', 'u', 'v', 'r', 'theta', 's', 'i', 'sr',
  'rms', 'bass', 'mid', 'high',
  'has_img',
]);
const INTERACTIVE_OR_AUDIO_VARS = new Set([
  'rms', 'bass', 'mid', 'high',
]);
const LIVE_AUDIO_VIEW_FUNCS = new Set([
  'audio_env_max', 'audio_env_min', 'audio_dry_max', 'audio_dry_min',
  'audio_wave', 'audio_wave_dry', 'audio_fft', 'audio_fft_dry',
  'audio_stft', 'audio_view',
]);

/**
 * Validates FBMSL semantic rules across BOTH MSLS and MSLC programs:
 * - Colour space existence and channel name uniqueness
 * - Function hoisting (block-level functions callable before definition)
 * - Inline function explicit ordering (cannot be called before declaration order)
 * - Undefined symbol and arity checks
 * - Operation dependency classification & execution strategy hinting
 */
export function validateAndClassifyFbmsl(
  program: FbmslProgram,
  registry: ColorSpaceRegistry = defaultColorSpaceRegistry
): FbmslDiagnostic[] {
  const diagnostics: FbmslDiagnostic[] = [];

  // 1. Validate colour space
  const cs = registry.get(program.init.identity.colorSpace);
  if (!cs) {
    diagnostics.push({
      severity: 'error',
      code: 'FBMSL_UNKNOWN_COLORSPACE',
      message: `Unknown colour space '${program.init.identity.colorSpace}'. Supported: ${registry
        .list()
        .map((c) => c.id)
        .join(', ')}.`,
      line: program.init.span?.line ?? 1,
      column: program.init.span?.column ?? 1,
      variant: program.variant,
      stage: 'semantic',
    });
  }

  // 1b. Validate output length configuration conflict (duration vs frameCount)
  if (program.init.identity.durationExplicit && program.init.identity.frameCountExplicit) {
    diagnostics.push({
      severity: 'error',
      code: 'FBMSL_OUTPUT_LENGTH_CONFLICT',
      message: `Both 'duration' (${program.init.identity.duration}s) and 'frames' (${program.init.identity.frameCount}) are specified. Specify only one output length mode.`,
      line: program.init.span?.line ?? 1,
      column: program.init.span?.column ?? 1,
      variant: program.variant,
      stage: 'semantic',
    });
  }

  // 1c. Animated video programs (visual/av with temporal dependency) must explicitly specify duration or frames
  const isVideoMode = program.render.mode === 'visual' || program.render.mode === 'av';
  const hasExplicitLength =
    program.init.identity.durationExplicit || program.init.identity.frameCountExplicit;
  if (isVideoMode && !hasExplicitLength && hasFbmslTimelineDependency(program)) {
    diagnostics.push({
      severity: 'error',
      code: 'FBMSL_VIDEO_DURATION_REQUIRED',
      message:
        program.variant === 'mslc'
          ? `Animated ${program.render.mode} programs must specify output length in @init using either 'dur=<seconds>' or 'frames=<count>' (not both).`
          : `Animated ${program.render.mode} programs must specify output length in init.identity using either 'duration: <seconds>;' or 'frames: <count>;' (not both).`,
      line: program.init.span?.line ?? 1,
      column: program.init.span?.column ?? 1,
      variant: program.variant,
      stage: 'semantic',
    });
  }

  // 2. Validate unique channel names
  const channelNames = new Set<string>();
  for (const ch of program.init.channels) {
    if (channelNames.has(ch.variableName)) {
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_DUPLICATE_CHANNEL',
        message: `Duplicate channel variable name '${ch.variableName}'.`,
        line: ch.span?.line ?? 1,
        column: ch.span?.column ?? 1,
        variant: program.variant,
        stage: 'semantic',
      });
    }
    channelNames.add(ch.variableName);
  }

  // 3. Build function table with explicit scope/ordering rules
  const blockFunctions = new Map<string, FbmslFunctionDecl>();
  const inlineFunctions = new Map<string, FbmslFunctionDecl>();

  for (const fn of program.process.functions) {
    if (fn.scope === 'block') {
      if (blockFunctions.has(fn.name)) {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_DUPLICATE_FN',
          message: `Function '${fn.name}' is already defined in this process block.`,
          line: fn.span.line,
          column: fn.span.column,
          variant: program.variant,
          stage: 'semantic',
        });
      } else {
        blockFunctions.set(fn.name, fn);
      }
    }
  }

  // 2b. Validate declared palettes
  const paletteNames = new Set<string>();
  for (const pal of program.init.palettes ?? []) {
    if (paletteNames.has(pal.name)) {
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_DUPLICATE_PALETTE',
        message: `Duplicate palette name '${pal.name}'.`,
        line: pal.span.line,
        column: pal.span.column,
        variant: program.variant,
        stage: 'semantic',
      });
    }
    if (!pal.stops || pal.stops.length === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_EMPTY_PALETTE',
        message: `Palette '${pal.name}' must define at least one color stop.`,
        line: pal.span.line,
        column: pal.span.column,
        variant: program.variant,
        stage: 'semantic',
      });
    }
    paletteNames.add(pal.name);
  }

  // 2c. Validate declared multi-pass buffers
  const bufferNames = new Set<string>();
  for (const buf of program.process.buffers ?? []) {
    if (bufferNames.has(buf.name)) {
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_DUPLICATE_BUFFER',
        message: `Duplicate buffer pass name '${buf.name}'.`,
        line: buf.span.line,
        column: buf.span.column,
        variant: program.variant,
        stage: 'semantic',
      });
    }
    bufferNames.add(buf.name);
  }

  // 2d. Validate dictionary objects & layers (unbounded warnings + cycle/member errors)
  diagnostics.push(...validateDictionaryAndLayers(program));
  const dictObjNames = new Set((program.dictionary?.objects ?? []).map((o) => o.name));
  const layerNames = new Set((program.process.layers ?? []).map((l) => l.name));

  // Known identifiers at start of process
  const baseSymbols = new Set<string>([
    ...COORD_VARS,
    ...TEMPORAL_VARS,
    ...Object.keys(MATH_CONSTANTS),
    ...program.init.params.map((p) => p.name),
    ...program.init.variables.map((v) => v.name),
    ...program.init.samples.map((s) => s.name),
    ...(program.init.states ?? []).map((s) => s.name),
    ...paletteNames,
    ...bufferNames,
    ...dictObjNames,
    ...layerNames,
    ...channelNames,
  ]);

  const checkExpr = (
    expr: FbmslExpr,
    localSymbols: Set<string>,
    orderIndex: number,
    activeStack: Set<string>
  ) => {
    switch (expr.type) {
      case 'number':
      case 'string':
        return;
      case 'ident':
        if (!localSymbols.has(expr.name)) {
          // Detect likely implicit multiplication such as `xyt` or `xy`
          const chars = expr.name.split('');
          if (chars.length >= 2 && chars.every((ch) => localSymbols.has(ch))) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_IMPLICIT_MULTIPLICATION',
              message: `Implicit multiplication '${expr.name}' is not permitted. Write explicit multiplication: '${chars.join(' * ')}'.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          } else {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_UNDEFINED_SYMBOL',
              message: `Undefined symbol '${expr.name}'.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          }
        }
        return;
      case 'unary':
        checkExpr(expr.operand, localSymbols, orderIndex, activeStack);
        return;
      case 'binary':
        checkExpr(expr.left, localSymbols, orderIndex, activeStack);
        checkExpr(expr.right, localSymbols, orderIndex, activeStack);
        return;
      case 'ternary':
        checkExpr(expr.condition, localSymbols, orderIndex, activeStack);
        checkExpr(expr.consequent, localSymbols, orderIndex, activeStack);
        checkExpr(expr.alternate, localSymbols, orderIndex, activeStack);
        return;
      case 'array': {
        if (expr.elements.length === 0 || expr.elements.length > 32) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_ARRAY_SIZE',
            message: `Array literal length (${expr.elements.length}) must be between 1 and 32.`,
            line: expr.span.line,
            column: expr.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
        }
        // Verify rectangular shape for 2D arrays
        let rowLen: number | null = null;
        for (const el of expr.elements) {
          if (el.type === 'array') {
            if (rowLen === null) rowLen = el.elements.length;
            else if (el.elements.length !== rowLen) {
              diagnostics.push({
                severity: 'error',
                code: 'FBMSL_ARRAY_RAGGED',
                message: `2D array rows must have equal length (expected ${rowLen}, got ${el.elements.length}).`,
                line: el.span.line,
                column: el.span.column,
                variant: program.variant,
                stage: 'semantic',
              });
            }
          }
          checkExpr(el, localSymbols, orderIndex, activeStack);
        }
        return;
      }
      case 'index': {
        checkExpr(expr.target, localSymbols, orderIndex, activeStack);
        checkExpr(expr.index, localSymbols, orderIndex, activeStack);
        return;
      }
      case 'member': {
        // Dictionary object properties (obj.pos, obj.active, obj.pos.x) and cross-layer reads (bg.luma, m.mask)
        // are validated with dedicated diagnostics by validateDictionaryAndLayers.
        if (
          (expr.object.type === 'ident' && (dictObjNames.has(expr.object.name) || layerNames.has(expr.object.name))) ||
          (expr.object.type === 'member' &&
            expr.object.object.type === 'ident' &&
            dictObjNames.has(expr.object.object.name))
        ) {
          return;
        }
        const isSwizzle = /^[xyzwrgba]{1,4}$/.test(expr.property);
        const isLen = expr.property === 'len' || expr.property === 'length';
        if (!isSwizzle && !isLen) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_UNKNOWN_MEMBER',
            message: `Unknown member '.${expr.property}'. Supported: .x/.y/.z/.w/.r/.g/.b/.a swizzles (1–4 chars), .len, .length.`,
            line: expr.span.line,
            column: expr.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
        }
        checkExpr(expr.object, localSymbols, orderIndex, activeStack);
        return;
      }
      case 'compose': {
        const composeLocals = new Set(localSymbols);
        expr.params.forEach((p) => composeLocals.add(p));
        for (const step of expr.steps) {
          checkExpr(step.expr, composeLocals, orderIndex, activeStack);
        }
        return;
      }
      case 'call': {
        // Check multi-pass buffer sampling calls: sample_buf(name, x, y) / sample_buf_uv(name, u, v)
        if (expr.name === 'sample_buf' || expr.name === 'sample_buf_uv') {
          if (expr.args.length !== 3) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_FN_ARITY',
              message: `'${expr.name}' expects 3 arguments (bufferName, coordA, coordB), got ${expr.args.length}.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          } else {
            const bArg = expr.args[0];
            if (bArg.type !== 'ident' || !bufferNames.has(bArg.name)) {
              diagnostics.push({
                severity: 'error',
                code: 'FBMSL_UNKNOWN_BUFFER',
                message: `Unknown buffer '${bArg.type === 'ident' ? bArg.name : '<expr>'}'. Declare it in process with 'buffer <name> { ... }'.`,
                line: bArg.span.line,
                column: bArg.span.column,
                variant: program.variant,
                stage: 'semantic',
              });
            }
            checkExpr(expr.args[1], localSymbols, orderIndex, activeStack);
            checkExpr(expr.args[2], localSymbols, orderIndex, activeStack);
          }
          return;
        }
        // Check built-in spatial/temporal, kernel, array-math, and post-processing builtins
        if (
          SPATIAL_FUNCS.has(expr.name) ||
          TEMPORAL_FUNCS.has(expr.name) ||
          KERNEL_GENERATORS.has(expr.name) ||
          ARRAY_MATH_FUNCS.has(expr.name) ||
          POST_VISUAL_FUNCS.has(expr.name) ||
          POST_AUDIO_FUNCS.has(expr.name) ||
          AUTODIFF_FUNCS.has(expr.name) ||
          PATTERN_FUNCS.has(expr.name)
        ) {
          expr.args.forEach((a) => checkExpr(a, localSymbols, orderIndex, activeStack));
          return;
        }
        // Check palette/gradient sampling calls
        if (
          expr.name === 'palette' ||
          expr.name === 'gradient' ||
          expr.name === 'palette_r' ||
          expr.name === 'palette_g' ||
          expr.name === 'palette_b' ||
          expr.name === 'gradient_r' ||
          expr.name === 'gradient_g' ||
          expr.name === 'gradient_b'
        ) {
          if (expr.args.length !== 2) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_FN_ARITY',
              message: `'${expr.name}' expects 2 arguments (paletteName, t), got ${expr.args.length}.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          } else {
            const pArg = expr.args[0];
            if (pArg.type !== 'ident' || !paletteNames.has(pArg.name)) {
              diagnostics.push({
                severity: 'error',
                code: 'FBMSL_UNKNOWN_PALETTE',
                message: `Unknown palette '${pArg.type === 'ident' ? pArg.name : '<expr>'}'. Declare it in init with 'palette <name>'.`,
                line: pArg.span.line,
                column: pArg.span.column,
                variant: program.variant,
                stage: 'semantic',
              });
            }
            checkExpr(expr.args[1], localSymbols, orderIndex, activeStack);
          }
          return;
        }
        // Check output/vector constructors with strict arity validation
        const ctorSpec = OUTPUT_CONSTRUCTORS[expr.name];
        if (ctorSpec) {
          if (!ctorSpec.arity.includes(expr.args.length)) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_FN_ARITY',
              message: `'${expr.name}' expects ${ctorSpec.arity.join(' or ')} argument(s), got ${expr.args.length}.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          }
          expr.args.forEach((a) => checkExpr(a, localSymbols, orderIndex, activeStack));
          return;
        }
        // Check inline functions first (if declared earlier in exec order)
        const inlineFn = inlineFunctions.get(expr.name);
        const blockFn = blockFunctions.get(expr.name);
        const futureInline = program.process.functions.find(
          (f) => f.scope === 'inline' && f.name === expr.name && f.orderIndex > orderIndex
        );

        if (inlineFn) {
          if (expr.args.length !== inlineFn.params.length) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_FN_ARITY',
              message: `Function '${expr.name}' expects ${inlineFn.params.length} argument(s), got ${expr.args.length}.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          }
          expr.args.forEach((a) => checkExpr(a, localSymbols, orderIndex, activeStack));
          return;
        }

        if (blockFn) {
          if (activeStack.has(blockFn.name)) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_FN_RECURSION',
              message: `Recursive function call detected for '${blockFn.name}'.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          } else if (expr.args.length !== blockFn.params.length) {
            diagnostics.push({
              severity: 'error',
              code: 'FBMSL_FN_ARITY',
              message: `Function '${expr.name}' expects ${blockFn.params.length} argument(s), got ${expr.args.length}.`,
              line: expr.span.line,
              column: expr.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          }
          expr.args.forEach((a) => checkExpr(a, localSymbols, orderIndex, activeStack));
          return;
        }

        if (futureInline) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_INLINE_FN_ORDER',
            message: `Inline function '${expr.name}' is called at order #${orderIndex} before its inline declaration at order #${futureInline.orderIndex}. Move it to the functions sub-block to call before definition.`,
            line: expr.span.line,
            column: expr.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
          expr.args.forEach((a) => checkExpr(a, localSymbols, orderIndex, activeStack));
          return;
        }

        const stdFn = SCALAR_FUNCTIONS[expr.name];
        if (!stdFn) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_UNKNOWN_FN',
            message: `Unknown function '${expr.name}'.`,
            line: expr.span.line,
            column: expr.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
        } else if (expr.args.length < stdFn.minArgs || expr.args.length > stdFn.maxArgs) {
          const expected =
            stdFn.minArgs === stdFn.maxArgs ? `${stdFn.minArgs}` : `${stdFn.minArgs}–${stdFn.maxArgs}`;
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_FN_ARITY',
            message: `'${expr.name}' expects ${expected} argument(s), got ${expr.args.length}.`,
            line: expr.span.line,
            column: expr.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
        }
        expr.args.forEach((a) => checkExpr(a, localSymbols, orderIndex, activeStack));
      }
    }
  };

  // Validate block-level (hoisted) functions including mutual recursion cycle detection
  const visitState = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const reportedCycles = new Set<string>();
  const detectCycle = (fnName: string, pathStack: string[]) => {
    const st = visitState.get(fnName) ?? 0;
    if (st === 1) {
      const key = [...pathStack.slice(pathStack.indexOf(fnName)), fnName].join('->');
      if (!reportedCycles.has(key)) {
        reportedCycles.add(key);
        const fn = blockFunctions.get(fnName);
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_FN_RECURSION',
          message: `Recursive function call cycle detected: ${key}.`,
          line: fn?.span.line ?? 1,
          column: fn?.span.column ?? 1,
          variant: program.variant,
          stage: 'semantic',
        });
      }
      return;
    }
    if (st === 2) return;
    visitState.set(fnName, 1);
    const fn = blockFunctions.get(fnName);
    if (fn) {
      const { calls } = collectExprRefs(fn.body);
      for (const callee of calls) {
        if (blockFunctions.has(callee)) {
          detectCycle(callee, [...pathStack, fnName]);
        }
      }
    }
    visitState.set(fnName, 2);
  };
  for (const fn of blockFunctions.values()) {
    detectCycle(fn.name, []);
    const fnLocals = new Set(baseSymbols);
    fn.params.forEach((p) => fnLocals.add(p));
    checkExpr(fn.body, fnLocals, Infinity, new Set([fn.name]));
  }

  // Validate ordered process stream (operations + inline functions)
  const workingSymbols = new Set(baseSymbols);
  type Event =
    | { kind: 'fn'; order: number; fn: FbmslFunctionDecl }
    | { kind: 'op'; order: number; opIdx: number };

  const events: Event[] = [
    ...program.process.functions
      .filter((f) => f.scope === 'inline')
      .map((fn) => ({ kind: 'fn' as const, order: fn.orderIndex, fn })),
    ...program.process.operations.map((op, opIdx) => ({
      kind: 'op' as const,
      order: op.orderIndex,
      opIdx,
    })),
  ].sort((a, b) => a.order - b.order);

  for (const ev of events) {
    if (ev.kind === 'fn') {
      if (inlineFunctions.has(ev.fn.name)) {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_DUPLICATE_FN',
          message: `Inline function '${ev.fn.name}' is already declared in scope.`,
          line: ev.fn.span.line,
          column: ev.fn.span.column,
          variant: program.variant,
          stage: 'semantic',
        });
      }
      const fnLocals = new Set(workingSymbols);
      ev.fn.params.forEach((p) => fnLocals.add(p));
      checkExpr(ev.fn.body, fnLocals, ev.order, new Set([ev.fn.name]));
      inlineFunctions.set(ev.fn.name, ev.fn);
      continue;
    }

    const op = program.process.operations[ev.opIdx];
    const validateOp = (
      targetOp: typeof op,
      scopeSymbols: Set<string>,
      loopDepth: number
    ): { refs: Set<string>; calls: Set<string> } => {
      const aggRefs = new Set<string>();
      const aggCalls = new Set<string>();

      const mergeRefs = (r: { refs: Set<string>; calls: Set<string> }) => {
        r.refs.forEach((x) => aggRefs.add(x));
        r.calls.forEach((x) => aggCalls.add(x));
      };

      if (targetOp.kind === 'break' || targetOp.kind === 'continue') {
        if (loopDepth <= 0) {
          diagnostics.push({
            severity: 'error',
            code: targetOp.kind === 'break' ? 'FBMSL_BREAK_OUTSIDE_LOOP' : 'FBMSL_CONTINUE_OUTSIDE_LOOP',
            message: `'${targetOp.kind}' can only be used inside a bounded 'for' or 'repeat' loop.`,
            line: targetOp.span.line,
            column: targetOp.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
        }
      } else if (targetOp.kind === 'if' && targetOp.branches) {
        for (const br of targetOp.branches) {
          checkExpr(br.condition, scopeSymbols, targetOp.orderIndex, new Set());
          mergeRefs(collectExprRefs(br.condition));
          const brScope = new Set(scopeSymbols);
          for (const inner of br.body) {
            mergeRefs(validateOp(inner, brScope, loopDepth));
          }
        }
        if (targetOp.elseBody) {
          const elScope = new Set(scopeSymbols);
          for (const inner of targetOp.elseBody) {
            mergeRefs(validateOp(inner, elScope, loopDepth));
          }
        }
      } else if (targetOp.kind === 'for' && targetOp.loop) {
        checkExpr(targetOp.loop.start, scopeSymbols, targetOp.orderIndex, new Set());
        checkExpr(targetOp.loop.end, scopeSymbols, targetOp.orderIndex, new Set());
        mergeRefs(collectExprRefs(targetOp.loop.start));
        mergeRefs(collectExprRefs(targetOp.loop.end));
        if (targetOp.loop.step) {
          checkExpr(targetOp.loop.step, scopeSymbols, targetOp.orderIndex, new Set());
          mergeRefs(collectExprRefs(targetOp.loop.step));
        }
        const loopScope = new Set(scopeSymbols);
        loopScope.add(targetOp.loop.varName);
        for (const inner of targetOp.body ?? []) {
          mergeRefs(validateOp(inner, loopScope, loopDepth + 1));
        }
      } else {
        const opLocals = new Set(scopeSymbols);
        targetOp.coords.forEach((c) => opLocals.add(c));
        checkExpr(targetOp.expr, opLocals, targetOp.orderIndex, new Set());
        mergeRefs(collectExprRefs(targetOp.expr));
      }

      const deps = new Set<FbmslDependencyTag>();
      const hasSpatialCall = Array.from(aggCalls).some((c) => SPATIAL_FUNCS.has(c));
      const hasTemporalCall = Array.from(aggCalls).some((c) => TEMPORAL_FUNCS.has(c));
      const hasTemporalRef = Array.from(aggRefs).some((r) => TEMPORAL_VARS.has(r));
      const hasOtherChannel = Array.from(aggRefs).some(
        (r) => channelNames.has(r) && r !== targetOp.target
      );

      if (targetOp.kind === 'channel') deps.add('channel-wide');
      else deps.add('pixel-level');

      if (hasSpatialCall) deps.add('spatial');
      if (hasTemporalCall || hasTemporalRef) deps.add('temporal');
      if (hasOtherChannel) deps.add('multi-channel');

      targetOp.dependencies = Array.from(deps);
      targetOp.references = Array.from(aggRefs);

      if (hasTemporalCall) targetOp.executionStrategy = 'history-temporal';
      else if (hasSpatialCall) targetOp.executionStrategy = 'stencil-spatial';
      else if (hasOtherChannel) targetOp.executionStrategy = 'multi-pass';
      else targetOp.executionStrategy = 'pointwise-simd';

      if (targetOp.kind === 'variable' || targetOp.kind === 'channel' || targetOp.kind === 'mask' || targetOp.kind === 'kernel') {
        scopeSymbols.add(targetOp.target);
      }
      return { refs: aggRefs, calls: aggCalls };
    };

    validateOp(op, workingSymbols, 0);
  }

  // Validate multi-pass buffer pass bodies (each buffer has its own local scope + baseSymbols + block/inline fns)
  for (const buf of program.process.buffers ?? []) {
    const bufScope = new Set(baseSymbols);
    for (const innerOp of buf.operations) {
      const validateBufOp = (
        targetOp: typeof innerOp,
        scopeSymbols: Set<string>,
        loopDepth: number
      ): void => {
        if (targetOp.kind === 'break' || targetOp.kind === 'continue') {
          if (loopDepth <= 0) {
            diagnostics.push({
              severity: 'error',
              code: targetOp.kind === 'break' ? 'FBMSL_BREAK_OUTSIDE_LOOP' : 'FBMSL_CONTINUE_OUTSIDE_LOOP',
              message: `'${targetOp.kind}' can only be used inside a bounded 'for' or 'repeat' loop.`,
              line: targetOp.span.line,
              column: targetOp.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          }
          return;
        }
        if (targetOp.kind === 'if' && targetOp.branches) {
          for (const br of targetOp.branches) {
            checkExpr(br.condition, scopeSymbols, Infinity, new Set());
            const brScope = new Set(scopeSymbols);
            br.body.forEach((b) => validateBufOp(b, brScope, loopDepth));
          }
          if (targetOp.elseBody) {
            const elScope = new Set(scopeSymbols);
            targetOp.elseBody.forEach((b) => validateBufOp(b, elScope, loopDepth));
          }
          return;
        }
        if (targetOp.kind === 'for' && targetOp.loop) {
          checkExpr(targetOp.loop.start, scopeSymbols, Infinity, new Set());
          checkExpr(targetOp.loop.end, scopeSymbols, Infinity, new Set());
          if (targetOp.loop.step) checkExpr(targetOp.loop.step, scopeSymbols, Infinity, new Set());
          const loopScope = new Set(scopeSymbols);
          loopScope.add(targetOp.loop.varName);
          (targetOp.body ?? []).forEach((b) => validateBufOp(b, loopScope, loopDepth + 1));
          return;
        }
        const opLocals = new Set(scopeSymbols);
        targetOp.coords.forEach((c) => opLocals.add(c));
        checkExpr(targetOp.expr, opLocals, Infinity, new Set());
        if (targetOp.kind === 'variable' || targetOp.kind === 'channel') {
          scopeSymbols.add(targetOp.target);
        }
      };
      validateBufOp(innerOp, bufScope, 0);
    }
  }

  // Validate process layers (each layer has isolated local scope + baseSymbols + out/value/mask)
  for (const lyr of program.process.layers ?? []) {
    const lyrScope = new Set(baseSymbols);
    lyrScope.add('out');
    lyrScope.add('value');
    lyrScope.add('mask');
    lyrScope.add('R');
    lyrScope.add('G');
    lyrScope.add('B');
    lyrScope.add('A');
    if (lyr.opacity) checkExpr(lyr.opacity, lyrScope, Infinity, new Set());
    if (lyr.maskExpr) checkExpr(lyr.maskExpr, lyrScope, Infinity, new Set());
    for (const innerOp of lyr.operations) {
      const validateLyrOp = (
        targetOp: typeof innerOp,
        scopeSymbols: Set<string>,
        loopDepth: number
      ): void => {
        if (targetOp.kind === 'break' || targetOp.kind === 'continue') {
          if (loopDepth <= 0) {
            diagnostics.push({
              severity: 'error',
              code: targetOp.kind === 'break' ? 'FBMSL_BREAK_OUTSIDE_LOOP' : 'FBMSL_CONTINUE_OUTSIDE_LOOP',
              message: `'${targetOp.kind}' can only be used inside a bounded 'for' or 'repeat' loop.`,
              line: targetOp.span.line,
              column: targetOp.span.column,
              variant: program.variant,
              stage: 'semantic',
            });
          }
          return;
        }
        if (targetOp.kind === 'if' && targetOp.branches) {
          for (const br of targetOp.branches) {
            checkExpr(br.condition, scopeSymbols, Infinity, new Set());
            const brScope = new Set(scopeSymbols);
            br.body.forEach((b) => validateLyrOp(b, brScope, loopDepth));
          }
          if (targetOp.elseBody) {
            const elScope = new Set(scopeSymbols);
            targetOp.elseBody.forEach((b) => validateLyrOp(b, elScope, loopDepth));
          }
          return;
        }
        if (targetOp.kind === 'for' && targetOp.loop) {
          checkExpr(targetOp.loop.start, scopeSymbols, Infinity, new Set());
          checkExpr(targetOp.loop.end, scopeSymbols, Infinity, new Set());
          if (targetOp.loop.step) checkExpr(targetOp.loop.step, scopeSymbols, Infinity, new Set());
          const loopScope = new Set(scopeSymbols);
          loopScope.add(targetOp.loop.varName);
          (targetOp.body ?? []).forEach((b) => validateLyrOp(b, loopScope, loopDepth + 1));
          return;
        }
        const opLocals = new Set(scopeSymbols);
        targetOp.coords.forEach((c) => opLocals.add(c));
        checkExpr(targetOp.expr, opLocals, Infinity, new Set());
        if (targetOp.kind === 'variable' || targetOp.kind === 'channel') {
          scopeSymbols.add(targetOp.target);
        }
      };
      validateLyrOp(innerOp, lyrScope, 0);
    }
  }

  // Register shared masks declared in process
  const sharedMaskNames = new Set<string>();
  for (const m of program.process.masks ?? []) {
    sharedMaskNames.add(m.name);
  }
  for (const op of program.process.operations) {
    if (op.kind === 'mask') sharedMaskNames.add(op.target);
  }

  // Validate post-processing block (supports sequential ops, masks, kernels, and named stages)
  if (program.post?.present && program.post.items.length > 0) {
    const postSymbols = new Set<string>([
      ...baseSymbols,
      ...sharedMaskNames,
      'src',
      'in',
      'orig',
      'prev',
      'out',
      'sig',
      'audio_in',
      'texel_x',
      'texel_y',
      'dx',
      'dy',
    ]);
    const postConsts = new Map<string, number | ReturnType<typeof evalConstArrayOrScalar>>();
    const arrayShapes = new Map<string, [number] | [number, number]>();
    const validChNames = new Set<string>([
      ...channelNames,
      ...(cs ? cs.defaultChannels : ['R', 'G', 'B']),
      'R', 'G', 'B', 'A', 'all', 'ALL',
    ]);

    const validatePostOp = (targetOp: FbmslProgram['process']['operations'][number], scope: Set<string>, loopDepth: number) => {
      if (targetOp.kind === 'break' || targetOp.kind === 'continue') {
        if (loopDepth <= 0) {
          diagnostics.push({
            severity: 'error',
            code: targetOp.kind === 'break' ? 'FBMSL_BREAK_OUTSIDE_LOOP' : 'FBMSL_CONTINUE_OUTSIDE_LOOP',
            message: `'${targetOp.kind}' can only be used inside a bounded 'for' or 'repeat' loop.`,
            line: targetOp.span.line,
            column: targetOp.span.column,
            variant: program.variant,
            stage: 'semantic',
          });
        }
        return;
      }
      if (targetOp.kind === 'if' && targetOp.branches) {
        for (const br of targetOp.branches) {
          checkExpr(br.condition, scope, Infinity, new Set());
          const brScope = new Set(scope);
          br.body.forEach((b) => validatePostOp(b, brScope, loopDepth));
        }
        if (targetOp.elseBody) {
          const elScope = new Set(scope);
          targetOp.elseBody.forEach((b) => validatePostOp(b, elScope, loopDepth));
        }
        return;
      }
      if (targetOp.kind === 'for' && targetOp.loop) {
        checkExpr(targetOp.loop.start, scope, Infinity, new Set());
        checkExpr(targetOp.loop.end, scope, Infinity, new Set());
        if (targetOp.loop.step) checkExpr(targetOp.loop.step, scope, Infinity, new Set());
        const loopScope = new Set(scope);
        loopScope.add(targetOp.loop.varName);
        (targetOp.body ?? []).forEach((b) => validatePostOp(b, loopScope, loopDepth + 1));
        return;
      }
      const opLocals = new Set(scope);
      targetOp.coords.forEach((c) => opLocals.add(c));
      checkExpr(targetOp.expr, opLocals, Infinity, new Set());
      const sh = inferArrayShape(targetOp.expr, arrayShapes);
      if (sh) arrayShapes.set(targetOp.target, sh);
      if (targetOp.kind === 'variable' || targetOp.kind === 'channel' || targetOp.kind === 'mask' || targetOp.kind === 'kernel') {
        scope.add(targetOp.target);
        postSymbols.add(targetOp.target);
      }
    };

    for (const item of program.post.items) {
      if (item.kind === 'mask' && item.mask) {
        checkExpr(item.mask.expr, postSymbols, Infinity, new Set());
        postSymbols.add(item.mask.name);
        sharedMaskNames.add(item.mask.name);
      } else if (item.kind === 'kernel' && item.kernel) {
        checkExpr(item.kernel.expr, postSymbols, Infinity, new Set());
        const envNum = new Map<string, number | import('./arrayMath').FbmslArrayValue>();
        postConsts.forEach((v, k) => { if (v !== null) envNum.set(k, v); });
        const evaluated = evalConstArrayOrScalar(item.kernel.expr, envNum);
        if (evaluated !== null) {
          postConsts.set(item.kernel.name, evaluated);
          if (isArrayValue(evaluated)) {
            arrayShapes.set(item.kernel.name, evaluated.dims);
          }
        }
        postSymbols.add(item.kernel.name);
      } else if (item.kind === 'op' && item.op) {
        validatePostOp(item.op, postSymbols, 0);
      } else if (item.kind === 'stage') {
        if (item.maskExpr) {
          checkExpr(item.maskExpr, postSymbols, Infinity, new Set());
        }
        if (item.channels) {
          for (const chName of item.channels) {
            if (!validChNames.has(chName)) {
              diagnostics.push({
                severity: 'warning',
                code: 'FBMSL_UNKNOWN_POST_CHANNEL',
                message: `Channel '${chName}' is not active in colour space ${program.init.identity.colorSpace}.`,
                line: item.span.line,
                column: item.span.column,
                variant: program.variant,
                stage: 'semantic',
              });
            }
          }
        }
        const stageScope = new Set(postSymbols);
        for (const sop of item.operations ?? []) {
          validatePostOp(sop, stageScope, 0);
        }
      } else if (item.kind === 'layer' && item.items) {
        const subScope = new Set(postSymbols);
        for (const sub of item.items) {
          if (sub.kind === 'mask' && sub.mask) {
            checkExpr(sub.mask.expr, subScope, Infinity, new Set());
            subScope.add(sub.mask.name);
          } else if (sub.kind === 'op' && sub.op) {
            validatePostOp(sub.op, subScope, 0);
          } else if (sub.kind === 'stage') {
            if (sub.maskExpr) checkExpr(sub.maskExpr, subScope, Infinity, new Set());
            const stageScope = new Set(subScope);
            for (const sop of sub.operations ?? []) {
              validatePostOp(sop, stageScope, 0);
            }
          }
        }
      }
    }
  }

  return diagnostics;
}

function hasFbmslDynamicDependency(
  program: FbmslProgram | null,
  includeInteractive: boolean
): boolean {
  if (!program) return true;
  if (program.render.mode === 'audio' || program.render.mode === 'av') return true;

  const isTempExpr = (expr: FbmslExpr): boolean => {
    const { refs, calls } = collectExprRefs(expr);
    for (const r of refs) {
      if (r === 't' || r === 'time' || r === 'frame') return true;
      if (includeInteractive && INTERACTIVE_OR_AUDIO_VARS.has(r)) return true;
    }
    for (const c of calls) {
      if (TEMPORAL_FUNCS.has(c)) return true;
      if (includeInteractive && LIVE_AUDIO_VIEW_FUNCS.has(c)) return true;
    }
    return false;
  };

  for (const v of program.init.variables) {
    if (isTempExpr(v.expr)) return true;
  }
  for (const fn of program.process.functions) {
    if (isTempExpr(fn.body)) return true;
  }

  const hasTempOp = (op: FbmslProgram['process']['operations'][number]): boolean => {
    if (op.kind === 'if' && op.branches) {
      for (const br of op.branches) {
        if (isTempExpr(br.condition)) return true;
        if (br.body.some(hasTempOp)) return true;
      }
      if (op.elseBody && op.elseBody.some(hasTempOp)) return true;
      return false;
    }
    if (op.kind === 'for' && op.loop) {
      if (isTempExpr(op.loop.start) || isTempExpr(op.loop.end)) return true;
      if (op.loop.step && isTempExpr(op.loop.step)) return true;
      if ((op.body ?? []).some(hasTempOp)) return true;
      return false;
    }
    if (op.kind === 'break' || op.kind === 'continue') return false;
    return isTempExpr(op.expr);
  };

  for (const buf of program.process.buffers ?? []) {
    if (buf.operations.some(hasTempOp)) return true;
    // Self-referencing buffer pass behaves like ping-pong feedback -> always dynamic
    const hasSelfRef = (ops: FbmslProgram['process']['operations']): boolean => {
      for (const op of ops) {
        if (op.kind === 'if') {
          if (op.branches?.some((br) => hasSelfRef(br.body))) return true;
          if (op.elseBody && hasSelfRef(op.elseBody)) return true;
          continue;
        }
        if (op.kind === 'for' && op.body && hasSelfRef(op.body)) return true;
        if (op.kind === 'break' || op.kind === 'continue') continue;
        const { calls } = collectExprRefs(op.expr);
        if (calls.has('sample_buf') || calls.has('sample_buf_uv')) return true;
      }
      return false;
    };
    if (hasSelfRef(buf.operations)) return true;
  }

  if (program.post?.present) {
    for (const item of program.post.items) {
      if (item.kind === 'mask' && item.mask && isTempExpr(item.mask.expr)) return true;
      if (item.kind === 'kernel' && item.kernel && isTempExpr(item.kernel.expr)) return true;
      if (item.kind === 'op' && item.op && hasTempOp(item.op)) return true;
      if (item.kind === 'stage') {
        if (item.maskExpr && isTempExpr(item.maskExpr)) return true;
        if (item.operations?.some(hasTempOp)) return true;
      }
    }
  }

  for (const pm of program.process.masks ?? []) {
    if (isTempExpr(pm.expr)) return true;
  }

  for (const obj of program.dictionary?.objects ?? []) {
    if (obj.activeStart !== undefined || obj.activeEnd !== undefined) return true;
    for (const expr of Object.values(obj.properties)) {
      if (isTempExpr(expr)) return true;
    }
  }

  for (const lyr of program.process.layers ?? []) {
    if (lyr.opacity && isTempExpr(lyr.opacity)) return true;
    if (lyr.maskExpr && isTempExpr(lyr.maskExpr)) return true;
    if (lyr.operations.some(hasTempOp)) return true;
  }

  return program.process.operations.some(hasTempOp);
}

export function hasFbmslTimelineDependency(program: FbmslProgram | null): boolean {
  return hasFbmslDynamicDependency(program, false);
}

export function isFbmslProgramStatic(program: FbmslProgram | null): boolean {
  return !hasFbmslDynamicDependency(program, true);
}

function evalSimpleConst(expr: FbmslExpr): number | null {
  if (expr.type === 'number' && Number.isFinite(expr.value)) return expr.value;
  if (expr.type === 'unary' && expr.op === '-') {
    const v = evalSimpleConst(expr.operand);
    return v === null ? null : -v;
  }
  if (expr.type === 'binary' && (expr.op === '+' || expr.op === '-' || expr.op === '*' || expr.op === '/')) {
    const l = evalSimpleConst(expr.left);
    const r = evalSimpleConst(expr.right);
    if (l === null || r === null) return null;
    if (expr.op === '+') return l + r;
    if (expr.op === '-') return l - r;
    if (expr.op === '*') return l * r;
    return r !== 0 ? l / r : null;
  }
  return null;
}

function isTimeIdent(expr: FbmslExpr): boolean {
  return expr.type === 'ident' && (expr.name === 't' || expr.name === 'time');
}

/**
 * Extracts sorted scene cut / transition timestamps (in seconds) from piecewise
 * comparisons (`t < 2.4`, `time >= 5.1`) and smoothstep crossfades (`smoothstep(a, b, t)`),
 * useful for displaying clickable cut markers on the viewport timeline scrubber.
 */
export function extractTimelineCuts(program: FbmslProgram | null): number[] {
  if (!program) return [];
  const dur = Math.max(
    0.1,
    program.init.identity.lengthMode === 'frames' && program.init.identity.frameCount !== null
      ? program.init.identity.frameCount / Math.max(1, program.init.identity.fps)
      : program.init.identity.duration
  );
  const raw: number[] = [];
  const visitExpr = (expr: FbmslExpr): void => {
    if (expr.type === 'binary') {
      if (expr.op === '<' || expr.op === '<=' || expr.op === '>' || expr.op === '>=') {
        if (isTimeIdent(expr.left)) {
          const c = evalSimpleConst(expr.right);
          if (c !== null && c > 0.05 && c < dur - 0.05) raw.push(c);
        } else if (isTimeIdent(expr.right)) {
          const c = evalSimpleConst(expr.left);
          if (c !== null && c > 0.05 && c < dur - 0.05) raw.push(c);
        }
      }
      visitExpr(expr.left);
      visitExpr(expr.right);
    } else if (expr.type === 'ternary') {
      visitExpr(expr.condition);
      visitExpr(expr.consequent);
      visitExpr(expr.alternate);
    } else if (expr.type === 'unary') {
      visitExpr(expr.operand);
    } else if (expr.type === 'call') {
      if (expr.name === 'smoothstep' && expr.args.length === 3 && isTimeIdent(expr.args[2])) {
        const lo = evalSimpleConst(expr.args[0]);
        const hi = evalSimpleConst(expr.args[1]);
        if (lo !== null && hi !== null) {
          const mid = (lo + hi) * 0.5;
          if (mid > 0.05 && mid < dur - 0.05 && Math.abs(hi - lo) <= 1.2) {
            raw.push(mid);
          }
        }
      }
      expr.args.forEach(visitExpr);
    } else if (expr.type === 'array') {
      expr.elements.forEach(visitExpr);
    } else if (expr.type === 'index') {
      visitExpr(expr.target);
      visitExpr(expr.index);
    } else if (expr.type === 'member') {
      visitExpr(expr.object);
    } else if (expr.type === 'compose') {
      expr.steps.forEach((s) => visitExpr(s.expr));
    }
  };
  const visitOp = (op: FbmslProgram['process']['operations'][number]): void => {
    if (op.kind === 'if') {
      op.branches?.forEach((b) => {
        visitExpr(b.condition);
        b.body.forEach(visitOp);
      });
      op.elseBody?.forEach(visitOp);
      return;
    }
    if (op.kind === 'for') {
      if (op.loop) {
        visitExpr(op.loop.start);
        visitExpr(op.loop.end);
        if (op.loop.step) visitExpr(op.loop.step);
      }
      op.body?.forEach(visitOp);
      return;
    }
    if (op.kind === 'break' || op.kind === 'continue') return;
    visitExpr(op.expr);
  };

  program.process.operations.forEach(visitOp);
  program.process.masks?.forEach((m) => visitExpr(m.expr));
  program.process.buffers?.forEach((b) => b.operations.forEach(visitOp));
  if (program.post?.present) {
    program.post.items.forEach((it) => {
      if (it.kind === 'mask' && it.mask) visitExpr(it.mask.expr);
      if (it.kind === 'op' && it.op) visitOp(it.op);
      if (it.kind === 'stage') {
        if (it.maskExpr) visitExpr(it.maskExpr);
        it.operations?.forEach(visitOp);
      }
    });
  }

  raw.sort((a, b) => a - b);
  const out: number[] = [];
  for (const val of raw) {
    if (out.length === 0 || val - out[out.length - 1] >= 0.08) {
      out.push(Number(val.toFixed(3)));
    }
    if (out.length >= 16) break;
  }
  return out;
}
