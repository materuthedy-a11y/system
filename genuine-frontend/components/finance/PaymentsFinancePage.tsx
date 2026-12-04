'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, CircleDollarSign, Loader2, Plus, RefreshCw, Wallet } from 'lucide-react';
import { financeAPI, type AccountingPeriod, type FinancePayment, type PaymentFilters, type PaymentSourceType } from '@/lib/api/finance';
import { getApiError } from '@/lib/api';
import { workspaceAPI, type WorkspaceLocation } from '@/lib/api/workspace';
import { useAuthStore } from '@/store/authStore';
import { notify } from '@/components/ui/AppToaster';
import { formatBusinessDate } from '@/lib/format/businessDate';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';
import { Textarea } from '@/components/ui/forms/textarea';

const panel = 'rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:p-5 dark:border-white/[0.08] dark:bg-[var(--surface-1)]';
const field = 'min-h-10 w-full rounded-xl border border-[var(--border-2)] bg-white px-3 text-sm text-[var(--text-1)] outline-none transition focus:border-[#8c741e] focus:ring-2 focus:ring-[#d9bf55]/25 dark:border-white/10 dark:bg-[#111310] dark:text-white';
const statuses = ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED', 'VOIDED'];
const sourceLabels: Record<PaymentSourceType, string> = { SALES_INVOICE: 'Sales invoice', PURCHASE_ORDER: 'Purchase order', SUPPLIER_ACCOUNT: 'Supplier account', SALES_RETURN: 'Return refund', EXPENSE: 'Expense', OTHER: 'Other' };
const money = (value: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);

