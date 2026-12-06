/**
 * Human dates for documents people read (PDF/CSV/Excel exports): the business time zone and its
 * saved date format, never raw ISO/UTC. Report boundaries (00:00:00.000 or 23:59:59.999 local)
 * are shown as the calendar day only, so "as of 6 Dec" never reads as "2026-12-06T20:59:59.999Z".
 */
export type BusinessDateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | string;

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/;

export function isIsoInstant(value: unknown): value is string {
  return typeof value === 'string' && ISO_INSTANT.test(value);
}

function localParts(date: Date, timeZone: string) {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timeZone);
  } catch {
    parts = format('UTC');
  }
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function formatBusinessDay(date: Date, timeZone: string, dateFormat: BusinessDateFormat) {
  const { year, month, day } = localParts(date, timeZone);
  if (dateFormat === 'MM/DD/YYYY') return `${month}/${day}/${year}`;
  if (dateFormat === 'YYYY-MM-DD') return `${year}-${month}-${day}`;
  return `${day}/${month}/${year}`;
}

export function formatBusinessDateTime(
  date: Date,
  timeZone: string,
  dateFormat: BusinessDateFormat,
  options: { alwaysTime?: boolean } = {},
) {
  if (!Number.isFinite(date.getTime())) return '';
  const { hour, minute, second } = localParts(date, timeZone);
  const ms = date.getUTCMilliseconds();
  const startOfDay = hour === '00' && minute === '00' && second === '00' && ms === 0;
  const endOfDay = hour === '23' && minute === '59' && second === '59' && ms === 999;
  const day = formatBusinessDay(date, timeZone, dateFormat);
  return !options.alwaysTime && (startOfDay || endOfDay) ? day : `${day} ${hour}:${minute}`;
}

const DAY = /\d{4}-\d{2}-\d{2}/g;
/** "2026-11-01", "2026-11-01 to 2026-12-06" or "As of 2026-12-06" — report period labels. */
const DAY_LABEL = /^(As of )?\d{4}-\d{2}-\d{2}( to \d{4}-\d{2}-\d{2})?$/;

/** Rewrite a calendar day (YYYY-MM-DD, already a business day) in the business date format. */
export function formatCalendarDay(day: string, dateFormat: BusinessDateFormat) {
  const [year, month, date] = day.split('-');
  if (dateFormat === 'MM/DD/YYYY') return `${month}/${date}/${year}`;
  if (dateFormat === 'YYYY-MM-DD') return day;
  return `${date}/${month}/${year}`;
}

/** Deep copy of a report with every Date / ISO instant turned into a business-local string. */
export function withBusinessDates<T>(
  value: T,
  timeZone: string,
  dateFormat: BusinessDateFormat,
): T {
  const visit = (item: unknown): unknown => {
    if (item instanceof Date) return formatBusinessDateTime(item, timeZone, dateFormat);
    if (isIsoInstant(item)) return formatBusinessDateTime(new Date(item), timeZone, dateFormat);
    if (typeof item === 'string' && DAY_LABEL.test(item))
      return item.replace(DAY, (day) => formatCalendarDay(day, dateFormat));
    if (Array.isArray(item)) return item.map(visit);
    if (item && typeof item === 'object' && !Buffer.isBuffer(item))
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)]));
    return item;
  };
  return visit(value) as T;
}
