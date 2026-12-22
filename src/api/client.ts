import type {
  AIModelTier,
  BrainActionResult,
  ConversionOptions,
  OutputFormat,
  SamplePreset,
  StructuredDataset,
} from '../../shared/types';

export interface HealthInfo {
  ok: boolean;
  geminiConnected: boolean;
  activeBrain: string;
  supportedInputs: string[];
  supportedOutputs: string[];
}

export interface IngestResponse {
  dataset: StructuredDataset;
  fallbackWarning?: string;
  previewUrl?: string;
}

export interface IngestProgress {
  stage: string;
  detail: string;
}

export interface PreviewResponse {
  format: OutputFormat;
  filename: string;
  mimeType: string;
  byteSize: number;
  previewText: string | null;
  cached?: boolean;
}

function buildHeaders(apiKey?: string, extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (apiKey && apiKey.trim()) {
    headers['x-gemini-api-key'] = apiKey.trim();
  }
  return headers;
}

async function readNdjsonIngestStream(
  res: Response,
  onProgress?: (p: IngestProgress) => void,
): Promise<IngestResponse> {
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as { error?: string }).error || 'Extraction request failed');
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/x-ndjson') || !res.body) {
    return (await res.json()) as IngestResponse;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: IngestResponse | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const evt = JSON.parse(trimmed) as
        | { type: 'progress'; stage: string; detail: string }
        | { type: 'result'; data: IngestResponse }
        | { type: 'error'; error: string };
      if (evt.type === 'progress') {
        onProgress?.({ stage: evt.stage, detail: evt.detail });
      } else if (evt.type === 'error') {
        throw new Error(evt.error);
      } else if (evt.type === 'result') {
        finalResult = evt.data;
      }
    }
  }

  if (buffer.trim()) {
    const evt = JSON.parse(buffer.trim()) as
      | { type: 'result'; data: IngestResponse }
      | { type: 'error'; error: string };
    if (evt.type === 'error') throw new Error(evt.error);
    if (evt.type === 'result') finalResult = evt.data;
  }

  if (!finalResult) {
    throw new Error('Incomplete response from extraction stream');
  }
  return finalResult;
}

export async function fetchHealth(apiKey?: string): Promise<HealthInfo> {
  const res = await fetch('/api/health', { headers: buildHeaders(apiKey) });
  if (!res.ok) throw new Error('Backend health check failed');
  return res.json();
}

export async function fetchSamples(): Promise<SamplePreset[]> {
  const res = await fetch('/api/samples');
  if (!res.ok) throw new Error('Failed to load sample presets');
  const data = (await res.json()) as { samples: SamplePreset[] };
  return data.samples;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function compressImageForUpload(file: File): Promise<{
  file: File;
  origSize: number;
  newSize: number;
  optimized: boolean;
}> {
  const origSize = file.size;
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return { file, origSize, newSize: origSize, optimized: false };
  }

  try {
    const MAX_DIM = 1800;
    let width = 0;
    let height = 0;
    let drawable: CanvasImageSource;
    let cleanup: () => void = () => {};

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() =>
        createImageBitmap(file),
      );
      width = bitmap.width;
      height = bitmap.height;
      drawable = bitmap;
      cleanup = () => bitmap.close();
    } else {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      drawable = img;
      cleanup = () => URL.revokeObjectURL(url);
    }

    const maxEdge = Math.max(width, height);
    // Keep small crisp lossless screenshots untouched so tiny UI text stays pixel-sharp
    if (origSize <= 450_000 && maxEdge <= MAX_DIM) {
      cleanup();
      return { file, origSize, newSize: origSize, optimized: false };
    }

    const scale = maxEdge > MAX_DIM ? MAX_DIM / maxEdge : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cleanup();
      return { file, origSize, newSize: origSize, optimized: false };
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawable, 0, 0, targetW, targetH);
    cleanup();

    const encode = (mime: string, quality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

    // WebP offers ~25-35% smaller uploads with sharper text edges; fallback to JPEG
    let blob = await encode('image/webp', 0.84);
    let ext = 'webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await encode('image/jpeg', 0.86);
      ext = 'jpg';
    }

    if (!blob || blob.size >= origSize * 0.95) {
      return { file, origSize, newSize: origSize, optimized: false };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    const nextFile = new File([blob], `${baseName}.${ext}`, {
      type: blob.type,
      lastModified: file.lastModified,
    });
    return { file: nextFile, origSize, newSize: nextFile.size, optimized: true };
  } catch {
    return { file, origSize, newSize: origSize, optimized: false };
  }
}

export async function ingestFiles(
  files: File[],
  prompt?: string,
  apiKey?: string,
  modelTier: AIModelTier = 'auto',
  onProgress?: (p: IngestProgress) => void,
): Promise<IngestResponse> {
  const hasImages = files.some((f) => f.type.startsWith('image/'));
  if (hasImages) {
    onProgress?.({
      stage: 'Optimizing Photos',
      detail: `Auto-rotating & compressing ${files.length} file(s) for fast reading...`,
    });
  }

  const processed = await Promise.all(files.map((f) => compressImageForUpload(f)));
  const totalOrig = processed.reduce((sum, p) => sum + p.origSize, 0);
  const totalNew = processed.reduce((sum, p) => sum + p.newSize, 0);
  const anyOptimized = processed.some((p) => p.optimized);

  if (anyOptimized && totalOrig > 0) {
    const pct = Math.max(1, Math.round(((totalOrig - totalNew) / totalOrig) * 100));
    onProgress?.({
      stage: 'Ready to Extract',
      detail: `Reduced upload from ${formatBytes(totalOrig)} → ${formatBytes(totalNew)} (${pct}% smaller)`,
    });
  }

  const form = new FormData();
  processed.forEach((p) => form.append('files', p.file));
  if (prompt && prompt.trim()) form.append('prompt', prompt.trim());
  form.append('modelTier', modelTier);

  const res = await fetch('/api/ingest?stream=1', {
    method: 'POST',
    headers: buildHeaders(apiKey),
    body: form,
  });
  return readNdjsonIngestStream(res, onProgress);
}

