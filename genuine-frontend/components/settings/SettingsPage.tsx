'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { createPortal } from 'react-dom';
import { useTheme } from 'next-themes';
import { Building2, CreditCard, Download, ImagePlus, MapPin, Package, Percent, ReceiptText, RefreshCw, Save, Settings2, Plus, Power, Loader2, Pencil, X, Users, Shield, ArrowRightLeft, Trash2 } from 'lucide-react';
import { getApiError } from '@/lib/api';
import { settingsAPI, BusinessProfile, BusinessSettings, Location, PaymentMethod, ExpenseCategory, TaxRate, ManagedUser } from '@/lib/api/settings';
import { productsAPI, Category, Unit } from '@/lib/api/products';
import { useAuthStore } from '@/store/authStore';
import { cacheBusinessDateSettings } from '@/lib/format/businessDate';
import AccessManagement from '@/components/settings/AccessManagement';
import ExchangeRatesPanel from '@/components/settings/ExchangeRatesPanel';
import { notify } from '@/components/ui/AppToaster';
import { useBusinessProfileStore } from '@/store/businessProfileStore';
import { Checkbox } from '@/components/ui/forms/checkbox';
import { EntityAvatar, EntityPhotoField } from '@/components/ui/EntityPhoto';
import { Input } from '@/components/ui/forms/input';
import { PasswordInput } from '@/components/ui/forms/password-input';
import { Select } from '@/components/ui/forms/select';
import { Textarea } from '@/components/ui/forms/textarea';

