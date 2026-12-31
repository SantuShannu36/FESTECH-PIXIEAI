import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import sharp from 'sharp';
import type {
  AIModelTier,
  BrainActionResult,
  CellValue,
  ColumnType,
  DataColumn,
  DataQualityNote,
  ExtractionEngine,
  OutputFormat,
  StructuredDataset,
} from '../../shared/types.js';
import { enrichDataset, slugifyKey } from './datasetUtils.js';
import { applyBrainOperations, type BrainOperation } from './datasetMutations.js';

export type GeminiModelName = 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen' | 'gemini-4-neon';
type ThinkingLevel = 'minimal' | 'low' | 'medium';

const clientCache = new Map<string, GoogleGenAI>();
function getGeminiClient(apiKey: string, timeoutMs = 18_000): GoogleGenAI {
  const cacheKey = `${apiKey}:${timeoutMs}`;
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs } });
    if (clientCache.size > 20) clientCache.clear();
    clientCache.set(cacheKey, client);
  }
  return client;
}

export function resolveGeminiConfig(
  tier: AIModelTier = 'auto',
): { model: GeminiModelName; thinkingLevel: ThinkingLevel; resolution: 'medium' | 'high' } {
  if (tier === 'balanced') {
    return { model: 'gemini-4-hydrogen', thinkingLevel: 'low', resolution: 'high' };
  }
  if (tier === 'deep') {
    return { model: 'gemini-4-neon', thinkingLevel: 'low', resolution: 'high' };
  }
  // 'auto' and 'fast': route to ultra-fast Gemini 3.5 Flash-Lite with minimal thinking (~2-4s)
  return { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', resolution: 'medium' };
}

async function createInteractionFastFallback(params: {
  apiKey: string;
  tier: AIModelTier;
  systemInstruction: string;
  input: unknown;
  schema: Record<string, unknown>;
  previousInteractionId?: string;
}) {
  const primary = resolveGeminiConfig(params.tier);
  const timeoutMs = primary.model === 'gemini-3.5-flash-lite' ? 30_000 : 14_000;
  const ai = getGeminiClient(params.apiKey, timeoutMs);

  const runCall = async (model: GeminiModelName, thinkingLevel: ThinkingLevel, client: GoogleGenAI) => {
    return client.interactions.create({
      model,
      system_instruction: params.systemInstruction,
      input: params.input as Parameters<typeof client.interactions.create>[0]['input'],
      ...(params.previousInteractionId && model === primary.model
        ? { previous_interaction_id: params.previousInteractionId }
        : {}),
      generation_config: { thinking_level: thinkingLevel },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: params.schema,
      },
    });
  };

  try {
    const interaction = await runCall(primary.model, primary.thinkingLevel, ai);
    return { interaction, modelUsed: primary.model };
  } catch (err) {
    // If balanced/deep model stalls or errors, fall back immediately to fast Gemini 3.5 Flash-Lite
    if (primary.model !== 'gemini-3.5-flash-lite') {
      const fastAi = getGeminiClient(params.apiKey, 20_000);
      const interaction = await runCall('gemini-3.5-flash-lite', 'minimal', fastAi);
      return { interaction, modelUsed: 'gemini-3.5-flash-lite' as GeminiModelName };
    }
    throw err;
  }
}

const extractionCache = new Map<string, StructuredDataset>();
const MAX_EXTRACTION_CACHE = 25;

function computeExtractionKey(
  sources: GeminiSourceInput[],
  customPrompt: string | undefined,
  tier: AIModelTier,
): string {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify({ tier, prompt: customPrompt || '' }));
  for (const s of sources) {
    hash.update(s.sourceFilename);
    if (s.buffer) hash.update(s.buffer);
    else if (s.rawText) hash.update(s.rawText);
  }
  return hash.digest('hex');
}

