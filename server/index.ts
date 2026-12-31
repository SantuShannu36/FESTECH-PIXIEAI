import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import multer from 'multer';
import type { AIModelTier, ConversionOptions, OutputFormat, StructuredDataset } from '../shared/types.js';
import { convertDataset, convertMultipleToZip } from './services/converters.js';
import {
  getPythonStatus,
  runPythonImageGeneration,
  runPythonNlp,
} from './services/pythonBridge.js';
import { runLocalAutoClean, runLocalBrainChat } from './services/datasetMutations.js';
import {
  autoCleanWithGemini,
  converseWithGeminiBrain,
  extractWithGemini,
  type GeminiSourceInput,
} from './services/geminiBrain.js';
import {
  extractImageLocally,
  mergeDatasets,
  parseDocxBuffer,
  parseExcelBuffer,
  parseJsonBuffer,
  parsePdfLocally,
  parseRawTextIntoDataset,
} from './services/localExtractor.js';
import {
  ensureSampleAssets,
  getSamplesDir,
  RAW_NOTES_SAMPLE,
  SAMPLE_PRESETS,
} from './samples/sampleAssets.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const isServerless = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT,
);

app.use(cors());

// Normalize Netlify Functions base path so Express /api/* routes always match
app.use((req: Request, _res: Response, next) => {
  const prefix = '/.netlify/functions/api';
  if (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`)) {
    req.url = `/api${req.url.slice(prefix.length)}`;
  }
  next();
});

app.use(express.json({ limit: '25mb' }));
app.use('/samples', express.static(getSamplesDir()));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function resolveApiKey(req: Request): string | undefined {
  const headerKey = req.header('x-gemini-api-key')?.trim();
  if (headerKey) return headerKey;
  const envKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  return envKey || undefined;
}

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.heic',
  '.heif',
  '.avif',
  '.jfif',
  '.bmp',
  '.gif',
  '.tif',
  '.tiff',
]);

function normalizeImageMime(filename: string, mimeType: string): string {
  if (mimeType && mimeType.startsWith('image/')) return mimeType;
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.heic') return 'image/heic';
  if (ext === '.heif') return 'image/heif';
  if (ext === '.avif') return 'image/avif';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  if (ext === '.tif' || ext === '.tiff') return 'image/tiff';
  return 'image/jpeg';
}

function detectSourceType(filename: string, mimeType: string): StructuredDataset['sourceType'] {
  const ext = path.extname(filename).toLowerCase();
  if ((mimeType && mimeType.startsWith('image/')) || IMAGE_EXTENSIONS.has(ext)) {
    return 'image';
  }
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'pdf';
  if (ext === '.xlsx' || ext === '.xls' || mimeType.includes('spreadsheet')) return 'excel';
  if (ext === '.csv' || ext === '.tsv' || mimeType === 'text/csv') return 'csv';
  if (ext === '.docx' || mimeType.includes('wordprocessingml')) return 'docx';
  if (ext === '.json' || mimeType === 'application/json') return 'json';
  return 'text';
}

interface UploadedSourceItem {
  buffer?: Buffer;
  filename: string;
  mimeType: string;
  rawText?: string;
}

type ProgressCallback = (stage: string, detail: string) => void;

function parseModelTier(raw: unknown): AIModelTier {
  if (raw === 'fast' || raw === 'balanced' || raw === 'deep' || raw === 'auto') return raw;
  return 'auto';
}

async function ingestSources(params: {
  sources: UploadedSourceItem[];
  customPrompt?: string;
  apiKey?: string;
  modelTier?: AIModelTier;
  onProgress?: ProgressCallback;
}): Promise<{ dataset: StructuredDataset; fallbackWarning?: string }> {
  const { sources, customPrompt, apiKey, modelTier = 'auto', onProgress } = params;
  let fallbackWarning: string | undefined;

  onProgress?.(
    'Preparing Sources',
    `Analyzing ${sources.length} input${sources.length > 1 ? 's' : ''} (${sources.map((s) => s.filename).join(', ')})...`,
  );

  // When Gemini API Key is configured, pass all sources in a unified parallel multimodal call
  if (apiKey) {
    try {
      const geminiInputs: GeminiSourceInput[] = await Promise.all(
        sources.map(async (item): Promise<GeminiSourceInput> => {
          const sourceType = item.rawText && !item.buffer ? 'text' : detectSourceType(item.filename, item.mimeType);
          let textForGemini = item.rawText;
          if (item.buffer && !textForGemini) {
            if (sourceType === 'excel') {
              const pre = await parseExcelBuffer(item.buffer, item.filename);
              textForGemini = JSON.stringify({ columns: pre.columns, rows: pre.rows });
            } else if (sourceType === 'docx') {
              const pre = await parseDocxBuffer(item.buffer, item.filename);
              textForGemini = JSON.stringify({ columns: pre.columns, rows: pre.rows });
            } else if (sourceType === 'csv' || sourceType === 'json' || sourceType === 'text') {
              textForGemini = item.buffer.toString('utf8');
            }
          }
          return {
            buffer: item.buffer,
            mimeType: sourceType === 'image' ? normalizeImageMime(item.filename, item.mimeType) : item.mimeType,
            rawText: textForGemini,
            sourceType,
            sourceFilename: item.filename,
          };
        }),
      );

      onProgress?.(
        'Gemini Multimodal Extraction',
        `Running ${modelTier === 'auto' ? 'smart-routed Gemini' : `Gemini (${modelTier})`} schema extraction & insight synthesis...`,
      );
      const dataset = await extractWithGemini({
        apiKey,
        sources: geminiInputs,
        customPrompt,
        modelTier,
      });
      onProgress?.('AI Conversion Blueprint Ready', 'Built Excel formulas, Word brief, and PowerPoint slide analytics.');
      return { dataset };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini call failed';
      fallbackWarning = `Gemini API error (${msg}). Fell back to local extraction engine.`;
    }
  }

  // Local / Zero-Key Real Extraction Pipeline (parallelized across files, pooled for OCR)
  onProgress?.(
    'Local Vision & Structural Parsing',
    `Extracting tables & fields from ${sources.length} source${sources.length > 1 ? 's' : ''}...`,
  );

  const extractedList: StructuredDataset[] = await Promise.all(
    sources.map(async (item): Promise<StructuredDataset> => {
      const sourceType = item.rawText && !item.buffer ? 'text' : detectSourceType(item.filename, item.mimeType);
      if (item.rawText && !item.buffer) {
        return parseRawTextIntoDataset(item.rawText, 'text', item.filename, 'structured-parser', 91);
      }
      if (!item.buffer) {
        throw new Error(`No file buffer or text provided for ${item.filename}.`);
      }

      switch (sourceType) {
        case 'image':
          return extractImageLocally(item.buffer, item.filename);
        case 'excel':
          return parseExcelBuffer(item.buffer, item.filename);
        case 'docx':
          return parseDocxBuffer(item.buffer, item.filename);
        case 'pdf':
          return parsePdfLocally(item.buffer, item.filename);
        case 'json':
          return parseJsonBuffer(item.buffer.toString('utf8'), item.filename);
        case 'csv':
        case 'text':
        default:
          return parseRawTextIntoDataset(
            item.buffer.toString('utf8'),
            sourceType,
            item.filename,
            'structured-parser',
            95,
          );
      }
    }),
  );

  onProgress?.('AI Quality Audit & Blueprint', 'Computing group-by breakdowns, quality flags, and export rankings...');
  const merged = mergeDatasets(extractedList);
  return { dataset: merged, fallbackWarning };
}

const multiUpload = upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'files', maxCount: 10 },
]);

function handleMultiUpload(req: Request, res: Response, next: express.NextFunction) {
  multiUpload(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    const msg =
      err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
        ? 'Photo/file exceeds the 25 MB upload limit. Please use a smaller photo.'
        : err instanceof Error
          ? err.message
          : 'Upload failed.';
    res.status(400).json({ error: msg });
  });
}

app.get('/api/health', (req: Request, res: Response) => {
  const hasServerKey = Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());
  const hasHeaderKey = Boolean(req.header('x-gemini-api-key')?.trim());
  res.json({
    ok: true,
    geminiConnected: hasServerKey || hasHeaderKey,
    activeBrain: hasServerKey || hasHeaderKey ? 'gemini-3.5-flash-lite' : 'local-ocr-and-rules',
    supportedInputs: ['png', 'jpg', 'jpeg', 'webp', 'pdf', 'xlsx', 'csv', 'tsv', 'docx', 'json', 'txt', 'md'],
    supportedOutputs: ['xlsx', 'docx', 'pptx', 'pdf', 'csv', 'json', 'sql', 'md', 'html'],
  });
});

app.get('/api/samples', (_req: Request, res: Response) => {
  res.json({ samples: SAMPLE_PRESETS });
});

app.post('/api/ingest', handleMultiUpload, async (req: Request, res: Response) => {
  const wantsStream = req.query.stream === '1';
  const sendNdjson = (payload: Record<string, unknown>) => {
    res.write(`${JSON.stringify(payload)}\n`);
  };

  if (wantsStream) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
  }

  try {
    const apiKey = resolveApiKey(req);
    const customPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt : undefined;
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : undefined;
    const modelTier = parseModelTier(req.body?.modelTier);

    const fileMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
    const uploadedFiles = [...(fileMap.file || []), ...(fileMap.files || [])];

    const sources: UploadedSourceItem[] = uploadedFiles.map((f) => ({
      buffer: f.buffer,
      filename: f.originalname,
      mimeType: f.mimetype,
    }));

    if (rawText && rawText.trim()) {
      sources.push({
        rawText: rawText.trim(),
        filename: 'pasted_notes.txt',
        mimeType: 'text/plain',
      });
    }

    if (sources.length === 0) {
      if (wantsStream) {
        sendNdjson({ type: 'error', error: 'Please upload at least one file or paste source data.' });
        res.end();
      } else {
        res.status(400).json({ error: 'Please upload at least one file or paste source data.' });
      }
      return;
    }

    const result = await ingestSources({
      sources,
      customPrompt,
      apiKey,
      modelTier,
      onProgress: wantsStream ? (stage, detail) => sendNdjson({ type: 'progress', stage, detail }) : undefined,
    });

    if (wantsStream) {
      sendNdjson({ type: 'result', data: result });
      res.end();
    } else {
      res.json(result);
    }
  } catch (err) {
    console.error('Ingest error:', err);
    const errorMsg = err instanceof Error ? err.message : 'Failed to extract structured data from source.';
    if (wantsStream) {
      sendNdjson({ type: 'error', error: errorMsg });
      res.end();
    } else {
      res.status(500).json({ error: errorMsg });
    }
  }
});

app.post('/api/ingest-sample', async (req: Request, res: Response) => {
  const wantsStream = req.query.stream === '1';
  const sendNdjson = (payload: Record<string, unknown>) => {
    res.write(`${JSON.stringify(payload)}\n`);
  };
  if (wantsStream) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
  }

  try {
    const sampleId = String(req.body?.sampleId || '');
    const customPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt : undefined;
    const modelTier = parseModelTier(req.body?.modelTier);
    const apiKey = resolveApiKey(req);

    let sources: UploadedSourceItem[] | null = null;
    let previewUrl: string | undefined;

    if (sampleId === 'student-roster-photo') {
      const filePath = path.join(getSamplesDir(), 'student-roster-photo.png');
      if (!fs.existsSync(filePath)) await ensureSampleAssets();
      sources = [{ buffer: fs.readFileSync(filePath), filename: 'student-roster-photo.png', mimeType: 'image/png' }];
      previewUrl = '/samples/student-roster-photo.png';
    } else if (sampleId === 'vendor-ledger-photo') {
      const filePath = path.join(getSamplesDir(), 'vendor-ledger-photo.png');
      if (!fs.existsSync(filePath)) await ensureSampleAssets();
      sources = [{ buffer: fs.readFileSync(filePath), filename: 'vendor-ledger-photo.png', mimeType: 'image/png' }];
      previewUrl = '/samples/vendor-ledger-photo.png';
    } else if (sampleId === 'hackathon-notes') {
      sources = [{ rawText: RAW_NOTES_SAMPLE, filename: 'hackathon_checkin_notes.txt', mimeType: 'text/plain' }];
    }

    if (!sources) {
      if (wantsStream) {
        sendNdjson({ type: 'error', error: `Unknown sample preset: ${sampleId}` });
        res.end();
      } else {
        res.status(404).json({ error: `Unknown sample preset: ${sampleId}` });
      }
      return;
    }

    const result = await ingestSources({
      sources,
      customPrompt,
      apiKey,
      modelTier,
      onProgress: wantsStream ? (stage, detail) => sendNdjson({ type: 'progress', stage, detail }) : undefined,
    });

    const payload = { ...result, previewUrl };
    if (wantsStream) {
      sendNdjson({ type: 'result', data: payload });
      res.end();
    } else {
      res.json(payload);
    }
  } catch (err) {
    console.error('Sample ingest error:', err);
    const errorMsg = err instanceof Error ? err.message : 'Failed to load sample preset.';
    if (wantsStream) {
      sendNdjson({ type: 'error', error: errorMsg });
      res.end();
    } else {
      res.status(500).json({ error: errorMsg });
    }
  }
});

app.post('/api/brain/chat', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    const message = String(req.body?.message || '').trim();
    const modelTier = parseModelTier(req.body?.modelTier);
    const previousInteractionId =
      typeof req.body?.previousInteractionId === 'string'
        ? req.body.previousInteractionId
        : undefined;

    if (!dataset || !message) {
      res.status(400).json({ error: 'Both dataset and message are required.' });
      return;
    }

    const apiKey = resolveApiKey(req);
    if (apiKey) {
      try {
        const result = await converseWithGeminiBrain({
          apiKey,
          dataset,
          message,
          previousInteractionId,
          modelTier,
        });
        res.json(result);
        return;
      } catch (err) {
        const local = runLocalBrainChat(dataset, message);
        res.json({
          ...local,
          reply: `(Gemini note: ${err instanceof Error ? err.message : 'API error'}. Executed locally instead.)\n\n${local.reply}`,
        });
        return;
      }
    }

    res.json(runLocalBrainChat(dataset, message));
  } catch (err) {
    console.error('Brain chat error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'AI Brain failed to process command.',
    });
  }
});

app.post('/api/brain/auto-clean', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    const modelTier = parseModelTier(req.body?.modelTier);
    if (!dataset) {
      res.status(400).json({ error: 'Dataset is required.' });
      return;
    }

    const apiKey = resolveApiKey(req);
    if (apiKey) {
      try {
        const result = await autoCleanWithGemini({ apiKey, dataset, modelTier });
        res.json(result);
        return;
      } catch (err) {
        const local = runLocalAutoClean(dataset);
        res.json({
          ...local,
          reply: `(Gemini note: ${err instanceof Error ? err.message : 'API error'}. Ran local auto-clean instead.)\n\n${local.reply}`,
        });
        return;
      }
    }

    res.json(runLocalAutoClean(dataset));
  } catch (err) {
    console.error('Auto-clean error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'AI auto-clean failed.',
    });
  }
});

app.post('/api/convert', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    const format = req.body?.format as OutputFormat | undefined;
    const options = req.body?.options as ConversionOptions | undefined;

    if (!dataset || !format) {
      res.status(400).json({ error: 'Both dataset and format are required.' });
      return;
    }

    const file = await convertDataset(dataset, format, options);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('X-Conversion-Cache', file.cached ? 'HIT' : 'MISS');
    res.send(file.buffer);
  } catch (err) {
    console.error('Convert error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Conversion failed.',
    });
  }
});

app.post('/api/preview', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    const format = req.body?.format as OutputFormat | undefined;
    const options = req.body?.options as ConversionOptions | undefined;

    if (!dataset || !format) {
      res.status(400).json({ error: 'Both dataset and format are required.' });
      return;
    }

    const file = await convertDataset(dataset, format, options);
    res.json({
      format,
      filename: file.filename,
      mimeType: file.mimeType,
      byteSize: file.buffer.length,
      previewText: file.previewText ?? null,
      cached: Boolean(file.cached),
    });
  } catch (err) {
    console.error('Preview error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Preview generation failed.',
    });
  }
});

app.post('/api/convert-zip', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    const formats = (req.body?.formats as OutputFormat[] | undefined) || [
      'xlsx',
      'docx',
      'pptx',
      'pdf',
      'csv',
      'json',
    ];
    const options = req.body?.options as ConversionOptions | undefined;

    if (!dataset) {
      res.status(400).json({ error: 'Dataset is required.' });
      return;
    }

    const zipFile = await convertMultipleToZip(dataset, formats, options);
    res.setHeader('Content-Type', zipFile.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${zipFile.filename}"`);
    res.send(zipFile.buffer);
  } catch (err) {
    console.error('ZIP convert error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Batch ZIP export failed.',
    });
  }
});

