export type ThemePresetId =
  | 'midnight'
  | 'obsidian'
  | 'nord'
  | 'studio-light'
  | 'warm-paper';

export type AccentColorId = 'blue' | 'emerald' | 'amber' | 'violet' | 'rose';

export type AppViewMode = 'studio' | 'reference';

export interface WorkspacePreferences {
  theme: ThemePresetId;
  accent: AccentColorId;
  uiFontScale: number; // 0.9 | 1 | 1.08 | 1.15
  editorFontSize: number; // 11..18
  editorTabSize: 2 | 4;
  editorWordWrap: boolean;
  editorLineNumbers: boolean;
  sidebarOpen: boolean;
  viewMode: AppViewMode;
}

export interface ThemePresetMeta {
  id: ThemePresetId;
  label: string;
  isDark: boolean;
  swatches: [string, string, string];
  vars: Record<string, string>;
}

export interface AccentPresetMeta {
  id: AccentColorId;
  label: string;
  primary: string;
  hover: string;
  soft: string;
}

export const PREFERENCES_STORAGE_KEY = 'continuum-mms-prefs-v1';

export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  theme: 'midnight',
  accent: 'blue',
  uiFontScale: 1,
  editorFontSize: 13,
  editorTabSize: 2,
  editorWordWrap: false,
  editorLineNumbers: true,
  sidebarOpen: true,
  viewMode: 'studio',
};

