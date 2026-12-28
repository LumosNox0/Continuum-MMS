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
  Activity,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  Sliders,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CompiledExecutor,
  CurveStroke,
  FbmslProgram,
  GlslPassSpec,
  MediaDomain,
  analyzeDeterminismAndCost,
  applySeamCrossfade,
  compileFbmslToGlsl,
  isFbmslProgramStatic,
  programUsesStereoPost,
  splitThreeBands,
} from '@languages';
import {
  AudioMetrics,
  CurveMetrics,
  FieldMetrics,
  analyzeAudioBuffer,
  analyzeCurvePoints,
  analyzeFieldPixels,
  computeAudioBands,
} from '../engine/mediaAnalysis';
import { audioEngine } from '../engine/audioEngine';
import { ContinuumStreamEngine, audioStreamEngine } from '../engine/audioStream';
import {
  ExportFormatId,
  ExportResolutionOverride,
  RenderExportSettings,
  clampRenderRange,
  computeExportDimensions,
  encodeAudioCsv,
  encodeCurveCsv,
  encodeCurveStrokesSvg,
  encodeCurveSvg,
  encodeGlslFile,
  encodeMp3,
  encodeRasterFromCanvas,
  encodeRasterWrappedSvg,
  encodeWav,
  exportAnimatedGif,
  exportSpriteSheet,
  exportVideo,
  resampleLinear,
  sanitizeBaseName,
  yieldMacrotask,
  yieldToUi,
} from '../engine/mediaExport';
import { WebGl2FieldRenderer } from '../engine/gpuRenderer';
import {
  AUDIO_SCOPE_WIDTH,
  AUDIO_STFT_COLS,
  AUDIO_STFT_ROWS,
  buildAudioEnvelopeRow,
  buildAudioStftTexture,
  computeLogSpectrumDb,
  drawStftSpectrogram,
  updateAudioLiveRow,
} from '../engine/audioSpectrum';
import {
  AUDIO_VIDEO_DEFAULT_HEIGHT,
  AUDIO_VIDEO_DEFAULT_WIDTH,
  AudioPreviewSnapshot,
  AudioVideoBackdropCache,
  MAX_AUDIO_VIDEO_DURATION_SEC,
  createAudioVisualDefaultsFromPreview,
  renderAudioVideoFrame,
} from '../engine/audioVideoVisuals';
import type { GlslKernelTextureSpec } from '@languages/core/glslPostCompiler';
import { exportJobStore } from '../engine/exportJobs';
import {
  DEFAULT_POST_FX,
  PostFxSettings,
  applyPostFxToCanvas,
  buildCssFilterForPostFx,
  isPostFxActive,
} from '../engine/postFx';
import { platform } from '../platform';
import { ExportOptionItem } from './FileExportMenu';
import { getResolvedCssVar } from '../platform/preferences';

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

