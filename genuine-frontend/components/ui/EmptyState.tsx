import type { ReactNode } from 'react';
import { Frown } from 'lucide-react';

export function EmptyState({
  title,
  description,
  action,
  compact = false,
  className = '',
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50/90 text-center dark:border-[var(--danger)]/40 dark:bg-[var(--surface-1)] ${compact ? 'px-3 py-4' : 'px-5 py-7'} ${className}`}>
      <span aria-hidden="true" className="mb-2 grid h-11 w-11 place-items-center rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-100 via-emerald-50 to-white text-emerald-700 shadow-inner shadow-emerald-900/10 dark:border-emerald-900/70 dark:from-emerald-950/80 dark:via-[var(--surface-2)] dark:to-[var(--surface-1)] dark:text-emerald-300">
        <Frown size={23} strokeWidth={1.8} />
      </span>
      <p className="text-sm font-semibold text-[#313a31] dark:text-[var(--text-1)]">{title}</p>
      {description ? <p className="mt-1 max-w-xl text-xs leading-5 text-[#687368] dark:text-[var(--text-3)]">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