export const THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: 'midnight',
    label: 'Midnight',
    isDark: true,
    swatches: ['#0b0e14', '#10151f', '#1f2837'],
    vars: {
      '--bg-canvas': '#0b0e14',
      '--bg-header': '#0e131c',
      '--bg-panel': '#10151f',
      '--bg-editor': '#0d1117',
      '--bg-viewport': '#090d14',
      '--bg-surface': '#151c28',
      '--bg-elevated': '#1b2433',
      '--border-subtle': '#1f2837',
      '--border-strong': '#2d394e',
      '--text-primary': '#e2e8f0',
      '--text-secondary': '#94a3b8',
      '--text-muted': '#64748b',
      '--scrollbar-thumb': '#232e42',
      '--scrollbar-thumb-hover': '#33435f',
      '--slider-track': '#222c3d',
      '--syntax-keyword': '#79c0ff',
      '--syntax-directive': '#d2a8ff',
      '--syntax-string': '#a5d6ff',
      '--syntax-number': '#f2cc60',
      '--syntax-type': '#ffa657',
      '--syntax-builtin': '#7ee787',
      '--syntax-fn': '#58a6ff',
      '--syntax-comment': '#64748b',
      '--canvas-bg': '#090d14',
      '--canvas-grid': '#162032',
      '--canvas-axis': '#2a3952',
    },
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    isDark: true,
    swatches: ['#08080a', '#111114', '#27272e'],
    vars: {
      '--bg-canvas': '#08080a',
      '--bg-header': '#0d0d10',
      '--bg-panel': '#111114',
      '--bg-editor': '#0a0a0d',
      '--bg-viewport': '#060608',
      '--bg-surface': '#17171c',
      '--bg-elevated': '#202026',
      '--border-subtle': '#232329',
      '--border-strong': '#34343e',
      '--text-primary': '#ececf1',
      '--text-secondary': '#a1a1aa',
      '--text-muted': '#71717a',
      '--scrollbar-thumb': '#2c2c35',
      '--scrollbar-thumb-hover': '#3f3f4b',
      '--slider-track': '#27272e',
      '--syntax-keyword': '#8ab4f8',
      '--syntax-directive': '#d8b4fe',
      '--syntax-string': '#bae6fd',
      '--syntax-number': '#fde047',
      '--syntax-type': '#fdba74',
      '--syntax-builtin': '#86efac',
      '--syntax-fn': '#60a5fa',
      '--syntax-comment': '#71717a',
      '--canvas-bg': '#060608',
      '--canvas-grid': '#18181f',
      '--canvas-axis': '#31313d',
    },
  },
  {
    id: 'nord',
    label: 'Nord',
    isDark: true,
    swatches: ['#242933', '#2e3440', '#434c5e'],
    vars: {
      '--bg-canvas': '#242933',
      '--bg-header': '#292e39',
      '--bg-panel': '#2e3440',
      '--bg-editor': '#272c36',
      '--bg-viewport': '#21262f',
      '--bg-surface': '#343b49',
      '--bg-elevated': '#3b4252',
      '--border-subtle': '#3f4758',
      '--border-strong': '#4c566a',
      '--text-primary': '#eceff4',
      '--text-secondary': '#b8c2d1',
      '--text-muted': '#7d899e',
      '--scrollbar-thumb': '#434c5e',
      '--scrollbar-thumb-hover': '#546076',
      '--slider-track': '#434c5e',
      '--syntax-keyword': '#81a1c1',
      '--syntax-directive': '#b48ead',
      '--syntax-string': '#a3be8c',
      '--syntax-number': '#ebcb8b',
      '--syntax-type': '#d08770',
      '--syntax-builtin': '#8fbcbb',
      '--syntax-fn': '#88c0d0',
      '--syntax-comment': '#7d899e',
      '--canvas-bg': '#21262f',
      '--canvas-grid': '#2e3440',
      '--canvas-axis': '#4c566a',
    },
  },
  {
    id: 'studio-light',
    label: 'Studio Light',
    isDark: false,
    swatches: ['#f4f6f9', '#ffffff', '#d8dee8'],
    vars: {
      '--bg-canvas': '#f4f6f9',
      '--bg-header': '#ffffff',
      '--bg-panel': '#fbfcfd',
      '--bg-editor': '#ffffff',
      '--bg-viewport': '#eef1f6',
      '--bg-surface': '#eff2f7',
      '--bg-elevated': '#e4e9f2',
      '--border-subtle': '#dce2ec',
      '--border-strong': '#c4cedd',
      '--text-primary': '#111827',
      '--text-secondary': '#475569',
      '--text-muted': '#64748b',
      '--scrollbar-thumb': '#cbd5e1',
      '--scrollbar-thumb-hover': '#94a3b8',
      '--slider-track': '#cbd5e1',
      '--syntax-keyword': '#1d4ed8',
      '--syntax-directive': '#7e22ce',
      '--syntax-string': '#0369a1',
      '--syntax-number': '#b45309',
      '--syntax-type': '#c2410c',
      '--syntax-builtin': '#047857',
      '--syntax-fn': '#2563eb',
      '--syntax-comment': '#64748b',
      '--canvas-bg': '#f8fafc',
      '--canvas-grid': '#e2e8f0',
      '--canvas-axis': '#94a3b8',
    },
  },
  {
    id: 'warm-paper',
    label: 'Warm Paper',
    isDark: false,
    swatches: ['#f4efe6', '#faf7f1', '#ddd4c5'],
    vars: {
      '--bg-canvas': '#f2ede3',
      '--bg-header': '#faf6ee',
      '--bg-panel': '#f7f3ea',
      '--bg-editor': '#fdfaf4',
      '--bg-viewport': '#ebe4d8',
      '--bg-surface': '#ece6da',
      '--bg-elevated': '#e2dace',
      '--border-subtle': '#d9d0c0',
      '--border-strong': '#c2b6a1',
      '--text-primary': '#221f1a',
      '--text-secondary': '#575044',
      '--text-muted': '#766d5e',
      '--scrollbar-thumb': '#cdc3b1',
      '--scrollbar-thumb-hover': '#b3a792',
      '--slider-track': '#cfc5b4',
      '--syntax-keyword': '#1e4e8c',
      '--syntax-directive': '#6b3fa0',
      '--syntax-string': '#2b6cb0',
      '--syntax-number': '#9c5700',
      '--syntax-type': '#a8431b',
      '--syntax-builtin': '#1d6f42',
      '--syntax-fn': '#2358a8',
      '--syntax-comment': '#7c7262',
      '--canvas-bg': '#f7f2e8',
      '--canvas-grid': '#e2d9ca',
      '--canvas-axis': '#a89c87',
    },
  },
];

