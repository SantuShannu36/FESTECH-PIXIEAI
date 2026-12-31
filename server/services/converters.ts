import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import archiver from 'archiver';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import PDFDocument from 'pdfkit';
import type {
  CellValue,
  ConversionOptions,
  DataColumn,
  ExactBlock,
  ExactFormatStyle,
  OutputFormat,
  StructuredDataset,
} from '../../shared/types.js';
import { parseNumericValue } from './datasetUtils.js';

const require = createRequire(import.meta.url);
// PptxGenJS CJS interop for Node ESM
const PptxGenJS = require('pptxgenjs');

interface ThemePalette {
  primary: string; // hex without #
  primaryDark: string;
  tint: string;
  accent: string;
  textDark: string;
  muted: string;
}

const THEMES: Record<NonNullable<ConversionOptions['theme']>, ThemePalette> = {
  cobalt: {
    primary: '2563EB',
    primaryDark: '1E3A8A',
    tint: 'EFF6FF',
    accent: '4F46E5',
    textDark: '0F172A',
    muted: '64748B',
  },
  emerald: {
    primary: '059669',
    primaryDark: '064E3B',
    tint: 'ECFDF5',
    accent: '0D9488',
    textDark: '0F172A',
    muted: '64748B',
  },
  slate: {
    primary: '334155',
    primaryDark: '0F172A',
    tint: 'F1F5F9',
    accent: '475569',
    textDark: '0F172A',
    muted: '64748B',
  },
  midnight: {
    primary: '4F46E5',
    primaryDark: '1E1B4B',
    tint: 'EEF2FF',
    accent: '7C3AED',
    textDark: '0F172A',
    muted: '64748B',
  },
};

function getTheme(options?: ConversionOptions): ThemePalette {
  return THEMES[options?.theme || 'cobalt'] || THEMES.cobalt;
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'converted_data'
  );
}

function formatCellDisplay(val: CellValue): string {
  if (val === null || val === undefined) return '';
  return String(val);
}

function resolveExportMode(
  dataset: StructuredDataset,
  options?: ConversionOptions,
): NonNullable<ConversionOptions['outputMode']> {
  if (options?.outputMode) return options.outputMode;
  if (dataset.contentKind === 'document') return 'document';
  if (dataset.contentKind === 'notes') return 'notes';
  return 'table';
}

function getExactSourceText(dataset: StructuredDataset): string {
  if (dataset.rawTextPreview && dataset.rawTextPreview.trim().length > 0) {
    return dataset.rawTextPreview.replace(/\r\n/g, '\n').trim();
  }
  const parts: string[] = [dataset.title];
  if (dataset.subtitle) parts.push(dataset.subtitle);
  parts.push('', dataset.summary);
  if (dataset.insights.length > 0) {
    parts.push('', ...dataset.insights.map((i) => `- ${i}`));
  }
  return parts.join('\n').trim();
}

function getNoteBullets(dataset: StructuredDataset): string[] {
  const out: string[] = [];
  if (dataset.summary) out.push(dataset.summary);
  dataset.insights.forEach((i) => {
    if (i && !out.includes(i)) out.push(i);
  });
  (dataset.blueprint?.actionItems || []).forEach((a) => {
    if (a && !out.includes(a)) out.push(a);
  });
  if (out.length < 4 && dataset.rawTextPreview) {
    dataset.rawTextPreview
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-•*]\s*/, '').trim())
      .filter((l) => l.length > 6 && !out.includes(l))
      .slice(0, 14)
      .forEach((l) => out.push(l));
  }
  return out;
}

function getResolvedExactBlocks(dataset: StructuredDataset): ExactBlock[] {
  if (dataset.exactBlocks && dataset.exactBlocks.length > 0) {
    return dataset.exactBlocks.map((b) => ({
      text: b.text ?? '',
      size: Math.min(40, Math.max(8, Number(b.size) || 11)),
      bold: Boolean(b.bold),
      italic: Boolean(b.italic),
      underline: Boolean(b.underline),
      align: b.align === 'center' || b.align === 'right' ? b.align : 'left',
      spaceAfter: Math.min(28, Math.max(0, b.spaceAfter ?? 4)),
    }));
  }
  return getExactSourceText(dataset)
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      const isHeading =
        trimmed.length > 0 &&
        trimmed.length <= 64 &&
        !trimmed.endsWith('.') &&
        (trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed));
      return {
        text: line,
        size: isHeading ? 15 : 11,
        bold: isHeading,
        italic: false,
        underline: false,
        align: 'left' as const,
        spaceAfter: trimmed === '' ? 8 : isHeading ? 6 : 3,
      };
    });
}

function resolveExactStyle(options?: ConversionOptions): Required<ExactFormatStyle> {
  const s = options?.exactStyle || {};
  return {
    fontFamily: s.fontFamily || 'sans',
    sizeScale: Math.min(1.5, Math.max(0.75, Number(s.sizeScale) || 1)),
    lineSpacing: Math.min(2.0, Math.max(1.0, Number(s.lineSpacing) || 1.25)),
    margin: s.margin || 'normal',
  };
}

function exactDocxFont(ff: ExactFormatStyle['fontFamily']): string {
  switch (ff) {
    case 'serif': return 'Times New Roman';
    case 'mono': return 'Consolas';
    case 'arial': return 'Arial';
    default: return 'Calibri';
  }
}

function exactPdfFont(ff: ExactFormatStyle['fontFamily'], bold?: boolean, italic?: boolean): string {
  if (ff === 'serif') {
    if (bold && italic) return 'Times-BoldItalic';
    if (bold) return 'Times-Bold';
    if (italic) return 'Times-Italic';
    return 'Times-Roman';
  }
  if (ff === 'mono') {
    if (bold && italic) return 'Courier-BoldOblique';
    if (bold) return 'Courier-Bold';
    if (italic) return 'Courier-Oblique';
    return 'Courier';
  }
  if (bold && italic) return 'Helvetica-BoldOblique';
  if (bold) return 'Helvetica-Bold';
  if (italic) return 'Helvetica-Oblique';
  return 'Helvetica';
}

function exactCssFont(ff: ExactFormatStyle['fontFamily']): string {
  switch (ff) {
    case 'serif': return '"Times New Roman", Times, Georgia, serif';
    case 'mono': return 'Consolas, "JetBrains Mono", ui-monospace, monospace';
    case 'arial': return 'Arial, Helvetica, sans-serif';
    default: return 'Calibri, "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif';
  }
}

function exactMarginPt(m: ExactFormatStyle['margin']): number {
  if (m === 'narrow') return 36;
  if (m === 'wide') return 72;
  return 54;
}

function excelColLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let letter = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export async function generateExcel(
  dataset: StructuredDataset,
  options?: ConversionOptions,
): Promise<Buffer> {
  const theme = getTheme(options);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Pixie AI Studio';
  workbook.created = new Date();
  const mode = resolveExportMode(dataset, options);

  // Preserve exact/document text inside a clean first tab when user chose non-table output
  if ((mode === 'exact' || mode === 'document' || mode === 'notes') && dataset.rawTextPreview) {
    const txtSheet = workbook.addWorksheet(mode === 'exact' ? 'Exact Content' : 'Document Text');
    txtSheet.getColumn(1).width = 110;
    const lines =
      mode === 'notes'
        ? getNoteBullets(dataset).map((b) => `• ${b}`)
        : getExactSourceText(dataset).split('\n');
    lines.forEach((ln, idx) => {
      const r = txtSheet.getRow(idx + 1);
      r.getCell(1).value = ln;
      r.getCell(1).font = { name: 'Calibri', size: 11, color: { argb: `FF${theme.textDark}` } };
      r.getCell(1).alignment = { wrapText: true, vertical: 'top' };
    });
  }

  const sheet = workbook.addWorksheet('Data Grid', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const colCount = Math.max(1, dataset.columns.length);
  const lastCol = excelColLetter(colCount);

  // Row 1: Title Banner
  sheet.mergeCells(`A1:${lastCol}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = dataset.title;
  titleCell.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.primaryDark}` } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 32;

  // Row 2: Subtitle
  sheet.mergeCells(`A2:${lastCol}2`);
  const subCell = sheet.getCell('A2');
  subCell.value = `${dataset.subtitle}  |  Domain: ${dataset.domainCategory}  |  Rows: ${dataset.rows.length}`;
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: `FF${theme.muted}` } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.tint}` } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(2).height = 22;

  sheet.getRow(3).height = 8;

  // Row 4: Headers
  const headerRow = sheet.getRow(4);
  headerRow.height = 26;
  dataset.columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.label;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.primary}` } };
    cell.alignment = { vertical: 'middle', horizontal: col.type === 'number' || col.type === 'currency' ? 'right' : 'left' };
    cell.border = {
      top: { style: 'thin', color: { argb: `FF${theme.primaryDark}` } },
      bottom: { style: 'medium', color: { argb: `FF${theme.primaryDark}` } },
    };
  });

  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4 + dataset.rows.length, column: colCount },
  };

  // Data rows
  const startDataRow = 5;
  dataset.rows.forEach((row, rIdx) => {
    const xlRow = sheet.getRow(startDataRow + rIdx);
    xlRow.height = 21;
    const isEven = rIdx % 2 === 1;

    dataset.columns.forEach((col, cIdx) => {
      const cell = xlRow.getCell(cIdx + 1);
      const raw = row[col.key];
      const num = col.type === 'number' || col.type === 'currency' ? parseNumericValue(raw) : null;

      if (num !== null && (col.type === 'number' || col.type === 'currency')) {
        cell.value = num;
        if (col.type === 'currency') cell.numFmt = '$#,##0.00';
      } else {
        cell.value = formatCellDisplay(raw);
      }

      cell.font = { name: 'Calibri', size: 10.5, color: { argb: `FF${theme.textDark}` } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.type === 'number' || col.type === 'currency' || col.type === 'percentage' ? 'right' : 'left',
        wrapText: true,
      };

      const textLower = String(raw ?? '').trim().toLowerCase();
      if (col.type === 'status' && /^(pass|active|paid|honors|completed|approved|a\+?)$/.test(textLower)) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF166534' } };
      } else if (col.type === 'status' && /^(fail|review|at risk|overdue|missing|pending|f|d)$/.test(textLower)) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF92400E' } };
      } else if (isEven) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }

      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFF1F5F9' } },
        right: { style: 'thin', color: { argb: 'FFF1F5F9' } },
      };
    });
  });

  // Formulas summary row
  if (options?.includeFormulas !== false && dataset.rows.length > 0) {
    const endDataRow = startDataRow + dataset.rows.length - 1;
    const formulaRow = sheet.getRow(endDataRow + 1);
    formulaRow.height = 24;

    dataset.columns.forEach((col, cIdx) => {
      const cell = formulaRow.getCell(cIdx + 1);
      const colLet = excelColLetter(cIdx + 1);
      if (cIdx === 0) {
        cell.value = { formula: `"Total: " & COUNTA(${colLet}${startDataRow}:${colLet}${endDataRow})` };
      } else if (col.type === 'number' || col.type === 'currency') {
        cell.value = { formula: `AVERAGE(${colLet}${startDataRow}:${colLet}${endDataRow})` };
        cell.numFmt = col.type === 'currency' ? '"Avg "$#,##0.00' : '"Avg "0.0';
      } else {
        cell.value = '';
      }
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: `FF${theme.primaryDark}` } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.tint}` } };
      cell.border = {
        top: { style: 'medium', color: { argb: `FF${theme.primary}` } },
        bottom: { style: 'double', color: { argb: `FF${theme.primaryDark}` } },
      };
    });
  }

  // Auto-width
  dataset.columns.forEach((col, cIdx) => {
    const maxLen = Math.max(
      col.label.length + 4,
      ...dataset.rows.map((r) => formatCellDisplay(r[col.key]).length + 3),
    );
    sheet.getColumn(cIdx + 1).width = Math.min(44, Math.max(13, maxLen));
  });

  // Sheet 2: Category Breakdown with Dynamic Excel Formulas (when blueprint breakdown exists)
  const breakdown = dataset.blueprint?.breakdown;
  if (
    options?.includePivotBreakdown !== false &&
    breakdown &&
    breakdown.groups.length >= 2 &&
    dataset.rows.length > 0
  ) {
    const groupColIdx = dataset.columns.findIndex((c) => c.key === breakdown.groupColumnKey);
    const metricCol = breakdown.metricColumnKey
      ? dataset.columns.find((c) => c.key === breakdown.metricColumnKey)
      : undefined;
    const metricColIdx = metricCol ? dataset.columns.findIndex((c) => c.key === metricCol.key) : -1;
    const canFormulaMetric =
      metricCol &&
      metricColIdx >= 0 &&
      (metricCol.type === 'number' || metricCol.type === 'currency');

    const rawSheetTitle = `${breakdown.groupColumnLabel} Breakdown`
      .replace(/[*?:\\/\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31);
    const safeSheetTitle = rawSheetTitle === 'Data Grid' ? 'Category Breakdown' : (rawSheetTitle || 'Breakdown');
    const pivSheet = workbook.addWorksheet(safeSheetTitle);
    pivSheet.getColumn(1).width = 28;
    pivSheet.getColumn(2).width = 16;
    pivSheet.getColumn(3).width = 20;
    pivSheet.getColumn(4).width = 20;

    const pivColSpan = canFormulaMetric ? 'A1:D1' : 'A1:B1';
    pivSheet.mergeCells(pivColSpan);
    const pivBanner = pivSheet.getCell('A1');
    pivBanner.value = `${breakdown.groupColumnLabel} Analytics (Live Formulas)`;
    pivBanner.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    pivBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.primaryDark}` } };
    pivSheet.getRow(1).height = 28;

    const pivHeaders = canFormulaMetric
      ? [
          breakdown.groupColumnLabel,
          'Record Count',
          `Avg ${metricCol!.label}`,
          `Total ${metricCol!.label}`,
        ]
      : [breakdown.groupColumnLabel, 'Record Count'];

    const hRow = pivSheet.getRow(3);
    hRow.height = 24;
    pivHeaders.forEach((lbl, i) => {
      const c = hRow.getCell(i + 1);
      c.value = lbl;
      c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.primary}` } };
      c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'right' };
    });

    const endDataRow = startDataRow + dataset.rows.length - 1;
    const gLet = groupColIdx >= 0 ? excelColLetter(groupColIdx + 1) : 'A';
    const mLet = metricColIdx >= 0 ? excelColLetter(metricColIdx + 1) : 'B';

    breakdown.groups.forEach((grp, idx) => {
      const r = pivSheet.getRow(4 + idx);
      r.height = 21;
      r.getCell(1).value = grp.name;
      r.getCell(1).font = { bold: true, color: { argb: `FF${theme.textDark}` } };

      if (groupColIdx >= 0) {
        r.getCell(2).value = {
          formula: `COUNTIF('Data Grid'!$${gLet}$${startDataRow}:$${gLet}$${endDataRow}, A${4 + idx})`,
          result: grp.count,
        };
      } else {
        r.getCell(2).value = grp.count;
      }
      r.getCell(2).alignment = { horizontal: 'right' };

      if (canFormulaMetric && groupColIdx >= 0) {
        r.getCell(3).value = {
          formula: `AVERAGEIF('Data Grid'!$${gLet}$${startDataRow}:$${gLet}$${endDataRow}, A${4 + idx}, 'Data Grid'!$${mLet}$${startDataRow}:$${mLet}$${endDataRow})`,
          result: grp.avg ?? 0,
        };
        r.getCell(3).numFmt = metricCol!.type === 'currency' ? '$#,##0.00' : '0.0';
        r.getCell(3).alignment = { horizontal: 'right' };

        r.getCell(4).value = {
          formula: `SUMIF('Data Grid'!$${gLet}$${startDataRow}:$${gLet}$${endDataRow}, A${4 + idx}, 'Data Grid'!$${mLet}$${startDataRow}:$${mLet}$${endDataRow})`,
          result: grp.sum ?? 0,
        };
        r.getCell(4).numFmt = metricCol!.type === 'currency' ? '$#,##0.00' : '#,##0.0';
        r.getCell(4).alignment = { horizontal: 'right' };
      }
    });
  }

  // Sheet 3: AI Summary & Insights
  if (options?.includeSummary !== false) {
    const sumSheet = workbook.addWorksheet('AI Summary & Insights');
    sumSheet.getColumn(1).width = 28;
    sumSheet.getColumn(2).width = 76;

    sumSheet.mergeCells('A1:B1');
    const h = sumSheet.getCell('A1');
    h.value = `${dataset.title} — Executive Brief`;
    h.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.primaryDark}` } };
    sumSheet.getRow(1).height = 30;

    const metaPairs: Array<[string, string]> = [
      ['Source File', dataset.sourceFilename],
      ['Domain Category', dataset.domainCategory],
      ['Extraction Engine', dataset.extractionEngine],
      ['Total Records', String(dataset.rows.length)],
      ['Total Columns', String(dataset.columns.length)],
      ['Executive Brief', dataset.blueprint?.executiveBrief || dataset.summary],
    ];

    metaPairs.forEach(([k, v], idx) => {
      const r = sumSheet.getRow(3 + idx);
      r.getCell(1).value = k;
      r.getCell(1).font = { bold: true, color: { argb: `FF${theme.primaryDark}` } };
      r.getCell(2).value = v;
      r.getCell(2).alignment = { wrapText: true };
    });

    let cursor = 3 + metaPairs.length + 2;
    sumSheet.getCell(`A${cursor}`).value = 'AI Key Insights';
    sumSheet.getCell(`A${cursor}`).font = { size: 12, bold: true, color: { argb: `FF${theme.primary}` } };
    cursor += 1;

    dataset.insights.forEach((ins, idx) => {
      sumSheet.getCell(`A${cursor + idx}`).value = `Insight ${idx + 1}`;
      sumSheet.getCell(`B${cursor + idx}`).value = ins;
      sumSheet.getCell(`B${cursor + idx}`).alignment = { wrapText: true };
    });

    if (dataset.blueprint?.actionItems && dataset.blueprint.actionItems.length > 0) {
      let actCursor = cursor + dataset.insights.length + 2;
      sumSheet.getCell(`A${actCursor}`).value = 'Recommended Actions';
      sumSheet.getCell(`A${actCursor}`).font = { size: 12, bold: true, color: { argb: `FF${theme.primary}` } };
      actCursor += 1;
      dataset.blueprint.actionItems.forEach((act, idx) => {
        sumSheet.getCell(`A${actCursor + idx}`).value = `Action ${idx + 1}`;
        sumSheet.getCell(`B${actCursor + idx}`).value = act;
        sumSheet.getCell(`B${actCursor + idx}`).alignment = { wrapText: true };
      });
    }
  }

  const arrBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export async function generateDocx(
  dataset: StructuredDataset,
  options?: ConversionOptions,
): Promise<Buffer> {
  const theme = getTheme(options);
  const mode = resolveExportMode(dataset, options);

  // EXACT / DOCUMENT / NOTES modes match the overview faithfully (NO forced table!)
  if (mode === 'exact' || mode === 'document' || mode === 'notes') {
    const docChildren: Paragraph[] = [];
    if (mode === 'exact') {
      const style = resolveExactStyle(options);
      const docxFont = exactDocxFont(style.fontFamily);
      const marginTwips = exactMarginPt(style.margin) * 20;
      const lineTwips = Math.round(style.lineSpacing * 240);
      getResolvedExactBlocks(dataset).forEach((b) => {
        const align =
          b.align === 'center'
            ? AlignmentType.CENTER
            : b.align === 'right'
              ? AlignmentType.RIGHT
              : AlignmentType.LEFT;
        docChildren.push(
          new Paragraph({
            alignment: align,
            spacing: {
              after: b.text.trim() === '' ? 120 : Math.round((b.spaceAfter ?? 4) * 20),
              line: lineTwips,
            },
            children: [
              new TextRun({
                text: b.text,
                font: docxFont,
                size: Math.round(b.size * style.sizeScale * 2),
                bold: Boolean(b.bold),
                italics: Boolean(b.italic),
                underline: b.underline ? {} : undefined,
                color: theme.textDark,
              }),
            ],
          }),
        );
      });

      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                size: { orientation: PageOrientation.PORTRAIT },
                margin: {
                  top: marginTwips,
                  bottom: marginTwips,
                  left: marginTwips,
                  right: marginTwips,
                },
              },
            },
            children: docChildren,
          },
        ],
      });
      return Packer.toBuffer(doc);
    } else if (mode === 'document') {
      docChildren.push(
        new Paragraph({
          heading: HeadingLevel.TITLE,
          spacing: { after: 80 },
          children: [new TextRun({ text: dataset.title, bold: true, size: 36, color: theme.primaryDark })],
        }),
      );
      if (dataset.subtitle) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 200 },
            children: [new TextRun({ text: dataset.subtitle, italics: true, size: 20, color: theme.muted })],
          }),
        );
      }
      getExactSourceText(dataset)
        .split('\n')
        .forEach((line) => {
          docChildren.push(
            new Paragraph({
              spacing: { after: line.trim() === '' ? 140 : 80, line: 280 },
              children: [new TextRun({ text: line, size: 22, color: theme.textDark })],
            }),
          );
        });
    } else {
      docChildren.push(
        new Paragraph({
          heading: HeadingLevel.TITLE,
          spacing: { after: 140 },
          children: [new TextRun({ text: dataset.title, bold: true, size: 36, color: theme.primaryDark })],
        }),
      );
      getNoteBullets(dataset).forEach((pt) => {
        docChildren.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 80, line: 276 },
            children: [new TextRun({ text: pt, size: 22, color: theme.textDark })],
          }),
        );
      });
    }

    const doc = new Document({
      sections: [
        {
          properties: { page: { size: { orientation: PageOrientation.PORTRAIT } } },
          children: docChildren,
        },
      ],
    });
    return Packer.toBuffer(doc);
  }

  const isLandscape =
    options?.orientation === 'landscape' ||
    (options?.orientation !== 'portrait' && dataset.columns.length >= 6);

  const headerCells = dataset.columns.map(
    (col) =>
      new TableCell({
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: theme.primary },
        margins: { top: 100, bottom: 100, left: 120, right: 120 },
        children: [
          new Paragraph({
            children: [
              new TextRun({ text: col.label, bold: true, color: 'FFFFFF', size: 20 }),
            ],
          }),
        ],
      }),
  );

  const dataRows = dataset.rows.map((row, rIdx) => {
    const fill = rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    return new TableRow({
      children: dataset.columns.map(
        (col) =>
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [
              new Paragraph({
                alignment:
                  col.type === 'number' || col.type === 'currency' || col.type === 'percentage'
                    ? AlignmentType.RIGHT
                    : AlignmentType.LEFT,
                children: [
                  new TextRun({
                    text: formatCellDisplay(row[col.key]) || '—',
                    size: 19,
                    color: theme.textDark,
                  }),
                ],
              }),
            ],
          }),
      ),
    });
  });

  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: theme.primary },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: theme.primary },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'F1F5F9' },
      left: { style: BorderStyle.NONE },
      right: { style: BorderStyle.NONE },
    },
    rows: [new TableRow({ tableHeader: true, children: headerCells }), ...dataRows],
  });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
      children: [
        new TextRun({ text: dataset.title, bold: true, size: 40, color: theme.primaryDark }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `${dataset.subtitle}  •  ${dataset.domainCategory}  •  ${dataset.rows.length} Records`,
          color: theme.muted,
          size: 20,
          italics: true,
        }),
      ],
    }),
  ];

  if (options?.includeSummary !== false) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 80 },
        children: [new TextRun({ text: 'Executive Summary', bold: true, color: theme.primary, size: 26 })],
      }),
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: dataset.blueprint?.executiveBrief || dataset.summary,
            size: 22,
            color: theme.textDark,
          }),
        ],
      }),
    );

    if (dataset.blueprint?.kpis && dataset.blueprint.kpis.length > 0) {
      const kpiTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        },
        rows: [
          new TableRow({
            children: dataset.blueprint.kpis.map(
              (kpi) =>
                new TableCell({
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: theme.tint },
                  margins: { top: 100, bottom: 100, left: 140, right: 140 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({ text: `${kpi.label.toUpperCase()}\n`, bold: true, size: 16, color: theme.muted }),
                        new TextRun({ text: kpi.value, bold: true, size: 28, color: theme.primaryDark }),
                      ],
                    }),
                  ],
                }),
            ),
          }),
        ],
      });
      children.push(kpiTable);
    }

    if (dataset.blueprint?.breakdown && dataset.blueprint.breakdown.groups.length >= 2) {
      const bd = dataset.blueprint.breakdown;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 80 },
          children: [
            new TextRun({
              text: `${bd.groupColumnLabel} Summary Breakdown`,
              bold: true,
              color: theme.primary,
              size: 24,
            }),
          ],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: theme.primary },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: theme.primary },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
            left: { style: BorderStyle.NONE },
            right: { style: BorderStyle.NONE },
          },
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                bd.groupColumnLabel,
                'Count',
                ...(bd.metricColumnLabel ? [`Avg ${bd.metricColumnLabel}`] : []),
              ].map(
                (lbl) =>
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: theme.primary },
                    margins: { top: 80, bottom: 80, left: 120, right: 120 },
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: lbl, bold: true, color: 'FFFFFF', size: 19 })],
                      }),
                    ],
                  }),
              ),
            }),
            ...bd.groups.map(
              (grp, idx) =>
                new TableRow({
                  children: [
                    grp.name,
                    String(grp.count),
                    ...(bd.metricColumnLabel ? [grp.avg !== undefined ? String(grp.avg) : '—'] : []),
                  ].map(
                    (val, cIdx) =>
                      new TableCell({
                        shading: {
                          type: ShadingType.CLEAR,
                          color: 'auto',
                          fill: idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF',
                        },
                        margins: { top: 70, bottom: 70, left: 120, right: 120 },
                        children: [
                          new Paragraph({
                            alignment: cIdx === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT,
                            children: [new TextRun({ text: val, size: 19, color: theme.textDark })],
                          }),
                        ],
                      }),
                  ),
                }),
            ),
          ],
        }),
      );
    }
  }

  if (options?.includeInsights !== false && dataset.insights.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 120, after: 80 },
        children: [new TextRun({ text: 'Key Analytical Insights', bold: true, color: theme.primary, size: 26 })],
      }),
    );
    dataset.insights.forEach((ins) => {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 60 },
          children: [new TextRun({ text: ins, size: 21, color: theme.textDark })],
        }),
      );
    });
  }

  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 220, after: 120 },
      children: [new TextRun({ text: 'Structured Data Table', bold: true, color: theme.primary, size: 26 })],
    }),
    table,
  );

  if (dataset.dataQualityNotes.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 260, after: 80 },
        children: [new TextRun({ text: 'Data Quality & Audit Notes', bold: true, color: theme.primary, size: 24 })],
      }),
    );
    dataset.dataQualityNotes.forEach((note) => {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 60 },
          children: [
            new TextRun({ text: `[${note.severity.toUpperCase()}] `, bold: true, size: 20, color: theme.muted }),
            new TextRun({ text: note.message, size: 20, color: theme.textDark }),
          ],
        }),
      );
    });
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: 'Pixie AI Conversion Studio  •  Page ', size: 18, color: theme.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 18, color: theme.muted }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}

