import crypto from 'node:crypto';
import type {
  AIConversionBlueprint,
  BrainStep,
  CellValue,
  ColumnType,
  DataColumn,
  DataQualityNote,
  FormatRecommendation,
  GroupBreakdown,
  OutputFormat,
  StructuredDataset,
} from '../../shared/types.js';

export function slugifyKey(raw: string, fallbackIndex: number): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `col_${fallbackIndex + 1}`;
}

export function inferColumnType(values: CellValue[], label: string): ColumnType {
  const lower = label.toLowerCase();
  const nonEmpty = values
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    .map((v) => String(v).trim());

  if (nonEmpty.length === 0) return 'text';

  if (nonEmpty.every((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) return 'email';
  if (
    lower.includes('date') ||
    nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(v))
  ) {
    return 'date';
  }
  if (lower.includes('phone') || lower.includes('mobile') || nonEmpty.every((v) => /^[+\d()\s-]{7,20}$/.test(v) && /\d{4,}/.test(v))) {
    return 'phone';
  }
  if (
    lower === 'id' ||
    lower.endsWith('_id') ||
    lower.endsWith(' id') ||
    lower.includes('roll') ||
    lower.includes('student id') ||
    lower.includes('sku')
  ) {
    return 'id';
  }
  if (
    nonEmpty.every((v) => /^[$€£¥₹]\s*-?[\d,]+(\.\d+)?$/.test(v)) ||
    lower.includes('price') ||
    lower.includes('cost') ||
    lower.includes('amount') ||
    lower.includes('revenue') ||
    lower.includes('salary') ||
    lower.includes('fee')
  ) {
    if (nonEmpty.some((v) => /[\d]/.test(v))) return 'currency';
  }
  if (nonEmpty.every((v) => /^-?\d+(\.\d+)?\s*%$/.test(v)) || lower.includes('attendance') || lower.includes('percent') || lower.includes('rate')) {
    return 'percentage';
  }
  if (
    nonEmpty.every((v) => !Number.isNaN(Number(v.replace(/,/g, '')))) &&
    !lower.includes('zip') &&
    !lower.includes('code')
  ) {
    return 'number';
  }
  if (
    lower.includes('status') ||
    lower.includes('grade') ||
    lower.includes('tier') ||
    new Set(nonEmpty.map((v) => v.toLowerCase())).size <= Math.min(6, Math.max(2, Math.floor(nonEmpty.length / 2)))
  ) {
    if (lower.includes('status') || lower.includes('pass') || lower.includes('active') || lower.includes('grade')) {
      return 'status';
    }
  }
  return 'text';
}

export function coerceCellByType(raw: CellValue, type: ColumnType): CellValue {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (
    !text ||
    text === '-' ||
    text === '—' ||
    text === '–' ||
    text.toLowerCase() === 'n/a' ||
    text.toLowerCase() === 'null'
  ) {
    return null;
  }
  if (type === 'number') {
    const cleaned = text.replace(/,/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : text;
  }
  if (type === 'percentage') {
    const cleaned = text.replace(/%/g, '').trim();
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? `${parsed}%` : text;
  }
  return text;
}

export function parseNumericValue(val: CellValue): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(/[$€£¥₹,%\s]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function computeDataQualityNotes(
  columns: DataColumn[],
  rows: Array<Record<string, CellValue>>,
): DataQualityNote[] {
  const notes: DataQualityNote[] = [];

  columns.forEach((col) => {
    let missingCount = 0;
    let firstMissingRow = -1;
    rows.forEach((row, idx) => {
      const val = row[col.key];
      if (val === null || val === undefined || String(val).trim() === '') {
        missingCount += 1;
        if (firstMissingRow === -1) firstMissingRow = idx;
      } else if (col.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val))) {
        notes.push({
          id: crypto.randomUUID(),
          severity: 'warning',
          message: `Row ${idx + 1} has a malformed email in "${col.label}": "${String(val)}".`,
          rowIndex: idx,
          columnKey: col.key,
          suggestedFix: 'Ask AI Brain to validate or standardize email addresses.',
        });
      }
    });

    if (missingCount > 0) {
      notes.push({
        id: crypto.randomUUID(),
        severity: missingCount > rows.length * 0.25 ? 'warning' : 'info',
        message: `"${col.label}" has ${missingCount} missing value${missingCount > 1 ? 's' : ''} (first at row ${firstMissingRow + 1}).`,
        rowIndex: firstMissingRow,
        columnKey: col.key,
        suggestedFix: `Fill missing "${col.label}" entries or mark as "Pending".`,
      });
    }
  });

  // Duplicate detection on first ID/name-like column
  const idCol = columns.find((c) => c.type === 'id') ?? columns[0];
  if (idCol && rows.length > 1) {
    const seen = new Map<string, number>();
    rows.forEach((row, idx) => {
      const raw = row[idCol.key];
      if (raw === null || raw === undefined) return;
      const key = String(raw).trim().toLowerCase();
      if (!key) return;
      if (seen.has(key)) {
        notes.push({
          id: crypto.randomUUID(),
          severity: 'warning',
          message: `Possible duplicate "${idCol.label}" value "${String(raw)}" at rows ${(seen.get(key) ?? 0) + 1} and ${idx + 1}.`,
          rowIndex: idx,
          columnKey: idCol.key,
          suggestedFix: 'Ask AI Brain to deduplicate rows.',
        });
      } else {
        seen.set(key, idx);
      }
    });
  }

  if (notes.length === 0 && rows.length > 0) {
    notes.push({
      id: crypto.randomUUID(),
      severity: 'info',
      message: `All ${rows.length} rows across ${columns.length} columns passed structural validation with zero missing cells.`,
    });
  }

  return notes.slice(0, 8);
}

export function computeStatisticalInsights(
  columns: DataColumn[],
  rows: Array<Record<string, CellValue>>,
): string[] {
  const insights: string[] = [];
  if (rows.length === 0) return ['Dataset is currently empty. Add rows or upload another source file.'];

  insights.push(`Extracted ${rows.length} structured records across ${columns.length} typed fields.`);

  const numericCols = columns.filter((c) => c.type === 'number' || c.type === 'currency' || c.type === 'percentage');
  for (const col of numericCols.slice(0, 3)) {
    const nums = rows.map((r) => parseNumericValue(r[col.key])).filter((n): n is number => n !== null);
    if (nums.length > 0) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const avg = sum / nums.length;
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      const suffix = col.type === 'percentage' ? '%' : '';
      insights.push(
        `${col.label}: avg ${avg.toFixed(1)}${suffix} (range ${min}${suffix} – ${max}${suffix} across ${nums.length} entries).`,
      );
    }
  }

  const catCol = columns.find((c) => c.type === 'status' || c.type === 'text');
  if (catCol) {
    const counts = new Map<string, number>();
    rows.forEach((r) => {
      const val = r[catCol.key];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        const s = String(val).trim();
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    });
    if (counts.size >= 2 && counts.size <= 10) {
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      insights.push(
        `Top ${catCol.label} distribution: ${top.map(([k, v]) => `${k} (${v})`).join(', ')}.`,
      );
    }
  }

  return insights;
}

