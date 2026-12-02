'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Mail, MessageSquare, Search, Send, Settings2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuthStore } from '@/store/authStore';
import { getApiError } from '@/lib/api';
import { collectionsAPI, type AgingResponse, type DebtorDetail, type DebtorListResponse, type PaymentInstructions, type Recommendation, type ReminderListResponse, type ReminderLogRow, type ReminderSchedule } from '@/lib/api/collections';
import { formatBusinessDate } from '@/lib/format/businessDate';
import { money } from '@/components/sales/SalesPrimitives';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const input = 'min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm text-[var(--text-1)] outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/70 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white';
const surface = 'rounded-xl border border-[var(--border-1)] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[var(--surface-1)]';
const btn = 'inline-flex min-h-10 items-center gap-2 rounded-md bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7600]';
const btnGhost = 'inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--border-1)] bg-white px-4 text-sm font-semibold text-[var(--text-1)] hover:bg-[var(--surface-2)] disabled:opacity-50 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80';
const stageLabel: Record<string, string> = { DUE_SOON: 'Due soon', DUE_DATE: 'Due today', EARLY_OVERDUE: 'Early overdue', OVERDUE: 'Overdue', LONG_OVERDUE: 'Long overdue' };
const statusClass: Record<string, string> = { SENT: 'bg-emerald-600 text-white', FAILED: 'bg-rose-600 text-white', SCHEDULED: 'bg-blue-600 text-white', CANCELLED: 'bg-slate-500 text-white', SKIPPED: 'bg-amber-500 text-amber-950' };
const riskClass: Record<string, string> = { LOW: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200', MEDIUM: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200', HIGH: 'bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-200', CRITICAL: 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200' };

type Tab = 'debtors' | 'recommendations' | 'history' | 'settings';

export default function CollectionsPage() {
  const permissions = useAuthStore((s) => s.user?.permissions ?? []);
  const canView = permissions.includes('collections.view');
  const canManage = permissions.includes('collections.manage');
  const canConfigure = permissions.includes('collections.configure');
  const [tab, setTab] = useState<Tab>('debtors');
  const [detail, setDetail] = useState<DebtorDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  if (!canView)
    return <div className="mx-auto w-full max-w-7xl p-4 sm:p-6"><section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm text-blue-950 dark:border-blue-900 dark:bg-[var(--surface-1)] dark:text-blue-100"><h1 className="text-lg font-bold">Collections access required</h1><p className="mt-1">Your account does not have permission to view collections.</p></section></div>;

  const openDetail = async (customerId: string) => {
    setDetailLoading(true);
    try { setDetail(await collectionsAPI.debtorDetail(customerId)); } catch { setDetail(null); }
    finally { setDetailLoading(false); }
  };

  return <div className="mx-auto w-full max-w-7xl p-4 sm:p-6">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">Finance</p>
        <h1 className="mt-1 text-2xl font-semibold text-[var(--text-1)] dark:text-white">Collections</h1>
        <p className="mt-1 text-sm text-[var(--text-3)] dark:text-white/60">Outstanding customer debt, reminders and recovery.</p>
      </div>
      <div className="flex gap-2">
        {(['debtors', 'recommendations', 'history', 'settings'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`min-h-10 rounded-md px-4 text-sm font-semibold capitalize ${tab === t ? 'bg-[#ff7600] text-white' : 'border border-[var(--border-1)] bg-white text-[var(--text-1)] dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white/80'}`}>{t === 'debtors' ? 'Debtors' : t === 'recommendations' ? 'Recommendations' : t === 'history' ? 'History' : 'Settings'}</button>
        ))}
      </div>
    </div>

    {tab === 'debtors' && <DebtorsTab canManage={canManage} onOpen={openDetail} />}
    {tab === 'recommendations' && <RecommendationsTab canManage={canManage} onSent={() => {}} />}
    {tab === 'history' && <HistoryTab />}
    {tab === 'settings' && (canConfigure ? <SettingsTab /> : <p className="text-sm text-[var(--text-3)]">You need the collections.configure permission to manage reminder schedules.</p>)}

    {detailLoading ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"><Loader2 className="animate-spin text-white" size={28} /></div> : null}
    {detail ? <DebtorDetailModal detail={detail} canManage={canManage} onClose={() => setDetail(null)} onChanged={() => openDetail(detail.customerId)} /> : null}
  </div>;
}

// ---------------- Debtors tab ----------------

function DebtorsTab({ canManage, onOpen }: { canManage: boolean; onOpen: (id: string) => void }) {
  const [res, setRes] = useState<DebtorListResponse | null>(null);
  const [aging, setAging] = useState<AgingResponse | null>(null);
  const [search, setSearch] = useState('');
  const [bucket, setBucket] = useState('');
  const [contactable, setContactable] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sendTarget, setSendTarget] = useState<DebtorListResponse['data'][number] | null>(null);
  const req = useRef(0);

  const load = useCallback(async () => {
    const id = ++req.current;
    setLoading(true); setError('');
    try {
      const [d, a] = await Promise.all([
        collectionsAPI.debtors({ search, bucket: bucket || undefined, contactable: contactable || undefined, sortBy: 'balance', sortOrder: 'desc', page, limit: 20 }),
        collectionsAPI.aging(),
      ]);
      if (id !== req.current) return;
      setRes(d); setAging(a);
    } catch (cause) { if (id === req.current) setError(getApiError(cause, 'Could not load debtors.')); }
    finally { if (id === req.current) setLoading(false); }
  }, [search, bucket, contactable, page]);
  useEffect(() => { void load(); }, [load]);

  const currency = res?.summary.currency || aging?.currency || 'TZS';
  const bucketLabels: Array<[keyof AgingResponse['buckets'], string]> = [['current', 'Current'], ['days30', '1–30 days'], ['days60', '31–60'], ['days90', '61–90'], ['days120Plus', '90+ days']];

  return <div className="space-y-4">
    {aging ? <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <div className={surface}><p className="text-xs font-semibold text-[var(--text-3)]">Total receivable</p><p className="mt-1 text-lg font-bold tabular-nums">{currency} {money(aging.total)}</p><p className="text-xs text-[var(--text-3)]">{aging.invoiceCount} open invoices</p></div>
      {bucketLabels.map(([k, label]) => <div key={k} className={surface}><p className="text-xs font-semibold text-[var(--text-3)]">{label}</p><p className="mt-1 text-lg font-bold tabular-nums">{currency} {money(aging.buckets[k])}</p></div>)}
    </div> : null}

    <div className={surface}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]" /><Input className={`${input} pl-9`} placeholder="Search name or code…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <Select className={`${input} w-auto`} value={bucket} onChange={(e) => { setBucket(e.target.value); setPage(1); }}>
          <option value="">All aging buckets</option><option value="current">Current</option><option value="30">1–30 days</option><option value="60">31–60 days</option><option value="90">61–90 days</option><option value="120">90+ days</option>
        </Select>
        <Select className={`${input} w-auto`} value={contactable} onChange={(e) => { setContactable(e.target.value); setPage(1); }}>
          <option value="">All customers</option><option value="contactable">Contactable</option><option value="opted_out">Opted out</option>
        </Select>
        <MatchPaymentBox currency={currency} />
      </div>
      {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="text-xs uppercase text-[var(--text-3)]"><tr><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Contact</th><th className="px-3 py-2 text-right">Debt</th><th className="px-3 py-2 text-right">Invoices</th><th className="px-3 py-2 text-right">Oldest due</th><th className="px-3 py-2 text-right">Days overdue</th><th className="px-3 py-2">Risk</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th></tr></thead>
          <tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
            {loading ? <tr><td colSpan={9} className="px-3 py-8 text-center"><Loader2 className="inline animate-spin" size={18} /></td></tr>
              : !res?.data.length ? <tr><td colSpan={9} className="px-3 py-8"><EmptyState compact title="No outstanding debtors match these filters." /></td></tr>
              : res.data.map((row) => <tr key={row.customerId} className="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/10">
                <td className="px-3 py-2.5"><button className="font-semibold text-[var(--text-1)] underline-offset-2 hover:underline dark:text-emerald-200" onClick={() => onOpen(row.customerId)}>{row.name}</button><div className="text-xs text-[var(--text-3)]">{row.customerCode}</div></td>
                <td className="px-3 py-2.5 text-xs"><div className="break-all">{row.phone}</div><div className="max-w-44 truncate text-[var(--text-3)]" title={row.email}>{row.email}</div></td>
                <td className="px-3 py-2.5 text-right font-bold tabular-nums">{currency} {money(row.debt)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.invoiceCount}</td>
                <td className="px-3 py-2.5 text-right text-xs">{row.oldestDueDate ? formatBusinessDate(row.oldestDueDate) : '—'}</td>
                <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${row.maxDaysOverdue > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-[var(--text-2)]'}`}>{row.maxDaysOverdue}</td>
                <td className="px-3 py-2.5"><span className={`rounded-md px-2 py-1 text-[11px] font-bold ${riskClass[row.riskLevel] || riskClass.LOW}`} title={`Risk score ${row.riskScore}/100`}>{row.riskLevel} · {row.riskScore}</span></td>
                <td className="px-3 py-2.5">{row.optedOut ? <span className="rounded-md bg-slate-200 px-2 py-1 text-[11px] font-bold text-slate-700 dark:bg-white/10 dark:text-white/70">Opted out</span> : !row.contactable ? <span className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">No contact</span> : <span className="rounded-md bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">Contactable</span>}</td>
                <td className="px-3 py-2.5 text-right"><div className="flex justify-end gap-1">
                  <button title="View debt detail" onClick={() => onOpen(row.customerId)} className="rounded-md px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40">Detail</button>
                  {canManage ? <button title="Send reminder" onClick={() => setSendTarget(row)} className="rounded-md px-2 py-1 text-xs font-semibold text-[#ff7600] hover:bg-orange-50 dark:hover:bg-orange-950/30">Remind</button> : null}
                </div></td>
              </tr>)}
          </tbody>
        </table>
      </div>
      {res && res.totalPages > 1 ? <div className="mt-3 flex items-center justify-between text-sm">
        <span className="text-[var(--text-3)]">Page {res.page} of {res.totalPages} · {res.total} debtors</span>
        <div className="flex gap-1">
          <button className={btnGhost} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={15} />Prev</button>
          <button className={btnGhost} disabled={page >= res.totalPages} onClick={() => setPage((p) => p + 1)}>Next<ChevronRight size={15} /></button>
        </div>
      </div> : null}
    </div>
    {sendTarget ? <SendReminderModal debtor={sendTarget} onClose={() => setSendTarget(null)} onSent={() => { setSendTarget(null); void load(); }} /> : null}
  </div>;
}

// ---------------- Match incoming payment ----------------

function MatchPaymentBox({ currency }: { currency: string }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<{ invoiceId: string; invoiceNumber: string; customerName: string; customerCode: string; balance: number; dueDate: string | null }> | null>(null);
  const [open, setOpen] = useState(false);
  const req = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); setOpen(false); return; }
    const id = ++req.current;
    const t = window.setTimeout(() => {
      collectionsAPI.matchPayment(q)
        .then((r) => { if (id === req.current) { setResults(r.data); setOpen(true); } })
        .catch(() => { if (id === req.current) { setResults([]); setOpen(true); } });
    }, 400);
    return () => window.clearTimeout(t);
  }, [query]);

  return <div className="relative w-full sm:w-72">
    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]" />
    <Input className={`${input} pl-9`} placeholder="Match incoming payment…" value={query}
      onChange={(e) => setQuery(e.target.value)}
      onFocus={() => { if (results?.length) setOpen(true); }}
      onBlur={() => window.setTimeout(() => setOpen(false), 150)} />
    {open && query.trim().length >= 2 ? <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-[var(--border-1)] bg-white shadow-lg dark:border-white/10 dark:bg-[var(--surface-0)]">
      {results === null ? <p className="px-3 py-2.5 text-xs text-[var(--text-3)]">Searching…</p>
        : results.length === 0 ? <p className="px-3 py-2.5 text-xs text-[var(--text-3)]">No matching open invoice found.</p>
        : results.map((r) => <Link key={r.invoiceId} href={`/dashboard/sales/invoices/${r.invoiceId}`}
            className="block px-3 py-2 hover:bg-[var(--surface-2)] dark:hover:bg-white/5" onClick={() => { setOpen(false); setQuery(''); setResults(null); }}>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-[var(--text-1)] dark:text-white">{r.invoiceNumber}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-[#ff7600]">{currency} {money(r.balance)}</span>
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">{r.customerName} · {r.customerCode}{r.dueDate ? ` · due ${formatBusinessDate(r.dueDate)}` : ''}</p>
          </Link>)}
    </div> : null}
  </div>;
}

