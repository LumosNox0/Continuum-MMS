import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FilePlus,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Grid,
  ListCollapse,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Spline,
  Trash2,
  X,
} from 'lucide-react';
import { FbmslMediaKind, FbmslVariant } from '@languages/core/types';
import { PackLoadStatus } from '@languages/core/packRegistry';
import { WorkspaceProgram } from '../data/presets';
import {
  LibraryFunctionEntry,
  defaultFunctionLibrary,
} from '../library/functions';
import {
  WorkspaceFolder,
  buildSortedChildren,
  canMoveNode,
  computeWorkspaceFilter,
  countFilesInFolder,
  validateNodeName,
} from '../workspace/tree';
import { FolderEntry, filterFolderEntries, isFbmslFilename } from '../platform/folderAccess';

type SidebarTab = 'files' | 'functions';

type InlineDraft =
  | {
      mode: 'create-file' | 'create-folder';
      parentId: string | null;
      value: string;
    }
  | {
      mode: 'rename-file' | 'rename-folder';
      id: string;
      parentId: string | null;
      value: string;
    };

interface ContextMenuState {
  x: number;
  y: number;
  kind: 'root' | 'folder' | 'file' | 'preset' | 'disk-root' | 'disk-dir' | 'disk-file';
  id: string | null;
  parentId: string | null;
  diskName?: string;
}

