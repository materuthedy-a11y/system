import { businessDayBounds, businessLocalDay, isRealCalendarDay } from './accounting-period.util';

describe('business calendar days', () => {
  it('reads the calendar day in the business time zone, not UTC', () => {
    // 01:00 on 1 Oct 2026 in Dar es Salaam is still 30 Sep in UTC.
    expect(businessLocalDay(new Date('2026-09-30T22:00:00.000Z'), 'Africa/Dar_es_Salaam')).toBe(
      '2026-10-01',
    );
    expect(businessLocalDay(new Date('2026-09-30T22:00:00.000Z'), 'UTC')).toBe('2026-09-30');
    // An invalid zone falls back to UTC instead of throwing.
    expect(businessLocalDay(new Date('2026-09-30T22:00:00.000Z'), 'Not/AZone')).toBe('2026-09-30');
  });

  it('rejects days that Date would silently roll over', () => {
    expect(isRealCalendarDay('2026-02-28')).toBe(true);
    expect(isRealCalendarDay('2028-02-29')).toBe(true);
    expect(isRealCalendarDay('2026-02-30')).toBe(false);
    expect(isRealCalendarDay('2026-04-31')).toBe(false);
    expect(isRealCalendarDay('2026-13-01')).toBe(false);
    expect(isRealCalendarDay('garbage')).toBe(false);
  });

  it('bounds a whole EAT day', () => {
    expect(businessDayBounds('2026-12-02', 'Africa/Dar_es_Salaam')).toEqual({
      start: new Date('2026-12-01T21:00:00.000Z'),
      end: new Date('2026-12-02T20:59:59.999Z'),
    });
  });
});
