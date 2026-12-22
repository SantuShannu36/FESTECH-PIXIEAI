import {
  Archive,
  BarChart3,
  Code2,
  Database,
  Download,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
  Presentation,
  Sparkles,
  Table2,
} from 'lucide-react';
import type {
  AIConversionBlueprint,
  ConversionOptions,
  FormatRecommendation,
  OutputFormat,
} from '../../shared/types';

interface ConversionHubProps {
  recommendations: FormatRecommendation[];
  blueprint?: AIConversionBlueprint;
  options: ConversionOptions;
  busyFormat: OutputFormat | 'zip' | null;
  onChangeOptions: (next: ConversionOptions) => void;
  onConvert: (format: OutputFormat) => void;
  onPreview: (format: OutputFormat) => void;
  onDownloadZip: () => void;
}

const FORMAT_STYLES: Record<
  OutputFormat,
  { icon: typeof FileSpreadsheet; bg: string; text: string; border: string; glow: string }
> = {
  xlsx: {
    icon: FileSpreadsheet,
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    glow: 'rgba(16, 185, 129, 0.28)',
  },
  docx: {
    icon: FileText,
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
    glow: 'rgba(56, 189, 248, 0.28)',
  },
  pptx: {
    icon: Presentation,
    bg: 'bg-orange-50',
    text: 'text-orange-700',
    border: 'border-orange-200',
    glow: 'rgba(249, 115, 22, 0.28)',
  },
  pdf: {
    icon: FileText,
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-200',
    glow: 'rgba(244, 63, 94, 0.26)',
  },
  csv: {
    icon: Table2,
    bg: 'bg-teal-50',
    text: 'text-teal-700',
    border: 'border-teal-200',
    glow: 'rgba(20, 184, 166, 0.26)',
  },
  json: {
    icon: Code2,
    bg: 'bg-violet-50',
    text: 'text-violet-700',
    border: 'border-violet-200',
    glow: 'rgba(139, 92, 246, 0.28)',
  },
  sql: {
    icon: Database,
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-200',
    glow: 'rgba(245, 158, 11, 0.26)',
  },
  md: {
    icon: FileCode,
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-200',
    glow: 'rgba(148, 163, 184, 0.26)',
  },
  html: {
    icon: Globe,
    bg: 'bg-indigo-50',
    text: 'text-indigo-700',
    border: 'border-indigo-200',
    glow: 'rgba(99, 102, 241, 0.28)',
  },
};