async function optimizeImageForGemini(
  buffer: Buffer,
  mimeType: string,
  maxEdge = 1600,
): Promise<{ data: string; mimeType: string }> {
  try {
    const meta = await sharp(buffer).metadata();
    const maxDim = Math.max(meta.width || 0, meta.height || 0);
    // Keep small crisp lossless screenshots intact for tiny glyphs
    if (mimeType === 'image/png' && buffer.length < 320_000 && maxDim <= maxEdge) {
      return { data: buffer.toString('base64'), mimeType: 'image/png' };
    }
    let pipeline = sharp(buffer).rotate().flatten({ background: '#FFFFFF' });
    if (maxDim > maxEdge) {
      pipeline = pipeline.resize({
        width: (meta.width || 0) >= (meta.height || 0) ? maxEdge : undefined,
        height: (meta.height || 0) > (meta.width || 0) ? maxEdge : undefined,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }
    const optimized = await pipeline
      .sharpen({ sigma: 0.6 })
      .webp({ quality: 82, effort: 2 })
      .toBuffer();
    return { data: optimized.toString('base64'), mimeType: 'image/webp' };
  } catch {
    return { data: buffer.toString('base64'), mimeType };
  }
}

const EXTRACTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Concise title describing the extracted dataset.' },
    subtitle: { type: 'string', description: 'Context line (institution, timeframe, source).' },
    domainCategory: {
      type: 'string',
      description: 'Domain label e.g. Academic Student Roster, Financial Ledger, Sales Pipeline, HR Directory.',
    },
    summary: { type: 'string', description: '2-sentence executive summary of the data.' },
    contentKind: {
      type: 'string',
      enum: ['table', 'document', 'notes', 'mixed'],
      description: 'Best natural kind of the input: table (rosters, invoices, spreadsheets), document (letters, essays, articles, paragraphs), notes (bullet lists, rough handwritten notes), or mixed.',
    },
    extractedText: {
      type: 'string',
      description: 'VERBATIM transcription of every word, heading, punctuation mark, numbering, salutation, signature, and line break EXACTLY as shown in the source image/text. Never summarize or omit lines.',
    },
    exactBlocks: {
      type: 'array',
      description: 'Line-by-line or paragraph-by-paragraph visual blocks matching the EXACT font size, bolding, italic, underline, alignment, and spacing seen in the image (use "" text for intentional blank lines).',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          size: { type: 'number', description: 'Font size in points (e.g. 20-26 main title, 14-16 subheading, 11 body, 9 caption).' },
          bold: { type: 'boolean' },
          italic: { type: 'boolean' },
          underline: { type: 'boolean' },
          align: { type: 'string', enum: ['left', 'center', 'right'] },
          spaceAfter: { type: 'number', description: 'Vertical gap in points after this block (e.g. 0, 4, 8, 12).' },
        },
        required: ['text', 'size'],
      },
    },
    executiveBrief: {
      type: 'string',
      description: 'Short executive paragraph for Word/PowerPoint reports.',
    },
    pptxHeadline: { type: 'string', description: 'Short headline for PowerPoint Slide 1.' },
    chartTitle: { type: 'string', description: 'Title for PowerPoint Slide 2 chart.' },
    actionItems: {
      type: 'array',
      items: { type: 'string' },
      description: '2-3 concrete recommended next actions.',
    },
    confidence: { type: 'number', description: 'Extraction confidence 0-100.' },
    columns: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          label: { type: 'string' },
          type: {
            type: 'string',
            enum: ['text', 'number', 'currency', 'percentage', 'date', 'email', 'phone', 'status', 'id'],
          },
        },
        required: ['key', 'label', 'type'],
      },
    },
    rows: {
      type: 'array',
      description: 'Rows as string[][] matching columns[] order. Use "" for blank cells.',
      items: {
        type: 'array',
        items: { type: 'string' },
      },
    },
    insights: {
      type: 'array',
      items: { type: 'string' },
      description: '2-4 concise data-grounded insights.',
    },
    dataQualityNotes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['info', 'warning', 'error'] },
          message: { type: 'string' },
          rowIndex: { type: 'integer' },
          columnKey: { type: 'string' },
          suggestedFix: { type: 'string' },
        },
        required: ['severity', 'message'],
      },
    },
    topFormats: {
      type: 'array',
      description: 'Top 3 best target formats from xlsx, docx, pptx, pdf, csv, json, sql, md, html.',
      items: {
        type: 'object',
        properties: {
          format: {
            type: 'string',
            enum: ['xlsx', 'docx', 'pptx', 'pdf', 'csv', 'json', 'sql', 'md', 'html'],
          },
          score: { type: 'integer' },
          badge: { type: 'string' },
          reason: { type: 'string' },
          layoutPreview: { type: 'string' },
        },
        required: ['format', 'score', 'badge', 'reason', 'layoutPreview'],
      },
    },
  },
  required: [
    'title',
    'subtitle',
    'domainCategory',
    'summary',
    'confidence',
    'columns',
    'rows',
    'insights',
  ],
};

