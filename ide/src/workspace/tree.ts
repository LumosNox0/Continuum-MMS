import { FbmslVariant } from '@languages/core/types';
import { WorkspaceProgram } from '../data/presets';

export interface WorkspaceFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
}

export interface PersistedWorkspaceState {
  version: 2;
  folders: WorkspaceFolder[];
  files: WorkspaceProgram[];
  expandedFolderIds: string[];
}

export interface NameValidationResult {
  valid: boolean;
  error?: string;
}

const ILLEGAL_NAME_RE = /[\\/:*?"<>|]/;

export function makeFolderId(): string {
  return `fld-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function makeFileId(): string {
  return `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function displayNameFromFilename(filename: string): string {
  const trimmed = filename.trim().replace(/\.(msls|mslc)$/i, '');
  return trimmed || 'Untitled';
}

export function normalizeFilenameForVariant(rawName: string, fallbackVariant: FbmslVariant): {
  filename: string;
  variant: FbmslVariant;
} {
  const clean = rawName.trim();
  const lower = clean.toLowerCase();
  if (lower.endsWith('.msls')) {
    return { filename: clean, variant: 'msls' };
  }
  if (lower.endsWith('.mslc')) {
    return { filename: clean, variant: 'mslc' };
  }
  return { filename: `${clean}.${fallbackVariant}`, variant: fallbackVariant };
}

/**
 * Validates a folder or file name within a target parent folder.
 * Rejects empty names, reserved names, illegal path characters, and sibling collisions.
 */
export function validateNodeName(
  rawName: string,
  kind: 'file' | 'folder',
  parentId: string | null,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[],
  excludeId?: string
): NameValidationResult {
  const name = rawName.trim();
  if (!name) return { valid: false, error: 'Name cannot be empty.' };
  if (name === '.' || name === '..') return { valid: false, error: 'Invalid name.' };
  if (ILLEGAL_NAME_RE.test(name)) {
    return { valid: false, error: 'Cannot contain \\ / : * ? " < > |' };
  }
  if (name.length > 80) {
    return { valid: false, error: 'Name must be 80 characters or fewer.' };
  }

  const lower = name.toLowerCase();
  if (kind === 'folder') {
    const conflict = folders.some(
      (f) => f.id !== excludeId && (f.parentId ?? null) === parentId && f.name.toLowerCase() === lower
    );
    if (conflict) return { valid: false, error: 'A folder with this name already exists here.' };
    if (parentId === null && lower === 'presets') {
      return { valid: false, error: '"Presets" is reserved for built-in examples.' };
    }
  } else {
    const conflict = files.some(
      (f) =>
        !f.isPreset &&
        f.id !== excludeId &&
        (f.parentId ?? null) === parentId &&
        f.filename.toLowerCase() === lower
    );
    if (conflict) return { valid: false, error: 'A file with this name already exists here.' };
  }

  return { valid: true };
}

/** Returns all ancestor folder IDs for a given folder ID (nearest parent first). */
export function getAncestorFolderIds(
  folderId: string | null | undefined,
  folders: WorkspaceFolder[]
): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const result: string[] = [];
  const seen = new Set<string>();
  let cur = folderId ?? null;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    result.push(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return result;
}

/** Returns true if candidateId is folderId itself or a descendant of folderId. */
export function isFolderDescendantOrSelf(
  folderId: string,
  candidateId: string | null,
  folders: WorkspaceFolder[]
): boolean {
  if (!candidateId) return false;
  if (candidateId === folderId) return true;
  return getAncestorFolderIds(candidateId, folders).includes(folderId);
}

/** Collects a folder ID and all descendant folder IDs. */
export function collectSubtreeFolderIds(
  rootFolderId: string,
  folders: WorkspaceFolder[]
): Set<string> {
  const ids = new Set<string>([rootFolderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of folders) {
      if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        changed = true;
      }
    }
  }
  return ids;
}

/** Safely moves a user folder or file into targetParentId, preventing cycles. */
export function canMoveNode(
  kind: 'file' | 'folder',
  nodeId: string,
  targetParentId: string | null,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[]
): { ok: boolean; reason?: string } {
  if (targetParentId !== null && !folders.some((f) => f.id === targetParentId)) {
    return { ok: false, reason: 'Target folder does not exist.' };
  }
  if (kind === 'folder') {
    const folder = folders.find((f) => f.id === nodeId);
    if (!folder) return { ok: false, reason: 'Folder not found.' };
    if ((folder.parentId ?? null) === targetParentId) return { ok: false };
    if (isFolderDescendantOrSelf(nodeId, targetParentId, folders)) {
      return { ok: false, reason: 'Cannot move a folder into itself or a subfolder.' };
    }
    const v = validateNodeName(folder.name, 'folder', targetParentId, folders, files, folder.id);
    if (!v.valid) return { ok: false, reason: v.error };
    return { ok: true };
  }

  const file = files.find((f) => f.id === nodeId && !f.isPreset);
  if (!file) return { ok: false, reason: 'Only workspace files can be moved.' };
  if ((file.parentId ?? null) === targetParentId) return { ok: false };
  const v = validateNodeName(file.filename, 'file', targetParentId, folders, files, file.id);
  if (!v.valid) return { ok: false, reason: v.error };
  return { ok: true };
}

export function deleteFolderCascade(
  folderId: string,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[]
): {
  folders: WorkspaceFolder[];
  files: WorkspaceProgram[];
  removedFolderIds: Set<string>;
  removedFileIds: Set<string>;
} {
  const removedFolderIds = collectSubtreeFolderIds(folderId, folders);
  const removedFileIds = new Set<string>();
  const nextFolders = folders.filter((f) => !removedFolderIds.has(f.id));
  const nextFiles = files.filter((file) => {
    if (!file.isPreset && file.parentId && removedFolderIds.has(file.parentId)) {
      removedFileIds.add(file.id);
      return false;
    }
    return true;
  });
  return { folders: nextFolders, files: nextFiles, removedFolderIds, removedFileIds };
}

export function generateUniqueCopyFilename(
  baseFilename: string,
  parentId: string | null,
  files: WorkspaceProgram[]
): string {
  const match = baseFilename.match(/^(.*?)(\.(msls|mslc))$/i);
  const stem = match ? match[1] : baseFilename;
  const ext = match ? match[2] : '.msls';
  const existing = new Set(
    files
      .filter((f) => !f.isPreset && (f.parentId ?? null) === parentId)
      .map((f) => f.filename.toLowerCase())
  );
  let candidate = `${stem}-copy${ext}`;
  let idx = 2;
  while (existing.has(candidate.toLowerCase())) {
    candidate = `${stem}-copy-${idx}${ext}`;
    idx++;
  }
  return candidate;
}

export function buildSortedChildren(
  parentId: string | null,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[]
): { folders: WorkspaceFolder[]; files: WorkspaceProgram[] } {
  const childFolders = folders
    .filter((f) => (f.parentId ?? null) === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const childFiles = files
    .filter((f) => !f.isPreset && (f.parentId ?? null) === parentId)
    .sort((a, b) => a.filename.localeCompare(b.filename, undefined, { sensitivity: 'base' }));
  return { folders: childFolders, files: childFiles };
}

/**
 * Computes which folders & user files match a search query while keeping all
 * ancestor folders visible so nested matches remain reachable.
 */
export function computeWorkspaceFilter(
  query: string,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[]
): {
  active: boolean;
  visibleFolderIds: Set<string>;
  visibleFileIds: Set<string>;
  autoExpandIds: Set<string>;
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      active: false,
      visibleFolderIds: new Set(folders.map((f) => f.id)),
      visibleFileIds: new Set(files.map((f) => f.id)),
      autoExpandIds: new Set(),
    };
  }

  const visibleFolderIds = new Set<string>();
  const visibleFileIds = new Set<string>();
  const autoExpandIds = new Set<string>();

  for (const folder of folders) {
    if (folder.name.toLowerCase().includes(q)) {
      visibleFolderIds.add(folder.id);
      for (const anc of getAncestorFolderIds(folder.parentId, folders)) {
        visibleFolderIds.add(anc);
        autoExpandIds.add(anc);
      }
    }
  }

  for (const file of files) {
    if (
      file.filename.toLowerCase().includes(q) ||
      file.name.toLowerCase().includes(q) ||
      file.variant.toLowerCase().includes(q)
    ) {
      visibleFileIds.add(file.id);
      if (!file.isPreset && file.parentId) {
        for (const anc of getAncestorFolderIds(file.parentId, folders)) {
          visibleFolderIds.add(anc);
          autoExpandIds.add(anc);
        }
      }
    }
  }

  return { active: true, visibleFolderIds, visibleFileIds, autoExpandIds };
}

