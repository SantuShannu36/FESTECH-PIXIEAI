import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import Papa from 'papaparse';
import sharp from 'sharp';
import { createWorker, PSM, type Block, type Worker, type Word } from 'tesseract.js';
import type { CellValue, DataColumn, StructuredDataset } from '../../shared/types.js';
import { enrichDataset, inferColumnType, slugifyKey } from './datasetUtils.js';
import { repairOcrTextValue } from './datasetMutations.js';

const require = createRequire(import.meta.url);
// Import internal pdf-parse implementation to bypass index.js self-test behavior
const pdfParse: (buffer: Buffer) => Promise<{ text: string; numpages: number }> = require('pdf-parse/lib/pdf-parse.js');

interface CellSpan {
  text: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  cx: number;
}

function isBorderNoise(text: string): boolean {
  return /^[|¦\[\](){}_—–\-+=*•·.,:;]+$/.test(text.trim()) && text.trim().length <= 4;
}

function looksLikeDataRow(spans: CellSpan[]): boolean {
  const joined = spans.map((s) => s.text).join(' ');
  const hasEmail = /@/.test(joined);
  const hasPercent = /\d+%/.test(joined);
  const hasCodeId = /\b[A-Z]{2,}-\d{2,}\b/.test(joined);
  const hasCurrency = /[$€£¥₹]\s*\d/.test(joined);
  const numericCells = spans.filter((s) => /^\d+(\.\d+)?%?$/.test(s.text.trim())).length;
  return hasEmail || hasPercent || hasCodeId || hasCurrency || numericCells >= 2;
}

function isFooterNoiseRow(spans: CellSpan[], expectedCols: number): boolean {
  const joined = spans.map((s) => s.text).join(' ').toLowerCase();
  if (/page\s+\d+\s+of\s+\d+|confidential|archive copy|printout|subject to/.test(joined)) {
    return true;
  }
  return spans.length < Math.max(2, Math.floor(expectedCols * 0.45));
}

function extractSpansFromBlocks(blocks: Block[] | null) {
  const words: Word[] = [];
  for (const block of blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const w of line.words || []) {
          const t = (w.text || '').trim();
          if (t && !isBorderNoise(t)) {
            words.push(w);
          }
        }
      }
    }
  }
  if (words.length === 0) return { rowSpans: [] as CellSpan[][], medianH: 16 };

  const heights = words.map((w) => Math.max(8, w.bbox.y1 - w.bbox.y0)).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 16;
  const rowTol = Math.max(11, medianH * 1.05);

  const sortedByY = [...words].sort((a, b) => {
    const cya = (a.bbox.y0 + a.bbox.y1) / 2;
    const cyb = (b.bbox.y0 + b.bbox.y1) / 2;
    return cya - cyb;
  });

  const visualRows: Array<{ cy: number; words: Word[] }> = [];
  for (const w of sortedByY) {
    const cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const last = visualRows[visualRows.length - 1];
    if (last && Math.abs(cy - last.cy) <= rowTol) {
      last.words.push(w);
      last.cy = last.words.reduce((acc, item) => acc + (item.bbox.y0 + item.bbox.y1) / 2, 0) / last.words.length;
    } else {
      visualRows.push({ cy, words: [w] });
    }
  }

  const gapThreshold = Math.max(18, medianH * 1.15);
  const rowSpans: CellSpan[][] = visualRows.map((vr) => {
    const rowWords = [...vr.words].sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const spans: CellSpan[] = [];
    for (const w of rowWords) {
      const prev = spans[spans.length - 1];
      if (prev && w.bbox.x0 - prev.x1 <= gapThreshold) {
        prev.text = `${prev.text} ${w.text.trim()}`;
        prev.x1 = Math.max(prev.x1, w.bbox.x1);
        prev.y0 = Math.min(prev.y0, w.bbox.y0);
        prev.y1 = Math.max(prev.y1, w.bbox.y1);
        prev.cx = (prev.x0 + prev.x1) / 2;
      } else {
        spans.push({
          text: w.text.trim(),
          x0: w.bbox.x0,
          x1: w.bbox.x1,
          y0: w.bbox.y0,
          y1: w.bbox.y1,
          cx: (w.bbox.x0 + w.bbox.x1) / 2,
        });
      }
    }
    return spans;
  });

  return { rowSpans, medianH };
}

