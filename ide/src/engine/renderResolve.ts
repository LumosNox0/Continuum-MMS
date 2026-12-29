import type { FbmslProgram, FbmslRenderFormat } from '../../../languages/core/types';
import {
  describeDeclarativeRenderSpec,
  hasDeclarativeRenderSpec,
} from '../../../languages/core/renderSpec';
import {
  DEFAULT_RENDER_EXPORT_SETTINGS,
  type ExportFormatId,
  type RenderExportSettings,
} from './mediaExport';
import {
  createAudioVisualDefaultsFromPreview,
  dispTokensToAudioVisuals,
} from './audioVideoVisuals';

export { describeDeclarativeRenderSpec, hasDeclarativeRenderSpec };

function mapRenderFormatToExportFormat(
  fmt: FbmslRenderFormat | undefined,
  mode: FbmslProgram['render']['mode']
): ExportFormatId {
  if (fmt && fmt !== 'canvas') {
    return fmt as ExportFormatId;
  }
  if (mode === 'audio') return 'wav';
  if (mode === 'curve') return 'svg';
  if (mode === 'av') return 'mp4';
  return 'png';
}

/**
 * Resolves the effective ExportFormatId when the user clicks the plain `Render` button.
 */
export function resolveDeclarativeExportFormat(program: FbmslProgram): ExportFormatId {
  return mapRenderFormatToExportFormat(
    program.render.formatExplicit ? program.render.format : undefined,
    program.render.mode
  );
}

/**
 * Resolves `RenderExportSettings` by layering a program's declarative `render` / `@render`
 * block over base studio defaults. Used both by the plain one-click `Render` button and
 * to seed the Export menu (where the user can override any field).
 */
export function resolveRenderSettingsFromProgram(
  program: FbmslProgram | null | undefined,
  base: RenderExportSettings = DEFAULT_RENDER_EXPORT_SETTINGS,
  opts?: { showSpectrumFallback?: boolean; defaultFilenameBase?: string }
): RenderExportSettings {
  if (!program) {
    return {
      ...base,
      audioVideoVisuals: { ...base.audioVideoVisuals },
    };
  }
  const r = program.render;
  const id = program.init.identity;
  const next: RenderExportSettings = {
    ...base,
    audioVideoVisuals: { ...base.audioVideoVisuals },
  };

  if (r.filename && r.filename.trim().length > 0) {
    next.filenameBase = r.filename.trim().replace(/\.[a-z0-9]{1,8}$/i, '');
  } else if (opts?.defaultFilenameBase) {
    next.filenameBase = opts.defaultFilenameBase;
  }

  if (r.codec) {
    next.videoCodec = r.codec;
  }

  if (r.quality !== undefined) {
    if (typeof r.quality === 'string') {
      const qMap = { standard: 'balanced', high: 'high', ultra: 'master' } as const;
      next.quality = qMap[r.quality];
    } else if (Number.isFinite(r.quality)) {
      const q = r.quality > 1 ? r.quality / 100 : r.quality;
      next.imageQuality = Math.max(0.5, Math.min(1.0, q));
    }
  }

  if (r.mp3Bitrate !== undefined) {
    const allowed = [128, 192, 256, 320] as const;
    next.mp3Bitrate = allowed.reduce((best, cur) =>
      Math.abs(cur - r.mp3Bitrate!) < Math.abs(best - r.mp3Bitrate!) ? cur : best
    );
  }

  if (r.supersample === 1 || r.supersample === 2 || r.supersample === 4) {
    next.supersample = r.supersample;
  }

  if (r.scaleFilter) {
    next.scaleFilter = r.scaleFilter === 'pixelated' ? 'pixelated' : 'high';
  }

  if (r.background) {
    const bgLower = r.background.trim().toLowerCase();
    if (bgLower === 'transparent' || bgLower === 'none' || bgLower === 'clear') {
      next.transparentBg = true;
    } else {
      next.transparentBg = false;
      next.backgroundColor = r.background;
    }
  }

  if (r.includeAudio !== undefined) {
    next.includeAudio = r.includeAudio;
  }

  if (r.postMode) {
    const pMap = { inline: 'inline', separate: 'after', none: 'off' } as const;
    next.postProcessMode = pMap[r.postMode];
  }

  if (r.applyAudioPost !== undefined) {
    next.applyAudioPost = r.applyAudioPost;
  }

  if (r.rangeStart !== undefined) {
    next.rangeStart = r.rangeStart;
  }

  if (r.rangeEnd !== undefined) {
    next.rangeEnd = r.rangeEnd;
  }

  if (r.hardwareAcceleration) {
    next.hardwareAcceleration = r.hardwareAcceleration;
  }

  if (r.spriteFrames !== undefined) {
    next.spriteFrames = r.spriteFrames;
  }

  if (id.sampleRate === 22050 || id.sampleRate === 44100 || id.sampleRate === 48000) {
    next.audioSampleRate = id.sampleRate;
  }

  if (id.fps > 0) {
    next.fps = id.fps;
  }

  if (Number.isFinite(r.exposure) && r.exposure > 0) {
    next.exposure = Math.max(0.25, Math.min(4.0, r.exposure));
  }

  if (Number.isFinite(r.gamma) && r.gamma > 0) {
    next.gamma = Math.max(0.5, Math.min(2.5, r.gamma));
  }

  if (r.disp && r.disp.length > 0) {
    next.audioVideoVisuals = dispTokensToAudioVisuals(r.disp, base.audioVideoVisuals);
  } else if (opts?.showSpectrumFallback !== undefined) {
    next.audioVideoVisuals = createAudioVisualDefaultsFromPreview(opts.showSpectrumFallback);
  }

  return next;
}
