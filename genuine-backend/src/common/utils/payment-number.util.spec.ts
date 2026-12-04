import { businessYearMonth } from './payment-number.util';

describe('businessYearMonth', () => {
  it('uses the business time zone, not UTC, at month boundaries', () => {
    // 00:30 on 1 Dec 2026 in Dar es Salaam is still 30 Nov in UTC.
    expect(businessYearMonth(new Date('2026-11-30T21:30:00.000Z'), 'Africa/Dar_es_Salaam')).toBe(
      '202612',
    );
    expect(businessYearMonth(new Date('2026-11-30T21:30:00.000Z'), 'UTC')).toBe('202611');
    // 23:59 on 31 Dec 2026 EAT stays in December; 00:00 on 1 Jan 2027 EAT is January.
    expect(businessYearMonth(new Date('2026-12-31T20:59:59.999Z'), 'Africa/Dar_es_Salaam')).toBe(
      '202612',
    );
    expect(businessYearMonth(new Date('2026-12-31T21:00:00.000Z'), 'Africa/Dar_es_Salaam')).toBe(
      '202701',
    );
  });
});