export async function ingestRawText(
  rawText: string,
  prompt?: string,
  apiKey?: string,
  modelTier: AIModelTier = 'auto',
  onProgress?: (p: IngestProgress) => void,
): Promise<IngestResponse> {
  const res = await fetch('/api/ingest?stream=1', {
    method: 'POST',
    headers: buildHeaders(apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ rawText, prompt, modelTier }),
  });
  return readNdjsonIngestStream(res, onProgress);
}

export async function ingestSample(
  sampleId: string,
  prompt?: string,
  apiKey?: string,
  modelTier: AIModelTier = 'auto',
  onProgress?: (p: IngestProgress) => void,
): Promise<IngestResponse> {
  const res = await fetch('/api/ingest-sample?stream=1', {
    method: 'POST',
    headers: buildHeaders(apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ sampleId, prompt, modelTier }),
  });
  return readNdjsonIngestStream(res, onProgress);
}

export async function sendBrainMessage(params: {
  dataset: StructuredDataset;
  message: string;
  previousInteractionId?: string;
  apiKey?: string;
  modelTier?: AIModelTier;
}): Promise<BrainActionResult> {
  const res = await fetch('/api/brain/chat', {
    method: 'POST',
    headers: buildHeaders(params.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      dataset: params.dataset,
      message: params.message,
      previousInteractionId: params.previousInteractionId,
      modelTier: params.modelTier || 'auto',
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'AI Brain request failed');
  return json as BrainActionResult;
}

export async function runAutoClean(params: {
  dataset: StructuredDataset;
  apiKey?: string;
  modelTier?: AIModelTier;
}): Promise<BrainActionResult> {
  const res = await fetch('/api/brain/auto-clean', {
    method: 'POST',
    headers: buildHeaders(params.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      dataset: params.dataset,
      modelTier: params.modelTier || 'auto',
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'AI Auto-Clean failed');
  return json as BrainActionResult;
}

export async function previewConversion(
  dataset: StructuredDataset,
  format: OutputFormat,
  options?: ConversionOptions,
): Promise<PreviewResponse> {
  const res = await fetch('/api/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataset, format, options }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Preview failed');
  return json as PreviewResponse;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function extractFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="?([^"]+)"?/i);
  return match?.[1] || fallback;
}

export async function downloadConversion(
  dataset: StructuredDataset,
  format: OutputFormat,
  options?: ConversionOptions,
): Promise<string> {
  const res = await fetch('/api/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataset, format, options }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Failed to convert to .${format}`);
  }
  const blob = await res.blob();
  const filename = extractFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    `converted.${format}`,
  );
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadZipBundle(
  dataset: StructuredDataset,
  formats: OutputFormat[],
  options?: ConversionOptions,
): Promise<string> {
  const res = await fetch('/api/convert-zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataset, formats, options }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Batch ZIP conversion failed');
  }
  const blob = await res.blob();
  const filename = extractFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    'pixie_bundle.zip',
  );
  triggerBlobDownload(blob, filename);
  return filename;
}

export interface PythonStatusInfo {
  available: boolean;
  pythonVersion?: string;
  libraries: Record<string, string | null>;
  reason?: string;
}

export interface PythonNlpResponse {
  ok: boolean;
  engine: string;
  processingMs: number;
  sentiment: {
    label: 'Positive' | 'Neutral' | 'Negative';
    compound: number;
    positivePct: number;
    neutralPct: number;
    negativePct: number;
    highlights: Array<{ text: string; compound: number; tone: string }>;
  };
  keywords: Array<{ term: string; score: number }>;
  entities: {
    emails: string[];
    currencies: string[];
    percentages: string[];
    dates: string[];
    entities: string[];
    categories: string[];
  };
  numericStats: Array<{
    column: string;
    count: number;
    mean: number;
    median: number;
    min: number;
    max: number;
    std: number;
  }>;
  stats: {
    wordCount: number;
    uniqueWords: number;
    lexicalRichnessPct: number;
    segmentCount: number;
    rowCount: number;
  };
  summaryBullets: string[];
}

export interface PythonImageResponse {
  ok: boolean;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  dataBase64: string;
  engine: string;
  processingMs: number;
  nlp: PythonNlpResponse;
}

export async function fetchPythonStatus(): Promise<PythonStatusInfo> {
  const res = await fetch('/api/python/status');
  if (!res.ok) {
    return { available: false, libraries: {}, reason: 'Status check failed' };
  }
  return res.json();
}

export async function runPythonNlpApi(dataset: StructuredDataset): Promise<PythonNlpResponse> {
  const res = await fetch('/api/python/nlp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataset }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error((json as { error?: string }).error || 'Python NLP failed');
  return json as PythonNlpResponse;
}

export async function generatePythonImageApi(
  dataset: StructuredDataset,
  theme: 'midnight' | 'cobalt' | 'emerald' | 'sunset',
): Promise<PythonImageResponse> {
  const res = await fetch('/api/python/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataset, theme }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error((json as { error?: string }).error || 'Python image generation failed');
  return json as PythonImageResponse;
}
