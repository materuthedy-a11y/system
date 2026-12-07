'use client';

import { useEffect, useState } from 'react';
import { BookOpenCheck, Loader2, MessageSquareWarning, RefreshCw, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { copilotAPI, type AskQualityReport, type FeedbackReason } from '@/lib/api/copilot';
import { getApiError } from '@/lib/api';
import { formatBusinessDate } from '@/lib/format/businessDate';

/** A short plain-text preview of a Markdown answer (no **, tables or headings). */
const preview = (markdown: string) =>
  markdown
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, '')
    .replace(/[*_`#>]/g, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();

const REASON_LABELS: Record<FeedbackReason, string> = {
  WRONG: 'Not correct',
  UNCLEAR: 'Hard to follow',
  WRONG_NUMBERS: 'Wrong numbers',
  OTHER: 'Something else',
};

/**
 * Ask quality for Help desk agents: how often answers help, why they don't, and the questions the
 * user guide could not answer — the to-do list for improving the guide.
 */
export function AskQualityPanel({ onClose }: { onClose: () => void }) {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<AskQualityReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = (span = days) => {
    setLoading(true);
    setError('');
    copilotAPI
      .quality(span)
      .then(setReport)
      .catch((e) => setError(getApiError(e, 'Could not load the Ask quality report')))
      .finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => load(days), [days]);

  const card = 'rounded-xl border border-[var(--border-2)] bg-white p-3 dark:border-white/10 dark:bg-white/[0.04]';
  const maxReason = Math.max(1, ...Object.values(report?.reasons || {}));

  return (
    <section aria-label="Answer quality" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border-1)] bg-white shadow-sm dark:border-white/10 dark:bg-[var(--surface-1)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-1)] px-4 py-3 dark:border-white/10">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-1)] dark:text-white">Answer quality</h2>
          <p className="text-xs text-[var(--text-3)] dark:text-white/55">How your team rates Ask, and what the user guide is missing.</p>
        </div>
        <div className="flex items-center gap-1.5">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}
              className={`min-h-8 rounded-lg px-2.5 text-xs font-bold ${days === d ? 'bg-[var(--brand-charcoal)] text-[#ffffff] dark:bg-[var(--accent)] dark:text-[#141519]' : 'border border-[var(--border-2)] text-[var(--text-2)] dark:border-white/15 dark:text-white/75'}`}>
              {d} days
            </button>
          ))}
          <button type="button" onClick={() => load()} aria-label="Refresh" className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--border-2)] text-[var(--text-2)] dark:border-white/15 dark:text-white/75">
            <RefreshCw size={14} />
          </button>
          <button type="button" onClick={onClose} aria-label="Close answer quality" className="grid h-8 w-8 place-items-center rounded-lg text-[var(--text-3)] hover:bg-[var(--surface-2)] dark:text-white/55">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {loading && !report ? (
          <p className="flex items-center gap-2 text-sm text-[var(--text-3)]"><Loader2 size={15} className="animate-spin" /> Loading…</p>
        ) : error ? (
          <div className={`${card} text-sm`}>
            <p className="text-[var(--text-2)] dark:text-white/75">{error}</p>
            <button type="button" onClick={() => load()} className="mt-2 text-xs font-bold text-[var(--accent-strong)]">Retry</button>
          </div>
        ) : report ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--brand-charcoal)] p-3 text-[#ffffff] dark:border dark:border-white/15">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#ffffffb3]">Helpful</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{report.helpfulRate === null ? '—' : `${report.helpfulRate}%`}</p>
              </div>
              <div className={card}>
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55">Ratings</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-1)] dark:text-white">{report.total}</p>
              </div>
              <div className={card}>
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55"><ThumbsUp size={12} /> Helped</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--success)]">{report.helpful}</p>
              </div>
              <div className={card}>
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55"><ThumbsDown size={12} /> Did not help</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--danger)]">{report.notHelpful}</p>
              </div>
            </div>

            <div className={card}>
              <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55">Why answers did not help</h3>
              <div className="mt-2 space-y-1.5">
                {(Object.keys(REASON_LABELS) as FeedbackReason[]).map((r) => (
                  <div key={r} className="flex items-center gap-2 text-xs">
                    <span className="w-28 shrink-0 text-[var(--text-2)] dark:text-white/75">{REASON_LABELS[r]}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)] dark:bg-white/10">
                      <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${(report.reasons[r] / maxReason) * 100}%` }} />
                    </span>
                    <span className="w-6 text-right font-bold tabular-nums text-[var(--text-1)] dark:text-white">{report.reasons[r]}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={card}>
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55">
                <BookOpenCheck size={13} className="text-[var(--accent-strong)]" /> Questions the user guide could not answer
              </h3>
              {report.manualGaps.length ? (
                <ul className="mt-2 divide-y divide-[var(--border-1)] dark:divide-white/10">
                  {report.manualGaps.map((g) => (
                    <li key={g.question + g.askedAt} className="flex items-start justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 break-words text-[var(--text-1)] dark:text-white">{g.question}</span>
                      <span className="shrink-0 text-xs text-[var(--text-3)] dark:text-white/55">{formatBusinessDate(g.askedAt)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-[var(--text-3)] dark:text-white/55">None in this period — the guide covered every question.</p>
              )}
            </div>

            <div className={card}>
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55">
                <MessageSquareWarning size={13} className="text-[var(--danger)]" /> Recent answers that did not help
              </h3>
              {report.recentNotHelpful.length ? (
                <ul className="mt-2 space-y-2">
                  {report.recentNotHelpful.map((r, i) => (
                    <li key={i} className="rounded-lg bg-[var(--surface-2)] p-2.5 text-sm dark:bg-white/[0.03]">
                      <p className="font-semibold text-[var(--text-1)] dark:text-white">{r.question}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-2)] dark:text-white/70">{preview(r.answer)}</p>
                      <p className="mt-1.5 text-xs text-[var(--text-3)] dark:text-white/55">
                        {r.reason ? REASON_LABELS[r.reason] : 'No reason'}{r.comment ? ` — “${r.comment}”` : ''} · {r.by} · {formatBusinessDate(r.at)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-[var(--text-3)] dark:text-white/55">No 👎 in this period.</p>
              )}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
