/**
 * Real local folder integration built on the Web File System Access API + IndexedDB handle storage.
 * Supports full file & folder CRUD on disk (create, write, rename, move, recursive delete, sync all),
 * permission re-authorization after reloads, and clean single-file save/download fallbacks when no
 * folder is linked or when an embedded preview iframe blocks `showDirectoryPicker`.
 */

import type { WorkspaceProgram } from '../data/presets';
import { WorkspaceFolder, getFileRelativePath, getFolderRelativePath } from '../workspace/tree';

export interface FolderEntry {
  name: string;
  kind: 'file' | 'directory';
  relativePath: string;
  children?: FolderEntry[];
}

export interface OpenedFolder {
  name: string;
  handle: FileSystemDirectoryHandle;
  entries: FolderEntry[];
}

type PermissionStateValue = 'granted' | 'denied' | 'prompt';

interface PermissionCapableHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionStateValue>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionStateValue>;
}

interface MovableFileHandle extends FileSystemFileHandle {
  move?: (destDirOrName: FileSystemDirectoryHandle | string, newName?: string) => Promise<void>;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
}

const SKIPPED_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'target', '.next']);
const MAX_TREE_DEPTH = 6;

const HANDLE_DB_NAME = 'continuum-mms-handles';
const HANDLE_STORE_NAME = 'folders';
const HANDLE_KEY = 'workspace-root';

export function isDirectoryPickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

export function sortFolderEntries(entries: FolderEntry[]): FolderEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export function isFbmslFilename(name: string): boolean {
  return /\.(msls|mslc)$/i.test(name);
}

export function splitParentAndName(relativePath: string): { parentPath: string; name: string } {
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) return { parentPath: '', name: '' };
  const name = segments[segments.length - 1];
  const parentPath = segments.slice(0, -1).join('/');
  return { parentPath, name };
}

export function joinRelativePath(parentPath: string, name: string): string {
  const cleanParent = parentPath.split('/').filter(Boolean).join('/');
  const cleanName = name.split('/').filter(Boolean).join('/');
  if (!cleanParent) return cleanName;
  if (!cleanName) return cleanParent;
  return `${cleanParent}/${cleanName}`;
}

/**
 * Checks/requests read-write permission on a persisted or opened directory handle.
 */
