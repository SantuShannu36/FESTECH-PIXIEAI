import { useState } from 'react';
import {
  ArrowRight,
  Code2,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Presentation,
  Sparkles,
  Table2,
  Zap,
} from 'lucide-react';
import type { StructuredDataset, WorkspaceOutputMode } from '../../shared/types';

interface OutputChoiceCardProps {
  dataset: StructuredDataset;
  sourceImageUrl: string | null;
  onSelectMode: (mode: WorkspaceOutputMode) => void;
  onCustomTransform: (instruction: string) => void;
}

const CHOICE_OPTIONS: Array<{
  mode: WorkspaceOutputMode;
  title: string;
  desc: string;
  formats: string;
  icon: typeof Table2;
  badgeColor: string;
  glow: string;
}> = [
  {
    mode: 'exact',
    title: 'Exact as in Image',
    desc: 'Keep every word, heading, punctuation & line break verbatim — zero table conversion or summary.',
    formats: 'DOCX • PDF • HTML • MD • TXT',
    icon: FileCheck2,
    badgeColor: 'text-cyan-700 bg-cyan-50 border-cyan-200',
    glow: 'rgba(6, 182, 212, 0.30)',
  },
  {
    mode: 'table',
    title: 'Structured Table',
    desc: 'Organize into editable rows & columns with live Excel formulas & pivot analytics.',
    formats: 'XLSX • CSV • SQL',
    icon: Table2,
    badgeColor: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    glow: 'rgba(16, 185, 129, 0.28)',
  },
  {
    mode: 'document',
    title: 'Clean Document',
    desc: 'Keep natural paragraphs, headings & prose instead of forcing rows and columns.',
    formats: 'DOCX • PDF • MD • TXT',
    icon: FileText,
    badgeColor: 'text-blue-700 bg-blue-50 border-blue-200',
    glow: 'rgba(56, 189, 248, 0.28)',
  },
  {
    mode: 'notes',
    title: 'Bullet Notes & Summary',
    desc: 'Turn the content into crisp bullet points, key insights & action items.',
    formats: 'COPY • MD • PDF • DOCX',
    icon: ListChecks,
    badgeColor: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    glow: 'rgba(99, 102, 241, 0.28)',
  },
  {
    mode: 'slides',
    title: 'Presentation Slides',
    desc: 'Structure into slide-by-slide outlines & charts ready for PowerPoint.',
    formats: 'PPTX DECK',
    icon: Presentation,
    badgeColor: 'text-orange-700 bg-orange-50 border-orange-200',
    glow: 'rgba(249, 115, 22, 0.28)',
  },
  {
    mode: 'json',
    title: 'JSON / Dev Data',
    desc: 'Clean structured payload with schema metadata, copy & SQL/JSON download.',
    formats: 'JSON • SQL • CSV',
    icon: Code2,
    badgeColor: 'text-violet-700 bg-violet-50 border-violet-200',
    glow: 'rgba(139, 92, 246, 0.28)',
  },
  {
    mode: 'poster',
    title: 'Infographic Poster',
    desc: 'Run Python NLP sentiment/keywords and generate a 1600×1000 PNG poster.',
    formats: 'PYTHON AI • PNG',
    icon: ImageIcon,
    badgeColor: 'text-rose-700 bg-rose-50 border-rose-200',
    glow: 'rgba(244, 63, 94, 0.28)',
  },
];

export function OutputChoiceCard({
  dataset,
  sourceImageUrl,
  onSelectMode,
  onCustomTransform,
}: OutputChoiceCardProps) {
  const [customGoal, setCustomGoal] = useState('');

  const suggestedMode: WorkspaceOutputMode =
    dataset.contentKind === 'document'
      ? 'document'
      : dataset.contentKind === 'notes'
        ? 'notes'
        : dataset.contentKind === 'table' || (dataset.columns.length >= 3 && dataset.rows.length >= 2)
          ? 'table'
          : 'document';

  const previewSnippet = (dataset.rawTextPreview || dataset.summary || '')
    .trim()
    .slice(0, 420);

  const handleCustomSubmit = () => {
    const trimmed = customGoal.trim();
    if (!trimmed) return;
    onCustomTransform(trimmed);
  };

  return (
    <div className="mx-auto max-w-5xl px-3.5 py-5 sm:px-6 sm:py-8">
      <div className="pixie-glass-card pixie-glass-spot rounded-3xl p-4 sm:p-7 space-y-6">
        {/* Source Read Preview Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-start">
          {sourceImageUrl && (
            <div className="shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950/10 md:w-44">
              <img
                src={sourceImageUrl}
                alt={dataset.sourceFilename}
                className="h-32 w-full object-cover md:h-36"
              />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                <Sparkles className="h-3 w-3" />
                Finished Reading
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 truncate max-w-[220px]">
                {dataset.sourceFilename}
              </span>
              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                {dataset.confidence}% Confidence
              </span>
              {dataset.processingMs !== undefined && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                  <Zap className="h-3 w-3 text-amber-500" />
                  {dataset.processingMs}ms
                </span>
              )}
            </div>

            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900">
              How would you like to use this?
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Choose whether to keep <span className="font-semibold text-slate-900">“{dataset.title}”</span> <span className="font-semibold text-cyan-600">exactly as seen in the image</span>, convert to a table, clean document, notes, slides, JSON, or poster. Every export matches what you see here.
            </p>

            {previewSnippet && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 max-h-24 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {previewSnippet}
                {(dataset.rawTextPreview || dataset.summary || '').length > 420 ? '…' : ''}
              </div>
            )}
          </div>
        </div>

        {/* 6 Interactive Output Mode Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CHOICE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isSuggested = opt.mode === suggestedMode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => onSelectMode(opt.mode)}
                className="pixie-glass-subcard pixie-glass-spot pixie-fmt-card group flex flex-col justify-between rounded-2xl p-4 text-left"
                style={{ ['--fmt-glow' as string]: opt.glow }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl border ${opt.badgeColor}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    {isSuggested && (
                      <span className="pixie-shimmer-pill rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                        AI Best Fit
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="font-display text-sm sm:text-base font-bold text-slate-900 group-hover:text-indigo-600 transition">
                      {opt.title}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{opt.desc}</p>
                </div>

                <div className="mt-3 flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="font-mono text-[10px] font-semibold text-slate-500">
                    {opt.formats}
                  </span>
                  {opt.mode === 'table' && dataset.rows.length > 0 && (
                    <span className="font-mono text-[10px] text-emerald-700 font-semibold">
                      {dataset.rows.length}×{dataset.columns.length}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom Free-Text Instruction */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4">
          <label className="mb-1.5 block text-xs font-bold text-slate-800">
            Or describe exactly what you want instead
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={customGoal}
              onChange={(e) => setCustomGoal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCustomSubmit();
              }}
              placeholder='e.g. "Put exactly as in the image", "Keep as formal letter", "5 bullet summary", "Only names & phones"'
              className="pixie-glass-input flex-1 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={!customGoal.trim()}
              onClick={handleCustomSubmit}
              className="pixie-btn-primary inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Transform with AI
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