interface SidebarProps {
  programs: WorkspaceProgram[];
  folders: WorkspaceFolder[];
  expandedFolderIds: string[];
  activeId: string;
  activeVariant: FbmslVariant;
  packStatus: Record<FbmslVariant, PackLoadStatus>;
  onSelect: (id: string) => void;
  onToggleFolder: (folderId: string) => void;
  onExpandFolder: (folderId: string) => void;
  onCollapseAllFolders: () => void;
  onCreateFile: (name: string, parentId: string | null) => { ok: boolean; error?: string };
  onCreateFolder: (name: string, parentId: string | null) => { ok: boolean; error?: string };
  onRenameFile: (id: string, name: string) => { ok: boolean; error?: string };
  onRenameFolder: (id: string, name: string) => { ok: boolean; error?: string };
  onMoveNode: (
    kind: 'file' | 'folder',
    id: string,
    targetParentId: string | null
  ) => { ok: boolean; error?: string };
  onDuplicateFile: (id: string, targetParentId?: string | null) => void;
  onDeleteFile: (id: string) => void;
  onDeleteFolder: (id: string) => void;
  onInsertSnippet: (snippet: string) => void;
  openedFolder?: { name: string; entries: FolderEntry[] } | null;
  pendingFolderName?: string | null;
  dirtyFileIds?: ReadonlySet<string>;
  dirtyDiskPaths?: ReadonlySet<string>;
  autoSaveEnabled?: boolean;
  onToggleAutoSave?: () => void;
  diskSaveState?: 'idle' | 'saving' | 'saved' | 'error';
  folderError?: string | null;
  onOpenFolder?: () => void;
  onReconnectFolder?: () => void;
  onForgetPendingFolder?: () => void;
  onRefreshFolder?: () => void;
  onSaveAll?: () => void;
  onCloseFolder?: () => void;
  onDismissFolderError?: () => void;
  onOpenDiskFile?: (relativePath: string, name: string) => void;
  onCreateDiskFile?: (parentPath: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  onCreateDiskFolder?: (parentPath: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  onRenameDiskEntry?: (
    relativePath: string,
    newName: string,
    kind: 'file' | 'directory'
  ) => Promise<{ ok: boolean; error?: string }>;
  onMoveDiskEntry?: (
    oldRelPath: string,
    targetDirPath: string,
    kind: 'file' | 'directory'
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDiskEntry?: (
    relativePath: string,
    kind: 'file' | 'directory'
  ) => Promise<{ ok: boolean; error?: string }>;
  onDuplicateDiskFile?: (relativePath: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveScratchFile?: (id: string) => void;
  width?: number;
}

const DOMAIN_META: { id: FbmslMediaKind; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'visual', label: 'Visual Fields', Icon: Grid },
  { id: 'audio', label: 'Audio Signals', Icon: AudioWaveform },
  { id: 'av', label: 'Audiovisual', Icon: Film },
  { id: 'curve', label: 'Parametric Curves', Icon: Spline },
];

const PRESETS_ROOT_ID = '__presets__';

export const Sidebar: React.FC<SidebarProps> = ({
  programs,
  folders,
  expandedFolderIds,
  activeId,
  activeVariant,
  packStatus,
  onSelect,
  onToggleFolder,
  onExpandFolder,
  onCollapseAllFolders,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onRenameFolder,
  onMoveNode,
  onDuplicateFile,
  onDeleteFile,
  onDeleteFolder,
  onInsertSnippet,
  openedFolder = null,
  pendingFolderName = null,
  dirtyFileIds,
  dirtyDiskPaths,
  autoSaveEnabled = true,
  onToggleAutoSave,
  diskSaveState = 'idle',
  folderError = null,
  onOpenFolder,
  onReconnectFolder,
  onForgetPendingFolder,
  onRefreshFolder,
  onSaveAll,
  onCloseFolder,
  onDismissFolderError,
  onOpenDiskFile,
  onCreateDiskFile,
  onCreateDiskFolder,
  onRenameDiskEntry,
  onMoveDiskEntry,
  onDeleteDiskEntry,
  onDuplicateDiskFile,
  onSaveScratchFile,
  width,
}) => {
  const [tab, setTab] = useState<SidebarTab>('files');
  const [fnQuery, setFnQuery] = useState('');
  const [expandedFn, setExpandedFn] = useState<string | null>(null);
  const [openFnCategories, setOpenFnCategories] = useState<Record<string, boolean>>({
    Algebraic: true,
    Trigonometric: true,
  });

  // Workspace Explorer UI state
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [presetsExpanded, setPresetsExpanded] = useState(true);
  const [openPresetDomains, setOpenPresetDomains] = useState<Record<FbmslMediaKind, boolean>>({
    visual: true,
    audio: false,
    av: false,
    curve: false,
  });
  const [inlineDraft, setInlineDraft] = useState<InlineDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dragItem, setDragItem] = useState<{ kind: 'file' | 'folder'; id: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined);
  const [moveHint, setMoveHint] = useState<string | null>(null);
  const [expandedDiskDirs, setExpandedDiskDirs] = useState<Record<string, boolean>>({});
  const [selectedDiskDir, setSelectedDiskDir] = useState<string>('');
  const [diskDragItem, setDiskDragItem] = useState<{
    kind: 'file' | 'directory';
    relativePath: string;
  } | null>(null);
  const [diskDropTarget, setDiskDropTarget] = useState<string | null>(null);
  const [diskDraft, setDiskDraft] = useState<
    | { mode: 'create-file' | 'create-folder'; parentPath: string; value: string }
    | { mode: 'rename-file' | 'rename-folder'; relativePath: string; value: string }
    | null
  >(null);
  const [diskDraftError, setDiskDraftError] = useState<string | null>(null);
  const [confirmDeleteDiskPath, setConfirmDeleteDiskPath] = useState<string | null>(null);

  const inlineInputRef = useRef<HTMLInputElement>(null);
  const diskInputRef = useRef<HTMLInputElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inlineDraft) {
      requestAnimationFrame(() => {
        const el = inlineInputRef.current;
        if (!el) return;
        el.focus();
        const dotIdx = el.value.lastIndexOf('.');
        if (
          (inlineDraft.mode === 'rename-file' || inlineDraft.mode === 'create-file') &&
          dotIdx > 0
        ) {
          el.setSelectionRange(0, dotIdx);
        } else {
          el.select();
        }
      });
    }
  }, [inlineDraft?.mode, inlineDraft && 'id' in inlineDraft ? inlineDraft.id : inlineDraft?.parentId]);

  useEffect(() => {
    if (!diskDraft) return;
    requestAnimationFrame(() => {
      const el = diskInputRef.current;
      if (!el) return;
      el.focus();
      const dotIdx = el.value.lastIndexOf('.');
      if (
        (diskDraft.mode === 'rename-file' || diskDraft.mode === 'create-file') &&
        dotIdx > 0
      ) {
        el.setSelectionRange(0, dotIdx);
      } else {
        el.select();
      }
    });
  }, [diskDraft?.mode, diskDraft && 'relativePath' in diskDraft ? diskDraft.relativePath : diskDraft?.parentPath]);

  useEffect(() => {
    if (filterOpen) {
      requestAnimationFrame(() => filterInputRef.current?.focus());
    }
  }, [filterOpen]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!moveHint) return;
    const timer = window.setTimeout(() => setMoveHint(null), 2600);
    return () => window.clearTimeout(timer);
  }, [moveHint]);

  const userFiles = useMemo(() => programs.filter((p) => !p.isPreset), [programs]);
  const scratchFiles = useMemo(() => userFiles.filter((p) => !p.diskPath), [userFiles]);
  const presetFiles = useMemo(
    () =>
      programs
        .filter((p) => Boolean(p.isPreset))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
    [programs]
  );
  const activeDiskPath = useMemo(
    () => userFiles.find((p) => p.id === activeId)?.diskPath ?? null,
    [userFiles, activeId]
  );

  const expandedSet = useMemo(() => new Set(expandedFolderIds), [expandedFolderIds]);

  const wsFilter = useMemo(
    () => computeWorkspaceFilter(filterQuery, folders, programs),
    [filterQuery, folders, programs]
  );

  const diskFilterResult = useMemo(
    () => (openedFolder ? filterFolderEntries(openedFolder.entries, filterQuery) : null),
    [openedFolder, filterQuery]
  );

  const fnCategories = useMemo(() => defaultFunctionLibrary.categories(), []);
  const allFunctions = useMemo(() => defaultFunctionLibrary.list(), []);

  const filteredFunctions = useMemo(() => {
    const q = fnQuery.trim().toLowerCase();
    if (!q) return allFunctions;
    return allFunctions.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q)
    );
  }, [allFunctions, fnQuery]);

  const defaultCreateParent = (): string | null => {
    if (selectedFolderId && folders.some((f) => f.id === selectedFolderId)) {
      return selectedFolderId;
    }
    const active = programs.find((p) => p.id === activeId);
    if (active && !active.isPreset && active.parentId && folders.some((f) => f.id === active.parentId)) {
      return active.parentId;
    }
    return null;
  };

  const defaultNewFileExt = (): FbmslVariant => {
    if (packStatus[activeVariant] === 'installed' || packStatus[activeVariant] === 'loading') {
      return activeVariant;
    }
    return packStatus.msls === 'installed' ? 'msls' : packStatus.mslc === 'installed' ? 'mslc' : activeVariant;
  };

  const startCreate = (mode: 'create-file' | 'create-folder', parentId: string | null) => {
    setContextMenu(null);
    setConfirmDeleteFolderId(null);
    setDraftError(null);
    if (parentId) onExpandFolder(parentId);
    setInlineDraft({
      mode,
      parentId,
      value: mode === 'create-file' ? `untitled.${defaultNewFileExt()}` : '',
    });
  };

  const startRename = (kind: 'file' | 'folder', id: string) => {
    setContextMenu(null);
    setConfirmDeleteFolderId(null);
    setDraftError(null);
    if (kind === 'folder') {
      const f = folders.find((x) => x.id === id);
      if (!f) return;
      setInlineDraft({ mode: 'rename-folder', id, parentId: f.parentId, value: f.name });
    } else {
      const p = userFiles.find((x) => x.id === id);
      if (!p) return;
      setInlineDraft({ mode: 'rename-file', id, parentId: p.parentId ?? null, value: p.filename });
    }
  };

  const commitInlineDraft = () => {
    if (!inlineDraft) return;
    const raw = inlineDraft.value.trim();

    if (inlineDraft.mode === 'create-folder') {
      const v = validateNodeName(raw, 'folder', inlineDraft.parentId, folders, userFiles);
      if (!v.valid) {
        setDraftError(v.error ?? 'Invalid folder name.');
        return;
      }
      const res = onCreateFolder(raw, inlineDraft.parentId);
      if (!res.ok) {
        setDraftError(res.error ?? 'Could not create folder.');
        return;
      }
    } else if (inlineDraft.mode === 'create-file') {
      const res = onCreateFile(raw, inlineDraft.parentId);
      if (!res.ok) {
        setDraftError(res.error ?? 'Could not create file.');
        return;
      }
    } else if (inlineDraft.mode === 'rename-folder') {
      const res = onRenameFolder(inlineDraft.id, raw);
      if (!res.ok) {
        setDraftError(res.error ?? 'Could not rename folder.');
        return;
      }
    } else if (inlineDraft.mode === 'rename-file') {
      const res = onRenameFile(inlineDraft.id, raw);
      if (!res.ok) {
        setDraftError(res.error ?? 'Could not rename file.');
        return;
      }
    }

    setInlineDraft(null);
    setDraftError(null);
  };

  const cancelInlineDraft = () => {
    setInlineDraft(null);
    setDraftError(null);
  };

  const handleRequestDeleteFolder = (folderId: string) => {
    setContextMenu(null);
    const counts = countFilesInFolder(folderId, folders, userFiles);
    if (counts.fileCount === 0 && counts.folderCount === 0) {
      onDeleteFolder(folderId);
      if (selectedFolderId === folderId) setSelectedFolderId(null);
      return;
    }
    setConfirmDeleteFolderId(folderId);
  };

  const handleCollapseAll = () => {
    onCollapseAllFolders();
    setExpandedDiskDirs({});
    setPresetsExpanded(false);
    setOpenPresetDomains({ visual: false, audio: false, av: false, curve: false });
  };

  const handleDropOnTarget = (targetParentId: string | null) => {
    setDropTarget(undefined);
    if (!dragItem) return;
    const check = canMoveNode(dragItem.kind, dragItem.id, targetParentId, folders, userFiles);
    if (!check.ok) {
      if (check.reason) setMoveHint(check.reason);
      setDragItem(null);
      return;
    }
    const res = onMoveNode(dragItem.kind, dragItem.id, targetParentId);
    if (!res.ok && res.error) setMoveHint(res.error);
    else if (targetParentId) onExpandFolder(targetParentId);
    setDragItem(null);
  };

  const openContextMenu = (
    e: React.MouseEvent,
    kind: ContextMenuState['kind'],
    id: string | null,
    parentId: string | null,
    diskName?: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 188);
    const y = Math.min(e.clientY, window.innerHeight - 230);
    setContextMenu({ x, y, kind, id, parentId, diskName });
  };

  const renderInlineInput = (depth: number, placeholder: string) => (
    <div
      className="pr-1.5 py-0.5"
      style={{ paddingLeft: `${depth * 12 + 8}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5">
        {inlineDraft?.mode === 'create-folder' || inlineDraft?.mode === 'rename-folder' ? (
          <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        ) : (
          <FileCode2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        )}
        <input
          ref={inlineInputRef}
          type="text"
          value={inlineDraft?.value ?? ''}
          placeholder={placeholder}
          onChange={(e) => {
            setDraftError(null);
            setInlineDraft((prev) => (prev ? { ...prev, value: e.target.value } : null));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitInlineDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelInlineDraft();
            }
          }}
          onBlur={() => {
            if (inlineDraft && inlineDraft.value.trim().length > 0) {
              commitInlineDraft();
            } else {
              cancelInlineDraft();
            }
          }}
          className="flex-1 min-w-0 h-5 px-1.5 rounded border text-[11px] font-mono-code focus:outline-none"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: draftError ? 'var(--status-danger)' : 'var(--accent-primary)',
            color: 'var(--text-primary)',
          }}
        />
      </div>
      {draftError && (
        <div className="text-[10px] pl-5 pt-0.5 text-[var(--status-danger)] leading-tight">{draftError}</div>
      )}
    </div>
  );

  const renderUserBranch = (parentId: string | null, depth: number): React.ReactNode => {
    const { folders: childFolders, files: childFiles } = buildSortedChildren(
      parentId,
      folders,
      userFiles
    );

    const creatingHere =
      inlineDraft &&
      (inlineDraft.mode === 'create-file' || inlineDraft.mode === 'create-folder') &&
      inlineDraft.parentId === parentId;

    return (
      <>
        {creatingHere &&
          renderInlineInput(
            depth,
            inlineDraft.mode === 'create-folder' ? 'Folder name' : `name.${defaultNewFileExt()}`
          )}

        {childFolders.map((folder) => {
          if (wsFilter.active && !wsFilter.visibleFolderIds.has(folder.id)) return null;
          const isOpen =
            wsFilter.autoExpandIds.has(folder.id) || expandedSet.has(folder.id);
          const isRenaming =
            inlineDraft?.mode === 'rename-folder' && inlineDraft.id === folder.id;
          const isDropHere = dropTarget === folder.id;
          const isSelected = selectedFolderId === folder.id;
          const isConfirmingDelete = confirmDeleteFolderId === folder.id;
          const deleteCounts = isConfirmingDelete
            ? countFilesInFolder(folder.id, folders, userFiles)
            : null;

          if (isRenaming) {
            return <React.Fragment key={folder.id}>{renderInlineInput(depth, 'Folder name')}</React.Fragment>;
          }

          return (
            <div key={folder.id}>
              <div
                draggable
                onDragStart={(e) => {
                  e.stopPropagation();
                  setDragItem({ kind: 'folder', id: folder.id });
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  setDragItem(null);
                  setDropTarget(undefined);
                }}
                onDragOver={(e) => {
                  if (!dragItem) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  setDropTarget(folder.id);
                }}
                onDragLeave={(e) => {
                  e.stopPropagation();
                  if (dropTarget === folder.id) setDropTarget(undefined);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleDropOnTarget(folder.id);
                }}
                onClick={() => {
                  setSelectedFolderId(folder.id);
                  onToggleFolder(folder.id);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  startRename('folder', folder.id);
                }}
                onContextMenu={(e) => openContextMenu(e, 'folder', folder.id, folder.parentId)}
                className="group relative flex items-center gap-1 pr-1.5 h-[26px] rounded text-[12px] cursor-pointer transition-colors"
                style={{
                  paddingLeft: `${depth * 12 + 4}px`,
                  backgroundColor: isDropHere
                    ? 'var(--accent-soft)'
                    : isSelected
                    ? 'var(--bg-elevated)'
                    : 'transparent',
                  color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  outline: isDropHere ? '1px solid var(--accent-primary)' : 'none',
                }}
              >
                {depth > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 w-px pointer-events-none"
                    style={{ left: `${depth * 12 - 2}px`, backgroundColor: 'var(--border-subtle)' }}
                  />
                )}
                {isOpen ? (
                  <ChevronDown className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <ChevronRight className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                )}
                <span className="truncate flex-1">{folder.name}</span>
                <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="New file in folder"
                    onClick={(e) => {
                      e.stopPropagation();
                      startCreate('create-file', folder.id);
                    }}
                    className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <FilePlus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="New subfolder"
                    onClick={(e) => {
                      e.stopPropagation();
                      startCreate('create-folder', folder.id);
                    }}
                    className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <FolderPlus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Rename folder"
                    onClick={(e) => {
                      e.stopPropagation();
                      startRename('folder', folder.id);
                    }}
                    className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete folder"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRequestDeleteFolder(folder.id);
                    }}
                    className="p-0.5 rounded hover:text-[var(--status-danger)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {isConfirmingDelete && deleteCounts && (
                <div
                  className="mx-1.5 my-1 px-2 py-1.5 rounded border text-[10px] space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--status-danger)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <div>
                    Delete <strong>{folder.name}</strong> ({deleteCounts.fileCount} file
                    {deleteCounts.fileCount === 1 ? '' : 's'}
                    {deleteCounts.folderCount > 0
                      ? `, ${deleteCounts.folderCount} subfolder${deleteCounts.folderCount === 1 ? '' : 's'}`
                      : ''}
                    )?
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteFolder(folder.id);
                        setConfirmDeleteFolderId(null);
                        if (selectedFolderId === folder.id) setSelectedFolderId(null);
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--status-danger)] text-white cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteFolderId(null)}
                      className="px-2 py-0.5 rounded text-[10px] border cursor-pointer"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {isOpen && (
                <div className="relative">
                  {renderUserBranch(folder.id, depth + 1)}
                </div>
              )}
            </div>
          );
        })}

        {childFiles.map((file) => {
          if (wsFilter.active && !wsFilter.visibleFileIds.has(file.id)) return null;
          const isActive = file.id === activeId;
          const isRenaming = inlineDraft?.mode === 'rename-file' && inlineDraft.id === file.id;
          const packMissing =
            packStatus[file.variant] === 'missing' || packStatus[file.variant] === 'error';

          if (isRenaming) {
            return <React.Fragment key={file.id}>{renderInlineInput(depth, file.filename)}</React.Fragment>;
          }

          return (
            <div
              key={file.id}
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                setDragItem({ kind: 'file', id: file.id });
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                setDragItem(null);
                setDropTarget(undefined);
              }}
              onClick={() => {
                setSelectedFolderId(file.parentId ?? null);
                onSelect(file.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startRename('file', file.id);
              }}
              onContextMenu={(e) => openContextMenu(e, 'file', file.id, file.parentId ?? null)}
              title={packMissing ? `${file.filename} (${file.variant.toUpperCase()} pack not installed)` : file.filename}
              className="group relative flex items-center gap-1.5 pr-1.5 h-[25px] rounded text-[12px] cursor-pointer transition-colors"
              style={{
                paddingLeft: `${depth * 12 + 18}px`,
                backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 500 : 400,
                opacity: packMissing ? 0.65 : 1,
              }}
            >
              {depth > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-px pointer-events-none"
                  style={{ left: `${depth * 12 - 2}px`, backgroundColor: 'var(--border-subtle)' }}
                />
              )}
              {packMissing ? (
                <AlertTriangle className="w-3 h-3 shrink-0 text-[var(--status-warning)]" />
              ) : (
                <FileCode2
                  className="w-3 h-3 shrink-0"
                  style={{ color: isActive ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                />
              )}
              <span className="truncate flex-1">{file.filename}</span>
              {dirtyFileIds?.has(file.id) && (
                <span
                  title="Unsaved changes"
                  className="w-1.5 h-1.5 rounded-full shrink-0 group-hover:hidden"
                  style={{ backgroundColor: 'var(--status-warning)' }}
                />
              )}
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  title="Rename file"
                  onClick={(e) => {
                    e.stopPropagation();
                    startRename('file', file.id);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Pencil className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  title="Duplicate file"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDuplicateFile(file.id, file.parentId ?? null);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Copy className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  title="Delete file"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFile(file.id);
                  }}
                  className="p-0.5 rounded hover:text-[var(--status-danger)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <span
                className="font-mono-code text-[9.5px] shrink-0 group-hover:hidden"
                style={{ color: 'var(--text-muted)' }}
              >
                .{file.variant}
              </span>
            </div>
          );
        })}
      </>
    );
  };

  const toggleFnCat = (cat: string) => {
    setOpenFnCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const toggleDiskDir = (relPath: string) => {
    setExpandedDiskDirs((prev) => ({ ...prev, [relPath]: !prev[relPath] }));
  };

  const startDiskCreate = (mode: 'create-file' | 'create-folder', parentPath: string) => {
    setDiskDraftError(null);
    setConfirmDeleteDiskPath(null);
    if (parentPath) setExpandedDiskDirs((prev) => ({ ...prev, [parentPath]: true }));
    setDiskDraft({
      mode,
      parentPath,
      value: mode === 'create-file' ? `untitled.${defaultNewFileExt()}` : '',
    });
  };

  const commitDiskDraft = async () => {
    if (!diskDraft) return;
    const raw = diskDraft.value.trim();
    if (!raw) {
      setDiskDraftError('Name cannot be empty.');
      return;
    }
    if (diskDraft.mode === 'create-file' && onCreateDiskFile) {
      const res = await onCreateDiskFile(diskDraft.parentPath, raw);
      if (!res.ok) {
        setDiskDraftError(res.error ?? 'Could not create file.');
        return;
      }
    } else if (diskDraft.mode === 'create-folder' && onCreateDiskFolder) {
      const res = await onCreateDiskFolder(diskDraft.parentPath, raw);
      if (!res.ok) {
        setDiskDraftError(res.error ?? 'Could not create folder.');
        return;
      }
    } else if (diskDraft.mode === 'rename-file' && onRenameDiskEntry) {
      const res = await onRenameDiskEntry(diskDraft.relativePath, raw, 'file');
      if (!res.ok) {
        setDiskDraftError(res.error ?? 'Could not rename file.');
        return;
      }
    } else if (diskDraft.mode === 'rename-folder' && onRenameDiskEntry) {
      const res = await onRenameDiskEntry(diskDraft.relativePath, raw, 'directory');
      if (!res.ok) {
        setDiskDraftError(res.error ?? 'Could not rename folder.');
        return;
      }
    }
    setDiskDraft(null);
    setDiskDraftError(null);
  };

  const renderDiskInlineInput = (depth: number, placeholder: string) => (
    <div
      className="pr-1.5 py-0.5"
      style={{ paddingLeft: `${depth * 12 + 8}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5">
        {diskDraft?.mode === 'create-folder' || diskDraft?.mode === 'rename-folder' ? (
          <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        ) : (
          <FileCode2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        )}
        <input
          ref={diskInputRef}
          type="text"
          value={diskDraft?.value ?? ''}
          placeholder={placeholder}
          onChange={(e) => {
            setDiskDraftError(null);
            setDiskDraft((prev) => (prev ? { ...prev, value: e.target.value } : null));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitDiskDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDiskDraft(null);
              setDiskDraftError(null);
            }
          }}
          onBlur={() => {
            if (diskDraft && diskDraft.value.trim().length > 0) {
              void commitDiskDraft();
            } else {
              setDiskDraft(null);
              setDiskDraftError(null);
            }
          }}
          className="flex-1 min-w-0 h-5 px-1.5 rounded border text-[11px] font-mono-code focus:outline-none"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: diskDraftError ? 'var(--status-danger)' : 'var(--accent-primary)',
            color: 'var(--text-primary)',
          }}
        />
      </div>
      {diskDraftError && (
        <div className="text-[10px] pl-5 pt-0.5 text-[var(--status-danger)] leading-tight">{diskDraftError}</div>
      )}
    </div>
  );

  const handleDropOnDiskTarget = async (targetDirPath: string) => {
    setDiskDropTarget(null);
    if (!diskDragItem || !onMoveDiskEntry) {
      setDiskDragItem(null);
      return;
    }
    const item = diskDragItem;
    setDiskDragItem(null);
    const res = await onMoveDiskEntry(item.relativePath, targetDirPath, item.kind);
    if (!res.ok && res.error) {
      setMoveHint(res.error);
    } else if (targetDirPath) {
      setExpandedDiskDirs((prev) => ({ ...prev, [targetDirPath]: true }));
    }
  };

  const renderDiskEntries = (entries: FolderEntry[], depth: number, parentPath = ''): React.ReactNode => {
    const creatingHere =
      diskDraft &&
      (diskDraft.mode === 'create-file' || diskDraft.mode === 'create-folder') &&
      diskDraft.parentPath === parentPath;
    return (
      <>
        {creatingHere &&
          renderDiskInlineInput(
            depth,
            diskDraft.mode === 'create-folder' ? 'Folder name' : `name.${defaultNewFileExt()}`
          )}
        {entries.map((entry) => {
          const padLeft = 6 + depth * 12;
          if (entry.kind === 'directory') {
            const isOpen =
              Boolean(expandedDiskDirs[entry.relativePath]) ||
              Boolean(diskFilterResult?.autoExpandPaths.has(entry.relativePath));
            const isRenaming =
              diskDraft?.mode === 'rename-folder' && diskDraft.relativePath === entry.relativePath;
            const isConfirmingDel = confirmDeleteDiskPath === entry.relativePath;
            const isDropHere = diskDropTarget === entry.relativePath;
            const isSelected = selectedDiskDir === entry.relativePath;
            if (isRenaming) {
              return (
                <React.Fragment key={entry.relativePath}>
                  {renderDiskInlineInput(depth, 'Folder name')}
                </React.Fragment>
              );
            }
            return (
              <div key={entry.relativePath}>
                <div
                  draggable={Boolean(onMoveDiskEntry)}
                  onDragStart={(e) => {
                    if (!onMoveDiskEntry) return;
                    e.stopPropagation();
                    setDiskDragItem({ kind: 'directory', relativePath: entry.relativePath });
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDiskDragItem(null);
                    setDiskDropTarget(null);
                  }}
                  onDragOver={(e) => {
                    if (!diskDragItem || !onMoveDiskEntry) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setDiskDropTarget(entry.relativePath);
                  }}
                  onDragLeave={(e) => {
                    e.stopPropagation();
                    if (diskDropTarget === entry.relativePath) setDiskDropTarget(null);
                  }}
                  onDrop={(e) => {
                    if (!diskDragItem || !onMoveDiskEntry) return;
                    e.preventDefault();
                    e.stopPropagation();
                    void handleDropOnDiskTarget(entry.relativePath);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedDiskDir(entry.relativePath);
                    toggleDiskDir(entry.relativePath);
                  }}
                  onDoubleClick={(e) => {
                    if (!onRenameDiskEntry) return;
                    e.stopPropagation();
                    setDiskDraftError(null);
                    setDiskDraft({
                      mode: 'rename-folder',
                      relativePath: entry.relativePath,
                      value: entry.name,
                    });
                  }}
                  onContextMenu={(e) =>
                    openContextMenu(e, 'disk-dir', entry.relativePath, parentPath, entry.name)
                  }
                  className="group relative flex items-center gap-1 pr-1 h-[25px] rounded text-[11.5px] cursor-pointer hover:bg-[var(--hover-subtle)] transition-colors"
                  style={{
                    paddingLeft: `${padLeft}px`,
                    backgroundColor: isDropHere
                      ? 'var(--accent-soft)'
                      : isSelected
                      ? 'var(--bg-elevated)'
                      : 'transparent',
                    color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    outline: isDropHere ? '1px solid var(--accent-primary)' : 'none',
                  }}
                >
                  {depth > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-px pointer-events-none"
                      style={{ left: `${depth * 12}px`, backgroundColor: 'var(--border-subtle)' }}
                    />
                  )}
                  {isOpen ? (
                    <ChevronDown className="w-3 h-3 shrink-0 opacity-75" />
                  ) : (
                    <ChevronRight className="w-3 h-3 shrink-0 opacity-75" />
                  )}
                  {isOpen ? (
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                  ) : (
                    <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                  )}
                  <span className="truncate flex-1">{entry.name}</span>
                  <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                    {onCreateDiskFile && (
                      <button
                        type="button"
                        title="New file in folder"
                        onClick={(e) => {
                          e.stopPropagation();
                          startDiskCreate('create-file', entry.relativePath);
                        }}
                        className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <FilePlus className="w-3 h-3" />
                      </button>
                    )}
                    {onCreateDiskFolder && (
                      <button
                        type="button"
                        title="New subfolder"
                        onClick={(e) => {
                          e.stopPropagation();
                          startDiskCreate('create-folder', entry.relativePath);
                        }}
                        className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <FolderPlus className="w-3 h-3" />
                      </button>
                    )}
                    {onRenameDiskEntry && (
                      <button
                        type="button"
                        title="Rename folder"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDiskDraftError(null);
                          setDiskDraft({
                            mode: 'rename-folder',
                            relativePath: entry.relativePath,
                            value: entry.name,
                          });
                        }}
                        className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                    )}
                    {onDeleteDiskEntry && (
                      <button
                        type="button"
                        title="Delete folder from disk"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteDiskPath(entry.relativePath);
                        }}
                        className="p-0.5 rounded hover:text-[var(--status-danger)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                {isConfirmingDel && onDeleteDiskEntry && (
                  <div
                    className="mx-1.5 my-1 px-2 py-1.5 rounded border text-[10px] space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--status-danger)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <div>
                      Delete <strong>{entry.name}</strong> and its contents from disk?
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteDiskEntry(entry.relativePath, 'directory');
                          if (selectedDiskDir === entry.relativePath) setSelectedDiskDir('');
                          setConfirmDeleteDiskPath(null);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--status-danger)] text-white cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDiskPath(null)}
                        className="px-2 py-0.5 rounded text-[10px] border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {isOpen && (
                  <div>{renderDiskEntries(entry.children ?? [], depth + 1, entry.relativePath)}</div>
                )}
              </div>
            );
          }

          const isRenaming =
            diskDraft?.mode === 'rename-file' && diskDraft.relativePath === entry.relativePath;
          if (isRenaming) {
            return (
              <React.Fragment key={entry.relativePath}>
                {renderDiskInlineInput(depth, entry.name)}
              </React.Fragment>
            );
          }

          const isFbmsl = isFbmslFilename(entry.name);
          const isActive = activeDiskPath === entry.relativePath;
          const isDirty = Boolean(dirtyDiskPaths?.has(entry.relativePath));
          return (
            <div
              key={entry.relativePath}
              draggable={Boolean(onMoveDiskEntry)}
              onDragStart={(e) => {
                if (!onMoveDiskEntry) return;
                e.stopPropagation();
                setDiskDragItem({ kind: 'file', relativePath: entry.relativePath });
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                setDiskDragItem(null);
                setDiskDropTarget(null);
              }}
              onClick={(e) => {
                e.stopPropagation();
                const slash = entry.relativePath.lastIndexOf('/');
                setSelectedDiskDir(slash >= 0 ? entry.relativePath.slice(0, slash) : '');
                if (isFbmsl && onOpenDiskFile) {
                  onOpenDiskFile(entry.relativePath, entry.name);
                }
              }}
              onDoubleClick={(e) => {
                if (!onRenameDiskEntry) return;
                e.stopPropagation();
                setDiskDraftError(null);
                setDiskDraft({
                  mode: 'rename-file',
                  relativePath: entry.relativePath,
                  value: entry.name,
                });
              }}
              onContextMenu={(e) =>
                openContextMenu(e, 'disk-file', entry.relativePath, parentPath, entry.name)
              }
              title={isFbmsl ? `Open ${entry.relativePath}` : entry.relativePath}
              className={`group relative flex items-center gap-1.5 pr-1.5 h-[24px] rounded text-[11.5px] transition-colors ${
                isFbmsl ? 'cursor-pointer hover:bg-[var(--hover-subtle)]' : 'opacity-60 cursor-default'
              }`}
              style={{
                paddingLeft: `${padLeft + 14}px`,
                backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 500 : 400,
              }}
            >
              {depth > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-px pointer-events-none"
                  style={{ left: `${depth * 12}px`, backgroundColor: 'var(--border-subtle)' }}
                />
              )}
              <FileCode2
                className="w-3 h-3 shrink-0"
                style={{
                  color: isActive
                    ? 'var(--accent-primary)'
                    : entry.name.toLowerCase().endsWith('.msls')
                    ? 'var(--syntax-keyword)'
                    : entry.name.toLowerCase().endsWith('.mslc')
                    ? 'var(--syntax-directive)'
                    : 'var(--text-muted)',
                }}
              />
              <span className="font-mono-code text-[11px] truncate flex-1">{entry.name}</span>
              {isDirty && (
                <span
                  title="Unsaved changes"
                  className="w-1.5 h-1.5 rounded-full shrink-0 group-hover:hidden"
                  style={{ backgroundColor: 'var(--status-warning)' }}
                />
              )}
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                {onDuplicateDiskFile && (
                  <button
                    type="button"
                    title="Duplicate file"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDuplicateDiskFile(entry.relativePath);
                    }}
                    className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Copy className="w-2.5 h-2.5" />
                  </button>
                )}
                {onRenameDiskEntry && (
                  <button
                    type="button"
                    title="Rename file"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDiskDraftError(null);
                      setDiskDraft({
                        mode: 'rename-file',
                        relativePath: entry.relativePath,
                        value: entry.name,
                      });
                    }}
                    className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </button>
                )}
                {onDeleteDiskEntry && (
                  <button
                    type="button"
                    title="Delete file from disk"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeleteDiskEntry(entry.relativePath, 'file');
                    }}
                    className="p-0.5 rounded hover:text-[var(--status-danger)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </>
    );
  };

  const visiblePresetsCount = wsFilter.active
    ? presetFiles.filter((p) => wsFilter.visibleFileIds.has(p.id)).length
    : presetFiles.length;

  return (
    <aside
      className={`${width ? '' : 'w-64 '}max-w-[82vw] md:max-w-none shrink-0 border-r flex flex-col min-h-0 select-none relative h-full z-40 md:z-auto shadow-2xl md:shadow-none`}
      style={{
        width: width ? `${width}px` : undefined,
        backgroundColor: 'var(--bg-header)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Two Sidebar Tabs: Files & Functions */}
      <div
        className="grid grid-cols-2 gap-0.5 p-1.5 border-b shrink-0"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {(
          [
            { id: 'files', label: 'Workspace' },
            { id: 'functions', label: 'Functions' },
          ] as { id: SidebarTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className="py-1 px-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate"
            style={{
              backgroundColor: tab === t.id ? 'var(--bg-elevated)' : 'transparent',
              color: tab === t.id ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'files' && (
        <>
          {/* Compact VS Code-style Explorer Toolbar */}
          <div
            className="flex items-center justify-between px-2.5 h-8 border-b shrink-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span
              className="text-[10px] font-semibold tracking-wider uppercase truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              Explorer
            </span>
            <div className="flex items-center gap-0.5">
              {onOpenFolder && (
                <button
                  type="button"
                  title={openedFolder ? `Change folder (${openedFolder.name})` : 'Open Folder'}
                  aria-label="Open Folder"
                  onClick={onOpenFolder}
                  className="p-1 rounded continuum-accent-hover continuum-btn-press cursor-pointer"
                  style={{ color: openedFolder ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
                >
                  <FolderOpen className="continuum-sidebar-icon" />
                </button>
              )}
              <button
                type="button"
                title={openedFolder ? (selectedDiskDir ? `New file in ${selectedDiskDir}` : `New file in ${openedFolder.name}`) : 'Open a folder to create files'}
                aria-label="New File"
                onClick={() => {
                  if (openedFolder) {
                    startDiskCreate('create-file', selectedDiskDir);
                  } else if (onOpenFolder) {
                    onOpenFolder();
                  } else {
                    startCreate('create-file', defaultCreateParent());
                  }
                }}
                className="p-1 rounded continuum-accent-hover continuum-btn-press cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <FilePlus className="continuum-sidebar-icon" />
              </button>
              <button
                type="button"
                title={openedFolder ? (selectedDiskDir ? `New folder in ${selectedDiskDir}` : `New folder in ${openedFolder.name}`) : 'Open a folder to create folders'}
                aria-label="New Folder"
                onClick={() => {
                  if (openedFolder) {
                    startDiskCreate('create-folder', selectedDiskDir);
                  } else if (onOpenFolder) {
                    onOpenFolder();
                  } else {
                    startCreate('create-folder', defaultCreateParent());
                  }
                }}
                className="p-1 rounded continuum-accent-hover continuum-btn-press cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <FolderPlus className="continuum-sidebar-icon" />
              </button>
              <button
                type="button"
                title="Filter files & folders"
                onClick={() => {
                  setFilterOpen((v) => {
                    if (v) setFilterQuery('');
                    return !v;
                  });
                }}
                className="p-1 rounded continuum-accent-hover continuum-btn-press cursor-pointer"
                style={{
                  color: filterOpen || filterQuery ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <Search className="continuum-sidebar-icon" />
              </button>
              <button
                type="button"
                title="Collapse all folders"
                onClick={handleCollapseAll}
                className="p-1 rounded continuum-accent-hover continuum-btn-press cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ListCollapse className="continuum-sidebar-icon" />
              </button>
            </div>
          </div>

          {/* Linked Local Folder Panel (gates Save Source) */}
          {onOpenFolder && (
            <div
              className="px-2 py-2 border-b shrink-0 space-y-1.5"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
            >
              {openedFolder ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 leading-none">
                          <span className="text-[9.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                            Folder
                          </span>
                          {diskSaveState === 'saving' && (
                            <span className="text-[9.5px] font-medium" style={{ color: 'var(--accent-primary)' }}>
                              Saving…
                            </span>
                          )}
                          {diskSaveState === 'saved' && (
                            <span className="text-[9.5px] font-medium text-[var(--status-success)]">
                              Saved
                            </span>
                          )}
                          {diskSaveState === 'error' && (
                            <span className="text-[9.5px] font-medium text-[var(--status-danger)]">
                              Error
                            </span>
                          )}
                        </div>
                        <div
                          className="font-mono-code text-[11px] font-medium truncate leading-tight mt-0.5"
                          style={{ color: 'var(--text-primary)' }}
                          title={openedFolder.name}
                        >
                          {openedFolder.name}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {onToggleAutoSave && (
                        <button
                          type="button"
                          onClick={onToggleAutoSave}
                          title={autoSaveEnabled ? 'Auto-save to disk is ON (click to disable)' : 'Auto-save to disk is OFF (click to enable)'}
                          aria-label="Toggle auto-save"
                          aria-pressed={autoSaveEnabled}
                          className="px-1.5 h-5 rounded text-[9.5px] font-semibold uppercase tracking-wide border transition-colors cursor-pointer mr-0.5"
                          style={{
                            backgroundColor: autoSaveEnabled ? 'var(--accent-soft)' : 'transparent',
                            borderColor: autoSaveEnabled ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: autoSaveEnabled ? 'var(--accent-primary)' : 'var(--text-muted)',
                          }}
                        >
                          Auto
                        </button>
                      )}
                      {onSaveAll && (
                        <button
                          type="button"
                          onClick={onSaveAll}
                          title="Save all modified files to disk (Ctrl/Cmd+Shift+S)"
                          aria-label="Save all to folder"
                          className="p-1 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          <Save className="w-3 h-3" />
                        </button>
                      )}
                      {onRefreshFolder && (
                        <button
                          type="button"
                          onClick={onRefreshFolder}
                          title="Refresh folder contents"
                          aria-label="Refresh folder contents"
                          className="p-1 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      )}
                      {onCloseFolder && (
                        <button
                          type="button"
                          onClick={onCloseFolder}
                          title="Close linked folder"
                          aria-label="Close linked folder"
                          className="p-1 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : pendingFolderName && onReconnectFolder ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onReconnectFolder}
                      className="flex-1 flex items-center justify-center gap-1.5 h-7 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors min-w-0"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        borderColor: 'var(--accent-primary)',
                        color: '#ffffff',
                      }}
                    >
                      <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Reconnect {pendingFolderName}</span>
                    </button>
                    {onForgetPendingFolder && (
                      <button
                        type="button"
                        onClick={onForgetPendingFolder}
                        title="Forget saved folder"
                        aria-label="Forget saved folder"
                        className="p-1.5 rounded border hover:bg-[var(--hover-strong)] cursor-pointer shrink-0"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Grant permission to resume saving directly to <strong>{pendingFolderName}</strong>, or{' '}
                    <button
                      type="button"
                      onClick={onOpenFolder}
                      className="underline cursor-pointer"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      pick another folder
                    </button>
                    .
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={onOpenFolder}
                    className="w-full flex items-center justify-center gap-1.5 h-7 px-2.5 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      borderColor: 'var(--accent-primary)',
                      color: '#ffffff',
                    }}
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    Open Folder
                  </button>
                  <p className="text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Link a folder to save files and subfolders directly to disk.
                  </p>
                </div>
              )}

              {folderError && (
                <div
                  className="flex items-start gap-1.5 px-2 py-1.5 rounded border text-[10px] leading-snug"
                  style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.1)',
                    borderColor: 'rgba(245, 158, 11, 0.35)',
                    color: 'var(--status-warning)',
                  }}
                >
                  <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                  <span className="flex-1 min-w-0">{folderError}</span>
                  {onDismissFolderError && (
                    <button
                      type="button"
                      onClick={onDismissFolderError}
                      aria-label="Dismiss folder notice"
                      className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {filterOpen && (
            <div className="px-2 py-1.5 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="relative">
                <Search
                  className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  ref={filterInputRef}
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Filter workspace..."
                  className="w-full h-6 pl-6 pr-6 rounded border text-[11px] focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                {filterQuery && (
                  <button
                    type="button"
                    onClick={() => setFilterQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {moveHint && (
            <div
              className="mx-2 mt-1.5 px-2 py-1 rounded text-[10px] border shrink-0"
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.1)',
                borderColor: 'rgba(245, 158, 11, 0.35)',
                color: 'var(--status-warning)',
              }}
            >
              {moveHint}
            </div>
          )}

          {/* Scrollable Unified Tree View */}
          <div
            className="flex-1 overflow-y-auto py-1.5 px-1.5 space-y-2 continuum-scroll-gutter"
            onDragOver={(e) => {
              if (openedFolder && diskDragItem && onMoveDiskEntry) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDiskDropTarget('');
                return;
              }
              if (!dragItem) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDropTarget(null);
            }}
            onDrop={(e) => {
              if (openedFolder && diskDragItem && onMoveDiskEntry) {
                e.preventDefault();
                void handleDropOnDiskTarget('');
                return;
              }
              if (!dragItem) return;
              e.preventDefault();
              handleDropOnTarget(null);
            }}
            onClick={() => {
              setSelectedFolderId(null);
              setSelectedDiskDir('');
            }}
            onContextMenu={(e) => {
              if (openedFolder) {
                openContextMenu(e, 'disk-root', '', '', openedFolder.name);
              } else {
                openContextMenu(e, 'root', null, null);
              }
            }}
            style={{
              outline:
                (diskDropTarget === '' && diskDragItem) || (dropTarget === null && dragItem)
                  ? '1px dashed var(--accent-primary)'
                  : 'none',
              outlineOffset: '-3px',
            }}
          >
            {/* Single Unified Real Computer Folder Tree */}
            {openedFolder && (
              <div className="space-y-0.5">
                {(() => {
                  const displayedEntries = diskFilterResult ? diskFilterResult.entries : openedFolder.entries;
                  const creatingAtRoot =
                    diskDraft &&
                    (diskDraft.mode === 'create-file' || diskDraft.mode === 'create-folder') &&
                    diskDraft.parentPath === '';
                  if (displayedEntries.length > 0 || creatingAtRoot) {
                    return renderDiskEntries(displayedEntries, 0, '');
                  }
                  if (wsFilter.active) {
                    return (
                      <div className="px-2 py-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        No files match &ldquo;{filterQuery.trim()}&rdquo; in {openedFolder.name}.
                      </div>
                    );
                  }
                  return (
                    <div
                      className="px-2 py-2 text-[11px] leading-snug rounded border border-dashed mx-0.5"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                    >
                      Empty folder — use <strong>+</strong> above to create files or subfolders directly in{' '}
                      <strong>{openedFolder.name}</strong>.
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Unsaved Scratch Files (ONLY shown when unlinked standalone files exist) */}
            {(scratchFiles.length > 0 || (!openedFolder && folders.length > 0)) && (
              <div
                className={openedFolder ? 'pt-1.5 border-t space-y-0.5' : 'space-y-0.5'}
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="flex items-center justify-between px-1.5 h-[22px] text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>Unsaved</span>
                  <span className="font-mono-code text-[9.5px] opacity-80">{scratchFiles.length}</span>
                </div>
                {!openedFolder && folders.length > 0 ? (
                  renderUserBranch(null, 0)
                ) : (
                  scratchFiles
                    .filter((f) => !wsFilter.active || wsFilter.visibleFileIds.has(f.id))
                    .map((file) => {
                      const isActive = file.id === activeId;
                      return (
                        <div
                          key={file.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(file.id);
                          }}
                          title={`${file.filename} (not yet saved to a folder)`}
                          className="group flex items-center gap-1.5 pl-2.5 pr-1.5 h-[24px] rounded text-[11.5px] cursor-pointer hover:bg-[var(--hover-subtle)] transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent',
                            color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                            fontWeight: isActive ? 500 : 400,
                          }}
                        >
                          <FileCode2
                            className="w-3 h-3 shrink-0"
                            style={{ color: isActive ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                          />
                          <span className="font-mono-code text-[11px] truncate flex-1">{file.filename}</span>
                          <span
                            title="Not saved to folder"
                            className="w-1.5 h-1.5 rounded-full shrink-0 group-hover:hidden"
                            style={{ backgroundColor: 'var(--status-warning)' }}
                          />
                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            {onSaveScratchFile && (
                              <button
                                type="button"
                                title={openedFolder ? `Save to ${openedFolder.name}` : 'Save file to computer'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSaveScratchFile(file.id);
                                }}
                                className="p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer"
                                style={{ color: 'var(--accent-primary)' }}
                              >
                                <Save className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Close and discard"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteFile(file.id);
                              }}
                              className="p-0.5 rounded hover:text-[var(--status-danger)] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            )}

            {/* Read-only Built-in Presets Folder */}
            {visiblePresetsCount > 0 && (
              <div className="pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setPresetsExpanded((v) => !v);
                  }}
                  className="flex items-center gap-1 px-1 h-[25px] rounded text-[11px] font-medium cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {presetsExpanded || wsFilter.active ? (
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3 h-3 shrink-0" />
                  )}
                  {presetsExpanded || wsFilter.active ? (
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">Presets</span>
                  <span className="ml-auto font-mono-code text-[9.5px] opacity-75">
                    {visiblePresetsCount}
                  </span>
                </div>

                {(presetsExpanded || wsFilter.active) && (
                  <div className="mt-0.5 space-y-0.5">
                    {DOMAIN_META.map(({ id: domainId, label, Icon }) => {
                      const items = presetFiles.filter(
                        (p) =>
                          p.domain === domainId &&
                          (!wsFilter.active || wsFilter.visibleFileIds.has(p.id))
                      );
                      if (items.length === 0) return null;
                      const isDomainOpen = wsFilter.active || openPresetDomains[domainId];
                      return (
                        <div key={domainId}>
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenPresetDomains((prev) => ({
                                ...prev,
                                [domainId]: !prev[domainId],
                              }));
                            }}
                            className="relative flex items-center gap-1.5 pr-1.5 h-[24px] rounded text-[11px] cursor-pointer"
                            style={{
                              paddingLeft: '16px',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="absolute top-0 bottom-0 w-px pointer-events-none"
                              style={{ left: '10px', backgroundColor: 'var(--border-subtle)' }}
                            />
                            {isDomainOpen ? (
                              <ChevronDown className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                            ) : (
                              <ChevronRight className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                            )}
                            <Icon className="w-3 h-3 shrink-0" />
                            <span className="truncate flex-1">{label}</span>
                            <span className="font-mono-code text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                              {items.length}
                            </span>
                          </div>

                          {isDomainOpen && (
                            <div className="space-y-0.5">
                              {items.map((prog) => {
                                const isActive = prog.id === activeId;
                                const packMissing =
                                  packStatus[prog.variant] === 'missing' ||
                                  packStatus[prog.variant] === 'error';
                                return (
                                  <div
                                    key={prog.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelect(prog.id);
                                    }}
                                    onContextMenu={(e) =>
                                      openContextMenu(e, 'preset', prog.id, null)
                                    }
                                    title={
                                      packMissing
                                        ? `${prog.filename} (${prog.variant.toUpperCase()} pack not installed)`
                                        : `${prog.name} (${prog.filename})`
                                    }
                                    className="group relative flex items-center gap-1.5 pr-1.5 h-[24px] rounded text-[11.5px] cursor-pointer transition-colors"
                                    style={{
                                      paddingLeft: '32px',
                                      backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent',
                                      color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                                      fontWeight: isActive ? 500 : 400,
                                      opacity: packMissing ? 0.6 : 1,
                                    }}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className="absolute top-0 bottom-0 w-px pointer-events-none"
                                      style={{ left: '10px', backgroundColor: 'var(--border-subtle)' }}
                                    />
                                    <span
                                      aria-hidden="true"
                                      className="absolute top-0 bottom-0 w-px pointer-events-none"
                                      style={{ left: '22px', backgroundColor: 'var(--border-subtle)' }}
                                    />
                                    {packMissing ? (
                                      <AlertTriangle className="w-3 h-3 shrink-0 text-[var(--status-warning)]" />
                                    ) : (
                                      <FileCode2
                                        className="w-3 h-3 shrink-0"
                                        style={{
                                          color: isActive ? 'var(--accent-primary)' : 'var(--text-muted)',
                                        }}
                                      />
                                    )}
                                    <span className="truncate flex-1">{prog.name}</span>
                                    <button
                                      type="button"
                                      title="Duplicate to workspace"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onDuplicateFile(prog.id, defaultCreateParent());
                                      }}
                                      className="hidden group-hover:flex p-0.5 rounded hover:bg-[var(--hover-strong)] cursor-pointer shrink-0"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      <Copy className="w-2.5 h-2.5" />
                                    </button>
                                    <span
                                      className="font-mono-code text-[9.5px] shrink-0 group-hover:hidden"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      .{prog.variant}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {wsFilter.active &&
              visiblePresetsCount === 0 &&
              scratchFiles.filter((f) => wsFilter.visibleFileIds.has(f.id)).length === 0 &&
              (!openedFolder || (diskFilterResult?.entries.length ?? 0) === 0) &&
              wsFilter.visibleFolderIds.size === 0 && (
                <div className="px-3 py-4 text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>
                  No matching files or folders.
                </div>
              )}
          </div>
        </>
      )}

      {tab === 'functions' && (
        <>
          <div className="p-2 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={fnQuery}
                onChange={(e) => setFnQuery(e.target.value)}
                placeholder="Search built-in functions..."
                className="w-full h-7 pl-7 pr-2 rounded border text-[11px] focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto py-2 px-2 space-y-2 continuum-scroll-gutter">
            {fnCategories.map((cat) => {
              const items = filteredFunctions.filter((f) => f.category === cat);
              if (items.length === 0) return null;
              const isOpen = fnQuery.trim().length > 0 || openFnCategories[cat] === true;
              return (
                <div key={cat}>
                  <button
                    type="button"
                    onClick={() => toggleFnCat(cat)}
                    className="w-full flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
                    ) : (
                      <ChevronRight className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
                    )}
                    <span className="truncate">{cat}</span>
                    <span className="ml-auto font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {items.length}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="space-y-1 pl-2 mt-0.5">
                      {items.map((fn: LibraryFunctionEntry) => {
                        const expanded = expandedFn === fn.name;
                        return (
                          <div
                            key={fn.name}
                            className="rounded border overflow-hidden"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedFn(expanded ? null : fn.name)}
                              className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left cursor-pointer"
                            >
                              <span
                                className="font-mono-code text-[11px] truncate"
                                style={{ color: 'var(--syntax-keyword)' }}
                              >
                                {fn.signature}
                              </span>
                              <span className="text-[9px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                                {fn.source}
                              </span>
                            </button>
                            {expanded && (
                              <div
                                className="px-2 pb-2 pt-1 space-y-1.5 border-t text-[11px]"
                                style={{ borderColor: 'var(--border-subtle)' }}
                              >
                                <p className="leading-snug" style={{ color: 'var(--text-secondary)' }}>
                                  {fn.description}
                                </p>
                                <div className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                  Args: {fn.arguments}
                                </div>
                                <div className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                  Returns: {fn.returnType}
                                </div>
                                {fn.constraints && (
                                  <div className="text-[var(--status-warning)] text-[10px]">{fn.constraints}</div>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onInsertSnippet(
                                      defaultFunctionLibrary.formatInsertion(fn, activeVariant)
                                    )
                                  }
                                  className="w-full h-6 rounded text-[11px] font-medium cursor-pointer transition-colors"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    color: 'var(--accent-primary)',
                                  }}
                                >
                                  Insert ({activeVariant.toUpperCase()})
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Context Menu */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 rounded-md border py-1 shadow-xl text-[11.5px] continuum-context-in"
          style={{
            left: contextMenu.x,
            top: contextMenu.y,
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {(contextMenu.kind === 'root' || contextMenu.kind === 'folder') && (
            <>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => startCreate('create-file', contextMenu.id)}
              >
                <FilePlus className="w-3.5 h-3.5" />
                New File
              </button>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => startCreate('create-folder', contextMenu.id)}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Folder
              </button>
            </>
          )}

          {contextMenu.kind === 'folder' && contextMenu.id && (
            <>
              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => startRename('folder', contextMenu.id!)}
              >
                <Pencil className="w-3.5 h-3.5" />
                Rename Folder
              </button>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item text-[var(--status-danger)] cursor-pointer"
                onClick={() => handleRequestDeleteFolder(contextMenu.id!)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Folder
              </button>
            </>
          )}

          {contextMenu.kind === 'file' && contextMenu.id && (
            <>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => startRename('file', contextMenu.id!)}
              >
                <Pencil className="w-3.5 h-3.5" />
                Rename
              </button>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => {
                  onDuplicateFile(contextMenu.id!, contextMenu.parentId);
                  setContextMenu(null);
                }}
              >
                <Copy className="w-3.5 h-3.5" />
                Duplicate
              </button>
              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item text-[var(--status-danger)] cursor-pointer"
                onClick={() => {
                  onDeleteFile(contextMenu.id!);
                  setContextMenu(null);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </>
          )}

          {contextMenu.kind === 'preset' && contextMenu.id && (
            <button
              type="button"
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
              onClick={() => {
                onDuplicateFile(contextMenu.id!, defaultCreateParent());
                setContextMenu(null);
              }}
            >
              <Copy className="w-3.5 h-3.5" />
              Duplicate to Workspace
            </button>
          )}

          {(contextMenu.kind === 'disk-root' || contextMenu.kind === 'disk-dir') && (
            <>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => {
                  const target = contextMenu.id ?? '';
                  setContextMenu(null);
                  startDiskCreate('create-file', target);
                }}
              >
                <FilePlus className="w-3.5 h-3.5" />
                New File
              </button>
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                onClick={() => {
                  const target = contextMenu.id ?? '';
                  setContextMenu(null);
                  startDiskCreate('create-folder', target);
                }}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Folder
              </button>
            </>
          )}

          {contextMenu.kind === 'disk-dir' && contextMenu.id && (
            <>
              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
              {onRenameDiskEntry && (
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                  onClick={() => {
                    const rel = contextMenu.id!;
                    const name = contextMenu.diskName ?? rel.split('/').pop() ?? rel;
                    setContextMenu(null);
                    setDiskDraftError(null);
                    setDiskDraft({ mode: 'rename-folder', relativePath: rel, value: name });
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Rename Folder
                </button>
              )}
              {onDeleteDiskEntry && (
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item text-[var(--status-danger)] cursor-pointer"
                  onClick={() => {
                    const rel = contextMenu.id!;
                    setContextMenu(null);
                    setConfirmDeleteDiskPath(rel);
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Folder
                </button>
              )}
            </>
          )}

          {contextMenu.kind === 'disk-file' && contextMenu.id && (
            <>
              {onRenameDiskEntry && (
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                  onClick={() => {
                    const rel = contextMenu.id!;
                    const name = contextMenu.diskName ?? rel.split('/').pop() ?? rel;
                    setContextMenu(null);
                    setDiskDraftError(null);
                    setDiskDraft({ mode: 'rename-file', relativePath: rel, value: name });
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Rename
                </button>
              )}
              {onDuplicateDiskFile && (
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item cursor-pointer"
                  onClick={() => {
                    const rel = contextMenu.id!;
                    setContextMenu(null);
                    void onDuplicateDiskFile(rel);
                  }}
                >
                  <Copy className="w-3.5 h-3.5" />
                  Duplicate
                </button>
              )}
              {onDeleteDiskEntry && (
                <>
                  <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-left continuum-menu-item text-[var(--status-danger)] cursor-pointer"
                    onClick={() => {
                      const rel = contextMenu.id!;
                      setContextMenu(null);
                      void onDeleteDiskEntry(rel, 'file');
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
};
