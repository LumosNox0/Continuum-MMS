import {
  FbmslDiagnostic,
  FbmslExpr,
  FbmslLayerBlendMode,
  FbmslLayerDecl,
  FbmslObjectDecl,
  FbmslOperation,
  FbmslPostStage,
  FbmslProgram,
  FbmslSpan,
} from './types';

export const LAYER_COUNT_WARN_THRESHOLD = 8;
export const OBJECT_COUNT_WARN_THRESHOLD = 24;
export const CROSS_LAYER_READ_WARN_THRESHOLD = 16;
export const POST_LAYER_STAGE_WARN_THRESHOLD = 12;

export const VALID_LAYER_BLENDS: ReadonlySet<FbmslLayerBlendMode> = new Set([
  'normal',
  'add',
  'screen',
  'multiply',
  'overlay',
  'subtract',
  'max',
  'min',
  'mask',
]);

export function normalizeLayerBlend(raw: string): FbmslLayerBlendMode | null {
  const s = raw.trim().toLowerCase();
  if (VALID_LAYER_BLENDS.has(s as FbmslLayerBlendMode)) return s as FbmslLayerBlendMode;
  if (s === 'over' || s === 'alpha') return 'normal';
  if (s === 'plus' || s === 'additive') return 'add';
  if (s === 'mult' || s === 'mul') return 'multiply';
  if (s === 'sub' || s === 'minus') return 'subtract';
  if (s === 'lighten') return 'max';
  if (s === 'darken') return 'min';
  return null;
}

const VALID_LAYER_MEMBERS = new Set([
  'r', 'g', 'b', 'a', 'R', 'G', 'B', 'A',
  'luma', 'lum', 'mask', 'value', 'val', 'out', 'audio', 'sig',
]);

const VEC_COMP_INDEX: Record<string, number> = {
  x: 0, y: 1, z: 2, w: 3,
  r: 0, g: 1, b: 2, a: 3,
  R: 0, G: 1, B: 2, A: 3,
};

const ZERO_SPAN: FbmslSpan = { line: 1, column: 1, offset: 0, length: 0 };

function mkNum(value: number, span: FbmslSpan = ZERO_SPAN): FbmslExpr {
  return { type: 'number', value, span };
}

function mkId(name: string, span: FbmslSpan = ZERO_SPAN): FbmslExpr {
  return { type: 'ident', name, span };
}

function mkBin(
  op: Extract<FbmslExpr, { type: 'binary' }>['op'],
  left: FbmslExpr,
  right: FbmslExpr,
  span: FbmslSpan = ZERO_SPAN
): FbmslExpr {
  return { type: 'binary', op, left, right, span };
}

function mkCall(name: string, args: FbmslExpr[], span: FbmslSpan = ZERO_SPAN): FbmslExpr {
  return { type: 'call', name, args, span };
}

function mkOp(
  kind: FbmslOperation['kind'],
  target: string,
  expr: FbmslExpr,
  orderIndex: number,
  span: FbmslSpan = ZERO_SPAN
): FbmslOperation {
  return {
    kind,
    target,
    coords: [],
    expr,
    dependencies: [],
    references: [],
    orderIndex,
    executionStrategy: 'pointwise-simd',
    span,
  };
}

function sanitizeIdent(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, '_');
}

function objPropVar(objName: string, prop: string): string {
  return `_obj_${sanitizeIdent(objName)}_${sanitizeIdent(prop)}`;
}

function objCompVar(objName: string, prop: string, idx: number): string {
  return `_obj_${sanitizeIdent(objName)}_${sanitizeIdent(prop)}_${idx}`;
}

function lyrVar(layerName: string, ch: 'r' | 'g' | 'b' | 'a' | 'luma' | 'mask' | 'audio'): string {
  return `_lyr_${sanitizeIdent(layerName)}_${ch}`;
}

function walkExpr(expr: FbmslExpr, fn: (node: FbmslExpr) => void): void {
  fn(expr);
  switch (expr.type) {
    case 'unary':
      walkExpr(expr.operand, fn);
      break;
    case 'binary':
      walkExpr(expr.left, fn);
      walkExpr(expr.right, fn);
      break;
    case 'ternary':
      walkExpr(expr.condition, fn);
      walkExpr(expr.consequent, fn);
      walkExpr(expr.alternate, fn);
      break;
    case 'call':
      expr.args.forEach((a) => walkExpr(a, fn));
      expr.namedArgs?.forEach((na) => walkExpr(na.value, fn));
      break;
    case 'array':
      expr.elements.forEach((el) => walkExpr(el, fn));
      break;
    case 'index':
      walkExpr(expr.target, fn);
      walkExpr(expr.index, fn);
      break;
    case 'member':
      walkExpr(expr.object, fn);
      break;
    case 'compose':
      expr.steps.forEach((st) => walkExpr(st.expr, fn));
      break;
    default:
      break;
  }
}

function walkOps(ops: FbmslOperation[], fn: (op: FbmslOperation) => void): void {
  for (const op of ops) {
    fn(op);
    if (op.kind === 'if') {
      op.branches?.forEach((br) => walkOps(br.body, fn));
      if (op.elseBody) walkOps(op.elseBody, fn);
    } else if (op.kind === 'for' && op.body) {
      walkOps(op.body, fn);
    }
  }
}

function mapExpr(expr: FbmslExpr, fn: (node: FbmslExpr) => FbmslExpr | null): FbmslExpr {
  const replaced = fn(expr);
  if (replaced !== null) return replaced;
  switch (expr.type) {
    case 'unary':
      return { ...expr, operand: mapExpr(expr.operand, fn) };
    case 'binary':
      return { ...expr, left: mapExpr(expr.left, fn), right: mapExpr(expr.right, fn) };
    case 'ternary':
      return {
        ...expr,
        condition: mapExpr(expr.condition, fn),
        consequent: mapExpr(expr.consequent, fn),
        alternate: mapExpr(expr.alternate, fn),
      };
    case 'call':
      return {
        ...expr,
        args: expr.args.map((a) => mapExpr(a, fn)),
        ...(expr.namedArgs
          ? { namedArgs: expr.namedArgs.map((na) => ({ ...na, value: mapExpr(na.value, fn) })) }
          : {}),
      };
    case 'array':
      return { ...expr, elements: expr.elements.map((el) => mapExpr(el, fn)) };
    case 'index':
      return { ...expr, target: mapExpr(expr.target, fn), index: mapExpr(expr.index, fn) };
    case 'member':
      return { ...expr, object: mapExpr(expr.object, fn) };
    case 'compose':
      return {
        ...expr,
        steps: expr.steps.map((st) => ({ ...st, expr: mapExpr(st.expr, fn) })),
      };
    default:
      return expr;
  }
}

