import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

/**
 * Calm, neutral "nothing here yet" panel. An empty list is not an error, so no warning colours;
 * pass `action` to give the user the obvious next step (e.g. "Create your first invoice").
 */
export function EmptyState({
  title,
  description,
  action,
  compact = false,
  className = '',
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
  icon?: ReactNode;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-2,#d9ddd0)] bg-[var(--surface-1,#fbfcf8)] text-center dark:border-white/15 dark:bg-white/[0.02] ${compact ? 'px-4 py-6' : 'px-6 py-10'} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`mb-3 grid place-items-center rounded-2xl bg-[var(--surface-2)] text-[var(--text-3)] dark:bg-white/[0.06] dark:text-white/60 ${compact ? 'h-10 w-10' : 'h-12 w-12'}`}
      >
        {icon ?? <Inbox size={compact ? 20 : 22} strokeWidth={1.8} />}
      </span>
      <p className="text-sm font-semibold text-[var(--text-1)]">{title}</p>
      {description ? <p className="mt-1 max-w-md text-sm leading-6 text-[var(--text-3)]">{description}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  );
}
