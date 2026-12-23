import {
  LanguagePackModule,
  LanguagePackRegistry,
  PackLoadStatus,
  RuntimeCapabilities,
  RuntimePackDescriptor,
  createDefaultLanguagePackRegistry,
} from '@languages/core/packRegistry';
import { FbmslVariant } from '@languages/core/types';

export interface RuntimeBootstrapResult {
  registry: LanguagePackRegistry;
  capabilities: RuntimeCapabilities;
  packStatus: Record<FbmslVariant, PackLoadStatus>;
}

const PACK_IDS: FbmslVariant[] = ['msls', 'mslc'];

async function loadLocalFallbackPack(id: FbmslVariant): Promise<LanguagePackModule> {
  if (id === 'msls') {
    const mod = await import('@languages/msls/pack');
    return mod.mslsLanguagePack ?? mod.default;
  }
  const mod = await import('@languages/mslc/pack');
  return mod.mslcLanguagePack ?? mod.default;
}

/**
 * Detects installed language packs and optional sample media at runtime.
 * - In the Tauri desktop app, `src-tauri/src/host.rs` serves `/__runtime/packs.json`
 *   reflecting exactly which WiX features (MSLS, MSLC, Samples) exist on disk.
 * - In Vite dev or standalone web builds where `/__runtime/packs.json` is absent,
 *   both local language packs load dynamically from `languages/`.
 */
export async function loadRuntimeCapabilities(): Promise<RuntimeBootstrapResult> {
  const registry = createDefaultLanguagePackRegistry();
  const packStatus: Record<FbmslVariant, PackLoadStatus> = {
    msls: 'loading',
    mslc: 'loading',
  };

  let hostedPayload: RuntimeCapabilities | null = null;
  try {
    const res = await fetch('/__runtime/packs.json', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      hostedPayload = (await res.json()) as RuntimeCapabilities;
    }
  } catch {
    hostedPayload = null;
  }

  if (hostedPayload) {
    const resolvedPacks: Record<FbmslVariant, RuntimePackDescriptor> = {
      msls: hostedPayload.packs.msls ?? { id: 'msls', installed: false },
      mslc: hostedPayload.packs.mslc ?? { id: 'mslc', installed: false },
    };

    await Promise.all(
      PACK_IDS.map(async (id) => {
        const desc = resolvedPacks[id];
        if (!desc.installed || !desc.moduleUrl) {
          packStatus[id] = 'missing';
          return;
        }
        try {
          const mod = (await import(/* @vite-ignore */ desc.moduleUrl)) as {
            default?: LanguagePackModule;
            mslsLanguagePack?: LanguagePackModule;
            mslcLanguagePack?: LanguagePackModule;
          };
          const pack =
            mod.default ??
            (id === 'msls' ? mod.mslsLanguagePack : mod.mslcLanguagePack);
          if (!pack || typeof pack.parse !== 'function') {
            throw new Error(`Invalid ${id.toUpperCase()} pack module export.`);
          }
          registry.register(pack);
          resolvedPacks[id] = { ...desc, manifest: pack.manifest };
          packStatus[id] = 'installed';
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          resolvedPacks[id] = { ...desc, installed: false, error: message };
          packStatus[id] = 'error';
        }
      })
    );

    return {
      registry,
      packStatus,
      capabilities: {
        mode: hostedPayload.mode ?? 'desktop-hosted',
        packs: resolvedPacks,
        samplesAvailable: Boolean(hostedPayload.samplesAvailable),
      },
    };
  }

  // Dev / standalone web fallback: load local language packs dynamically.
  const resolvedPacks: Record<FbmslVariant, RuntimePackDescriptor> = {
    msls: { id: 'msls', installed: false },
    mslc: { id: 'mslc', installed: false },
  };

  await Promise.all(
    PACK_IDS.map(async (id) => {
      try {
        const pack = await loadLocalFallbackPack(id);
        registry.register(pack);
        resolvedPacks[id] = { id, installed: true, manifest: pack.manifest };
        packStatus[id] = 'installed';
      } catch (err) {
        resolvedPacks[id] = {
          id,
          installed: false,
          error: err instanceof Error ? err.message : String(err),
        };
        packStatus[id] = 'error';
      }
    })
  );

  // Check whether optional samples are served (gracefully false if omitted).
  let samplesAvailable = true;
  try {
    const sampleProbe = await fetch('/samples/curves/sine-wave.svg', {
      method: 'HEAD',
      cache: 'no-store',
    });
    const ct = sampleProbe.headers.get('content-type') || '';
    samplesAvailable = sampleProbe.ok && !ct.includes('text/html');
  } catch {
    samplesAvailable = false;
  }

  return {
    registry,
    packStatus,
    capabilities: {
      mode: import.meta.env.DEV ? 'dev' : 'web-bundle',
      packs: resolvedPacks,
      samplesAvailable,
    },
  };
}