export async function ensureReadWritePermission(
  handle: FileSystemDirectoryHandle,
  interactive = true
): Promise<boolean> {
  const h = handle as PermissionCapableHandle;
  try {
    if (typeof h.queryPermission === 'function') {
      const current = await h.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
      if (!interactive) return false;
    }
    if (typeof h.requestPermission === 'function') {
      const requested = await h.requestPermission({ mode: 'readwrite' });
      return requested === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

async function assertWritePermission(handle: FileSystemDirectoryHandle): Promise<void> {
  const ok = await ensureReadWritePermission(handle, true);
  if (!ok) {
    throw new Error(
      `Write permission was denied for "${handle.name}". Re-open the folder and allow editing to save files to your computer.`
    );
  }
}

export function filterFolderEntries(
  entries: FolderEntry[],
  query: string
): { entries: FolderEntry[]; autoExpandPaths: Set<string> } {
  const q = query.trim().toLowerCase();
  if (!q) return { entries, autoExpandPaths: new Set() };
  const autoExpandPaths = new Set<string>();

  const walk = (list: FolderEntry[]): FolderEntry[] => {
    const out: FolderEntry[] = [];
    for (const item of list) {
      if (item.kind === 'directory') {
        const filteredChildren = walk(item.children ?? []);
        const dirMatch = item.name.toLowerCase().includes(q);
        if (dirMatch || filteredChildren.length > 0) {
          if (filteredChildren.length > 0) autoExpandPaths.add(item.relativePath);
          out.push({
            ...item,
            children: dirMatch && filteredChildren.length === 0 ? item.children : filteredChildren,
          });
        }
      } else if (item.name.toLowerCase().includes(q) || item.relativePath.toLowerCase().includes(q)) {
        out.push(item);
      }
    }
    return out;
  };

  return { entries: walk(entries), autoExpandPaths };
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
        db.createObjectStore(HANDLE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function persistFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private mode or sandboxed iframes
  }
}

export async function loadPersistedFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLE_STORE_NAME).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function clearPersistedFolderHandle(): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

/**
 * Opens the native directory picker in read-write mode.
 * Returns `null` if the user cancels. Throws a user-facing Error if blocked or unsupported.
 */
export async function pickLocalDirectory(): Promise<{ handle: FileSystemDirectoryHandle; name: string } | null> {
  if (!isDirectoryPickerSupported()) {
    throw new Error(
      'Direct folder access requires Chrome or Edge. You can still save individual files with Save Source.'
    );
  }
  const win = window as DirectoryPickerWindow;
  try {
    const handle = await win.showDirectoryPicker!({
      id: 'continuum-mms-workspace',
      mode: 'readwrite',
    });
    return { handle, name: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        'Folder linking is blocked inside this embedded preview. Open the app in its own tab (Chrome/Edge) to save directly to folders, or use Save Source to download files.'
      );
    }
    throw new Error(err instanceof Error ? err.message : 'Unable to open folder.');
  }
}

/** Navigates to (and optionally creates) a subdirectory relative to `rootHandle`. */
export async function resolveDirectoryHandle(
  rootHandle: FileSystemDirectoryHandle,
  relativeDirPath: string,
  create = false
): Promise<FileSystemDirectoryHandle> {
  const segments = relativeDirPath.split('/').filter(Boolean);
  let dir = rootHandle;
  for (const seg of segments) {
    dir = await dir.getDirectoryHandle(seg, { create });
  }
  return dir;
}

/** Ensures a subdirectory path exists on disk. */
export async function createDirectoryInDirectory(
  rootHandle: FileSystemDirectoryHandle,
  relativeDirPath: string
): Promise<void> {
  const clean = relativeDirPath.split('/').filter(Boolean).join('/');
  if (!clean) return;
  await assertWritePermission(rootHandle);
  await resolveDirectoryHandle(rootHandle, clean, true);
}

/**
 * Recursively enumerates a directory handle into a sorted tree (directories first).
 */
export async function readDirectoryTree(
  dirHandle: FileSystemDirectoryHandle,
  prefix = '',
  depth = 0
): Promise<FolderEntry[]> {
  if (depth >= MAX_TREE_DEPTH) return [];
  const entries: FolderEntry[] = [];
  const iterable = dirHandle as FileSystemDirectoryHandle & {
    entries?: () => AsyncIterable<[string, FileSystemHandle]>;
    values?: () => AsyncIterable<FileSystemHandle>;
  };

  const handles: FileSystemHandle[] = [];
  if (typeof iterable.values === 'function') {
    for await (const item of iterable.values()) {
      handles.push(item);
    }
  } else if (typeof iterable.entries === 'function') {
    for await (const [, item] of iterable.entries()) {
      handles.push(item);
    }
  }

  for (const h of handles) {
    const relativePath = prefix ? `${prefix}/${h.name}` : h.name;
    if (h.kind === 'directory') {
      if (SKIPPED_DIR_NAMES.has(h.name)) continue;
      let children: FolderEntry[] = [];
      try {
        children = await readDirectoryTree(h as FileSystemDirectoryHandle, relativePath, depth + 1);
      } catch {
        // Skip unreadable subdirectory
      }
      entries.push({
        name: h.name,
        kind: 'directory',
        relativePath,
        children,
      });
    } else {
      entries.push({
        name: h.name,
        kind: 'file',
        relativePath,
      });
    }
  }

  return sortFolderEntries(entries);
}

/**
 * Reads a UTF-8 text file from the opened directory handle by relative path.
 */
export async function readFileFromDirectory(
  rootHandle: FileSystemDirectoryHandle,
  relativePath: string
): Promise<string> {
  const { parentPath, name } = splitParentAndName(relativePath);
  if (!name) throw new Error('Invalid file path.');
  const dir = await resolveDirectoryHandle(rootHandle, parentPath, false);
  const fileHandle = await dir.getFileHandle(name);
  const file = await fileHandle.getFile();
  return file.text();
}

/**
 * Writes text or Blob content directly to the opened directory handle (creating parent folders if needed).
 * Returns byte length written.
 */
export async function writeFileToDirectory(
  rootHandle: FileSystemDirectoryHandle,
  relativePath: string,
  content: string | Blob
): Promise<number> {
  const { parentPath, name } = splitParentAndName(relativePath);
  if (!name) throw new Error('Invalid file path.');
  await assertWritePermission(rootHandle);
  const dir = await resolveDirectoryHandle(rootHandle, parentPath, true);
  const fileHandle = await dir.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
  if (content instanceof Blob) return content.size;
  return new TextEncoder().encode(content).byteLength;
}

/**
 * Deletes a file or directory (recursively) from the linked local folder.
 */
export async function removeEntryFromDirectory(
  rootHandle: FileSystemDirectoryHandle,
  relativePath: string,
  kind: 'file' | 'directory'
): Promise<void> {
  const { parentPath, name } = splitParentAndName(relativePath);
  if (!name) throw new Error('Invalid path.');
  await assertWritePermission(rootHandle);
  const dir = await resolveDirectoryHandle(rootHandle, parentPath, false);
  await dir.removeEntry(name, { recursive: kind === 'directory' });
}

async function copyDirectoryRecursive(
  srcDir: FileSystemDirectoryHandle,
  destDir: FileSystemDirectoryHandle
): Promise<void> {
  const iterable = srcDir as FileSystemDirectoryHandle & {
    values?: () => AsyncIterable<FileSystemHandle>;
    entries?: () => AsyncIterable<[string, FileSystemHandle]>;
  };
  const items: FileSystemHandle[] = [];
  if (typeof iterable.values === 'function') {
    for await (const h of iterable.values()) items.push(h);
  } else if (typeof iterable.entries === 'function') {
    for await (const [, h] of iterable.entries()) items.push(h);
  }
  for (const h of items) {
    if (h.kind === 'directory') {
      const subDest = await destDir.getDirectoryHandle(h.name, { create: true });
      await copyDirectoryRecursive(h as FileSystemDirectoryHandle, subDest);
    } else {
      const srcFile = await (h as FileSystemFileHandle).getFile();
      const destFile = await destDir.getFileHandle(h.name, { create: true });
      const writable = await destFile.createWritable();
      await writable.write(srcFile);
      await writable.close();
    }
  }
}

/**
 * Moves or renames a file or directory within `rootHandle`.
 * Uses native `FileSystemFileHandle.move()` when supported, with safe copy+remove fallback.
 */
export async function moveEntryInDirectory(
  rootHandle: FileSystemDirectoryHandle,
  oldRelativePath: string,
  newRelativePath: string,
  kind: 'file' | 'directory'
): Promise<void> {
  const oldNorm = oldRelativePath.split('/').filter(Boolean).join('/');
  const newNorm = newRelativePath.split('/').filter(Boolean).join('/');
  if (!oldNorm || !newNorm || oldNorm === newNorm) return;
  await assertWritePermission(rootHandle);

  const { parentPath: oldParent, name: oldName } = splitParentAndName(oldNorm);
  const { parentPath: newParent, name: newName } = splitParentAndName(newNorm);

  const srcParentDir = await resolveDirectoryHandle(rootHandle, oldParent, false);
  const destParentDir = await resolveDirectoryHandle(rootHandle, newParent, true);

  if (kind === 'file') {
    const fileHandle = (await srcParentDir.getFileHandle(oldName)) as MovableFileHandle;
    if (typeof fileHandle.move === 'function') {
      await fileHandle.move(destParentDir, newName);
      return;
    }
    const file = await fileHandle.getFile();
    const destHandle = await destParentDir.getFileHandle(newName, { create: true });
    const writable = await destHandle.createWritable();
    await writable.write(file);
    await writable.close();
    await srcParentDir.removeEntry(oldName);
    return;
  }

  // Guard against moving a directory into itself/descendant
  if (newNorm.startsWith(`${oldNorm}/`)) {
    throw new Error('Cannot move a folder into itself or a subfolder.');
  }
  const srcDir = await srcParentDir.getDirectoryHandle(oldName);
  const destDir = await destParentDir.getDirectoryHandle(newName, { create: true });
  await copyDirectoryRecursive(srcDir, destDir);
  await srcParentDir.removeEntry(oldName, { recursive: true });
}

export async function renameEntryInDirectory(
  rootHandle: FileSystemDirectoryHandle,
  oldRelativePath: string,
  newName: string,
  kind: 'file' | 'directory'
): Promise<string> {
  const { parentPath } = splitParentAndName(oldRelativePath);
  const targetPath = joinRelativePath(parentPath, newName);
  await moveEntryInDirectory(rootHandle, oldRelativePath, targetPath, kind);
  return targetPath;
}

/**
 * Writes every workspace folder and file to `rootHandle`, preserving exact nested paths.
 */
export async function syncWorkspaceToDirectory(
  rootHandle: FileSystemDirectoryHandle,
  folders: WorkspaceFolder[],
  files: WorkspaceProgram[]
): Promise<{ folderCount: number; fileCount: number; bytes: number }> {
  const folderPaths = folders
    .map((f) => getFolderRelativePath(f.id, folders))
    .filter(Boolean)
    .sort((a, b) => a.split('/').length - b.split('/').length);

  for (const fp of folderPaths) {
    await createDirectoryInDirectory(rootHandle, fp);
  }

  const userFiles = files.filter((f) => !f.isPreset);
  let bytes = 0;
  for (const file of userFiles) {
    const relPath = getFileRelativePath(file, folders);
    bytes += await writeFileToDirectory(rootHandle, relPath, file.code);
  }

  return { folderCount: folderPaths.length, fileCount: userFiles.length, bytes };
}

/**
 * Saves a single source file when no folder is linked: tries native `showSaveFilePicker`,
 * falling back cleanly to a browser download so saving always works everywhere.
 */
export async function saveSingleFileFallback(
  filename: string,
  content: string
): Promise<{ saved: boolean; bytes: number; method: 'picker' | 'download' | 'cancelled' }> {
  const bytes = new TextEncoder().encode(content).byteLength;
  const win = typeof window !== 'undefined' ? (window as DirectoryPickerWindow) : null;

  if (win && typeof win.showSaveFilePicker === 'function') {
    try {
      const ext = filename.toLowerCase().endsWith('.mslc') ? '.mslc' : '.msls';
      const handle = await win.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: ext === '.mslc' ? 'FBMSL Compact Source' : 'FBMSL Standard Source',
            accept: { 'text/plain': [ext] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return { saved: true, bytes, method: 'picker' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { saved: false, bytes: 0, method: 'cancelled' };
      }
      // SecurityError in iframe or unsupported picker: fall through to download
    }
  }

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, bytes, method: 'download' };
}