export function ConversionHub({
  recommendations,
  blueprint,
  options,
  busyFormat,
  onChangeOptions,
  onConvert,
  onPreview,
  onDownloadZip,
}: ConversionHubProps) {
  const officeFormats = recommendations.filter((r) =>
    ['xlsx', 'docx', 'pptx'].includes(r.format),
  );
  const secondaryFormats = recommendations.filter(
    (r) => !['xlsx', 'docx', 'pptx'].includes(r.format),
  );

  return (
    <section className="rounded-2xl pixie-glass-card p-4 sm:p-5">
      {/* Header + Export Controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              AI-Recommended Conversion Formats
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Powered by AI Blueprints (Excel pivot formulas, Word KPI briefs &amp; PPTX category charts).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Export theme"
            value={options.theme || 'cobalt'}
            onChange={(e) =>
              onChangeOptions({
                ...options,
                theme: e.target.value as ConversionOptions['theme'],
              })
            }
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="cobalt">Theme: Cobalt</option>
            <option value="emerald">Theme: Emerald</option>
            <option value="midnight">Theme: Midnight</option>
            <option value="slate">Theme: Slate</option>
          </select>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeFormulas !== false}
              onChange={(e) => onChangeOptions({ ...options, includeFormulas: e.target.checked })}
              className="rounded border-slate-300 text-indigo-600"
            />
            Excel Formulas
          </label>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includePivotBreakdown !== false}
              onChange={(e) => onChangeOptions({ ...options, includePivotBreakdown: e.target.checked })}
              className="rounded border-slate-300 text-indigo-600"
            />
            Pivot Breakdown
          </label>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeSummary !== false}
              onChange={(e) => onChangeOptions({ ...options, includeSummary: e.target.checked })}
              className="rounded border-slate-300 text-indigo-600"
            />
            AI Summary
          </label>

          <button
            type="button"
            disabled={busyFormat !== null}
            onClick={onDownloadZip}
            className="inline-flex w-full sm:w-auto min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busyFormat === 'zip' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            Export All (.zip)
          </button>
        </div>
      </div>

      {/* AI Blueprint KPI + Group Breakdown Preview Strip */}
      {blueprint && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {blueprint.kpis.slice(0, 4).map((kpi, idx) => (
              <div
                key={idx}
                className="pixie-glass-pill inline-flex items-baseline gap-1.5 rounded-lg px-2.5 py-1 text-xs"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {kpi.label}
                </span>
                <span className="font-mono font-bold tabular-nums text-indigo-900">{kpi.value}</span>
              </div>
            ))}
          </div>
          {blueprint.breakdown && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 border border-indigo-100">
              <BarChart3 className="h-3.5 w-3.5" />
              Auto-Grouped by {blueprint.breakdown.groupColumnLabel} ({blueprint.breakdown.groups.length} groups)
            </div>
          )}
        </div>
      )}

      {/* Flagship Office Formats (.xlsx, .docx, .pptx) */}
      <div className="grid gap-3 md:grid-cols-3">
        {officeFormats.map((item, idx) => {
          const style = FORMAT_STYLES[item.format];
          const Icon = style.icon;
          const isBusy = busyFormat === item.format;
          const isTopPick = idx === 0;

          return (
            <div
              key={item.format}
              className="pixie-glass-subcard pixie-glass-spot pixie-fmt-card flex flex-col justify-between rounded-2xl p-4"
              style={{ ['--fmt-glow' as string]: style.glow }}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl border ${style.bg} ${style.text} ${style.border}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">{item.name}</span>
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          {item.extension}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600 tabular-nums">
                        <span>{item.score}% Match</span>
                        {isTopPick && (
                          <span className="pixie-shimmer-pill rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider">
                            Top Pick
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Animated match score meter */}
                <div className="mt-3 pixie-match-track" aria-hidden="true">
                  <div
                    className="pixie-match-fill"
                    style={{ width: `${Math.min(100, Math.max(25, item.score))}%` }}
                  />
                </div>

                <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">{item.reason}</p>
                <div className="mt-2.5 rounded-lg bg-slate-100/80 px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
                  {item.layoutPreview}
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyFormat !== null}
                  onClick={() => onConvert(item.format)}
                  className="pixie-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Convert &amp; Save
                </button>
                <button
                  type="button"
                  onClick={() => onPreview(item.format)}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  title={`Preview ${item.name}`}
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Additional Formats (.pdf, .csv, .json, .sql, .md, .html, .svg) */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {secondaryFormats.map((item) => {
          const style = FORMAT_STYLES[item.format];
          const Icon = style.icon;
          const isBusy = busyFormat === item.format;

          return (
            <div
              key={item.format}
              className="pixie-glass-subcard pixie-glass-spot pixie-fmt-card flex items-center justify-between gap-2 rounded-xl px-3 py-2.5"
              style={{ ['--fmt-glow' as string]: style.glow }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${style.bg} ${style.text} ${style.border}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-slate-900">{item.name}</span>
                    <span className="font-mono text-[10px] text-slate-500">{item.extension}</span>
                  </div>
                  <div className="truncate text-[10px] text-slate-500">
                    {item.score}% • {item.badge}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onPreview(item.format)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  title={`Preview ${item.extension}`}
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busyFormat !== null}
                  onClick={() => onConvert(item.format)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-indigo-600 hover:text-white disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Download className="h-3 w-3" />
                  )}
                  Export
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
