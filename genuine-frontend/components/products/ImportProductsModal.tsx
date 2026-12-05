'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Papa from 'papaparse';
import { Download, FileUp, Loader2, X } from 'lucide-react';
import { productsAPI } from '@/lib/api/products';
import type { ProductInput } from '@/lib/api/products';
import { getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';

const TEMPLATE =
  'name,sku,barcode,buyingPrice,sellingPrice,wholesalePrice,category,unit,minimumStock,reorderLevel,description\n' +
  'Coca Cola 500ml,CC500,6001234567890,800,1000,950,BEVERAGES,PCS,5,10,Carbonated soft drink\n';

type Row = Record<string, string>;

function num(v: string | undefined, fallback = 0) {
  const n = Number(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

export function ImportProductsModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ total: number; successful: number; failed: number; details: Array<{ sku: string; success: boolean; productId?: string; error?: string }> } | null>(null);
  const [parseError, setParseError] = useState('');

  if (!open) return null;

  const reset = () => { setRows([]); setFileName(''); setResult(null); setParseError(''); };

  const onFile = (file: File) => {
    reset();
    setFileName(file.name);
    Papa.parse<Row>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase(),
      complete: (res) => {
        if (!res.meta.fields?.length) { setParseError('No columns found in the CSV file.'); return; }
        setRows(res.data.filter((r) => Object.values(r).some((v) => String(v ?? '').trim())));
      },
      error: () => setParseError('Could not read this CSV file.'),
    });
  };

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'products-import-template.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const [categories, units] = await Promise.all([productsAPI.categories(), productsAPI.units()]);
      const catByName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
      const unitByName = new Map(units.flatMap((u) => [[u.name, u.id], [u.symbol ?? '', u.id]] as Array<[string, string]>).map(([k, v]) => [k.trim().toLowerCase(), v] as [string, string]));
      const products: ProductInput[] = [];
      const skipped: string[] = [];
      for (const r of rows) {
        const name = (r.name ?? '').trim();
        const sku = (r.sku ?? '').trim();
        const categoryId = catByName.get((r.category ?? '').trim().toLowerCase());
        const unitId = unitByName.get((r.unit ?? '').trim().toLowerCase());
        if (!name || !sku || !categoryId || !unitId) {
          skipped.push(`${sku || name || '?'} (missing name/sku/category/unit)`);
          continue;
        }
        const g = (k: string) => r[k] ?? r[k.toLowerCase()] ?? '';
        products.push({
          sku, name,
          barcode: g('barcode').trim() || undefined,
          description: g('description').trim() || undefined,
          categoryId,
          buyingPrice: num(g('buyingPrice')),
          sellingPrice: num(g('sellingPrice'), num(g('buyingPrice'))),
          wholesalePrice: g('wholesalePrice').trim() ? num(g('wholesalePrice')) : undefined,
          defaultUnitId: unitId,
          productUnits: [{ unitId, conversionFactor: 1, isDefault: true }],
          // Blank thresholds use the system defaults instead of becoming 0.
          ...(String(r.minimumstock ?? r.minimum_stock ?? '').trim() && { minimumStock: Math.trunc(num(r.minimumstock ?? r.minimum_stock)) }),
          ...(String(r.reorderlevel ?? r.reorder_level ?? '').trim() && { reorderLevel: Math.trunc(num(r.reorderlevel ?? r.reorder_level)) }),
          requiresExpiry: false,
        });
      }
      if (!products.length) {
        notify.error(`Nothing to import. ${skipped.slice(0, 3).join('; ') || 'Check the CSV columns and try again.'}`);
        return;
      }
      const imported = await productsAPI.bulkImport(products);
      // Rows skipped before sending (unknown category/unit, missing name/SKU) count as failed too.
      const res = {
        ...imported,
        total: imported.total + skipped.length,
        failed: imported.failed + skipped.length,
        details: [...imported.details, ...skipped.map((label) => ({ sku: label.replace(/ \(.*$/, ''), success: false, error: 'Missing name, SKU, or a category/unit that exists in this workspace' }))],
      };
      setResult(res);
      if (res.failed) notify.warning(`Import finished: ${res.successful}/${res.total} created, ${res.failed} failed.`);
      else notify.success(`Import finished: ${res.successful} products created.`);
      if (res.successful > 0) onDone();
    } catch (e) {
      notify.error(getApiError(e, 'Could not import products.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="w-full max-w-2xl rounded-2xl border border-[#e6e9e1] bg-white p-6 shadow-xl dark:border-white/10 dark:bg-[#161a15]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#20231f] dark:text-white">Import products from CSV</h2>
            <p className="mt-1 text-sm text-[#687064] dark:text-white/55">Upload a CSV with columns: name, sku, buyingPrice, sellingPrice, category, unit (names must match your catalogs).</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-[#687064] hover:bg-black/5 dark:hover:bg-white/10" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-2 rounded-xl border border-[#dfe5d3] px-3 py-2 text-sm font-semibold text-[#46523a] hover:bg-[#f4f8e7] dark:border-white/10 dark:text-white/70">
            <Download size={15} /> Download template
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-[#ff7600] px-3 py-2 text-sm font-bold text-white hover:bg-[#e96d00]">
            <FileUp size={15} /> {fileName || 'Choose CSV file'}
          </button>
          {rows.length > 0 && !result && <span className="text-sm font-semibold text-[#46523a] dark:text-white/70">{rows.length} rows ready</span>}
        </div>
        {parseError && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{parseError}</p>}

        {result && (
          <div className="mt-4 max-h-56 overflow-auto rounded-xl border border-[#e6e9e1] dark:border-white/10">
            <table className="w-full text-sm">
              <thead className="bg-[#f4f8e7] dark:bg-white/5"><tr><th className="px-3 py-2 text-left">SKU</th><th className="px-3 py-2 text-left">Status</th><th className="px-3 py-2 text-left">Detail</th></tr></thead>
              <tbody>
                {result.details.map((d, i) => (
                  <tr key={i} className="border-t border-[#eef1e6] dark:border-white/5">
                    <td className="px-3 py-1.5 font-mono text-xs">{d.sku}</td>
                    <td className={`px-3 py-1.5 font-semibold ${d.success ? 'text-emerald-600' : 'text-red-600'}`}>{d.success ? 'Created' : 'Failed'}</td>
                    <td className="px-3 py-1.5 text-xs text-[#687064] dark:text-white/55">{d.error ?? (d.success ? 'Ready to stock' : '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-[#dfe5d3] px-4 py-2 text-sm font-semibold text-[#46523a] dark:border-white/10 dark:text-white/70">{result ? 'Close' : 'Cancel'}</button>
          {!result && (
            <button type="button" onClick={submit} disabled={busy || !rows.length} className="inline-flex items-center gap-2 rounded-xl bg-[#173d31] px-4 py-2 text-sm font-bold text-white hover:bg-[#1d4a3b] disabled:opacity-50">
              {busy && <Loader2 size={15} className="animate-spin" />} Import {rows.length || ''} products
            </button>
          )}
        </div>
      </div>
    </div>, document.body) : null)
  );
}
