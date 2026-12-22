import { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, RotateCcw, Sun, Type } from 'lucide-react';
import type { ConversionOptions } from '../../shared/types';

export type WebsiteThemeId = 'daylight' | 'midnight' | 'ocean' | 'emerald' | 'sunset';
export type WebsiteFontId = 'inter' | 'poppins' | 'space' | 'lora' | 'mono' | 'system';

export interface AppearanceSettings {
  theme: WebsiteThemeId;
  fontFamily: WebsiteFontId;
  fontSize: number; // px for html root (12..21)
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'midnight',
  fontFamily: 'inter',
  fontSize: 16,
};

export const WEBSITE_THEMES: Array<{
  id: WebsiteThemeId;
  name: string;
  mode: 'light' | 'dark';
  bgHex: string;
  accentHex: string;
  exportTheme: NonNullable<ConversionOptions['theme']>;
}> = [
  { id: 'daylight', name: 'Daylight', mode: 'light', bgHex: '#f8fafc', accentHex: '#4f46e5', exportTheme: 'cobalt' },
  { id: 'midnight', name: 'Midnight', mode: 'dark', bgHex: '#0b1120', accentHex: '#6366f1', exportTheme: 'midnight' },
  { id: 'ocean', name: 'Ocean', mode: 'dark', bgHex: '#06131f', accentHex: '#0ea5e9', exportTheme: 'slate' },
  { id: 'emerald', name: 'Emerald', mode: 'light', bgHex: '#f2fbf7', accentHex: '#059669', exportTheme: 'emerald' },
  { id: 'sunset', name: 'Warm Paper', mode: 'light', bgHex: '#fcf8f2', accentHex: '#d97706', exportTheme: 'slate' },
];

export const WEBSITE_FONTS: Array<{
  id: WebsiteFontId;
  label: string;
  tag: string;
  sans: string;
  display: string;
}> = [
  {
    id: 'inter',
    label: 'Inter + Jakarta',
    tag: 'Modern UI',
    sans: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    display: "'Plus Jakarta Sans', 'Inter', sans-serif",
  },
  {
    id: 'poppins',
    label: 'Poppins',
    tag: 'Geometric',
    sans: "'Poppins', 'Inter', sans-serif",
    display: "'Poppins', sans-serif",
  },
  {
    id: 'space',
    label: 'DM + Space',
    tag: 'Tech Editorial',
    sans: "'DM Sans', 'Inter', sans-serif",
    display: "'Space Grotesk', 'DM Sans', sans-serif",
  },
  {
    id: 'lora',
    label: 'Lora Serif',
    tag: 'Academic',
    sans: "'Lora', Georgia, serif",
    display: "'Lora', Georgia, serif",
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    tag: 'Developer',
    sans: "'JetBrains Mono', ui-monospace, monospace",
    display: "'JetBrains Mono', ui-monospace, monospace",
  },
  {
    id: 'system',
    label: 'System Native',
    tag: 'OS Crisp',
    sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    display: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
];

export const FONT_SIZE_PRESETS = [
  { label: 'Compact', size: 13 },
  { label: 'Default', size: 16 },
  { label: 'Large', size: 18 },
  { label: 'XL', size: 20 },
];

const THEME_BAR_COLORS: Record<WebsiteThemeId, string> = {
  daylight: '#eef2ff',
  midnight: '#050814',
  ocean: '#03101d',
  emerald: '#e6f7ef',
  sunset: '#faf0e4',
};

export function applyAppearanceToDocument(settings: AppearanceSettings) {
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', THEME_BAR_COLORS[settings.theme] || '#050814');
  }
  const font = WEBSITE_FONTS.find((f) => f.id === settings.fontFamily) || WEBSITE_FONTS[0];
  root.style.setProperty('--ui-font-sans', font.sans);
  root.style.setProperty('--ui-font-display', font.display);
  const clamped = Math.min(22, Math.max(12, settings.fontSize));
  root.style.setProperty('--ui-root-font-size', `${clamped}px`);
  root.style.fontSize = `${clamped}px`;
}

interface AppearanceMenuProps {
  settings: AppearanceSettings;
  onChange: (next: AppearanceSettings) => void;
}

