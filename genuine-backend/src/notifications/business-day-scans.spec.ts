import 'reflect-metadata';
import { LoggerService } from '../common/logger/logger.service';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from './notifications.service';

const make = (prisma: Record<string, unknown>) => {
  const service = new NotificationsService(
    prisma as unknown as PrismaService,
    { error: jest.fn() } as unknown as LoggerService,
  );
  const publish = jest.spyOn(service, 'publishEvent').mockResolvedValue(undefined);
  return { service, publish };
};

/** Low-stock alerts fire once per episode (owner decision 04/12/2026), not once per day. */
describe('low-stock alerts fire once per episode', () => {
  const product = { name: 'Soda', minimumStock: 5, reorderLevel: 10 };
  const setup = (balance: unknown, claimed = 1, lowStockThreshold = 0) => {
    const executeRaw = jest.fn().mockResolvedValue(claimed);
    const ctx = make({
      businessSettings: { findUnique: jest.fn().mockResolvedValue({ lowStockThreshold }) },
      product: { findFirst: jest.fn().mockResolvedValue(product) },
      stockBalance: { findFirst: jest.fn().mockResolvedValue(balance) },
      location: { findFirst: jest.fn().mockResolvedValue({ name: 'Main' }) },
      $executeRaw: executeRaw,
    });
    return { ...ctx, executeRaw };
  };

  it('alerts when stock first reaches the threshold, keyed by the episode', async () => {
    const { service, publish, executeRaw } = setup({
      id: 's1',
      quantity: 10,
      lowStockAlertedAt: null,
    });
    await service.checkStockLevel('b', 'p', 'l');
    expect(executeRaw).toHaveBeenCalledTimes(1); // the claim
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0][0].idempotencyKey).toMatch(/^LOW_STOCK:p:l:\d{4}-\d{2}-\d{2}T/);
  });

  it('stays quiet while the same episode is still low', async () => {
    const { service, publish } = setup({ id: 's1', quantity: 3, lowStockAlertedAt: new Date() }, 0);
    await service.checkStockLevel('b', 'p', 'l');
    expect(publish).not.toHaveBeenCalled();
  });

  it('re-arms once stock is back above the threshold', async () => {
    const { service, publish, executeRaw } = setup({
      id: 's1',
      quantity: 11,
      lowStockAlertedAt: new Date(),
    });
    await service.checkStockLevel('b', 'p', 'l');
    expect(publish).not.toHaveBeenCalled();
    expect(executeRaw).toHaveBeenCalledTimes(1); // the reset
  });

  it('uses the business-wide low-stock threshold like the Inventory report', async () => {
    // Product levels 5/10, business minimum 20: 15 units is low.
    const { service, publish } = setup({ id: 's1', quantity: 15, lowStockAlertedAt: null }, 1, 20);
    await service.checkStockLevel('b', 'p', 'l');
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0][0].variables).toMatchObject({ threshold: 20, quantity: 15 });
  });

  it('ignores locations that do not carry the product', async () => {
    const { service, publish, executeRaw } = setup(null);
    await service.checkStockLevel('b', 'p', 'l');
    expect(publish).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('scans every unclaimed low pair and keeps going when one claim fails', async () => {
    const row = (i: number) => ({
      balanceId: `s${i}`,
      businessId: 'b',
      productId: `p${i}`,
      productName: `P${i}`,
      locationId: 'l',
      locationName: 'Main',
      quantity: 0,
      threshold: 1,
    });
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce(Array.from({ length: 500 }, (_, i) => row(i)))
      .mockResolvedValueOnce([row(500)]);
    // 1st call: re-arm statement; 2nd: first claim fails; the rest claim successfully.
    const executeRaw = jest
      .fn()
      .mockResolvedValueOnce(0)
      .mockRejectedValueOnce(new Error('claim failed'))
      .mockResolvedValue(1);
    const { service, publish } = make({
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      business: { findMany: jest.fn().mockResolvedValue([]) },
      salesInvoice: { findMany: jest.fn().mockResolvedValue([]) },
    });
    await service.runScheduledScans();
    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledTimes(500);
  });
});

/** Overdue counts follow the business day (EAT), not the UTC day; customers are not emailed. */
describe('payment-due scan', () => {
  // 01:30 on 5 Dec 2026 in Dar es Salaam is still 4 Dec in UTC.
  beforeAll(() =>
    jest.useFakeTimers({
      now: new Date('2026-12-04T22:30:00.000Z'),
      doNotFake: ['nextTick', 'setImmediate'],
    }),
  );
  afterAll(() => jest.useRealTimers());

  it('counts overdue days between EAT calendar days and notifies staff only', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'inv-1',
          businessId: 'b',
          invoiceNumber: 'INV-1',
          dueDate: new Date('2026-12-01T00:00:00.000Z'),
          issuedDate: null,
          balance: 50,
          customer: { name: 'C' },
          business: { currency: 'TZS', timezone: 'Africa/Dar_es_Salaam' },
        },
      ])
      .mockResolvedValue([]);
    const { service, publish } = make({
      business: { findMany: jest.fn().mockResolvedValue([{ timezone: 'Africa/Dar_es_Salaam' }]) },
      salesInvoice: { findMany },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    });
    await service.runScheduledScans();
    const event = publish.mock.calls.find((call) => call[0].eventType === 'PAYMENT_DUE')?.[0];
    // 1 Dec → 5 Dec (EAT) is 4 days; the UTC clock would still say 3.
    expect(event?.variables).toMatchObject({ daysOverdue: 4 });
    expect(event?.externalRecipients).toBeUndefined();
    expect(findMany.mock.calls[0][0].where.OR[0].dueDate.lte).toEqual(
      new Date('2026-12-05T20:59:59.999Z'),
    );
  });
});
