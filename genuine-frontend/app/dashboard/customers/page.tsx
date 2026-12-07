'use client';

import { TableSkeletonRows } from '@/components/ui/Skeleton';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Download, FileUp, Loader2, Plus, UsersRound } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { useAuthStore } from '@/store/authStore';
import { getApiError } from '@/lib/api';
import { useToastedError } from '@/components/ui/AppToaster';
import { ExportPreviewModal, type ExportPreview } from '@/components/reports/ExportPreviewModal';
import { customersAPI, type Customer, type CustomerFilters, type CustomerStatus, type CustomerType } from '@/lib/api/customers';
import { CustomerAvatar } from '@/components/customers/CustomerPhoto';
import { ImportCustomersModal } from '@/components/customers/ImportCustomersModal';
import { formatBusinessDate } from '@/lib/format/businessDate';
import { money } from '@/components/sales/SalesPrimitives';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const input = 'min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/70 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white';
const statusClass: Record<CustomerStatus, string> = {
  ACTIVE: 'bg-emerald-600 text-white', SUSPENDED: 'bg-amber-400 text-amber-950',
  BLACKLISTED: 'bg-rose-600 text-white', ARCHIVED: 'bg-slate-600 text-white',
};

export default function CustomersPage() {
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  const canView = permissions.includes('customers.view');
  const canCreate = permissions.includes('customers.create');
  const [rows, setRows] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [customerType, setCustomerType] = useState('');
  const [sortBy, setSortBy] = useState<CustomerFilters['sortBy']>('createdAt');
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
      const result = await customersAPI.list({ search, status: (status || undefined) as CustomerFilters['status'], customerType: (customerType || undefined) as CustomerType | undefined, sortBy, sortOrder, page, limit });
      if (requestId !== request.current) return;
      setRows(result.data); setTotal(result.total);
      if (result.page !== page) setPage(result.page);
    } catch (cause) { if (requestId === request.current) { setRows([]); setTotal(0); setError(getApiError(cause, 'Could not load customers.')); } }
    finally { if (requestId === request.current) setLoading(false); }
  }, [canView, search, status, customerType, sortBy, sortOrder, page, setError]);
  useEffect(() => { void load(); }, [load]);

  const exportCsv = async () => {
    setExporting(true); setError('');
    try {
      const blob = await customersAPI.exportCsv({ search, status: (status || undefined) as CustomerFilters['status'], customerType: (customerType || undefined) as CustomerType | undefined, sortBy, sortOrder });
      setPreview({ blob, fileName: `customers-${new Date().toISOString().slice(0, 10)}.csv`, format: 'CSV' });
    } catch (cause) { setError(getApiError(cause, 'Could not export customers.')); }
    finally { setExporting(false); }
  };

  if (!canView) return <div className="mx-auto w-full max-w-7xl p-4 sm:p-6"><section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm text-blue-950 dark:border-blue-900 dark:bg-[var(--surface-1)] dark:text-blue-100"><h1 className="text-lg font-bold">Customer access required</h1><p className="mt-1">Your account does not have permission to view customers in this workspace.</p></section></div>;

  return <div className="mx-auto w-full max-w-7xl p-4 sm:p-6">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">Operations</p><h1 className="ui-page-title mt-1">Customers</h1><p className="mt-1 text-sm text-[var(--text-3)] dark:text-white/60">Customer records, credit position and account history.</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => void exportCsv()} disabled={exporting || loading} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--border-1)] bg-white px-4 text-sm font-semibold text-[var(--text-1)] hover:bg-[var(--surface-2)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80">{exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}Export CSV</button>{canCreate ? <button type="button" onClick={() => setImportOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--border-1)] bg-white px-4 text-sm font-semibold text-[var(--text-1)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80"><FileUp size={15} />Import CSV</button> : null}{canCreate ? <Link href="/dashboard/customers/new" className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7600]"><Plus size={16} />New customer</Link> : null}</div></div>
    <section className="mb-4 grid gap-3 sm:grid-cols-3"><Metric title="Matching customers" value={total} format={(value) => Math.round(value).toLocaleString()} tone="mint"/><Metric title="Active on this page" value={rows.filter((row) => row.status === 'ACTIVE').length} format={(value) => Math.round(value).toLocaleString()} tone="blue"/><Metric title="Outstanding on this page" value={rows.reduce((sum, row) => sum + row.outstandingBalance, 0)} format={(value) => `TZS ${money(value)}`} tone="gold"/></section>
    <section aria-label="Customer filters" className="ui-filter-surface mb-4 rounded-xl border border-[var(--border-2)] bg-emerald-50/65 p-4 dark:border-white/10 dark:bg-[var(--surface-1)]"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_1fr_1fr_1fr_auto]">
      <label className="text-xs font-semibold text-[var(--text-2)] dark:text-white/70">Search<Input value={searchDraft} onChange={(e) => setSearchDraft(e.target.value)} placeholder="Name, code, email or phone" className={`${input} mt-1.5`} /></label>
      <label className="text-xs font-semibold text-[var(--text-2)] dark:text-white/70">Status<Select className={`${input} mt-1.5`} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="BLACKLISTED">Blacklisted</option><option value="ARCHIVED">Archived</option><option value="OVERDUE">Has outstanding balance</option></Select></label>
      <label className="text-xs font-semibold text-[var(--text-2)] dark:text-white/70">Type<Select className={`${input} mt-1.5`} value={customerType} onChange={(e) => { setCustomerType(e.target.value); setPage(1); }}><option value="">All types</option><option value="RETAIL">Retail</option><option value="WHOLESALE">Wholesale</option><option value="CORPORATE">Corporate</option><option value="DISTRIBUTOR">Distributor</option></Select></label>
      <label className="text-xs font-semibold text-[var(--text-2)] dark:text-white/70">Sort<Select className={`${input} mt-1.5`} value={sortBy} onChange={(e) => setSortBy(e.target.value as CustomerFilters['sortBy'])}><option value="createdAt">Newest</option><option value="name">Name</option><option value="outstanding">Outstanding balance</option><option value="lastSale">Last sale</option></Select></label>
      <button type="button" onClick={() => setSortOrder((value) => value === 'asc' ? 'desc' : 'asc')} aria-label={`Sort ${sortOrder === 'asc' ? 'descending' : 'ascending'}`} className="mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[var(--border-2)] bg-white px-3 text-sm font-semibold text-[var(--text-1)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80"><ArrowDownUp size={15}/>{sortOrder === 'asc' ? 'Ascending' : 'Descending'}</button>
    </div></section>
    {error && !rows.length ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-1)] bg-white px-4 py-3 text-sm text-[var(--text-2)] dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-white/75"><span>Customers could not be loaded.</span><button type="button" onClick={() => void load()} className="rounded-md border border-[var(--border-2)] px-3 py-1.5 font-semibold">Retry</button></div> : null}
    <section className="overflow-hidden rounded-xl border border-[var(--border-1)] bg-white shadow-sm dark:border-white/10 dark:bg-[var(--surface-0)]" aria-busy={loading}>
      <div className="flex items-center justify-between border-b border-[var(--border-1)] px-4 py-3 dark:border-white/10"><div className="flex items-center gap-2"><UsersRound size={17} className="text-emerald-700 dark:text-emerald-300"/><h2 className="text-sm font-bold text-[var(--text-1)] dark:text-white">Customer directory</h2></div><span className="text-xs text-[var(--text-3)] dark:text-white/55">{total} total</span></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--text-2)] dark:bg-[var(--surface-0)] dark:text-white/60"><tr>{['Customer','Type','Phone / email','Last sale','Outstanding','Credit limit','Status'].map((label) => <th key={label} scope="col" className="px-4 py-3 font-bold">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
        {loading && !rows.length ? <TableSkeletonRows columns={7} label="Loading customers" /> : null}
        {!loading && !error && !rows.length ? <tr><td colSpan={7} className="px-4 py-8"><EmptyState compact title={search || status || customerType ? 'No customers match these filters.' : 'No customers yet.'} description={!(search || status || customerType) && canCreate && !total ? 'Create a customer to start tracking sales and account balances.' : 'Try a different search or filter.'} action={canCreate && !total && !(search || status || customerType) ? <Link href="/dashboard/customers/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600]"><Plus size={16} />Add your first customer</Link> : undefined} /></td></tr> : null}
        {rows.map((row) => <tr key={row.id} className="transition hover:bg-emerald-50/45 dark:hover:bg-emerald-950/15"><td className="px-4 py-3"><div className="flex items-center gap-3"><CustomerAvatar customerId={row.id} photoId={row.photoId} className="h-10 w-10"/><div className="min-w-0"><Link href={`/dashboard/customers/${row.id}`} className="break-words font-semibold text-[var(--text-1)] underline-offset-2 hover:underline dark:text-emerald-200">{row.name}</Link><div className="mt-0.5 break-all text-xs text-[var(--text-3)] dark:text-white/50">{row.customerCode}</div></div></div></td><td className="px-4 py-3 text-xs text-[var(--text-2)] dark:text-white/70">{row.customerType}</td><td className="px-4 py-3"><div className="break-all">{row.phone}</div><div className="max-w-52 truncate text-xs text-[var(--text-3)] dark:text-white/50" title={row.email}>{row.email}</div></td><td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-2)] dark:text-white/70">{row.lastSaleDate ? formatBusinessDate(row.lastSaleDate) : 'No sales yet'}</td><td className="px-4 py-3 font-semibold tabular-nums">TZS {money(row.outstandingBalance)}</td><td className="px-4 py-3 tabular-nums">TZS {money(row.creditLimit)}</td><td className="px-4 py-3"><span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-bold ${statusClass[row.status]}`}>{row.status}</span></td></tr>)}
      </tbody></table></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-1)] px-4 py-3 text-xs dark:border-white/10"><span className="text-[var(--text-3)] dark:text-white/55">{total ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} of ${total}` : '0 customers'}</span><div className="flex items-center gap-2"><button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-1)] px-2.5 font-semibold disabled:opacity-40 dark:border-white/15"><ChevronLeft size={15}/>Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-1)] px-2.5 font-semibold disabled:opacity-40 dark:border-white/15">Next<ChevronRight size={15}/></button></div></div>
    </section>
    <ImportCustomersModal open={importOpen} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); void load(); }} />
    <ExportPreviewModal preview={preview} title="Customers · CSV" onClose={() => setPreview(null)} />
  </div>;
}

function Metric({ title, value, format, tone }: { title: string; value: number; format: (value: number) => string; tone: 'mint' | 'blue' | 'gold' }) {
  const colors = { mint: 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-950 dark:bg-[var(--surface-1)]', blue: 'border-blue-200 bg-blue-50/75 dark:border-blue-950 dark:bg-[var(--surface-1)]', gold: 'border-amber-200 bg-amber-50/80 dark:border-amber-950 dark:bg-[var(--surface-1)]' };
  return <article className={`rounded-xl border p-4 ${colors[tone]}`}><p className="text-xs font-semibold text-[var(--text-3)] dark:text-white/55">{title}</p><p className="mt-2 truncate text-lg font-bold tabular-nums text-[var(--text-1)] dark:text-white"><AnimatedNumber value={value} format={format}/></p></article>;
}