function drawColoredStrokes2d(
  ctx: CanvasRenderingContext2D,
  strokes: CurveStroke[],
  w: number,
  h: number,
  fallbackColor: string
): Float32Array {
  const cx = w / 2;
  const cy = h / 2;
  const scale = Math.min(w, h) * 0.42;
  const baseLineW = Math.max(1.5, Math.min(w, h) / 256);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let totalPts = 0;
  for (const s of strokes) totalPts += Math.floor(s.points.length / 2);
  const flat = new Float32Array(totalPts * 2);
  let writeIdx = 0;

  const toRgb = (r: number, g: number, b: number) =>
    `rgb(${Math.max(0, Math.min(255, Math.round(r * 255)))},${Math.max(0, Math.min(255, Math.round(g * 255)))},${Math.max(0, Math.min(255, Math.round(b * 255)))})`;

  for (const stroke of strokes) {
    const pts = stroke.points;
    const count = Math.floor(pts.length / 2);
    for (let i = 0; i < count; i++) {
      flat[writeIdx++] = pts[i * 2];
      flat[writeIdx++] = pts[i * 2 + 1];
    }
    if (count < 2) continue;

    ctx.lineWidth = stroke.width && stroke.width > 0 ? stroke.width * (baseLineW / 1.5) : baseLineW;
    if (stroke.pointColors && stroke.pointColors.length >= count * 3) {
      let curCol = toRgb(stroke.pointColors[0], stroke.pointColors[1], stroke.pointColors[2]);
      ctx.strokeStyle = curCol;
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
        const segCol = toRgb(
          stroke.pointColors[i * 3],
          stroke.pointColors[i * 3 + 1],
          stroke.pointColors[i * 3 + 2]
        );
        if (segCol !== curCol) {
          if (started) {
            ctx.stroke();
            ctx.beginPath();
          }
          curCol = segCol;
          ctx.strokeStyle = curCol;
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
      ctx.strokeStyle = stroke.color ? toRgb(stroke.color[0], stroke.color[1], stroke.color[2]) : fallbackColor;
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
  return flat;
}

export interface MediaViewportHandle {
  exportFormat: (
    format: ExportFormatId,
    override?: ExportResolutionOverride | RenderExportSettings
  ) => Promise<void>;
  getExportOptions: () => ExportOptionItem[];
  togglePlay: () => void;
  resetTime: () => void;
  stepFrame: (delta: number) => void;
  toggleBake: () => void;
  toggleCompareSnapshot: () => void;
  toggleSpectrum: () => void;
  getAudioPreviewSnapshot: () => AudioPreviewSnapshot | null;
}

interface MediaViewportProps {
  executor: CompiledExecutor | null;
  fbmslProgram?: FbmslProgram | null;
  domain: MediaDomain;
  programName: string;
  renderConfig: SourceRenderConfig;
  params: Record<string, number>;
  isAnimating: boolean;
  isLoadingCompiler?: boolean;
  isCompiling?: boolean;
  loadingLabel?: string;
  suspended?: boolean;
  inspectAnalysisActive?: boolean;
  themeKey?: string;
  onToggleAnimate: () => void;
  onFieldMetrics: (m: FieldMetrics | null) => void;
  onAudioMetrics: (m: AudioMetrics | null) => void;
  onCurveMetrics: (m: CurveMetrics | null) => void;
  onBackendChange?: (backend: string) => void;
  onExportOptionsChange?: (opts: ExportOptionItem[]) => void;
  onGlslSourceChange?: (source: string | null) => void;
  onTimeChange?: (normT: number) => void;
  fullscreenSidebarContent?: React.ReactNode;
  fullscreenSidebarAware?: boolean;
  fullscreenSidebarWidth?: number;
  onFullscreenSidebarWidthChange?: (width: number) => void;
  onToggleFullscreenSidebarAware?: () => void;
}

function readCssVar(name: string, fallback: string): string {
  return getResolvedCssVar(name, fallback);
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
      isLoadingCompiler = false,
      isCompiling = false,
      loadingLabel,
      suspended = false,
      inspectAnalysisActive = false,
      themeKey,
      onToggleAnimate,
      onFieldMetrics,
      onAudioMetrics,
      onCurveMetrics,
      onBackendChange,
      onExportOptionsChange,
      onGlslSourceChange,
      onTimeChange,
      fullscreenSidebarContent,
      fullscreenSidebarAware = true,
      fullscreenSidebarWidth,
      onFullscreenSidebarWidthChange,
      onToggleFullscreenSidebarAware,
    },
    ref
  ) => {
    const glCanvasRef = useRef<HTMLCanvasElement>(null);
    const glCanvasAttachedRef = useRef<HTMLCanvasElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const compareCanvasRef = useRef<HTMLCanvasElement>(null);
    const spectrumCanvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const gpuRef = useRef<WebGl2FieldRenderer | null>(null);
    const gpuReadyRef = useRef<boolean>(false);
    const glslInfoRef = useRef<{
      fragmentShader: string;
      paramNames: string[];
      usesFeedback: boolean;
      usesPointer: boolean;
      usesAudioScope?: boolean;
      usesMultiPass: boolean;
      dryPassIndex?: number;
      asciiAtlases?: Array<{ id: number; rampKey: string; glyphCount: number; width: number; height: number; data: Uint8Array }>;
      kernelTextures?: GlslKernelTextureSpec[];
      passes?: GlslPassSpec[];
      stateNames?: string[];
    } | null>(null);
    const usesFeedbackRef = useRef<boolean>(false);
    const readbackBufRef = useRef<Uint8ClampedArray | null>(null);
    const audioBufferRef = useRef<Float32Array | null>(null);
    const audioWetBufferRef = useRef<Float32Array | null>(null);
    const audioDryBufferRef = useRef<Float32Array | null>(null);
    const audioWetLeftRef = useRef<Float32Array | null>(null);
    const audioWetRightRef = useRef<Float32Array | null>(null);
    const audioDryLeftRef = useRef<Float32Array | null>(null);
    const audioDryRightRef = useRef<Float32Array | null>(null);
    const audioActiveLeftRef = useRef<Float32Array | null>(null);
    const audioActiveRightRef = useRef<Float32Array | null>(null);
    const audioKeyRef = useRef<string>('');
    const audioExecRef = useRef<CompiledExecutor | null>(null);
    const audioScopeDataRef = useRef<Float32Array>(new Float32Array(AUDIO_SCOPE_WIDTH * 2 * 4));
    const audioScopeKeyRef = useRef<string>('');
    const audioStftDataRef = useRef<{ key: string; rgba: Uint8Array } | null>(null);
    const [audioSynthProgress, setAudioSynthProgress] = useState<number | null>(null);
    const spectrumBinsRef = useRef<Float32Array>(new Float32Array(48));
    const staticFrameKeyRef = useRef<string>('');
    const staticProgramRef = useRef<CompiledExecutor | null>(null);
    const renderFrameFnRef = useRef<((t: number, forceMetrics?: boolean) => void) | null>(null);
    const inspectAnalysisRef = useRef<boolean>(inspectAnalysisActive);
    inspectAnalysisRef.current = inspectAnalysisActive;
    const timeRef = useRef<number>(0);
    const lastMetricsAtRef = useRef<number>(0);
    const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Bounded LRU RAM frame cache for instant scrubbing across rendered animations
    const MAX_FRAME_CACHE_BYTES = 192 * 1024 * 1024;
    const MAX_FRAME_CACHE_COUNT = 360;
    type CachedFrame = { canvas: HTMLCanvasElement; bytes: number; points?: Float32Array };
    const frameCacheRef = useRef<Map<number, CachedFrame>>(new Map());
    const frameCacheKeyRef = useRef<string>('');
    const frameCacheExecRef = useRef<CompiledExecutor | null>(null);
    const frameCacheBytesRef = useRef<number>(0);
    const audioBgCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
    const showingCachedGpuRef = useRef<boolean>(false);
    const cacheBarRef = useRef<HTMLDivElement>(null);
    const fullscreenCacheBarRef = useRef<HTMLDivElement>(null);
    const cacheReadoutRef = useRef<HTMLSpanElement>(null);
    const fullscreenCacheReadoutRef = useRef<HTMLSpanElement>(null);
    const scrubberInputRef = useRef<HTMLInputElement>(null);
    const fullscreenScrubberInputRef = useRef<HTMLInputElement>(null);
    const isScrubbingRef = useRef<boolean>(false);
    const wasPlayingBeforeScrubRef = useRef<boolean>(false);
    const rafAccRef = useRef<number>(0);
    const rafLastRef = useRef<number>(0);
    const bakeCancelRef = useRef<boolean>(false);
    const compareSnapshotRef = useRef<HTMLCanvasElement | null>(null);
    const compareDragRef = useRef<boolean>(false);

    const [useGpu, setUseGpu] = useState<boolean>(false);
    const [time, setTime] = useState<number>(0);
    const [audioPlaying, setAudioPlaying] = useState<boolean>(false);
    const [volume, setVolume] = useState<number>(0.65);
    const [playbackRate, setPlaybackRate] = useState<number>(1);
    const [loopEnabled, setLoopEnabled] = useState<boolean>(true);
    const [loopRange, setLoopRange] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
    const [isBaking, setIsBaking] = useState<boolean>(false);
    const [bakePct, setBakePct] = useState<number>(0);
    const [compareActive, setCompareActive] = useState<boolean>(false);
    const [compareSplit, setCompareSplit] = useState<number>(0.5);
    const [showSpectrum, setShowSpectrum] = useState<boolean>(false);
    const [avViewMode, setAvViewMode] = useState<'visual' | 'audio'>('visual');
    const [fxOpen, setFxOpen] = useState<boolean>(false);
    const [postFx, setPostFx] = useState<PostFxSettings>(DEFAULT_POST_FX);
    const [ppEnabled, setPpEnabled] = useState<boolean>(true);
    const [seamCrossfade, setSeamCrossfade] = useState<boolean>(false);
    const [streamMode, setStreamMode] = useState<boolean>(false);
    const [stemsMenuOpen, setStemsMenuOpen] = useState<boolean>(false);
    const [isStereoOutput, setIsStereoOutput] = useState<boolean>(false);
    const [userAudioVersion, setUserAudioVersion] = useState<number>(0);
    const stemsMenuRef = useRef<HTMLDivElement>(null);
    const streamSupported = useMemo(() => ContinuumStreamEngine.isSupported(), []);
    const [userImageName, setUserImageName] = useState<string | null>(null);
    const [userAudioName, setUserAudioName] = useState<string | null>(null);
    const [micActive, setMicActive] = useState<boolean>(false);
    const [micError, setMicError] = useState<string | null>(null);
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
    const [fsSidebarOpen, setFsSidebarOpen] = useState<boolean>(false);
    const [fsSidebarWidth, setFsSidebarWidth] = useState<number>(fullscreenSidebarWidth ?? 360);
    const [isResizingFsSidebar, setIsResizingFsSidebar] = useState<boolean>(false);
    useEffect(() => {
      if (typeof fullscreenSidebarWidth === 'number' && !isResizingFsSidebar) {
        setFsSidebarWidth(Math.max(260, Math.min(620, Math.round(fullscreenSidebarWidth))));
      }
    }, [fullscreenSidebarWidth, isResizingFsSidebar]);
    const [hidden, setHidden] = useState<boolean>(() => platform.lifecycle.isHidden());
    const [controlsVisible, setControlsVisible] = useState<boolean>(true);

    const imgInputRef = useRef<HTMLInputElement>(null);
    const audioInputRef = useRef<HTMLInputElement>(null);
    const userImageElRef = useRef<HTMLImageElement | null>(null);
    const userAudioBufRef = useRef<Float32Array | null>(null);
    const userAudioSrRef = useRef<number>(44100);
    const micCtxRef = useRef<AudioContext | null>(null);
    const micAnalyserRef = useRef<AnalyserNode | null>(null);
    const micFreqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
    const micStreamRef = useRef<MediaStream | null>(null);
    const pointerRef = useRef<{
      mx: number;
      my: number;
      md: number;
      mvx: number;
      mvy: number;
      clickX: number;
      clickY: number;
      clickAtMs: number;
      downAtMs: number;
      lastMoveMs: number;
      wheel: number;
      keyNum: number;
    }>({
      mx: 0,
      my: 0,
      md: 0,
      mvx: 0,
      mvy: 0,
      clickX: 0,
      clickY: 0,
      clickAtMs: -1,
      downAtMs: -1,
      lastMoveMs: 0,
      wheel: 0,
      keyNum: -1,
    });
    const pulseRafRef = useRef<number>(0);
    const postFxRef = useRef<PostFxSettings>(DEFAULT_POST_FX);
    postFxRef.current = postFx;
    const ppEnabledRef = useRef<boolean>(true);
    ppEnabledRef.current = ppEnabled;
    const exportingRef = useRef<boolean>(false);
    const onTimeChangeRef = useRef(onTimeChange);
    onTimeChangeRef.current = onTimeChange;
    const lastTimeNotifyRef = useRef<number>(0);

    const playbackRateRef = useRef<number>(1);
    playbackRateRef.current = playbackRate;
    const loopEnabledRef = useRef<boolean>(true);
    loopEnabledRef.current = loopEnabled;
    const loopRangeRef = useRef<{ a: number | null; b: number | null }>({ a: null, b: null });
    loopRangeRef.current = loopRange;
    const showSpectrumRef = useRef<boolean>(false);
    showSpectrumRef.current = showSpectrum;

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
    const hasAudio = domain === 'audio' || domain === 'av' || Boolean(domain === 'curve' && executor?.hasAudio);
    const effectiveAudioView = domain === 'audio' || (domain === 'av' && avViewMode === 'audio');
    const effectiveHasVisual = hasVisual && !effectiveAudioView;
    const isStatic = useMemo(
      () => (fbmslProgram ? isFbmslProgramStatic(fbmslProgram) : false),
      [fbmslProgram]
    );

    const isActivelyPlaying =
      !isStatic &&
      !suspended &&
      !hidden &&
      (hasAudio ? audioPlaying : isAnimating);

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
          : hasAudio
          ? 'Canvas 2D Vector + Audio'
          : 'Canvas 2D Vector';
      onBackendChange?.(label);
    }, [domain, hasVisual, hasAudio, useGpu, onBackendChange]);

    const loopDuration =
      renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
        ? Math.max(1 / srcFps, renderConfig.frameCount / srcFps)
        : Math.max(0.1, srcDuration);
    const totalFramesDisplay =
      renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
        ? Math.max(1, renderConfig.frameCount)
        : Math.max(1, Math.round(loopDuration * srcFps));

    const syncScrubberUi = useCallback(
      (t: number) => {
        const clamped = Math.max(0, Math.min(loopDuration, Number.isFinite(t) ? t : 0));
        if (!isScrubbingRef.current) {
          if (scrubberInputRef.current) scrubberInputRef.current.value = clamped.toFixed(4);
          if (fullscreenScrubberInputRef.current) fullscreenScrubberInputRef.current.value = clamped.toFixed(4);
        }
        const frameNum = Math.min(
          totalFramesDisplay - 1,
          Math.max(0, Math.floor(clamped * srcFps))
        ) + renderConfig.frameOffset;
        if (cacheReadoutRef.current) {
          cacheReadoutRef.current.textContent =
            domain === 'audio'
              ? `${clamped.toFixed(2)}s / ${loopDuration.toFixed(2)}s`
              : `${clamped.toFixed(2)}s / ${loopDuration.toFixed(2)}s · f${frameNum}/${totalFramesDisplay}`;
        }
        if (fullscreenCacheReadoutRef.current) {
          fullscreenCacheReadoutRef.current.textContent = `${clamped.toFixed(2)}s · f${frameNum}/${totalFramesDisplay}`;
        }
      },
      [domain, loopDuration, renderConfig.frameOffset, srcFps, totalFramesDisplay]
    );

    useEffect(() => {
      syncScrubberUi(timeRef.current);
    }, [isFullscreen, isStatic, executor, syncScrubberUi]);

    const clearFrameCache = useCallback(() => {
      for (const entry of frameCacheRef.current.values()) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
      }
      frameCacheRef.current.clear();
      frameCacheBytesRef.current = 0;
      showingCachedGpuRef.current = false;
      if (cacheBarRef.current) cacheBarRef.current.style.width = '0%';
      if (fullscreenCacheBarRef.current) fullscreenCacheBarRef.current.style.width = '0%';
    }, []);

    useEffect(() => {
      return () => {
        bakeCancelRef.current = true;
        audioEngine.stop();
        clearFrameCache();
        if (audioBgCacheRef.current) {
          audioBgCacheRef.current.canvas.width = 0;
          audioBgCacheRef.current.canvas.height = 0;
          audioBgCacheRef.current = null;
        }
        if (compareSnapshotRef.current) {
          compareSnapshotRef.current.width = 0;
          compareSnapshotRef.current.height = 0;
          compareSnapshotRef.current = null;
        }
        gpuRef.current?.dispose();
        gpuRef.current = null;
        glCanvasAttachedRef.current = null;
        if (micStreamRef.current) {
          micStreamRef.current.getTracks().forEach((tr) => tr.stop());
          micStreamRef.current = null;
        }
        if (micCtxRef.current) {
          void micCtxRef.current.close().catch(() => {});
          micCtxRef.current = null;
        }
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        if (pulseRafRef.current) cancelAnimationFrame(pulseRafRef.current);
      };
    }, [clearFrameCache]);

    // Compile visual field shader for WebGL2 GPU acceleration (backed by LRU shader cache)
    useEffect(() => {
      if (!hasVisual || !fbmslProgram || !executor) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        usesFeedbackRef.current = false;
        onGlslSourceChange?.(null);
        setUseGpu(false);
        return;
      }
      const glCanvas = glCanvasRef.current;
      if (!glCanvas) {
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        usesFeedbackRef.current = false;
        onGlslSourceChange?.(null);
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
        console.warn('[WebGL2] Context or vertex shader unavailable — using CPU 2D fallback.');
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        usesFeedbackRef.current = false;
        onGlslSourceChange?.(null);
        setUseGpu(false);
        return;
      }
      const compiled = compileFbmslToGlsl(fbmslProgram);
      if (!compiled.success || !compiled.fragmentShader) {
        console.warn('[WebGL2] GLSL compile failed — using CPU 2D fallback:', compiled.error);
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        usesFeedbackRef.current = false;
        onGlslSourceChange?.(null);
        setUseGpu(false);
        return;
      }
      onGlslSourceChange?.(compiled.fragmentShader);
      const isMultiPass = Boolean(compiled.usesMultiPass && compiled.passes && compiled.passes.length > 0);
      const fbFlag = Boolean(compiled.usesFeedback || isMultiPass);
      const stateNames = compiled.stateNames ?? [];
      const linkRes = isMultiPass && compiled.passes
        ? gpu.setPasses(compiled.passes, compiled.dryPassIndex ?? -1, compiled.asciiAtlases, compiled.kernelTextures, stateNames)
        : gpu.setShader(compiled.fragmentShader, compiled.paramNames, fbFlag, stateNames);
      if (!linkRes.ok) {
        console.warn('[WebGL2] Shader link failed — using CPU 2D fallback:', linkRes.error);
        gpuReadyRef.current = false;
        glslInfoRef.current = null;
        usesFeedbackRef.current = false;
        setUseGpu(false);
        return;
      }
      if (userImageElRef.current) {
        gpu.setUserImage(userImageElRef.current);
      }
      usesFeedbackRef.current = fbFlag;
      glslInfoRef.current = {
        fragmentShader: compiled.fragmentShader,
        paramNames: compiled.paramNames,
        usesFeedback: fbFlag,
        usesPointer: Boolean(compiled.usesPointer),
        usesAudioScope: Boolean(compiled.usesAudioScope),
        usesMultiPass: isMultiPass,
        dryPassIndex: compiled.dryPassIndex,
        asciiAtlases: compiled.asciiAtlases,
        kernelTextures: compiled.kernelTextures,
        passes: compiled.passes,
        stateNames,
      };
      audioScopeKeyRef.current = '';
      gpuReadyRef.current = true;
      setUseGpu(true);
    }, [hasVisual, fbmslProgram, executor, onGlslSourceChange]);

    // Clean user image / audio / mic handlers
    const handleImageUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        userImageElRef.current = img;
        gpuRef.current?.setUserImage(img);
        setUserImageName(file.name);
        staticFrameKeyRef.current = '';
        renderFrameFnRef.current?.(timeRef.current, true);
        URL.revokeObjectURL(url);
      };
      img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
    }, []);

    const handleClearUserImage = useCallback(() => {
      userImageElRef.current = null;
      gpuRef.current?.setUserImage(null);
      setUserImageName(null);
      staticFrameKeyRef.current = '';
      renderFrameFnRef.current?.(timeRef.current, true);
    }, []);

    const handleAudioTrackUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const arr = await file.arrayBuffer();
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const decoded = await ctx.decodeAudioData(arr);
        const mono = new Float32Array(decoded.length);
        const ch0 = decoded.getChannelData(0);
        const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;
        for (let i = 0; i < decoded.length; i++) {
          mono[i] = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
        }
        userAudioBufRef.current = mono;
        userAudioSrRef.current = decoded.sampleRate;
        executor?.setUserAudioSample?.(mono, decoded.sampleRate);
        setUserAudioName(file.name);
        setUserAudioVersion((v) => v + 1);
        void ctx.close().catch(() => {});
      } catch {
        setUserAudioName(null);
      }
    }, [executor]);

    const handleClearUserAudio = useCallback(() => {
      userAudioBufRef.current = null;
      executor?.setUserAudioSample?.(null, 44100);
      setUserAudioName(null);
      setUserAudioVersion((v) => v + 1);
    }, [executor]);

    const handleToggleMic = useCallback(async () => {
      setMicError(null);
      if (micActive) {
        if (micStreamRef.current) {
          micStreamRef.current.getTracks().forEach((tr) => tr.stop());
          micStreamRef.current = null;
        }
        if (micCtxRef.current) {
          void micCtxRef.current.close().catch(() => {});
          micCtxRef.current = null;
        }
        micAnalyserRef.current = null;
        setMicActive(false);
        return;
      }
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setMicError('Mic unavailable in this browser');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        src.connect(analyser);
        micStreamRef.current = stream;
        micCtxRef.current = ctx;
        micAnalyserRef.current = analyser;
        micFreqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        setMicActive(true);
      } catch {
        setMicError('Mic permission denied');
        setMicActive(false);
      }
    }, [micActive]);

    const resetView = useCallback(() => {
      setViewZoom(1);
      setViewCenter({ x: 0, y: 0 });
    }, []);

    // Reset zoom/pan cleanly when changing programs or leaving fullscreen
    useEffect(() => {
      resetView();
      if (!isFullscreen) {
        setIsResizingFsSidebar(false);
      }
    }, [fbmslProgram?.name, isFullscreen, resetView]);

    const startFsSidebarResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = fsSidebarWidth;
      let latestW = startW;
      setIsResizingFsSidebar(true);
      const onMove = (ev: PointerEvent) => {
        const maxW = Math.max(300, Math.min(620, Math.floor(window.innerWidth * 0.6)));
        latestW = Math.max(260, Math.min(maxW, startW + (startX - ev.clientX)));
        setFsSidebarWidth(latestW);
      };
      const onUp = () => {
        setIsResizingFsSidebar(false);
        onFullscreenSidebarWidthChange?.(latestW);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }, [fsSidebarWidth, onFullscreenSidebarWidthChange]);

    const bumpControlsVisibility = useCallback(() => {
      setControlsVisible(true);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (isFullscreen && isActivelyPlaying && !isScrubbingRef.current) {
        idleTimerRef.current = setTimeout(() => {
          setControlsVisible(false);
        }, 2400);
      }
    }, [isFullscreen, isActivelyPlaying]);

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
    }, [isFullscreen, isActivelyPlaying, isStatic, hasAudio, bumpControlsVisibility, resetView]);

    useEffect(() => {
      if ((!hasAudio || suspended || hidden) && audioPlaying) {
        audioEngine.stop();
        audioStreamEngine.stop();
        setAudioPlaying(false);
      }
    }, [hasAudio, suspended, hidden, audioPlaying]);

    useEffect(() => {
      if (!stemsMenuOpen) return;
      const onDown = (e: MouseEvent) => {
        if (stemsMenuRef.current && !stemsMenuRef.current.contains(e.target as Node)) {
          setStemsMenuOpen(false);
        }
      };
      window.addEventListener('mousedown', onDown);
      return () => window.removeEventListener('mousedown', onDown);
    }, [stemsMenuOpen]);

    // Sync loaded user WAV/MP3 sample buffer whenever executor swaps
    useEffect(() => {
      if (executor && typeof executor.setUserAudioSample === 'function') {
        executor.setUserAudioSample(userAudioBufRef.current, userAudioSrRef.current);
      }
    }, [executor]);

    const audioVerifierInfo = useMemo(() => {
      if (!fbmslProgram || !hasAudio) return null;
      try {
        const rep = analyzeDeterminismAndCost(fbmslProgram);
        const unwrappedDelay = rep.findings.some((d) => d.code === 'VERIFY_POST_DELAY_UNWRAPPED');
        return { loopInfo: rep.audioLoopInfo, unwrappedDelay };
      } catch {
        return null;
      }
    }, [fbmslProgram, hasAudio]);

    const activeBpm = useMemo(() => {
      const pBpm = typeof params.bpm === 'number' && Number.isFinite(params.bpm)
        ? params.bpm
        : typeof params.tempo === 'number' && Number.isFinite(params.tempo)
        ? params.tempo
        : audioVerifierInfo?.loopInfo?.bpm ?? null;
      return pBpm && pBpm >= 30 && pBpm <= 320 ? pBpm : null;
    }, [params.bpm, params.tempo, audioVerifierInfo]);

    const beatRuler = useMemo(() => {
      if (!hasAudio || !activeBpm || loopDuration <= 0) return null;
      const beatSec = 60 / activeBpm;
      const totalBeats = loopDuration / beatSec;
      if (totalBeats < 1 || totalBeats > 256) return null;
      const barSec = beatSec * 4;
      const totalBars = Math.ceil(loopDuration / barSec);
      const bars: Array<{ bar: number; pct: number }> = [];
      for (let b = 0; b < totalBars; b++) {
        const t = b * barSec;
        if (t <= loopDuration + 1e-4) {
          bars.push({ bar: b + 1, pct: (t / loopDuration) * 100 });
        }
      }
      const beats: number[] = [];
      if (totalBeats <= 64) {
        const wholeBeats = Math.floor(totalBeats + 1e-4);
        for (let i = 1; i <= wholeBeats; i++) {
          if (i % 4 !== 0) {
            const pct = ((i * beatSec) / loopDuration) * 100;
            if (pct < 99.5) beats.push(pct);
          }
        }
      }
      return { bpm: activeBpm, bars, beats, barCountExact: totalBeats / 4 };
    }, [hasAudio, activeBpm, loopDuration]);

    const prevProgramKeyRef = useRef<string>(`${domain}:${programName}`);
    useEffect(() => {
      const nextKey = `${domain}:${programName}`;
      if (prevProgramKeyRef.current !== nextKey) {
        prevProgramKeyRef.current = nextKey;
        bakeCancelRef.current = true;
        setIsBaking(false);
        setBakePct(0);
        setLoopRange({ a: null, b: null });
        setStemsMenuOpen(false);
        if (compareSnapshotRef.current) {
          compareSnapshotRef.current.width = 0;
          compareSnapshotRef.current.height = 0;
          compareSnapshotRef.current = null;
        }
        setCompareActive(false);
        setAvViewMode('visual');
        pointerRef.current.clickAtMs = -1;
        pointerRef.current.downAtMs = -1;
        pointerRef.current.md = 0;
        pointerRef.current.mvx = 0;
        pointerRef.current.mvy = 0;
        pointerRef.current.wheel = 0;
        pointerRef.current.keyNum = -1;
        audioScopeKeyRef.current = '';
        if (audioPlaying) {
          audioEngine.stop();
          audioStreamEngine.stop();
          setAudioPlaying(false);
        }
        timeRef.current = 0;
        setTime(0);
        gpuRef.current?.resetFeedback();
      }
    }, [domain, programName, audioPlaying]);

    useEffect(() => {
      audioEngine.setVolume(volume);
      audioStreamEngine.setVolume(volume);
    }, [volume]);

    useEffect(() => {
      if (streamMode && audioPlaying && audioStreamEngine.isPlaying()) {
        audioStreamEngine.updateParams(params);
      }
    }, [streamMode, audioPlaying, params]);

    useEffect(() => {
      audioEngine.setPlaybackRate(playbackRate);
    }, [playbackRate]);

    // Pre-compute audio buffer cooperatively in time-sliced chunks so heavy audio/AV files never freeze the UI
    useEffect(() => {
      if (!executor || !hasAudio) {
        audioBufferRef.current = null;
        audioWetBufferRef.current = null;
        audioDryBufferRef.current = null;
        audioWetLeftRef.current = null;
        audioWetRightRef.current = null;
        audioDryLeftRef.current = null;
        audioDryRightRef.current = null;
        audioActiveLeftRef.current = null;
        audioActiveRightRef.current = null;
        audioKeyRef.current = '';
        audioExecRef.current = null;
        audioScopeKeyRef.current = '';
        audioStftDataRef.current = null;
        setIsStereoOutput(false);
        setAudioSynthProgress(null);
        return;
      }
      const nextKey = `${programName}:${srcDuration}:${srcSampleRate}:${userAudioVersion}:${JSON.stringify(params)}`;
      const needsRender =
        audioExecRef.current !== executor ||
        audioKeyRef.current !== nextKey ||
        !audioWetBufferRef.current;

      const applyActiveBuffer = () => {
        const rawMono = ppEnabled ? audioWetBufferRef.current : audioDryBufferRef.current;
        const rawL = ppEnabled ? audioWetLeftRef.current : audioDryLeftRef.current;
        const rawR = ppEnabled ? audioWetRightRef.current : audioDryRightRef.current;
        const useXf = seamCrossfade && srcSampleRate > 0;
        const activeMono = rawMono ? (useXf ? applySeamCrossfade(rawMono, srcSampleRate, 20) : rawMono) : null;
        const activeL = rawL && rawR ? (useXf ? applySeamCrossfade(rawL, srcSampleRate, 20) : rawL) : null;
        const activeR = rawL && rawR ? (useXf ? applySeamCrossfade(rawR, srcSampleRate, 20) : rawR) : null;
        audioBufferRef.current = activeMono;
        audioActiveLeftRef.current = activeL;
        audioActiveRightRef.current = activeR;
        setIsStereoOutput(Boolean(activeL && activeR));
        if (activeMono) {
          onAudioMetrics(analyzeAudioBuffer(activeMono, srcSampleRate));
        }
        renderFrameFnRef.current?.(timeRef.current, true);
        if (activeMono && audioPlaying && audioEngine.isPlaying()) {
          const resumeT = loopDuration > 0 ? audioEngine.getProgress() * loopDuration : timeRef.current;
          if (activeL && activeR) {
            audioEngine.playStereo(
              activeL,
              activeR,
              srcSampleRate,
              volume,
              loopEnabledRef.current,
              undefined,
              resumeT,
              playbackRateRef.current
            );
          } else {
            audioEngine.play(
              activeMono,
              srcSampleRate,
              volume,
              loopEnabledRef.current,
              undefined,
              resumeT,
              playbackRateRef.current
            );
          }
        }
      };

      if (!needsRender) {
        setAudioSynthProgress(null);
        applyActiveBuffer();
        return;
      }

      // Immediately clear stale buffers from the previous file/settings
      audioExecRef.current = executor;
      audioKeyRef.current = nextKey;
      audioBufferRef.current = null;
      audioWetBufferRef.current = null;
      audioDryBufferRef.current = null;
      audioWetLeftRef.current = null;
      audioWetRightRef.current = null;
      audioDryLeftRef.current = null;
      audioDryRightRef.current = null;
      audioActiveLeftRef.current = null;
      audioActiveRightRef.current = null;
      audioScopeKeyRef.current = '';
      audioStftDataRef.current = null;

      let cancelled = false;
      let timerId: number | null = null;
      const total = Math.max(1, Math.floor(srcDuration * srcSampleRate));
      const wantsStereo = Boolean(
        (executor.hasStereo || (fbmslProgram && programUsesStereoPost(fbmslProgram))) &&
          typeof executor.renderAudioStereoChunk === 'function' &&
          typeof executor.applyAudioPostStereo === 'function'
      );
      const dryBuf = new Float32Array(total);
      const dryL = wantsStereo ? new Float32Array(total) : null;
      const dryR = wantsStereo ? new Float32Array(total) : null;
      const hasChunked =
        typeof executor.renderAudioChunk === 'function' &&
        typeof executor.applyAudioPost === 'function';

      const mixStereoToMono = (l: Float32Array, r: Float32Array): Float32Array => {
        const m = new Float32Array(Math.min(l.length, r.length));
        for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) * 0.5;
        return m;
      };

      const finishSynthesis = () => {
        if (cancelled) return;
        if (wantsStereo && dryL && dryR) {
          const wetPair = executor.hasAudioPost
            ? executor.applyAudioPostStereo!(dryL, dryR, srcSampleRate, params)
            : { left: dryL, right: dryR };
          if (cancelled) return;
          audioDryLeftRef.current = dryL;
          audioDryRightRef.current = dryR;
          audioWetLeftRef.current = wetPair.left;
          audioWetRightRef.current = wetPair.right;
          audioDryBufferRef.current = mixStereoToMono(dryL, dryR);
          audioWetBufferRef.current = mixStereoToMono(wetPair.left, wetPair.right);
        } else {
          const wetBuf = executor.hasAudioPost
            ? executor.applyAudioPost!(dryBuf, srcSampleRate, params)
            : dryBuf;
          if (cancelled) return;
          audioDryLeftRef.current = null;
          audioDryRightRef.current = null;
          audioWetLeftRef.current = null;
          audioWetRightRef.current = null;
          audioDryBufferRef.current = dryBuf;
          audioWetBufferRef.current = wetBuf;
        }
        audioScopeKeyRef.current = '';
        audioStftDataRef.current = null;
        setAudioSynthProgress(null);
        applyActiveBuffer();
      };

      if ((!hasChunked && !wantsStereo) || total <= 16384) {
        // Fast path for tiny clips or legacy executors
        timerId = window.setTimeout(() => {
          if (cancelled) return;
          if (wantsStereo && dryL && dryR) {
            executor.renderAudioStereoChunk!(0, total, total, srcSampleRate, params, dryL, dryR);
            finishSynthesis();
          } else if (hasChunked) {
            executor.renderAudioChunk!(0, total, total, srcSampleRate, params, dryBuf);
            finishSynthesis();
          } else {
            const wetBuf = executor.renderAudioBuffer(total, srcSampleRate, params);
            const fallbackDry = executor.hasAudioPost
              ? executor.renderAudioBuffer(total, srcSampleRate, params, { skipPost: true })
              : wetBuf;
            audioWetBufferRef.current = wetBuf;
            audioDryBufferRef.current = fallbackDry;
            audioWetLeftRef.current = null;
            audioWetRightRef.current = null;
            audioDryLeftRef.current = null;
            audioDryRightRef.current = null;
            setAudioSynthProgress(null);
            applyActiveBuffer();
          }
        }, 0);
        return () => {
          cancelled = true;
          if (timerId !== null) window.clearTimeout(timerId);
        };
      }

      // Cooperative ~12ms time-sliced synthesis (single dry pass + fast post pass)
      setAudioSynthProgress(0);
      let offset = 0;
      let chunkSize = 2048;
      let lastUiPct = 0;

      const step = () => {
        if (cancelled) return;
        const t0 = performance.now();
        while (offset < total) {
          const remaining = total - offset;
          const n = Math.min(chunkSize, remaining);
          if (wantsStereo && dryL && dryR) {
            executor.renderAudioStereoChunk!(offset, n, total, srcSampleRate, params, dryL, dryR);
          } else {
            executor.renderAudioChunk!(offset, n, total, srcSampleRate, params, dryBuf);
          }
          offset += n;
          const elapsed = performance.now() - t0;
          if (elapsed >= 12) {
            break;
          }
          if (elapsed < 4 && chunkSize < 8192) {
            chunkSize = Math.min(8192, chunkSize * 2);
          } else if (elapsed > 18 && chunkSize > 512) {
            chunkSize = Math.max(512, chunkSize >> 1);
          }
        }
        if (cancelled) return;
        if (offset < total) {
          const pct = Math.min(99, Math.round((offset / total) * 100));
          if (pct !== lastUiPct) {
            lastUiPct = pct;
            setAudioSynthProgress(pct);
          }
          timerId = window.setTimeout(step, 0);
          return;
        }
        finishSynthesis();
      };

      timerId = window.setTimeout(step, 0);
      return () => {
        cancelled = true;
        if (timerId !== null) window.clearTimeout(timerId);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [executor, hasAudio, programName, params, srcDuration, srcSampleRate, ppEnabled, seamCrossfade, userAudioVersion, fbmslProgram]);

    // Render frames strictly at source-declared dimensions & aspect ratio
    useEffect(() => {
      if (!executor) return;

      const syncCanvasVisibility = (showGl: boolean) => {
        if (glCanvasRef.current) glCanvasRef.current.style.display = showGl ? '' : 'none';
        if (canvasRef.current) canvasRef.current.style.display = showGl ? 'none' : '';
      };

      const totalCacheFrames =
        renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
          ? Math.max(1, renderConfig.frameCount)
          : Math.max(1, Math.round(srcDuration * srcFps));

      const cacheSig = `${programName}|${domain}|${useGpu && gpuReadyRef.current ? 'gpu' : 'cpu'}|${ppEnabled ? 'pp1' : 'pp0'}|${srcWidth}x${srcHeight}|${srcFps}|${srcDuration.toFixed(4)}|${renderConfig.xOffset}|${renderConfig.yOffset}|${renderConfig.timeOffset}|${renderConfig.frameOffset}|${fbmslProgram?.render.exposure ?? 1}|${fbmslProgram?.render.gamma ?? 1}|${domain === 'curve' ? themeKey ?? '' : ''}|${JSON.stringify(params)}`;

      if (frameCacheExecRef.current !== executor || frameCacheKeyRef.current !== cacheSig) {
        clearFrameCache();
        frameCacheExecRef.current = executor;
        frameCacheKeyRef.current = cacheSig;
      }

      const updateCacheProgressUi = () => {
        const count = frameCacheRef.current.size;
        const pct = Math.min(100, (count / totalCacheFrames) * 100);
        if (cacheBarRef.current) cacheBarRef.current.style.width = `${pct.toFixed(1)}%`;
        if (fullscreenCacheBarRef.current) fullscreenCacheBarRef.current.style.width = `${pct.toFixed(1)}%`;
        const tip = `${count} / ${totalCacheFrames} frames cached in RAM (${(frameCacheBytesRef.current / (1024 * 1024)).toFixed(1)} MB)`;
        if (cacheReadoutRef.current) cacheReadoutRef.current.title = tip;
        if (fullscreenCacheReadoutRef.current) fullscreenCacheReadoutRef.current.title = tip;
      };

      const storeCachedFrame = (frameIdx: number, sourceCanvas: HTMLCanvasElement, w: number, h: number, points?: Float32Array) => {
        if (isStatic) return;
        const bytes = w * h * 4;
        if (bytes > MAX_FRAME_CACHE_BYTES * 0.5) return;
        const cache = frameCacheRef.current;
        if (cache.has(frameIdx)) {
          const prev = cache.get(frameIdx)!;
          frameCacheBytesRef.current -= prev.bytes;
          prev.canvas.width = 0;
          prev.canvas.height = 0;
          cache.delete(frameIdx);
        }
        while (
          cache.size >= MAX_FRAME_CACHE_COUNT ||
          frameCacheBytesRef.current + bytes > MAX_FRAME_CACHE_BYTES
        ) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey === undefined) break;
          const oldest = cache.get(oldestKey)!;
          frameCacheBytesRef.current -= oldest.bytes;
          oldest.canvas.width = 0;
          oldest.canvas.height = 0;
          cache.delete(oldestKey);
        }
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const offCtx = off.getContext('2d');
        if (!offCtx) return;
        offCtx.drawImage(sourceCanvas, 0, 0);
        cache.set(frameIdx, { canvas: off, bytes, points });
        frameCacheBytesRef.current += bytes;
        updateCacheProgressUi();
      };

      const touchCachedFrame = (frameIdx: number): CachedFrame | undefined => {
        const cache = frameCacheRef.current;
        const entry = cache.get(frameIdx);
        if (!entry) return undefined;
        cache.delete(frameIdx);
        cache.set(frameIdx, entry);
        return entry;
      };

      const quantizeFrameIdx = (t: number) =>
        Math.max(0, Math.min(totalCacheFrames - 1, Math.floor(Math.max(0, t) * srcFps)));

      const getLiveAudioBands = (currentTime: number) => {
        if (micAnalyserRef.current && micFreqDataRef.current) {
          micAnalyserRef.current.getByteFrequencyData(micFreqDataRef.current);
          const data = micFreqDataRef.current;
          const n = data.length || 1;
          let bassSum = 0, midSum = 0, highSum = 0, total = 0;
          const bEnd = Math.max(1, Math.floor(n * 0.12));
          const mEnd = Math.max(bEnd + 1, Math.floor(n * 0.45));
          for (let i = 0; i < n; i++) {
            const v = data[i] / 255;
            total += v * v;
            if (i < bEnd) bassSum += v;
            else if (i < mEnd) midSum += v;
            else highSum += v;
          }
          const bins = spectrumBinsRef.current;
          for (let i = 0; i < bins.length; i++) {
            const idx = Math.min(n - 1, Math.floor((i / bins.length) * n));
            bins[i] = data[idx] / 255;
          }
          return {
            rms: Math.sqrt(total / n),
            bass: bassSum / bEnd,
            mid: midSum / Math.max(1, mEnd - bEnd),
            high: highSum / Math.max(1, n - mEnd),
            bins,
          };
        }
        if (userAudioBufRef.current) {
          const tMod = userAudioBufRef.current.length > 0
            ? currentTime % (userAudioBufRef.current.length / Math.max(1, userAudioSrRef.current))
            : currentTime;
          return computeAudioBands(userAudioBufRef.current, userAudioSrRef.current, tMod, spectrumBinsRef.current);
        }
        if (hasAudio && audioBufferRef.current) {
          return computeAudioBands(audioBufferRef.current, srcSampleRate, currentTime, spectrumBinsRef.current);
        }
        return null;
      };

      const drawSpectrumOverlay = (currentTime: number) => {
        const sc = spectrumCanvasRef.current;
        if (!sc) return;
        const bands = showSpectrumRef.current ? getLiveAudioBands(currentTime) : null;
        if (!bands) return;
        const sctx = sc.getContext('2d');
        if (!sctx) return;
        const sw = sc.width;
        const sh = sc.height;
        sctx.clearRect(0, 0, sw, sh);
        const bins = bands.bins;
        const accent = readCssVar('--accent-primary', '#2f81f7');
        const accentHover = readCssVar('--accent-hover', '#79c0ff');
        sctx.fillStyle = 'rgba(6, 10, 18, 0.58)';
        sctx.fillRect(0, sh - 68, sw, 68);
        const barW = sw / bins.length;
        for (let i = 0; i < bins.length; i++) {
          const mag = bins[i];
          const bh = Math.max(2, mag * 58);
          sctx.fillStyle = mag > 0.68 ? accentHover : accent;
          sctx.fillRect(i * barW + 1, sh - bh, Math.max(1, barW - 2), bh);
        }
        sctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
        sctx.font = '10px "JetBrains Mono", monospace';
        sctx.fillText(
          `BASS ${Math.round(bands.bass * 100)}% · MID ${Math.round(bands.mid * 100)}% · HIGH ${Math.round(bands.high * 100)}% · RMS ${Math.round(bands.rms * 100)}%`,
          8,
          sh - 56
        );
      };

      const sampleInteraction = () => {
        const p = pointerRef.current;
        const now = performance.now();
        const ageSinceMove = p.lastMoveMs > 0 ? (now - p.lastMoveMs) / 1000 : 1;
        const decay = Math.exp(-ageSinceMove * 10);
        return {
          mx: p.mx,
          my: p.my,
          md: p.md,
          mvx: p.mvx * decay,
          mvy: p.mvy * decay,
          clickX: p.clickX,
          clickY: p.clickY,
          clickT: p.clickAtMs >= 0 ? Math.max(0, (now - p.clickAtMs) / 1000) : 999,
          holdT: p.md > 0.5 && p.downAtMs >= 0 ? Math.max(0, (now - p.downAtMs) / 1000) : 0,
          wheel: p.wheel,
          keyNum: p.keyNum,
        };
      };

      const syncAudioScopeToGpu = (gpu: WebGl2FieldRenderer, currentTime: number) => {
        if (!glslInfoRef.current?.usesAudioScope) return;
        const wetBuf = audioWetBufferRef.current ?? userAudioBufRef.current;
        if (!wetBuf || wetBuf.length === 0) return;
        const dryBuf = audioDryBufferRef.current ?? wetBuf;
        const sr = audioWetBufferRef.current ? srcSampleRate : userAudioSrRef.current;
        const dur = wetBuf.length / Math.max(1, sr);
        const key = `${audioKeyRef.current}:${ppEnabledRef.current ? 'pp1' : 'pp0'}:${wetBuf.length}:${sr}`;
        const scopeArr = audioScopeDataRef.current;
        if (audioScopeKeyRef.current !== key) {
          const activeMain = ppEnabledRef.current ? wetBuf : dryBuf;
          buildAudioEnvelopeRow(activeMain, dryBuf, scopeArr, AUDIO_SCOPE_WIDTH);
          const stftKey = `${audioKeyRef.current}:${ppEnabledRef.current ? 'pp1' : 'pp0'}:${sr}`;
          if (!audioStftDataRef.current || audioStftDataRef.current.key !== stftKey) {
            audioStftDataRef.current = {
              key: stftKey,
              rgba: buildAudioStftTexture(activeMain, sr, AUDIO_STFT_COLS, AUDIO_STFT_ROWS),
            };
          }
          gpu.setAudioStftTexture(audioStftDataRef.current.rgba, AUDIO_STFT_COLS, AUDIO_STFT_ROWS);
          audioScopeKeyRef.current = key;
        }
        const activeMain = ppEnabledRef.current ? wetBuf : dryBuf;
        updateAudioLiveRow(activeMain, dryBuf, sr, currentTime, dur, scopeArr, AUDIO_SCOPE_WIDTH);
        gpu.setAudioScopeData(scopeArr, AUDIO_SCOPE_WIDTH, 2);
      };

      const renderFrame = (currentTime: number, forceMetrics = false) => {
        const audioBands = getLiveAudioBands(currentTime);
        if (effectiveHasVisual && gpuReadyRef.current && gpuRef.current) {
          const applyCamera = isFullscreen && (isStatic || !isActivelyPlaying);
          const camZoom = applyCamera ? viewZoomRef.current : 1.0;
          const camCX = applyCamera ? viewCenterRef.current.x : 0.0;
          const camCY = applyCamera ? viewCenterRef.current.y : 0.0;
          const isZoomedCamera =
            applyCamera && (Math.abs(camZoom - 1) > 0.001 || camCX !== 0 || camCY !== 0);

          const frameIdx = quantizeFrameIdx(currentTime);
          const canCacheFrame =
            !isStatic &&
            !isZoomedCamera &&
            !usesFeedbackRef.current &&
            !executor.hasState &&
            !glslInfoRef.current?.usesPointer &&
            !glslInfoRef.current?.usesAudioScope &&
            !micActive &&
            !userAudioBufRef.current;
          const cached = canCacheFrame ? touchCachedFrame(frameIdx) : undefined;
          if (cached && canvasRef.current) {
            const c2d = canvasRef.current;
            if (c2d.width !== srcWidth || c2d.height !== srcHeight) {
              c2d.width = srcWidth;
              c2d.height = srcHeight;
            }
            const ctx2d = c2d.getContext('2d');
            if (ctx2d) {
              ctx2d.drawImage(cached.canvas, 0, 0);
              showingCachedGpuRef.current = true;
              syncCanvasVisibility(false);
              drawSpectrumOverlay(currentTime);
              if (inspectAnalysisRef.current && forceMetrics) {
                const now = performance.now();
                lastMetricsAtRef.current = now;
                onFieldMetrics(analyzeFieldPixels(ctx2d.getImageData(0, 0, srcWidth, srcHeight).data));
              }
              return;
            }
          }

          showingCachedGpuRef.current = false;
          syncCanvasVisibility(true);

          const inter = sampleInteraction();
          const frameKey = isStatic
            ? `gpu:${ppEnabledRef.current ? 'pp1' : 'pp0'}:${srcWidth}x${srcHeight}:${camZoom.toFixed(4)}:${camCX.toFixed(4)}:${camCY.toFixed(4)}:${inter.mx.toFixed(3)}:${inter.my.toFixed(3)}:${inter.md}:${inter.clickT < 2 ? inter.clickT.toFixed(2) : 'idle'}:${inter.holdT.toFixed(2)}:${inter.wheel.toFixed(2)}:${inter.keyNum}:${userImageName ?? ''}:${JSON.stringify(params)}`
            : '';
          const skipDraw =
            isStatic &&
            staticProgramRef.current === executor &&
            staticFrameKeyRef.current === frameKey;

          if (!skipDraw) {
            syncAudioScopeToGpu(gpuRef.current, currentTime);
            const stateVals =
              executor.hasState && executor.stepState
                ? executor.stepState(currentTime, params, frameIdx, inter)
                : executor.getStateValues?.();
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
              rms: audioBands?.rms ?? 0,
              bass: audioBands?.bass ?? 0,
              mid: audioBands?.mid ?? 0,
              high: audioBands?.high ?? 0,
              mx: inter.mx,
              my: inter.my,
              md: inter.md,
              mvx: inter.mvx,
              mvy: inter.mvy,
              clickX: inter.clickX,
              clickY: inter.clickY,
              clickT: inter.clickT,
              holdT: inter.holdT,
              wheel: inter.wheel,
              keyNum: inter.keyNum,
              skipPost: !ppEnabledRef.current,
              states: stateVals,
              params,
            });
            if (isStatic) {
              staticProgramRef.current = executor;
              staticFrameKeyRef.current = frameKey;
            } else if (canCacheFrame && glCanvasRef.current) {
              // Snapshot synchronously before the WebGL drawing buffer clears
              storeCachedFrame(frameIdx, glCanvasRef.current, srcWidth, srcHeight);
            }
          }
          drawSpectrumOverlay(currentTime);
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

        showingCachedGpuRef.current = false;
        syncCanvasVisibility(false);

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

        if (effectiveHasVisual) {
          const frameKey = isStatic
            ? `cpu:${ppEnabledRef.current ? 'pp1' : 'pp0'}:${srcWidth}x${srcHeight}:${JSON.stringify(params)}`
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

          const frameIdx = quantizeFrameIdx(currentTime);
          const cached = !isStatic ? touchCachedFrame(frameIdx) : undefined;
          if (cached) {
            ctx.drawImage(cached.canvas, 0, 0);
            if (inspectAnalysisRef.current && forceMetrics) {
              lastMetricsAtRef.current = performance.now();
              onFieldMetrics(analyzeFieldPixels(ctx.getImageData(0, 0, srcWidth, srcHeight).data));
            }
            return;
          }

          const img = ctx.createImageData(srcWidth, srcHeight);
          executor.renderFieldBuffer(srcWidth, srcHeight, currentTime, params, img.data, { skipPost: !ppEnabledRef.current });
          ctx.putImageData(img, 0, 0);
          if (isStatic) {
            staticProgramRef.current = executor;
            staticFrameKeyRef.current = frameKey;
          } else {
            storeCachedFrame(frameIdx, canvas, srcWidth, srcHeight);
          }
          if (inspectAnalysisRef.current) {
            const now = performance.now();
            if (forceMetrics || now - lastMetricsAtRef.current >= 240) {
              lastMetricsAtRef.current = now;
              onFieldMetrics(analyzeFieldPixels(img.data));
            }
          }
        } else if (effectiveAudioView) {
          const w = 640;
          const h = 360;
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const buf = audioBufferRef.current;
          const dryBuf = audioDryBufferRef.current;
          const wetBuf = audioWetBufferRef.current;
          const hasAudioPost = Boolean(executor.hasAudioPost && dryBuf && wetBuf && dryBuf.length === wetBuf.length);
          const ppOn = ppEnabledRef.current;
          const specOn = showSpectrumRef.current;
          const bgKey = `${programName}|${audioKeyRef.current}|${themeKey ?? ''}|${buf?.length ?? 0}|${specOn ? 'sp1' : 'sp0'}|${ppOn ? 'pp1' : 'pp0'}`;
          if (!audioBgCacheRef.current || audioBgCacheRef.current.key !== bgKey) {
            const bgCanvas = audioBgCacheRef.current?.canvas ?? document.createElement('canvas');
            bgCanvas.width = w;
            bgCanvas.height = h;
            const bctx = bgCanvas.getContext('2d');
            if (bctx) {
              if (specOn && buf && buf.length > 0) {
                drawStftSpectrogram(bctx, w, h, buf, srcSampleRate, gridCol, 'rgba(241,245,249,0.82)');
              } else {
                bctx.fillStyle = bgCol;
                bctx.fillRect(0, 0, w, h);

                bctx.strokeStyle = gridCol;
                bctx.lineWidth = 1;
                for (let gy = 1; gy < 8; gy++) {
                  const y = (h / 8) * gy;
                  bctx.beginPath();
                  bctx.moveTo(0, y);
                  bctx.lineTo(w, y);
                  bctx.stroke();
                }
                for (let gx = 1; gx < 8; gx++) {
                  const x = (w / 8) * gx;
                  bctx.beginPath();
                  bctx.moveTo(x, 0);
                  bctx.lineTo(x, h);
                  bctx.stroke();
                }

                bctx.strokeStyle = axisCol;
                bctx.beginPath();
                bctx.moveTo(0, h / 2);
                bctx.lineTo(w, h / 2);
                bctx.stroke();

                const drawEnv = (src: Float32Array, fillStyle: string, alpha: number, outline?: string) => {
                  const samplesPerPx = src.length / w;
                  bctx.save();
                  bctx.globalAlpha = alpha;
                  bctx.fillStyle = fillStyle;
                  bctx.beginPath();
                  for (let px = 0; px < w; px++) {
                    const start = Math.floor(px * samplesPerPx);
                    const end = Math.min(src.length, Math.floor((px + 1) * samplesPerPx) + 1);
                    let max = -Infinity;
                    for (let i = start; i < end; i++) {
                      const s = src[i];
                      if (Number.isFinite(s) && s > max) max = s;
                    }
                    if (!Number.isFinite(max)) max = 0;
                    const y = h / 2 - max * (h * 0.42);
                    if (px === 0) bctx.moveTo(px, y);
                    else bctx.lineTo(px, y);
                  }
                  for (let px = w - 1; px >= 0; px--) {
                    const start = Math.floor(px * samplesPerPx);
                    const end = Math.min(src.length, Math.floor((px + 1) * samplesPerPx) + 1);
                    let min = Infinity;
                    for (let i = start; i < end; i++) {
                      const s = src[i];
                      if (Number.isFinite(s) && s < min) min = s;
                    }
                    if (!Number.isFinite(min)) min = 0;
                    const y = h / 2 - min * (h * 0.42);
                    bctx.lineTo(px, y);
                  }
                  bctx.closePath();
                  bctx.fill();
                  if (outline) {
                    bctx.globalAlpha = alpha * 1.6;
                    bctx.strokeStyle = outline;
                    bctx.lineWidth = 0.8;
                    bctx.stroke();
                  }
                  bctx.restore();
                };

                if (hasAudioPost && dryBuf && wetBuf) {
                  // Draw dry ghost envelope behind wet envelope when PP is active
                  if (ppOn) {
                    drawEnv(dryBuf, '#94a3b8', 0.16, 'rgba(148,163,184,0.45)');
                    drawEnv(wetBuf, accentCol, 0.32);
                  } else {
                    drawEnv(dryBuf, '#94a3b8', 0.28, 'rgba(148,163,184,0.5)');
                  }
                } else if (buf && buf.length > 0) {
                  drawEnv(buf, accentCol, 0.28);
                }

                bctx.fillStyle = textMuted;
                bctx.font = '11px "JetBrains Mono", monospace';
                bctx.fillText('+1.0', 8, 18);
                bctx.fillText('0.0', 8, h / 2 - 6);
                bctx.fillText('-1.0', 8, h - 10);
                if (buf && buf.length > 0) {
                  bctx.fillText(`${(buf.length / srcSampleRate).toFixed(2)}s · ${srcSampleRate} Hz`, w - 140, h - 10);
                }
              }
              // Status badge (top-right)
              bctx.font = '10px "JetBrains Mono", monospace';
              const label = !ppOn && hasAudioPost
                ? 'DRY · PP BYPASSED'
                : hasAudioPost
                ? (specOn ? 'STFT WET · DRY DASHED' : 'WET / DRY ENVELOPE')
                : (specOn ? 'STFT SPECTROGRAM' : 'WAVEFORM');
              const tw = bctx.measureText(label).width;
              bctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
              bctx.fillRect(w - tw - 18, 8, tw + 12, 18);
              bctx.fillStyle = !ppOn && hasAudioPost ? '#fbbf24' : '#e2e8f0';
              bctx.fillText(label, w - tw - 12, 20);
            }
            audioBgCacheRef.current = { key: bgKey, canvas: bgCanvas };
          }

          ctx.drawImage(audioBgCacheRef.current.canvas, 0, 0);

          if (buf && buf.length > 0) {
            const prog = audioPlaying
              ? audioEngine.getProgress()
              : srcDuration > 0 && Number.isFinite(currentTime)
              ? Math.max(0, Math.min(1, currentTime / srcDuration))
              : 0;
            const px = Math.max(0, Math.min(w, prog * w));

            if (specOn) {
              // Live wet vs dry FFT magnitude slice overlay at playhead
              const bins = 96;
              const center = Math.floor(prog * (buf.length - 1));
              const wetSpec = new Float32Array(bins);
              computeLogSpectrumDb(buf, center, 1024, bins, 75, Math.min(7200, srcSampleRate * 0.48), srcSampleRate, wetSpec);

              if (hasAudioPost && ppOn && dryBuf) {
                const drySpec = new Float32Array(bins);
                computeLogSpectrumDb(dryBuf, center, 1024, bins, 75, Math.min(7200, srcSampleRate * 0.48), srcSampleRate, drySpec);
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = 'rgba(226,232,240,0.65)';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                for (let b = 0; b < bins; b++) {
                  const x = (b / (bins - 1)) * w;
                  const val = Number.isFinite(drySpec[b]) ? drySpec[b] : 0;
                  const y = h - val * (h * 0.42) - 8;
                  if (b === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.stroke();
                ctx.restore();
              }

              ctx.save();
              ctx.strokeStyle = ppOn ? '#38bdf8' : '#fbbf24';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              for (let b = 0; b < bins; b++) {
                const x = (b / (bins - 1)) * w;
                const val = Number.isFinite(wetSpec[b]) ? wetSpec[b] : 0;
                const y = h - val * (h * 0.42) - 8;
                if (b === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
              ctx.restore();
            } else {
              const winLen = Math.min(buf.length, 512);
              const winOffset = Math.max(
                0,
                Math.min(buf.length - winLen, Math.floor(prog * (buf.length - winLen)))
              );
              const denom = Math.max(1, winLen - 1);
              if (hasAudioPost && ppOn && dryBuf) {
                ctx.save();
                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = 'rgba(148,163,184,0.72)';
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                for (let i = 0; i < winLen; i++) {
                  const x = (i / denom) * w;
                  const raw = dryBuf[winOffset + i];
                  const y = h / 2 - (Number.isFinite(raw) ? raw : 0) * (h * 0.36);
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.stroke();
                ctx.restore();
              }
              ctx.strokeStyle = !ppOn && hasAudioPost ? '#94a3b8' : accentCol;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              for (let i = 0; i < winLen; i++) {
                const x = (i / denom) * w;
                const raw = buf[winOffset + i];
                const y = h / 2 - (Number.isFinite(raw) ? raw : 0) * (h * 0.36);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }

            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, h);
            ctx.stroke();
          }
        } else if (domain === 'curve') {
          if (canvas.width !== srcWidth || canvas.height !== srcHeight) {
            canvas.width = srcWidth;
            canvas.height = srcHeight;
          }
          const frameIdx = quantizeFrameIdx(currentTime);
          const cached = !isStatic ? touchCachedFrame(frameIdx) : undefined;
          if (cached) {
            ctx.drawImage(cached.canvas, 0, 0);
            if (cached.points) {
              const now = performance.now();
              if (forceMetrics || now - lastMetricsAtRef.current >= 240) {
                lastMetricsAtRef.current = now;
                onCurveMetrics(analyzeCurvePoints(cached.points));
              }
            }
            return;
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

          let points: Float32Array;
          if (executor.hasColoredStrokes && executor.renderCurveStrokes) {
            const strokes = executor.renderCurveStrokes(720, currentTime, params);
            points = drawColoredStrokes2d(ctx, strokes, w, h, accentCol);
          } else {
            points = executor.renderCurvePoints(720, currentTime, params);
            const count = points.length / 2;
            ctx.strokeStyle = accentCol;
            ctx.lineWidth = Math.max(1.5, Math.min(w, h) / 256);
            ctx.lineJoin = 'round';
            ctx.beginPath();
            let started = false;
            for (let i = 0; i < count; i++) {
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

          const count = points.length / 2;
          if (count > 0) {
            const markerIdx = Math.floor(((currentTime * 0.25) % 1) * (count - 1));
            const mx = cx + points[markerIdx * 2] * scale;
            const my = cy - points[markerIdx * 2 + 1] * scale;
            if (Number.isFinite(mx) && Number.isFinite(my)) {
              ctx.fillStyle = textPrimary;
              ctx.beginPath();
              ctx.arc(mx, my, Math.max(3, Math.min(w, h) / 110), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          if (!isStatic) {
            storeCachedFrame(frameIdx, canvas, w, h, points);
          }

          const now = performance.now();
          if (forceMetrics || now - lastMetricsAtRef.current >= 240) {
            lastMetricsAtRef.current = now;
            onCurveMetrics(analyzeCurvePoints(points));
          }
        }
        drawSpectrumOverlay(currentTime);
        if (onTimeChangeRef.current && loopDuration > 0) {
          const now = performance.now();
          if (forceMetrics || now - lastTimeNotifyRef.current >= 33) {
            lastTimeNotifyRef.current = now;
            onTimeChangeRef.current(Math.max(0, Math.min(1, currentTime / loopDuration)));
          }
        }
      };

      updateCacheProgressUi();

      renderFrameFnRef.current = renderFrame;
      if (isStatic) {
        timeRef.current = 0;
        setTime(0);
      } else if (loopDuration > 0 && timeRef.current >= loopDuration) {
        timeRef.current %= loopDuration;
      }
      const initialT = isStatic ? 0 : timeRef.current;
      syncScrubberUi(initialT);
      renderFrame(initialT, true);

      if (!isActivelyPlaying) return;

      let rafId = 0;
      rafLastRef.current = performance.now();
      rafAccRef.current = 0;
      const frameInterval = 1 / srcFps;

      const tick = (now: number) => {
        const dt = Math.min(0.1, Math.max(0, (now - rafLastRef.current) / 1000));
        rafLastRef.current = now;

        if (isScrubbingRef.current || exportingRef.current) {
          rafAccRef.current = 0;
          rafId = requestAnimationFrame(tick);
          return;
        }

        rafAccRef.current += dt;
        const lr = loopRangeRef.current;
        const rangeStart = lr.a !== null && lr.b !== null ? Math.min(lr.a, lr.b) : 0;
        const rangeEnd = lr.a !== null && lr.b !== null ? Math.max(lr.a, lr.b) : loopDuration;
        const hasRange = rangeEnd - rangeStart > 0.04;

        if (hasAudio && audioPlaying && audioStreamEngine.isPlaying() && loopDuration > 0) {
          const syncedTime = audioStreamEngine.getProgress() * loopDuration;
          timeRef.current = syncedTime;
          renderFrame(syncedTime);
          syncScrubberUi(syncedTime);
        } else if (hasAudio && audioPlaying && audioEngine.isPlaying() && loopDuration > 0) {
          let syncedTime = audioEngine.getProgress() * loopDuration;
          if (hasRange && syncedTime >= rangeEnd) {
            if (loopEnabledRef.current) {
              syncedTime = rangeStart;
              if (audioActiveLeftRef.current && audioActiveRightRef.current) {
                audioEngine.playStereo(audioActiveLeftRef.current, audioActiveRightRef.current, srcSampleRate, volume, true, undefined, rangeStart, playbackRateRef.current);
              } else if (audioBufferRef.current) {
                audioEngine.play(audioBufferRef.current, srcSampleRate, volume, true, undefined, rangeStart, playbackRateRef.current);
              }
            } else {
              syncedTime = rangeEnd;
              audioEngine.stop();
              setAudioPlaying(false);
            }
          } else if (!loopEnabledRef.current && syncedTime >= loopDuration - 1 / srcFps) {
            syncedTime = loopDuration;
            audioEngine.stop();
            setAudioPlaying(false);
          }
          timeRef.current = syncedTime;
          renderFrame(syncedTime);
          syncScrubberUi(syncedTime);
        } else if (rafAccRef.current >= frameInterval) {
          const step = rafAccRef.current * playbackRateRef.current;
          rafAccRef.current %= frameInterval;
          const minT = hasRange ? rangeStart : 0;
          const maxT = hasRange ? rangeEnd : loopDuration;
          let nextT = timeRef.current + step;
          if (maxT > minT) {
            if (nextT >= maxT) {
              if (loopEnabledRef.current) {
                nextT = minT + ((nextT - minT) % (maxT - minT));
              } else {
                nextT = maxT;
                timeRef.current = nextT;
                renderFrame(nextT);
                syncScrubberUi(nextT);
                setTime(nextT);
                onToggleAnimate();
                return;
              }
            }
          }
          timeRef.current = nextT;
          renderFrame(nextT);
          syncScrubberUi(nextT);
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
      userImageName,
      userAudioName,
      micActive,
      ppEnabled,
      showSpectrum,
      avViewMode,
    ]);

    // Trigger immediate metrics readback when Inspector Analysis tab becomes active
    useEffect(() => {
      if (inspectAnalysisActive && executor) {
        renderFrameFnRef.current?.(isStatic ? 0 : timeRef.current, true);
      }
    }, [inspectAnalysisActive, executor, isStatic]);

    const playActiveAudio = (offsetSec: number, loopFlag: boolean, onEnd?: () => void) => {
      if (audioActiveLeftRef.current && audioActiveRightRef.current) {
        audioEngine.playStereo(
          audioActiveLeftRef.current,
          audioActiveRightRef.current,
          srcSampleRate,
          volume,
          loopFlag,
          onEnd,
          offsetSec,
          playbackRateRef.current
        );
      } else if (audioBufferRef.current) {
        audioEngine.play(
          audioBufferRef.current,
          srcSampleRate,
          volume,
          loopFlag,
          onEnd,
          offsetSec,
          playbackRateRef.current
        );
      }
    };

    const handleToggleAudio = () => {
      if (audioPlaying) {
        // Freeze exact synced timestamp before stopping audio so Pause holds both video & audio
        if (loopDuration > 0 && audioStreamEngine.isPlaying()) {
          const pausedAt = audioStreamEngine.getProgress() * loopDuration;
          timeRef.current = pausedAt;
          setTime(pausedAt);
        } else if (loopDuration > 0 && audioEngine.isPlaying()) {
          const pausedAt = audioEngine.getProgress() * loopDuration;
          timeRef.current = pausedAt;
          setTime(pausedAt);
        }
        audioStreamEngine.stop();
        audioEngine.stop();
        setAudioPlaying(false);
        return;
      }
      let startAt = loopDuration > 0 ? timeRef.current % loopDuration : 0;
      if (!loopEnabledRef.current && loopDuration > 0 && timeRef.current >= loopDuration - 0.02) {
        startAt = 0;
        timeRef.current = 0;
        setTime(0);
      }
      if (streamMode && streamSupported && executor) {
        setAudioPlaying(true);
        void audioStreamEngine
          .start({
            executor,
            params,
            durationSec: loopDuration,
            volume,
            loop: loopEnabledRef.current,
            offsetSec: startAt,
          })
          .then((ok) => {
            if (!ok) {
              setAudioPlaying(false);
            }
          });
        return;
      }
      if (!audioBufferRef.current) return;
      playActiveAudio(startAt, loopEnabledRef.current, () => setAudioPlaying(false));
      setAudioPlaying(true);
    };

    const handleExportStem = async (stem: 'master' | 'low' | 'mid' | 'high' | 'all') => {
      setStemsMenuOpen(false);
      const rawMono = ppEnabled ? audioWetBufferRef.current : audioDryBufferRef.current;
      const rawL = ppEnabled ? audioWetLeftRef.current : audioDryLeftRef.current;
      const rawR = ppEnabled ? audioWetRightRef.current : audioDryRightRef.current;
      const useXf = seamCrossfade && srcSampleRate > 0;
      const applyXf = (b: Float32Array) => (useXf ? applySeamCrossfade(b, srcSampleRate, 20) : b);
      const base = sanitizeBaseName(programName);
      const hasStereoPair = Boolean(rawL && rawR && rawL.length === rawR.length);
      const srcL = hasStereoPair ? applyXf(rawL!) : rawMono ? applyXf(rawMono) : null;
      const srcR = hasStereoPair ? applyXf(rawR!) : undefined;
      if (!srcL || srcL.length === 0) return;
      const saveWav = async (suffix: string, l: Float32Array, r?: Float32Array) => {
        const res = encodeWav(l, srcSampleRate, r);
        await platform.files.saveFile({
          filename: `${base}_${suffix}.${res.ext}`,
          content: res.blob,
          mime: res.mime,
        });
      };
      try {
        if (stem === 'master') {
          await saveWav('master', srcL, srcR);
          return;
        }
        const bandsL = splitThreeBands(srcL, srcSampleRate, 220, 2600);
        const bandsR = srcR ? splitThreeBands(srcR, srcSampleRate, 220, 2600) : null;
        if (stem === 'low' || stem === 'all') await saveWav('bass', bandsL.low, bandsR?.low);
        if (stem === 'mid' || stem === 'all') await saveWav('mid', bandsL.mid, bandsR?.mid);
        if (stem === 'high' || stem === 'all') await saveWav('high', bandsL.high, bandsR?.high);
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          throw err;
        }
      }
    };

    const handleResetTime = () => {
      if (hasAudio && audioPlaying) {
        audioStreamEngine.stop();
        audioEngine.stop();
        setAudioPlaying(false);
      }
      gpuRef.current?.resetFeedback();
      executor?.resetState?.();
      timeRef.current = 0;
      rafAccRef.current = 0;
      rafLastRef.current = performance.now();
      setTime(0);
      syncScrubberUi(0);
      renderFrameFnRef.current?.(0, true);
    };

    const handleStepFrame = (delta: number) => {
      if (isStatic || !executor) return;
      const stepSec = 1 / srcFps;
      let nextT = timeRef.current + delta * stepSec;
      if (nextT < 0) nextT = loopEnabledRef.current ? Math.max(0, loopDuration - stepSec) : 0;
      if (nextT > loopDuration) nextT = loopEnabledRef.current ? 0 : loopDuration;
      timeRef.current = nextT;
      setTime(nextT);
      syncScrubberUi(nextT);
      renderFrameFnRef.current?.(nextT, true);
      if (hasAudio && audioPlaying && audioBufferRef.current && !audioStreamEngine.isPlaying()) {
        playActiveAudio(nextT, loopEnabledRef.current, () => setAudioPlaying(false));
      }
    };

    const handleToggleBake = () => {
      if (isBaking) {
        bakeCancelRef.current = true;
        return;
      }
      if (isStatic || !executor || domain === 'audio' || usesFeedbackRef.current) return;
      const total = Math.min(MAX_FRAME_CACHE_COUNT, totalFramesDisplay);
      if (total <= 0) return;
      bakeCancelRef.current = false;
      setIsBaking(true);
      setBakePct(0);
      const savedT = timeRef.current;
      let idx = 0;
      const stepBake = () => {
        if (bakeCancelRef.current || idx >= total) {
          setIsBaking(false);
          setBakePct(bakeCancelRef.current ? 0 : 100);
          timeRef.current = savedT;
          syncScrubberUi(savedT);
          renderFrameFnRef.current?.(savedT, true);
          return;
        }
        const batchEnd = Math.min(total, idx + 2);
        while (idx < batchEnd) {
          const t = idx / srcFps;
          renderFrameFnRef.current?.(t, false);
          idx++;
        }
        setBakePct(Math.round((idx / total) * 100));
        setTimeout(stepBake, 0);
      };
      stepBake();
    };

    const handleToggleCompareSnapshot = () => {
      if (compareActive) {
        setCompareActive(false);
        return;
      }
      const sourceEl =
        hasVisual && useGpu && !showingCachedGpuRef.current ? glCanvasRef.current : canvasRef.current;
      if (!sourceEl || sourceEl.width === 0 || sourceEl.height === 0) return;
      const snap = compareSnapshotRef.current ?? document.createElement('canvas');
      snap.width = sourceEl.width;
      snap.height = sourceEl.height;
      const sctx = snap.getContext('2d');
      if (!sctx) return;
      sctx.drawImage(sourceEl, 0, 0);
      compareSnapshotRef.current = snap;
      setCompareSplit(0.5);
      setCompareActive(true);
    };

    useEffect(() => {
      if (!compareActive || !compareSnapshotRef.current || !compareCanvasRef.current) return;
      const dst = compareCanvasRef.current;
      const src = compareSnapshotRef.current;
      dst.width = src.width;
      dst.height = src.height;
      const ctx = dst.getContext('2d');
      ctx?.drawImage(src, 0, 0);
    }, [compareActive]);

    const keyStateRef = useRef({
      isStatic,
      isActivelyPlaying,
      hasVisual,
      handleStepFrame,
    });
    keyStateRef.current = {
      isStatic,
      isActivelyPlaying,
      hasVisual,
      handleStepFrame,
    };

    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
        const ks = keyStateRef.current;
        if (e.key === 'ArrowLeft' && !ks.isStatic) {
          e.preventDefault();
          ks.handleStepFrame(-1);
        } else if (e.key === 'ArrowRight' && !ks.isStatic) {
          e.preventDefault();
          ks.handleStepFrame(1);
        } else if (/^[0-9]$/.test(e.key)) {
          pointerRef.current.keyNum = Number(e.key);
          if (!ks.isActivelyPlaying && ks.hasVisual && glslInfoRef.current?.usesPointer) {
            renderFrameFnRef.current?.(ks.isStatic ? 0 : timeRef.current, false);
          }
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, []);

    const handleScrubStart = () => {
      if (isScrubbingRef.current) return;
      isScrubbingRef.current = true;
      wasPlayingBeforeScrubRef.current = hasAudio && audioPlaying;
      if (hasAudio && audioPlaying) {
        audioEngine.stop();
      }
    };

    const handleScrub = (nextT: number) => {
      const clamped = Math.max(0, Math.min(loopDuration, nextT));
      timeRef.current = clamped;
      syncScrubberUi(clamped);
      renderFrameFnRef.current?.(clamped, !isScrubbingRef.current);
      if (!isScrubbingRef.current) {
        setTime(clamped);
        if (hasAudio && audioPlaying && audioBufferRef.current && !audioStreamEngine.isPlaying()) {
          playActiveAudio(clamped, loopEnabledRef.current, () => setAudioPlaying(false));
        }
      }
    };

    const handleScrubEnd = () => {
      if (!isScrubbingRef.current) return;
      isScrubbingRef.current = false;
      rafAccRef.current = 0;
      rafLastRef.current = performance.now();
      const t = timeRef.current;
      setTime(t);
      syncScrubberUi(t);
      renderFrameFnRef.current?.(t, true);
      const shouldResume = wasPlayingBeforeScrubRef.current;
      wasPlayingBeforeScrubRef.current = false;
      if (hasAudio && shouldResume && audioBufferRef.current && !audioStreamEngine.isPlaying()) {
        playActiveAudio(t, loopEnabledRef.current, () => setAudioPlaying(false));
      }
    };

    // Wheel zoom centered at pointer in fullscreen mode, or interactive u_wheel otherwise
    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (!isFullscreen || e.shiftKey) {
        if (hasVisual && glslInfoRef.current?.usesPointer) {
          e.preventDefault();
          const delta = Math.max(-2, Math.min(2, -e.deltaY * 0.004));
          pointerRef.current.wheel = Math.max(-20, Math.min(20, pointerRef.current.wheel + delta));
          if (!isActivelyPlaying) {
            renderFrameFnRef.current?.(isStatic ? 0 : timeRef.current, false);
          }
        }
        return;
      }
      e.preventDefault();
      bumpControlsVisibility();

      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = clampZoom(viewZoomRef.current * factor);
      const canvasEl = effectiveHasVisual && useGpu ? glCanvasRef.current : canvasRef.current;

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

    const startPointerPulse = () => {
      if (pulseRafRef.current) cancelAnimationFrame(pulseRafRef.current);
      const loop = () => {
        if (isActivelyPlaying || exportingRef.current || !glslInfoRef.current?.usesPointer) {
          pulseRafRef.current = 0;
          return;
        }
        const p = pointerRef.current;
        const clickElapsed = p.clickAtMs >= 0 ? (performance.now() - p.clickAtMs) / 1000 : 999;
        renderFrameFnRef.current?.(isStatic ? 0 : timeRef.current, false);
        if (p.md > 0.5 || clickElapsed < 1.8) {
          pulseRafRef.current = requestAnimationFrame(loop);
        } else {
          pulseRafRef.current = 0;
        }
      };
      pulseRafRef.current = requestAnimationFrame(loop);
    };

    const updateInteractivePointer = (e: React.PointerEvent<HTMLDivElement>, mdValue?: number) => {
      const canvasEl = effectiveHasVisual && useGpu ? glCanvasRef.current : canvasRef.current;
      if (!canvasEl) return;
      const rect = canvasEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
      const nextMx = nx * scaleX;
      const nextMy = ny * scaleY;
      const p = pointerRef.current;
      const now = performance.now();
      if (p.lastMoveMs > 0) {
        const dt = Math.max(0.008, Math.min(0.2, (now - p.lastMoveMs) / 1000));
        const instVx = (nextMx - p.mx) / dt;
        const instVy = (nextMy - p.my) / dt;
        p.mvx = p.mvx * 0.6 + instVx * 0.4;
        p.mvy = p.mvy * 0.6 + instVy * 0.4;
      }
      p.mx = nextMx;
      p.my = nextMy;
      p.lastMoveMs = now;
      if (mdValue !== undefined) {
        p.md = mdValue;
        if (mdValue > 0.5) {
          p.clickX = nextMx;
          p.clickY = nextMy;
          p.clickAtMs = now;
          p.downAtMs = now;
        }
      }
      if (!isActivelyPlaying && hasVisual && glslInfoRef.current?.usesPointer) {
        renderFrameFnRef.current?.(isStatic ? 0 : timeRef.current, false);
        if (mdValue !== undefined && mdValue > 0.5) startPointerPulse();
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button, input')) return;
      if (e.button === 0) updateInteractivePointer(e, 1);
      if (!isFullscreen || e.button !== 0) return;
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
      updateInteractivePointer(e);
      if (isFullscreen) bumpControlsVisibility();
      if (!dragRef.current.active) return;
      const canvasEl = effectiveHasVisual && useGpu ? glCanvasRef.current : canvasRef.current;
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
      pointerRef.current.md = 0;
      pointerRef.current.downAtMs = -1;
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
          { id: 'mp4', label: 'MP4', group: 'Video + Audio', note: `${srcFps} fps` },
          { id: 'webm', label: 'WebM', group: 'Video + Audio', note: `${srcFps} fps` },
          { id: 'wav', label: 'WAV', group: 'Audio', note: 'Lossless 16-bit' },
          { id: 'mp3', label: 'MP3', group: 'Audio', note: '320 kbps' },
          { id: 'csv', label: 'CSV', group: 'Data', note: 'PCM samples' },
        ];
      }
      if (domain === 'curve') {
        if (hasAudio) {
          return [
            { id: 'mp4', label: 'MP4', group: 'Video + Audio', note: `${srcFps} fps` },
            { id: 'webm', label: 'WebM', group: 'Video + Audio', note: `${srcFps} fps` },
            { id: 'gif', label: 'GIF', group: 'Animation', note: 'Looping' },
            { id: 'spritesheet', label: 'Sprite Sheet', group: 'Animation', note: 'PNG grid' },
            { id: 'svg', label: 'SVG', group: 'Vector', note: 'Path geometry' },
            { id: 'png', label: 'PNG', group: 'Image', note: 'Lossless' },
            { id: 'jpg', label: 'JPG', group: 'Image', note: 'Compressed' },
            { id: 'webp', label: 'WebP', group: 'Image', note: 'Modern raster' },
            { id: 'wav', label: 'WAV', group: 'Audio', note: 'Lossless 16-bit' },
            { id: 'mp3', label: 'MP3', group: 'Audio', note: '320 kbps' },
            { id: 'csv', label: 'CSV', group: 'Data', note: 'XY points' },
          ];
        }
        return [
          { id: 'svg', label: 'SVG', group: 'Vector', note: 'Path geometry' },
          { id: 'png', label: 'PNG', group: 'Image', note: 'Lossless' },
          { id: 'jpg', label: 'JPG', group: 'Image', note: 'Compressed' },
          { id: 'webp', label: 'WebP', group: 'Image', note: 'Modern raster' },
          { id: 'mp4', label: 'MP4', group: 'Video', note: `${srcFps} fps` },
          { id: 'webm', label: 'WebM', group: 'Video', note: `${srcFps} fps` },
          { id: 'gif', label: 'GIF', group: 'Animation', note: 'Looping' },
          { id: 'spritesheet', label: 'Sprite Sheet', group: 'Animation', note: 'PNG grid' },
          { id: 'csv', label: 'CSV', group: 'Data', note: 'XY points' },
        ];
      }
      if (domain === 'av') {
        return [
          { id: 'mp4', label: 'MP4', group: 'Video + Audio', note: `GPU · ${srcFps} fps` },
          { id: 'webm', label: 'WebM', group: 'Video + Audio', note: `GPU · ${srcFps} fps` },
          { id: 'gif', label: 'GIF', group: 'Animation', note: 'Looping' },
          { id: 'spritesheet', label: 'Sprite Sheet', group: 'Animation', note: 'PNG grid' },
          { id: 'png', label: 'PNG', group: 'Image', note: 'GPU frame' },
          { id: 'jpg', label: 'JPG', group: 'Image', note: 'GPU frame' },
          { id: 'webp', label: 'WebP', group: 'Image', note: 'GPU frame' },
          { id: 'svg', label: 'SVG', group: 'Image', note: 'Wrapped SVG' },
          { id: 'glsl', label: 'GLSL', group: 'Code', note: '.frag shader' },
          { id: 'wav', label: 'WAV', group: 'Audio', note: 'Lossless 16-bit' },
          { id: 'mp3', label: 'MP3', group: 'Audio', note: '320 kbps' },
        ];
      }
      return [
        { id: 'png', label: 'PNG', group: 'Image', note: 'GPU render' },
        { id: 'jpg', label: 'JPG', group: 'Image', note: 'GPU render' },
        { id: 'webp', label: 'WebP', group: 'Image', note: 'GPU render' },
        { id: 'svg', label: 'SVG', group: 'Image', note: 'Wrapped SVG' },
        { id: 'mp4', label: 'MP4', group: 'Video', note: isStatic ? 'Hold frame' : `GPU · ${srcFps} fps` },
        { id: 'webm', label: 'WebM', group: 'Video', note: isStatic ? 'Hold frame' : `GPU · ${srcFps} fps` },
        { id: 'gif', label: 'GIF', group: 'Animation', note: 'Looping' },
        { id: 'spritesheet', label: 'Sprite Sheet', group: 'Animation', note: 'PNG grid' },
        { id: 'glsl', label: 'GLSL', group: 'Code', note: '.frag shader' },
      ];
    }, [domain, hasAudio, srcFps, isStatic]);

    useEffect(() => {
      onExportOptionsChange?.(exportOptions);
    }, [exportOptions, onExportOptionsChange]);

    // Dedicated offscreen GPU-accelerated export pipeline (never disrupts preview canvas!)
    const handleExportFormat = useCallback(
      async (
        format: ExportFormatId,
        override?: ExportResolutionOverride | RenderExportSettings
      ) => {
        if (!executor) return;
        const settings: Partial<RenderExportSettings> = override ?? {};
        const customBase = settings.filenameBase?.trim();
        const base = sanitizeBaseName(customBase ? customBase : programName);
        const filename = `${base}.${format}`;
        const job = exportJobStore.startJob({
          filename: format === 'glsl' ? `${base}.frag` : format === 'spritesheet' ? `${base}-sheet.png` : filename,
          format,
          cancellable: format === 'mp4' || format === 'webm' || format === 'mp3' || format === 'gif' || format === 'spritesheet',
        });

        // Resolve full Render Properties settings with sensible fallbacks
        const postMode = settings.postProcessMode ?? (ppEnabledRef.current ? 'inline' : 'off');
        const applyVisualPost = postMode !== 'off';
        const separatePostPass = postMode === 'after';
        const applyAudioPost = settings.applyAudioPost ?? ppEnabledRef.current;
        const includeAudio = settings.includeAudio ?? true;
        const effFps =
          typeof settings.fps === 'number' && Number.isFinite(settings.fps) && settings.fps > 0
            ? Math.max(1, Math.min(120, Math.round(settings.fps)))
            : srcFps;
        const effExposure =
          typeof settings.exposure === 'number' && Number.isFinite(settings.exposure)
            ? settings.exposure
            : (fbmslProgram?.render.exposure ?? 1.0);
        const effGamma =
          typeof settings.gamma === 'number' && Number.isFinite(settings.gamma)
            ? settings.gamma
            : (fbmslProgram?.render.gamma ?? 1.0);
        const scaleFilter = settings.scaleFilter ?? 'high';
        const imageSmoothing = scaleFilter !== 'pixelated';
        const effBgColor = settings.transparentBg ? undefined : settings.backgroundColor;
        const effImageQuality =
          typeof settings.imageQuality === 'number' && Number.isFinite(settings.imageQuality)
            ? Math.max(0.5, Math.min(1, settings.imageQuality))
            : undefined;
        const effMp3Bitrate = settings.mp3Bitrate ?? 320;
        const effSampleRate = settings.audioSampleRate ?? srcSampleRate;
        const effSpriteFrames =
          typeof settings.spriteFrames === 'number' && Number.isFinite(settings.spriteFrames)
            ? Math.max(4, Math.min(64, Math.round(settings.spriteFrames)))
            : 16;

        const hasExplicitRange =
          (settings.rangeStart !== null && settings.rangeStart !== undefined) ||
          (settings.rangeEnd !== null && settings.rangeEnd !== undefined);
        const clampedRange = clampRenderRange(settings.rangeStart, settings.rangeEnd, srcDuration);

        const prepareAudioBuffer = (sliceToRange: boolean): { buf: Float32Array; right?: Float32Array; sr: number } | null => {
          const rawL = applyAudioPost ? audioWetLeftRef.current : audioDryLeftRef.current;
          const rawR = applyAudioPost ? audioWetRightRef.current : audioDryRightRef.current;
          const hasPair = Boolean(rawL && rawR && rawL.length === rawR.length);
          const raw = hasPair
            ? rawL!
            : applyAudioPost
            ? (audioWetBufferRef.current ?? audioBufferRef.current)
            : (audioDryBufferRef.current ?? audioBufferRef.current);
          if (!raw || raw.length === 0) return null;
          let workingL = seamCrossfade && srcSampleRate > 0 ? applySeamCrossfade(raw, srcSampleRate, 20) : raw;
          let workingR = hasPair
            ? seamCrossfade && srcSampleRate > 0
              ? applySeamCrossfade(rawR!, srcSampleRate, 20)
              : rawR!
            : undefined;
          if (sliceToRange && hasExplicitRange && srcSampleRate > 0) {
            const startIdx = Math.max(0, Math.min(workingL.length - 1, Math.floor(clampedRange.start * srcSampleRate)));
            const endIdx = Math.max(startIdx + 1, Math.min(workingL.length, Math.ceil(clampedRange.end * srcSampleRate)));
            workingL = workingL.subarray(startIdx, endIdx);
            if (workingR) workingR = workingR.subarray(startIdx, endIdx);
          }
          if (effSampleRate !== srcSampleRate && effSampleRate > 0 && srcSampleRate > 0) {
            workingL = resampleLinear(workingL, srcSampleRate, effSampleRate);
            if (workingR) workingR = resampleLinear(workingR, srcSampleRate, effSampleRate);
          }
          return { buf: workingL, right: workingR, sr: effSampleRate };
        };

        // Pause live preview redraws and let the progress tray paint before GPU setup
        exportingRef.current = true;
        let offscreenGpu: WebGl2FieldRenderer | null = null;
        let offscreenCanvas2d: HTMLCanvasElement | null = null;
        // Reuse the live renderer's probed GPU texture limit instead of creating a throwaway WebGL2 context
        const maxGpuHint = gpuRef.current?.getMaxTextureSize() || (hasVisual ? 4096 : 8192);
        const exportSrcW =
          domain === 'audio'
            ? AUDIO_VIDEO_DEFAULT_WIDTH
            : Math.max(16, Math.min(8192, Math.round(renderConfig.width)));
        const exportSrcH =
          domain === 'audio'
            ? AUDIO_VIDEO_DEFAULT_HEIGHT
            : Math.max(16, Math.min(8192, Math.round(renderConfig.height)));

        const resolveDims = (forceEven = false) =>
          computeExportDimensions(exportSrcW, exportSrcH, override, maxGpuHint, forceEven);

        type DedicatedRenderer = {
          renderSync: (t: number) => HTMLCanvasElement | null;
          renderAsync?: (t: number, onPhase?: (detail: string) => void) => Promise<HTMLCanvasElement | null>;
        };

        const createDedicatedRenderer = (
          targetW: number,
          targetH: number,
          renderW = targetW,
          renderH = targetH,
          requireGpu = false
        ): DedicatedRenderer => {
          const glsl = glslInfoRef.current;
          const needsDownsample = renderW !== targetW || renderH !== targetH;
          const downCanvas = needsDownsample ? document.createElement('canvas') : null;
          if (downCanvas) {
            downCanvas.width = targetW;
            downCanvas.height = targetH;
          }
          const downCtx = downCanvas ? downCanvas.getContext('2d') : null;
          if (downCtx) {
            downCtx.imageSmoothingEnabled = imageSmoothing;
            if (imageSmoothing) downCtx.imageSmoothingQuality = 'high';
          }

          if (hasVisual && glsl) {
            const glC = document.createElement('canvas');
            glC.width = renderW;
            glC.height = renderH;
            const gpu = new WebGl2FieldRenderer(glC, true);
            if (!gpu.isAvailable()) {
              gpu.dispose();
              if (requireGpu) {
                throw new Error('WebGL2 GPU acceleration is unavailable for video export.');
              }
            } else {
              const linked =
                glsl.usesMultiPass && glsl.passes && glsl.passes.length > 0
                  ? gpu.setPasses(glsl.passes, glsl.dryPassIndex ?? -1, glsl.asciiAtlases, glsl.kernelTextures)
                  : gpu.setShader(glsl.fragmentShader, glsl.paramNames, glsl.usesFeedback);
              if (linked.ok) {
                if (userImageElRef.current) gpu.setUserImage(userImageElRef.current);
                offscreenGpu = gpu;
                const fxSnap = postFxRef.current;
                const applyFx = applyVisualPost && isPostFxActive(fxSnap);
                const fxCanvas = applyFx ? document.createElement('canvas') : null;
                if (fxCanvas) {
                  fxCanvas.width = targetW;
                  fxCanvas.height = targetH;
                }
                const fxCtx = fxCanvas ? fxCanvas.getContext('2d') : null;
                if (fxCtx) {
                  fxCtx.imageSmoothingEnabled = imageSmoothing;
                  if (imageSmoothing) fxCtx.imageSmoothingQuality = 'high';
                }
                const exportScopeArr = glsl.usesAudioScope ? new Float32Array(AUDIO_SCOPE_WIDTH * 2 * 4) : null;
                if (exportScopeArr && audioWetBufferRef.current) {
                  const activeMain = applyAudioPost ? audioWetBufferRef.current : (audioDryBufferRef.current ?? audioWetBufferRef.current);
                  buildAudioEnvelopeRow(activeMain, audioDryBufferRef.current, exportScopeArr, AUDIO_SCOPE_WIDTH);
                  const stftKey = `${audioKeyRef.current}:${applyAudioPost ? 'pp1' : 'pp0'}:${srcSampleRate}`;
                  if (!audioStftDataRef.current || audioStftDataRef.current.key !== stftKey) {
                    audioStftDataRef.current = {
                      key: stftKey,
                      rgba: buildAudioStftTexture(activeMain, srcSampleRate, AUDIO_STFT_COLS, AUDIO_STFT_ROWS),
                    };
                  }
                  gpu.setAudioStftTexture(audioStftDataRef.current.rgba, AUDIO_STFT_COLS, AUDIO_STFT_ROWS);
                }

                const buildUniforms = (t: number) => {
                  if (gpu.isContextLost()) {
                    throw new Error('WebGL2 context was lost during export.');
                  }
                  const bands =
                    userAudioBufRef.current
                      ? computeAudioBands(
                          userAudioBufRef.current,
                          userAudioSrRef.current,
                          userAudioBufRef.current.length > 0
                            ? t % (userAudioBufRef.current.length / Math.max(1, userAudioSrRef.current))
                            : t
                        )
                      : hasAudio && audioBufferRef.current
                      ? computeAudioBands(audioBufferRef.current, srcSampleRate, t)
                      : null;
                  if (exportScopeArr && audioWetBufferRef.current) {
                    const activeMain = applyAudioPost ? audioWetBufferRef.current : (audioDryBufferRef.current ?? audioWetBufferRef.current);
                    const dur = activeMain.length / Math.max(1, srcSampleRate);
                    updateAudioLiveRow(activeMain, audioDryBufferRef.current, srcSampleRate, t, dur, exportScopeArr, AUDIO_SCOPE_WIDTH);
                    gpu.setAudioScopeData(exportScopeArr, AUDIO_SCOPE_WIDTH, 2);
                  }
                  return {
                    width: renderW,
                    height: renderH,
                    time: isStatic ? 0 : t,
                    fps: effFps,
                    xOffset: renderConfig.xOffset,
                    yOffset: renderConfig.yOffset,
                    timeOffset: renderConfig.timeOffset,
                    frameOffset: renderConfig.frameOffset,
                    exposure: effExposure,
                    gamma: effGamma,
                    viewZoom: 1.0,
                    viewCenterX: 0.0,
                    viewCenterY: 0.0,
                    rms: bands?.rms ?? 0,
                    bass: bands?.bass ?? 0,
                    mid: bands?.mid ?? 0,
                    high: bands?.high ?? 0,
                    mx: pointerRef.current.mx,
                    my: pointerRef.current.my,
                    md: 0,
                    mvx: 0,
                    mvy: 0,
                    clickX: pointerRef.current.clickX,
                    clickY: pointerRef.current.clickY,
                    clickT: 999,
                    holdT: 0,
                    wheel: pointerRef.current.wheel,
                    keyNum: pointerRef.current.keyNum,
                    skipPost: !applyVisualPost,
                    params,
                  };
                };

                const finishCanvas = (t: number): HTMLCanvasElement => {
                  if (gpu.isContextLost()) {
                    throw new Error('WebGL2 context was lost during export.');
                  }
                  let sourceEl: HTMLCanvasElement = gpu.getCanvas();
                  if (downCanvas && downCtx) {
                    downCtx.clearRect(0, 0, targetW, targetH);
                    downCtx.drawImage(sourceEl, 0, 0, targetW, targetH);
                    sourceEl = downCanvas;
                  }
                  if (fxCanvas && fxCtx) {
                    fxCtx.clearRect(0, 0, targetW, targetH);
                    fxCtx.drawImage(sourceEl, 0, 0, targetW, targetH);
                    applyPostFxToCanvas(fxCanvas, fxSnap, t);
                    return fxCanvas;
                  }
                  return sourceEl;
                };

                const renderSync = (t: number): HTMLCanvasElement => {
                  gpu.draw(buildUniforms(t));
                  return finishCanvas(t);
                };

                const canTwoPass = separatePostPass && (gpu.hasPostPasses() || applyFx);
                const renderAsync = canTwoPass
                  ? async (t: number, onPhase?: (detail: string) => void): Promise<HTMLCanvasElement> => {
                      const u = buildUniforms(t);
                      if (gpu.hasPostPasses()) {
                        onPhase?.('Main pass');
                        const drewDry = gpu.drawDryToPostFbo(u);
                        await yieldMacrotask();
                        if (job.signal.aborted) {
                          throw new DOMException('Export cancelled.', 'AbortError');
                        }
                        if (drewDry) {
                          onPhase?.('Post-processing');
                          gpu.drawPostFromFbo(u);
                        } else {
                          gpu.draw(u);
                        }
                      } else {
                        onPhase?.('Main pass');
                        gpu.draw({ ...u, skipPost: true });
                        await yieldMacrotask();
                        if (job.signal.aborted) {
                          throw new DOMException('Export cancelled.', 'AbortError');
                        }
                        onPhase?.('Post-processing');
                      }
                      return finishCanvas(t);
                    }
                  : undefined;

                return { renderSync, renderAsync };
              }
              const linkErr = linked.error || 'Failed to compile GPU shader for export.';
              gpu.dispose();
              if (requireGpu) {
                throw new Error(`GPU shader failed during video export: ${linkErr}`);
              }
            }
          }

          // Fallback CPU offscreen canvas (used for curves or when WebGL2 is unavailable)
          const c2d = document.createElement('canvas');
          c2d.width = renderW;
          c2d.height = renderH;
          const ctx = c2d.getContext('2d');
          offscreenCanvas2d = c2d;
          const applyCpuFx = applyVisualPost && isPostFxActive(postFxRef.current);
          let audioExportCache: AudioVideoBackdropCache | null = null;
          const audioExportTheme =
            domain === 'audio'
              ? {
                  bgCol: readCssVar('--canvas-bg', '#090d14'),
                  gridCol: readCssVar('--canvas-grid', '#162032'),
                  axisCol: readCssVar('--canvas-axis', '#2a3952'),
                  accentCol: readCssVar('--accent-primary', '#2f81f7'),
                  textMuted: readCssVar('--text-muted', '#64748b'),
                  textPrimary: readCssVar('--text-primary', '#e2e8f0'),
                }
              : undefined;
          const audioExportOpts =
            settings.audioVideoVisuals ?? createAudioVisualDefaultsFromPreview(showSpectrumRef.current);
          const audioExportRawBuf = audioBufferRef.current;
          const audioExportDryRaw = audioDryBufferRef.current;
          const audioExportWetRaw = audioWetBufferRef.current;
          const audioExportHasPost = Boolean(
            executor.hasAudioPost &&
              audioExportDryRaw &&
              audioExportWetRaw &&
              audioExportDryRaw.length === audioExportWetRaw.length
          );
          const audioExportBuf =
            domain === 'audio' && audioExportRawBuf && seamCrossfade && srcSampleRate > 0
              ? applySeamCrossfade(audioExportRawBuf, srcSampleRate, 20)
              : audioExportRawBuf;
          const audioExportDryBuf =
            domain === 'audio' && audioExportDryRaw && seamCrossfade && srcSampleRate > 0
              ? applySeamCrossfade(audioExportDryRaw, srcSampleRate, 20)
              : audioExportDryRaw;
          const audioExportWetBuf =
            domain === 'audio' && audioExportWetRaw && seamCrossfade && srcSampleRate > 0
              ? applySeamCrossfade(audioExportWetRaw, srcSampleRate, 20)
              : audioExportWetRaw;

          const renderBase = (t: number): HTMLCanvasElement | null => {
            if (!ctx) return null;
            if (hasVisual) {
              const img = ctx.createImageData(renderW, renderH);
              executor.renderFieldBuffer(renderW, renderH, isStatic ? 0 : t, params, img.data, { skipPost: !applyVisualPost });
              ctx.putImageData(img, 0, 0);
            } else if (domain === 'audio' && audioExportBuf && audioExportBuf.length > 0) {
              audioExportCache = renderAudioVideoFrame(
                ctx,
                renderW,
                renderH,
                t,
                {
                  buf: audioExportBuf,
                  dryBuf: audioExportDryBuf,
                  wetBuf: audioExportWetBuf,
                  sampleRate: srcSampleRate,
                  duration: srcDuration,
                  bpm: activeBpm,
                  hasAudioPost: audioExportHasPost,
                  ppEnabled: applyAudioPost,
                  options: audioExportOpts,
                  theme: audioExportTheme,
                  cacheKeyPrefix: `export:${programName}:${renderW}x${renderH}`,
                },
                audioExportCache
              );
            } else if (domain === 'curve') {
              if (settings.transparentBg) {
                ctx.clearRect(0, 0, renderW, renderH);
              } else {
                ctx.fillStyle = effBgColor || readCssVar('--canvas-bg', '#090d14');
                ctx.fillRect(0, 0, renderW, renderH);
              }
              const cx = renderW / 2;
              const cy = renderH / 2;
              const sc = Math.min(renderW, renderH) * 0.42;
              ctx.strokeStyle = readCssVar('--canvas-grid', '#162032');
              ctx.lineWidth = Math.max(1, Math.min(renderW, renderH) / 512);
              for (let g = -4; g <= 4; g++) {
                const off = (g / 4) * sc;
                ctx.beginPath();
                ctx.moveTo(cx + off, 0);
                ctx.lineTo(cx + off, renderH);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, cy + off);
                ctx.lineTo(renderW, cy + off);
                ctx.stroke();
              }
              const accentFallback = readCssVar('--accent-primary', '#2f81f7');
              if (executor.hasColoredStrokes && executor.renderCurveStrokes) {
                const strokes = executor.renderCurveStrokes(720, isStatic ? 0 : t, params);
                drawColoredStrokes2d(ctx, strokes, renderW, renderH, accentFallback);
              } else {
                ctx.strokeStyle = accentFallback;
                ctx.lineWidth = Math.max(1.5, Math.min(renderW, renderH) / 256);
                const pts = executor.renderCurvePoints(720, isStatic ? 0 : t, params);
                ctx.beginPath();
                let started = false;
                for (let i = 0; i < pts.length / 2; i++) {
                  const px = cx + pts[i * 2] * sc;
                  const py = cy - pts[i * 2 + 1] * sc;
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
            let outEl: HTMLCanvasElement = c2d;
            if (downCanvas && downCtx) {
              downCtx.clearRect(0, 0, targetW, targetH);
              downCtx.drawImage(c2d, 0, 0, targetW, targetH);
              outEl = downCanvas;
            }
            return outEl;
          };

          return {
            renderSync: (t: number) => {
              const outEl = renderBase(t);
              if (outEl && applyCpuFx) {
                applyPostFxToCanvas(outEl, postFxRef.current, t);
              }
              return outEl;
            },
            renderAsync:
              separatePostPass && applyCpuFx
                ? async (t: number, onPhase?: (detail: string) => void) => {
                    onPhase?.('Main pass');
                    const outEl = renderBase(t);
                    await yieldMacrotask();
                    if (job.signal.aborted) {
                      throw new DOMException('Export cancelled.', 'AbortError');
                    }
                    if (outEl) {
                      onPhase?.('Post-processing');
                      applyPostFxToCanvas(outEl, postFxRef.current, t);
                    }
                    return outEl;
                  }
                : undefined,
          };
        };

        try {
          await yieldToUi();
          if (job.signal.aborted) {
            throw new DOMException('Export cancelled.', 'AbortError');
          }
          const hasVisualPostWork =
            applyVisualPost &&
            (Boolean(glslInfoRef.current?.passes?.some((p) => Boolean(p.postMeta?.isPost))) ||
              isPostFxActive(postFxRef.current));
          const hasAudioPostWork = applyAudioPost && Boolean(executor.hasAudioPost);
          const inlineRenderDetail = hasVisualPostWork ? 'Main + post' : undefined;

          if (format === 'png' || format === 'jpg' || format === 'webp') {
            job.update({
              status: 'rendering',
              progress: 35,
              detail: separatePostPass ? 'Main pass' : inlineRenderDetail,
            });
            const dims = resolveDims(false);
            const renderer = createDedicatedRenderer(dims.targetWidth, dims.targetHeight, dims.renderWidth, dims.renderHeight);
            await yieldToUi();
            const targetT = isStatic ? 0 : timeRef.current;
            let canvas: HTMLCanvasElement | null = null;
            if (glslInfoRef.current?.usesFeedback || glslInfoRef.current?.usesMultiPass) {
              for (let w = 0; w < 5; w++) {
                canvas = renderer.renderSync(Math.max(0, targetT - (5 - w) * (1 / effFps)));
                await yieldToUi();
              }
              canvas = renderer.renderAsync
                ? await renderer.renderAsync(targetT, (detail) =>
                    job.update({
                      status: detail === 'Post-processing' ? 'postprocessing' : 'rendering',
                      progress: detail === 'Post-processing' ? 62 : 48,
                      detail: detail === 'Post-processing' ? undefined : detail,
                    })
                  )
                : renderer.renderSync(targetT);
            } else {
              canvas = renderer.renderAsync
                ? await renderer.renderAsync(targetT, (detail) =>
                    job.update({
                      status: detail === 'Post-processing' ? 'postprocessing' : 'rendering',
                      progress: detail === 'Post-processing' ? 62 : 45,
                      detail: detail === 'Post-processing' ? undefined : detail,
                    })
                  )
                : renderer.renderSync(targetT);
            }
            if (!canvas) throw new Error('Offscreen canvas unavailable.');
            job.update({ status: 'encoding', progress: 76, detail: undefined });
            await yieldToUi();
            const res = await encodeRasterFromCanvas(canvas, format, {
              quality: effImageQuality,
              backgroundColor: effBgColor,
            });
            job.update({ status: 'saving', progress: 92 });
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'svg') {
            job.update({
              status: 'rendering',
              progress: 45,
              detail: separatePostPass ? 'Main pass' : inlineRenderDetail,
            });
            const dims = resolveDims(false);
            const targetT = isStatic ? 0 : timeRef.current;
            let res;
            if (domain === 'curve') {
              res =
                executor.hasColoredStrokes && executor.renderCurveStrokes
                  ? encodeCurveStrokesSvg(
                      executor.renderCurveStrokes(720, targetT, params),
                      dims.targetWidth,
                      dims.targetHeight,
                      programName
                    )
                  : encodeCurveSvg(
                      executor.renderCurvePoints(720, targetT, params),
                      dims.targetWidth,
                      dims.targetHeight,
                      programName
                    );
            } else {
              const renderer = createDedicatedRenderer(dims.targetWidth, dims.targetHeight, dims.renderWidth, dims.renderHeight);
              await yieldToUi();
              let c: HTMLCanvasElement | null = null;
              if (glslInfoRef.current?.usesFeedback || glslInfoRef.current?.usesMultiPass) {
                for (let w = 0; w < 5; w++) {
                  c = renderer.renderSync(Math.max(0, targetT - (5 - w) * (1 / effFps)));
                  await yieldToUi();
                }
                c = renderer.renderAsync
                  ? await renderer.renderAsync(targetT, (detail) =>
                      job.update({
                        status: detail === 'Post-processing' ? 'postprocessing' : 'rendering',
                        progress: detail === 'Post-processing' ? 68 : 50,
                        detail: detail === 'Post-processing' ? undefined : detail,
                      })
                    )
                  : renderer.renderSync(targetT);
              } else {
                c = renderer.renderAsync
                  ? await renderer.renderAsync(targetT, (detail) =>
                      job.update({
                        status: detail === 'Post-processing' ? 'postprocessing' : 'rendering',
                        progress: detail === 'Post-processing' ? 68 : 50,
                        detail: detail === 'Post-processing' ? undefined : detail,
                      })
                    )
                  : renderer.renderSync(targetT);
              }
              if (!c) throw new Error('Offscreen canvas unavailable.');
              res = encodeRasterWrappedSvg(c, programName);
            }
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'wav') {
            const audio = prepareAudioBuffer(true);
            if (!audio) throw new Error('Audio buffer unavailable.');
            const chLabel = audio.right ? 'Stereo' : 'Mono';
            job.update({
              status: 'encoding',
              progress: 60,
              detail: hasAudioPostWork ? `Post · ${chLabel} · ${audio.sr} Hz` : `${chLabel} · ${audio.sr} Hz`,
            });
            const res = encodeWav(audio.buf, audio.sr, audio.right);
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'mp3') {
            const audio = prepareAudioBuffer(true);
            if (!audio) throw new Error('Audio buffer unavailable.');
            const chLabel = audio.right ? 'Stereo' : 'Mono';
            const mp3Detail = hasAudioPostWork ? `Post · ${chLabel} · ${effMp3Bitrate} kbps` : `${chLabel} · ${effMp3Bitrate} kbps`;
            job.update({ status: 'encoding', progress: 5, detail: mp3Detail });
            const res = await encodeMp3(
              audio.buf,
              audio.sr,
              effMp3Bitrate,
              (pct) => job.update({ status: 'encoding', progress: pct, detail: mp3Detail }),
              job.signal,
              audio.right
            );
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'csv') {
            job.update({ status: 'encoding', progress: 55 });
            const audio = domain !== 'curve' ? prepareAudioBuffer(true) : null;
            const res =
              domain === 'curve'
                ? encodeCurveCsv(
                    executor.renderCurvePoints(720, isStatic ? 0 : timeRef.current, params)
                  )
                : audio
                ? encodeAudioCsv(audio.buf, audio.sr)
                : null;
            if (!res) throw new Error('No tabular data available for CSV export.');
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'mp4' || format === 'webm') {
            const dims = resolveDims(true);
            const vidStart = hasExplicitRange ? clampedRange.start : 0;
            const vidDur = hasExplicitRange
              ? Math.max(0.5, clampedRange.duration)
              : Math.max(0.5, isStatic ? Math.min(2.0, srcDuration) : srcDuration);
            const vidAudio = includeAudio && hasAudio ? prepareAudioBuffer(true) : null;
            job.update({
              status: 'rendering',
              progress: 2,
              detail: separatePostPass ? 'Main pass' : inlineRenderDetail,
            });
            const renderer = createDedicatedRenderer(dims.targetWidth, dims.targetHeight, dims.renderWidth, dims.renderHeight, true);
            await yieldToUi();
            const res = await exportVideo({
              format,
              width: dims.targetWidth,
              height: dims.targetHeight,
              fps: effFps,
              startTime: vidStart,
              duration: vidDur,
              quality: settings.quality ?? 'high',
              hardwareAcceleration: settings.hardwareAcceleration,
              scaleFilter,
              backgroundColor: effBgColor,
              audioBuffer: vidAudio?.buf ?? null,
              audioRightBuffer: vidAudio?.right ?? null,
              sampleRate: vidAudio?.sr ?? effSampleRate,
              maxDurationSec: domain === 'audio' ? MAX_AUDIO_VIDEO_DURATION_SEC : undefined,
              renderFrameAt: renderer.renderSync,
              asyncRenderFrameAt: renderer.renderAsync,
              signal: job.signal,
              onProgress: (pct, detail) => {
                const isPost = detail === 'Post-processing';
                job.update({
                  status: isPost ? 'postprocessing' : pct > 88 ? 'encoding' : 'rendering',
                  progress: pct,
                  detail: isPost ? undefined : detail ?? (pct <= 88 ? inlineRenderDetail : undefined),
                });
              },
            });
            job.update({ status: 'saving', progress: 99, detail: undefined });
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'glsl') {
            if (!glslInfoRef.current?.fragmentShader) throw new Error('No compiled GLSL shader available.');
            const res = encodeGlslFile(glslInfoRef.current.fragmentShader);
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'gif') {
            const gifStart = hasExplicitRange ? clampedRange.start : 0;
            const gifDur = hasExplicitRange
              ? Math.max(0.5, clampedRange.duration)
              : Math.max(0.5, isStatic ? 1.5 : loopDuration);
            job.update({ status: 'rendering', progress: 4, detail: inlineRenderDetail });
            const dims = resolveDims(false);
            const renderer = createDedicatedRenderer(dims.targetWidth, dims.targetHeight, dims.renderWidth, dims.renderHeight);
            await yieldToUi();
            const res = await exportAnimatedGif({
              width: dims.targetWidth,
              height: dims.targetHeight,
              fps: Math.min(24, effFps),
              startTime: gifStart,
              duration: gifDur,
              backgroundColor: effBgColor,
              renderFrameAt: renderer.renderSync,
              signal: job.signal,
              onProgress: (pct) => job.update({ status: pct > 65 ? 'encoding' : 'rendering', progress: pct }),
            });
            const saved = await platform.files.saveFile({
              filename: `${base}.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          } else if (format === 'spritesheet') {
            const sheetStart = hasExplicitRange ? clampedRange.start : 0;
            const sheetDur = hasExplicitRange
              ? Math.max(0.5, clampedRange.duration)
              : Math.max(0.5, isStatic ? 1.0 : loopDuration);
            job.update({ status: 'rendering', progress: 4 });
            const dims = resolveDims(false);
            const renderer = createDedicatedRenderer(dims.targetWidth, dims.targetHeight, dims.renderWidth, dims.renderHeight);
            await yieldToUi();
            const res = await exportSpriteSheet({
              width: dims.targetWidth,
              height: dims.targetHeight,
              startTime: sheetStart,
              duration: sheetDur,
              frameCount: effSpriteFrames,
              backgroundColor: effBgColor,
              renderFrameAt: renderer.renderSync,
              signal: job.signal,
              onProgress: (pct) => job.update({ status: pct > 90 ? 'encoding' : 'rendering', progress: pct }),
            });
            const saved = await platform.files.saveFile({
              filename: `${base}-sheet.${res.ext}`,
              content: res.blob,
              mime: res.mime,
            });
            job.complete(saved.filename, saved.byteSize);
          }
        } catch (err) {
          job.fail(err);
        } finally {
          exportingRef.current = false;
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
        renderConfig.width,
        renderConfig.height,
        srcFps,
        srcDuration,
        loopDuration,
        srcSampleRate,
        renderConfig.xOffset,
        renderConfig.yOffset,
        renderConfig.timeOffset,
        renderConfig.frameOffset,
        fbmslProgram?.render.exposure,
        fbmslProgram?.render.gamma,
        params,
        activeBpm,
        seamCrossfade,
      ]
    );

    useImperativeHandle(
      ref,
      () => ({
        exportFormat: handleExportFormat,
        getExportOptions: () => exportOptions,
        togglePlay: () => {
          if (isStatic || !executor) return;
          if (hasAudio) handleToggleAudio();
          else onToggleAnimate();
        },
        resetTime: handleResetTime,
        stepFrame: handleStepFrame,
        toggleBake: handleToggleBake,
        toggleCompareSnapshot: handleToggleCompareSnapshot,
        toggleSpectrum: () => setShowSpectrum((s) => !s),
        getAudioPreviewSnapshot: () => {
          const buf = audioBufferRef.current;
          if (!buf || buf.length === 0) return null;
          const dryBuf = audioDryBufferRef.current;
          const wetBuf = audioWetBufferRef.current;
          const hasAudioPost = Boolean(
            executor?.hasAudioPost && dryBuf && wetBuf && dryBuf.length === wetBuf.length
          );
          const safeDur =
            srcDuration > 0 && Number.isFinite(srcDuration)
              ? srcDuration
              : buf.length / Math.max(1, srcSampleRate);
          return {
            buf,
            dryBuf,
            wetBuf,
            sampleRate: srcSampleRate,
            duration: safeDur,
            currentTime: timeRef.current,
            bpm: activeBpm,
            hasAudioPost,
            ppEnabled: ppEnabledRef.current,
            showSpectrum: showSpectrumRef.current,
          };
        },
      }),
      [
        handleExportFormat,
        exportOptions,
        isStatic,
        executor,
        hasAudio,
        handleToggleAudio,
        handleResetTime,
        handleStepFrame,
        handleToggleBake,
        handleToggleCompareSnapshot,
        onToggleAnimate,
        srcDuration,
        srcSampleRate,
        activeBpm,
      ]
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
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={imgInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageUpload}
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => void handleAudioTrackUpload(e)}
            />

            {hasVisual && (
              <button
                type="button"
                onClick={() => (userImageName ? handleClearUserImage() : imgInputRef.current?.click())}
                title={userImageName ? `Loaded image: ${userImageName} (click to clear)` : 'Load local image texture for sample_img(u, v)'}
                aria-label={userImageName ? 'Clear image input' : 'Load image input'}
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
                style={{
                  backgroundColor: userImageName ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: userImageName ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: userImageName ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <ImageIcon className="w-3 h-3" />
              </button>
            )}

            <button
              type="button"
              onClick={() => (userAudioName ? handleClearUserAudio() : audioInputRef.current?.click())}
              title={userAudioName ? `Loaded track: ${userAudioName} (click to clear)` : 'Load local audio track for FFT bands'}
              aria-label={userAudioName ? 'Clear audio track' : 'Load audio track'}
              className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
              style={{
                backgroundColor: userAudioName ? 'var(--accent-soft)' : 'var(--bg-surface)',
                borderColor: userAudioName ? 'var(--accent-primary)' : 'var(--border-strong)',
                color: userAudioName ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              <Music className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={() => void handleToggleMic()}
              title={micError ?? (micActive ? 'Stop live microphone FFT input' : 'Enable live microphone FFT input')}
              aria-label="Toggle microphone input"
              className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
              style={{
                backgroundColor: micActive ? 'var(--accent-soft)' : 'var(--bg-surface)',
                borderColor: micActive ? 'var(--accent-primary)' : 'var(--border-strong)',
                color: micActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              {micActive ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
            </button>

            {domain === 'av' && (
              <button
                type="button"
                aria-pressed={avViewMode === 'audio'}
                onClick={() => setAvViewMode((m) => (m === 'visual' ? 'audio' : 'visual'))}
                title={avViewMode === 'audio' ? 'Switch back to A/V visual output' : 'View full A/V audio waveform / STFT output'}
                className="flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                style={{
                  backgroundColor: avViewMode === 'audio' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: avViewMode === 'audio' ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: avViewMode === 'audio' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <span>{avViewMode === 'audio' ? 'Audio' : 'Visual'}</span>
              </button>
            )}

            {(hasAudio || micActive || Boolean(userAudioName)) && (
              <>
                <button
                  type="button"
                  onClick={() => setShowSpectrum((s) => !s)}
                  title={showSpectrum ? 'Hide live FFT spectrum overlay' : 'Show live FFT spectrum overlay'}
                  aria-label="Toggle live audio spectrum"
                  className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: showSpectrum ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: showSpectrum ? 'var(--accent-primary)' : 'var(--border-strong)',
                    color: showSpectrum ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Activity className="w-3 h-3" />
                </button>
                {hasAudio && (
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
                )}
              </>
            )}

            {domain !== 'audio' && (
              <div className="relative flex items-center gap-1">
                {isStatic && (
                  <button
                    type="button"
                    aria-pressed={ppEnabled}
                    onClick={() => setPpEnabled((v) => !v)}
                    title={ppEnabled ? 'Bypass post-processing & Post-FX' : 'Enable post-processing & Post-FX'}
                    className="flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                    style={{
                      backgroundColor: ppEnabled ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: ppEnabled ? 'var(--accent-primary)' : 'var(--border-strong)',
                      color: ppEnabled ? 'var(--accent-primary)' : 'var(--text-muted)',
                    }}
                  >
                    <span>PP</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFxOpen((v) => !v)}
                  title="Non-destructive Post-FX grading (exposure, gamma, saturation, bloom, vignette, grain)"
                  aria-label="Post-FX grading"
                  className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: (ppEnabled && isPostFxActive(postFx)) || fxOpen ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: (ppEnabled && isPostFxActive(postFx)) || fxOpen ? 'var(--accent-primary)' : 'var(--border-strong)',
                    color: (ppEnabled && isPostFxActive(postFx)) || fxOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Sliders className="w-3 h-3" />
                </button>
                {fxOpen && (
                  <div
                    className="absolute right-0 mt-1.5 top-full w-60 rounded-lg border shadow-2xl p-3 z-40 space-y-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-1.5 font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={postFx.enabled}
                          onChange={(e) => setPostFx((f) => ({ ...f, enabled: e.target.checked }))}
                        />
                        Post-FX
                      </label>
                      <button
                        type="button"
                        onClick={() => setPostFx(DEFAULT_POST_FX)}
                        className="text-[10px] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Reset
                      </button>
                    </div>
                    {!ppEnabled && (
                      <div
                        className="text-[10px] font-mono-code py-1 px-1.5 rounded border"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        Bypassed by PP toggle
                      </div>
                    )}
                    {(
                      [
                        { key: 'exposure', label: 'Exposure', min: 0.5, max: 2.0, step: 0.05 },
                        { key: 'gamma', label: 'Gamma', min: 0.6, max: 2.2, step: 0.05 },
                        { key: 'saturation', label: 'Saturation', min: 0.0, max: 2.0, step: 0.05 },
                        { key: 'bloom', label: 'Bloom', min: 0.0, max: 1.0, step: 0.05 },
                        { key: 'vignette', label: 'Vignette', min: 0.0, max: 1.0, step: 0.05 },
                        { key: 'grain', label: 'Grain', min: 0.0, max: 0.4, step: 0.02 },
                      ] as const
                    ).map((s) => (
                      <div key={s.key} className="space-y-0.5">
                        <div className="flex justify-between font-mono-code text-[10px]">
                          <span style={{ color: 'var(--text-secondary)' }}>{s.label}</span>
                          <span style={{ color: 'var(--accent-primary)' }}>{postFx[s.key].toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          step={s.step}
                          value={postFx[s.key]}
                          onChange={(e) =>
                            setPostFx((f) => ({
                              ...f,
                              enabled: true,
                              [s.key]: Number(e.target.value),
                            }))
                          }
                          className="continuum-slider w-full"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {executor && domain !== 'audio' && (
              <button
                type="button"
                onClick={handleToggleCompareSnapshot}
                title={compareActive ? 'Clear A/B compare snapshot' : 'Pin current frame for A/B wipe compare'}
                aria-label="Toggle A/B compare snapshot"
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
                style={{
                  backgroundColor: compareActive ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: compareActive ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: compareActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <Columns2 className="w-3 h-3" />
              </button>
            )}

            {isFullscreen && fullscreenSidebarContent && (
              <button
                type="button"
                onClick={() => setFsSidebarOpen((v) => !v)}
                aria-expanded={fsSidebarOpen}
                aria-label={fsSidebarOpen ? 'Hide fullscreen sidebar' : 'Show fullscreen sidebar'}
                title={fsSidebarOpen ? 'Hide properties, parameters & inspector' : 'Show properties, parameters & inspector'}
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors shrink-0 cursor-pointer"
                style={{
                  backgroundColor: fsSidebarOpen ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: fsSidebarOpen ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: fsSidebarOpen ? 'var(--accent-primary)' : '#f1f5f9',
                }}
              >
                {fsSidebarOpen ? <PanelRightClose className="w-3 h-3" /> : <PanelRightOpen className="w-3 h-3" />}
              </button>
            )}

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

        {/* Aspect-Ratio-Preserving Output Stage (+ Fullscreen Slideable Sidebar) */}
        <div className={isFullscreen ? 'relative flex-1 min-h-0 flex overflow-hidden' : 'contents'}>
        <div
          ref={stageRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => isFullscreen && resetView()}
          style={
            isFullscreen
              ? {
                  marginRight:
                    fsSidebarOpen && fullscreenSidebarContent && fullscreenSidebarAware
                      ? `${fsSidebarWidth}px`
                      : '0px',
                  padding:
                    fsSidebarOpen && fullscreenSidebarContent && fullscreenSidebarAware
                      ? '28px'
                      : '20px',
                  containerType: 'size',
                  transitionProperty: isResizingFsSidebar ? 'none' : 'margin-right, padding',
                  transitionDuration: isResizingFsSidebar ? '0ms' : '300ms',
                  transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                }
              : undefined
          }
          className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden ${
            isFullscreen
              ? isDragging
                ? 'cursor-grabbing select-none'
                : 'cursor-grab select-none'
              : 'p-4'
          }`}
        >
          {!executor ? (
            <div className="flex flex-col items-center gap-2 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              {(isLoadingCompiler || isCompiling) && (
                <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent-primary)' }} />
              )}
              <span>
                {isLoadingCompiler
                  ? 'Loading compiler…'
                  : isCompiling
                  ? `Compiling${loadingLabel ? ` ${loadingLabel}` : ''}…`
                  : 'Fix compile diagnostics to synthesize output.'}
              </span>
            </div>
          ) : (
            <div
              className="relative max-w-full max-h-full flex items-center justify-center"
              style={
                isFullscreen
                  ? {
                      aspectRatio: effectiveAudioView ? '16 / 9' : `${srcWidth} / ${srcHeight}`,
                      width: `min(100cqw, calc(100cqh * ${
                        effectiveAudioView ? 16 / 9 : srcWidth / Math.max(1, srcHeight)
                      }))`,
                      maxWidth: '100%',
                      maxHeight: '100%',
                    }
                  : undefined
              }
            >
              <canvas
                ref={glCanvasRef}
                style={{
                  aspectRatio: `${srcWidth} / ${srcHeight}`,
                  borderColor: isFullscreen ? 'rgba(255,255,255,0.12)' : 'var(--border-subtle)',
                  backgroundColor: 'var(--canvas-bg)',
                  display: effectiveHasVisual && useGpu && !showingCachedGpuRef.current ? undefined : 'none',
                  filter: ppEnabled ? buildCssFilterForPostFx(postFx) : undefined,
                  ...cssTransformStyle,
                }}
                className={
                  isFullscreen
                    ? 'w-full h-full rounded border object-contain'
                    : 'max-w-full max-h-full w-auto h-auto rounded border object-contain'
                }
              />
              <canvas
                ref={canvasRef}
                style={{
                  aspectRatio: effectiveAudioView ? '16 / 9' : `${srcWidth} / ${srcHeight}`,
                  borderColor: isFullscreen ? 'rgba(255,255,255,0.12)' : 'var(--border-subtle)',
                  backgroundColor: 'var(--canvas-bg)',
                  display: effectiveHasVisual && useGpu && !showingCachedGpuRef.current ? 'none' : undefined,
                  filter: ppEnabled ? buildCssFilterForPostFx(postFx) : undefined,
                  ...cssTransformStyle,
                }}
                className={
                  isFullscreen
                    ? 'w-full h-full rounded border object-contain'
                    : 'max-w-full max-h-full w-auto h-auto rounded border object-contain'
                }
              />

              {/* Non-destructive live vignette overlay */}
              {ppEnabled && isPostFxActive(postFx) && postFx.vignette > 0.01 && (
                <div
                  className="pointer-events-none absolute inset-0 rounded"
                  style={{
                    background: `radial-gradient(circle, rgba(0,0,0,0) 45%, rgba(0,0,0,${Math.min(0.9, postFx.vignette * 0.85).toFixed(3)}) 100%)`,
                  }}
                />
              )}

              {/* Subtle non-blocking audio synthesis progress readout */}
              {audioSynthProgress !== null && (
                <div
                  className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 px-2 py-1 rounded border text-[10.5px] font-mono-code tabular-nums"
                  style={{
                    backgroundColor: 'rgba(9, 13, 20, 0.82)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" style={{ color: 'var(--accent-primary)' }} />
                  <span>Synthesizing audio… {audioSynthProgress}%</span>
                </div>
              )}

              {/* A/B Wipe Compare Snapshot Overlay */}
              {compareActive && (
                <div
                  className="absolute inset-0 rounded overflow-hidden"
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return;
                    e.stopPropagation();
                    compareDragRef.current = true;
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) setCompareSplit(Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width)));
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!compareDragRef.current) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) setCompareSplit(Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width)));
                  }}
                  onPointerUp={(e) => {
                    if (!compareDragRef.current) return;
                    compareDragRef.current = false;
                    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                  }}
                  style={{ cursor: 'ew-resize' }}
                >
                  <canvas
                    ref={compareCanvasRef}
                    className="w-full h-full object-contain pointer-events-none"
                    style={{ clipPath: `inset(0 ${(1 - compareSplit) * 100}% 0 0)` }}
                  />
                  <div
                    className="pointer-events-none absolute inset-y-0 w-px bg-white/90 shadow-[0_0_6px_rgba(0,0,0,0.85)]"
                    style={{ left: `${compareSplit * 100}%` }}
                  />
                  <span className="pointer-events-none absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-mono-code text-white">
                    A
                  </span>
                  <span className="pointer-events-none absolute top-2 right-8 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-mono-code text-white">
                    B
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCompareActive(false);
                    }}
                    title="Clear compare snapshot"
                    aria-label="Clear compare snapshot"
                    className="absolute top-1.5 right-1.5 w-5 h-5 rounded bg-black/70 hover:bg-black/90 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Live Audio FFT Spectrum Overlay (for visual+audio; audio-only draws full STFT spectrogram) */}
              {showSpectrum && !effectiveAudioView && (hasAudio || micActive || Boolean(userAudioName)) && (
                <canvas
                  ref={spectrumCanvasRef}
                  width={480}
                  height={96}
                  className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-16 rounded-b"
                />
              )}
            </div>
          )}

          {/* Fullscreen Auto-Hiding Floating Scrim Control Bar */}
          {isFullscreen && executor && (
            <div
              onMouseEnter={() => {
                setControlsVisible(true);
                if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
              }}
              className={`absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap md:flex-nowrap items-center gap-2 px-3 py-1.5 rounded-lg border backdrop-blur-md transition-opacity duration-200 max-w-[calc(100%-2rem)] ${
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

              {/* Timeline Scrubber with RAM cache fill */}
              {!isStatic && (
                <div className="flex items-center gap-2 min-w-[210px] sm:min-w-[270px]">
                  <div className="relative flex-1 flex flex-col justify-center">
                    {beatRuler && (
                      <div className="pointer-events-none relative w-full h-3 mb-0.5 select-none">
                        {beatRuler.beats.map((pct, i) => (
                          <span
                            key={`fs-bt-${i}`}
                            className="absolute bottom-0 w-px h-1 bg-white/25"
                            style={{ left: `${pct}%` }}
                          />
                        ))}
                        {beatRuler.bars.map((b) => (
                          <span
                            key={`fs-bar-${b.bar}`}
                            className="absolute bottom-0 flex flex-col items-start leading-none"
                            style={{ left: `${b.pct}%` }}
                          >
                            <span className="font-mono-code text-[8px] text-sky-300/85 translate-x-0.5 -mb-0.5">
                              {b.bar}
                            </span>
                            <span className="w-px h-1.5 bg-sky-300/60" />
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="relative flex items-center h-4">
                      {domain !== 'audio' && (
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[4px] rounded overflow-hidden bg-white/15">
                          <div
                            ref={fullscreenCacheBarRef}
                            className="h-full transition-[width] duration-150"
                            style={{ width: '0%', backgroundColor: 'rgba(125, 211, 252, 0.45)' }}
                          />
                        </div>
                      )}
                      <input
                        ref={fullscreenScrubberInputRef}
                        type="range"
                        aria-label="Timeline scrubber"
                        min={0}
                        max={loopDuration}
                        step={0.001}
                        defaultValue={0}
                        onPointerDown={handleScrubStart}
                        onPointerUp={handleScrubEnd}
                        onPointerCancel={handleScrubEnd}
                        onBlur={handleScrubEnd}
                        onChange={(e) => handleScrub(Number(e.target.value))}
                        className={`continuum-slider relative z-10 w-full ${domain !== 'audio' ? 'continuum-slider-cached' : ''}`}
                      />
                    </div>
                  </div>
                  <span
                    ref={fullscreenCacheReadoutRef}
                    className="font-mono-code text-[11px] tabular-nums text-slate-300 whitespace-nowrap"
                  />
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
                <span className="hidden md:inline text-[10px] font-mono-code text-slate-400 pl-1 whitespace-nowrap shrink-0">
                  {useGpuZoom ? 'GPU Crisp' : 'Video Pan'}
                </span>
              </div>

              {/* Divider */}
              <div className="h-5 w-px bg-white/15" />

              {/* Unified PP Bypass Toggle */}
              <button
                type="button"
                aria-pressed={ppEnabled}
                onClick={() => setPpEnabled((v) => !v)}
                title={ppEnabled ? 'Bypass post-processing & Post-FX' : 'Enable post-processing & Post-FX'}
                className="flex items-center gap-1 px-2 h-7 rounded border font-mono-code text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                style={{
                  backgroundColor: ppEnabled ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.08)',
                  borderColor: ppEnabled ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.16)',
                  color: ppEnabled ? 'var(--accent-primary)' : '#94a3b8',
                }}
              >
                <span>PP</span>
              </button>

              {/* Fullscreen Sidebar Toggle */}
              {fullscreenSidebarContent && (
                <button
                  type="button"
                  aria-expanded={fsSidebarOpen}
                  aria-label={fsSidebarOpen ? 'Close fullscreen sidebar' : 'Open fullscreen sidebar'}
                  onClick={() => setFsSidebarOpen((v) => !v)}
                  title={fsSidebarOpen ? 'Close sidebar' : 'Open output properties, parameters & inspector'}
                  className="flex items-center gap-1 px-2 h-7 rounded border font-mono-code text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                  style={{
                    backgroundColor: fsSidebarOpen ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.08)',
                    borderColor: fsSidebarOpen ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.16)',
                    color: fsSidebarOpen ? 'var(--accent-primary)' : '#e2e8f0',
                  }}
                >
                  {fsSidebarOpen ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
                  <span>Sidebar</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Fullscreen Slideable & Resizable Right Sidebar */}
        {isFullscreen && fullscreenSidebarContent && (
          <aside
            aria-label="Fullscreen output properties, parameters, and inspector"
            aria-hidden={!fsSidebarOpen}
            className={`absolute top-0 right-0 bottom-0 z-30 flex flex-col border-l shadow-2xl ${
              fsSidebarOpen ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
            style={{
              width: `${fsSidebarWidth}px`,
              maxWidth: '92vw',
              backgroundColor: 'var(--bg-panel)',
              borderColor: 'var(--border-strong)',
              transform: fsSidebarOpen ? 'translateX(0)' : 'translateX(100%)',
              transitionProperty: isResizingFsSidebar ? 'none' : 'transform',
              transitionDuration: isResizingFsSidebar ? '0ms' : '300ms',
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {/* Left Drag Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize fullscreen sidebar"
              title="Drag to resize · Double-click to reset width"
              onPointerDown={startFsSidebarResize}
              onDoubleClick={() => setFsSidebarWidth(360)}
              className="absolute top-0 bottom-0 -left-1 w-2 cursor-col-resize z-40 hover:bg-[var(--accent-primary)]/40 transition-colors"
            />
            <div
              className="shrink-0 flex items-center justify-between gap-2 px-3 h-9 border-b"
              style={{
                backgroundColor: 'var(--bg-header)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <span className="text-[11px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                Properties &amp; Inspector
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {onToggleFullscreenSidebarAware && (
                  <button
                    type="button"
                    aria-pressed={fullscreenSidebarAware}
                    aria-label="Toggle fullscreen sidebar awareness"
                    title={
                      fullscreenSidebarAware
                        ? 'Sidebar awareness On (slides & scales view with margin) — click for overlay mode'
                        : 'Sidebar awareness Off (overlay mode) — click to slide & scale view'
                    }
                    onClick={onToggleFullscreenSidebarAware}
                    className="h-6 px-2 rounded border text-[10px] font-mono-code font-medium cursor-pointer transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: fullscreenSidebarAware ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: fullscreenSidebarAware ? 'var(--accent-primary)' : 'var(--border-subtle)',
                      color: fullscreenSidebarAware ? 'var(--accent-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {fullscreenSidebarAware ? 'Shift' : 'Overlay'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFsSidebarOpen(false)}
                  aria-label="Close fullscreen sidebar"
                  title="Close sidebar"
                  className="flex items-center justify-center w-6 h-6 rounded border cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {fullscreenSidebarContent}
            </div>
          </aside>
        )}
        </div>

        {/* Inline Transport & Timeline Scrubber for Standard Viewport */}
        {!isFullscreen && !isStatic && executor && (
          <div
            className="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-1.5 min-h-[36px] border-t"
            style={{
              backgroundColor: 'var(--bg-header)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleStepFrame(-1)}
                title="Previous frame (←)"
                aria-label="Previous frame"
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => (hasAudio ? handleToggleAudio() : onToggleAnimate())}
                disabled={!executor}
                title={isActivelyPlaying ? 'Pause' : 'Play'}
                aria-label={isActivelyPlaying ? 'Pause' : 'Play'}
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer disabled:opacity-40 focus:outline-none focus-visible:ring-1"
                style={{
                  backgroundColor: isActivelyPlaying
                    ? hasAudio
                      ? 'rgba(16, 185, 129, 0.18)'
                      : 'var(--accent-soft)'
                    : 'var(--bg-surface)',
                  borderColor: isActivelyPlaying
                    ? hasAudio
                      ? 'rgba(16, 185, 129, 0.45)'
                      : 'var(--accent-primary)'
                    : 'var(--border-strong)',
                  color: isActivelyPlaying
                    ? hasAudio
                      ? '#10b981'
                      : 'var(--accent-primary)'
                    : 'var(--text-primary)',
                }}
              >
                {isActivelyPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => handleStepFrame(1)}
                title="Next frame (→)"
                aria-label="Next frame"
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ChevronRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleResetTime}
                disabled={!executor}
                title="Stop and reset playback clock to 0.00s"
                aria-label="Stop and reset playback"
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer disabled:opacity-40 focus:outline-none focus-visible:ring-1"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setLoopEnabled((l) => !l)}
                title={loopEnabled ? 'Loop playback enabled' : 'Loop playback disabled'}
                aria-label="Toggle loop playback"
                className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer"
                style={{
                  backgroundColor: loopEnabled ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: loopEnabled ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: loopEnabled ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                <Repeat className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setLoopRange((prev) => ({ ...prev, a: prev.a !== null && Math.abs(prev.a - timeRef.current) < 0.05 ? null : timeRef.current }))}
                title={loopRange.a !== null ? `Loop In A: ${loopRange.a.toFixed(2)}s (click to move/clear)` : 'Set loop In point A'}
                className="flex items-center justify-center px-1.5 h-6 rounded border font-mono-code text-[10px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: loopRange.a !== null ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: loopRange.a !== null ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: loopRange.a !== null ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                [
              </button>
              <button
                type="button"
                onClick={() => setLoopRange((prev) => ({ ...prev, b: prev.b !== null && Math.abs(prev.b - timeRef.current) < 0.05 ? null : timeRef.current }))}
                title={loopRange.b !== null ? `Loop Out B: ${loopRange.b.toFixed(2)}s (click to move/clear)` : 'Set loop Out point B'}
                className="flex items-center justify-center px-1.5 h-6 rounded border font-mono-code text-[10px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: loopRange.b !== null ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: loopRange.b !== null ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: loopRange.b !== null ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                ]
              </button>
              {(loopRange.a !== null || loopRange.b !== null) && (
                <button
                  type="button"
                  onClick={() => setLoopRange({ a: null, b: null })}
                  title="Clear A–B loop range"
                  className="flex items-center justify-center w-5 h-6 rounded text-[10px] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="relative flex-1 min-w-[90px] flex flex-col justify-center">
              {beatRuler && (
                <div
                  className="pointer-events-none relative w-full h-3 mb-0.5 select-none"
                  title={`${Math.round(beatRuler.bpm)} BPM · ${beatRuler.barCountExact.toFixed(beatRuler.barCountExact % 1 === 0 ? 0 : 2)} bars`}
                >
                  {beatRuler.beats.map((pct, i) => (
                    <span
                      key={`bt-${i}`}
                      className="absolute bottom-0 w-px h-1"
                      style={{ left: `${pct}%`, backgroundColor: 'var(--border-strong)' }}
                    />
                  ))}
                  {beatRuler.bars.map((b) => (
                    <span
                      key={`bar-${b.bar}`}
                      className="absolute bottom-0 flex flex-col items-start leading-none"
                      style={{ left: `${b.pct}%` }}
                    >
                      <span
                        className="font-mono-code text-[8px] font-semibold translate-x-0.5 -mb-0.5"
                        style={{ color: 'var(--accent-primary)', opacity: 0.85 }}
                      >
                        B{b.bar}
                      </span>
                      <span
                        className="w-px h-1.5"
                        style={{ backgroundColor: 'var(--accent-primary)', opacity: 0.65 }}
                      />
                    </span>
                  ))}
                </div>
              )}
              <div className="relative flex items-center h-4">
                {domain !== 'audio' && (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[4px] rounded overflow-hidden"
                    style={{ backgroundColor: 'var(--slider-track)' }}
                  >
                    <div
                      ref={cacheBarRef}
                      className="h-full transition-[width] duration-150"
                      style={{
                        width: '0%',
                        backgroundColor: 'var(--accent-primary)',
                        opacity: 0.42,
                      }}
                    />
                    {loopRange.a !== null && loopRange.b !== null && loopDuration > 0 && (
                      <div
                        className="absolute inset-y-0"
                        style={{
                          left: `${(Math.min(loopRange.a, loopRange.b) / loopDuration) * 100}%`,
                          width: `${(Math.abs(loopRange.b - loopRange.a) / loopDuration) * 100}%`,
                          backgroundColor: '#10b981',
                          opacity: 0.55,
                        }}
                      />
                    )}
                  </div>
                )}
                <input
                  ref={scrubberInputRef}
                  type="range"
                  aria-label="Timeline scrubber"
                  min={0}
                  max={loopDuration}
                  step={0.001}
                  defaultValue={0}
                  onPointerDown={handleScrubStart}
                  onPointerUp={handleScrubEnd}
                  onPointerCancel={handleScrubEnd}
                  onBlur={handleScrubEnd}
                  onChange={(e) => handleScrub(Number(e.target.value))}
                  className={`continuum-slider relative z-10 w-full min-w-0 ${domain !== 'audio' ? 'continuum-slider-cached' : ''}`}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <select
                aria-label="Playback speed"
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value))}
                className="h-6 px-1 rounded border font-mono-code text-[10px] cursor-pointer focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                {[0.25, 0.5, 1, 1.5, 2].map((r) => (
                  <option key={r} value={r}>{r}×</option>
                ))}
              </select>

              <button
                type="button"
                aria-pressed={ppEnabled}
                onClick={() => setPpEnabled((v) => !v)}
                title={ppEnabled ? 'Bypass post-processing & Post-FX' : 'Enable post-processing & Post-FX'}
                className="flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                style={{
                  backgroundColor: ppEnabled ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: ppEnabled ? 'var(--accent-primary)' : 'var(--border-strong)',
                  color: ppEnabled ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                <span>PP</span>
              </button>

              {hasAudio && (
                <>
                  <button
                    type="button"
                    aria-pressed={seamCrossfade}
                    onClick={() => setSeamCrossfade((v) => !v)}
                    title={
                      audioVerifierInfo?.loopInfo && !audioVerifierInfo.loopInfo.isBarAligned
                        ? `Apply 20ms equal-power loop seam crossfade · Note: ${audioVerifierInfo.loopInfo.bars.toFixed(2)} bars at ${audioVerifierInfo.loopInfo.bpm} BPM (try ${audioVerifierInfo.loopInfo.exactDuration.toFixed(2)}s)`
                        : audioVerifierInfo?.unwrappedDelay
                        ? 'Apply 20ms loop seam crossfade · Tip: delay_echo is unwrapped (use delay_wrap for seamless tails)'
                        : 'Apply 20ms equal-power loop seam crossfade for click-free looping'
                    }
                    className="relative flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                    style={{
                      backgroundColor: seamCrossfade ? 'rgba(16, 185, 129, 0.16)' : 'var(--bg-surface)',
                      borderColor: seamCrossfade ? 'rgba(16, 185, 129, 0.5)' : 'var(--border-strong)',
                      color: seamCrossfade ? '#10b981' : 'var(--text-secondary)',
                    }}
                  >
                    <span>XF</span>
                    {Boolean((audioVerifierInfo?.loopInfo && !audioVerifierInfo.loopInfo.isBarAligned) || audioVerifierInfo?.unwrappedDelay) && (
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: '#f59e0b' }}
                      />
                    )}
                  </button>

                  {streamSupported && (
                    <button
                      type="button"
                      aria-pressed={streamMode}
                      onClick={() => {
                        if (audioPlaying) {
                          audioEngine.stop();
                          audioStreamEngine.stop();
                          setAudioPlaying(false);
                        }
                        setStreamMode((v) => !v);
                      }}
                      title={streamMode ? 'Real-time AudioWorklet streaming enabled (live slider tweaks, instant start)' : 'Switch to real-time AudioWorklet streaming playback'}
                      className="flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors shrink-0"
                      style={{
                        backgroundColor: streamMode ? 'rgba(14, 165, 233, 0.16)' : 'var(--bg-surface)',
                        borderColor: streamMode ? 'rgba(14, 165, 233, 0.5)' : 'var(--border-strong)',
                        color: streamMode ? '#0ea5e9' : 'var(--text-secondary)',
                      }}
                    >
                      <Radio className="w-3 h-3" />
                      <span className="hidden sm:inline">Live</span>
                    </button>
                  )}

                  <div ref={stemsMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setStemsMenuOpen((v) => !v)}
                      title={isStereoOutput ? 'Export Stereo Master or 3-band stems (Bass / Mid / High)' : 'Export Master or 3-band stems (Bass / Mid / High)'}
                      className="flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors"
                      style={{
                        backgroundColor: stemsMenuOpen ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: stemsMenuOpen ? 'var(--accent-primary)' : 'var(--border-strong)',
                        color: stemsMenuOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <Download className="w-3 h-3" />
                      <span className="hidden sm:inline">Stems</span>
                    </button>
                    {stemsMenuOpen && (
                      <div
                        className="absolute right-0 bottom-8 z-50 min-w-[146px] rounded border shadow-lg py-1 font-mono-code text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-elevated, var(--bg-surface))',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {[
                          { id: 'master' as const, label: isStereoOutput ? 'Master (Stereo WAV)' : 'Master (WAV)' },
                          { id: 'low' as const, label: 'Bass (<220 Hz)' },
                          { id: 'mid' as const, label: 'Mid (220–2.6k)' },
                          { id: 'high' as const, label: 'High (>2.6 kHz)' },
                          { id: 'all' as const, label: 'Export All 3 Bands' },
                        ].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => void handleExportStem(item.id)}
                            className="w-full text-left px-2.5 py-1.5 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {domain !== 'audio' && !usesFeedbackRef.current && (
                <button
                  type="button"
                  onClick={handleToggleBake}
                  title={isBaking ? 'Cancel pre-render bake' : 'Pre-render animation frames into RAM cache'}
                  className="flex items-center gap-1 px-1.5 h-6 rounded border font-mono-code text-[10px] cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: isBaking ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: isBaking ? 'var(--accent-primary)' : 'var(--border-strong)',
                    color: isBaking ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Layers className="w-3 h-3" />
                  <span>{isBaking ? `${bakePct}%` : 'Bake'}</span>
                </button>
              )}

              <span
                ref={cacheReadoutRef}
                className="font-mono-code text-[10.5px] tabular-nums whitespace-nowrap shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }
);

MediaViewport.displayName = 'MediaViewport';