export function rankFormatsForDataset(
  columns: DataColumn[],
  rows: Array<Record<string, CellValue>>,
  domainCategory: string,
  aiOverrides?: Array<{ format: OutputFormat; score: number; badge: string; reason: string; layoutPreview: string }>,
): FormatRecommendation[] {
  const rowCount = rows.length;
  const colCount = columns.length;
  const numericCount = columns.filter((c) =>
    ['number', 'currency', 'percentage'].includes(c.type),
  ).length;
  const avgCellLen =
    rowCount > 0 && colCount > 0
      ? rows.reduce(
          (acc, r) =>
            acc +
            columns.reduce((cAcc, c) => cAcc + String(r[c.key] ?? '').length, 0),
          0,
        ) /
        (rowCount * colCount)
      : 12;

  const isHeavyTabular = colCount >= 3 && rowCount >= 3 && avgCellLen < 45;
  const hasMetrics = numericCount >= 1;

  const defaults: FormatRecommendation[] = [
    {
      format: 'xlsx',
      name: 'Microsoft Excel',
      extension: '.xlsx',
      score: isHeavyTabular ? 98 : 82,
      badge: isHeavyTabular ? 'AI Top Pick' : 'Structured',
      reason: isHeavyTabular
        ? `Ideal for this ${rowCount}-row ${domainCategory.toLowerCase()} with ${numericCount} numeric/metric column${numericCount === 1 ? '' : 's'} and live formulas.`
        : 'Converts your records into a multi-sheet spreadsheet with typed columns.',
      layoutPreview: hasMetrics
        ? '2 Sheets: Formatted Data Grid (Frozen Header + Formulas) + Analytics Summary'
        : '2 Sheets: Formatted Data Grid + Field Overview',
      category: 'Office Suite',
    },
    {
      format: 'docx',
      name: 'Microsoft Word',
      extension: '.docx',
      score: avgCellLen > 35 ? 96 : 92,
      badge: avgCellLen > 35 ? 'AI Top Pick' : 'Report Ready',
      reason: `Produces an executive ${domainCategory.toLowerCase()} briefing with summary narrative, KPI table, and styled records.`,
      layoutPreview: 'Title Banner + Executive Summary + Key Metrics Callout + Styled Data Table',
      category: 'Office Suite',
    },
    {
      format: 'pptx',
      name: 'PowerPoint Deck',
      extension: '.pptx',
      score: hasMetrics ? 90 : 84,
      badge: 'Presentation Ready',
      reason: `Auto-builds a stakeholder slide deck with visual metric breakdown and cleanly paginated ${rowCount}-row tables.`,
      layoutPreview: `${Math.max(4, 3 + Math.ceil(rowCount / 8))} Slides: Title, KPIs & Category Chart, Paginated Tables, AI Takeaways`,
      category: 'Office Suite',
    },
    {
      format: 'pdf',
      name: 'PDF Document',
      extension: '.pdf',
      score: 88,
      badge: 'Print & Share',
      reason: 'Locks layout into a crisp vector report suitable for official distribution or archival.',
      layoutPreview: 'Header Banner + Summary Cards + Auto-Paginated Vector Table',
      category: 'Document',
    },
    {
      format: 'csv',
      name: 'CSV Spreadsheet',
      extension: '.csv',
      score: isHeavyTabular ? 86 : 74,
      badge: 'Universal Import',
      reason: 'Zero-overhead UTF-8 table ready for SIS, ERP, Google Sheets, or Pandas.',
      layoutPreview: `UTF-8 RFC-4180 CSV (${colCount} headers × ${rowCount} records)`,
      category: 'Data & Dev',
    },
    {
      format: 'json',
      name: 'Structured JSON',
      extension: '.json',
      score: 80,
      badge: 'API & Apps',
      reason: 'Typed JSON payload including column schema metadata, summary insights, and clean records.',
      layoutPreview: '{ metadata, schema, insights, records[] }',
      category: 'Data & Dev',
    },
    {
      format: 'sql',
      name: 'SQL Script',
      extension: '.sql',
      score: isHeavyTabular ? 78 : 66,
      badge: 'Database Ready',
      reason: 'Generates CREATE TABLE DDL with inferred SQL types and batched INSERT INTO statements.',
      layoutPreview: `CREATE TABLE + ${rowCount} INSERT statements`,
      category: 'Data & Dev',
    },
    {
      format: 'md',
      name: 'Markdown Report',
      extension: '.md',
      score: 75,
      badge: 'Docs & Wiki',
      reason: 'Clean GitHub-flavored Markdown report ready for Notion, Confluence, or READMEs.',
      layoutPreview: '# Title + Insights Bullets + GFM Table',
      category: 'Document',
    },
    {
      format: 'html',
      name: 'Interactive HTML',
      extension: '.html',
      score: 73,
      badge: 'Web Report',
      reason: 'Self-contained responsive HTML page with embedded styling and printable layout.',
      layoutPreview: 'Standalone HTML5 Report + KPI Cards + Searchable Table',
      category: 'Document',
    },
  ];

  if (aiOverrides && aiOverrides.length > 0) {
    const map = new Map(aiOverrides.map((o) => [o.format, o]));
    return defaults
      .map((item) => {
        const over = map.get(item.format);
        if (!over) return item;
        return {
          ...item,
          score: over.score ?? item.score,
          badge: over.badge || item.badge,
          reason: over.reason || item.reason,
          layoutPreview: over.layoutPreview || item.layoutPreview,
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  return defaults.sort((a, b) => b.score - a.score);
}

export function computeConversionBlueprint(
  title: string,
  summary: string,
  columns: DataColumn[],
  rows: Array<Record<string, CellValue>>,
  notes: DataQualityNote[],
  aiBlueprint?: Partial<AIConversionBlueprint>,
): AIConversionBlueprint {
  const kpis: Array<{ label: string; value: string }> = [
    { label: 'Total Records', value: String(rows.length) },
    { label: 'Fields Extracted', value: String(columns.length) },
  ];

  const primaryMetric =
    columns.find((c) => c.type === 'number' || c.type === 'currency' || c.type === 'percentage') ??
    null;

  if (primaryMetric && rows.length > 0) {
    const vals = rows.map((r) => parseNumericValue(r[primaryMetric.key])).filter((n): n is number => n !== null);
    if (vals.length > 0) {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const prefix = primaryMetric.type === 'currency' ? '$' : '';
      const suffix = primaryMetric.type === 'percentage' ? '%' : '';
      kpis.push({ label: `Avg ${primaryMetric.label}`, value: `${prefix}${avg.toFixed(1)}${suffix}` });
      kpis.push({
        label: `Max ${primaryMetric.label}`,
        value: `${prefix}${Math.max(...vals)}${suffix}`,
      });
    }
  } else {
    const filledCells = rows.reduce(
      (acc, r) => acc + columns.filter((c) => r[c.key] !== null && String(r[c.key]).trim() !== '').length,
      0,
    );
    const totalCells = Math.max(1, rows.length * columns.length);
    kpis.push({ label: 'Completeness', value: `${Math.round((filledCells / totalCells) * 100)}%` });
  }

  // Pick best grouping column (categorical text/status column with 2..8 unique values)
  let breakdown: GroupBreakdown | undefined = aiBlueprint?.breakdown;
  if (!breakdown && rows.length >= 2) {
    const candidates = columns.filter((c) => c.type === 'text' || c.type === 'status');
    let bestCol: DataColumn | null = null;
    let bestScore = -1;
    for (const col of candidates) {
      const uniq = new Set(
        rows
          .map((r) => String(r[col.key] ?? '').trim())
          .filter(Boolean),
      );
      if (uniq.size >= 2 && uniq.size <= Math.min(10, Math.max(3, Math.floor(rows.length * 0.75)))) {
        const score =
          (col.label.toLowerCase().match(/dept|department|category|track|status|year|grade|region/) ? 20 : 0) +
          (12 - Math.abs(uniq.size - 4));
        if (score > bestScore) {
          bestScore = score;
          bestCol = col;
        }
      }
    }

    if (bestCol) {
      const grouped = new Map<string, number[]>();
      const counts = new Map<string, number>();
      for (const row of rows) {
        const name = String(row[bestCol.key] ?? '').trim() || 'Unspecified';
        counts.set(name, (counts.get(name) ?? 0) + 1);
        if (primaryMetric) {
          const num = parseNumericValue(row[primaryMetric.key]);
          if (num !== null) {
            const arr = grouped.get(name) || [];
            arr.push(num);
            grouped.set(name, arr);
          }
        }
      }

      const groups = [...counts.entries()]
        .map(([name, count]) => {
          const nums = grouped.get(name) || [];
          const sum = nums.length > 0 ? nums.reduce((a, b) => a + b, 0) : undefined;
          const avg = sum !== undefined ? Number((sum / nums.length).toFixed(2)) : undefined;
          return { name, count, avg, sum: sum !== undefined ? Number(sum.toFixed(2)) : undefined };
        })
        .sort((a, b) => (b.avg ?? b.count) - (a.avg ?? a.count));

      breakdown = {
        groupColumnKey: bestCol.key,
        groupColumnLabel: bestCol.label,
        metricColumnKey: primaryMetric?.key,
        metricColumnLabel: primaryMetric?.label,
        groups,
      };
    }
  }

  const warningActions = notes
    .filter((n) => n.severity !== 'info')
    .map((n) => n.suggestedFix || `Review: ${n.message}`);

  const actionItems =
    aiBlueprint?.actionItems && aiBlueprint.actionItems.length > 0
      ? aiBlueprint.actionItems
      : warningActions.length > 0
        ? [
            ...warningActions,
            'Export Excel workbook with live formulas for downstream tracking.',
            'Share PowerPoint deck for stakeholder review.',
          ].slice(0, 4)
        : [
            'All fields validated cleanly — ready for Excel, Word, or PowerPoint distribution.',
            'Use Pixie AI to add custom calculated columns or filter segments before exporting.',
          ];

  return {
    executiveBrief: aiBlueprint?.executiveBrief || summary,
    actionItems,
    kpis: aiBlueprint?.kpis && aiBlueprint.kpis.length > 0 ? aiBlueprint.kpis : kpis,
    breakdown,
    pptxHeadline: aiBlueprint?.pptxHeadline || title,
    chartTitle:
      aiBlueprint?.chartTitle ||
      (breakdown?.metricColumnLabel
        ? `${breakdown.metricColumnLabel} by ${breakdown.groupColumnLabel}`
        : breakdown
          ? `Record Count by ${breakdown.groupColumnLabel}`
          : primaryMetric
            ? `${primaryMetric.label} Distribution`
            : 'Dataset Overview'),
  };
}

export function buildBrainTrace(
  sourceFilename: string,
  sourceType: StructuredDataset['sourceType'],
  engine: StructuredDataset['extractionEngine'],
  columns: DataColumn[],
  rows: Array<Record<string, CellValue>>,
  notes: DataQualityNote[],
): BrainStep[] {
  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const engineMap: Record<StructuredDataset['extractionEngine'], string> = {
    'gemini-4-hydrogen': 'Gemini 4 Hydrogen Vision & Reasoning',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite High-Speed Extraction',
    'gemini-4-neon': 'Gemini 4 Neon Deep Reasoning',
    'local-ocr': 'Local Optical Table Reconstruction (Tesseract + Sharp)',
    'structured-parser': 'Native Structured File Parser',
  };
  const engineLabel = engineMap[engine] || engine;

  return [
    {
      id: crypto.randomUUID(),
      step: 'Ingest & Normalize Source',
      detail: `Loaded ${sourceFilename} (${sourceType.toUpperCase()}) via ${engineLabel}.`,
      status: 'done',
      timestamp: now,
    },
    {
      id: crypto.randomUUID(),
      step: 'Schema & Cell Extraction',
      detail: `Identified ${columns.length} columns (${columns.map((c) => c.label).slice(0, 4).join(', ')}${columns.length > 4 ? ', ...' : ''}) and ${rows.length} rows.`,
      status: 'done',
      timestamp: now,
    },
    {
      id: crypto.randomUUID(),
      step: 'Data Quality & Insight Audit',
      detail: `Generated statistical profile and ${notes.length} quality check note${notes.length === 1 ? '' : 's'}.`,
      status: 'done',
      timestamp: now,
    },
    {
      id: crypto.randomUUID(),
      step: 'AI Conversion Architecture',
      detail: 'Built group-by analytics, formula plans, and ranked 9 export formats (.xlsx, .docx, .pptx, .pdf, .csv, .json, .sql, .md, .html).',
      status: 'done',
      timestamp: now,
    },
  ];
}

export function enrichDataset(partial: {
  id?: string;
  title: string;
  subtitle: string;
  sourceType: StructuredDataset['sourceType'];
  sourceFilename: string;
  domainCategory: string;
  summary: string;
  columns: DataColumn[];
  rows: Array<Record<string, CellValue>>;
  insights?: string[];
  dataQualityNotes?: DataQualityNote[];
  aiFormatOverrides?: Array<{ format: OutputFormat; score: number; badge: string; reason: string; layoutPreview: string }>;
  aiBlueprint?: Partial<AIConversionBlueprint>;
  extractionEngine: StructuredDataset['extractionEngine'];
  confidence: number;
  processingMs?: number;
  rawTextPreview?: string;
  exactBlocks?: StructuredDataset['exactBlocks'];
  contentKind?: StructuredDataset['contentKind'];
  interactionId?: string;
}): StructuredDataset {
  const columns = partial.columns.map((col, idx) => {
    const values = partial.rows.map((r) => r[col.key] ?? null);
    const inferredType = col.type || inferColumnType(values, col.label);
    return {
      key: col.key || slugifyKey(col.label, idx),
      label: col.label || `Column ${idx + 1}`,
      type: inferredType,
      description: col.description,
    };
  });

  const rows = partial.rows.map((row) => {
    const normalized: Record<string, CellValue> = {};
    columns.forEach((col) => {
      normalized[col.key] = coerceCellByType(row[col.key] ?? null, col.type);
    });
    return normalized;
  });

  const computedNotes = computeDataQualityNotes(columns, rows);
  const notes =
    partial.dataQualityNotes && partial.dataQualityNotes.length > 0
      ? partial.dataQualityNotes
      : computedNotes;

  const computedInsights = computeStatisticalInsights(columns, rows);
  const insights =
    partial.insights && partial.insights.length > 0
      ? [...new Set([...partial.insights, ...computedInsights])].slice(0, 6)
      : computedInsights;

  const recommendedFormats = rankFormatsForDataset(
    columns,
    rows,
    partial.domainCategory,
    partial.aiFormatOverrides,
  );

  const blueprint = computeConversionBlueprint(
    partial.title,
    partial.summary,
    columns,
    rows,
    notes,
    partial.aiBlueprint,
  );

  const brainTrace = buildBrainTrace(
    partial.sourceFilename,
    partial.sourceType,
    partial.extractionEngine,
    columns,
    rows,
    notes,
  );

  const inferredKind: NonNullable<StructuredDataset['contentKind']> =
    partial.contentKind ||
    (columns.length >= 3 && rows.length >= 2
      ? 'table'
      : partial.rawTextPreview && partial.rawTextPreview.length > 140
        ? 'document'
        : 'notes');

  return {
    id: partial.id || crypto.randomUUID(),
    title: partial.title,
    subtitle: partial.subtitle,
    sourceType: partial.sourceType,
    sourceFilename: partial.sourceFilename,
    domainCategory: partial.domainCategory,
    summary: partial.summary,
    columns,
    rows,
    insights,
    dataQualityNotes: notes,
    recommendedFormats,
    brainTrace,
    blueprint,
    extractionEngine: partial.extractionEngine,
    confidence: partial.confidence,
    processingMs: partial.processingMs,
    rawTextPreview: partial.rawTextPreview,
    exactBlocks: partial.exactBlocks,
    contentKind: inferredKind,
    interactionId: partial.interactionId,
  };
}
