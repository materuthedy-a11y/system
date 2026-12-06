'use client';

import { TableSkeletonRows } from '@/components/ui/Skeleton';
import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { salesAPI, type InvoiceStatus, type SalesInvoiceFilters } from '@/lib/api/sales';
import { invoiceDisplayStatus } from '@/lib/api/invoiceStatus';
import { getApiError } from '@/lib/api';
import { notify, useToastedError } from '@/components/ui/AppToaster';
import { useSalesStore } from '@/store/salesStore';
import { SalesHeading, SalesNotice, StatusBadge, calendarDateLabel, money, useSalesPermissions } from '@/components/sales/SalesPrimitives';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const statuses: InvoiceStatus[] = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'];
const inputClass = 'min-h-10 w-full rounded-lg border border-[var(--border-2)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus:border-[var(--accent-strong)] focus:ring-2 focus:ring-[var(--accent)]/30/20';

export default function SalesInvoicesPage() {
  const { invoices, total, page, limit, isLoading, error, fetchInvoices } = useSalesStore();
  const permissions = useSalesPermissions();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [salespersonId, setSalespersonId] = useState('');
  const [sortBy, setSortBy] = useState<SalesInvoiceFilters['sortBy']>('createdAt');
  const [sortOrder, setSortOrder] = useState<SalesInvoiceFilters['sortOrder']>('desc');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dateBasis, setDateBasis] = useState<NonNullable<SalesInvoiceFilters['dateBasis']>>('INVOICE');
  const toDateRef = useRef<HTMLInputElement>(null);
  const [dateRangeError, setDateRangeError] = useToastedError();
  const [customers, setCustomers] = useState<Array<{ id: string; name: string }>>([]);
  const [options, setOptions] = useState<{ locations: Array<{ id: string; name: string }>; salespeople: Array<{ id: string; name: string }> }>({ locations: [], salespeople: [] });
  const [pageError, setPageError] = useToastedError();
  const [filters, setFilters] = useState<SalesInvoiceFilters>({ page: 1, limit: 20 });

  useEffect(() => { void fetchInvoices(filters).catch((cause) => notify.error(getApiError(cause, 'Could not load invoices.'))); }, [fetchInvoices, filters]);
  useEffect(() => {
    if (!permissions.canView) return;
    void salesAPI.invoiceOptions().then((result) => { setOptions(result); setCustomers(result.customers); }).catch((cause) => setPageError(getApiError(cause, 'Sales filters are unavailable.')));
  }, [permissions.canView, setPageError]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setPageError('');
    if (from && to && from > to) {
      setDateRangeError('Start date must be on or before end date.');
      requestAnimationFrame(() => {
        toDateRef.current?.focus();
        toDateRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return;
    }
    setDateRangeError('');
    setFilters({ search: search.trim() || undefined, status: (status || undefined) as InvoiceStatus | undefined,
      customerId: customerId || undefined, locationId: locationId || undefined, salespersonId: salespersonId || undefined,
      dateFrom: from || undefined, dateTo: to || undefined, dateBasis, sortBy, sortOrder, page: 1, limit: 20 });
  }

  function changePage(next: number) { setFilters((current) => ({ ...current, page: next })); }
  const pages = Math.max(1, Math.ceil(total / limit));

  if (!permissions.canView) return <SalesNotice>Your account does not have permission to view sales invoices.</SalesNotice>;
  return <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
    <div className="mb-4 flex justify-end"><Link href="/dashboard/sales/returns" className="text-sm font-semibold text-[#40580b] underline-offset-4 hover:underline">Sales returns</Link></div>
    <SalesHeading title="Sales invoices" description={`${total} invoices`} action={permissions.canCreate ? { href: '/dashboard/sales/invoices/new', label: 'New invoice' } : undefined} />
    {pageError ? <SalesNotice>{pageError}</SalesNotice> : null}
    {error ? <SalesNotice>{error}<button type="button" className="ml-2 font-semibold underline" onClick={() => void fetchInvoices(filters).catch((cause) => notify.error(getApiError(cause, 'Could not load invoices.')))}>Retry</button></SalesNotice> : null}
    <form onSubmit={applyFilters} className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-1)] bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
      <label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Search</span><Input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Invoice or customer" /></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Status</span><Select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map((value) => <option key={value} value={value}>{value === 'PAID' ? 'SETTLED (paid or return credit)' : value === 'PARTIALLY_PAID' ? 'PARTIALLY SETTLED (payment or credit)' : value.replace(/_/g, ' ')}</option>)}</Select></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Customer</span><Select className={inputClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)} disabled={!permissions.canViewCustomers}><option value="">All customers</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Location</span><Select className={inputClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}><option value="">All locations</option>{options.locations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Salesperson</span><Select className={inputClass} value={salespersonId} onChange={(e) => setSalespersonId(e.target.value)}><option value="">All salespeople</option>{options.salespeople.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">From</span><Input type="date" className={inputClass} value={from} onChange={(e) => { setFrom(e.target.value); setDateRangeError(''); }} /></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">To</span><Input ref={toDateRef} type="date" className={`${inputClass} ${dateRangeError ? 'border-[#a63832] focus:border-[#a63832] focus:ring-[#a63832]/20' : ''}`} value={to} aria-invalid={!!dateRangeError} aria-describedby={dateRangeError ? 'invoice-date-range-error' : undefined} onChange={(e) => { setTo(e.target.value); setDateRangeError(''); }} />{dateRangeError ? <span id="invoice-date-range-error" role="alert" className="mt-1 block text-xs font-medium text-[#a63832]">{dateRangeError}</span> : null}</label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Date basis</span><Select className={inputClass} value={dateBasis} onChange={(e) => setDateBasis(e.target.value as NonNullable<SalesInvoiceFilters['dateBasis']>)}><option value="INVOICE">Invoice date</option><option value="ISSUED">Issue date</option></Select></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Sort by</span><Select className={inputClass} value={sortBy} onChange={(e) => setSortBy(e.target.value as SalesInvoiceFilters['sortBy'])}><option value="createdAt">Created date</option><option value="invoiceNumber">Invoice number</option><option value="totalAmount">Total amount</option><option value="invoiceDate">Invoice date</option><option value="issuedDate">Issue date</option><option value="dueDate">Due date</option></Select></label>
      <label><span className="mb-1 block text-xs font-semibold text-[var(--text-2)]">Sort order</span><Select className={inputClass} value={sortOrder} onChange={(e) => setSortOrder(e.target.value as SalesInvoiceFilters['sortOrder'])}><option value="desc">Descending</option><option value="asc">Ascending</option></Select></label>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-6"><button className="min-h-10 rounded-lg bg-[var(--brand-charcoal)] px-4 text-sm font-semibold text-white">Apply filters</button><button type="button" className="min-h-10 rounded-lg border border-[var(--border-2)] px-4 text-sm font-semibold text-[var(--text-2)]" onClick={() => { setSearch(''); setStatus(''); setCustomerId(''); setLocationId(''); setSalespersonId(''); setFrom(''); setTo(''); setDateBasis('INVOICE'); setDateRangeError(''); setSortBy('createdAt'); setSortOrder('desc'); setPageError(''); setFilters({ page: 1, limit: 20 }); }}>Reset</button></div>
    </form>
    <section aria-label="Sales invoices" aria-busy={isLoading} className="overflow-hidden rounded-xl border border-[var(--border-1)] bg-white">
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-[var(--surface-2)] text-xs uppercase tracking-wide text-[var(--text-3)]"><tr><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">{dateBasis === 'ISSUED' ? 'Issue date' : 'Invoice date'}</th><th className="px-4 py-3">Due</th><th className="px-4 py-3">Total</th><th className="px-4 py-3">Balance</th><th className="px-4 py-3">Status</th></tr></thead>
        <tbody className="divide-y divide-[var(--border-1)]">
          {isLoading && invoices.length === 0 ? <TableSkeletonRows columns={7} label="Loading invoices" /> : null}
          {!isLoading && invoices.length === 0 ? <tr><td colSpan={7} className="px-4 py-5">{(() => { const filtered = Object.entries(filters).some(([key, value]) => !["page", "limit", "sortBy", "sortOrder"].includes(key) && value !== undefined && value !== ""); return <EmptyState compact title={filtered ? "No invoices match these filters." : "No invoices yet."} description={filtered ? "Try another search or clear a filter." : "Create an invoice to record your first sale."} action={!filtered && permissions.canCreate ? <Link href="/dashboard/sales/invoices/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600]">Create your first invoice</Link> : undefined} />; })()}</td></tr> : null}
          {invoices.map((invoice) => <tr key={invoice.id} className="hover:bg-[var(--surface-2)]"><td className="px-4 py-3 font-semibold"><Link className="text-[#40580b] underline-offset-4 hover:underline" href={`/dashboard/sales/invoices/${encodeURIComponent(invoice.id)}`}>{invoice.invoiceNumber}</Link></td><td className="px-4 py-3">{invoice.customerName}</td><td className="px-4 py-3">{calendarDateLabel(dateBasis === 'ISSUED' ? invoice.issuedDate : invoice.invoiceDate)}</td><td className="px-4 py-3">{calendarDateLabel(invoice.dueDate)}</td><td className="px-4 py-3 tabular-nums">{money(invoice.totalAmount, invoice.currency)}</td><td className="px-4 py-3 tabular-nums">{money(invoice.balance, invoice.currency)}</td><td className="px-4 py-3"><StatusBadge status={invoiceDisplayStatus(invoice)} /></td></tr>)}
        </tbody>
      </table></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-1)] px-4 py-3 text-sm text-[var(--text-3)]"><span>Showing {total ? (page - 1) * limit + 1 : 0}–{Math.min(page * limit, total)} of {total}</span><div className="flex items-center gap-2"><button type="button" disabled={page <= 1 || isLoading} onClick={() => changePage(page - 1)} className="min-h-9 rounded-lg border border-[var(--border-2)] px-3 disabled:opacity-40">Previous</button><span>Page {page} of {pages}</span><button type="button" disabled={page >= pages || isLoading} onClick={() => changePage(page + 1)} className="min-h-9 rounded-lg border border-[var(--border-2)] px-3 disabled:opacity-40">Next</button></div></div>
    </section>
  </div>;
}
