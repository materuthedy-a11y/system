'use client';

import { TableSkeletonRows } from '@/components/ui/Skeleton';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { FormEvent, useEffect, useState } from 'react';
import type { PaymentMethodOption } from '@/lib/api/purchases';
import { salesAPI, type ReturnStatus, type SalesInvoice, type SalesReturn, type SalesReturnFilters } from '@/lib/api/sales';
import { getApiError } from '@/lib/api';
import { notify, useToastedError } from '@/components/ui/AppToaster';
import { useSalesStore } from '@/store/salesStore';
import { SalesHeading, SalesNotice, StatusBadge, dateLabel, money, useSalesPermissions } from '@/components/sales/SalesPrimitives';
import { EmptyState } from '@/components/ui/EmptyState';
import { RowActions } from '@/components/ui/RowActions';
import { FileText, XCircle } from 'lucide-react';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';
import { Textarea } from '@/components/ui/forms/textarea';

const input = 'min-h-10 w-full rounded-lg border border-[var(--border-2)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus:border-[var(--accent-strong)] focus:ring-2 focus:ring-[var(--accent)]/30/20';
const statuses: ReturnStatus[] = ['DRAFT', 'AUTHORIZED', 'RECEIVED', 'COMPLETED', 'REJECTED'];

export default function SalesReturnsPage() {
  const { returns, total, page, limit, isLoading, error, fetchReturns, authorizeReturn, receiveReturn, rejectReturn } = useSalesStore();
  const permissions = useSalesPermissions();
  const [search, setSearch] = useState(''); const [status, setStatus] = useState('');
  const [salesInvoiceId, setSalesInvoiceId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [invoiceOptions, setInvoiceOptions] = useState<Array<Pick<SalesInvoice, 'id' | 'invoiceNumber'>>>([]);
  const [locationOptions, setLocationOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [filters, setFilters] = useState<SalesReturnFilters>({ page: 1, limit: 20 });
  const [actionId, setActionId] = useState(''); const [rejectId, setRejectId] = useState('');
  const [reason, setReason] = useState(''); const [actionError, setActionError] = useToastedError();
  const [settling, setSettling] = useState<SalesReturn | null>(null); const [creditOwed, setCreditOwed] = useState<number | null>(null);
  const [resolution, setResolution] = useState<'REFUND' | 'CREDIT'>('REFUND'); const [refundAmount, setRefundAmount] = useState('');
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]); const [methodId, setMethodId] = useState('');
  const [refundReference, setRefundReference] = useState(''); const [settleNotes, setSettleNotes] = useState('');
  const canSettle = permissions.canApprove && permissions.canPay;
  useEffect(() => { void fetchReturns(filters).catch((cause) => notify.error(getApiError(cause, 'Could not load sales returns.'))); }, [fetchReturns, filters]);
  useEffect(() => { if (!permissions.canView) return; void salesAPI.invoices({ page: 1, limit: 100 }).then((result) => setInvoiceOptions(result.data.map(({ id, invoiceNumber }) => ({ id, invoiceNumber })))).catch((cause) => setActionError(getApiError(cause, 'Invoice filter options are unavailable.'))); }, [permissions.canView, setActionError]);
  useEffect(() => { if (!permissions.canView) return; void salesAPI.locations().then(setLocationOptions).catch((cause) => setActionError(getApiError(cause, 'Location filter options are unavailable.'))); }, [permissions.canView, setActionError]);
  async function openSettle(ret: SalesReturn) {
    setActionError(''); setSettling(ret); setCreditOwed(null); setRefundAmount(''); setRefundReference(''); setSettleNotes('');
    try {
      const [invoice, methodOptions] = await Promise.all([salesAPI.invoice(ret.salesInvoiceId), methods.length ? Promise.resolve(methods) : salesAPI.paymentMethods()]);
      const owed = Math.max(0, Math.round(-invoice.balance * 100) / 100);
      setCreditOwed(owed); setResolution(owed > 0 ? 'REFUND' : 'CREDIT'); setRefundAmount(owed > 0 ? String(owed) : '');
      setMethods(methodOptions); setMethodId((current) => current || methodOptions.find((method) => method.isDefault)?.id || '');
    } catch (cause) { setSettling(null); setActionError(getApiError(cause, 'Could not load the refund details for this return.')); }
  }
  async function settle(event: FormEvent) {
    event.preventDefault(); if (!settling) return;
    const method = methods.find((item) => item.id === methodId);
    const amount = Number(refundAmount);
    if (resolution === 'REFUND') {
      if (!refundAmount.trim() || !Number.isFinite(amount) || amount <= 0) { setActionError('Enter a refund amount greater than zero.'); return; }
      if (!/^\d+(\.\d{1,2})?$/.test(refundAmount.trim())) { setActionError('Refund amount can have at most 2 decimal places.'); return; }
      if (creditOwed !== null && amount > creditOwed + 0.000001) { setActionError(`Refund cannot exceed the customer's credit of ${money(creditOwed, settling.currency)}.`); return; }
      if (!methodId) { setActionError('Choose how the refund is paid.'); return; }
      if (method?.requiresReference && !refundReference.trim()) { setActionError('Enter the transaction reference for this payment method.'); return; }
    }
    setActionId(settling.id); setActionError('');
    try {
      await salesAPI.settleReturn(settling.id, resolution === 'REFUND'
        ? { resolution, amount, paymentMethodId: methodId, reference: refundReference.trim() || undefined, notes: settleNotes.trim() || undefined }
        : { resolution, notes: settleNotes.trim() || undefined });
      notify.success(resolution === 'REFUND' ? 'Refund recorded for the customer.' : 'Return credit kept on the customer account.');
      setSettling(null); await fetchReturns(filters).catch((cause) => notify.error(getApiError(cause, 'Could not load sales returns.')));
    } catch (cause) { setActionError(getApiError(cause, 'Could not settle the return.')); }
    finally { setActionId(''); }
  }
  function apply(event: FormEvent) { event.preventDefault(); setFilters({ search: search.trim() || undefined, status: (status || undefined) as ReturnStatus | undefined, salesInvoiceId: salesInvoiceId || undefined, locationId: locationId || undefined, page: 1, limit: 20 }); }
  async function transition(id: string, action: 'authorize' | 'receive' | 'reject') {
    setActionId(id); setActionError('');
    try {
      if (action === 'authorize') { await authorizeReturn(id); notify.success('Sales return authorized.'); }
      if (action === 'receive') { await receiveReturn(id); notify.success('Sales return received into stock.'); }
      if (action === 'reject') { if (!reason.trim()) { setActionError('Enter a rejection reason.'); return; } await rejectReturn(id, reason.trim()); setRejectId(''); setReason(''); notify.success('Sales return rejected.'); }
    } catch (cause) { setActionError(getApiError(cause, `Could not ${action} the return.`)); }
    finally { setActionId(''); }
  }
  if (!permissions.canView) return <div className="mx-auto max-w-7xl p-5"><SalesNotice>Your account does not have permission to view sales returns.</SalesNotice></div>;
  return <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
    <SalesHeading title="Sales returns" description={`${total} return requests`} />
    {error || actionError ? <SalesNotice>{actionError || error}<button type="button" className="ml-2 underline" onClick={() => void fetchReturns(filters).catch((cause) => notify.error(getApiError(cause, 'Could not load sales returns.')))}>Retry</button></SalesNotice> : null}
    <form onSubmit={apply} className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-1)] bg-white p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto_auto]"><label className="text-xs font-semibold text-[var(--text-2)]">Search<Input className={`${input} mt-1`} placeholder="Return, invoice or customer" value={search} onChange={(e) => setSearch(e.target.value)} /></label><label className="text-xs font-semibold text-[var(--text-2)]">Invoice<Select className={`${input} mt-1`} value={salesInvoiceId} onChange={(e) => setSalesInvoiceId(e.target.value)}><option value="">All invoices</option>{invoiceOptions.map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.invoiceNumber}</option>)}</Select></label><label className="text-xs font-semibold text-[var(--text-2)]">Location<Select className={`${input} mt-1`} value={locationId} onChange={(e) => setLocationId(e.target.value)}><option value="">All locations</option>{locationOptions.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</Select></label><label className="text-xs font-semibold text-[var(--text-2)]">Status<Select className={`${input} mt-1`} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map((s) => <option key={s}>{s}</option>)}</Select></label><button disabled={isLoading} aria-busy={isLoading} className="inline-flex min-h-10 items-center justify-center gap-2 self-end rounded-lg bg-[var(--brand-charcoal)] px-4 text-sm font-semibold text-white transition disabled:cursor-wait disabled:opacity-75"><span aria-hidden="true" className={isLoading ? 'h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white' : 'hidden'} />{isLoading ? <span role="status" aria-live="polite">Loading…</span> : 'Apply'}</button><button type="button" disabled={isLoading} className="min-h-10 self-end rounded-lg border border-[var(--border-2)] px-4 text-sm disabled:cursor-wait disabled:opacity-50" onClick={() => { setSearch(''); setStatus(''); setSalesInvoiceId(''); setLocationId(''); setFilters({ page: 1, limit: 20 }); }}>Reset</button></form>
    <section aria-busy={isLoading} className="overflow-hidden rounded-xl border border-[var(--border-1)] bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-xs uppercase text-[var(--text-3)]"><tr><th className="px-4 py-3">Return</th><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Created</th><th className="px-4 py-3">Return total</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-[var(--border-1)]">
      {isLoading && returns.length === 0 ? <TableSkeletonRows columns={7} label="Loading returns" /> : null}
      {!isLoading && returns.length === 0 ? <tr><td colSpan={7} className="px-4 py-5"><EmptyState compact title="No returns match these filters." description="Try another search or clear a filter." /></td></tr> : null}
      {returns.map((ret) => <tr key={ret.id}><td className="px-4 py-3 font-semibold">{ret.returnNumber}</td><td className="px-4 py-3"><Link className="text-[#40580b] underline-offset-4 hover:underline" href={`/dashboard/sales/invoices/${encodeURIComponent(ret.salesInvoiceId)}`}>{ret.invoiceNumber}</Link></td><td className="px-4 py-3">{ret.customerName}</td><td className="px-4 py-3">{dateLabel(ret.createdAt)}</td><td className="px-4 py-3">{money(ret.totalReturnAmount, ret.currency)}</td><td className="px-4 py-3"><StatusBadge status={ret.status} /></td><td className="px-4 py-3"><div className="flex flex-wrap items-center gap-2">{ret.status === 'DRAFT' && permissions.canApprove ? <button type="button" disabled={!!actionId} onClick={() => void transition(ret.id, 'authorize')} className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50">{actionId === ret.id ? 'Working…' : 'Authorize'}</button> : null}{ret.status === 'AUTHORIZED' && permissions.canApprove ? <button type="button" disabled={!!actionId} onClick={() => void transition(ret.id, 'receive')} className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50">{actionId === ret.id ? 'Working…' : 'Receive into stock'}</button> : null}{ret.status === 'RECEIVED' && canSettle ? <button type="button" disabled={!!actionId} onClick={() => void openSettle(ret)} className="rounded-md bg-[var(--brand-charcoal)] px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50">Settle</button> : null}<RowActions label={`More actions for ${ret.returnNumber}`} actions={[{ label: 'Open invoice', icon: <FileText size={15} />, href: `/dashboard/sales/invoices/${encodeURIComponent(ret.salesInvoiceId)}` }, ...(['DRAFT', 'AUTHORIZED'].includes(ret.status) && permissions.canApprove ? [{ label: 'Reject return', icon: <XCircle size={15} />, tone: 'danger' as const, disabled: !!actionId, onSelect: () => { setRejectId(ret.id); setActionError(''); } }] : [])]} /></div></td></tr>)}
    </tbody></table></div><div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-1)] px-4 py-3 text-sm"><span>{total} returns</span><div className="flex items-center gap-2"><button disabled={page <= 1 || isLoading} onClick={() => setFilters((f) => ({ ...f, page: page - 1 }))} className="min-h-9 rounded-lg border px-3 disabled:opacity-40">Previous</button><span>Page {page} of {Math.max(1, Math.ceil(total / limit))}</span><button disabled={page >= Math.ceil(total / limit) || isLoading} onClick={() => setFilters((f) => ({ ...f, page: page + 1 }))} className="min-h-9 rounded-lg border px-3 disabled:opacity-40">Next</button></div></div></section>
    {rejectId ? (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-50 grid place-items-center p-4" role="presentation"><form role="dialog" aria-modal="true" aria-labelledby="reject-title" onSubmit={(e) => { e.preventDefault(); void transition(rejectId, 'reject'); }} className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"><h2 id="reject-title" className="text-lg font-semibold">Reject return</h2><label className="mt-4 block text-sm font-medium">Reason<Textarea autoFocus required minLength={1} maxLength={500} className={`${input} mt-1 min-h-24 py-2`} value={reason} onChange={(e) => setReason(e.target.value)} /></label><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => { setRejectId(''); setReason(''); }} className="min-h-10 rounded-lg border px-4 text-sm">Keep return</button><button disabled={!reason.trim() || !!actionId} className="min-h-10 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white disabled:opacity-50">Confirm rejection</button></div></form></div>, document.body) : null) : null}
    {settling ? (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-50 grid place-items-center p-4" role="presentation">
<form role="dialog" aria-modal="true" aria-labelledby="settle-title" onSubmit={(e) => void settle(e)} noValidate className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
<h2 id="settle-title" className="text-lg font-semibold">Settle return {settling.returnNumber}</h2>
<p className="mt-1 text-sm text-[var(--text-3)]">{settling.customerName} · return {money(settling.totalReturnAmount, settling.currency)}</p>
{creditOwed === null ? <p role="status" className="mt-4 text-sm">Loading refund details…</p> : <>
<p className="mt-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm">Credit available to refund: <strong>{money(creditOwed, settling.currency)}</strong></p>
<fieldset className="mt-4 space-y-2 text-sm"><legend className="font-medium">Resolution</legend>
<label className="flex items-center gap-2"><input type="radio" name="resolution" checked={resolution === 'REFUND'} disabled={creditOwed <= 0} onChange={() => setResolution('REFUND')} />Refund the customer</label>
<label className="flex items-center gap-2"><input type="radio" name="resolution" checked={resolution === 'CREDIT'} onChange={() => setResolution('CREDIT')} />Keep as credit on the customer account</label>
</fieldset>
{resolution === 'REFUND' ? <div className="mt-4 grid gap-3">
<label className="text-sm font-medium">Refund amount<Input type="number" min="0.01" step="0.01" max={creditOwed} className={`${input} mt-1`} value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} /></label>
<label className="text-sm font-medium">Paid by<Select className={`${input} mt-1`} value={methodId} onChange={(e) => setMethodId(e.target.value)}><option value="">Choose payment method</option>{methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</Select></label>
<label className="text-sm font-medium">Reference{methods.find((method) => method.id === methodId)?.requiresReference ? ' (required)' : ' (optional)'}<Input maxLength={120} className={`${input} mt-1`} value={refundReference} onChange={(e) => setRefundReference(e.target.value)} /></label>
</div> : null}
<label className="mt-4 block text-sm font-medium">Notes (optional)<Textarea maxLength={1000} className={`${input} mt-1 min-h-20 py-2`} value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} /></label>
</>}
<div className="mt-4 flex justify-end gap-2">
<button type="button" onClick={() => setSettling(null)} className="min-h-10 rounded-lg border px-4 text-sm">Close</button>
<button disabled={creditOwed === null || !!actionId} className="min-h-10 rounded-lg bg-[var(--brand-charcoal)] px-4 text-sm font-semibold text-white disabled:opacity-50">{actionId ? 'Saving…' : resolution === 'REFUND' ? 'Record refund' : 'Keep as credit'}</button>
</div>
</form>
</div>, document.body) : null) : null}
  </div>;
}
