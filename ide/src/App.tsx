import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Diamond,
  FileCode2,
  FolderOpen,
  LayoutGrid,
  Loader2,
  RotateCcw,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import {
  FbmslCompileResult,
  FbmslDiagnostic,
  FbmslMediaKind,
  FbmslVariant,
  LanguagePackRegistry,
  PackLoadStatus,
  buildNativeExportPayload,
  compileWithPack,
  convertWithPacks,
  createDefaultLanguagePackRegistry,
  detectVariantFromFilename,
  formatFbmsl,
  isFbmslProgramStatic,
} from '@languages';
import {
  formatParamScaleBadge,
  paramValueToSlider,
  sliderToParamValue,
} from '@languages/core/paramScale';
import { PRESET_PROGRAMS, WorkspaceProgram } from './data/presets';
import {
  PersistedWorkspaceState,
  WorkspaceFolder,
  canMoveNode,
  deleteFolderCascade,
  displayNameFromFilename,
  generateUniqueCopyFilename,
  getAncestorFolderIds,
  getFileRelativePath,
  getFolderRelativePath,
  makeFileId,
  makeFolderId,
  migrateWorkspaceStorage,
  normalizeFilenameForVariant,
  validateNodeName,
} from './workspace/tree';
import { AudioMetrics, CurveMetrics, FieldMetrics } from './engine/mediaAnalysis';
import { exportJobStore } from './engine/exportJobs';
import {
  DEFAULT_RENDER_EXPORT_SETTINGS,
  ExportFormatId,
  ExportResolutionOverride,
  RenderExportSettings,
  sanitizeBaseName,
} from './engine/mediaExport';
import {
  KeyframeStore,
  cycleKeyframeEase,
  evaluateKeyframeTrack,
  toggleKeyframeAt,
} from './engine/keyframes';
import { buildShareUrl, decodeShareSnapshot } from './engine/shareLink';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  WorkspacePreferences,
  applyWorkspaceTheme,
  loadRuntimeCapabilities,
  platform,
  sanitizePreferences,
} from './platform';
import {
  OpenedFolder,
  clearPersistedFolderHandle,
  createDirectoryInDirectory,
  ensureReadWritePermission,
  joinRelativePath,
  loadPersistedFolderHandle,
  moveEntryInDirectory,
  persistFolderHandle,
  pickLocalDirectory,
  readDirectoryTree,
  readFileFromDirectory,
  removeEntryFromDirectory,
  renameEntryInDirectory,
  saveSingleFileFallback,
  splitParentAndName,
  syncWorkspaceToDirectory,
  writeFileToDirectory,
} from './platform/folderAccess';
import { CodeEditor, CodeEditorHandle } from './components/CodeEditor';
import { CommandPalette } from './components/CommandPalette';
import { ContinuumWordmark } from './components/ContinuumLogo';
import { MediaViewport, MediaViewportHandle } from './components/MediaViewport';
import { OutputProperties } from './components/OutputProperties';
import { InspectorDrawer } from './components/InspectorDrawer';
import { Sidebar } from './components/Sidebar';
import { DocsView } from './components/DocsView';
import { PresetGallery } from './components/PresetGallery';
import { SettingsPopover } from './components/SettingsPopover';
import { ExportOptionItem, FileExportMenu } from './components/FileExportMenu';
import { ExportProgressTray } from './components/ExportProgressTray';
import {
  RenderDialogTarget,
  RenderPropertiesDialog,
} from './components/RenderPropertiesDialog';
import {
  AUDIO_VIDEO_DEFAULT_HEIGHT,
  AUDIO_VIDEO_DEFAULT_WIDTH,
  AudioPreviewSnapshot,
} from './engine/audioVideoVisuals';
import {
  describeDeclarativeRenderSpec,
  hasDeclarativeRenderSpec,
  resolveDeclarativeExportFormat,
  resolveRenderSettingsFromProgram,
} from './engine/renderResolve';

const FILES_STORAGE_KEY = 'continuum-fbmsl-files-v2';
const WORKSPACE_STORAGE_KEY = 'continuum-workspace-tree-v2';
const LAYOUT_STORAGE_KEY = 'continuum-layout-v1';
const SNAPSHOTS_STORAGE_KEY = 'continuum-param-snapshots-v1';
const KEYFRAMES_STORAGE_KEY = 'continuum-keyframes-v1';
const AUTO_SAVE_STORAGE_KEY = 'continuum-autosave-v1';

function loadAutoSavePref(): boolean {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AUTO_SAVE_STORAGE_KEY) : null;
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

const DEFAULT_SIDEBAR_WIDTH = 256;
const DEFAULT_EDITOR_RATIO = 0.54;

type LfoShape = 'off' | 'sine' | 'triangle' | 'saw';
const LFO_CYCLE: LfoShape[] = ['off', 'sine', 'triangle', 'saw'];

interface LayoutPrefs {
  sidebarWidth: number;
  editorRatio: number;
}

function loadLayoutPrefs(): LayoutPrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LAYOUT_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LayoutPrefs>;
      return {
        sidebarWidth:
          typeof parsed.sidebarWidth === 'number'
            ? Math.max(180, Math.min(440, parsed.sidebarWidth))
            : DEFAULT_SIDEBAR_WIDTH,
        editorRatio:
          typeof parsed.editorRatio === 'number'
            ? Math.max(0.28, Math.min(0.76, parsed.editorRatio))
            : DEFAULT_EDITOR_RATIO,
      };
    }
  } catch {
    // ignore
  }
  return { sidebarWidth: DEFAULT_SIDEBAR_WIDTH, editorRatio: DEFAULT_EDITOR_RATIO };
}

type SnapshotStore = Record<string, Array<Record<string, number> | null>>;

function loadSnapshotStore(): SnapshotStore {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SNAPSHOTS_STORAGE_KEY) : null;
    if (raw) return JSON.parse(raw) as SnapshotStore;
  } catch {
    // ignore
  }
  return {};
}

function loadKeyframeStore(): KeyframeStore {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEYFRAMES_STORAGE_KEY) : null;
    if (raw) return JSON.parse(raw) as KeyframeStore;
  } catch {
    // ignore
  }
  return {};
}

function evalLfo(shape: LfoShape, phase: number): number {
  const f = phase - Math.floor(phase);
  if (shape === 'sine') return 0.5 + 0.5 * Math.sin(f * Math.PI * 2);
  if (shape === 'triangle') return f < 0.5 ? f * 2 : 2 - f * 2;
  if (shape === 'saw') return f;
  return 0.5;
}

const NEW_FILE_TEMPLATES: Record<FbmslVariant, string> = {
  msls: `// New FBMSL Standard (.msls) file
program NewProgram "New Program"

init {
  identity {
    colorspace: RGB;
    fps: 60;
    resolution: 256x256;
    duration: 4.0;
  }

  define {
    param freq = 6.0 in [1.0, 20.0] step 0.25;
  }
}

process {
  execute {
    let w = sin(hypot(x, y) * freq - t * 1.8) * 0.5 + 0.5;
    R(x, y, t) = w * 0.85;
    G(x, y, t) = 0.2 + 0.65 * w;
    B(x, y, t) = 0.35 + 0.55 * (1.0 - w);
  }
}

render {
  mode: visual;
  format: png;
  clamp: true;
}`,
  mslc: `@init
// New FBMSL Compact (.mslc) file — strict order: @init -> @process -> @render
#NewProgram "New Program"
cs=HSV fps=60 res=256x256 dur=4.0
@freq=6.0[1.0..20.0:0.25]

@process
w=sin(hypot(x,y)*freq-t*1.8)*0.5+0.5
H(x,y,t)=fract(0.55+w*0.2+t*0.03)
S(x,y,t)=0.68
V(x,y,t)={x,y,t; w; +0.1}

@render
out=visual fmt=png clamp=on`,
};

function loadInitialWorkspace(): PersistedWorkspaceState {
  try {
    const rawV2 = typeof localStorage !== 'undefined' ? localStorage.getItem(WORKSPACE_STORAGE_KEY) : null;
    const rawV1 = typeof localStorage !== 'undefined' ? localStorage.getItem(FILES_STORAGE_KEY) : null;
    return migrateWorkspaceStorage(rawV2, rawV1);
  } catch {
    return { version: 2, folders: [], files: [], expandedFolderIds: [] };
  }
}

