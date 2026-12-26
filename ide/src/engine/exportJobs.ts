export type ExportJobStatus =
  | 'preparing'
  | 'rendering'
  | 'postprocessing'
  | 'encoding'
  | 'saving'
  | 'done'
  | 'cancelled'
  | 'error';

export interface ExportJob {
  id: string;
  filename: string;
  format: string;
  status: ExportJobStatus;
  progress: number; // 0..100
  detail?: string;
  byteSize?: number;
  error?: string;
  cancellable: boolean;
  startedAt: number;
  finishedAt?: number;
}

export interface ExportJobHandle {
  id: string;
  signal: AbortSignal;
  update: (patch: Partial<Pick<ExportJob, 'status' | 'progress' | 'filename' | 'format' | 'detail'>>) => void;
  complete: (filename: string, byteSize: number) => void;
  fail: (error: unknown) => void;
  cancel: () => void;
}

type Listener = (jobs: ExportJob[]) => void;

export function formatByteSize(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '';
  const safe = Math.max(0, bytes);
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

class ExportJobStore {
  private jobs: ExportJob[] = [];
  private listeners = new Set<Listener>();
  private controllers = new Map<string, AbortController>();
  private dismissTimers = new Map<string, ReturnType<typeof setTimeout>>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener([...this.jobs]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = [...this.jobs];
    for (const l of this.listeners) l(snap);
  }

  private scheduleAutoDismiss(id: string, delayMs: number): void {
    const existing = this.dismissTimers.get(id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.dismiss(id);
    }, delayMs);
    this.dismissTimers.set(id, timer);
  }

  startJob(opts: { filename: string; format: string; cancellable?: boolean }): ExportJobHandle {
    const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const controller = new AbortController();
    this.controllers.set(id, controller);

    const job: ExportJob = {
      id,
      filename: opts.filename,
      format: opts.format.toUpperCase(),
      status: 'preparing',
      progress: 0,
      cancellable: Boolean(opts.cancellable),
      startedAt: Date.now(),
    };
    this.jobs = [job, ...this.jobs].slice(0, 5);
    this.emit();

    const patchJob = (patch: Partial<ExportJob>) => {
      const normalized = { ...patch };
      if ('progress' in normalized) {
        const p = normalized.progress;
        if (typeof p === 'number' && Number.isFinite(p)) {
          normalized.progress = Math.max(0, Math.min(100, p));
        } else {
          delete normalized.progress;
        }
      }
      this.jobs = this.jobs.map((j) => (j.id === id ? { ...j, ...normalized } : j));
      this.emit();
    };

    const handle: ExportJobHandle = {
      id,
      signal: controller.signal,
      update: (patch) => {
        if (controller.signal.aborted) return;
        patchJob(patch);
      },
      complete: (filename, byteSize) => {
        this.controllers.delete(id);
        patchJob({
          filename,
          byteSize,
          status: 'done',
          progress: 100,
          cancellable: false,
          finishedAt: Date.now(),
        });
        this.scheduleAutoDismiss(id, 4200);
      },
      fail: (err) => {
        this.controllers.delete(id);
        const cancelled = err instanceof Error && err.name === 'AbortError';
        if (controller.signal.aborted || cancelled) {
          patchJob({
            status: 'cancelled',
            cancellable: false,
            finishedAt: Date.now(),
          });
          this.scheduleAutoDismiss(id, 2600);
          return;
        }
        const message = err instanceof Error ? err.message : String(err || 'Export failed.');
        patchJob({
          status: 'error',
          error: message,
          cancellable: false,
          finishedAt: Date.now(),
        });
      },
      cancel: () => {
        this.cancel(id);
      },
    };

    return handle;
  }

  cancel(id: string): void {
    const controller = this.controllers.get(id);
    if (controller) {
      controller.abort();
      this.controllers.delete(id);
    }
    this.jobs = this.jobs.map((j) =>
      j.id === id
        ? { ...j, status: 'cancelled', cancellable: false, finishedAt: Date.now() }
        : j
    );
    this.emit();
    this.scheduleAutoDismiss(id, 2600);
  }

  dismiss(id: string): void {
    const timer = this.dismissTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.dismissTimers.delete(id);
    }
    this.controllers.delete(id);
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.emit();
  }
}

export const exportJobStore = new ExportJobStore();
