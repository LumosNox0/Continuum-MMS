import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  RotateCcw,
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
  isFbmslProgramStatic,
} from '@languages';
import { PRESET_PROGRAMS, WorkspaceProgram } from './data/presets';
import {
  PersistedWorkspaceState,
  WorkspaceFolder,
  canMoveNode,
  deleteFolderCascade,
  displayNameFromFilename,
  generateUniqueCopyFilename,
  getAncestorFolderIds,
  makeFileId,
  makeFolderId,
  migrateWorkspaceStorage,
  normalizeFilenameForVariant,
  validateNodeName,
} from './workspace/tree';
import { AudioMetrics, CurveMetrics, FieldMetrics } from './engine/mediaAnalysis';
import { exportJobStore } from './engine/exportJobs';
import { ExportFormatId } from './engine/mediaExport';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  WorkspacePreferences,
  applyWorkspaceTheme,
  loadRuntimeCapabilities,
  platform,
  sanitizePreferences,
} from './platform';
import { CodeEditor } from './components/CodeEditor';
import { MediaViewport, MediaViewportHandle } from './components/MediaViewport';
import { OutputProperties } from './components/OutputProperties';
import { InspectorDrawer } from './components/InspectorDrawer';
import { Sidebar } from './components/Sidebar';
import { DocsView } from './components/DocsView';
import { SettingsPopover } from './components/SettingsPopover';
import { ExportOptionItem, FileExportMenu } from './components/FileExportMenu';
import { ExportProgressTray } from './components/ExportProgressTray';

