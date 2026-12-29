import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Sparkles, X } from 'lucide-react';
import { ExportJob, ExportJobStatus, exportJobStore, formatByteSize } from '../engine/exportJobs';

function statusLabel(job: ExportJob): string {
  switch (job.status) {
    case 'preparing': return 'Preparing';
    case 'rendering': return 'Rendering';
    case 'postprocessing': return 'Post-processing';
    case 'encoding': return 'Encoding';
    case 'saving': return 'Saving';
    case 'done': return 'Saved';
    case 'cancelled': return 'Cancelled';
    case 'error': return 'Failed';
  }
}

const STAGE_ORDER: Array<{ key: ExportJobStatus; label: string }> = [
  { key: 'rendering', label: 'Render' },
  { key: 'postprocessing', label: 'Post' },
  { key: 'encoding', label: 'Encode' },
  { key: 'saving', label: 'Save' },
];

function stageIndex(status: ExportJobStatus): number {
  return STAGE_ORDER.findIndex((s) => s.key === status);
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
          job.status === 'postprocessing' ||
          job.status === 'encoding' ||
          job.status === 'saving';
        const pct = Math.max(0, Math.min(100, Math.round(job.progress)));
        const label = statusLabel(job);
        const showDetail =
          isActive &&
          Boolean(job.detail) &&
          job.detail!.trim().toLowerCase() !== label.toLowerCase();
        const activeIdx = stageIndex(job.status);

        return (
          <div
            key={job.id}
            className="pointer-events-auto rounded-lg border shadow-xl px-3.5 py-2.5 transition-all"
            style={{
              backgroundColor: 'var(--bg-panel)',
              borderColor:
                job.status === 'error'
                  ? 'var(--status-danger)'
                  : job.status === 'done'
                  ? 'var(--status-success)'
                  : 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                {job.status === 'done' ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                ) : job.status === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-[var(--status-danger)] shrink-0 mt-0.5" />
                ) : job.status === 'postprocessing' ? (
                  <Sparkles
                    className="w-4 h-4 animate-pulse shrink-0 mt-0.5"
                    style={{ color: 'var(--accent-primary)' }}
                  />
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
                    className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono-code tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>{job.format}</span>
                    <span>·</span>
                    <span
                      style={{
                        color:
                          job.status === 'rendering' || job.status === 'postprocessing'
                            ? 'var(--text-primary)'
                            : undefined,
                      }}
                    >
                      {label}
                    </span>
                    {showDetail && (
                      <>
                        <span>·</span>
                        <span className="truncate max-w-[140px]" title={job.detail}>
                          {job.detail}
                        </span>
                      </>
                    )}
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
              <div className="mt-2 space-y-1.5">
                <div
                  className="h-1.5 w-full rounded-full overflow-hidden"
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
                {activeIdx >= 0 && (
                  <div
                    className="flex items-center justify-between text-[10px] font-mono-code"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {STAGE_ORDER.map((stage, idx) => {
                      const isCurrent = idx === activeIdx;
                      const isPast = idx < activeIdx;
                      return (
                        <span
                          key={stage.key}
                          className={isCurrent ? 'font-medium' : undefined}
                          style={{
                            color: isCurrent
                              ? 'var(--accent-primary)'
                              : isPast
                              ? 'var(--text-secondary)'
                              : 'var(--text-muted)',
                            opacity: isCurrent ? 1 : isPast ? 0.85 : 0.45,
                          }}
                        >
                          {stage.label}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {job.status === 'error' && job.error && (
              <div className="mt-1.5 max-h-24 overflow-y-auto break-words text-[11px] text-[var(--status-danger)] leading-snug">
                {job.error}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
