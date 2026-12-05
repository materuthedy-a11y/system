'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getApiError } from '@/lib/api';
import { notify, useToastedError } from '@/components/ui/AppToaster';
import axios from 'axios';
import { useRef } from 'react';
import { salesAPI, type CreateSalesInvoiceInput, type Customer, type PaymentTerms } from '@/lib/api/sales';
import { saveOfflineSaleDraft } from '@/lib/pwa/offlineWorkQueue';
import type { Product } from '@/lib/api/products';
import type { LocationOption } from '@/lib/api/purchases';
import { useSalesStore } from '@/store/salesStore';
import { useAuthStore } from '@/store/authStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { SalesHeading, SalesNotice, money, useSalesPermissions } from '@/components/sales/SalesPrimitives';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const input = 'min-h-10 w-full rounded-lg border border-[var(--border-2)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus:border-[var(--accent-strong)] focus:ring-2 focus:ring-[var(--accent)]/30/20';
const terms: PaymentTerms[] = ['COD', 'PREPAID', 'NET-7', 'NET-14', 'NET-30', 'NET-45', 'NET-60'];
type Line = { productId: string; unitId: string; quantity: string; unitPrice: string; discountPercentage: string };
const blankLine = (): Line => ({ productId: '', unitId: '', quantity: '1', unitPrice: '', discountPercentage: '' });
function localDay() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function hasMoreThanDecimals(value: number, places: number) { const scale = 10 ** places; return Math.abs(value * scale - Math.round(value * scale)) > 1e-8; }

export default function NewSalesInvoicePage() {
  const router = useRouter();
  const createInvoice = useSalesStore((state) => state.createInvoice);
  const storeError = useSalesStore((state) => state.error);
  const permissions = useSalesPermissions();
  const user = useAuthStore((state) => state.user);
  const activeLocation = useWorkspaceStore((state) => state.activeLocation);
  const setActiveLocation = useWorkspaceStore((state) => state.setActiveLocation);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(localDay());
  const [dueDate, setDueDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState<PaymentTerms>('COD');
  const [taxPercentage, setTaxPercentage] = useState('18');
  const [currency, setCurrency] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [error, setError] = useToastedError();
  const [saving, setSaving] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const idemRef = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    let live = true;
    setLoadingOptions(true);
    Promise.allSettled([
      permissions.canViewCustomers ? salesAPI.customers() : Promise.reject(new Error('Your account is not allowed to view customers, so you cannot choose one. Ask your administrator for access.')),
      permissions.canViewProducts ? salesAPI.products() : Promise.reject(new Error('Your account is not allowed to view products, so you cannot choose them. Ask your administrator for access.')),
      salesAPI.invoiceOptions(),
    ]).then((results) => {
      if (!live) return;
      const messages: string[] = [];
      if (results[0].status === 'fulfilled') setCustomers(results[0].value); else messages.push(getApiError(results[0].reason, 'Customer options could not be loaded.'));
      if (results[1].status === 'fulfilled') setProducts(results[1].value); else messages.push(getApiError(results[1].reason, 'Product options could not be loaded.'));
      if (results[2].status === 'fulfilled') {
        const invoiceOptions = results[2].value;
        const availableLocations = invoiceOptions.locations;
        setLocations(availableLocations);
        setTaxPercentage(String(invoiceOptions.taxPercentage));
        setCurrency(invoiceOptions.currency);
        const preferred = availableLocations.find((location) => location.id === invoiceOptions.defaultLocationId)
          ?? (availableLocations.length === 1 ? availableLocations[0] : undefined);
        if (preferred) setLocationId(preferred.id);
      }
      else messages.push(getApiError(results[2].reason, 'Invoice locations and business tax settings could not be loaded.'));
      if (messages.length) setError(messages.join(' '));
    }).finally(() => { if (live) setLoadingOptions(false); });
    return () => { live = false; };
  }, [permissions.canViewCustomers, permissions.canViewProducts, setError]);

  useEffect(() => {
    if (activeLocation && locations.some((location) => location.id === activeLocation.id)) setLocationId(activeLocation.id);
  }, [activeLocation, locations]);

  function chooseLocation(locationId: string) {
    setLocationId(locationId);
    const selected = locations.find((location) => location.id === locationId);
    if (selected && user?.businessId && user.id) setActiveLocation(selected, user.businessId, user.id);
  }

  function updateLine(index: number, key: keyof Line, value: string) {
    setLines((current) => current.map((line, i) => i === index ? { ...line, [key]: value } : line));
  }
  function selectProduct(index: number, productId: string) {
    const product = products.find((item) => item.id === productId);
    const selectedUnit = product?.productUnits.find((unit) => unit.isDefault) ?? product?.productUnits.find((unit) => unit.conversionFactor === 1);
    setLines((current) => current.map((line, i) => i === index ? { ...line, productId, unitId: selectedUnit?.unitId ?? '', unitPrice: product ? String(product.sellingPrice * (selectedUnit?.conversionFactor ?? 1)) : '' } : line));
  }
  const subtotal = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) * (1 - (Number(line.discountPercentage) || 0) / 100), 0);
  const taxableEstimate = Math.max(0, subtotal - (Number(discountAmount) || 0));
  const taxEstimate = Math.round((taxableEstimate * (Number(taxPercentage) || 0) / 100 + Number.EPSILON) * 100) / 100;
  const estimate = taxableEstimate + taxEstimate;

  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (!permissions.canCreate) { setError('Your account cannot create sales invoices.'); return; }
    if (!customerId || !locationId) { setError('Choose an active customer and location.'); return; }
    if (dueDate && dueDate < invoiceDate) { setError('Due date cannot be before invoice date.'); return; }
    const cleanLines = lines.map((line) => ({
      productId: line.productId, unitId: line.unitId || undefined, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice),
      ...(line.discountPercentage !== '' ? { discountPercentage: Number(line.discountPercentage) } : {}),
    }));
    if (cleanLines.some((line) => !line.productId || !Number.isFinite(line.quantity) || line.quantity <= 0 || hasMoreThanDecimals(line.quantity, 4) || !Number.isFinite(line.unitPrice) || line.unitPrice < 0 || hasMoreThanDecimals(line.unitPrice, 4) || (line.discountPercentage !== undefined && (line.discountPercentage < 0 || line.discountPercentage > 100 || hasMoreThanDecimals(line.discountPercentage, 4))))) {
      setError('Every line needs a product, a positive quantity, a nonnegative price, and a discount from 0 to 100%.'); return;
    }
    if (!Number.isFinite(Number(taxPercentage)) || Number(taxPercentage) < 0 || Number(taxPercentage) > 100 || hasMoreThanDecimals(Number(taxPercentage), 2)) { setError('Tax rate must be between 0 and 100 with at most two decimal places.'); return; }
    if (!Number.isFinite(Number(discountAmount)) || Number(discountAmount) < 0 || Number(discountAmount) > subtotal || hasMoreThanDecimals(Number(discountAmount), 2)) { setError('Invoice discount must be nonnegative, no more than the discounted subtotal, and use at most two decimal places.'); return; }
    const payload: CreateSalesInvoiceInput = { customerId, locationId, invoiceDate, dueDate: dueDate || undefined, paymentTerms, items: cleanLines, discountAmount: Number(discountAmount), ...(permissions.canEditSettings ? { taxPercentage: Number(taxPercentage) } : {}), notes: notes.trim() || undefined };
    const signature = JSON.stringify(payload);
    if (!idemRef.current || idemRef.current.signature !== signature) idemRef.current = { signature, key: crypto.randomUUID() };
    const request = { ...payload, idempotencyKey: idemRef.current.key };
    setSaving(true); setSavedOffline(false);
    try {
      if (!navigator.onLine) {
        if (!user?.id || !user.businessId) throw new Error('Sign in again before saving a draft offline.');
        await saveOfflineSaleDraft({ id: idemRef.current.key, userId: user.id, businessId: user.businessId, createdAt: Date.now(), input: request });
        setSavedOffline(true);
        window.dispatchEvent(new Event('genuine:offline-work-drafts-changed'));
        notify.info('Draft invoice saved on this device only. When you are back online, press Sync now to send it.');
        return;
      }
      const created = await createInvoice(request);
      notify.success(`Draft invoice ${created.invoiceNumber} created.`);
      if (permissions.canView) router.push(`/dashboard/sales/invoices/${encodeURIComponent(created.id)}`);
      else {
        setCustomerId(''); setInvoiceDate(localDay()); setDueDate(''); setPaymentTerms('COD');
        setDiscountAmount('0'); setNotes(''); setLines([blankLine()]);
        setError('Draft created. Your role can create invoices but cannot open saved invoices; ask your administrator for access to view sales if you need to review them.');
      }
    }
    catch (cause) {
      // Offline saves fail with local (IndexedDB/session) errors whose text explains what to do.
      const message = !navigator.onLine && cause instanceof Error && !axios.isAxiosError(cause) ? `${cause.message} Nothing was saved.` : getApiError(cause, 'Could not create the invoice.');
      setError(message);
    }
    finally { setSaving(false); }
  }

  if (!permissions.canCreate) return <div className="mx-auto max-w-5xl p-5"><SalesNotice>Your account does not have permission to create sales invoices.</SalesNotice></div>;
  return <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
    <Link href={permissions.canView ? '/dashboard/sales/invoices' : '/dashboard'} className="ui-back-link mb-4 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-[#5b6554] hover:text-[var(--text-1)]"><span aria-hidden="true">←</span>{permissions.canView ? 'All invoices' : 'Back to workspace'}</Link>
    <SalesHeading title="New invoice" description="Create a draft. Stock changes only after an authorized user issues it." />
    {error || storeError ? <SalesNotice>{error || storeError}</SalesNotice> : null}
    {savedOffline ? <SalesNotice>A draft invoice is saved on this device only — it is not on the server yet. When you are back online, press Sync now in the saved-drafts panel to create it as a DRAFT invoice.</SalesNotice> : null}
    {loadingOptions ? <p role="status" className="mb-4 text-sm text-[var(--text-3)]">Loading customers, products and locations…</p> : null}
    <form onSubmit={submit} className="space-y-5">
      <section className="grid grid-cols-1 gap-4 ui-form-mint rounded-xl border border-[var(--border-1)] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-semibold text-[var(--text-2)]">Customer<Select required className={`${input} mt-1`} value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">Choose customer</option>{customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.customerCode}</option>)}</Select></label>
        <label className="text-xs font-semibold text-[var(--text-2)]">Stock location<Select required className={`${input} mt-1`} value={locationId} onChange={(e) => chooseLocation(e.target.value)}><option value="">Choose location</option>{locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}</Select></label>
        <label className="text-xs font-semibold text-[var(--text-2)]">Invoice date<Input type="date" required className={`${input} mt-1`} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></label>
        <label className="text-xs font-semibold text-[var(--text-2)]">Due date<Input type="date" min={invoiceDate} className={`${input} mt-1`} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
        <label className="text-xs font-semibold text-[var(--text-2)]">Payment terms<Select className={`${input} mt-1`} value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value as PaymentTerms)}>{terms.map((term) => <option key={term}>{term}</option>)}</Select></label>
        {permissions.canDiscount ? <label className="text-xs font-semibold text-[var(--text-2)]">Invoice discount{currency ? ` (${currency})` : ''}<Input type="number" min="0" step="0.01" className={`${input} mt-1`} value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} /></label> : null}
        <label className="text-xs font-semibold text-[var(--text-2)]">{permissions.canEditSettings ? 'Tax rate override (%)' : 'Business tax rate (%)'}<Input type="number" min="0" max="100" step="0.01" readOnly={!permissions.canEditSettings} aria-readonly={!permissions.canEditSettings} className={`${input} mt-1 ${permissions.canEditSettings ? '' : 'bg-[var(--surface-2)]'}`} value={taxPercentage} onChange={(e) => setTaxPercentage(e.target.value)} /></label>
        <label className="text-xs font-semibold text-[var(--text-2)]">Notes<Input maxLength={1000} className={`${input} mt-1`} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      </section>
      <section className="ui-form-sand rounded-xl border border-[var(--border-1)] bg-white p-4">
        <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-semibold text-[var(--text-1)]">Items</h2><button type="button" className="min-h-9 rounded-lg border border-[var(--border-2)] px-3 text-sm font-semibold" onClick={() => setLines((all) => [...all, blankLine()])}>Add item</button></div>
        <div className="space-y-3">{lines.map((line, index) => { const selectedProduct = products.find((p) => p.id === line.productId); const productUnits = selectedProduct?.productUnits ?? []; return <div key={index} className="grid grid-cols-1 gap-3 ui-form-row rounded-lg bg-[var(--surface-2)] p-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
          <label className="text-xs font-semibold text-[var(--text-2)]">Product<Select required className={`${input} mt-1`} value={line.productId} onChange={(e) => selectProduct(index, e.target.value)}><option value="">Choose product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</Select></label>
          <label className="text-xs font-semibold text-[var(--text-2)]">Unit<Select required disabled={!selectedProduct} className={`${input} mt-1`} value={line.unitId} onChange={(e) => { const unit = productUnits.find((entry) => entry.unitId === e.target.value); updateLine(index, 'unitId', e.target.value); if (selectedProduct && unit) updateLine(index, 'unitPrice', String(selectedProduct.sellingPrice * unit.conversionFactor)); }}><option value="">Choose unit</option>{productUnits.map((unit) => <option key={unit.unitId} value={unit.unitId}>{unit.unitName} ({unit.unitSymbol}) · ×{unit.conversionFactor}{unit.isDefault ? ' · Default' : ''}</option>)}</Select></label>
          <label className="text-xs font-semibold text-[var(--text-2)]">Quantity<Input type="number" min="0.0001" step="0.0001" required className={`${input} mt-1`} value={line.quantity} onChange={(e) => updateLine(index, 'quantity', e.target.value)} /></label>
          <label className="text-xs font-semibold text-[var(--text-2)]">Unit price<Input type="number" min="0" step="0.0001" required className={`${input} mt-1`} value={line.unitPrice} onChange={(e) => updateLine(index, 'unitPrice', e.target.value)} /></label>
          {permissions.canDiscount ? <label className="text-xs font-semibold text-[var(--text-2)]">Line discount %<Input type="number" min="0" max="100" step="0.0001" className={`${input} mt-1`} value={line.discountPercentage} onChange={(e) => updateLine(index, 'discountPercentage', e.target.value)} /></label> : null}
          <button type="button" disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((_, i) => i !== index))} className="min-h-10 self-end rounded-lg border border-[#efd4cf] bg-[#fff7f5] px-3 text-sm font-semibold text-[#9b3730] transition hover:bg-[#ffe4df] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a63832] disabled:cursor-not-allowed disabled:border-[#dfe2da] disabled:bg-transparent disabled:text-[var(--text-3)] dark:border-[#533530] dark:bg-[#241a19] dark:text-[var(--danger)] dark:hover:bg-[#351e1b] dark:focus-visible:outline-[#ffaaa0] dark:disabled:border-[var(--border-2)] dark:disabled:bg-transparent">Remove</button>
        </div>; })}</div>
        <div className="mt-4 flex flex-wrap justify-end gap-x-8 gap-y-2 border-t border-[var(--border-1)] pt-4 text-sm"><span>Subtotal after line discounts: <strong>{money(subtotal, currency)}</strong></span><span>Taxable amount: <strong>{money(taxableEstimate, currency)}</strong></span><span>Tax ({taxPercentage}%): <strong>{money(taxEstimate, currency)}</strong></span><span>Estimated total: <strong>{money(estimate, currency)}</strong></span></div>
        <p className="mt-2 text-xs text-[var(--text-3)]">Unit price and quantity use the selected unit. The server converts the line to the product’s base unit for stock and saves amounts in the business currency. Tax is calculated after discounts, and stock availability is checked when the invoice is issued.</p>
      </section>
      <div className="flex flex-wrap justify-end gap-3"><Link href="/dashboard/sales/invoices" className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-2)] px-4 text-sm font-semibold">Cancel</Link><button type="submit" disabled={saving || loadingOptions || !customers.length || !products.length || !locations.length} className="min-h-10 rounded-lg bg-emerald-800 px-5 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:opacity-50 dark:bg-emerald-700 dark:hover:bg-emerald-600">{saving ? 'Saving…' : 'Create draft invoice'}</button></div>
    </form>
  </div>;
}