// ---------------- Send reminder modal ----------------

function SendReminderModal({ debtor, onClose, onSent }: { debtor: DebtorListResponse['data'][number]; onClose: () => void; onSent: () => void }) {
  const [channel, setChannel] = useState<'EMAIL' | 'SMS'>(debtor.preferredChannel || (debtor.email ? 'EMAIL' : 'SMS'));
  const [language, setLanguage] = useState<'sw' | 'en'>(debtor.preferredLanguage || 'sw');
  const [invoiceId, setInvoiceId] = useState('');
  const [invoices, setInvoices] = useState<Array<{ invoiceId: string; invoiceNumber: string; balance: number }>>([]);
  const [preview, setPreview] = useState<{ subject?: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [force, setForce] = useState(false);

  useEffect(() => {
    collectionsAPI.debtorDetail(debtor.customerId).then((d) => setInvoices(d.invoices.map((i) => ({ invoiceId: i.invoiceId, invoiceNumber: i.invoiceNumber, balance: i.balance })))).catch(() => {});
    collectionsAPI.templates().then(({ data }) => {
      const stage = debtor.maxDaysOverdue >= 30 ? 'LONG_OVERDUE' : debtor.maxDaysOverdue > 7 ? 'OVERDUE' : debtor.maxDaysOverdue > 0 ? 'EARLY_OVERDUE' : 'DUE_DATE';
      const t = data.find((x) => x.stage === stage && x.channel === channel && x.language === language) || data[0];
      if (t) setPreview({ subject: t.subject, body: t.body });
    }).catch(() => {});
  }, [debtor.customerId, debtor.maxDaysOverdue, channel, language]);

  const send = async () => {
    setBusy(true); setError('');
    try {
      const res = await collectionsAPI.sendReminders([{ customerId: debtor.customerId, invoiceId: invoiceId || undefined, channel, language, stage: undefined }], force);
      if (res.failed && !res.sent) throw new Error(res.results[0]?.error || 'Send failed');
      onSent();
    } catch (cause) { setError(getApiError(cause, 'Could not send reminder.')); }
    finally { setBusy(false); }
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
    <div className={`${surface} w-full max-w-lg`} onClick={(e) => e.stopPropagation()}>
      <h2 className="text-lg font-bold">Send payment reminder</h2>
      <p className="mt-1 text-sm text-[var(--text-3)]">{debtor.name} · debt {debtor.debt.toLocaleString()} TZS · {debtor.invoiceCount} invoice(s)</p>
      {debtor.optedOut ? <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">This customer opted out of reminders. Enable force to override.</p> : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold">Channel<Select className={input} value={channel} onChange={(e) => setChannel(e.target.value as 'EMAIL' | 'SMS')}><option value="EMAIL">Email</option><option value="SMS">SMS</option></Select></label>
        <label className="text-xs font-semibold">Language<Select className={input} value={language} onChange={(e) => setLanguage(e.target.value as 'sw' | 'en')}><option value="sw">Kiswahili</option><option value="en">English</option></Select></label>
        <label className="text-xs font-semibold sm:col-span-2">Invoice (optional — blank sends account summary)<Select className={input} value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}><option value="">All open invoices</option>{invoices.map((i) => <option key={i.invoiceId} value={i.invoiceId}>{i.invoiceNumber} — {i.balance.toLocaleString()}</option>)}</Select></label>
      </div>
      {preview ? <div className="mt-4 rounded-lg border border-[var(--border-1)] bg-[var(--surface-2)] p-3 text-xs dark:border-white/10"><p className="font-bold">{preview.subject || '(SMS)'}</p><pre className="mt-2 whitespace-pre-wrap font-sans text-[var(--text-2)]">{preview.body}</pre></div> : <p className="mt-4 text-xs text-[var(--text-3)]">Loading preview…</p>}
      {error ? <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
      <label className="mt-3 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Force send (override opt-out/cooldown)</label>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button className={btn} disabled={busy || (channel === 'EMAIL' ? !debtor.email : !debtor.phone)} onClick={() => void send()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}Send</button>
      </div>
    </div>
  </div>;
}

// ---------------- Recommendations tab ----------------

function RecommendationsTab({ canManage }: { canManage: boolean; onSent: () => void }) {
  const [res, setRes] = useState<{ data: Recommendation[]; currency: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [sendResult, setSendResult] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setRes(await collectionsAPI.recommendations()); }
    catch (cause) { setError(getApiError(cause, 'Could not load recommendations.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = (key: string) => setSelected((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });

  const bulkSend = async () => {
    if (!res) return;
    setBusy(true); setSendResult('');
    const items = res.data.filter((r) => selected.has(`${r.customerId}:${r.invoiceId}`) && r.eligible).map((r) => ({ customerId: r.customerId, invoiceId: r.invoiceId, channel: r.channel, language: r.language, stage: r.stage }));
    try {
      const out = await collectionsAPI.sendReminders(items);
      setSendResult(`Sent ${out.sent}, failed ${out.failed}.`);
      setSelected(new Set());
      void load();
    } catch (cause) { setSendResult(getApiError(cause, 'Bulk send failed.')); }
    finally { setBusy(false); }
  };

  const eligibleCount = res?.data.filter((r) => r.eligible).length || 0;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-[var(--text-3)]">{res ? `${res.data.length} suggested reminders · ${eligibleCount} ready to send` : ''}</p>
      {canManage && selected.size ? <button className={btn} disabled={busy} onClick={() => void bulkSend()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}Send selected ({selected.size})</button> : null}
    </div>
    {sendResult ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">{sendResult}</p> : null}
    {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
    <div className={surface}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="text-xs uppercase text-[var(--text-3)]"><tr>{canManage ? <th className="px-3 py-2"></th> : null}<th className="px-3 py-2">Customer</th><th className="px-3 py-2">Invoice</th><th className="px-3 py-2 text-right">Balance</th><th className="px-3 py-2 text-right">Days late</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Channel</th><th className="px-3 py-2">Message preview</th><th className="px-3 py-2">Status</th></tr></thead>
          <tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
            {loading ? <tr><td colSpan={9} className="px-3 py-8 text-center"><Loader2 className="inline animate-spin" size={18} /></td></tr>
              : !res?.data.length ? <tr><td colSpan={9} className="px-3 py-8"><EmptyState compact title="Nothing needs attention right now." description="Reminders appear here as invoices approach or pass their due date." /></td></tr>
              : res.data.map((r) => {
                const key = `${r.customerId}:${r.invoiceId}`;
                return <tr key={key} className="align-top">
                  {canManage ? <td className="px-3 py-2.5"><input type="checkbox" disabled={!r.eligible} checked={selected.has(key)} onChange={() => toggle(key)} /></td> : null}
                  <td className="px-3 py-2.5"><div className="font-semibold">{r.customerName}</div><div className="text-xs text-[var(--text-3)]">{r.customerCode}</div></td>
                  <td className="px-3 py-2.5 text-xs">{r.invoiceNumber}<div className="text-[var(--text-3)]">due {formatBusinessDate(r.dueDate)}</div></td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">{r.currency} {money(r.balance)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.daysOverdue}</td>
                  <td className="px-3 py-2.5"><span className={`rounded-md px-2 py-1 text-[11px] font-bold ${r.daysOverdue > 30 ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200' : r.daysOverdue > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200' : 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200'}`}>{stageLabel[r.stage]}</span></td>
                  <td className="px-3 py-2.5"><span className="inline-flex items-center gap-1 text-xs font-semibold">{r.channel === 'EMAIL' ? <Mail size={13} /> : <MessageSquare size={13} />}{r.channel}{r.language === 'sw' ? ' · SW' : ' · EN'}</span></td>
                  <td className="max-w-72 px-3 py-2.5"><p className="truncate text-xs text-[var(--text-2)]" title={r.body}>{r.body}</p>{r.blockers.length ? <p className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">{r.blockers[0]}</p> : null}</td>
                  <td className="px-3 py-2.5">{r.optedOut ? <span className="text-[11px] font-bold text-slate-500">Opted out</span> : r.eligible ? <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300">Ready</span> : <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600"><AlertTriangle size={11} />Blocked</span>}</td>
                </tr>;
              })}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}

// ---------------- History tab ----------------

function HistoryTab() {
  const [res, setRes] = useState<ReminderListResponse | null>(null);
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<ReminderLogRow | null>(null);

  useEffect(() => {
    setLoading(true); setError('');
    collectionsAPI.reminders({ status: status || undefined, channel: channel || undefined, page, limit: 25 })
      .then(setRes).catch((c) => setError(getApiError(c, 'Could not load reminder history.'))).finally(() => setLoading(false));
  }, [status, channel, page]);

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <Select className={`${input} w-auto`} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{['SENT', 'FAILED', 'SCHEDULED', 'CANCELLED', 'SKIPPED'].map((s) => <option key={s}>{s}</option>)}</Select>
      <Select className={`${input} w-auto`} value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }}><option value="">All channels</option><option value="EMAIL">Email</option><option value="SMS">SMS</option></Select>
    </div>
    {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
    <div className={surface}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="text-xs uppercase text-[var(--text-3)]"><tr><th className="px-3 py-2">Sent at</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Invoice</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Channel</th><th className="px-3 py-2">Origin</th><th className="px-3 py-2">Balance</th><th className="px-3 py-2">Status</th><th className="px-3 py-2"></th></tr></thead>
          <tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
            {loading ? <tr><td colSpan={9} className="px-3 py-8 text-center"><Loader2 className="inline animate-spin" size={18} /></td></tr>
              : !res?.data.length ? <tr><td colSpan={9} className="px-3 py-8"><EmptyState compact title="No reminders sent yet." /></td></tr>
              : res.data.map((r) => <tr key={r.id}>
                <td className="px-3 py-2.5 text-xs">{r.sentAt ? new Date(r.sentAt).toLocaleString() : '—'}</td>
                <td className="px-3 py-2.5 font-semibold">{r.customer?.name || r.customerId}</td>
                <td className="px-3 py-2.5 text-xs">{r.invoice?.invoiceNumber || 'Account'}</td>
                <td className="px-3 py-2.5 text-xs">{stageLabel[r.stage] || r.stage}</td>
                <td className="px-3 py-2.5 text-xs">{r.channel} · {r.language?.toUpperCase()}</td>
                <td className="px-3 py-2.5 text-xs">{r.origin}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.balanceAtSend != null ? money(r.balanceAtSend) : '—'}</td>
                <td className="px-3 py-2.5"><span className={`rounded-md px-2 py-1 text-[11px] font-bold ${statusClass[r.status] || 'bg-slate-200 text-slate-700'}`}>{r.status}</span>{r.failureReason ? <div className="mt-1 max-w-48 truncate text-[11px] text-rose-600" title={r.failureReason}>{r.failureReason}</div> : null}</td>
                <td className="px-3 py-2.5"><button className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300" onClick={() => setOpen(r)}>View</button></td>
              </tr>)}
          </tbody>
        </table>
      </div>
      {res && res.totalPages > 1 ? <div className="mt-3 flex items-center justify-between text-sm"><span className="text-[var(--text-3)]">Page {res.page} of {res.totalPages}</span><div className="flex gap-1"><button className={btnGhost} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button><button className={btnGhost} disabled={page >= res.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button></div></div> : null}
    </div>
    {open ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(null)}><div className={`${surface} w-full max-w-lg`} onClick={(e) => e.stopPropagation()}>
      <h2 className="text-lg font-bold">Reminder detail</h2>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <dt className="text-[var(--text-3)]">Customer</dt><dd className="font-semibold">{open.customer?.name}</dd>
        <dt className="text-[var(--text-3)]">Invoice</dt><dd>{open.invoice?.invoiceNumber || 'Account summary'}</dd>
        <dt className="text-[var(--text-3)]">Stage / channel</dt><dd>{stageLabel[open.stage]} · {open.channel} ({open.language?.toUpperCase()})</dd>
        <dt className="text-[var(--text-3)]">Status</dt><dd>{open.status}{open.failureReason ? ` — ${open.failureReason}` : ''}</dd>
        <dt className="text-[var(--text-3)]">Sent by</dt><dd>{open.sentByUser ? `${open.sentByUser.firstName} ${open.sentByUser.lastName}` : open.origin === 'AUTOMATIC' ? 'Automation' : '—'}</dd>
        <dt className="text-[var(--text-3)]">Provider ID</dt><dd className="break-all text-xs">{open.providerId || '—'}</dd>
      </dl>
      <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--surface-2)] p-3 text-xs dark:bg-[var(--surface-0)]">{open.body}</pre>
      <div className="mt-4 flex justify-end"><button className={btnGhost} onClick={() => setOpen(null)}>Close</button></div>
    </div></div> : null}
  </div>;
}

// ---------------- Settings tab ----------------

function SettingsTab() {
  const [s, setS] = useState<ReminderSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { collectionsAPI.schedule().then(setS).catch(() => {}).finally(() => setLoading(false)); }, []);
  if (loading) return <p className="text-sm text-[var(--text-3)]"><Loader2 className="inline animate-spin" size={15} /> Loading…</p>;
  if (!s) return <p className="text-sm text-rose-600">Could not load schedule settings.</p>;

  const set = <K extends keyof ReminderSchedule>(k: K, v: ReminderSchedule[K]) => setS({ ...s, [k]: v });
  const save = async () => {
    setSaving(true); setMsg('');
    try { setS(await collectionsAPI.updateSchedule(s)); setMsg('Schedule saved.'); }
    catch (c) { setMsg(getApiError(c, 'Could not save schedule.')); }
    finally { setSaving(false); }
  };

  return <div className={`${surface} max-w-3xl space-y-4`}>
    <div className="flex items-center justify-between"><div><h2 className="text-base font-bold">Reminder automation</h2><p className="text-xs text-[var(--text-3)]">Business timezone: {s.timezone}. The scheduler runs hourly and only sends inside the configured rules below.</p></div>
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={s.enabled} onChange={(e) => set('enabled', e.target.checked)} />Enabled</label></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Num label="Due soon — days before due date" value={s.dueSoonDays} onChange={(v) => set('dueSoonDays', v)} />
      <Num label="Early overdue — up to days" value={s.earlyOverdueDays} onChange={(v) => set('earlyOverdueDays', v)} />
      <Num label="Long overdue — from days" value={s.longOverdueDays} onChange={(v) => set('longOverdueDays', v)} />
      <Num label="Overdue repeat interval (days)" value={s.overdueIntervalDays} onChange={(v) => set('overdueIntervalDays', v)} />
      <Num label="Max reminders per invoice" value={s.maxRemindersPerInvoice} onChange={(v) => set('maxRemindersPerInvoice', v)} />
      <Num label="Max reminders per customer" value={s.maxRemindersPerCustomer} onChange={(v) => set('maxRemindersPerCustomer', v)} />
      <Num label="Cooldown between reminders (hours)" value={s.cooldownHours} onChange={(v) => set('cooldownHours', v)} />
      <label className="text-xs font-semibold">Default language<Select className={input} value={s.defaultLanguage} onChange={(e) => set('defaultLanguage', e.target.value as 'sw' | 'en')}><option value="sw">Kiswahili</option><option value="en">English</option></Select></label>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Check label="Email channel enabled" checked={s.emailEnabled} onChange={(v) => set('emailEnabled', v)} />
      <Check label="SMS channel enabled" checked={s.smsEnabled} onChange={(v) => set('smsEnabled', v)} />
      <Check label="Working hours only" checked={s.workingHoursOnly} onChange={(v) => set('workingHoursOnly', v)} />
      <Check label="Skip weekends" checked={s.skipWeekends} onChange={(v) => set('skipWeekends', v)} />
      <Num label="Work start hour (0–23)" value={s.workStartHour} onChange={(v) => set('workStartHour', v)} />
      <Num label="Work end hour (0–23)" value={s.workEndHour} onChange={(v) => set('workEndHour', v)} />
    </div>
    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Automation sends real SMS/email through the configured providers. Enable only after confirming provider settings under Notifications → Providers.</p>
    <div className="flex items-center gap-3"><button className={btn} disabled={saving} onClick={() => void save()}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Settings2 size={15} />}Save schedule</button>{msg ? <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{msg}</span> : null}</div>
    <PaymentInstructionsCard />
  </div>;
}

const PAY_FIELDS: Array<{ key: keyof PaymentInstructions; label: string; placeholder: string }> = [
  { key: 'mpesaPaybill', label: 'M-Pesa Paybill', placeholder: 'e.g. 123456' },
  { key: 'mpesaTill', label: 'M-Pesa Till Number', placeholder: 'e.g. 567890' },
  { key: 'tigoPesa', label: 'Tigo Pesa Number', placeholder: 'e.g. 0655XXXXXX' },
  { key: 'airtelMoney', label: 'Airtel Money Number', placeholder: 'e.g. 0782XXXXXX' },
  { key: 'halotelPesa', label: 'Halotel Pesa Number', placeholder: 'e.g. 0622XXXXXX' },
  { key: 'bankName', label: 'Bank Name', placeholder: 'e.g. CRDB Bank' },
  { key: 'bankAccount', label: 'Bank Account', placeholder: 'e.g. 0150XXXXXXXX' },
  { key: 'accountName', label: 'Account Name', placeholder: 'Name shown to payer' },
  { key: 'customNote', label: 'Custom payment note', placeholder: 'Extra instructions shown in reminders' },
];

function PaymentInstructionsCard() {
  const [instr, setInstr] = useState<PaymentInstructions>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    collectionsAPI.paymentInstructions()
      .then((d) => { if (d) setInstr(d); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true); setMsg('');
    try {
      const clean = Object.fromEntries(Object.entries(instr).filter(([, v]) => typeof v === 'string' && v.trim())) as PaymentInstructions;
      await collectionsAPI.updatePaymentInstructions(clean);
      setMsg('Payment instructions saved — reminders will now include "How to pay" details.');
    } catch (c) { setMsg(getApiError(c, 'Could not save payment instructions.')); }
    finally { setSaving(false); }
  };

  if (loading) return null;
  return <div className="mt-6 rounded-xl border border-[var(--border-1)] p-4 dark:border-white/10">
    <h3 className="text-sm font-bold">Payment instructions in reminders</h3>
    <p className="mt-1 text-xs text-[var(--text-3)]">Fill in the mobile money / bank details customers should use. These are appended to every SMS and email reminder automatically.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {PAY_FIELDS.map((f) => (
        <label key={f.key} className={`text-xs font-semibold ${f.key === 'customNote' ? 'sm:col-span-2' : ''}`}>
          {f.label}
          <Input className={`${input} mt-1`} placeholder={f.placeholder} value={instr[f.key] || ''} onChange={(e) => setInstr({ ...instr, [f.key]: e.target.value })} />
        </label>
      ))}
    </div>
    <div className="mt-3 flex items-center gap-3">
      <button className={btnGhost} disabled={saving} onClick={() => void save()}>{saving ? <Loader2 size={15} className="animate-spin" /> : null}Save payment instructions</button>
      {msg ? <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{msg}</span> : null}
    </div>
  </div>;
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <label className="text-xs font-semibold">{label}<Input type="number" className={`${input} mt-1`} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

// ---------------- Debtor detail modal ----------------

function DebtorDetailModal({ detail, canManage, onClose, onChanged }: { detail: DebtorDetail; canManage: boolean; onClose: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const opt = async () => {
    setBusy(true); setMsg('');
    try {
      if (detail.preference?.optedOut) await collectionsAPI.optIn(detail.customerId);
      else await collectionsAPI.optOut(detail.customerId, 'Opted out via collections dashboard');
      onChanged();
    } catch (c) { setMsg(getApiError(c, 'Could not update opt-out.')); }
    finally { setBusy(false); }
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
    <div className={`${surface} max-h-[90vh] w-full max-w-3xl overflow-y-auto`} onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-bold">{detail.name}</h2><p className="text-sm text-[var(--text-3)]">{detail.customerCode} · {detail.phone} · {detail.email}</p>
          {detail.riskLevel ? <p className="mt-1.5 flex items-center gap-2 text-xs"><span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${riskClass[detail.riskLevel]}`}>Risk: {detail.riskLevel} · {detail.riskScore}/100</span>{detail.creditLimit ? <span className="text-[var(--text-3)]">Credit limit: TZS {money(detail.creditLimit)}</span> : null}</p> : null}</div>
        <div className="flex gap-2">
          {canManage ? <button className={btnGhost} disabled={busy} onClick={() => void opt()}>{detail.preference?.optedOut ? 'Opt back in' : 'Opt out'}</button> : null}
          <Link href={`/dashboard/customers/${detail.customerId}`} className={btnGhost}>Customer profile</Link>
          <button className={btnGhost} onClick={onClose}>Close</button>
        </div>
      </div>
      {msg ? <p className="mt-2 text-xs text-rose-600">{msg}</p> : null}
      {detail.preference?.optedOut ? <p className="mt-2 rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs font-semibold text-slate-700 dark:border-white/15 dark:bg-white/5 dark:text-white/70">Opted out{detail.preference.optedOutAt ? ` on ${new Date(detail.preference.optedOutAt).toLocaleDateString()}` : ''}{detail.preference.optOutReason ? ` — ${detail.preference.optOutReason}` : ''}</p> : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        {[['Total debt', detail.debt], ['Invoice debt', detail.invoiceDebt ?? 0], ['Open invoices', detail.invoiceCount], ['Max days overdue', detail.maxDaysOverdue ?? 0]].map(([l, v]) => <div key={String(l)} className="rounded-lg border border-[var(--border-1)] p-3 dark:border-white/10"><p className="text-[11px] text-[var(--text-3)]">{l}</p><p className="mt-1 text-sm font-bold tabular-nums">{typeof v === 'number' && l !== 'Open invoices' && l !== 'Max days overdue' ? `TZS ${money(Number(v))}` : v}</p></div>)}
      </div>
      <h3 className="mt-5 text-sm font-bold">Open invoices</h3>
      <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs">
        <thead className="text-[var(--text-3)]"><tr><th className="px-2 py-1.5">Invoice</th><th className="px-2 py-1.5">Due date</th><th className="px-2 py-1.5 text-right">Balance</th><th className="px-2 py-1.5 text-right">Days late</th><th className="px-2 py-1.5">Stage</th></tr></thead>
        <tbody className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">{detail.invoices.map((i) => <tr key={i.invoiceId}><td className="px-2 py-1.5 font-semibold">{i.invoiceNumber}</td><td className="px-2 py-1.5">{i.dueDate ? formatBusinessDate(i.dueDate) : '—'}</td><td className="px-2 py-1.5 text-right tabular-nums">TZS {money(i.balance)}</td><td className="px-2 py-1.5 text-right tabular-nums">{i.daysOverdue}</td><td className="px-2 py-1.5">{i.stage ? stageLabel[i.stage] : '—'}</td></tr>)}</tbody>
      </table></div>
      <h3 className="mt-5 text-sm font-bold">Reminder history</h3>
      <div className="mt-2 space-y-1.5">{detail.reminders.length ? detail.reminders.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-1)] px-3 py-2 text-xs dark:border-white/10">
        <span>{r.sentAt ? new Date(r.sentAt).toLocaleString() : '—'} · {r.channel} · {stageLabel[r.stage] || r.stage} · {r.origin}</span>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${statusClass[r.status] || 'bg-slate-200 text-slate-700'}`}>{r.status}</span>
      </div>) : <p className="text-xs text-[var(--text-3)]">No reminders sent to this customer yet.</p>}</div>
    </div>
  </div>;
}
