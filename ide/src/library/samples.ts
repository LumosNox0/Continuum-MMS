import { FbmslVariant } from '@languages/core/types';
import { SAMPLE_MANIFEST } from './sampleManifest';

export type SampleCategory = 'curves' | 'images' | 'videos' | 'sounds';

export interface SampleCategoryMeta {
  id: SampleCategory;
  label: string;
}

export const SAMPLE_CATEGORIES: SampleCategoryMeta[] = [
  { id: 'curves', label: 'Curves' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
  { id: 'sounds', label: 'Sounds' },
];

export interface SampleEntry {
  id: string;
  uri: string;
  name: string;
  filename: string;
  category: SampleCategory;
  format: string;
  mimeType: string;
  /** Accessible URL: `/samples/...` for project files or `blob:...` for user-imported files */
  url: string;
  /** Exact file size in bytes */
  sizeBytes: number;
  description: string;
  metadata: string;
  isBuiltIn: boolean;
  details: Record<string, unknown>;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export class SampleFileRegistry {
  private readonly files = new Map<string, SampleEntry>();

  register(entry: SampleEntry): void {
    this.files.set(entry.uri, entry);
  }

  getByUri(uri: string): SampleEntry | undefined {
    return this.files.get(uri);
  }

  list(): SampleEntry[] {
    return Array.from(this.files.values());
  }

  listByCategory(cat: SampleCategory): SampleEntry[] {
    return this.list().filter((s) => s.category === cat);
  }

  search(query: string): SampleEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.list();
    return this.list().filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.filename.toLowerCase().includes(q) ||
        s.format.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }

  formatInsertion(entry: SampleEntry, variant: FbmslVariant): string {
    const safeName = entry.id.replace(/[^a-zA-Z0-9_]/g, '_');
    return variant === 'msls'
      ? `${safeName} = "${entry.uri}";`
      : `load ${safeName}="${entry.uri}"`;
  }
}

export const defaultSampleLibrary = new SampleFileRegistry();

for (const item of SAMPLE_MANIFEST.files) {
  defaultSampleLibrary.register({
    id: item.id,
    uri: item.uri,
    name: item.name,
    filename: item.filename,
    category: item.category as SampleCategory,
    format: item.format,
    mimeType: item.mimeType,
    url: item.publicUrl,
    sizeBytes: item.sizeBytes,
    description: item.description,
    metadata: item.metadata,
    isBuiltIn: true,
    details: { ...item.details },
  });
}

/**
 * Registers a user-imported local file into the same unified Sample Files library.
 * Uses a logical `sample:user/...` URI instead of exposing filesystem paths.
 */
export function registerUploadedSample(file: File): SampleEntry | null {
  const mime = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  let category: SampleCategory | null = null;
  if (ext === 'svg' || ext === 'csv' || ext === 'json' || mime === 'image/svg+xml' || mime === 'text/csv') {
    category = 'curves';
  } else if (mime.startsWith('image/')) {
    category = 'images';
  } else if (mime.startsWith('video/')) {
    category = 'videos';
  } else if (mime.startsWith('audio/')) {
    category = 'sounds';
  }
  if (!category) return null;

  const baseId = file.name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const id = baseId || 'imported_file';
  const uri = `sample:user/${id}_${Date.now().toString(36)}.${ext || 'bin'}`;
  const fmt = (ext || mime.split('/')[1] || 'FILE').toUpperCase();

  const entry: SampleEntry = {
    id,
    uri,
    name: file.name,
    filename: file.name,
    category,
    format: fmt,
    mimeType: file.type || 'application/octet-stream',
    url: URL.createObjectURL(file),
    sizeBytes: file.size,
    description: `Imported local ${fmt} file.`,
    metadata: `${fmt} · ${formatFileSize(file.size)}`,
    isBuiltIn: false,
    details: { imported: true },
  };

  defaultSampleLibrary.register(entry);
  return entry;
}
