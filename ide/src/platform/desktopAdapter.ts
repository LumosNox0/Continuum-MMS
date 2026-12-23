import { invoke } from '@tauri-apps/api/core';
import { PlatformRuntime, SaveFilePayload, SaveFileResult } from './types';
import { toBlob, webHostRuntime } from './webAdapter';

/**
 * Tauri desktop implementation of PlatformRuntime. The WebView2 window supports the
 * same storage, clipboard, and visibility APIs as a browser, so only file saving
 * differs: it opens a native Save dialog (see `src-tauri/src/save.rs`).
 */
export const desktopRuntime: PlatformRuntime = {
  ...webHostRuntime,
  kind: 'desktop',

  files: {
    ...webHostRuntime.files,

    async saveFile(payload: SaveFilePayload): Promise<SaveFileResult> {
      const blob = toBlob(payload.content, payload.mime);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const savedAs = await invoke<string | null>('save_file', bytes, {
        headers: { 'x-filename': encodeURIComponent(payload.filename) },
      });
      if (savedAs === null) {
        throw new DOMException('Save cancelled.', 'AbortError');
      }
      return { saved: true, filename: savedAs, byteSize: blob.size };
    },
  },
};
