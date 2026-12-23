import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CompiledExecutor, FbmslProgram, MediaDomain, compileFbmslToGlsl, isFbmslProgramStatic } from '@languages';
import {
  AudioMetrics,
  CurveMetrics,
  FieldMetrics,
  analyzeAudioBuffer,
  analyzeCurvePoints,
  analyzeFieldPixels,
} from '../engine/mediaAnalysis';
import { audioEngine } from '../engine/audioEngine';
import {
  ExportFormatId,
  encodeAudioCsv,
  encodeCurveCsv,
  encodeCurveSvg,
  encodeMp3,
  encodeRasterFromCanvas,
  encodeRasterWrappedSvg,
  encodeWav,
  exportVideo,
  sanitizeBaseName,
} from '../engine/mediaExport';
import { WebGl2FieldRenderer } from '../engine/gpuRenderer';
import { exportJobStore } from '../engine/exportJobs';
import { platform } from '../platform';
import { ExportOptionItem } from './FileExportMenu';

export interface SourceRenderConfig {
  width: number;
  height: number;
  fps: number;
  duration: number;
  frameCount: number | null;
  lengthMode: 'duration' | 'frames' | 'default';
  sampleRate: number;
  frameOffset: number;
  timeOffset: number;
  xOffset: number;
  yOffset: number;
}

export interface MediaViewportHandle {
  exportFormat: (format: ExportFormatId) => Promise<void>;
  getExportOptions: () => ExportOptionItem[];
}

interface MediaViewportProps {
  executor: CompiledExecutor | null;
  fbmslProgram?: FbmslProgram | null;
  domain: MediaDomain;
  programName: string;
  renderConfig: SourceRenderConfig;
  params: Record<string, number>;
  isAnimating: boolean;
  suspended?: boolean;
  inspectAnalysisActive?: boolean;
  themeKey?: string;
  onToggleAnimate: () => void;
  onFieldMetrics: (m: FieldMetrics | null) => void;
  onAudioMetrics: (m: AudioMetrics | null) => void;
  onCurveMetrics: (m: CurveMetrics | null) => void;
  onBackendChange?: (backend: string) => void;
  onExportOptionsChange?: (opts: ExportOptionItem[]) => void;
}

function readCssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

function clampZoom(z: number): number {
  return Math.max(0.25, Math.min(64, z));
}

