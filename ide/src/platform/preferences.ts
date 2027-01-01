export type ThemeCategory =
  | 'Dark Studios'
  | 'Atmospheric & Botanical'
  | 'High Contrast & Mono'
  | 'Retro, Brutalist & Draft'
  | 'Light & Editorial';

export const THEME_CATEGORIES: ThemeCategory[] = [
  'Dark Studios',
  'Atmospheric & Botanical',
  'High Contrast & Mono',
  'Retro, Brutalist & Draft',
  'Light & Editorial',
];

export type ThemePresetId =
  // Dark Studios (9)
  | 'midnight'
  | 'obsidian'
  | 'graphite'
  | 'deep-harbor'
  | 'slate-foundry'
  | 'carbon-ink'
  | 'indigo-studio'
  | 'tokyo-night'
  | 'dracula'
  // Atmospheric & Botanical (8)
  | 'nord'
  | 'moss-terminal'
  | 'cedar-dusk'
  | 'lagoon'
  | 'terracotta-night'
  | 'plum-archive'
  | 'aurora-fjord'
  | 'matcha-dusk'
  // High Contrast & Mono (5)
  | 'contrast-dark'
  | 'e-ink-dark'
  | 'signal-amber'
  | 'pure-terminal'
  | 'cyber-slate'
  // Retro, Brutalist & Draft (6)
  | 'blueprint-draft'
  | 'brutalist-grid'
  | 'phosphor-crt'
  | 'warm-studio'
  | 'newsprint-dark'
  | 'synthwave-grid'
  // Light & Editorial (8)
  | 'studio-light'
  | 'warm-paper'
  | 'swiss-grid'
  | 'alabaster-serif'
  | 'parchment-press'
  | 'botanical-linen'
  | 'nordic-frost'
  | 'sakura-paper';

export type AccentColorId =
  | 'blue'
  | 'cyan'
  | 'teal'
  | 'emerald'
  | 'amber'
  | 'indigo'
  | 'violet'
  | 'rose';

export type AppViewMode = 'studio' | 'gallery' | 'reference';

export interface FontOption {
  id: string;
  label: string;
  stack: string;
  styleTag: string;
  /** Custom OpenType feature-settings string when programming ligatures are enabled. */
  ligatureFeatures?: string;
  /** Custom variable-font axis settings (e.g. Recursive Casual mono). */
  variationSettings?: string;
}

export const UI_FONT_OPTIONS: FontOption[] = [
  { id: 'theme', label: 'Theme default', stack: '', styleTag: 'Signature' },
  { id: 'plus-jakarta', label: 'Plus Jakarta Sans', stack: '"Plus Jakarta Sans", system-ui, sans-serif', styleTag: 'Geometric' },
  { id: 'dm-sans', label: 'DM Sans', stack: '"DM Sans", system-ui, sans-serif', styleTag: 'Clean' },
  { id: 'manrope', label: 'Manrope', stack: '"Manrope", system-ui, sans-serif', styleTag: 'Modern' },
  { id: 'outfit', label: 'Outfit', stack: '"Outfit", system-ui, sans-serif', styleTag: 'Rounded' },
  { id: 'bricolage', label: 'Bricolage Grotesque', stack: '"Bricolage Grotesque", system-ui, sans-serif', styleTag: 'Expressive' },
  { id: 'public-sans', label: 'Public Sans', stack: '"Public Sans", system-ui, sans-serif', styleTag: 'Swiss' },
  { id: 'ibm-plex-sans', label: 'IBM Plex Sans', stack: '"IBM Plex Sans", system-ui, sans-serif', styleTag: 'Technical' },
  { id: 'archivo', label: 'Archivo', stack: '"Archivo", system-ui, sans-serif', styleTag: 'Brutalist' },
  { id: 'lora', label: 'Lora', stack: '"Lora", Georgia, serif', styleTag: 'Serif' },
  { id: 'fraunces', label: 'Fraunces', stack: '"Fraunces", Georgia, serif', styleTag: 'Editorial' },
  { id: 'source-serif', label: 'Source Serif 4', stack: '"Source Serif 4", Georgia, serif', styleTag: 'Press' },
];

const MONASPACE_LIGATURE_FEATURES =
  '"calt" 1, "liga" 1, "ss01" 1, "ss02" 1, "ss03" 1, "ss04" 1, "ss05" 1, "ss06" 1, "ss07" 1, "ss08" 1, "ss09" 1';

export const MONO_FONT_OPTIONS: FontOption[] = [
  { id: 'theme', label: 'Theme default', stack: '', styleTag: 'Signature' },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', stack: '"JetBrains Mono", ui-monospace, monospace', styleTag: 'Ligature' },
  { id: 'fira-code', label: 'Fira Code', stack: '"Fira Code", ui-monospace, monospace', styleTag: 'Ligature' },
  { id: 'cascadia-code', label: 'Cascadia Code', stack: '"Cascadia Code", ui-monospace, monospace', styleTag: 'Ligature' },
  { id: 'victor-mono', label: 'Victor Mono', stack: '"Victor Mono", ui-monospace, monospace', styleTag: 'Ligature' },
  { id: 'martian-mono', label: 'Martian Mono', stack: '"Martian Mono", ui-monospace, monospace', styleTag: 'Ligature' },
  // Funky & novel ligatured coding fonts
  {
    id: 'monaspace-radon',
    label: 'Monaspace Radon',
    stack: '"Monaspace Radon", ui-monospace, monospace',
    styleTag: 'Handwritten',
    ligatureFeatures: MONASPACE_LIGATURE_FEATURES,
  },
  {
    id: 'monaspace-krypton',
    label: 'Monaspace Krypton',
    stack: '"Monaspace Krypton", ui-monospace, monospace',
    styleTag: 'Mecha',
    ligatureFeatures: MONASPACE_LIGATURE_FEATURES,
  },
  {
    id: 'monaspace-xenon',
    label: 'Monaspace Xenon',
    stack: '"Monaspace Xenon", ui-monospace, monospace',
    styleTag: 'Slab',
    ligatureFeatures: MONASPACE_LIGATURE_FEATURES,
  },
  {
    id: 'maple-mono',
    label: 'Maple Mono',
    stack: '"Maple Mono", ui-monospace, monospace',
    styleTag: 'Playful',
  },
  {
    id: 'kode-mono',
    label: 'Kode Mono',
    stack: '"Kode Mono", ui-monospace, monospace',
    styleTag: 'Cyber',
  },
  {
    id: 'recursive-casual',
    label: 'Recursive Casual',
    stack: '"Recursive", ui-monospace, monospace',
    styleTag: 'Brush',
    ligatureFeatures: '"liga" 1, "calt" 1, "dlig" 1',
    variationSettings: '"MONO" 1, "CASL" 1, "CRSV" 1',
  },
  {
    id: 'iosevka',
    label: 'Iosevka',
    stack: '"Iosevka", ui-monospace, monospace',
    styleTag: 'Tall',
  },
];

