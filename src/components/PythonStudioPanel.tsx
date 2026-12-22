import { useEffect, useState } from 'react';
import {
  Brain,
  Download,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Tag,
  Terminal,
} from 'lucide-react';
import type { StructuredDataset } from '../../shared/types';
import {
  fetchPythonStatus,
  generatePythonImageApi,
  runPythonNlpApi,
  type PythonImageResponse,
  type PythonNlpResponse,
  type PythonStatusInfo,
} from '../api/client';

interface PythonStudioPanelProps {
  dataset: StructuredDataset;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

type PosterTheme = 'midnight' | 'cobalt' | 'emerald' | 'sunset';

const POSTER_THEMES: Array<{ id: PosterTheme; label: string; dot: string }> = [
  { id: 'midnight', label: 'Midnight', dot: '#818cf8' },
  { id: 'cobalt', label: 'Cobalt', dot: '#38bdf8' },
  { id: 'emerald', label: 'Emerald', dot: '#34d399' },
  { id: 'sunset', label: 'Sunset', dot: '#fb923c' },
];

export function PythonStudioPanel({ dataset, onNotify }: PythonStudioPanelProps) {
  const [status, setStatus] = useState<PythonStatusInfo | null>(null);
  const [posterTheme, setPosterTheme] = useState<PosterTheme>('midnight');
  const [nlpLoading, setNlpLoading] = useState(false);
  const [imgLoading, setImgLoading] = useState(false);
  const [nlpResult, setNlpResult] = useState<PythonNlpResponse | null>(null);
  const [imageResult, setImageResult] = useState<PythonImageResponse | null>(null);

  useEffect(() => {
    fetchPythonStatus().then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    setNlpResult(null);
    setImageResult(null);
  }, [dataset.id]);

  const handleRunNlp = async () => {
    setNlpLoading(true);
    try {
      const res = await runPythonNlpApi(dataset);
      setNlpResult(res);
      onNotify('success', `Python NLP finished in ${res.processingMs}ms`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Python NLP failed');
    } finally {
      setNlpLoading(false);
    }
  };

  const handleGenerateImage = async () => {
    setImgLoading(true);
    try {
      const res = await generatePythonImageApi(dataset, posterTheme);
      setImageResult(res);
      setNlpResult(res.nlp);
      onNotify('success', `Generated ${res.width}×${res.height} PNG poster in ${res.processingMs}ms`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Python image generation failed');
    } finally {
      setImgLoading(false);
    }
  };

  const handleDownloadPoster = () => {
    if (!imageResult) return;
    const link = document.createElement('a');
    link.href = `data:${imageResult.mimeType};base64,${imageResult.dataBase64}`;
    link.download = imageResult.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const activeLibs = Object.entries(status?.libraries || {})
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k);

  return (
    <section className="rounded-2xl pixie-glass-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Terminal className="h-4 w-4 text-indigo-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Python AI Studio (NLP &amp; Image Generation)
            </h2>
            {status?.available && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                Python {status.pythonVersion}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Real local Python engine using Pillow, Matplotlib, NumPy, scikit-learn (TF-IDF) &amp; VADER Sentiment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={nlpLoading || imgLoading || status?.available === false}
            onClick={handleRunNlp}
            className="pixie-glass-pill inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
          >
            {nlpLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Brain className="h-3.5 w-3.5 text-indigo-400" />}
            Run Python NLP
          </button>

          <button
            type="button"
            disabled={imgLoading || nlpLoading || status?.available === false}
            onClick={handleGenerateImage}
            className="pixie-btn-primary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {imgLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
            Generate Poster PNG
          </button>
        </div>
      </div>

      {/* Unavailable banner (e.g. Node-only Netlify host) */}
      {status?.available === false && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {status.reason || 'Python runtime is not available on this host.'}
        </div>
      )}

      {/* Installed libraries + theme selector */}
      {status?.available !== false && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {activeLibs.map((lib) => (
              <span
                key={lib}
                className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600"
              >
                {lib}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Poster Theme:</span>
            {POSTER_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPosterTheme(t.id)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                  posterTheme === t.id
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.dot }} />
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Generated Infographic Poster PNG Preview */}
      {imageResult && (
        <div className="mb-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950/80 p-2.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs text-slate-200">
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
              <span className="font-semibold">{imageResult.filename}</span>
              <span className="font-mono text-[10px] text-slate-400">
                {imageResult.width}×{imageResult.height} • {Math.round(imageResult.byteSize / 1024)} KB • {imageResult.processingMs}ms
              </span>
            </div>
            <button
              type="button"
              onClick={handleDownloadPoster}
              className="pixie-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Download PNG
            </button>
          </div>
          <img
            src={`data:${imageResult.mimeType};base64,${imageResult.dataBase64}`}
            alt={`Python-generated infographic poster for ${dataset.title}`}
            className="w-full h-auto rounded-xl border border-white/10"
          />
        </div>
      )}

      {/* NLP Insights Output */}
      {nlpResult && (
        <div className="grid gap-3 md:grid-cols-2">
          {/* Sentiment Meter + Summary Bullets */}
          <div className="pixie-glass-subcard rounded-xl p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                VADER Sentiment Polarity
              </span>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                {nlpResult.sentiment.label} ({nlpResult.sentiment.compound >= 0 ? '+' : ''}
                {nlpResult.sentiment.compound})
              </span>
            </div>

            <div className="mb-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${Math.max(0, nlpResult.sentiment.positivePct)}%` }}
                title={`Positive ${nlpResult.sentiment.positivePct}%`}
              />
              <div
                className="h-full bg-indigo-400"
                style={{ width: `${Math.max(0, nlpResult.sentiment.neutralPct)}%` }}
                title={`Neutral ${nlpResult.sentiment.neutralPct}%`}
              />
              <div
                className="h-full bg-rose-400"
                style={{ width: `${Math.max(0, nlpResult.sentiment.negativePct)}%` }}
                title={`Negative ${nlpResult.sentiment.negativePct}%`}
              />
            </div>

            <div className="mb-3 flex justify-between font-mono text-[10px] text-slate-500">
              <span>Pos {nlpResult.sentiment.positivePct}%</span>
              <span>Neu {nlpResult.sentiment.neutralPct}%</span>
              <span>Neg {nlpResult.sentiment.negativePct}%</span>
            </div>

            <ul className="space-y-1.5 text-xs text-slate-700">
              {nlpResult.summaryBullets.slice(0, 3).map((b, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Keywords, Entities & NumPy Stats */}
          <div className="pixie-glass-subcard rounded-xl p-3.5 space-y-3">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Tag className="h-3 w-3 text-indigo-500" />
                Top TF-IDF Keyphrases
              </div>
              <div className="flex flex-wrap gap-1.5">
                {nlpResult.keywords.slice(0, 10).map((kw) => (
                  <span
                    key={kw.term}
                    className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700"
                  >
                    {kw.term}
                  </span>
                ))}
              </div>
            </div>

            {nlpResult.entities.entities.length > 0 && (
              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Detected Entities ({nlpResult.entities.entities.length})
                </div>
                <div className="text-xs text-slate-700">
                  {nlpResult.entities.entities.slice(0, 6).join(' · ')}
                </div>
              </div>
            )}

            {nlpResult.numericStats.length > 0 && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                {nlpResult.numericStats.slice(0, 2).map((st) => (
                  <div
                    key={st.column}
                    className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="truncate font-bold text-slate-900">{st.column}</div>
                    <div className="font-mono text-[10px] text-slate-600">
                      μ {st.mean} · med {st.median} · σ {st.std}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