function mapOps(ops: FbmslOperation[], fn: (op: FbmslOperation) => FbmslOperation): FbmslOperation[] {
  return ops.map((op) => {
    const mapped = fn(op);
    if (mapped.kind === 'if') {
      return {
        ...mapped,
        branches: mapped.branches?.map((br) => ({
          ...br,
          condition: br.condition,
          body: mapOps(br.body, fn),
        })),
        ...(mapped.elseBody ? { elseBody: mapOps(mapped.elseBody, fn) } : {}),
      };
    }
    if (mapped.kind === 'for' && mapped.body) {
      return { ...mapped, body: mapOps(mapped.body, fn) };
    }
    return mapped;
  });
}

function collectLayerReads(expr: FbmslExpr, layerNames: Set<string>, out: Array<{ layer: string; prop: string; span: FbmslSpan }>): void {
  walkExpr(expr, (node) => {
    if (node.type === 'member' && node.object.type === 'ident' && layerNames.has(node.object.name)) {
      out.push({ layer: node.object.name, prop: node.property, span: node.span });
    }
  });
}

function collectObjectReads(expr: FbmslExpr, objNames: Set<string>, out: Array<{ obj: string; prop: string; comp?: string; span: FbmslSpan }>): void {
  walkExpr(expr, (node) => {
    if (
      node.type === 'member' &&
      node.object.type === 'member' &&
      node.object.object.type === 'ident' &&
      objNames.has(node.object.object.name)
    ) {
      out.push({ obj: node.object.object.name, prop: node.object.property, comp: node.property, span: node.span });
    } else if (node.type === 'member' && node.object.type === 'ident' && objNames.has(node.object.name)) {
      out.push({ obj: node.object.name, prop: node.property, span: node.span });
    }
  });
}

/**
 * Validates dictionary objects and process/post layers, emitting errors for hard structural
 * bugs (duplicates, cycles, invalid layer member names) and warnings for unbounded scale,
 * forward cross-layer references, and unknown optional targets.
 */
