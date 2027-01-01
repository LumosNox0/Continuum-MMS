import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Download, FileCode2, FolderOpen, Link2, Save } from 'lucide-react';
import { FbmslVariant } from '@languages/core/types';
import { PackLoadStatus } from '@languages/core/packRegistry';
import {
  computeExportDimensions,
  ExportFormatId,
  ExportResolutionOverride,
  VideoQualityPreset,
} from '../engine/mediaExport';

export interface ExportOptionItem {
  id: ExportFormatId;
  label: string;
  group: string;
  note?: string;
}

const RES_PRESETS: Array<{ id: ExportResolutionOverride['preset']; label: string }> = [
  { id: 'source', label: 'Src' },
  { id: '2x', label: '2×' },
  { id: '1080p', label: '1080p' },
  { id: '1440p', label: '1440p' },
  { id: '4k', label: '4K' },
];

const SSAA_OPTIONS: Array<ExportResolutionOverride['supersample']> = [1, 2, 4];

const QUALITY_OPTIONS: Array<{ id: VideoQualityPreset; label: string }> = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
  { id: 'master', label: 'Master' },
];

interface FileExportMenuProps {
  activeVariant: FbmslVariant;
  canExport: boolean;
  canSave?: boolean;
  openedFolderName?: string | null;
  packStatus?: Record<FbmslVariant, PackLoadStatus>;
  exportOptions: ExportOptionItem[];
  exportOverride?: ExportResolutionOverride;
  onExportOverrideChange?: (next: ExportResolutionOverride) => void;
  sourceWidth?: number;
  sourceHeight?: number;
  maxGpuDim?: number;
  onOpenFolder?: () => void;
  onOpenFile: () => void;
  onSaveNative: () => void;
  onSaveAll?: () => void;
  onCreateFile: (variant: FbmslVariant) => void;
  onExportFormat: (format: ExportFormatId) => void;
  onExportSource?: (variant: FbmslVariant) => void;
  onCopyShareLink?: () => void;
}

/**
 * Unified compact menu consolidating Import / Open, Native Save, New File,
 * and grouped media Export As options into a single header control.
 */