export interface WorkspacePreferences {
  theme: ThemePresetId;
  isDark?: boolean;
  accent: AccentColorId;
  uiFontOverride: string;
  monoFontOverride: string;
  uiFontScale: number; // 0.92 | 1 | 1.08
  editorFontSize: number; // 11..18
  editorTabSize: 2 | 4;
  editorWordWrap: boolean;
  editorLineNumbers: boolean;
  editorLigatures: boolean;
  sidebarOpen: boolean;
  fullscreenSidebarAware: boolean;
  fullscreenSidebarWidth: number;
  viewMode: AppViewMode;
}

export interface ThemePresetMeta {
  id: ThemePresetId;
  label: string;
  category: ThemeCategory;
  isDark: boolean;
  fontLabel: string;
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
  isDark: true,
  accent: 'blue',
  uiFontOverride: 'theme',
  monoFontOverride: 'theme',
  uiFontScale: 1,
  editorFontSize: 13,
  editorTabSize: 2,
  editorWordWrap: false,
  editorLineNumbers: true,
  editorLigatures: true,
  sidebarOpen: true,
  fullscreenSidebarAware: true,
  fullscreenSidebarWidth: 360,
  viewMode: 'studio',
};

interface ThemeSpec {
  id: ThemePresetId;
  label: string;
  category: ThemeCategory;
  isDark: boolean;
  bg: [string, string, string, string, string, string, string]; // canvas, header, panel, editor, viewport, surface, elevated
  border: [string, string]; // subtle, strong
  text: [string, string, string]; // primary, secondary, muted
  scroll: [string, string, string]; // thumb, hover, sliderTrack
  syntax: [string, string, string, string, string, string, string, string]; // kw, dir, str, num, type, builtin, fn, comment
  grid: [string, string]; // grid, axis
  swatches: [string, string, string];
  borderWidth: string;
  borderStyle: 'solid' | 'dashed';
  radii: [string, string, string]; // sm, md, lg
  shadows: [string, string]; // panel, floating
  uiFont: string;
  headingFont: string;
  monoFont: string;
  fontLabel: string;
  weights: [string, string, string]; // heading, body, editor
  headingTracking: string;
}

const FONT = {
  jakarta: '"Plus Jakarta Sans", system-ui, sans-serif',
  dm: '"DM Sans", system-ui, sans-serif',
  manrope: '"Manrope", system-ui, sans-serif',
  outfit: '"Outfit", system-ui, sans-serif',
  bricolage: '"Bricolage Grotesque", system-ui, sans-serif',
  public: '"Public Sans", system-ui, sans-serif',
  plexSans: '"IBM Plex Sans", system-ui, sans-serif',
  archivo: '"Archivo", system-ui, sans-serif',
  lora: '"Lora", Georgia, serif',
  fraunces: '"Fraunces", Georgia, serif',
  sourceSerif: '"Source Serif 4", Georgia, serif',
  jetbrains: '"JetBrains Mono", ui-monospace, monospace',
  fira: '"Fira Code", ui-monospace, monospace',
  cascadia: '"Cascadia Code", ui-monospace, monospace',
  victor: '"Victor Mono", ui-monospace, monospace',
  martian: '"Martian Mono", ui-monospace, monospace',
};

const DARK_SYNTAX: ThemeSpec['syntax'] = [
  '#79c0ff', '#d2a8ff', '#a5d6ff', '#f2cc60', '#ffa657', '#7ee787', '#58a6ff', '#64748b',
];

const LIGHT_SYNTAX: ThemeSpec['syntax'] = [
  '#1d4ed8', '#7e22ce', '#0369a1', '#b45309', '#c2410c', '#047857', '#2563eb', '#64748b',
];

function buildTheme(s: ThemeSpec): ThemePresetMeta {
  return {
    id: s.id,
    label: s.label,
    category: s.category,
    isDark: s.isDark,
    fontLabel: s.fontLabel,
    swatches: s.swatches,
    vars: {
      '--bg-canvas': s.bg[0],
      '--bg-header': s.bg[1],
      '--bg-panel': s.bg[2],
      '--bg-editor': s.bg[3],
      '--bg-viewport': s.bg[4],
      '--bg-surface': s.bg[5],
      '--bg-elevated': s.bg[6],
      '--border-subtle': s.border[0],
      '--border-strong': s.border[1],
      '--border-width': s.borderWidth,
      '--border-style': s.borderStyle,
      '--radius-sm': s.radii[0],
      '--radius-md': s.radii[1],
      '--radius-lg': s.radii[2],
      '--shadow-panel': s.shadows[0],
      '--shadow-floating': s.shadows[1],
      '--text-primary': s.text[0],
      '--text-secondary': s.text[1],
      '--text-muted': s.text[2],
      '--scrollbar-thumb': s.scroll[0],
      '--scrollbar-thumb-hover': s.scroll[1],
      '--slider-track': s.scroll[2],
      '--syntax-keyword': s.syntax[0],
      '--syntax-directive': s.syntax[1],
      '--syntax-string': s.syntax[2],
      '--syntax-number': s.syntax[3],
      '--syntax-type': s.syntax[4],
      '--syntax-builtin': s.syntax[5],
      '--syntax-fn': s.syntax[6],
      '--syntax-comment': s.syntax[7],
      '--canvas-bg': s.bg[4],
      '--canvas-grid': s.grid[0],
      '--canvas-axis': s.grid[1],
      '--font-sans': s.uiFont,
      '--font-heading': s.headingFont,
      '--font-mono': s.monoFont,
      '--weight-heading': s.weights[0],
      '--weight-body': s.weights[1],
      '--editor-weight': s.weights[2],
      '--tracking-heading': s.headingTracking,
    },
  };
}

const SOFT_DARK_SHADOW = '0 4px 16px rgba(0, 0, 0, 0.25)';
const DEEP_DARK_SHADOW = '0 22px 54px -12px rgba(0, 0, 0, 0.72)';
const SOFT_LIGHT_SHADOW = '0 2px 10px rgba(15, 23, 42, 0.06)';
const FLOAT_LIGHT_SHADOW = '0 20px 44px -14px rgba(15, 23, 42, 0.18)';