export const MediaViewport = forwardRef<MediaViewportHandle, MediaViewportProps>(
  (
    {
      executor,
      fbmslProgram,
      domain,
      programName,
      renderConfig,
      params,
      isAnimating,
      suspended = false,
      inspectAnalysisActive = false,
      themeKey,
      onToggleAnimate,
      onFieldMetrics,
      onAudioMetrics,
      onCurveMetrics,
      onBackendChange,
      onExportOptionsChange,
    },
    ref
  ) => {
    const glCanvasRef = useRef<HTMLCanvasElement>(null);
    const glCanvasAttachedRef = useRef<HTMLCanvasElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const gpuRef = useRef<WebGl2FieldRenderer | null>(null);
    const gpuReadyRef = useRef<boolean>(false);
    const glslInfoRef = useRef<{ fragmentShader: string; paramNames: string[] } | null>(null);
    const readbackBufRef = useRef<Uint8ClampedArray | null>(null);
    const audioBufferRef = useRef<Float32Array | null>(null);
    const audioKeyRef = useRef<string>('');
    const staticFrameKeyRef = useRef<string>('');
    const staticProgramRef = useRef<CompiledExecutor | null>(null);
    const renderFrameFnRef = useRef<((t: number, forceMetrics?: boolean) => void) | null>(null);
    const inspectAnalysisRef = useRef<boolean>(inspectAnalysisActive);
    inspectAnalysisRef.current = inspectAnalysisActive;
    const timeRef = useRef<number>(0);
    const lastMetricsAtRef = useRef<number>(0);
    const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [useGpu, setUseGpu] = useState<boolean>(false);
    const [time, setTime] = useState<number>(0);
    const [audioPlaying, setAudioPlaying] = useState<boolean>(false);
    const [volume, setVolume] = useState<number>(0.65);
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
    const [hidden, setHidden] = useState<boolean>(() => platform.lifecycle.isHidden());
    const [controlsVisible, setControlsVisible] = useState<boolean>(true);
    const [isScrubbing, setIsScrubbing] = useState<boolean>(false);

    // Fullscreen presentation-only camera state (never mutates source offsets or resolution)
    const [viewZoom, setViewZoom] = useState<number>(1);
    const [viewCenter, setViewCenter] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const viewZoomRef = useRef<number>(1);
    const viewCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const dragRef = useRef<{
      active: boolean;
      startX: number;
      startY: number;
      origCX: number;
      origCY: number;
    }>({ active: false, startX: 0, startY: 0, origCX: 0, origCY: 0 });
    const [isDragging, setIsDragging] = useState<boolean>(false);

    // Keep refs synced for tight RAF and export handlers
    viewZoomRef.current = viewZoom;
    viewCenterRef.current = viewCenter;

    const srcWidth = Math.max(16, Math.min(2048, Math.round(renderConfig.width)));
    const srcHeight = Math.max(16, Math.min(2048, Math.round(renderConfig.height)));
    const srcFps = Math.max(1, Math.min(240, renderConfig.fps));
    const srcSampleRate = Math.max(8000, Math.min(96000, renderConfig.sampleRate));
    const srcDuration =
      renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
        ? renderConfig.frameCount / srcFps
        : Math.max(0.1, renderConfig.duration);
    const hasVisual = domain === 'field' || domain === 'av';
    const hasAudio = domain === 'audio' || domain === 'av';
    const isStatic = useMemo(
      () => (fbmslProgram ? isFbmslProgramStatic(fbmslProgram) : false),
      [fbmslProgram]
    );

    const isActivelyPlaying =
      !isStatic &&
      !suspended &&
      !hidden &&
      ((domain === 'audio' && audioPlaying) ||
        (domain === 'av' && (audioPlaying || isAnimating)) ||
        (domain !== 'audio' && domain !== 'av' && isAnimating));

    // Confirmed rule: GPU re-render for crispness ONLY on still images or paused frames (NOT video playback)
    const useGpuZoom = isFullscreen && hasVisual && useGpu && (isStatic || !isActivelyPlaying);
    const useCssZoom = isFullscreen && !useGpuZoom && (Math.abs(viewZoom - 1) > 0.001 || viewCenter.x !== 0 || viewCenter.y !== 0);

    const scaleX = srcWidth >= srcHeight ? srcWidth / Math.max(1, srcHeight) : 1;
    const scaleY = srcHeight > srcWidth ? srcHeight / Math.max(1, srcWidth) : 1;

    useEffect(() => {
      return platform.lifecycle.onVisibilityChange(setHidden);
    }, []);

    useEffect(() => {
      const label =
        domain === 'audio'
          ? 'Audio Engine'
          : hasVisual
          ? useGpu
            ? domain === 'av'
              ? 'WebGL2 GPU + Audio'
              : 'WebGL2 GPU'
            : domain === 'av'
            ? 'CPU 2D + Audio'
            : 'CPU 2D'
          : 'Canvas 2D Vector';
      onBackendChange?.(label);
    }, [domain, hasVisual, useGpu, onBackendChange]);

    useEffect(() => {
      return () => {
        audioEngine.stop();
        gpuRef.current?.dispose();
        gpuRef.current = null;
        glCanvasAttachedRef.current = null;
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      };
    }, []);

    // Compile visual field shader for WebGL2 GPU acceleration (backed by LRU shader cache)
    useEffect(() => {
      if (!hasVisual || !fbmslProgram || !executor) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        setUseGpu(false);
        return;
      }
      const glCanvas = glCanvasRef.current;
      if (!glCanvas) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        setUseGpu(false);
        return;
      }
      if (!gpuRef.current || glCanvasAttachedRef.current !== glCanvas) {
        gpuRef.current?.dispose();
        gpuRef.current = new WebGl2FieldRenderer(glCanvas);
        glCanvasAttachedRef.current = glCanvas;
      }
      const gpu = gpuRef.current;
      if (!gpu.isAvailable()) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        setUseGpu(false);
        return;
      }
      const compiled = compileFbmslToGlsl(fbmslProgram);
      if (!compiled.success || !compiled.fragmentShader) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        setUseGpu(false);
        return;
      }
      const linkRes = gpu.setShader(compiled.fragmentShader, compiled.paramNames);
      if (!linkRes.ok) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        setUseGpu(false);
        return;
      }
      glslInfoRef.current = {
        fragmentShader: compiled.fragmentShader,
        paramNames: compiled.paramNames,
      };
      gpuReadyRef.current = true;
      setUseGpu(true);
    }, [hasVisual, fbmslProgram, executor]);

    const resetView = useCallback(() => {
      setViewZoom(1);
      setViewCenter({ x: 0, y: 0 });
    }, []);

    // Reset zoom/pan cleanly when changing programs or leaving fullscreen
    useEffect(() => {
      resetView();
    }, [fbmslProgram?.name, isFullscreen, resetView]);

    const bumpControlsVisibility = useCallback(() => {
      setControlsVisible(true);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (isFullscreen && isActivelyPlaying && !isScrubbing) {
        idleTimerRef.current = setTimeout(() => {
          setControlsVisible(false);
        }, 2400);
      }
    }, [isFullscreen, isActivelyPlaying, isScrubbing]);

    useEffect(() => {
      if (!isFullscreen) return;
      bumpControlsVisibility();
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setIsFullscreen(false);
        } else if (e.key === '0') {
          resetView();
        } else if (e.key === ' ' && !isStatic && (e.target as HTMLElement)?.tagName !== 'INPUT') {
          e.preventDefault();
          if (hasAudio) handleToggleAudio();
          else onToggleAnimate();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isFullscreen, isActivelyPlaying, isScrubbing, isStatic, hasAudio, bumpControlsVisibility, resetView]);

    useEffect(() => {
      if (!hasAudio && audioPlaying) {
        audioEngine.stop();
        setAudioPlaying(false);
      }
    }, [hasAudio, audioPlaying]);

    useEffect(() => {
      audioEngine.setVolume(volume);
    }, [volume]);

    // Pre-compute audio buffer selectively (skip rebuilds when nothing relevant changed)
    useEffect(() => {
      if (!executor || !hasAudio) {
        audioBufferRef.current = null;
        audioKeyRef.current = '';
        return;
      }
      const nextKey = `${programName}:${srcDuration}:${srcSampleRate}:${JSON.stringify(params)}`;
      if (audioKeyRef.current === nextKey && audioBufferRef.current) return;
      audioKeyRef.current = nextKey;

      const count = Math.max(1, Math.floor(srcDuration * srcSampleRate));
      const buffer = executor.renderAudioBuffer(count, srcSampleRate, params);
      audioBufferRef.current = buffer;
      onAudioMetrics(analyzeAudioBuffer(buffer, srcSampleRate));

      if (audioPlaying) {
        audioEngine.play(buffer, srcSampleRate, volume, true);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [executor, hasAudio, programName, params, srcDuration, srcSampleRate]);

    // Render frames strictly at source-declared dimensions & aspect ratio
    useEffect(() => {
      if (!executor) return;

      const renderFrame = (currentTime: number, forceMetrics = false) => {
        if (hasVisual && gpuReadyRef.current && gpuRef.current) {
          const applyCamera = isFullscreen && (isStatic || !isActivelyPlaying);
          const camZoom = applyCamera ? viewZoomRef.current : 1.0;
          const camCX = applyCamera ? viewCenterRef.current.x : 0.0;
          const camCY = applyCamera ? viewCenterRef.current.y : 0.0;
          const frameKey = isStatic
            ? `gpu:${srcWidth}x${srcHeight}:${camZoom.toFixed(4)}:${camCX.toFixed(4)}:${camCY.toFixed(4)}:${JSON.stringify(params)}`
            : '';
          const skipDraw =
            isStatic &&
            staticProgramRef.current === executor &&
            staticFrameKeyRef.current === frameKey;

          if (!skipDraw) {
            gpuRef.current.draw({
              width: srcWidth,
              height: srcHeight,
              time: currentTime,
              fps: srcFps,
              xOffset: renderConfig.xOffset,
              yOffset: renderConfig.yOffset,
              timeOffset: renderConfig.timeOffset,
              frameOffset: renderConfig.frameOffset,
              exposure: fbmslProgram?.render.exposure ?? 1.0,
              gamma: fbmslProgram?.render.gamma ?? 1.0,
              viewZoom: camZoom,
              viewCenterX: camCX,
              viewCenterY: camCY,
              params,
            });
            if (isStatic) {
              staticProgramRef.current = executor;
              staticFrameKeyRef.current = frameKey;
            }
          }
          // Skip GPU readPixels stalls entirely when Inspector Analysis tab is collapsed/inactive
          if (inspectAnalysisRef.current) {
            const now = performance.now();
            if (forceMetrics || (!skipDraw && now - lastMetricsAtRef.current >= 240)) {
              lastMetricsAtRef.current = now;
              const needLen = srcWidth * srcHeight * 4;
              if (!readbackBufRef.current || readbackBufRef.current.length !== needLen) {
                readbackBufRef.current = new Uint8ClampedArray(needLen);
              }
              if (gpuRef.current.readPixels(srcWidth, srcHeight, readbackBufRef.current)) {
                onFieldMetrics(analyzeFieldPixels(readbackBufRef.current));
              }
            }
          }
          return;
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const bgCol = readCssVar('--canvas-bg', '#090d14');
        const gridCol = readCssVar('--canvas-grid', '#162032');
        const axisCol = readCssVar('--canvas-axis', '#2a3952');
        const accentCol = readCssVar('--accent-primary', '#2f81f7');
        const textMuted = readCssVar('--text-muted', '#64748b');
        const textPrimary = readCssVar('--text-primary', '#e2e8f0');

        if (hasVisual) {
          const frameKey = isStatic
            ? `cpu:${srcWidth}x${srcHeight}:${JSON.stringify(params)}`
            : '';
          if (
            isStatic &&
            !forceMetrics &&
            staticProgramRef.current === executor &&
            staticFrameKeyRef.current === frameKey
          ) {
            return;
          }
          if (canvas.width !== srcWidth || canvas.height !== srcHeight) {
            canvas.width = srcWidth;
            canvas.height = srcHeight;
          }
          const img = ctx.createImageData(srcWidth, srcHeight);
          executor.renderFieldBuffer(srcWidth, srcHeight, currentTime, params, img.data);
          ctx.putImageData(img, 0, 0);
          if (isStatic) {
            staticProgramRef.current = executor;
            staticFrameKeyRef.current = frameKey;
          }
          if (inspectAnalysisRef.current) {
            const now = performance.now();
            if (forceMetrics || now - lastMetricsAtRef.current >= 240) {
              lastMetricsAtRef.current = now;
              onFieldMetrics(analyzeFieldPixels(img.data));
            }
          }
        } else if (domain === 'audio') {
          const w = 640;
          const h = 360;
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const buf = audioBufferRef.current;
          ctx.fillStyle = bgCol;
          ctx.fillRect(0, 0, w, h);

          ctx.strokeStyle = gridCol;
          ctx.lineWidth = 1;
          for (let gy = 1; gy < 8; gy++) {
            const y = (h / 8) * gy;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          for (let gx = 1; gx < 8; gx++) {
            const x = (w / 8) * gx;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }

          ctx.strokeStyle = axisCol;
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.stroke();

          if (buf && buf.length > 0) {
            const samplesPerPx = buf.length / w;
            ctx.save();
            ctx.globalAlpha = 0.25;
            ctx.fillStyle = accentCol;
            ctx.beginPath();
            for (let px = 0; px < w; px++) {
              const start = Math.floor(px * samplesPerPx);
              const end = Math.min(buf.length, Math.floor((px + 1) * samplesPerPx) + 1);
              let max = -1;
              for (let i = start; i < end; i++) {
                if (buf[i] > max) max = buf[i];
              }
              const y = h / 2 - max * (h * 0.42);
              if (px === 0) ctx.moveTo(px, y);
              else ctx.lineTo(px, y);
            }
            for (let px = w - 1; px >= 0; px--) {
              const start = Math.floor(px * samplesPerPx);
              const end = Math.min(buf.length, Math.floor((px + 1) * samplesPerPx) + 1);
              let min = 1;
              for (let i = start; i < end; i++) {
                if (buf[i] < min) min = buf[i];
              }
              const y = h / 2 - min * (h * 0.42);
              ctx.lineTo(px, y);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            const winLen = Math.min(buf.length, 512);
            const prog = audioPlaying ? audioEngine.getProgress() : Math.min(1, currentTime / srcDuration);
            const winOffset = Math.max(
              0,
              Math.min(buf.length - winLen, Math.floor(prog * (buf.length - winLen)))
            );
            ctx.strokeStyle = accentCol;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            for (let i = 0; i < winLen; i++) {
              const x = (i / (winLen - 1)) * w;
              const y = h / 2 - buf[winOffset + i] * (h * 0.36);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();

            const px = Math.max(0, Math.min(w, prog * w));
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, h);
            ctx.stroke();

            ctx.fillStyle = textMuted;
            ctx.font = '11px "JetBrains Mono", monospace';
            ctx.fillText('+1.0', 8, 18);
            ctx.fillText('0.0', 8, h / 2 - 6);
            ctx.fillText('-1.0', 8, h - 10);
            ctx.fillText(`${(buf.length / srcSampleRate).toFixed(2)}s · ${srcSampleRate} Hz`, w - 135, h - 10);
          }
        } else if (domain === 'curve') {
          if (canvas.width !== srcWidth || canvas.height !== srcHeight) {
            canvas.width = srcWidth;
            canvas.height = srcHeight;
          }
          const w = srcWidth;
          const h = srcHeight;
          ctx.fillStyle = bgCol;
          ctx.fillRect(0, 0, w, h);

          const cx = w / 2;
          const cy = h / 2;
          const scale = Math.min(w, h) * 0.42;

          ctx.strokeStyle = gridCol;
          ctx.lineWidth = 1;
          for (let g = -4; g <= 4; g++) {
            const offset = (g / 4) * scale;
            ctx.beginPath();
            ctx.moveTo(cx + offset, 0);
            ctx.lineTo(cx + offset, h);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, cy + offset);
            ctx.lineTo(w, cy + offset);
            ctx.stroke();
          }

          ctx.strokeStyle = axisCol;
          ctx.beginPath();
          ctx.arc(cx, cy, scale, 0, Math.PI * 2);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(0, cy);
          ctx.lineTo(w, cy);
          ctx.moveTo(cx, 0);
          ctx.lineTo(cx, h);
          ctx.stroke();

          const points = executor.renderCurvePoints(720, currentTime, params);
          const count = points.length / 2;

          ctx.strokeStyle = accentCol;
          ctx.lineWidth = Math.max(1.5, Math.min(w, h) / 256);
          ctx.lineJoin = 'round';
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            const px = cx + points[i * 2] * scale;
            const py = cy - points[i * 2 + 1] * scale;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();

          if (count > 0) {
            const markerIdx = Math.floor(((currentTime * 0.25) % 1) * (count - 1));
            const mx = cx + points[markerIdx * 2] * scale;
            const my = cy - points[markerIdx * 2 + 1] * scale;
            ctx.fillStyle = textPrimary;
            ctx.beginPath();
            ctx.arc(mx, my, Math.max(3, Math.min(w, h) / 110), 0, Math.PI * 2);
            ctx.fill();
          }

          const now = performance.now();
          if (forceMetrics || now - lastMetricsAtRef.current >= 240) {
            lastMetricsAtRef.current = now;
            onCurveMetrics(analyzeCurvePoints(points));
          }
        }
      };

      renderFrameFnRef.current = renderFrame;
      if (isStatic) {
        timeRef.current = 0;
        setTime(0);
      }
      renderFrame(isStatic ? 0 : timeRef.current, true);

      if (!isActivelyPlaying) return;

      let rafId = 0;
      let last = performance.now();
      let acc = 0;
      const frameInterval = 1 / srcFps;

      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        acc += dt;
        if (domain === 'audio') {
          const synced = audioEngine.getProgress() * srcDuration;
          timeRef.current = synced;
          if (acc >= frameInterval) {
            acc %= frameInterval;
            setTime(synced);
          }
          renderFrame(synced);
        } else if (domain === 'av' && audioPlaying && srcDuration > 0) {
          const syncedTime = audioEngine.getProgress() * srcDuration;
          timeRef.current = syncedTime;
          if (acc >= frameInterval) {
            acc %= frameInterval;
            setTime(syncedTime);
          }
          renderFrame(syncedTime);
        } else if (acc >= frameInterval) {
          const step = acc;
          acc %= frameInterval;
          timeRef.current += step;
          if (renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null) {
            const maxT = renderConfig.frameCount / srcFps;
            if (maxT > 0 && timeRef.current >= maxT) timeRef.current %= maxT;
          } else if ((renderConfig.lengthMode === 'duration' || domain === 'av') && srcDuration > 0) {
            if (timeRef.current >= srcDuration) timeRef.current %= srcDuration;
          }
          setTime(timeRef.current);
          renderFrame(timeRef.current);
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      executor,
      fbmslProgram,
      useGpu,
      domain,
      hasVisual,
      isStatic,
      srcWidth,
      srcHeight,
      srcFps,
      srcDuration,
      params,
      isActivelyPlaying,
      isFullscreen,
      audioPlaying,
      viewZoom,
      viewCenter,
      themeKey,
    ]);

    // Trigger immediate metrics readback when Inspector Analysis tab becomes active
    useEffect(() => {
      if (inspectAnalysisActive && executor) {
        renderFrameFnRef.current?.(isStatic ? 0 : timeRef.current, true);
      }
    }, [inspectAnalysisActive, executor, isStatic]);

    const handleToggleAudio = () => {
      if (!audioBufferRef.current) return;
      if (audioPlaying) {
        audioEngine.stop();
        setAudioPlaying(false);
      } else {
        audioEngine.play(audioBufferRef.current, srcSampleRate, volume, true);
        setAudioPlaying(true);
      }
    };

    const handleResetTime = () => {
      timeRef.current = 0;
      setTime(0);
      renderFrameFnRef.current?.(0, true);
      if (audioPlaying && audioBufferRef.current) {
        audioEngine.play(audioBufferRef.current, srcSampleRate, volume, true);
      }
    };

    const handleScrub = (nextT: number) => {
      const clamped = Math.max(0, Math.min(srcDuration, nextT));
      timeRef.current = clamped;
      setTime(clamped);
      renderFrameFnRef.current?.(clamped, true);
    };

    // Wheel zoom centered at pointer in fullscreen mode
    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (!isFullscreen) return;
      e.preventDefault();
      bumpControlsVisibility();

      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = clampZoom(viewZoomRef.current * factor);
      const canvasEl = hasVisual && useGpu ? glCanvasRef.current : canvasRef.current;

      if (canvasEl) {
        const rect = canvasEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
          const worldX = (nx * scaleX) / viewZoomRef.current + viewCenterRef.current.x;
          const worldY = (ny * scaleY) / viewZoomRef.current + viewCenterRef.current.y;
          const nextCX = worldX - (nx * scaleX) / nextZoom;
          const nextCY = worldY - (ny * scaleY) / nextZoom;
          setViewCenter({ x: nextCX, y: nextCY });
        }
      }
      setViewZoom(nextZoom);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isFullscreen || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button, input')) return;
      bumpControlsVisibility();
      dragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origCX: viewCenterRef.current.x,
        origCY: viewCenterRef.current.y,
      };
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (isFullscreen) bumpControlsVisibility();
      if (!dragRef.current.active) return;
      const canvasEl = hasVisual && useGpu ? glCanvasRef.current : canvasRef.current;
      if (!canvasEl) return;
      const rect = canvasEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const worldPerPxX = (2 * scaleX) / (rect.width * viewZoomRef.current);
      const worldPerPxY = (2 * scaleY) / (rect.height * viewZoomRef.current);
      setViewCenter({
        x: dragRef.current.origCX - dx * worldPerPxX,
        y: dragRef.current.origCY + dy * worldPerPxY,
      });
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      setIsDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already lost
      }
    };

    const exportOptions: ExportOptionItem[] = useMemo(() => {
      if (domain === 'audio') {
        return [
          { id: 'wav', label: 'WAV', group: 'Audio', note: 'Lossless 16-bit' },
          { id: 'mp3', label: 'MP3', group: 'Audio', note: '192 kbps' },
          { id: 'csv', label: 'CSV', group: 'Data', note: 'PCM samples' },
        ];
      }
      if (domain === 'curve') {
        return [
          { id: 'svg', label: 'SVG', group: 'Vector', note: 'Path geometry' },
          { id: 'png', label: 'PNG', group: 'Image', note: 'Lossless' },
          { id: 'jpg', label: 'JPG', group: 'Image', note: 'Compressed' },
          { id: 'webp', label: 'WebP', group: 'Image', note: 'Modern raster' },
          { id: 'mp4', label: 'MP4', group: 'Video', note: `${srcFps} fps` },
          { id: 'webm', label: 'WebM', group: 'Video', note: `${srcFps} fps` },
          { id: 'csv', label: 'CSV', group: 'Data', note: 'XY points' },
        ];
      }
      if (domain === 'av') {
        return [
          { id: 'mp4', label: 'MP4', group: 'Video + Audio', note: `GPU · ${srcFps} fps` },
          { id: 'webm', label: 'WebM', group: 'Video + Audio', note: `GPU · ${srcFps} fps` },
          { id: 'png', label: 'PNG', group: 'Image', note: 'GPU frame' },
          { id: 'jpg', label: 'JPG', group: 'Image', note: 'GPU frame' },
          { id: 'webp', label: 'WebP', group: 'Image', note: 'GPU frame' },
          { id: 'svg', label: 'SVG', group: 'Image', note: 'Wrapped SVG' },
          { id: 'wav', label: 'WAV', group: 'Audio', note: 'Lossless 16-bit' },
          { id: 'mp3', label: 'MP3', group: 'Audio', note: '192 kbps' },
        ];
      }
      return [
        { id: 'png', label: 'PNG', group: 'Image', note: 'GPU render' },
        { id: 'jpg', label: 'JPG', group: 'Image', note: 'GPU render' },
        { id: 'webp', label: 'WebP', group: 'Image', note: 'GPU render' },
        { id: 'svg', label: 'SVG', group: 'Image', note: 'Wrapped SVG' },
        { id: 'mp4', label: 'MP4', group: 'Video', note: isStatic ? 'Hold frame' : `GPU · ${srcFps} fps` },
        { id: 'webm', label: 'WebM', group: 'Video', note: isStatic ? 'Hold frame' : `GPU · ${srcFps} fps` },
      ];
    }, [domain, srcFps, isStatic]);

    useEffect(() => {
      onExportOptionsChange?.(exportOptions);
    }, [exportOptions, onExportOptionsChange]);

    // Dedicated offscreen GPU-accelerated export pipeline (never disrupts preview canvas!)
    const handleExportFormat = useCallback(
      async (format: ExportFormatId) => {
        if (!executor) return;
        const base = sanitizeBaseName(programName);
        const filename = `${base}.${format}`;
        const job = exportJobStore.startJob({
          filename,
          format,
          cancellable: format === 'mp4' || format === 'webm' || format === 'mp3',
        });

        let offscreenGpu: WebGl2FieldRenderer | null = null;
        let offscreenCanvas2d: HTMLCanvasElement | null = null;

        const createDedicatedRenderer = (targetW: number, targetH: number): ((t: number) => HTMLCanvasElement | null) => {
          const glsl = glslInfoRef.current;
          if (hasVisual && glsl) {
            const glC = document.createElement('canvas');
            glC.width = targetW;
            glC.height = targetH;
            const gpu = new WebGl2FieldRenderer(glC, true);
            if (gpu.isAvailable()) {
              const linked = gpu.setShader(glsl.fragmentShader, glsl.paramNames);
              if (linked.ok) {
                offscreenGpu = gpu;
                return (t: number) => {
                  gpu.draw({
                    width: targetW,
                    height: targetH,
                    time: isStatic ? 0 : t,
                    fps: srcFps,
                    xOffset: renderConfig.xOffset,
                    yOffset: renderConfig.yOffset,
                    timeOffset: renderConfig.timeOffset,
                    frameOffset: renderConfig.frameOffset,
                    exposure: fbmslProgram?.render.exposure ?? 1.0,
                    gamma: fbmslProgram?.render.gamma ?? 1.0,
                    viewZoom: 1.0,
                    viewCenterX: 0.0,
                    viewCenterY: 0.0,
                    params,
                  });
                  return gpu.getCanvas();
                };
              }
              gpu.dispose();
            }
          }

          // Fallback CPU offscreen canvas (used for curves or when WebGL2 is unavailable)
          const c2d = document.createElement('canvas');
          c2d.width = targetW;
          c2d.height = targetH;
          const ctx = c2d.getContext('2d');
          offscreenCanvas2d = c2d;
          return (t: number) => {
            if (!ctx) return null;
            if (hasVisual) {
              const img = ctx.createImageData(targetW, targetH);
              executor.renderFieldBuffer(targetW, targetH, isStatic ? 0 : t, params, img.data);
              ctx.putImageData(img, 0, 0);
            } else if (domain === 'curve') {
              ctx.fillStyle = readCssVar('--canvas-bg', '#090d14');
              ctx.fillRect(0, 0, targetW, targetH);
              const cx = targetW / 2;
              const cy = targetH / 2;
              const sc = Math.min(targetW, targetH) * 0.42;
              ctx.strokeStyle = readCssVar('--canvas-grid', '#162032');
              ctx.lineWidth = 1;
              for (let g = -4; g <= 4; g++) {
                const off = (g / 4) * sc;
                ctx.beginPath();
                ctx.moveTo(cx + off, 0);
                ctx.lineTo(cx + off, targetH);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, cy + off);
                ctx.lineTo(targetW, cy + off);
                ctx.stroke();
              }
              ctx.strokeStyle = readCssVar('--accent-primary', '#2f81f7');
              ctx.lineWidth = Math.max(1.5, Math.min(targetW, targetH) / 256);
              const pts = executor.renderCurvePoints(720, isStatic ? 0 : t, params);
              ctx.beginPath();
              for (let i = 0; i < pts.length / 2; i++) {
                const px = cx + pts[i * 2] * sc;
                const py = cy - pts[i * 2 + 1] * sc;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.stroke();
            }
            return c2d;
          };
        };

        try {
          if (format === 'png' || format === 'jpg' || format === 'webp') {
            job.update({ status: 'rendering', progress: 35 });
            const renderAt = createDedicatedRenderer(srcWidth, srcHeight);
            const canvas = renderAt(isStatic ? 0 : timeRef.current);
            if (!canvas) throw new Error('Offscreen canvas unavailable.');
            job.update({ status: 'encoding', progress: 72 });
            const res = await encodeRasterFromCanvas(canvas, format);
            job.update({ status: 'saving', progress: 92 });
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'svg') {
            job.update({ status: 'rendering', progress: 45 });
            const res =
              domain === 'curve'
                ? encodeCurveSvg(
                    executor.renderCurvePoints(720, isStatic ? 0 : timeRef.current, params),
                    srcWidth,
                    srcHeight,
                    programName
                  )
                : (() => {
                    const renderAt = createDedicatedRenderer(srcWidth, srcHeight);
                    const c = renderAt(isStatic ? 0 : timeRef.current);
                    if (!c) throw new Error('Offscreen canvas unavailable.');
                    return encodeRasterWrappedSvg(c, programName);
                  })();
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'wav') {
            if (!audioBufferRef.current) throw new Error('Audio buffer unavailable.');
            job.update({ status: 'encoding', progress: 60 });
            const res = encodeWav(audioBufferRef.current, srcSampleRate);
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'mp3') {
            if (!audioBufferRef.current) throw new Error('Audio buffer unavailable.');
            job.update({ status: 'encoding', progress: 5 });
            const res = await encodeMp3(
              audioBufferRef.current,
              srcSampleRate,
              192,
              (pct) => job.update({ status: 'encoding', progress: pct }),
              job.signal
            );
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'csv') {
            job.update({ status: 'encoding', progress: 55 });
            const res =
              domain === 'curve'
                ? encodeCurveCsv(
                    executor.renderCurvePoints(720, isStatic ? 0 : timeRef.current, params)
                  )
                : audioBufferRef.current
                ? encodeAudioCsv(audioBufferRef.current, srcSampleRate)
                : null;
            if (!res) throw new Error('No tabular data available for CSV export.');
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'mp4' || format === 'webm') {
            const evenW = srcWidth % 2 === 0 ? srcWidth : srcWidth + 1;
            const evenH = srcHeight % 2 === 0 ? srcHeight : srcHeight + 1;
            const vidDur = Math.max(0.5, isStatic ? Math.min(2.0, srcDuration) : srcDuration);
            job.update({ status: 'rendering', progress: 2 });
            const renderAt = createDedicatedRenderer(evenW, evenH);
            const res = await exportVideo({
              format,
              width: evenW,
              height: evenH,
              fps: srcFps,
              duration: vidDur,
              audioBuffer: hasAudio ? audioBufferRef.current : null,
              sampleRate: srcSampleRate,
              renderFrameAt: renderAt,
              signal: job.signal,
              onProgress: (pct) => job.update({ status: pct > 88 ? 'encoding' : 'rendering', progress: pct }),
            });
            job.update({ status: 'saving', progress: 99 });
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          }
        } catch (err) {
          job.fail(err);
        } finally {
          if (offscreenGpu) {
            (offscreenGpu as WebGl2FieldRenderer).dispose();
            offscreenGpu = null;
          }
          offscreenCanvas2d = null;
        }
      },
      [
        executor,
        programName,
        hasVisual,
        hasAudio,
        domain,
        isStatic,
        srcWidth,
        srcHeight,
        srcFps,
        srcDuration,
        srcSampleRate,
        renderConfig.xOffset,
        renderConfig.yOffset,
        renderConfig.timeOffset,
        renderConfig.frameOffset,
        fbmslProgram?.render.exposure,
        fbmslProgram?.render.gamma,
        params,
      ]
    );

    useImperativeHandle(
      ref,
      () => ({
        exportFormat: handleExportFormat,
        getExportOptions: () => exportOptions,
      }),
      [handleExportFormat, exportOptions]
    );

    const cssTransformStyle: React.CSSProperties | undefined = useCssZoom
      ? {
          transform: `translate(${(-viewCenter.x * viewZoom * 50) / scaleX}%, ${(viewCenter.y * viewZoom * 50) / scaleY}%) scale(${viewZoom})`,
          transformOrigin: 'center center',
        }
      : undefined;

    const currentFrameNum = Math.floor(time * srcFps) + renderConfig.frameOffset;
    const totalFrames =
      renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
        ? renderConfig.frameCount
        : Math.max(1, Math.round(srcDuration * srcFps));

    const sourceSpecLabel =
      domain === 'audio'
        ? `${srcDuration.toFixed(2)}s · ${srcSampleRate} Hz`
        : isStatic
        ? `${srcWidth}×${srcHeight} · Static`
        : renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
        ? `${srcWidth}×${srcHeight} · ${srcFps} fps · ${renderConfig.frameCount}f`
        : `${srcWidth}×${srcHeight} · ${srcFps} fps`;

    return (
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 flex flex-col'
            : 'flex flex-col h-full min-h-0'
        }
        style={{ backgroundColor: isFullscreen ? '#05070b' : 'var(--bg-viewport)' }}
      >
        {/* Minimal Viewport Header */}
        <div
          className="flex items-center justify-between gap-2 px-3 h-9 border-b shrink-0"
          style={{
            backgroundColor: isFullscreen ? 'rgba(10, 14, 20, 0.88)' : 'var(--bg-panel)',
            borderColor: isFullscreen ? 'rgba(255,255,255,0.08)' : 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2.5 text-xs min-w-0">
            <span
              className="font-medium whitespace-nowrap shrink-0"
              style={{ color: isFullscreen ? '#f1f5f9' : 'var(--text-primary)' }}
            >
              {isFullscreen ? programName : 'Output'}
            </span>
            <span
              className="font-mono-code text-[11px] tabular-nums whitespace-nowrap shrink-0 truncate"
              style={{ color: isFullscreen ? '#94a3b8' : 'var(--text-muted)' }}
              title="Configured in source code (read-only)"
            >
              {sourceSpecLabel}
            </span>
            {domain !== 'audio' && !isStatic && !isFullscreen && (
              <span
                className="font-mono-code text-[11px] tabular-nums whitespace-nowrap shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                t={time.toFixed(2)}s
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasAudio ? (
              <>
                <div className="hidden sm:flex items-center gap-1 mr-0.5">
                  <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="range"
                    aria-label="Playback volume"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="continuum-slider w-14"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleToggleAudio}
                  disabled={!executor}
                  className="flex items-center gap-1 h-6 px-2 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: audioPlaying ? 'rgba(16, 185, 129, 0.18)' : 'var(--bg-surface)',
                    borderColor: audioPlaying ? 'rgba(16, 185, 129, 0.45)' : 'var(--border-strong)',
                    color: audioPlaying ? '#10b981' : isFullscreen ? '#f1f5f9' : 'var(--text-primary)',
                  }}
                >
                  {audioPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {audioPlaying ? 'Stop' : 'Play'}
                </button>
              </>
            ) : !isStatic ? (
              <>
                <button
                  type="button"
                  onClick={onToggleAnimate}
                  className="flex items-center gap-1 h-6 px-2 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: isAnimating ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: isAnimating ? 'var(--accent-primary)' : 'var(--border-strong)',
                    color: isAnimating ? 'var(--accent-primary)' : isFullscreen ? '#f1f5f9' : 'var(--text-primary)',
                  }}
                >
                  {isAnimating ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {isAnimating ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={handleResetTime}
                  title="Reset playback clock to 0.00s"
                  className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Enter fullscreen inspection'}
              aria-label={isFullscreen ? 'Exit fullscreen output' : 'Enter fullscreen output'}
              className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: isFullscreen ? '#f1f5f9' : 'var(--text-secondary)',
              }}
            >
              {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {/* Aspect-Ratio-Preserving Output Stage */}
        <div
          ref={stageRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => isFullscreen && resetView()}
          className={`relative flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden ${
            isFullscreen ? (isDragging ? 'cursor-grabbing select-none' : 'cursor-grab select-none') : ''
          }`}
        >
          {!executor ? (
            <div className="text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              Fix compile diagnostics to synthesize output.
            </div>
          ) : (
            <>
              <canvas
                ref={glCanvasRef}
                style={{
                  aspectRatio: `${srcWidth} / ${srcHeight}`,
                  borderColor: isFullscreen ? 'rgba(255,255,255,0.12)' : 'var(--border-subtle)',
                  backgroundColor: 'var(--canvas-bg)',
                  ...cssTransformStyle,
                }}
                className={
                  hasVisual && useGpu
                    ? 'max-w-full max-h-full w-auto h-auto rounded border object-contain'
                    : 'hidden'
                }
              />
              <canvas
                ref={canvasRef}
                style={{
                  aspectRatio: domain === 'audio' ? '16 / 9' : `${srcWidth} / ${srcHeight}`,
                  borderColor: isFullscreen ? 'rgba(255,255,255,0.12)' : 'var(--border-subtle)',
                  backgroundColor: 'var(--canvas-bg)',
                  ...cssTransformStyle,
                }}
                className={
                  hasVisual && useGpu
                    ? 'hidden'
                    : 'max-w-full max-h-full w-auto h-auto rounded border object-contain'
                }
              />
            </>
          )}

          {/* Fullscreen Auto-Hiding Floating Scrim Control Bar */}
          {isFullscreen && executor && (
            <div
              onMouseEnter={() => {
                setControlsVisible(true);
                if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
              }}
              className={`absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap items-center gap-3 px-3.5 py-2 rounded-lg border backdrop-blur-md transition-opacity duration-200 max-w-[calc(100vw-2rem)] ${
                controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              style={{
                backgroundColor: 'rgba(10, 14, 22, 0.86)',
                borderColor: 'rgba(255, 255, 255, 0.14)',
                color: '#e2e8f0',
              }}
            >
              {/* Play/Pause & Reset */}
              {!isStatic && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => (hasAudio ? handleToggleAudio() : onToggleAnimate())}
                    aria-label={isActivelyPlaying ? 'Pause' : 'Play'}
                    className="flex items-center justify-center w-7 h-7 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    {isActivelyPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetTime}
                    title="Reset time"
                    className="flex items-center justify-center w-7 h-7 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Timeline Scrubber */}
              {!isStatic && (
                <div className="flex items-center gap-2 min-w-[190px] sm:min-w-[260px]">
                  <input
                    type="range"
                    aria-label="Timeline scrubber"
                    min={0}
                    max={srcDuration}
                    step={Math.max(0.001, 1 / srcFps)}
                    value={Math.min(srcDuration, time)}
                    onMouseDown={() => setIsScrubbing(true)}
                    onMouseUp={() => setIsScrubbing(false)}
                    onTouchStart={() => setIsScrubbing(true)}
                    onTouchEnd={() => setIsScrubbing(false)}
                    onChange={(e) => handleScrub(Number(e.target.value))}
                    className="continuum-slider flex-1"
                  />
                  <span className="font-mono-code text-[11px] tabular-nums text-slate-300 whitespace-nowrap">
                    {time.toFixed(2)}s · f{currentFrameNum}/{totalFrames}
                  </span>
                </div>
              )}

              {/* Divider */}
              {!isStatic && <div className="h-5 w-px bg-white/15 hidden sm:block" />}

              {/* Zoom & Pan Controls */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewZoom((z) => clampZoom(z / 1.25))}
                  title="Zoom out"
                  aria-label="Zoom out"
                  className="flex items-center justify-center w-7 h-7 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono-code text-[11px] tabular-nums w-12 text-center text-slate-200">
                  {Math.round(viewZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setViewZoom((z) => clampZoom(z * 1.25))}
                  title="Zoom in"
                  aria-label="Zoom in"
                  className="flex items-center justify-center w-7 h-7 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetView}
                  title="Reset zoom and pan (0)"
                  className="h-7 px-2 rounded bg-white/10 hover:bg-white/20 text-[11px] font-medium cursor-pointer"
                >
                  Fit
                </button>
                <span className="hidden md:inline text-[10px] font-mono-code text-slate-400 pl-1">
                  {useGpuZoom ? 'GPU Crisp' : 'Video Pan'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);

MediaViewport.displayName = 'MediaViewport';
