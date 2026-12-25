import {
  CurveStroke,
  LanguagePackRegistry,
  compileFbmslToGlsl,
  compileWithPack,
  isFbmslProgramStatic,
} from '@languages';
import { WorkspaceProgram } from '../data/presets';
import { WebGl2FieldRenderer } from './gpuRenderer';

const THUMB_W = 240;
const THUMB_H = 150;

const thumbCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

let sharedGlCanvas: HTMLCanvasElement | null = null;
let sharedGpu: WebGl2FieldRenderer | null = null;
let sharedGpuInitTried = false;

let queueChain: Promise<void> = Promise.resolve();

function getSharedGpu(): WebGl2FieldRenderer | null {
  if (sharedGpu && sharedGpu.isAvailable()) return sharedGpu;
  if (sharedGpuInitTried) return null;
  sharedGpuInitTried = true;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = THUMB_W;
  c.height = THUMB_H;
  const gpu = new WebGl2FieldRenderer(c, true);
  if (!gpu.isAvailable()) {
    gpu.dispose();
    return null;
  }
  sharedGlCanvas = c;
  sharedGpu = gpu;
  return gpu;
}

function readCssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function rgbStr(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

function drawCurveThumbnail(
  canvas: HTMLCanvasElement,
  strokes: CurveStroke[] | null,
  points: Float32Array | null,
  bgCol: string,
  gridCol: string,
  accentCol: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = bgCol;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  const cx = THUMB_W / 2;
  const cy = THUMB_H / 2;
  const scale = Math.min(THUMB_W, THUMB_H) * 0.41;

  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  for (let g = -2; g <= 2; g++) {
    const off = (g / 2) * scale;
    ctx.beginPath();
    ctx.moveTo(cx + off, 0);
    ctx.lineTo(cx + off, THUMB_H);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, cy + off);
    ctx.lineTo(THUMB_W, cy + off);
    ctx.stroke();
  }

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (strokes && strokes.length > 0) {
    for (const s of strokes) {
      const pts = s.points;
      const count = Math.floor(pts.length / 2);
      if (count < 2) continue;
      ctx.lineWidth = Math.max(1.25, (s.width ?? 1.5) * 0.85);
      if (s.pointColors && s.pointColors.length >= count * 3) {
        let cur = rgbStr(s.pointColors[0], s.pointColors[1], s.pointColors[2]);
        ctx.strokeStyle = cur;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < count - 1; i++) {
          const x1 = cx + pts[i * 2] * scale;
          const y1 = cy - pts[i * 2 + 1] * scale;
          const x2 = cx + pts[(i + 1) * 2] * scale;
          const y2 = cy - pts[(i + 1) * 2 + 1] * scale;
          if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
            if (started) {
              ctx.stroke();
              ctx.beginPath();
              started = false;
            }
            continue;
          }
          const segCol = rgbStr(s.pointColors[i * 3], s.pointColors[i * 3 + 1], s.pointColors[i * 3 + 2]);
          if (segCol !== cur) {
            if (started) {
              ctx.stroke();
              ctx.beginPath();
            }
            cur = segCol;
            ctx.strokeStyle = cur;
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            started = true;
          } else {
            if (!started) {
              ctx.moveTo(x1, y1);
              started = true;
            }
            ctx.lineTo(x2, y2);
          }
        }
        if (started) ctx.stroke();
      } else {
        ctx.strokeStyle = rgbStr(s.color[0], s.color[1], s.color[2]);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < count; i++) {
          const px = cx + pts[i * 2] * scale;
          const py = cy - pts[i * 2 + 1] * scale;
          if (!Number.isFinite(px) || !Number.isFinite(py)) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
      }
    }
    return;
  }

  if (points && points.length >= 4) {
    ctx.strokeStyle = accentCol;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < points.length / 2; i++) {
      const px = cx + points[i * 2] * scale;
      const py = cy - points[i * 2 + 1] * scale;
      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  }
}

