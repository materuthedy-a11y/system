'use client';

import { TableSkeletonRows } from '@/components/ui/Skeleton';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Download, FileUp, Loader2, Plus, RefreshCw, Truck } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { useAuthStore } from '@/store/authStore';
import { getApiError } from '@/lib/api';
import { useToastedError } from '@/components/ui/AppToaster';
import { ExportPreviewModal, type ExportPreview } from '@/components/reports/ExportPreviewModal';
import { suppliersAPI, type Supplier, type SupplierFilters } from '@/lib/api/suppliers';
import { ImportSuppliersModal } from '@/components/suppliers/ImportSuppliersModal';
import { money } from '@/components/sales/SalesPrimitives';
import { formatBusinessDate } from '@/lib/format/businessDate';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const field = 'min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/70 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white';

export default function SuppliersPage() {
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  const canView = permissions.includes('suppliers.view');
  const canCreate = permissions.includes('suppliers.create');
  const [rows, setRows] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [sortBy, setSortBy] = useState<SupplierFilters['sortBy']>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [error, setError] = useToastedError();
  const [preview, setPreview] = useState<ExportPreview | null>(null);
  const request = useRef(0);
  const limit = 20;
  const pages = Math.max(1, Math.ceil(total / limit));

  useEffect(() => { const timer = window.setTimeout(() => { setSearch(searchDraft.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [searchDraft]);
  const load = useCallback(async () => {
    const requestId = ++request.current;
    if (!canView) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const result = await suppliersAPI.list({ search, status: (status || undefined) as SupplierFilters['status'], paymentTerms: paymentTerms || undefined, sortBy, sortOrder, page, limit });
      if (requestId !== request.current) return;
      setRows(result.data); setTotal(result.total);
      if (result.page !== page) setPage(result.page);
    } catch (cause) { if (requestId === request.current) { setRows([]); setTotal(0); setError(getApiError(cause, 'Could not load suppliers.')); } }
    finally { if (requestId === request.current) setLoading(false); }
  }, [canView, search, status, paymentTerms, sortBy, sortOrder, page, setError]);
  useEffect(() => { void load(); }, [load]);

  const exportCsv = async () => {
    setExporting(true); setError('');
    try {
      const blob = await suppliersAPI.exportCsv({ search, status: (status || undefined) as SupplierFilters['status'], paymentTerms: paymentTerms || undefined, sortBy, sortOrder });
      setPreview({ blob, fileName: `suppliers-${new Date().toISOString().slice(0, 10)}.csv`, format: 'CSV' });
    } catch (cause) { setError(getApiError(cause, 'Could not export suppliers.')); }
    finally { setExporting(false); }
  };

  if (!canView) return <main className="mx-auto w-full max-w-7xl p-4 sm:p-6"><section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm text-blue-950 dark:border-blue-900 dark:bg-[var(--surface-1)] dark:text-blue-100"><h1 className="text-lg font-bold">Supplier access required</h1><p className="mt-1">Your account does not have permission to view suppliers in this workspace.</p></section></main>;

  return <main className="mx-auto w-full min-w-0 max-w-7xl p-4 sm:p-6">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">Operations</p><h1 className="ui-page-title mt-1">Suppliers</h1><p className="mt-1 text-sm text-[var(--text-3)] dark:text-white/60">Supplier accounts, purchase history and amounts payable.</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => void exportCsv()} disabled={exporting || loading} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--border-1)] bg-white px-4 text-sm font-semibold text-[var(--text-1)] hover:bg-[var(--surface-2)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80">{exporting ? <Loader2 size={15} className="animate-spin"/> : <Download size={15}/>}Export CSV</button>{canCreate ? <button type="button" onClick={() => setImportOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--border-1)] bg-white px-4 text-sm font-semibold text-[var(--text-1)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80"><FileUp size={15}/>Import CSV</button> : null}{canCreate ? <Link href="/dashboard/suppliers/new" className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7600]"><Plus size={16}/>New supplier</Link> : null}</div></div>
    <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Suppliers shown" value={rows.length}/><Metric title="Active on this page" value={rows.filter((row) => row.isActive).length}/><Metric title="Payables on this page" value={rows.reduce((sum, row) => sum + Math.max(0, row.outstandingBalance), 0)} money/><Metric title="Supplier credits on this page" value={rows.reduce((sum, row) => sum + row.creditBalance, 0)} money/></section>
    <section className="mb-4 rounded-xl border border-[#cde9d9] bg-emerald-50/65 p-4 dark:border-white/10 dark:bg-[var(--surface-1)]"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_1fr_1fr_1fr_auto]"><label className="text-xs font-semibold">Search<Input className={`${field} mt-1 block`} value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Name, code, email or phone" /></label><label className="text-xs font-semibold">Status<Select className={`${field} mt-1 block`} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="OVERDUE">Has outstanding balance</option></Select></label><label className="text-xs font-semibold">Payment terms<Select className={`${field} mt-1 block`} value={paymentTerms} onChange={(event) => { setPaymentTerms(event.target.value); setPage(1); }}><option value="">All terms</option>{['CASH','NET-7','NET-14','NET-30','NET-45','NET-60'].map((term) => <option key={term}>{term}</option>)}</Select></label><label className="text-xs font-semibold">Sort<Select className={`${field} mt-1 block`} value={sortBy} onChange={(event) => setSortBy(event.target.value as SupplierFilters['sortBy'])}><option value="createdAt">Newest</option><option value="name">Name</option><option value="outstanding">Outstanding balance</option><option value="lastPurchase">Last purchase</option></Select></label><button type="button" onClick={() => setSortOrder((value) => value === 'asc' ? 'desc' : 'asc')} className="mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm font-semibold dark:border-white/15 dark:bg-[var(--surface-0)]"><ArrowDownUp size={15}/>{sortOrder === 'asc' ? 'Ascending' : 'Descending'}</button></div></section>
    {error && !rows.length ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-1)] bg-white px-4 py-3 text-sm text-[var(--text-2)] dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-white/75"><span>Suppliers could not be loaded.</span><button type="button" onClick={() => void load()} className="rounded-md border border-[var(--border-2)] px-3 py-1.5 font-semibold">Retry</button></div> : null}
    <section className="overflow-hidden rounded-xl border border-[var(--border-1)] bg-white shadow-sm dark:border-white/10 dark:bg-[var(--surface-1)]" aria-busy={loading}>
      <div className="flex items-center justify-between border-b border-[var(--border-1)] px-4 py-3 dark:border-white/10"><div className="flex items-center gap-2"><Truck size={17} className="text-emerald-700 dark:text-emerald-300"/><h2 className="text-sm font-bold text-[var(--text-1)] dark:text-white">Supplier directory</h2></div><button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh suppliers" className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border-1)] px-2.5 text-xs font-semibold disabled:opacity-50 dark:border-white/15"><RefreshCw size={13} className={loading ? 'animate-spin' : ''}/>Refresh</button></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[940px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--text-2)] dark:bg-[var(--surface-0)] dark:text-white/60"><tr>{['Supplier','Phone / email','Payment terms','Last purchase','Payable / credit','Credit limit','Status'].map((label) => <th key={label} scope="col" className="px-4 py-3 font-bold">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
        {loading && !rows.length ? <TableSkeletonRows columns={7} label="Loading suppliers" /> : null}
        {!loading && !error && !rows.length ? <tr><td colSpan={7} className="px-4 py-8"><EmptyState compact title={search || status || paymentTerms ? 'No suppliers match these filters.' : 'No suppliers yet.'} description={!(search || status || paymentTerms) && canCreate && !total ? 'Add a supplier to track purchase orders, payments and payables.' : 'Try changing your search or filters.'} action={canCreate && !total && !(search || status || paymentTerms) ? <Link href="/dashboard/suppliers/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600]"><Plus size={16}/>Add your first supplier</Link> : undefined}/></td></tr> : null}
        {rows.map((supplier) => <tr key={supplier.id} className="transition hover:bg-emerald-50/45 dark:hover:bg-emerald-950/15"><td className="px-4 py-3"><Link className="font-semibold text-[var(--text-1)] underline-offset-2 hover:underline dark:text-emerald-200" href={`/dashboard/suppliers/${supplier.id}`}>{supplier.name}</Link><div className="mt-0.5 text-xs text-[var(--text-3)] dark:text-white/50">{supplier.supplierCode}</div></td><td className="px-4 py-3"><div>{supplier.phone}</div><div className="max-w-56 truncate text-xs text-[var(--text-3)] dark:text-white/50" title={supplier.email}>{supplier.email}</div></td><td className="px-4 py-3 text-xs">{supplier.paymentTerms}</td><td className="whitespace-nowrap px-4 py-3 text-xs">{supplier.lastPurchaseDate ? formatBusinessDate(supplier.lastPurchaseDate) : 'No purchases yet'}</td><td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{supplier.outstandingBalance < 0 ? <span className="text-emerald-700 dark:text-emerald-300">Credit TZS {money(supplier.creditBalance)}</span> : `TZS ${money(supplier.outstandingBalance)}`}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">TZS {money(supplier.creditLimit)}</td><td className="px-4 py-3"><span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-bold ${supplier.isActive ? 'bg-emerald-700 text-white' : 'bg-slate-600 text-white'}`}>{supplier.isActive ? 'ACTIVE' : 'INACTIVE'}</span></td></tr>)}
      </tbody></table></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-1)] px-4 py-3 text-xs dark:border-white/10"><span className="text-[var(--text-3)] dark:text-white/55">{total ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} of ${total}` : '0 suppliers'}</span><div className="flex items-center gap-2"><button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-1)] px-2.5 font-semibold disabled:opacity-40 dark:border-white/15"><ChevronLeft size={15}/>Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-1)] px-2.5 font-semibold disabled:opacity-40 dark:border-white/15">Next<ChevronRight size={15}/></button></div></div>
    </section>
    <ImportSuppliersModal open={importOpen} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); void load(); }} />
    <ExportPreviewModal preview={preview} title="Suppliers · CSV" onClose={() => setPreview(null)} />
  </main>;
}

function Metric({ title, value, money: asMoney = false }: { title: string; value: number; money?: boolean }) {
  return <article className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-950 dark:bg-[var(--surface-1)]"><p className="text-xs font-semibold text-[var(--text-3)] dark:text-white/55">{title}</p><p className="mt-2 truncate text-lg font-bold tabular-nums text-[var(--text-1)] dark:text-white"><AnimatedNumber value={value} format={(number) => asMoney ? `TZS ${money(number)}` : Math.round(number).toLocaleString()}/></p></article>;
}
