import { useRef, useState, type DragEvent, type MouseEvent } from 'react';
import {
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Cpu,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Sparkles,
  Terminal,
  UploadCloud,
} from 'lucide-react';
import type { AIModelTier, SamplePreset } from '../../shared/types';
import type { IngestProgress } from '../api/client';
import { PixieLogo } from './PixieLogo';
import { PrismRefractScene } from './PrismRefractScene';

interface IngestStudioProps {
  samples: SamplePreset[];
  loading: boolean;
  progressSteps: IngestProgress[];
  modelTier: AIModelTier;
  onChangeModelTier: (tier: AIModelTier) => void;
  onUploadFiles: (files: File[], prompt?: string) => void;
  onSubmitRawText: (text: string, prompt?: string) => void;
  onLoadSample: (sampleId: string, prompt?: string) => void;
}

export function IngestStudio({
  samples,
  loading,
  progressSteps,
  modelTier,
  onChangeModelTier,
  onUploadFiles,
  onSubmitRawText,
  onLoadSample,
}: IngestStudioProps) {
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [dragActive, setDragActive] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [rawText, setRawText] = useState('');
  const [tilt, setTilt] = useState({ rx: 2, ry: -5, gx: 50, gy: 40 });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handlePrismMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 14,
      ry: (px - 0.5) * 16,
      gx: px * 100,
      gy: py * 100,
    });
  };

  const resetPrismTilt = () => setTilt({ rx: 2, ry: -5, gx: 50, gy: 40 });

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) onUploadFiles(files, prompt);
  };

  const formatBadges = [
    { ext: '.XLSX', dot: 'bg-emerald-400' },
    { ext: '.DOCX', dot: 'bg-sky-400' },
    { ext: '.PPTX', dot: 'bg-orange-400' },
    { ext: '.PDF', dot: 'bg-rose-400' },
    { ext: '.CSV', dot: 'bg-teal-400' },
    { ext: '.JSON', dot: 'bg-violet-400' },
    { ext: '.SQL', dot: 'bg-amber-400' },
    { ext: '.MD', dot: 'bg-slate-300' },
    { ext: '.HTML', dot: 'bg-indigo-300' },
  ];

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-5 sm:px-6 sm:py-8 lg:px-8">
      {/* Split Bento Liquid Glass Showcase Hero */}
      <section className="mb-6 sm:mb-8 grid items-center gap-6 sm:gap-8 lg:grid-cols-12">
        {/* Left: Luminous Display Copy + Stats + Format Pills */}
        <div className="pixie-enter-1 lg:col-span-7 text-center lg:text-left">
          <div className="mb-4 flex flex-wrap items-center justify-center lg:justify-start gap-2.5">
            <div className="pixie-orb-icon flex h-11 w-11 items-center justify-center rounded-xl p-1.5 backdrop-blur-xl">
              <PixieLogo size={30} />
            </div>
            <div className="pixie-shimmer-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
              Liquid Glass AI • 9 Formats
            </div>
          </div>

          <h1 className="pixie-hero-title-strong font-display text-[1.85rem] leading-[1.12] font-extrabold tracking-tight sm:text-5xl sm:leading-[1.06]">
            Drop any photo or file.{' '}
            <span className="pixie-gradient-text">
              Refract it into Excel, Word, PPTX &amp; JSON.
            </span>
          </h1>
          <p className="pixie-hero-subtitle mx-auto lg:mx-0 mt-4 max-w-xl text-sm sm:text-base leading-relaxed">
            Upload handwritten rosters, invoices, PDFs, or spreadsheets. Pixie AI extracts, auto-cleans, builds pivot analytics, and exports clean files ready to share.
          </p>

          {/* Glass Stat Strip */}
          <div className="mt-5 grid grid-cols-3 gap-2.5 max-w-md mx-auto lg:mx-0">
            <div className="pixie-hero-pill-stat pixie-glass-spot rounded-2xl px-3 py-2.5 text-left">
              <div className="flex items-center justify-between gap-1">
                <div className="font-display text-lg font-extrabold tabular-nums pixie-gradient-text">9+</div>
                <Layers className="h-3.5 w-3.5 opacity-60" />
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Output Formats
              </div>
            </div>
            <div className="pixie-hero-pill-stat pixie-glass-spot rounded-2xl px-3 py-2.5 text-left">
              <div className="flex items-center justify-between gap-1">
                <div className="font-display text-lg font-extrabold pixie-gradient-text">AI Brain</div>
                <Sparkles className="h-3.5 w-3.5 opacity-60" />
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Clean &amp; Pivot
              </div>
            </div>
            <div className="pixie-hero-pill-stat pixie-glass-spot rounded-2xl px-3 py-2.5 text-left">
              <div className="flex items-center justify-between gap-1">
                <div className="font-display text-lg font-extrabold pixie-gradient-text">Python</div>
                <Terminal className="h-3.5 w-3.5 opacity-60" />
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                NLP &amp; Poster
              </div>
            </div>
          </div>

          {/* Floating Frosted Format Pills */}
          <div className="mt-5 flex flex-wrap items-center justify-center lg:justify-start gap-1.5">
            {formatBadges.map((item) => (
              <span
                key={item.ext}
                className="pixie-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${item.dot}`} />
                {item.ext}
              </span>
            ))}
          </div>
        </div>

        {/* Right: Interactive 3D Tilting Liquid Glass Prism Visual */}
        <div className="pixie-enter-2 lg:col-span-5" style={{ perspective: '1200px' }}>
          <div
            onMouseMove={handlePrismMove}
            onMouseLeave={resetPrismTilt}
            className="pixie-prism-stage pixie-float-slow overflow-hidden border border-white/25 bg-[#060916]"
            style={{
              transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            }}
          >
            <PrismRefractScene variant="hero" />
            {/* Dynamic cursor glare sweep */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(280px circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.18), transparent 62%)`,
              }}
            />
            {/* Floating glass corner labels */}
            <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/55 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-300 pixie-status-dot" />
              Photo · PDF · Raw List
            </div>
            <div className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/55 px-3 py-1 font-mono text-[10px] font-semibold text-white backdrop-blur-md">
              <Sparkles className="h-3 w-3 text-fuchsia-300" />
              XLSX · DOCX · PPTX · PDF · JSON
            </div>
          </div>
        </div>
      </section>

      {/* Main Liquid Glass Ingest Card with Rotating Border Beam */}
      <div className="pixie-enter-3 pixie-border-beam">
        <div className="pixie-glass-spot rounded-[1.75rem] pixie-glass-card p-4 sm:p-7">
        {/* Mode Switcher + AI Tier Routing */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="grid w-full sm:w-auto grid-cols-2 sm:inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg px-3 sm:px-4 py-2 text-xs font-semibold transition ${
                mode === 'file'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UploadCloud className="h-4 w-4 text-indigo-600 shrink-0" />
              <span className="sm:hidden">Upload</span>
              <span className="hidden sm:inline">Upload Photo(s) or Files</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg px-3 sm:px-4 py-2 text-xs font-semibold transition ${
                mode === 'text'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardPaste className="h-4 w-4 text-indigo-600 shrink-0" />
              <span className="sm:hidden">Paste Text</span>
              <span className="hidden sm:inline">Paste Raw Text / List</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              <Cpu className="h-3.5 w-3.5 text-indigo-600" />
              <span className="text-[11px] font-semibold text-slate-600">AI Speed Mode:</span>
              <select
                aria-label="AI Speed and Reasoning Mode"
                value={modelTier}
                onChange={(e) => onChangeModelTier(e.target.value as AIModelTier)}
                className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
              >
                <option value="auto">Auto Smart Route</option>
                <option value="fast">Fast (3.5 Flash-Lite)</option>
                <option value="balanced">Balanced (4 Hydrogen)</option>
                <option value="deep">Deep Reasoning (4 Neon)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Optional AI Guidance */}
        <div className="mb-4">
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            AI Brain Instruction <span className="font-normal text-slate-400">(optional — tell the AI what to focus on or calculate)</span>
          </label>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='e.g. "Extract all student names, IDs, and midterm scores; flag missing emails & prepare Excel + PowerPoint"'
            className="pixie-glass-input w-full rounded-xl px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        {loading ? (
          <div className="rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 px-6 py-10">
            <div className="mx-auto max-w-md space-y-3">
              <div className="flex items-center justify-center gap-2.5 text-indigo-700">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span className="text-base font-bold text-slate-900">
                  {progressSteps[progressSteps.length - 1]?.stage || 'AI Pipeline Running...'}
                </span>
              </div>
              <div className="space-y-2 pt-2">
                {progressSteps.map((step, i) => {
                  const isLatest = i === progressSteps.length - 1;
                  return (
                    <div
                      key={i}
                      className="flex items-start gap-2.5 rounded-xl border border-indigo-100 bg-white px-3.5 py-2.5 text-xs shadow-2xs"
                    >
                      {isLatest ? (
                        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900">{step.stage}</div>
                        <div className="text-slate-500">{step.detail}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : mode === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`pixie-dropzone group relative flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center transition ${
              dragActive ? 'scale-[1.01] border-indigo-400' : ''
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.heic,.heif,.avif,.jpg,.jpeg,.png,.webp,.pdf,.xlsx,.xls,.csv,.tsv,.docx,.json,.txt,.md"
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length > 0) onUploadFiles(files, prompt);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*,.heic,.heif,.jpg,.jpeg,.png"
              capture="environment"
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length > 0) onUploadFiles(files, prompt);
                e.target.value = '';
              }}
            />

            <div className="pixie-drop-orbit mb-5 flex h-16 w-16 items-center justify-center rounded-2xl pixie-orb-icon text-indigo-400 transition duration-300 group-hover:scale-105">
              <ImageIcon className="h-7 w-7" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Drop one or multiple photos, PDFs, or spreadsheets here
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Multi-page tables are automatically merged • Supports camera capture or{' '}
              <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px]">Ctrl+V</kbd>{' '}
              screenshot paste
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 opacity-80">
              {['PNG', 'JPG', 'WEBP', 'PDF', 'XLSX', 'DOCX', 'CSV', 'JSON'].map((fmt) => (
                <span
                  key={fmt}
                  className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-slate-500"
                >
                  {fmt}
                </span>
              ))}
            </div>

            <div className="mt-6 flex w-full sm:w-auto flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="pixie-btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
              >
                <UploadCloud className="h-4 w-4" />
                Choose Photo(s) or Files
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Camera className="h-4 w-4 text-slate-500" />
                Take Photo
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              rows={8}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Paste any raw student list, CSV, Markdown table, or messy notes here...\n\nExample:\nID, Name, Department, Midterm, Grade\n101, Aarav Mehta, CS, 94, A\n102, Sofia Alvarez, Data Science, 89, B+`}
              className="pixie-glass-input w-full rounded-2xl p-4 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!rawText.trim()}
                onClick={() => onSubmitRawText(rawText, prompt)}
                className="pixie-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                Analyze &amp; Structure Data
              </button>
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Instant Sample Datasets */}
      <div className="pixie-enter-4 mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Try Instant Examples (Click to Extract &amp; Convert)
          </h3>
          <span className="text-xs text-slate-400">Real Vision / Pooled OCR + Smart Blueprints</span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {samples.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={loading}
              onClick={() => onLoadSample(sample.id, prompt)}
              className="pixie-glass-subcard pixie-glass-spot pixie-card-sheen group flex flex-col overflow-hidden rounded-2xl text-left disabled:opacity-60"
            >
              {sample.previewUrl ? (
                <div className="relative h-36 w-full overflow-hidden border-b border-slate-100 bg-slate-100">
                  <img
                    src={sample.previewUrl}
                    alt={sample.title}
                    className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
                  />
                  <span className="absolute top-2.5 right-2.5 rounded-full bg-slate-900/80 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                    {sample.badge}
                  </span>
                </div>
              ) : (
                <div className="relative flex h-36 w-full items-center justify-center border-b border-slate-100 bg-gradient-to-br from-indigo-50 to-slate-100 p-4">
                  <div className="flex items-center gap-3 text-indigo-700">
                    {sample.kind === 'csv' ? (
                      <FileSpreadsheet className="h-10 w-10" />
                    ) : (
                      <FileText className="h-10 w-10" />
                    )}
                    <div className="text-left font-mono text-[11px] text-slate-600 leading-snug">
                      Team: Alpha Robotics<br />
                      Lead: Priya Nair • Score: 92<br />
                      Status: Approved
                    </div>
                  </div>
                  <span className="absolute top-2.5 right-2.5 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    {sample.badge}
                  </span>
                </div>
              )}

              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition">
                    {sample.title}
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-indigo-500" />
                </div>
                <div className="mt-0.5 text-xs font-medium text-indigo-600">{sample.subtitle}</div>
                <p className="mt-2 text-xs text-slate-500 leading-relaxed line-clamp-2">
                  {sample.description}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
