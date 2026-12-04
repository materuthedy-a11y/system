import { AnalyticsService } from './analytics.service';

/** Report dates and buckets are business (EAT) calendar days, like the Payments reports. */
describe('analytics business-day ranges', () => {
  const prisma = {
    business: {
      findUnique: jest.fn().mockResolvedValue({
        currency: 'TZS',
        timezone: 'Africa/Dar_es_Salaam',
        financialYear: 'CALENDAR',
        settings: { dateFormat: 'DD/MM/YYYY', weekStartsOn: 'MONDAY' },
      }),
    },
  };
  const service = new AnalyticsService(prisma as never, {} as never, {} as never) as unknown as {
    getDateRange: (
      b: string,
      f: Record<string, string>,
    ) => Promise<{ startDate: Date; endDate: Date; periodName: string }>;
    floorBucket: (d: Date, g: string, w: string, tz: string) => Date;
    bucketLabel: (d: Date, g: string, tz: string) => string;
  };
  const EAT = 'Africa/Dar_es_Salaam';

  it('treats YYYY-MM-DD as whole EAT days', async () => {
    const range = await service.getDateRange('b', { dateFrom: '2026-12-01', dateTo: '2026-12-31' });
    expect(range.startDate).toEqual(new Date('2026-11-30T21:00:00.000Z'));
    expect(range.endDate).toEqual(new Date('2026-12-31T20:59:59.999Z'));
    expect(range.periodName).toBe('2026-12-01 to 2026-12-31');
    await expect(service.getDateRange('b', { dateFrom: '2026-02-30' })).rejects.toThrow(
      'real calendar date',
    );
  });

  it('puts 01:00 EAT on 1 Dec into December buckets, not November', () => {
    const lateUtc = new Date('2026-11-30T22:00:00.000Z');
    expect(
      service.bucketLabel(service.floorBucket(lateUtc, 'MONTHLY', 'MONDAY', EAT), 'MONTHLY', EAT),
    ).toBe('2026-12');
    expect(
      service.bucketLabel(service.floorBucket(lateUtc, 'DAILY', 'MONDAY', EAT), 'DAILY', EAT),
    ).toBe('2026-12-01');
    expect(
      service.bucketLabel(
        service.floorBucket(lateUtc, 'QUARTERLY', 'MONDAY', EAT),
        'QUARTERLY',
        EAT,
      ),
    ).toBe('2026-Q4');
    // 1 Dec 2026 (EAT) is a Tuesday: the Monday week starts 30 Nov at 00:00 EAT.
    expect(service.floorBucket(lateUtc, 'WEEKLY', 'MONDAY', EAT)).toEqual(
      new Date('2026-11-29T21:00:00.000Z'),
    );
  });
});