function findTableStartRowIndex(rowSpans: CellSpan[][]): number {
  const maxCols = Math.max(0, ...rowSpans.map((s) => s.length));
  if (maxCols < 3) return -1;
  const threshold = maxCols >= 5 ? Math.max(4, Math.floor(maxCols * 0.65)) : 3;
  const idx = rowSpans.findIndex(
    (spans, i) =>
      spans.length >= threshold &&
      (i + 1 >= rowSpans.length || rowSpans[i + 1].length >= Math.min(threshold, 3)),
  );
  if (idx !== -1) return idx;
  return rowSpans.findIndex((spans) => spans.length >= threshold);
}

function clusterOcrBlocksIntoTable(
  blocks: Block[] | null,
  fallbackText: string,
  recoveredHeaderSpans?: CellSpan[],
) {
  const { rowSpans } = extractSpansFromBlocks(blocks);
  if (rowSpans.length < 2) {
    return null;
  }

  const firstTableIdx = findTableStartRowIndex(rowSpans);
  if (firstTableIdx === -1) {
    return null;
  }

  const preambleLines = rowSpans
    .slice(0, firstTableIdx)
    .map((s) => s.map((c) => c.text).join(' '))
    .filter(Boolean);

  const firstRowIsData = looksLikeDataRow(rowSpans[firstTableIdx]);
  const useRecoveredHeader = Boolean(
    recoveredHeaderSpans &&
      recoveredHeaderSpans.length >= Math.max(3, rowSpans[firstTableIdx].length),
  );

  const headerSpans = useRecoveredHeader ? recoveredHeaderSpans! : rowSpans[firstTableIdx];
  const dataStartIdx = firstRowIsData ? firstTableIdx : firstTableIdx + 1;

  if (rowSpans.length - dataStartIdx < 1) {
    return null;
  }

  const colAnchors = headerSpans.map((span, idx) => ({
    index: idx,
    label: span.text,
    x0: span.x0,
    x1: span.x1,
    cx: span.cx,
  }));

  let dataRowSpans = rowSpans.slice(dataStartIdx).filter((spans) => spans.length >= 2);
  while (
    dataRowSpans.length > 1 &&
    isFooterNoiseRow(dataRowSpans[dataRowSpans.length - 1], colAnchors.length)
  ) {
    dataRowSpans = dataRowSpans.slice(0, -1);
  }
  if (dataRowSpans.length === 0) {
    return null;
  }

  const columns: DataColumn[] = colAnchors.map((a, idx) => ({
    key: slugifyKey(a.label, idx),
    label: a.label,
    type: 'text',
  }));

  const rows: Array<Record<string, CellValue>> = dataRowSpans.map((spans) => {
    const rowObj: Record<string, CellValue> = {};
    columns.forEach((c) => {
      rowObj[c.key] = '';
    });

    for (const span of spans) {
      let bestColIdx = 0;
      let bestDist = Infinity;
      colAnchors.forEach((anchor, idx) => {
        const overlap = Math.min(span.x1, anchor.x1) - Math.max(span.x0, anchor.x0);
        const dist = overlap > 0 ? -overlap : Math.abs(span.cx - anchor.cx);
        if (dist < bestDist) {
          bestDist = dist;
          bestColIdx = idx;
        }
      });
      const colKey = columns[bestColIdx].key;
      rowObj[colKey] = rowObj[colKey] ? `${String(rowObj[colKey])} ${span.text}` : span.text;
    }
    return rowObj;
  });

  columns.forEach((col) => {
    col.type = inferColumnType(rows.map((r) => r[col.key]), col.label);
  });

  rows.forEach((row) => {
    columns.forEach((col) => {
      const val = row[col.key];
      if (typeof val === 'string') {
        row[col.key] = repairOcrTextValue(val, col.type);
      }
    });
  });

  return {
    title: preambleLines[0] || 'Extracted Table from Image',
    subtitle: preambleLines.slice(1).join(' • ') || 'Reconstructed via optical spatial analysis',
    columns,
    rows,
    rawTextPreview: fallbackText,
  };
}