export async function generatePptx(
  dataset: StructuredDataset,
  options?: ConversionOptions,
): Promise<Buffer> {
  const theme = getTheme(options);
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 inches
  pptx.author = 'Pixie AI';
  pptx.title = options?.customSlidesTitle || dataset.title;

  // Slide 1: Hero Title Slide
  const slide1 = pptx.addSlide();
  slide1.background = { color: theme.primaryDark };
  slide1.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.35,
    h: 7.5,
    fill: { color: theme.primary },
  });
  slide1.addText(dataset.domainCategory.toUpperCase(), {
    x: 0.9,
    y: 1.4,
    w: 10,
    h: 0.4,
    fontSize: 13,
    bold: true,
    color: '93C5FD',
    charSpacing: 3,
  });
  slide1.addText(options?.customSlidesTitle || dataset.blueprint?.pptxHeadline || dataset.title, {
    x: 0.9,
    y: 1.95,
    w: 11.4,
    h: 1.6,
    fontSize: 36,
    bold: true,
    color: 'FFFFFF',
    valign: 'top',
  });
  slide1.addText(dataset.subtitle, {
    x: 0.9,
    y: 3.7,
    w: 10.8,
    h: 0.7,
    fontSize: 18,
    color: 'CBD5E1',
  });

  const kpiCards: Array<[string, string]> = (
    dataset.blueprint?.kpis && dataset.blueprint.kpis.length >= 3
      ? dataset.blueprint.kpis.slice(0, 4).map((k): [string, string] => [k.label.toUpperCase(), k.value])
      : [
          ['TOTAL RECORDS', String(dataset.rows.length)],
          ['DATA FIELDS', String(dataset.columns.length)],
          ['CONFIDENCE', `${dataset.confidence}%`],
          ['SOURCE', dataset.sourceType.toUpperCase()],
        ]
  );
  kpiCards.forEach(([label, value], i) => {
    const x = 0.9 + i * 2.9;
    slide1.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 5.1,
      w: 2.6,
      h: 1.25,
      fill: { color: '1E293B' },
      line: { color: theme.primary, width: 1 },
    });
    slide1.addText(label, {
      x: x + 0.2,
      y: 5.25,
      w: 2.2,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: '94A3B8',
    });
    slide1.addText(value, {
      x: x + 0.2,
      y: 5.6,
      w: 2.2,
      h: 0.55,
      fontSize: 22,
      bold: true,
      color: 'FFFFFF',
    });
  });

  // Slide 2: Executive Summary & Insights (+ Bar Chart if categorical + numeric exists)
  const slide2 = pptx.addSlide();
  slide2.background = { color: 'F8FAFC' };
  slide2.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.95, fill: { color: theme.primaryDark } });
  slide2.addText('Executive Summary & Key Analytics', {
    x: 0.6,
    y: 0.2,
    w: 11,
    h: 0.55,
    fontSize: 22,
    bold: true,
    color: 'FFFFFF',
  });

  slide2.addShape(pptx.ShapeType.roundRect, {
    x: 0.6,
    y: 1.25,
    w: 5.9,
    h: 2.2,
    fill: { color: 'FFFFFF' },
    line: { color: 'E2E8F0', width: 1 },
  });
  slide2.addText('AI Summary', {
    x: 0.85,
    y: 1.4,
    w: 5.4,
    h: 0.35,
    fontSize: 13,
    bold: true,
    color: theme.primary,
  });
  slide2.addText(dataset.blueprint?.executiveBrief || dataset.summary, {
    x: 0.85,
    y: 1.8,
    w: 5.4,
    h: 1.5,
    fontSize: 12,
    color: theme.textDark,
    valign: 'top',
  });

  slide2.addShape(pptx.ShapeType.roundRect, {
    x: 0.6,
    y: 3.65,
    w: 5.9,
    h: 3.3,
    fill: { color: 'FFFFFF' },
    line: { color: 'E2E8F0', width: 1 },
  });
  slide2.addText('Key Findings', {
    x: 0.85,
    y: 3.8,
    w: 5.4,
    h: 0.35,
    fontSize: 13,
    bold: true,
    color: theme.primary,
  });
  slide2.addText(
    dataset.insights.map((ins) => ({ text: ins, options: { bullet: true, breakLine: true } })),
    {
      x: 0.85,
      y: 4.2,
      w: 5.4,
      h: 2.6,
      fontSize: 11.5,
      color: theme.textDark,
      valign: 'top',
    },
  );

  // Build visual chart on right side: prefer grouped breakdown chart from AI blueprint!
  const bd = dataset.blueprint?.breakdown;
  const labelCol = dataset.columns.find((c) => c.type === 'text' || c.type === 'status') ?? dataset.columns[0];
  const metricCol = dataset.columns.find((c) => ['number', 'currency', 'percentage'].includes(c.type));

  if (bd && bd.groups.length >= 2) {
    const labels = bd.groups.slice(0, 10).map((g) => g.name.slice(0, 18));
    const hasAvg = bd.groups.some((g) => g.avg !== undefined);
    const values = bd.groups.slice(0, 10).map((g) => (hasAvg ? (g.avg ?? 0) : g.count));
    const seriesName = hasAvg && bd.metricColumnLabel ? `Avg ${bd.metricColumnLabel}` : 'Records';
    slide2.addChart(
      pptx.ChartType.bar,
      [{ name: seriesName, labels, values }],
      {
        x: 6.8,
        y: 1.25,
        w: 5.9,
        h: 5.7,
        barDir: 'bar',
        chartColors: [theme.primary],
        showTitle: true,
        title: dataset.blueprint?.chartTitle || `${seriesName} by ${bd.groupColumnLabel}`,
        titleFontSize: 13,
        titleColor: theme.textDark,
        showValue: true,
        dataLabelFontSize: 9,
        catAxisLabelFontSize: 9,
        valAxisLabelFontSize: 9,
      },
    );
  } else if (labelCol && metricCol && dataset.rows.length > 0) {
    const chartRows = dataset.rows.slice(0, 10);
    const labels = chartRows.map((r) => String(r[labelCol.key] ?? 'Item').slice(0, 16));
    const values = chartRows.map((r) => parseNumericValue(r[metricCol.key]) ?? 0);
    slide2.addChart(
      pptx.ChartType.bar,
      [{ name: metricCol.label, labels, values }],
      {
        x: 6.8,
        y: 1.25,
        w: 5.9,
        h: 5.7,
        barDir: 'bar',
        chartColors: [theme.primary],
        showTitle: true,
        title: dataset.blueprint?.chartTitle || `${metricCol.label} Overview (Top ${chartRows.length})`,
        titleFontSize: 13,
        titleColor: theme.textDark,
        showValue: true,
        dataLabelFontSize: 9,
        catAxisLabelFontSize: 9,
        valAxisLabelFontSize: 9,
      },
    );
  } else {
    slide2.addShape(pptx.ShapeType.roundRect, {
      x: 6.8,
      y: 1.25,
      w: 5.9,
      h: 5.7,
      fill: { color: 'FFFFFF' },
      line: { color: 'E2E8F0', width: 1 },
    });
    slide2.addText('Schema Overview', {
      x: 7.05,
      y: 1.45,
      w: 5.4,
      h: 0.4,
      fontSize: 13,
      bold: true,
      color: theme.primary,
    });
    slide2.addText(
      dataset.columns.map((c) => ({
        text: `${c.label} (${c.type})`,
        options: { bullet: true, breakLine: true },
      })),
      { x: 7.05, y: 1.95, w: 5.4, h: 4.8, fontSize: 12, color: theme.textDark, valign: 'top' },
    );
  }

  // Slide 3..N: Content slides for text/notes/exact OR paginated tables for table mode
  const slideMode = resolveExportMode(dataset, options);
  if (slideMode === 'exact' || slideMode === 'document' || slideMode === 'notes') {
    const bullets =
      slideMode === 'notes'
        ? getNoteBullets(dataset)
        : getExactSourceText(dataset)
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
    const perSlide = 8;
    const pages = Math.max(1, Math.ceil(bullets.length / perSlide));
    for (let p = 0; p < pages; p += 1) {
      const s = pptx.addSlide();
      s.background = { color: 'FFFFFF' };
      s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.9, fill: { color: theme.primaryDark } });
      s.addText(
        `${dataset.title}${pages > 1 ? ` (${p + 1}/${pages})` : ''}`,
        { x: 0.6, y: 0.18, w: 12, h: 0.5, fontSize: 20, bold: true, color: 'FFFFFF' },
      );
      s.addText(
        bullets.slice(p * perSlide, (p + 1) * perSlide).map((line) => ({
          text: line,
          options: { bullet: slideMode === 'notes', breakLine: true },
        })),
        { x: 0.75, y: 1.25, w: 11.8, h: 5.6, fontSize: 15, color: theme.textDark, valign: 'top' },
      );
    }
  } else {
  const visibleCols = dataset.columns.slice(0, 8);
  const rowsPerSlide = 9;
  const totalPages = Math.max(1, Math.ceil(dataset.rows.length / rowsPerSlide));

  for (let page = 0; page < totalPages; page += 1) {
    const chunk = dataset.rows.slice(page * rowsPerSlide, (page + 1) * rowsPerSlide);
    const tSlide = pptx.addSlide();
    tSlide.background = { color: 'FFFFFF' };
    tSlide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.9, fill: { color: theme.primaryDark } });
    tSlide.addText(
      `${dataset.title} — Records (${page + 1}/${totalPages})`,
      { x: 0.6, y: 0.18, w: 12, h: 0.5, fontSize: 20, bold: true, color: 'FFFFFF' },
    );

    const tableRows = [
      visibleCols.map((c) => ({
        text: c.label,
        options: {
          bold: true,
          color: 'FFFFFF',
          fill: { color: theme.primary },
          fontSize: 10.5,
          align: (c.type === 'number' || c.type === 'currency' ? 'right' : 'left') as 'left' | 'right',
        },
      })),
      ...chunk.map((row, idx) =>
        visibleCols.map((c) => ({
          text: formatCellDisplay(row[c.key]) || '—',
          options: {
            color: theme.textDark,
            fill: { color: idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF' },
            fontSize: 10,
            align: (c.type === 'number' || c.type === 'currency' || c.type === 'percentage' ? 'right' : 'left') as 'left' | 'right',
          },
        })),
      ),
    ];

    tSlide.addTable(tableRows, {
      x: 0.55,
      y: 1.15,
      w: 12.23,
      rowH: 0.55,
      border: { type: 'solid', color: 'CBD5E1', pt: 0.75 },
      valign: 'middle',
      autoPage: false,
    });
  }
  }

  // Final Slide: Quality & Audit Notes
  if (dataset.dataQualityNotes.length > 0) {
    const qSlide = pptx.addSlide();
    qSlide.background = { color: 'F8FAFC' };
    qSlide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.9, fill: { color: theme.primaryDark } });
    qSlide.addText('AI Quality Audit & Recommendations', {
      x: 0.6,
      y: 0.18,
      w: 11,
      h: 0.5,
      fontSize: 20,
      bold: true,
      color: 'FFFFFF',
    });

    qSlide.addText(
      dataset.dataQualityNotes.map((n) => ({
        text: `[${n.severity.toUpperCase()}] ${n.message}`,
        options: { bullet: true, breakLine: true },
      })),
      { x: 0.8, y: 1.35, w: 11.7, h: 5.5, fontSize: 14, color: theme.textDark, valign: 'top' },
    );
  }

  const output = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
  return Buffer.from(output);
}