type Section = 'profile' | 'general' | 'users' | 'roles' | 'locations' | 'payments' | 'tax' | 'exchange-rates' | 'expense-categories' | 'product-categories' | 'units' | 'danger';
type EditableKind = 'location' | 'payment' | 'expense' | 'category' | 'unit' | 'tax';
const sections: Array<{ id: Section; title: string; icon: typeof Settings2 }> = [
  { id: 'profile', title: 'Business profile', icon: Building2 }, { id: 'general', title: 'General settings', icon: Settings2 },
  { id: 'users', title: 'Users', icon: Users }, { id: 'roles', title: 'Roles & permissions', icon: Shield },
  { id: 'locations', title: 'Locations', icon: MapPin }, { id: 'payments', title: 'Payment methods', icon: CreditCard },
  { id: 'tax', title: 'Tax rates', icon: Percent }, { id: 'exchange-rates', title: 'Exchange rates', icon: ArrowRightLeft }, { id: 'expense-categories', title: 'Expense categories', icon: ReceiptText },
  { id: 'product-categories', title: 'Product categories', icon: Package }, { id: 'units', title: 'Units', icon: Package },
  { id: 'danger', title: 'Danger zone', icon: Trash2 },
];
// Sidebar groups (Stripe-style) and the URL each section lives at, so refresh/bookmarks keep it.
const sectionGroups: Array<{ label: string; ids: Section[] }> = [
  { label: 'Business', ids: ['profile', 'general', 'locations'] },
  { label: 'Team', ids: ['users', 'roles'] },
  { label: 'Finance', ids: ['payments', 'tax', 'exchange-rates', 'expense-categories'] },
  { label: 'Products', ids: ['product-categories', 'units'] },
  { label: 'Workspace', ids: ['danger'] },
];
const sectionPaths: Partial<Record<Section, string>> = {
  profile: '/dashboard/settings/business', general: '/dashboard/settings/general', locations: '/dashboard/settings/locations',
  users: '/dashboard/settings/users', roles: '/dashboard/settings/roles', payments: '/dashboard/settings/payment-methods',
  tax: '/dashboard/settings/tax-settings', 'expense-categories': '/dashboard/settings/expense-categories',
  'product-categories': '/dashboard/settings/product-categories', units: '/dashboard/settings/units',
};
const field = 'mt-1 min-h-10 w-full rounded-xl border border-[var(--border-1)] bg-white px-3 py-2 text-sm text-[var(--text-1)] outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-400/40 dark:border-white/10 dark:bg-[var(--surface-0)] dark:text-white dark:focus:border-amber-400 dark:focus:ring-amber-300/30';
const card = 'rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[var(--surface-1)]';
const label = 'block text-xs font-semibold text-[var(--text-2)] dark:text-white/70';
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-[#2d2200] transition hover:bg-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 disabled:cursor-wait disabled:opacity-60';

export default function SettingsPage({ initialSection = 'profile' }: { initialSection?: Section }) {
  const { setTheme } = useTheme();
  const user = useAuthStore((state) => state.user);
  const setBusinessProfile = useBusinessProfileStore((state) => state.setProfile);
  const permissions = user?.permissions ?? [];
  // Editing a setting also needs its current value, but settings access never grants access to operational finance records.
  const canViewSettings = permissions.includes('settings.view') || permissions.includes('settings.edit');
  const canEdit = !!user?.permissions?.includes('settings.edit');
  const hasAccessManagement = permissions.some((permission) => ['users.view', 'users.create', 'users.edit', 'users.delete', 'roles.manage'].includes(permission));
  const visibleSections = sections.filter(({ id }) => id === 'users' ? permissions.some((permission) => ['users.view', 'users.create', 'users.edit', 'users.delete'].includes(permission)) : id === 'roles' ? permissions.includes('roles.manage') : canViewSettings);
  const [active, setActive] = useState<Section>(initialSection);
  const activeSection = visibleSections.some(({ id }) => id === active) ? active : visibleSections[0]?.id;
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [general, setGeneral] = useState<BusinessSettings | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationManagers, setLocationManagers] = useState<ManagedUser[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRate[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [productCategories, setProductCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false);
  const [draft, setDraft] = useState<Record<string, string | boolean | number>>({});
  const [editing, setEditing] = useState<{ kind: EditableKind; id: string; data: Record<string, string | boolean | number> } | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<string | null | undefined>(undefined);
  const [dangerPassword, setDangerPassword] = useState('');
  const [transferTarget, setTransferTarget] = useState('');
  const [dangerConfirm, setDangerConfirm] = useState<null | 'transfer' | 'close'>(null);

  const load = useCallback(async () => {
    if (!canViewSettings) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const [profileResult, generalResult] = await Promise.all([settingsAPI.getProfile(), settingsAPI.getGeneral()]);
      setProfile(profileResult);
      if (user?.businessId) setBusinessProfile(user.businessId, profileResult);
      setGeneral(generalResult);
      cacheBusinessDateSettings({ ...generalResult, timezone: profileResult.timezone, language: profileResult.language, financialYear: profileResult.financialYear });

      // A settings viewer should still see sections that loaded successfully when
      // an unrelated optional lookup fails (for example, a category list).
      const results = await Promise.allSettled([
        settingsAPI.locations(), settingsAPI.paymentMethods(), settingsAPI.taxRates(), settingsAPI.expenseCategories(),
        productsAPI.categories(true), productsAPI.units(true),
      ]);
      const sectionNames = ['locations', 'payment methods', 'tax rates', 'expense categories', 'product categories', 'units'];
      const failedSections = results.flatMap((result, index) => result.status === 'rejected' ? [sectionNames[index]] : []);
      if (failedSections.length) notify.error(`Could not load ${failedSections.join(', ')}. Refresh settings to try again.`);
      const value = <T,>(index: number, fallback: T): T => results[index].status === 'fulfilled' ? results[index].value as T : fallback;
      setLocations(value(0, [])); setMethods(value(1, []));
      try { setLocationManagers((await settingsAPI.users({ status: 'ACTIVE' })).filter((member) => member.isActive)); }
      catch { setLocationManagers([]); }
      setTaxRates(value(2, [])); setExpenseCategories(value(3, [])); setProductCategories(value(4, [])); setUnits(value(5, []));
    } catch (cause) { const message = getApiError(cause, 'Settings could not be loaded. Check your connection and permissions.'); setError(message); notify.error(message); }
    finally { setLoading(false); }
  }, [canViewSettings, setBusinessProfile, user?.businessId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setLogoPreviewFailed(false); }, [draft.logoUrl, profile?.logoUrl]);

  async function submit(event: FormEvent<HTMLFormElement>, action: () => Promise<unknown>) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await action(); setDraft({}); setMessage(''); notify.success('Settings saved.'); await load(); }
    catch (cause) { const message = getApiError(cause, 'Could not save these settings.'); setError(message); notify.error(message); }
    finally { setBusy(false); }
  }
  async function selectBusinessLogo(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      const message = 'Choose a JPG, PNG or WebP image under 8 MB.';
      setError(message);
      notify.error(message);
      return;
    }
    setError(''); setMessage(''); setBusy(true);
    try {
      const image = await createImageBitmap(file);
      let width = Math.min(image.width, 512);
      let blob: Blob | null = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const height = Math.max(1, Math.round((image.height / image.width) * width));
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser cannot prepare the image.');
        context.drawImage(image, 0, 0, width, height);
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', Math.max(0.4, 0.82 - attempt * 0.06)));
        if (blob && blob.size <= 65_536) break;
        width = Math.max(64, Math.floor(width * 0.82));
      }
      image.close();
      if (!blob || blob.size > 65_536 || blob.type !== 'image/webp') throw new Error('Logo could not be reduced below 64 KB. Choose a smaller image.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the prepared image.')); reader.onerror = () => reject(new Error('Could not read the prepared image.')); reader.readAsDataURL(blob!);
      });
      setDraft((current) => ({ ...current, logoUrl: dataUrl }));
    } catch (cause) { const message = cause instanceof Error ? cause.message : 'Could not prepare the business logo.'; setError(message); notify.error(message); }
    finally { setBusy(false); }
  }
  async function toggleLocation(item: Location) { if (!canEdit) return; setBusy(true); setError(''); try { await settingsAPI.updateLocation(item.id, { isActive: !item.isActive }); await load(); setMessage('Location status updated.'); notify.success('Location status updated.'); } catch (cause) { const message = getApiError(cause, 'Could not update location.'); setError(message); notify.error(message); } finally { setBusy(false); } }
  async function togglePayment(item: PaymentMethod) { if (!canEdit) return; setBusy(true); setError(''); try { await settingsAPI.updatePaymentMethod(item.id, { isActive: !item.isActive }); await load(); const message = `Payment method ${item.isActive ? 'deactivated' : 'activated'}.`; setMessage(message); notify.success(message); } catch (cause) { const message = getApiError(cause, 'Could not update payment method.'); setError(message); notify.error(message); } finally { setBusy(false); } }
  async function deleteExpenseCategory(item: ExpenseCategory) {
    if (!canEdit || !window.confirm(`Delete expense category "${item.name}"? Categories already used by expenses cannot be deleted; deactivate them instead.`)) return;
    setBusy(true); setError(''); setMessage('');
    try { await settingsAPI.deleteExpenseCategory(item.id); const message = `Expense category ${item.name} deleted.`; setMessage(message); notify.success(message); await load(); }
    catch (cause) { const message = getApiError(cause, 'Could not delete expense category.'); setError(message); notify.error(message); }
    finally { setBusy(false); }
  }
  async function toggleExpenseCategory(item: ExpenseCategory) { if (!canEdit) return; setBusy(true); setError(''); try { await settingsAPI.updateExpenseCategory(item.id, { isActive: !item.isActive }); await load(); const message = `Expense category ${item.isActive ? 'deactivated' : 'activated'}.`; setMessage(message); notify.success(message); } catch (cause) { const message = getApiError(cause, 'Could not update expense category.'); setError(message); notify.error(message); } finally { setBusy(false); } }
  async function toggleProductCategory(item: Category) { if (!canEdit) return; setBusy(true); setError(''); try { await productsAPI.updateCategory(item.id, { isActive: !item.isActive }); await load(); const message = `Product category ${item.isActive ? 'deactivated' : 'activated'}.`; setMessage(message); notify.success(message); } catch (cause) { const message = getApiError(cause, 'Could not update product category.'); setError(message); notify.error(message); } finally { setBusy(false); } }
  async function toggleUnit(item: Unit) { if (!canEdit || !item.businessId || item.isSystem) return; setBusy(true); setError(''); try { await productsAPI.updateUnit(item.id, { isActive: !item.isActive }); await load(); const message = `Unit ${item.isActive ? 'deactivated' : 'activated'}.`; setMessage(message); notify.success(message); } catch (cause) { const message = getApiError(cause, 'Could not update unit.'); setError(message); notify.error(message); } finally { setBusy(false); } }
  async function toggleTaxRate(item: TaxRate) { if (!canEdit) return; setBusy(true); setError(''); try { await settingsAPI.updateTaxRate(item.id, { isActive: !item.isActive }); await load(); const message = `Tax rate ${item.isActive ? 'deactivated' : 'activated'}.`; setMessage(message); notify.success(message); } catch (cause) { const message = getApiError(cause, 'Could not update tax rate.'); setError(message); notify.error(message); } finally { setBusy(false); } }
  function editRecord(kind: EditableKind, id: string, data: Record<string, string | number | boolean>) { setEditing({ kind, id, data }); setEditingPhoto(undefined); setError(''); setMessage(''); }
  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editing || !canEdit) return; setBusy(true); setError(''); setMessage('');
    try {
      const { kind, id, data } = editing;
      if (kind === 'location') await settingsAPI.updateLocation(id, { ...(data as Partial<Location>), ...(editingPhoto !== undefined ? { photo: editingPhoto } : {}) });
      if (kind === 'payment') await settingsAPI.updatePaymentMethod(id, data as Partial<PaymentMethod>);
      if (kind === 'expense') { const { budgetLimit, budgetPeriod, ...rest } = data; await settingsAPI.updateExpenseCategory(id, { ...(rest as Partial<ExpenseCategory>), ...expenseBudgetInput(budgetLimit, budgetPeriod, true) }); }
      if (kind === 'category') await productsAPI.updateCategory(id, data as { name?: string; description?: string });
      if (kind === 'unit') await productsAPI.updateUnit(id, data as { name?: string; symbol?: string; description?: string; baseUnit?: string; conversionFactor?: number });
      if (kind === 'tax') await settingsAPI.updateTaxRate(id, data as Partial<TaxRate>);
      setEditing(null); setMessage('Settings updated.'); notify.success('Settings updated.'); await load();
    } catch (cause) { const message = getApiError(cause, 'Could not update this setting.'); setError(message); notify.error(message); }
    finally { setBusy(false); }
  }

  async function transferOwnership() {
    if (!canEdit || !transferTarget || transferTarget === user?.id) return;
    setBusy(true); setError('');
    try { await settingsAPI.transferOwnership(transferTarget); setTransferTarget(''); setDangerConfirm(null); notify.success('Ownership transferred.'); await load(); }
    catch (cause) { const message = getApiError(cause, 'Could not transfer ownership.'); setError(message); notify.error(message); }
    finally { setBusy(false); }
  }
  async function closeBusiness() {
    if (!canEdit || !dangerPassword) return;
    setBusy(true); setError('');
    try { await settingsAPI.closeBusiness(dangerPassword); setDangerPassword(''); setDangerConfirm(null); notify.success('Business closure scheduled.'); window.location.href = '/login'; }
    catch (cause) { const message = getApiError(cause, 'Could not close the business.'); setError(message); notify.error(message); }
    finally { setBusy(false); }
  }
  const currentTitle = sections.find((item) => item.id === activeSection)?.title || (hasAccessManagement ? 'Team access' : 'Settings');
  const currentLogoUrl = String(draft.logoUrl ?? profile?.logoUrl ?? '').trim();
  if (!canViewSettings && !hasAccessManagement) return <main className="mx-auto max-w-3xl rounded-2xl border border-amber-300 bg-white p-6 text-sm text-[var(--text-1)] dark:border-amber-800 dark:bg-[var(--surface-1)] dark:text-white"><h1 className="text-xl font-bold">Access required</h1><p className="mt-2">Your account does not have permission to view business settings or manage team access.</p></main>;
  return <div className="settings-page mx-auto w-full max-w-7xl space-y-5 px-1 pb-12">
    <header className="rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[var(--surface-1)] sm:p-7">
      <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">{canViewSettings ? 'Configuration' : 'Team access'}</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3"><div><h1 className="ui-page-title">{canViewSettings ? 'Settings' : 'Team access'}</h1><p className="mt-1 text-sm text-[var(--text-3)] dark:text-white/60">{canViewSettings ? 'Business profile, locations, tax and the options used by sales and finance.' : 'Manage team access and roles assigned to this workspace.'}</p></div>{canViewSettings ? <button type="button" onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border-1)] px-3 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white"><RefreshCw size={15}/> Refresh</button> : null}</div>
    </header>
    {canViewSettings && !canEdit ? <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">You can view settings, but your account is not allowed to change them.</div> : null}
    {error ? <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div> : null}
    {message ? <div role="status" className="rounded-xl border border-emerald-400 bg-emerald-100 p-4 text-sm font-bold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200">{message}</div> : null}
    <div className="grid min-w-0 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav aria-label={canViewSettings ? 'Settings sections' : 'Team access sections'} className={`${card} h-fit p-2`}>{sectionGroups.map((group) => { const items = visibleSections.filter(({ id }) => group.ids.includes(id)); if (!items.length) return null; return <div key={group.label} className="mb-2 last:mb-0"><p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-3)]">{group.label}</p><ul className="space-y-0.5">{items.map(({ id, title, icon: Icon }) => <li key={id}><button type="button" onClick={() => { setActive(id); setDraft({}); setError(''); setMessage(''); const path = sectionPaths[id]; if (path && typeof window !== 'undefined' && window.location.pathname !== path) window.history.replaceState(window.history.state, '', path); }} aria-current={activeSection === id ? 'page' : undefined} className={`flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-semibold transition ${activeSection === id ? 'bg-[#f5d788] text-[#5f4300] shadow-sm dark:bg-[#4b3716] dark:text-[var(--warning)]' : 'text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:text-white/70 dark:hover:bg-white/[0.05]'}`}><Icon size={16}/>{title}</button></li>)}</ul></div>; })}<div className="my-2 border-t border-[#e8eae4] dark:border-white/10"/>{user?.permissions.includes('audit.view') ? <Link href="/dashboard/audit" className="block rounded-xl px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-white/[0.05]">Audit log</Link> : null}<Link href="/dashboard/account/security" className="block rounded-xl px-3 py-2 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:text-white/70">Password &amp; security</Link></nav>
      <section className="min-w-0 space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold text-[var(--text-1)] dark:text-white">{currentTitle}</h2>{loading ? <span className="inline-flex items-center gap-2 text-xs text-[var(--text-3)]"><Loader2 className="animate-spin" size={14}/> Loading</span> : null}</div>
        {activeSection === 'profile' && profile ? <form className={`${card} grid gap-4 sm:grid-cols-2`} onSubmit={(event) => submit(event, () => settingsAPI.updateProfile(Object.fromEntries(Object.entries(draft).filter(([key]) => !['allowNegativeStock'].includes(key))) as Partial<BusinessProfile>))}>
          {([['name','Trading name'],['legalName','Legal name'],['registrationNumber','Registration number'],['businessType','Business type'],['email','Business email'],['phone','Main phone'],['phone2','Other phone'],['website','Website'],['address','Street / address'],['city','City'],['region','Region'],['country','Country'],['taxId','Tax ID'],['timezone','Timezone']] as const).map(([key,title])=><label key={key} className={label}>{title}<Input className={field} type="text" disabled={!canEdit} value={String(draft[key] ?? (profile as unknown as Record<string, unknown>)[key] ?? '')} onChange={(e)=>setDraft({...draft,[key]:e.target.value})}/></label>)}
          <label className={label}>Language<Select className={field} disabled={!canEdit} value={String(draft.language ?? profile.language).toLowerCase()} onChange={(e)=>setDraft({...draft,language:e.target.value})}><option value="en">English</option><option value="sw">Kiswahili</option></Select></label>
          <div className="sm:col-span-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><label className={label}>Business logo URL (optional)<Input className={field} type="url" maxLength={2048} placeholder="https://example.com/logo.png" disabled={!canEdit} value={String(draft.logoUrl ?? profile.logoUrl ?? '').startsWith('data:') ? '' : String(draft.logoUrl ?? profile.logoUrl ?? '')} onChange={(e)=>setDraft({...draft,logoUrl:e.target.value})}/></label><label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-1)] px-4 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white dark:hover:bg-white/5">Upload logo<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={!canEdit||busy} onChange={(e)=>{void selectBusinessLogo(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/></label></div>
          <p className="text-xs leading-5 text-[var(--text-3)] dark:text-white/50 sm:col-span-2">Image uploads are converted to WebP and compressed to 64 KB before saving. HTTPS logo URLs are also supported.</p>
          {currentLogoUrl ? <div className="sm:col-span-2 flex min-w-0 items-center gap-3 rounded-xl border border-[var(--border-1)] p-3 dark:border-white/10">{logoPreviewFailed ? <div role="alert" className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-rose-700 dark:text-rose-300"><ImagePlus size={16} className="shrink-0"/><span>Logo image could not be loaded. Use a direct HTTPS link to an image.</span></div> : <><Image src={currentLogoUrl} alt="Business logo preview" width={64} height={64} unoptimized onError={() => { setLogoPreviewFailed(true); notify.error('Business logo could not be loaded. Use a direct HTTPS image URL.'); }} className="h-16 w-16 shrink-0 rounded-xl object-contain"/><span className="text-xs text-[var(--text-3)] dark:text-white/60">Logo preview</span></>}<button type="button" disabled={!canEdit||busy} onClick={()=>setDraft({...draft,logoUrl:''})} className="ml-auto min-h-9 shrink-0 rounded-lg border border-[var(--border-1)] px-3 text-xs font-semibold text-rose-700 disabled:opacity-50 dark:border-white/10 dark:text-rose-300">Remove logo</button></div> : null}
          <label className={`${label} sm:col-span-2`}>Business description<Textarea className={field} rows={3} disabled={!canEdit} value={String(draft.description ?? profile.description ?? '')} onChange={(e)=>setDraft({...draft,description:e.target.value})}/></label>
          <div className="sm:col-span-2 flex justify-end"><button className={button} disabled={!canEdit||busy}><Save size={16}/>{busy?'Saving…':'Save profile'}</button></div>
        </form> : null}
        {activeSection === 'profile' && canEdit ? <div className={`${card} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[var(--text-1)] dark:text-white">Export business data</h3>
            <p className="mt-1 text-xs leading-5 text-[var(--text-3)] dark:text-white/55">Download a JSON backup of products, customers, suppliers, invoices, purchases, expenses, payments and stock levels. Keep it somewhere safe.</p>
          </div>
          <button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              const blob = await settingsAPI.exportData();
              const rawExport = JSON.parse(await blob.text()) as unknown;
              // The API wraps every response in { statusCode, timestamp, data }.
              // Save the actual backup payload as readable, indented JSON.
              const exportPayload = rawExport && typeof rawExport === 'object' && 'data' in rawExport
                ? (rawExport as { data: unknown }).data
                : rawExport;
              const readableExport = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json;charset=utf-8' });
              const url = URL.createObjectURL(readableExport);
              const a = document.createElement('a');
              a.href = url;
              a.download = `mizania-export-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
              notify.success('Business data exported.');
            } catch (cause) { notify.error(getApiError(cause, 'Export failed.')); }
            finally { setBusy(false); }
          }} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-[#dfe5d3] px-4 text-sm font-semibold text-[#46523a] hover:bg-[var(--surface-2)] disabled:opacity-50 dark:border-white/10 dark:text-white/70"><Download size={15}/>Export JSON</button>
        </div> : null}
        {activeSection === 'users' || activeSection === 'roles' ? <AccessManagement mode={activeSection!} /> : null}
        {activeSection === 'exchange-rates' && profile ? <ExchangeRatesPanel canEdit={canEdit} currentBaseCurrency={profile.currency} /> : null}
        {activeSection === 'general' && general && profile ? <form className={`${card} grid gap-4 sm:grid-cols-2`} onSubmit={(event)=>submit(event, async()=>{ const profileKeys = ['currency','taxPercentage','costingMethod','financialYear','allowNegativeStock']; const g = Object.fromEntries(Object.entries(draft).filter(([key])=>!profileKeys.includes(key))); const p = Object.fromEntries(Object.entries(draft).filter(([key])=>profileKeys.includes(key))); await settingsAPI.updateGeneral(g as Partial<BusinessSettings>); if(Object.keys(p).length) await settingsAPI.updateProfile(p as Partial<BusinessProfile>); if(typeof draft.theme==='string') setTheme(draft.theme.toLowerCase()); })}>
          <label className={label}>Business base currency<Input className={field} disabled={!canEdit} maxLength={3} pattern="[A-Za-z]{3}" value={String(draft.currency ?? profile.currency)} onChange={(e)=>setDraft({...draft,currency:e.target.value.toUpperCase()})} placeholder="TZS"/><span className="mt-1 block text-xs leading-4 text-[var(--text-3)] dark:text-white/55">Enter a supported three-letter ISO currency code, such as TZS, USD, EUR, KES or UGX. All saved prices and balances use this base currency. The system never converts existing records when this value changes.</span></label>
          <label className={label}>Default tax rate (%)<Input type="number" min="0" max="100" step="0.01" className={field} disabled={!canEdit} value={String(draft.taxPercentage ?? profile.taxPercentage)} onChange={(e)=>setDraft({...draft,taxPercentage:Number(e.target.value)})}/></label>
          <label className={label}>Costing method<Select className={field} disabled={!canEdit} value={String(draft.costingMethod ?? profile.costingMethod)} onChange={(e)=>setDraft({...draft,costingMethod:e.target.value})}><option value="WEIGHTED_AVERAGE">Weighted average</option><option value="FIFO">FIFO</option></Select></label>
          <label className={label}>Financial year<Select className={field} disabled={!canEdit} value={String(draft.financialYear ?? profile.financialYear)} onChange={(e)=>setDraft({...draft,financialYear:e.target.value})}><option value="CALENDAR">Calendar year</option><option value="JULY">July to June</option><option value="APRIL">April to March</option></Select></label>
          {([['invoicePrefix','Invoice prefix'],['poPrefix','Purchase order prefix'],['grnPrefix','Goods received prefix'],['receiptPrefix','Payment reference prefix']] as const).map(([key,title])=><label className={label} key={key}>{title}<Input className={field} maxLength={12} disabled={!canEdit} value={String(draft[key] ?? general[key])} onChange={(e)=>setDraft({...draft,[key]:e.target.value.toUpperCase()})}/></label>)}
          <p className="-mt-2 text-xs leading-5 text-[var(--text-3)] dark:text-white/55 sm:col-span-2">Document numbers add the year/month and sequence automatically. A trailing hyphen in a prefix is normalized to avoid doubled separators.</p>
          <label className={label}>Default location<Select className={field} disabled={!canEdit} value={String(draft.defaultLocationId ?? general.defaultLocationId ?? '')} onChange={(e)=>setDraft({...draft,defaultLocationId:e.target.value})}><option value="">No default</option>{locations.filter((x)=>x.isActive).map((x)=><option key={x.id} value={x.id}>{x.name} · {x.code}</option>)}</Select></label>
          <label className={label}>Default payment method<Select className={field} disabled={!canEdit} value={String(draft.defaultPaymentMethodId ?? general.defaultPaymentMethodId ?? '')} onChange={(e)=>setDraft({...draft,defaultPaymentMethodId:e.target.value})}><option value="">No default</option>{methods.filter((x)=>x.isActive).map((x)=><option key={x.id} value={x.id}>{x.name}</option>)}</Select></label>
          <label className={label}>Date format<Select className={field} disabled={!canEdit} value={String(draft.dateFormat ?? general.dateFormat)} onChange={(e)=>setDraft({...draft,dateFormat:e.target.value})}>{['DD/MM/YYYY','MM/DD/YYYY','YYYY-MM-DD'].map(x=><option key={x}>{x}</option>)}</Select></label>
          <label className={label}>Time format<Select className={field} disabled={!canEdit} value={String(draft.timeFormat ?? general.timeFormat)} onChange={(e)=>setDraft({...draft,timeFormat:e.target.value})}><option value="24">24 hour</option><option value="12">12 hour</option></Select></label>
          <label className={label}>Week starts on<Select className={field} disabled={!canEdit} value={String(draft.weekStartsOn ?? general.weekStartsOn)} onChange={(e)=>setDraft({...draft,weekStartsOn:e.target.value})}><option value="MONDAY">Monday</option><option value="SUNDAY">Sunday</option></Select></label>
          <label className={label}>Default appearance<Select className={field} disabled={!canEdit} value={String(draft.theme ?? general.theme)} onChange={(e)=>setDraft({...draft,theme:e.target.value})}><option value="SYSTEM">Follow device</option><option value="LIGHT">Light</option><option value="DARK">Charcoal dark</option></Select></label>
          <p className="text-xs leading-5 text-[var(--text-3)] dark:text-white/50 sm:col-span-2">This sets the default appearance on devices without a saved personal theme. The header toggle still lets each user choose their own appearance.</p>
          <label className={label}>Low stock threshold<Input type="number" min="0" className={field} disabled={!canEdit} value={String(draft.lowStockThreshold ?? general.lowStockThreshold)} onChange={(e)=>setDraft({...draft,lowStockThreshold:Number(e.target.value)})}/></label>
          <label className="flex items-center gap-3 text-sm font-semibold text-[var(--text-2)] dark:text-white/80 sm:col-span-2"><Checkbox disabled={!canEdit} checked={Boolean(draft.allowNegativeStock ?? profile.allowNegativeStock)} onChange={(e)=>setDraft({...draft,allowNegativeStock:e.target.checked})}/>Allow negative stock</label>
          <div className="sm:col-span-2 flex justify-end"><button className={button} disabled={!canEdit||busy}><Save size={16}/>{busy?'Saving…':'Save general settings'}</button></div>
        </form> : null}
        {activeSection === 'locations' ? <div className="space-y-4"><form className={`${card} grid gap-3 sm:grid-cols-2 xl:grid-cols-5`} onSubmit={(e)=>submit(e,()=>settingsAPI.createLocation({name:String(draft.locationName||''),code:String(draft.locationCode||'').toUpperCase(),type:String(draft.locationType||'WAREHOUSE'),address:String(draft.locationAddress||''),managerId:String(draft.locationManagerId||user?.id||''),photo:String(draft.locationPhoto||'')||undefined}))}><EntityPhotoField entityId={undefined} photoId={undefined} source={{getPhoto:settingsAPI.getLocationPhoto}} value={typeof draft.locationPhoto==='string'?draft.locationPhoto:undefined} onChange={(photo)=>setDraft({...draft,locationPhoto:photo??''})} label="Location" disabled={!canEdit||busy}/><label className={label}>Location name<Input required className={field} disabled={!canEdit} value={String(draft.locationName||'')} onChange={(e)=>setDraft({...draft,locationName:e.target.value})}/></label><label className={label}>Code<Input required className={field} disabled={!canEdit} value={String(draft.locationCode||'')} onChange={(e)=>setDraft({...draft,locationCode:e.target.value})}/></label><label className={label}>Type<Select className={field} disabled={!canEdit} value={String(draft.locationType||'WAREHOUSE')} onChange={(e)=>setDraft({...draft,locationType:e.target.value})}>{['WAREHOUSE','SHOP','STORE','BRANCH','DEPOT'].map(x=><option key={x}>{x}</option>)}</Select></label><label className={label}>Address<Input className={field} disabled={!canEdit} value={String(draft.locationAddress||'')} onChange={(e)=>setDraft({...draft,locationAddress:e.target.value})}/></label><label className={label}>Location manager<Select className={field} disabled={!canEdit||locationManagers.length===0} value={String(draft.locationManagerId||user?.id||'')} onChange={(e)=>setDraft({...draft,locationManagerId:e.target.value})}><option value="">Choose a manager</option>{locationManagers.map((member)=><option key={member.id} value={member.id}>{member.firstName} {member.lastName} · {member.roleName}</option>)}</Select></label><div className="sm:col-span-2 xl:col-span-5 flex justify-end"><button className={button} disabled={!canEdit||busy}><Plus size={15}/>Add location</button></div></form><DataList rows={locations.map((x)=>({id:x.id,title:x.name,avatar:<EntityAvatar entityId={x.id} photoId={x.photoId} source={{getPhoto:settingsAPI.getLocationPhoto}} label="Location" className="h-9 w-9"/>,detail:`${x.code} · ${x.type}${x.address?` · ${x.address}`:''}${x.managerId?` · Manager: ${locationManagers.find((member)=>member.id===x.managerId)?.firstName||''} ${locationManagers.find((member)=>member.id===x.managerId)?.lastName||''}`:' · No manager assigned'}`,active:x.isActive,onToggle:()=>toggleLocation(x),onEdit:()=>editRecord('location',x.id,{name:x.name,code:x.code,type:x.type,address:x.address||'',managerId:x.managerId||''})}))} busy={busy}/></div> : null}
        {activeSection === 'payments' ? <div className="space-y-4"><form className={`${card} grid gap-3 sm:grid-cols-2`} onSubmit={(e)=>submit(e,()=>settingsAPI.createPaymentMethod({name:String(draft.methodName||''),code:String(draft.methodCode||'').toUpperCase()||undefined,methodType:String(draft.methodType||'CUSTOM'),description:String(draft.methodDescription||''),requiresReference:Boolean(draft.methodRequiresReference),bankDetails:String(draft.methodBankDetails||'')}))}><label className={label}>Method name<Input required className={field} disabled={!canEdit} value={String(draft.methodName||'')} onChange={(e)=>setDraft({...draft,methodName:e.target.value})}/></label><label className={label}>Code<Input className={field} disabled={!canEdit} value={String(draft.methodCode||'')} onChange={(e)=>setDraft({...draft,methodCode:e.target.value})}/></label><label className={label}>Type<Select className={field} disabled={!canEdit} value={String(draft.methodType||'CUSTOM')} onChange={(e)=>setDraft({...draft,methodType:e.target.value})}>{['CASH','BANK','MOBILE','CHEQUE','CREDIT','CUSTOM'].map(x=><option key={x}>{x}</option>)}</Select></label><label className={label}>Description / provider<Input className={field} disabled={!canEdit} value={String(draft.methodDescription||'')} onChange={(e)=>setDraft({...draft,methodDescription:e.target.value})}/></label><label className={label}>Bank details (optional)<Input className={field} disabled={!canEdit} value={String(draft.methodBankDetails||'')} onChange={(e)=>setDraft({...draft,methodBankDetails:e.target.value})}/></label><label className="flex items-center gap-3 text-sm font-semibold"><Checkbox disabled={!canEdit} checked={Boolean(draft.methodRequiresReference)} onChange={(e)=>setDraft({...draft,methodRequiresReference:e.target.checked})}/>Require a transaction/reference number</label><div className="sm:col-span-2 flex justify-end"><button className={button} disabled={!canEdit||busy}><Plus size={15}/>Add payment method</button></div></form><DataList rows={methods.map((x)=>({id:x.id,title:x.name,detail:`${x.code||'No code'} · ${x.methodType}${x.requiresReference?' · reference required':''}${x.description?` · ${x.description}`:''}`,active:x.isActive,onToggle:()=>togglePayment(x),onEdit:()=>editRecord('payment',x.id,{name:x.name,code:x.code||'',methodType:x.methodType,description:x.description||'',bankDetails:x.bankDetails||'',requiresReference:x.requiresReference})}))} busy={busy}/><p className="text-xs leading-5 text-[var(--text-3)] dark:text-white/50">Active methods appear in sales and expense payment forms. Deactivating a method preserves historical transactions.</p></div> : null}
        {activeSection === 'expense-categories' ? <div className="space-y-4"><form className={`${card} grid gap-3 sm:grid-cols-3`} onSubmit={(e)=>submit(e,()=>settingsAPI.createExpenseCategory({name:String(draft.expenseName||''),code:String(draft.expenseCode||'')||undefined,description:String(draft.expenseDescription||''),...expenseBudgetInput(draft.expenseBudgetLimit,draft.expenseBudgetPeriod)}))}><label className={label}>Category name<Input required className={field} disabled={!canEdit} value={String(draft.expenseName||'')} onChange={(e)=>setDraft({...draft,expenseName:e.target.value})}/></label><label className={label}>Code<Input className={field} disabled={!canEdit} value={String(draft.expenseCode||'')} onChange={(e)=>setDraft({...draft,expenseCode:e.target.value})}/></label><label className={label}>Description<Input className={field} disabled={!canEdit} value={String(draft.expenseDescription||'')} onChange={(e)=>setDraft({...draft,expenseDescription:e.target.value})}/></label><label className={label}>Budget limit (optional)<Input type="number" min="0" step="0.01" className={field} disabled={!canEdit} value={String(draft.expenseBudgetLimit||'')} onChange={(e)=>setDraft({...draft,expenseBudgetLimit:e.target.value})}/></label><label className={label}>Budget period<Select className={field} disabled={!canEdit} value={String(draft.expenseBudgetPeriod||'')} onChange={(e)=>setDraft({...draft,expenseBudgetPeriod:e.target.value})}><option value="">No budget</option><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option></Select></label><p className="self-end text-xs text-[var(--text-3)]">Set both a limit and a period, or leave both empty. Budgets are checked when expenses are submitted and approved.</p><div className="sm:col-span-3 flex justify-end"><button className={button} disabled={!canEdit||busy}><Plus size={15}/>Add category</button></div></form><DataList rows={expenseCategories.map((x)=>({id:x.id,title:x.name,detail:`${x.code}${x.budgetLimit!=null?` · Budget ${x.budgetLimit} ${x.budgetPeriod||''}`:''}`,active:x.isActive,onToggle:()=>toggleExpenseCategory(x),onEdit:()=>editRecord('expense',x.id,{name:x.name,code:x.code,description:x.description||'',budgetLimit:x.budgetLimit==null?'':String(x.budgetLimit),budgetPeriod:x.budgetPeriod||''}),onDelete:()=>void deleteExpenseCategory(x)}))} busy={busy}/></div> : null}
        {activeSection === 'product-categories' ? <div className="space-y-4"><form className={`${card} grid gap-3 sm:grid-cols-2`} onSubmit={(e)=>submit(e,()=>productsAPI.createCategory({name:String(draft.categoryName||''),description:String(draft.categoryDescription||'')}))}><label className={label}>Category name<Input required className={field} disabled={!canEdit} value={String(draft.categoryName||'')} onChange={(e)=>setDraft({...draft,categoryName:e.target.value})}/></label><label className={label}>Description<Input className={field} disabled={!canEdit} value={String(draft.categoryDescription||'')} onChange={(e)=>setDraft({...draft,categoryDescription:e.target.value})}/></label><div className="sm:col-span-2 flex justify-end"><button className={button} disabled={!canEdit||busy}><Plus size={15}/>Add category</button></div></form><DataList rows={productCategories.map((x)=>({id:x.id,title:x.name,detail:`${x.productCount} products${x.description?` · ${x.description}`:''}`,active:x.isActive,onToggle:()=>toggleProductCategory(x),onEdit:()=>editRecord('category',x.id,{name:x.name,description:x.description||''})}))} busy={busy}/><p className="text-xs text-[var(--text-3)] dark:text-white/50">Categories with historical products are deactivated to preserve product history.</p></div> : null}
        {activeSection === 'units' ? <div className="space-y-4">
          <form className={`${card} grid gap-3 sm:grid-cols-2 lg:grid-cols-3`} onSubmit={(event) => submit(event, () => productsAPI.createUnit({
            name: String(draft.unitName || ''),
            symbol: String(draft.unitSymbol || ''),
            description: String(draft.unitDescription || '') || undefined,
            baseUnit: String(draft.unitBase || '') || undefined,
            conversionFactor: Number(draft.unitFactor || 1),
          }))}>
            <label className={label}>Unit name<Input required maxLength={80} className={field} disabled={!canEdit} value={String(draft.unitName || '')} onChange={(event) => setDraft({ ...draft, unitName: event.target.value })} placeholder="e.g. Carton" /></label>
            <label className={label}>Symbol<Input required maxLength={16} className={field} disabled={!canEdit} value={String(draft.unitSymbol || '')} onChange={(event) => setDraft({ ...draft, unitSymbol: event.target.value })} placeholder="e.g. ctn" /></label>
            <label className={label}>Description (optional)<Input maxLength={160} className={field} disabled={!canEdit} value={String(draft.unitDescription || '')} onChange={(event) => setDraft({ ...draft, unitDescription: event.target.value })} /></label>
            <label className={label}>Base unit (optional)<Select className={field} disabled={!canEdit} value={String(draft.unitBase || '')} onChange={(event) => setDraft({ ...draft, unitBase: event.target.value, unitFactor: event.target.value ? (draft.unitFactor || 1) : 1 })}><option value="">No base unit</option>{units.filter((unit) => unit.isActive).map((unit) => <option key={unit.id} value={unit.name}>{unit.name} ({unit.symbol})</option>)}</Select></label>
            <label className={label}>Conversion factor<Input type="number" min="0.0001" step="any" className={field} disabled={!canEdit || !draft.unitBase} value={String(draft.unitFactor ?? 1)} onChange={(event) => setDraft({ ...draft, unitFactor: event.target.value === '' ? '' : Number(event.target.value) })} /><span className="mt-1 block text-xs font-normal text-[var(--text-3)] dark:text-white/50">How many base units are in one of this unit? For example, 1 carton = 12 bottles.</span></label>
            <div className="flex items-end justify-end"><button className={button} disabled={!canEdit || busy}><Plus size={15} />Add unit</button></div>
          </form>
          <DataList rows={units.map((unit) => ({ id: unit.id, title: `${unit.name} (${unit.symbol})`, detail: `${unit.isSystem ? 'System unit' : unit.businessId ? 'Business unit' : 'Shared unit'}${unit.conversionFactor !== 1 ? ` · ${unit.conversionFactor} ${unit.baseUnit || ''}` : ''}`, active: unit.isActive, locked: unit.isSystem || !unit.businessId, onToggle: () => toggleUnit(unit), onEdit: () => editRecord('unit', unit.id, { name: unit.name, symbol: unit.symbol, description: unit.description || '', baseUnit: unit.baseUnit || '', conversionFactor: unit.conversionFactor }) }))} busy={busy} />
        </div> : null}
        {activeSection === 'tax' ? <div className="space-y-4"><form className={`${card} grid gap-3 sm:grid-cols-3`} onSubmit={(e)=>submit(e,async()=>{ const input={name:String(draft.taxName||''),code:String(draft.taxCode||'').toUpperCase(),rate:Number(draft.taxRate),appliesTo:String(draft.taxApplies||'BOTH'),description:String(draft.taxDescription||''),isDefault:Boolean(draft.taxDefault),isActive:true}; await settingsAPI.createTaxRate(input); })}><label className={label}>Tax name<Input required className={field} disabled={!canEdit} value={String(draft.taxName||'')} onChange={(e)=>setDraft({...draft,taxName:e.target.value})}/></label><label className={label}>Code<Input required className={field} disabled={!canEdit} value={String(draft.taxCode||'')} onChange={(e)=>setDraft({...draft,taxCode:e.target.value})}/></label><label className={label}>Rate (%)<Input required type="number" min="0" max="100" step="0.01" className={field} disabled={!canEdit} value={String(draft.taxRate??'')} onChange={(e)=>setDraft({...draft,taxRate:Number(e.target.value)})}/></label><label className={label}>Applies to<Select className={field} disabled={!canEdit} value={String(draft.taxApplies||'BOTH')} onChange={(e)=>setDraft({...draft,taxApplies:e.target.value})}><option value="BOTH">Sales and purchases</option><option value="SALES">Sales</option><option value="PURCHASES">Purchases</option></Select></label><label className={label}>Description<Input className={field} disabled={!canEdit} value={String(draft.taxDescription||'')} onChange={(e)=>setDraft({...draft,taxDescription:e.target.value})}/></label><label className="flex items-center gap-3 text-sm font-semibold"><Checkbox disabled={!canEdit} checked={Boolean(draft.taxDefault)} onChange={(e)=>setDraft({...draft,taxDefault:e.target.checked})}/>Set as default rate</label><div className="sm:col-span-3 flex justify-end"><button className={button} disabled={!canEdit||busy}><Plus size={15}/>Add tax rate</button></div></form><DataList rows={taxRates.map((x)=>({id:x.id,title:`${x.name} · ${x.rate}%${x.isDefault?' · DEFAULT':''}`,detail:`${x.code} · ${x.appliesTo} · ${x.isDefault?'Default rate':x.isActive?'Active':'Inactive'}${x.description?` · ${x.description}`:''}`,active:x.isActive,locked:x.isDefault,onToggle:()=>toggleTaxRate(x),onEdit:()=>editRecord('tax',x.id,{name:x.name,code:x.code,rate:x.rate,appliesTo:x.appliesTo,description:x.description||'',isDefault:x.isDefault,isActive:x.isActive})}))} busy={busy}/><p className="text-xs leading-5 text-[var(--text-3)] dark:text-white/50">Default sales tax is used for new invoices. Existing invoices keep their recorded tax amounts. Default purchase tax is applied to new purchase orders when no tax is entered.</p></div> : null}
        {activeSection === 'danger' ? <div className="space-y-4" aria-label="Danger zone">
        <div className={`${card} flex flex-col gap-4 border-rose-200 dark:border-rose-500/30 lg:flex-row lg:items-center lg:justify-between`}>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300">Transfer ownership</h3>
            <p className="mt-1 text-xs leading-5 text-[var(--text-3)] dark:text-white/55">Hand the Owner role to another active team member. Only an Owner can do this, and only once — you keep your account but lose owner privileges.</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end">
            <label className={`${label} min-w-0 flex-1 sm:w-56 sm:flex-none`}>New owner<Select className={field} disabled={!canEdit || busy} value={transferTarget} onChange={(e) => setTransferTarget(e.target.value)}><option value="">Choose a team member</option>{locationManagers.filter((member) => member.id !== user?.id).map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName} · {member.roleName}</option>)}</Select></label>
            <button type="button" className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-rose-300 px-4 py-2 text-sm font-bold text-rose-700 transition hover:bg-rose-50 disabled:cursor-wait disabled:opacity-60 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-500/10" disabled={!canEdit || busy || !transferTarget} onClick={() => setDangerConfirm('transfer')}>Transfer ownership</button>
          </div>
        </div>
        <div className={`${card} flex flex-col gap-4 border-rose-200 dark:border-rose-500/30 lg:flex-row lg:items-center lg:justify-between`}>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300">Close this business</h3>
            <p className="mt-1 text-xs leading-5 text-[var(--text-3)] dark:text-white/55">The workspace is hidden immediately and permanently purged after the retention period. Financial records are retained as required by law. All sessions are signed out. You will confirm with your password in the next step.</p>
          </div>
          <button type="button" className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-rose-500 disabled:cursor-wait disabled:opacity-60 sm:self-center" disabled={!canEdit || busy} onClick={() => { setDangerPassword(''); setDangerConfirm('close'); }}>Close business</button>
        </div>
      </div> : null}
      </section>
    </div>
    {dangerConfirm && typeof document !== 'undefined' ? createPortal(<div role="presentation" className="fixed inset-0 ui-modal-backdrop z-[95] flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDangerConfirm(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="danger-confirm-title" className="w-full max-w-md rounded-2xl border border-[var(--border-1)] bg-white p-5 text-[var(--text-1)] shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-white">
        {dangerConfirm === 'transfer' ? <>
          <p className="text-xs font-extrabold uppercase tracking-[0.15em] text-rose-600 dark:text-rose-400">Danger zone</p>
          <h2 id="danger-confirm-title" className="mt-1 text-lg font-bold">Transfer ownership</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--text-2)] dark:text-white/65">Transfer ownership to <span className="font-bold text-[var(--text-1)] dark:text-white">{locationManagers.find((m) => m.id === transferTarget)?.firstName} {locationManagers.find((m) => m.id === transferTarget)?.lastName}</span>? You will no longer be able to close the business or manage the Owner role.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setDangerConfirm(null)} className="min-h-10 rounded-xl border border-[var(--border-1)] px-4 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white dark:hover:bg-white/5">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void transferOwnership()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white transition hover:bg-rose-500 disabled:opacity-60">{busy ? 'Transferring…' : 'Transfer ownership'}</button>
          </div>
        </> : null}
        {dangerConfirm === 'close' ? <>
          <p className="text-xs font-extrabold uppercase tracking-[0.15em] text-rose-600 dark:text-rose-400">Danger zone</p>
          <h2 id="danger-confirm-title" className="mt-1 text-lg font-bold">Close this business</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--text-2)] dark:text-white/65">The workspace is hidden immediately and permanently purged after the retention period. All sessions are signed out. Enter your password to confirm.</p>
          <label className={`${label} mt-3`}>Your password<PasswordInput required autoComplete="current-password" className={field} disabled={busy} value={dangerPassword} onChange={(e) => setDangerPassword(e.target.value)} placeholder="Confirm with your password"/></label>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setDangerConfirm(null)} className="min-h-10 rounded-xl border border-[var(--border-1)] px-4 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] dark:border-white/10 dark:text-white dark:hover:bg-white/5">Cancel</button>
            <button type="button" disabled={busy || !dangerPassword} onClick={() => void closeBusiness()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white transition hover:bg-rose-500 disabled:opacity-60">{busy ? 'Closing…' : 'Close business'}</button>
          </div>
        </> : null}
      </section>
    </div>, document.body) : null}
    {editing && typeof document !== 'undefined' ? createPortal(<div role="presentation" className="fixed inset-0 ui-modal-backdrop z-[90] flex items-center justify-center p-4" onMouseDown={(event)=>{if(event.target===event.currentTarget&&!busy)setEditing(null)}}><section role="dialog" aria-modal="true" aria-labelledby="settings-edit-title" className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-1)] bg-white p-5 text-[var(--text-1)] shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-white"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-extrabold uppercase tracking-[0.15em] text-[#98700b]">Settings</p><h2 id="settings-edit-title" className="mt-1 text-lg font-bold">Edit {editing.kind === 'expense' ? 'expense category' : editing.kind === 'payment' ? 'payment method' : editing.kind === 'category' ? 'product category' : editing.kind.replace('-', ' ')}</h2></div><button type="button" disabled={busy} onClick={()=>setEditing(null)} aria-label="Close edit form" className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border-1)] dark:border-white/10"><X size={17}/></button></div><form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={saveRecord}>{editing.kind==='location'?<div className="sm:col-span-2"><EntityPhotoField entityId={editing.id} photoId={locations.find((x)=>x.id===editing.id)?.photoId} source={{getPhoto:settingsAPI.getLocationPhoto}} value={editingPhoto} onChange={setEditingPhoto} label="Location" disabled={busy}/></div>:null}{Object.entries(editing.data).map(([key,value])=><label key={key} className={`${label} ${key==='description'||key==='bankDetails'?'sm:col-span-2':''}`}>{key==='managerId'?'Location manager':key.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase())}{key==='managerId'?<><Select className={field} value={String(value)} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:e.target.value}})}><option value="">No manager assigned</option>{locationManagers.map((member)=><option key={member.id} value={member.id}>{member.firstName} {member.lastName} · {member.roleName}</option>)}</Select><span className="mt-1 block text-xs font-normal text-[var(--text-3)]">Assign this team member to this location. The same person can manage multiple locations.</span></>:key==='budgetPeriod'?<Select className={field} value={String(value)} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:e.target.value}})}><option value="">No budget</option><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option></Select>:key==='budgetLimit'?<Input className={field} type="number" min="0" step="0.01" value={String(value)} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:e.target.value}})}/>:typeof value==='boolean'?<span className="mt-2 flex items-center gap-2 text-sm"><Checkbox checked={value} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:e.target.checked}})}/>{value?'Enabled':'Disabled'}</span>:key==='type'||key==='methodType'||key==='appliesTo'?<Select className={field} value={String(value)} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:e.target.value}})}>{(key==='type'?['WAREHOUSE','SHOP','STORE','BRANCH','DEPOT']:key==='methodType'?['CASH','BANK','MOBILE','CHEQUE','CREDIT','CUSTOM']:['SALES','PURCHASES','BOTH']).map(option=><option key={option}>{option}</option>)}</Select>:key==='description'||key==='bankDetails'?<Textarea rows={3} className={field} value={String(value)} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:e.target.value}})}/>:<Input className={field} type={typeof value==='number'?'number':'text'} step={key==='rate'||key==='conversionFactor'?'0.01':undefined} value={String(value)} onChange={(e)=>setEditing({...editing,data:{...editing.data,[key]:typeof value==='number'?Number(e.target.value):e.target.value}})}/>}</label>)}<div className="flex justify-end gap-2 sm:col-span-2"><button type="button" disabled={busy} onClick={()=>setEditing(null)} className="min-h-10 rounded-xl border border-[var(--border-1)] px-4 text-sm font-semibold dark:border-white/10">Cancel</button><button disabled={busy} className={button}>{busy?<Loader2 size={15} className="animate-spin"/>:<Save size={15}/>}Save changes</button></div></form></section></div>, document.body) : null}
  </div>;
}

