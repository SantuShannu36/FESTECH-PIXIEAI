import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Loader2,
  Send,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AIModelTier,
  AssistantMessage,
  OutputFormat,
  StructuredDataset,
} from '../../shared/types';
import { PixieLogo } from './PixieLogo';

interface BrainAssistantPanelProps {
  dataset: StructuredDataset;
  messages: AssistantMessage[];
  thinking: boolean;
  geminiConnected: boolean;
  modelTier: AIModelTier;
  onChangeModelTier: (tier: AIModelTier) => void;
  onAutoClean: () => void;
  onSendMessage: (message: string) => void;
  onOpenSettings: () => void;
  onDownloadFormat: (format: OutputFormat) => void;
}

export function BrainAssistantPanel({
  dataset,
  messages,
  thinking,
  geminiConnected,
  modelTier,
  onChangeModelTier,
  onAutoClean,
  onSendMessage,
  onOpenSettings,
  onDownloadFormat,
}: BrainAssistantPanelProps) {
  const [input, setInput] = useState('');

  const quickPrompts = [
    'Add a Pass/Fail result column (>= 60)',
    'Sort rows by highest numeric value',
    'Fill missing cells with Pending',
    'Convert this to Excel and Word now',
    'Show department breakdown summary',
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || thinking) return;
    setInput('');
    onSendMessage(trimmed);
  };

  return (
    <aside className="flex h-full flex-col rounded-2xl pixie-glass-card overflow-hidden">
      {/* Brain Header */}
      <div className="pixie-brain-header border-b border-indigo-400/20 px-4 py-3.5 text-white">
        <div className="pixie-brain-header-scrim" aria-hidden="true" />
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 p-1 backdrop-blur-md ring-1 ring-white/25">
              <PixieLogo size={28} />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold leading-tight text-white">Pixie AI</h2>
              <p className="text-[11px] text-indigo-100/90">
                Orchestrating reading, cleaning &amp; exports
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
              geminiConnected
                ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                : 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/30'
            }`}
          >
            {geminiConnected ? 'Gemini Connected' : 'Local Brain • Add Key'}
          </button>
        </div>
      </div>

      {/* Auto-Clean Action + Model Speed Tier Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3.5 py-2">
        <button
          type="button"
          disabled={thinking}
          onClick={onAutoClean}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-2xs hover:bg-indigo-700 disabled:opacity-50"
        >
          <Sparkles className="h-3 w-3" />
          AI Auto-Clean &amp; Enrich
        </button>

        <div className="flex items-center gap-1 text-[11px] text-slate-600">
          <span className="text-slate-400">Mode:</span>
          <select
            aria-label="Assistant AI Tier"
            value={modelTier}
            onChange={(e) => onChangeModelTier(e.target.value as AIModelTier)}
            className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 focus:outline-none"
          >
            <option value="auto">Auto</option>
            <option value="fast">Fast</option>
            <option value="balanced">Balanced</option>
            <option value="deep">Deep</option>
          </select>
        </div>
      </div>

      {/* Live Dataset Context Pill */}
      <div className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-1.5 text-[11px] text-slate-600">
        <span className="truncate font-medium">
          Active: <strong className="text-slate-900">{dataset.title}</strong>
        </span>
        <span className="shrink-0 font-mono text-[10px] text-slate-500">
          {dataset.rows.length}r × {dataset.columns.length}c
        </span>
      </div>

      {/* Messages Feed */}
      <div className="pixie-scroll-touch flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4 min-h-[240px] max-h-[52dvh] sm:max-h-[500px]">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white rounded-br-xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-800 rounded-bl-xs'
              }`}
            >
              {msg.content}

              {msg.actionsApplied && msg.actionsApplied.length > 0 && (
                <div className="mt-2.5 space-y-1 border-t border-slate-200/80 pt-2">
                  {msg.actionsApplied.map((act, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{act}</span>
                    </div>
                  ))}
                </div>
              )}

              {msg.triggeredDownloads && msg.triggeredDownloads.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200/80 pt-2">
                  {msg.triggeredDownloads.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onDownloadFormat(fmt)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold uppercase text-white hover:bg-indigo-700"
                    >
                      <Download className="h-3 w-3" />
                      .{fmt}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span className="mt-1 px-1 text-[10px] text-slate-400">
              {msg.timestamp}
              {msg.engineLabel ? ` • ${msg.engineLabel}` : ''}
            </span>
          </div>
        ))}

        {thinking && (
          <div className="flex items-center gap-2 rounded-2xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-800">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            <span>Pixie AI is thinking &amp; transforming data...</span>
          </div>
        )}
      </div>

      {/* Quick AI Command Chips */}
      <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-2.5">
        <div className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <Wand2 className="h-3 w-3 text-indigo-500" />
          Quick Brain Commands
        </div>
        <div className="pixie-no-scrollbar flex flex-nowrap overflow-x-auto sm:flex-wrap gap-1.5 pb-0.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              disabled={thinking}
              onClick={() => onSendMessage(qp)}
              className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
            >
              {qp}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Input */}
      <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Sparkles className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-indigo-500" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask AI to clean, add columns, analyze, or convert..."
              className="pixie-glass-input w-full rounded-xl py-2.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!input.trim() || thinking}
            className="pixie-btn-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl disabled:opacity-50"
            aria-label="Send message to AI Brain"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}
