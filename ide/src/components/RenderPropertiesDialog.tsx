import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  Film,
  GripHorizontal,
  Image as ImageIcon,
  Layers,
  Lock,
  Music2,
  RotateCcw,
  Sliders,
  Unlock,
  Waves,
  X,
} from 'lucide-react';
import { FbmslVariant } from '@languages/core/types';
import {
  clampRenderRange,
  computeExportDimensions,
  DEFAULT_RENDER_EXPORT_SETTINGS,
  estimateExportSizeBytes,
  ExportFormatId,
  HardwareAccelerationMode,
  PostProcessMode,
  RenderExportSettings,
  ScaleFilterMode,
  VideoQualityPreset,
} from '../engine/mediaExport';
import { formatByteSize } from '../engine/exportJobs';
import {
  AudioPreviewSnapshot,
  AudioTimelineOptionKey,
  AudioVideoBackdropCache,
  AudioVisualLayerKey,
  DEFAULT_AUDIO_VIDEO_VISUALS,
  renderAudioVideoFrame,
  toggleAudioVisualLayer,
} from '../engine/audioVideoVisuals';
import type { ExportOptionItem } from './FileExportMenu';

export type RenderDialogTarget =
  | { kind: 'media'; format: ExportFormatId }
  | { kind: 'source'; variant: FbmslVariant };

export interface RenderPropertiesDialogProps {
  open: boolean;
  target: RenderDialogTarget;
  settings: RenderExportSettings;
  exportOptions: ExportOptionItem[];
  sourceWidth: number;
  sourceHeight: number;
  sourceFps: number;
  sourceDuration: number;
  sourceSampleRate: number;
  maxGpuDim: number;
  hasVisual: boolean;
  hasAudio: boolean;
  hasPostBlock: boolean;
  isStatic: boolean;
  defaultFilenameBase: string;
  audioPreview?: AudioPreviewSnapshot | null;
  onChangeTarget: (next: RenderDialogTarget) => void;
  onChangeSettings: (next: RenderExportSettings) => void;
  onCancel: () => void;
  onExport: (target: RenderDialogTarget, settings: RenderExportSettings) => void;
}

const RES_PRESETS: Array<{ id: RenderExportSettings['preset']; label: string }> = [
  { id: 'source', label: 'Source' },
  { id: '2x', label: '2×' },
  { id: '1080p', label: '1080p' },
  { id: '1440p', label: '1440p' },
  { id: '4k', label: '4K' },
  { id: 'custom', label: 'Custom' },
];

const SSAA_OPTIONS: Array<RenderExportSettings['supersample']> = [1, 2, 4];

const QUALITY_OPTIONS: Array<{ id: VideoQualityPreset; label: string }> = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
  { id: 'master', label: 'Master' },
];

const POST_MODES: Array<{ id: PostProcessMode; label: string; hint: string }> = [
  {
    id: 'inline',
    label: 'Together',
    hint: 'Main render and post-processing run together per frame.',
  },
  {
    id: 'after',
    label: 'After Main',
    hint: 'Main pass renders first, then post-processing runs as a separate pass.',
  },
  {
    id: 'off',
    label: 'Off',
    hint: 'Export the raw dry render without visual post-processing.',
  },
];

const HW_OPTIONS: Array<{ id: HardwareAccelerationMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'prefer-hardware', label: 'GPU' },
  { id: 'prefer-software', label: 'CPU' },
];

const MP3_RATES: Array<128 | 192 | 256 | 320> = [128, 192, 256, 320];
const AUDIO_RATES: Array<{ value: 22050 | 44100 | 48000 | null; label: string }> = [
  { value: null, label: 'Source' },
  { value: 22050, label: '22.05 kHz' },
  { value: 44100, label: '44.1 kHz' },
  { value: 48000, label: '48 kHz' },
];

const AUDIO_VISUAL_LAYERS: Array<{ id: AudioVisualLayerKey; label: string }> = [
  { id: 'waveform', label: 'Waveform' },
  { id: 'spectrogram', label: 'Spectrogram' },
  { id: 'fftSpectrum', label: 'FFT Spectrum' },
];

const AUDIO_TIMELINE_OPTIONS: Array<{ id: AudioTimelineOptionKey; label: string }> = [
  { id: 'playhead', label: 'Playhead' },
  { id: 'barRuler', label: 'BPM Bar Ruler' },
  { id: 'labels', label: 'Labels' },
];

const DIALOG_WIDTH = 420;