export function AppearanceMenu({ settings, onChange }: AppearanceMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  const activeTheme = WEBSITE_THEMES.find((t) => t.id === settings.theme) || WEBSITE_THEMES[0];
  const isDark = activeTheme.mode === 'dark';

  const adjustSize = (delta: number) => {
    const nextSize = Math.min(22, Math.max(12, settings.fontSize + delta));
    onChange({ ...settings, fontSize: nextSize });
  };

  return (
    <div ref={wrapRef} className="relative flex items-center gap-1.5">
      {/* Quick Dark/Light Toggle */}
      <button
        type="button"
        onClick={() =>
          onChange({
            ...settings,
            theme: isDark ? 'daylight' : 'midnight',
          })
        }
        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
        title={isDark ? 'Switch to Daylight theme' : 'Switch to Midnight dark theme'}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        {isDark ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-slate-600" />}
      </button>

      {/* Quick Font Size Steppers */}
      <div className="hidden sm:inline-flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => adjustSize(-1)}
          disabled={settings.fontSize <= 12}
          className="px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          title="Decrease website font size"
          aria-label="Decrease font size"
        >
          A-
        </button>
        <span className="border-x border-slate-200 px-2 py-1 font-mono text-[10px] font-semibold text-slate-600">
          {settings.fontSize}px
        </span>
        <button
          type="button"
          onClick={() => adjustSize(1)}
          disabled={settings.fontSize >= 22}
          className="px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          title="Increase website font size"
          aria-label="Increase font size"
        >
          A+
        </button>
      </div>

      {/* Main Theme + Font Popover Trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Theme and fonts"
        className="inline-flex h-8 sm:h-auto items-center gap-1.5 sm:gap-2 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
        aria-expanded={open}
      >
        <span
          className="h-3 w-3 rounded-full border border-slate-300 shrink-0"
          style={{ backgroundColor: activeTheme.accentHex }}
        />
        <Palette className="h-3.5 w-3.5 text-indigo-600" />
        <span className="hidden md:inline">Theme &amp; Fonts</span>
      </button>

      {/* Floating Customization Popover (full-width sheet on mobile, dropdown on desktop) */}
      {open && (
        <div className="pixie-glass-popover fixed left-3 right-3 top-20 z-50 max-h-[75dvh] overflow-y-auto rounded-2xl p-4 sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-indigo-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                Website Appearance
              </span>
            </div>
            <button
              type="button"
              onClick={() => onChange(DEFAULT_APPEARANCE)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          {/* 1. Theme Selector */}
          <div className="mb-4">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Color Theme
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {WEBSITE_THEMES.map((t) => {
                const selected = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onChange({ ...settings, theme: t.id })}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 transition ${
                      selected
                        ? 'border-indigo-300 bg-indigo-50 ring-2 ring-indigo-500/30'
                        : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 shadow-2xs"
                      style={{
                        background: `linear-gradient(135deg, ${t.bgHex} 50%, ${t.accentHex} 50%)`,
                      }}
                    >
                      {selected && <Check className="h-3 w-3 text-white drop-shadow" />}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-800 leading-tight text-center">
                      {t.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Font Family Selector */}
          <div className="mb-4">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Type className="h-3.5 w-3.5" />
              Font Family
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {WEBSITE_FONTS.map((font) => {
                const selected = settings.fontFamily === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => onChange({ ...settings, fontFamily: font.id })}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                      selected
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300'
                    }`}
                    style={{ fontFamily: font.sans }}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold">{font.label}</div>
                      <div className="text-[10px] opacity-70">{font.tag}</div>
                    </div>
                    <span className="ml-2 text-sm font-bold opacity-80">Aa</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Font Size Changer */}
          <div>
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <span>Font Size</span>
              <span className="font-mono text-indigo-600">{settings.fontSize}px</span>
            </div>

            <div className="flex items-center gap-3 mb-2.5">
              <span className="text-xs font-bold text-slate-400">A</span>
              <input
                type="range"
                aria-label="Website font size slider"
                min={12}
                max={22}
                step={1}
                value={settings.fontSize}
                onChange={(e) => onChange({ ...settings, fontSize: Number(e.target.value) })}
                className="flex-1 accent-indigo-600 cursor-pointer"
              />
              <span className="text-base font-bold text-slate-700">A</span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {FONT_SIZE_PRESETS.map((preset) => {
                const selected = settings.fontSize === preset.size;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChange({ ...settings, fontSize: preset.size })}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                      selected
                        ? 'border-indigo-300 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
