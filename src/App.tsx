import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  KeyRound,
  ListChecks,
  PlusCircle,
  Presentation,
  Sparkles,
  Table2,
  Zap,
} from 'lucide-react';
import type {
  AIModelTier,
  AssistantMessage,
  ConversionOptions,
  OutputFormat,
  SamplePreset,
  StructuredDataset,
  WorkspaceOutputMode,
} from '../shared/types';
import {
  downloadConversion,
  downloadZipBundle,
  fetchHealth,
  fetchSamples,
  ingestFiles,
  ingestRawText,
  ingestSample,
  isLikelyImageFile,
  previewConversion,
  runAutoClean,
  sendBrainMessage,
  type IngestProgress,
  type PreviewResponse,
} from './api/client';
import { ApiKeyModal } from './components/ApiKeyModal';
import {
  AppearanceMenu,
  applyAppearanceToDocument,
  DEFAULT_APPEARANCE,
  WEBSITE_THEMES,
  type AppearanceSettings,
} from './components/AppearanceMenu';
import { AuroraCanvas } from './components/AuroraCanvas';
import { BrainAssistantPanel } from './components/BrainAssistantPanel';
import { ConversionHub } from './components/ConversionHub';
import { DataGridEditor } from './components/DataGridEditor';
import { FormatPreviewModal } from './components/FormatPreviewModal';
import { IngestStudio } from './components/IngestStudio';
import { OutputChoiceCard } from './components/OutputChoiceCard';
import { OutputModeView } from './components/OutputModeView';
import { PixieLogo } from './components/PixieLogo';
import { PythonStudioPanel } from './components/PythonStudioPanel';
import { StartupSplash } from './components/StartupSplash';