app.get('/api/python/status', async (_req: Request, res: Response) => {
  const status = await getPythonStatus();
  res.json(status);
});

app.post('/api/python/nlp', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    if (!dataset) {
      res.status(400).json({ error: 'Dataset is required.' });
      return;
    }
    const result = await runPythonNlp(dataset);
    res.json(result);
  } catch (err) {
    console.error('Python NLP error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Python NLP analysis failed.',
    });
  }
});

app.post('/api/python/generate-image', async (req: Request, res: Response) => {
  try {
    const dataset = req.body?.dataset as StructuredDataset | undefined;
    const rawTheme = String(req.body?.theme || 'midnight');
    const theme =
      rawTheme === 'cobalt' || rawTheme === 'emerald' || rawTheme === 'sunset'
        ? rawTheme
        : 'midnight';

    if (!dataset) {
      res.status(400).json({ error: 'Dataset is required.' });
      return;
    }
    const result = await runPythonImageGeneration(dataset, theme);
    res.json(result);
  } catch (err) {
    console.error('Python image generation error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Python image generation failed.',
    });
  }
});

// Serve built React app in local/node production (Netlify serves dist/ via CDN)
if (!isServerless) {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }
}

export { app };

async function boot() {
  await ensureSampleAssets();
  const server = app.listen(PORT, (err?: Error) => {
    if (err) {
      console.error(`Failed to bind port ${PORT}:`, err);
      process.exit(1);
    }
    console.log(`Pixie AI server listening on http://localhost:${PORT}`);
  });
  server.on('error', (err) => {
    console.error('Server socket error:', err);
    process.exit(1);
  });
}

const entryArg = (process.argv[1] || '').replace(/\\/g, '/');
const isMainModule = entryArg.endsWith('server/index.js') || entryArg.endsWith('server/index.ts');

if (!isServerless && isMainModule) {
  boot().catch((err) => {
    console.error('Failed to start Pixie AI server:', err);
    process.exit(1);
  });
}