function DataList({rows,busy}:{rows:Array<{id:string;title:string;detail:string;active:boolean;locked?:boolean;avatar?:React.ReactNode;onToggle:()=>void;onEdit?:()=>void;onDelete?:()=>void}>;busy:boolean}) {
  if (!rows.length) return <div className={`${card} py-10 text-center text-sm text-[var(--text-3)]`}>No records have been configured yet.</div>;
  return <div className="overflow-hidden rounded-2xl border border-[var(--border-1)] bg-white dark:border-white/10 dark:bg-[var(--surface-1)]">{rows.map((row,index)=><div key={row.id} className={`flex items-center justify-between gap-4 p-4 ${index?'border-t border-[#eceee9] dark:border-white/10':''}`}><div className="flex min-w-0 items-center gap-3">{row.avatar ?? null}<div className="min-w-0"><p className="truncate text-sm font-bold text-[var(--text-1)] dark:text-white">{row.title}</p><p className="mt-1 truncate text-xs text-[var(--text-3)] dark:text-white/50">{row.detail}</p></div></div><div className="flex shrink-0 items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${row.active?'bg-emerald-600 text-white dark:bg-emerald-500':'bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-white/75'}`}>{row.active?'ACTIVE':'INACTIVE'}</span>{row.onEdit&&!row.locked?<button type="button" disabled={busy} onClick={row.onEdit} aria-label={`Edit ${row.title}`} className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border-1)] text-[var(--text-3)] hover:bg-[var(--surface-2)] disabled:opacity-50 dark:border-white/10 dark:text-white/65"><Pencil size={15}/></button>:null}{!row.locked?<button type="button" disabled={busy} onClick={row.onToggle} aria-label={`${row.active?'Deactivate':'Activate'} ${row.title}`} className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border-1)] text-[var(--text-3)] hover:bg-[var(--surface-2)] disabled:opacity-50 dark:border-white/10 dark:text-white/65"><Power size={15}/></button>:null}{row.onDelete&&!row.locked?<button type="button" disabled={busy} onClick={row.onDelete} aria-label={`Delete ${row.title}`} className="grid h-9 w-9 place-items-center rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-300"><Trash2 size={15}/></button>:null}</div></div>)}</div>;
}

/** Budget fields for an expense category: both set, or (on edit) both cleared; the server checks the pair. */
function expenseBudgetInput(limit: unknown, period: unknown, clearWhenEmpty = false): { budgetLimit?: number | null; budgetPeriod?: string | null } {
  const limitText = String(limit ?? '').trim();
  const periodText = String(period ?? '').trim();
  if (!limitText && !periodText) return clearWhenEmpty ? { budgetLimit: null, budgetPeriod: null } : {};
  return { budgetLimit: limitText ? Number(limitText) : null, budgetPeriod: periodText || null };
}