let ocrCacheReady = false;
function getTesseractCacheDir(): string {
  const localDir = path.resolve(process.cwd(), '.tesseract-cache');
  if (fs.existsSync(path.join(localDir, 'eng.traineddata'))) {
    ocrCacheReady = true;
    return localDir;
  }
  const isServerless = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT,
  );
  const targetDir = isServerless ? '/tmp/.tesseract-cache' : localDir;
  if (!ocrCacheReady) {
    try {
      fs.mkdirSync(targetDir, { recursive: true });
      ocrCacheReady = true;
      return targetDir;
    } catch {
      const tmpFallback = '/tmp/.tesseract-cache';
      fs.mkdirSync(tmpFallback, { recursive: true });
      ocrCacheReady = true;
      return tmpFallback;
    }
  }
  return targetDir;
}

let sharedWorkerPromise: Promise<Worker> | null = null;
let workerQueue: Promise<unknown> = Promise.resolve();

async function getSharedOcrWorker(): Promise<Worker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = createWorker('eng', 1, {
      cachePath: getTesseractCacheDir(),
    });
  }
  return sharedWorkerPromise;
}

function withOcrWorker<T>(task: (worker: Worker) => Promise<T>): Promise<T> {
  const next = workerQueue.then(async () => {
    try {
      const worker = await getSharedOcrWorker();
      return await task(worker);
    } catch (err) {
      sharedWorkerPromise = null;
      throw err;
    }
  });
  workerQueue = next.catch(() => {});
  return next;
}

const ocrResultCache = new Map<string, StructuredDataset>();
const MAX_OCR_CACHE = 25;

