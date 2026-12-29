import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Columns2,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  Link2,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { FbmslVariant } from '@languages/core/types';
import { WorkspaceProgram } from '../data/presets';
import {
  MONO_FONT_OPTIONS,
  THEME_PRESETS,
  ThemePresetId,
  WorkspacePreferences,
} from '../platform/preferences';
import { ExportOptionItem } from './FileExportMenu';
import { ExportFormatId } from '../engine/mediaExport';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  prefs: WorkspacePreferences;
  programs: WorkspaceProgram[];
  activeProgramId: string;
  exportOptions: ExportOptionItem[];
  canExport: boolean;
  isAnimating: boolean;
  onUpdatePrefs: (patch: Partial<WorkspacePreferences>) => void;
  onSelectProgram: (id: string) => void;
  onTogglePlay: () => void;
  onResetTime: () => void;
  onToggleBake: () => void;
  onToggleCompareSnapshot: () => void;
  onToggleSpectrum: () => void;
  onCopyShareLink: () => void;
  onOpenFind: () => void;
  onExportFormat: (format: ExportFormatId) => void;
  onExportSource?: (variant: FbmslVariant) => void;
  onOpenFolder?: () => void;
  onSaveNative?: () => void;
  onToggleAutoSave?: () => void;
  autoSaveEnabled?: boolean;
  openedFolderName?: string | null;
}

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Files & Presets' | 'Themes' | 'Coding Fonts' | 'Exports';
  label: string;
  detail?: string;
  keywords: string;
  active?: boolean;
  swatches?: [string, string, string];
  icon: React.ReactNode;
  run: () => void;
}