export async function generatePdf(
  dataset: StructuredDataset,
  options?: ConversionOptions,
): Promise<Buffer> {
  const theme = getTheme(options);
  const mode = resolveExportMode(dataset, options);

  // EXACT / DOCUMENT / NOTES PDF modes render verbatim text or clean bullets (NO forced table!)
  if (mode === 'exact' || mode === 'document' || mode === 'notes') {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: options?.pageSize === 'a4' ? 'A4' : 'LETTER',
        layout: 'portrait',
        margin: 48,
        bufferPages: true,
      });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      const pageW = doc.page.width - 96;

      if (mode === 'exact') {
        const style = resolveExactStyle(options);
        const margin = exactMarginPt(style.margin);
        const exactDoc = new PDFDocument({
          size: options?.pageSize === 'a4' ? 'A4' : 'LETTER',
          layout: 'portrait',
          margin,
          bufferPages: true,
        });
        const exactChunks: Buffer[] = [];
        exactDoc.on('data', (chunk: Buffer) => exactChunks.push(chunk));
        exactDoc.on('end', () => resolve(Buffer.concat(exactChunks)));
        exactDoc.on('error', reject);
        const exactW = exactDoc.page.width - margin * 2;
        getResolvedExactBlocks(dataset).forEach((b) => {
          const pt = b.size * style.sizeScale;
          exactDoc.fillColor(`#${theme.textDark}`);
          exactDoc.font(exactPdfFont(style.fontFamily, b.bold, b.italic)).fontSize(pt);
          const lineGap = Math.max(0, pt * (style.lineSpacing - 1.15));
          if (b.text.trim() === '') {
            exactDoc.moveDown(0.5);
          } else {
            exactDoc.text(b.text, margin, exactDoc.y, {
              width: exactW,
              align: b.align || 'left',
              underline: Boolean(b.underline),
              lineGap,
            });
            if (b.spaceAfter && b.spaceAfter > 0) {
              exactDoc.y += b.spaceAfter * 0.85;
            }
          }
        });
        exactDoc.end();
        return;
      } else if (mode === 'document') {
        doc.rect(48, 40, pageW, 56).fill(`#${theme.primaryDark}`);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(dataset.title, 62, 52, { width: pageW - 28 });
        doc.fillColor('#CBD5E1').font('Helvetica').fontSize(9.5).text(dataset.subtitle || dataset.domainCategory, 62, 74, { width: pageW - 28 });
        doc.y = 114;
        doc.x = 48;
        doc.fillColor(`#${theme.textDark}`).font('Helvetica').fontSize(10.8);
        getExactSourceText(dataset)
          .split('\n')
          .forEach((line) => {
            if (line.trim() === '') doc.moveDown(0.55);
            else doc.text(line, 48, doc.y, { width: pageW, lineGap: 3 });
          });
      } else {
        doc.rect(48, 40, pageW, 56).fill(`#${theme.primaryDark}`);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(dataset.title, 62, 52, { width: pageW - 28 });
        doc.fillColor('#CBD5E1').font('Helvetica').fontSize(9.5).text('Key Takeaways & Bullet Notes', 62, 74, { width: pageW - 28 });
        doc.y = 116;
        doc.fillColor(`#${theme.textDark}`).font('Helvetica').fontSize(10.5);
        getNoteBullets(dataset).forEach((pt) => {
          doc.text(`•  ${pt}`, 52, doc.y, { width: pageW - 8, lineGap: 3 });
          doc.moveDown(0.35);
        });
      }

      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(
          `Page ${i + 1} of ${range.count}`,
          48,
          doc.page.height - 28,
          { align: 'right', width: pageW },
        );
      }
      doc.end();
    });
  }

  const isLandscape =
    options?.orientation === 'landscape' ||
    (options?.orientation !== 'portrait' && dataset.columns.length >= 6);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: options?.pageSize === 'a4' ? 'A4' : 'LETTER',
      layout: isLandscape ? 'landscape' : 'portrait',
      margin: 40,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width - 80;
    const pageH = doc.page.height;

    // Header Banner
    doc.rect(40, 36, pageW, 64).fill(`#${theme.primaryDark}`);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(17).text(dataset.title, 54, 48, {
      width: pageW - 28,
      ellipsis: true,
    });
    doc.fillColor('#CBD5E1').font('Helvetica').fontSize(9.5).text(
      `${dataset.subtitle}  •  ${dataset.domainCategory}  •  ${dataset.rows.length} rows`,
      54,
      74,
      { width: pageW - 28, ellipsis: true },
    );

    let y = 114;

    if (options?.includeSummary !== false) {
      doc.fillColor(`#${theme.primary}`).font('Helvetica-Bold').fontSize(11).text('Executive Summary', 40, y);
      y += 15;
      doc.fillColor(`#${theme.textDark}`).font('Helvetica').fontSize(9.5).text(dataset.summary, 40, y, {
        width: pageW,
      });
      y = doc.y + 12;
    }

    if (options?.includeInsights !== false && dataset.insights.length > 0) {
      doc.fillColor(`#${theme.primary}`).font('Helvetica-Bold').fontSize(11).text('Key Insights', 40, y);
      y += 14;
      for (const ins of dataset.insights.slice(0, 4)) {
        doc.fillColor(`#${theme.textDark}`).font('Helvetica').fontSize(9).text(`•  ${ins}`, 46, y, {
          width: pageW - 12,
        });
        y = doc.y + 3;
      }
      y += 10;
    }

    const cols = dataset.columns.slice(0, 10);
    const colW = pageW / Math.max(1, cols.length);
    const rowH = 22;

    const drawTableHeader = (topY: number) => {
      doc.rect(40, topY, pageW, rowH).fill(`#${theme.primary}`);
      cols.forEach((col, i) => {
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5).text(col.label, 45 + i * colW, topY + 6, {
          width: colW - 10,
          ellipsis: true,
          lineBreak: false,
        });
      });
      return topY + rowH;
    };

    y = drawTableHeader(y);

    dataset.rows.forEach((row, rIdx) => {
      if (y + rowH > pageH - 50) {
        doc.addPage();
        y = drawTableHeader(40);
      }
      if (rIdx % 2 === 1) {
        doc.rect(40, y, pageW, rowH).fill('#F8FAFC');
      }
      doc.strokeColor('#E2E8F0').lineWidth(0.5).moveTo(40, y + rowH).lineTo(40 + pageW, y + rowH).stroke();

      cols.forEach((col, cIdx) => {
        const text = formatCellDisplay(row[col.key]) || '—';
        doc.fillColor(`#${theme.textDark}`).font('Helvetica').fontSize(8.2).text(text, 45 + cIdx * colW, y + 6, {
          width: colW - 10,
          ellipsis: true,
          lineBreak: false,
        });
      });
      y += rowH;
    });

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(
        `Pixie AI Studio  •  Page ${i + 1} of ${range.count}`,
        40,
        pageH - 28,
        { align: 'right', width: pageW },
      );
    }

    doc.end();
  });
}