export const FileExportMenu: React.FC<FileExportMenuProps> = ({
  activeVariant,
  canExport,
  canSave = true,
  openedFolderName = null,
  packStatus,
  exportOptions,
  exportOverride = { preset: 'source', supersample: 1, quality: 'high' },
  onExportOverrideChange,
  sourceWidth,
  sourceHeight,
  maxGpuDim = 4096,
  onOpenFolder,
  onOpenFile,
  onSaveNative,
  onSaveAll,
  onCreateFile,
  onExportFormat,
  onExportSource,
  onCopyShareLink,
}) => {
  const [open, setOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<'file' | 'export'>('file');
  const [linkCopied, setLinkCopied] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const runAndClose = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="File & Export"
        className="continuum-header-btn flex items-center gap-1.5 px-2 sm:px-3 rounded-md text-xs font-medium text-white continuum-btn-press hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0 cursor-pointer"
        style={{ backgroundColor: 'var(--accent-primary)' }}
      >
        <Download className="continuum-header-icon" />
        <span className="hidden sm:inline">File &amp; Export</span>
        <span className="sm:hidden">File</span>
        <ChevronDown
          className="continuum-header-icon opacity-80 transition-transform duration-150"
          style={{
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transitionTimingFunction: 'var(--ease-out-snappy)',
          }}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto continuum-scroll-gutter rounded-lg border shadow-2xl pb-1.5 z-50 continuum-popover-in"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Compact Two-Tab Switcher: File | Export */}
          <div
            className="grid grid-cols-2 gap-1 p-1.5 border-b"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'file', label: 'File' },
                { id: 'export', label: 'Export' },
              ] as const
            ).map((t) => {
              const active = menuTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMenuTab(t.id)}
                  className="h-7 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {menuTab === 'file' && (
            <div className="pt-1 continuum-tab-in">
              <div className="px-3 pt-1 pb-1 text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                File / Import
              </div>
          {onOpenFolder && (
            <button
              type="button"
              onClick={() => runAndClose(onOpenFolder)}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs continuum-menu-item cursor-pointer"
              style={{ color: openedFolderName ? 'var(--accent-primary)' : 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: openedFolderName ? 'var(--accent-primary)' : 'var(--text-secondary)' }} />
                <span className="truncate">{openedFolderName ? `Folder: ${openedFolderName}` : 'Open Folder…'}</span>
              </span>
              <span className="text-[9.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                {openedFolderName ? 'Linked' : 'Link'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => runAndClose(onOpenFile)}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-xs continuum-menu-item cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
            <span>Open / Import (.msls, .mslc)</span>
          </button>
          <button
            type="button"
            title={
              openedFolderName
                ? `Save directly to ${openedFolderName} (Ctrl/Cmd+S)`
                : 'Save file (Ctrl/Cmd+S) — downloads when no folder is linked'
            }
            onClick={() => runAndClose(onSaveNative)}
            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs continuum-menu-item cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Save className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
              <span className="truncate">
                {openedFolderName ? 'Save Source to Folder' : 'Save Source File…'}
              </span>
            </span>
            <span className="font-mono-code text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
              .{activeVariant}
            </span>
          </button>
          {onSaveAll && (
            <button
              type="button"
              disabled={!canSave}
              title={
                canSave
                  ? `Write all workspace folders and files to ${openedFolderName ?? 'folder'} (Ctrl/Cmd+Shift+S)`
                  : 'Open a folder first to save your entire folder tree'
              }
              onClick={() => {
                if (canSave) runAndClose(onSaveAll);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs continuum-menu-item ${
                canSave ? 'cursor-pointer' : 'opacity-45 cursor-not-allowed'
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                <span className="truncate">Save All Folders & Files</span>
              </span>
              <span className="font-mono-code text-[9.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                ⌘⇧S
              </span>
            </button>
          )}
          {onCopyShareLink && (
            <button
              type="button"
              onClick={() => {
                onCopyShareLink();
                setLinkCopied(true);
                if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
                copiedTimerRef.current = window.setTimeout(() => setLinkCopied(false), 1400);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs continuum-menu-item cursor-pointer"
              style={{ color: linkCopied ? 'var(--accent-primary)' : 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                {linkCopied ? (
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                ) : (
                  <Link2 className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
                )}
                <span>{linkCopied ? 'Share Link Copied' : 'Copy Share Link'}</span>
              </span>
              <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                #s=
              </span>
            </button>
          )}
          <div className="grid grid-cols-2 gap-1 px-2.5 py-1.5">
            {(['msls', 'mslc'] as FbmslVariant[]).map((v) => {
              const disabled =
                packStatus !== undefined &&
                (packStatus[v] === 'missing' || packStatus[v] === 'error');
              return (
                <button
                  key={v}
                  type="button"
                  disabled={disabled}
                  title={
                    disabled
                      ? `${v.toUpperCase()} language pack is not installed`
                      : `Create new .${v} file`
                  }
                  onClick={() => runAndClose(() => onCreateFile(v))}
                  className="flex items-center justify-center gap-1 h-6 rounded border text-[11px] font-medium disabled:opacity-40 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <FileCode2 className="w-3 h-3" />
                  New .{v}
                </button>
              );
            })}
          </div>

          </div>
          )}

          {menuTab === 'export' && (
            <div className="pt-1 continuum-tab-in">
          {onExportOverrideChange && (() => {
            const resolvedDims =
              sourceWidth && sourceHeight
                ? computeExportDimensions(sourceWidth, sourceHeight, exportOverride, maxGpuDim, false)
                : null;
            const activeQuality: VideoQualityPreset = exportOverride.quality ?? 'high';
            return (
              <div className="px-2.5 pt-1.5 pb-1.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  <span>Export Resolution</span>
                  <span
                    className="font-mono-code tabular-nums truncate"
                    style={{ color: resolvedDims?.clampedByGpu ? 'var(--status-warning)' : 'var(--text-secondary)' }}
                    title={resolvedDims?.clampedByGpu ? `Clamped to GPU max texture size (${maxGpuDim}px)` : undefined}
                  >
                    {resolvedDims
                      ? `${resolvedDims.targetWidth}×${resolvedDims.targetHeight}${resolvedDims.effectiveSupersample > 1 ? ` · ${resolvedDims.effectiveSupersample}×` : ''}${resolvedDims.clampedByGpu ? ' (GPU cap)' : ''}`
                      : `${exportOverride.preset === 'source' ? 'Source' : exportOverride.preset.toUpperCase()}${exportOverride.supersample > 1 ? ` · ${exportOverride.supersample}× SSAA` : ''}`}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {RES_PRESETS.map((rp) => {
                    const active = exportOverride.preset === rp.id;
                    return (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => onExportOverrideChange({ ...exportOverride, preset: rp.id })}
                        className="h-6 rounded border font-mono-code text-[9.5px] font-medium cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {rp.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Supersample (SSAA)</span>
                  <div className="flex items-center gap-1">
                    {SSAA_OPTIONS.map((ss) => {
                      const active = exportOverride.supersample === ss;
                      return (
                        <button
                          key={ss}
                          type="button"
                          onClick={() => onExportOverrideChange({ ...exportOverride, supersample: ss })}
                          className="h-5 px-2 rounded border font-mono-code text-[9.5px] font-medium cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                            borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                          }}
                        >
                          {ss}×
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Video Quality</span>
                  <div className="flex items-center gap-1">
                    {QUALITY_OPTIONS.map((q) => {
                      const active = activeQuality === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => onExportOverrideChange({ ...exportOverride, quality: q.id })}
                          className="h-5 px-1.5 rounded border font-mono-code text-[9.5px] font-medium cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                            borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                          }}
                        >
                          {q.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

          <div className="px-3 pt-1 pb-0.5 text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Export As
          </div>
          {onExportSource && (
            <>
              <div
                className="px-3 pt-1.5 pb-0.5 text-[10px] font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                Source
              </div>
              {(['msls', 'mslc'] as FbmslVariant[]).map((variant) => {
                const packUnavailable =
                  packStatus !== undefined &&
                  (packStatus[variant] === 'missing' || packStatus[variant] === 'error');
                const isSame = activeVariant === variant;
                const disabled = !isSame && packUnavailable;
                return (
                  <button
                    key={`src-${variant}`}
                    type="button"
                    disabled={disabled}
                    onClick={() => runAndClose(() => onExportSource(variant))}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs disabled:opacity-40 cursor-pointer continuum-menu-item"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="font-mono-code font-medium">.{variant}</span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {isSame ? 'Current' : 'Convert'}
                    </span>
                  </button>
                );
              })}
            </>
          )}
          {exportOptions.map((opt, idx) => {
            const showGroup = idx === 0 || exportOptions[idx - 1].group !== opt.group;
            return (
              <React.Fragment key={opt.id}>
                {showGroup && (
                  <div
                    className={`px-3 pt-1.5 pb-0.5 text-[10px] font-medium ${idx > 0 || onExportSource ? 'mt-1 border-t' : ''}`}
                    style={{
                      color: 'var(--text-muted)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {opt.group}
                  </div>
                )}
                <button
                  type="button"
                  disabled={!canExport}
                  onClick={() => runAndClose(() => onExportFormat(opt.id))}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs disabled:opacity-40 cursor-pointer continuum-menu-item"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span className="font-mono-code font-medium">{opt.label}</span>
                  {opt.note && (
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {opt.note}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
          </div>
          )}
        </div>
      )}
    </div>
  );
};
