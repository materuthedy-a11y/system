'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { getApiError } from '@/lib/api';
import { suppliersAPI, type Supplier, type SupplierStatement } from '@/lib/api/suppliers';
import { financeAPI } from '@/lib/api/finance';
import { purchasesAPI, type PurchaseOrder } from '@/lib/api/purchases';
import { money, dateLabel } from '@/components/sales/SalesPrimitives';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { notify } from '@/components/ui/AppToaster';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';
import { Textarea } from '@/components/ui/forms/textarea';
import { EntityAvatar } from '@/components/ui/EntityPhoto';

const surface = 'min-w-0 rounded-xl border border-[var(--border-1)] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[var(--surface-0)] sm:p-5';
const ORDER_PAGE_SIZE = 20;
export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((state) => state.user);
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [statement, setStatement] = useState<SupplierStatement | null>(null);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [ordersPage, setOrdersPage] = useState(1);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<Array<{ id: string; name: string; requiresReference?: boolean }>>([]);
  const [paymentMethodsError, setPaymentMethodsError] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [confirmCreditPayment, setConfirmCreditPayment] = useState(false);
  const paymentAttempt = useRef<{ signature: string; key: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
  const canView = !!user?.permissions.includes('suppliers.view');
  const canEdit = !!user?.permissions.includes('suppliers.edit');
  const canRecordPayment = !!user?.permissions.includes('payments.create');
  const load = useCallback(async () => {
    if (!canView) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const [record, account, purchasePage] = await Promise.all([
        suppliersAPI.get(id), suppliersAPI.statement(id, month), purchasesAPI.orders({ supplierId: id, page: ordersPage, limit: ORDER_PAGE_SIZE, sortBy: 'orderDate', sortOrder: 'desc' }),
      ]);
      setSupplier(record); setStatement(account); setOrders(purchasePage.data); setOrdersTotal(purchasePage.total);
    } catch (cause) { setError(getApiError(cause, 'Could not load supplier information.')); }
    finally { setLoading(false); }
  }, [canView, id, month, ordersPage]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!canRecordPayment) return;
    let active = true;
    financeAPI.paymentMethods()
      .then((methods) => {
        if (!active) return;
        const usable = methods.filter((method) => method.isActive);
        setPaymentMethods(usable);
        // Preselect the business default, as the invoice and purchase-order payment forms do.
        setPaymentMethodId((current) => current || usable.find((method) => method.isDefault)?.id || '');
      })
      .catch((cause) => { if (active) setPaymentMethodsError(getApiError(cause, 'Could not load payment methods.')); });
    return () => { active = false; };
  }, [canRecordPayment]);
  async function toggleStatus() {
    if (!supplier || !canEdit) return;
    setSavingStatus(true); setError('');
    try { setSupplier(await suppliersAPI.update(supplier.id, { isActive: !supplier.isActive })); notify.success(supplier.isActive ? 'Supplier deactivated. Existing purchase history is preserved.' : 'Supplier reactivated.'); }
    catch (cause) { setError(getApiError(cause, 'Could not update supplier status.')); }
    finally { setSavingStatus(false); }
  }
  async function deleteSupplier() {
    if (!supplier || !user?.permissions.includes('suppliers.delete')) return;
    setDeleting(true); setError('');
    try { await suppliersAPI.remove(supplier.id); notify.success('Supplier deleted.'); router.replace('/dashboard/suppliers'); }
    catch (cause) { setError(getApiError(cause, 'This supplier has account history and should be deactivated instead.')); setConfirmDelete(false); }
    finally { setDeleting(false); }
  }
  async function submitSupplierPayment(event?: React.FormEvent, confirmedCredit = false) {
    event?.preventDefault();
    if (!supplier || !canRecordPayment) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || !paymentMethodId) {
      setPaymentError('Enter a payment amount greater than zero and choose a payment method.');
      return;
    }
    if (
      paymentMethods.find((method) => method.id === paymentMethodId)?.requiresReference &&
      !paymentReference.trim()
    ) {
      setPaymentError('This payment method requires a transaction or reference number.');
      return;
    }
    const payableBalance = Math.max(0, supplier.outstandingBalance);
    if (amount > payableBalance + 0.000001 && !confirmedCredit) {
      setConfirmCreditPayment(true);
      setPaymentError('');
      return;
    }
    const input = {
      referenceType: 'SupplierAccount' as const,
      referenceId: supplier.id,
      amount,
      paymentMethodId,
      referenceNumber: paymentReference.trim() || undefined,
      notes: paymentNotes.trim() || undefined,
    };
    const signature = JSON.stringify(input);
    if (paymentAttempt.current?.signature !== signature) {
      paymentAttempt.current = { signature, key: crypto.randomUUID() };
    }
    setSavingPayment(true); setPaymentError('');
    const idempotencyKey = paymentAttempt.current?.key;
    if (!idempotencyKey) {
      setPaymentError('Could not prepare a safe payment submission. Please try again.');
      setSavingPayment(false);
      return;
    }
    try {
      await financeAPI.createPayment({ ...input, idempotencyKey });
      notify.success('Supplier account payment recorded.');
      paymentAttempt.current = null;
      setPaymentAmount(''); setPaymentReference(''); setPaymentNotes('');
      setConfirmCreditPayment(false);
      await load();
    } catch (cause) {
      const message = getApiError(cause, 'Could not record this supplier account payment.');
      setPaymentError(message); notify.error(message);
    } finally { setSavingPayment(false); }
  }
  if (!canView) return <main className="p-6"><section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm dark:border-blue-900 dark:bg-[var(--surface-1)]"><h1 className="font-bold">Supplier access required</h1><p className="mt-1">Your account is not allowed to view suppliers.</p></section></main>;
  if (loading && !supplier) return <main role="status" className="p-6 text-sm"><Loader2 size={16} className="mr-2 inline animate-spin"/>Loading supplier…</main>;
  if (!supplier) return <main className="p-4 sm:p-6"><div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error || 'Supplier not found.'}<button type="button" onClick={() => void load()} className="ml-3 rounded-md border px-3 py-1 font-semibold">Retry</button></div></main>;
  return <main className="mx-auto w-full min-w-0 max-w-6xl p-4 sm:p-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><Link href="/dashboard/suppliers" className="inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-sm font-semibold text-[var(--text-2)] hover:bg-emerald-50 dark:text-emerald-200 dark:hover:bg-white/5"><ArrowLeft size={16}/>Suppliers</Link><div className="flex flex-wrap gap-2">{canEdit ? <Link href={`/dashboard/suppliers/${supplier.id}/edit`} className="inline-flex min-h-9 items-center rounded-md border border-[#cbd8cc] px-3 text-sm font-semibold hover:bg-emerald-50 dark:border-white/15 dark:hover:bg-white/5">Edit supplier</Link> : null}{canEdit ? <button type="button" disabled={savingStatus} onClick={() => void toggleStatus()} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-[#cbd8cc] px-3 text-sm font-semibold disabled:opacity-50 dark:border-white/15"><RefreshCw size={14} className={savingStatus ? 'animate-spin' : ''}/>{supplier.isActive ? 'Deactivate' : 'Reactivate'}</button> : null}{user?.permissions.includes('suppliers.delete') && ordersTotal === 0 && supplier.totalPaid === 0 && supplier.totalReturned === 0 && supplier.openingBalance === 0 ? <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-rose-300 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/30"><Trash2 size={14}/>Delete</button> : null}</div></div>
    {error ? <p role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}<button type="button" onClick={() => void load()} className="ml-2 underline">Retry</button></p> : null}
    <section className="mb-4 rounded-xl border border-[#cde9d9] bg-emerald-50/75 p-5 dark:border-emerald-900/60 dark:bg-[var(--surface-1)]"><div className="flex flex-wrap items-center justify-between gap-4"><div className="flex min-w-0 items-center gap-4"><EntityAvatar entityId={supplier.id} photoId={supplier.photoId} source={{ getPhoto: suppliersAPI.getPhoto }} label="Supplier" className="h-16 w-16 text-2xl" /><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-800 dark:text-emerald-300">{supplier.supplierCode} · {supplier.paymentTerms}</p><h1 className="mt-1 break-words text-2xl font-bold text-[var(--text-1)] dark:text-white">{supplier.name}</h1><p className="mt-1 break-all text-sm text-[var(--text-2)] dark:text-white/65">{supplier.email} · {supplier.phone}</p></div></div><span className={`rounded-md px-3 py-1.5 text-xs font-bold text-white ${supplier.isActive ? 'bg-emerald-600' : 'bg-slate-600'}`}>{supplier.isActive ? 'ACTIVE' : 'INACTIVE'}</span></div></section>
    <section className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><Summary title="Outstanding payable" value={Math.max(0, supplier.outstandingBalance)}/><Summary title="Supplier credit" value={supplier.creditBalance}/><Summary title="Credit limit" value={supplier.creditLimit}/><Summary title="Purchases to date" value={supplier.totalPurchased}/><Summary title="Payments made" value={supplier.totalPaid}/></section>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,.85fr)]">
      <section className={surface}><div className="flex min-w-0 flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-bold">Supplier statement</h2><p className="mt-1 text-xs text-[var(--text-3)] dark:text-white/55">Purchases, payments and approved returns for this period.</p></div><label className="w-full text-xs font-semibold sm:w-auto">Period<Input aria-label="Statement month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white sm:w-auto"/></label></div>
        {statement ? <><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{[['Opening',statement.openingBalance],['Purchases',statement.purchases],['Payments',statement.payments],['Returns',statement.returns]].map(([label,value]) => <div key={String(label)} className="min-w-0 rounded-lg border border-emerald-100 bg-emerald-50/60 p-3 dark:border-emerald-950 dark:bg-[var(--surface-0)]"><p className="text-[11px] text-[var(--text-3)] dark:text-white/55">{label}</p><p className="mt-1 truncate text-sm font-bold tabular-nums">TZS {money(Number(value))}</p></div>)}</div><div className="mt-3 flex justify-between gap-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm dark:bg-[var(--surface-0)]"><strong>{statement.closingBalance < 0 ? 'Closing supplier credit' : 'Closing payable'}</strong><strong className="tabular-nums">TZS {money(Math.abs(statement.closingBalance))}</strong></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[500px] text-left text-xs"><thead className="bg-[var(--surface-2)] text-[10px] uppercase dark:bg-[var(--surface-0)]"><tr>{['Date','Type','Reference','Amount'].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">{statement.invoices.map((line,index) => <tr key={`${line.invoiceNumber}-${index}`}><td className="whitespace-nowrap px-3 py-2">{dateLabel(line.date)}</td><td className="px-3 py-2">{line.type}</td><td className="break-all px-3 py-2">{line.invoiceNumber}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">TZS {money(line.amount)}</td></tr>)}{!statement.invoices.length ? <tr><td colSpan={4} className="px-3 py-7 text-center text-[var(--text-3)] dark:text-white/55">No supplier account movements for this period.</td></tr> : null}</tbody></table></div></> : <p className="py-8 text-sm text-[var(--text-3)] dark:text-white/55">Loading statement…</p>}
      </section>
      <section className={surface}><h2 className="text-base font-bold">Supplier information</h2><dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-1">{[['Email',supplier.email],['Phone',supplier.phone],['Other phone',supplier.secondaryPhone || '—'],['Tax ID',supplier.taxId || '—'],['Payment terms',supplier.paymentTerms],['Credit used',`${supplier.creditUtilization.toFixed(2)}%`],['Address',supplier.address ? [supplier.address.street,supplier.address.city,supplier.address.region,supplier.address.country].filter(Boolean).join(', ') : '—'],['Bank',supplier.bankName || '—'],['Bank account',supplier.bankAccountNumber || '—'],['Bank SWIFT/BIC',supplier.bankSwiftCode || '—'],['Description',supplier.description || '—']].map(([label,value]) => <div key={label} className="min-w-0"><dt className="text-xs text-[var(--text-3)] dark:text-white/55">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}</dl>{supplier.contacts.length ? <div className="mt-5 border-t border-[var(--border-1)] pt-4 dark:border-white/10"><h3 className="text-sm font-bold">Contacts</h3>{supplier.contacts.map((contact) => <div key={contact.id} className="mt-3 rounded-lg bg-[var(--surface-2)] p-3 text-xs dark:bg-[var(--surface-0)]"><p className="font-semibold">{contact.firstName} {contact.lastName}{contact.isPrimary ? ' · Primary' : ''}</p><p className="mt-1 break-all text-[var(--text-3)] dark:text-white/55">{contact.position || '—'} · {contact.phone} · {contact.email}</p></div>)}</div> : <p className="mt-5 border-t border-[var(--border-1)] pt-4 text-xs text-[var(--text-3)] dark:border-white/10 dark:text-white/55">No additional contacts.</p>}</section>
      {canRecordPayment ? <section className={`${surface} lg:col-span-2`}><h2 className="text-base font-bold">Record supplier account payment</h2><p className="mt-1 text-xs leading-5 text-[var(--text-3)] dark:text-white/55">This payment settles the supplier account, including an opening balance. It is not allocated to a purchase order; any amount above the payable balance becomes supplier credit.</p>{paymentError ? <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-200">{paymentError}</p> : null}{paymentMethodsError ? <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-200">{paymentMethodsError}</p> : null}<form onSubmit={(event) => void submitSupplierPayment(event)} className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Amount (TZS)<Input required type="number" min="0.01" step="0.01" inputMode="decimal" className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white" value={paymentAmount} onChange={(event) => { setPaymentAmount(event.target.value); setConfirmCreditPayment(false); }} /></label><label className="text-xs font-semibold">Payment method<Select required className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white" value={paymentMethodId} onChange={(event) => { setPaymentMethodId(event.target.value); setConfirmCreditPayment(false); }}><option value="">Choose a payment method</option>{paymentMethods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</Select></label><label className="text-xs font-semibold">Transaction reference{paymentMethods.find((method) => method.id === paymentMethodId)?.requiresReference ? ' (required)' : ' (optional)'}<Input required={paymentMethods.find((method) => method.id === paymentMethodId)?.requiresReference} maxLength={160} className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white" value={paymentReference} onChange={(event) => { setPaymentReference(event.target.value); setConfirmCreditPayment(false); }} /></label><label className="text-xs font-semibold sm:col-span-2">Notes (optional)<Textarea maxLength={1000} rows={2} className="mt-1 block w-full rounded-lg border border-[var(--border-1)] bg-white px-3 py-2 text-sm dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white" value={paymentNotes} onChange={(event) => { setPaymentNotes(event.target.value); setConfirmCreditPayment(false); }} /></label><div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2"><p className="text-xs text-[var(--text-3)] dark:text-white/55">Current payable: TZS {money(Math.max(0, supplier.outstandingBalance))} · Current supplier credit: TZS {money(supplier.creditBalance)}</p><button type="submit" disabled={savingPayment || !!paymentMethodsError || !paymentMethods.length} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600">{savingPayment ? <Loader2 size={15} className="animate-spin"/> : null}{savingPayment ? 'Recording…' : 'Record supplier payment'}</button></div></form></section> : null}
      <section className={`${surface} lg:col-span-2`}><div className="flex items-start justify-between gap-3"><div><h2 className="text-base font-bold">Purchase history</h2><p className="mt-1 text-xs text-[var(--text-3)] dark:text-white/55">Orders linked to this supplier; balances are refreshed from purchase records.</p></div><Link href="/dashboard/purchases/orders/new" className="shrink-0 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600">New purchase order</Link></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-[var(--surface-2)] text-[10px] uppercase dark:bg-[var(--surface-0)]"><tr>{['Purchase order','Location','Date','Total','Balance','Status'].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">{orders.map((order) => <tr key={order.id}><td className="px-3 py-3"><Link className="font-semibold text-emerald-800 hover:underline dark:text-emerald-200" href={`/dashboard/purchases/orders/${order.id}`}>{order.poNumber}</Link></td><td className="px-3 py-3">{order.locationName}</td><td className="whitespace-nowrap px-3 py-3">{dateLabel(order.orderDate)}</td><td className="whitespace-nowrap px-3 py-3">TZS {money(order.totalAmount)}</td><td className="whitespace-nowrap px-3 py-3">TZS {money(order.balanceDue)}</td><td className="px-3 py-3">{order.status}</td></tr>)}{!orders.length ? <tr><td colSpan={6} className="px-3 py-8 text-center text-[var(--text-3)] dark:text-white/55">No purchase orders recorded.</td></tr> : null}</tbody></table></div>{ordersTotal > ORDER_PAGE_SIZE ? <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-1)] pt-3 text-xs dark:border-white/10"><span className="text-[var(--text-3)] dark:text-white/55">Showing {(ordersPage - 1) * ORDER_PAGE_SIZE + 1}–{Math.min(ordersPage * ORDER_PAGE_SIZE, ordersTotal)} of {ordersTotal}</span><div className="flex items-center gap-2"><button type="button" aria-label="Previous purchase history page" disabled={ordersPage <= 1 || loading} onClick={() => setOrdersPage((page) => Math.max(1, page - 1))} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-1)] px-2.5 font-semibold disabled:opacity-40 dark:border-white/15"><ChevronLeft size={15}/>Previous</button><span>Page {ordersPage} of {Math.ceil(ordersTotal / ORDER_PAGE_SIZE)}</span><button type="button" aria-label="Next purchase history page" disabled={ordersPage >= Math.ceil(ordersTotal / ORDER_PAGE_SIZE) || loading} onClick={() => setOrdersPage((page) => page + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-1)] px-2.5 font-semibold disabled:opacity-40 dark:border-white/15">Next<ChevronRight size={15}/></button></div></div> : null}</section>
    </div>
    {confirmCreditPayment ? (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-[110] flex items-center justify-center p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="supplier-credit-payment-title" className="w-full max-w-md rounded-xl border border-amber-200 bg-white p-5 shadow-2xl dark:border-amber-900/50 dark:bg-[var(--surface-1)]"><h2 id="supplier-credit-payment-title" className="text-lg font-bold">Confirm supplier credit</h2><p className="mt-2 text-sm leading-6 text-[var(--text-2)] dark:text-white/65">This payment is greater than the current payable. The excess will not be linked to a purchase order; it will remain as supplier credit.</p><dl className="mt-4 space-y-2 rounded-lg bg-[var(--surface-2)] p-3 text-sm dark:bg-[var(--surface-0)]"><div className="flex justify-between gap-3"><dt>Payment amount</dt><dd className="font-semibold tabular-nums">TZS {money(Number(paymentAmount))}</dd></div><div className="flex justify-between gap-3"><dt>Current payable</dt><dd className="font-semibold tabular-nums">TZS {money(Math.max(0, supplier.outstandingBalance))}</dd></div><div className="flex justify-between gap-3"><dt>New supplier credit</dt><dd className="font-semibold tabular-nums">TZS {money(supplier.creditBalance + Math.max(0, Number(paymentAmount) - Math.max(0, supplier.outstandingBalance)))}</dd></div></dl><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={savingPayment} onClick={() => setConfirmCreditPayment(false)} className="min-h-9 rounded-md border border-[var(--border-1)] px-3 text-sm font-semibold dark:border-white/15">Cancel</button><button type="button" disabled={savingPayment} onClick={() => void submitSupplierPayment(undefined, true)} className="min-h-9 rounded-md bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-60 dark:bg-emerald-600">{savingPayment ? 'Recording…' : 'Confirm payment'}</button></div></section></div>, document.body) : null) : null}
    {confirmDelete ? (typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 ui-modal-backdrop z-[120] flex items-center justify-center p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setConfirmDelete(false); }}><section role="alertdialog" aria-modal="true" aria-labelledby="delete-supplier-title" className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-950 dark:bg-[var(--surface-1)]"><h2 id="delete-supplier-title" className="text-lg font-bold">Delete this supplier?</h2><p className="mt-2 text-sm leading-6 text-[var(--text-2)] dark:text-white/65">This permanently removes <strong>{supplier.name}</strong>. The server allows deletion only when there are no purchase orders, payments, returns or opening balance. Otherwise deactivate the supplier to keep its history.</p><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={deleting} onClick={() => setConfirmDelete(false)} className="min-h-9 rounded-md border border-[var(--border-1)] px-3 text-sm font-semibold dark:border-white/15">Cancel</button><button type="button" disabled={deleting} onClick={() => void deleteSupplier()} className="min-h-9 rounded-md bg-rose-700 px-3 text-sm font-semibold text-white disabled:opacity-60">{deleting ? 'Deleting…' : 'Delete supplier'}</button></div></section></div>, document.body) : null) : null}
  </main>;
}
function Summary({ title, value }: { title: string; value: number }) { return <article className="rounded-xl border border-[#cde9d9] bg-emerald-50/65 p-4 dark:border-emerald-950 dark:bg-[var(--surface-1)]"><p className="text-xs text-[var(--text-3)] dark:text-white/55">{title}</p><p className="mt-2 truncate text-lg font-bold tabular-nums text-emerald-800 dark:text-emerald-300"><AnimatedNumber value={value} format={(number) => `TZS ${money(number)}`}/></p></article>; }
