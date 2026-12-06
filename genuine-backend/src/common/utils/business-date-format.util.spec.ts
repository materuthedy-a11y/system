import {
  formatBusinessDateTime,
  formatCalendarDay,
  withBusinessDates,
} from './business-date-format.util';

const EAT = 'Africa/Dar_es_Salaam';

describe('business date formatting for exports', () => {
  it('shows report boundaries as the business calendar day, not the UTC instant', () => {
    // 6 Dec 23:59:59.999 EAT = end of the "as of 6 Dec" report day.
    expect(formatBusinessDateTime(new Date('2026-12-06T20:59:59.999Z'), EAT, 'DD/MM/YYYY')).toBe(
      '06/12/2026',
    );
    // 1 Nov 00:00 EAT is 31 Oct 21:00 UTC: must read 01/11/2026.
    expect(formatBusinessDateTime(new Date('2026-10-31T21:00:00.000Z'), EAT, 'DD/MM/YYYY')).toBe(
      '01/11/2026',
    );
  });

  it('shows other instants with local time, and honours the date format setting', () => {
    const instant = new Date('2026-12-06T09:57:22.732Z');
    expect(formatBusinessDateTime(instant, EAT, 'DD/MM/YYYY')).toBe('06/12/2026 12:57');
    expect(formatBusinessDateTime(instant, EAT, 'MM/DD/YYYY')).toBe('12/06/2026 12:57');
    expect(formatBusinessDateTime(instant, EAT, 'YYYY-MM-DD')).toBe('2026-12-06 12:57');
    expect(formatCalendarDay('2026-11-01', 'DD/MM/YYYY')).toBe('01/11/2026');
  });

  it('rewrites dates deep inside a report but leaves other text and numbers alone', () => {
    const report = {
      period: '2026-11-01 to 2026-12-06',
      asOf: '2026-12-06T20:59:59.999Z',
      rows: [
        { sku: 'PH21-2026-11-01-X', lastSale: new Date('2026-11-23T04:38:58.289Z'), total: 12000 },
      ],
    };
    expect(withBusinessDates(report, EAT, 'DD/MM/YYYY')).toEqual({
      period: '01/11/2026 to 06/12/2026',
      asOf: '06/12/2026',
      rows: [{ sku: 'PH21-2026-11-01-X', lastSale: '23/11/2026 07:38', total: 12000 }],
    });
  });
});
