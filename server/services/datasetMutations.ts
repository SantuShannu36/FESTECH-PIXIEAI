import type {
  BrainActionResult,
  CellValue,
  ColumnType,
  DataColumn,
  OutputFormat,
  StructuredDataset,
} from '../../shared/types.js';
import {
  coerceCellByType,
  enrichDataset,
  parseNumericValue,
  slugifyKey,
} from './datasetUtils.js';

export type BrainOperation =
  | {
      op: 'update_metadata';
      title?: string;
      subtitle?: string;
      summary?: string;
      domainCategory?: string;
    }
  | {
      op: 'add_column';
      key?: string;
      label: string;
      colType?: ColumnType;
      defaultValue?: string;
      columnValues?: string[];
    }
  | {
      op: 'rename_column';
      columnKey: string;
      newLabel: string;
    }
  | {
      op: 'delete_column';
      columnKey: string;
    }
  | {
      op: 'sort_rows';
      columnKey: string;
      direction: 'asc' | 'desc';
    }
  | {
      op: 'filter_rows';
      keepIndices: number[];
    }
  | {
      op: 'update_cells';
      edits: Array<{ rowIndex: number; columnKey: string; value: string }>;
    }
  | {
      op: 'add_rows';
      newRows: Array<Array<string>>;
    }
  | {
      op: 'delete_rows';
      rowIndices: number[];
    }
  | {
      op: 'normalize_column_case';
      columnKey: string;
      mode: 'title' | 'upper' | 'lower' | 'trim';
    }
  | {
      op: 'fill_missing';
      columnKey: string;
      fillValue: string;
    }
  | {
      op: 'deduplicate';
      columnKey: string;
    }
  | {
      op: 'update_insights';
      insights: string[];
    };

