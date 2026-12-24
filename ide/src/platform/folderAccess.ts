/**
 * Real local folder integration built on the Web File System Access API.
 * Used by Explorer to show where files are saved and browse live folder contents,
 * gating `Save Source` until a folder has been opened.
 */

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

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandle>;
}

const SKIPPED_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'target', '.next']);
const MAX_TREE_DEPTH = 4;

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

/**
 * Opens the native directory picker in read-write mode.
 * Returns `null` if the user cancels. Throws a user-facing Error if blocked or unsupported.
 */
export async function pickLocalDirectory(): Promise<{ handle: FileSystemDirectoryHandle; name: string } | null> {
  if (!isDirectoryPickerSupported()) {
    throw new Error(
      'Folder access requires Chrome or Edge (File System Access API is unavailable in this browser).'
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
        'Folder access is blocked inside this embedded preview. Open the app in its own tab (Chrome/Edge) to link a local folder.'
      );
    }
    throw new Error(err instanceof Error ? err.message : 'Unable to open folder.');
  }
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
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) throw new Error('Invalid file path.');
  let dir = rootHandle;
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await dir.getDirectoryHandle(segments[i]);
  }
  const fileHandle = await dir.getFileHandle(segments[segments.length - 1]);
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
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) throw new Error('Invalid file path.');
  let dir = rootHandle;
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await dir.getDirectoryHandle(segments[i], { create: true });
  }
  const fileName = segments[segments.length - 1];
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
  if (content instanceof Blob) return content.size;
  return new TextEncoder().encode(content).byteLength;
}
