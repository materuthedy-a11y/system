'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { getApiError } from '@/lib/api';
import {
  notificationEventLabel,
  notificationsAPI,
  type InAppPreference,
  type NotificationEventType,
} from '@/lib/api/notifications';
import { notify, useToastedError } from '@/components/ui/AppToaster';
import { Checkbox } from '@/components/ui/forms/checkbox';
import { Skeleton } from '@/components/ui/Skeleton';

const channels = [
  ['inAppEnabled', 'In-app'],
  ['emailEnabled', 'Email'],
  ['smsEnabled', 'SMS'],
] as const;

/** Which channels deliver each business event to the signed-in user (Account → Notifications). */
export function NotificationPreferencesPanel() {
  const [preferences, setPreferences] = useState<InAppPreference[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<NotificationEventType | ''>('');
  const [error, setError] = useToastedError();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPreferences(await notificationsAPI.preferences());
    } catch (cause) {
      setError(getApiError(cause, 'Could not load notification preferences.'));
    } finally {
      setLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(eventType: NotificationEventType, patch: Partial<Pick<InAppPreference, 'inAppEnabled' | 'emailEnabled' | 'smsEnabled'>>) {
    const previous = preferences;
    setBusy(eventType);
    setPreferences((items) => items.map((item) => (item.eventType === eventType ? { ...item, ...patch } : item)));
    try {
      await notificationsAPI.updatePreference(eventType, patch);
      notify.success('Notification preference saved.');
    } catch (cause) {
      setPreferences(previous);
      setError(getApiError(cause, 'Could not save notification preference.'));
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="rounded-2xl border border-[var(--border-1)] bg-white shadow-sm dark:border-white/10 dark:bg-[var(--surface-0)]">
      <div className="border-b border-[var(--border-1)] px-5 py-4 dark:border-white/10">
        <div className="flex items-center gap-2">
          <BellRing size={17} className="text-[#c24e00] dark:text-[var(--accent-strong)]" />
          <h2 className="text-lg font-semibold text-[var(--text-1)]">Notifications</h2>
        </div>
        <p className="mt-1 text-sm leading-6 text-[var(--text-3)]">
          Choose how each business event reaches you. In-app always works; email and SMS are sent only when your contact details match a configured provider.
        </p>
        {error && !preferences.length ? (
          <button type="button" onClick={() => void load()} className="mt-3 text-sm font-semibold text-[#c24e00] underline-offset-4 hover:underline">
            Try again
          </button>
        ) : null}
      </div>
      <div className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
        {loading && !preferences.length
          ? Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="space-y-2 px-5 py-4" aria-hidden="true">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3 w-64" />
              </div>
            ))
          : preferences.map((item) => (
              <div key={item.eventType} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <p className="text-sm font-medium text-[var(--text-1)]">{notificationEventLabel(item.eventType)}</p>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  {channels.map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm text-[var(--text-2)]">
                      <Checkbox
                        checked={item[key]}
                        disabled={busy === item.eventType}
                        onChange={(event) => void change(item.eventType, { [key]: event.target.checked })}
                        aria-label={`${label} — ${notificationEventLabel(item.eventType)}`}
                        className="h-4 w-4 accent-[#ff7600]"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
        {loading && !preferences.length ? <span className="sr-only" role="status">Loading preferences</span> : null}
      </div>
    </section>
  );
}
