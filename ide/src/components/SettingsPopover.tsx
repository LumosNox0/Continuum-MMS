import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Code2,
  LayoutGrid,
  RotateCcw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_PREFERENCES,
  FontOption,
  getThemePreset,
  MONO_FONT_OPTIONS,
  THEME_CATEGORIES,
  THEME_PRESETS,
  ThemePresetMeta,
  UI_FONT_OPTIONS,
  WorkspacePreferences,
} from '../platform/preferences';

interface SettingsPopoverProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  prefs: WorkspacePreferences;
  onUpdate: (patch: Partial<WorkspacePreferences>) => void;
  onReset: () => void;
}

const UI_SCALE_OPTIONS = [
  { label: 'Compact', value: 0.92 },
  { label: 'Default', value: 1 },
  { label: 'Large', value: 1.08 },
];

const ShowcaseSpheres: React.FC<{ swatches: [string, string, string]; size?: 'sm' | 'md' }> = ({
  swatches,
  size = 'sm',
}) => {
  const cls = size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';
  return (
    <span className="flex items-center -space-x-1 shrink-0" aria-hidden="true">
      {swatches.map((hex, i) => (
        <span
          key={i}
          className={`${cls} rounded-full border border-black/30`}
          style={{
            backgroundColor: hex,
            boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.2)',
          }}
        />
      ))}
    </span>
  );
};

interface ThemeDropdownProps {
  value: ThemePresetMeta;
  onSelect: (theme: ThemePresetMeta) => void;
}