export function generateCsv(dataset: StructuredDataset): Buffer {
  const headers = dataset.columns.map((c) => c.label);
  const data = dataset.rows.map((row) =>
    dataset.columns.map((c) => formatCellDisplay(row[c.key])),
  );
  const csv = Papa.unparse({ fields: headers, data });
  return Buffer.from('\uFEFF' + csv, 'utf8');
}

export function generateJson(dataset: StructuredDataset, options?: ConversionOptions): Buffer {
  const mode = resolveExportMode(dataset, options);
  const payload = {
    metadata: {
      title: dataset.title,
      subtitle: dataset.subtitle,
      domainCategory: dataset.domainCategory,
      contentKind: dataset.contentKind,
      outputMode: mode,
      sourceFilename: dataset.sourceFilename,
      extractionEngine: dataset.extractionEngine,
      recordCount: dataset.rows.length,
      exportedAt: new Date().toISOString(),
    },
    summary: dataset.summary,
    extractedText: dataset.rawTextPreview || undefined,
    insights: dataset.insights,
    schema: dataset.columns,
    records: dataset.rows,
  };
  return Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
}

function mapColumnTypeToSql(col: DataColumn): string {
  switch (col.type) {
    case 'number':
      return 'DECIMAL(14, 2)';
    case 'currency':
      return 'DECIMAL(14, 2)';
    case 'date':
      return 'VARCHAR(32)';
    case 'email':
      return 'VARCHAR(255)';
    default:
      return 'VARCHAR(255)';
  }
}