function toTitleCase(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

export function applyBrainOperations(
  dataset: StructuredDataset,
  operations: BrainOperation[],
): { updated: StructuredDataset; actionsApplied: string[] } {
  let title = dataset.title;
  let subtitle = dataset.subtitle;
  let summary = dataset.summary;
  let domainCategory = dataset.domainCategory;
  let columns: DataColumn[] = dataset.columns.map((c) => ({ ...c }));
  let rows: Array<Record<string, CellValue>> = dataset.rows.map((r) => ({ ...r }));
  let customInsights: string[] | undefined = undefined;
  const actionsApplied: string[] = [];

  for (const op of operations) {
    switch (op.op) {
      case 'update_metadata': {
        if (op.title) title = op.title;
        if (op.subtitle) subtitle = op.subtitle;
        if (op.summary) summary = op.summary;
        if (op.domainCategory) domainCategory = op.domainCategory;
        actionsApplied.push('Updated dataset title/summary metadata');
        break;
      }
      case 'add_column': {
        const key = op.key ? slugifyKey(op.key, columns.length) : slugifyKey(op.label, columns.length);
        const uniqueKey = columns.some((c) => c.key === key) ? `${key}_${columns.length + 1}` : key;
        const colType: ColumnType = op.colType || 'text';
        columns.push({ key: uniqueKey, label: op.label, type: colType });
        rows = rows.map((row, idx) => {
          const val =
            op.columnValues && idx < op.columnValues.length
              ? op.columnValues[idx]
              : (op.defaultValue ?? '');
          return { ...row, [uniqueKey]: coerceCellByType(val, colType) };
        });
        actionsApplied.push(`Added column "${op.label}" (${colType})`);
        break;
      }
      case 'rename_column': {
        const target = columns.find((c) => c.key === op.columnKey || c.label.toLowerCase() === op.columnKey.toLowerCase());
        if (target && op.newLabel.trim()) {
          const old = target.label;
          target.label = op.newLabel.trim();
          actionsApplied.push(`Renamed column "${old}" to "${target.label}"`);
        }
        break;
      }
      case 'delete_column': {
        const target = columns.find((c) => c.key === op.columnKey || c.label.toLowerCase() === op.columnKey.toLowerCase());
        if (target) {
          columns = columns.filter((c) => c.key !== target.key);
          rows = rows.map((r) => {
            const copy = { ...r };
            delete copy[target.key];
            return copy;
          });
          actionsApplied.push(`Removed column "${target.label}"`);
        }
        break;
      }
      case 'sort_rows': {
        const target = columns.find((c) => c.key === op.columnKey || c.label.toLowerCase() === op.columnKey.toLowerCase());
        if (target) {
          const dir = op.direction === 'desc' ? -1 : 1;
          rows = [...rows].sort((a, b) => {
            const va = a[target.key];
            const vb = b[target.key];
            const na = parseNumericValue(va);
            const nb = parseNumericValue(vb);
            if (na !== null && nb !== null) return (na - nb) * dir;
            return String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true }) * dir;
          });
          actionsApplied.push(`Sorted rows by "${target.label}" (${op.direction})`);
        }
        break;
      }
      case 'filter_rows': {
        const keep = new Set(op.keepIndices);
        const before = rows.length;
        rows = rows.filter((_, idx) => keep.has(idx));
        actionsApplied.push(`Filtered rows from ${before} to ${rows.length}`);
        break;
      }
      case 'update_cells': {
        let count = 0;
        for (const edit of op.edits) {
          if (edit.rowIndex >= 0 && edit.rowIndex < rows.length) {
            const targetCol = columns.find(
              (c) => c.key === edit.columnKey || c.label.toLowerCase() === edit.columnKey.toLowerCase(),
            );
            if (targetCol) {
              rows[edit.rowIndex][targetCol.key] = coerceCellByType(edit.value, targetCol.type);
              count += 1;
            }
          }
        }
        if (count > 0) actionsApplied.push(`Updated ${count} cell${count === 1 ? '' : 's'}`);
        break;
      }
      case 'add_rows': {
        let added = 0;
        for (const arr of op.newRows) {
          const rowObj: Record<string, CellValue> = {};
          columns.forEach((col, i) => {
            rowObj[col.key] = coerceCellByType(arr[i] ?? null, col.type);
          });
          rows.push(rowObj);
          added += 1;
        }
        if (added > 0) actionsApplied.push(`Added ${added} new row${added === 1 ? '' : 's'}`);
        break;
      }
      case 'delete_rows': {
        const removeSet = new Set(op.rowIndices);
        const before = rows.length;
        rows = rows.filter((_, idx) => !removeSet.has(idx));
        actionsApplied.push(`Deleted ${before - rows.length} row(s)`);
        break;
      }
      case 'normalize_column_case': {
        const target = columns.find((c) => c.key === op.columnKey || c.label.toLowerCase() === op.columnKey.toLowerCase());
        if (target) {
          rows = rows.map((row) => {
            const val = row[target.key];
            if (typeof val !== 'string') return row;
            let next = val.trim();
            if (op.mode === 'title') next = toTitleCase(next);
            else if (op.mode === 'upper') next = next.toUpperCase();
            else if (op.mode === 'lower') next = next.toLowerCase();
            return { ...row, [target.key]: next };
          });
          actionsApplied.push(`Normalized "${target.label}" text formatting (${op.mode})`);
        }
        break;
      }
      case 'fill_missing': {
        const target = columns.find((c) => c.key === op.columnKey || c.label.toLowerCase() === op.columnKey.toLowerCase());
        if (target) {
          let filled = 0;
          rows = rows.map((row) => {
            const val = row[target.key];
            if (val === null || val === undefined || String(val).trim() === '') {
              filled += 1;
              return { ...row, [target.key]: coerceCellByType(op.fillValue, target.type) };
            }
            return row;
          });
          actionsApplied.push(`Filled ${filled} missing cell(s) in "${target.label}" with "${op.fillValue}"`);
        }
        break;
      }
      case 'deduplicate': {
        const target = columns.find((c) => c.key === op.columnKey || c.label.toLowerCase() === op.columnKey.toLowerCase());
        if (target) {
          const seen = new Set<string>();
          const before = rows.length;
          rows = rows.filter((row) => {
            const key = String(row[target.key] ?? '').trim().toLowerCase();
            if (!key) return true;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          actionsApplied.push(`Removed ${before - rows.length} duplicate row(s) by "${target.label}"`);
        }
        break;
      }
      case 'update_insights': {
        customInsights = op.insights;
        actionsApplied.push('Refreshed AI analytical insights');
        break;
      }
    }
  }

  const updated = enrichDataset({
    id: dataset.id,
    title,
    subtitle,
    sourceType: dataset.sourceType,
    sourceFilename: dataset.sourceFilename,
    domainCategory,
    summary,
    columns,
    rows,
    insights: customInsights,
    extractionEngine: dataset.extractionEngine,
    confidence: dataset.confidence,
    rawTextPreview: dataset.rawTextPreview,
    interactionId: dataset.interactionId,
  });

  return { updated, actionsApplied };
}

function detectRequestedFormats(text: string): OutputFormat[] {
  const lower = text.toLowerCase();
  const matches: Array<[RegExp, OutputFormat]> = [
    [/\b(excel|xlsx|spreadsheet|workbook)\b/, 'xlsx'],
    [/\b(word|docx|doc\b)\b/, 'docx'],
    [/\b(powerpoint|pptx|slides|deck|presentation)\b/, 'pptx'],
    [/\bpdf\b/, 'pdf'],
    [/\bcsv\b/, 'csv'],
    [/\bjson\b/, 'json'],
    [/\b(markdown|md)\b/, 'md'],
    [/\bsql\b/, 'sql'],
    [/\bhtml\b/, 'html'],
  ];
  const found: OutputFormat[] = [];
  for (const [regex, fmt] of matches) {
    if (regex.test(lower)) found.push(fmt);
  }
  return found;
}

export function repairOcrTextValue(value: string, colType: ColumnType): string {
  let next = value.trim().replace(/\s+/g, ' ');
  if (!next) return '';
  if (colType === 'email') {
    next = next.replace(/\s+/g, '').replace(/,/g, '.').toLowerCase();
  } else if (colType === 'text') {
    next = next.replace(/\bAl\b/g, 'AI');
  }
  return next;
}

export function runLocalAutoClean(dataset: StructuredDataset): BrainActionResult {
  const ops: BrainOperation[] = [];
  const edits: Array<{ rowIndex: number; columnKey: string; value: string }> = [];

  // 1. Repair OCR text artifacts & trim whitespace
  dataset.rows.forEach((row, rowIndex) => {
    dataset.columns.forEach((col) => {
      const val = row[col.key];
      if (typeof val === 'string') {
        const cleaned = repairOcrTextValue(val, col.type);
        if (cleaned !== val) {
          edits.push({ rowIndex, columnKey: col.key, value: cleaned });
        }
      }
    });
  });

  if (edits.length > 0) {
    ops.push({ op: 'update_cells', edits });
  }

  // 2. Fill missing cells with 'Pending'
  for (const col of dataset.columns) {
    const hasMissing = dataset.rows.some(
      (r) => r[col.key] === null || r[col.key] === undefined || String(r[col.key]).trim() === '',
    );
    if (hasMissing) {
      ops.push({ op: 'fill_missing', columnKey: col.key, fillValue: 'Pending' });
    }
  }

  // 3. Deduplicate on primary ID column if present
  const idCol = dataset.columns.find((c) => c.type === 'id');
  if (idCol) {
    ops.push({ op: 'deduplicate', columnKey: idCol.key });
  }

  // 4. Add smart domain-derived column if missing
  const hasQty = dataset.columns.find((c) => /\bqty\b|quantity/.test(c.label.toLowerCase()));
  const hasPrice = dataset.columns.find((c) => c.type === 'currency' || /price|unit/.test(c.label.toLowerCase()));
  const alreadyHasTotal = dataset.columns.some((c) => /line total|total amount|standing|result/.test(c.label.toLowerCase()));

  if (!alreadyHasTotal && hasQty && hasPrice) {
    const columnValues = dataset.rows.map((r) => {
      const q = parseNumericValue(r[hasQty.key]);
      const p = parseNumericValue(r[hasPrice.key]);
      return q !== null && p !== null ? `$${(q * p).toFixed(2)}` : '';
    });
    ops.push({ op: 'add_column', label: 'Line Total', colType: 'currency', columnValues });
  } else if (!alreadyHasTotal && dataset.domainCategory.toLowerCase().includes('student')) {
    const scoreCol = dataset.columns.find(
      (c) => (c.type === 'number' || c.type === 'percentage') && /score|midterm|mark|gpa|grade/.test(c.label.toLowerCase()),
    ) ?? dataset.columns.find((c) => c.type === 'number');
    if (scoreCol) {
      const columnValues = dataset.rows.map((r) => {
        const n = parseNumericValue(r[scoreCol.key]);
        if (n === null) return 'Pending';
        if (n >= 90) return 'Honors';
        if (n >= 60) return 'Pass';
        return 'Review';
      });
      ops.push({ op: 'add_column', label: 'Academic Standing', colType: 'status', columnValues });
    }
  }

  if (ops.length === 0) {
    return {
      reply: `Dataset "${dataset.title}" is already clean and enriched (${dataset.rows.length} rows × ${dataset.columns.length} columns).`,
      actionsApplied: [],
      triggerDownloads: [],
      engineUsed: 'local-brain',
    };
  }

  const applied = applyBrainOperations(dataset, ops);
  return {
    reply: `AI Auto-Clean & Enrich completed (${applied.actionsApplied.length} optimization${applied.actionsApplied.length > 1 ? 's' : ''}): ${applied.actionsApplied.join('; ')}. Your Excel, Word, and PowerPoint exports are automatically updated!`,
    updatedDataset: applied.updated,
    actionsApplied: applied.actionsApplied,
    triggerDownloads: [],
    engineUsed: 'local-brain',
  };
}

export function runLocalBrainChat(
  dataset: StructuredDataset,
  message: string,
): BrainActionResult {
  const lower = message.toLowerCase();
  if (/\bauto[\s-]?clean\b|\bclean\s+(and\s+)?enrich\b|\boptimize\s+data\b/.test(lower)) {
    return runLocalAutoClean(dataset);
  }

  const ops: BrainOperation[] = [];
  const requestedExports =
    /\b(convert|export|download|generate|create|make|save)\b/.test(lower)
      ? detectRequestedFormats(lower)
      : [];

  // 1. Sort intent (specific column OR "highest/lowest numeric value/score")
  const sortMatch = lower.match(/\bsort\b.*?\bby\b\s+([a-z0-9_ ]+?)(?:\s+(asc|ascending|desc|descending))?$/);
  if (sortMatch) {
    const colQuery = sortMatch[1].replace(/\b(in|order|descending|ascending|desc|asc|highest|lowest|numeric|value)\b/g, '').trim();
    const targetCol =
      (colQuery
        ? dataset.columns.find(
            (c) => c.label.toLowerCase().includes(colQuery) || c.key.toLowerCase().includes(colQuery),
          )
        : undefined) ??
      dataset.columns.find((c) => ['number', 'percentage', 'currency'].includes(c.type));
    if (targetCol) {
      const direction = /desc|high|top|largest/.test(lower) ? 'desc' : 'asc';
      ops.push({ op: 'sort_rows', columnKey: targetCol.key, direction });
    }
  } else if (/\b(sort|highest|top\s+\d+|best)\b/.test(lower) && /\b(score|numeric|value|price|amount|percent)\b/.test(lower)) {
    const numCol = dataset.columns.find((c) => ['number', 'percentage', 'currency'].includes(c.type));
    if (numCol) ops.push({ op: 'sort_rows', columnKey: numCol.key, direction: /lowest|min/.test(lower) ? 'asc' : 'desc' });
  }

  // 2. Title case / normalize intent
  if (/\b(title case|capitalize|normalize names?)\b/.test(lower)) {
    const nameCol =
      dataset.columns.find((c) => /name|student|title|dept|department/.test(c.label.toLowerCase())) ??
      dataset.columns.find((c) => c.type === 'text');
    if (nameCol) ops.push({ op: 'normalize_column_case', columnKey: nameCol.key, mode: 'title' });
  }

  // 3. Fill missing values intent
  if (/\bfill\s+missing\b|\bfix.*missing\b/.test(lower)) {
    const valueMatch = message.match(/(?:with|as)\s+["']?([^"'.]+)["']?/i);
    const fillVal = valueMatch ? valueMatch[1].trim() : 'Pending';
    for (const col of dataset.columns) {
      const hasMissing = dataset.rows.some(
        (r) => r[col.key] === null || r[col.key] === undefined || String(r[col.key]).trim() === '',
      );
      if (hasMissing) ops.push({ op: 'fill_missing', columnKey: col.key, fillValue: fillVal });
    }
  }

  // 4. Add Pass/Fail or Line Total column locally
  if (/\bpass\s*\/?\s*fail\b|\badd\b.*\bstatus\b|\bresult\b|\bstanding\b/.test(lower)) {
    const scoreCol = dataset.columns.find(
      (c) =>
        (c.type === 'number' || c.type === 'percentage') &&
        /score|mark|gpa|grade|percent|total|point|midterm/.test(c.label.toLowerCase()),
    ) ?? dataset.columns.find((c) => c.type === 'number' || c.type === 'percentage');

    if (scoreCol) {
      const threshMatch = lower.match(/(?:>=|above|over|threshold)\s*(\d+(?:\.\d+)?)/);
      const threshold = threshMatch ? Number(threshMatch[1]) : 60;
      const columnValues = dataset.rows.map((r) => {
        const n = parseNumericValue(r[scoreCol.key]);
        if (n === null) return 'Pending';
        return n >= threshold ? 'Pass' : 'Review';
      });
      ops.push({
        op: 'add_column',
        label: 'Academic Result',
        colType: 'status',
        columnValues,
      });
    }
  } else if (/\bline\s+total\b|\btotal\s+cost\b|\bqty\s*\*\s*price\b/.test(lower)) {
    const hasQty = dataset.columns.find((c) => /\bqty\b|quantity/.test(c.label.toLowerCase()));
    const hasPrice = dataset.columns.find((c) => c.type === 'currency' || /price|unit/.test(c.label.toLowerCase()));
    if (hasQty && hasPrice) {
      const columnValues = dataset.rows.map((r) => {
        const q = parseNumericValue(r[hasQty.key]);
        const p = parseNumericValue(r[hasPrice.key]);
        return q !== null && p !== null ? `$${(q * p).toFixed(2)}` : '';
      });
      ops.push({ op: 'add_column', label: 'Line Total', colType: 'currency', columnValues });
    }
  }

  // 5. Deduplicate intent
  if (/\bdedup|remove duplicates?\b/.test(lower)) {
    const keyCol = dataset.columns.find((c) => c.type === 'id') ?? dataset.columns[0];
    if (keyCol) ops.push({ op: 'deduplicate', columnKey: keyCol.key });
  }

  let updatedDataset = dataset;
  let actionsApplied: string[] = [];
  if (ops.length > 0) {
    const applied = applyBrainOperations(dataset, ops);
    updatedDataset = applied.updated;
    actionsApplied = applied.actionsApplied;
  }

  const replyParts: string[] = [];
  if (actionsApplied.length > 0) {
    replyParts.push(`Done! Applied ${actionsApplied.length} transformation${actionsApplied.length > 1 ? 's' : ''}: ${actionsApplied.join('; ')}.`);
  }
  if (requestedExports.length > 0) {
    replyParts.push(
      `Triggered conversion & download for: ${requestedExports.map((f) => `.${f}`).join(', ')}.`,
    );
  }
  if (replyParts.length === 0) {
    const topFormats = updatedDataset.recommendedFormats
      .slice(0, 3)
      .map((f) => `${f.name} (${f.extension}, ${f.score}% match)`)
      .join(', ');
    const breakdownText = updatedDataset.blueprint?.breakdown
      ? `\n\n${updatedDataset.blueprint.breakdown.groupColumnLabel} Breakdown:\n${updatedDataset.blueprint.breakdown.groups
          .map(
            (g) =>
              `• ${g.name}: ${g.count} record${g.count === 1 ? '' : 's'}${
                g.avg !== undefined ? ` (avg ${updatedDataset.blueprint?.breakdown?.metricColumnLabel}: ${g.avg})` : ''
              }`,
          )
          .join('\n')}`
      : '';
    replyParts.push(
      `I analyzed "${updatedDataset.title}" (${updatedDataset.rows.length} rows × ${updatedDataset.columns.length} columns). Top recommended formats: ${topFormats}.${breakdownText}\n\nKey highlights:\n${updatedDataset.insights.map((i) => `• ${i}`).join('\n')}`,
    );
  }

  return {
    reply: replyParts.join('\n\n'),
    updatedDataset: actionsApplied.length > 0 ? updatedDataset : undefined,
    actionsApplied,
    triggerDownloads: requestedExports,
    engineUsed: 'local-brain',
  };
}
