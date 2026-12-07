'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, LifeBuoy, Loader2, ThumbsDown, ThumbsUp } from 'lucide-react';
import { copilotAPI, type AnswerFeedback as Feedback, type FeedbackReason } from '@/lib/api/copilot';
import { getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';
import { lastVisitedPage, saveHelpDraft } from '@/lib/navigation/lastPage';

const REASONS: Array<{ value: FeedbackReason; label: string }> = [
  { value: 'WRONG', label: 'Not correct' },
  { value: 'UNCLEAR', label: 'Hard to follow' },
  { value: 'WRONG_NUMBERS', label: 'Wrong numbers' },
  { value: 'OTHER', label: 'Something else' },
];

/**
 * 👍/👎 under an Ask answer. Ratings stay in this business (Owner/Admin see them in "Answer
 * quality"); an unhelpful answer can go straight to Help & feedback as a prepared ticket.
 */
export function AnswerFeedback({
  messageId,
  initial,
  question,
  answer,
  page,
  onNavigate,
}: {
  messageId: string;
  initial?: Feedback | null;
  question?: string;
  answer: string;
  page?: string;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState<Feedback | null>(initial ?? null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<FeedbackReason | null>(initial?.reason ?? null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (body: Feedback) => {
    setBusy(true);
    try {
      const result = await copilotAPI.feedback(messageId, body);
      setSaved(result);
      return true;
    } catch (e) {
      notify.error(getApiError(e, 'Could not save your feedback — please try again'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const helpDesk = async () => {
    if (!(await save({ rating: 'DOWN', reason: reason ?? 'OTHER', comment }))) return;
    saveHelpDraft({
      subject: `Ask did not help: ${(question || 'my question').slice(0, 80)}`,
      message: [
        `My question to Ask: ${question || '—'}`,
        '',
        `Ask answered: ${answer.slice(0, 1500)}`,
        '',
        `What was wrong: ${REASONS.find((r) => r.value === (reason ?? 'OTHER'))?.label}${comment.trim() ? ` — ${comment.trim()}` : ''}`,
      ].join('\n'),
      pagePath: page || lastVisitedPage(),
    });
    onNavigate?.();
    router.push('/dashboard/help-feedback');
  };

  const chip = (active: boolean) =>
    `inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
      active
        ? 'border-[var(--brand-charcoal)] bg-[var(--brand-charcoal)] text-[#ffffff] dark:border-[var(--accent)] dark:bg-[var(--accent)] dark:text-[#141519]'
        : 'border-[var(--border-2)] bg-white text-[var(--text-2)] hover:border-[var(--text-3)] dark:border-white/15 dark:bg-white/[0.04] dark:text-white/80'
    }`;

  if (saved?.rating === 'UP' || (saved?.rating === 'DOWN' && !asking)) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)] dark:text-white/55">
        <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-2)] dark:text-white/75">
          <Check size={13} className="text-[var(--success)]" aria-hidden="true" />
          {saved.rating === 'UP' ? 'Thanks — glad it helped.' : 'Thanks — this helps us improve the guide.'}
        </span>
        <button type="button" onClick={() => { setSaved(null); setAsking(false); }} className="font-semibold text-[var(--accent-strong)] underline-offset-2 hover:underline">
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)] dark:text-white/55">Was this helpful?</span>
        <button type="button" disabled={busy} aria-label="Helpful" title="Helpful" onClick={() => void save({ rating: 'UP' })} className={chip(false)}>
          <ThumbsUp size={14} aria-hidden="true" />
        </button>
        <button type="button" disabled={busy} aria-label="Not helpful" aria-expanded={asking} title="Not helpful" onClick={() => setAsking(true)} className={chip(asking)}>
          <ThumbsDown size={14} aria-hidden="true" />
        </button>
        {busy && <Loader2 size={14} className="animate-spin text-[var(--text-3)]" aria-hidden="true" />}
      </div>
      {asking && (
        <div className="space-y-2 rounded-xl border border-[var(--border-2)] bg-[var(--surface-2)] p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-xs font-semibold text-[var(--text-1)] dark:text-white">What was missing?</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What was missing">
            {REASONS.map((r) => (
              <button key={r.value} type="button" role="radio" aria-checked={reason === r.value} onClick={() => setReason(r.value)} className={chip(reason === r.value)}>
                {r.label}
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Optional: tell us what you expected"
            aria-label="Feedback comment"
            className="w-full resize-y rounded-lg border border-[var(--border-2)] bg-white px-2.5 py-2 text-xs outline-none focus:border-[var(--accent)] dark:border-white/10 dark:bg-[var(--surface-0)] dark:text-white"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !reason}
              onClick={async () => { if (await save({ rating: 'DOWN', reason, comment })) setAsking(false); }}
              className="inline-flex min-h-9 items-center rounded-lg bg-[var(--brand-charcoal)] px-3 text-xs font-bold text-[#ffffff] transition disabled:opacity-40 dark:bg-[var(--accent)] dark:text-[#141519]"
            >
              Send feedback
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void helpDesk()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-2)] bg-white px-3 text-xs font-bold text-[var(--text-1)] transition hover:border-[var(--accent)] dark:border-white/15 dark:bg-white/[0.04] dark:text-white"
            >
              <LifeBuoy size={14} aria-hidden="true" /> Send to Help desk
            </button>
            <button type="button" onClick={() => setAsking(false)} className="min-h-9 px-2 text-xs font-semibold text-[var(--text-3)] hover:text-[var(--text-1)] dark:text-white/55">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
