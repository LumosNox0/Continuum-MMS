/**
 * Thin platform adapter interfaces keeping Continuum-MMS app-first and decoupled
 * from browser globals. Swap the runtime adapter implementation to target native
 * desktop shells (e.g., Tauri/Rust) or expanded web hosts without modifying UI or
 * language core modules.
 */

export interface SaveFilePayload {
  filename: string;
  content: Blob | string;
  mime?: string;
}

export interface SaveFileResult {
  saved: boolean;
  filename: string;
  byteSize: number;
}

export interface PreferencesAdapter {
  read<T>(key: string, fallback: T): T;
  write<T>(key: string, value: T): void;
}

export interface FileAdapter {
  /** Rejects with an `AbortError` when the user cancels a native Save dialog. */
  saveFile(payload: SaveFilePayload): Promise<SaveFileResult>;
  copyText(text: string): Promise<boolean>;
}

export interface LifecycleAdapter {
  isHidden(): boolean;
  onVisibilityChange(cb: (hidden: boolean) => void): () => void;
}

export interface PlatformRuntime {
  readonly kind: 'web-host' | 'desktop';
  readonly preferences: PreferencesAdapter;
  readonly files: FileAdapter;
  readonly lifecycle: LifecycleAdapter;
}