export async function extractImageLocally(
  buffer: Buffer,
  filename: string,
): Promise<StructuredDataset> {
  const startedAt = Date.now();
  const cacheKey = crypto.createHash('sha256').update(buffer).digest('hex');
  const cached = ocrResultCache.get(cacheKey);
  if (cached) {
    ocrResultCache.delete(cacheKey);
    ocrResultCache.set(cacheKey, cached);
    return {
      ...structuredClone(cached),
      sourceFilename: filename,
      processingMs: Date.now() - startedAt,
    };
  }

  // Single-pass orientation, optimal resolution (1800-2200px), shadow removal & fast PNG encode
  let meta: sharp.Metadata;
  try {
    meta = await sharp(buffer).metadata();
  } catch {
    throw new Error(
      `Could not decode image "${filename}". If it is HEIC/AVIF or corrupted, try retaking or saving it as JPG/PNG.`,
    );
  }
  const orientedW =
    meta.orientation && meta.orientation >= 5 && meta.orientation <= 8
      ? meta.height || meta.width || 1800
      : meta.width || 1800;

  let pipeline = sharp(buffer).rotate();
  if (orientedW < 1400) {
    pipeline = pipeline.resize({ width: 1800, withoutEnlargement: false });
  } else if (orientedW > 2200) {
    // Downscaling giant 12MP phone photos cuts Tesseract OCR latency by 4-6x while keeping glyphs razor-sharp
    pipeline = pipeline.resize({ width: 2200, fit: 'inside', withoutEnlargement: true });
  }

  const { data: normalizedImg, info: normInfo } = await pipeline
    .flatten({ background: '#FFFFFF' })
    .grayscale()
    .normalize({ lower: 2, upper: 98 })
    .sharpen({ sigma: 0.9 })
    .png({ compressionLevel: 1 })
    .toBuffer({ resolveWithObject: true });

  const imgW = normInfo.width || 1800;
  const imgH = normInfo.height || 1000;

  return withOcrWorker(async (worker) => {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
    });
    const result = await worker.recognize(normalizedImg, {}, { text: true, blocks: true });
    const rawText = (result.data.text || '').trim();
    const confidence = Math.round(result.data.confidence || 75);

    // Recover white-on-colored header band if header row was skipped OR partially truncated
    let recoveredHeaderSpans: CellSpan[] | undefined;
    const { rowSpans, medianH } = extractSpansFromBlocks(result.data.blocks);
    const firstTableIdx = findTableStartRowIndex(rowSpans);
    const firstRowIsData = firstTableIdx !== -1 && looksLikeDataRow(rowSpans[firstTableIdx]);
    const firstDataIdx = firstRowIsData ? firstTableIdx : firstTableIdx + 1;
    const hasTruncatedHeader =
      firstTableIdx !== -1 &&
      firstDataIdx < rowSpans.length &&
      rowSpans[firstDataIdx].length > rowSpans[firstTableIdx].length;

    if (
      firstTableIdx !== -1 &&
      (firstRowIsData || hasTruncatedHeader) &&
      firstDataIdx < rowSpans.length
    ) {
      const firstRowTop = Math.min(...rowSpans[firstDataIdx].map((s) => s.y0));
      const minTableX = Math.min(...rowSpans[firstDataIdx].map((s) => s.x0));
      const nextRowTop =
        firstDataIdx + 1 < rowSpans.length
          ? Math.min(...rowSpans[firstDataIdx + 1].map((s) => s.y0))
          : firstRowTop + medianH * 2.5;
      const estRowStep = Math.max(medianH * 2.2, nextRowTop - firstRowTop);
      const cropTop = Math.max(0, Math.round(firstRowTop - estRowStep * 1.45));
      const cropBottom = Math.min(imgH, Math.round(firstRowTop - 4));
      const cropLeft = Math.max(0, Math.round(minTableX - 12));
      const cropRight = imgW;
      const cropW = cropRight - cropLeft;
      const cropH = cropBottom - cropTop;

      if (cropH >= 20 && cropW >= 100) {
        const headerBand = await sharp(normalizedImg)
          .extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH })
          .negate({ alpha: false })
          .threshold(120)
          .png()
          .toBuffer();
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
          preserve_interword_spaces: '1',
        });
        const headerRes = await worker.recognize(headerBand, {}, { text: true, blocks: true });
        const headerParsed = extractSpansFromBlocks(headerRes.data.blocks);
        const candidates = headerParsed.rowSpans.filter((s) => s.length >= 3);
        const bestHeaderRow = candidates.sort((a, b) => b.length - a.length)[0];
        if (bestHeaderRow) {
          recoveredHeaderSpans = bestHeaderRow.map((s) => ({
            ...s,
            x0: s.x0 + cropLeft,
            x1: s.x1 + cropLeft,
            cx: s.cx + cropLeft,
          }));
        }
      }
    }

    const spatial = clusterOcrBlocksIntoTable(result.data.blocks, rawText, recoveredHeaderSpans);
    let finalDataset: StructuredDataset;
    if (spatial && spatial.rows.length > 0) {
      const domainCategory = inferDomainCategory(spatial.title, spatial.columns);
      finalDataset = enrichDataset({
        title: spatial.title,
        subtitle: spatial.subtitle,
        sourceType: 'image',
        sourceFilename: filename,
        domainCategory,
        summary: `Optically extracted ${spatial.rows.length} rows across ${spatial.columns.length} columns from ${filename} using spatial table reconstruction.`,
        columns: spatial.columns,
        rows: spatial.rows,
        extractionEngine: 'local-ocr',
        confidence,
        processingMs: Date.now() - startedAt,
        rawTextPreview: rawText,
      });
    } else {
      const textDs = parseRawTextIntoDataset(rawText, 'image', filename, 'local-ocr', confidence);
      finalDataset = { ...textDs, processingMs: Date.now() - startedAt };
    }

    if (ocrResultCache.size >= MAX_OCR_CACHE) {
      const oldest = ocrResultCache.keys().next().value;
      if (oldest) ocrResultCache.delete(oldest);
    }
    ocrResultCache.set(cacheKey, structuredClone(finalDataset));
    return finalDataset;
  });
}