const FILES_STORAGE_KEY = 'continuum-fbmsl-files-v2';
const WORKSPACE_STORAGE_KEY = 'continuum-workspace-tree-v2';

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

  const [activeId, setActiveId] = useState<string>(PRESET_PROGRAMS[0].id);
  const [isAnimating, setIsAnimating] = useState<boolean>(true);
  const [paramsOpen, setParamsOpen] = useState<boolean>(false); // Collapsed by default
  const [paramValues, setParamValues] = useState<Record<string, number>>({});
  const [convertNotice, setConvertNotice] = useState<FbmslDiagnostic[]>([]);
  const [fieldMetrics, setFieldMetrics] = useState<FieldMetrics | null>(null);
  const [audioMetrics, setAudioMetrics] = useState<AudioMetrics | null>(null);
  const [curveMetrics, setCurveMetrics] = useState<CurveMetrics | null>(null);
  const [renderBackend, setRenderBackend] = useState<string>('WebGL2 GPU');
  const [exportOptions, setExportOptions] = useState<ExportOptionItem[]>([]);
  const [analysisActive, setAnalysisActive] = useState<boolean>(false);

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

  const updatePrefs = (patch: Partial<WorkspacePreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  };

  const resetPrefs = () => {
    setPrefs({ ...DEFAULT_PREFERENCES });
  };

  const allPrograms = useMemo(
    () => [...PRESET_PROGRAMS, ...customPrograms],
    [customPrograms]
  );

  const activeProgram = useMemo(
    () => allPrograms.find((p) => p.id === activeId) ?? PRESET_PROGRAMS[0],
    [allPrograms, activeId]
  );

  const [code, setCode] = useState<string>(activeProgram.code);
  const [debouncedCode, setDebouncedCode] = useState<string>(activeProgram.code);
  const activeVariantRef = useRef<FbmslVariant>(activeProgram.variant);

  // Switch active document immediately without debounce lag
  useEffect(() => {
    activeVariantRef.current = activeProgram.variant;
    setCode(activeProgram.code);
    setDebouncedCode(activeProgram.code);
    setParamValues({});
    setConvertNotice([]);
  }, [activeProgram.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce live compilation during typing so expensive programs never stall keystrokes
  useEffect(() => {
    if (code === debouncedCode) return;
    const timer = setTimeout(() => {
      setDebouncedCode(code);
    }, 140);
    return () => clearTimeout(timer);
  }, [code, debouncedCode]);

  useEffect(() => {
    const payload: PersistedWorkspaceState = {
      version: 2,
      folders,
      files: customPrograms,
      expandedFolderIds,
    };
    platform.preferences.write(WORKSPACE_STORAGE_KEY, payload);
  }, [folders, customPrograms, expandedFolderIds]);

  const activePackStatus = packStatus[activeProgram.variant];
  const activePack = packRegistry.get(activeProgram.variant);

  const compiled = useMemo<FbmslCompileResult>(() => {
    if (activePack) {
      return compileWithPack(debouncedCode, activePack);
    }
    if (activePackStatus === 'loading') {
      return {
        variant: activeProgram.variant,
        success: false,
        parseResult: {
          variant: activeProgram.variant,
          program: null,
          diagnostics: [],
          rawSource: debouncedCode,
        },
        executor: null,
        optimization: null,
        diagnostics: [],
        compileMs: 0,
      };
    }
    const unavailable = packRegistry.createUnavailableParseResult(
      activeProgram.variant,
      debouncedCode
    );
    return {
      variant: activeProgram.variant,
      success: false,
      parseResult: unavailable,
      executor: null,
      optimization: null,
      diagnostics: unavailable.diagnostics,
      compileMs: 0,
    };
  }, [debouncedCode, activeProgram.variant, activePack, activePackStatus, packRegistry, packVersion]);

  const fbmslProgram = compiled.parseResult.program;
  const isStaticProgram = useMemo(
    () => isFbmslProgramStatic(fbmslProgram),
    [fbmslProgram]
  );
  const effectiveMediaKind: FbmslMediaKind =
    fbmslProgram?.render.mode ?? activeProgram.domain;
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

  const handleCodeChange = (next: string) => {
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
      packStatus[activeProgram.variant] === 'installed'
        ? activeProgram.variant
        : packStatus.msls === 'installed'
        ? 'msls'
        : packStatus.mslc === 'installed'
        ? 'mslc'
        : activeProgram.variant;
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
    const next: WorkspaceProgram = {
      id,
      name: displayNameFromFilename(filename),
      filename,
      variant,
      domain: 'visual',
      parentId,
      code: NEW_FILE_TEMPLATES[variant],
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    if (parentId) ensureExpanded(parentId);
    setActiveId(id);
    updatePrefs({ viewMode: 'studio' });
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
    setFolders((prev) => [...prev, folder]);
    setExpandedFolderIds((prev) => (prev.includes(folder.id) ? prev : [...prev, folder.id]));
    if (parentId) ensureExpanded(parentId);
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
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name } : f)));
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
    setCustomPrograms((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              filename,
              variant,
              name: displayNameFromFilename(filename),
              updatedAt: Date.now(),
            }
          : p
      )
    );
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
      setFolders((prev) =>
        prev.map((f) => (f.id === id ? { ...f, parentId: targetParentId } : f))
      );
    } else {
      setCustomPrograms((prev) =>
        prev.map((p) => (p.id === id ? { ...p, parentId: targetParentId } : p))
      );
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
    const next: WorkspaceProgram = {
      id: makeFileId(),
      name: displayNameFromFilename(filename),
      filename,
      variant: source.variant,
      domain: source.domain,
      code: source.code,
      parentId,
      isPreset: false,
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    if (parentId) ensureExpanded(parentId);
    setActiveId(next.id);
    updatePrefs({ viewMode: 'studio' });
  };

  const handleCreateFile = (variant: FbmslVariant) => {
    if (packStatus[variant] === 'missing' || packStatus[variant] === 'error') return;
    let idx = customPrograms.filter((p) => p.variant === variant).length + 1;
    let filename = `program-${idx}.${variant}`;
    while (!validateNodeName(filename, 'file', null, folders, customPrograms).valid) {
      idx++;
      filename = `program-${idx}.${variant}`;
    }
    handleCreateFileInFolder(filename, null);
  };

  const handleDeleteFile = (id: string) => {
    setCustomPrograms((prev) => prev.filter((p) => p.id !== id));
    if (activeId === id) {
      setActiveId(PRESET_PROGRAMS[0].id);
    }
  };

  const handleDeleteFolder = (id: string) => {
    const res = deleteFolderCascade(id, folders, customPrograms);
    setFolders(res.folders);
    setCustomPrograms(res.files);
    setExpandedFolderIds((prev) => prev.filter((fid) => !res.removedFolderIds.has(fid)));
    if (res.removedFileIds.has(activeId)) {
      setActiveId(PRESET_PROGRAMS[0].id);
    }
  };

  const handleOpenDiskClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const rawSource = await file.text();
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

  const handleSaveNativeFile = async () => {
    const payload = buildNativeExportPayload(activeProgram.filename, activeProgram.variant, code);
    const job = exportJobStore.startJob({
      filename: payload.filename,
      format: activeProgram.variant,
      cancellable: false,
    });
    try {
      job.update({ status: 'saving', progress: 65 });
      const res = await platform.files.saveFile(payload);
      job.complete(res.filename, res.byteSize);
    } catch (err) {
      job.fail(err);
    }
  };

  const handleExportMedia = (format: ExportFormatId) => {
    void viewportRef.current?.exportFormat(format);
  };

  const handleExplicitConvert = () => {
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
    const next: WorkspaceProgram = {
      id,
      name: `${activeProgram.name} (${target.toUpperCase()})`,
      filename: finalName,
      variant: target,
      domain: effectiveMediaKind,
      parentId: targetParent,
      code: result.output,
      updatedAt: Date.now(),
    };
    setCustomPrograms((prev) => [...prev, next]);
    setActiveId(id);
    setConvertNotice(warnings);
  };

  const handleInsertSnippet = (snippet: string) => {
    const sep = code.endsWith('\n') || code.length === 0 ? '' : '\n';
    handleCodeChange(`${code}${sep}${snippet}`);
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
        className="h-12 shrink-0 flex items-center justify-between gap-4 px-4 border-b"
        style={{
          backgroundColor: 'var(--bg-header)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className="text-[15px] font-semibold tracking-tight whitespace-nowrap"
            style={{ color: 'var(--text-primary)' }}
          >
            Continuum
          </span>
        </div>

        {/* Zone 2: Active Document Context */}
        <div
          className="hidden sm:flex items-center gap-2 text-xs min-w-0 truncate"
          style={{ color: 'var(--text-secondary)' }}
        >
          {prefs.viewMode === 'reference' ? (
            <span className="font-medium">Language Reference</span>
          ) : (
            <>
              <span className="font-mono-code truncate" style={{ color: 'var(--text-primary)' }}>
                {activeProgram.filename}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {activeProgram.variant === 'msls' ? 'MSLS' : 'MSLC'}
              </span>
            </>
          )}
        </div>

        {/* Zone 3: Unified File & Export Menu + Hovering Settings Cog */}
        <div className="flex items-center gap-2 shrink-0">
          <FileExportMenu
            activeVariant={activeProgram.variant}
            canExport={Boolean(compiled.executor)}
            packStatus={packStatus}
            exportOptions={exportOptions}
            onOpenFile={handleOpenDiskClick}
            onSaveNative={() => void handleSaveNativeFile()}
            onCreateFile={handleCreateFile}
            onExportFormat={handleExportMedia}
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
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {prefs.sidebarOpen && prefs.viewMode !== 'reference' && (
          <Sidebar
            programs={allPrograms}
            folders={folders}
            expandedFolderIds={expandedFolderIds}
            activeId={activeProgram.id}
            activeVariant={activeProgram.variant}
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
          />
        )}

        <main className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
          {prefs.viewMode === 'reference' ? (
            <div className="flex-1 min-w-0 min-h-0">
              <DocsView samplesAvailable={samplesAvailable} />
            </div>
          ) : (
            <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-w-0 min-h-0 overflow-hidden">
              {/* Editor Column (Left) */}
              <div
                className="md:col-span-6 lg:col-span-6 xl:col-span-7 flex flex-col min-w-0 min-h-0 border-r"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {(activePackStatus === 'missing' || activePackStatus === 'error') && (
                  <div
                    className="shrink-0 flex items-center gap-2 px-3 py-1.5 border-b text-[11.5px]"
                    style={{
                      backgroundColor: 'rgba(245, 158, 11, 0.08)',
                      borderColor: 'rgba(245, 158, 11, 0.35)',
                      color: '#f59e0b',
                    }}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      <strong>{activeProgram.variant.toUpperCase()} Language Pack</strong> is not
                      installed. Re-run Setup and enable it to compile{' '}
                      <span className="font-mono-code">.{activeProgram.variant}</span> files.
                    </span>
                  </div>
                )}
                <div className="flex-1 min-h-0">
                  <CodeEditor
                    label={`${activeProgram.filename} · ${activeProgram.variant === 'msls' ? 'MSLS Standard' : 'MSLC Compact'}`}
                    variant={activeProgram.variant}
                    value={code}
                    onChange={handleCodeChange}
                    diagnostics={allDiagnostics}
                    fontSize={prefs.editorFontSize}
                    tabSize={prefs.editorTabSize}
                    wordWrap={prefs.editorWordWrap}
                    showLineNumbers={prefs.editorLineNumbers}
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
                  className="shrink-0 border-t px-3 py-2 text-xs min-h-[36px] max-h-32 overflow-auto"
                  style={{
                    backgroundColor: 'var(--bg-header)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {allDiagnostics.length === 0 ? (
                    <div className="flex items-center justify-between gap-2" style={{ color: 'var(--text-secondary)' }}>
                      <span className="flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-[#10b981]" />
                        {fbmslProgram?.name} · {fbmslProgram?.init.identity.colorSpace} (
                        {fbmslProgram?.init.channels.map((c) => c.variableName).join(', ')})
                      </span>
                      <span className="font-mono-code text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {compiled.compileMs.toFixed(1)} ms
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {errorCount === 0 && (
                        <div className="flex items-center gap-1.5 mb-1" style={{ color: 'var(--text-secondary)' }}>
                          <Check className="w-3.5 h-3.5 text-[#10b981]" />
                          Valid {activeProgram.variant.toUpperCase()} with notices:
                        </div>
                      )}
                      {allDiagnostics.map((d, i) => (
                        <div
                          key={i}
                          className={`flex items-start gap-1.5 font-mono-code text-[11px] ${
                            d.severity === 'error' ? 'text-[#f43f5e]' : 'text-[#d97706]'
                          }`}
                        >
                          {d.severity === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          <span>
                            [{d.code} {d.line}:{d.column}] {d.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Output + Properties + Collapsible Parameters & Inspector (Right) */}
              <div className="md:col-span-6 lg:col-span-6 xl:col-span-5 flex flex-col min-w-0 min-h-0 overflow-hidden">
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
                    suspended={prefs.viewMode !== 'studio'}
                    inspectAnalysisActive={analysisActive}
                    themeKey={`${prefs.theme}:${prefs.accent}`}
                    onToggleAnimate={() => setIsAnimating((a) => !a)}
                    onFieldMetrics={setFieldMetrics}
                    onAudioMetrics={setAudioMetrics}
                    onCurveMetrics={setCurveMetrics}
                    onBackendChange={setRenderBackend}
                    onExportOptionsChange={setExportOptions}
                  />
                </div>

                <div className="shrink-0 max-h-[52%] overflow-y-auto">
                  <OutputProperties
                    domain={effectiveMediaKind}
                    program={fbmslProgram}
                    renderConfig={sourceRenderConfig}
                    isStatic={isStaticProgram}
                    backendLabel={renderBackend}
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
                          <button
                            type="button"
                            onClick={() => setParamValues({})}
                            className="flex items-center gap-1 text-[11px] cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reset
                          </button>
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
                            return (
                              <div key={p.name} className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-mono-code">
                                  <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                                    {p.name}
                                  </span>
                                  <span className="tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                                    {Number(val.toFixed(3))}
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  aria-label={`Parameter ${p.name}`}
                                  min={p.min}
                                  max={p.max}
                                  step={p.step}
                                  value={val}
                                  onChange={(e) =>
                                    setParamValues((prev) => ({
                                      ...prev,
                                      [p.name]: Number(e.target.value),
                                    }))
                                  }
                                  className="continuum-slider w-full"
                                />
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
                    fieldMetrics={fieldMetrics}
                    audioMetrics={audioMetrics}
                    curveMetrics={curveMetrics}
                    defaultOpen={false}
                    themeKey={`${prefs.theme}:${prefs.accent}`}
                    onAnalysisActiveChange={setAnalysisActive}
                  />
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Bottom-right non-blocking Export & Save Progress Tray */}
      <ExportProgressTray />
    </div>
  );
}
