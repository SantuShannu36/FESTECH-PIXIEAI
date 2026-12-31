export type OutputFormat =
  | 'xlsx'
  | 'docx'
  | 'pptx'
  | 'pdf'
  | 'csv'
  | 'json'
  | 'md'
  | 'sql'
  | 'html';

export type ColumnType =
  | 'text'
  | 'number'
  | 'currency'
  | 'percentage'
  | 'date'
  | 'email'
  | 'phone'
  | 'status'
  | 'id';

export interface DataColumn {
  key: string;
  label: string;
  type: ColumnType;
  description?: string;
}

export type CellValue = string | number | boolean | null;

export interface DataQualityNote {
  id: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  rowIndex?: number;
  columnKey?: string;
  suggestedFix?: string;
}

export interface FormatRecommendation {
  format: OutputFormat;
  name: string;
  extension: string;
  score: number;
  badge: string;
  reason: string;
  layoutPreview: string;
  category: 'Office Suite' | 'Document' | 'Data & Dev';
}

export interface BrainStep {
  id: string;
  step: string;
  detail: string;
  status: 'done' | 'active' | 'pending';
  timestamp: string;
}

export type AIModelTier = 'auto' | 'fast' | 'balanced' | 'deep';

export type ContentKind = 'table' | 'document' | 'notes' | 'mixed';

export type WorkspaceOutputMode =
  | 'exact'
  | 'table'
  | 'document'
  | 'notes'
  | 'slides'
  | 'json'
  | 'poster';

export interface ExactBlock {
  text: string;
  size: number; // font size in pt (8..40)
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: 'left' | 'center' | 'right';
  spaceAfter?: number; // pt spacing after block (0..28)
}

export interface ExactFormatStyle {
  fontFamily?: 'sans' | 'arial' | 'serif' | 'mono';
  sizeScale?: number; // 0.75..1.5
  lineSpacing?: number; // 1.0..2.0
  margin?: 'narrow' | 'normal' | 'wide';
}

export type ExtractionEngine =
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-neon'
  | 'local-ocr'
  | 'structured-parser';

export interface GroupBreakdownItem {
  name: string;
  count: number;
  avg?: number;
  sum?: number;
}

export interface GroupBreakdown {
  groupColumnKey: string;
  groupColumnLabel: string;
  metricColumnKey?: string;
  metricColumnLabel?: string;
  groups: GroupBreakdownItem[];
}

export interface AIConversionBlueprint {
  executiveBrief: string;
  actionItems: string[];
  kpis: Array<{ label: string; value: string }>;
  breakdown?: GroupBreakdown;
  pptxHeadline?: string;
  chartTitle?: string;
}

export interface ConversionOptions {
  outputMode?: WorkspaceOutputMode;
  exactStyle?: ExactFormatStyle;
  includeSummary?: boolean;
  includeInsights?: boolean;
  includeFormulas?: boolean;
  includePivotBreakdown?: boolean;
  theme?: 'cobalt' | 'emerald' | 'slate' | 'midnight';
  orientation?: 'portrait' | 'landscape';
  tableName?: string;
  pageSize?: 'letter' | 'a4';
  customSlidesTitle?: string;
}

export interface StructuredDataset {
  id: string;
  title: string;
  subtitle: string;
  sourceType: 'image' | 'pdf' | 'excel' | 'csv' | 'docx' | 'json' | 'text';
  sourceFilename: string;
  domainCategory: string;
  summary: string;
  columns: DataColumn[];
  rows: Array<Record<string, CellValue>>;
  insights: string[];
  dataQualityNotes: DataQualityNote[];
  recommendedFormats: FormatRecommendation[];
  brainTrace: BrainStep[];
  blueprint?: AIConversionBlueprint;
  extractionEngine: ExtractionEngine;
  confidence: number;
  processingMs?: number;
  rawTextPreview?: string;
  exactBlocks?: ExactBlock[];
  contentKind?: ContentKind;
  interactionId?: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  actionsApplied?: string[];
  triggeredDownloads?: OutputFormat[];
  engineLabel?: string;
}

export interface BrainActionResult {
  reply: string;
  updatedDataset?: StructuredDataset;
  actionsApplied: string[];
  triggerDownloads: OutputFormat[];
  interactionId?: string;
  engineUsed: ExtractionEngine | 'local-brain';
}

export interface SamplePreset {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  kind: 'image' | 'text' | 'csv';
  previewUrl?: string;
  description: string;
}