function loadPreferences(): WorkspacePreferences {
  const saved = platform.preferences.read<Partial<WorkspacePreferences> | null>(
    PREFERENCES_STORAGE_KEY,
    null
  );
  return sanitizePreferences(saved);
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<MediaViewportHandle>(null);

  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => loadPreferences());
  const [renderedViewMode, setRenderedViewMode] = useState<WorkspacePreferences['viewMode']>(
    () => prefs.viewMode
  );
  const [viewPhase, setViewPhase] = useState<'idle' | 'exiting' | 'entering'>('idle');
  const viewTransitionTimerRef = useRef<number | null>(null);
  const viewEnterTimerRef = useRef<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [initialWorkspace] = useState<PersistedWorkspaceState>(() => loadInitialWorkspace());
  const [folders, setFolders] = useState<WorkspaceFolder[]>(initialWorkspace.folders);
  const [customPrograms, setCustomPrograms] = useState<WorkspaceProgram[]>(initialWorkspace.files);
  const [expandedFolderIds, setExpandedFolderIds] = useState<string[]>(
    initialWorkspace.expandedFolderIds
  );
  const [packRegistry, setPackRegistry] = useState<LanguagePackRegistry>(() =>
    createDefaultLanguagePackRegistry()
  );
  const [packStatus, setPackStatus] = useState<Record<FbmslVariant, PackLoadStatus>>({
    msls: 'loading',
    mslc: 'loading',
  });
  const [samplesAvailable, setSamplesAvailable] = useState<boolean>(true);
  const [packVersion, setPackVersion] = useState<number>(0);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [isAnimating, setIsAnimating] = useState<boolean>(true);
  const [paramsOpen, setParamsOpen] = useState<boolean>(false); // Collapsed by default
  const [paramValues, setParamValues] = useState<Record<string, number>>({});
  const [convertNotice, setConvertNotice] = useState<FbmslDiagnostic[]>([]);
  const [fieldMetrics, setFieldMetrics] = useState<FieldMetrics | null>(null);
  const [audioMetrics, setAudioMetrics] = useState<AudioMetrics | null>(null);
  const [curveMetrics, setCurveMetrics] = useState<CurveMetrics | null>(null);
  const [renderBackend, setRenderBackend] = useState<string>('WebGL2 GPU');
  const [exportOptions, setExportOptions] = useState<ExportOptionItem[]>([]);
  const [renderSettings, setRenderSettings] = useState<RenderExportSettings>({
    ...DEFAULT_RENDER_EXPORT_SETTINGS,
  });
  const [renderDialogOpen, setRenderDialogOpen] = useState<boolean>(false);
  const [renderDialogTarget, setRenderDialogTarget] = useState<RenderDialogTarget>({
    kind: 'media',
    format: 'png',
  });
  const [audioPreviewSnapshot, setAudioPreviewSnapshot] = useState<AudioPreviewSnapshot | null>(null);
  const exportOverride: ExportResolutionOverride = useMemo(
    () => ({
      preset: renderSettings.preset,
      supersample: renderSettings.supersample,
      quality: renderSettings.quality,
      customWidth: renderSettings.customWidth,
      customHeight: renderSettings.customHeight,
      lockAspect: renderSettings.lockAspect,
    }),
    [
      renderSettings.preset,
      renderSettings.supersample,
      renderSettings.quality,
      renderSettings.customWidth,
      renderSettings.customHeight,
      renderSettings.lockAspect,
    ]
  );
  const handleExportOverrideChange = useCallback((next: ExportResolutionOverride) => {
    setRenderSettings((prev) => ({
      ...prev,
      preset: next.preset,
      supersample: next.supersample,
      quality: next.quality ?? prev.quality,
      customWidth: next.customWidth ?? prev.customWidth,
      customHeight: next.customHeight ?? prev.customHeight,
      lockAspect: next.lockAspect ?? prev.lockAspect,
    }));
  }, []);
  const [analysisActive, setAnalysisActive] = useState<boolean>(false);
  const [glslSource, setGlslSource] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [openedFolder, setOpenedFolder] = useState<OpenedFolder | null>(null);
  const [pendingFolderHandle, setPendingFolderHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [savedSnapshots, setSavedSnapshots] = useState<Record<string, string>>({});
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => loadAutoSavePref());
  const [diskSaveState, setDiskSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [layout, setLayout] = useState<LayoutPrefs>(() => loadLayoutPrefs());
  const [snapshotsByProgram, setSnapshotsByProgram] = useState<SnapshotStore>(() =>
    loadSnapshotStore()
  );
  const [keyframesByProgram, setKeyframesByProgram] = useState<KeyframeStore>(() =>
    loadKeyframeStore()
  );
  const [playheadNorm, setPlayheadNorm] = useState<number>(0);
  const [paramLfos, setParamLfos] = useState<Record<string, LfoShape>>({});
  const [diagnosticsCopied, setDiagnosticsCopied] = useState<boolean>(false);
  const diagnosticsCopyTimerRef = useRef<number | null>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const pendingShareParamsRef = useRef<Record<string, number> | null>(null);
  const lfoStartRef = useRef<number>(0);
  const playheadNormRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (diagnosticsCopyTimerRef.current !== null) {
        window.clearTimeout(diagnosticsCopyTimerRef.current);
      }
    };
  }, []);

  // Persist layout split sizes
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // ignore
    }
  }, [layout]);

  // Persist auto-save preference
  useEffect(() => {
    try {
      localStorage.setItem(AUTO_SAVE_STORAGE_KEY, autoSaveEnabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [autoSaveEnabled]);

  // Persist parameter snapshots
  useEffect(() => {
    try {
      localStorage.setItem(SNAPSHOTS_STORAGE_KEY, JSON.stringify(snapshotsByProgram));
    } catch {
      // ignore
    }
  }, [snapshotsByProgram]);

  // Persist keyframe automation tracks
  useEffect(() => {
    try {
      localStorage.setItem(KEYFRAMES_STORAGE_KEY, JSON.stringify(keyframesByProgram));
    } catch {
      // ignore
    }
  }, [keyframesByProgram]);

  // Keep open file tabs synced with active document
  useEffect(() => {
    if (!activeId) return;
    setOpenTabIds((prev) => (prev.includes(activeId) ? prev : [...prev, activeId]));
  }, [activeId]);

  // Restore previously linked folder handle from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    void loadPersistedFolderHandle().then(async (handle) => {
      if (cancelled || !handle) return;
      const granted = await ensureReadWritePermission(handle, false);
      if (cancelled) return;
      if (granted) {
        try {
          const entries = await readDirectoryTree(handle);
          if (!cancelled) {
            setOpenedFolder({ name: handle.name, handle, entries });
            setPendingFolderHandle(null);
          }
        } catch {
          if (!cancelled) setPendingFolderHandle(handle);
        }
      } else {
        setPendingFolderHandle(handle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Global Ctrl/Cmd+K (Command Palette), Ctrl/Cmd+S (Save Source), & Ctrl/Cmd+Shift+S (Save All)
  const saveHandlerRef = useRef<() => void>(() => {});
  const saveAllHandlerRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveAllHandlerRef.current();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveHandlerRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Boot shared URL snapshot (`#s=...`) once on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const decoded = decodeShareSnapshot(window.location.hash);
    if (!decoded) return;
    const trimmed = decoded.code.trimStart();
    const isMslc = trimmed.startsWith('@init') || /^@\w+\s*\n/.test(trimmed) || decoded.code.includes('\n@process');
    const variant: FbmslVariant = isMslc ? 'mslc' : 'msls';
    const baseSlug = decoded.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'shared';
    const filename = `${baseSlug}.${variant}`;
    let domain: FbmslMediaKind = 'visual';
    const pack = packRegistry.get(variant);
    if (pack) {
      const parsed = pack.parse(decoded.code);
      domain = parsed.program?.render.mode ?? 'visual';
    }
    const id = makeFileId();
    const sharedProgram: WorkspaceProgram = {
      id,
      name: `${decoded.name} (Shared)`,
      filename,
      variant,
      domain,
      parentId: null,
      code: decoded.code,
      updatedAt: Date.now(),
    };
    pendingShareParamsRef.current = decoded.params;
    setCustomPrograms((prev) => [...prev, sharedProgram]);
    setActiveId(id);
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Dynamically probe and load installed language packs and optional samples
  useEffect(() => {
    let cancelled = false;
    void loadRuntimeCapabilities().then((boot) => {
      if (cancelled) return;
      setPackRegistry(boot.registry);
      setPackStatus(boot.packStatus);
      setSamplesAvailable(boot.capabilities.samplesAvailable);
      setPackVersion((v) => v + 1);
      // If active preset belongs to a missing pack, switch to first available preset
      setActiveId((curId) => {
        if (!curId) return curId;
        const cur = PRESET_PROGRAMS.find((p) => p.id === curId);
        if (cur && boot.packStatus[cur.variant] === 'missing') {
          const fallback = PRESET_PROGRAMS.find((p) => boot.packStatus[p.variant] === 'installed');
          return fallback ? fallback.id : curId;
        }
        return curId;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Apply theme preset, accent color, and typography scales immediately
  useEffect(() => {
    applyWorkspaceTheme(prefs);
    platform.preferences.write(PREFERENCES_STORAGE_KEY, prefs);
  }, [prefs]);

  // Smoothly crossfade/lift between Studio, Gallery, and Reference views
  useEffect(() => {
    if (prefs.viewMode === renderedViewMode) return;
    if (viewTransitionTimerRef.current !== null) {
      window.clearTimeout(viewTransitionTimerRef.current);
      viewTransitionTimerRef.current = null;
    }
    if (viewEnterTimerRef.current !== null) {
      window.clearTimeout(viewEnterTimerRef.current);
      viewEnterTimerRef.current = null;
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setRenderedViewMode(prefs.viewMode);
      setViewPhase('idle');
      return;
    }
    setViewPhase('exiting');
    viewTransitionTimerRef.current = window.setTimeout(() => {
      viewTransitionTimerRef.current = null;
      setRenderedViewMode(prefs.viewMode);
      setViewPhase('entering');
      viewEnterTimerRef.current = window.setTimeout(() => {
        viewEnterTimerRef.current = null;
        setViewPhase('idle');
      }, 260);
    }, 130);
  }, [prefs.viewMode, renderedViewMode]);

  useEffect(() => {
    return () => {
      if (viewTransitionTimerRef.current !== null) window.clearTimeout(viewTransitionTimerRef.current);
      if (viewEnterTimerRef.current !== null) window.clearTimeout(viewEnterTimerRef.current);
    };
  }, []);

  const updatePrefs = (patch: Partial<WorkspacePreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  };

  const handleReturnToWorkspace = () => {
    setSettingsOpen(false);
    if (prefs.viewMode !== 'studio') {
      updatePrefs({ viewMode: 'studio' });
    }
  };

  const resetPrefs = () => {
    setPrefs({ ...DEFAULT_PREFERENCES });
  };

  const allPrograms = useMemo(
    () => [...PRESET_PROGRAMS, ...customPrograms],
    [customPrograms]
  );

  const activeProgram = useMemo(
    () => (activeId ? allPrograms.find((p) => p.id === activeId) ?? null : null),
    [allPrograms, activeId]
  );
  const activeVariant: FbmslVariant = activeProgram?.variant ?? 'msls';

  const [codeDocId, setCodeDocId] = useState<string | null>(activeProgram?.id ?? null);
  const [code, setCode] = useState<string>(activeProgram?.code ?? '');
  const [debouncedCode, setDebouncedCode] = useState<string>(activeProgram?.code ?? '');
  const activeVariantRef = useRef<FbmslVariant>(activeVariant);
  const editorRef = useRef<CodeEditorHandle>(null);

  // Immediately expose the active file's code on frame 0 so switching never lags on the previous document
  const effectiveCode =
    !activeProgram
      ? ''
      : codeDocId === activeProgram.id
      ? code
      : activeProgram.code;

  const dirtyFileIds = useMemo(() => {
    const dirty = new Set<string>();
    for (const f of customPrograms) {
      const snap = savedSnapshots[f.id];
      const current = f.id === activeProgram?.id ? effectiveCode : f.code;
      if (snap !== undefined ? current !== snap : !f.diskPath) {
        dirty.add(f.id);
      }
    }
    if (activeProgram?.isPreset && effectiveCode !== activeProgram.code) {
      dirty.add(activeProgram.id);
    }
    return dirty;
  }, [customPrograms, savedSnapshots, activeProgram, effectiveCode]);

  const dirtyDiskPaths = useMemo(() => {
    const set = new Set<string>();
    for (const f of customPrograms) {
      if (f.diskPath && dirtyFileIds.has(f.id)) {
        set.add(f.diskPath);
      }
    }
    return set;
  }, [customPrograms, dirtyFileIds]);

  // Switch active document immediately without debounce lag
  useEffect(() => {
    if (!activeProgram) {
      setCodeDocId(null);
      setCode('');
      setDebouncedCode('');
      setParamValues({});
      setParamLfos({});
      setConvertNotice([]);
      return;
    }
    activeVariantRef.current = activeProgram.variant;
    setCodeDocId(activeProgram.id);
    setCode(activeProgram.code);
    setDebouncedCode(activeProgram.code);
    if (pendingShareParamsRef.current) {
      setParamValues(pendingShareParamsRef.current);
      pendingShareParamsRef.current = null;
    } else {
      setParamValues({});
    }
    setParamLfos({});
    setConvertNotice([]);
    setRenderSettings((prev) => (prev.filenameBase ? { ...prev, filenameBase: '' } : prev));
  }, [activeProgram?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce live compilation during typing so expensive programs never stall keystrokes
  useEffect(() => {
    if (code === debouncedCode) return;
    const timer = setTimeout(() => {
      setDebouncedCode(code);
    }, 140);
    return () => clearTimeout(timer);
  }, [code, debouncedCode]);

  // Persist only unlinked scratch files so real computer files are never duplicated in localStorage
  useEffect(() => {
    const scratchFiles = customPrograms.filter((p) => !p.diskPath);
    const payload: PersistedWorkspaceState = {
      version: 2,
      folders: openedFolder ? [] : folders,
      files: scratchFiles,
      expandedFolderIds: openedFolder ? [] : expandedFolderIds,
    };
    platform.preferences.write(WORKSPACE_STORAGE_KEY, payload);
  }, [folders, customPrograms, expandedFolderIds, openedFolder]);

  // Debounced auto-save directly to disk for files linked to the opened computer folder
  useEffect(() => {
    if (!openedFolder || !autoSaveEnabled || !activeProgram) return;
    if (activeProgram.isPreset || !activeProgram.diskPath) return;
    const snap = savedSnapshots[activeProgram.id];
    if (snap === undefined || code === snap) return;

    const rootHandle = openedFolder.handle;
    const progId = activeProgram.id;
    const targetPath = activeProgram.diskPath;
    const contentToSave = code;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      setDiskSaveState('saving');
      void (async () => {
        try {
          await writeFileToDirectory(rootHandle, targetPath, contentToSave);
          if (cancelled) return;
          setSavedSnapshots((prev) => ({ ...prev, [progId]: contentToSave }));
          setDiskSaveState('saved');
          setFolderError(null);
        } catch (err) {
          if (cancelled) return;
          setDiskSaveState('error');
          setFolderError(
            err instanceof Error
              ? err.message
              : `Auto-save failed for ${targetPath}.`
          );
        }
      })();
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [openedFolder, autoSaveEnabled, activeProgram?.id, activeProgram?.isPreset, activeProgram?.diskPath, code, savedSnapshots]);

  const activePackStatus = packStatus[activeVariant];
  const activePack = packRegistry.get(activeVariant);

  const emptyCompileResult = (variant: FbmslVariant, rawSource = ''): FbmslCompileResult => ({
    variant,
    success: false,
    parseResult: {
      variant,
      program: null,
      diagnostics: [],
      rawSource,
    },
    executor: null,
    optimization: null,
    diagnostics: [],
    compileMs: 0,
  });

  const [compiledState, setCompiledState] = useState<{
    docId: string | null;
    packVersion: number;
    result: FbmslCompileResult;
  }>(() => ({
    docId: null,
    packVersion: -1,
    result: emptyCompileResult(activeVariant, ''),
  }));

  const activeDocId = activeProgram?.id ?? null;
  const targetCompileCode =
    !activeProgram
      ? ''
      : codeDocId === activeProgram.id
      ? debouncedCode
      : activeProgram.code;

  // Defer heavy compilation by one frame on document switch so the new tab, code, and cleared viewport paint immediately
  useEffect(() => {
    if (!activeProgram) {
      setCompiledState({
        docId: null,
        packVersion,
        result: emptyCompileResult(activeVariant, ''),
      });
      return;
    }
    if (!activePack) {
      if (activePackStatus === 'loading') {
        setCompiledState({
          docId: activeProgram.id,
          packVersion,
          result: emptyCompileResult(activeVariant, targetCompileCode),
        });
        return;
      }
      const unavailable = packRegistry.createUnavailableParseResult(
        activeVariant,
        targetCompileCode
      );
      setCompiledState({
        docId: activeProgram.id,
        packVersion,
        result: {
          variant: activeVariant,
          success: false,
          parseResult: unavailable,
          executor: null,
          optimization: null,
          diagnostics: unavailable.diagnostics,
          compileMs: 0,
        },
      });
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        const result = compileWithPack(targetCompileCode, activePack);
        if (cancelled) return;
        setCompiledState({
          docId: activeProgram.id,
          packVersion,
          result,
        });
      }, 0);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [activeDocId, targetCompileCode, activeVariant, activePack, activePackStatus, packRegistry, packVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const isCompilingSwitch = Boolean(
    activeProgram &&
      activePack &&
      (compiledState.docId !== activeProgram.id || compiledState.packVersion !== packVersion)
  );

  const compiled: FbmslCompileResult = useMemo(() => {
    if (!activeProgram) {
      return emptyCompileResult(activeVariant, '');
    }
    if (compiledState.docId !== activeProgram.id || compiledState.packVersion !== packVersion) {
      return emptyCompileResult(activeVariant, effectiveCode);
    }
    return compiledState.result;
  }, [activeProgram, activeVariant, compiledState, packVersion, effectiveCode]);

  const fbmslProgram = compiled.parseResult.program;
  const isStaticProgram = useMemo(
    () => isFbmslProgramStatic(fbmslProgram),
    [fbmslProgram]
  );
  const effectiveMediaKind: FbmslMediaKind =
    fbmslProgram?.render.mode ?? activeProgram?.domain ?? 'visual';
  const viewportDomain: 'field' | 'audio' | 'curve' | 'av' =
    effectiveMediaKind === 'av'
      ? 'av'
      : effectiveMediaKind === 'audio'
      ? 'audio'
      : effectiveMediaKind === 'curve'
      ? 'curve'
      : 'field';

  const currentParams = useMemo(() => {
    const out: Record<string, number> = {};
    if (fbmslProgram) {
      for (const p of fbmslProgram.init.params) {
        out[p.name] =
          paramValues[p.name] !== undefined ? paramValues[p.name] : p.defaultValue;
      }
    }
    return out;
  }, [fbmslProgram, paramValues]);

  // Smooth LFO modulation driver while playing
  const hasActiveLfo = useMemo(
    () => Object.values(paramLfos).some((shape) => shape !== 'off'),
    [paramLfos]
  );

  useEffect(() => {
    if (!hasActiveLfo || !isAnimating || prefs.viewMode !== 'studio' || !fbmslProgram) return;
    lfoStartRef.current = performance.now();
    let rafId = 0;
    const paramsDef = fbmslProgram.init.params;
    const tick = (now: number) => {
      const elapsedSec = (now - lfoStartRef.current) * 0.001;
      setParamValues((prev) => {
        let changed = false;
        const next = { ...prev };
        for (let idx = 0; idx < paramsDef.length; idx++) {
          const p = paramsDef[idx];
          const shape = paramLfos[p.name];
          if (!shape || shape === 'off') continue;
          const rateHz = 0.28 + (idx % 3) * 0.14;
          const norm = evalLfo(shape, elapsedSec * rateHz + idx * 0.17);
          const raw = p.min + norm * (p.max - p.min);
          const step = p.step > 0 ? p.step : 0.001;
          const quantized = Math.round((raw - p.min) / step) * step + p.min;
          const clamped = Math.max(p.min, Math.min(p.max, quantized));
          if (Math.abs((prev[p.name] ?? p.defaultValue) - clamped) > 1e-6) {
            next[p.name] = Number(clamped.toFixed(4));
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasActiveLfo, isAnimating, prefs.viewMode, fbmslProgram, paramLfos]);

  const handleCodeChange = (next: string) => {
    if (!activeProgram) return;
    setCode(next);
    setConvertNotice([]);
    if (!activeProgram.isPreset) {
      setCustomPrograms((prev) =>
        prev.map((p) =>
          p.id === activeProgram.id ? { ...p, code: next, updatedAt: Date.now() } : p
        )
      );
    }
  };

  const handleFormatCode = () => {
    if (!activeProgram) return;
    const formatted = formatFbmsl(code, activeProgram.variant, prefs.editorTabSize);
    if (formatted !== code) {
      handleCodeChange(formatted);
    }
  };

  const handleCloseTab = (id: string) => {
    setOpenTabIds((prev) => {
      const idx = prev.indexOf(id);
      if (idx === -1) return prev;
      const next = prev.filter((tid) => tid !== id);
      if (activeId === id) {
        const fallback = next.length > 0 ? next[Math.min(idx, next.length - 1)] : null;
        setActiveId(fallback);
      }
      return next;
    });
  };

  const activeKeyframes = activeProgram ? (keyframesByProgram[activeProgram.id] ?? {}) : {};
  const activeKeyframesRef = useRef(activeKeyframes);
  activeKeyframesRef.current = activeKeyframes;
  const paramsOpenRef = useRef(paramsOpen);
  paramsOpenRef.current = paramsOpen;
  const fbmslParamsRef = useRef(fbmslProgram?.init.params ?? []);
  fbmslParamsRef.current = fbmslProgram?.init.params ?? [];

  const handlePlayheadNormChange = useCallback((normT: number) => {
    playheadNormRef.current = normT;
    if (paramsOpenRef.current) {
      setPlayheadNorm((prev) => (Math.abs(prev - normT) > 0.004 ? normT : prev));
    }
    const tracks = activeKeyframesRef.current;
    const paramDefs = fbmslParamsRef.current;
    if (!paramDefs.length) return;
    let anyTrack = false;
    for (const p of paramDefs) {
      if (tracks[p.name]?.length) {
        anyTrack = true;
        break;
      }
    }
    if (!anyTrack) return;
    setParamValues((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const p of paramDefs) {
        const track = tracks[p.name];
        if (!track || track.length === 0) continue;
        const val = evaluateKeyframeTrack(track, normT);
        if (val === null) continue;
        const clamped = Math.max(p.min, Math.min(p.max, val));
        if (Math.abs((prev[p.name] ?? p.defaultValue) - clamped) > 1e-4) {
          next[p.name] = Number(clamped.toFixed(4));
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const handleToggleKeyframe = (paramName: string, currentVal: number) => {
    if (!activeProgram) return;
    const normT = playheadNormRef.current;
    const progId = activeProgram.id;
    setKeyframesByProgram((prev) => {
      const progTracks = { ...(prev[progId] ?? {}) };
      const updated = toggleKeyframeAt(progTracks[paramName], normT, currentVal);
      if (updated.length === 0) delete progTracks[paramName];
      else progTracks[paramName] = updated;
      return { ...prev, [progId]: progTracks };
    });
    setPlayheadNorm(normT);
  };

  const handleCycleKeyframeEaseAt = (paramName: string, kfT: number, remove: boolean) => {
    if (!activeProgram) return;
    const progId = activeProgram.id;
    setKeyframesByProgram((prev) => {
      const progTracks = { ...(prev[progId] ?? {}) };
      const list = progTracks[paramName];
      if (!list) return prev;
      if (remove) {
        const filtered = list.filter((k) => Math.abs(k.t - kfT) > 0.005);
        if (filtered.length === 0) delete progTracks[paramName];
        else progTracks[paramName] = filtered;
      } else {
        const updated = cycleKeyframeEase(list, kfT, 0.005);
        if (!updated) return prev;
        progTracks[paramName] = updated;
      }
      return { ...prev, [progId]: progTracks };
    });
  };

  const ensureExpanded = (folderId: string) => {
    const toOpen = getAncestorFolderIds(folderId, folders);
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of toOpen) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? Array.from(next) : prev;
    });
  };

  const handleToggleFolder = (folderId: string) => {
    setExpandedFolderIds((prev) =>
      prev.includes(folderId) ? prev.filter((id) => id !== folderId) : [...prev, folderId]
    );
  };

  const handleCreateFileInFolder = (
    rawName: string,
    parentId: string | null
  ): { ok: boolean; error?: string } => {
    const preferredVariant: FbmslVariant =
      packStatus[activeVariant] === 'installed'
        ? activeVariant
        : packStatus.msls === 'installed'
        ? 'msls'
        : packStatus.mslc === 'installed'
        ? 'mslc'
        : activeVariant;
    const { filename, variant } = normalizeFilenameForVariant(rawName, preferredVariant);
    const v = validateNodeName(filename, 'file', parentId, folders, customPrograms);
    if (!v.valid) return { ok: false, error: v.error };
    if (packStatus[variant] === 'missing' || packStatus[variant] === 'error') {
      return {
        ok: false,
        error: `${variant.toUpperCase()} language pack is not installed.`,
      };
    }

    const id = makeFileId();
    const templateCode = NEW_FILE_TEMPLATES[variant];
    const relPath = getFileRelativePath({ filename, parentId, isPreset: false }, folders);
    const next: WorkspaceProgram = {
      id,
      name: displayNameFromFilename(filename),
      filename,
      variant,
      domain: 'visual',
      parentId,
      diskPath: openedFolder ? relPath : undefined,
      code: templateCode,
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    if (parentId) ensureExpanded(parentId);
    setActiveId(id);
    updatePrefs({ viewMode: 'studio' });

    if (openedFolder) {
      void (async () => {
        try {
          await writeFileToDirectory(openedFolder.handle, relPath, templateCode);
          setSavedSnapshots((prev) => ({ ...prev, [id]: templateCode }));
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
        } catch (err) {
          setFolderError(err instanceof Error ? err.message : `Could not create ${relPath} on disk.`);
        }
      })();
    }
    return { ok: true };
  };

  const handleCreateFolder = (
    rawName: string,
    parentId: string | null
  ): { ok: boolean; error?: string } => {
    const name = rawName.trim();
    const v = validateNodeName(name, 'folder', parentId, folders, customPrograms);
    if (!v.valid) return { ok: false, error: v.error };
    const folder: WorkspaceFolder = {
      id: makeFolderId(),
      name,
      parentId,
      createdAt: Date.now(),
    };
    const nextFolders = [...folders, folder];
    setFolders(nextFolders);
    setExpandedFolderIds((prev) => (prev.includes(folder.id) ? prev : [...prev, folder.id]));
    if (parentId) ensureExpanded(parentId);

    if (openedFolder) {
      const relDir = getFolderRelativePath(folder.id, nextFolders);
      void (async () => {
        try {
          await createDirectoryInDirectory(openedFolder.handle, relDir);
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
        } catch (err) {
          setFolderError(err instanceof Error ? err.message : `Could not create folder ${relDir} on disk.`);
        }
      })();
    }
    return { ok: true };
  };

  const handleRenameFolder = (
    id: string,
    rawName: string
  ): { ok: boolean; error?: string } => {
    const target = folders.find((f) => f.id === id);
    if (!target) return { ok: false, error: 'Folder not found.' };
    const name = rawName.trim();
    const v = validateNodeName(name, 'folder', target.parentId, folders, customPrograms, id);
    if (!v.valid) return { ok: false, error: v.error };
    const oldDirPath = getFolderRelativePath(id, folders);
    const nextFolders = folders.map((f) => (f.id === id ? { ...f, name } : f));
    setFolders(nextFolders);

    if (openedFolder && oldDirPath) {
      const newDirPath = getFolderRelativePath(id, nextFolders);
      setCustomPrograms((prev) =>
        prev.map((p) => {
          if (p.diskPath && (p.diskPath === oldDirPath || p.diskPath.startsWith(`${oldDirPath}/`))) {
            return { ...p, diskPath: newDirPath + p.diskPath.slice(oldDirPath.length) };
          }
          return p;
        })
      );
      void (async () => {
        try {
          await renameEntryInDirectory(openedFolder.handle, oldDirPath, name, 'directory');
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
          setDiskSaveState('saved');
        } catch (err) {
          setDiskSaveState('error');
          setFolderError(
            err instanceof Error ? err.message : `Could not rename folder ${oldDirPath} on disk.`
          );
        }
      })();
    }
    return { ok: true };
  };

  const handleRenameFile = (
    id: string,
    rawName: string
  ): { ok: boolean; error?: string } => {
    const target = customPrograms.find((p) => p.id === id);
    if (!target) return { ok: false, error: 'File not found.' };
    const { filename, variant } = normalizeFilenameForVariant(rawName, target.variant);
    const v = validateNodeName(
      filename,
      'file',
      target.parentId ?? null,
      folders,
      customPrograms,
      id
    );
    if (!v.valid) return { ok: false, error: v.error };
    const oldRelPath = target.diskPath ?? getFileRelativePath(target, folders);
    const newRelPath = getFileRelativePath({ ...target, filename, diskPath: oldRelPath }, folders);
    setCustomPrograms((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              filename,
              variant,
              diskPath: openedFolder ? newRelPath : p.diskPath,
              name: displayNameFromFilename(filename),
              updatedAt: Date.now(),
            }
          : p
      )
    );

    if (openedFolder && oldRelPath !== newRelPath) {
      void (async () => {
        try {
          await renameEntryInDirectory(openedFolder.handle, oldRelPath, filename, 'file');
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
          setDiskSaveState('saved');
        } catch (err) {
          setDiskSaveState('error');
          setFolderError(
            err instanceof Error ? err.message : `Could not rename ${oldRelPath} on disk.`
          );
        }
      })();
    }
    return { ok: true };
  };

  const handleMoveNode = (
    kind: 'file' | 'folder',
    id: string,
    targetParentId: string | null
  ): { ok: boolean; error?: string } => {
    const check = canMoveNode(kind, id, targetParentId, folders, customPrograms);
    if (!check.ok) return { ok: false, error: check.reason };
    if (kind === 'folder') {
      const oldDirPath = getFolderRelativePath(id, folders);
      const nextFolders = folders.map((f) => (f.id === id ? { ...f, parentId: targetParentId } : f));
      const newDirPath = getFolderRelativePath(id, nextFolders);
      setFolders(nextFolders);
      if (openedFolder && oldDirPath && oldDirPath !== newDirPath) {
        setCustomPrograms((prev) =>
          prev.map((p) =>
            p.diskPath && p.diskPath.startsWith(`${oldDirPath}/`)
              ? { ...p, diskPath: newDirPath + p.diskPath.slice(oldDirPath.length) }
              : p
          )
        );
        void (async () => {
          try {
            await moveEntryInDirectory(openedFolder.handle, oldDirPath, newDirPath, 'directory');
            const entries = await readDirectoryTree(openedFolder.handle);
            setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
            setDiskSaveState('saved');
          } catch (err) {
            setDiskSaveState('error');
            setFolderError(
              err instanceof Error ? err.message : `Could not move folder ${oldDirPath} on disk.`
            );
          }
        })();
      }
    } else {
      const file = customPrograms.find((p) => p.id === id);
      const oldRelPath = file ? file.diskPath ?? getFileRelativePath(file, folders) : '';
      const newDir = getFolderRelativePath(targetParentId, folders);
      const newRelPath = file ? joinRelativePath(newDir, file.filename) : '';
      setCustomPrograms((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, parentId: targetParentId, diskPath: openedFolder ? newRelPath : p.diskPath }
            : p
        )
      );
      if (openedFolder && file && oldRelPath && oldRelPath !== newRelPath) {
        void (async () => {
          try {
            await moveEntryInDirectory(openedFolder.handle, oldRelPath, newRelPath, 'file');
            const entries = await readDirectoryTree(openedFolder.handle);
            setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
            setDiskSaveState('saved');
          } catch (err) {
            setDiskSaveState('error');
            setFolderError(
              err instanceof Error ? err.message : `Could not move ${oldRelPath} on disk.`
            );
          }
        })();
      }
    }
    if (targetParentId) ensureExpanded(targetParentId);
    return { ok: true };
  };

  const handleDuplicateFile = (id: string, targetParentId?: string | null) => {
    const source = allPrograms.find((p) => p.id === id);
    if (!source) return;
    const parentId =
      targetParentId !== undefined
        ? targetParentId
        : source.isPreset
        ? null
        : source.parentId ?? null;
    const filename = generateUniqueCopyFilename(source.filename, parentId, customPrograms);
    const parentDiskDir =
      openedFolder && source.diskPath ? splitParentAndName(source.diskPath).parentPath : '';
    const relPath = openedFolder
      ? joinRelativePath(parentDiskDir, filename)
      : getFileRelativePath({ filename, parentId, isPreset: false }, folders);
    const newId = makeFileId();
    const next: WorkspaceProgram = {
      id: newId,
      name: displayNameFromFilename(filename),
      filename,
      variant: source.variant,
      domain: source.domain,
      code: source.code,
      parentId,
      diskPath: openedFolder ? relPath : undefined,
      isPreset: false,
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    if (parentId) ensureExpanded(parentId);
    setActiveId(newId);
    updatePrefs({ viewMode: 'studio' });

    if (openedFolder) {
      setDiskSaveState('saving');
      void (async () => {
        try {
          await writeFileToDirectory(openedFolder.handle, relPath, source.code);
          setSavedSnapshots((prev) => ({ ...prev, [newId]: source.code }));
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
          setDiskSaveState('saved');
          setFolderError(null);
        } catch (err) {
          setDiskSaveState('error');
          setFolderError(err instanceof Error ? err.message : `Could not save ${relPath} on disk.`);
        }
      })();
    }
  };

  const handleCreateFile = (variant: FbmslVariant) => {
    if (packStatus[variant] === 'missing' || packStatus[variant] === 'error') return;
    let idx = customPrograms.filter((p) => p.variant === variant).length + 1;
    let filename = `program-${idx}.${variant}`;
    while (!validateNodeName(filename, 'file', null, folders, customPrograms).valid) {
      idx++;
      filename = `program-${idx}.${variant}`;
    }
    if (openedFolder) {
      void handleCreateDiskFile('', filename);
      return;
    }
    handleCreateFileInFolder(filename, null);
  };

  const handleDeleteFile = (id: string) => {
    const target = customPrograms.find((p) => p.id === id);
    const relPath = target?.diskPath ?? '';
    setCustomPrograms((prev) => prev.filter((p) => p.id !== id));
    setSavedSnapshots((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setOpenTabIds((prev) => {
      const next = prev.filter((tid) => tid !== id);
      if (activeId === id) {
        setActiveId(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
    if (openedFolder && relPath) {
      void (async () => {
        try {
          await removeEntryFromDirectory(openedFolder.handle, relPath, 'file');
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
          setDiskSaveState('saved');
        } catch (err) {
          setDiskSaveState('error');
          setFolderError(
            err instanceof Error ? err.message : `Could not delete ${relPath} from disk.`
          );
        }
      })();
    }
  };

  const handleDeleteFolder = (id: string) => {
    const relDir = getFolderRelativePath(id, folders);
    const res = deleteFolderCascade(id, folders, customPrograms);
    setFolders(res.folders);
    setCustomPrograms(res.files);
    setExpandedFolderIds((prev) => prev.filter((fid) => !res.removedFolderIds.has(fid)));
    setOpenTabIds((prev) => {
      const next = prev.filter((tid) => !res.removedFileIds.has(tid));
      if (activeId && res.removedFileIds.has(activeId)) {
        setActiveId(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
    if (openedFolder && relDir) {
      void (async () => {
        try {
          await removeEntryFromDirectory(openedFolder.handle, relDir, 'directory');
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
          setDiskSaveState('saved');
        } catch (err) {
          setDiskSaveState('error');
          setFolderError(
            err instanceof Error ? err.message : `Could not delete folder ${relDir} from disk.`
          );
        }
      })();
    }
  };

  const handleOpenDiskClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let rawSource: string;
    try {
      rawSource = await file.text();
    } catch (err) {
      setConvertNotice([
        {
          severity: 'error',
          code: 'FBMSL_FILE_READ_FAILED',
          message: err instanceof Error ? err.message : `Failed to read '${file.name}'.`,
          line: 1,
          column: 1,
          variant: 'fbmsl',
          stage: 'io',
        },
      ]);
      return;
    }
    const extVariant = detectVariantFromFilename(file.name);
    const notices: FbmslDiagnostic[] = [];
    let variant: FbmslVariant = extVariant ?? 'msls';
    let mediaKind: FbmslMediaKind = 'visual';

    if (!extVariant) {
      notices.push({
        severity: 'error',
        code: 'FBMSL_INVALID_EXTENSION',
        message: `Unsupported file extension for '${file.name}'. Expected '.msls' or '.mslc'.`,
        line: 1,
        column: 1,
        variant: 'fbmsl',
        stage: 'io',
      });
    } else {
      const pack = packRegistry.get(extVariant);
      if (pack) {
        const parsed = pack.parse(rawSource);
        mediaKind = parsed.program?.render.mode ?? 'visual';
      } else {
        notices.push(...packRegistry.createUnavailableParseResult(extVariant, rawSource).diagnostics);
      }
    }

    const id = makeFileId();
    const next: WorkspaceProgram = {
      id,
      name: displayNameFromFilename(file.name),
      filename: file.name,
      variant,
      domain: mediaKind,
      parentId: null,
      code: rawSource,
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    setActiveId(id);
    updatePrefs({ viewMode: 'studio' });
    setConvertNotice(notices);
  };

  const handleOpenFolder = async () => {
    setFolderError(null);
    try {
      const picked = await pickLocalDirectory();
      if (!picked) return;
      await persistFolderHandle(picked.handle);
      const entries = await readDirectoryTree(picked.handle);
      setOpenedFolder({ name: picked.name, handle: picked.handle, entries });
      setPendingFolderHandle(null);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Unable to open folder.');
      updatePrefs({ sidebarOpen: true, viewMode: 'studio' });
    }
  };

  const handleReconnectFolder = async () => {
    if (!pendingFolderHandle) return;
    setFolderError(null);
    const granted = await ensureReadWritePermission(pendingFolderHandle, true);
    if (!granted) {
      setFolderError(`Permission denied for "${pendingFolderHandle.name}". Click Open Folder to choose a folder.`);
      return;
    }
    try {
      const entries = await readDirectoryTree(pendingFolderHandle);
      setOpenedFolder({ name: pendingFolderHandle.name, handle: pendingFolderHandle, entries });
      setPendingFolderHandle(null);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Unable to reopen folder.');
    }
  };

  const handleForgetPendingFolder = () => {
    setPendingFolderHandle(null);
    void clearPersistedFolderHandle();
  };

  const handleRefreshFolder = async () => {
    if (!openedFolder) return;
    try {
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Unable to refresh folder.');
    }
  };

  // Auto-refresh linked folder tree when returning focus to the app window
  useEffect(() => {
    if (!openedFolder) return;
    const handle = openedFolder.handle;
    const refreshQuietly = () => {
      if (document.visibilityState === 'hidden') return;
      void readDirectoryTree(handle)
        .then((entries) => {
          setOpenedFolder((prev) => (prev && prev.handle === handle ? { ...prev, entries } : prev));
        })
        .catch(() => {
          // Ignore transient permission loss on unfocused background tabs
        });
    };
    window.addEventListener('focus', refreshQuietly);
    document.addEventListener('visibilitychange', refreshQuietly);
    return () => {
      window.removeEventListener('focus', refreshQuietly);
      document.removeEventListener('visibilitychange', refreshQuietly);
    };
  }, [openedFolder?.handle]);

  const handleCloseFolder = () => {
    setOpenedFolder(null);
    setPendingFolderHandle(null);
    setFolderError(null);
    void clearPersistedFolderHandle();
  };

  const handleOpenDiskFileFromFolder = async (relativePath: string, name: string) => {
    if (!openedFolder) return;
    try {
      const existing = customPrograms.find((p) => p.diskPath === relativePath);
      if (existing) {
        setActiveId(existing.id);
        updatePrefs({ viewMode: 'studio' });
        return;
      }
      const rawSource = await readFileFromDirectory(openedFolder.handle, relativePath);
      const variant = detectVariantFromFilename(name) ?? 'msls';
      const pack = packRegistry.get(variant);
      let mediaKind: FbmslMediaKind = 'visual';
      const notices: FbmslDiagnostic[] = [];
      if (pack) {
        const parsed = pack.parse(rawSource);
        mediaKind = parsed.program?.render.mode ?? 'visual';
      } else {
        notices.push(...packRegistry.createUnavailableParseResult(variant, rawSource).diagnostics);
      }
      const id = makeFileId();
      const next: WorkspaceProgram = {
        id,
        name: displayNameFromFilename(name),
        filename: name,
        variant,
        domain: mediaKind,
        parentId: null,
        diskPath: relativePath,
        code: rawSource,
        updatedAt: Date.now(),
      };
      setCustomPrograms((prev) => [...prev, next]);
      setSavedSnapshots((prev) => ({ ...prev, [id]: rawSource }));
      setActiveId(id);
      updatePrefs({ viewMode: 'studio' });
      setConvertNotice(notices);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : `Unable to open ${name}.`);
    }
  };

  const handleCreateDiskFile = async (
    parentPath: string,
    rawName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!openedFolder) return { ok: false, error: 'No folder linked.' };
    if (/[\\/:*?"<>|]/.test(rawName)) {
      return { ok: false, error: 'Cannot contain \\ / : * ? " < > |' };
    }
    const { filename, variant } = normalizeFilenameForVariant(rawName, activeVariant);
    const relPath = joinRelativePath(parentPath, filename);
    const templateCode = NEW_FILE_TEMPLATES[variant];
    try {
      await writeFileToDirectory(openedFolder.handle, relPath, templateCode);
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      const id = makeFileId();
      const next: WorkspaceProgram = {
        id,
        name: displayNameFromFilename(filename),
        filename,
        variant,
        domain: 'visual',
        parentId: null,
        diskPath: relPath,
        code: templateCode,
        updatedAt: Date.now(),
      };
      setCustomPrograms((prev) => [...prev, next]);
      setSavedSnapshots((prev) => ({ ...prev, [id]: templateCode }));
      setActiveId(id);
      updatePrefs({ viewMode: 'studio' });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to create file.' };
    }
  };

  const handleCreateDiskFolder = async (
    parentPath: string,
    rawName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!openedFolder) return { ok: false, error: 'No folder linked.' };
    const clean = rawName.trim();
    if (!clean || clean === '.' || clean === '..') return { ok: false, error: 'Invalid folder name.' };
    if (/[\\/:*?"<>|]/.test(clean)) {
      return { ok: false, error: 'Cannot contain \\ / : * ? " < > |' };
    }
    const relDir = joinRelativePath(parentPath, clean);
    try {
      await createDirectoryInDirectory(openedFolder.handle, relDir);
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to create folder.' };
    }
  };

  const handleRenameDiskEntry = async (
    relativePath: string,
    rawName: string,
    kind: 'file' | 'directory'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!openedFolder) return { ok: false, error: 'No folder linked.' };
    const clean = rawName.trim();
    if (!clean || clean === '.' || clean === '..') return { ok: false, error: 'Invalid name.' };
    if (/[\\/:*?"<>|]/.test(clean)) {
      return { ok: false, error: 'Cannot contain \\ / : * ? " < > |' };
    }
    try {
      const newRelPath = await renameEntryInDirectory(openedFolder.handle, relativePath, clean, kind);
      const { name: newName } = splitParentAndName(newRelPath);
      setCustomPrograms((prev) =>
        prev.map((p) => {
          if (kind === 'file' && p.diskPath === relativePath) {
            return {
              ...p,
              diskPath: newRelPath,
              filename: newName,
              variant: detectVariantFromFilename(newName) ?? p.variant,
              name: displayNameFromFilename(newName),
              updatedAt: Date.now(),
            };
          }
          if (kind === 'directory' && p.diskPath && p.diskPath.startsWith(`${relativePath}/`)) {
            return { ...p, diskPath: newRelPath + p.diskPath.slice(relativePath.length) };
          }
          return p;
        })
      );
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      setDiskSaveState('saved');
      return { ok: true };
    } catch (err) {
      setDiskSaveState('error');
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to rename.' };
    }
  };

  const handleMoveDiskEntry = async (
    oldRelPath: string,
    targetDirPath: string,
    kind: 'file' | 'directory'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!openedFolder) return { ok: false, error: 'No folder linked.' };
    const { parentPath: oldParent, name } = splitParentAndName(oldRelPath);
    if (!name) return { ok: false, error: 'Invalid path.' };
    if (oldParent === targetDirPath) return { ok: true };
    if (kind === 'directory' && (targetDirPath === oldRelPath || targetDirPath.startsWith(`${oldRelPath}/`))) {
      return { ok: false, error: 'Cannot move a folder into itself.' };
    }
    const newRelPath = joinRelativePath(targetDirPath, name);
    setDiskSaveState('saving');
    try {
      await moveEntryInDirectory(openedFolder.handle, oldRelPath, newRelPath, kind);
      setCustomPrograms((prev) =>
        prev.map((p) => {
          if (kind === 'file' && p.diskPath === oldRelPath) {
            return { ...p, diskPath: newRelPath, updatedAt: Date.now() };
          }
          if (kind === 'directory' && p.diskPath && p.diskPath.startsWith(`${oldRelPath}/`)) {
            return { ...p, diskPath: newRelPath + p.diskPath.slice(oldRelPath.length) };
          }
          return p;
        })
      );
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      setDiskSaveState('saved');
      setFolderError(null);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to move item on disk.';
      setDiskSaveState('error');
      setFolderError(msg);
      return { ok: false, error: msg };
    }
  };

  const handleSaveScratchFile = async (id: string) => {
    const file = customPrograms.find((p) => p.id === id);
    if (!file) return;
    const currentCode = file.id === activeProgram?.id ? code : file.code;
    const payload = buildNativeExportPayload(file.filename, file.variant, currentCode);

    if (!openedFolder) {
      try {
        const result = await saveSingleFileFallback(payload.filename, payload.content);
        if (result.saved) {
          setSavedSnapshots((prev) => ({ ...prev, [file.id]: currentCode }));
        }
      } catch (err) {
        setFolderError(err instanceof Error ? err.message : `Could not save ${file.filename}.`);
      }
      return;
    }

    setDiskSaveState('saving');
    try {
      await writeFileToDirectory(openedFolder.handle, payload.filename, payload.content);
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      setCustomPrograms((prev) =>
        prev.map((p) =>
          p.id === file.id
            ? { ...p, code: currentCode, diskPath: payload.filename, parentId: null, updatedAt: Date.now() }
            : p
        )
      );
      setSavedSnapshots((prev) => ({ ...prev, [file.id]: currentCode }));
      setDiskSaveState('saved');
      setFolderError(null);
    } catch (err) {
      setDiskSaveState('error');
      setFolderError(err instanceof Error ? err.message : `Could not save ${payload.filename} to disk.`);
    }
  };

  const handleDeleteDiskEntry = async (
    relativePath: string,
    kind: 'file' | 'directory'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!openedFolder) return { ok: false, error: 'No folder linked.' };
    try {
      await removeEntryFromDirectory(openedFolder.handle, relativePath, kind);
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      const removedIds = new Set<string>();
      setCustomPrograms((prev) =>
        prev.filter((p) => {
          if (!p.diskPath) return true;
          const keep =
            kind === 'file'
              ? p.diskPath !== relativePath
              : p.diskPath !== relativePath && !p.diskPath.startsWith(`${relativePath}/`);
          if (!keep) removedIds.add(p.id);
          return keep;
        })
      );
      if (removedIds.size > 0) {
        setOpenTabIds((prev) => {
          const next = prev.filter((tid) => !removedIds.has(tid));
          if (activeId && removedIds.has(activeId)) {
            setActiveId(next.length > 0 ? next[next.length - 1] : null);
          }
          return next;
        });
      }
      setDiskSaveState('saved');
      return { ok: true };
    } catch (err) {
      setDiskSaveState('error');
      setFolderError(err instanceof Error ? err.message : 'Unable to delete from disk.');
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to delete.' };
    }
  };

  const handleDuplicateDiskFile = async (
    relativePath: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!openedFolder) return { ok: false, error: 'No folder linked.' };
    const { parentPath, name } = splitParentAndName(relativePath);
    if (!name) return { ok: false, error: 'Invalid file path.' };
    const dotIdx = name.lastIndexOf('.');
    const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
    const ext = dotIdx > 0 ? name.slice(dotIdx) : '';

    // Collect existing sibling filenames in the target directory to avoid overwriting
    const existingNames = new Set<string>();
    const walk = (list: typeof openedFolder.entries, targetDir: string): void => {
      for (const item of list) {
        if (targetDir === '') {
          existingNames.add(item.name.toLowerCase());
        } else if (item.kind === 'directory' && item.relativePath === targetDir) {
          for (const ch of item.children ?? []) existingNames.add(ch.name.toLowerCase());
          return;
        } else if (item.kind === 'directory' && targetDir.startsWith(`${item.relativePath}/`)) {
          walk(item.children ?? [], targetDir);
          return;
        }
      }
    };
    walk(openedFolder.entries, parentPath);

    let candidate = `${stem}-copy${ext}`;
    let counter = 2;
    while (existingNames.has(candidate.toLowerCase())) {
      candidate = `${stem}-copy-${counter}${ext}`;
      counter++;
    }
    const targetRelPath = joinRelativePath(parentPath, candidate);

    setDiskSaveState('saving');
    try {
      const content = await readFileFromDirectory(openedFolder.handle, relativePath);
      await writeFileToDirectory(openedFolder.handle, targetRelPath, content);
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      setDiskSaveState('saved');
      setFolderError(null);

      const extVariant = detectVariantFromFilename(candidate);
      if (extVariant) {
        const pack = packRegistry.get(extVariant);
        const mediaKind = pack?.parse(content).program?.render.mode ?? 'visual';
        const id = makeFileId();
        const next: WorkspaceProgram = {
          id,
          name: displayNameFromFilename(candidate),
          filename: candidate,
          variant: extVariant,
          domain: mediaKind,
          parentId: null,
          diskPath: targetRelPath,
          code: content,
          updatedAt: Date.now(),
        };
        setCustomPrograms((prev) => [...prev, next]);
        setSavedSnapshots((prev) => ({ ...prev, [id]: content }));
        setActiveId(id);
        updatePrefs({ viewMode: 'studio' });
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Could not duplicate ${name}.`;
      setDiskSaveState('error');
      setFolderError(msg);
      return { ok: false, error: msg };
    }
  };

  const handleSaveNativeFile = async () => {
    if (!activeProgram) return;
    const payload = buildNativeExportPayload(activeProgram.filename, activeProgram.variant, code);

    // Fallback path when no local folder is linked (or iframe blocks folder picker)
    if (!openedFolder) {
      const job = exportJobStore.startJob({
        filename: payload.filename,
        format: activeProgram.variant,
        cancellable: false,
      });
      try {
        job.update({ status: 'saving', progress: 50 });
        const result = await saveSingleFileFallback(payload.filename, payload.content);
        if (!result.saved) {
          job.cancel();
          return;
        }
        setSavedSnapshots((prev) => ({ ...prev, [activeProgram.id]: code }));
        job.complete(payload.filename, result.bytes);
      } catch (err) {
        job.fail(err);
      }
      return;
    }

    const granted = await ensureReadWritePermission(openedFolder.handle, true);
    if (!granted) {
      setFolderError(`Write permission needed for "${openedFolder.name}".`);
      return;
    }

    const targetRelPath = activeProgram.isPreset
      ? payload.filename
      : activeProgram.diskPath ?? getFileRelativePath(activeProgram, folders);
    const job = exportJobStore.startJob({
      filename: `${openedFolder.name}/${targetRelPath}`,
      format: activeProgram.variant,
      cancellable: false,
    });
    try {
      setDiskSaveState('saving');
      job.update({ status: 'saving', progress: 65 });
      const byteSize = await writeFileToDirectory(
        openedFolder.handle,
        targetRelPath,
        payload.content
      );
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      setFolderError(null);
      setDiskSaveState('saved');

      if (activeProgram.isPreset) {
        // Promote saved preset copy into editable workspace linked to diskPath
        const existing = customPrograms.find((p) => p.diskPath === targetRelPath);
        if (existing) {
          setCustomPrograms((prev) =>
            prev.map((p) =>
              p.id === existing.id ? { ...p, code, updatedAt: Date.now() } : p
            )
          );
          setSavedSnapshots((prev) => ({ ...prev, [existing.id]: code }));
        } else {
          const newId = makeFileId();
          const savedCopy: WorkspaceProgram = {
            id: newId,
            name: activeProgram.name,
            filename: payload.filename,
            variant: activeProgram.variant,
            domain: activeProgram.domain,
            parentId: null,
            diskPath: targetRelPath,
            code,
            isPreset: false,
            updatedAt: Date.now(),
          };
          setCustomPrograms((prev) => [...prev, savedCopy]);
          setSavedSnapshots((prev) => ({ ...prev, [newId]: code }));
          setActiveId(newId);
        }
      } else {
        setCustomPrograms((prev) =>
          prev.map((p) =>
            p.id === activeProgram.id
              ? { ...p, code, diskPath: targetRelPath, updatedAt: Date.now() }
              : p
          )
        );
        setSavedSnapshots((prev) => ({ ...prev, [activeProgram.id]: code }));
      }
      job.complete(`${openedFolder.name}/${targetRelPath}`, byteSize);
    } catch (err) {
      setDiskSaveState('error');
      setFolderError(err instanceof Error ? err.message : `Could not save ${targetRelPath} to disk.`);
      job.fail(err);
    }
  };

  const handleSaveAllToFolder = async () => {
    if (!openedFolder) {
      setFolderError('Open a folder in Explorer first to save all folders and files.');
      updatePrefs({ sidebarOpen: true, viewMode: 'studio' });
      return;
    }
    const granted = await ensureReadWritePermission(openedFolder.handle, true);
    if (!granted) {
      setFolderError(`Write permission needed for "${openedFolder.name}".`);
      return;
    }
    const filesToSave = customPrograms.map((p) =>
      p.id === activeProgram?.id ? { ...p, code } : p
    );
    const job = exportJobStore.startJob({
      filename: `${openedFolder.name} (workspace)`,
      format: activeVariant,
      cancellable: false,
    });
    try {
      setDiskSaveState('saving');
      job.update({ status: 'saving', progress: 50 });
      const summary = await syncWorkspaceToDirectory(openedFolder.handle, folders, filesToSave);
      const entries = await readDirectoryTree(openedFolder.handle);
      setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
      setCustomPrograms((prev) =>
        prev.map((p) => {
          const currentCode = p.id === activeProgram?.id ? code : p.code;
          return {
            ...p,
            code: currentCode,
            diskPath: getFileRelativePath(p, folders),
          };
        })
      );
      setSavedSnapshots((prev) => {
        const next = { ...prev };
        for (const p of filesToSave) next[p.id] = p.code;
        return next;
      });
      setFolderError(null);
      setDiskSaveState('saved');
      job.complete(
        `${openedFolder.name}: ${summary.folderCount} folder(s), ${summary.fileCount} file(s)`,
        summary.bytes
      );
    } catch (err) {
      setDiskSaveState('error');
      setFolderError(err instanceof Error ? err.message : 'Unable to save all files to disk.');
      job.fail(err);
    }
  };

  saveHandlerRef.current = () => {
    void handleSaveNativeFile();
  };
  saveAllHandlerRef.current = () => {
    void handleSaveAllToFolder();
  };

  const handleOpenRenderDialog = (target: RenderDialogTarget) => {
    if (!activeProgram) return;
    const defaultBase = sanitizeBaseName(fbmslProgram?.name ?? activeProgram.name);
    const snap = viewportDomain === 'audio' ? viewportRef.current?.getAudioPreviewSnapshot() ?? null : null;
    setAudioPreviewSnapshot(snap);
    setRenderDialogTarget(target);
    setRenderSettings((prev) =>
      resolveRenderSettingsFromProgram(fbmslProgram, prev, {
        showSpectrumFallback: viewportDomain === 'audio' && snap ? snap.showSpectrum : undefined,
        defaultFilenameBase: prev.filenameBase.trim() ? prev.filenameBase : defaultBase,
      })
    );
    setRenderDialogOpen(true);
  };

  const canDirectRender = Boolean(
    activeProgram && compiled.executor && hasDeclarativeRenderSpec(fbmslProgram)
  );
  const directRenderTooltip = canDirectRender
    ? `Render (${describeDeclarativeRenderSpec(fbmslProgram)})`
    : 'Declare output details (e.g. format, name, or location) in the render block to enable one-click Render';

  const handleDirectRender = () => {
    if (!activeProgram || !compiled.executor || !fbmslProgram || !hasDeclarativeRenderSpec(fbmslProgram)) return;
    const defaultBase = sanitizeBaseName(fbmslProgram.name ?? activeProgram.name);
    const snap = viewportDomain === 'audio' ? viewportRef.current?.getAudioPreviewSnapshot() ?? null : null;
    const resolved = resolveRenderSettingsFromProgram(fbmslProgram, renderSettings, {
      showSpectrumFallback: viewportDomain === 'audio' && snap ? snap.showSpectrum : undefined,
      defaultFilenameBase: defaultBase,
    });
    const targetFormat = resolveDeclarativeExportFormat(fbmslProgram);
    void viewportRef.current?.exportFormat(targetFormat, resolved);
  };

  useEffect(() => {
    if (!renderDialogOpen || viewportDomain !== 'audio') return;
    const syncSnapshot = () => {
      const snap = viewportRef.current?.getAudioPreviewSnapshot() ?? null;
      if (snap) {
        setAudioPreviewSnapshot((prev) =>
          prev &&
          prev.buf === snap.buf &&
          prev.duration === snap.duration &&
          prev.bpm === snap.bpm &&
          prev.currentTime === snap.currentTime &&
          prev.ppEnabled === snap.ppEnabled
            ? prev
            : snap
        );
      }
    };
    syncSnapshot();
    const id = window.setInterval(syncSnapshot, 250);
    return () => window.clearInterval(id);
  }, [renderDialogOpen, viewportDomain]);

  const handleExportMedia = (format: ExportFormatId) => {
    if (!activeProgram) return;
    handleOpenRenderDialog({ kind: 'media', format });
  };

  const handleExportSource = async (
    targetVariant: FbmslVariant,
    customFilenameBase?: string
  ) => {
    if (!activeProgram) return;
    let sourceText = code;
    let convertWarnings: FbmslDiagnostic[] = [];

    if (targetVariant !== activeProgram.variant) {
      const fromPack = packRegistry.get(activeProgram.variant);
      const toPack = packRegistry.get(targetVariant);
      if (!fromPack || !toPack) {
        const missingId = !toPack ? targetVariant : activeProgram.variant;
        setConvertNotice(packRegistry.createUnavailableParseResult(missingId, code).diagnostics);
        return;
      }
      const result = convertWithPacks(code, fromPack, toPack);
      if (!result.success || !result.output) {
        setConvertNotice(result.diagnostics);
        return;
      }
      sourceText = result.output;
      convertWarnings = result.diagnostics.filter((d) => d.stage === 'convert');
    }

    const sourceFilename = customFilenameBase?.trim()
      ? `${sanitizeBaseName(customFilenameBase)}.${targetVariant}`
      : activeProgram.filename;
    const payload = buildNativeExportPayload(sourceFilename, targetVariant, sourceText);
    const job = exportJobStore.startJob({
      filename: payload.filename,
      format: targetVariant,
      cancellable: false,
    });
    try {
      job.update({ status: 'saving', progress: 50 });
      const res = await saveSingleFileFallback(payload.filename, payload.content);
      if (!res.saved) {
        job.cancel();
        return;
      }
      if (convertWarnings.length > 0) setConvertNotice(convertWarnings);
      job.complete(payload.filename, res.bytes);
    } catch (err) {
      job.fail(err);
    }
  };

  const handleExecuteRenderDialog = (
    target: RenderDialogTarget,
    settings: RenderExportSettings
  ) => {
    setRenderSettings(settings);
    setRenderDialogOpen(false);
    if (target.kind === 'source') {
      void handleExportSource(target.variant, settings.filenameBase);
    } else {
      void viewportRef.current?.exportFormat(target.format, settings);
    }
  };

  const handleExplicitConvert = () => {
    if (!activeProgram) return;
    const target: FbmslVariant = activeProgram.variant === 'msls' ? 'mslc' : 'msls';
    const fromPack = packRegistry.get(activeProgram.variant);
    const toPack = packRegistry.get(target);
    if (!fromPack || !toPack) {
      const missingId = !toPack ? target : activeProgram.variant;
      setConvertNotice(packRegistry.createUnavailableParseResult(missingId, code).diagnostics);
      return;
    }

    const result = convertWithPacks(code, fromPack, toPack);
    const warnings = result.diagnostics.filter((d) => d.stage === 'convert');
    if (!result.success || !result.output) {
      setConvertNotice(result.diagnostics);
      return;
    }

    const base = activeProgram.filename.replace(/\.(msls|mslc)$/i, '');
    const id = makeFileId();
    const targetParent = activeProgram.isPreset ? null : activeProgram.parentId ?? null;
    const filename = `${base}.${target}`;
    const finalName = validateNodeName(filename, 'file', targetParent, folders, customPrograms).valid
      ? filename
      : generateUniqueCopyFilename(filename, targetParent, customPrograms);
    const parentDiskDir =
      openedFolder && activeProgram.diskPath
        ? splitParentAndName(activeProgram.diskPath).parentPath
        : '';
    const relPath = openedFolder ? joinRelativePath(parentDiskDir, finalName) : undefined;
    const outputCode = result.output;
    const next: WorkspaceProgram = {
      id,
      name: `${activeProgram.name} (${target.toUpperCase()})`,
      filename: finalName,
      variant: target,
      domain: effectiveMediaKind,
      parentId: targetParent,
      diskPath: relPath,
      code: outputCode,
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    setActiveId(id);
    setConvertNotice(warnings);

    if (openedFolder && relPath) {
      setDiskSaveState('saving');
      void (async () => {
        try {
          await writeFileToDirectory(openedFolder.handle, relPath, outputCode);
          setSavedSnapshots((prev) => ({ ...prev, [id]: outputCode }));
          const entries = await readDirectoryTree(openedFolder.handle);
          setOpenedFolder((prev) => (prev ? { ...prev, entries } : prev));
          setDiskSaveState('saved');
          setFolderError(null);
        } catch (err) {
          setDiskSaveState('error');
          setFolderError(
            err instanceof Error ? err.message : `Could not save converted file ${relPath} to disk.`
          );
        }
      })();
    }
  };

  const handleInsertSnippet = (snippet: string) => {
    const sep = code.endsWith('\n') || code.length === 0 ? '' : '\n';
    handleCodeChange(`${code}${sep}${snippet}`);
  };

  const handleCopyShareLink = useCallback(() => {
    if (typeof window === 'undefined' || !activeProgram) return;
    const url = buildShareUrl(window.location.href, {
      name: fbmslProgram?.name ?? activeProgram.name,
      code,
      params: currentParams,
    });
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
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
      void navigator.clipboard.writeText(url).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }, [fbmslProgram?.name, activeProgram, code, currentParams]);

  const handleRandomizeParams = () => {
    if (!fbmslProgram) return;
    const next: Record<string, number> = {};
    for (const p of fbmslProgram.init.params) {
      const step = p.step > 0 ? p.step : 0.01;
      const steps = Math.max(1, Math.floor((p.max - p.min) / step));
      const picked = p.min + Math.floor(Math.random() * (steps + 1)) * step;
      next[p.name] = Number(Math.max(p.min, Math.min(p.max, picked)).toFixed(4));
    }
    setParamValues(next);
  };

  const handleSnapshotClick = (slotIdx: number, saveMode: boolean) => {
    if (!activeProgram) return;
    const progId = activeProgram.id;
    const list = snapshotsByProgram[progId] ?? [null, null, null, null];
    const existing = list[slotIdx] ?? null;
    if (saveMode || !existing) {
      const updated = [...list];
      while (updated.length < 4) updated.push(null);
      updated[slotIdx] = { ...currentParams };
      setSnapshotsByProgram((prev) => ({ ...prev, [progId]: updated }));
    } else {
      setParamValues({ ...existing });
    }
  };

  const handleCycleLfo = (paramName: string) => {
    setParamLfos((prev) => {
      const cur = prev[paramName] ?? 'off';
      const nextShape = LFO_CYCLE[(LFO_CYCLE.indexOf(cur) + 1) % LFO_CYCLE.length];
      return { ...prev, [paramName]: nextShape };
    });
  };

  // Drag handlers for resizable split panes (RAF-throttled + transition/selection guard)
  const startSidebarDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = layout.sidebarWidth;
    let rafId = 0;
    let pendingW = startW;
    const root = document.documentElement;
    const onMove = (ev: PointerEvent) => {
      pendingW = Math.max(180, Math.min(440, startW + (ev.clientX - startX)));
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          setLayout((prev) => (prev.sidebarWidth === pendingW ? prev : { ...prev, sidebarWidth: pendingW }));
        });
      }
    };
    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      setLayout((prev) => (prev.sidebarWidth === pendingW ? prev : { ...prev, sidebarWidth: pendingW }));
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      root.classList.remove('continuum-resizing');
    };
    root.classList.add('continuum-resizing');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    let rafId = 0;
    let pendingRatio = layout.editorRatio;
    const root = document.documentElement;
    const onMove = (ev: PointerEvent) => {
      const ratio = (ev.clientX - rect.left) / Math.max(1, rect.width);
      pendingRatio = Math.max(0.28, Math.min(0.76, ratio));
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          setLayout((prev) => (prev.editorRatio === pendingRatio ? prev : { ...prev, editorRatio: pendingRatio }));
        });
      }
    };
    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      setLayout((prev) => (prev.editorRatio === pendingRatio ? prev : { ...prev, editorRatio: pendingRatio }));
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      root.classList.remove('continuum-resizing');
    };
    root.classList.add('continuum-resizing');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const sourceRenderConfig = useMemo(() => {
    const id = fbmslProgram?.init.identity;
    return {
      width: id?.width ?? 256,
      height: id?.height ?? 256,
      fps: id?.fps ?? 60,
      duration: id?.duration ?? 2.4,
      frameCount: id?.frameCount ?? null,
      lengthMode: id?.lengthMode ?? 'default',
      sampleRate: id?.sampleRate ?? 44100,
      frameOffset: id?.frameOffset ?? 0,
      timeOffset: id?.timeOffset ?? 0,
      xOffset: id?.xOffset ?? 0,
      yOffset: id?.yOffset ?? 0,
    };
  }, [fbmslProgram]);

  const allDiagnostics = useMemo(
    () => [...compiled.diagnostics, ...convertNotice],
    [compiled.diagnostics, convertNotice]
  );

  const errorCount = allDiagnostics.filter((d) => d.severity === 'error').length;
  const paramCount = fbmslProgram?.init.params.length ?? 0;

  const handleCopyDiagnostics = useCallback(async () => {
    if (allDiagnostics.length === 0) return;
    const text = allDiagnostics
      .map((d) => `[${d.code} ${d.line}:${d.column}] ${d.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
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
        // ignore clipboard failure
      }
    }
    setDiagnosticsCopied(true);
    if (diagnosticsCopyTimerRef.current !== null) {
      window.clearTimeout(diagnosticsCopyTimerRef.current);
    }
    diagnosticsCopyTimerRef.current = window.setTimeout(() => setDiagnosticsCopied(false), 1400);
  }, [allDiagnostics]);

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".msls,.mslc"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Streamlined 3-Zone App Header */}
      <header
        className="continuum-header shrink-0 flex items-center justify-between gap-2 sm:gap-4 px-2.5 sm:px-4 border-b"
        style={{
          backgroundColor: 'var(--bg-header)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Zone 1: Brand Wordmark (returns smoothly to workspace) */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleReturnToWorkspace}
            aria-label={prefs.viewMode === 'studio' ? 'Continuum workspace' : 'Return to workspace'}
            title={prefs.viewMode === 'studio' ? 'Continuum' : 'Return to workspace'}
            className="continuum-logo-btn flex items-center rounded-md px-0.5 py-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          >
            <ContinuumWordmark size={32} fluid />
          </button>
        </div>

        {/* Zone 2: Active Document Context */}
        <div
          className="hidden sm:flex items-center gap-2 text-xs min-w-0 truncate"
          style={{ color: 'var(--text-secondary)' }}
        >
          {prefs.viewMode === 'reference' ? (
            <span className="font-medium truncate">Language Reference</span>
          ) : prefs.viewMode === 'gallery' ? (
            <span className="font-medium truncate">Preset Gallery</span>
          ) : activeProgram ? (
            <>
              <span className="font-mono-code truncate" style={{ color: 'var(--text-primary)' }}>
                {activeProgram.filename}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                {activeProgram.variant === 'msls' ? 'MSLS' : 'MSLC'}
              </span>
            </>
          ) : (
            <span className="truncate" style={{ color: 'var(--text-muted)' }}>
              No file open
            </span>
          )}
        </div>

        {/* Zone 3: Workspace View Switcher + Command Palette Launcher + Render + File Menu + Settings */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Workspace view"
            className="continuum-view-switcher flex items-center gap-0.5 p-[2px] rounded-md border shrink-0"
          >
            {(
              [
                { id: 'studio', label: 'Studio', title: 'Studio Workspace', Icon: Code2 },
                { id: 'gallery', label: 'Gallery', title: 'Preset Gallery', Icon: LayoutGrid },
                { id: 'reference', label: 'Reference', title: 'Language Reference', Icon: BookOpen },
              ] as const
            ).map(({ id, label, title, Icon }) => {
              const active = prefs.viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={title}
                  title={title}
                  onClick={() => updatePrefs({ viewMode: id })}
                  className={`continuum-view-chip flex items-center justify-center rounded border text-[11px] font-medium cursor-pointer shrink-0 ${
                    active ? 'px-2' : 'px-1.5'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    borderColor: active ? 'var(--accent-primary)' : 'transparent',
                    color: active ? 'var(--accent-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="continuum-header-icon shrink-0" />
                  <span
                    className="continuum-view-chip-label"
                    data-expanded={active ? 'true' : 'false'}
                    aria-hidden={!active}
                  >
                    <span>{label}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open Command Palette"
            title="Search & Command Palette (Ctrl/Cmd+K) — > actions · # files · @ symbols · ? docs · : line · = math"
            className="continuum-header-icon-btn flex items-center justify-center rounded-md border continuum-btn-press hover:border-[var(--border-strong)] cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Search className="continuum-header-icon" />
          </button>
          <button
            type="button"
            data-testid="direct-render-btn"
            onClick={handleDirectRender}
            disabled={!canDirectRender}
            title={directRenderTooltip}
            aria-label="Render"
            className="continuum-header-btn flex items-center gap-1.5 px-2 sm:px-2.5 rounded-md border text-xs font-medium continuum-btn-press hover:border-[var(--border-strong)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-[var(--border-subtle)] cursor-pointer shrink-0 whitespace-nowrap"
            style={{
              backgroundColor: canDirectRender ? 'var(--accent-soft)' : 'var(--bg-surface)',
              borderColor: canDirectRender ? 'var(--accent-primary)' : 'var(--border-subtle)',
              color: canDirectRender ? 'var(--accent-primary)' : 'var(--text-muted)',
            }}
          >
            <span>Render</span>
          </button>
          <FileExportMenu
            activeVariant={activeVariant}
            canExport={Boolean(activeProgram && compiled.executor)}
            canSave={Boolean(activeProgram)}
            openedFolderName={openedFolder?.name ?? null}
            packStatus={packStatus}
            exportOptions={exportOptions}
            exportOverride={exportOverride}
            onExportOverrideChange={handleExportOverrideChange}
            sourceWidth={sourceRenderConfig.width}
            sourceHeight={sourceRenderConfig.height}
            onOpenFolder={() => void handleOpenFolder()}
            onOpenFile={handleOpenDiskClick}
            onSaveNative={() => void handleSaveNativeFile()}
            onSaveAll={() => void handleSaveAllToFolder()}
            onCreateFile={handleCreateFile}
            onExportFormat={handleExportMedia}
            onExportSource={(variant) => handleOpenRenderDialog({ kind: 'source', variant })}
            onCopyShareLink={handleCopyShareLink}
          />
          <SettingsPopover
            open={settingsOpen}
            onToggle={() => setSettingsOpen((o) => !o)}
            onClose={() => setSettingsOpen(false)}
            prefs={prefs}
            onUpdate={updatePrefs}
            onReset={resetPrefs}
          />
        </div>
      </header>

      {/* Main Content Shell */}
      <div
        className={`relative flex-1 flex min-h-0 overflow-hidden continuum-view-stage${
          viewPhase === 'exiting'
            ? ' continuum-view-exiting'
            : viewPhase === 'entering'
            ? ' continuum-view-entering'
            : ''
        }`}
      >
        {prefs.sidebarOpen && renderedViewMode === 'studio' && (
          <>
            <div
              className="fixed inset-x-0 bottom-0 top-[var(--header-height)] bg-black/35 z-30 md:hidden continuum-backdrop-in"
              aria-hidden="true"
              onClick={() => updatePrefs({ sidebarOpen: false })}
            />
            <div className="fixed bottom-0 top-[var(--header-height)] left-0 z-40 md:static md:top-auto md:bottom-auto md:z-auto flex h-[calc(100%-var(--header-height))] md:h-full">
              <Sidebar
                width={layout.sidebarWidth}
                programs={allPrograms}
                folders={folders}
                expandedFolderIds={expandedFolderIds}
                activeId={activeProgram?.id ?? ''}
                activeVariant={activeVariant}
                packStatus={packStatus}
                onSelect={(id) => setActiveId(id)}
                onToggleFolder={handleToggleFolder}
                onExpandFolder={ensureExpanded}
                onCollapseAllFolders={() => setExpandedFolderIds([])}
                onCreateFile={handleCreateFileInFolder}
                onCreateFolder={handleCreateFolder}
                onRenameFile={handleRenameFile}
                onRenameFolder={handleRenameFolder}
                onMoveNode={handleMoveNode}
                onDuplicateFile={handleDuplicateFile}
                onDeleteFile={handleDeleteFile}
                onDeleteFolder={handleDeleteFolder}
                onInsertSnippet={handleInsertSnippet}
                openedFolder={openedFolder ? { name: openedFolder.name, entries: openedFolder.entries } : null}
                pendingFolderName={pendingFolderHandle?.name ?? null}
                dirtyFileIds={dirtyFileIds}
                dirtyDiskPaths={dirtyDiskPaths}
                autoSaveEnabled={autoSaveEnabled}
                onToggleAutoSave={() => setAutoSaveEnabled((v) => !v)}
                diskSaveState={diskSaveState}
                folderError={folderError}
                onOpenFolder={() => void handleOpenFolder()}
                onReconnectFolder={() => void handleReconnectFolder()}
                onForgetPendingFolder={handleForgetPendingFolder}
                onRefreshFolder={() => void handleRefreshFolder()}
                onSaveAll={() => void handleSaveAllToFolder()}
                onCloseFolder={handleCloseFolder}
                onDismissFolderError={() => setFolderError(null)}
                onOpenDiskFile={(relPath, name) => void handleOpenDiskFileFromFolder(relPath, name)}
                onCreateDiskFile={handleCreateDiskFile}
                onCreateDiskFolder={handleCreateDiskFolder}
                onRenameDiskEntry={handleRenameDiskEntry}
                onMoveDiskEntry={handleMoveDiskEntry}
                onDeleteDiskEntry={handleDeleteDiskEntry}
                onDuplicateDiskFile={handleDuplicateDiskFile}
                onSaveScratchFile={(id) => void handleSaveScratchFile(id)}
              />
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Explorer sidebar"
              title="Drag to resize · Double-click to reset"
              onPointerDown={startSidebarDrag}
              onDoubleClick={() => setLayout((prev) => ({ ...prev, sidebarWidth: DEFAULT_SIDEBAR_WIDTH }))}
              className="group relative hidden md:flex items-center w-2.5 -ml-1 -mr-1.5 cursor-col-resize shrink-0 z-20"
            >
              <div className="w-[2px] h-full mx-auto transition-colors duration-150 bg-transparent group-hover:bg-[var(--accent-primary)]/50" />
              <button
                type="button"
                aria-label="Hide Explorer sidebar"
                title="Hide Explorer sidebar"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  updatePrefs({ sidebarOpen: false });
                }}
                className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 flex items-center justify-center w-4 h-12 rounded-r-md rounded-l-sm border shadow-md opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto transition-all duration-150 cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
            </div>
          </>
        )}

        {!prefs.sidebarOpen && renderedViewMode === 'studio' && (
          <div className="group absolute left-0 inset-y-0 w-3.5 z-30 flex items-center">
            <div className="w-[2px] h-full transition-colors duration-150 bg-transparent group-hover:bg-[var(--accent-primary)]/50" />
            <button
              type="button"
              aria-label="Show Explorer sidebar"
              title="Show Explorer sidebar"
              onClick={() => updatePrefs({ sidebarOpen: true })}
              className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center justify-center w-4 h-12 rounded-r-md border border-l-0 shadow-md opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 focus-visible:opacity-100 focus-visible:translate-x-0 transition-all duration-150 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-panel)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        )}

        <main className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
          {renderedViewMode === 'reference' ? (
            <div className="flex-1 min-w-0 min-h-0">
              <DocsView samplesAvailable={samplesAvailable} />
            </div>
          ) : renderedViewMode === 'gallery' ? (
            <div className="flex-1 flex min-w-0 min-h-0">
              <PresetGallery
                presets={PRESET_PROGRAMS}
                packRegistry={packRegistry}
                themeKey={prefs.theme}
                activeId={activeProgram?.id ?? ''}
                onSelectPreset={(id) => {
                  setActiveId(id);
                  updatePrefs({ viewMode: 'studio' });
                }}
                onDuplicatePreset={(id) => {
                  handleDuplicateFile(id);
                  updatePrefs({ viewMode: 'studio' });
                }}
                onBackToStudio={() => updatePrefs({ viewMode: 'studio' })}
              />
            </div>
          ) : !activeProgram ? (
            <div
              className="flex-1 flex flex-col items-center justify-center px-6 py-12 min-w-0 min-h-0 overflow-y-auto"
              style={{ backgroundColor: 'var(--bg-editor)' }}
            >
              <div className="max-w-md w-full flex flex-col items-center text-center gap-5">
                <div
                  className="w-12 h-12 rounded-xl border flex items-center justify-center"
                  style={{
                    backgroundColor: 'var(--bg-panel)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <FileCode2 className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2
                    className="text-base font-semibold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    No file open
                  </h2>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Create a new Continuum source file, open one from your computer, or pick a preset from the sidebar to begin.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={packStatus.msls === 'missing' || packStatus.msls === 'error'}
                    onClick={() => handleCreateFile('msls')}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border text-xs font-medium cursor-pointer transition-colors disabled:opacity-40 whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      borderColor: 'var(--accent-primary)',
                      color: '#ffffff',
                    }}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    Create new .msls
                  </button>
                  <button
                    type="button"
                    disabled={packStatus.mslc === 'missing' || packStatus.mslc === 'error'}
                    onClick={() => handleCreateFile('mslc')}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border text-xs font-medium cursor-pointer transition-colors disabled:opacity-40 whitespace-nowrap hover:border-[var(--border-strong)]"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    Create new .mslc
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenDiskClick}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap hover:border-[var(--border-strong)]"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open new file
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div
              ref={splitContainerRef}
              className="flex-1 flex flex-col md:flex-row min-w-0 min-h-0 overflow-hidden"
            >
              {/* Editor Column (Left) */}
              <div
                className="flex flex-col min-w-0 min-h-0 border-b md:border-b-0 md:border-r md:flex-none flex-1 continuum-pane"
                style={{
                  borderColor: 'var(--border-subtle)',
                  flexBasis: `${(layout.editorRatio * 100).toFixed(2)}%`,
                }}
              >
                {activePackStatus === 'loading' && (
                  <div
                    className="shrink-0 flex items-center gap-2 px-3 py-1.5 border-b text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--bg-header)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent-primary)' }} />
                    <span className="truncate">
                      Loading {activeProgram.variant.toUpperCase()} language pack…
                    </span>
                  </div>
                )}
                {(activePackStatus === 'missing' || activePackStatus === 'error') && (
                  <div
                    className="shrink-0 flex items-center gap-2 px-3 py-1.5 border-b text-[11.5px] min-w-0"
                    style={{
                      backgroundColor: 'rgba(245, 158, 11, 0.08)',
                      borderColor: 'rgba(245, 158, 11, 0.35)',
                      color: '#f59e0b',
                    }}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="min-w-0 break-words">
                      <strong>{activeProgram.variant.toUpperCase()} Language Pack</strong> is not
                      installed. Re-run Setup and enable it to compile{' '}
                      <span className="font-mono-code">.{activeProgram.variant}</span> files.
                    </span>
                  </div>
                )}
                {/* Open File Tabs Strip */}
                {openTabIds.length > 0 && (
                  <div
                    role="tablist"
                    aria-label="Open files"
                    className="flex items-center h-8 border-b shrink-0 overflow-x-auto min-w-0"
                    style={{
                      backgroundColor: 'var(--bg-header)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {openTabIds.map((tid) => {
                      const tabProg = allPrograms.find((p) => p.id === tid);
                      if (!tabProg) return null;
                      const isActive = tabProg.id === activeProgram.id;
                      return (
                        <div
                          key={tabProg.id}
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setActiveId(tabProg.id)}
                          title={tabProg.diskPath ?? tabProg.filename}
                          className="group flex items-center gap-1.5 h-full px-2.5 border-r text-[11px] font-mono-code cursor-pointer shrink-0 max-w-[180px] transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--bg-editor)' : 'transparent',
                            borderColor: 'var(--border-subtle)',
                            color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                            boxShadow: isActive ? 'inset 0 2px 0 var(--accent-primary)' : undefined,
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            title={dirtyFileIds.has(tabProg.id) ? 'Unsaved changes' : undefined}
                            style={{
                              backgroundColor: dirtyFileIds.has(tabProg.id)
                                ? '#f59e0b'
                                : tabProg.variant === 'mslc'
                                ? 'var(--syntax-directive)'
                                : 'var(--accent-primary)',
                              opacity: dirtyFileIds.has(tabProg.id) || isActive ? 1 : 0.45,
                            }}
                          />
                          <span className="truncate whitespace-nowrap">{tabProg.filename}</span>
                          <button
                            type="button"
                            aria-label={`Close ${tabProg.filename}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCloseTab(tabProg.id);
                            }}
                            className="flex items-center justify-center w-4 h-4 rounded opacity-55 group-hover:opacity-100 hover:bg-[var(--accent-soft)] cursor-pointer shrink-0"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex-1 min-h-0">
                  <CodeEditor
                    key={activeProgram.id}
                    ref={editorRef}
                    label={`${activeProgram.filename} · ${activeProgram.variant === 'msls' ? 'MSLS Standard' : 'MSLC Compact'}`}
                    variant={activeProgram.variant}
                    value={effectiveCode}
                    onChange={handleCodeChange}
                    onFormat={handleFormatCode}
                    diagnostics={allDiagnostics}
                    declaredParams={fbmslProgram?.init.params ?? []}
                    fontSize={prefs.editorFontSize}
                    tabSize={prefs.editorTabSize}
                    wordWrap={prefs.editorWordWrap}
                    showLineNumbers={prefs.editorLineNumbers}
                    ligatures={prefs.editorLigatures}
                    rightSlot={
                      <button
                        type="button"
                        onClick={handleExplicitConvert}
                        disabled={
                          !compiled.success ||
                          packStatus[activeProgram.variant === 'msls' ? 'mslc' : 'msls'] !==
                            'installed'
                        }
                        title={
                          packStatus[activeProgram.variant === 'msls' ? 'mslc' : 'msls'] !==
                          'installed'
                            ? `${activeProgram.variant === 'msls' ? 'MSLC' : 'MSLS'} language pack is not installed`
                            : `Convert to a new .${activeProgram.variant === 'msls' ? 'mslc' : 'msls'} copy`
                        }
                        className="flex items-center gap-1 h-6 px-2 rounded border text-[11px] font-medium disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        To .{activeProgram.variant === 'msls' ? 'mslc' : 'msls'}
                      </button>
                    }
                  />
                </div>

                {/* Diagnostics Bar */}
                <div
                  className="shrink-0 border-t px-3 py-2 text-xs min-h-[36px] max-h-32 overflow-auto continuum-scroll-gutter"
                  style={{
                    backgroundColor: 'var(--bg-header)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {allDiagnostics.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 min-w-0" style={{ color: 'var(--text-secondary)' }}>
                      <span className="flex items-center gap-1.5 min-w-0 truncate">
                        {activePackStatus === 'loading' ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent-primary)' }} />
                            <span className="truncate">Loading compiler…</span>
                          </>
                        ) : isCompilingSwitch ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent-primary)' }} />
                            <span className="truncate">Compiling {activeProgram.filename}…</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
                            <span className="truncate">
                              {fbmslProgram?.name} · {fbmslProgram?.init.identity.colorSpace} (
                              {fbmslProgram?.init.channels.map((c) => c.variableName).join(', ')})
                            </span>
                          </>
                        )}
                      </span>
                      <span className="font-mono-code text-[11px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                        {compiled.compileMs.toFixed(1)} ms
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="space-y-1 min-w-0 flex-1">
                        {errorCount === 0 && (
                          <div className="flex items-center gap-1.5 mb-1" style={{ color: 'var(--text-secondary)' }}>
                            <Check className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
                            <span>Valid {activeProgram.variant.toUpperCase()} with notices:</span>
                          </div>
                        )}
                        {allDiagnostics.map((d, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => editorRef.current?.jumpTo(d.line, d.column)}
                            title={`Jump to line ${d.line}, column ${d.column}`}
                            className={`w-full text-left flex items-start gap-1.5 font-mono-code text-[11px] rounded px-1 -mx-1 py-0.5 cursor-pointer transition-colors hover:bg-[var(--accent-soft)] focus:outline-none focus-visible:ring-1 min-w-0 ${
                              d.severity === 'error' ? 'text-[var(--status-danger)]' : 'text-[var(--status-warning)]'
                            }`}
                          >
                            {d.severity === 'error' ? (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            )}
                            <span className="min-w-0 break-words">
                              [{d.code} {d.line}:{d.column}] {d.message}
                            </span>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyDiagnostics()}
                        aria-label={diagnosticsCopied ? 'Copied errors' : 'Copy errors'}
                        title={
                          diagnosticsCopied
                            ? 'Copied to clipboard'
                            : allDiagnostics.length === 1
                            ? 'Copy error to clipboard'
                            : `Copy ${allDiagnostics.length} diagnostics to clipboard`
                        }
                        className="flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-1"
                        style={{
                          backgroundColor: diagnosticsCopied ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          borderColor: diagnosticsCopied ? 'var(--accent-primary)' : 'var(--border-strong)',
                          color: diagnosticsCopied ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {diagnosticsCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Draggable Split Divider */}
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Editor and Output panes"
                title="Drag to resize · Double-click to reset"
                onPointerDown={startSplitDrag}
                onDoubleClick={() => setLayout((prev) => ({ ...prev, editorRatio: DEFAULT_EDITOR_RATIO }))}
                className="hidden md:block w-1 -mx-0.5 cursor-col-resize shrink-0 z-10 transition-colors hover:bg-[var(--accent-primary)]/40"
              />

              {/* Output + Properties + Collapsible Parameters & Inspector (Right) */}
              {(() => {
                const outputSidePanels = (
                  <>
                    <OutputProperties
                      domain={effectiveMediaKind}
                      program={fbmslProgram}
                      renderConfig={sourceRenderConfig}
                      isStatic={isStaticProgram}
                      backendLabel={renderBackend}
                      hasAudio={Boolean(compiled.executor?.hasAudio)}
                    />

                  {/* Collapsible Parameters Drawer (Collapsed by default) */}
                  {fbmslProgram && paramCount > 0 && (
                    <div
                      className="shrink-0 border-t"
                      style={{
                        backgroundColor: 'var(--bg-header)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between px-3 h-9">
                        <button
                          type="button"
                          onClick={() => setParamsOpen((o) => !o)}
                          aria-expanded={paramsOpen}
                          className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {paramsOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                          )}
                          <span>Parameters</span>
                        </button>
                        {paramsOpen ? (
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-0.5" title="Click slot to recall/save · Shift+Click to overwrite">
                              {[0, 1, 2, 3].map((slotIdx) => {
                                const saved = Boolean(snapshotsByProgram[activeProgram.id]?.[slotIdx]);
                                return (
                                  <button
                                    key={slotIdx}
                                    type="button"
                                    onClick={(e) => handleSnapshotClick(slotIdx, e.shiftKey)}
                                    title={
                                      saved
                                        ? `Slot ${slotIdx + 1}: Click to recall · Shift+Click to overwrite`
                                        : `Slot ${slotIdx + 1}: Click to save current parameters`
                                    }
                                    className="w-5 h-5 rounded border font-mono-code text-[10px] cursor-pointer transition-colors"
                                    style={{
                                      backgroundColor: saved ? 'var(--accent-soft)' : 'var(--bg-surface)',
                                      borderColor: saved ? 'var(--accent-primary)' : 'var(--border-subtle)',
                                      color: saved ? 'var(--accent-primary)' : 'var(--text-muted)',
                                    }}
                                  >
                                    {slotIdx + 1}
                                  </button>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              onClick={handleRandomizeParams}
                              title="Randomize all parameters within range"
                              className="flex items-center gap-1 text-[11px] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Shuffle className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setParamValues({});
                                setParamLfos({});
                                setKeyframesByProgram((prev) => {
                                  if (!prev[activeProgram.id]) return prev;
                                  const next = { ...prev };
                                  delete next[activeProgram.id];
                                  return next;
                                });
                              }}
                              title="Reset parameters, LFOs, and keyframes"
                              className="flex items-center gap-1 text-[11px] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reset
                            </button>
                          </div>
                        ) : (
                          <span
                            className="font-mono-code text-[10px] tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {paramCount} adjustable
                          </span>
                        )}
                      </div>

                      {paramsOpen && (
                        <div className="px-3 pb-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-2">
                          {fbmslProgram.init.params.map((p) => {
                            const val = currentParams[p.name] ?? p.defaultValue;
                            const isScaled = Boolean(p.scale && p.scale.kind !== 'linear');
                            const scaleBadge = formatParamScaleBadge(p.scale);
                            const lfoShape = paramLfos[p.name] ?? 'off';
                            const lfoActive = lfoShape !== 'off';
                            const track = activeKeyframes[p.name] ?? [];
                            const hasKfHere = track.some((k) => Math.abs(k.t - playheadNorm) <= 0.02);
                            const hasAnyKf = track.length > 0;
                            return (
                              <div key={p.name} className="space-y-1">
                                <div className="flex items-center justify-between gap-1 text-[11px] font-mono-code">
                                  <span className="truncate flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                                    <span className="truncate">{p.name}</span>
                                    {scaleBadge && (
                                      <span
                                        className="text-[9px] shrink-0"
                                        style={{ color: 'var(--text-muted)' }}
                                        title={`${p.scale?.kind} scaling (base ${p.scale?.preset ?? p.scale?.base})`}
                                      >
                                        {scaleBadge}
                                      </span>
                                    )}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleKeyframe(p.name, val)}
                                      title={
                                        hasKfHere
                                          ? `Remove keyframe at ${(playheadNorm * 100).toFixed(0)}%`
                                          : `Add keyframe at ${(playheadNorm * 100).toFixed(0)}% (${track.length} total)`
                                      }
                                      aria-label={`Toggle keyframe for ${p.name}`}
                                      className="flex items-center justify-center w-4 h-4 rounded border cursor-pointer transition-colors"
                                      style={{
                                        backgroundColor: hasKfHere ? 'var(--accent-soft)' : 'transparent',
                                        borderColor: hasAnyKf ? 'var(--accent-primary)' : 'var(--border-subtle)',
                                        color: hasAnyKf ? 'var(--accent-primary)' : 'var(--text-muted)',
                                      }}
                                    >
                                      <Diamond
                                        className="w-2.5 h-2.5"
                                        fill={hasKfHere ? 'currentColor' : 'none'}
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCycleLfo(p.name)}
                                      title={`LFO: ${lfoShape} (click to cycle off/sine/triangle/saw)`}
                                      className="flex items-center gap-0.5 px-1 h-4 rounded border text-[9px] uppercase cursor-pointer transition-colors"
                                      style={{
                                        backgroundColor: lfoActive ? 'var(--accent-soft)' : 'transparent',
                                        borderColor: lfoActive ? 'var(--accent-primary)' : 'var(--border-subtle)',
                                        color: lfoActive ? 'var(--accent-primary)' : 'var(--text-muted)',
                                      }}
                                    >
                                      <Activity className="w-2.5 h-2.5" />
                                      {lfoActive ? lfoShape.slice(0, 3) : 'lfo'}
                                    </button>
                                    <span className="tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                                      {Number(val.toFixed(3))}
                                    </span>
                                  </div>
                                </div>
                                <input
                                  type="range"
                                  aria-label={`Parameter ${p.name}`}
                                  min={isScaled ? 0 : p.min}
                                  max={isScaled ? 1 : p.max}
                                  step={isScaled ? 0.001 : p.step}
                                  value={isScaled ? paramValueToSlider(val, p) : val}
                                  onChange={(e) => {
                                    // Moving slider manually stops its LFO
                                    if (lfoActive) {
                                      setParamLfos((prev) => ({ ...prev, [p.name]: 'off' }));
                                    }
                                    const raw = Number(e.target.value);
                                    const nextVal = isScaled ? sliderToParamValue(raw, p) : raw;
                                    setParamValues((prev) => ({
                                      ...prev,
                                      [p.name]: nextVal,
                                    }));
                                  }}
                                  className="continuum-slider w-full"
                                />
                                {hasAnyKf && (
                                  <div
                                    className="relative h-2.5 rounded-sm border overflow-hidden"
                                    style={{
                                      backgroundColor: 'var(--bg-canvas)',
                                      borderColor: 'var(--border-subtle)',
                                    }}
                                    title="Keyframe lane: click diamond to cycle ease (smooth/linear/step) · Shift+Click to delete"
                                  >
                                    <div
                                      className="absolute inset-y-0 w-px pointer-events-none"
                                      style={{
                                        left: `${(playheadNorm * 100).toFixed(2)}%`,
                                        backgroundColor: 'var(--text-muted)',
                                        opacity: 0.7,
                                      }}
                                    />
                                    {track.map((kf) => (
                                      <button
                                        key={`${kf.t}`}
                                        type="button"
                                        onClick={(e) => handleCycleKeyframeEaseAt(p.name, kf.t, e.shiftKey)}
                                        title={`t=${(kf.t * 100).toFixed(0)}% · val=${kf.value.toFixed(2)} · ease=${kf.ease} (click: ease, Shift+click: delete)`}
                                        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rotate-45 border cursor-pointer"
                                        style={{
                                          left: `${(kf.t * 100).toFixed(2)}%`,
                                          backgroundColor:
                                            kf.ease === 'step'
                                              ? 'var(--syntax-directive)'
                                              : kf.ease === 'linear'
                                              ? 'var(--text-primary)'
                                              : 'var(--accent-primary)',
                                          borderColor: 'var(--bg-canvas)',
                                        }}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Collapsible Inspector Drawer (Collapsed by default) */}
                  <InspectorDrawer
                    domain={effectiveMediaKind}
                    program={fbmslProgram}
                    optimization={compiled.optimization}
                    verifier={compiled.executor?.verifier ?? null}
                    fieldMetrics={fieldMetrics}
                    audioMetrics={audioMetrics}
                    curveMetrics={curveMetrics}
                    glslSource={glslSource}
                    onDownloadGlsl={() => handleExportMedia('glsl')}
                    defaultOpen={false}
                    themeKey={`${prefs.theme}:${prefs.accent}`}
                    onAnalysisActiveChange={setAnalysisActive}
                  />
                  </>
                );

                return (
                  <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
                    <div className="flex-1 min-h-[220px]">
                      <MediaViewport
                        ref={viewportRef}
                        executor={compiled.executor}
                        fbmslProgram={fbmslProgram}
                        domain={viewportDomain}
                        programName={fbmslProgram?.name ?? activeProgram.name}
                        renderConfig={sourceRenderConfig}
                        params={currentParams}
                        isAnimating={isAnimating}
                        isLoadingCompiler={activePackStatus === 'loading'}
                        isCompiling={isCompilingSwitch}
                        loadingLabel={activeProgram.filename}
                        suspended={renderedViewMode !== 'studio'}
                        inspectAnalysisActive={analysisActive}
                        themeKey={`${prefs.theme}:${prefs.accent}`}
                        onToggleAnimate={() => setIsAnimating((a) => !a)}
                        onFieldMetrics={setFieldMetrics}
                        onAudioMetrics={setAudioMetrics}
                        onCurveMetrics={setCurveMetrics}
                        onBackendChange={setRenderBackend}
                        onExportOptionsChange={setExportOptions}
                        onGlslSourceChange={setGlslSource}
                        onTimeChange={handlePlayheadNormChange}
                        fullscreenSidebarContent={outputSidePanels}
                        fullscreenSidebarAware={prefs.fullscreenSidebarAware}
                        fullscreenSidebarWidth={prefs.fullscreenSidebarWidth}
                        onFullscreenSidebarWidthChange={(w) => updatePrefs({ fullscreenSidebarWidth: w })}
                        onToggleFullscreenSidebarAware={() =>
                          updatePrefs({ fullscreenSidebarAware: !prefs.fullscreenSidebarAware })
                        }
                      />
                    </div>

                    <div className="shrink-0 max-h-[52%] overflow-y-auto continuum-scroll-gutter">
                      {outputSidePanels}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </main>
      </div>

      {/* Fuzzy Command Palette (Ctrl/Cmd+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        prefs={prefs}
        programs={allPrograms}
        activeProgram={activeProgram}
        activeProgramId={activeProgram?.id ?? ''}
        fbmslProgram={fbmslProgram}
        diagnostics={allDiagnostics}
        lineCount={Math.max(1, effectiveCode ? effectiveCode.split('\n').length : 1)}
        paramsOpen={paramsOpen}
        exportOptions={exportOptions}
        canExport={Boolean(activeProgram && compiled.executor)}
        canDirectRender={canDirectRender}
        isAnimating={isAnimating}
        onUpdatePrefs={updatePrefs}
        onSelectProgram={(id) => setActiveId(id)}
        onCreateFile={handleCreateFile}
        onDuplicateActive={() => activeProgram && handleDuplicateFile(activeProgram.id)}
        onFormatCode={handleFormatCode}
        onConvertVariant={handleExplicitConvert}
        onDirectRender={handleDirectRender}
        onRandomizeParams={handleRandomizeParams}
        onToggleParams={() => setParamsOpen((v) => !v)}
        onJumpToLine={(line, col) => editorRef.current?.jumpTo(line, col)}
        onInsertSnippet={handleInsertSnippet}
        onTogglePlay={() => viewportRef.current?.togglePlay()}
        onResetTime={() => viewportRef.current?.resetTime()}
        onToggleBake={() => viewportRef.current?.toggleBake()}
        onToggleCompareSnapshot={() => viewportRef.current?.toggleCompareSnapshot()}
        onToggleSpectrum={() => viewportRef.current?.toggleSpectrum()}
        onCopyShareLink={handleCopyShareLink}
        onOpenFind={() => editorRef.current?.openFind()}
        onExportFormat={handleExportMedia}
        onExportSource={(variant) => handleOpenRenderDialog({ kind: 'source', variant })}
        onOpenFolder={() => void handleOpenFolder()}
        onSaveNative={() => void handleSaveNativeFile()}
        onSaveAll={openedFolder ? () => void handleSaveAllToFolder() : undefined}
        onToggleAutoSave={() => setAutoSaveEnabled((v) => !v)}
        autoSaveEnabled={autoSaveEnabled}
        openedFolderName={openedFolder?.name ?? null}
      />

      {/* Floating Draggable Render Properties Dialog */}
      <RenderPropertiesDialog
        open={renderDialogOpen && Boolean(activeProgram)}
        target={renderDialogTarget}
        settings={renderSettings}
        exportOptions={exportOptions}
        sourceWidth={
          viewportDomain === 'audio' ? AUDIO_VIDEO_DEFAULT_WIDTH : sourceRenderConfig.width
        }
        sourceHeight={
          viewportDomain === 'audio' ? AUDIO_VIDEO_DEFAULT_HEIGHT : sourceRenderConfig.height
        }
        sourceFps={sourceRenderConfig.fps}
        sourceDuration={sourceRenderConfig.duration}
        sourceSampleRate={sourceRenderConfig.sampleRate}
        maxGpuDim={4096}
        hasVisual={viewportDomain === 'field' || viewportDomain === 'av' || viewportDomain === 'curve'}
        hasAudio={Boolean(compiled.executor?.hasAudio)}
        hasPostBlock={Boolean(
          fbmslProgram?.post?.items?.length || fbmslProgram?.process?.masks?.length
        )}
        isStatic={isStaticProgram}
        defaultFilenameBase={sanitizeBaseName(
          fbmslProgram?.name ?? activeProgram?.name ?? 'continuum-output'
        )}
        audioPreview={viewportDomain === 'audio' ? audioPreviewSnapshot : null}
        onChangeTarget={(next) => {
          setRenderDialogTarget(next);
          if (viewportDomain === 'audio') {
            setAudioPreviewSnapshot(viewportRef.current?.getAudioPreviewSnapshot() ?? null);
          }
        }}
        onChangeSettings={setRenderSettings}
        onCancel={() => setRenderDialogOpen(false)}
        onExport={handleExecuteRenderDialog}
      />

      {/* Bottom-right non-blocking Export & Save Progress Tray */}
      <ExportProgressTray />
    </div>
  );
}
