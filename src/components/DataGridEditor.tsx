import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Cpu,
  Info,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CellValue, ColumnType, StructuredDataset } from '../../shared/types';

interface DataGridEditorProps {
  dataset: StructuredDataset;
  onUpdateDataset: (next: StructuredDataset) => void;
  onAskAiToFix: (prompt: string) => void;
}

export function DataGridEditor({
  dataset,
  onUpdateDataset,
  onAskAiToFix,
}: DataGridEditorProps) {
  const [activeTab, setActiveTab] = useState<'grid' | 'insights' | 'trace'>('grid');
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [newColName, setNewColName] = useState('');
  const [addingCol, setAddingCol] = useState(false);

  const handleCellChange = (rowIndex: number, colKey: string, value: string) => {
    const nextRows = dataset.rows.map((r, idx) =>
      idx === rowIndex ? { ...r, [colKey]: value } : r,
    );
    onUpdateDataset({ ...dataset, rows: nextRows });
  };

  const handleAddRow = () => {
    const blank: Record<string, CellValue> = {};
    dataset.columns.forEach((c) => {
      blank[c.key] = '';
    });
    onUpdateDataset({ ...dataset, rows: [...dataset.rows, blank] });
  };

  const handleDeleteRow = (rowIndex: number) => {
    onUpdateDataset({
      ...dataset,
      rows: dataset.rows.filter((_, idx) => idx !== rowIndex),
    });
  };

  const handleAddColumn = () => {
    const label = newColName.trim();
    if (!label) return;
    const baseKey = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'field';
    const key = dataset.columns.some((c) => c.key === baseKey)
      ? `${baseKey}_${dataset.columns.length + 1}`
      : baseKey;
    const nextCols = [...dataset.columns, { key, label, type: 'text' as ColumnType }];
    const nextRows = dataset.rows.map((r) => ({ ...r, [key]: '' }));
    onUpdateDataset({ ...dataset, columns: nextCols, rows: nextRows });
    setNewColName('');
    setAddingCol(false);
  };

  const handleSort = (colKey: string) => {
    const nextDir = sortCol === colKey && sortDir === 'asc' ? 'desc' : 'asc';
    setSortCol(colKey);
    setSortDir(nextDir);
    const dir = nextDir === 'desc' ? -1 : 1;
    const sorted = [...dataset.rows].sort((a, b) => {
      const va = a[colKey];
      const vb = b[colKey];
      const na = Number(String(va ?? '').replace(/[$€£¥₹,%\s]/g, ''));
      const nb = Number(String(vb ?? '').replace(/[$€£¥₹,%\s]/g, ''));
      if (String(va ?? '').trim() !== '' && String(vb ?? '').trim() !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
        return (na - nb) * dir;
      }
      return String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true }) * dir;
    });
    onUpdateDataset({ ...dataset, rows: sorted });
  };

  const filteredIndexedRows = dataset.rows
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => {
      if (!search.trim()) return true;
      const needle = search.toLowerCase();
      return dataset.columns.some((c) =>
        String(row[c.key] ?? '')
          .toLowerCase()
          .includes(needle),
      );
    });

  const warnings = dataset.dataQualityNotes.filter((n) => n.severity !== 'info');

  return (
    <section className="rounded-2xl pixie-glass-card overflow-hidden">
      {/* Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50/70 px-3.5 py-3 sm:px-5">
        <div className="pixie-no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('grid')}
            className={`shrink-0 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'grid' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Grid ({dataset.rows.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('insights')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'insights' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Insights &amp; Audit
            {warnings.length > 0 && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-bold text-amber-800">
                {warnings.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('trace')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'trace' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            AI Brain Trace
          </button>
        </div>

        {activeTab === 'grid' && (
          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial min-w-[140px]">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter rows..."
                className="w-full sm:w-44 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Row
            </button>
            <button
              type="button"
              onClick={() => setAddingCol((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Column
            </button>
          </div>
        )}
      </div>

      {/* Add column inline drawer */}
      {addingCol && activeTab === 'grid' && (
        <div className="flex items-center gap-2 border-b border-indigo-100 bg-indigo-50/50 px-5 py-2.5">
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="New column name (e.g. Remarks)"
            className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            onKeyDown={(e) => e.key === 'Enter' && handleAddColumn()}
          />
          <button
            type="button"
            onClick={handleAddColumn}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Add Field
          </button>
          <button
            type="button"
            onClick={() => setAddingCol(false)}
            className="rounded-lg px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-200/60"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Warning banner if any missing cells / issues */}
      {activeTab === 'grid' && warnings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/80 px-5 py-2.5 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>{warnings[0].message}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              onAskAiToFix(
                `Fix this data quality issue: ${warnings[0].message}. ${warnings[0].suggestedFix || 'Fill missing values appropriately.'}`,
              )
            }
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
          >
            <Sparkles className="h-3 w-3" />
            Ask AI to Fix
          </button>
        </div>
      )}

      {/* Content */}
      {activeTab === 'grid' && (
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
              <tr>
                <th className="w-10 border-b border-slate-200 px-3 py-2.5 text-center font-mono text-[11px] text-slate-400">
                  #
                </th>
                {dataset.columns.map((col) => (
                  <th
                    key={col.key}
                    className="min-w-[130px] border-b border-l border-slate-200 px-3 py-2 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className="flex w-full items-center justify-between gap-1 text-left hover:text-indigo-600"
                    >
                      <span className="truncate">{col.label}</span>
                      <ArrowUpDown className="h-3 w-3 shrink-0 text-slate-400" />
                    </button>
                    <span className="mt-0.5 inline-block rounded bg-white px-1.5 py-0.2 font-mono text-[9px] uppercase text-slate-500 border border-slate-200">
                      {col.type}
                    </span>
                  </th>
                ))}
                <th className="w-10 border-b border-l border-slate-200 px-2 py-2 text-center" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredIndexedRows.map(({ row, idx }) => (
                <tr key={idx} className="group hover:bg-indigo-50/30">
                  <td className="px-3 py-1.5 text-center font-mono text-[11px] text-slate-400">
                    {idx + 1}
                  </td>
                  {dataset.columns.map((col) => {
                    const val = row[col.key];
                    const display = val === null || val === undefined ? '' : String(val);
                    const isMissing = display.trim() === '';
                    return (
                      <td
                        key={col.key}
                        className={`border-l border-slate-100 p-0 ${isMissing ? 'bg-amber-50/50' : ''}`}
                      >
                        <input
                          type="text"
                          value={display}
                          placeholder="—"
                          onChange={(e) => handleCellChange(idx, col.key, e.target.value)}
                          className={`w-full bg-transparent px-3 py-2 text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-500 ${
                            col.type === 'number' || col.type === 'currency' || col.type === 'percentage'
                              ? 'font-mono'
                              : ''
                          }`}
                        />
                      </td>
                    );
                  })}
                  <td className="border-l border-slate-100 px-2 text-center">
                    <button
                      type="button"
                      onClick={() => handleDeleteRow(idx)}
                      className="rounded p-1 text-slate-300 opacity-0 transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete row"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredIndexedRows.length === 0 && (
                <tr>
                  <td
                    colSpan={dataset.columns.length + 2}
                    className="py-10 text-center text-xs text-slate-400"
                  >
                    No matching rows found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'insights' && (
        <div className="grid gap-5 p-5 md:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              AI Analytical Insights
            </h3>
            <ul className="space-y-2">
              {dataset.insights.map((ins, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-700"
                >
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
                  <span>{ins}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Data Quality Audit
            </h3>
            <ul className="space-y-2">
              {dataset.dataQualityNotes.map((note) => (
                <li
                  key={note.id}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs ${
                    note.severity === 'warning' || note.severity === 'error'
                      ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                      : 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {note.severity === 'info' ? (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <span>{note.message}</span>
                  </div>
                  {note.suggestedFix && (
                    <button
                      type="button"
                      onClick={() => onAskAiToFix(`${note.message} ${note.suggestedFix}`)}
                      className="shrink-0 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 shadow-2xs hover:bg-indigo-600 hover:text-white"
                    >
                      Fix
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {activeTab === 'trace' && (
        <div className="space-y-3 p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Cpu className="h-3.5 w-3.5 text-indigo-600" />
            Pixie AI Processing Pipeline
          </div>
          <div className="space-y-2.5">
            {dataset.brainTrace.map((step, i) => (
              <div
                key={step.id}
                className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Step {i + 1}: {step.step}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{step.timestamp}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">{step.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
