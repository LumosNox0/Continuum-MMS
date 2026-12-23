import React, { useEffect, useRef } from 'react';
import { BookOpen, Code2, PanelLeft, RotateCcw, Settings, X } from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_PREFERENCES,
  THEME_PRESETS,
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

export const SettingsPopover: React.FC<SettingsPopoverProps> = ({
  open,
  onToggle,
  onClose,
  prefs,
  onUpdate,
  onReset,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);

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
        title="Settings (Themes, View & Editor)"
        aria-label="Open workspace settings"
        aria-expanded={open}
        className="flex items-center justify-center w-8 h-8 rounded-md border transition-colors cursor-pointer"
        style={{
          backgroundColor: open ? 'var(--bg-elevated)' : 'var(--bg-surface)',
          borderColor: open ? 'var(--accent-primary)' : 'var(--border-subtle)',
          color: open ? 'var(--text-primary)' : 'var(--text-secondary)',
        }}
      >
        <Settings className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Workspace settings"
          className="absolute right-0 mt-2 w-[310px] max-h-[82vh] overflow-y-auto rounded-lg border shadow-2xl z-50"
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
            <span className="text-xs font-semibold tracking-tight">Settings</span>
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
            {/* Workspace View Toggles (moved from top bar) */}
            <section className="space-y-2">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Workspace View
              </div>
              <div
                className="grid grid-cols-2 gap-1 p-1 rounded-md border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => onUpdate({ viewMode: 'studio' })}
                  className="flex items-center justify-center gap-1.5 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer"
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
                  onClick={() => onUpdate({ viewMode: 'reference' })}
                  className="flex items-center justify-center gap-1.5 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: prefs.viewMode === 'reference' ? 'var(--bg-elevated)' : 'transparent',
                    color: prefs.viewMode === 'reference' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Reference
                </button>
              </div>
              <button
                type="button"
                onClick={() => onUpdate({ sidebarOpen: !prefs.sidebarOpen })}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2 text-[11px]">
                  <PanelLeft className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
                  Explorer Sidebar
                </span>
                <span
                  className="font-mono-code text-[10px]"
                  style={{ color: prefs.sidebarOpen ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                >
                  {prefs.sidebarOpen ? 'Shown' : 'Hidden'}
                </span>
              </button>
            </section>

            {/* Theme Presets */}
            <section className="space-y-2">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Theme
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {THEME_PRESETS.map((t) => {
                  const active = prefs.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdate({ theme: t.id })}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                      }}
                    >
                      <span className="flex items-center -space-x-1 shrink-0">
                        {t.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-3 h-3 rounded-full border border-black/25"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                      <span className="text-[11px] font-medium truncate">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Accent Color */}
            <section className="space-y-2">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Accent Color
              </div>
              <div className="flex items-center gap-2">
                {ACCENT_PRESETS.map((a) => {
                  const active = prefs.accent === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      title={a.label}
                      aria-label={`Accent ${a.label}`}
                      onClick={() => onUpdate({ accent: a.id })}
                      className="w-7 h-7 rounded-full border-2 transition-transform hover:scale-105 cursor-pointer"
                      style={{
                        backgroundColor: a.primary,
                        borderColor: active ? 'var(--text-primary)' : 'transparent',
                        boxShadow: active ? '0 0 0 2px var(--bg-panel)' : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </section>

            {/* Typography & Editor Preferences */}
            <section className="space-y-2.5 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Font & Editor
              </div>

              <div className="space-y-1">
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

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdate({ editorLineNumbers: !prefs.editorLineNumbers })}
                  className="px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: prefs.editorLineNumbers ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: prefs.editorLineNumbers ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    color: prefs.editorLineNumbers ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Line Nos: {prefs.editorLineNumbers ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ editorWordWrap: !prefs.editorWordWrap })}
                  className="px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: prefs.editorWordWrap ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: prefs.editorWordWrap ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    color: prefs.editorWordWrap ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Wrap: {prefs.editorWordWrap ? 'On' : 'Off'}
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
