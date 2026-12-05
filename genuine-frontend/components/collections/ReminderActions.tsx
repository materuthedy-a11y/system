'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Mail, MessageSquare, Send } from 'lucide-react';
import { collectionsAPI, type ReminderChannel, type ReminderLogRow } from '@/lib/api/collections';
import { getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';
import { useAuthStore } from '@/store/authStore';
import { money } from '@/components/sales/SalesPrimitives';
import { Select } from '@/components/ui/forms/select';

const input = 'min-h-10 w-full rounded-lg border border-[var(--border-1)] bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/70 dark:border-white/15 dark:bg-[var(--surface-0)] dark:text-white';
const btn = 'inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[#ff7600] px-3 text-sm font-semibold text-white hover:bg-[#e96d00] disabled:opacity-50';
const btnGhost = 'inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-1)] px-3 text-sm font-semibold hover:bg-[var(--surface-2)] disabled:opacity-50 dark:border-white/15 dark:bg-[var(--surface-0)]';
const stageLabel: Record<string, string> = { DUE_SOON: 'Due soon', DUE_DATE: 'Due today', EARLY_OVERDUE: 'Early overdue', OVERDUE: 'Overdue', LONG_OVERDUE: 'Long overdue' };
const statusClass: Record<string, string> = { SENT: 'bg-emerald-600 text-white', FAILED: 'bg-rose-600 text-white', SCHEDULED: 'bg-blue-600 text-white', CANCELLED: 'bg-slate-500 text-white', SKIPPED: 'bg-amber-500 text-amber-950' };

export function ReminderActions({
  customerId,
  customerName,
  invoiceId,
  currency = 'TZS',
  canManage,
}: {
  customerId: string;
  customerName?: string;
  invoiceId?: string;
  currency?: string;
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pref, setPref] = useState<{ optedOut: boolean; preferredChannel: string; preferredLanguage: string } | null>(null);
  const [history, setHistory] = useState<ReminderLogRow[]>([]);
  const [busy, setBusy] = useState(false);
  // Reminder history is optional on invoice/customer pages; without collections access the
  // panel is hidden instead of calling endpoints that can only fail (and toast) with 403.
  const canView = useAuthStore((state) => state.user?.permissions?.includes('collections.view') ?? false);

  const load = () => {
    if (!canView) return;
    collectionsAPI.reminders({ customerId, limit: 10 })
      .then((r) => setHistory(r.data))
      .catch(() => {});
    collectionsAPI.debtorDetail(customerId)
      .then((d) => setPref(d.preference))
      .catch(() => {});
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [customerId, canView]);

  const toggleOptOut = async () => {
    setBusy(true);
    try {
      if (pref?.optedOut) await collectionsAPI.optIn(customerId);
      else await collectionsAPI.optOut(customerId, 'Opted out from customer page');
      notify.success(pref?.optedOut ? 'Customer opted back in.' : 'Customer opted out of reminders.');
      load();
    } catch (cause) {
      notify.error(getApiError(cause, 'Could not update reminder preference.'));
    } finally {
      setBusy(false);
    }
  };

  if (!canView) return null;

  return (
    <div className="rounded-xl border border-[var(--border-1)] bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[var(--surface-0)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-1)] dark:text-white">Debt reminders</h3>
          <p className="text-xs text-[var(--text-3)] dark:text-white/55">
            {pref?.optedOut ? 'Customer opted out of reminders.' : 'Send SMS or email payment reminders.'}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            <button type="button" className={btnGhost} disabled={busy} onClick={() => void toggleOptOut()}>
              {pref?.optedOut ? 'Opt back in' : 'Opt out'}
            </button>
            <button type="button" className={btn} onClick={() => setOpen(true)}>
              <Send size={14} /> Send reminder
            </button>
          </div>
        ) : null}
      </div>
      {history.length ? (
        <ul className="mt-3 space-y-1.5">
          {history.slice(0, 5).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-1)] px-3 py-1.5 text-xs dark:border-white/10">
              <span>
                {r.sentAt ? new Date(r.sentAt).toLocaleString() : '—'} · {r.channel} · {stageLabel[r.stage] || r.stage}
                {r.balanceAtSend != null ? ` · ${currency} ${money(r.balanceAtSend)}` : ''}
              </span>
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${statusClass[r.status] || 'bg-slate-200 text-slate-700'}`}>{r.status}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-[var(--text-3)] dark:text-white/55">No reminders sent yet.</p>
      )}
      {open ? (
        <ReminderModal
          customerId={customerId}
          customerName={customerName}
          invoiceId={invoiceId}
          currency={currency}
          defaultChannel={(pref?.preferredChannel as ReminderChannel) || undefined}
          defaultLanguage={(pref?.preferredLanguage as 'sw' | 'en') || undefined}
          optedOut={pref?.optedOut}
          onClose={() => setOpen(false)}
          onSent={() => { setOpen(false); load(); }}
        />
      ) : null}
    </div>
  );
}

function ReminderModal({
  customerId,
  customerName,
  invoiceId,
  defaultChannel,
  defaultLanguage,
  optedOut,
  onClose,
  onSent,
}: {
  customerId: string;
  customerName?: string;
  invoiceId?: string;
  currency: string;
  defaultChannel?: ReminderChannel;
  defaultLanguage?: 'sw' | 'en';
  optedOut?: boolean;
  onClose: () => void;
  onSent: () => void;
}) {
  const [channel, setChannel] = useState<ReminderChannel>(defaultChannel || 'EMAIL');
  const [language, setLanguage] = useState<'sw' | 'en'>(defaultLanguage || 'sw');
  const [preview, setPreview] = useState<{ subject?: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [force, setForce] = useState(false);

  useEffect(() => {
    collectionsAPI.templates()
      .then(({ data }) => {
        const stage = 'EARLY_OVERDUE';
        const t =
          data.find((x) => x.stage === stage && x.channel === channel && x.language === language) ||
          data.find((x) => x.channel === channel && x.language === language) ||
          data[0];
        if (t) setPreview({ subject: t.subject, body: t.body });
      })
      .catch(() => {});
  }, [channel, language]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await collectionsAPI.sendReminders(
        [{ customerId, invoiceId, channel, language }],
        force,
      );
      if (res.failed && !res.sent) throw new Error(res.results[0]?.error || 'Send failed');
      notify.success('Reminder queued for delivery.');
      onSent();
    } catch (cause) {
      setError(getApiError(cause, 'Could not send reminder.'));
    } finally {
      setBusy(false);
    }
  };

  return typeof document !== 'undefined' ? createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-xl border border-[var(--border-1)] bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)]">
        <h2 className="text-lg font-bold text-[var(--text-1)] dark:text-white">Send payment reminder</h2>
        <p className="mt-1 text-sm text-[var(--text-3)]">{customerName || 'Customer'}{invoiceId ? ' · this invoice' : ' · all open invoices'}</p>
        {optedOut ? <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">Customer opted out — enable force to override.</p> : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold">Channel<Select className={input} value={channel} onChange={(e) => setChannel(e.target.value as ReminderChannel)}><option value="EMAIL">Email</option><option value="SMS">SMS</option></Select></label>
          <label className="text-xs font-semibold">Language<Select className={input} value={language} onChange={(e) => setLanguage(e.target.value as 'sw' | 'en')}><option value="sw">Kiswahili</option><option value="en">English</option></Select></label>
        </div>
        {preview ? <div className="mt-4 rounded-lg border border-[var(--border-1)] bg-[var(--surface-2)] p-3 text-xs dark:border-white/10"><p className="font-bold">{preview.subject || '(SMS)'}</p><pre className="mt-2 whitespace-pre-wrap font-sans text-[var(--text-2)]">{preview.body}</pre></div> : null}
        {error ? <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
        <label className="mt-3 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Force send</label>
        <div className="mt-4 flex justify-end gap-2">
          <button className={btnGhost} disabled={busy} onClick={onClose}>Cancel</button>
          <button className={btn} disabled={busy} onClick={() => void send()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}{channel === 'EMAIL' ? <Mail size={13} /> : <MessageSquare size={13} />}Send</button>
        </div>
      </div>
    </div>,
    document.body,
  ) : null;
}
