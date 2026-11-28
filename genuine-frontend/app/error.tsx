'use client';

import Link from 'next/link';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="grid min-h-[70vh] place-items-center px-4 py-12 text-[var(--text-1)]">
      <section role="alert" className="w-full max-w-xl rounded-3xl border border-[var(--border-1)] bg-white/90 p-6 shadow-[0_18px_55px_rgba(23,35,23,0.10)] backdrop-blur sm:p-8 dark:border-white/10 dark:bg-[var(--surface-1)]">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--surface-2)] text-[#a75c16] dark:bg-[#38291b] dark:text-[#f2bb72]">
          <AlertTriangle size={22} aria-hidden="true" />
        </div>
        <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-[#047857] dark:text-[var(--accent)]">Mizania Business Suite</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Page haikuweza kufunguka</h1>
        <p className="mt-2 max-w-prose text-sm leading-6 text-[var(--text-2)] dark:text-[var(--text-3)]">
          Hitilafu imetokea wakati wa kufungua sehemu hii. Jaribu tena; taarifa zako hazijabadilishwa na ujumbe huu.
        </p>
        {error.digest ? <p className="mt-3 text-xs text-[var(--text-3)]">Reference: {error.digest}</p> : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={() => reset()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#087f5b] px-4 text-sm font-semibold text-white transition hover:bg-[#066b4d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087f5b] dark:bg-[#ffad66] dark:text-[var(--text-1)] dark:hover:bg-[#ffc28f]">
            <RefreshCw size={15} aria-hidden="true" /> Jaribu tena
          </button>
          <Link href="/dashboard" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border-1)] px-4 text-sm font-semibold text-[#3f5846] transition hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087f5b] dark:border-white/15 dark:text-[var(--accent)] dark:hover:bg-white/5">
            <ArrowLeft size={15} aria-hidden="true" /> Dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
