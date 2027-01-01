import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  Calculator,
  Columns2,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Hash,
  Layers,
  Link2,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Save,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import { STDLIB_DOCS } from '@languages/core/stdlib';
import { FbmslDiagnostic, FbmslProgram, FbmslVariant } from '@languages/core/types';
import { WorkspaceProgram } from '../data/presets';
import { EMMET_CATALOG, expandEmmetAbbreviation } from '../editor/emmet';
import {
  evaluatePaletteMath,
  extractProgramSymbols,
  looksLikeMathExpr,
  PaletteMode,
  parseLineJump,
  parsePaletteQuery,
} from '../editor/paletteSearch';
import {
  ACCENT_PRESETS,
  AccentColorId,
  MONO_FONT_OPTIONS,
  THEME_PRESETS,
  ThemePresetId,
  UI_FONT_OPTIONS,
  WorkspacePreferences,
} from '../platform/preferences';
import { ExportOptionItem } from './FileExportMenu';
import { ExportFormatId } from '../engine/mediaExport';

const RECENT_STORAGE_KEY = 'continuum-palette-recent-v1';
const RECENT_MATH_STORAGE_KEY = 'continuum-palette-recent-math-v1';
const MAX_RECENT = 50;
const ALL_MODE_RECENT_PREVIEW = 5;

interface SavedMathRecent {
  expr: string;
  result: string;
  action: 'copy' | 'insert';
}

