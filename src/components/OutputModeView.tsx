import { useEffect, useMemo, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Code2,
  Copy,
  Download,
  FileCheck2,
  FileText,
  Italic,
  ListChecks,
  Plus,
  Presentation,
  Trash2,
  Underline,
} from 'lucide-react';
import type {
  ConversionOptions,
  ExactBlock,
  ExactFormatStyle,
  OutputFormat,
  StructuredDataset,
  WorkspaceOutputMode,
} from '../../shared/types';

interface OutputModeViewProps {
  mode: Exclude<WorkspaceOutputMode, 'table' | 'poster'>;
  dataset: StructuredDataset;
  options: ConversionOptions;
  onChangeOptions: (next: ConversionOptions) => void;
  onUpdateDataset: (next: StructuredDataset) => void;
  onConvert: (format: OutputFormat) => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

function deriveBlocksFromText(text: string): ExactBlock[] {
  return text.replace(/\r\n/g, '\n').split('\n').map((line) => {
    const trimmed = line.trim();
    const isHeading =
      trimmed.length > 0 &&
      trimmed.length <= 64 &&
      !trimmed.endsWith('.') &&
      trimmed === trimmed.toUpperCase() &&
      /[A-Z]/.test(trimmed);
    return {
      text: line,
      size: isHeading ? 15 : 11,
      bold: isHeading,
      italic: false,
      underline: false,
      align: 'left',
      spaceAfter: trimmed === '' ? 8 : isHeading ? 6 : 3,
    };
  });
}

function cssFontForExact(ff: ExactFormatStyle['fontFamily']): string {
  switch (ff) {
    case 'serif': return '"Times New Roman", Times, Georgia, serif';
    case 'mono': return 'Consolas, "JetBrains Mono", ui-monospace, monospace';
    case 'arial': return 'Arial, Helvetica, sans-serif';
    default: return 'Calibri, "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif';
  }
}

function buildReadableText(dataset: StructuredDataset): string {
  if (dataset.rawTextPreview && dataset.rawTextPreview.trim().length > 0) {
    return dataset.rawTextPreview.trim();
  }
  const lines: string[] = [dataset.title];
  if (dataset.subtitle) lines.push(dataset.subtitle);
  lines.push('', dataset.summary);
  if (dataset.insights.length > 0) {
    lines.push('', 'Key Highlights:');
    dataset.insights.forEach((ins) => lines.push(`• ${ins}`));
  }
  if (dataset.rows.length > 0 && dataset.columns.length > 0) {
    lines.push('', 'Extracted Entries:');
    dataset.rows.slice(0, 40).forEach((row) => {
      const parts = dataset.columns
        .map((c) => {
          const val = row[c.key];
          return val !== null && val !== undefined && String(val).trim() !== ''
            ? `${c.label}: ${val}`
            : '';
        })
        .filter(Boolean);
      if (parts.length > 0) lines.push(`- ${parts.join(' | ')}`);
    });
  }
  return lines.join('\n');
}

function downloadPlainFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function OutputModeView({
  mode,
  dataset,
  options,
  onChangeOptions,
  onUpdateDataset,
  onConvert,
  onNotify,
}: OutputModeViewProps) {
  const [docText, setDocText] = useState(() => buildReadableText(dataset));
  const [exactBlocks, setExactBlocks] = useState<ExactBlock[]>(() =>
    dataset.exactBlocks && dataset.exactBlocks.length > 0
      ? dataset.exactBlocks
      : deriveBlocksFromText(buildReadableText(dataset)),
  );
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [exactPlainView, setExactPlainView] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const nextText = buildReadableText(dataset);
    setDocText(nextText);
    setExactBlocks(
      dataset.exactBlocks && dataset.exactBlocks.length > 0
        ? dataset.exactBlocks
        : deriveBlocksFromText(nextText),
    );
    setSelectedIdx(0);
  }, [dataset.id]);

  const exactStyle: Required<ExactFormatStyle> = {
    fontFamily: options.exactStyle?.fontFamily || 'sans',
    sizeScale: Math.min(1.5, Math.max(0.75, options.exactStyle?.sizeScale ?? 1)),
    lineSpacing: Math.min(2.0, Math.max(1.0, options.exactStyle?.lineSpacing ?? 1.25)),
    margin: options.exactStyle?.margin || 'normal',
  };

  const updateExactStyle = (patch: Partial<ExactFormatStyle>) => {
    onChangeOptions({
      ...options,
      exactStyle: {
        ...exactStyle,
        ...patch,
      },
    });
  };

  const commitBlocks = (next: ExactBlock[]) => {
    setExactBlocks(next);
    const joined = next.map((b) => b.text).join('\n');
    setDocText(joined);
    onUpdateDataset({ ...dataset, exactBlocks: next, rawTextPreview: joined });
  };

  const patchBlock = (idx: number, patch: Partial<ExactBlock>) => {
    const next = exactBlocks.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    commitBlocks(next);
  };

  const safeSlug = useMemo(
    () =>
      (dataset.title || 'pixie-output')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'pixie-output',
    [dataset.title],
  );

  const bulletPoints = useMemo(() => {
    const out: string[] = [];
    if (dataset.summary) out.push(dataset.summary);
    dataset.insights.forEach((i) => {
      if (i && !out.includes(i)) out.push(i);
    });
    (dataset.blueprint?.actionItems || []).forEach((a) => {
      if (a && !out.includes(a)) out.push(a);
    });
    if (out.length < 4 && docText) {
      docText
        .split(/\r?\n/)
        .map((l) => l.replace(/^[-•*]\s*/, '').trim())
        .filter((l) => l.length > 8 && !out.includes(l))
        .slice(0, 12)
        .forEach((l) => out.push(l));
    }
    return out;
  }, [dataset, docText]);

  const prettyJson = useMemo(
    () =>
      JSON.stringify(
        {
          title: dataset.title,
          subtitle: dataset.subtitle,
          summary: dataset.summary,
          contentKind: dataset.contentKind,
          insights: dataset.insights,
          extractedText: dataset.rawTextPreview || undefined,
          columns: dataset.columns,
          records: dataset.rows,
        },
        null,
        2,
      ),
    [dataset],
  );

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onNotify('success', `Copied ${label} to clipboard`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('error', 'Clipboard copy was blocked by your browser.');
    }
  };

  if (mode === 'exact') {
    const linesCount = exactBlocks.length;
    const wordCount = docText.trim() ? docText.trim().split(/\s+/).length : 0;
    const activeBlock = exactBlocks[selectedIdx] || exactBlocks[0];
    const sheetPadClass =
      exactStyle.margin === 'narrow'
        ? 'p-4 sm:p-6'
        : exactStyle.margin === 'wide'
          ? 'p-7 sm:p-14'
          : 'p-5 sm:p-10';

    return (
      <section className="rounded-2xl pixie-glass-card p-4 sm:p-5 space-y-3">
        {/* Header + Export Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-cyan-500" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Exact as in Image — Live Format Studio
              </h2>
              <p className="text-[11px] text-slate-500">
                {linesCount} lines • {wordCount} words — exact font size, bolding, alignment &amp; spacing match Word/PDF/HTML exports 1-to-1
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExactPlainView((v) => !v)}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              {exactPlainView ? 'Visual Sheet' : 'Plain Text'}
            </button>
            <button
              type="button"
              onClick={() => copyText(docText, 'exact text')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
            <button
              type="button"
              onClick={() => {
                downloadPlainFile(`${safeSlug}.txt`, docText, 'text/plain;charset=utf-8');
                onNotify('success', `Downloaded ${safeSlug}.txt`);
              }}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .TXT
            </button>
            <button
              type="button"
              onClick={() => onConvert('md')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .MD
            </button>
            <button
              type="button"
              onClick={() => onConvert('html')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .HTML
            </button>
            <button
              type="button"
              onClick={() => onConvert('docx')}
              className="pixie-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Exact .DOCX
            </button>
            <button
              type="button"
              onClick={() => onConvert('pdf')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Exact .PDF
            </button>
          </div>
        </div>

        {/* Format Options Toolbar (Sheet-wide + Per-Line Size / Bold / Italic / Underline / Align) */}
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          {/* Row 1: Sheet-wide Typography & Page Options */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Exact font family"
              value={exactStyle.fontFamily}
              onChange={(e) => updateExactStyle({ fontFamily: e.target.value as ExactFormatStyle['fontFamily'] })}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none"
            >
              <option value="sans">Font: Calibri / Sans</option>
              <option value="arial">Font: Arial / Helvetica</option>
              <option value="serif">Font: Times Serif</option>
              <option value="mono">Font: Consolas Mono</option>
            </select>

            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => updateExactStyle({ sizeScale: Math.max(0.75, +(exactStyle.sizeScale - 0.05).toFixed(2)) })}
                className="px-2 py-1 text-[11px] font-bold hover:bg-slate-100"
                title="Scale all font sizes smaller"
              >
                A-
              </button>
              <span className="border-x border-slate-200 px-2 py-1 font-mono text-[10px] font-semibold">
                {Math.round(exactStyle.sizeScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => updateExactStyle({ sizeScale: Math.min(1.5, +(exactStyle.sizeScale + 0.05).toFixed(2)) })}
                className="px-2 py-1 text-[11px] font-bold hover:bg-slate-100"
                title="Scale all font sizes larger"
              >
                A+
              </button>
            </div>

            <select
              aria-label="Exact line spacing"
              value={String(exactStyle.lineSpacing)}
              onChange={(e) => updateExactStyle({ lineSpacing: Number(e.target.value) })}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none"
            >
              <option value="1.1">Spacing: Compact (1.1)</option>
              <option value="1.25">Spacing: Normal (1.25)</option>
              <option value="1.5">Spacing: Relaxed (1.5)</option>
              <option value="1.8">Spacing: Double (1.8)</option>
            </select>

            <select
              aria-label="Exact page margins"
              value={exactStyle.margin}
              onChange={(e) => updateExactStyle({ margin: e.target.value as ExactFormatStyle['margin'] })}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none"
            >
              <option value="narrow">Margins: Narrow</option>
              <option value="normal">Margins: Normal</option>
              <option value="wide">Margins: Wide</option>
            </select>

            <select
              aria-label="Exact page size"
              value={options.pageSize || 'letter'}
              onChange={(e) => onChangeOptions({ ...options, pageSize: e.target.value as 'letter' | 'a4' })}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none"
            >
              <option value="letter">Page: Letter</option>
              <option value="a4">Page: A4</option>
            </select>
          </div>

          {/* Row 2: Selected Line Exact Formatting (Size pt, Bold, Italic, Underline, Align, Gap) */}
          {!exactPlainView && activeBlock && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200 pt-2 text-xs">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-indigo-700 px-1">
                Line {selectedIdx + 1}:
              </span>

              {/* Exact Point Size Control */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => patchBlock(selectedIdx, { size: Math.max(8, activeBlock.size - 1) })}
                  className="px-2 py-1 font-bold hover:bg-slate-100"
                  title="Decrease selected line font size"
                >
                  −
                </button>
                <span className="border-x border-slate-200 px-2 py-1 font-mono text-[11px] font-bold tabular-nums">
                  {activeBlock.size}pt
                </span>
                <button
                  type="button"
                  onClick={() => patchBlock(selectedIdx, { size: Math.min(40, activeBlock.size + 1) })}
                  className="px-2 py-1 font-bold hover:bg-slate-100"
                  title="Increase selected line font size"
                >
                  +
                </button>
              </div>

              {/* Quick Size Presets */}
              <div className="inline-flex items-center gap-1">
                {[
                  { label: 'Title', size: 22, bold: true },
                  { label: 'H2', size: 15, bold: true },
                  { label: 'Body', size: 11, bold: false },
                  { label: 'Small', size: 9, bold: false },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => patchBlock(selectedIdx, { size: preset.size, bold: preset.bold })}
                    className={`rounded-md border px-1.5 py-1 text-[10px] font-semibold transition ${
                      activeBlock.size === preset.size
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Bold / Italic / Underline */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => patchBlock(selectedIdx, { bold: !activeBlock.bold })}
                  aria-label="Toggle bold"
                  className={`p-1.5 transition ${activeBlock.bold ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                  title="Bold"
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => patchBlock(selectedIdx, { italic: !activeBlock.italic })}
                  aria-label="Toggle italic"
                  className={`border-x border-slate-200 p-1.5 transition ${activeBlock.italic ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                  title="Italic"
                >
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => patchBlock(selectedIdx, { underline: !activeBlock.underline })}
                  aria-label="Toggle underline"
                  className={`p-1.5 transition ${activeBlock.underline ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                  title="Underline"
                >
                  <Underline className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Alignment */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                {(
                  [
                    { a: 'left', icon: AlignLeft },
                    { a: 'center', icon: AlignCenter },
                    { a: 'right', icon: AlignRight },
                  ] as const
                ).map(({ a, icon: AIcon }) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => patchBlock(selectedIdx, { align: a })}
                    aria-label={`Align ${a}`}
                    className={`p-1.5 transition ${(activeBlock.align || 'left') === a ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                    title={`Align ${a}`}
                  >
                    <AIcon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>

              {/* Gap Below + Add / Delete Line */}
              <select
                aria-label="Space after line"
                value={String(activeBlock.spaceAfter ?? 4)}
                onChange={(e) => patchBlock(selectedIdx, { spaceAfter: Number(e.target.value) })}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:outline-none"
                title="Gap below selected line"
              >
                <option value="0">Gap 0pt</option>
                <option value="4">Gap 4pt</option>
                <option value="8">Gap 8pt</option>
                <option value="12">Gap 12pt</option>
                <option value="18">Gap 18pt</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  const next = [...exactBlocks];
                  next.splice(selectedIdx + 1, 0, {
                    text: '',
                    size: 11,
                    bold: false,
                    align: activeBlock.align || 'left',
                    spaceAfter: 4,
                  });
                  commitBlocks(next);
                  setSelectedIdx(selectedIdx + 1);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                title="Insert blank line below"
              >
                <Plus className="h-3 w-3" />
                Line
              </button>

              {exactBlocks.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = exactBlocks.filter((_, i) => i !== selectedIdx);
                    commitBlocks(next);
                    setSelectedIdx(Math.max(0, selectedIdx - 1));
                  }}
                  className="inline-flex items-center rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                  title="Delete selected line"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Visual Paper Sheet (WYSIWYG Exact Size & Bolding) OR Plain Text */}
        {exactPlainView ? (
          <textarea
            rows={15}
            aria-label="Exact transcribed text as in image"
            value={docText}
            onChange={(e) => {
              const val = e.target.value;
              setDocText(val);
              const nextBlocks = deriveBlocksFromText(val);
              setExactBlocks(nextBlocks);
              onUpdateDataset({ ...dataset, rawTextPreview: val, exactBlocks: nextBlocks });
            }}
            className="pixie-glass-input w-full rounded-xl p-4 font-mono text-xs sm:text-sm leading-relaxed text-slate-900 whitespace-pre-wrap focus:outline-none"
          />
        ) : (
          <div
            className={`mx-auto w-full max-w-3xl rounded-xl border border-slate-300 shadow-lg ${sheetPadClass}`}
            style={{
              backgroundColor: '#ffffff',
              color: '#0f172a',
              fontFamily: cssFontForExact(exactStyle.fontFamily),
              lineHeight: exactStyle.lineSpacing,
            }}
          >
            {exactBlocks.map((b, idx) => {
              const isSelected = idx === selectedIdx;
              const fontSizePt = +(b.size * exactStyle.sizeScale).toFixed(1);
              return (
                <div
                  key={idx}
                  onClick={() => setSelectedIdx(idx)}
                  className={`group rounded-md px-1.5 py-0.5 transition cursor-text ${
                    isSelected
                      ? 'ring-2 ring-cyan-500/70 bg-cyan-50/40'
                      : 'hover:bg-slate-100/70'
                  }`}
                  style={{
                    marginBottom: `${b.text.trim() === '' ? 8 : (b.spaceAfter ?? 4)}pt`,
                  }}
                >
                  <textarea
                    rows={Math.max(1, Math.ceil((b.text.length || 1) / Math.max(36, Math.round(78 * (11 / Math.max(8, fontSizePt))))))}
                    value={b.text}
                    placeholder="(blank line — type here)"
                    onFocus={() => setSelectedIdx(idx)}
                    onChange={(e) => patchBlock(idx, { text: e.target.value.replace(/\r?\n/g, ' ') })}
                    className="w-full resize-none overflow-hidden bg-transparent leading-snug focus:outline-none placeholder:text-slate-300 placeholder:italic"
                    style={{
                      fontSize: `${fontSizePt}pt`,
                      fontWeight: b.bold ? 700 : 400,
                      fontStyle: b.italic ? 'italic' : 'normal',
                      textDecoration: b.underline ? 'underline' : 'none',
                      textAlign: b.align || 'left',
                      color: '#0f172a',
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  if (mode === 'document') {
    const wordCount = docText.trim() ? docText.trim().split(/\s+/).length : 0;
    return (
      <section className="rounded-2xl pixie-glass-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-blue-500" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Clean Document View (Editable Text)
              </h2>
              <p className="text-[11px] text-slate-500">
                {wordCount} words • Kept as readable text instead of forced table rows
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => copyText(docText, 'document text')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
            <button
              type="button"
              onClick={() => {
                downloadPlainFile(`${safeSlug}.txt`, docText, 'text/plain;charset=utf-8');
                onNotify('success', `Downloaded ${safeSlug}.txt`);
              }}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .TXT
            </button>
            <button
              type="button"
              onClick={() => {
                downloadPlainFile(`${safeSlug}.md`, `# ${dataset.title}\n\n${docText}`, 'text/markdown;charset=utf-8');
                onNotify('success', `Downloaded ${safeSlug}.md`);
              }}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .MD
            </button>
            <button
              type="button"
              onClick={() => onConvert('docx')}
              className="pixie-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Word (.DOCX)
            </button>
            <button
              type="button"
              onClick={() => onConvert('pdf')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .PDF
            </button>
          </div>
        </div>

        <textarea
          rows={14}
          aria-label="Clean document text"
          value={docText}
          onChange={(e) => {
            const val = e.target.value;
            setDocText(val);
            onUpdateDataset({ ...dataset, rawTextPreview: val });
          }}
          className="pixie-glass-input w-full rounded-xl p-4 text-sm leading-relaxed text-slate-900 focus:outline-none"
        />
      </section>
    );
  }

  if (mode === 'notes') {
    const asMarkdown = `# ${dataset.title}\n\n${bulletPoints.map((b) => `- ${b}`).join('\n')}`;
    return (
      <section className="rounded-2xl pixie-glass-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-indigo-500" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Bullet Notes &amp; Key Takeaways
              </h2>
              <p className="text-[11px] text-slate-500">
                {bulletPoints.length} crisp bullet points ready to copy or share
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => copyText(bulletPoints.map((b) => `• ${b}`).join('\n'), 'bullet notes')}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              Copy Bullets
            </button>
            <button
              type="button"
              onClick={() => {
                downloadPlainFile(`${safeSlug}-notes.md`, asMarkdown, 'text/markdown;charset=utf-8');
                onNotify('success', `Downloaded ${safeSlug}-notes.md`);
              }}
              className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .MD
            </button>
            <button
              type="button"
              onClick={() => onConvert('pdf')}
              className="pixie-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              .PDF
            </button>
          </div>
        </div>

        <ul className="space-y-2">
          {bulletPoints.map((pt, idx) => (
            <li
              key={idx}
              className="pixie-glass-subcard flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm text-slate-800"
            >
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
              <span className="leading-relaxed">{pt}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  if (mode === 'slides') {
    const slides = [
      {
        num: 1,
        title: dataset.blueprint?.pptxHeadline || dataset.title,
        points: [dataset.subtitle || dataset.domainCategory, dataset.summary],
      },
      {
        num: 2,
        title: 'Key Metrics & Insights',
        points: [
          ...(dataset.blueprint?.kpis || []).slice(0, 4).map((k) => `${k.label}: ${k.value}`),
          ...dataset.insights.slice(0, 3),
        ],
      },
      {
        num: 3,
        title: 'Core Highlights / Records',
        points:
          dataset.rows.length > 0 && dataset.columns.length > 0
            ? dataset.rows.slice(0, 5).map((r) =>
                dataset.columns
                  .slice(0, 3)
                  .map((c) => `${r[c.key] ?? ''}`)
                  .filter(Boolean)
                  .join(' — '),
              )
            : bulletPoints.slice(0, 5),
      },
      {
        num: 4,
        title: 'Recommended Next Steps',
        points:
          dataset.blueprint?.actionItems && dataset.blueprint.actionItems.length > 0
            ? dataset.blueprint.actionItems
            : ['Review and verify extracted values.', 'Share exported deck with stakeholders.'],
      },
    ];

    return (
      <section className="rounded-2xl pixie-glass-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Presentation className="h-4 w-4 text-orange-500" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Presentation Slide Outline
              </h2>
              <p className="text-[11px] text-slate-500">
                Preview your slide flow &amp; export directly as PowerPoint (.pptx)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onConvert('pptx')}
            className="pixie-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Export PowerPoint (.PPTX)
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {slides.map((sl) => (
            <div key={sl.num} className="pixie-glass-subcard rounded-xl p-3.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-orange-600">
                  Slide {sl.num}
                </span>
              </div>
              <h3 className="font-display text-sm font-bold text-slate-900">{sl.title}</h3>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {sl.points.slice(0, 5).map((p, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    );
  }

  // JSON / Dev Data View
  return (
    <section className="rounded-2xl pixie-glass-card p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-violet-500" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              JSON &amp; Developer Payload
            </h2>
            <p className="text-[11px] text-slate-500">
              Clean structured schema, text &amp; records ready for APIs or databases
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => copyText(prettyJson, 'JSON payload')}
            className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            Copy JSON
          </button>
          <button
            type="button"
            onClick={() => onConvert('json')}
            className="pixie-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            .JSON
          </button>
          <button
            type="button"
            onClick={() => onConvert('sql')}
            className="pixie-glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            .SQL
          </button>
        </div>
      </div>

      <pre className="max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-950/90 p-4 font-mono text-xs text-cyan-100 leading-relaxed">
        {prettyJson}
      </pre>
    </section>
  );
}