function PaymentRow({ payment, currency }: { payment: FinancePayment; currency: string }) {
  const href = `/dashboard/finance/payments/${payment.id}`;
  const inflow = (payment.direction || (payment.invoiceId || payment.sourceType === 'SALES_INVOICE' ? 'INFLOW' : 'OUTFLOW')) === 'INFLOW';
  const source = [sourceLabels[payment.sourceType] || 'Other', payment.sourceReference].filter(Boolean).join(' ');
  const contents = <>
    <div className="min-w-0 flex-1">
      <p className="break-all text-sm font-bold text-[var(--text-1)] dark:text-white">{payment.paymentNumber}</p>
      <p className="mt-1 truncate text-xs text-[var(--text-3)]">{source} · {payment.counterpartyName || 'No counterparty'}</p>
      <p className="mt-1 truncate text-[11px] text-[var(--text-3)]">{payment.locationName || 'Location not recorded'} · {payment.paymentMethodName} · {formatBusinessDate(payment.paymentDate)}</p>
      {payment.reference || payment.referenceNumber || payment.transactionId ? <p className="mt-1 break-all text-[11px] text-[var(--text-3)]">Reference: {payment.reference || payment.referenceNumber || payment.transactionId}</p> : null}
    </div>
    <div className="shrink-0 text-right">
      <p className={`text-sm font-bold ${inflow ? 'text-emerald-800 dark:text-emerald-300' : 'text-[#292d27] dark:text-white'}`}>{inflow ? '+' : '−'}{money(Number(payment.amount), currency)}</p>
      <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-3)]">{inflow ? 'Money in' : 'Money out'}</p>
      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${payment.status === 'VOIDED' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200' : payment.isReconciled || payment.status === 'RECONCILED' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'}`}>{payment.status.replace(/_/g, ' ')}</span>
    </div>
  </>;
  return href
    ? <Link href={href} className="flex min-w-0 items-start gap-3 rounded-xl px-2 py-3 outline-none transition hover:bg-emerald-50/60 focus-visible:ring-2 focus-visible:ring-emerald-700 dark:hover:bg-white/[0.03] dark:focus-visible:ring-emerald-400">{contents}<span className="mt-1 text-xs text-emerald-800 dark:text-emerald-300" aria-hidden="true">→</span></Link>
    : <div className="flex min-w-0 items-start gap-3 px-2 py-3">{contents}</div>;
}

export default function PaymentsFinancePage() {
  return <Suspense fallback={<div className="p-6 text-sm text-[#697064]">Loading finance…</div>}><PaymentsFinanceContent /></Suspense>;
}

function PaymentsFinanceContent() {
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  const searchParams = useSearchParams();
  const canViewPayments = permissions.includes('payments.view');
  const canViewReports = permissions.includes('reports.view');
  const canViewSettings = permissions.includes('settings.view') || permissions.includes('settings.edit');
  const requestedTab = searchParams.get('tab');
  const activeTab = requestedTab === 'periods' && canViewSettings
    ? 'periods'
    : canViewPayments
      ? 'payments'
      : 'periods';
  const canEditSettings = permissions.includes('settings.edit');
  const [currency, setCurrency] = useState('TZS');
  const [payments, setPayments] = useState<FinancePayment[]>([]);
  const [paymentTotal, setPaymentTotal] = useState(0);
  const [methods, setMethods] = useState<Array<{ id: string; name: string; isActive: boolean }>>([]);
  const [locations, setLocations] = useState<WorkspaceLocation[]>([]);
  const [periods, setPeriods] = useState<AccountingPeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<PaymentFilters>(() => ({
    page: 1,
    limit: 20,
    expenseId: searchParams.get('expenseId') || undefined,
    purchaseOrderId: searchParams.get('purchaseOrderId') || undefined,
    invoiceId: searchParams.get('invoiceId') || undefined,
  }));
  const [periodDialog, setPeriodDialog] = useState(false);
  const [periodDraft, setPeriodDraft] = useState({ periodName: '', startDate: '', endDate: '' });
  const [closing, setClosing] = useState<AccountingPeriod | null>(null);
  const [closingNotes, setClosingNotes] = useState('');
  const [busyPeriod, setBusyPeriod] = useState('');

  const dateRangeError = filters.fromDate && filters.toDate && filters.fromDate > filters.toDate ? 'The From date must be on or before the To date.' : '';
  const loadPayments = useCallback(async () => {
    if (!canViewPayments) { setLoading(false); return; }
    // An inverted range is shown inline under the date fields; do not send it to the server.
    if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) { setPayments([]); setPaymentTotal(0); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const result = await financeAPI.payments({ ...filters, page, limit: 20 });
      setPayments(result.data || []); setPaymentTotal(result.total || 0);
    } catch (cause) { setError(getApiError(cause, 'Could not load payment records.')); }
    finally { setLoading(false); }
  }, [canViewPayments, filters, page]);

  const loadPeriods = useCallback(async () => {
    if (!canViewSettings) return;
    setLoading(true); setError('');
    try { setPeriods(await financeAPI.periods()); }
    catch (cause) { setError(getApiError(cause, 'Could not load accounting periods.')); }
    finally { setLoading(false); }
  }, [canViewSettings]);

  useEffect(() => { if (activeTab === 'payments') void loadPayments(); else void loadPeriods(); }, [activeTab, loadPayments, loadPeriods]);
  useEffect(() => {
    let active = true;
    if (canViewPayments) financeAPI.payments({ page: 1, limit: 1 }).then(async () => {
      const [financeOptions, locationsResult] = await Promise.allSettled([
        financeAPI.options(), workspaceAPI.locations(),
      ]);
      if (!active) return;
      if (financeOptions.status === 'fulfilled') {
        setCurrency(financeOptions.value.currency || 'TZS');
        setMethods(financeOptions.value.paymentMethods.filter((item) => item.isActive));
      }
      if (locationsResult.status === 'fulfilled') setLocations(locationsResult.value);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [canViewPayments]);

  // Inflows and outflows are summed separately; adding them together has no financial meaning.
  const totalsVisible = useMemo(() => payments.filter((payment) => payment.status !== 'VOIDED').reduce((sum, payment) => {
    const inflow = (payment.direction || (payment.invoiceId || payment.sourceType === 'SALES_INVOICE' ? 'INFLOW' : 'OUTFLOW')) === 'INFLOW';
    return inflow ? { ...sum, in: sum.in + Number(payment.amount || 0) } : { ...sum, out: sum.out + Number(payment.amount || 0) };
  }, { in: 0, out: 0 }), [payments]);
  const locationScope = locations.find((location) => location.id === filters.locationId)?.name || 'All locations';
  function updateFilter<K extends keyof PaymentFilters>(key: K, value: PaymentFilters[K] | '') {
    setPage(1); setFilters((current) => ({ ...current, [key]: value || undefined, page: 1 }));
  }
  async function createPeriod(event: React.FormEvent) {
    event.preventDefault();
    if (!periodDraft.periodName.trim() || !periodDraft.startDate || !periodDraft.endDate || periodDraft.startDate > periodDraft.endDate) {
      setError('Enter a period name and a valid date range. The end date must be on or after the start date (periods include whole days).'); return;
    }
    setSaving(true); setError('');
    try { await financeAPI.createPeriod(periodDraft); notify.success('Accounting period created.'); setPeriodDialog(false); setPeriodDraft({ periodName: '', startDate: '', endDate: '' }); await loadPeriods(); }
    catch (cause) { const message = getApiError(cause, 'Could not create the accounting period.'); setError(message); notify.error(message); }
    finally { setSaving(false); }
  }
  async function transitionPeriod(period: AccountingPeriod, action: 'lock' | 'reopen' | 'close') {
    setBusyPeriod(period.id); setError('');
    try {
      if (action === 'lock') await financeAPI.lockPeriod(period.id);
      else if (action === 'reopen') await financeAPI.reopenPeriod(period.id);
      else await financeAPI.closePeriod(period.id, closingNotes.trim() || undefined);
      notify.success(action === 'lock' ? 'Accounting period locked temporarily.' : action === 'reopen' ? 'Accounting period reopened.' : 'Accounting period closed permanently.');
      setClosing(null); setClosingNotes(''); await loadPeriods();
    } catch (cause) { const message = getApiError(cause, 'Could not update the accounting period.'); setError(message); notify.error(message); }
    finally { setBusyPeriod(''); }
  }

  const tabLink = (tab: 'payments' | 'periods') => `/dashboard/finance${tab === 'periods' ? '?tab=periods' : ''}`;
  return <div className="min-w-0 space-y-5 sm:space-y-6">
    <section className="rounded-2xl border border-amber-200/70 bg-amber-50/70 p-5 shadow-sm dark:border-amber-900/40 dark:bg-[#282317] sm:p-6">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#7a6214] dark:text-[#e1c75b]">Finance</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-semibold tracking-tight text-[#20231f] dark:text-white sm:text-3xl">Payments &amp; Finance</h1><p className="mt-1 text-sm text-[#626b51] dark:text-[#c1bda9]">Follow recorded payments and protect accounting periods across your business.</p></div>{canViewReports ? <Link href="/dashboard/reports?tab=finance" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-amber-300 px-3 text-sm font-semibold text-[#715900] hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-950/30">Open financial reports <span aria-hidden="true">→</span></Link> : null}</div>
    </section>
    <nav aria-label="Finance sections" className="flex flex-wrap gap-2">
      {canViewPayments ? <Link href={tabLink('payments')} aria-current={activeTab === 'payments' ? 'page' : undefined} data-theme-tab-active={activeTab === 'payments' ? 'true' : undefined} className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${activeTab === 'payments' ? 'bg-[#f5d788] text-[#5f4300] shadow-sm dark:bg-[#4b3716] dark:text-[var(--warning)]' : 'border border-[var(--border-2)] bg-white text-[var(--text-2)] dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-white'}`}><Wallet size={16}/>Payment ledger</Link> : null}
      {canViewSettings ? <Link href={tabLink('periods')} aria-current={activeTab === 'periods' ? 'page' : undefined} data-theme-tab-active={activeTab === 'periods' ? 'true' : undefined} className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${activeTab === 'periods' ? 'bg-[#f5d788] text-[#5f4300] shadow-sm dark:bg-[#4b3716] dark:text-[var(--warning)]' : 'border border-[var(--border-2)] bg-white text-[var(--text-2)] dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-white'}`}><CalendarDays size={16}/>Accounting periods</Link> : null}
    </nav>
    {error ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-200">{error}</div> : null}

    {activeTab === 'payments' ? <>
      {!canViewPayments ? <section className={panel}><h2 className="font-semibold text-[var(--text-1)] dark:text-white">Payment access required</h2><p className="mt-1 text-sm text-[var(--text-3)]">Your account does not have permission to view payment records.</p></section> : <>
        <section className="grid gap-3 sm:grid-cols-2">
          <article className={panel}><p className="text-xs font-semibold text-[var(--text-3)]">Payments on this page</p><p className="mt-2 text-2xl font-bold text-[#2b302a] dark:text-white">{payments.length}</p><p className="mt-1 text-xs text-[var(--text-3)]">{paymentTotal} matching {paymentTotal === 1 ? 'record' : 'records'} across all pages</p></article>
          <article className={panel}><p className="text-xs font-semibold text-[var(--text-3)]">Active payments on this page</p><dl className="mt-2 grid grid-cols-2 gap-3"><div><dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">Money in</dt><dd className="mt-1 text-xl font-bold text-emerald-800 dark:text-emerald-300">{money(totalsVisible.in, currency)}</dd></div><div><dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">Money out</dt><dd className="mt-1 text-xl font-bold text-[var(--text-1)] dark:text-white">{money(totalsVisible.out, currency)}</dd></div></dl><p className="mt-1 text-xs text-[var(--text-3)]">Voided records are excluded · this is not a bank balance</p></article>
        </section>
        <section className={panel} aria-label="Payment filters">
          <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-[var(--text-1)] dark:text-white">Find a payment</h2><p className="mt-1 text-xs text-[var(--text-3)]">Filter recorded inflows and outflows; new payments stay attached to their source document or supplier account.</p></div><button type="button" onClick={() => void loadPayments()} disabled={loading} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-[var(--border-2)] px-3 text-xs font-semibold dark:border-white/10"><RefreshCw size={14} className={loading ? 'animate-spin' : ''}/>Refresh</button></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">Search<Input className={`${field} mt-1`} value={filters.search || ''} onChange={(event) => updateFilter('search', event.target.value)} placeholder="Payment no., reference, customer…" /></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">Status<Select className={`${field} mt-1`} value={filters.status || ''} onChange={(event) => updateFilter('status', event.target.value)}><option value="">All statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</Select></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">Source<Select className={`${field} mt-1`} value={filters.sourceType || ''} onChange={(event) => updateFilter('sourceType', event.target.value as PaymentSourceType | '')}><option value="">All sources</option>{Object.entries(sourceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">Direction<Select className={`${field} mt-1`} value={filters.direction || ''} onChange={(event) => updateFilter('direction', event.target.value as 'INFLOW' | 'OUTFLOW' | '')}><option value="">All directions</option><option value="INFLOW">Money in</option><option value="OUTFLOW">Money out</option></Select></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">Payment method<Select className={`${field} mt-1`} value={filters.paymentMethodId || ''} onChange={(event) => updateFilter('paymentMethodId', event.target.value)}><option value="">All methods</option>{methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</Select></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">Location<Select className={`${field} mt-1`} value={filters.locationId || ''} onChange={(event) => updateFilter('locationId', event.target.value)}><option value="">All locations</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</Select></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">From<Input className={`${field} mt-1`} type="date" value={filters.fromDate || ''} onChange={(event) => updateFilter('fromDate', event.target.value)} /></label>
            <label className="text-xs font-semibold text-[var(--text-2)] dark:text-[var(--text-1)]">To<Input className={`${field} mt-1`} type="date" value={filters.toDate || ''} onChange={(event) => updateFilter('toDate', event.target.value)} /></label>
            {dateRangeError ? <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300 sm:col-span-2 lg:col-span-full">{dateRangeError}</p> : null}
          </div>
        </section>
        <section className={panel}>
          <div className="mb-2 flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-[var(--text-1)] dark:text-white">Payment records</h2><p className="mt-1 text-xs text-[var(--text-3)]">{paymentTotal} {paymentTotal === 1 ? 'record' : 'records'} · newest first</p></div><span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#697165] dark:text-[var(--text-3)]"><CircleDollarSign size={15}/>{locationScope}</span></div>
          {loading ? <div role="status" className="grid min-h-36 place-items-center text-sm text-[var(--text-3)]"><span className="flex items-center gap-2"><Loader2 size={17} className="animate-spin"/>Loading payments…</span></div> : payments.length ? <div className="divide-y divide-[#eceee8] dark:divide-white/[0.07]">{payments.map((payment) => <PaymentRow key={payment.id} payment={payment} currency={currency}/>)}</div> : <div className="py-10 text-center"><p className="font-semibold text-[#343832] dark:text-white">No payments match these filters.</p><p className="mt-1 text-sm text-[var(--text-3)]">Payment records appear after payment is recorded from an invoice, purchase order, supplier account or approved expense.</p><div className="mt-4 flex flex-wrap justify-center gap-2"><Link className="rounded-xl border border-[var(--border-2)] px-3 py-2 text-xs font-semibold dark:border-white/10" href="/dashboard/sales/invoices">Sales invoices</Link><Link className="rounded-xl border border-[var(--border-2)] px-3 py-2 text-xs font-semibold dark:border-white/10" href="/dashboard/purchases">Purchase orders</Link><Link className="rounded-xl border border-[var(--border-2)] px-3 py-2 text-xs font-semibold dark:border-white/10" href="/dashboard/expenses">Expenses</Link></div></div>}
          <div className="mt-3 flex items-center justify-between border-t border-[var(--border-1)] pt-3 dark:border-white/[0.07]"><p className="text-xs text-[var(--text-3)]">Page {page} · {paymentTotal} total</p><div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--border-2)] px-3 text-xs font-semibold disabled:opacity-40 dark:border-white/10"><ChevronLeft size={15}/>Previous</button><button type="button" disabled={page * 20 >= paymentTotal || loading} onClick={() => setPage((current) => current + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--border-2)] px-3 text-xs font-semibold disabled:opacity-40 dark:border-white/10">Next<ChevronRight size={15}/></button></div></div>
        </section>
        <p className="text-xs leading-5 text-[#747a68] dark:text-[var(--text-3)]">Record payments from the related sales invoice, purchase order, supplier account, or approved expense. This keeps the payment linked to the correct balance and location.</p>
      </>}
    </> : <>
      {!canViewSettings ? <section className={panel}><h2 className="font-semibold text-[var(--text-1)] dark:text-white">{canViewPayments ? 'Accounting settings access required' : 'Payments & Finance access required'}</h2><p className="mt-1 text-sm text-[var(--text-3)]">{canViewPayments ? 'Your account cannot view accounting periods.' : 'Your account cannot view payment records or accounting periods. Ask an administrator for payments or accounting-period access.'}</p></section> : <section className={panel}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-[var(--text-1)] dark:text-white">Accounting periods</h2><p className="mt-1 text-sm text-[var(--text-3)]">Open periods accept transactions. Locked periods pause new transactions and can be reopened. Closed periods permanently block new transactions dated in their range.</p></div>{canEditSettings ? <button type="button" onClick={() => { setError(''); setPeriodDialog(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--brand-charcoal)] px-4 text-sm font-semibold text-white hover:bg-[#405641] dark:bg-emerald-900"><Plus size={16}/>New period</button> : null}</div>
        {loading ? <div role="status" className="grid min-h-32 place-items-center text-sm text-[var(--text-3)]"><span className="flex items-center gap-2"><Loader2 size={17} className="animate-spin"/>Loading periods…</span></div> : periods.length ? <div className="space-y-3">{periods.map((period) => <article key={period.id} className="rounded-xl border border-[var(--border-1)] p-4 dark:border-white/[0.08]"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[var(--text-1)] dark:text-white">{period.periodName}</h3><p className="mt-1 text-xs text-[var(--text-3)] dark:text-[#b3bda9]">{formatBusinessDate(period.startDate)} – {formatBusinessDate(period.endDate)}</p><p className="mt-1 text-[11px] text-[var(--text-3)]">Created {formatBusinessDate(period.createdAt)}{period.closingNotes ? ` · ${period.closingNotes}` : ''}</p><p className="mt-1 text-xs text-[var(--text-3)]">{period.status === 'OPEN' ? 'Transactions dated in this range are allowed.' : period.status === 'LOCKED' ? 'Transactions are paused. Reopen this period to allow them again.' : 'Closed permanently: new transactions dated in this range are blocked.'}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${period.status === 'OPEN' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200' : period.status === 'LOCKED' ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200' : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-white/70'}`}>{period.status}</span></div>{canEditSettings && period.status !== 'CLOSED' ? <div className="mt-3 flex flex-wrap gap-2">{period.status === 'OPEN' ? <button type="button" disabled={!!busyPeriod} onClick={() => void transitionPeriod(period, 'lock')} className="min-h-9 rounded-lg border border-amber-300 px-3 text-xs font-semibold text-amber-900 disabled:opacity-50 dark:border-amber-800 dark:text-amber-200">{busyPeriod === period.id ? 'Saving…' : 'Lock temporarily'}</button> : <button type="button" disabled={!!busyPeriod} onClick={() => void transitionPeriod(period, 'reopen')} className="min-h-9 rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-900 disabled:opacity-50 dark:border-emerald-800 dark:text-emerald-200">{busyPeriod === period.id ? 'Saving…' : 'Reopen period'}</button>}<button type="button" disabled={!!busyPeriod} onClick={() => { setError(''); setClosing(period); }} className="min-h-9 rounded-lg border border-rose-300 px-3 text-xs font-semibold text-rose-800 disabled:opacity-50 dark:border-rose-800 dark:text-rose-200">Close permanently</button></div> : null}</article>)}</div> : <p className="py-8 text-center text-sm text-[var(--text-3)]">No accounting periods configured.</p>}
      </section>}
    </>}

    {periodDialog ? (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-[100] grid place-items-center p-4" role="presentation"><form onSubmit={(event) => void createPeriod(event)} role="dialog" aria-modal="true" aria-labelledby="new-accounting-period-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)]"><div><h2 id="new-accounting-period-title" className="text-lg font-bold text-[var(--text-1)] dark:text-white">Create accounting period</h2><p className="mt-1 text-xs text-[var(--text-3)]">Periods cannot overlap and their boundaries block transaction dates once locked or closed. Both dates are included in full.</p></div>{error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">{error}</p> : null}<label className="block text-xs font-semibold">Period name<Input required maxLength={120} className={`${field} mt-1`} value={periodDraft.periodName} onChange={(event) => setPeriodDraft((state) => ({ ...state, periodName: event.target.value }))} placeholder="2026 financial year"/></label><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold">Start date<Input required type="date" className={`${field} mt-1`} value={periodDraft.startDate} onChange={(event) => setPeriodDraft((state) => ({ ...state, startDate: event.target.value }))}/></label><label className="block text-xs font-semibold">End date<Input required type="date" className={`${field} mt-1`} value={periodDraft.endDate} onChange={(event) => setPeriodDraft((state) => ({ ...state, endDate: event.target.value }))}/></label></div><div className="flex justify-end gap-2"><button type="button" onClick={() => setPeriodDialog(false)} className="min-h-10 rounded-xl border border-[var(--border-2)] px-4 text-sm font-semibold dark:border-white/10">Cancel</button><button type="submit" disabled={saving} className="min-h-10 rounded-xl bg-[var(--brand-charcoal)] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Creating…' : 'Create period'}</button></div></form></div>, document.body) : null) : null}
    {closing ? (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-[100] grid place-items-center p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="close-accounting-period-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)]"><div><h2 id="close-accounting-period-title" className="text-lg font-bold text-[var(--text-1)] dark:text-white">Close {closing.periodName} permanently?</h2><p className="mt-1 text-sm text-[var(--text-3)]">New transactions dated in this range will be blocked. Existing records and reports remain. This action cannot be reversed from this screen.</p></div>{error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">{error}</p> : null}<label className="block text-xs font-semibold">Closing note (optional)<Textarea maxLength={1000} rows={3} className={`${field} mt-1 py-2`} value={closingNotes} onChange={(event) => setClosingNotes(event.target.value)} /></label><div className="flex justify-end gap-2"><button type="button" onClick={() => { setClosing(null); setClosingNotes(''); }} className="min-h-10 rounded-xl border border-[var(--border-2)] px-4 text-sm font-semibold dark:border-white/10">Cancel</button><button type="button" disabled={!!busyPeriod} onClick={() => void transitionPeriod(closing, 'close')} className="min-h-10 rounded-xl bg-rose-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{busyPeriod ? 'Closing…' : 'Close permanently'}</button></div></section></div>, document.body) : null) : null}
  </div>;
}