export function App() {
  const [apiKey, setApiKey] = useState<string>(() => sessionStorage.getItem('pixie_gemini_key') || '');
  const [hasServerEnvKey, setHasServerEnvKey] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelTier, setModelTier] = useState<AIModelTier>('auto');

  const [appearance, setAppearance] = useState<AppearanceSettings>(() => {
    try {
      const saved = localStorage.getItem('pixie_appearance_v3');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<AppearanceSettings>;
        return {
          theme: parsed.theme || DEFAULT_APPEARANCE.theme,
          fontFamily: parsed.fontFamily || DEFAULT_APPEARANCE.fontFamily,
          fontSize:
            typeof parsed.fontSize === 'number'
              ? Math.min(22, Math.max(12, parsed.fontSize))
              : DEFAULT_APPEARANCE.fontSize,
        };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_APPEARANCE;
  });

  const [samples, setSamples] = useState<SamplePreset[]>([]);
  const [dataset, setDataset] = useState<StructuredDataset | null>(null);
  const [outputMode, setOutputMode] = useState<WorkspaceOutputMode | null>(null);
  const [sourceImageUrl, setSourceImageUrl] = useState<string | null>(null);
  const [showSourcePreview, setShowSourcePreview] = useState(true);

  const [ingesting, setIngesting] = useState(false);
  const [progressSteps, setProgressSteps] = useState<IngestProgress[]>([]);
  const [busyFormat, setBusyFormat] = useState<OutputFormat | 'zip' | null>(null);
  const [brainThinking, setBrainThinking] = useState(false);

  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [conversionOptions, setConversionOptions] = useState<ConversionOptions>({
    theme: 'cobalt',
    includeSummary: true,
    includeInsights: true,
    includeFormulas: true,
    includePivotBreakdown: true,
  });

  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFormat, setPreviewFormat] = useState<OutputFormat | null>(null);

  const [splashKey, setSplashKey] = useState(0);
  const [introActive, setIntroActive] = useState(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return false;
    }
    return true;
  });
  const handleIntroComplete = useCallback(() => {
    setIntroActive(false);
  }, []);
  const scrollBarRef = useRef<HTMLDivElement>(null);

  // Zero-rerender specular cursor glare & scroll-progress hairline
  useEffect(() => {
    const updateScroll = () => {
      const el = scrollBarRef.current;
      if (!el) return;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const pct = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      el.style.transform = `scaleX(${pct})`;
    };
    window.addEventListener('scroll', updateScroll, { passive: true });
    updateScroll();

    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const onPointerMove = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('.pixie-glass-spot');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      target.style.setProperty('--my', `${e.clientY - rect.top}px`);
    };
    if (finePointer) {
      document.addEventListener('pointermove', onPointerMove, { passive: true });
    }
    return () => {
      window.removeEventListener('scroll', updateScroll);
      if (finePointer) document.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, kind === 'error' ? 7500 : 4500);
  }, []);

  useEffect(() => {
    applyAppearanceToDocument(appearance);
    try {
      localStorage.setItem('pixie_appearance_v3', JSON.stringify(appearance));
    } catch {
      // ignore storage errors
    }
  }, [appearance]);

  const handleAppearanceChange = useCallback((next: AppearanceSettings) => {
    setAppearance((prev) => {
      if (prev.theme !== next.theme) {
        const themeMeta = WEBSITE_THEMES.find((t) => t.id === next.theme);
        if (themeMeta) {
          setConversionOptions((opt) => ({ ...opt, theme: themeMeta.exportTheme }));
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    fetchHealth(apiKey)
      .then((h) => setHasServerEnvKey(h.geminiConnected && !apiKey))
      .catch(() => {});
  }, [apiKey]);

  useEffect(() => {
    fetchSamples()
      .then(setSamples)
      .catch(() => {});
  }, []);

  const handleSaveApiKey = (key: string) => {
    setApiKey(key);
    if (key) {
      sessionStorage.setItem('pixie_gemini_key', key);
      showToast('success', 'Gemini API Key saved for this session (Gemini 4 AI active).');
    } else {
      sessionStorage.removeItem('pixie_gemini_key');
      showToast('success', 'Cleared browser session API key.');
    }
  };

  const pushProgress = useCallback((p: IngestProgress) => {
    setProgressSteps((prev) => [...prev, p]);
  }, []);

  const initializeWorkspaceFromDataset = useCallback(
    (nextDataset: StructuredDataset, previewUrl: string | null, warning?: string) => {
      setDataset(nextDataset);
      // Ask the user after reading what format/view they want instead of forcing a table
      setOutputMode(null);
      setSourceImageUrl((prev) => {
        if (prev && prev.startsWith('blob:') && prev !== previewUrl) {
          URL.revokeObjectURL(prev);
        }
        return previewUrl;
      });
      setShowSourcePreview(Boolean(previewUrl));

      const top3 = nextDataset.recommendedFormats
        .slice(0, 3)
        .map((f) => `${f.name} (${f.extension})`)
        .join(', ');

      const issueCount = nextDataset.dataQualityNotes.filter((n) => n.severity !== 'info').length;
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const breakdownLine = nextDataset.blueprint?.breakdown
        ? `Built live ${nextDataset.blueprint.breakdown.groupColumnLabel} analytics (${nextDataset.blueprint.breakdown.groups.length} groups) for Excel pivot formulas and PowerPoint charts.`
        : '';

      setMessages([
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          timestamp: now,
          engineLabel: nextDataset.extractionEngine,
          content: [
            `I extracted "${nextDataset.title}" (${nextDataset.rows.length} rows × ${nextDataset.columns.length} columns) as a ${nextDataset.domainCategory}.`,
            breakdownLine,
            `Top recommended conversion formats: ${top3}.`,
            issueCount > 0
              ? `I spotted ${issueCount} data quality note${issueCount > 1 ? 's' : ''} — click "AI Auto-Clean & Enrich" above or ask me to fix them!`
              : 'All extracted cells passed structural validation. Ask me to sort, add columns, summarize, or export any format.',
            warning ? `Note: ${warning}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
      ]);
    },
    [],
  );

  const handleUploadFiles = useCallback(
    async (files: File[], prompt?: string) => {
      setIngesting(true);
      setProgressSteps([{ stage: 'Uploading', detail: `Preparing ${files.length} file(s)...` }]);
      try {
        const res = await ingestFiles(files, prompt, apiKey, modelTier, pushProgress);
        const firstImage = files.find((f) => isLikelyImageFile(f));
        const localImagePreview = res.previewUrl || (firstImage ? URL.createObjectURL(firstImage) : null);
        initializeWorkspaceFromDataset(res.dataset, localImagePreview, res.fallbackWarning);
        showToast('success', `Extracted ${res.dataset.rows.length} records from ${files.length} file(s)`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'File upload failed');
      } finally {
        setIngesting(false);
        setProgressSteps([]);
      }
    },
    [apiKey, modelTier, pushProgress, initializeWorkspaceFromDataset, showToast],
  );

  const handleSubmitRawText = useCallback(
    async (rawText: string, prompt?: string) => {
      setIngesting(true);
      setProgressSteps([{ stage: 'Parsing Text', detail: 'Sending text to Pixie AI...' }]);
      try {
        const res = await ingestRawText(rawText, prompt, apiKey, modelTier, pushProgress);
        initializeWorkspaceFromDataset(res.dataset, null, res.fallbackWarning);
        showToast('success', `Structured ${res.dataset.rows.length} rows from pasted text`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Failed to parse raw text');
      } finally {
        setIngesting(false);
        setProgressSteps([]);
      }
    },
    [apiKey, modelTier, pushProgress, initializeWorkspaceFromDataset, showToast],
  );

  const handleLoadSample = useCallback(
    async (sampleId: string, prompt?: string) => {
      setIngesting(true);
      setProgressSteps([{ stage: 'Loading Sample', detail: `Starting AI extraction on ${sampleId}...` }]);
      try {
        const res = await ingestSample(sampleId, prompt, apiKey, modelTier, pushProgress);
        initializeWorkspaceFromDataset(res.dataset, res.previewUrl || null, res.fallbackWarning);
        showToast('success', `Loaded & analyzed "${res.dataset.title}"`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Failed to load sample');
      } finally {
        setIngesting(false);
        setProgressSteps([]);
      }
    },
    [apiKey, modelTier, pushProgress, initializeWorkspaceFromDataset, showToast],
  );

  // Support Ctrl+V image paste on the ingest page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (dataset || ingesting) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedImages: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) pastedImages.push(file);
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault();
        handleUploadFiles(pastedImages);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [dataset, ingesting, handleUploadFiles]);

  const handleConvert = useCallback(
    async (format: OutputFormat, targetDataset?: StructuredDataset) => {
      const ds = targetDataset || dataset;
      if (!ds) return;
      setBusyFormat(format);
      try {
        const mergedOptions: ConversionOptions = {
          ...conversionOptions,
          outputMode: outputMode || undefined,
        };
        const filename = await downloadConversion(ds, format, mergedOptions);
        showToast('success', `Downloaded ${filename}`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Conversion failed');
      } finally {
        setBusyFormat(null);
      }
    },
    [dataset, conversionOptions, outputMode, showToast],
  );

  const handleDownloadZip = async () => {
    if (!dataset) return;
    setBusyFormat('zip');
    try {
      const mergedOptions: ConversionOptions = {
        ...conversionOptions,
        outputMode: outputMode || undefined,
      };
      const filename = await downloadZipBundle(
        dataset,
        ['xlsx', 'docx', 'pptx', 'pdf', 'csv', 'json', 'sql', 'md', 'html'],
        mergedOptions,
      );
      showToast('success', `Downloaded complete bundle ${filename}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'ZIP export failed');
    } finally {
      setBusyFormat(null);
    }
  };

  const handlePreview = async (format: OutputFormat) => {
    if (!dataset) return;
    setPreviewFormat(format);
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const mergedOptions: ConversionOptions = {
        ...conversionOptions,
        outputMode: outputMode || undefined,
      };
      const data = await previewConversion(dataset, format, mergedOptions);
      setPreviewData(data);
    } catch (err) {
      setPreviewFormat(null);
      showToast('error', err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleAutoClean = async () => {
    if (!dataset || brainThinking) return;
    setBrainThinking(true);
    try {
      const result = await runAutoClean({ dataset, apiKey, modelTier });
      if (result.updatedDataset) {
        setDataset(result.updatedDataset);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: result.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          actionsApplied: result.actionsApplied,
          triggeredDownloads: result.triggerDownloads,
          engineLabel: result.engineUsed,
        },
      ]);
      showToast('success', 'AI Auto-Clean & Enrich complete');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Auto-clean failed');
    } finally {
      setBrainThinking(false);
    }
  };

  const handleSendBrainMessage = async (text: string) => {
    if (!dataset) return;
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: AssistantMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      timestamp: now,
    };
    setMessages((prev) => [...prev, userMsg]);
    setBrainThinking(true);

    try {
      const result = await sendBrainMessage({
        dataset,
        message: text,
        previousInteractionId: dataset.interactionId,
        apiKey,
        modelTier,
      });

      const activeDs = result.updatedDataset || dataset;
      if (result.updatedDataset) {
        setDataset(result.updatedDataset);
      }

      const replyMsg: AssistantMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        actionsApplied: result.actionsApplied,
        triggeredDownloads: result.triggerDownloads,
        engineLabel: result.engineUsed,
      };
      setMessages((prev) => [...prev, replyMsg]);

      for (const fmt of result.triggerDownloads) {
        await handleConvert(fmt, activeDs);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Error: ${err instanceof Error ? err.message : 'Unable to process command.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setBrainThinking(false);
    }
  };

  const geminiConnected = Boolean(apiKey || hasServerEnvKey);

  return (
    <div className="relative min-h-[100dvh] bg-transparent text-slate-900 flex flex-col">
      {/* Scroll progress luminous hairline */}
      {!introActive && <div ref={scrollBarRef} className="pixie-scroll-progress" aria-hidden="true" />}

      {/* Clean Ambient Mesh Backdrop + Dot Mesh + Film Grain (revealed after intro) */}
      <div
        className={`pixie-studio-backdrop ${
          introActive ? 'pixie-backdrop-hidden' : 'pixie-backdrop-revealed'
        }`}
        aria-hidden="true"
      >
        <div className="pixie-studio-backdrop-aurora" />
        <div className="pixie-studio-backdrop-grid" />
        <div className="pixie-studio-backdrop-grain" />
        <div className="pixie-studio-backdrop-scrim" />
      </div>
      {!introActive && <AuroraCanvas theme={appearance.theme} />}

      {/* Abstract Startup Intro */}
      <StartupSplash key={splashKey} onComplete={handleIntroComplete} />

      {/* Floating Liquid Glass Navbar */}
      <div
        className={`pixie-safe-top sticky top-0 z-30 px-2.5 sm:px-6 transition-opacity duration-300 ${
          introActive ? 'opacity-0 pointer-events-none' : 'pixie-enter-1'
        }`}
      >
        <header className="mx-auto max-w-[1440px] rounded-2xl pixie-glass-nav">
          <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-5 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="pixie-orb-icon flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl p-1">
                <PixieLogo size={28} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="truncate font-display text-sm sm:text-base font-extrabold tracking-tight text-slate-900">
                    Pixie AI
                  </span>
                  <span className="hidden sm:inline-flex pixie-glass-pill rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                    Glass UI
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 hidden md:block">
                  Photo / Document → Excel, Word, PowerPoint, PDF, CSV, JSON, SQL &amp; HTML
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  setIntroActive(true);
                  setSplashKey((k) => k + 1);
                }}
                title="Replay startup intro"
                className="pixie-glass-pill hidden md:inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition hover:opacity-90"
              >
                <Sparkles className="h-3 w-3 text-fuchsia-400" />
                Replay Intro
              </button>
              <AppearanceMenu settings={appearance} onChange={handleAppearanceChange} />

              {dataset && (
                <button
                  type="button"
                  onClick={() => {
                    setDataset(null);
                    setOutputMode(null);
                    setSourceImageUrl((prev) => {
                      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
                      return null;
                    });
                    setMessages([]);
                  }}
                  aria-label="Start new upload"
                  className="pixie-glass-pill inline-flex h-8 sm:h-auto items-center gap-1 rounded-xl px-2 sm:px-3 sm:py-1.5 text-xs font-semibold transition hover:opacity-90"
                >
                  <PlusCircle className="h-3.5 w-3.5 text-indigo-400" />
                  <span className="hidden sm:inline">New Upload</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label={geminiConnected ? 'Gemini AI settings' : 'Connect Gemini API key'}
                className={`inline-flex h-8 sm:h-auto items-center gap-1.5 rounded-xl border px-2 sm:px-3 sm:py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                  geminiConnected
                    ? 'border-emerald-300/40 bg-emerald-50 text-emerald-700 hover:opacity-90'
                    : 'border-indigo-300/40 bg-indigo-50 text-indigo-700 hover:opacity-90'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full pixie-status-dot shrink-0 ${
                    geminiConnected ? 'bg-emerald-400' : 'bg-cyan-400'
                  }`}
                />
                {geminiConnected ? (
                  <>
                    <Sparkles className="hidden sm:inline h-3.5 w-3.5 text-emerald-400" />
                    <span className="sm:hidden text-[11px]">AI</span>
                    <span className="hidden sm:inline">Gemini AI Active</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="hidden sm:inline h-3.5 w-3.5 text-indigo-600" />
                    <span className="sm:hidden text-[11px]">Key</span>
                    <span className="hidden sm:inline">Local Brain • Connect Gemini</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>
      </div>

      {/* Main Content */}
      <main
        className={`relative z-10 flex-1 transition-opacity duration-500 ${
          introActive ? 'pixie-intro-waiting opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {!dataset ? (
          <IngestStudio
            samples={samples}
            loading={ingesting}
            progressSteps={progressSteps}
            modelTier={modelTier}
            onChangeModelTier={setModelTier}
            onUploadFiles={handleUploadFiles}
            onSubmitRawText={handleSubmitRawText}
            onLoadSample={handleLoadSample}
          />
        ) : !outputMode ? (
          <OutputChoiceCard
            dataset={dataset}
            sourceImageUrl={sourceImageUrl}
            onSelectMode={(mode) => {
              setOutputMode(mode);
              if (mode === 'poster') {
                setTimeout(() => {
                  document.getElementById('section-python')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 120);
              }
            }}
            onCustomTransform={(instruction) => {
              const lower = instruction.toLowerCase();
              const targetMode: WorkspaceOutputMode =
                /exact|same as|verbatim|as in (?:the )?image|original|like image/.test(lower)
                  ? 'exact'
                  : /bullet|summary|point|note|takeaway/.test(lower)
                    ? 'notes'
                    : /letter|doc|document|paragraph|essay|article|prose|text/.test(lower)
                      ? 'document'
                      : /slide|ppt|pptx|deck|presentation/.test(lower)
                        ? 'slides'
                        : /json|api|sql|code|schema/.test(lower)
                          ? 'json'
                          : /poster|infographic|png|chart|nlp/.test(lower)
                            ? 'poster'
                            : 'table';
              setOutputMode(targetMode);
              if (!/exact|same as|verbatim|as in (?:the )?image/.test(lower)) {
                handleSendBrainMessage(instruction);
              }
            }}
          />
        ) : (
          <div className="mx-auto max-w-[1440px] px-3 py-4 sm:px-6 sm:py-5">
            {/* Compact Output Mode Switcher Bar (switch anytime without re-uploading!) */}
            <div className="mb-3 sm:mb-4 flex items-center gap-1.5 overflow-x-auto pixie-no-scrollbar rounded-2xl pixie-glass-card p-1.5">
              {(
                [
                  { id: 'exact', label: 'Exact as Image', icon: FileCheck2 },
                  { id: 'table', label: 'Table', icon: Table2 },
                  { id: 'document', label: 'Document', icon: FileText },
                  { id: 'notes', label: 'Notes', icon: ListChecks },
                  { id: 'slides', label: 'Slides', icon: Presentation },
                  { id: 'json', label: 'JSON', icon: Code2 },
                  { id: 'poster', label: 'Poster PNG', icon: ImageIcon },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = outputMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setOutputMode(item.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'pixie-btn-primary'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setOutputMode(null)}
                className="ml-auto shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                All Options
              </button>
            </div>

            {/* Mobile Quick-Jump Pill Bar (thumb navigation between active view, Exports, Python AI & AI Brain) */}
            <nav
              aria-label="Workspace sections"
              className="lg:hidden mb-4 grid grid-cols-4 gap-1 rounded-2xl pixie-glass-card p-1.5"
            >
              {[
                { id: 'section-active-view', label: outputMode === 'table' ? 'Table' : 'View' },
                { id: 'section-exports', label: 'Exports' },
                { id: 'section-python', label: 'Python AI' },
                { id: 'section-brain', label: 'AI Brain' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    document.getElementById(tab.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="pixie-glass-pill rounded-xl py-2 text-xs font-semibold transition active:scale-[0.98]"
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            <div className="grid gap-4 sm:gap-5 lg:grid-cols-12 items-start">
              {/* Left / Center Workbench (8 cols) */}
              <div className="space-y-4 sm:space-y-5 lg:col-span-8 min-w-0">
                {/* Dataset Summary Banner */}
                <section className="rounded-2xl pixie-glass-card p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 border border-indigo-100">
                          {dataset.domainCategory}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                          Source: {dataset.sourceFilename}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-100">
                          {dataset.confidence}% Confidence • {dataset.extractionEngine}
                        </span>
                        {dataset.processingMs !== undefined && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                            <Zap className="h-3 w-3 text-amber-500" />
                            {dataset.processingMs}ms
                          </span>
                        )}
                      </div>

                      <input
                        type="text"
                        aria-label="Dataset title"
                        value={dataset.title}
                        onChange={(e) => setDataset({ ...dataset, title: e.target.value })}
                        className="w-full font-display text-xl font-extrabold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-indigo-500 focus:outline-none py-0.5"
                      />
                      <p className="mt-1 text-xs text-slate-500">{dataset.summary}</p>
                    </div>

                    {sourceImageUrl && (
                      <button
                        type="button"
                        onClick={() => setShowSourcePreview((v) => !v)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {showSourcePreview ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        {showSourcePreview ? 'Hide Photo' : 'View Photo'}
                      </button>
                    )}
                  </div>

                  {sourceImageUrl && showSourcePreview && (
                    <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-2">
                      <img
                        src={sourceImageUrl}
                        alt={dataset.sourceFilename}
                        className="max-h-64 w-full rounded-lg object-contain mx-auto"
                      />
                    </div>
                  )}
                </section>

                {/* Active Chosen Output View (NEVER forces Table unless user chose Table!) */}
                <div id="section-active-view" className="scroll-mt-24">
                  {outputMode === 'table' ? (
                    <DataGridEditor
                      dataset={dataset}
                      onUpdateDataset={setDataset}
                      onAskAiToFix={handleSendBrainMessage}
                    />
                  ) : outputMode === 'poster' ? (
                    <div id="section-python" className="scroll-mt-24">
                      <PythonStudioPanel dataset={dataset} onNotify={showToast} />
                    </div>
                  ) : (
                    <OutputModeView
                      mode={outputMode}
                      dataset={dataset}
                      options={conversionOptions}
                      onChangeOptions={setConversionOptions}
                      onUpdateDataset={setDataset}
                      onConvert={(fmt) => handleConvert(fmt)}
                      onNotify={showToast}
                    />
                  )}
                </div>

                {/* Conversion Options Hub */}
                <div id="section-exports" className="scroll-mt-24">
                  <ConversionHub
                    recommendations={dataset.recommendedFormats}
                    blueprint={dataset.blueprint}
                    options={conversionOptions}
                    busyFormat={busyFormat}
                    onChangeOptions={setConversionOptions}
                    onConvert={(fmt) => handleConvert(fmt)}
                    onPreview={handlePreview}
                    onDownloadZip={handleDownloadZip}
                  />
                </div>

                {/* Python AI Studio (shown below Exports when not already at top in poster mode) */}
                {outputMode !== 'poster' && (
                  <div id="section-python" className="scroll-mt-24">
                    <PythonStudioPanel dataset={dataset} onNotify={showToast} />
                  </div>
                )}
              </div>

              {/* Right AI Brain Assistant (4 cols) */}
              <div id="section-brain" className="scroll-mt-24 lg:col-span-4 lg:sticky lg:top-20 min-w-0">
                <BrainAssistantPanel
                  dataset={dataset}
                  messages={messages}
                  thinking={brainThinking}
                  geminiConnected={geminiConnected}
                  modelTier={modelTier}
                  onChangeModelTier={setModelTier}
                  onAutoClean={handleAutoClean}
                  onSendMessage={handleSendBrainMessage}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onDownloadFormat={(fmt) => handleConvert(fmt)}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Subtle Brand Footer */}
      <footer
        className={`pixie-safe-bottom relative z-10 mt-auto py-4 px-4 text-center text-[11px] font-medium text-slate-500 transition-opacity duration-500 ${
          introActive ? 'opacity-0' : 'opacity-100'
        }`}
      >
        Powered by <span className="font-display font-bold text-slate-900">Team Pixel Forge</span> • Pixie AI Studio V2
      </footer>

      {/* Modals */}
      <ApiKeyModal
        open={settingsOpen}
        currentKey={apiKey}
        hasServerEnvKey={hasServerEnvKey}
        onSave={handleSaveApiKey}
        onClose={() => setSettingsOpen(false)}
      />

      <FormatPreviewModal
        preview={previewData}
        loading={previewLoading}
        dataset={
          dataset || {
            id: '',
            title: '',
            subtitle: '',
            sourceType: 'text',
            sourceFilename: '',
            domainCategory: '',
            summary: '',
            columns: [],
            rows: [],
            insights: [],
            dataQualityNotes: [],
            recommendedFormats: [],
            brainTrace: [],
            extractionEngine: 'structured-parser',
            confidence: 100,
          }
        }
        recommendation={dataset?.recommendedFormats.find((r) => r.format === previewFormat)}
        onDownload={(fmt) => handleConvert(fmt)}
        onClose={() => {
          setPreviewData(null);
          setPreviewFormat(null);
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="pixie-glass-popover fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 z-50 flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-semibold text-slate-900">
          {toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}

export default App;