interface SectionProps {
  id: string;
  icon: React.ReactNode;
  title: string;
  open: boolean;
  onToggle: (id: string) => void;
  summary?: string;
  children: React.ReactNode;
}

const Section: React.FC<SectionProps> = ({ id, icon, title, open, onToggle, summary, children }) => (
  <div className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
    <button
      type="button"
      onClick={() => onToggle(id)}
      className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:brightness-110 cursor-pointer"
      style={{ backgroundColor: open ? 'rgba(255,255,255,0.02)' : 'transparent' }}
      aria-expanded={open}
    >
      <div className="flex items-center gap-2 min-w-0">
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
        )}
        <span className="shrink-0 flex items-center" style={{ color: 'var(--text-secondary)' }}>
          {icon}
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] truncate" style={{ color: 'var(--text-primary)' }}>
          {title}
        </span>
      </div>
      {summary && (
        <span className="text-[10.5px] font-mono-code tabular-nums truncate shrink-0 max-w-[48%]" style={{ color: 'var(--text-muted)' }}>
          {summary}
        </span>
      )}
    </button>
    {open && <div className="px-3.5 pb-3 pt-1 flex flex-col gap-2.5">{children}</div>}
  </div>
);

function clampPos(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const maxX = Math.max(8, window.innerWidth - Math.min(w, window.innerWidth - 16) - 8);
  const maxY = Math.max(8, window.innerHeight - Math.min(h, window.innerHeight - 16) - 8);
  return {
    x: Math.max(8, Math.min(maxX, x)),
    y: Math.max(8, Math.min(maxY, y)),
  };
}

/**
 * Floating, pointer-draggable Blender-inspired Render Properties dialog.
 * Consolidates format selection (always switchable), post-processing order
 * (together / after main render / off), dimensions, timing, encoding, color,
 * audio, and output filename settings.
 */