export function mergeDatasets(datasets: StructuredDataset[]): StructuredDataset {
  if (datasets.length === 1) return datasets[0];
  const base = datasets[0];
  const mergedRows = [...base.rows];

  for (let i = 1; i < datasets.length; i += 1) {
    const next = datasets[i];
    next.rows.forEach((row) => {
      const mapped: Record<string, CellValue> = {};
      base.columns.forEach((col, colIdx) => {
        const direct = row[col.key];
        const byIdx = next.columns[colIdx] ? row[next.columns[colIdx].key] : undefined;
        mapped[col.key] = direct !== undefined ? direct : (byIdx ?? null);
      });
      mergedRows.push(mapped);
    });
  }

  const totalMs = datasets.reduce((acc, d) => acc + (d.processingMs || 0), 0);
  const avgConf = Math.round(datasets.reduce((acc, d) => acc + d.confidence, 0) / datasets.length);

  return enrichDataset({
    title: base.title,
    subtitle: `Merged ${datasets.length} sources (${datasets.map((d) => d.sourceFilename).join(', ')})`,
    sourceType: base.sourceType,
    sourceFilename: datasets.map((d) => d.sourceFilename).join(', '),
    domainCategory: base.domainCategory,
    summary: `Unified ${mergedRows.length} total records merged across ${datasets.length} uploaded files.`,
    columns: base.columns,
    rows: mergedRows,
    extractionEngine: base.extractionEngine,
    confidence: avgConf,
    processingMs: totalMs,
  });
}

export function inferDomainCategory(title: string, columns: DataColumn[]): string {
  const text = `${title} ${columns.map((c) => c.label).join(' ')}`.toLowerCase();
  if (/student|gpa|grade|attendance|roll|course|semester|university|school|marks/.test(text)) {
    return 'Academic Student Roster';
  }
  if (/invoice|amount|price|subtotal|tax|payment|vendor|ledger|expense|revenue/.test(text)) {
    return 'Financial & Billing Ledger';
  }
  if (/employee|salary|department|hire|hr|staff|manager/.test(text)) {
    return 'HR & Workforce Directory';
  }
  if (/sku|stock|inventory|warehouse|qty|quantity|product/.test(text)) {
    return 'Inventory & Product Catalog';
  }
  if (/sales|deal|client|lead|pipeline|quarter|region/.test(text)) {
    return 'Sales & Operations Analytics';
  }
  return 'Structured Data Table';
}

