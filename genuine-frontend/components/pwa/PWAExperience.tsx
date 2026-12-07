'use client';

import { useEffect, useState } from 'react';
import { Download, Loader2, RefreshCw, Trash2, WifiOff, X } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { purchaseMoney, purchasesAPI } from '@/lib/api/purchases';
import { listOfflinePurchaseDrafts, removeOfflinePurchaseDraft, type OfflinePurchaseDraft } from '@/lib/pwa/offlinePurchaseDrafts';
import { listOfflineSaleDrafts, listOfflinePaymentDrafts, removeOfflineSaleDraft, removeOfflinePaymentDraft, type OfflineSaleDraft, type OfflinePaymentDraft } from '@/lib/pwa/offlineWorkQueue';
import { salesAPI } from '@/lib/api/sales';
import { getApiError } from '@/lib/api';
import { draftAge, markDraftFailed, removeDraft, withOfflineSyncLock, type OfflineDraftBase, type OfflineStore } from '@/lib/pwa/offlineDb';
import axios from 'axios';
import { notify } from '@/components/ui/AppToaster';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const INSTALL_DISMISSAL_KEY = 'genuine.pwa-install-dismissed-until';
const UPDATE_LATER_KEY = 'mizania.update-later';

/** Retryable = try again later with the same draft; permanent = the server rejected this draft. */
function classifySyncError(error: unknown): { retryable: boolean; message: string } {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (!status) return { retryable: true, message: getApiError(error, 'Could not reach the server.') };
    if (status === 401) return { retryable: true, message: 'Your session ended. Sign in again, then sync.' };
    if (status === 408 || status === 429 || status >= 500) return { retryable: true, message: getApiError(error, 'The server could not take the draft right now.') };
    return { retryable: false, message: getApiError(error, `The server rejected this draft (${status}).`) };
  }
  return { retryable: true, message: error instanceof Error ? error.message : 'Could not sync saved drafts.' };
}


