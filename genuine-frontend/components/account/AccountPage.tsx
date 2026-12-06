'use client';

import Link from 'next/link';
import { Activity, BellRing, KeyRound, UserRound } from 'lucide-react';
import { ProfilePanel } from './ProfilePanel';
import { SecurityPanel } from './SecurityPanel';
import { NotificationPreferencesPanel } from './NotificationPreferencesPanel';
import { ActivityPanel } from './ActivityPanel';

export type AccountTab = 'profile' | 'security' | 'notifications' | 'activity';

const tabs = [
  { id: 'profile', label: 'Profile', href: '/dashboard/account', icon: UserRound },
  { id: 'security', label: 'Security', href: '/dashboard/account/security', icon: KeyRound },
  { id: 'notifications', label: 'Notifications', href: '/dashboard/account/notifications', icon: BellRing },
  { id: 'activity', label: 'Activity', href: '/dashboard/account/activity', icon: Activity },
] as const;

/** One home for everything about the signed-in user: profile, password, alerts and activity. */
export function AccountPage({ tab }: { tab: AccountTab }) {
  return (
    <div className="w-full space-y-5 pb-12">
      <div>
        <h1 className="ui-page-title">My account</h1>
        <p className="mt-1 text-sm text-[var(--text-3)] dark:text-white/60">Your profile, password, notifications and recent activity.</p>
      </div>
      {/* Four equal tabs that always fit: icon over label on phones, side by side from sm up. */}
      <nav aria-label="Account sections">
        <div className="grid grid-cols-4 border-b border-[var(--border-1)] sm:flex sm:gap-1 dark:border-white/10">
          {tabs.map(({ id, label, href, icon: Icon }) => {
            const active = id === tab;
            return (
              <Link
                key={id}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`-mb-px flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 border-b-2 px-1 text-xs font-semibold transition-colors sm:min-h-11 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ${
                  active
                    ? 'border-[#ff7600] text-[var(--text-1)]'
                    : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-1)] dark:text-white/60 dark:hover:text-white'
                }`}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="max-w-full truncate">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      {tab === 'profile' ? <div className="max-w-3xl"><ProfilePanel /></div> : null}
      {tab === 'security' ? <SecurityPanel /> : null}
      {tab === 'notifications' ? <div className="max-w-3xl"><NotificationPreferencesPanel /></div> : null}
      {tab === 'activity' ? <ActivityPanel /> : null}
    </div>
  );
}
