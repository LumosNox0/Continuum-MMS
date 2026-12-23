import { PlatformRuntime, SaveFilePayload, SaveFileResult } from './types';

function toBlob(content: Blob | string, mime?: string): Blob {
  if (content instanceof Blob) return content;
  return new Blob([content], { type: mime ?? 'text/plain;charset=utf-8' });
}

/**
 * Isolated web-host runtime implementation of PlatformRuntime.
 * Replace this module when packaging Continuum-MMS inside a native desktop host
 * (e.g., Tauri/Rust filesystem & config APIs).
 */
export const webHostRuntime: PlatformRuntime = {
  kind: 'web-host',

  preferences: {
    read<T>(key: string, fallback: T): T {
      if (typeof window === 'undefined') return fallback;
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return fallback;
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    write<T>(key: string, value: T): void {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Ignore storage quota errors
      }
    },
  },

  files: {
    async saveFile(payload: SaveFilePayload): Promise<SaveFileResult> {
      const blob = toBlob(payload.content, payload.mime);
      if (typeof document !== 'undefined') {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = payload.filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1200);
      }
      return {
        saved: true,
        filename: payload.filename,
        byteSize: blob.size,
      };
    },

    async copyText(text: string): Promise<boolean> {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(text);
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
  },

  lifecycle: {
    isHidden(): boolean {
      return typeof document !== 'undefined' ? document.hidden : false;
    },
    onVisibilityChange(cb: (hidden: boolean) => void): () => void {
      if (typeof document === 'undefined') return () => {};
      const handler = () => cb(document.hidden);
      document.addEventListener('visibilitychange', handler);
      return () => document.removeEventListener('visibilitychange', handler);
    },
  },
};
