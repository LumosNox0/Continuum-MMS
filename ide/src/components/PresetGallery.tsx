import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioWaveform,
  Copy,
  Film,
  Grid,
  Search,
  Spline,
  X,
} from 'lucide-react';
import { FbmslMediaKind, LanguagePackRegistry } from '@languages';
import { WorkspaceProgram } from '../data/presets';
import { getCachedThumbnail, renderPresetThumbnail } from '../engine/thumbnailRenderer';

interface PresetGalleryProps {
  presets: WorkspaceProgram[];
  packRegistry: LanguagePackRegistry;
  themeKey: string;
  activeId: string;
  onSelectPreset: (id: string) => void;
  onDuplicatePreset: (id: string) => void;
  onBackToStudio: () => void;
}

const DOMAIN_TABS: Array<{
  id: 'all' | FbmslMediaKind;
  label: string;
  Icon?: React.FC<{ className?: string }>;
}> = [
  { id: 'all', label: 'All' },
  { id: 'visual', label: 'Visual', Icon: Grid },
  { id: 'audio', label: 'Audio', Icon: AudioWaveform },
  { id: 'av', label: 'A/V', Icon: Film },
  { id: 'curve', label: 'Curves', Icon: Spline },
];

const DOMAIN_LABEL: Record<FbmslMediaKind, string> = {
  visual: 'Visual Field',
  audio: 'Audio Signal',
  av: 'Audio-Visual',
  curve: 'Parametric Curve',
};

const PresetCard: React.FC<{
  preset: WorkspaceProgram;
  packRegistry: LanguagePackRegistry;
  themeKey: string;
  isActive: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
}> = ({ preset, packRegistry, themeKey, isActive, onSelect, onDuplicate }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const packInstalled = packRegistry.has(preset.variant);
  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    packInstalled ? getCachedThumbnail(preset.id, themeKey) : null
  );
  const [failed, setFailed] = useState(!packInstalled);

  useEffect(() => {
    if (!packInstalled) {
      setThumbUrl(null);
      setFailed(true);
      return;
    }
    const cached = getCachedThumbnail(preset.id, themeKey);
    if (cached) {
      setThumbUrl(cached);
      setFailed(false);
      return;
    }
    setThumbUrl(null);
    setFailed(false);

    let active = true;
    let started = false;
    const trigger = () => {
      if (started || !active) return;
      started = true;
      void renderPresetThumbnail(preset, packRegistry, themeKey).then((url) => {
        if (!active) return;
        if (url) setThumbUrl(url);
        else setFailed(true);
      });
    };

    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      trigger();
      return () => {
        active = false;
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          trigger();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [preset, packRegistry, themeKey, packInstalled]);

  const DomainIcon =
    preset.domain === 'audio'
      ? AudioWaveform
      : preset.domain === 'av'
      ? Film
      : preset.domain === 'curve'
      ? Spline
      : Grid;

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className="group relative flex flex-col rounded-lg border overflow-hidden cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderColor: isActive ? 'var(--accent-primary)' : 'var(--border-subtle)',
        boxShadow: isActive ? '0 0 0 1px var(--accent-primary)' : 'var(--shadow-panel)',
      }}
      onMouseEnter={(e) => {
        if (!isActive) e.currentTarget.style.borderColor = 'var(--border-strong)';
      }}
      onMouseLeave={(e) => {
        if (!isActive) e.currentTarget.style.borderColor = 'var(--border-subtle)';
      }}
    >
      <div
        className="relative aspect-[16/10] w-full overflow-hidden border-b flex items-center justify-center"
        style={{
          backgroundColor: 'var(--canvas-bg)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={preset.name}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            loading="lazy"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <DomainIcon className="w-5 h-5 opacity-60" />
            <span className="text-[10px] font-mono-code">
              {!packInstalled
                ? `${preset.variant.toUpperCase()} pack not installed`
                : failed
                ? 'Preview unavailable'
                : 'Rendering…'}
            </span>
          </div>
        )}

        <button
          type="button"
          aria-label={`Duplicate ${preset.name} to workspace`}
          title="Duplicate to workspace"
          onClick={(e) => {
            e.stopPropagation();
            onDuplicate();
          }}
          className="absolute top-2 right-2 flex items-center justify-center w-7 h-7 rounded-md border opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 flex flex-col gap-1.5 min-w-0">
        <div className="flex items-start justify-between gap-2 min-w-0">
          <h3
            className="text-xs font-semibold truncate"
            style={{ color: 'var(--text-primary)' }}
            title={preset.name}
          >
            {preset.name}
          </h3>
          <span
            className="font-mono-code text-[10px] shrink-0 px-1.5 py-0.5 rounded border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color:
                preset.variant === 'mslc' ? 'var(--syntax-directive)' : 'var(--accent-primary)',
            }}
          >
            .{preset.variant}
          </span>
        </div>
        <div
          className="flex items-center justify-between gap-2 text-[11px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="flex items-center gap-1.5 truncate">
            <DomainIcon className="w-3 h-3 shrink-0" />
            <span className="truncate">{DOMAIN_LABEL[preset.domain]}</span>
          </span>
          <span className="font-mono-code text-[10px] truncate opacity-75">
            {preset.filename}
          </span>
        </div>
      </div>
    </div>
  );
};

