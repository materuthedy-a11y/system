import { businessDayBounds, businessLocalDay } from '../common/utils/accounting-period.util';

/**
 * Calendar periods for Uliza, in the business time zone — the same calendar the Dashboard and
 * Reports use. "This month" is the 1st of this month up to today, not "the last 30 days".
 */
export const PERIODS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_year',
  'last_n_days',
] as const;
export type PeriodKey = (typeof PERIODS)[number];

export const PERIOD_PARAMETERS = {
  period: {
    type: 'string',
    enum: [...PERIODS],
    description:
      'Calendar period in the business time zone. Use this_month for "this month"/"mwezi huu", today for "leo", this_week for "wiki hii", last_month for "mwezi uliopita". Default this_month.',
  },
  days: { type: 'number', description: 'Only with period=last_n_days: look back N days (1–365).' },
};

export interface PeriodRange {
  key: PeriodKey;
  from: string; // YYYY-MM-DD, business calendar
  to: string;
  start: Date;
  end: Date;
  label: string;
}

const shift = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const LABELS: Record<PeriodKey, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This week',
  last_week: 'Last week',
  this_month: 'This month',
  last_month: 'Last month',
  this_year: 'This year',
  last_n_days: 'Last days',
};
const display = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

export function resolvePeriod(
  args: { period?: unknown; days?: unknown },
  timeZone: string,
  now = new Date(),
  weekStartsOn: 'MONDAY' | 'SUNDAY' = 'MONDAY',
): PeriodRange {
  const requested = String(args.period || '');
  const days = Math.min(Math.max(Number(args.days) || 0, 0), 365);
  const key: PeriodKey = (PERIODS as readonly string[]).includes(requested)
    ? (requested as PeriodKey)
    : days
      ? 'last_n_days'
      : 'this_month';
  const today = businessLocalDay(now, timeZone);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  const sinceWeekStart = weekStartsOn === 'SUNDAY' ? weekday : (weekday + 6) % 7;
  let from = today;
  let to = today;
  switch (key) {
    case 'yesterday':
      from = to = shift(today, -1);
      break;
    case 'this_week':
      from = shift(today, -sinceWeekStart);
      break;
    case 'last_week':
      from = shift(today, -sinceWeekStart - 7);
      to = shift(from, 6);
      break;
    case 'this_month':
      from = `${today.slice(0, 8)}01`;
      break;
    case 'last_month': {
      to = shift(`${today.slice(0, 8)}01`, -1);
      from = `${to.slice(0, 8)}01`;
      break;
    }
    case 'this_year':
      from = `${today.slice(0, 4)}-01-01`;
      break;
    case 'last_n_days':
      from = shift(today, -((days || 30) - 1));
      break;
  }
  const label =
    key === 'last_n_days'
      ? `Last ${days || 30} days (${display(from)} – ${display(to)})`
      : from === to
        ? `${LABELS[key]} (${display(from)})`
        : `${LABELS[key]} (${display(from)} – ${display(to)})`;
  return {
    key,
    from,
    to,
    start: businessDayBounds(from, timeZone).start,
    end: businessDayBounds(to, timeZone).end,
    label,
  };
}