const BRAIN_CHAT_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Concise natural-language assistant reply.',
    },
    operations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: {
            type: 'string',
            enum: [
              'update_metadata',
              'add_column',
              'rename_column',
              'delete_column',
              'sort_rows',
              'filter_rows',
              'update_cells',
              'add_rows',
              'delete_rows',
              'normalize_column_case',
              'fill_missing',
              'deduplicate',
              'update_insights',
            ],
          },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          summary: { type: 'string' },
          domainCategory: { type: 'string' },
          key: { type: 'string' },
          label: { type: 'string' },
          colType: {
            type: 'string',
            enum: ['text', 'number', 'currency', 'percentage', 'date', 'email', 'phone', 'status', 'id'],
          },
          defaultValue: { type: 'string' },
          columnValues: { type: 'array', items: { type: 'string' } },
          columnKey: { type: 'string' },
          newLabel: { type: 'string' },
          direction: { type: 'string', enum: ['asc', 'desc'] },
          keepIndices: { type: 'array', items: { type: 'integer' } },
          edits: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                rowIndex: { type: 'integer' },
                columnKey: { type: 'string' },
                value: { type: 'string' },
              },
              required: ['rowIndex', 'columnKey', 'value'],
            },
          },
          newRows: {
            type: 'array',
            items: { type: 'array', items: { type: 'string' } },
          },
          rowIndices: { type: 'array', items: { type: 'integer' } },
          mode: { type: 'string', enum: ['title', 'upper', 'lower', 'trim'] },
          fillValue: { type: 'string' },
          insights: { type: 'array', items: { type: 'string' } },
        },
        required: ['op'],
      },
    },
    triggerDownloads: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['xlsx', 'docx', 'pptx', 'pdf', 'csv', 'json', 'sql', 'md', 'html'],
      },
    },
  },
  required: ['reply', 'operations', 'triggerDownloads'],
};

interface GeminiExtractedPayload {
  title: string;
  subtitle: string;
  domainCategory: string;
  summary: string;
  contentKind?: 'table' | 'document' | 'notes' | 'mixed';
  extractedText?: string;
  exactBlocks?: Array<{
    text: string;
    size: number;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    align?: 'left' | 'center' | 'right';
    spaceAfter?: number;
  }>;
  executiveBrief?: string;
  pptxHeadline?: string;
  chartTitle?: string;
  actionItems?: string[];
  confidence: number;
  columns: Array<{ key: string; label: string; type: ColumnType; description?: string }>;
  rows: string[][];
  insights: string[];
  dataQualityNotes?: Array<{
    severity: 'info' | 'warning' | 'error';
    message: string;
    rowIndex?: number;
    columnKey?: string;
    suggestedFix?: string;
  }>;
  topFormats?: Array<{
    format: OutputFormat;
    score: number;
    badge: string;
    reason: string;
    layoutPreview: string;
  }>;
}

export interface GeminiSourceInput {
  buffer?: Buffer;
  mimeType?: string;
  rawText?: string;
  sourceType: StructuredDataset['sourceType'];
  sourceFilename: string;
}

