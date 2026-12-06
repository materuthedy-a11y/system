'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { getApiError } from '@/lib/api';
import {
  notificationEventLabel,
  notificationHref,
  notificationsAPI,
  type InboxNotification,
} from '@/lib/api/notifications';
import { notify } from '@/components/ui/AppToaster';
import { formatBusinessDateTime } from '@/lib/format/businessDate';

/** Bell with a dropdown of the latest notifications, so the inbox can be read and cleared in place. */
export function NotificationBadge() {
  const user = useAuthStore((state) => state.user);
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  const [unread, setUnread] = useState(0);
  const [latest, setLatest] = useState<InboxNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const initialized = useRef(false);
  const seen = useRef(new Set<string>());
  const wrapper = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id || !user.businessId) return;
    try {
      const page = await notificationsAPI.inbox({ page: 1, limit: 8 });
      setUnread(page.unreadCount);
      setLatest(page.data);
      const newest = page.data.filter((entry) => !entry.isRead);
      if (initialized.current) {
        const arrivals = newest.filter((entry) => !seen.current.has(entry.id));
        if (arrivals.length) notify.info(arrivals.length === 1 ? arrivals[0].subject : `${arrivals.length} new notifications`);
      }
      newest.forEach((entry) => seen.current.add(entry.id));
      initialized.current = true;
    } catch {
      /* Inbox access can fail temporarily; the notifications page has a retry action. */
    }
  }, [user?.id, user?.businessId]);

  useEffect(() => {
    if (!user?.id || !user.businessId) {
      setUnread(0);
      setLatest([]);
      initialized.current = false;
      seen.current.clear();
      return;
    }
    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 60_000);
    const onChange = () => void refresh();
    window.addEventListener('focus', onChange);
    // Inbox actions (read, read all, archive, restore, remove) update the badge immediately.
    window.addEventListener('mizania:notifications-changed', onChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onChange);
      window.removeEventListener('mizania:notifications-changed', onChange);
    };
  }, [refresh, user?.id, user?.businessId]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (wrapper.current && !wrapper.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function markAllRead() {
    setBusy(true);
    try {
      const result = await notificationsAPI.markAllRead();
      notify.success(result.updated === 1 ? '1 notification marked as read.' : `${result.updated} notifications marked as read.`);
      window.dispatchEvent(new Event('mizania:notifications-changed'));
      await refresh();
    } catch (cause) {
      notify.error(getApiError(cause, 'Could not mark notifications as read.'));
    } finally {
      setBusy(false);
    }
  }

  async function openEntry(entry: InboxNotification) {
    setOpen(false);
    if (entry.isRead) return;
    try {
      await notificationsAPI.markRead(entry.id);
      window.dispatchEvent(new Event('mizania:notifications-changed'));
    } catch {
      /* Opening the record still works if marking it read fails. */
    }
  }

  return (
    <div ref={wrapper} className="relative">
      <button
        type="button"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative rounded-xl bg-[#e8f5ee] p-2 text-[#087b59] transition hover:bg-[#d8eee3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:bg-[var(--surface-2)] dark:text-[#7dd3a7] dark:hover:bg-[var(--surface-3)]"
      >
        <Bell size={18} />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full border border-white bg-rose-600 px-1 text-[10px] font-bold leading-none text-white dark:border-[var(--surface-1)]">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Latest notifications"
          className="fixed inset-x-3 top-16 z-40 overflow-hidden sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[22rem] rounded-xl border border-[#e2e7d3] bg-white shadow-xl shadow-black/10 dark:border-[var(--border-1)] dark:bg-[var(--surface-1)]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#eef0e8] px-4 py-3 dark:border-white/10">
            <div>
              <p className="text-sm font-semibold text-[var(--text-1)]">Notifications</p>
              <p className="text-xs text-[var(--text-3)]">{unread ? `${unread.toLocaleString()} unread` : 'You are all caught up'}</p>
            </div>
            {unread > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void markAllRead()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-white/5"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />}
                Mark all as read
              </button>
            ) : null}
          </div>
          <ul className="max-h-[22rem] divide-y divide-[#eef0e8] overflow-y-auto dark:divide-white/10">
            {latest.length === 0 ? (
              <li className="px-4 py-8 text-center text-sm text-[var(--text-3)]">No notifications yet.</li>
            ) : (
              latest.map((entry) => {
                const href = notificationHref(entry, permissions) || '/dashboard/notifications';
                return (
                  <li key={entry.id}>
                    <Link
                      href={href}
                      onClick={() => void openEntry(entry)}
                      className={`flex gap-3 px-4 py-3 transition hover:bg-[#f7f8f3] dark:hover:bg-white/[0.04] ${entry.isRead ? '' : 'bg-emerald-50/50 dark:bg-emerald-950/10'}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${entry.isRead ? 'bg-transparent' : 'bg-emerald-600 dark:bg-emerald-400'}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[var(--text-1)]">{entry.subject}</span>
                        <span className="mt-0.5 block text-xs text-[var(--text-3)]">
                          {notificationEventLabel(entry.eventType)} · {formatBusinessDateTime(entry.createdAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })
            )}
          </ul>
          <Link
            href="/dashboard/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-[#eef0e8] px-4 py-2.5 text-center text-sm font-semibold text-[#c24e00] transition hover:bg-[#fff6ee] dark:border-white/10 dark:text-[var(--accent-strong)] dark:hover:bg-white/[0.04]"
          >
            View all notifications
          </Link>
        </div>
      ) : null}
    </div>
  );
}
