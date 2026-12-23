import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Download, FileCode2, FolderOpen, Link2, Save } from 'lucide-react';
import { FbmslVariant } from '@languages/core/types';
import { PackLoadStatus } from '@languages/core/packRegistry';
import { ExportFormatId } from '../engine/mediaExport';

export interface ExportOptionItem {
  id: ExportFormatId;
  label: string;
  group: string;
  note?: string;
}

interface FileExportMenuProps {
  activeVariant: FbmslVariant;
  canExport: boolean;
  packStatus?: Record<FbmslVariant, PackLoadStatus>;
  exportOptions: ExportOptionItem[];
  onOpenFile: () => void;
  onSaveNative: () => void;
  onCreateFile: (variant: FbmslVariant) => void;
  onExportFormat: (format: ExportFormatId) => void;
  onCopyShareLink?: () => void;
}

/**
 * Unified compact menu consolidating Import / Open, Native Save, New File,
 * and grouped media Export As options into a single header control.
 */
export const FileExportMenu: React.FC<FileExportMenuProps> = ({
  activeVariant,
  canExport,
  packStatus,
  exportOptions,
  onOpenFile,
  onSaveNative,
  onCreateFile,
  onExportFormat,
  onCopyShareLink,
}) => {
  const [open, setOpen] = useState(false);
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
        className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        style={{ backgroundColor: 'var(--accent-primary)' }}
      >
        <Download className="w-3.5 h-3.5" />
        File & Export
        <ChevronDown className="w-3.5 h-3.5 opacity-80" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-60 max-h-[82vh] overflow-y-auto rounded-lg border shadow-2xl py-1.5 z-50"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="px-3 pt-1 pb-1 text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
            File / Import
          </div>
          <button
            type="button"
            onClick={() => runAndClose(onOpenFile)}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-xs hover:opacity-100 transition-colors cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-elevated)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
            <span>Open / Import (.msls, .mslc)</span>
          </button>
          <button
            type="button"
            onClick={() => runAndClose(onSaveNative)}
            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-elevated)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <span className="flex items-center gap-2.5">
              <Save className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
              <span>Save Source</span>
            </span>
            <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
              .{activeVariant}
            </span>
          </button>
          {onCopyShareLink && (
            <button
              type="button"
              onClick={() => {
                onCopyShareLink();
                setLinkCopied(true);
                if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
                copiedTimerRef.current = window.setTimeout(() => setLinkCopied(false), 1400);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors cursor-pointer"
              style={{ color: linkCopied ? 'var(--accent-primary)' : 'var(--text-primary)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-elevated)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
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

          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

          <div className="px-3 pt-1 pb-0.5 text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Export Output As
          </div>
          {exportOptions.map((opt, idx) => {
            const showGroup = idx === 0 || exportOptions[idx - 1].group !== opt.group;
            return (
              <React.Fragment key={opt.id}>
                {showGroup && (
                  <div
                    className={`px-3 pt-1.5 pb-0.5 text-[10px] font-medium ${idx > 0 ? 'mt-1 border-t' : ''}`}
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
                  className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs disabled:opacity-40 cursor-pointer transition-colors"
                  style={{ color: 'var(--text-primary)' }}
                  onMouseEnter={(e) => {
                    if (canExport) e.currentTarget.style.backgroundColor = 'var(--bg-elevated)';
                  }}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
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
  );
};