export async function extractWithGemini(params: {
  apiKey: string;
  sources: GeminiSourceInput[];
  customPrompt?: string;
  modelTier?: AIModelTier;
}): Promise<StructuredDataset> {
  const startedAt = Date.now();
  const tier = params.modelTier || 'auto';
  const cacheKey = computeExtractionKey(params.sources, params.customPrompt, tier);
  const cached = extractionCache.get(cacheKey);
  if (cached) {
    extractionCache.delete(cacheKey);
    extractionCache.set(cacheKey, cached);
    return { ...structuredClone(cached), processingMs: Date.now() - startedAt };
  }

  const cfg = resolveGeminiConfig(tier);
  const filenames = params.sources.map((s) => s.sourceFilename).join(', ');
  const primarySource = params.sources[0];
  const maxEdge = tier === 'deep' || tier === 'balanced' ? 1800 : 1400;

  const instructionText = [
    `Read and extract all content from (${filenames}) into clean JSON.`,
    params.sources.length > 1 ? 'Combine multiple inputs cleanly without duplicating headers.' : '',
    params.customPrompt ? `User instructions: ${params.customPrompt}` : '',
    'Rules: Always transcribe extractedText VERBATIM with exact wording, headings, punctuation, numbering, blank lines, and line breaks EXACTLY as seen in the source (never summarize or skip lines). Also populate exactBlocks[] matching every visible line/heading/paragraph with its TRUE relative font size in pt (e.g. 20-24 main heading, 14-16 section heading, 11 normal body, 9-10 footer/date), bold, italic, underline, align (left/center/right), and spaceAfter pt gap exactly as seen visually in the photo. Set contentKind to "table" (clear rows/columns like rosters, invoices, sheets), "document" (letters, essays, articles, forms), "notes" (bullets, reminders, rough handwritten notes), or "mixed". Handle rotated/shadowed phone photos and colored headers carefully. Watch OCR confusables (0 vs O, 1 vs I/l). Also populate columns[]/rows[][] cleanly when tabular records exist (use "" for missing cells). Rank topFormats (top 3).',
  ]
    .filter(Boolean)
    .join('\n');

  // Optimize all images/sources concurrently in parallel (handles missing/octet-stream mobile MIMEs!)
  const preparedBlocks = await Promise.all(
    params.sources.map(async (src): Promise<Record<string, unknown> | null> => {
      if (src.buffer && (src.sourceType === 'image' || src.mimeType?.startsWith('image/'))) {
        const safeMime = src.mimeType?.startsWith('image/') ? src.mimeType : 'image/jpeg';
        const optimized = await optimizeImageForGemini(src.buffer, safeMime, maxEdge);
        return {
          type: 'image',
          data: optimized.data,
          mime_type: optimized.mimeType,
          resolution: cfg.resolution,
        };
      }
      if (src.buffer && src.mimeType === 'application/pdf') {
        return {
          type: 'document',
          data: src.buffer.toString('base64'),
          mime_type: 'application/pdf',
          resolution: cfg.resolution,
        };
      }
      if (src.rawText) {
        return {
          type: 'text',
          text: `--- FILE: ${src.sourceFilename} ---\n${src.rawText.slice(0, 45000)}`,
        };
      }
      return null;
    }),
  );

  const inputBlocks: Array<Record<string, unknown>> = preparedBlocks.filter(
    (b): b is Record<string, unknown> => b !== null,
  );
  inputBlocks.push({ type: 'text', text: instructionText });

  const { interaction, modelUsed } = await createInteractionFastFallback({
    apiKey: params.apiKey,
    tier,
    systemInstruction:
      'You are Pixie AI, a fast and high-precision multimodal data extraction & document conversion architect. Accurately read phone photos, scans, invoices, receipts, and dense tables.',
    input: inputBlocks,
    schema: EXTRACTION_RESPONSE_SCHEMA,
  });

  const rawOutput = (interaction.output_text || '{}').trim();
  const cleanJson = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const parsed = JSON.parse(cleanJson) as GeminiExtractedPayload;

  const columns: DataColumn[] = (parsed.columns || []).map((c, idx) => ({
    key: slugifyKey(c.key || c.label, idx),
    label: c.label || `Column ${idx + 1}`,
    type: c.type || 'text',
    description: c.description,
  }));

  const rows: Array<Record<string, CellValue>> = (parsed.rows || []).map((rowArr) => {
    const obj: Record<string, CellValue> = {};
    columns.forEach((col, i) => {
      obj[col.key] = rowArr[i] ?? '';
    });
    return obj;
  });

  const notes: DataQualityNote[] = (parsed.dataQualityNotes || []).map((n, idx) => ({
    id: `g-note-${idx}`,
    severity: n.severity,
    message: n.message,
    rowIndex: n.rowIndex,
    columnKey: n.columnKey,
    suggestedFix: n.suggestedFix,
  }));

  const dataset = enrichDataset({
    title: parsed.title || primarySource.sourceFilename,
    subtitle: parsed.subtitle || `Extracted from ${filenames}`,
    sourceType: primarySource.sourceType,
    sourceFilename: filenames,
    domainCategory: parsed.domainCategory || 'Structured Dataset',
    summary: parsed.summary || `Structured dataset extracted by ${modelUsed}.`,
    columns,
    rows,
    insights: parsed.insights,
    dataQualityNotes: notes.length > 0 ? notes : undefined,
    aiFormatOverrides: parsed.topFormats,
    aiBlueprint: {
      executiveBrief: parsed.executiveBrief,
      pptxHeadline: parsed.pptxHeadline,
      chartTitle: parsed.chartTitle,
      actionItems: parsed.actionItems,
    },
    extractionEngine: modelUsed as ExtractionEngine,
    confidence: Math.min(100, Math.max(0, Number(parsed.confidence) || 96)),
    processingMs: Date.now() - startedAt,
    contentKind: parsed.contentKind,
    exactBlocks: Array.isArray(parsed.exactBlocks) && parsed.exactBlocks.length > 0
      ? parsed.exactBlocks.map((b) => ({
          text: String(b.text ?? ''),
          size: Math.min(40, Math.max(8, Number(b.size) || 11)),
          bold: Boolean(b.bold),
          italic: Boolean(b.italic),
          underline: Boolean(b.underline),
          align: b.align === 'center' || b.align === 'right' ? b.align : 'left',
          spaceAfter: Math.min(28, Math.max(0, Number(b.spaceAfter) || 4)),
        }))
      : undefined,
    rawTextPreview:
      (parsed.extractedText && parsed.extractedText.trim()) ||
      params.sources.map((s) => s.rawText).filter(Boolean).join('\n').slice(0, 20000) ||
      undefined,
  });

  if (extractionCache.size >= MAX_EXTRACTION_CACHE) {
    const oldest = extractionCache.keys().next().value;
    if (oldest) extractionCache.delete(oldest);
  }
  extractionCache.set(cacheKey, structuredClone(dataset));
  return dataset;
}

