import { assertAccountingPeriodOpen, businessDayBounds } from './accounting-period.util';

describe('businessDayBounds', () => {
  it('covers the whole local day in East Africa Time (UTC+3)', () => {
    const { start, end } = businessDayBounds('2026-11-30', 'Africa/Dar_es_Salaam');
    expect(start.toISOString()).toBe('2026-11-29T21:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-30T20:59:59.999Z');
  });

  it('uses UTC day bounds for UTC and falls back to UTC for an unknown zone', () => {
    expect(businessDayBounds('2026-06-30', 'UTC').end.toISOString()).toBe(
      '2026-06-30T23:59:59.999Z',
    );
    expect(businessDayBounds('2026-06-30', 'Not/AZone').start.toISOString()).toBe(
      '2026-06-30T00:00:00.000Z',
    );
  });

  it('accepts a full ISO timestamp by reading its calendar day', () => {
    expect(
      businessDayBounds('2026-11-01T00:00:00.000Z', 'Africa/Dar_es_Salaam').start.toISOString(),
    ).toBe('2026-10-31T21:00:00.000Z');
  });
});

describe('assertAccountingPeriodOpen', () => {
  it('passes the posting date to the period lookup and blocks a locked match', async () => {
    const tx = {
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue({ period: '2026-11', status: 'LOCKED' }),
      },
    };
    const lateOnLastDay = new Date('2026-11-30T18:00:00.000Z');
    await expect(
      assertAccountingPeriodOpen(tx as any, 'business-1', lateOnLastDay),
    ).rejects.toThrow('Transactions are blocked for locked period 2026-11');
    expect(tx.accountingPeriod.findFirst.mock.calls[0][0].where).toMatchObject({
      businessId: 'business-1',
      startDate: { lte: lateOnLastDay },
      endDate: { gte: lateOnLastDay },
    });
  });
});