export function validateDictionaryAndLayers(program: FbmslProgram): FbmslDiagnostic[] {
  const diagnostics: FbmslDiagnostic[] = [];
  const variant = program.variant;
  const objects = program.dictionary?.objects ?? [];
  const layers = program.process.layers ?? [];

  if (objects.length === 0 && layers.length === 0 && !(program.post?.items.some((i) => i.kind === 'layer' || (i.targetLayers && i.targetLayers.length > 0)))) {
    return diagnostics;
  }

  // 1. Dictionary object validation
  const objMap = new Map<string, FbmslObjectDecl>();
  const objNames = new Set<string>();
  for (const obj of objects) {
    if (objMap.has(obj.name)) {
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_DUPLICATE_OBJECT',
        message: `Duplicate dictionary object '${obj.name}'.`,
        line: obj.span.line,
        column: obj.span.column,
        variant,
        stage: 'semantic',
      });
    } else {
      objMap.set(obj.name, obj);
      objNames.add(obj.name);
    }
  }
  if (objects.length > OBJECT_COUNT_WARN_THRESHOLD) {
    const last = objects[objects.length - 1];
    diagnostics.push({
      severity: 'warning',
      code: 'FBMSL_DICT_COUNT_HIGH',
      message: `Dictionary defines ${objects.length} objects (>${OBJECT_COUNT_WARN_THRESHOLD}). Unbounded objects are allowed, but compile time and GPU register pressure may increase.`,
      line: last.span.line,
      column: last.span.column,
      variant,
      stage: 'semantic',
    });
  }

  // Object dependency cycle detection
  const objDeps = new Map<string, Set<string>>();
  for (const obj of objects) {
    const deps = new Set<string>();
    for (const [prop, expr] of Object.entries(obj.properties)) {
      void prop;
      const reads: Array<{ obj: string; prop: string; comp?: string; span: FbmslSpan }> = [];
      collectObjectReads(expr, objNames, reads);
      for (const r of reads) {
        if (r.obj === obj.name) {
          // Self-property reference (e.g. sdf referencing pos) is allowed as long as it's not exact same prop
          continue;
        }
        deps.add(r.obj);
      }
    }
    objDeps.set(obj.name, deps);
  }
  const objVisit = new Map<string, 'visiting' | 'done'>();
  const checkObjCycle = (name: string, stack: string[]) => {
    const st = objVisit.get(name);
    if (st === 'done') return;
    if (st === 'visiting') {
      const decl = objMap.get(name);
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_DICT_CYCLE',
        message: `Circular dictionary object dependency: ${[...stack, name].join(' -> ')}.`,
        line: decl?.span.line ?? 1,
        column: decl?.span.column ?? 1,
        variant,
        stage: 'semantic',
      });
      return;
    }
    objVisit.set(name, 'visiting');
    for (const dep of objDeps.get(name) ?? []) {
      checkObjCycle(dep, [...stack, name]);
    }
    objVisit.set(name, 'done');
  };
  for (const name of objNames) {
    checkObjCycle(name, []);
  }

  // Validate object property accesses across process/post
  const checkObjPropRefs = (expr: FbmslExpr) => {
    const reads: Array<{ obj: string; prop: string; comp?: string; span: FbmslSpan }> = [];
    collectObjectReads(expr, objNames, reads);
    for (const r of reads) {
      const decl = objMap.get(r.obj);
      if (!decl) continue;
      if (r.prop === 'active') continue;
      if (!(r.prop in decl.properties)) {
        diagnostics.push({
          severity: 'warning',
          code: 'FBMSL_OBJECT_UNKNOWN_PROP',
          message: `Object '${r.obj}' has no declared property '${r.prop}'. Evaluating as 0.`,
          line: r.span.line,
          column: r.span.column,
          variant,
          stage: 'semantic',
        });
      }
    }
  };

  // 2. Process layers validation
  const layerMap = new Map<string, FbmslLayerDecl>();
  const layerIndex = new Map<string, number>();
  const layerNames = new Set<string>();
  layers.forEach((lyr, idx) => {
    if (layerMap.has(lyr.name)) {
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_DUPLICATE_LAYER',
        message: `Duplicate layer name '${lyr.name}'.`,
        line: lyr.span.line,
        column: lyr.span.column,
        variant,
        stage: 'semantic',
      });
    } else {
      layerMap.set(lyr.name, lyr);
      layerIndex.set(lyr.name, idx);
      layerNames.add(lyr.name);
    }
  });

  if (layers.length > LAYER_COUNT_WARN_THRESHOLD) {
    const last = layers[layers.length - 1];
    diagnostics.push({
      severity: 'warning',
      code: 'FBMSL_LAYER_COUNT_HIGH',
      message: `Program declares ${layers.length} layers (>${LAYER_COUNT_WARN_THRESHOLD}). Unbounded layers are allowed, but shader compile time and frame cost scale with layer count.`,
      line: last.span.line,
      column: last.span.column,
      variant,
      stage: 'semantic',
    });
  }

  let totalCrossLayerReads = 0;
  const layerDeps = new Map<string, Set<string>>();

  for (let i = 0; i < layers.length; i++) {
    const lyr = layers[i];
    const deps = new Set<string>();
    const readsHere: Array<{ layer: string; prop: string; span: FbmslSpan }> = [];

    const scanExpr = (e: FbmslExpr) => {
      collectLayerReads(e, layerNames, readsHere);
      checkObjPropRefs(e);
      // Also allow bare identifier referencing a mask layer in `mask: <layerName>`
    };

    if (lyr.opacity) scanExpr(lyr.opacity);
    if (lyr.maskExpr) {
      scanExpr(lyr.maskExpr);
      if (lyr.maskExpr.type === 'ident' && layerNames.has(lyr.maskExpr.name)) {
        readsHere.push({ layer: lyr.maskExpr.name, prop: 'mask', span: lyr.maskExpr.span });
      }
    }
    walkOps(lyr.operations, (op) => {
      if (op.kind === 'if' && op.branches) {
        op.branches.forEach((br) => scanExpr(br.condition));
      } else if (op.kind === 'for' && op.loop) {
        scanExpr(op.loop.start);
        scanExpr(op.loop.end);
        if (op.loop.step) scanExpr(op.loop.step);
      } else if (op.kind !== 'break' && op.kind !== 'continue') {
        scanExpr(op.expr);
      }
    });

    for (const r of readsHere) {
      totalCrossLayerReads++;
      if (!VALID_LAYER_MEMBERS.has(r.prop)) {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_LAYER_UNKNOWN_MEMBER',
          message: `Unknown layer member '${r.layer}.${r.prop}'. Valid members: r, g, b, a, luma, mask, value, audio.`,
          line: r.span.line,
          column: r.span.column,
          variant,
          stage: 'semantic',
        });
      }
      if (r.layer === lyr.name) {
        diagnostics.push({
          severity: 'error',
          code: 'FBMSL_LAYER_CYCLE',
          message: `Layer '${lyr.name}' cannot reference itself ('${r.layer}.${r.prop}').`,
          line: r.span.line,
          column: r.span.column,
          variant,
          stage: 'semantic',
        });
      } else {
        deps.add(r.layer);
        const targetIdx = layerIndex.get(r.layer);
        if (targetIdx !== undefined && targetIdx > i) {
          diagnostics.push({
            severity: 'warning',
            code: 'FBMSL_LAYER_FORWARD_REF',
            message: `Layer '${lyr.name}' reads forward-declared layer '${r.layer}'. Layers will be topologically ordered during compilation.`,
            line: r.span.line,
            column: r.span.column,
            variant,
            stage: 'semantic',
          });
        }
      }
    }
    layerDeps.set(lyr.name, deps);
  }

  // Also check top-level process ops for object property warnings & invalid layer members
  walkOps(program.process.operations, (op) => {
    if (op.kind === 'if' && op.branches) {
      op.branches.forEach((br) => checkObjPropRefs(br.condition));
    } else if (op.kind === 'for' && op.loop) {
      checkObjPropRefs(op.loop.start);
      checkObjPropRefs(op.loop.end);
      if (op.loop.step) checkObjPropRefs(op.loop.step);
    } else if (op.kind !== 'break' && op.kind !== 'continue') {
      checkObjPropRefs(op.expr);
      const reads: Array<{ layer: string; prop: string; span: FbmslSpan }> = [];
      collectLayerReads(op.expr, layerNames, reads);
      for (const r of reads) {
        totalCrossLayerReads++;
        if (!VALID_LAYER_MEMBERS.has(r.prop)) {
          diagnostics.push({
            severity: 'error',
            code: 'FBMSL_LAYER_UNKNOWN_MEMBER',
            message: `Unknown layer member '${r.layer}.${r.prop}'. Valid members: r, g, b, a, luma, mask, value, audio.`,
            line: r.span.line,
            column: r.span.column,
            variant,
            stage: 'semantic',
          });
        }
      }
    }
  });

  if (totalCrossLayerReads > CROSS_LAYER_READ_WARN_THRESHOLD) {
    diagnostics.push({
      severity: 'warning',
      code: 'FBMSL_LAYER_COMPLEXITY',
      message: `Program performs ${totalCrossLayerReads} cross-layer reads (>${CROSS_LAYER_READ_WARN_THRESHOLD}). Unbounded access is enabled, but heavy cross-layer graphs may slow shader compilation.`,
      line: layers[0]?.span.line ?? 1,
      column: layers[0]?.span.column ?? 1,
      variant,
      stage: 'semantic',
    });
  }

  // Layer cycle detection
  const lyrVisit = new Map<string, 'visiting' | 'done'>();
  const checkLyrCycle = (name: string, stack: string[]) => {
    const st = lyrVisit.get(name);
    if (st === 'done') return;
    if (st === 'visiting') {
      const decl = layerMap.get(name);
      diagnostics.push({
        severity: 'error',
        code: 'FBMSL_LAYER_CYCLE',
        message: `Circular cross-layer dependency: ${[...stack, name].join(' -> ')}.`,
        line: decl?.span.line ?? 1,
        column: decl?.span.column ?? 1,
        variant,
        stage: 'semantic',
      });
      return;
    }
    lyrVisit.set(name, 'visiting');
    for (const dep of layerDeps.get(name) ?? []) {
      checkLyrCycle(dep, [...stack, name]);
    }
    lyrVisit.set(name, 'done');
  };
  for (const name of layerNames) {
    checkLyrCycle(name, []);
  }

  // 3. Validate post layer targets
  let postTargetedStageCount = 0;
  const checkPostItems = (items: FbmslPostStage[]) => {
    for (const item of items) {
      if (item.targetLayers && item.targetLayers.length > 0) {
        postTargetedStageCount++;
        for (const tl of item.targetLayers) {
          if (tl.toLowerCase() !== 'all' && !layerNames.has(tl)) {
            diagnostics.push({
              severity: 'warning',
              code: 'FBMSL_POST_UNKNOWN_LAYER',
              message: `Post ${item.kind} targets unknown layer '${tl}'. Valid layers: ${layers.map((l) => l.name).join(', ') || '(none)'}, or 'all'.`,
              line: item.span.line,
              column: item.span.column,
              variant,
              stage: 'semantic',
            });
          }
        }
      }
      if (item.kind === 'layer') {
        if (item.name && item.name.toLowerCase() !== 'all' && !layerNames.has(item.name)) {
          diagnostics.push({
            severity: 'warning',
            code: 'FBMSL_POST_UNKNOWN_LAYER',
            message: `Post layer sub-block '${item.name}' does not match any layer declared in process.`,
            line: item.span.line,
            column: item.span.column,
            variant,
            stage: 'semantic',
          });
        }
        if (item.items) checkPostItems(item.items);
      }
    }
  };
  if (program.post?.present) {
    checkPostItems(program.post.items);
  }
  if (postTargetedStageCount > POST_LAYER_STAGE_WARN_THRESHOLD) {
    diagnostics.push({
      severity: 'warning',
      code: 'FBMSL_POST_STAGE_COUNT_HIGH',
      message: `Post block contains ${postTargetedStageCount} layer-targeted stages (>${POST_LAYER_STAGE_WARN_THRESHOLD}). Unbounded stages are allowed, but consider grouping shared effects globally.`,
      line: program.post?.span?.line ?? 1,
      column: program.post?.span?.column ?? 1,
      variant,
      stage: 'semantic',
    });
  }

  return diagnostics;
}

