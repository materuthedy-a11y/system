import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Milliseconds the given time zone is ahead of UTC at `at` (EAT → +3h). */
function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

function localMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day);
  return new Date(guess - zoneOffsetMs(new Date(guess), timeZone));
}

/**
 * First and last instant of a calendar day (YYYY-MM-DD) in the business time zone.
 * Accounting periods are whole days: a period ending 30/11 must include every
 * transaction on 30/11, so `endDate` is the last millisecond of that day.
 */
export function businessDayBounds(day: string, timeZone: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) throw new Error(`Invalid calendar day: ${day}`);
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  let zone = timeZone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch {
    zone = 'UTC';
  }
  const start = localMidnight(year, month, date, zone);
  const next = localMidnight(year, month, date + 1, zone);
  return { start, end: new Date(next.getTime() - 1) };
}

/** Calendar day (YYYY-MM-DD) of an instant in the business time zone (UTC if the zone is invalid). */
export function businessLocalDay(date: Date, timeZone: string): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  try {
    return format(timeZone);
  } catch {
    return format('UTC');
  }
}

/** True for an existing YYYY-MM-DD day (rejects e.g. 2026-02-30, which Date would roll over). */
export function isRealCalendarDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return false;
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return day.toISOString().slice(0, 10) === match[0];
}

/** Reject posting dates inside locked or closed business periods. */
export async function assertAccountingPeriodOpen(
  tx: Prisma.TransactionClient,
  businessId: string,
  date: Date,
): Promise<void> {
  const period = await tx.accountingPeriod.findFirst({
    where: {
      businessId,
      startDate: { lte: date },
      endDate: { gte: date },
      status: { in: ['LOCKED', 'CLOSED'] },
    },
    select: { period: true, status: true },
  });
  if (period) {
    throw new ConflictException(
      `Transactions are blocked for ${period.status.toLowerCase()} period ${period.period}`,
    );
  }
}