export const ACCENT_PRESETS: AccentPresetMeta[] = [
  { id: 'blue', label: 'Blue', primary: '#2f81f7', hover: '#4991fa', soft: 'rgba(47, 129, 247, 0.16)' },
  { id: 'emerald', label: 'Emerald', primary: '#10b981', hover: '#34d399', soft: 'rgba(16, 185, 129, 0.16)' },
  { id: 'amber', label: 'Amber', primary: '#d97706', hover: '#f59e0b', soft: 'rgba(217, 119, 6, 0.16)' },
  { id: 'violet', label: 'Violet', primary: '#7c3aed', hover: '#8b5cf6', soft: 'rgba(124, 58, 237, 0.16)' },
  { id: 'rose', label: 'Rose', primary: '#e11d48', hover: '#f43f5e', soft: 'rgba(225, 29, 72, 0.16)' },
];

export function getThemePreset(id: ThemePresetId): ThemePresetMeta {
  return THEME_PRESETS.find((t) => t.id === id) ?? THEME_PRESETS[0];
}

export function getAccentPreset(id: AccentColorId): AccentPresetMeta {
  return ACCENT_PRESETS.find((a) => a.id === id) ?? ACCENT_PRESETS[0];
}

export function sanitizePreferences(raw: Partial<WorkspacePreferences> | null | undefined): WorkspacePreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFERENCES };
  const theme = THEME_PRESETS.some((t) => t.id === raw.theme) ? raw.theme! : DEFAULT_PREFERENCES.theme;
  const accent = ACCENT_PRESETS.some((a) => a.id === raw.accent) ? raw.accent! : DEFAULT_PREFERENCES.accent;
  const uiFontScale =
    typeof raw.uiFontScale === 'number' && raw.uiFontScale >= 0.85 && raw.uiFontScale <= 1.25
      ? raw.uiFontScale
      : DEFAULT_PREFERENCES.uiFontScale;
  const editorFontSize =
    typeof raw.editorFontSize === 'number' && raw.editorFontSize >= 10 && raw.editorFontSize <= 20
      ? Math.round(raw.editorFontSize)
      : DEFAULT_PREFERENCES.editorFontSize;
  const editorTabSize: 2 | 4 = raw.editorTabSize === 4 ? 4 : 2;
  return {
    theme,
    accent,
    uiFontScale,
    editorFontSize,
    editorTabSize,
    editorWordWrap: typeof raw.editorWordWrap === 'boolean' ? raw.editorWordWrap : DEFAULT_PREFERENCES.editorWordWrap,
    editorLineNumbers:
      typeof raw.editorLineNumbers === 'boolean' ? raw.editorLineNumbers : DEFAULT_PREFERENCES.editorLineNumbers,
    sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : DEFAULT_PREFERENCES.sidebarOpen,
    viewMode: raw.viewMode === 'reference' ? 'reference' : 'studio',
  };
}

/**
 * Applies selected theme preset, accent palette, and typography scales directly
 * via CSS custom properties + Tailwind v4 `.dark` class toggle (zero inversion hacks).
 */
export function applyWorkspaceTheme(prefs: WorkspacePreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const theme = getThemePreset(prefs.theme);
  const accent = getAccentPreset(prefs.accent);

  root.classList.toggle('dark', theme.isDark);
  root.dataset.theme = theme.id;
  root.dataset.accent = accent.id;

  for (const [k, v] of Object.entries(theme.vars)) {
    root.style.setProperty(k, v);
  }
  root.style.setProperty('--accent-primary', accent.primary);
  root.style.setProperty('--accent-hover', accent.hover);
  root.style.setProperty('--accent-soft', accent.soft);
  root.style.setProperty('--ui-font-scale', String(prefs.uiFontScale));
  root.style.setProperty('--editor-font-size', `${prefs.editorFontSize}px`);
  root.style.fontSize = `${16 * prefs.uiFontScale}px`;
}