export function PWAExperience() {
  const user = useAuthStore((state) => state.user);
  const [online, setOnline] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [dismissedInstall, setDismissedInstall] = useState(false);
  const [iosInstallHelp, setIosInstallHelp] = useState(false);
  const [pendingDrafts, setPendingDrafts] = useState<OfflinePurchaseDraft[]>([]);
  const [saleDrafts, setSaleDrafts] = useState<OfflineSaleDraft[]>([]);
  const [paymentDrafts, setPaymentDrafts] = useState<OfflinePaymentDraft[]>([]);
  const [syncingDrafts, setSyncingDrafts] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [showDraftDetails, setShowDraftDetails] = useState(false);
  const [updateLater, setUpdateLater] = useState(false);

  useEffect(() => {
    let active = true;
    const refreshQueue = async () => {
      // Signed out or switching account: never keep showing the previous user's saved work.
      if (!user?.id || !user.businessId) { setPendingDrafts([]); setSaleDrafts([]); setPaymentDrafts([]); setSyncError(''); return; }
      try {
        const [drafts, sales, payments] = await Promise.all([
          listOfflinePurchaseDrafts(user.id, user.businessId),
          listOfflineSaleDrafts(user.id, user.businessId),
          listOfflinePaymentDrafts(user.id, user.businessId),
        ]);
        if (active) { setPendingDrafts(drafts); setSaleDrafts(sales); setPaymentDrafts(payments); }
      } catch {
        if (active) setSyncError('Offline draft storage could not be opened. Your local data may need browser storage access.');
      }
    };
    // The signed-in account changed: drop the previous account's lists before reading the new ones.
    setPendingDrafts([]); setSaleDrafts([]); setPaymentDrafts([]); setSyncError('');
    void refreshQueue();
    const onQueueChanged = () => { void refreshQueue(); };
    window.addEventListener('genuine:offline-purchase-drafts-changed', onQueueChanged);
    window.addEventListener('genuine:offline-work-drafts-changed', onQueueChanged);
    window.addEventListener('online', onQueueChanged);
    window.addEventListener('focus', onQueueChanged);
    return () => {
      active = false;
      window.removeEventListener('genuine:offline-purchase-drafts-changed', onQueueChanged);
      window.removeEventListener('genuine:offline-work-drafts-changed', onQueueChanged);
      window.removeEventListener('online', onQueueChanged);
      window.removeEventListener('focus', onQueueChanged);
    };
  }, [user?.id, user?.businessId]);

  useEffect(() => {
    setOnline(navigator.onLine);
    try { if (window.sessionStorage.getItem(UPDATE_LATER_KEY) === '1') setUpdateLater(true); } catch { /* storage unavailable */ }
    try {
      const hiddenUntil = Number(window.localStorage.getItem(INSTALL_DISMISSAL_KEY) || 0);
      if (hiddenUntil > Date.now()) setDismissedInstall(true);
      else window.localStorage.removeItem(INSTALL_DISMISSAL_KEY);
    } catch {
      // Storage can be unavailable in private/restricted browser contexts.
    }
    const ua = navigator.userAgent;
    setIosInstallHelp(/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    let registration: ServiceWorkerRegistration | undefined;
    let disposed = false;
    let updateInterval: ReturnType<typeof setInterval> | undefined;
    let updateFound: (() => void) | undefined;
    let workerState: (() => void) | undefined;
    let installingWorker: ServiceWorker | null = null;
    if ('serviceWorker' in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((registered) => {
        if (disposed) return;
        registration = registered;
        if (registered.waiting) setWaitingWorker(registered.waiting);
        workerState = () => {
          if (registered.waiting && navigator.serviceWorker.controller) setWaitingWorker(registered.waiting);
        };
        updateFound = () => {
          installingWorker = registered.installing;
          installingWorker?.addEventListener('statechange', workerState as EventListener);
        };
        registered.addEventListener('updatefound', updateFound);
        const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
        updateInterval = setInterval(() => {
          if (saveData || document.visibilityState === 'hidden') return;
          void registered.update().catch(() => undefined);
        }, 60 * 60 * 1000);
      }).catch(() => {
        // Offline shell enhancement is optional; normal online navigation remains available.
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      if (updateInterval) clearInterval(updateInterval);
      if (registration && updateFound) registration.removeEventListener('updatefound', updateFound);
      if (installingWorker && workerState) installingWorker.removeEventListener('statechange', workerState as EventListener);
    };
  }, []);

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setInstallPrompt(null);
    else dismissInstall();
  }

  function dismissInstall() {
    setDismissedInstall(true);
    try {
      window.localStorage.setItem(INSTALL_DISMISSAL_KEY, String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    } catch {
      // Dismissal remains effective for this app session when storage is unavailable.
    }
  }

  function postponeUpdate() {
    // The current version keeps working; the prompt returns in a new browser session.
    setUpdateLater(true);
    try { window.sessionStorage.setItem(UPDATE_LATER_KEY, '1'); } catch { /* storage unavailable: hidden for this page only */ }
  }

  function updateApp() {
    if (!waitingWorker || isUpdating) return;
    setIsUpdating(true);
    const onControllerChange = () => window.location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true });
    waitingWorker.postMessage({ type: 'ACTIVATE_UPDATE' });
  }

  /**
   * One sync engine for every draft store. Runs in one tab at a time, re-reads the device
   * records inside the lock, stops on retryable failures (offline, timeout, 401, 429, 5xx) and
   * keeps server-rejected drafts on the device with their reason instead of dropping them.
   */
  async function runDraftSync<T extends OfflineDraftBase>(options: {
    store: OfflineStore;
    list: () => Promise<T[]>;
    send: (draft: T) => Promise<string | undefined>;
    noun: string;
  }) {
    return withOfflineSyncLock(async () => {
      const drafts = await options.list();
      const synced: string[] = [];
      let rejected = 0;
      let expired = 0;
      let stopMessage = '';
      for (const draft of drafts) {
        if (draftAge(draft).expired) { expired += 1; continue; }
        if (!navigator.onLine) { stopMessage = 'Connection lost. The remaining drafts are still saved on this device.'; break; }
        try {
          const reference = await options.send(draft);
          // A 2xx without the created record is not proof of success: keep the draft.
          if (!reference) { stopMessage = `The server did not confirm the ${options.noun}. It is still saved on this device.`; break; }
          await removeDraft(options.store, draft.id);
          synced.push(reference);
        } catch (error) {
          const failure = classifySyncError(error);
          if (failure.retryable) { stopMessage = `${failure.message} The remaining drafts are still saved on this device.`; break; }
          await markDraftFailed(options.store, draft.id, failure.message);
          rejected += 1;
        }
      }
      return { synced, rejected, expired, stopMessage };
    });
  }

  function reportSync(result: { synced: string[]; rejected: number; expired: number; stopMessage: string }, noun: string) {
    if (result.synced.length) notify.success(`${result.synced.length} saved ${noun}${result.synced.length === 1 ? '' : 's'} synced: ${result.synced.join(', ')}.`);
    const problems = [
      result.rejected ? `${result.rejected} ${noun}${result.rejected === 1 ? ' was' : 's were'} rejected by the server — the reason is shown under each draft.` : '',
      result.expired ? `${result.expired} ${noun}${result.expired === 1 ? ' is' : 's are'} older than 30 days and ${result.expired === 1 ? 'was' : 'were'} not sent. Review and discard ${result.expired === 1 ? 'it' : 'them'}.` : '',
      result.stopMessage,
    ].filter(Boolean).join(' ');
    if (problems) { setSyncError(problems); notify.error(problems); }
  }

  async function syncPurchaseDrafts() {
    if (!online || syncingDrafts || !user?.id || !user.businessId || !user.permissions.includes('purchases.create')) return;
    const { id: userId, businessId } = user;
    setSyncingDrafts(true);
    setSyncError('');
    try {
      const result = await runDraftSync<OfflinePurchaseDraft>({
        store: 'purchase-drafts',
        noun: 'purchase draft',
        list: () => listOfflinePurchaseDrafts(userId, businessId),
        send: async (draft) => (await purchasesAPI.createOrder(draft.input))?.poNumber,
      });
      reportSync(result, 'purchase draft');
      if (result.synced.length) notify.info('Synced drafts are in the server purchase list as DRAFT orders.');
    } catch (error) {
      const message = classifySyncError(error).message;
      setSyncError(message);
      notify.error(message);
    } finally {
      window.dispatchEvent(new Event('genuine:offline-purchase-drafts-changed'));
      setSyncingDrafts(false);
    }
  }

  async function syncWorkDrafts() {
    if (!online || syncingDrafts || !user?.id || !user.businessId) return;
    if (!user.permissions.includes('sales.create')) { setSyncError('This account cannot create sales invoices. Switch to an authorized account to sync.'); return; }
    const { id: userId, businessId } = user;
    setSyncingDrafts(true);
    setSyncError('');
    try {
      // Payments are online-only: payments saved by an older build are never replayed;
      // the user records them on the invoice and then discards the copy.
      const result = await runDraftSync<OfflineSaleDraft>({
        store: 'sale-drafts',
        noun: 'draft invoice',
        list: () => listOfflineSaleDrafts(userId, businessId),
        send: async (draft) => { const created = await salesAPI.createInvoice(draft.input); return created?.invoiceNumber || created?.id; },
      });
      reportSync(result, 'draft invoice');
    } catch (error) {
      const message = classifySyncError(error).message;
      setSyncError(message);
      notify.error(message);
    } finally {
      window.dispatchEvent(new Event('genuine:offline-work-drafts-changed'));
      setSyncingDrafts(false);
    }
  }

  async function discardWorkDraft(kind: 'sale' | 'payment', id: string) {
    const label = kind === 'sale' ? 'draft invoice' : 'payment';
    if (!window.confirm(`Discard this saved ${label}? It exists only on this device and cannot be recovered.`)) return;
    try {
      if (kind === 'sale') {
        await removeOfflineSaleDraft(id);
        setSaleDrafts((current) => current.filter((draft) => draft.id !== id));
      } else {
        await removeOfflinePaymentDraft(id);
        setPaymentDrafts((current) => current.filter((draft) => draft.id !== id));
      }
      notify.info('Saved offline draft discarded from this device.');
    } catch {
      setSyncError('Could not discard this saved draft. It remains on this device.');
    }
  }

  async function discardDraft(id: string) {
    if (!window.confirm('Discard this saved purchase-order draft? It exists only on this device and cannot be recovered.')) return;
    try {
      await removeOfflinePurchaseDraft(id);
      setPendingDrafts((current) => current.filter((draft) => draft.id !== id));
      setSyncError('');
      notify.info('Saved offline draft discarded from this device.');
    } catch {
      setSyncError('Could not discard this saved draft. It remains on this device.');
    }
  }

  const standalone = typeof window !== 'undefined' && (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
  const showInstall = installPrompt && !installed && !standalone && !dismissedInstall;
  const showIosHelp = iosInstallHelp && !installed && !standalone && !dismissedInstall && !installPrompt;

  return <>
    {/* Bottom notices stack in one column so they never overlap; the right edge stays free for the Ask button on phones. */}
    <div className="pointer-events-none fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] left-[calc(0.75rem+env(safe-area-inset-left,0px))] right-[4.5rem] z-[85] flex max-h-[calc(100dvh-6rem)] flex-col-reverse gap-2 overflow-y-auto overscroll-contain sm:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:left-5 sm:right-auto sm:w-[420px]">
    {!online ? <div role="status" aria-live="polite" className="pointer-events-auto flex shrink-0 items-start gap-3 overflow-hidden rounded-2xl border border-amber-300/80 border-l-4 border-l-amber-500 bg-[#fffaf0]/95 p-4 text-[var(--text-1)] shadow-[0_18px_50px_rgba(70,53,17,0.16)] backdrop-blur-xl dark:border-emerald-900/70 dark:border-l-emerald-400 dark:bg-[#17201b]/95 dark:text-[#e2eee5]">
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-red-200 bg-red-50 text-red-700 shadow-sm dark:border-red-900/70 dark:bg-red-950/45 dark:text-red-300"><WifiOff size={17}/></span>
      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-bold">You’re offline</p><span className="rounded-full border border-amber-300/80 bg-amber-100/80 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-amber-900 dark:border-emerald-700/60 dark:bg-emerald-400/10 dark:text-emerald-300">Connection interrupted</span></div><p className="mt-1.5 text-xs leading-5 text-[#596157] dark:text-[#bdcbbf]">Live business data needs a connection. Only purchase-order and sales-invoice DRAFTs that you explicitly save are kept locally; approvals, receipts, payments, returns, and stock changes are never queued.</p></div>
    </div> : null}
    {pendingDrafts.length > 0 ? <section aria-label="Saved offline purchase drafts" className={`pointer-events-auto shrink-0 rounded-2xl border border-[#d8b454]/40 bg-white/95 p-4 text-[var(--text-1)] shadow-[0_18px_50px_rgba(20,30,15,0.22)] backdrop-blur-xl dark:bg-[var(--surface-1)]/95 dark:text-[var(--text-1)]`}>
      <div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#fff4d9] text-[#94620c] dark:bg-[#332c1b] dark:text-[#e9c66d]"><RefreshCw size={17} /></span><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{pendingDrafts.length} purchase draft{pendingDrafts.length === 1 ? '' : 's'} saved on this device</p><p className="mt-1 text-xs leading-5 text-[var(--text-3)]">Not sent to the supplier. Sync creates server-side DRAFT orders; it does not approve them.{pendingDrafts.some((d) => d.lastError || draftAge(d).stale) ? ' Some drafts need attention — open the list to review them.' : ''}</p></div></div>
      {syncError ? <p role="alert" className="mt-2 text-xs leading-5 text-[#a63832]">{syncError}</p> : null}
      <div className="mt-3 flex items-center justify-between gap-2"><button type="button" onClick={() => setShowDraftDetails((shown) => !shown)} className="text-left text-xs font-semibold text-[var(--accent-strong)] underline-offset-4 hover:underline dark:text-[var(--accent)]">{showDraftDetails ? 'Hide saved drafts' : 'Review or discard drafts'}</button><button type="button" onClick={() => void syncPurchaseDrafts()} disabled={!online || syncingDrafts || !user?.permissions.includes('purchases.create')} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-semibold text-white hover:bg-[#353832] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#ffad66] dark:text-[#20211f]">{syncingDrafts ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{syncingDrafts ? 'Syncing…' : 'Sync saved drafts'}</button></div>
      {showDraftDetails ? <ul className="mt-3 divide-y divide-[#e8e9e5] dark:divide-[#343b33]">{pendingDrafts.map((draft) => {
        const items = Array.isArray(draft.input?.items) ? draft.input.items : [];
        const subtotal = items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0) - (Number(item.discount) || 0), 0);
        const tax = draft.input?.taxAmount ?? subtotal * (draft.input?.taxPercentage || 0) / 100;
        const total = subtotal + (draft.input?.shippingCost || 0) + tax;
        return <li key={draft.id} className="flex items-center gap-3 py-2.5 text-xs"><span className="min-w-0 flex-1"><span className="block font-semibold">Purchase draft · {new Date(draft.createdAt).toLocaleString()}</span><span className="mt-0.5 block text-[var(--text-3)]">{items.length} item(s) · {purchaseMoney(total)}</span><DraftStatus draft={draft} /></span><button type="button" onClick={() => void discardDraft(draft.id)} aria-label="Discard saved purchase draft" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-red-600 transition hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"><Trash2 size={15} /></button></li>;
      })}</ul> : null}
      {!user?.permissions.includes('purchases.create') ? <p className="mt-2 text-xs text-[#a63832]">This signed-in account cannot create purchase orders. Switch to an authorized account in the matching workspace to sync.</p> : null}
    </section> : null}
    {saleDrafts.length + paymentDrafts.length > 0 ? <section aria-label="Saved offline sales and payments" className={`pointer-events-auto shrink-0 rounded-2xl border border-[#d8b454]/40 bg-white/95 p-4 text-[var(--text-1)] shadow-[0_18px_50px_rgba(20,30,15,0.22)] backdrop-blur-xl dark:bg-[var(--surface-1)]/95 dark:text-[var(--text-1)]`}>
      <div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#fff4d9] text-[#94620c] dark:bg-[#332c1b] dark:text-[#e9c66d]"><RefreshCw size={17} /></span><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{saleDrafts.length + paymentDrafts.length} sales item{saleDrafts.length + paymentDrafts.length === 1 ? '' : 's'} saved on this device</p><p className="mt-1 text-xs leading-5 text-[var(--text-3)]">{saleDrafts.length ? `${saleDrafts.length} draft invoice(s) — not sent yet. Sync creates them on the server as DRAFT invoices.` : ''}{saleDrafts.length && paymentDrafts.length ? ' ' : ''}{paymentDrafts.length ? `${paymentDrafts.length} payment(s) saved by an older version will not be sent: payments are recorded online only. Record them on the invoice, then discard them here.` : ''}</p></div></div>
      {syncError ? <p role="alert" className="mt-2 text-xs leading-5 text-[#a63832]">{syncError}</p> : null}
      <ul className="mt-3 divide-y divide-[#e8e9e5] dark:divide-[#343b33]">{[...saleDrafts.map((d) => ({ kind: 'sale' as const, draft: d as OfflineDraftBase, title: 'Invoice draft' })), ...paymentDrafts.map((d) => ({ kind: 'payment' as const, draft: d as OfflineDraftBase, title: `Old offline payment · ${d.invoiceNumber || d.invoiceId}` }))].map(({ kind, draft, title }) => <li key={`${kind}-${draft.id}`} className="flex items-start gap-3 py-2.5 text-xs"><span className="min-w-0 flex-1"><span className="block font-semibold">{title} · {new Date(draft.createdAt).toLocaleString()}</span><DraftStatus draft={draft} /></span><button type="button" onClick={() => void discardWorkDraft(kind, draft.id)} aria-label={kind === 'sale' ? 'Discard saved invoice draft' : 'Discard saved payment copy'} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-red-600 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-400 dark:hover:bg-red-950/40"><Trash2 size={15} /></button></li>)}</ul>
      <div className="mt-2 flex justify-end"><button type="button" onClick={() => void syncWorkDrafts()} disabled={!online || syncingDrafts || !saleDrafts.length} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-semibold text-white hover:bg-[#353832] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#ffad66] dark:text-[#20211f]">{syncingDrafts ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{syncingDrafts ? 'Syncing…' : 'Sync now'}</button></div>
    </section> : null}
    {showInstall ? <div role="region" aria-label="Install Mizania" className="pointer-events-auto flex shrink-0 items-center gap-3 rounded-2xl border border-[#d8b454]/35 bg-white/90 p-3.5 text-[var(--text-1)] shadow-[0_18px_50px_rgba(20,30,15,0.2)] backdrop-blur-xl dark:bg-[var(--surface-1)]/90">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#fff2e6] text-[var(--accent-strong)] dark:bg-[#3b2818] dark:text-[var(--accent)]"><Download size={18} /></span>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">Install Mizania</p><p className="mt-0.5 text-xs text-[var(--text-3)]">Open your workspace from your home screen.</p></div>
      <button type="button" onClick={() => void install()} className="min-h-9 rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-semibold text-white hover:bg-[#353832] dark:bg-[#ffad66] dark:text-[#20211f]">Install</button>
      <button type="button" aria-label="Dismiss install prompt" onClick={dismissInstall} className="rounded-lg p-2 text-[var(--text-3)] hover:bg-black/5 dark:hover:bg-white/10"><X size={16} /></button>
    </div> : null}
    {showIosHelp ? <div role="region" aria-label="Add Mizania to Home Screen" className="pointer-events-auto flex shrink-0 items-start gap-3 rounded-2xl border border-[#d8b454]/35 bg-white/90 p-3.5 text-[var(--text-1)] shadow-[0_18px_50px_rgba(20,30,15,0.2)] backdrop-blur-xl dark:bg-[var(--surface-1)]/90">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#fff2e6] text-[var(--accent-strong)] dark:bg-[#3b2818] dark:text-[var(--accent)]"><Download size={18} /></span>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">Add Mizania to Home Screen</p><p className="mt-0.5 text-xs leading-5 text-[var(--text-3)]">Open the browser Share menu, then choose “Add to Home Screen”.</p></div>
      <button type="button" aria-label="Dismiss install instructions" onClick={dismissInstall} className="rounded-lg p-2 text-[var(--text-3)] hover:bg-black/5 dark:hover:bg-white/10"><X size={16} /></button>
    </div> : null}
    </div>
    {waitingWorker && !updateLater ? <div role="status" aria-live="polite" className="fixed right-3 top-[78px] z-[84] flex max-w-[min(390px,calc(100vw-1.5rem))] items-center gap-3 rounded-2xl border border-[#d8b454]/35 bg-white/90 p-3.5 text-[var(--text-1)] shadow-[0_18px_50px_rgba(20,30,15,0.2)] backdrop-blur-xl dark:bg-[var(--surface-1)]/90 sm:right-5">
      <RefreshCw size={18} className="shrink-0 text-[var(--accent-strong)] dark:text-[var(--accent)]" />
      <p className="flex-1 text-xs leading-5">A Mizania update is ready. Updating reloads the page — finish or save open forms first.</p>
      <button type="button" onClick={updateApp} disabled={isUpdating} className="min-h-10 rounded-lg border border-[#7a6415] bg-[var(--brand-charcoal)] px-4 text-sm font-bold text-white transition-colors hover:bg-[#353832] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7600] focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-wait disabled:opacity-70 dark:border-[#fff0e3] dark:bg-[#ffad66] dark:text-[#10130b] dark:hover:bg-[#ffc28f] dark:focus-visible:ring-offset-[#141714] dark:disabled:bg-[#879928] dark:disabled:text-[#10130b]">{isUpdating ? 'Updating…' : 'Update'}</button>
      <button type="button" onClick={postponeUpdate} disabled={isUpdating} aria-label="Update later" className="min-h-10 rounded-lg px-3 text-sm font-semibold text-[var(--text-2)] hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7600] dark:hover:bg-white/10">Later</button>
    </div> : null}
  </>;
}

/** Age and server-rejection details for one saved draft. */
function DraftStatus({ draft }: { draft: OfflineDraftBase }) {
  const age = draftAge(draft);
  return <>
    {age.expired ? <span className="mt-0.5 block font-semibold text-[#a63832] dark:text-red-300">Older than 30 days — it will not be sent. Discard it and create a new one.</span>
      : age.stale ? <span className="mt-0.5 block font-semibold text-[#94620c] dark:text-[#e9c66d]">Saved {age.days} days ago — check prices and stock before syncing.</span> : null}
    {draft.lastError ? <span role="note" className="mt-0.5 block text-[#a63832] dark:text-red-300">Rejected by the server: {draft.lastError}</span> : null}
  </>;
}