export const THEME_PRESETS: ThemePresetMeta[] = [
  // ── Dark Studios (7) ─────────────────────────────────────────────────────
  buildTheme({
    id: 'midnight',
    label: 'Midnight',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#0b0e14', '#0e131c', '#10151f', '#0d1117', '#090d14', '#151c28', '#1b2433'],
    border: ['#1f2837', '#2d394e'],
    text: ['#e2e8f0', '#94a3b8', '#64748b'],
    scroll: ['#232e42', '#33435f', '#222c3d'],
    syntax: DARK_SYNTAX,
    grid: ['#162032', '#2a3952'],
    swatches: ['#0b0e14', '#2f81f7', '#1f2837'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['4px', '6px', '10px'],
    shadows: ['none', DEEP_DARK_SHADOW],
    uiFont: FONT.jakarta, headingFont: FONT.jakarta, monoFont: FONT.jetbrains,
    fontLabel: 'Jakarta / JB Mono', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'obsidian',
    label: 'Obsidian',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#08080a', '#0d0d10', '#111114', '#0a0a0d', '#060608', '#17171c', '#202026'],
    border: ['#232329', '#34343e'],
    text: ['#ececf1', '#a1a1aa', '#71717a'],
    scroll: ['#2c2c35', '#3f3f4b', '#27272e'],
    syntax: ['#8ab4f8', '#d8b4fe', '#bae6fd', '#fde047', '#fdba74', '#86efac', '#60a5fa', '#71717a'],
    grid: ['#18181f', '#31313d'],
    swatches: ['#08080a', '#8ab4f8', '#27272e'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['2px', '4px', '8px'],
    shadows: ['none', '0 24px 60px -12px rgba(0,0,0,0.85)'],
    uiFont: FONT.dm, headingFont: FONT.dm, monoFont: FONT.fira,
    fontLabel: 'DM Sans / Fira', weights: ['600', '400', '400'], headingTracking: '-0.02em',
  }),
  buildTheme({
    id: 'graphite',
    label: 'Graphite',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#181a1d', '#1c1e22', '#202328', '#15171a', '#131518', '#262930', '#2f333c'],
    border: ['#2f343d', '#434a57'],
    text: ['#e7e9ed', '#a8afb9', '#777f8b'],
    scroll: ['#383d48', '#4a5160', '#333842'],
    syntax: ['#93c5fd', '#c4b5fd', '#a7f3d0', '#fcd34d', '#fdba74', '#6ee7b7', '#7dd3fc', '#777f8b'],
    grid: ['#23262c', '#3d434f'],
    swatches: ['#181a1d', '#a8afb9', '#434a57'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['3px', '5px', '8px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.manrope, headingFont: FONT.manrope, monoFont: FONT.cascadia,
    fontLabel: 'Manrope / Cascadia', weights: ['700', '400', '400'], headingTracking: '-0.02em',
  }),
  buildTheme({
    id: 'deep-harbor',
    label: 'Deep Harbor',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#09131a', '#0c1821', '#101f2b', '#0a151d', '#071016', '#142736', '#1b3346'],
    border: ['#1d3548', '#2c4c66'],
    text: ['#e0f0f8', '#8fb1c7', '#5d8199'],
    scroll: ['#203b50', '#2e516d', '#1d364a'],
    syntax: ['#67e8f9', '#c4b5fd', '#a5f3fc', '#fcd34d', '#fb923c', '#5eead4', '#38bdf8', '#5d8199'],
    grid: ['#122533', '#24455d'],
    swatches: ['#09131a', '#38bdf8', '#1d3548'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '8px', '12px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.outfit, headingFont: FONT.outfit, monoFont: FONT.jetbrains,
    fontLabel: 'Outfit / JB Mono', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'slate-foundry',
    label: 'Slate Foundry',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#12161d', '#161b24', '#1a202b', '#10141b', '#0e1117', '#202736', '#283144'],
    border: ['#2a3345', '#3e4a63'],
    text: ['#e6ebf2', '#9da9bc', '#6c798e'],
    scroll: ['#313b4f', '#44526c', '#2b3446'],
    syntax: ['#7dd3fc', '#d8b4fe', '#bae6fd', '#fde68a', '#fdba74', '#86efac', '#60a5fa', '#6c798e'],
    grid: ['#1d2431', '#354159'],
    swatches: ['#12161d', '#60a5fa', '#3e4a63'],
    borderWidth: '1.5px', borderStyle: 'solid', radii: ['2px', '4px', '6px'],
    shadows: ['none', DEEP_DARK_SHADOW],
    uiFont: FONT.plexSans, headingFont: FONT.plexSans, monoFont: FONT.cascadia,
    fontLabel: 'IBM Plex / Cascadia', weights: ['700', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'carbon-ink',
    label: 'Carbon Ink',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#0d0d0d', '#121212', '#161616', '#0a0a0a', '#070707', '#1d1d1d', '#262626'],
    border: ['#262626', '#3d3d3d'],
    text: ['#f2f2f2', '#a3a3a3', '#737373'],
    scroll: ['#303030', '#484848', '#2c2c2c'],
    syntax: ['#e5e5e5', '#d4d4d4', '#a3e635', '#fbbf24', '#fb923c', '#34d399', '#60a5fa', '#737373'],
    grid: ['#1a1a1a', '#353535'],
    swatches: ['#0d0d0d', '#f2f2f2', '#3d3d3d'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['0px', '2px', '4px'],
    shadows: ['none', '0 18px 44px -8px rgba(0,0,0,0.85)'],
    uiFont: FONT.public, headingFont: FONT.archivo, monoFont: FONT.martian,
    fontLabel: 'Public / Martian', weights: ['700', '400', '400'], headingTracking: '-0.025em',
  }),
  buildTheme({
    id: 'indigo-studio',
    label: 'Indigo Studio',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#100f1e', '#151427', '#19182e', '#0d0c1a', '#0b0a16', '#211f3b', '#2b294c'],
    border: ['#2d2a52', '#444075'],
    text: ['#ede9fe', '#aca7d6', '#7b74a8'],
    scroll: ['#363261', '#4a4585', '#302c57'],
    syntax: ['#a5b4fc', '#e879f9', '#7dd3fc', '#fde047', '#fdba74', '#6ee7b7', '#818cf8', '#7b74a8'],
    grid: ['#1d1b36', '#383463'],
    swatches: ['#100f1e', '#a5b4fc', '#444075'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['6px', '9px', '14px'],
    shadows: [SOFT_DARK_SHADOW, '0 24px 60px -14px rgba(10, 6, 36, 0.8)'],
    uiFont: FONT.bricolage, headingFont: FONT.bricolage, monoFont: FONT.jetbrains,
    fontLabel: 'Bricolage / JB Mono', weights: ['700', '400', '400'], headingTracking: '-0.02em',
  }),
  buildTheme({
    id: 'tokyo-night',
    label: 'Tokyo Night',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#1a1b26', '#16161e', '#1f2335', '#171822', '#13141c', '#24283b', '#2f354f'],
    border: ['#292e42', '#3b4261'],
    text: ['#c0caf5', '#a9b1d6', '#69739c'],
    scroll: ['#323956', '#465078', '#292e42'],
    syntax: ['#7aa2f7', '#bb9af7', '#9ece6a', '#ff9e64', '#2ac3de', '#73daca', '#7dcfff', '#69739c'],
    grid: ['#23273a', '#3b4261'],
    swatches: ['#1a1b26', '#7aa2f7', '#3b4261'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '7px', '11px'],
    shadows: [SOFT_DARK_SHADOW, '0 22px 56px -12px rgba(10, 11, 20, 0.8)'],
    uiFont: FONT.dm, headingFont: FONT.jakarta, monoFont: FONT.jetbrains,
    fontLabel: 'DM Sans / JB Mono', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'dracula',
    label: 'Dracula',
    category: 'Dark Studios',
    isDark: true,
    bg: ['#21222c', '#1e1f29', '#282a36', '#1b1c25', '#16171f', '#313442', '#3b3e50'],
    border: ['#383a59', '#4d5075'],
    text: ['#f8f8f2', '#c7cbe0', '#8187ab'],
    scroll: ['#44475a', '#595e78', '#383a59'],
    syntax: ['#ff79c6', '#bd93f9', '#f1fa8c', '#bd93f9', '#8be9fd', '#50fa7b', '#8be9fd', '#8187ab'],
    grid: ['#2b2e3d', '#44475a'],
    swatches: ['#282a36', '#bd93f9', '#ff79c6'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '8px', '12px'],
    shadows: [SOFT_DARK_SHADOW, '0 24px 56px -12px rgba(12, 10, 22, 0.82)'],
    uiFont: FONT.manrope, headingFont: FONT.outfit, monoFont: FONT.fira,
    fontLabel: 'Outfit / Fira Code', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),

  // ── Atmospheric & Botanical (8) ──────────────────────────────────────────
  buildTheme({
    id: 'nord',
    label: 'Nord',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#242933', '#292e39', '#2e3440', '#272c36', '#21262f', '#343b49', '#3b4252'],
    border: ['#3f4758', '#4c566a'],
    text: ['#eceff4', '#b8c2d1', '#7d899e'],
    scroll: ['#434c5e', '#546076', '#434c5e'],
    syntax: ['#81a1c1', '#b48ead', '#a3be8c', '#ebcb8b', '#d08770', '#8fbcbb', '#88c0d0', '#7d899e'],
    grid: ['#2e3440', '#4c566a'],
    swatches: ['#242933', '#88c0d0', '#434c5e'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '7px', '11px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.dm, headingFont: FONT.dm, monoFont: FONT.cascadia,
    fontLabel: 'DM Sans / Cascadia', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'moss-terminal',
    label: 'Moss Terminal',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#121814', '#161e19', '#19221c', '#0f1511', '#0c110e', '#202b24', '#28362d'],
    border: ['#2a3930', '#3c5245'],
    text: ['#e4eee6', '#9cb2a2', '#6a8271'],
    scroll: ['#304236', '#425b4b', '#2b3b31'],
    syntax: ['#86efac', '#d8b4fe', '#bef264', '#fcd34d', '#fdba74', '#5eead4', '#6ee7b7', '#6a8271'],
    grid: ['#1c2720', '#34473b'],
    swatches: ['#121814', '#86efac', '#3c5245'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['4px', '6px', '10px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.manrope, headingFont: FONT.fraunces, monoFont: FONT.victor,
    fontLabel: 'Fraunces / Victor', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'cedar-dusk',
    label: 'Cedar Dusk',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#1a1412', '#211917', '#261d1a', '#16100e', '#120d0b', '#2f2420', '#3a2d28'],
    border: ['#3e302b', '#57433c'],
    text: ['#f3eae4', '#bba79d', '#877268'],
    scroll: ['#463630', '#5e4941', '#3e302b'],
    syntax: ['#fdba74', '#f0abfc', '#fde68a', '#fcd34d', '#fb923c', '#86efac', '#fda4af', '#877268'],
    grid: ['#2a201c', '#4a3832'],
    swatches: ['#1a1412', '#fdba74', '#57433c'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '8px', '12px'],
    shadows: [SOFT_DARK_SHADOW, '0 22px 52px -12px rgba(12, 4, 2, 0.78)'],
    uiFont: FONT.lora, headingFont: FONT.fraunces, monoFont: FONT.victor,
    fontLabel: 'Fraunces / Victor', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'lagoon',
    label: 'Lagoon',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#0d1c1e', '#102326', '#13282b', '#0a1618', '#081214', '#183337', '#1f4045'],
    border: ['#21454a', '#306168'],
    text: ['#e0f7f8', '#8ebec2', '#5b8a8e'],
    scroll: ['#254c52', '#33676f', '#21454a'],
    syntax: ['#2dd4bf', '#c4b5fd', '#99f6e4', '#fde047', '#fdba74', '#6ee7b7', '#38bdf8', '#5b8a8e'],
    grid: ['#162f33', '#275259'],
    swatches: ['#0d1c1e', '#2dd4bf', '#306168'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['6px', '10px', '14px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.outfit, headingFont: FONT.outfit, monoFont: FONT.fira,
    fontLabel: 'Outfit / Fira Code', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'terracotta-night',
    label: 'Terracotta Night',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#1d1311', '#241815', '#291b18', '#180f0d', '#140c0a', '#33221e', '#402a25'],
    border: ['#452d28', '#613f38'],
    text: ['#f7e9e4', '#c5a197', '#8f6b61'],
    scroll: ['#4d332d', '#68453d', '#452d28'],
    syntax: ['#fb923c', '#f9a8d4', '#fde68a', '#fcd34d', '#f87171', '#86efac', '#fda4af', '#8f6b61'],
    grid: ['#2f1f1b', '#52362f'],
    swatches: ['#1d1311', '#fb923c', '#613f38'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['4px', '7px', '11px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.bricolage, headingFont: FONT.bricolage, monoFont: FONT.cascadia,
    fontLabel: 'Bricolage / Cascadia', weights: ['700', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'plum-archive',
    label: 'Plum Archive',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#18121b', '#1e1622', '#231928', '#140f17', '#100c13', '#2c2032', '#37283f'],
    border: ['#3c2b45', '#543c61'],
    text: ['#f1e8f5', '#b9a3c4', '#866e92'],
    scroll: ['#43304d', '#5c426a', '#3c2b45'],
    syntax: ['#e879f9', '#a5b4fc', '#fbcfe8', '#fde68a', '#fdba74', '#6ee7b7', '#c084fc', '#866e92'],
    grid: ['#281d2e', '#493454'],
    swatches: ['#18121b', '#e879f9', '#543c61'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['6px', '9px', '13px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.sourceSerif, headingFont: FONT.fraunces, monoFont: FONT.jetbrains,
    fontLabel: 'Source Serif / JB Mono', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'aurora-fjord',
    label: 'Aurora Fjord',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#0d1821', '#101f2b', '#132433', '#0a141c', '#081016', '#193042', '#213e54'],
    border: ['#213e54', '#315978'],
    text: ['#e6f4f8', '#9ab8c7', '#678a9c'],
    scroll: ['#284c66', '#396b8f', '#213e54'],
    syntax: ['#5eead4', '#a78bfa', '#99f6e4', '#fde047', '#fdba74', '#4ade80', '#38bdf8', '#678a9c'],
    grid: ['#162c3d', '#2b5270'],
    swatches: ['#0d1821', '#5eead4', '#38bdf8'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['6px', '9px', '14px'],
    shadows: [SOFT_DARK_SHADOW, '0 22px 54px -12px rgba(4, 14, 24, 0.8)'],
    uiFont: FONT.outfit, headingFont: FONT.outfit, monoFont: FONT.cascadia,
    fontLabel: 'Outfit / Cascadia', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'matcha-dusk',
    label: 'Matcha Dusk',
    category: 'Atmospheric & Botanical',
    isDark: true,
    bg: ['#181b15', '#1d2119', '#22271e', '#141711', '#10130e', '#2a3025', '#343c2e'],
    border: ['#363e2f', '#4b5741'],
    text: ['#eef0e5', '#b6bca4', '#81896e'],
    scroll: ['#3f4936', '#56644a', '#363e2f'],
    syntax: ['#b7d674', '#d8b4fe', '#d9f99d', '#fcd34d', '#fb923c', '#86efac', '#7dd3fc', '#81896e'],
    grid: ['#252b20', '#414c38'],
    swatches: ['#181b15', '#b7d674', '#4b5741'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '8px', '12px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.lora, headingFont: FONT.fraunces, monoFont: FONT.victor,
    fontLabel: 'Fraunces / Victor', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),

  // ── High Contrast & Mono (5) ─────────────────────────────────────────────
  buildTheme({
    id: 'contrast-dark',
    label: 'Contrast Dark',
    category: 'High Contrast & Mono',
    isDark: true,
    bg: ['#000000', '#050505', '#0a0a0a', '#000000', '#000000', '#121212', '#1a1a1a'],
    border: ['#404040', '#737373'],
    text: ['#ffffff', '#e5e5e5', '#a3a3a3'],
    scroll: ['#525252', '#737373', '#404040'],
    syntax: ['#93c5fd', '#e879f9', '#7dd3fc', '#fde047', '#fb923c', '#4ade80', '#38bdf8', '#a3a3a3'],
    grid: ['#1f1f1f', '#525252'],
    swatches: ['#000000', '#ffffff', '#737373'],
    borderWidth: '1.5px', borderStyle: 'solid', radii: ['2px', '3px', '5px'],
    shadows: ['none', '0 0 0 1px #737373'],
    uiFont: FONT.public, headingFont: FONT.public, monoFont: FONT.jetbrains,
    fontLabel: 'Public Sans / JB Mono', weights: ['700', '500', '500'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'e-ink-dark',
    label: 'E-Ink Dark',
    category: 'High Contrast & Mono',
    isDark: true,
    bg: ['#161614', '#1a1a18', '#1e1e1b', '#121210', '#11110f', '#252522', '#2e2e2a'],
    border: ['#3a3a35', '#55554e'],
    text: ['#e6e4dc', '#b3b0a4', '#858276'],
    scroll: ['#42423c', '#595951', '#3a3a35'],
    syntax: ['#e6e4dc', '#d4d0c2', '#c8c4b4', '#f2e8cf', '#dcd7c9', '#bdb9aa', '#e6e4dc', '#858276'],
    grid: ['#262622', '#474741'],
    swatches: ['#161614', '#e6e4dc', '#55554e'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['1px', '2px', '3px'],
    shadows: ['none', '0 12px 30px -10px rgba(0,0,0,0.6)'],
    uiFont: FONT.sourceSerif, headingFont: FONT.sourceSerif, monoFont: FONT.victor,
    fontLabel: 'Source Serif / Victor', weights: ['600', '400', '500'], headingTracking: '0em',
  }),
  buildTheme({
    id: 'signal-amber',
    label: 'Signal Amber',
    category: 'High Contrast & Mono',
    isDark: true,
    bg: ['#110c05', '#171007', '#1c1409', '#0d0904', '#0a0703', '#251a0b', '#30220f'],
    border: ['#3d2b12', '#61431b'],
    text: ['#fde68a', '#d6b05c', '#997b38'],
    scroll: ['#4d3616', '#6e4d20', '#3d2b12'],
    syntax: ['#fbbf24', '#fcd34d', '#fde68a', '#ffffff', '#fb923c', '#a3e635', '#f59e0b', '#997b38'],
    grid: ['#261b0b', '#4d3616'],
    swatches: ['#110c05', '#fbbf24', '#61431b'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['0px', '2px', '3px'],
    shadows: ['none', '0 0 0 1px #61431b'],
    uiFont: FONT.martian, headingFont: FONT.martian, monoFont: FONT.martian,
    fontLabel: 'Martian Mono', weights: ['700', '400', '400'], headingTracking: '0.01em',
  }),
  buildTheme({
    id: 'pure-terminal',
    label: 'Pure Terminal',
    category: 'High Contrast & Mono',
    isDark: true,
    bg: ['#050805', '#080c08', '#0a100a', '#040604', '#030503', '#0f180f', '#152215'],
    border: ['#1f381f', '#2f572f'],
    text: ['#d9f99d', '#86efac', '#4d7c4d'],
    scroll: ['#234023', '#315931', '#1f381f'],
    syntax: ['#4ade80', '#a3e635', '#bef264', '#facc15', '#86efac', '#34d399', '#22c55e', '#4d7c4d'],
    grid: ['#112111', '#234223'],
    swatches: ['#050805', '#4ade80', '#2f572f'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['0px', '0px', '2px'],
    shadows: ['none', '0 0 0 1px #2f572f'],
    uiFont: FONT.jetbrains, headingFont: FONT.jetbrains, monoFont: FONT.jetbrains,
    fontLabel: 'JetBrains Mono', weights: ['600', '400', '400'], headingTracking: '0.02em',
  }),
  buildTheme({
    id: 'cyber-slate',
    label: 'Cyber Slate',
    category: 'High Contrast & Mono',
    isDark: true,
    bg: ['#060a0d', '#0a1014', '#0e161c', '#05080b', '#030608', '#15212a', '#1d2d39'],
    border: ['#263b4a', '#48718c'],
    text: ['#f4fbff', '#b4d0e0', '#7094a8'],
    scroll: ['#2f4a5c', '#456d87', '#263b4a'],
    syntax: ['#38bdf8', '#e879f9', '#5eead4', '#fde047', '#fb923c', '#4ade80', '#7dd3fc', '#7094a8'],
    grid: ['#122029', '#2b4d63'],
    swatches: ['#060a0d', '#38bdf8', '#48718c'],
    borderWidth: '1.5px', borderStyle: 'solid', radii: ['1px', '2px', '4px'],
    shadows: ['none', '0 0 0 1px #48718c'],
    uiFont: FONT.public, headingFont: FONT.archivo, monoFont: FONT.martian,
    fontLabel: 'Archivo / Martian', weights: ['700', '500', '500'], headingTracking: '-0.02em',
  }),

  // ── Retro, Brutalist & Draft (6) ─────────────────────────────────────────
  buildTheme({
    id: 'blueprint-draft',
    label: 'Blueprint Draft',
    category: 'Retro, Brutalist & Draft',
    isDark: true,
    bg: ['#0c2340', '#0f2b4d', '#113056', '#0a1d36', '#08172b', '#163b69', '#1d4980'],
    border: ['#295c99', '#4a85cc'],
    text: ['#eef6ff', '#a8cbf5', '#6fa1de'],
    scroll: ['#265791', '#3874bd', '#224f85'],
    syntax: ['#ffffff', '#93c5fd', '#bae6fd', '#fde047', '#fdba74', '#86efac', '#e0f2fe', '#6fa1de'],
    grid: ['#183f70', '#3871b8'],
    swatches: ['#0c2340', '#eef6ff', '#4a85cc'],
    borderWidth: '1px', borderStyle: 'dashed', radii: ['0px', '0px', '2px'],
    shadows: ['none', '0 0 0 1px #4a85cc'],
    uiFont: FONT.plexSans, headingFont: FONT.martian, monoFont: FONT.martian,
    fontLabel: 'Martian / Plex', weights: ['700', '400', '400'], headingTracking: '0.03em',
  }),
  buildTheme({
    id: 'brutalist-grid',
    label: 'Brutalist Grid',
    category: 'Retro, Brutalist & Draft',
    isDark: true,
    bg: ['#111111', '#161616', '#181818', '#0c0c0c', '#090909', '#222222', '#2c2c2c'],
    border: ['#525252', '#e5e5e5'],
    text: ['#fafafa', '#d4d4d4', '#8a8a8a'],
    scroll: ['#525252', '#737373', '#404040'],
    syntax: ['#facc15', '#fb7185', '#38bdf8', '#4ade80', '#fb923c', '#a78bfa', '#ffffff', '#8a8a8a'],
    grid: ['#262626', '#666666'],
    swatches: ['#111111', '#facc15', '#e5e5e5'],
    borderWidth: '2px', borderStyle: 'solid', radii: ['0px', '0px', '0px'],
    shadows: ['4px 4px 0 #000000', '6px 6px 0 #000000'],
    uiFont: FONT.archivo, headingFont: FONT.archivo, monoFont: FONT.martian,
    fontLabel: 'Archivo / Martian', weights: ['800', '500', '500'], headingTracking: '-0.025em',
  }),
  buildTheme({
    id: 'phosphor-crt',
    label: 'Phosphor CRT',
    category: 'Retro, Brutalist & Draft',
    isDark: true,
    bg: ['#081412', '#0b1c19', '#0e221f', '#06100e', '#040b0a', '#132d29', '#1a3b36'],
    border: ['#1f4a44', '#33756c'],
    text: ['#c5fff5', '#74d1c2', '#428c80'],
    scroll: ['#245750', '#33786e', '#1f4a44'],
    syntax: ['#5eead4', '#fde047', '#99f6e4', '#bef264', '#fdba74', '#34d399', '#2dd4bf', '#428c80'],
    grid: ['#122e2a', '#245952'],
    swatches: ['#081412', '#5eead4', '#33756c'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['3px', '6px', '10px'],
    shadows: ['inset 0 0 24px rgba(45, 212, 191, 0.04)', '0 0 28px rgba(45, 212, 191, 0.14)'],
    uiFont: FONT.victor, headingFont: FONT.victor, monoFont: FONT.victor,
    fontLabel: 'Victor Mono', weights: ['700', '400', '500'], headingTracking: '0.01em',
  }),
  buildTheme({
    id: 'warm-studio',
    label: 'Warm Studio',
    category: 'Retro, Brutalist & Draft',
    isDark: true,
    bg: ['#1b1917', '#221f1c', '#26231f', '#171513', '#131110', '#302b26', '#3a342e'],
    border: ['#403932', '#594f45'],
    text: ['#f5f0e8', '#c2b8aa', '#8c8274'],
    scroll: ['#4a4139', '#61554b', '#403932'],
    syntax: ['#f6ad55', '#d6bcfa', '#9ae6b4', '#faf089', '#fc8181', '#81e6d9', '#63b3ed', '#8c8274'],
    grid: ['#2d2823', '#4d443b'],
    swatches: ['#1b1917', '#f6ad55', '#594f45'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['4px', '6px', '10px'],
    shadows: [SOFT_DARK_SHADOW, DEEP_DARK_SHADOW],
    uiFont: FONT.dm, headingFont: FONT.fraunces, monoFont: FONT.fira,
    fontLabel: 'Fraunces / Fira', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'newsprint-dark',
    label: 'Newsprint Dark',
    category: 'Retro, Brutalist & Draft',
    isDark: true,
    bg: ['#1f1e1c', '#252421', '#2a2825', '#1b1a18', '#171614', '#33312d', '#3e3b36'],
    border: ['#44413b', '#5e5a52'],
    text: ['#ece8df', '#b8b2a6', '#847f75'],
    scroll: ['#4f4b44', '#666158', '#44413b'],
    syntax: ['#d6cfc2', '#e0c097', '#a8b89f', '#e6c87a', '#d99a7c', '#9eb8b2', '#9fb6cf', '#847f75'],
    grid: ['#302e2a', '#524e47'],
    swatches: ['#1f1e1c', '#ece8df', '#5e5a52'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['0px', '1px', '2px'],
    shadows: ['none', '0 14px 36px -10px rgba(0,0,0,0.65)'],
    uiFont: FONT.lora, headingFont: FONT.lora, monoFont: FONT.victor,
    fontLabel: 'Lora / Victor', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'synthwave-grid',
    label: 'Synthwave Grid',
    category: 'Retro, Brutalist & Draft',
    isDark: true,
    bg: ['#191026', '#1f1430', '#251838', '#150d20', '#110a1a', '#302049', '#3d295c'],
    border: ['#412961', '#69409c'],
    text: ['#fdf4ff', '#cbb4e0', '#8c72a8'],
    scroll: ['#4d3173', '#6b459e', '#412961'],
    syntax: ['#f472b6', '#22d3ee', '#fde047', '#fb923c', '#c084fc', '#4ade80', '#38bdf8', '#8c72a8'],
    grid: ['#2f1b47', '#6a389e'],
    swatches: ['#191026', '#f472b6', '#22d3ee'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['2px', '4px', '6px'],
    shadows: ['none', '0 0 28px rgba(244, 114, 182, 0.18)'],
    uiFont: FONT.bricolage, headingFont: FONT.archivo, monoFont: FONT.fira,
    fontLabel: 'Archivo / Fira Code', weights: ['700', '400', '400'], headingTracking: '-0.015em',
  }),

  // ── Light & Editorial (8) ────────────────────────────────────────────────
  buildTheme({
    id: 'studio-light',
    label: 'Studio Light',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#f4f6f9', '#ffffff', '#fbfcfd', '#ffffff', '#eef1f6', '#eff2f7', '#e4e9f2'],
    border: ['#dce2ec', '#c4cedd'],
    text: ['#111827', '#475569', '#64748b'],
    scroll: ['#cbd5e1', '#94a3b8', '#cbd5e1'],
    syntax: LIGHT_SYNTAX,
    grid: ['#e2e8f0', '#94a3b8'],
    swatches: ['#f4f6f9', '#2f81f7', '#c4cedd'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['4px', '6px', '10px'],
    shadows: [SOFT_LIGHT_SHADOW, FLOAT_LIGHT_SHADOW],
    uiFont: FONT.jakarta, headingFont: FONT.jakarta, monoFont: FONT.jetbrains,
    fontLabel: 'Jakarta / JB Mono', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'warm-paper',
    label: 'Warm Paper',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#f2ede3', '#faf6ee', '#f7f3ea', '#fdfaf4', '#ebe4d8', '#ece6da', '#e2dace'],
    border: ['#d9d0c0', '#c2b6a1'],
    text: ['#221f1a', '#575044', '#766d5e'],
    scroll: ['#cdc3b1', '#b3a792', '#cfc5b4'],
    syntax: ['#1e4e8c', '#6b3fa0', '#2b6cb0', '#9c5700', '#a8431b', '#1d6f42', '#2358a8', '#7c7262'],
    grid: ['#e2d9ca', '#a89c87'],
    swatches: ['#f2ede3', '#a8431b', '#c2b6a1'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['3px', '5px', '8px'],
    shadows: [SOFT_LIGHT_SHADOW, FLOAT_LIGHT_SHADOW],
    uiFont: FONT.sourceSerif, headingFont: FONT.fraunces, monoFont: FONT.cascadia,
    fontLabel: 'Fraunces / Cascadia', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'swiss-grid',
    label: 'Swiss Grid',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#f7f7f5', '#ffffff', '#fcfcfa', '#ffffff', '#efefec', '#ededeb', '#e3e3e0'],
    border: ['#c4c4bf', '#1a1a18'],
    text: ['#111110', '#444440', '#6e6e68'],
    scroll: ['#c4c4bf', '#8e8e88', '#c4c4bf'],
    syntax: ['#0f4c81', '#7c2d92', '#0b6e4f', '#b45309', '#c81e1e', '#047857', '#1d4ed8', '#6e6e68'],
    grid: ['#dcdcd7', '#8e8e88'],
    swatches: ['#f7f7f5', '#c81e1e', '#1a1a18'],
    borderWidth: '1.5px', borderStyle: 'solid', radii: ['0px', '0px', '0px'],
    shadows: ['none', '5px 5px 0 rgba(17, 17, 16, 0.14)'],
    uiFont: FONT.public, headingFont: FONT.archivo, monoFont: FONT.cascadia,
    fontLabel: 'Archivo / Cascadia', weights: ['700', '400', '400'], headingTracking: '-0.025em',
  }),
  buildTheme({
    id: 'alabaster-serif',
    label: 'Alabaster Serif',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#f7f5f2', '#ffffff', '#faf8f5', '#ffffff', '#f0ede8', '#edeae4', '#e3dfd7'],
    border: ['#dfd9cf', '#c7bfb2'],
    text: ['#1f1c18', '#524b42', '#7d7569'],
    scroll: ['#d4cdc1', '#b5ac9e', '#d4cdc1'],
    syntax: ['#244875', '#6c3f8a', '#2c6b5b', '#9a5b13', '#a63a2a', '#2f6f46', '#28559a', '#7d7569'],
    grid: ['#e6e1d9', '#afa697'],
    swatches: ['#f7f5f2', '#1f1c18', '#c7bfb2'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['4px', '7px', '11px'],
    shadows: ['0 2px 12px rgba(31,28,24,0.04)', '0 18px 40px -12px rgba(31,28,24,0.14)'],
    uiFont: FONT.lora, headingFont: FONT.lora, monoFont: FONT.victor,
    fontLabel: 'Lora / Victor', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
  buildTheme({
    id: 'parchment-press',
    label: 'Parchment Press',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#ebe3d0', '#f5efe1', '#f1ead9', '#faf5e8', '#e3d9c3', '#e6dcc5', '#dad0b8'],
    border: ['#c9bca0', '#a99978'],
    text: ['#2a2318', '#5c503c', '#7d6f56'],
    scroll: ['#c4b596', '#a89674', '#c4b596'],
    syntax: ['#1d426e', '#613478', '#225949', '#8c4a00', '#962e1e', '#1c5e35', '#214d8c', '#7d6f56'],
    grid: ['#d9ceb4', '#9e8f72'],
    swatches: ['#ebe3d0', '#8c4a00', '#a99978'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['2px', '3px', '5px'],
    shadows: [SOFT_LIGHT_SHADOW, '0 18px 38px -12px rgba(42, 35, 24, 0.22)'],
    uiFont: FONT.sourceSerif, headingFont: FONT.fraunces, monoFont: FONT.fira,
    fontLabel: 'Fraunces / Fira', weights: ['700', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'botanical-linen',
    label: 'Botanical Linen',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#eff3ee', '#f8faf7', '#f4f7f3', '#fbfcfa', '#e6ece4', '#e5ebe3', '#d9e3d6'],
    border: ['#ced9cb', '#aec0aa'],
    text: ['#1c281b', '#495c47', '#6c806a'],
    scroll: ['#c2d0be', '#9fb39a', '#c2d0be'],
    syntax: ['#1d5b4c', '#6b4682', '#266957', '#9c5f0e', '#a6422c', '#187042', '#235e8a', '#6c806a'],
    grid: ['#dae3d7', '#9eb09a'],
    swatches: ['#eff3ee', '#187042', '#aec0aa'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['6px', '10px', '14px'],
    shadows: ['0 2px 12px rgba(28,40,27,0.05)', '0 20px 44px -14px rgba(28,40,27,0.16)'],
    uiFont: FONT.manrope, headingFont: FONT.outfit, monoFont: FONT.cascadia,
    fontLabel: 'Outfit / Cascadia', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'nordic-frost',
    label: 'Nordic Frost',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#edf2f7', '#f8fafc', '#f4f7fb', '#ffffff', '#e3ebf3', '#e2e9f2', '#d5e0ec'],
    border: ['#cbd6e3', '#a5b7cc'],
    text: ['#172536', '#43586e', '#637a91'],
    scroll: ['#b7c6d8', '#8ea5bf', '#bccbd9'],
    syntax: ['#1d4ed8', '#6d28d9', '#0f766e', '#b45309', '#be123c', '#047857', '#0284c7', '#637a91'],
    grid: ['#d7e1ec', '#94abc4'],
    swatches: ['#edf2f7', '#0284c7', '#a5b7cc'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '8px', '12px'],
    shadows: [SOFT_LIGHT_SHADOW, FLOAT_LIGHT_SHADOW],
    uiFont: FONT.dm, headingFont: FONT.manrope, monoFont: FONT.jetbrains,
    fontLabel: 'Manrope / JB Mono', weights: ['600', '400', '400'], headingTracking: '-0.015em',
  }),
  buildTheme({
    id: 'sakura-paper',
    label: 'Sakura Paper',
    category: 'Light & Editorial',
    isDark: false,
    bg: ['#f7f0f2', '#fcf8f9', '#f9f3f5', '#fffbfc', '#efe5e8', '#efe4e8', '#e5d6dc'],
    border: ['#dfcfd5', '#c7b1ba'],
    text: ['#2d1d24', '#5f4651', '#826773'],
    scroll: ['#d4bfc8', '#b99da9', '#d4bfc8'],
    syntax: ['#881337', '#6b21a8', '#0f766e', '#9a3412', '#be123c', '#15803d', '#1d4ed8', '#826773'],
    grid: ['#e7d9de', '#ba9faa'],
    swatches: ['#f7f0f2', '#be123c', '#c7b1ba'],
    borderWidth: '1px', borderStyle: 'solid', radii: ['5px', '8px', '12px'],
    shadows: ['0 2px 12px rgba(45,29,36,0.05)', '0 20px 44px -14px rgba(45,29,36,0.16)'],
    uiFont: FONT.lora, headingFont: FONT.fraunces, monoFont: FONT.victor,
    fontLabel: 'Fraunces / Victor', weights: ['600', '400', '400'], headingTracking: '-0.01em',
  }),
];

export const ACCENT_PRESETS: AccentPresetMeta[] = [
  { id: 'blue', label: 'Blue', primary: '#2f81f7', hover: '#4991fa', soft: 'rgba(47, 129, 247, 0.16)' },
  { id: 'cyan', label: 'Cyan', primary: '#0891b2', hover: '#06b6d4', soft: 'rgba(8, 145, 178, 0.16)' },
  { id: 'teal', label: 'Teal', primary: '#0d9488', hover: '#14b8a6', soft: 'rgba(13, 148, 136, 0.16)' },
  { id: 'emerald', label: 'Emerald', primary: '#10b981', hover: '#34d399', soft: 'rgba(16, 185, 129, 0.16)' },
  { id: 'amber', label: 'Amber', primary: '#d97706', hover: '#f59e0b', soft: 'rgba(217, 119, 6, 0.16)' },
  { id: 'indigo', label: 'Indigo', primary: '#4f46e5', hover: '#6366f1', soft: 'rgba(79, 70, 229, 0.16)' },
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
  const themeMeta = getThemePreset(theme);
  const accent = ACCENT_PRESETS.some((a) => a.id === raw.accent) ? raw.accent! : DEFAULT_PREFERENCES.accent;
  const uiFontOverride =
    typeof raw.uiFontOverride === 'string' && UI_FONT_OPTIONS.some((f) => f.id === raw.uiFontOverride)
      ? raw.uiFontOverride
      : 'theme';
  const monoFontOverride =
    typeof raw.monoFontOverride === 'string' && MONO_FONT_OPTIONS.some((f) => f.id === raw.monoFontOverride)
      ? raw.monoFontOverride
      : 'theme';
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
    isDark: themeMeta.isDark,
    accent,
    uiFontOverride,
    monoFontOverride,
    uiFontScale,
    editorFontSize,
    editorTabSize,
    editorWordWrap: typeof raw.editorWordWrap === 'boolean' ? raw.editorWordWrap : DEFAULT_PREFERENCES.editorWordWrap,
    editorLineNumbers:
      typeof raw.editorLineNumbers === 'boolean' ? raw.editorLineNumbers : DEFAULT_PREFERENCES.editorLineNumbers,
    editorLigatures:
      typeof raw.editorLigatures === 'boolean' ? raw.editorLigatures : DEFAULT_PREFERENCES.editorLigatures,
    sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : DEFAULT_PREFERENCES.sidebarOpen,
    fullscreenSidebarAware:
      typeof raw.fullscreenSidebarAware === 'boolean'
        ? raw.fullscreenSidebarAware
        : DEFAULT_PREFERENCES.fullscreenSidebarAware,
    fullscreenSidebarWidth:
      typeof raw.fullscreenSidebarWidth === 'number' && Number.isFinite(raw.fullscreenSidebarWidth)
        ? Math.max(260, Math.min(620, Math.round(raw.fullscreenSidebarWidth)))
        : DEFAULT_PREFERENCES.fullscreenSidebarWidth,
    viewMode:
      raw.viewMode === 'reference'
        ? 'reference'
        : raw.viewMode === 'gallery'
        ? 'gallery'
        : 'studio',
  };
}

let themeReadyScheduled = false;
let themeSwitchTimer: number | null = null;
let lastAppliedThemeId: ThemePresetId | null = null;

/**
 * Applies selected theme preset, structural tokens, accent palette, and typography
 * directly via CSS custom properties + Tailwind v4 `.dark` class toggle.
 */
export function applyWorkspaceTheme(prefs: WorkspacePreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const theme = getThemePreset(prefs.theme);
  const accent = getAccentPreset(prefs.accent);

  const isThemeChange = lastAppliedThemeId !== null && lastAppliedThemeId !== theme.id;
  if (isThemeChange) {
    root.classList.add('continuum-theme-switching');
    if (themeSwitchTimer !== null) window.clearTimeout(themeSwitchTimer);
    themeSwitchTimer = window.setTimeout(() => {
      root.classList.remove('continuum-theme-switching');
      themeSwitchTimer = null;
    }, 360);
  }
  lastAppliedThemeId = theme.id;

  root.classList.toggle('dark', theme.isDark);
  root.dataset.theme = theme.id;
  root.dataset.accent = accent.id;

  for (const [k, v] of Object.entries(theme.vars)) {
    root.style.setProperty(k, v);
  }

  // Apply explicit font overrides if user chose something other than 'theme'
  const uiOpt = UI_FONT_OPTIONS.find((f) => f.id === prefs.uiFontOverride);
  if (uiOpt && uiOpt.stack) {
    root.style.setProperty('--font-sans', uiOpt.stack);
    root.style.setProperty('--font-heading', uiOpt.stack);
  }
  const monoOpt = MONO_FONT_OPTIONS.find((f) => f.id === prefs.monoFontOverride);
  if (monoOpt && monoOpt.stack) {
    root.style.setProperty('--font-mono', monoOpt.stack);
  }

  root.style.setProperty('--accent-primary', accent.primary);
  root.style.setProperty('--accent-hover', accent.hover);
  root.style.setProperty('--accent-soft', accent.soft);
  root.style.setProperty('--ui-font-scale', String(prefs.uiFontScale));
  root.style.setProperty('--editor-font-size', `${prefs.editorFontSize}px`);
  root.style.setProperty('--editor-ligatures', prefs.editorLigatures ? 'normal' : 'none');
  root.style.setProperty(
    '--editor-features',
    prefs.editorLigatures ? (monoOpt?.ligatureFeatures ?? '"liga" 1, "calt" 1') : '"liga" 0, "calt" 0'
  );
  root.style.setProperty('--editor-variations', monoOpt?.variationSettings ?? 'normal');
  root.style.fontSize = `${16 * prefs.uiFontScale}px`;

  if (!themeReadyScheduled) {
    themeReadyScheduled = true;
    const enableReady = () => {
      root.dataset.themeReady = 'true';
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(enableReady));
    } else {
      window.setTimeout(enableReady, 32);
    }
  }
}

/**
 * Reads the target (post-transition) color for a CSS custom property so HTML5
 * canvas renderers never capture a stale mid-interpolation accent/theme color.
 */
export function getResolvedCssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const root = document.documentElement;
  if (name === '--accent-primary' || name === '--accent-hover' || name === '--accent-soft') {
    const accentId = root.dataset.accent as AccentColorId | undefined;
    if (accentId) {
      const preset = getAccentPreset(accentId);
      if (name === '--accent-primary') return preset.primary;
      if (name === '--accent-hover') return preset.hover;
      return preset.soft;
    }
  }
  const val = getComputedStyle(root).getPropertyValue(name).trim();
  return val || fallback;
}