function topoSortLayers(layers: FbmslLayerDecl[]): FbmslLayerDecl[] {
  const layerNames = new Set(layers.map((l) => l.name));
  const byName = new Map(layers.map((l) => [l.name, l]));
  const deps = new Map<string, string[]>();
  for (const lyr of layers) {
    const d = new Set<string>();
    const reads: Array<{ layer: string; prop: string; span: FbmslSpan }> = [];
    if (lyr.opacity) collectLayerReads(lyr.opacity, layerNames, reads);
    if (lyr.maskExpr) {
      collectLayerReads(lyr.maskExpr, layerNames, reads);
      if (lyr.maskExpr.type === 'ident' && layerNames.has(lyr.maskExpr.name)) {
        reads.push({ layer: lyr.maskExpr.name, prop: 'mask', span: lyr.maskExpr.span });
      }
    }
    walkOps(lyr.operations, (op) => {
      if (op.kind === 'if' && op.branches) {
        op.branches.forEach((br) => collectLayerReads(br.condition, layerNames, reads));
      } else if (op.kind === 'for' && op.loop) {
        collectLayerReads(op.loop.start, layerNames, reads);
        collectLayerReads(op.loop.end, layerNames, reads);
        if (op.loop.step) collectLayerReads(op.loop.step, layerNames, reads);
      } else if (op.kind !== 'break' && op.kind !== 'continue') {
        collectLayerReads(op.expr, layerNames, reads);
      }
    });
    for (const r of reads) {
      if (r.layer !== lyr.name) d.add(r.layer);
    }
    deps.set(lyr.name, Array.from(d));
  }

  const ordered: FbmslLayerDecl[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (name: string) => {
    if (state.has(name)) return;
    state.set(name, 'visiting');
    for (const dep of deps.get(name) ?? []) {
      if (byName.has(dep)) visit(dep);
    }
    state.set(name, 'done');
    const decl = byName.get(name);
    if (decl) ordered.push(decl);
  };
  for (const lyr of layers) visit(lyr.name);
  return ordered;
}

function buildBlendChannelExpr(
  blend: FbmslLayerBlendMode,
  dst: FbmslExpr,
  src: FbmslExpr,
  span: FbmslSpan
): FbmslExpr {
  switch (blend) {
    case 'add':
      return mkCall('clamp', [mkBin('+', dst, src, span), mkNum(0, span), mkNum(1, span)], span);
    case 'subtract':
      return mkCall('clamp', [mkBin('-', dst, src, span), mkNum(0, span), mkNum(1, span)], span);
    case 'multiply':
      return mkBin('*', dst, src, span);
    case 'screen':
      return mkBin('-', mkNum(1, span), mkBin('*', mkBin('-', mkNum(1, span), dst, span), mkBin('-', mkNum(1, span), src, span), span), span);
    case 'max':
      return mkCall('max', [dst, src], span);
    case 'min':
      return mkCall('min', [dst, src], span);
    case 'overlay': {
      // dst < 0.5 ? 2*dst*src : 1 - 2*(1-dst)*(1-src)
      return {
        type: 'ternary',
        condition: mkBin('<', dst, mkNum(0.5, span), span),
        consequent: mkBin('*', mkBin('*', mkNum(2, span), dst, span), src, span),
        alternate: mkBin(
          '-',
          mkNum(1, span),
          mkBin('*', mkNum(2, span), mkBin('*', mkBin('-', mkNum(1, span), dst, span), mkBin('-', mkNum(1, span), src, span), span), span),
          span
        ),
        span,
      };
    }
    case 'mask':
      return mkBin('*', dst, src, span);
    case 'normal':
    default:
      return src;
  }
}

/**
 * Lowers `dictionary.objects`, `process.layers`, cross-layer reads, mask layers, and
 * layer-targeted `post` stages/sub-blocks into standard FBMSL operations so both the
 * CPU executor and WebGL2 GPU shader compiler execute them identically.
 */
export function lowerDictionaryAndLayers(program: FbmslProgram): FbmslProgram {
  const objects = program.dictionary?.objects ?? [];
  const layers = program.process.layers ?? [];
  const hasPostLayerTargets = Boolean(
    program.post?.present &&
      program.post.items.some((i) => i.kind === 'layer' || (i.targetLayers && i.targetLayers.length > 0))
  );

  if (objects.length === 0 && layers.length === 0 && !hasPostLayerTargets) {
    return program;
  }

  let orderCounter = 0;
  const objNames = new Set(objects.map((o) => o.name));
  const objMap = new Map(objects.map((o) => [o.name, o]));
  const layerNames = new Set(layers.map((l) => l.name));

  // Rewrite expressions replacing obj.prop(.comp) and layer.member
  const rewriteExpr = (expr: FbmslExpr, allowBareMaskLayerId = false): FbmslExpr => {
    if (allowBareMaskLayerId && expr.type === 'ident' && layerNames.has(expr.name)) {
      return mkId(lyrVar(expr.name, 'mask'), expr.span);
    }
    return mapExpr(expr, (node) => {
      // Nested object vector component: obj.pos.x
      if (
        node.type === 'member' &&
        node.object.type === 'member' &&
        node.object.object.type === 'ident' &&
        objNames.has(node.object.object.name)
      ) {
        const objName = node.object.object.name;
        const prop = node.object.property;
        const decl = objMap.get(objName);
        const propExpr = decl?.properties[prop];
        const compIdx = VEC_COMP_INDEX[node.property];
        if (propExpr?.type === 'array' && compIdx !== undefined && compIdx < propExpr.elements.length) {
          return mkId(objCompVar(objName, prop, compIdx), node.span);
        }
        return mkId(objPropVar(objName, prop), node.span);
      }

      // Direct object property: obj.radius, obj.active, obj.pos
      if (node.type === 'member' && node.object.type === 'ident' && objNames.has(node.object.name)) {
        const objName = node.object.name;
        const prop = node.property;
        const decl = objMap.get(objName);
        if (prop === 'active') {
          return mkId(objPropVar(objName, 'active'), node.span);
        }
        if (decl && prop in decl.properties) {
          return mkId(objPropVar(objName, prop), node.span);
        }
        return mkNum(0, node.span);
      }

      // Cross-layer member read: bg.r, glow_mask.mask, layerA.luma, synth.audio
      if (node.type === 'member' && node.object.type === 'ident' && layerNames.has(node.object.name)) {
        const lname = node.object.name;
        const p = node.property.toLowerCase();
        if (p === 'r') return mkId(lyrVar(lname, 'r'), node.span);
        if (p === 'g') return mkId(lyrVar(lname, 'g'), node.span);
        if (p === 'b') return mkId(lyrVar(lname, 'b'), node.span);
        if (p === 'a') return mkId(lyrVar(lname, 'a'), node.span);
        if (p === 'luma' || p === 'lum') return mkId(lyrVar(lname, 'luma'), node.span);
        if (p === 'mask' || p === 'value' || p === 'val' || p === 'out') return mkId(lyrVar(lname, 'mask'), node.span);
        if (p === 'audio' || p === 'sig') return mkId(lyrVar(lname, 'audio'), node.span);
        return mkNum(0, node.span);
      }

      return null;
    });
  };

  const preludeOps: FbmslOperation[] = [];

  // 1. Lower dictionary objects
  for (const obj of objects) {
    const activeExpr: FbmslExpr =
      obj.activeStart !== undefined && obj.activeEnd !== undefined
        ? {
            type: 'ternary',
            condition: mkBin(
              '&&',
              mkBin('>=', mkId('t', obj.span), mkNum(obj.activeStart, obj.span), obj.span),
              mkBin('<=', mkId('t', obj.span), mkNum(obj.activeEnd, obj.span), obj.span),
              obj.span
            ),
            consequent: mkNum(1, obj.span),
            alternate: mkNum(0, obj.span),
            span: obj.span,
          }
        : mkNum(1, obj.span);
    preludeOps.push(mkOp('variable', objPropVar(obj.name, 'active'), activeExpr, orderCounter++, obj.span));

    for (const [prop, rawExpr] of Object.entries(obj.properties)) {
      if (prop === 'active') continue;
      if (rawExpr.type === 'array') {
        rawExpr.elements.forEach((el, idx) => {
          preludeOps.push(mkOp('variable', objCompVar(obj.name, prop, idx), rewriteExpr(el), orderCounter++, rawExpr.span));
        });
        // Also emit scalar/vector alias pointing to rewritten array
        preludeOps.push(
          mkOp(
            'variable',
            objPropVar(obj.name, prop),
            {
              ...rawExpr,
              elements: rawExpr.elements.map((_, idx) => mkId(objCompVar(obj.name, prop, idx), rawExpr.span)),
            },
            orderCounter++,
            rawExpr.span
          )
        );
      } else {
        preludeOps.push(mkOp('variable', objPropVar(obj.name, prop), rewriteExpr(rawExpr), orderCounter++, rawExpr.span));
      }
    }
  }

  // 2. Separate selective post items targeting specific layers vs global post items
  const perLayerPostOps = new Map<string, FbmslPostStage[]>();
  const globalPostItems: FbmslPostStage[] = [];
  const pushLayerPost = (lname: string, stage: FbmslPostStage) => {
    const arr = perLayerPostOps.get(lname) ?? [];
    arr.push(stage);
    perLayerPostOps.set(lname, arr);
  };

  const classifyPostItems = (items: FbmslPostStage[], forcedLayer?: string) => {
    for (const item of items) {
      if (item.kind === 'layer') {
        const tgt = item.name?.trim();
        if (tgt && tgt.toLowerCase() !== 'all' && layerNames.has(tgt)) {
          classifyPostItems(item.items ?? [], tgt);
        } else {
          // 'all' or unmatched -> keep global
          if (item.items) globalPostItems.push(...item.items);
        }
        continue;
      }
      const explicitTargets = forcedLayer
        ? [forcedLayer]
        : (item.targetLayers ?? []).filter((t) => t.toLowerCase() !== 'all' && layerNames.has(t));
      if (explicitTargets.length > 0 && item.kind !== 'mask' && item.kind !== 'kernel') {
        for (const t of explicitTargets) {
          pushLayerPost(t, item);
        }
      } else {
        globalPostItems.push(item);
      }
    }
  };
  if (program.post?.present) {
    classifyPostItems(program.post.items);
  }

  // Helper to apply rewritten local-variable renames inside a single layer
  const rewriteLayerBody = (
    ops: FbmslOperation[],
    layer: FbmslLayerDecl,
    renames: Map<string, string>,
    chTargets: { r: string; g: string; b: string; a: string; out: string; audio: string }
  ): FbmslOperation[] => {
    const substIdents = (e: FbmslExpr): FbmslExpr => {
      const e2 = rewriteExpr(e);
      return mapExpr(e2, (node) => {
        if (node.type === 'ident') {
          if (node.name === 'R' && chTargets.r) return mkId(chTargets.r, node.span);
          if (node.name === 'G' && chTargets.g) return mkId(chTargets.g, node.span);
          if (node.name === 'B' && chTargets.b) return mkId(chTargets.b, node.span);
          if (node.name === 'A' && chTargets.a) return mkId(chTargets.a, node.span);
          if (renames.has(node.name)) return mkId(renames.get(node.name)!, node.span);
        }
        return null;
      });
    };

    const visit = (list: FbmslOperation[]): FbmslOperation[] =>
      list.map((op) => {
        if (op.kind === 'if' && op.branches) {
          return {
            ...op,
            orderIndex: orderCounter++,
            branches: op.branches.map((br) => ({
              ...br,
              condition: substIdents(br.condition),
              body: visit(br.body),
            })),
            ...(op.elseBody ? { elseBody: visit(op.elseBody) } : {}),
          };
        }
        if (op.kind === 'for' && op.loop) {
          return {
            ...op,
            orderIndex: orderCounter++,
            loop: {
              ...op.loop,
              start: substIdents(op.loop.start),
              end: substIdents(op.loop.end),
              ...(op.loop.step ? { step: substIdents(op.loop.step) } : {}),
            },
            body: visit(op.body ?? []),
          };
        }
        if (op.kind === 'break' || op.kind === 'continue') {
          return { ...op, orderIndex: orderCounter++ };
        }
        if (op.kind === 'channel') {
          const t = op.target;
          const mappedTarget =
            t === 'R' ? chTargets.r
            : t === 'G' ? chTargets.g
            : t === 'B' ? chTargets.b
            : t === 'A' ? chTargets.a
            : t;
          return { ...op, kind: 'variable', target: mappedTarget, expr: substIdents(op.expr), orderIndex: orderCounter++ };
        }
        if (op.kind === 'output') {
          return { ...op, kind: 'variable', target: chTargets.audio, expr: substIdents(op.expr), orderIndex: orderCounter++ };
        }
        if (op.kind === 'variable' && (op.target === 'out' || op.target === 'value' || op.target === 'mask')) {
          return { ...op, target: chTargets.out, expr: substIdents(op.expr), orderIndex: orderCounter++ };
        }
        if (op.kind === 'variable') {
          const renamed = `_l_${sanitizeIdent(layer.name)}_${sanitizeIdent(op.target)}`;
          renames.set(op.target, renamed);
          return { ...op, target: renamed, expr: substIdents(op.expr), orderIndex: orderCounter++ };
        }
        return { ...op, expr: substIdents(op.expr), orderIndex: orderCounter++ };
      });

    return visit(ops);
  };

  // 3. Evaluate layers in topological order, then composite non-mask layers in declaration order
  const evalOrder = topoSortLayers(layers);
  const layerOps: FbmslOperation[] = [];
  const layerHasAudio: boolean[] = [];

  for (const lyr of evalOrder) {
    if (lyr.enabled === false) {
      layerOps.push(
        mkOp('variable', lyrVar(lyr.name, 'r'), mkNum(0), orderCounter++, lyr.span),
        mkOp('variable', lyrVar(lyr.name, 'g'), mkNum(0), orderCounter++, lyr.span),
        mkOp('variable', lyrVar(lyr.name, 'b'), mkNum(0), orderCounter++, lyr.span),
        mkOp('variable', lyrVar(lyr.name, 'a'), mkNum(0), orderCounter++, lyr.span),
        mkOp('variable', lyrVar(lyr.name, 'luma'), mkNum(0), orderCounter++, lyr.span),
        mkOp('variable', lyrVar(lyr.name, 'mask'), mkNum(0), orderCounter++, lyr.span),
        mkOp('variable', lyrVar(lyr.name, 'audio'), mkNum(0), orderCounter++, lyr.span)
      );
      continue;
    }

    const rName = lyrVar(lyr.name, 'r');
    const gName = lyrVar(lyr.name, 'g');
    const bName = lyrVar(lyr.name, 'b');
    const aName = lyrVar(lyr.name, 'a');
    const outName = lyrVar(lyr.name, 'mask');
    const audName = lyrVar(lyr.name, 'audio');
    const lumaName = lyrVar(lyr.name, 'luma');

    let wroteRGB = false;
    let wroteMaskOut = false;
    let wroteAudio = false;
    walkOps(lyr.operations, (op) => {
      if (op.kind === 'channel' && (op.target === 'R' || op.target === 'G' || op.target === 'B')) wroteRGB = true;
      if (op.kind === 'variable' && (op.target === 'out' || op.target === 'value' || op.target === 'mask')) wroteMaskOut = true;
      if (op.kind === 'output') wroteAudio = true;
    });
    if (wroteAudio) layerHasAudio.push(true);

    // Initialize layer outputs
    layerOps.push(
      mkOp('variable', rName, mkNum(0), orderCounter++, lyr.span),
      mkOp('variable', gName, mkNum(0), orderCounter++, lyr.span),
      mkOp('variable', bName, mkNum(0), orderCounter++, lyr.span),
      mkOp('variable', aName, mkNum(1), orderCounter++, lyr.span),
      mkOp('variable', outName, mkNum(0), orderCounter++, lyr.span),
      mkOp('variable', audName, mkNum(0), orderCounter++, lyr.span)
    );

    const renames = new Map<string, string>();
    layerOps.push(
      ...rewriteLayerBody(lyr.operations, lyr, renames, {
        r: rName,
        g: gName,
        b: bName,
        a: aName,
        out: outName,
        audio: audName,
      })
    );

    // Apply any selective `post` stages targeting this layer directly to its RGB/audio buffer
    const targetedStages = perLayerPostOps.get(lyr.name) ?? [];
    for (const st of targetedStages) {
      const stageOps = st.kind === 'stage' ? st.operations ?? [] : st.op ? [st.op] : [];
      const origR = `_orig_${sanitizeIdent(lyr.name)}_r_${orderCounter}`;
      const origG = `_orig_${sanitizeIdent(lyr.name)}_g_${orderCounter}`;
      const origB = `_orig_${sanitizeIdent(lyr.name)}_b_${orderCounter}`;
      layerOps.push(
        mkOp('variable', origR, mkId(rName), orderCounter++, st.span),
        mkOp('variable', origG, mkId(gName), orderCounter++, st.span),
        mkOp('variable', origB, mkId(bName), orderCounter++, st.span)
      );
      const maskEval = st.maskExpr ? rewriteExpr(st.maskExpr, true) : null;
      const stageRenames = new Map<string, string>();
      const lumaOf = (rn: string, gn: string, bn: string, sp: FbmslSpan): FbmslExpr =>
        mkBin(
          '+',
          mkBin('+', mkBin('*', mkId(rn, sp), mkNum(0.2126, sp), sp), mkBin('*', mkId(gn, sp), mkNum(0.7152, sp), sp), sp),
          mkBin('*', mkId(bn, sp), mkNum(0.0722, sp), sp),
          sp
        );
      const projectChannelExpr = (e: FbmslExpr, chIdx: 0 | 1 | 2): FbmslExpr => {
        const chIn = chIdx === 0 ? rName : chIdx === 1 ? gName : bName;
        const chOrig = chIdx === 0 ? origR : chIdx === 1 ? origG : origB;
        const e2 = rewriteExpr(e);
        const go = (node: FbmslExpr): FbmslExpr => {
          if (node.type === 'ident') {
            if (node.name === 'in') return mkId(chIn, node.span);
            if (node.name === 'orig') return mkId(chOrig, node.span);
            if (node.name === 'sig') return mkId(audName, node.span);
            if (stageRenames.has(node.name)) return mkId(stageRenames.get(node.name)!, node.span);
            return node;
          }
          if (node.type === 'call') {
            if (node.name === 'luma' && node.args.length === 1) {
              const a = node.args[0];
              if (a.type === 'ident' && a.name === 'in') return lumaOf(rName, gName, bName, node.span);
              if (a.type === 'ident' && a.name === 'orig') return lumaOf(origR, origG, origB, node.span);
            }
            if ((node.name === 'rgb' || node.name === 'rgba' || node.name === 'vec3' || node.name === 'vec4') && node.args.length >= 3) {
              return go(node.args[chIdx]);
            }
            return { ...node, args: node.args.map(go) };
          }
          if (node.type === 'unary') return { ...node, operand: go(node.operand) };
          if (node.type === 'binary') return { ...node, left: go(node.left), right: go(node.right) };
          if (node.type === 'ternary') {
            return { ...node, condition: go(node.condition), consequent: go(node.consequent), alternate: go(node.alternate) };
          }
          return node;
        };
        return go(e2);
      };
      for (const sop of stageOps) {
        if (sop.target === 'out' || sop.target === 'in') {
          const isAudioOp =
            (sop.expr.type === 'ident' && sop.expr.name === 'sig') ||
            (sop.expr.type === 'call' && ['highpass', 'lowpass', 'bandpass', 'delay_echo', 'reverb', 'limiter', 'saturate', 'bitcrush'].includes(sop.expr.name));
          if (isAudioOp) {
            layerOps.push(mkOp('variable', audName, projectChannelExpr(sop.expr, 0), orderCounter++, sop.span));
          } else {
            const nextR = projectChannelExpr(sop.expr, 0);
            const nextG = projectChannelExpr(sop.expr, 1);
            const nextB = projectChannelExpr(sop.expr, 2);
            const trId = `_lpr_${sanitizeIdent(lyr.name)}_${orderCounter}`;
            const tgId = `_lpg_${sanitizeIdent(lyr.name)}_${orderCounter}`;
            const tbId = `_lpb_${sanitizeIdent(lyr.name)}_${orderCounter}`;
            layerOps.push(
              mkOp('variable', trId, nextR, orderCounter++, sop.span),
              mkOp('variable', tgId, nextG, orderCounter++, sop.span),
              mkOp('variable', tbId, nextB, orderCounter++, sop.span)
            );
            if (maskEval) {
              const mId = `_lm_${sanitizeIdent(lyr.name)}_${orderCounter}`;
              layerOps.push(mkOp('variable', mId, mkCall('clamp', [maskEval, mkNum(0), mkNum(1)], sop.span), orderCounter++, sop.span));
              layerOps.push(
                mkOp('variable', rName, mkCall('mix', [mkId(rName), mkId(trId), mkId(mId)], sop.span), orderCounter++, sop.span),
                mkOp('variable', gName, mkCall('mix', [mkId(gName), mkId(tgId), mkId(mId)], sop.span), orderCounter++, sop.span),
                mkOp('variable', bName, mkCall('mix', [mkId(bName), mkId(tbId), mkId(mId)], sop.span), orderCounter++, sop.span)
              );
            } else {
              layerOps.push(
                mkOp('variable', rName, mkId(trId), orderCounter++, sop.span),
                mkOp('variable', gName, mkId(tgId), orderCounter++, sop.span),
                mkOp('variable', bName, mkId(tbId), orderCounter++, sop.span)
              );
            }
          }
        } else if (sop.kind === 'variable') {
          const rn = `_lpv_${sanitizeIdent(lyr.name)}_${sanitizeIdent(sop.target)}`;
          stageRenames.set(sop.target, rn);
          layerOps.push(mkOp('variable', rn, projectChannelExpr(sop.expr, 0), orderCounter++, sop.span));
        }
      }
    }

    // Populate luma & mask cross-layer outputs
    if (lyr.isMask || (wroteMaskOut && !wroteRGB)) {
      const mVal = wroteMaskOut ? mkId(outName, lyr.span) : mkId(rName, lyr.span);
      layerOps.push(
        mkOp('variable', outName, mkCall('clamp', [mVal, mkNum(0), mkNum(1)], lyr.span), orderCounter++, lyr.span),
        mkOp('variable', rName, mkId(outName), orderCounter++, lyr.span),
        mkOp('variable', gName, mkId(outName), orderCounter++, lyr.span),
        mkOp('variable', bName, mkId(outName), orderCounter++, lyr.span),
        mkOp('variable', lumaName, mkId(outName), orderCounter++, lyr.span)
      );
    } else {
      const lumaExpr = mkBin(
        '+',
        mkBin('+', mkBin('*', mkId(rName), mkNum(0.2126)), mkBin('*', mkId(gName), mkNum(0.7152))),
        mkBin('*', mkId(bName), mkNum(0.0722))
      );
      layerOps.push(mkOp('variable', lumaName, lumaExpr, orderCounter++, lyr.span));
      if (!wroteMaskOut) {
        layerOps.push(mkOp('variable', outName, mkId(lumaName), orderCounter++, lyr.span));
      }
    }
  }

  // 4. Composite non-mask layers in declaration order
  const compOps: FbmslOperation[] = [];
  const visibleLayers = layers.filter((l) => !l.isMask && l.enabled !== false);
  if (visibleLayers.length > 0) {
    const cr = '_comp_r';
    const cg = '_comp_g';
    const cb = '_comp_b';
    const ca = '_comp_a';
    const caud = '_comp_aud';
    compOps.push(
      mkOp('variable', cr, mkNum(0), orderCounter++),
      mkOp('variable', cg, mkNum(0), orderCounter++),
      mkOp('variable', cb, mkNum(0), orderCounter++),
      mkOp('variable', ca, mkNum(1), orderCounter++),
      mkOp('variable', caud, mkNum(0), orderCounter++)
    );

    for (const lyr of visibleLayers) {
      const blend = lyr.blend ?? 'normal';
      const opExpr = lyr.opacity ? mkCall('clamp', [rewriteExpr(lyr.opacity), mkNum(0), mkNum(1)], lyr.span) : mkNum(1, lyr.span);
      const maskExpr = lyr.maskExpr ? mkCall('clamp', [rewriteExpr(lyr.maskExpr, true), mkNum(0), mkNum(1)], lyr.span) : mkNum(1, lyr.span);
      const wName = `_w_${sanitizeIdent(lyr.name)}`;
      compOps.push(
        mkOp(
          'variable',
          wName,
          mkCall('clamp', [mkBin('*', mkBin('*', opExpr, maskExpr, lyr.span), mkId(lyrVar(lyr.name, 'a'), lyr.span), lyr.span), mkNum(0), mkNum(1)], lyr.span),
          orderCounter++,
          lyr.span
        ),
        mkOp('variable', cr, mkCall('mix', [mkId(cr), buildBlendChannelExpr(blend, mkId(cr), mkId(lyrVar(lyr.name, 'r')), lyr.span), mkId(wName)], lyr.span), orderCounter++, lyr.span),
        mkOp('variable', cg, mkCall('mix', [mkId(cg), buildBlendChannelExpr(blend, mkId(cg), mkId(lyrVar(lyr.name, 'g')), lyr.span), mkId(wName)], lyr.span), orderCounter++, lyr.span),
        mkOp('variable', cb, mkCall('mix', [mkId(cb), buildBlendChannelExpr(blend, mkId(cb), mkId(lyrVar(lyr.name, 'b')), lyr.span), mkId(wName)], lyr.span), orderCounter++, lyr.span),
        mkOp('variable', ca, mkCall('max', [mkId(ca), mkId(wName)], lyr.span), orderCounter++, lyr.span)
      );
      if (lyr.audio !== false) {
        compOps.push(
          mkOp('variable', caud, mkBin('+', mkId(caud), mkBin('*', mkId(lyrVar(lyr.name, 'audio')), mkId(wName)), lyr.span), orderCounter++, lyr.span)
        );
      }
    }

    // Only emit R/G/B/A from composite if top-level process doesn't override them
    let topWritesR = false;
    let topWritesG = false;
    let topWritesB = false;
    let topWritesA = false;
    let topWritesAud = false;
    walkOps(program.process.operations, (op) => {
      if (op.kind === 'channel' && op.target === 'R') topWritesR = true;
      if (op.kind === 'channel' && op.target === 'G') topWritesG = true;
      if (op.kind === 'channel' && op.target === 'B') topWritesB = true;
      if (op.kind === 'channel' && op.target === 'A') topWritesA = true;
      if (op.kind === 'output') topWritesAud = true;
    });

    if (!topWritesR) compOps.push(mkOp('channel', 'R', mkId(cr), orderCounter++));
    if (!topWritesG) compOps.push(mkOp('channel', 'G', mkId(cg), orderCounter++));
    if (!topWritesB) compOps.push(mkOp('channel', 'B', mkId(cb), orderCounter++));
    if (!topWritesA) compOps.push(mkOp('channel', 'A', mkId(ca), orderCounter++));
    if (layerHasAudio.length > 0 && !topWritesAud) {
      compOps.push(mkOp('output', 'output', mkCall('clamp', [mkId(caud), mkNum(-1), mkNum(1)]), orderCounter++));
    }
  }

  // Rewrite top-level process ops so they can reference dictionary objects & cross-layer outputs
  const rewrittenTopOps = mapOps(program.process.operations, (op) => {
    if (op.kind === 'if' && op.branches) {
      return {
        ...op,
        orderIndex: orderCounter++,
        branches: op.branches.map((br) => ({
          ...br,
          condition: rewriteExpr(br.condition),
          body: br.body,
        })),
      };
    }
    if (op.kind === 'for' && op.loop) {
      return {
        ...op,
        orderIndex: orderCounter++,
        loop: {
          ...op.loop,
          start: rewriteExpr(op.loop.start),
          end: rewriteExpr(op.loop.end),
          ...(op.loop.step ? { step: rewriteExpr(op.loop.step) } : {}),
        },
      };
    }
    if (op.kind === 'break' || op.kind === 'continue') return { ...op, orderIndex: orderCounter++ };
    return { ...op, expr: rewriteExpr(op.expr), orderIndex: orderCounter++ };
  });

  // Rewrite global post items so they can also read dictionary objects and layer outputs
  const rewrittenGlobalPost = program.post?.present
    ? {
        ...program.post,
        present: globalPostItems.length > 0,
        items: globalPostItems.map((it) => {
          if (it.kind === 'mask' && it.mask) {
            return { ...it, mask: { ...it.mask, expr: rewriteExpr(it.mask.expr, true) } };
          }
          if (it.kind === 'stage') {
            return {
              ...it,
              ...(it.maskExpr ? { maskExpr: rewriteExpr(it.maskExpr, true) } : {}),
              ...(it.operations
                ? {
                    operations: mapOps(it.operations, (op) => ({
                      ...op,
                      expr: rewriteExpr(op.expr),
                    })),
                  }
                : {}),
            };
          }
          if (it.kind === 'op' && it.op) {
            return { ...it, op: { ...it.op, expr: rewriteExpr(it.op.expr) } };
          }
          return it;
        }),
      }
    : program.post;

  return {
    ...program,
    process: {
      ...program.process,
      operations: [...preludeOps, ...layerOps, ...compOps, ...rewrittenTopOps],
    },
    ...(rewrittenGlobalPost ? { post: rewrittenGlobalPost } : {}),
  };
}