function loadRecentIds(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_STORAGE_KEY) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function loadRecentMath(): Record<string, SavedMathRecent> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_MATH_STORAGE_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, SavedMathRecent> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof (val as SavedMathRecent).expr === 'string' &&
        typeof (val as SavedMathRecent).result === 'string' &&
        ((val as SavedMathRecent).action === 'copy' || (val as SavedMathRecent).action === 'insert')
      ) {
        out[key] = val as SavedMathRecent;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveRecentId(prev: string[], id: string): string[] {
  const next = [id, ...prev.filter((x) => x !== id)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function saveRecentMath(
  prev: Record<string, SavedMathRecent>,
  activeIds: string[],
  id?: string,
  entry?: SavedMathRecent,
): Record<string, SavedMathRecent> {
  const keep = new Set(activeIds);
  const next: Record<string, SavedMathRecent> = {};
  for (const [k, v] of Object.entries(prev)) {
    if (keep.has(k)) next[k] = v;
  }
  if (id && entry && keep.has(id)) {
    next[id] = entry;
  }
  try {
    localStorage.setItem(RECENT_MATH_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function clearRecentIds(): void {
  try {
    localStorage.removeItem(RECENT_STORAGE_KEY);
    localStorage.removeItem(RECENT_MATH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function copyText(text: string): void {
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      // ignore
    }
  };
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(fallback);
  } else {
    fallback();
  }
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  prefs: WorkspacePreferences;
  programs: WorkspaceProgram[];
  activeProgram: WorkspaceProgram | null;
  activeProgramId: string;
  fbmslProgram?: FbmslProgram | null;
  diagnostics?: FbmslDiagnostic[];
  lineCount?: number;
  paramsOpen?: boolean;
  exportOptions: ExportOptionItem[];
  canExport: boolean;
  canDirectRender?: boolean;
  isAnimating: boolean;
  onUpdatePrefs: (patch: Partial<WorkspacePreferences>) => void;
  onSelectProgram: (id: string) => void;
  onCreateFile?: (variant: FbmslVariant) => void;
  onDuplicateActive?: () => void;
  onFormatCode?: () => void;
  onConvertVariant?: () => void;
  onDirectRender?: () => void;
  onRandomizeParams?: () => void;
  onToggleParams?: () => void;
  onJumpToLine?: (line: number, column?: number) => void;
  onInsertSnippet?: (snippet: string) => void;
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
  onSaveAll?: () => void;
  onToggleAutoSave?: () => void;
  autoSaveEnabled?: boolean;
  openedFolderName?: string | null;
}

type PaletteGroup =
  | 'Calculator'
  | 'Go to Line'
  | 'Recent'
  | 'Symbols & Issues'
  | 'Actions'
  | 'Files & Presets'
  | 'Functions & Emmet'
  | 'Exports'
  | 'Themes'
  | 'Accents'
  | 'Coding Fonts'
  | 'UI Fonts';

interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  detail?: string;
  keywords: string;
  actionHint?: string;
  active?: boolean;
  trackRecent?: boolean;
  keepOpen?: boolean;
  mathEntry?: SavedMathRecent;
  swatches?: [string, string, string];
  accentDot?: string;
  icon: React.ReactNode;
  run: () => void;
}

const MODE_CHIPS: Array<{ id: PaletteMode; prefix: string; label: string }> = [
  { id: 'all', prefix: '', label: 'All' },
  { id: 'recents', prefix: '~ ', label: 'Recents' },
  { id: 'actions', prefix: '> ', label: 'Actions' },
  { id: 'files', prefix: '# ', label: 'Files' },
  { id: 'symbols', prefix: '@ ', label: 'Symbols' },
  { id: 'docs', prefix: '? ', label: 'Docs & Emmet' },
  { id: 'line', prefix: ':', label: 'Line' },
  { id: 'math', prefix: '= ', label: 'Math' },
];

function fuzzyScore(query: string, item: PaletteItem): number {
  if (!query) return 1;
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  const labelLower = item.label.toLowerCase();
  const hay = `${item.label} ${item.detail ?? ''} ${item.group} ${item.keywords}`.toLowerCase();
  if (labelLower === q) return 1000;
  if (labelLower.startsWith(q)) return 620;
  if (labelLower.includes(q)) return 420;
  if (hay.includes(q)) return 260;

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
  activeProgram,
  activeProgramId,
  fbmslProgram = null,
  diagnostics = [],
  lineCount = 1,
  paramsOpen = false,
  exportOptions,
  canExport,
  canDirectRender = false,
  isAnimating,
  onUpdatePrefs,
  onSelectProgram,
  onCreateFile,
  onDuplicateActive,
  onFormatCode,
  onConvertVariant,
  onDirectRender,
  onRandomizeParams,
  onToggleParams,
  onJumpToLine,
  onInsertSnippet,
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
  onSaveAll,
  onToggleAutoSave,
  autoSaveEnabled = true,
  openedFolderName = null,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentIds());
  const [recentMath, setRecentMath] = useState<Record<string, SavedMathRecent>>(() => loadRecentMath());
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setRecentIds(loadRecentIds());
      setRecentMath(loadRecentMath());
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const parsed = useMemo(() => parsePaletteQuery(query), [query]);
  const activeVariant: FbmslVariant = activeProgram?.variant ?? 'msls';
  const hasParams = Boolean(fbmslProgram?.init.params?.length);

  const catalog = useMemo(() => {
    const iconCls = 'w-3.5 h-3.5 shrink-0';

    const actions: PaletteItem[] = [
      ...(onDirectRender && canDirectRender
        ? [
            {
              id: 'act-direct-render',
              group: 'Actions' as const,
              label: 'Render Output',
              detail: 'Declarative',
              keywords: 'render export build output video image audio',
              actionHint: 'Render',
              trackRecent: true,
              icon: <Sparkles className={iconCls} />,
              run: onDirectRender,
            },
          ]
        : []),
      ...(onCreateFile
        ? [
            {
              id: 'act-new-msls',
              group: 'Actions' as const,
              label: 'New .msls File',
              detail: 'Standard',
              keywords: 'new create file msls program standard',
              actionHint: 'Create',
              trackRecent: true,
              icon: <FilePlus2 className={iconCls} />,
              run: () => onCreateFile('msls'),
            },
            {
              id: 'act-new-mslc',
              group: 'Actions' as const,
              label: 'New .mslc File',
              detail: 'Compact',
              keywords: 'new create file mslc program compact',
              actionHint: 'Create',
              trackRecent: true,
              icon: <FilePlus2 className={iconCls} />,
              run: () => onCreateFile('mslc'),
            },
          ]
        : []),
      ...(activeProgram && onFormatCode
        ? [
            {
              id: 'act-format',
              group: 'Actions' as const,
              label: 'Format Code',
              detail: `.${activeVariant}`,
              keywords: 'format prettify indent align tidy code',
              actionHint: 'Format',
              trackRecent: true,
              icon: <Wand2 className={iconCls} />,
              run: onFormatCode,
            },
          ]
        : []),
      ...(activeProgram && onConvertVariant
        ? [
            {
              id: 'act-convert',
              group: 'Actions' as const,
              label: `Convert to .${activeVariant === 'msls' ? 'mslc' : 'msls'}`,
              detail: 'Copy',
              keywords: 'convert transform msls mslc variant copy',
              actionHint: 'Convert',
              trackRecent: true,
              icon: <ArrowLeftRight className={iconCls} />,
              run: onConvertVariant,
            },
          ]
        : []),
      ...(activeProgram && onDuplicateActive
        ? [
            {
              id: 'act-duplicate',
              group: 'Actions' as const,
              label: 'Duplicate Active File',
              detail: activeProgram.filename,
              keywords: 'duplicate clone copy active file',
              actionHint: 'Duplicate',
              trackRecent: true,
              icon: <Copy className={iconCls} />,
              run: onDuplicateActive,
            },
          ]
        : []),
      {
        id: 'act-play',
        group: 'Actions',
        label: isAnimating ? 'Pause Playback' : 'Play Playback',
        detail: 'Space',
        keywords: 'play pause stop resume animate transport',
        actionHint: 'Toggle',
        trackRecent: true,
        icon: isAnimating ? <Pause className={iconCls} /> : <Play className={iconCls} />,
        run: onTogglePlay,
      },
      {
        id: 'act-reset',
        group: 'Actions',
        label: 'Reset Clock',
        detail: 't = 0',
        keywords: 'reset rewind restart replay time zero',
        actionHint: 'Reset',
        trackRecent: true,
        icon: <RotateCcw className={iconCls} />,
        run: onResetTime,
      },
      ...(onToggleParams && hasParams
        ? [
            {
              id: 'act-params',
              group: 'Actions' as const,
              label: paramsOpen ? 'Hide Parameters Drawer' : 'Show Parameters Drawer',
              detail: `${fbmslProgram?.init.params.length ?? 0} params`,
              keywords: 'parameters sliders controls drawer toggle params',
              actionHint: 'Toggle',
              trackRecent: true,
              icon: <SlidersHorizontal className={iconCls} />,
              run: onToggleParams,
            },
          ]
        : []),
      ...(onRandomizeParams && hasParams
        ? [
            {
              id: 'act-randomize-params',
              group: 'Actions' as const,
              label: 'Randomize Parameters',
              detail: 'Shuffle',
              keywords: 'randomize shuffle random dice params sliders',
              actionHint: 'Shuffle',
              trackRecent: true,
              icon: <Shuffle className={iconCls} />,
              run: onRandomizeParams,
            },
          ]
        : []),
      {
        id: 'act-bake',
        group: 'Actions',
        label: 'Pre-render / Bake Frames',
        detail: 'RAM cache',
        keywords: 'bake cache prerender frames smooth scrub',
        actionHint: 'Run',
        trackRecent: true,
        icon: <Layers className={iconCls} />,
        run: onToggleBake,
      },
      {
        id: 'act-compare',
        group: 'Actions',
        label: 'Toggle A/B Compare Snapshot',
        detail: 'Pin frame A',
        keywords: 'compare split wipe diff snapshot ab',
        actionHint: 'Toggle',
        trackRecent: true,
        icon: <Columns2 className={iconCls} />,
        run: onToggleCompareSnapshot,
      },
      {
        id: 'act-spectrum',
        group: 'Actions',
        label: 'Toggle Live Audio Spectrum',
        detail: 'FFT overlay',
        keywords: 'spectrum fft audio overlay frequency visualizer',
        actionHint: 'Toggle',
        trackRecent: true,
        icon: <Activity className={iconCls} />,
        run: onToggleSpectrum,
      },
      {
        id: 'act-find',
        group: 'Actions',
        label: 'Find & Replace in Editor',
        detail: 'Ctrl+F',
        keywords: 'find search replace editor',
        actionHint: 'Open',
        trackRecent: true,
        icon: <Search className={iconCls} />,
        run: onOpenFind,
      },
      {
        id: 'act-share',
        group: 'Actions',
        label: 'Copy Share Link',
        detail: '#s=',
        keywords: 'share link url snapshot copy',
        actionHint: 'Copy',
        trackRecent: true,
        icon: <Link2 className={iconCls} />,
        run: onCopyShareLink,
      },
      {
        id: 'act-sidebar',
        group: 'Actions',
        label: prefs.sidebarOpen ? 'Hide Explorer Sidebar' : 'Show Explorer Sidebar',
        detail: 'Toggle',
        keywords: 'sidebar explorer files panel toggle',
        actionHint: 'Toggle',
        icon: <Sparkles className={iconCls} />,
        run: () => onUpdatePrefs({ sidebarOpen: !prefs.sidebarOpen }),
      },
      {
        id: 'act-ligatures',
        group: 'Actions',
        label: prefs.editorLigatures ? 'Disable Font Ligatures' : 'Enable Font Ligatures',
        detail: 'Editor',
        keywords: 'ligatures font arrows coding toggle liga calt',
        actionHint: 'Toggle',
        icon: <Type className={iconCls} />,
        run: () => onUpdatePrefs({ editorLigatures: !prefs.editorLigatures }),
      },
      {
        id: 'act-wrap',
        group: 'Actions',
        label: prefs.editorWordWrap ? 'Disable Word Wrap' : 'Enable Word Wrap',
        detail: 'Editor',
        keywords: 'word wrap soft wrap lines toggle',
        actionHint: 'Toggle',
        icon: <Sparkles className={iconCls} />,
        run: () => onUpdatePrefs({ editorWordWrap: !prefs.editorWordWrap }),
      },
      {
        id: 'act-linenums',
        group: 'Actions',
        label: prefs.editorLineNumbers ? 'Hide Line Numbers' : 'Show Line Numbers',
        detail: 'Editor',
        keywords: 'line numbers gutter toggle',
        actionHint: 'Toggle',
        icon: <Sparkles className={iconCls} />,
        run: () => onUpdatePrefs({ editorLineNumbers: !prefs.editorLineNumbers }),
      },
      {
        id: 'act-viewmode',
        group: 'Actions',
        label: prefs.viewMode === 'reference' ? 'Switch to Studio View' : 'Open Language Reference',
        detail: prefs.viewMode === 'reference' ? 'Studio' : 'Reference',
        keywords: 'ref reference docs manual emmet ligatures abbreviations studio view',
        actionHint: 'Open',
        trackRecent: true,
        icon: <BookOpen className={iconCls} />,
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
        actionHint: 'Open',
        trackRecent: true,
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
              actionHint: 'Open',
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
              actionHint: 'Save',
              icon: <Save className={iconCls} />,
              run: onSaveNative,
            },
          ]
        : []),
      ...(onSaveAll
        ? [
            {
              id: 'act-save-all',
              group: 'Actions' as const,
              label: 'Save All Folders & Files',
              detail: 'Ctrl+Shift+S',
              keywords: 'save all folder tree sync disk',
              actionHint: 'Save',
              icon: <Save className={iconCls} />,
              run: onSaveAll,
            },
          ]
        : []),
      {
        id: 'act-clear-history',
        group: 'Actions',
        label: 'Clear Recent History',
        detail: `${recentIds.length} saved`,
        keywords: 'clear history recents reset erase wipe remove recent',
        actionHint: 'Clear',
        trackRecent: false,
        keepOpen: true,
        icon: <Trash2 className={iconCls} />,
        run: () => {
          clearRecentIds();
          setRecentIds([]);
          setRecentMath({});
          setSelectedIdx(0);
        },
      },
      ...(onToggleAutoSave
        ? [
            {
              id: 'act-toggle-autosave',
              group: 'Actions' as const,
              label: autoSaveEnabled ? 'Disable Auto-Save to Disk' : 'Enable Auto-Save to Disk',
              detail: autoSaveEnabled ? 'ON' : 'OFF',
              keywords: 'autosave auto save disk toggle',
              actionHint: 'Toggle',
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
      actionHint: 'Open',
      trackRecent: true,
      active: p.id === activeProgramId,
      icon: <FileCode2 className={iconCls} />,
      run: () => {
        onSelectProgram(p.id);
        onUpdatePrefs({ viewMode: 'studio' });
      },
    }));

    const symbols: PaletteItem[] = [
      ...extractProgramSymbols(fbmslProgram).map((sym) => ({
        id: sym.id,
        group: 'Symbols & Issues' as const,
        label: sym.name,
        detail: sym.detail,
        keywords: `${sym.kind} ${sym.name} line ${sym.line} symbol`,
        actionHint: sym.kind === 'param' ? 'Jump' : 'Go to line',
        icon:
          sym.kind === 'param' ? (
            <SlidersHorizontal className={iconCls} />
          ) : (
            <Hash className={iconCls} />
          ),
        run: () => {
          onUpdatePrefs({ viewMode: 'studio' });
          if (sym.kind === 'param' && onToggleParams && !paramsOpen) onToggleParams();
          onJumpToLine?.(sym.line, sym.column);
        },
      })),
      ...diagnostics.map((d, i) => ({
        id: `diag-${d.code}-${d.line}-${i}`,
        group: 'Symbols & Issues' as const,
        label: d.message,
        detail: `${d.severity.toUpperCase()} · L${d.line}:${d.column}`,
        keywords: `diagnostic ${d.severity} ${d.code} error warning line ${d.line}`,
        actionHint: 'Jump',
        icon:
          d.severity === 'error' ? (
            <AlertCircle className={iconCls} style={{ color: 'var(--status-danger)' }} />
          ) : (
            <AlertTriangle className={iconCls} style={{ color: 'var(--status-warning)' }} />
          ),
        run: () => {
          onUpdatePrefs({ viewMode: 'studio' });
          onJumpToLine?.(d.line, d.column);
        },
      })),
    ];

    const docs: PaletteItem[] = [
      ...STDLIB_DOCS.map((fn) => ({
        id: `doc-fn-${fn.name}`,
        group: 'Functions & Emmet' as const,
        label: fn.signature,
        detail: fn.category,
        keywords: `${fn.name} ${fn.category} ${fn.description} stdlib function doc`,
        actionHint: activeProgram && onInsertSnippet ? 'Insert' : 'Docs',
        icon: <BookOpen className={iconCls} />,
        run: () => {
          if (activeProgram && onInsertSnippet) {
            onInsertSnippet(`${fn.name}()`);
            onUpdatePrefs({ viewMode: 'studio' });
          } else {
            onUpdatePrefs({ viewMode: 'reference' });
          }
        },
      })),
      ...EMMET_CATALOG.filter((e) => e.variants.includes(activeVariant)).map((entry) => ({
        id: `doc-emmet-${entry.abbr}`,
        group: 'Functions & Emmet' as const,
        label: `emmet: ${entry.abbr}`,
        detail: entry.title,
        keywords: `${entry.abbr} ${(entry.aliases ?? []).join(' ')} ${entry.title} ${entry.description} emmet snippet boilerplate`,
        actionHint: activeProgram && onInsertSnippet ? 'Expand' : 'Docs',
        icon: <Sparkles className={iconCls} />,
        run: () => {
          if (activeProgram && onInsertSnippet) {
            const expanded = expandEmmetAbbreviation(entry.abbr, activeVariant);
            if (expanded) {
              onInsertSnippet(expanded.text);
              onUpdatePrefs({ viewMode: 'studio' });
              return;
            }
          }
          onUpdatePrefs({ viewMode: 'reference' });
        },
      })),
    ];

    const themes: PaletteItem[] = THEME_PRESETS.map((t) => ({
      id: `theme-${t.id}`,
      group: 'Themes',
      label: t.label,
      detail: `${t.category} · ${t.isDark ? 'Dark' : 'Light'}`,
      keywords: `${t.category} ${t.isDark ? 'dark' : 'light'} theme color palette ${t.fontLabel}`,
      actionHint: 'Apply',
      trackRecent: true,
      active: prefs.theme === t.id,
      swatches: t.swatches,
      icon: <Palette className={iconCls} />,
      run: () => onUpdatePrefs({ theme: t.id as ThemePresetId, isDark: t.isDark }),
    }));

    const accents: PaletteItem[] = ACCENT_PRESETS.map((a) => ({
      id: `accent-${a.id}`,
      group: 'Accents',
      label: `Accent: ${a.label}`,
      detail: a.primary,
      keywords: `accent color highlight swatch ${a.label}`,
      actionHint: 'Apply',
      active: prefs.accent === a.id,
      accentDot: a.primary,
      icon: <Palette className={iconCls} />,
      run: () => onUpdatePrefs({ accent: a.id as AccentColorId }),
    }));

    const monoFonts: PaletteItem[] = MONO_FONT_OPTIONS.map((f) => ({
      id: `font-${f.id}`,
      group: 'Coding Fonts',
      label: f.label,
      detail: f.styleTag,
      keywords: `font mono monospace ligature code typography ${f.styleTag}`,
      actionHint: 'Apply',
      active: prefs.monoFontOverride === f.id,
      icon: <Type className={iconCls} />,
      run: () => onUpdatePrefs({ monoFontOverride: f.id }),
    }));

    const uiFonts: PaletteItem[] = UI_FONT_OPTIONS.map((f) => ({
      id: `uifont-${f.id}`,
      group: 'UI Fonts',
      label: `UI Font: ${f.label}`,
      detail: f.styleTag,
      keywords: `ui interface font sans serif typography ${f.label} ${f.styleTag}`,
      actionHint: 'Apply',
      active: prefs.uiFontOverride === f.id,
      icon: <Type className={iconCls} />,
      run: () => onUpdatePrefs({ uiFontOverride: f.id }),
    }));

    const sourceExports: PaletteItem[] = onExportSource
      ? (['msls', 'mslc'] as FbmslVariant[]).map((v) => ({
          id: `export-src-${v}`,
          group: 'Exports',
          label: `Export .${v}`,
          detail: 'Source',
          keywords: `export download save source ${v} convert`,
          actionHint: 'Export',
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
            actionHint: 'Export',
            icon: <Download className={iconCls} />,
            run: () => onExportFormat(opt.id),
          }))
        : []),
    ];

    return { actions, files, symbols, docs, themes, accents, monoFonts, uiFonts, exports };
  }, [
    activeProgram,
    activeProgramId,
    activeVariant,
    autoSaveEnabled,
    canDirectRender,
    canExport,
    diagnostics,
    exportOptions,
    fbmslProgram,
    hasParams,
    isAnimating,
    onConvertVariant,
    onCopyShareLink,
    onCreateFile,
    onDirectRender,
    onDuplicateActive,
    onExportFormat,
    onExportSource,
    onFormatCode,
    onInsertSnippet,
    onJumpToLine,
    onOpenFind,
    onOpenFolder,
    onRandomizeParams,
    onResetTime,
    onSaveAll,
    onSaveNative,
    onSelectProgram,
    onToggleAutoSave,
    onToggleBake,
    onToggleCompareSnapshot,
    onToggleParams,
    onTogglePlay,
    onToggleSpectrum,
    onUpdatePrefs,
    openedFolderName,
    paramsOpen,
    prefs,
    programs,
    recentIds.length,
  ]);

  const filtered = useMemo<PaletteItem[]>(() => {
    const iconCls = 'w-3.5 h-3.5 shrink-0';
    const { mode, term } = parsed;

    // Dedicated Go to Line mode (":42" or ":42:8")
    if (mode === 'line') {
      const target = parseLineJump(term, lineCount);
      if (!activeProgram) {
        return [
          {
            id: 'line-no-file',
            group: 'Go to Line',
            label: 'Open a file first to jump to a line',
            detail: 'No active editor',
            keywords: '',
            trackRecent: false,
            icon: <Hash className={iconCls} />,
            run: () => {},
          },
        ];
      }
      if (!target) {
        return [
          {
            id: 'line-hint',
            group: 'Go to Line',
            label: `Type a line number (1–${lineCount}) or line:column`,
            detail: activeProgram.filename,
            keywords: '',
            actionHint: 'Jump',
            trackRecent: false,
            icon: <Hash className={iconCls} />,
            run: () => {},
          },
        ];
      }
      return [
        {
          id: `line-jump-${target.line}-${target.column}`,
          group: 'Go to Line',
          label: `Jump to Line ${target.line}, Column ${target.column}`,
          detail: `${activeProgram.filename} (of ${lineCount})`,
          keywords: '',
          actionHint: 'Jump',
          icon: <Hash className={iconCls} />,
          run: () => {
            onUpdatePrefs({ viewMode: 'studio' });
            onJumpToLine?.(target.line, target.column);
          },
        },
      ];
    }

    // Dedicated Math Calculator mode ("=440*2^(5/12)")
    if (mode === 'math') {
      const evalRes = evaluatePaletteMath(term);
      if (!evalRes) {
        return [
          {
            id: 'math-hint',
            group: 'Calculator',
            label: term ? 'Keep typing a valid math expression…' : 'Try =440 * 2^(5/12) or =sin(pi / 4)',
            detail: 'pi · tau · e · phi · trig',
            keywords: '',
            trackRecent: false,
            icon: <Calculator className={iconCls} />,
            run: () => {},
          },
        ];
      }
      const normExpr = term.trim().replace(/\s+/g, ' ');
      return [
        {
          id: `math-copy:${normExpr}`,
          group: 'Calculator',
          label: `= ${evalRes.formatted}`,
          detail: 'Enter to copy result',
          keywords: '',
          actionHint: 'Copy',
          mathEntry: { expr: normExpr, result: evalRes.formatted, action: 'copy' },
          icon: <Calculator className={iconCls} />,
          run: () => copyText(evalRes.formatted),
        },
        ...(activeProgram && onInsertSnippet
          ? [
              {
                id: `math-insert:${normExpr}`,
                group: 'Calculator' as const,
                label: `Insert ${evalRes.formatted} into editor`,
                detail: activeProgram.filename,
                keywords: '',
                actionHint: 'Insert',
                mathEntry: { expr: normExpr, result: evalRes.formatted, action: 'insert' as const },
                icon: <FileCode2 className={iconCls} />,
                run: () => {
                  onInsertSnippet(evalRes.formatted);
                  onUpdatePrefs({ viewMode: 'studio' });
                },
              },
            ]
          : []),
      ];
    }

    const fullCatalogById = new Map<string, PaletteItem>();
    for (const groupList of [
      catalog.actions,
      catalog.files,
      catalog.symbols,
      catalog.exports,
      catalog.themes,
      catalog.accents,
      catalog.monoFonts,
      catalog.uiFonts,
      catalog.docs,
    ]) {
      for (const entry of groupList) {
        fullCatalogById.set(entry.id, entry);
      }
    }

    const resolveRecentItem = (id: string): PaletteItem | undefined => {
      const fromCatalog = fullCatalogById.get(id);
      if (fromCatalog) return fromCatalog;

      const savedMath = recentMath[id];
      if (savedMath) {
        if (savedMath.action === 'insert') {
          return {
            id,
            group: 'Recent',
            label: `Insert ${savedMath.result} into editor`,
            detail: `${savedMath.expr} · ${activeProgram && onInsertSnippet ? 'Insert' : 'Copy'}`,
            keywords: `${savedMath.expr} ${savedMath.result} math calc calculator insert`,
            actionHint: activeProgram && onInsertSnippet ? 'Insert' : 'Copy',
            mathEntry: savedMath,
            icon: <FileCode2 className={iconCls} />,
            run: () => {
              if (activeProgram && onInsertSnippet) {
                onInsertSnippet(savedMath.result);
                onUpdatePrefs({ viewMode: 'studio' });
              } else {
                copyText(savedMath.result);
              }
            },
          };
        }
        return {
          id,
          group: 'Recent',
          label: `= ${savedMath.result}`,
          detail: `${savedMath.expr} · Copy`,
          keywords: `${savedMath.expr} ${savedMath.result} math calc calculator copy`,
          actionHint: 'Copy',
          mathEntry: savedMath,
          icon: <Calculator className={iconCls} />,
          run: () => copyText(savedMath.result),
        };
      }

      // Backwards-compatibility for older saved math IDs (pre-expression persistence)
      if (id.startsWith('math-res-') || id.startsWith('auto-math-')) {
        const result = id.startsWith('math-res-') ? id.slice('math-res-'.length) : id.slice('auto-math-'.length);
        if (!result) return undefined;
        return {
          id,
          group: 'Recent',
          label: `= ${result}`,
          detail: 'Calculator · Copy',
          keywords: `${result} math calc calculator copy`,
          actionHint: 'Copy',
          icon: <Calculator className={iconCls} />,
          run: () => copyText(result),
        };
      }
      if (id.startsWith('math-insert-')) {
        const result = id.slice('math-insert-'.length);
        if (!result) return undefined;
        return {
          id,
          group: 'Recent',
          label: `Insert ${result} into editor`,
          detail: activeProgram && onInsertSnippet ? 'Calculator · Insert' : 'Calculator · Copy',
          keywords: `${result} math calc calculator insert`,
          actionHint: activeProgram && onInsertSnippet ? 'Insert' : 'Copy',
          icon: <FileCode2 className={iconCls} />,
          run: () => {
            if (activeProgram && onInsertSnippet) {
              onInsertSnippet(result);
              onUpdatePrefs({ viewMode: 'studio' });
            } else {
              copyText(result);
            }
          },
        };
      }

      return undefined;
    };

    // Dedicated Recents mode ("~"): last 50 used items across the entire catalog + math
    if (mode === 'recents') {
      const clearCmd = catalog.actions.find((a) => a.id === 'act-clear-history');
      const recentItems = recentIds
        .map((id) => resolveRecentItem(id))
        .filter((x): x is PaletteItem => Boolean(x))
        .map((x) => ({ ...x, group: 'Recent' as const }));

      if (recentItems.length === 0) {
        return [];
      }

      const matched = term
        ? recentItems
            .map((item) => ({ item, score: fuzzyScore(term, item) }))
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .map((x) => x.item)
        : recentItems;

      if (!term && clearCmd) {
        return [...matched, { ...clearCmd, group: 'Actions' as const }];
      }
      return matched;
    }

    let pool: PaletteItem[] = [];
    if (mode === 'actions') {
      pool = catalog.actions;
    } else if (mode === 'files') {
      pool = catalog.files;
    } else if (mode === 'symbols') {
      pool = catalog.symbols;
    } else if (mode === 'docs') {
      pool = catalog.docs;
    } else if (mode === 'themes') {
      pool = [...catalog.themes, ...catalog.accents];
    } else {
      // Unified 'all' mode: keep empty view crisp, include docs & symbols once user types >= 2 chars
      const includeDeep = term.length >= 2;
      pool = [
        ...catalog.actions,
        ...catalog.files,
        ...(includeDeep ? catalog.symbols : []),
        ...catalog.exports,
        ...catalog.themes,
        ...catalog.accents,
        ...catalog.monoFonts,
        ...catalog.uiFonts,
        ...(includeDeep ? catalog.docs : []),
      ];
    }

    // Inline auto-eval math card when user types e.g. "440 * 1.5" in All mode
    const autoMath: PaletteItem[] =
      mode === 'all' && looksLikeMathExpr(term)
        ? (() => {
            const evalRes = evaluatePaletteMath(term);
            if (!evalRes) return [];
            const normExpr = term.trim().replace(/\s+/g, ' ');
            return [
              {
                id: `math-copy:${normExpr}`,
                group: 'Calculator' as const,
                label: `= ${evalRes.formatted}`,
                detail: `${normExpr} · Copy`,
                keywords: '',
                actionHint: 'Copy',
                mathEntry: { expr: normExpr, result: evalRes.formatted, action: 'copy' },
                icon: <Calculator className={iconCls} />,
                run: () => copyText(evalRes.formatted),
              },
            ];
          })()
        : [];

    if (!term) {
      if (mode === 'all' && recentIds.length > 0) {
        const recents = recentIds
          .map((id) => resolveRecentItem(id))
          .filter((x): x is PaletteItem => Boolean(x))
          .slice(0, ALL_MODE_RECENT_PREVIEW)
          .map((x) => ({ ...x, group: 'Recent' as const }));
        if (recents.length > 0) {
          const recentSet = new Set(recents.map((r) => r.id));
          return [...recents, ...pool.filter((p) => !recentSet.has(p.id))];
        }
      }
      return pool;
    }

    const ranked = pool
      .map((item) => ({ item, score: fuzzyScore(term, item) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);

    return [...autoMath, ...ranked];
  }, [activeProgram, catalog, lineCount, onInsertSnippet, onJumpToLine, onUpdatePrefs, parsed, recentIds, recentMath]);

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
    if (item.trackRecent !== false) {
      const nextIds = saveRecentId(recentIds, item.id);
      setRecentIds(nextIds);
      if (item.mathEntry || Object.keys(recentMath).length > 0) {
        setRecentMath((prev) => saveRecentMath(prev, nextIds, item.id, item.mathEntry));
      }
    }
    if (!item.keepOpen) {
      onClose();
    }
    item.run();
  };

  const applyModeChip = (chip: (typeof MODE_CHIPS)[number]) => {
    if (chip.id === 'all') {
      setQuery(parsed.term);
    } else if (parsed.mode === chip.id) {
      setQuery(parsed.term);
    } else {
      setQuery(`${chip.prefix}${parsed.term}`);
    }
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (parsed.mode !== 'all' && !parsed.term) {
        setQuery('');
      } else {
        onClose();
      }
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

  const activeItem = filtered[selectedIdx];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[10vh] px-4 continuum-backdrop-in"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)', backdropFilter: 'blur(3px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search and Command Palette"
        className="w-full max-w-2xl rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[74vh] continuum-modal-in"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Search Input */}
        <div
          className="flex items-center gap-2.5 px-3.5 h-11 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-header)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeItem ? `palette-opt-${selectedIdx}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files, actions, symbols (@), docs (?), line (:), or math (=)…"
            className="flex-1 bg-transparent text-sm focus:outline-none min-w-0"
            style={{ color: 'var(--text-primary)' }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="p-1 rounded cursor-pointer hover:bg-[var(--hover-subtle)]"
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

        {/* Mode Filter Chips */}
        <div
          className="flex items-center gap-1 px-3 py-1.5 border-b overflow-x-auto shrink-0"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
          role="tablist"
          aria-label="Search scopes"
        >
          {MODE_CHIPS.map((chip) => {
            const active = parsed.mode === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => applyModeChip(chip)}
                className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 border"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  borderColor: active ? 'var(--accent-primary)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {chip.prefix && (
                  <span className="font-mono-code text-[10px] opacity-75">{chip.prefix.trim()}</span>
                )}
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>

        {/* Results */}
        <div
          id="command-palette-listbox"
          ref={listRef}
          role="listbox"
          aria-label="Command palette results"
          className="overflow-y-auto continuum-scroll-gutter py-1.5 flex-1"
        >
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs space-y-1.5" style={{ color: 'var(--text-muted)' }}>
              <div>
                {parsed.mode === 'recents' && !parsed.term
                  ? 'No recent history yet — items you open or run will appear here (up to 50).'
                  : `No matches for “${query}”${
                      parsed.mode === 'symbols' && !activeProgram ? ' — open a file first to browse symbols.' : '.'
                    }`}
              </div>
              <div className="text-[11px] opacity-80">
                Try prefixes: <span className="font-mono-code">~</span> recents ·{' '}
                <span className="font-mono-code">&gt;</span> actions ·{' '}
                <span className="font-mono-code">#</span> files ·{' '}
                <span className="font-mono-code">@</span> symbols ·{' '}
                <span className="font-mono-code">?</span> docs ·{' '}
                <span className="font-mono-code">:</span> line ·{' '}
                <span className="font-mono-code">=</span> math
              </div>
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup =
                (!parsed.term || item.group === 'Calculator' || item.group === 'Go to Line') &&
                (idx === 0 || filtered[idx - 1].group !== item.group);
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
                    id={`palette-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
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
                        className={`truncate font-medium ${
                          item.group === 'Calculator' || item.group === 'Functions & Emmet'
                            ? 'font-mono-code'
                            : ''
                        }`}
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
                      {item.accentDot && (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                          style={{ backgroundColor: item.accentDot }}
                        />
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

        {/* Footer Hints */}
        <div
          className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-t text-[10px] shrink-0"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-header)',
            color: 'var(--text-muted)',
          }}
        >
          <span className="flex items-center gap-2.5 truncate">
            <span>
              <kbd className="font-mono-code">↑↓</kbd> Navigate
            </span>
            <span>
              <kbd className="font-mono-code">↵</kbd> {activeItem?.actionHint ?? 'Run'}
            </span>
            <span className="hidden sm:inline">
              <kbd className="font-mono-code">~ &gt; # @ ? : =</kbd> Scopes
            </span>
          </span>
          <span className="font-mono-code tabular-nums shrink-0">
            {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
          </span>
        </div>
      </div>
    </div>
  );
};