export function parseRawTextIntoDataset(
  rawText: string,
  sourceType: StructuredDataset['sourceType'],
  filename: string,
  engine: StructuredDataset['extractionEngine'] = 'structured-parser',
  confidence = 92,
): StructuredDataset {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Markdown pipe table
  const pipeLines = lines.filter((l) => l.includes('|'));
  if (pipeLines.length >= 2) {
    const cleanedPipeLines = pipeLines.filter((l) => !/^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(l));
    if (cleanedPipeLines.length >= 2) {
      const splitPipe = (line: string) =>
        line
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((s) => s.trim());
      const headers = splitPipe(cleanedPipeLines[0]);
      const columns: DataColumn[] = headers.map((h, i) => ({
        key: slugifyKey(h, i),
        label: h || `Column ${i + 1}`,
        type: 'text',
      }));
      const rows = cleanedPipeLines.slice(1).map((line) => {
        const vals = splitPipe(line);
        const obj: Record<string, CellValue> = {};
        columns.forEach((c, idx) => {
          obj[c.key] = vals[idx] ?? '';
        });
        return obj;
      });
      columns.forEach((c) => {
        c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
      });
      const title = lines[0].includes('|') ? filename.replace(/\.[^.]+$/, '') : lines[0];
      return enrichDataset({
        title,
        subtitle: `Parsed from ${filename}`,
        sourceType,
        sourceFilename: filename,
        domainCategory: inferDomainCategory(title, columns),
        summary: `Extracted ${rows.length} structured rows across ${columns.length} columns from tabular text.`,
        columns,
        rows,
        extractionEngine: engine,
        confidence,
        rawTextPreview: rawText.slice(0, 4000),
      });
    }
  }

  // 2. CSV / TSV / Semicolon detection via PapaParse (skip if lines are Key: Value pairs)
  const kvLineCount = lines.filter(
    (l) => (l.match(/([A-Za-z][A-Za-z0-9 _/-]{1,24}):\s*([^,;|\n]+)/g) || []).length >= 2,
  ).length;
  const commaOrTabLines = lines.filter((l) => l.includes(',') || l.includes('\t') || l.includes(';'));
  if (kvLineCount < 2 && commaOrTabLines.length >= 2) {
    const parsed = Papa.parse<string[]>(commaOrTabLines.join('\n'), {
      skipEmptyLines: true,
    });
    if (parsed.data.length >= 2 && parsed.data[0].length >= 2) {
      const headers = parsed.data[0].map((h, i) => String(h || `Column ${i + 1}`).trim());
      const columns: DataColumn[] = headers.map((h, i) => ({
        key: slugifyKey(h, i),
        label: h,
        type: 'text',
      }));
      const rows = parsed.data.slice(1).map((vals) => {
        const obj: Record<string, CellValue> = {};
        columns.forEach((c, idx) => {
          obj[c.key] = vals[idx]?.trim() ?? '';
        });
        return obj;
      });
      columns.forEach((c) => {
        c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
      });
      const title = filename.replace(/\.[^.]+$/, '') || 'Structured Dataset';
      return enrichDataset({
        title,
        subtitle: `Delimited import from ${filename}`,
        sourceType,
        sourceFilename: filename,
        domainCategory: inferDomainCategory(title, columns),
        summary: `Parsed ${rows.length} records across ${columns.length} fields from delimited source.`,
        columns,
        rows,
        extractionEngine: engine,
        confidence,
        rawTextPreview: rawText.slice(0, 4000),
      });
    }
  }

  // 3. Multi-space column lines (e.g. OCR text or PDF tables)
  const spacedRows = lines.map((l) => l.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean));
  const multiColIdx = spacedRows.findIndex((r) => r.length >= 3);
  if (multiColIdx !== -1 && spacedRows.length - multiColIdx >= 2) {
    const headers = spacedRows[multiColIdx];
    const columns: DataColumn[] = headers.map((h, i) => ({
      key: slugifyKey(h, i),
      label: h,
      type: 'text',
    }));
    const rows = spacedRows
      .slice(multiColIdx + 1)
      .filter((r) => r.length >= 2)
      .map((vals) => {
        const obj: Record<string, CellValue> = {};
        columns.forEach((c, idx) => {
          obj[c.key] = vals[idx] ?? '';
        });
        return obj;
      });
    if (rows.length > 0) {
      columns.forEach((c) => {
        c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
      });
      const title = multiColIdx > 0 ? lines[0] : filename.replace(/\.[^.]+$/, '');
      return enrichDataset({
        title,
        subtitle: `Extracted from ${filename}`,
        sourceType,
        sourceFilename: filename,
        domainCategory: inferDomainCategory(title, columns),
        summary: `Parsed ${rows.length} multi-column records across ${columns.length} fields.`,
        columns,
        rows,
        extractionEngine: engine,
        confidence,
        rawTextPreview: rawText.slice(0, 4000),
      });
    }
  }

  // 4. Key-value or bulleted record fallback (e.g. "1. Name: Alice, Score: 92, Grade: A")
  const kvRecords: Array<Record<string, string>> = [];
  const allKeys = new Set<string>();
  for (const line of lines) {
    const pairs = line.match(/([A-Za-z][A-Za-z0-9 _/-]{1,24}):\s*([^,;|\n]+)/g);
    if (pairs && pairs.length >= 2) {
      const rec: Record<string, string> = {};
      for (const pair of pairs) {
        const idx = pair.indexOf(':');
        const k = pair.slice(0, idx).replace(/^\d+\.\s*/, '').trim();
        const v = pair.slice(idx + 1).trim();
        if (k) {
          allKeys.add(k);
          rec[k] = v;
        }
      }
      if (Object.keys(rec).length >= 2) kvRecords.push(rec);
    }
  }
  if (kvRecords.length >= 1) {
    const keyList = [...allKeys];
    const columns: DataColumn[] = keyList.map((k, idx) => ({
      key: slugifyKey(k, idx),
      label: k,
      type: 'text',
    }));
    const rows = kvRecords.map((rec) => {
      const obj: Record<string, CellValue> = {};
      keyList.forEach((k, idx) => {
        obj[columns[idx].key] = rec[k] ?? '';
      });
      return obj;
    });
    columns.forEach((c) => {
      c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
    });
    const title = lines[0].includes(':') ? filename.replace(/\.[^.]+$/, '') : lines[0];
    return enrichDataset({
      title,
      subtitle: `Key-value structured notes from ${filename}`,
      sourceType,
      sourceFilename: filename,
      domainCategory: inferDomainCategory(title, columns),
      summary: `Converted ${rows.length} unstructured note entries into ${columns.length} structured fields.`,
      columns,
      rows,
      extractionEngine: engine,
      confidence,
      rawTextPreview: rawText.slice(0, 4000),
    });
  }

  // 5. Final fallback: single-item list
  const columns: DataColumn[] = [
    { key: 'line_no', label: 'Line #', type: 'id' },
    { key: 'content', label: 'Extracted Content', type: 'text' },
  ];
  const rows = (lines.length > 0 ? lines : ['No readable content found']).map((l, idx) => ({
    line_no: idx + 1,
    content: l.replace(/^[-*•\d.)\s]+/, '').trim() || l,
  }));

  return enrichDataset({
    title: filename.replace(/\.[^.]+$/, '') || 'Extracted Document',
    subtitle: `Line-structured extraction from ${filename}`,
    sourceType,
    sourceFilename: filename,
    domainCategory: 'Document Notes & List',
    summary: `Extracted ${rows.length} text entries from ${filename}. Connect Gemini API Key for semantic table structuring on unstructured prose.`,
    columns,
    rows,
    extractionEngine: engine,
    confidence,
    rawTextPreview: rawText.slice(0, 4000),
  });
}