const ThemeDropdown: React.FC<ThemeDropdownProps> = ({ value, onSelect }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return THEME_CATEGORIES.map((category) => ({
      category,
      items: THEME_PRESETS.filter(
        (t) =>
          t.category === category &&
          (!q ||
            t.label.toLowerCase().includes(q) ||
            t.category.toLowerCase().includes(q) ||
            t.fontLabel.toLowerCase().includes(q))
      ),
    })).filter((g) => g.items.length > 0);
  }, [query]);

  const flatItems = useMemo(() => grouped.flatMap((g) => g.items), [grouped]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const idx = THEME_PRESETS.findIndex((t) => t.id === value.id);
    setActiveIndex(Math.max(0, idx));
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onDown);
    };
  }, [isOpen, value.id]);

  useEffect(() => {
    if (!isOpen) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-theme-idx="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (flatItems.length ? (prev + 1) % flatItems.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (flatItems.length ? (prev - 1 + flatItems.length) % flatItems.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = flatItems[activeIndex];
      if (target) {
        onSelect(target);
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
    }
  };

  let runningIndex = 0;

  return (
    <div ref={wrapRef} className="relative" onKeyDown={handleKeyDown}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Select theme, current ${value.label}`}
        onClick={() => setIsOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer"
        style={{
          backgroundColor: isOpen ? 'var(--bg-elevated)' : 'var(--bg-surface)',
          borderColor: isOpen ? 'var(--accent-primary)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        <span className="flex items-center gap-2 min-w-0">
          <ShowcaseSpheres swatches={value.swatches} size="md" />
          <span className="text-[11px] font-medium truncate">{value.label}</span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {value.isDark ? 'Dark' : 'Light'}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            style={{ color: 'var(--text-muted)' }}
          />
        </span>
      </button>

      {isOpen && (
        <div
          className="mt-1.5 rounded-md border overflow-hidden shadow-lg continuum-dropdown-in"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <Search className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              placeholder={`Filter ${THEME_PRESETS.length} themes...`}
              className="w-full bg-transparent text-[11px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear theme filter"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                }}
                className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div ref={listRef} role="listbox" aria-label="Theme presets" className="max-h-56 overflow-y-auto py-1">
            {grouped.length === 0 ? (
              <div className="px-3 py-3 text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>
                No themes match “{query}”
              </div>
            ) : (
              grouped.map((group, gIdx) => (
                <div
                  key={group.category}
                  className={gIdx > 0 ? 'mt-1 pt-1 border-t' : ''}
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div
                    className="px-2.5 py-1 text-[10px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {group.category}
                  </div>
                  {group.items.map((item) => {
                    const idx = runningIndex++;
                    const selected = item.id === value.id;
                    const focused = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        data-theme-idx={idx}
                        aria-selected={selected}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          onSelect(item);
                          setIsOpen(false);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
                        style={{
                          backgroundColor: selected
                            ? 'var(--accent-soft)'
                            : focused
                            ? 'var(--bg-elevated)'
                            : 'transparent',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <ShowcaseSpheres swatches={item.swatches} />
                          <span className="min-w-0">
                            <span className="block text-[11px] font-medium truncate leading-tight">
                              {item.label}
                            </span>
                            <span
                              className="block text-[9.5px] truncate leading-tight"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {item.fontLabel}
                            </span>
                          </span>
                        </span>
                        {selected && (
                          <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface FontDropdownProps {
  label: string;
  options: FontOption[];
  selectedId: string;
  swatches: [string, string, string];
  themeDefaultStack: string;
  onSelect: (id: string) => void;
}

const FontDropdown: React.FC<FontDropdownProps> = ({
  label,
  options,
  selectedId,
  swatches,
  themeDefaultStack,
  onSelect,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.id === selectedId) ?? options[0];

  useEffect(() => {
    if (!isOpen) return;
    const idx = options.findIndex((o) => o.id === selected.id);
    setActiveIndex(Math.max(0, idx));
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [isOpen, options, selected.id]);

  useEffect(() => {
    if (!isOpen) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-font-idx="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = options[activeIndex];
      if (target) {
        onSelect(target.id);
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
    }
  };

  const previewFont = selected.stack || themeDefaultStack;

  return (
    <div ref={wrapRef} className="space-y-1" onKeyDown={handleKeyDown}>
      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`${label}, current ${selected.label}`}
        onClick={() => setIsOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer"
        style={{
          backgroundColor: isOpen ? 'var(--bg-elevated)' : 'var(--bg-surface)',
          borderColor: isOpen ? 'var(--accent-primary)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        <span className="flex items-center gap-2 min-w-0">
          <ShowcaseSpheres swatches={swatches} />
          <span
            className="text-[11px] font-medium truncate"
            style={{ fontFamily: previewFont }}
          >
            {selected.label}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {isOpen && (
        <div
          ref={listRef}
          role="listbox"
          aria-label={label}
          className="max-h-48 overflow-y-auto py-1 rounded-md border shadow-lg continuum-dropdown-in"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.id === selected.id;
            const focused = idx === activeIndex;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                data-font-idx={idx}
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onSelect(opt.id);
                  setIsOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: isSelected
                    ? 'var(--accent-soft)'
                    : focused
                    ? 'var(--bg-elevated)'
                    : 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ShowcaseSpheres swatches={swatches} />
                  <span
                    className="text-[11px] truncate"
                    style={{ fontFamily: opt.stack || themeDefaultStack }}
                  >
                    {opt.label}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {opt.styleTag}
                  </span>
                  {isSelected && (
                    <Check className="w-3 h-3" style={{ color: 'var(--accent-primary)' }} />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const SettingsPopover: React.FC<SettingsPopoverProps> = ({
  open,
  onToggle,
  onClose,
  prefs,
  onUpdate,
  onReset,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const currentTheme = getThemePreset(prefs.theme);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        title="Settings (Themes, Fonts & Editor)"
        aria-label="Open workspace settings"
        aria-expanded={open}
        className="flex items-center justify-center w-8 h-8 rounded-md border continuum-btn-press cursor-pointer"
        style={{
          backgroundColor: open ? 'var(--bg-elevated)' : 'var(--bg-surface)',
          borderColor: open ? 'var(--accent-primary)' : 'var(--border-subtle)',
          color: open ? 'var(--text-primary)' : 'var(--text-secondary)',
        }}
      >
        <Settings
          className="w-4 h-4 transition-transform duration-200"
          style={{
            transform: open ? 'rotate(45deg)' : 'rotate(0deg)',
            transitionTimingFunction: 'var(--ease-out-snappy)',
          }}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Workspace settings"
          className="absolute right-0 mt-2 w-[328px] max-w-[calc(100vw-24px)] max-h-[84vh] overflow-y-auto continuum-scroll-gutter rounded-lg border shadow-2xl z-50 continuum-popover-in"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between px-3.5 py-2.5 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="theme-heading text-xs">Settings</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onReset}
                title="Reset preferences to default"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] hover:opacity-100 opacity-75 transition-opacity cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="p-0.5 rounded opacity-70 hover:opacity-100 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3.5 space-y-4 text-xs">
            {/* Workspace View Toggles */}
            <section className="space-y-2">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Workspace View
              </div>
              <div
                className="grid grid-cols-3 gap-1 p-1 rounded-md border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => onUpdate({ viewMode: 'studio' })}
                  className="flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: prefs.viewMode === 'studio' ? 'var(--bg-elevated)' : 'transparent',
                    color: prefs.viewMode === 'studio' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  Studio
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ viewMode: 'gallery' })}
                  className="flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: prefs.viewMode === 'gallery' ? 'var(--bg-elevated)' : 'transparent',
                    color: prefs.viewMode === 'gallery' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Gallery
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ viewMode: 'reference' })}
                  title="Language Reference"
                  aria-label="Language Reference"
                  className="flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: prefs.viewMode === 'reference' ? 'var(--bg-elevated)' : 'transparent',
                    color: prefs.viewMode === 'reference' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Ref
                </button>
              </div>
            </section>

            {/* Theme Selector Dropdown (36 full-character themes) */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Theme
                </span>
                <span className="text-[10px] font-mono-code tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {THEME_PRESETS.length} presets
                </span>
              </div>
              <ThemeDropdown
                value={currentTheme}
                onSelect={(theme) => onUpdate({ theme: theme.id, isDark: theme.isDark })}
              />
            </section>

            {/* Accent Color */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Accent Color
                </span>
                <span
                  className="text-[10.5px] font-medium"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  {ACCENT_PRESETS.find((a) => a.id === prefs.accent)?.label ?? 'Blue'}
                </span>
              </div>
              <div className="flex items-center flex-wrap gap-2">
                {ACCENT_PRESETS.map((a) => {
                  const active = prefs.accent === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      title={a.label}
                      aria-label={`Accent ${a.label}`}
                      aria-pressed={active}
                      onClick={() => onUpdate({ accent: a.id })}
                      className="relative flex items-center justify-center w-7 h-7 rounded-full border-2 cursor-pointer transition-all duration-150 hover:scale-110 active:scale-95"
                      style={{
                        backgroundColor: a.primary,
                        borderColor: active ? 'var(--text-primary)' : 'transparent',
                        boxShadow: active
                          ? `0 0 0 2px var(--bg-panel), 0 0 12px -2px ${a.primary}`
                          : `inset 0 1px 1px rgba(255,255,255,0.22)`,
                        transitionTimingFunction: 'var(--ease-out-snappy)',
                      }}
                    >
                      <Check
                        className={`w-3.5 h-3.5 text-white drop-shadow-sm transition-all duration-150 ${
                          active ? 'opacity-100 scale-100' : 'opacity-0 scale-50'
                        }`}
                        style={{ strokeWidth: 2.75 }}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Typography & Editor Preferences */}
            <section className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Fonts & Editor
              </div>

              <FontDropdown
                label="UI Font"
                options={UI_FONT_OPTIONS}
                selectedId={prefs.uiFontOverride}
                swatches={currentTheme.swatches}
                themeDefaultStack={currentTheme.vars['--font-sans']}
                onSelect={(id) => onUpdate({ uiFontOverride: id })}
              />

              <FontDropdown
                label="Editor Font"
                options={MONO_FONT_OPTIONS}
                selectedId={prefs.monoFontOverride}
                swatches={currentTheme.swatches}
                themeDefaultStack={currentTheme.vars['--font-mono']}
                onSelect={(id) => onUpdate({ monoFontOverride: id })}
              />

              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>UI Scale</span>
                  <span className="font-mono-code tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {Math.round(prefs.uiFontScale * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {UI_SCALE_OPTIONS.map((opt) => {
                    const active = Math.abs(prefs.uiFontScale - opt.value) < 0.02;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => onUpdate({ uiFontScale: opt.value })}
                        className="py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Editor Font Size</span>
                  <span className="font-mono-code tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                    {prefs.editorFontSize}px
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Editor font size"
                  min={11}
                  max={18}
                  step={1}
                  value={prefs.editorFontSize}
                  onChange={(e) => onUpdate({ editorFontSize: Number(e.target.value) })}
                  className="continuum-slider w-full"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Tab Width
                </span>
                <div className="flex items-center gap-1">
                  {([2, 4] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onUpdate({ editorTabSize: sz })}
                      className="w-9 py-1 rounded border font-mono-code text-[11px] cursor-pointer transition-colors"
                      style={{
                        backgroundColor: prefs.editorTabSize === sz ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: prefs.editorTabSize === sz ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        color: prefs.editorTabSize === sz ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdate({ editorLineNumbers: !prefs.editorLineNumbers })}
                  className="px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: prefs.editorLineNumbers ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: prefs.editorLineNumbers ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    color: prefs.editorLineNumbers ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Lines: {prefs.editorLineNumbers ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ editorWordWrap: !prefs.editorWordWrap })}
                  className="px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: prefs.editorWordWrap ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: prefs.editorWordWrap ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    color: prefs.editorWordWrap ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Wrap: {prefs.editorWordWrap ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ editorLigatures: !prefs.editorLigatures })}
                  title="Toggle programming font ligatures (=>, ==, !=, <=, >=, &&, ||)"
                  className="px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: prefs.editorLigatures ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: prefs.editorLigatures ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    color: prefs.editorLigatures ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Lig: {prefs.editorLigatures ? 'On' : 'Off'}
                </button>
              </div>

              <div
                className="flex items-center justify-between px-2.5 py-1.5 rounded border text-[11px]"
                style={{
                  backgroundColor: 'var(--bg-editor)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Ligature preview
                </span>
                <span
                  className="font-mono-code tracking-normal"
                  style={{
                    color: 'var(--syntax-directive)',
                    fontVariantLigatures: prefs.editorLigatures ? 'normal' : 'none',
                    fontFeatureSettings: prefs.editorLigatures ? '"liga" 1, "calt" 1' : '"liga" 0, "calt" 0',
                  }}
                >
                  =&gt; -&gt; == != &lt;= &gt;= &amp;&amp;
                </span>
              </div>
            </section>

            {/* Fullscreen Output Preferences */}
            <section className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Fullscreen
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Sidebar awareness
                  </div>
                  <div className="text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Slide and scale view left with margin when the sidebar opens
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.fullscreenSidebarAware}
                  aria-label="Fullscreen sidebar awareness"
                  onClick={() => onUpdate({ fullscreenSidebarAware: !prefs.fullscreenSidebarAware })}
                  className="shrink-0 px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: prefs.fullscreenSidebarAware ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: prefs.fullscreenSidebarAware ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    color: prefs.fullscreenSidebarAware ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {prefs.fullscreenSidebarAware ? 'On' : 'Off'}
                </button>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};

export { DEFAULT_PREFERENCES };
