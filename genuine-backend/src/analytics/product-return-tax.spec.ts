import { AnalyticsService } from './analytics.service';

/**
 * Product revenue excludes tax: invoice lines are pre-tax, but return lines are priced from the
 * taxed invoice total, so the invoice's tax share must come off the returned amount.
 */
describe('product performance with taxed returns', () => {
  const product = {
    id: 'p',
    name: 'Soda',
    sku: 'S',
    categoryId: 'c',
    category: { name: 'Drinks' },
    defaultUnit: { name: 'Bottle' },
    buyingPrice: 1000,
  };
  const make = (invoices: unknown[]) =>
    new AnalyticsService(
      {
        business: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'b', currency: 'TZS', timezone: 'Africa/Dar_es_Salaam' }),
        },
        salesInvoice: { findMany: jest.fn().mockResolvedValue(invoices) },
        salesReturn: {
          findMany: jest.fn().mockResolvedValue([
            {
              // Invoice 1,500 + 33.75 tax = 1,533.75; the whole line was returned.
              items: [{ productId: 'p', quantity: 1, total: 1533.75 }],
              invoice: { totalAmount: 1533.75, taxAmount: 33.75 },
            },
          ]),
        },
        inventoryMovement: {
          findMany: jest.fn().mockResolvedValue([]),
          groupBy: jest.fn().mockResolvedValue([]),
        },
        stockBalance: { findMany: jest.fn().mockResolvedValue([]) },
        product: { findMany: jest.fn().mockResolvedValue([product]) },
      } as never,
      {} as never,
      {} as never,
    );

  it('nets a fully returned taxed sale to zero revenue (was −33.75)', async () => {
    const service = make([{ discountAmount: 0, items: [{ quantity: 1, total: 1500, product }] }]);
    const result = await service.getProductPerformance('b', { page: 1, limit: 20 } as never);
    expect(result.data[0]).toMatchObject({ productId: 'p', quantity: 0, revenue: 0 });
  });

  it('shows a return in the range for a product sold before the range', async () => {
    const service = make([]);
    const result = await service.getProductPerformance('b', { page: 1, limit: 20 } as never);
    expect(result.data[0]).toMatchObject({ productId: 'p', quantity: -1, revenue: -1500 });
  });
});