/**
 * Migrates either legacy v1 flat WorkspaceProgram[] arrays or v2 workspace payloads
 * safely into a validated PersistedWorkspaceState.
 */
export function migrateWorkspaceStorage(
  rawV2: string | null,
  rawV1: string | null
): PersistedWorkspaceState {
  if (rawV2) {
    try {
      const parsed = JSON.parse(rawV2) as Partial<PersistedWorkspaceState>;
      const folders = Array.isArray(parsed.folders)
        ? parsed.folders.filter(
            (f): f is WorkspaceFolder =>
              Boolean(f && typeof f.id === 'string' && typeof f.name === 'string')
          )
        : [];
      const folderIds = new Set(folders.map((f) => f.id));
      const files = Array.isArray(parsed.files)
        ? parsed.files
            .filter((p): p is WorkspaceProgram => Boolean(p && typeof p.id === 'string' && typeof p.code === 'string'))
            .map((p) => ({
              ...p,
              isPreset: false,
              parentId: p.parentId && folderIds.has(p.parentId) ? p.parentId : null,
            }))
        : [];
      const expandedFolderIds = Array.isArray(parsed.expandedFolderIds)
        ? parsed.expandedFolderIds.filter((id): id is string => typeof id === 'string')
        : [];
      return { version: 2, folders, files, expandedFolderIds };
    } catch {
      // fall through to legacy migration
    }
  }

  if (rawV1) {
    try {
      const parsed = JSON.parse(rawV1) as WorkspaceProgram[];
      if (Array.isArray(parsed)) {
        const files = parsed
          .filter((p) => Boolean(p && typeof p.id === 'string' && typeof p.code === 'string'))
          .map((p) => ({ ...p, isPreset: false, parentId: null }));
        return { version: 2, folders: [], files, expandedFolderIds: [] };
      }
    } catch {
      // ignore corrupted legacy payload
    }
  }

  return { version: 2, folders: [], files: [], expandedFolderIds: [] };
}

