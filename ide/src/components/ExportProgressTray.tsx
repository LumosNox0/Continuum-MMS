import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, X } from 'lucide-react';
import { ExportJob, exportJobStore, formatByteSize } from '../engine/exportJobs';

function statusLabel(job: ExportJob): string {
  switch (job.status) {
    case 'preparing': return 'Preparing';
    case 'rendering': return 'Rendering on GPU';
    case 'encoding': return 'Encoding';
    case 'saving': return 'Saving file';
    case 'done': return 'Saved';
    case 'cancelled': return 'Cancelled';
    case 'error': return 'Failed';
  }
}

export const ExportProgressTray: React.FC = () => {
  const [jobs, setJobs] = useState<ExportJob[]>([]);

  useEffect(() => {
    return exportJobStore.subscribe(setJobs);
  }, []);

  if (jobs.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none"
    >
      {jobs.map((job) => {
        const isActive =
          job.status === 'preparing' ||
          job.status === 'rendering' ||
          job.status === 'encoding' ||
          job.status === 'saving';
        const pct = Math.max(0, Math.min(100, Math.round(job.progress)));

        return (
          <div
            key={job.id}
            className="pointer-events-auto rounded-lg border shadow-xl px-3.5 py-2.5 transition-all"
            style={{
              backgroundColor: 'var(--bg-panel)',
              borderColor:
                job.status === 'error'
                  ? '#f43f5e'
                  : job.status === 'done'
                  ? '#10b981'
                  : 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                {job.status === 'done' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0 mt-0.5" />
                ) : job.status === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0 mt-0.5" />
                ) : isActive ? (
                  <Loader2
                    className="w-4 h-4 animate-spin shrink-0 mt-0.5"
                    style={{ color: 'var(--accent-primary)' }}
                  />
                ) : (
                  <Download className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--text-muted)' }} />
                )}

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium truncate">
                    <span className="truncate">{job.filename}</span>
                  </div>
                  <div
                    className="flex items-center gap-2 text-[11px] font-mono-code tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>{job.format}</span>
                    <span>·</span>
                    <span>{statusLabel(job)}</span>
                    {job.byteSize !== undefined && job.status === 'done' && (
                      <>
                        <span>·</span>
                        <span>{formatByteSize(job.byteSize)}</span>
                      </>
                    )}
                    {isActive && pct > 0 && (
                      <>
                        <span>·</span>
                        <span>{pct}%</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {isActive && job.cancellable && (
                  <button
                    type="button"
                    onClick={() => exportJobStore.cancel(job.id)}
                    className="px-1.5 py-0.5 rounded text-[10px] font-medium border hover:opacity-100 opacity-80 cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => exportJobStore.dismiss(job.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded opacity-60 hover:opacity-100 cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {isActive && (
              <div
                className="mt-2 h-1.5 w-full rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--bg-surface)' }}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${Math.max(4, pct)}%`,
                    backgroundColor: 'var(--accent-primary)',
                  }}
                />
              </div>
            )}

            {job.status === 'error' && job.error && (
              <div className="mt-1.5 text-[11px] text-[#f43f5e] leading-snug">
                {job.error}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
