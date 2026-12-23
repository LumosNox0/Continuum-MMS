import { isTauri } from '@tauri-apps/api/core';
import { desktopRuntime } from './desktopAdapter';
import { webHostRuntime } from './webAdapter';
import { PlatformRuntime } from './types';

export const platform: PlatformRuntime = isTauri() ? desktopRuntime : webHostRuntime;

export * from './types';
export * from './preferences';
export * from './runtimePacks';