/** Counts direct + nested user files inside a folder (for delete confirmation copy). */
export function countFilesInFolder(
  folderId: string,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[]
): { folderCount: number; fileCount: number } {
  const ids = collectSubtreeFolderIds(folderId, folders);
  let fileCount = 0;
  for (const file of files) {
    if (!file.isPreset && file.parentId && ids.has(file.parentId)) fileCount++;
  }
  return { folderCount: ids.size - 1, fileCount };
}

/** Resolves the POSIX-style relative path of a workspace folder (e.g. "fractals/kifs"). */
export function getFolderRelativePath(
  folderId: string | null | undefined,
  folders: WorkspaceFolder[]
): string {
  if (!folderId) return '';
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let cur: string | null = folderId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const f = byId.get(cur);
    if (!f) break;
    parts.push(f.name);
    cur = f.parentId ?? null;
  }
  return parts.reverse().join('/');
}

/** Resolves the POSIX-style relative path for saving a file inside the linked folder. */
export function getFileRelativePath(
  file: Pick<WorkspaceProgram, 'filename' | 'parentId' | 'isPreset' | 'diskPath'>,
  folders: WorkspaceFolder[]
): string {
  if (!file.isPreset && file.parentId) {
    const dir = getFolderRelativePath(file.parentId, folders);
    return dir ? `${dir}/${file.filename}` : file.filename;
  }
  if (file.diskPath) {
    const segments = file.diskPath.split('/').filter(Boolean);
    if (segments.length > 0) {
      segments[segments.length - 1] = file.filename;
      return segments.join('/');
    }
  }
  return file.filename;
}

