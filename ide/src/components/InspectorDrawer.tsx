import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Download } from 'lucide-react';
import { FbmslMediaKind, FbmslProgram, OptimizationStats } from '@languages/core/types';
import { VerifierReport } from '@languages/core/verifier';
import { AudioMetrics, CurveMetrics, FieldMetrics } from '../engine/mediaAnalysis';
import { getResolvedCssVar } from '../platform/preferences';

type InspectorTab = 'analysis' | 'structure' | 'operations' | 'verifier' | 'glsl';

interface InspectorDrawerProps {
  domain: FbmslMediaKind;
  program: FbmslProgram | null;
  optimization?: OptimizationStats | null;
  verifier?: VerifierReport | null;
  fieldMetrics: FieldMetrics | null;
  audioMetrics: AudioMetrics | null;
  curveMetrics: CurveMetrics | null;
  glslSource?: string | null;
  onDownloadGlsl?: () => void;
  defaultOpen?: boolean;
  themeKey?: string;
  onAnalysisActiveChange?: (active: boolean) => void;
}

function readVar(name: string, fallback: string): string {
  return getResolvedCssVar(name, fallback);
}

const HistogramCanvas: React.FC<{ metrics: FieldMetrics; themeKey?: string }> = ({
  metrics,
  themeKey,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const w = c.width;
    const h = c.height;
    ctx.fillStyle = readVar('--canvas-bg', '#090d14');
    ctx.fillRect(0, 0, w, h);

    let max = 1;
    for (let i = 0; i < 64; i++) {
      if (metrics.histR[i] > max) max = metrics.histR[i];
      if (metrics.histG[i] > max) max = metrics.histG[i];
      if (metrics.histB[i] > max) max = metrics.histB[i];
    }

    const drawSeries = (arr: Uint32Array, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const x = (i / 63) * w;
        const y = h - 4 - (arr[i] / max) * (h - 10);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawSeries(metrics.histR, 'rgba(244, 63, 94, 0.85)');
    drawSeries(metrics.histG, 'rgba(16, 185, 129, 0.85)');
    drawSeries(metrics.histB, 'rgba(59, 130, 246, 0.9)');
  }, [metrics, themeKey]);

  return (
    <canvas
      ref={ref}
      width={320}
      height={80}
      className="w-full h-[80px] rounded border"
      style={{ borderColor: 'var(--border-subtle)' }}
    />
  );
};

