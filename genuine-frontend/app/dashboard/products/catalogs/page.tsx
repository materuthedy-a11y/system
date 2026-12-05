'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, Boxes, Loader2, Save, Tag, Trash2, X } from 'lucide-react';
import { getApiError } from '@/lib/api';
import { productsAPI, type Brand, type Category, type Unit } from '@/lib/api/products';
import { notify } from '@/components/ui/AppToaster';
import { useAuthStore } from '@/store/authStore';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const field = 'min-h-10 w-full min-w-0 rounded-xl border border-[var(--border-2)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus:border-[var(--accent-strong)] focus:ring-4 focus:ring-[#ff7600]/20';

export default function ProductCatalogsPage() {
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  const canView = permissions.includes('products.view');
  const canCreate = permissions.includes('products.create');
  const canEdit = permissions.includes('products.edit');
  const canDelete = permissions.includes('products.delete');
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [categoryName, setCategoryName] = useState('');
  const [categoryDescription, setCategoryDescription] = useState('');
  const [parentId, setParentId] = useState('');
  const [brandName, setBrandName] = useState('');
  const [brandDescription, setBrandDescription] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitSymbol, setUnitSymbol] = useState('');
  const [unitDescription, setUnitDescription] = useState('');
  const [unitConversion, setUnitConversion] = useState('1');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'category' | 'brand' | 'unit'; id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!canView) { setLoading(false); return; }
    setLoading(true); setError('');
    const [categoryResult, brandResult, unitResult] = await Promise.allSettled([productsAPI.categories(), productsAPI.brands(), productsAPI.units()]);
    if (categoryResult.status === 'fulfilled') setCategories(categoryResult.value); else setError(getApiError(categoryResult.reason, 'Categories could not be loaded.'));
    if (brandResult.status === 'fulfilled') setBrands(brandResult.value); else setError((current) => current || getApiError(brandResult.reason, 'Brands could not be loaded.'));
    if (unitResult.status === 'fulfilled') setUnits(unitResult.value); else setError((current) => current || getApiError(unitResult.reason, 'Units could not be loaded.'));
    setLoading(false);
  }, [canView]);

  useEffect(() => { void load(); }, [load]);

  async function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!categoryName.trim()) { notify.error('Enter a category name.'); return; }
    setBusy(true);
    try {
      if (editingCategory) {
        const updated = await productsAPI.updateCategory(editingCategory.id, { name: categoryName.trim(), description: categoryDescription.trim(), parentCategoryId: parentId || null });
        setCategories((current) => current.map((item) => item.id === updated.id ? updated : item)); notify.success('Category updated.');
      } else {
        const created = await productsAPI.createCategory({ name: categoryName.trim(), description: categoryDescription.trim() || undefined, parentCategoryId: parentId || undefined });
        setCategories((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name))); notify.success('Category created.');
      }
      setEditingCategory(null); setCategoryName(''); setCategoryDescription(''); setParentId('');
    } catch (cause) { notify.error(getApiError(cause, 'Could not save category.')); }
    finally { setBusy(false); }
  }

  async function submitBrand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!brandName.trim()) { notify.error('Enter a brand name.'); return; }
    setBusy(true);
    try {
      if (editingBrand) {
        const updated = await productsAPI.updateBrand(editingBrand.id, { name: brandName.trim(), description: brandDescription.trim() });
        setBrands((current) => current.map((item) => item.id === updated.id ? updated : item)); notify.success('Business brand updated.');
      } else {
        const created = await productsAPI.createBrand({ name: brandName.trim(), description: brandDescription.trim() || undefined });
        setBrands((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name))); notify.success('Business brand created.');
      }
      setEditingBrand(null); setBrandName(''); setBrandDescription('');
    } catch (cause) { notify.error(getApiError(cause, 'Could not save brand.')); }
    finally { setBusy(false); }
  }

  async function submitUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const conversionFactor = Number(unitConversion);
    if (!unitName.trim() || !unitSymbol.trim()) { notify.error('Unit name and symbol are required.'); return; }
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) { notify.error('Conversion factor must be greater than zero.'); return; }
    setBusy(true);
    try {
      const input = { name: unitName.trim(), symbol: unitSymbol.trim(), description: unitDescription.trim(), conversionFactor };
      if (editingUnit) {
        const updated = await productsAPI.updateUnit(editingUnit.id, input);
        setUnits((current) => current.map((item) => item.id === updated.id ? updated : item)); notify.success('Business unit updated.');
      } else {
        const created = await productsAPI.createUnit(input);
        setUnits((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name))); notify.success('Business unit created.');
      }
      setEditingUnit(null); setUnitName(''); setUnitSymbol(''); setUnitDescription(''); setUnitConversion('1');
    } catch (cause) { notify.error(getApiError(cause, 'Could not save unit.')); }
    finally { setBusy(false); }
  }

  async function removePending() {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      if (pendingDelete.kind === 'category') { await productsAPI.deleteCategory(pendingDelete.id); setCategories((current) => current.filter((item) => item.id !== pendingDelete.id)); }
      if (pendingDelete.kind === 'brand') { await productsAPI.deleteBrand(pendingDelete.id); setBrands((current) => current.filter((item) => item.id !== pendingDelete.id)); }
      if (pendingDelete.kind === 'unit') { await productsAPI.deleteUnit(pendingDelete.id); setUnits((current) => current.filter((item) => item.id !== pendingDelete.id)); }
      notify.success(`${pendingDelete.kind[0].toUpperCase()}${pendingDelete.kind.slice(1)} deleted.`); setPendingDelete(null);
    } catch (cause) { notify.error(getApiError(cause, `Could not delete ${pendingDelete.kind}. It may be in use.`)); }
    finally { setBusy(false); }
  }

  if (!canView) return <section className="mx-auto max-w-xl rounded-2xl border border-[#efd4cf] bg-white p-7 text-center"><AlertCircle className="mx-auto text-[#a63832]" /><h1 className="mt-3 text-lg font-bold text-[var(--text-1)]">Products access required</h1><p className="mt-2 text-sm text-[var(--text-3)]">Your account does not have `products.view` permission.</p></section>;

  return <div className="min-w-0 space-y-5">
    <header><Link href="/dashboard/products" className="ui-back-link inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-3)] hover:text-[var(--text-1)]"><ArrowLeft size={16} />Back to products</Link><p className="mt-4 text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent-strong)]">Catalog setup</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-1)] sm:text-3xl">Categories, brands and units</h1><p className="mt-1 text-sm text-[var(--text-3)]">Shared standard catalog entries stay read-only; custom entries are scoped to this business.</p></header>
    {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#efd4cf] bg-[#fff8f6] p-4 text-sm text-[#96382f]">{error}<button type="button" onClick={() => void load()} className="font-bold underline">Retry</button></div> : null}
    {loading ? <div className="grid min-h-56 place-items-center text-sm text-[var(--text-3)]"><span className="flex items-center gap-2"><Loader2 className="animate-spin" size={18} />Loading catalogs…</span></div> : <div className="grid min-w-0 gap-5 xl:grid-cols-2">
      <section className="min-w-0 rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:p-5 xl:row-span-2">
        <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[var(--accent-strong)]">Business catalog</p><h2 className="mt-1 text-lg font-bold text-[var(--text-1)]">Categories <span className="text-sm font-medium text-[var(--text-3)]">({categories.length})</span></h2></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#fff0e3] text-[var(--accent-strong)]"><Tag size={18} /></span></div>
        {canCreate || editingCategory ? <form onSubmit={submitCategory} noValidate className="mt-4 grid min-w-0 gap-2 rounded-xl bg-[var(--surface-2)] p-3 sm:grid-cols-2"><label className="text-xs font-semibold text-[var(--text-2)]">Category name<Input className={`${field} mt-1`} value={categoryName} onChange={(e) => setCategoryName(e.target.value)} maxLength={80} required /></label><label className="text-xs font-semibold text-[var(--text-2)]">Parent category<Select className={`${field} mt-1`} value={parentId} onChange={(e) => setParentId(e.target.value)}><option value="">No parent</option>{categories.filter((category) => category.id !== editingCategory?.id).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></label><label className="text-xs font-semibold text-[var(--text-2)] sm:col-span-2">Description<Input className={`${field} mt-1`} value={categoryDescription} onChange={(e) => setCategoryDescription(e.target.value)} maxLength={500} /></label><div className="flex gap-2 sm:col-span-2"><button type="submit" disabled={busy} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-bold text-white disabled:opacity-50"><Save size={14} />{editingCategory ? 'Save category' : 'Add category'}</button>{editingCategory ? <button type="button" onClick={() => { setEditingCategory(null); setCategoryName(''); setCategoryDescription(''); setParentId(''); }} className="min-h-9 rounded-lg border border-[var(--border-2)] px-3 text-xs font-semibold text-[var(--text-2)]">Cancel</button> : null}</div></form> : null}
        <div className="mt-3 divide-y divide-[var(--border-1)]">{categories.map((category) => <div key={category.id} className="flex min-w-0 items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-[var(--text-1)]">{category.name}</p><p className="mt-0.5 truncate text-xs text-[var(--text-3)]">{category.description || 'No description'} · {category.productCount} products</p></div>{canEdit ? <button type="button" onClick={() => { setEditingCategory(category); setCategoryName(category.name); setCategoryDescription(category.description || ''); setParentId(category.parentCategoryId || ''); }} className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--text-1)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text-1)]">Edit</button> : null}{canDelete ? <button type="button" aria-label={`Delete ${category.name}`} onClick={() => setPendingDelete({ kind: 'category', id: category.id, label: category.name })} className="rounded-lg p-2 text-red-600 transition hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button> : null}</div>)}{!categories.length ? <div className="py-3"><EmptyState compact title="No categories have been added." /></div> : null}</div>
      </section>

      <section className="min-w-0 rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[var(--accent-strong)]">Business catalog</p><h2 className="mt-1 text-lg font-bold text-[var(--text-1)]">Brands <span className="text-sm font-medium text-[var(--text-3)]">({brands.length})</span></h2></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#eaf2ff] text-[#3468a8]"><Tag size={18} /></span></div>
        {canCreate || editingBrand ? <form onSubmit={submitBrand} noValidate className="mt-4 grid min-w-0 gap-2 rounded-xl bg-[var(--surface-2)] p-3"><label className="text-xs font-semibold text-[var(--text-2)]">Brand name<Input className={`${field} mt-1`} value={brandName} onChange={(e) => setBrandName(e.target.value)} maxLength={80} required /></label><label className="text-xs font-semibold text-[var(--text-2)]">Description<Input className={`${field} mt-1`} value={brandDescription} onChange={(e) => setBrandDescription(e.target.value)} maxLength={160} /></label><div className="flex gap-2"><button type="submit" disabled={busy} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-bold text-white disabled:opacity-50"><Save size={14} />{editingBrand ? 'Save brand' : 'Add brand'}</button>{editingBrand ? <button type="button" onClick={() => { setEditingBrand(null); setBrandName(''); setBrandDescription(''); }} className="min-h-9 rounded-lg border border-[var(--border-2)] px-3 text-xs font-semibold text-[var(--text-2)]">Cancel</button> : null}</div></form> : null}
        <div className="mt-3 divide-y divide-[var(--border-1)]">{brands.map((brand) => <div key={brand.id} className="flex min-w-0 items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-[var(--text-1)]">{brand.name}</p><p className="mt-0.5 truncate text-xs text-[var(--text-3)]">{brand.businessId ? 'This business' : 'Shared standard'} · {brand.productCount} products{brand.description ? ` · ${brand.description}` : ''}</p></div>{brand.businessId && canEdit ? <button type="button" onClick={() => { setEditingBrand(brand); setBrandName(brand.name); setBrandDescription(brand.description || ''); }} className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--text-1)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text-1)]">Edit</button> : null}{brand.businessId && canDelete ? <button type="button" aria-label={`Delete ${brand.name}`} onClick={() => setPendingDelete({ kind: 'brand', id: brand.id, label: brand.name })} className="rounded-lg p-2 text-red-600 transition hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button> : null}</div>)}{!brands.length ? <div className="py-3"><EmptyState compact title="No brands in the available catalog yet." /></div> : null}</div>
      </section>

      <section className="min-w-0 rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[var(--accent-strong)]">Measurement</p><h2 className="mt-1 text-lg font-bold text-[var(--text-1)]">Units <span className="text-sm font-medium text-[var(--text-3)]">({units.length})</span></h2></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#fff0d3] text-[#93600c]"><Boxes size={18} /></span></div>
        {canCreate || editingUnit ? <form onSubmit={submitUnit} noValidate className="mt-4 grid min-w-0 gap-2 rounded-xl bg-[var(--surface-2)] p-3 sm:grid-cols-2"><label className="text-xs font-semibold text-[var(--text-2)]">Unit name<Input className={`${field} mt-1`} value={unitName} onChange={(e) => setUnitName(e.target.value)} maxLength={80} required /></label><label className="text-xs font-semibold text-[var(--text-2)]">Symbol<Input className={`${field} mt-1`} value={unitSymbol} onChange={(e) => setUnitSymbol(e.target.value)} maxLength={16} required /></label><label className="text-xs font-semibold text-[var(--text-2)]">Conversion factor<Input type="number" min="0.0001" step="0.0001" className={`${field} mt-1`} value={unitConversion} onChange={(e) => setUnitConversion(e.target.value)} required /></label><label className="text-xs font-semibold text-[var(--text-2)]">Description<Input className={`${field} mt-1`} value={unitDescription} onChange={(e) => setUnitDescription(e.target.value)} maxLength={160} /></label><div className="flex gap-2 sm:col-span-2"><button type="submit" disabled={busy} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-bold text-white disabled:opacity-50"><Save size={14} />{editingUnit ? 'Save unit' : 'Add unit'}</button>{editingUnit ? <button type="button" onClick={() => { setEditingUnit(null); setUnitName(''); setUnitSymbol(''); setUnitDescription(''); setUnitConversion('1'); }} className="min-h-9 rounded-lg border border-[var(--border-2)] px-3 text-xs font-semibold text-[var(--text-2)]">Cancel</button> : null}</div></form> : null}
        <div className="mt-3 divide-y divide-[var(--border-1)]">{units.map((unit) => <div key={unit.id} className="flex min-w-0 items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-[var(--text-1)]">{unit.name} <span className="font-normal text-[var(--text-3)]">({unit.symbol})</span></p><p className="mt-0.5 truncate text-xs text-[var(--text-3)]">{unit.businessId ? 'This business' : 'Shared standard'} · Conversion factor {unit.conversionFactor}{unit.description ? ` · ${unit.description}` : ''}</p></div>{unit.businessId && canEdit ? <button type="button" onClick={() => { setEditingUnit(unit); setUnitName(unit.name); setUnitSymbol(unit.symbol); setUnitDescription(unit.description || ''); setUnitConversion(String(unit.conversionFactor)); }} className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--text-1)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text-1)]">Edit</button> : null}{unit.businessId && canDelete ? <button type="button" aria-label={`Delete ${unit.name}`} onClick={() => setPendingDelete({ kind: 'unit', id: unit.id, label: unit.name })} className="rounded-lg p-2 text-red-600 transition hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button> : null}</div>)}{!units.length ? <div className="py-3"><EmptyState compact title="No units found." /></div> : null}</div>
      </section>
    </div>}

    {pendingDelete ? (typeof document !== 'undefined' ? createPortal(<div role="presentation" className="fixed inset-0 ui-modal-backdrop z-[80] grid place-items-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setPendingDelete(null); }}><section role="alertdialog" aria-modal="true" aria-labelledby="catalog-delete-title" className="w-full max-w-md rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-2xl"><h2 id="catalog-delete-title" className="text-lg font-bold text-[var(--text-1)]">Delete {pendingDelete.label}?</h2><p className="mt-2 text-sm leading-6 text-[var(--text-3)]">The server will prevent deletion if products or historical records still use this catalog entry.</p><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setPendingDelete(null)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border-2)] px-4 text-sm font-semibold text-[var(--text-2)]"><X size={15} />Keep it</button><button type="button" disabled={busy} onClick={() => void removePending()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#a63832] px-4 text-sm font-bold text-white disabled:opacity-60">{busy ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={15} />}Delete</button></div></section></div>, document.body) : null) : null}
  </div>;
}