export const RenderPropertiesDialog: React.FC<RenderPropertiesDialogProps> = ({
  open,
  target,
  settings,
  exportOptions,
  sourceWidth,
  sourceHeight,
  sourceFps,
  sourceDuration,
  sourceSampleRate,
  maxGpuDim,
  hasVisual,
  hasAudio,
  hasPostBlock,
  isStatic,
  defaultFilenameBase,
  audioPreview,
  onChangeTarget,
  onChangeSettings,
  onCancel,
  onExport,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const audioPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioBackdropCacheRef = useRef<AudioVideoBackdropCache | null>(null);
  const [layerGuardHint, setLayerGuardHint] = useState<string | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [sections, setSections] = useState<Record<string, boolean>>({
    format: true,
    audioVisuals: true,
    post: true,
    dimensions: true,
    timing: true,
    encoding: true,
    audio: true,
    output: true,
  });

  const centerDialog = () => {
    const rect = panelRef.current?.getBoundingClientRect();
    const w = Math.min(DIALOG_WIDTH, window.innerWidth - 24);
    const maxH = Math.max(240, window.innerHeight - 32);
    const h = Math.min(rect?.height || Math.min(640, maxH), maxH);
    const x = Math.round((window.innerWidth - w) / 2);
    const y = Math.round((window.innerHeight - h) / 2);
    setPos(clampPos(x, y, w, h));
  };

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      const rect = panelRef.current?.getBoundingClientRect();
      if (!rect) return;
      const w = Math.min(DIALOG_WIDTH, window.innerWidth - 24);
      const maxH = Math.max(240, window.innerHeight - 32);
      const h = Math.min(rect.height, maxH);
      setPos((prev) => {
        if (!prev) {
          return clampPos(
            Math.round((window.innerWidth - w) / 2),
            Math.round((window.innerHeight - h) / 2),
            w,
            h
          );
        }
        return clampPos(prev.x, prev.y, rect.width, h);
      });
    });
    const onResize = () => {
      const rect = panelRef.current?.getBoundingClientRect();
      const w = rect?.width ?? DIALOG_WIDTH;
      const h = rect?.height ?? 560;
      setPos((prev) => (prev ? clampPos(prev.x, prev.y, w, h) : null));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onCancel, sections]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const rect = panelRef.current?.getBoundingClientRect();
    const w = rect?.width ?? DIALOG_WIDTH;
    const h = rect?.height ?? 560;
    const nx = dragRef.current.origX + (e.clientX - dragRef.current.startX);
    const ny = dragRef.current.origY + (e.clientY - dragRef.current.startY);
    setPos(clampPos(nx, ny, w, h));
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already released
      }
      dragRef.current = null;
    }
  };

  const toggleSection = (id: string) => {
    setSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isSourceTarget = target.kind === 'source';
  const activeFormat: ExportFormatId | null = target.kind === 'media' ? target.format : null;
  const isVideo = activeFormat === 'mp4' || activeFormat === 'webm';
  const isRaster = activeFormat === 'png' || activeFormat === 'jpg' || activeFormat === 'webp';
  const isLossyRaster = activeFormat === 'jpg' || activeFormat === 'webp';
  const isGif = activeFormat === 'gif';
  const isSprite = activeFormat === 'spritesheet';
  const isSvg = activeFormat === 'svg';
  const isAudioOnlyFormat = activeFormat === 'wav' || activeFormat === 'mp3';
  const isGlsl = activeFormat === 'glsl';
  const isCsv = activeFormat === 'csv';
  const showDims = !isSourceTarget && !isAudioOnlyFormat && !isGlsl && !isCsv;
  const showTiming = !isSourceTarget && (isVideo || isGif || isSprite || isAudioOnlyFormat);
  const showEncoding = !isSourceTarget && (isVideo || isRaster || isGif || isSprite);
  const showAudio = !isSourceTarget && (isAudioOnlyFormat || (isVideo && hasAudio));
  const showAudioVisuals = !isSourceTarget && isVideo && !hasVisual && hasAudio;
  const audioVisuals = settings.audioVideoVisuals ?? DEFAULT_AUDIO_VIDEO_VISUALS;

  useEffect(() => {
    if (!open || !showAudioVisuals || !audioPreview || !audioPreviewCanvasRef.current) return;
    const canvas = audioPreviewCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const style = typeof window !== 'undefined' ? window.getComputedStyle(document.documentElement) : null;
    const css = (name: string, fallback: string) => style?.getPropertyValue(name).trim() || fallback;
    audioBackdropCacheRef.current = renderAudioVideoFrame(
      ctx,
      canvas.width,
      canvas.height,
      audioPreview.currentTime,
      {
        buf: audioPreview.buf,
        dryBuf: audioPreview.dryBuf,
        wetBuf: audioPreview.wetBuf,
        sampleRate: audioPreview.sampleRate,
        duration: audioPreview.duration,
        bpm: audioPreview.bpm,
        hasAudioPost: audioPreview.hasAudioPost,
        ppEnabled: settings.applyAudioPost,
        options: audioVisuals,
        theme: {
          bgCol: css('--canvas-bg', '#090d14'),
          gridCol: css('--canvas-grid', '#162032'),
          axisCol: css('--canvas-axis', '#2a3952'),
          accentCol: css('--accent-primary', '#2f81f7'),
          textMuted: css('--text-muted', '#64748b'),
          textPrimary: css('--text-primary', '#e2e8f0'),
        },
        cacheKeyPrefix: 'dialog-mini',
      },
      audioBackdropCacheRef.current
    );
  }, [open, showAudioVisuals, audioPreview, audioVisuals, settings.applyAudioPost, sections.audioVisuals]);

  useEffect(() => {
    if (!open) setLayerGuardHint(null);
  }, [open]);

  const safeSrcW = Math.max(16, Math.round(sourceWidth || 640));
  const safeSrcH = Math.max(16, Math.round(sourceHeight || 360));
  const srcAspect = safeSrcW / safeSrcH;

  const dims = useMemo(
    () => computeExportDimensions(safeSrcW, safeSrcH, settings, maxGpuDim, isVideo),
    [safeSrcW, safeSrcH, settings, maxGpuDim, isVideo]
  );
  const effectiveFps = Math.max(1, Math.min(120, Math.round(settings.fps ?? sourceFps ?? 30)));
  const range = useMemo(
    () => clampRenderRange(settings.rangeStart, settings.rangeEnd, Math.max(0.5, sourceDuration || 4)),
    [settings.rangeStart, settings.rangeEnd, sourceDuration]
  );
  const effectiveDur = isStatic && isVideo ? Math.min(2, range.duration) : range.duration;
  const estBytes = useMemo(() => {
    if (!activeFormat) return null;
    return estimateExportSizeBytes(
      activeFormat,
      dims.targetWidth,
      dims.targetHeight,
      effectiveFps,
      effectiveDur,
      settings,
      sourceSampleRate
    );
  }, [activeFormat, dims.targetWidth, dims.targetHeight, effectiveFps, effectiveDur, settings, sourceSampleRate]);

  const effectiveBase = (settings.filenameBase || defaultFilenameBase || 'continuum-output').trim() || 'continuum-output';
  const outputExt =
    target.kind === 'source'
      ? target.variant
      : target.format === 'spritesheet'
      ? 'png'
      : target.format === 'glsl'
      ? 'frag'
      : target.format;
  const outputFilename =
    target.kind === 'media' && target.format === 'spritesheet'
      ? `${effectiveBase}-sheet.${outputExt}`
      : `${effectiveBase}.${outputExt}`;

  const groupedMediaOptions = useMemo(() => {
    const map = new Map<string, ExportOptionItem[]>();
    for (const opt of exportOptions) {
      const list = map.get(opt.group) ?? [];
      list.push(opt);
      map.set(opt.group, list);
    }
    return Array.from(map.entries());
  }, [exportOptions]);

  const patch = (partial: Partial<RenderExportSettings>) => {
    onChangeSettings({ ...settings, ...partial });
  };

  const handleCustomWidth = (raw: string) => {
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n)) return;
    const w = Math.max(16, Math.min(8192, n));
    if (settings.lockAspect !== false) {
      const h = Math.max(16, Math.min(8192, Math.round(w / srcAspect)));
      patch({ preset: 'custom', customWidth: w, customHeight: h });
    } else {
      patch({ preset: 'custom', customWidth: w });
    }
  };

  const handleCustomHeight = (raw: string) => {
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n)) return;
    const h = Math.max(16, Math.min(8192, n));
    if (settings.lockAspect !== false) {
      const w = Math.max(16, Math.min(8192, Math.round(h * srcAspect)));
      patch({ preset: 'custom', customWidth: w, customHeight: h });
    } else {
      patch({ preset: 'custom', customHeight: h });
    }
  };

  const handleReset = () => {
    setLayerGuardHint(null);
    onChangeSettings({
      ...DEFAULT_RENDER_EXPORT_SETTINGS,
      audioVideoVisuals: { ...DEFAULT_AUDIO_VIDEO_VISUALS },
      customWidth: safeSrcW,
      customHeight: safeSrcH,
      filenameBase: defaultFilenameBase,
    });
  };

  const handleToggleAudioVisualLayer = (key: AudioVisualLayerKey) => {
    const res = toggleAudioVisualLayer(audioVisuals, key);
    if (res.blocked) {
      setLayerGuardHint('Keep at least one visual layer active.');
      return;
    }
    setLayerGuardHint(null);
    patch({ audioVideoVisuals: res.next });
  };

  const handleToggleAudioTimelineOption = (key: AudioTimelineOptionKey) => {
    patch({
      audioVideoVisuals: {
        ...audioVisuals,
        [key]: !audioVisuals[key],
      },
    });
  };

  if (!open) return null;

  const ctaLabel =
    target.kind === 'source'
      ? `Export .${target.variant.toUpperCase()}`
      : `Export ${target.format.toUpperCase()}`;

  const activePostModeMeta = POST_MODES.find((m) => m.id === settings.postProcessMode) ?? POST_MODES[0];

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label="Render Properties"
      className="fixed z-[55] flex flex-col rounded-lg border shadow-2xl overflow-hidden"
      style={{
        left: pos ? pos.x : '50%',
        top: pos ? pos.y : 16,
        transform: pos ? undefined : 'translateX(-50%)',
        width: `min(${DIALOG_WIDTH}px, calc(100vw - 24px))`,
        maxHeight: pos ? `max(240px, calc(100vh - ${Math.max(16, pos.y) + 16}px))` : 'calc(100vh - 32px)',
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Draggable header bar */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        onDoubleClick={centerDialog}
        title="Drag to move · Double-click to center"
        className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b shrink-0 select-none cursor-grab active:cursor-grabbing"
        style={{ backgroundColor: 'var(--bg-header)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 shrink-0 opacity-60" style={{ color: 'var(--text-muted)' }} />
          <Sliders className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
          <span className="text-xs font-semibold tracking-wide truncate">Render Properties</span>
          <span className="text-[10.5px] font-mono-code tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
            · {outputExt.toUpperCase()}
          </span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close Render Properties"
          className="p-1 rounded transition-colors hover:bg-[var(--hover-strong)] cursor-pointer shrink-0"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Blender-style property stack */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden continuum-scroll-gutter">
        {/* Output Format — always changeable */}
        <Section
          id="format"
          icon={<Download className="w-3.5 h-3.5" />}
          title="Export As"
          open={sections.format}
          onToggle={toggleSection}
          summary={target.kind === 'source' ? `.${target.variant}` : target.format.toUpperCase()}
        >
          {groupedMediaOptions.map(([group, items]) => (
            <div key={group} className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                {group}
              </span>
              <div className="flex flex-wrap gap-1">
                {items.map((opt) => {
                  const selected = target.kind === 'media' && target.format === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeTarget({ kind: 'media', format: opt.id })}
                      className="px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                        borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        color: selected ? '#fff' : 'var(--text-secondary)',
                      }}
                      title={opt.note || opt.label}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="flex flex-col gap-1 pt-0.5">
            <span className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              Source Code
            </span>
            <div className="flex gap-1">
              {(['msls', 'mslc'] as FbmslVariant[]).map((variant) => {
                const selected = target.kind === 'source' && target.variant === variant;
                return (
                  <button
                    key={variant}
                    type="button"
                    onClick={() => onChangeTarget({ kind: 'source', variant })}
                    className="px-2.5 py-1 rounded text-[11px] font-mono-code font-medium border whitespace-nowrap transition-colors cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                      borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                      color: selected ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    .{variant}
                  </button>
                );
              })}
            </div>
          </div>
        </Section>

        {/* Audio Visuals (audio-only MP4 / WebM) */}
        {showAudioVisuals && (
          <Section
            id="audioVisuals"
            icon={<Waves className="w-3.5 h-3.5" />}
            title="Audio Visuals"
            open={sections.audioVisuals}
            onToggle={toggleSection}
            summary={[
              audioVisuals.waveform ? 'Wave' : null,
              audioVisuals.spectrogram ? 'STFT' : null,
              audioVisuals.fftSpectrum ? 'FFT' : null,
            ]
              .filter(Boolean)
              .join(' + ')}
          >
            <div
              className="rounded overflow-hidden border"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--canvas-bg)' }}
            >
              {audioPreview && audioPreview.buf.length > 0 ? (
                <canvas
                  ref={audioPreviewCanvasRef}
                  data-testid="audio-video-preview-canvas"
                  width={384}
                  height={216}
                  className="w-full aspect-video block"
                />
              ) : (
                <div
                  className="w-full aspect-video flex items-center justify-center text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Audio preview renders once synthesis finishes.
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Visual Layers
              </span>
              <div className="grid grid-cols-3 gap-1">
                {AUDIO_VISUAL_LAYERS.map((layer) => {
                  const selected = audioVisuals[layer.id];
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleAudioVisualLayer(layer.id)}
                      className="px-2 py-1.5 rounded text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                        borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        color: selected ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      {layer.label}
                    </button>
                  );
                })}
              </div>
              {layerGuardHint && (
                <span className="text-[10.5px]" style={{ color: 'var(--status-warning)' }}>
                  {layerGuardHint}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Timeline Indicators
              </span>
              <div className="grid grid-cols-3 gap-1">
                {AUDIO_TIMELINE_OPTIONS.map((opt) => {
                  const selected = audioVisuals[opt.id];
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleAudioTimelineOption(opt.id)}
                      className="px-2 py-1.5 rounded text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                        borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        color: selected ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </Section>
        )}

        {/* Post-Processing Pipeline */}
        {!isSourceTarget && !isGlsl && !isCsv && (
          <Section
            id="post"
            icon={<Layers className="w-3.5 h-3.5" />}
            title="Post-Processing"
            open={sections.post}
            onToggle={toggleSection}
            summary={activePostModeMeta.label}
          >
            {hasVisual && (
              <>
                <div className="grid grid-cols-3 gap-1">
                  {POST_MODES.map((mode) => {
                    const selected = settings.postProcessMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => patch({ postProcessMode: mode.id })}
                        className="px-2 py-1.5 rounded text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                          borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: selected ? '#fff' : 'var(--text-secondary)',
                        }}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {activePostModeMeta.hint}
                  {settings.postProcessMode === 'after' && !hasPostBlock && (
                    <span> (No post block in shader; applies screen FX in a second pass if active.)</span>
                  )}
                </p>
              </>
            )}
            {hasAudio && (showAudio || isAudioOnlyFormat) && (
              <label className="flex items-center justify-between gap-2 text-[11px] cursor-pointer pt-0.5">
                <span style={{ color: 'var(--text-secondary)' }}>Apply audio post-processing</span>
                <input
                  type="checkbox"
                  checked={settings.applyAudioPost}
                  onChange={(e) => patch({ applyAudioPost: e.target.checked })}
                  className="accent-[var(--accent-primary)] w-3.5 h-3.5 cursor-pointer"
                />
              </label>
            )}
          </Section>
        )}

        {/* Dimensions & Resolution */}
        {showDims && (
          <Section
            id="dimensions"
            icon={<ImageIcon className="w-3.5 h-3.5" />}
            title="Dimensions"
            open={sections.dimensions}
            onToggle={toggleSection}
            summary={`${dims.targetWidth}×${dims.targetHeight}${dims.effectiveSupersample > 1 ? ` · ${dims.effectiveSupersample}×SS` : ''}`}
          >
            <div className="grid grid-cols-3 gap-1">
              {RES_PRESETS.map((p) => {
                const selected = settings.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => patch({ preset: p.id })}
                    className="px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                      borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                      color: selected ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {settings.preset === 'custom' && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Width (px)</span>
                  <input
                    type="number"
                    min={16}
                    max={8192}
                    step={2}
                    value={settings.customWidth ?? safeSrcW}
                    onChange={(e) => handleCustomWidth(e.target.value)}
                    className="w-full px-2 py-1 rounded border text-[11px] font-mono-code tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => patch({ lockAspect: settings.lockAspect === false })}
                  title={settings.lockAspect !== false ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                  className="p-1.5 rounded border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: settings.lockAspect !== false ? 'var(--accent-primary)' : 'var(--text-muted)',
                  }}
                >
                  {settings.lockAspect !== false ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Height (px)</span>
                  <input
                    type="number"
                    min={16}
                    max={8192}
                    step={2}
                    value={settings.customHeight ?? safeSrcH}
                    onChange={(e) => handleCustomHeight(e.target.value)}
                    className="w-full px-2 py-1 rounded border text-[11px] font-mono-code tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Supersampling</span>
                <div className="grid grid-cols-3 gap-1">
                  {SSAA_OPTIONS.map((ss) => {
                    const selected = settings.supersample === ss;
                    return (
                      <button
                        key={ss}
                        type="button"
                        onClick={() => patch({ supersample: ss })}
                        className="px-1.5 py-1 rounded text-[11px] font-mono-code tabular-nums border whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                          borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: selected ? '#fff' : 'var(--text-secondary)',
                        }}
                      >
                        {ss}×
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Scale Filter</span>
                <div className="grid grid-cols-2 gap-1">
                  {(['high', 'pixelated'] as ScaleFilterMode[]).map((f) => {
                    const selected = settings.scaleFilter === f;
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => patch({ scaleFilter: f })}
                        className="px-1.5 py-1 rounded text-[11px] border whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                          borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: selected ? '#fff' : 'var(--text-secondary)',
                        }}
                      >
                        {f === 'high' ? 'Smooth' : 'Nearest'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {dims.clampedByGpu && (
              <div className="text-[10.5px] leading-snug" style={{ color: 'var(--status-warning)' }}>
                Adjusted to fit GPU texture limit ({maxGpuDim} px).
              </div>
            )}
          </Section>
        )}

        {/* Timing & Frame Range */}
        {showTiming && (
          <Section
            id="timing"
            icon={<Film className="w-3.5 h-3.5" />}
            title="Frame Range & Timing"
            open={sections.timing}
            onToggle={toggleSection}
            summary={`${range.start.toFixed(1)}–${range.end.toFixed(1)}s${isVideo || isGif ? ` · ${effectiveFps} fps` : ''}`}
          >
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Start (s)</span>
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, sourceDuration - 0.1)}
                  step={0.1}
                  value={settings.rangeStart ?? 0}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    patch({ rangeStart: Number.isFinite(v) ? Math.max(0, v) : null });
                  }}
                  className="w-full px-2 py-1 rounded border text-[11px] font-mono-code tabular-nums outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
              <label className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>End (s)</span>
                <input
                  type="number"
                  min={0.1}
                  max={Math.max(0.1, sourceDuration)}
                  step={0.1}
                  value={settings.rangeEnd ?? Number(sourceDuration.toFixed(2))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    patch({ rangeEnd: Number.isFinite(v) ? Math.max(0.1, Math.min(sourceDuration, v)) : null });
                  }}
                  className="w-full px-2 py-1 rounded border text-[11px] font-mono-code tabular-nums outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>

            {(isVideo || isGif) && (
              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span style={{ color: 'var(--text-secondary)' }}>Frame Rate (fps)</span>
                <input
                  type="number"
                  min={isGif ? 6 : 1}
                  max={isGif ? 20 : 120}
                  step={1}
                  value={effectiveFps}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    patch({ fps: Number.isFinite(v) ? Math.max(1, Math.min(120, v)) : null });
                  }}
                  className="w-20 px-2 py-1 rounded border text-[11px] font-mono-code tabular-nums text-right outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            )}

            {isSprite && (
              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span style={{ color: 'var(--text-secondary)' }}>Sprite Frames</span>
                <input
                  type="number"
                  min={4}
                  max={36}
                  step={1}
                  value={settings.spriteFrames}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    patch({ spriteFrames: Number.isFinite(v) ? Math.max(4, Math.min(36, v)) : 16 });
                  }}
                  className="w-20 px-2 py-1 rounded border text-[11px] font-mono-code tabular-nums text-right outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            )}
          </Section>
        )}

        {/* Encoding & Color */}
        {showEncoding && (
          <Section
            id="encoding"
            icon={<Sliders className="w-3.5 h-3.5" />}
            title="Encoding & Color"
            open={sections.encoding}
            onToggle={toggleSection}
            summary={
              isVideo
                ? `${(settings.quality ?? 'high').toUpperCase()}`
                : isLossyRaster
                ? `${Math.round(settings.imageQuality * 100)}%`
                : `Exp ${settings.exposure.toFixed(1)}`
            }
          >
            {isVideo && (
              <>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Video Quality</span>
                  <div className="grid grid-cols-3 gap-1">
                    {QUALITY_OPTIONS.map((q) => {
                      const selected = (settings.quality ?? 'high') === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => patch({ quality: q.id })}
                          className="px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap cursor-pointer"
                          style={{
                            backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                            borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: selected ? '#fff' : 'var(--text-secondary)',
                          }}
                        >
                          {q.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Encoder Acceleration</span>
                  <div className="grid grid-cols-3 gap-1">
                    {HW_OPTIONS.map((hw) => {
                      const selected = settings.hardwareAcceleration === hw.id;
                      return (
                        <button
                          key={hw.id}
                          type="button"
                          onClick={() => patch({ hardwareAcceleration: hw.id })}
                          className="px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap cursor-pointer"
                          style={{
                            backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                            borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: selected ? '#fff' : 'var(--text-secondary)',
                          }}
                        >
                          {hw.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Video Codec</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'h264', label: 'H.264' },
                        { id: 'hevc', label: 'HEVC' },
                        { id: 'vp9', label: 'VP9' },
                        { id: 'av1', label: 'AV1' },
                        { id: 'vp8', label: 'VP8' },
                      ] as const
                    ).map((codec) => {
                      const selected = (settings.videoCodec ?? 'auto') === codec.id;
                      return (
                        <button
                          key={codec.id}
                          type="button"
                          onClick={() => patch({ videoCodec: codec.id })}
                          className="px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap cursor-pointer"
                          style={{
                            backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                            borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: selected ? '#fff' : 'var(--text-secondary)',
                          }}
                        >
                          {codec.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {isLossyRaster && (
              <label className="flex flex-col gap-1 text-[11px]">
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>Compression Quality</span>
                  <span className="font-mono-code tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {Math.round(settings.imageQuality * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.01}
                  value={settings.imageQuality}
                  onChange={(e) => patch({ imageQuality: parseFloat(e.target.value) })}
                  className="continuum-slider w-full"
                />
              </label>
            )}

            {hasVisual && !isSvg && (
              <>
                <label className="flex flex-col gap-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Exposure</span>
                    <span className="font-mono-code tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {settings.exposure.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={3}
                    step={0.05}
                    value={settings.exposure}
                    onChange={(e) => patch({ exposure: parseFloat(e.target.value) })}
                    className="continuum-slider w-full"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Gamma</span>
                    <span className="font-mono-code tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {settings.gamma.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.05}
                    value={settings.gamma}
                    onChange={(e) => patch({ gamma: parseFloat(e.target.value) })}
                    className="continuum-slider w-full"
                  />
                </label>
              </>
            )}

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span style={{ color: 'var(--text-secondary)' }}>Background</span>
              <div className="flex items-center gap-2">
                {activeFormat === 'png' || activeFormat === 'webp' ? (
                  <label className="flex items-center gap-1 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                    <input
                      type="checkbox"
                      checked={settings.transparentBg}
                      onChange={(e) => patch({ transparentBg: e.target.checked })}
                      className="accent-[var(--accent-primary)] w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="text-[10.5px]">Alpha</span>
                  </label>
                ) : null}
                <input
                  type="color"
                  aria-label="Background color"
                  value={settings.backgroundColor}
                  disabled={settings.transparentBg && (activeFormat === 'png' || activeFormat === 'webp')}
                  onChange={(e) => patch({ backgroundColor: e.target.value, transparentBg: false })}
                  className="w-7 h-5 rounded border cursor-pointer disabled:opacity-40"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'transparent' }}
                />
              </div>
            </div>
          </Section>
        )}

        {/* Audio Encoding */}
        {showAudio && (
          <Section
            id="audio"
            icon={<Music2 className="w-3.5 h-3.5" />}
            title="Audio Encoding"
            open={sections.audio}
            onToggle={toggleSection}
            summary={`${((settings.audioSampleRate ?? sourceSampleRate) / 1000).toFixed(settings.audioSampleRate === 22050 ? 2 : 1)} kHz`}
          >
            {isVideo && (
              <label className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                <span style={{ color: 'var(--text-secondary)' }}>Include audio track</span>
                <input
                  type="checkbox"
                  checked={settings.includeAudio}
                  onChange={(e) => patch({ includeAudio: e.target.checked })}
                  className="accent-[var(--accent-primary)] w-3.5 h-3.5 cursor-pointer"
                />
              </label>
            )}
            <div className="flex flex-col gap-1">
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Sample Rate</span>
              <div className="grid grid-cols-4 gap-1">
                {AUDIO_RATES.map((sr) => {
                  const selected = settings.audioSampleRate === sr.value;
                  return (
                    <button
                      key={String(sr.value)}
                      type="button"
                      onClick={() => patch({ audioSampleRate: sr.value })}
                      className="px-1 py-1 rounded text-[10.5px] font-mono-code tabular-nums border whitespace-nowrap cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                        borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        color: selected ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      {sr.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {activeFormat === 'mp3' && (
              <div className="flex flex-col gap-1">
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>MP3 Bitrate (kbps)</span>
                <div className="grid grid-cols-4 gap-1">
                  {MP3_RATES.map((br) => {
                    const selected = settings.mp3Bitrate === br;
                    return (
                      <button
                        key={br}
                        type="button"
                        onClick={() => patch({ mp3Bitrate: br })}
                        className="px-1.5 py-1 rounded text-[11px] font-mono-code tabular-nums border whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                          borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: selected ? '#fff' : 'var(--text-secondary)',
                        }}
                      >
                        {br}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Section>
        )}

        {/* Output Filename & Summary */}
        <Section
          id="output"
          icon={<FileCode2 className="w-3.5 h-3.5" />}
          title="Output File"
          open={sections.output}
          onToggle={toggleSection}
          summary={estBytes ? `~${formatByteSize(estBytes)}` : outputExt.toUpperCase()}
        >
          <label className="flex flex-col gap-1">
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Filename</span>
            <div className="flex items-center rounded border overflow-hidden" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}>
              <input
                type="text"
                value={settings.filenameBase}
                placeholder={defaultFilenameBase || 'continuum-output'}
                onChange={(e) => patch({ filenameBase: e.target.value })}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono-code bg-transparent outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <span
                className="px-2 py-1.5 text-[10.5px] font-mono-code border-l shrink-0"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                {isSprite ? '-sheet.png' : `.${outputExt}`}
              </span>
            </div>
          </label>
          <div className="text-[10.5px] font-mono-code tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
            {outputFilename}
            {estBytes ? ` · est. ~${formatByteSize(estBytes)}` : ''}
            {showDims ? ` · ${dims.renderWidth}×${dims.renderHeight} render` : ''}
          </div>
        </Section>
      </div>

      {/* Fixed Footer Actions */}
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-t shrink-0"
        style={{ backgroundColor: 'var(--bg-header)', borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={handleReset}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border whitespace-nowrap hover:brightness-110 transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <RotateCcw className="w-3 h-3 shrink-0" />
          Reset
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded text-[11px] font-medium border whitespace-nowrap hover:brightness-110 transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onExport(target, { ...settings, filenameBase: effectiveBase })}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded text-[11px] font-semibold whitespace-nowrap text-white hover:brightness-110 transition-all cursor-pointer"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            {ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
