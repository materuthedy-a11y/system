'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Papa from 'papaparse';
import { Download, ExternalLink, FileText, Loader2, X } from 'lucide-react';
import { useScrollLock } from '@/components/ui/useScrollLock';

export type ExportPreview = {
  /** The file the user will download (exactly what was previewed). */
  blob: Blob;
  fileName: string;
  format: 'PDF' | 'EXCEL' | 'CSV' | 'JSON';
  /**
   * The same report as CSV, shown when the file itself cannot be drawn: always for Excel, and
   * for PDF on browsers without a built-in PDF viewer (most phones).
   */
  displayBlob?: Blob;
};

const MAX_ROWS = 300;
const MAX_TEXT = 200_000;

/** Look at an export before saving it: PDF in a viewer, CSV/Excel as a table, JSON as text. */
export function ExportPreviewModal({
  preview,
  title,
  onClose,
}: {
  preview: ExportPreview | null;
  title: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState<string | null>(null);
  const open = Boolean(preview);
  useScrollLock(open, dialogRef);

  const canShowPdf = typeof navigator !== 'undefined' && navigator.pdfViewerEnabled !== false;
  const pdfUrl = useMemo(
    () => (preview?.format === 'PDF' ? URL.createObjectURL(preview.blob) : null),
    [preview],
  );
  const pdfInline = Boolean(pdfUrl && canShowPdf);
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  useEffect(() => {
    setText(null);
    if (!preview || (preview.format === 'PDF' && canShowPdf)) return;
    if (preview.format === 'PDF' && !preview.displayBlob) return;
    let active = true;
    void (preview.format === 'PDF' ? preview.displayBlob! : preview.displayBlob ?? preview.blob).text().then((value) => { if (active) setText(value); });
    return () => { active = false; };
  }, [preview, canShowPdf]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const rows = useMemo(() => {
    if (text === null || !preview || preview.format === 'JSON') return null;
    return Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: false }).data;
  }, [text, preview]);

  if (!preview || typeof document === 'undefined') return null;

  const download = () => {
    const url = URL.createObjectURL(preview.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = preview.fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const formatLabel = preview.format === 'EXCEL' ? 'Excel' : preview.format;

  return createPortal(
    <div
      className="ui-modal-backdrop fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-preview-title"
        className="flex h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-1)] bg-white shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)]"
      >
        <div className="h-1 shrink-0 bg-gradient-to-r from-[#ff7600] via-[#f5b041] to-[#ff7600]" aria-hidden="true" />
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-1)] px-4 py-3 dark:border-white/10">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-3)]">Preview · {formatLabel}</p>
            <h2 id="export-preview-title" className="truncate text-base font-semibold text-[var(--text-1)]">{title}</h2>
            <p className="truncate text-xs text-[var(--text-3)]">{preview.fileName}</p>
          </div>
          <div className="flex items-center gap-2">
            {pdfUrl ? (
              <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-1)] px-3 text-xs font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10">
                <ExternalLink size={14} /> Open in new tab
              </a>
            ) : null}
            <button type="button" onClick={download} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#ff7600] px-3 text-xs font-semibold text-white hover:bg-[#e56a00]">
              <Download size={14} /> Download {formatLabel}
            </button>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preview" className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border-1)] text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10">
              <X size={16} />
            </button>
          </div>
        </header>
        {preview.format === 'PDF' && !pdfInline ? (
          <p className="shrink-0 border-b border-[var(--border-1)] bg-[var(--surface-2)] px-4 py-2 text-xs text-[var(--text-2)] dark:border-white/10">
            This browser cannot show PDFs inside the page, so the same content is shown below. Use “Open in new tab” or download for the exact PDF.
          </p>
        ) : null}
        {preview.format === 'EXCEL' ? (
          <p className="shrink-0 border-b border-[var(--border-1)] bg-[var(--surface-2)] px-4 py-2 text-xs text-[var(--text-2)] dark:border-white/10">
            Showing the same data the Excel file contains. Download to open it in Excel.
          </p>
        ) : null}
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-[var(--surface-2)] dark:bg-black/20">
          {pdfInline ? (
            <iframe src={pdfUrl ?? undefined} title={`${title} PDF preview`} className="h-full w-full border-0 bg-white" />
          ) : text === null ? (
            <div className="grid h-full place-items-center text-sm text-[var(--text-3)]" role="status">
              <span className="inline-flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Preparing preview…</span>
            </div>
          ) : preview.format === 'JSON' ? (
            <pre className="whitespace-pre-wrap break-words p-4 text-xs leading-5 text-[var(--text-1)]">
              {text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (preview shortened — download for the full file)` : text}
            </pre>
          ) : rows && rows.length ? (
            <PreviewTable rows={rows} documentStyle={preview.format === 'PDF'} />
          ) : (
            <div className="grid h-full place-items-center text-sm text-[var(--text-3)]">
              <span className="inline-flex items-center gap-2"><FileText size={16} /> This export has no rows.</span>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Our CSV exports are sections: a title line, a header line, then rows, separated by a blank line. */
function PreviewTable({ rows, documentStyle = false }: { rows: string[][]; documentStyle?: boolean }) {
  const sections: Array<{ title: string; header: string[]; body: string[][] }> = [];
  let current: { title: string; header: string[]; body: string[][] } | null = null;
  for (const row of rows) {
    const cells = row;
    const empty = cells.every((cell) => !String(cell ?? '').trim());
    if (empty) { current = null; continue; }
    if (!current) { current = { title: cells.length === 1 ? cells[0] : '', header: [], body: [] }; sections.push(current); if (cells.length === 1) continue; }
    if (!current.header.length) current.header = cells;
    else current.body.push(cells);
  }
  let shown = 0;
  return (
    // PDF stand-in uses the PDF house style: Times New Roman 12pt, 1.5 line spacing.
    <div className={`space-y-5 p-3 sm:p-4 ${documentStyle ? "font-['Times_New_Roman',Times,serif] text-[12pt] leading-[1.5]" : ''}`}>
      {sections.map((section, index) => {
        if (shown >= MAX_ROWS) return null;
        const body = section.body.slice(0, MAX_ROWS - shown);
        shown += body.length;
        return (
          <section key={`${section.title}-${index}`} className="overflow-hidden rounded-xl border border-[var(--border-1)] bg-white dark:border-white/10 dark:bg-[var(--surface-0)]">
            {section.title ? <h3 className="border-b border-[var(--border-1)] px-3 py-2 text-sm font-semibold text-[var(--text-1)] dark:border-white/10">{section.title}</h3> : null}
            <div className="overflow-x-auto">
              <table className={`min-w-full text-left ${documentStyle ? '' : 'text-xs'}`}>
                <thead className="bg-[var(--surface-2)] text-[var(--text-2)] dark:bg-white/[0.04]">
                  <tr>{section.header.map((cell, cellIndex) => <th key={cellIndex} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">{cell}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.06]">
                  {body.map((row, rowIndex) => (
                    <tr key={rowIndex}>{section.header.map((_, cellIndex) => <td key={cellIndex} className="px-3 py-1.5 align-top text-[var(--text-1)]">{row[cellIndex] ?? ''}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {shown >= MAX_ROWS ? <p className="text-center text-xs text-[var(--text-3)]">Preview shows the first {MAX_ROWS} rows. Download for the full file.</p> : null}
    </div>
  );
}