function fuzzyScore(query: string, item: PaletteItem): number {
  if (!query) return 1;
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  const hay = `${item.label} ${item.detail ?? ''} ${item.group} ${item.keywords}`.toLowerCase();
  const labelLower = item.label.toLowerCase();
  if (labelLower === q) return 1000;
  if (labelLower.startsWith(q)) return 600;
  if (labelLower.includes(q)) return 400;
  if (hay.includes(q)) return 250;

  // Subsequence match fallback
  let qi = 0;
  let score = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) {
      score += 3;
      qi++;
    }
  }
  return qi === q.length ? score : 0;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  prefs,
  programs,
  activeProgramId,
  exportOptions,
  canExport,
  isAnimating,
  onUpdatePrefs,
  onSelectProgram,
  onTogglePlay,
  onResetTime,
  onToggleBake,
  onToggleCompareSnapshot,
  onToggleSpectrum,
  onCopyShareLink,
  onOpenFind,
  onExportFormat,
  onExportSource,
  onOpenFolder,
  onSaveNative,
  onToggleAutoSave,
  autoSaveEnabled = true,
  openedFolderName = null,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const iconCls = 'w-3.5 h-3.5 shrink-0';
    const actions: PaletteItem[] = [
      {
        id: 'act-play',
        group: 'Actions',
        label: isAnimating ? 'Pause Playback' : 'Play Playback',
        detail: 'Space',
        keywords: 'play pause stop resume animate transport',
        icon: isAnimating ? <Pause className={iconCls} /> : <Play className={iconCls} />,
        run: onTogglePlay,
      },
      {
        id: 'act-reset',
        group: 'Actions',
        label: 'Reset Clock',
        detail: 't = 0',
        keywords: 'reset rewind restart replay time zero',
        icon: <RotateCcw className={iconCls} />,
        run: onResetTime,
      },
      {
        id: 'act-bake',
        group: 'Actions',
        label: 'Pre-render / Bake Frames',
        detail: 'RAM cache',
        keywords: 'bake cache prerender frames smooth scrub',
        icon: <Layers className={iconCls} />,
        run: onToggleBake,
      },
      {
        id: 'act-compare',
        group: 'Actions',
        label: 'Toggle A/B Compare Snapshot',
        detail: 'Pin frame A',
        keywords: 'compare split wipe diff snapshot ab',
        icon: <Columns2 className={iconCls} />,
        run: onToggleCompareSnapshot,
      },
      {
        id: 'act-spectrum',
        group: 'Actions',
        label: 'Toggle Live Audio Spectrum',
        detail: 'FFT overlay',
        keywords: 'spectrum fft audio overlay frequency visualizer',
        icon: <Activity className={iconCls} />,
        run: onToggleSpectrum,
      },
      {
        id: 'act-find',
        group: 'Actions',
        label: 'Find & Replace in Editor',
        detail: 'Ctrl+F',
        keywords: 'find search replace editor',
        icon: <Search className={iconCls} />,
        run: onOpenFind,
      },
      {
        id: 'act-share',
        group: 'Actions',
        label: 'Copy Share Link',
        detail: '#s=',
        keywords: 'share link url snapshot copy',
        icon: <Link2 className={iconCls} />,
        run: onCopyShareLink,
      },
      {
        id: 'act-sidebar',
        group: 'Actions',
        label: prefs.sidebarOpen ? 'Hide Explorer Sidebar' : 'Show Explorer Sidebar',
        detail: 'Toggle',
        keywords: 'sidebar explorer files panel toggle',
        icon: <Sparkles className={iconCls} />,
        run: () => onUpdatePrefs({ sidebarOpen: !prefs.sidebarOpen }),
      },
      {
        id: 'act-ligatures',
        group: 'Actions',
        label: prefs.editorLigatures ? 'Disable Font Ligatures' : 'Enable Font Ligatures',
        detail: 'Editor',
        keywords: 'ligatures font arrows coding toggle',
        icon: <Type className={iconCls} />,
        run: () => onUpdatePrefs({ editorLigatures: !prefs.editorLigatures }),
      },
      {
        id: 'act-wrap',
        group: 'Actions',
        label: prefs.editorWordWrap ? 'Disable Word Wrap' : 'Enable Word Wrap',
        detail: 'Editor',
        keywords: 'word wrap soft wrap lines toggle',
        icon: <Sparkles className={iconCls} />,
        run: () => onUpdatePrefs({ editorWordWrap: !prefs.editorWordWrap }),
      },
      {
        id: 'act-linenums',
        group: 'Actions',
        label: prefs.editorLineNumbers ? 'Hide Line Numbers' : 'Show Line Numbers',
        detail: 'Editor',
        keywords: 'line numbers gutter toggle',
        icon: <Sparkles className={iconCls} />,
        run: () => onUpdatePrefs({ editorLineNumbers: !prefs.editorLineNumbers }),
      },
      {
        id: 'act-viewmode',
        group: 'Actions',
        label: prefs.viewMode === 'reference' ? 'Switch to Studio View' : 'Open Language Reference',
        detail: prefs.viewMode === 'reference' ? 'Studio' : 'Reference',
        keywords: 'ref reference docs manual emmet abbreviations studio view',
        icon: <FileCode2 className={iconCls} />,
        run: () =>
          onUpdatePrefs({
            viewMode: prefs.viewMode === 'reference' ? 'studio' : 'reference',
          }),
      },
      {
        id: 'act-gallery',
        group: 'Actions',
        label: prefs.viewMode === 'gallery' ? 'Back to Studio View' : 'Open Preset Gallery',
        detail: prefs.viewMode === 'gallery' ? 'Studio' : 'Gallery',
        keywords: 'gallery presets thumbnails browse visual showcase',
        icon: <Sparkles className={iconCls} />,
        run: () =>
          onUpdatePrefs({
            viewMode: prefs.viewMode === 'gallery' ? 'studio' : 'gallery',
          }),
      },
      ...(onOpenFolder
        ? [
            {
              id: 'act-open-folder',
              group: 'Actions' as const,
              label: openedFolderName ? `Change Linked Folder (${openedFolderName})` : 'Open Folder…',
              detail: 'Disk',
              keywords: 'open folder link directory disk local save workspace',
              icon: <FolderOpen className={iconCls} />,
              run: onOpenFolder,
            },
          ]
        : []),
      ...(onSaveNative
        ? [
            {
              id: 'act-save-source',
              group: 'Actions' as const,
              label: openedFolderName ? 'Save Source to Folder' : 'Save Source File…',
              detail: 'Ctrl+S',
              keywords: 'save source file disk write msls mslc',
              icon: <Save className={iconCls} />,
              run: onSaveNative,
            },
          ]
        : []),
      ...(onToggleAutoSave
        ? [
            {
              id: 'act-toggle-autosave',
              group: 'Actions' as const,
              label: autoSaveEnabled ? 'Disable Auto-Save to Disk' : 'Enable Auto-Save to Disk',
              detail: autoSaveEnabled ? 'ON' : 'OFF',
              keywords: 'autosave auto save disk toggle',
              icon: <Save className={iconCls} />,
              run: onToggleAutoSave,
            },
          ]
        : []),
    ];

    const files: PaletteItem[] = programs.map((p) => ({
      id: `file-${p.id}`,
      group: 'Files & Presets',
      label: p.name,
      detail: `${p.filename} · ${p.domain}`,
      keywords: `${p.filename} ${p.variant} ${p.domain} ${p.isPreset ? 'preset' : 'file'}`,
      active: p.id === activeProgramId,
      icon: <FileCode2 className={iconCls} />,
      run: () => {
        onSelectProgram(p.id);
        onUpdatePrefs({ viewMode: 'studio' });
      },
    }));

    const themes: PaletteItem[] = THEME_PRESETS.map((t) => ({
      id: `theme-${t.id}`,
      group: 'Themes',
      label: t.label,
      detail: t.category,
      keywords: `${t.category} ${t.isDark ? 'dark' : 'light'} theme color palette ${t.fontLabel}`,
      active: prefs.theme === t.id,
      swatches: t.swatches,
      icon: <Palette className={iconCls} />,
      run: () => onUpdatePrefs({ theme: t.id as ThemePresetId }),
    }));

    const fonts: PaletteItem[] = MONO_FONT_OPTIONS.map((f) => ({
      id: `font-${f.id}`,
      group: 'Coding Fonts',
      label: f.label,
      detail: f.styleTag,
      keywords: `font mono monospace ligature code typography ${f.styleTag}`,
      active: prefs.monoFontOverride === f.id,
      icon: <Type className={iconCls} />,
      run: () => onUpdatePrefs({ monoFontOverride: f.id }),
    }));

    const sourceExports: PaletteItem[] = onExportSource
      ? (['msls', 'mslc'] as FbmslVariant[]).map((v) => ({
          id: `export-src-${v}`,
          group: 'Exports',
          label: `Export .${v}`,
          detail: 'Source',
          keywords: `export download save source ${v} convert`,
          icon: <FileCode2 className={iconCls} />,
          run: () => onExportSource(v),
        }))
      : [];

    const exports: PaletteItem[] = [
      ...sourceExports,
      ...(canExport
        ? exportOptions.map((opt) => ({
            id: `export-${opt.id}`,
            group: 'Exports' as const,
            label: `Export ${opt.label}`,
            detail: opt.note ?? opt.group,
            keywords: `export download save ${opt.id} ${opt.group}`,
            icon: <Download className={iconCls} />,
            run: () => onExportFormat(opt.id),
          }))
        : []),
    ];

    return [...actions, ...files, ...exports, ...themes, ...fonts];
  }, [
    isAnimating,
    prefs,
    programs,
    activeProgramId,
    exportOptions,
    canExport,
    onTogglePlay,
    onResetTime,
    onToggleBake,
    onToggleCompareSnapshot,
    onToggleSpectrum,
    onOpenFind,
    onCopyShareLink,
    onUpdatePrefs,
    onSelectProgram,
    onExportFormat,
    onExportSource,
    onOpenFolder,
    onSaveNative,
    onToggleAutoSave,
    autoSaveEnabled,
    openedFolderName,
  ]);

  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    return items
      .map((item) => ({ item, score: fuzzyScore(query, item) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);
  }, [items, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector(`[data-idx="${selectedIdx}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIdx, open]);

  if (!open) return null;

  const runItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[selectedIdx]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[12vh] px-4 continuum-backdrop-in"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)', backdropFilter: 'blur(3px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        className="w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[68vh] continuum-modal-in"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center gap-2.5 px-3.5 h-11 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-header)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search actions, presets, ${THEME_PRESETS.length} themes, fonts, or exports...`}
            className="flex-1 bg-transparent text-sm focus:outline-none min-w-0"
            style={{ color: 'var(--text-primary)' }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 rounded cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd
            className="hidden sm:inline font-mono-code text-[10px] px-1.5 py-0.5 rounded border shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="overflow-y-auto continuum-scroll-gutter py-1.5 flex-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matching commands for “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = !query.trim() && (idx === 0 || filtered[idx - 1].group !== item.group);
              const isSelected = idx === selectedIdx;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div
                      className={`px-3.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider ${
                        idx > 0 ? 'mt-1 border-t' : ''
                      }`}
                      style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
                    >
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    data-idx={idx}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => runItem(item)}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition-colors cursor-pointer"
                    style={{
                      backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                      color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{
                          color: isSelected || item.active ? 'var(--accent-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {item.icon}
                      </span>
                      <span
                        className="truncate font-medium"
                        style={{ color: item.active ? 'var(--accent-primary)' : 'var(--text-primary)' }}
                      >
                        {item.label}
                      </span>
                      {item.swatches && (
                        <span className="flex items-center gap-0.5 shrink-0">
                          {item.swatches.map((hex, si) => (
                            <span
                              key={si}
                              className="w-2.5 h-2.5 rounded-full border border-black/15"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                      )}
                    </span>
                    <span
                      className="font-mono-code text-[10px] whitespace-nowrap shrink-0"
                      style={{ color: item.active ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                    >
                      {item.active ? 'active' : item.detail}
                    </span>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
