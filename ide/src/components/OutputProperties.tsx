import React from 'react';
import { classifyPostBlock } from '@languages/core/postProcessor';
import { FbmslMediaKind, FbmslProgram } from '@languages/core/types';
import { SourceRenderConfig } from './MediaViewport';

interface OutputPropertiesProps {
  domain: FbmslMediaKind;
  program: FbmslProgram | null;
  renderConfig: SourceRenderConfig;
  isStatic: boolean;
  backendLabel: string;
  hasAudio?: boolean;
}

export const OutputProperties: React.FC<OutputPropertiesProps> = ({
  domain,
  program,
  renderConfig,
  isStatic,
  backendLabel,
  hasAudio: hasAudioProp = false,
}) => {
  const modeLabel =
    domain === 'av'
      ? 'Audiovisual'
      : domain === 'audio'
      ? 'Audio Signal'
      : domain === 'curve'
      ? isStatic
        ? 'Static Curve'
        : hasAudioProp
        ? 'Parametric Curve + Audio'
        : 'Parametric Curve'
      : isStatic
      ? 'Static Visual'
      : 'Visual Field';

  const hasAudio = domain === 'audio' || domain === 'av' || (domain === 'curve' && hasAudioProp);
  const hasVisual = domain === 'visual' || domain === 'av' || domain === 'curve';

  const lengthLabel =
    renderConfig.lengthMode === 'frames' && renderConfig.frameCount !== null
      ? `${renderConfig.frameCount} frames (${renderConfig.duration.toFixed(2)}s)`
      : `${renderConfig.duration.toFixed(2)}s`;

  const timingLabel = isStatic
    ? 'Static (no t)'
    : domain === 'audio'
    ? lengthLabel
    : `${renderConfig.fps} fps · ${lengthLabel}`;

  const colorSpace = program?.init.identity.colorSpace ?? 'RGB';
  const channels = program?.init.channels.map((c) => c.variableName).join(', ') ?? 'R, G, B';
  const hasOffsets =
    renderConfig.xOffset !== 0 ||
    renderConfig.yOffset !== 0 ||
    renderConfig.timeOffset !== 0 ||
    renderConfig.frameOffset !== 0;
  const offsetText = hasOffsets
    ? `x:${renderConfig.xOffset} y:${renderConfig.yOffset} t:${renderConfig.timeOffset} f:${renderConfig.frameOffset}`
    : '0, 0, 0, 0';

  const gamma = program?.render.gamma ?? 1.0;
  const exposure = program?.render.exposure ?? 1.0;
  const clampOutput = program?.render.clampOutput ?? true;
  const postInfo = program ? classifyPostBlock(program) : null;
  const postSummary =
    postInfo && (postInfo.hasPost || postInfo.maskNames.length > 0)
      ? [
          ...postInfo.stages.map((s) =>
            s.channels.length > 0 ? `${s.name} [${s.channels.join(',')}]` : s.name
          ),
          ...(postInfo.maskNames.length > 0 ? [`masks: ${postInfo.maskNames.join(', ')}`] : []),
        ].join(' · ')
      : null;

  return (
    <div
      className="shrink-0 border-t px-3 py-2.5"
      style={{
        backgroundColor: 'var(--bg-header)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          Output Properties
        </span>
        <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {backendLabel}
        </span>
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-3 gap-x-3 gap-y-2 text-[11px]">
        <div className="min-w-0">
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Type</div>
          <div className="font-mono-code truncate" style={{ color: 'var(--text-primary)' }}>
            {modeLabel}
          </div>
        </div>
        {hasVisual && (
          <div className="min-w-0">
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Resolution</div>
            <div className="font-mono-code tabular-nums truncate" style={{ color: 'var(--text-primary)' }}>
              {renderConfig.width} × {renderConfig.height}
            </div>
          </div>
        )}
        <div className="min-w-0">
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Timing</div>
          <div className="font-mono-code tabular-nums truncate" style={{ color: 'var(--text-primary)' }} title={timingLabel}>
            {timingLabel}
          </div>
        </div>
        {hasVisual && (
          <div className="min-w-0">
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Colour Space</div>
            <div className="font-mono-code truncate" style={{ color: 'var(--syntax-type)' }} title={`${colorSpace} (${channels})`}>
              {colorSpace} ({channels})
            </div>
          </div>
        )}
        {hasAudio && (
          <div className="min-w-0">
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Sample Rate</div>
            <div className="font-mono-code tabular-nums truncate" style={{ color: 'var(--text-primary)' }}>
              {renderConfig.sampleRate.toLocaleString()} Hz
            </div>
          </div>
        )}
        <div className="min-w-0">
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Offsets (x,y,t,f)</div>
          <div className="font-mono-code tabular-nums truncate" style={{ color: 'var(--text-secondary)' }} title={offsetText}>
            {offsetText}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Tone / Clamp</div>
          <div className="font-mono-code tabular-nums truncate" style={{ color: 'var(--text-secondary)' }}>
            γ{gamma.toFixed(1)} · exp {exposure.toFixed(1)} · {clampOutput ? 'clamp' : 'raw'}
          </div>
        </div>
        {postSummary && (
          <div className="min-w-0 col-span-2 xl:col-span-3">
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Post Pipeline</div>
            <div
              className="font-mono-code truncate"
              style={{ color: 'var(--accent-primary)' }}
              title={postSummary}
            >
              {postSummary}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
