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

const SPATIAL_FUNCS = new Set(['sample', 'neighbor', 'gradx', 'grady', 'laplace', 'sample_img', 'sample_buf', 'sample_buf_uv']);
const TEMPORAL_FUNCS = new Set(['prev', 'history', 'frame_prev', 'prev_frame', 'prev_frame_uv']);
const TEMPORAL_VARS = new Set(['t', 'time', 'frame', 'dur']);
const COORD_VARS = new Set(['x', 'y', 'u', 'v', 'r', 'theta', 's', 'i', 'sr', 'rms', 'bass', 'mid', 'high', 'mx', 'my', 'md', 'has_img']);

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
  if (isVideoMode && !hasExplicitLength && !isFbmslProgramStatic(program)) {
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

  // Known identifiers at start of process
  const baseSymbols = new Set<string>([
    ...COORD_VARS,
    ...TEMPORAL_VARS,
    ...Object.keys(MATH_CONSTANTS),
    ...program.init.params.map((p) => p.name),
    ...program.init.variables.map((v) => v.name),
    ...program.init.samples.map((s) => s.name),
    ...paletteNames,
    ...bufferNames,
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
        expr.elements.forEach((el) => checkExpr(el, localSymbols, orderIndex, activeStack));
        return;
      }
      case 'index': {
        checkExpr(expr.target, localSymbols, orderIndex, activeStack);
        checkExpr(expr.index, localSymbols, orderIndex, activeStack);
        return;
      }
      case 'member': {
        const VALID_PROPS = new Set(['x', 'y', 'z', 'w', 'r', 'g', 'b', 'a', 'len', 'length']);
        if (!VALID_PROPS.has(expr.property)) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_UNKNOWN_MEMBER',
            message: `Unknown member '.${expr.property}'. Supported: .x, .y, .z, .w, .r, .g, .b, .a, .len, .length.`,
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
        // Check built-in spatial/temporal pseudo-functions
        if (SPATIAL_FUNCS.has(expr.name) || TEMPORAL_FUNCS.has(expr.name)) {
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

      if (targetOp.kind === 'variable' || targetOp.kind === 'channel') {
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

  return diagnostics;
}

/**
 * Returns true when a visual or curve program does not depend on any temporal
 * variable (t, time, frame) or temporal function (prev, history, frame_prev).
 * Audio and audiovisual programs are always temporal (non-static).
 */
export function isFbmslProgramStatic(program: FbmslProgram | null): boolean {
  if (!program) return false;
  if (program.render.mode === 'audio' || program.render.mode === 'av') return false;

  const isTempExpr = (expr: FbmslExpr): boolean => {
    const { refs, calls } = collectExprRefs(expr);
    for (const r of refs) {
      if (r === 't' || r === 'time' || r === 'frame') return true;
    }
    for (const c of calls) {
      if (TEMPORAL_FUNCS.has(c)) return true;
    }
    return false;
  };

  for (const v of program.init.variables) {
    if (isTempExpr(v.expr)) return false;
  }
  for (const fn of program.process.functions) {
    if (isTempExpr(fn.body)) return false;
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
    if (buf.operations.some(hasTempOp)) return false;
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
    if (hasSelfRef(buf.operations)) return false;
  }

  return !program.process.operations.some(hasTempOp);
}