export async function parseExcelBuffer(buffer: Buffer, filename: string): Promise<StructuredDataset> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets.find((ws) => ws.rowCount > 0) || workbook.worksheets[0];
  if (!sheet) {
    throw new Error('The uploaded Excel file has no readable worksheets.');
  }

  const rawRows: CellValue[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const vals: CellValue[] = [];
    for (let i = 1; i <= row.cellCount; i += 1) {
      const cell = row.getCell(i);
      const val = cell.value;
      if (val && typeof val === 'object' && 'result' in val) {
        vals.push((val.result as CellValue) ?? null);
      } else if (val && typeof val === 'object' && 'text' in val) {
        vals.push(String(val.text));
      } else if (val instanceof Date) {
        vals.push(val.toISOString().slice(0, 10));
      } else {
        vals.push((val as CellValue) ?? null);
      }
    }
    if (vals.some((v) => v !== null && String(v).trim() !== '')) {
      rawRows.push(vals);
    }
  });

  if (rawRows.length < 2) {
    return parseRawTextIntoDataset(rawRows.map((r) => r.join(', ')).join('\n'), 'excel', filename);
  }

  const headerIdx = rawRows.findIndex((r) => r.filter((c) => c !== null && String(c).trim() !== '').length >= 2);
  const hIdx = headerIdx === -1 ? 0 : headerIdx;
  const headers = rawRows[hIdx].map((h, i) => String(h ?? `Column ${i + 1}`).trim() || `Column ${i + 1}`);
  const columns: DataColumn[] = headers.map((h, i) => ({
    key: slugifyKey(h, i),
    label: h,
    type: 'text',
  }));

  const rows = rawRows.slice(hIdx + 1).map((vals) => {
    const obj: Record<string, CellValue> = {};
    columns.forEach((c, i) => {
      obj[c.key] = vals[i] ?? null;
    });
    return obj;
  });

  columns.forEach((c) => {
    c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
  });

  const title = hIdx > 0 ? String(rawRows[0][0] || sheet.name) : `${filename.replace(/\.[^.]+$/, '')} — ${sheet.name}`;
  return enrichDataset({
    title,
    subtitle: `Imported from Excel worksheet "${sheet.name}"`,
    sourceType: 'excel',
    sourceFilename: filename,
    domainCategory: inferDomainCategory(title, columns),
    summary: `Loaded ${rows.length} rows and ${columns.length} columns from "${sheet.name}".`,
    columns,
    rows,
    extractionEngine: 'structured-parser',
    confidence: 100,
  });
}