export const PresetGallery: React.FC<PresetGalleryProps> = ({
  presets,
  packRegistry,
  themeKey,
  activeId,
  onSelectPreset,
  onDuplicatePreset,
  onBackToStudio,
}) => {
  const [domainFilter, setDomainFilter] = useState<'all' | FbmslMediaKind>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return presets
      .filter((p) => {
        if (domainFilter !== 'all' && p.domain !== domainFilter) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.filename.toLowerCase().includes(q) ||
          p.domain.toLowerCase().includes(q) ||
          p.variant.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aAvail = packRegistry.has(a.variant) ? 0 : 1;
        const bAvail = packRegistry.has(b.variant) ? 0 : 1;
        if (aAvail !== bAvail) return aAvail - bAvail;
        return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
      });
  }, [presets, packRegistry, domainFilter, query]);

  return (
    <div
      className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {/* Top Toolbar */}
      <div
        className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b"
        style={{
          backgroundColor: 'var(--bg-header)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToStudio}
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium cursor-pointer transition-colors shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Studio
          </button>
          <div className="min-w-0">
            <h1
              className="text-sm font-semibold truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              Preset Gallery
            </h1>
            <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {filtered.length} of {presets.length} live-rendered presets · Click any card to open in Studio
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Domain filter buttons */}
          <div
            role="tablist"
            aria-label="Filter presets by domain"
            className="flex items-center gap-0.5 p-0.5 rounded-md border"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {DOMAIN_TABS.map(({ id, label, Icon }) => {
              const active = domainFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDomainFilter(id)}
                  className="flex items-center gap-1.5 h-7 px-2.5 rounded text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {Icon && <Icon className="w-3 h-3" />}
                  {label}
                </button>
              );
            })}
          </div>

          {/* Search box */}
          <div className="relative flex items-center">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search presets…"
              aria-label="Search presets"
              className="h-8 w-52 pl-8 pr-7 rounded-md border text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute right-2 flex items-center justify-center w-4 h-4 rounded cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Responsive Card Grid */}
      <div className="flex-1 overflow-y-auto continuum-scroll-gutter px-6 py-6">
        {filtered.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center py-20 text-center gap-2"
            style={{ color: 'var(--text-muted)' }}
          >
            <Search className="w-6 h-6 opacity-50" />
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              No presets match your filter
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDomainFilter('all');
              }}
              className="mt-1 h-7 px-3 rounded border text-xs cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-w-[1600px] mx-auto">
            {filtered.map((preset) => (
              <PresetCard
                key={preset.id}
                preset={preset}
                packRegistry={packRegistry}
                themeKey={themeKey}
                isActive={preset.id === activeId}
                onSelect={() => onSelectPreset(preset.id)}
                onDuplicate={() => onDuplicatePreset(preset.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
