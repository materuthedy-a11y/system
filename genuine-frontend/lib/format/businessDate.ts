const SETTINGS_KEY = 'mizania.business-settings';

type DateSettings = { dateFormat?: string; timeFormat?: string; timezone?: string; language?: string; financialYear?: string; weekStartsOn?: string };

export function cacheBusinessDateSettings(settings: DateSettings) {
  if (typeof window === 'undefined') return;
  try {
    // Keep only display formatting fields; payment instructions, prefixes and IDs are not needed offline.
    const { dateFormat, timeFormat, timezone, language, financialYear, weekStartsOn } = settings;
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ dateFormat, timeFormat, timezone, language, financialYear, weekStartsOn }));
    window.dispatchEvent(new Event('mizania-business-settings-updated'));
  } catch { /* Storage may be disabled. */ }
}

export function clearBusinessDateSettings() {
  if (typeof window === 'undefined') return;
  try { window.localStorage.removeItem(SETTINGS_KEY); } catch { /* Storage may be disabled. */ }
}

export function getBusinessLanguage() {
  const language = readSettings().language?.toLowerCase();
  return language === 'sw' || language === 'kiswahili' ? 'sw' : 'en';
}

export function getBusinessTimezone() {
  return safeTimeZone(readSettings().timezone);
}

export function getBusinessFinancialYear() {
  return readSettings().financialYear || 'CALENDAR';
}

export function getBusinessWeekStart() {
  return readSettings().weekStartsOn === 'SUNDAY' ? 'SUNDAY' : 'MONDAY';
}

function readSettings(): DateSettings {
  if (typeof window === 'undefined') return {};
  try { return JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}') as DateSettings; } catch { return {}; }
}

// Until the business settings arrive (first load after sign-in), the device's own timezone is a
// far better guess for "today" than UTC, which is still yesterday just after midnight in EAT.
function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function safeTimeZone(value?: string) {
  if (!value) return deviceTimeZone();
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value }).format(new Date(0));
    return value;
  } catch {
    return deviceTimeZone();
  }
}

function getParts(value: string | Date, timezone?: string) {
  if (typeof value === 'string') {
    const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) return { year: dateOnly[1], month: dateOnly[2], day: dateOnly[3] };
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTimeZone(timezone), year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return { day: get('day'), month: get('month'), year: get('year') };
}

export function formatBusinessDate(value?: string | Date | null) {
  if (!value) return '—';
  const settings = readSettings();
  const parts = getParts(value, settings.timezone);
  if (!parts) return '—';
  const format = settings.dateFormat || 'DD/MM/YYYY';
  if (format === 'MM/DD/YYYY') return `${parts.month}/${parts.day}/${parts.year}`;
  if (format === 'YYYY-MM-DD') return `${parts.year}-${parts.month}-${parts.day}`;
  return `${parts.day}/${parts.month}/${parts.year}`;
}

/**
 * Business calendar day (YYYY-MM-DD) of an invoice/due date. Dates are stored as business-local
 * day boundaries (00:00 EAT = 21:00Z the day before), so they are read in the business time zone.
 * Older due dates were stored as 23:59:59.999Z (end of the UTC day); those keep their UTC day,
 * which the business time zone would otherwise push to the following day.
 */
export function businessCalendarDay(value?: string | Date | null): string | null {
  if (!value) return null;
  const raw = value instanceof Date ? value.toISOString() : value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const legacyEndOfUtcDay = raw.match(/^(\d{4}-\d{2}-\d{2})T23:59:59(?:\.999)?Z$/);
  if (legacyEndOfUtcDay) return legacyEndOfUtcDay[1];
  const parts = getParts(raw, readSettings().timezone);
  return parts ? `${parts.year}-${parts.month}-${parts.day}` : null;
}

export function formatBusinessCalendarDate(value?: string | Date | null) {
  const calendarDay = businessCalendarDay(value);
  if (!calendarDay) return '—';
  const settings = readSettings();
  const [year, month, day] = calendarDay.split('-');
  const format = settings.dateFormat || 'DD/MM/YYYY';
  if (format === 'MM/DD/YYYY') return `${month}/${day}/${year}`;
  if (format === 'YYYY-MM-DD') return `${year}-${month}-${day}`;
  return `${day}/${month}/${year}`;
}

export function formatBusinessDateTime(value?: string | Date | null) {
  if (!value) return '—';
  const settings = readSettings();
  const parts = getParts(value, settings.timezone);
  const date = value instanceof Date ? value : new Date(value);
  if (!parts || Number.isNaN(date.getTime())) return '—';
  const format = settings.timeFormat || '24';
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTimeZone(settings.timezone), hour: '2-digit', minute: '2-digit', hourCycle: format === '12' ? 'h12' : 'h23',
  }).format(date);
  return `${formatBusinessDate(value)} ${time}`;
}