export async function parseDocxBuffer(buffer: Buffer, filename: string): Promise<StructuredDataset> {
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const html = htmlResult.value;
  const tableMatch = html.match(/<table[\s\S]*?<\/table>/i);
  if (tableMatch) {
    const trMatches = [...tableMatch[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)];
    const matrix = trMatches
      .map((m) =>
        [...m[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((cell) =>
          cell[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        ),
      )
      .filter((r) => r.length > 0);
    if (matrix.length >= 2) {
      const headers = matrix[0];
      const columns: DataColumn[] = headers.map((h, i) => ({
        key: slugifyKey(h, i),
        label: h || `Column ${i + 1}`,
        type: 'text',
      }));
      const rows = matrix.slice(1).map((vals) => {
        const obj: Record<string, CellValue> = {};
        columns.forEach((c, i) => {
          obj[c.key] = vals[i] ?? '';
        });
        return obj;
      });
      columns.forEach((c) => {
        c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
      });
      const title = filename.replace(/\.[^.]+$/, '');
      return enrichDataset({
        title,
        subtitle: `Extracted table from Word document ${filename}`,
        sourceType: 'docx',
        sourceFilename: filename,
        domainCategory: inferDomainCategory(title, columns),
        summary: `Imported ${rows.length} rows across ${columns.length} columns from Word document table.`,
        columns,
        rows,
        extractionEngine: 'structured-parser',
        confidence: 98,
      });
    }
  }

  const rawResult = await mammoth.extractRawText({ buffer });
  return parseRawTextIntoDataset(rawResult.value, 'docx', filename, 'structured-parser', 92);
}

export async function parsePdfLocally(buffer: Buffer, filename: string): Promise<StructuredDataset> {
  const parsed = await pdfParse(buffer);
  return parseRawTextIntoDataset(parsed.text || '', 'pdf', filename, 'structured-parser', 88);
}

export function parseJsonBuffer(text: string, filename: string): StructuredDataset {
  const parsed = JSON.parse(text) as unknown;
  let list: Array<Record<string, unknown>> = [];
  if (Array.isArray(parsed)) {
    list = parsed.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidate = obj.records || obj.data || obj.rows || obj.items || obj.students;
    if (Array.isArray(candidate)) {
      list = candidate.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    } else {
      list = [obj];
    }
  }

  if (list.length === 0) {
    return parseRawTextIntoDataset(text, 'json', filename);
  }

  const keys = [...new Set(list.flatMap((row) => Object.keys(row)))];
  const columns: DataColumn[] = keys.map((k, idx) => ({
    key: slugifyKey(k, idx),
    label: k
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (m) => m.toUpperCase()),
    type: 'text',
  }));

  const rows = list.map((item) => {
    const rowObj: Record<string, CellValue> = {};
    keys.forEach((rawKey, idx) => {
      const val = item[rawKey];
      rowObj[columns[idx].key] =
        val !== null && typeof val === 'object' ? JSON.stringify(val) : ((val as CellValue) ?? null);
    });
    return rowObj;
  });

  columns.forEach((c) => {
    c.type = inferColumnType(rows.map((r) => r[c.key]), c.label);
  });

  const title = filename.replace(/\.[^.]+$/, '') || 'JSON Dataset';
  return enrichDataset({
    title,
    subtitle: `JSON import from ${filename}`,
    sourceType: 'json',
    sourceFilename: filename,
    domainCategory: inferDomainCategory(title, columns),
    summary: `Parsed ${rows.length} JSON records across ${columns.length} fields.`,
    columns,
    rows,
    extractionEngine: 'structured-parser',
    confidence: 100,
    rawTextPreview: text.slice(0, 4000),
  });
}
