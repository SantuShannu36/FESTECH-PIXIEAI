import { useState } from 'react';
import { KeyRound, ShieldCheck, Sparkles, X } from 'lucide-react';

interface ApiKeyModalProps {
  open: boolean;
  currentKey: string;
  hasServerEnvKey: boolean;
  onSave: (key: string) => void;
  onClose: () => void;
}

export function ApiKeyModal({
  open,
  currentKey,
  hasServerEnvKey,
  onSave,
  onClose,
}: ApiKeyModalProps) {
  const [draft, setDraft] = useState(currentKey);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-2.5 sm:p-4">
      <div className="pixie-glass-popover w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Pixie AI Configuration</h3>
              <p className="text-xs text-slate-500">Connect Gemini AI for fast multimodal vision &amp; reasoning</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {hasServerEnvKey ? (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <div>
                <span className="font-semibold">Server Gemini API Key Detected.</span> Gemini 4 Hydrogen is active via environment config. You can optionally override it for this browser session below.
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-xs text-indigo-950 leading-relaxed">
              Without a Gemini API key, Pixie AI runs on its built-in <strong>Local Optical OCR + Smart Rule Brain</strong>. Adding your Gemini API key unlocks <strong>Gemini 3.5 Flash-Lite, 4 Hydrogen &amp; 4 Neon</strong> multimodal photo vision and full conversational table engineering.
            </div>
          )}

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <KeyRound className="h-3.5 w-3.5 text-slate-500" />
              Gemini API Key (stored in browser session only)
            </label>
            <input
              type="password"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setDraft('');
                onSave('');
                onClose();
              }}
              className="rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Clear Session Key
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSave(draft.trim());
                  onClose();
                }}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                Save Brain Config
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
