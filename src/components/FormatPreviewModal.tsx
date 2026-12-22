import { Copy, Check, Download, FileText, X } from 'lucide-react';
import { useState } from 'react';
import type { PreviewResponse } from '../api/client';
import type { FormatRecommendation, OutputFormat, StructuredDataset } from '../../shared/types';

interface FormatPreviewModalProps {
  preview: PreviewResponse | null;
  recommendation?: FormatRecommendation;
  dataset: StructuredDataset;
  loading: boolean;
  onDownload: (format: OutputFormat) => void;
  onClose: () => void;
}

export function FormatPreviewModal({
  preview,
  recommendation,
  dataset,
  loading,
  onDownload,
  onClose,
}: FormatPreviewModalProps) {
  const [copied, setCopied] = useState(false);

  if (!loading && !preview) return null;

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  const handleCopy = async () => {
    if (!preview?.previewText) return;
    await navigator.clipboard.writeText(preview.previewText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-2.5 sm:p-4">
      <div className="pixie-glass-popover flex max-h-[92dvh] w-full max-w-4xl flex-col rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-xs font-bold uppercase text-white">
              {preview?.format || '...'}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {preview?.filename || 'Generating Live Preview...'}
              </h3>
              <p className="text-xs text-slate-500">
                {recommendation?.name || 'Converted File'} {preview ? `• ${formatSize(preview.byteSize)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {preview?.previewText && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
            {preview && (
              <button
                type="button"
                onClick={() => onDownload(preview.format)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Download className="h-3.5 w-3.5" />
                Download {preview.format.toUpperCase()}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="pixie-scroll-touch flex-1 overflow-auto p-3.5 sm:p-6 bg-slate-50/50">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent mb-3" />
              <p className="text-sm font-medium">Rendering live {recommendation?.extension || ''} artifact...</p>
            </div>
          ) : preview?.format === 'html' && preview.previewText ? (
            <iframe
              title="HTML Conversion Preview"
              sandbox="allow-scripts"
              srcDoc={preview.previewText}
              className="h-[58vh] w-full rounded-xl border border-slate-200 bg-white"
            />
          ) : preview?.previewText ? (
            <pre className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
              {preview.previewText}
            </pre>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-indigo-950 mb-1">
                  <FileText className="h-4 w-4 text-indigo-600" />
                  Compiled Binary Office Package Verified ({preview ? formatSize(preview.byteSize) : ''})
                </div>
                <p className="text-xs text-indigo-900 leading-relaxed">
                  {recommendation?.layoutPreview || 'Styled multi-section document ready for download.'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                  Included Content Blueprint
                </h4>
                <div className="space-y-3 text-sm text-slate-700">
                  <div>
                    <span className="font-semibold text-slate-900">Title:</span> {dataset.title}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">Summary:</span> {dataset.summary}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">Columns ({dataset.columns.length}):</span>{' '}
                    {dataset.columns.map((c) => c.label).join(', ')}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">Rows Included:</span> {dataset.rows.length} records
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