export function generateSql(dataset: StructuredDataset, options?: ConversionOptions): Buffer {
  const tableName = sanitizeFilename(options?.tableName || dataset.title).toLowerCase();
  const colsDef = dataset.columns
    .map((col) => `  "${col.key}" ${mapColumnTypeToSql(col)}`)
    .join(',\n');

  const createStmt = `-- Generated by Pixie AI\n-- Source: ${dataset.sourceFilename}\n\nCREATE TABLE IF NOT EXISTS "${tableName}" (\n${colsDef}\n);\n`;
  const colNames = dataset.columns.map((c) => `"${c.key}"`).join(', ');

  const inserts = dataset.rows.map((row) => {
    const vals = dataset.columns.map((col) => {
      const v = row[col.key];
      if (v === null || v === undefined || String(v).trim() === '') return 'NULL';
      if (col.type === 'number' || col.type === 'currency') {
        const num = parseNumericValue(v);
        if (num !== null) return String(num);
      }
      return `'${String(v).replace(/'/g, "''")}'`;
    });
    return `INSERT INTO "${tableName}" (${colNames}) VALUES (${vals.join(', ')});`;
  });

  return Buffer.from(`${createStmt}\n${inserts.join('\n')}\n`, 'utf8');
}

export function generateMarkdown(dataset: StructuredDataset, options?: ConversionOptions): Buffer {
  const mode = resolveExportMode(dataset, options);
  if (mode === 'exact') {
    const out = getResolvedExactBlocks(dataset).map((b) => {
      if (b.text.trim() === '') return '';
      let t = b.text;
      if (b.bold && b.italic) t = `***${t}***`;
      else if (b.bold) t = `**${t}**`;
      else if (b.italic) t = `*${t}*`;
      if (b.size >= 18) return `# ${b.text}`;
      if (b.size >= 14) return `## ${b.text}`;
      return t;
    });
    return Buffer.from(out.join('\n') + '\n', 'utf8');
  }
  if (mode === 'document') {
    const out = [`# ${dataset.title}`, ''];
    if (dataset.subtitle) out.push(`*${dataset.subtitle}*`, '');
    out.push(getExactSourceText(dataset), '');
    return Buffer.from(out.join('\n'), 'utf8');
  }
  if (mode === 'notes') {
    const out = [`# ${dataset.title}`, '', ...getNoteBullets(dataset).map((b) => `- ${b}`), ''];
    return Buffer.from(out.join('\n'), 'utf8');
  }

  const lines: string[] = [
    `# ${dataset.title}`,
    '',
    `> **${dataset.subtitle}** — *${dataset.domainCategory}* (${dataset.rows.length} records)`,
    '',
    '## Executive Summary',
    '',
    dataset.summary,
    '',
  ];

  if (dataset.insights.length > 0) {
    lines.push('## Key Insights', '');
    dataset.insights.forEach((ins) => lines.push(`- ${ins}`));
    lines.push('');
  }

  const header = `| ${dataset.columns.map((c) => c.label.replace(/\|/g, '\\|')).join(' | ')} |`;
  const sep = `| ${dataset.columns.map(() => '---').join(' | ')} |`;
  const body = dataset.rows.map(
    (row) =>
      `| ${dataset.columns
        .map((c) => formatCellDisplay(row[c.key]).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '))
        .join(' | ')} |`,
  );

  lines.push('## Data Table', '', header, sep, ...body, '');
  return Buffer.from(lines.join('\n'), 'utf8');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateHtml(dataset: StructuredDataset, options?: ConversionOptions): Buffer {
  const theme = getTheme(options);
  const mode = resolveExportMode(dataset, options);

  if (mode === 'exact' || mode === 'document' || mode === 'notes') {
    const style = resolveExactStyle(options);
    const padPx = style.margin === 'narrow' ? 24 : style.margin === 'wide' ? 60 : 40;
    const bodyHtml =
      mode === 'exact'
        ? getResolvedExactBlocks(dataset)
            .map((b) => {
              if (b.text.trim() === '') return '<div style="height:10px;"></div>';
              const fs = (b.size * style.sizeScale).toFixed(1);
              const fw = b.bold ? 700 : 400;
              const fst = b.italic ? 'italic' : 'normal';
              const td = b.underline ? 'underline' : 'none';
              const ta = b.align || 'left';
              const mb = Math.round(b.spaceAfter ?? 4);
              return `<div style="font-size:${fs}pt;font-weight:${fw};font-style:${fst};text-decoration:${td};text-align:${ta};margin-bottom:${mb}pt;white-space:pre-wrap;">${escapeHtml(b.text)}</div>`;
            })
            .join('\n')
        : mode === 'notes'
          ? `<ul>${getNoteBullets(dataset).map((b) => `<li>${escapeHtml(b)}</li>`).join('\n')}</ul>`
          : `<div class="doc-body">${escapeHtml(getExactSourceText(dataset))}</div>`;
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(dataset.title)}</title>
<style>
  body { font-family: ${exactCssFont(style.fontFamily)}; background: #f8fafc; color: #0f172a; margin: 0; padding: 28px; line-height: ${style.lineSpacing}; }
  .sheet { max-width: 820px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: ${padPx}px; box-shadow: 0 4px 24px rgba(15,23,42,0.06); }
  h1 { margin: 0 0 6px; color: #${theme.primaryDark}; font-size: 24px; }
  .sub { margin: 0 0 22px; color: #64748b; font-size: 13px; }
  .doc-body { white-space: pre-wrap; line-height: 1.72; font-size: 15px; color: #0f172a; }
  ul { line-height: 1.7; font-size: 15px; padding-left: 22px; }
  li { margin-bottom: 8px; }
  @media (max-width: 640px) { body { padding: 10px; } .sheet { padding: 22px 18px; } }
  @media print { body { padding: 0; background: #fff; } .sheet { border: none; box-shadow: none; padding: 0; } }
</style>
</head>
<body>
  <div class="sheet">
    ${mode === 'exact' ? '' : `<h1>${escapeHtml(dataset.title)}</h1><p class="sub">${escapeHtml(mode === 'notes' ? 'Bullet Notes & Key Takeaways' : dataset.subtitle || dataset.domainCategory)}</p>`}
    ${bodyHtml}
  </div>
</body>
</html>`;
    return Buffer.from(html, 'utf8');
  }

  const headersHtml = dataset.columns
    .map((c) => `<th>${escapeHtml(c.label)}</th>`)
    .join('');

  const rowsHtml = dataset.rows
    .map(
      (row) =>
        `<tr>${dataset.columns
          .map((c) => `<td>${escapeHtml(formatCellDisplay(row[c.key]) || '—')}</td>`)
          .join('')}</tr>`,
    )
    .join('\n');

  const insightsHtml = dataset.insights.map((i) => `<li>${escapeHtml(i)}</li>`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(dataset.title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
  .container { max-width: 1120px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(15,23,42,0.06); }
  .hero { background: #${theme.primaryDark}; color: #fff; padding: 28px 32px; }
  .hero h1 { margin: 0 0 6px; font-size: 24px; }
  .hero p { margin: 0; color: #cbd5e1; font-size: 14px; }
  .section { padding: 24px 32px; border-bottom: 1px solid #e2e8f0; }
  .section h2 { margin: 0 0 10px; font-size: 15px; color: #${theme.primary}; text-transform: uppercase; letter-spacing: 0.04em; }
  .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
  .search { padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 16px; width: 280px; max-width: 100%; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th { background: #${theme.primary}; color: #fff; text-align: left; padding: 10px 12px; font-weight: 600; white-space: nowrap; }
  td { padding: 9px 12px; border-bottom: 1px solid #e2e8f0; }
  tr:nth-child(even) td { background: #f8fafc; }
  @media (max-width: 640px) {
    body { padding: 10px; }
    .hero, .section { padding: 18px 16px; }
    .hero h1 { font-size: 20px; }
    .toolbar { flex-direction: column; align-items: stretch; }
    .search { width: 100%; box-sizing: border-box; }
    table { font-size: 12.5px; }
  }
  @media print { .search { display: none; } body { padding: 0; background: #fff; } .container { box-shadow: none; border: none; } }
</style>
</head>
<body>
  <div class="container">
    <div class="hero">
      <h1>${escapeHtml(dataset.title)}</h1>
      <p>${escapeHtml(dataset.subtitle)} • ${escapeHtml(dataset.domainCategory)} • ${dataset.rows.length} records</p>
    </div>
    <div class="section">
      <h2>Executive Summary</h2>
      <p>${escapeHtml(dataset.summary)}</p>
      <ul>${insightsHtml}</ul>
    </div>
    <div class="section">
      <div class="toolbar">
        <h2>Structured Records</h2>
        <input class="search" type="search" placeholder="Filter table rows..." oninput="filterRows(this.value)" />
      </div>
      <div style="overflow-x:auto;">
        <table id="dataTable">
          <thead><tr>${headersHtml}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  </div>
  <script>
    function filterRows(q) {
      const needle = q.toLowerCase();
      document.querySelectorAll('#dataTable tbody tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(needle) ? '' : 'none';
      });
    }
  </script>
</body>
</html>`;

  return Buffer.from(html, 'utf8');
}

export interface ConvertedFile {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  previewText?: string;
  cached?: boolean;
}

const conversionCache = new Map<string, ConvertedFile>();
const MAX_CACHE_SIZE = 60;

function computeConversionCacheKey(
  dataset: StructuredDataset,
  format: OutputFormat,
  options?: ConversionOptions,
): string {
  const hash = crypto.createHash('sha256');
  hash.update(
    JSON.stringify({
      title: dataset.title,
      subtitle: dataset.subtitle,
      summary: dataset.summary,
      rawTextPreview: dataset.rawTextPreview || '',
      exactBlocks: dataset.exactBlocks || [],
      contentKind: dataset.contentKind || '',
      columns: dataset.columns,
      rows: dataset.rows,
      insights: dataset.insights,
      blueprint: dataset.blueprint,
      format,
      options: options || {},
    }),
  );
  return hash.digest('hex');
}

export async function convertDataset(
  dataset: StructuredDataset,
  format: OutputFormat,
  options?: ConversionOptions,
): Promise<ConvertedFile> {
  const cacheKey = computeConversionCacheKey(dataset, format, options);
  const hit = conversionCache.get(cacheKey);
  if (hit) {
    // Refresh LRU order
    conversionCache.delete(cacheKey);
    conversionCache.set(cacheKey, hit);
    return { ...hit, cached: true };
  }

  const baseName = sanitizeFilename(dataset.title);
  let result: ConvertedFile;

  switch (format) {
    case 'xlsx':
      result = {
        buffer: await generateExcel(dataset, options),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${baseName}.xlsx`,
      };
      break;
    case 'docx':
      result = {
        buffer: await generateDocx(dataset, options),
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        filename: `${baseName}.docx`,
      };
      break;
    case 'pptx':
      result = {
        buffer: await generatePptx(dataset, options),
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        filename: `${baseName}.pptx`,
      };
      break;
    case 'pdf':
      result = {
        buffer: await generatePdf(dataset, options),
        mimeType: 'application/pdf',
        filename: `${baseName}.pdf`,
      };
      break;
    case 'csv': {
      const buffer = generateCsv(dataset);
      result = {
        buffer,
        mimeType: 'text/csv; charset=utf-8',
        filename: `${baseName}.csv`,
        previewText: buffer.toString('utf8'),
      };
      break;
    }
    case 'json': {
      const buffer = generateJson(dataset, options);
      result = {
        buffer,
        mimeType: 'application/json; charset=utf-8',
        filename: `${baseName}.json`,
        previewText: buffer.toString('utf8'),
      };
      break;
    }
    case 'sql': {
      const buffer = generateSql(dataset, options);
      result = {
        buffer,
        mimeType: 'application/sql; charset=utf-8',
        filename: `${baseName}.sql`,
        previewText: buffer.toString('utf8'),
      };
      break;
    }
    case 'md': {
      const buffer = generateMarkdown(dataset, options);
      result = {
        buffer,
        mimeType: 'text/markdown; charset=utf-8',
        filename: `${baseName}.md`,
        previewText: buffer.toString('utf8'),
      };
      break;
    }
    case 'html': {
      const buffer = generateHtml(dataset, options);
      result = {
        buffer,
        mimeType: 'text/html; charset=utf-8',
        filename: `${baseName}.html`,
        previewText: buffer.toString('utf8'),
      };
      break;
    }
  }

  if (conversionCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = conversionCache.keys().next().value;
    if (oldestKey) conversionCache.delete(oldestKey);
  }
  conversionCache.set(cacheKey, result);
  return { ...result, cached: false };
}

export async function convertMultipleToZip(
  dataset: StructuredDataset,
  formats: OutputFormat[],
  options?: ConversionOptions,
): Promise<ConvertedFile> {
  const baseName = sanitizeFilename(dataset.title);
  const files = await Promise.all(formats.map((fmt) => convertDataset(dataset, fmt, options)));

  return new Promise((resolve, reject) => {
    const archive = archiver('zip', { zlib: { level: 9 } });
    const chunks: Buffer[] = [];
    archive.on('data', (c: Buffer) => chunks.push(c));
    archive.on('end', () =>
      resolve({
        buffer: Buffer.concat(chunks),
        mimeType: 'application/zip',
        filename: `${baseName}_bundle.zip`,
      }),
    );
    archive.on('error', reject);

    for (const file of files) {
      archive.append(file.buffer, { name: file.filename });
    }
    archive.finalize();
  });
}