const SpectrumCanvas: React.FC<{ metrics: AudioMetrics; themeKey?: string }> = ({
  metrics,
  themeKey,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const w = c.width;
    const h = c.height;
    ctx.fillStyle = readVar('--canvas-bg', '#090d14');
    ctx.fillRect(0, 0, w, h);

    const accent = readVar('--accent-primary', '#2f81f7');
    const accentHover = readVar('--accent-hover', '#79c0ff');
    const bins = metrics.spectrum.length;
    const barW = w / bins;
    for (let i = 0; i < bins; i++) {
      const mag = metrics.spectrum[i];
      const bh = Math.max(1, mag * (h - 8));
      ctx.fillStyle = mag > 0.7 ? accentHover : accent;
      ctx.fillRect(i * barW, h - bh, Math.max(1, barW - 0.5), bh);
    }
  }, [metrics, themeKey]);

  return (
    <canvas
      ref={ref}
      width={320}
      height={80}
      className="w-full h-[80px] rounded border"
      style={{ borderColor: 'var(--border-subtle)' }}
    />
  );
};

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  domain,
  program,
  optimization,
  verifier = null,
  fieldMetrics,
  audioMetrics,
  curveMetrics,
  glslSource = null,
  onDownloadGlsl,
  defaultOpen = false,
  themeKey,
  onAnalysisActiveChange,
}) => {
  const [open, setOpen] = useState<boolean>(defaultOpen);
  const [tab, setTab] = useState<InspectorTab>('analysis');
  const [glslCopied, setGlslCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    onAnalysisActiveChange?.(open && tab === 'analysis');
  }, [open, tab, onAnalysisActiveChange]);

  const handleCopyGlsl = async () => {
    if (!glslSource) return;
    try {
      await navigator.clipboard.writeText(glslSource);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = glslSource;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore
      }
    }
    setGlslCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setGlslCopied(false), 1400);
  };

  return (
    <div
      className="flex flex-col border-t shrink-0"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="flex items-center justify-between px-3 h-9 shrink-0"
        style={{ borderBottom: open ? '1px solid var(--border-subtle)' : 'none' }}
      >
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          {open ? (
            <ChevronDown className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          )}
          <span>Inspector</span>
        </button>

        {open ? (
          <div className="flex items-center gap-1">
            {(['analysis', 'structure', 'operations', 'verifier', 'glsl'] as InspectorTab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className="px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: tab === t ? 'var(--bg-elevated)' : 'transparent',
                  color: tab === t ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t === 'analysis'
                  ? 'Analysis'
                  : t === 'structure'
                  ? 'Structure'
                  : t === 'operations'
                  ? 'Graph'
                  : t === 'verifier'
                  ? `Verifier${verifier && verifier.findings.length > 0 ? ` (${verifier.findings.length})` : ''}`
                  : 'GLSL'}
              </button>
            ))}
          </div>
        ) : (
          <span className="font-mono-code text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {program ? `${program.init.identity.colorSpace} · ${program.process.operations.length} ops` : 'Collapsed'}
          </span>
        )}
      </div>

      {open && (
        <div className="max-h-72 overflow-auto p-3">
          {tab === 'analysis' && (
            <div className="space-y-3">
              {(domain === 'visual' || domain === 'av') && fieldMetrics && (
                <>
                  {domain === 'av' && (
                    <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Visual Field
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Luminance</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {(fieldMetrics.meanLuminance * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Contrast (SD)</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {fieldMetrics.contrastStd.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Entropy</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {fieldMetrics.entropyBits.toFixed(2)} bits
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Mean R</div>
                      <div className="font-mono-code text-[var(--status-danger)] tabular-nums">
                        {fieldMetrics.meanR.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Mean G</div>
                      <div className="font-mono-code text-[var(--status-success)] tabular-nums">
                        {fieldMetrics.meanG.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Mean B</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                        {fieldMetrics.meanB.toFixed(3)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      RGB Distribution Histogram
                    </div>
                    <HistogramCanvas metrics={fieldMetrics} themeKey={themeKey} />
                  </div>
                </>
              )}

              {(domain === 'audio' || domain === 'av') && audioMetrics && (
                <>
                  {domain === 'av' && (
                    <div
                      className="text-[11px] font-medium pt-2 border-t"
                      style={{ color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }}
                    >
                      Audio Signal
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Peak Amp</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {audioMetrics.peak.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>RMS Level</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {audioMetrics.rmsDb.toFixed(1)} dBFS
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Fundamental</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {audioMetrics.estimatedFreqHz.toFixed(1)} Hz
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Centroid</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {audioMetrics.spectralCentroidHz.toFixed(0)} Hz
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Crest Factor</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {audioMetrics.crestFactor.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Zero Crossings</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {audioMetrics.zeroCrossingRate.toFixed(0)} /s
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      FFT Magnitude Spectrum (2048-pt Hann)
                    </div>
                    <SpectrumCanvas metrics={audioMetrics} themeKey={themeKey} />
                  </div>
                </>
              )}

              {domain === 'curve' && curveMetrics && (
                <div className="grid grid-cols-3 gap-x-4 gap-y-2.5 text-xs">
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Arc Length</div>
                    <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {curveMetrics.arcLength.toFixed(3)}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Samples</div>
                    <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {curveMetrics.sampleCount}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Topology</div>
                    <div className="font-mono-code" style={{ color: 'var(--text-primary)' }}>
                      {curveMetrics.isClosed ? 'Closed' : 'Open'}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>X Bounds</div>
                    <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      [{curveMetrics.minX.toFixed(2)}, {curveMetrics.maxX.toFixed(2)}]
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Y Bounds</div>
                    <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      [{curveMetrics.minY.toFixed(2)}, {curveMetrics.maxY.toFixed(2)}]
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Peak Curvature</div>
                    <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {curveMetrics.peakCurvature.toFixed(2)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'structure' && (
            <div className="space-y-3 text-xs">
              {!program ? (
                <div style={{ color: 'var(--text-muted)' }}>
                  No FBMSL structure available due to parse errors.
                </div>
              ) : (
                <>
                  <div
                    className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-2 border-b"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Init Mode</div>
                      <div className="font-mono-code" style={{ color: 'var(--text-primary)' }}>
                        {program.init.present ? 'Explicit' : 'Implicit RGB'}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Colour Space</div>
                      <div className="font-mono-code" style={{ color: 'var(--syntax-type)' }}>
                        {program.init.identity.colorSpace}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Resolution</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {program.init.identity.width}x{program.init.identity.height}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>FPS / Offsets</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {program.init.identity.fps} · ({program.init.identity.xOffset}, {program.init.identity.yOffset})
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1" style={{ color: 'var(--text-muted)' }}>
                      Channel Bindings (Canonical → Variable)
                    </div>
                    <div className="flex flex-wrap gap-3 font-mono-code text-[12px]">
                      {program.init.channels.map((ch) => (
                        <span key={ch.slot} style={{ color: 'var(--text-secondary)' }}>
                          {ch.canonicalName} →{' '}
                          <span style={{ color: ch.isCustomName ? 'var(--syntax-builtin)' : 'var(--syntax-keyword)' }}>
                            {ch.variableName}
                          </span>
                          {ch.isCustomName ? ' (custom)' : ''}
                        </span>
                      ))}
                    </div>
                  </div>

                  {program.process.functions.length > 0 && (
                    <div>
                      <div className="mb-1" style={{ color: 'var(--text-muted)' }}>
                        Functions & Scope
                      </div>
                      <div className="space-y-1 font-mono-code text-[12px]">
                        {program.process.functions.map((fn, i) => (
                          <div key={i} className="flex items-center justify-between" style={{ color: 'var(--text-secondary)' }}>
                            <span>
                              {fn.name}({fn.params.join(', ')})
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {fn.scope === 'block' ? 'hoisted block' : `inline #${fn.orderIndex}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {optimization && (
                    <div
                      className="pt-2 border-t space-y-1.5"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between">
                        <span style={{ color: 'var(--text-muted)' }}>Optimizer</span>
                        <span
                          className="font-mono-code text-[11px] tabular-nums"
                          style={{ color: 'var(--syntax-builtin)' }}
                        >
                          {optimization.beforeNodes} → {optimization.afterNodes} nodes
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-x-3 gap-y-1.5 font-mono-code text-[11px] tabular-nums">
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Folded</div>
                          <div style={{ color: 'var(--text-primary)' }}>
                            {optimization.foldedConstants + optimization.algebraicSimplifications}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>CSE / LICM</div>
                          <div style={{ color: 'var(--text-primary)' }}>
                            {optimization.cseCount} / {optimization.hoistedInvariants}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Dead / Inl</div>
                          <div style={{ color: 'var(--text-primary)' }}>
                            {optimization.eliminatedDeadCode} / {optimization.inlinedCalls}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Ops</div>
                          <div style={{ color: 'var(--text-primary)' }}>
                            {optimization.beforeOps} → {optimization.afterOps}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Static</div>
                          <div style={{ color: 'var(--text-primary)' }}>
                            {optimization.staticBindings}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Uniform</div>
                          <div style={{ color: 'var(--text-primary)' }}>
                            {optimization.frameUniformBindings}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'operations' && (
            <div>
              {!program ? (
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  No operations available due to parse errors.
                </div>
              ) : (
                <table className="w-full text-left border-collapse font-mono-code text-[11px]">
                  <thead>
                    <tr className="border-b" style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}>
                      <th className="py-1 pr-2 font-medium w-8">#</th>
                      <th className="py-1 pr-3 font-medium">Target</th>
                      <th className="py-1 pr-3 font-medium">Dependencies</th>
                      <th className="py-1 font-medium text-right">Strategy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {program.process.operations.map((op) => (
                      <tr key={op.orderIndex} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="py-1 pr-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {op.orderIndex}
                        </td>
                        <td className="py-1 pr-3" style={{ color: 'var(--syntax-keyword)' }}>
                          {op.target}
                          {op.expr.type === 'compose' ? ` (compose×${op.expr.steps.length})` : ''}
                        </td>
                        <td className="py-1 pr-3" style={{ color: 'var(--text-secondary)' }}>
                          {op.dependencies.join(' · ')}
                        </td>
                        <td className="py-1 text-right" style={{ color: 'var(--syntax-builtin)' }}>
                          {op.executionStrategy}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'verifier' && (
            <div className="space-y-3 text-xs">
              {!verifier ? (
                <div style={{ color: 'var(--text-muted)' }}>
                  No verifier report available due to parse errors.
                </div>
              ) : (
                <>
                  <div
                    className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-2.5 border-b"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Loop Status</div>
                      <div
                        className="font-mono-code capitalize"
                        style={{
                          color:
                            verifier.loopStatus === 'seamless'
                              ? 'var(--status-success)'
                              : verifier.loopStatus === 'non-seamless'
                              ? 'var(--status-warning)'
                              : 'var(--text-primary)',
                        }}
                      >
                        {verifier.loopStatus}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Cost Tier</div>
                      <div
                        className="font-mono-code"
                        style={{
                          color:
                            verifier.costTier === 'Very Heavy'
                              ? 'var(--status-danger)'
                              : verifier.costTier === 'Heavy'
                              ? 'var(--status-warning)'
                              : 'var(--text-primary)',
                        }}
                      >
                        {verifier.costTier}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>ALU / px</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        ~{verifier.estimatedAluOps}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Tex Taps</div>
                      <div className="font-mono-code tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        ~{verifier.estimatedTextureTaps}
                        {verifier.estimatedLoopMaxIters > 0 && (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {' '}· {verifier.estimatedLoopMaxIters} it
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {verifier.findings.length === 0 ? (
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Clean pass — no NaN/domain risks or optimization hints detected.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {verifier.findings.map((f, idx) => (
                        <div
                          key={`${f.code}-${idx}`}
                          className="pl-2.5 border-l-2 space-y-0.5"
                          style={{
                            borderColor: f.severity === 'warning' ? 'var(--status-warning)' : 'var(--accent-primary)',
                          }}
                        >
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span
                              className="font-mono-code text-[10px] font-medium"
                              style={{
                                color: f.severity === 'warning' ? 'var(--status-warning)' : 'var(--accent-primary)',
                              }}
                            >
                              {f.code}
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                              {f.message}
                            </span>
                          </div>
                          {f.suggestion && (
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {f.suggestion}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'glsl' && (
            <div className="space-y-2">
              {!glslSource ? (
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  No compiled GLSL ES 3.00 fragment shader for this program (audio-only, curve-only, or compile error).
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Compiled GLSL ES 3.00 fragment shader
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyGlsl()}
                        className="flex items-center gap-1 h-6 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                        style={{
                          backgroundColor: glslCopied ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          borderColor: glslCopied ? 'var(--accent-primary)' : 'var(--border-strong)',
                          color: glslCopied ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {glslCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {glslCopied ? 'Copied' : 'Copy'}
                      </button>
                      {onDownloadGlsl && (
                        <button
                          type="button"
                          onClick={onDownloadGlsl}
                          className="flex items-center gap-1 h-6 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Download className="w-3 h-3" />
                          .frag
                        </button>
                      )}
                    </div>
                  </div>
                  <pre
                    className="font-mono-code text-[11px] leading-[1.55] p-2.5 rounded border overflow-auto max-h-56 select-text"
                    style={{
                      backgroundColor: 'var(--bg-editor)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {glslSource}
                  </pre>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