export async function converseWithGeminiBrain(params: {
  apiKey: string;
  dataset: StructuredDataset;
  message: string;
  previousInteractionId?: string;
  modelTier?: AIModelTier;
}): Promise<BrainActionResult> {
  const tier = params.modelTier || 'auto';
  const indexedRows = params.dataset.rows.slice(0, 140).map((r, index) => ({
    _rowIndex: index,
    ...r,
  }));

  const prompt = [
    'DATASET SNAPSHOT:',
    `Title: ${params.dataset.title} | Domain: ${params.dataset.domainCategory} | Total Rows: ${params.dataset.rows.length}`,
    `Columns: ${JSON.stringify(params.dataset.columns.map((c) => ({ key: c.key, label: c.label, type: c.type })))}`,
    `Rows (${indexedRows.length}): ${JSON.stringify(indexedRows)}`,
    '',
    `USER REQUEST: ${params.message}`,
    'Emit exact operations[] (using _rowIndex & column key) for edits/sorts/filters/add_column (with columnValues[] matching Total Rows), and triggerDownloads[] if user wants conversions.',
  ].join('\n');

  const { interaction, modelUsed } = await createInteractionFastFallback({
    apiKey: params.apiKey,
    tier,
    systemInstruction:
      'You are Pixie AI, the fast AI brain orchestrating live table edits, analytics, and multi-format conversions.',
    input: prompt,
    previousInteractionId: params.previousInteractionId,
    schema: BRAIN_CHAT_SCHEMA,
  });

  const parsed = JSON.parse(interaction.output_text || '{}') as {
    reply: string;
    operations: BrainOperation[];
    triggerDownloads: OutputFormat[];
  };

  let updatedDataset: StructuredDataset | undefined;
  let actionsApplied: string[] = [];

  if (parsed.operations && parsed.operations.length > 0) {
    const result = applyBrainOperations(params.dataset, parsed.operations);
    updatedDataset = {
      ...result.updated,
      interactionId: interaction.id,
    };
    actionsApplied = result.actionsApplied;
  }

  return {
    reply: parsed.reply || 'Processed your request.',
    updatedDataset,
    actionsApplied,
    triggerDownloads: parsed.triggerDownloads || [],
    interactionId: interaction.id,
    engineUsed: modelUsed as ExtractionEngine,
  };
}

export async function autoCleanWithGemini(params: {
  apiKey: string;
  dataset: StructuredDataset;
  modelTier?: AIModelTier;
}): Promise<BrainActionResult> {
  return converseWithGeminiBrain({
    apiKey: params.apiKey,
    dataset: params.dataset,
    modelTier: params.modelTier || 'fast',
    message:
      'Auto-clean & enrich: fix typos/casing/emails, fill missing cells with "Pending", remove exact duplicates, add 1 useful calculated/standing column (e.g. "Academic Standing" or "Line Total"), and refresh insights.',
  });
}