function drawAudioThumbnail(
  canvas: HTMLCanvasElement,
  samples: Float32Array,
  bgCol: string,
  gridCol: string,
  accentCol: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = bgCol;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (THUMB_H / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(THUMB_W, y);
    ctx.stroke();
  }

  const midY = THUMB_H / 2;
  const amp = THUMB_H * 0.4;
  const step = Math.max(1, samples.length / THUMB_W);

  // Envelope fill
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = accentCol;
  ctx.beginPath();
  for (let x = 0; x < THUMB_W; x++) {
    const s0 = Math.floor(x * step);
    const s1 = Math.min(samples.length, Math.floor((x + 1) * step) + 1);
    let max = 0;
    for (let i = s0; i < s1; i++) {
      const s = samples[i];
      if (Number.isFinite(s) && s > max) max = s;
    }
    const y = midY - Math.min(1, max) * amp;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let x = THUMB_W - 1; x >= 0; x--) {
    const s0 = Math.floor(x * step);
    const s1 = Math.min(samples.length, Math.floor((x + 1) * step) + 1);
    let min = 0;
    for (let i = s0; i < s1; i++) {
      const s = samples[i];
      if (Number.isFinite(s) && s < min) min = s;
    }
    ctx.lineTo(x, midY - Math.max(-1, min) * amp);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Center waveform stroke
  ctx.strokeStyle = accentCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x < THUMB_W; x++) {
    const idx = Math.min(samples.length - 1, Math.floor(x * step));
    const raw = samples[idx];
    const s = Number.isFinite(raw) ? raw : 0;
    const y = midY - Math.max(-1, Math.min(1, s)) * amp;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

export function getCachedThumbnail(presetId: string, themeKey: string): string | null {
  return thumbCache.get(`${presetId}:${themeKey}`) ?? null;
}

export function renderPresetThumbnail(
  preset: WorkspaceProgram,
  packRegistry: LanguagePackRegistry,
  themeKey: string
): Promise<string | null> {
  const key = `${preset.id}:${themeKey}`;
  const cached = thumbCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existing = inFlight.get(key);
  if (existing) return existing;

  const task = new Promise<string | null>((resolve) => {
    queueChain = queueChain.then(
      () =>
        new Promise<void>((next) => {
          setTimeout(() => {
            try {
              const pack = packRegistry.get(preset.variant);
              if (!pack) {
                resolve(null);
                return;
              }
              const compiled = compileWithPack(preset.code, pack);
              const executor = compiled.executor;
              const program = compiled.parseResult.program;
              if (!compiled.success || !executor || !program) {
                resolve(null);
                return;
              }

              const params: Record<string, number> = {};
              for (const p of program.init.params) {
                params[p.name] = p.defaultValue;
              }

              const isStatic = isFbmslProgramStatic(program);
              const duration = Math.max(0.5, program.init.identity.duration || 2.0);
              const sampleT = isStatic ? 0 : Math.min(1.15, duration * 0.35);

              const bgCol = readCssVar('--canvas-bg', '#090d14');
              const gridCol = readCssVar('--canvas-grid', '#162032');
              const accentCol = readCssVar('--accent-primary', '#2f81f7');

              const outCanvas = document.createElement('canvas');
              outCanvas.width = THUMB_W;
              outCanvas.height = THUMB_H;

              if (preset.domain === 'audio') {
                const sr = Math.min(22050, program.init.identity.sampleRate || 22050);
                const count = Math.max(256, Math.min(sr * 1.5, Math.floor(Math.min(1.2, duration) * sr)));
                const buf = executor.renderAudioBuffer(count, sr, params);
                drawAudioThumbnail(outCanvas, buf, bgCol, gridCol, accentCol);
                const url = outCanvas.toDataURL('image/png');
                thumbCache.set(key, url);
                resolve(url);
                return;
              }

              if (preset.domain === 'curve') {
                if (executor.hasColoredStrokes && executor.renderCurveStrokes) {
                  const strokes = executor.renderCurveStrokes(480, sampleT, params);
                  drawCurveThumbnail(outCanvas, strokes, null, bgCol, gridCol, accentCol);
                } else {
                  const pts = executor.renderCurvePoints(480, sampleT, params);
                  drawCurveThumbnail(outCanvas, null, pts, bgCol, gridCol, accentCol);
                }
                const url = outCanvas.toDataURL('image/png');
                thumbCache.set(key, url);
                resolve(url);
                return;
              }

              // Visual or A/V — use single shared WebGL2 renderer
              const glsl = compileFbmslToGlsl(program);
              const gpu = getSharedGpu();
              if (gpu && sharedGlCanvas && glsl.success && glsl.fragmentShader) {
                const isMulti = Boolean(glsl.usesMultiPass && glsl.passes && glsl.passes.length > 0);
                const linked =
                  isMulti && glsl.passes
                    ? gpu.setPasses(glsl.passes, glsl.dryPassIndex ?? -1, glsl.asciiAtlases, glsl.kernelTextures)
                    : gpu.setShader(glsl.fragmentShader, glsl.paramNames, Boolean(glsl.usesFeedback));
                if (linked.ok) {
                  gpu.resetFeedback();
                  const steps = glsl.usesFeedback || isMulti ? 12 : 1;
                  for (let i = 0; i < steps; i++) {
                    const t = isStatic ? 0 : steps === 1 ? sampleT : 0.12 + i * 0.14;
                    gpu.draw({
                      width: THUMB_W,
                      height: THUMB_H,
                      time: t,
                      fps: program.init.identity.fps || 60,
                      xOffset: program.init.identity.xOffset ?? 0,
                      yOffset: program.init.identity.yOffset ?? 0,
                      timeOffset: program.init.identity.timeOffset ?? 0,
                      frameOffset: program.init.identity.frameOffset ?? 0,
                      exposure: program.render.exposure ?? 1.0,
                      gamma: program.render.gamma ?? 1.0,
                      viewZoom: 1.0,
                      viewCenterX: 0.0,
                      viewCenterY: 0.0,
                      rms: 0.35,
                      bass: 0.42,
                      mid: 0.3,
                      high: 0.25,
                      mx: 0,
                      my: 0,
                      md: 0,
                      params,
                    });
                  }
                  const url = sharedGlCanvas.toDataURL('image/png');
                  thumbCache.set(key, url);
                  resolve(url);
                  return;
                }
              }

              // CPU fallback for visual thumbnails
              const ctx = outCanvas.getContext('2d');
              if (ctx) {
                const img = ctx.createImageData(THUMB_W, THUMB_H);
                executor.renderFieldBuffer(THUMB_W, THUMB_H, sampleT, params, img.data);
                ctx.putImageData(img, 0, 0);
                const url = outCanvas.toDataURL('image/png');
                thumbCache.set(key, url);
                resolve(url);
                return;
              }
              resolve(null);
            } catch {
              resolve(null);
            } finally {
              inFlight.delete(key);
              next();
            }
          }, 0);
        })
    );
  });

  inFlight.set(key, task);
  return task;
}

export function disposeSharedThumbnailRenderer(): void {
  if (sharedGpu) {
    sharedGpu.dispose();
    sharedGpu = null;
  }
  sharedGlCanvas = null;
  sharedGpuInitTried = false;
}
