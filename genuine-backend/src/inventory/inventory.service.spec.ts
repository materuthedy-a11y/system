import { InventoryService } from './inventory.service';
import { PrismaService } from '../database/prisma.service';

function createPrismaMock() {
  const prisma: any = {
    user: { findFirst: jest.fn() },
    stockBalance: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      groupBy: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    product: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    inventoryMovement: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      groupBy: jest.fn(),
      create: jest.fn(),
    },
    stockAdjustment: {
      count: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    stockTransfer: {
      count: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    stockTransferItem: { update: jest.fn(), findMany: jest.fn() },
    physicalCount: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    business: { findUnique: jest.fn() },
    businessSettings: { findUnique: jest.fn() },
    location: { findMany: jest.fn(), findFirst: jest.fn() },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((callback: (tx: any) => unknown) => callback(prisma));
  return prisma;
}

describe('InventoryService location scope and thresholds', () => {
  it('includes each active product base unit in inventory form options', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'product-a',
        name: 'QA product',
        sku: 'QA-1',
        minimumStock: 4,
        reorderLevel: 12,
        buyingPrice: 100,
        defaultUnit: { name: 'Bottle', symbol: 'btl' },
      },
    ]);
    prisma.location.findMany.mockResolvedValue([]);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const result = await service.getInventoryOptions('business-a', 'owner-a');

    expect(result.products[0].defaultUnit).toEqual({ name: 'Bottle', symbol: 'btl' });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { businessId: 'business-a', status: 'ACTIVE' },
        select: expect.objectContaining({
          defaultUnit: { select: { name: true, symbol: true } },
        }),
      }),
    );
  });

  it('rejects empty reorder threshold updates without database writes', async () => {
    const prisma = createPrismaMock();
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await expect(
      service.updateReorderPoint('business-a', 'owner-a', 'product-a', {}),
    ).rejects.toThrow('Provide minimumStock or reorderLevel');

    expect(prisma.product.findFirst).not.toHaveBeenCalled();
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('updates reorder thresholds and records the exact before/after audit values', async () => {
    const prisma = createPrismaMock();
    prisma.product.findFirst.mockResolvedValue({
      id: 'product-a',
      businessId: 'business-a',
      status: 'ACTIVE',
      name: 'QA product',
      sku: 'QA-1',
      minimumStock: 4,
      reorderLevel: 4,
      buyingPrice: 100,
    });
    prisma.product.update.mockResolvedValue({
      id: 'product-a',
      name: 'QA product',
      sku: 'QA-1',
      minimumStock: 4,
      reorderLevel: 12,
      buyingPrice: 100,
    });

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const result = await service.updateReorderPoint('business-a', 'owner-a', 'product-a', {
      minimumStock: 4,
      reorderLevel: 12,
    });

    expect(result).toEqual(expect.objectContaining({ minimumStock: 4, reorderLevel: 12 }));
    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'product-a' },
        data: { minimumStock: 4, reorderLevel: 12 },
      }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: 'business-a',
        userId: 'owner-a',
        action: 'UPDATE_REORDER_POINTS',
        entityId: 'product-a',
        beforeData: JSON.stringify({ minimumStock: 4, reorderLevel: 4 }),
        afterData: JSON.stringify({ minimumStock: 4, reorderLevel: 12 }),
      }),
    });
  });

  it('treats saving unchanged reorder thresholds as an idempotent no-op without audit noise', async () => {
    const prisma = createPrismaMock();
    const existing = {
      id: 'product-a',
      businessId: 'business-a',
      status: 'ACTIVE',
      name: 'QA product',
      sku: 'QA-1',
      minimumStock: 4,
      reorderLevel: 12,
      buyingPrice: 100,
    };
    prisma.product.findFirst.mockResolvedValue(existing);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const result = await service.updateReorderPoint('business-a', 'owner-a', 'product-a', {
      minimumStock: 4,
      reorderLevel: 12,
    });

    expect(result).toEqual(expect.objectContaining({ minimumStock: 4, reorderLevel: 12 }));
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('does not expose a product from another business when updating reorder thresholds', async () => {
    const prisma = createPrismaMock();
    prisma.product.findFirst.mockResolvedValue(null);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    await expect(
      service.updateReorderPoint('business-b', 'owner-b', 'product-a', {
        minimumStock: 4,
        reorderLevel: 12,
      }),
    ).rejects.toThrow('Active product not found');

    expect(prisma.product.findFirst).toHaveBeenCalledWith({
      where: { id: 'product-a', businessId: 'business-b', status: 'ACTIVE' },
    });
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('returns a retryable conflict and makes no changes after a serialization failure', async () => {
    const prisma = createPrismaMock();
    prisma.$transaction.mockRejectedValue(
      Object.assign(new Error('serialization conflict'), { code: 'P2034' }),
    );

    const service = new InventoryService(prisma as PrismaService, {} as never);
    await expect(
      service.updateReorderPoint('business-a', 'owner-a', 'product-a', {
        minimumStock: 4,
        reorderLevel: 12,
      }),
    ).rejects.toThrow('Inventory changed concurrently; refresh and retry');

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: 'Serializable' }),
    );
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects minimum stock above reorder level without changing the product or audit log', async () => {
    const prisma = createPrismaMock();
    prisma.product.findFirst.mockResolvedValue({
      id: 'product-a',
      businessId: 'business-a',
      status: 'ACTIVE',
      minimumStock: 4,
      reorderLevel: 12,
    });

    const service = new InventoryService(prisma as PrismaService, {} as never);
    await expect(
      service.updateReorderPoint('business-a', 'owner-a', 'product-a', {
        minimumStock: 13,
        reorderLevel: 12,
      }),
    ).rejects.toThrow('Minimum stock cannot exceed reorder level');
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('distinguishes saved balance rows from low-stock product/location pairs with implicit zero stock', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.stockBalance.findMany.mockResolvedValue([
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: 5,
        product: { defaultUnit: { symbol: 'PCS' } },
      },
      {
        productId: 'product-a',
        locationId: 'location-b',
        quantity: 0,
        product: { defaultUnit: { symbol: 'PCS' } },
      },
      {
        productId: 'product-b',
        locationId: 'location-b',
        quantity: 3,
        product: { defaultUnit: { symbol: 'BOX' } },
      },
    ]);
    prisma.product.findMany.mockResolvedValue([
      { id: 'product-a', minimumStock: 2, reorderLevel: 5, defaultUnit: { symbol: 'PCS' } },
      { id: 'product-b', minimumStock: 1, reorderLevel: 2, defaultUnit: { symbol: 'BOX' } },
    ]);
    prisma.inventoryMovement.findMany.mockResolvedValue([]);
    prisma.stockAdjustment.count.mockResolvedValue(0);
    prisma.stockTransfer.count.mockResolvedValue(0);
    prisma.physicalCount.count.mockResolvedValue(0);
    prisma.businessSettings.findUnique.mockResolvedValue({ lowStockThreshold: 0 });
    prisma.location.findMany.mockResolvedValue([{ id: 'location-a' }, { id: 'location-b' }]);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    jest.spyOn(service, 'getStockValuationReport').mockResolvedValue({ totalValue: 800 } as never);
    jest.spyOn(service, 'getStockExpiryReport').mockResolvedValue({ total: 0 } as never);
    // The dashboard count comes from the Low-stock report itself, so both screens always agree.
    jest.spyOn(service, 'getLowStockReport').mockResolvedValue({ total: 3 } as never);

    const result = await service.getInventoryDashboard('business-a', 'owner-a');

    // There are two materialized StockBalance rows, but three of four product/location
    // pairs are at/below reorder once missing balances are correctly treated as zero.
    expect(result.stockQuantitiesByUnit).toEqual([
      { unit: 'BOX', quantity: 3 },
      { unit: 'PCS', quantity: 5 },
    ]);
    expect(result.lowStockProductLocationPairs).toBe(3);
    expect(service.getLowStockReport).toHaveBeenCalledWith(
      'business-a',
      'owner-a',
      expect.objectContaining({ page: 1 }),
    );
    expect(result).not.toHaveProperty('totalStockUnits');
    expect(result).not.toHaveProperty('totalStockQuantity');
    expect(result).not.toHaveProperty('lowStockBalances');
  });

  it('limits inventory dashboard totals, alerts and queues to assigned locations', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Staff', isSystem: false } }],
      locationAccesses: [{ locationId: 'location-a' }],
    });
    prisma.stockBalance.findMany.mockResolvedValue([]);
    prisma.product.findMany.mockResolvedValue([]);
    prisma.inventoryMovement.findMany.mockResolvedValue([]);
    prisma.stockAdjustment.count.mockResolvedValue(0);
    prisma.stockTransfer.count.mockResolvedValue(0);
    prisma.physicalCount.count.mockResolvedValue(0);
    prisma.businessSettings.findUnique.mockResolvedValue({ lowStockThreshold: 0 });
    prisma.location.findMany.mockResolvedValue([{ id: 'location-a' }]);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    jest.spyOn(service, 'getStockValuationReport').mockResolvedValue({ totalValue: 0 } as never);
    jest.spyOn(service, 'getStockExpiryReport').mockResolvedValue({ total: 0 } as never);
    jest.spyOn(service, 'getLowStockReport').mockResolvedValue({ total: 1 } as never);

    await service.getInventoryDashboard('business-a', 'staff-a');

    expect(prisma.stockBalance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          product: { businessId: 'business-a' },
          location: { businessId: 'business-a', id: { in: ['location-a'] } },
        },
      }),
    );
    expect(prisma.inventoryMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          location: { businessId: 'business-a', id: { in: ['location-a'] } },
        }),
      }),
    );
    expect(prisma.stockAdjustment.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          items: {
            some: { locationId: { in: ['location-a'] } },
            every: { locationId: { in: ['location-a'] } },
          },
        }),
      }),
    );
    expect(prisma.stockTransfer.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fromLocationId: { in: ['location-a'] },
          toLocationId: { in: ['location-a'] },
        }),
      }),
    );
    expect(prisma.physicalCount.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ location: { id: { in: ['location-a'] } } }),
      }),
    );
    expect(service.getStockValuationReport).toHaveBeenCalledWith(
      'business-a',
      'staff-a',
      expect.any(Object),
    );
  });

  it('treats stock exactly at minimum as not below minimum but still at or below reorder', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Staff', isSystem: false } }],
      locationAccesses: [{ locationId: 'location-a' }],
    });
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'product-a',
        name: 'Product A',
        sku: 'A',
        minimumStock: 5,
        reorderLevel: 10,
        buyingPrice: 100,
        stocks: [{ locationId: 'location-a', quantity: 5 }],
      },
    ]);
    prisma.location.findMany.mockResolvedValue([{ id: 'location-a', name: 'Location A' }]);
    prisma.businessSettings.findUnique.mockResolvedValue({ lowStockThreshold: 0 });
    prisma.inventoryMovement.groupBy.mockResolvedValue([]);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const result = await service.getLowStockReport('business-a', 'staff-a', {
      page: 1,
      limit: 20,
    } as never);

    expect(result.data).toEqual([
      expect.objectContaining({
        quantity: 5,
        belowMinimum: false,
        atOrBelowReorderLevel: true,
      }),
    ]);
  });

  it('reports only locations that hold a balance for the product, like the low-stock alerts', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'product-a',
        name: 'Product A',
        sku: 'A',
        minimumStock: 10,
        reorderLevel: 4,
        buyingPrice: 100,
        stocks: [{ locationId: 'shop', quantity: 10 }],
      },
    ]);
    prisma.location.findMany.mockResolvedValue([
      { id: 'shop', name: 'Shop' },
      { id: 'never-stocked', name: 'Warehouse' },
    ]);
    prisma.businessSettings.findUnique.mockResolvedValue({ lowStockThreshold: 0 });
    prisma.inventoryMovement.groupBy.mockResolvedValue([]);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const result = await service.getLowStockReport('business-a', 'owner-a', {
      page: 1,
      limit: 20,
    } as never);

    // At the higher of minimum (10) and reorder (4): included, as the notification scan does.
    expect(result.data).toEqual([expect.objectContaining({ locationName: 'Shop', quantity: 10 })]);
    expect(result).toEqual(
      expect.objectContaining({ total: 1, productCount: 1, locationCount: 1 }),
    );
  });

  it('skips zero balances at locations that never carried the product', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'product-a',
        name: 'Product A',
        sku: 'A',
        minimumStock: 2,
        reorderLevel: 5,
        buyingPrice: 100,
        stocks: [
          { locationId: 'sold-out', quantity: 0 },
          { locationId: 'never-carried', quantity: 0 },
        ],
      },
    ]);
    prisma.location.findMany.mockResolvedValue([
      { id: 'sold-out', name: 'Shop' },
      { id: 'never-carried', name: 'Warehouse' },
    ]);
    prisma.businessSettings.findUnique.mockResolvedValue({ lowStockThreshold: 0 });
    prisma.inventoryMovement.groupBy
      .mockResolvedValueOnce([]) // recent sales usage
      .mockResolvedValueOnce([{ productId: 'product-a', locationId: 'sold-out' }]); // carried pairs

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const result = await service.getLowStockReport('business-a', 'owner-a', {
      page: 1,
      limit: 20,
    } as never);

    expect(result.data).toEqual([expect.objectContaining({ locationName: 'Shop', quantity: 0 })]);
    expect(result.total).toBe(1);
  });

  it('applies the business threshold to effective limits and keeps minimum strict while reorder is inclusive', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'product-a',
        name: 'PH24 QA product',
        sku: 'PH24-QA-1',
        minimumStock: 2,
        reorderLevel: 4,
        buyingPrice: 1000,
        stocks: [
          { locationId: 'location-at-threshold', quantity: 5 },
          { locationId: 'location-below-threshold', quantity: 4 },
          { locationId: 'location-above-threshold', quantity: 6 },
        ],
      },
    ]);
    prisma.location.findMany.mockResolvedValue([
      { id: 'location-at-threshold', name: 'At threshold' },
      { id: 'location-below-threshold', name: 'Below threshold' },
      { id: 'location-above-threshold', name: 'Above threshold' },
    ]);
    prisma.businessSettings.findUnique.mockResolvedValue({ lowStockThreshold: 5 });
    prisma.inventoryMovement.groupBy.mockResolvedValue([]);

    const service = new InventoryService(prisma as PrismaService, {} as never);
    const reorder = await service.getLowStockReport('business-a', 'owner-a', {
      page: 1,
      limit: 20,
      type: 'REORDER',
    } as never);
    const belowMinimum = await service.getLowStockReport('business-a', 'owner-a', {
      page: 1,
      limit: 20,
      type: 'BELOW_MINIMUM',
    } as never);

    expect(reorder.data).toEqual([
      expect.objectContaining({
        locationName: 'At threshold',
        quantity: 5,
        minimumStock: 5,
        reorderLevel: 5,
        belowMinimum: false,
        atOrBelowReorderLevel: true,
      }),
      expect.objectContaining({
        locationName: 'Below threshold',
        quantity: 4,
        minimumStock: 5,
        reorderLevel: 5,
        belowMinimum: true,
        atOrBelowReorderLevel: true,
      }),
    ]);
    expect(reorder.total).toBe(2);
    expect(belowMinimum.data).toEqual([
      expect.objectContaining({
        locationName: 'Below threshold',
        quantity: 4,
        minimumStock: 5,
        reorderLevel: 5,
        belowMinimum: true,
        atOrBelowReorderLevel: true,
      }),
    ]);
    expect(belowMinimum.total).toBe(1);
  });
});

describe('InventoryService valuation report costing methods', () => {
  it('compares FIFO and weighted-average values using isolated movement layers', async () => {
    const prisma = createPrismaMock();
    const product = {
      id: 'product-a',
      name: 'Isolated FIFO QA product',
      sku: 'FIFO-QA-1',
      buyingPrice: 15,
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
      stocks: [
        {
          productId: 'product-a',
          locationId: 'location-a',
          quantity: 6,
          location: { id: 'location-a', name: 'QA Warehouse' },
        },
      ],
    };
    const movements = [
      {
        id: 'purchase-a',
        productId: 'product-a',
        locationId: 'location-a',
        type: 'PURCHASE',
        quantity: 5,
        unitCost: 10,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
        product: { id: 'product-a', name: product.name, sku: product.sku, buyingPrice: 15 },
        location: { id: 'location-a', name: 'QA Warehouse' },
      },
      {
        id: 'purchase-b',
        productId: 'product-a',
        locationId: 'location-a',
        type: 'PURCHASE',
        quantity: 5,
        unitCost: 20,
        createdAt: new Date('2026-11-02T00:00:00.000Z'),
        product: { id: 'product-a', name: product.name, sku: product.sku, buyingPrice: 15 },
        location: { id: 'location-a', name: 'QA Warehouse' },
      },
      {
        id: 'sale-a',
        productId: 'product-a',
        locationId: 'location-a',
        type: 'SALE',
        quantity: -4,
        unitCost: 15,
        createdAt: new Date('2026-11-03T00:00:00.000Z'),
        product: { id: 'product-a', name: product.name, sku: product.sku, buyingPrice: 15 },
        location: { id: 'location-a', name: 'QA Warehouse' },
      },
    ];
    prisma.product.findMany.mockResolvedValue([product]);
    prisma.inventoryMovement.findMany.mockResolvedValue(movements);
    const service = new InventoryService(prisma as PrismaService, {} as never);

    const fifo = await service.getStockValuationReport('business-a', '', {
      page: 1,
      limit: 20,
      valuationMethod: 'FIFO',
    });
    const weightedAverage = await service.getStockValuationReport('business-a', '', {
      page: 1,
      limit: 20,
      valuationMethod: 'WEIGHTED_AVERAGE',
    });

    expect(fifo).toEqual(
      expect.objectContaining({
        costingMethod: 'FIFO',
        totalValue: 110,
        data: [expect.objectContaining({ quantity: 6, averageUnitCost: 18.3333, totalValue: 110 })],
      }),
    );
    expect(weightedAverage).toEqual(
      expect.objectContaining({
        costingMethod: 'WEIGHTED_AVERAGE',
        totalValue: 90,
        data: [expect.objectContaining({ quantity: 6, averageUnitCost: 15, totalValue: 90 })],
      }),
    );
  });
});

describe('InventoryService expiry reports', () => {
  const expiryBatches = [
    ['expired-yesterday', '2026-11-19'],
    ['expires-today', '2026-11-20'],
    ['expires-in-7-days', '2026-11-27'],
    ['expires-in-30-days', '2026-12-20'],
    ['expires-in-90-days', '2027-02-18'],
    ['expires-in-91-days', '2027-02-19'],
  ].map(([batchNumber, expiryDate]) => ({
    id: `movement-${batchNumber}`,
    businessId: 'business-a',
    productId: 'product-a',
    locationId: 'location-a',
    type: 'PURCHASE',
    quantity: 1,
    unitCost: 100,
    batchNumber,
    expiryDate: new Date(`${expiryDate}T00:00:00.000Z`),
    createdAt: new Date('2026-11-01T12:00:00.000Z'),
    product: { id: 'product-a', name: 'Expiry QA product', sku: 'EXP-QA-1', buyingPrice: 100 },
    location: { id: 'location-a', name: 'Main Warehouse' },
  }));

  function setup() {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.location.findMany.mockResolvedValue([{ id: 'location-a', name: 'Main Warehouse' }]);
    prisma.inventoryMovement.findMany.mockResolvedValue(expiryBatches);
    prisma.stockBalance.findMany.mockResolvedValue([
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: expiryBatches.length,
        product: { defaultUnit: { symbol: 'btl' } },
      },
    ]);
    return prisma;
  }

  it('treats expiry dates as calendar days and applies inclusive 7/30/90-day windows', async () => {
    const prisma = setup();
    const service = new InventoryService(prisma as PrismaService, {} as never);
    const base = { page: 1, limit: 20, asOfDate: '2026-11-20T12:00:00.000Z' };

    const all = await service.getStockExpiryReport('business-a', 'owner-a', {
      ...base,
      status: 'ALL',
    } as never);
    const expired = await service.getStockExpiryReport('business-a', 'owner-a', {
      ...base,
      status: 'EXPIRED',
    } as never);
    const next7 = await service.getStockExpiryReport('business-a', 'owner-a', {
      ...base,
      status: 'EXPIRING_7_DAYS',
    } as never);
    const next30 = await service.getStockExpiryReport('business-a', 'owner-a', {
      ...base,
      status: 'EXPIRING_30_DAYS',
    } as never);
    const next90 = await service.getStockExpiryReport('business-a', 'owner-a', {
      ...base,
      status: 'EXPIRING_90_DAYS',
    } as never);

    expect(all.data).toHaveLength(6);
    expect(all.data.map((row) => row.daysUntilExpiry)).toEqual([-1, 0, 7, 30, 90, 91]);
    expect(all.data[1]).toEqual(
      expect.objectContaining({
        batchNumber: 'expires-today',
        daysUntilExpiry: 0,
        status: 'EXPIRING',
      }),
    );
    expect(expired.data.map((row) => row.batchNumber)).toEqual(['expired-yesterday']);
    expect(next7.data.map((row) => row.batchNumber)).toEqual([
      'expires-today',
      'expires-in-7-days',
    ]);
    expect(next30.data.map((row) => row.batchNumber)).toEqual([
      'expires-today',
      'expires-in-7-days',
      'expires-in-30-days',
    ]);
    expect(next90.data.map((row) => row.batchNumber)).toEqual([
      'expires-today',
      'expires-in-7-days',
      'expires-in-30-days',
      'expires-in-90-days',
    ]);
    expect(all.untrackedExpiryQuantity).toBe(0);
  });

  it('combines movement layers for the same batch, location, and expiry date', async () => {
    const prisma = setup();
    const duplicateBatch = {
      ...expiryBatches[0],
      id: 'movement-expired-yesterday-adjustment',
      quantity: 1,
    };
    prisma.inventoryMovement.findMany.mockResolvedValue([...expiryBatches, duplicateBatch]);
    prisma.stockBalance.findMany.mockResolvedValue([
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: expiryBatches.length + 1,
        product: { defaultUnit: { symbol: 'btl' } },
      },
    ]);
    const service = new InventoryService(prisma as PrismaService, {} as never);

    const report = await service.getStockExpiryReport('business-a', 'owner-a', {
      page: 1,
      limit: 20,
      status: 'ALL',
      asOfDate: '2026-11-20',
    } as never);

    expect(report.total).toBe(6);
    expect(report.data.filter((row) => row.batchNumber === 'expired-yesterday')).toHaveLength(1);
    expect(report.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ batchNumber: 'expired-yesterday', quantity: 2 }),
      ]),
    );
  });

  it('limits expiry layers and untracked quantities to active locations assigned to the user', async () => {
    const prisma = setup();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Staff', isSystem: false } }],
      locationAccesses: [{ locationId: 'location-a' }],
    });
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await service.getStockExpiryReport('business-a', 'staff-a', { page: 1, limit: 20 } as never);

    expect(prisma.location.findMany).toHaveBeenCalledWith({
      where: { businessId: 'business-a', isActive: true, id: { in: ['location-a'] } },
      select: { id: true },
    });
    expect(prisma.inventoryMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          location: { businessId: 'business-a', id: { in: ['location-a'] } },
        }),
      }),
    );
    expect(prisma.stockBalance.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          location: { businessId: 'business-a', id: { in: ['location-a'] } },
        }),
      }),
    );
  });

  it('reports untracked stock quantities separately by base unit', async () => {
    const prisma = setup();
    prisma.stockBalance.findMany.mockResolvedValue([
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: 6,
        product: {
          id: 'product-a',
          name: 'Expiry QA product',
          sku: 'EXP-QA-1',
          buyingPrice: 100,
          defaultUnit: { symbol: 'btl' },
        },
        location: { id: 'location-a', name: 'Main Warehouse' },
      },
      {
        productId: 'product-b',
        locationId: 'location-a',
        quantity: 2,
        product: {
          id: 'product-b',
          name: 'Bag product',
          sku: 'BAG-1',
          buyingPrice: 100,
          defaultUnit: { symbol: 'bag' },
        },
        location: { id: 'location-a', name: 'Main Warehouse' },
      },
      {
        productId: 'product-c',
        locationId: 'location-a',
        quantity: 4,
        product: {
          id: 'product-c',
          name: 'Count product',
          sku: 'UNIT-1',
          buyingPrice: 100,
          defaultUnit: { symbol: 'UNIT' },
        },
        location: { id: 'location-a', name: 'Main Warehouse' },
      },
    ]);
    const service = new InventoryService(prisma as PrismaService, {} as never);

    const report = await service.getStockExpiryReport('business-a', 'owner-a', {
      page: 1,
      limit: 20,
      status: 'ALL',
    } as never);

    expect(report.untrackedExpiryQuantity).toBe(6);
    expect(report.untrackedExpiryQuantityByUnit).toEqual([
      { unit: 'bag', quantity: 2 },
      { unit: 'UNIT', quantity: 4 },
    ]);
  });

  it('removes a dated adjustment from its named batch without consuming another batch', () => {
    const service = new InventoryService(createPrismaMock() as PrismaService, {} as never);
    const movements = [
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: 3,
        batchNumber: 'LOT-A',
        expiryDate: new Date('2026-12-21T00:00:00.000Z'),
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
        unitCost: 100,
      },
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: 4,
        batchNumber: 'LOT-B',
        expiryDate: new Date('2027-01-15T00:00:00.000Z'),
        createdAt: new Date('2026-11-02T00:00:00.000Z'),
        unitCost: 120,
      },
      {
        productId: 'product-a',
        locationId: 'location-a',
        quantity: -2,
        batchNumber: 'LOT-A',
        expiryDate: new Date('2026-12-21T00:00:00.000Z'),
        createdAt: new Date('2026-11-03T00:00:00.000Z'),
        unitCost: 100,
      },
    ];

    const remaining = (service as any).replayLayers(movements, 'FIFO');

    expect(
      remaining.map((layer: any) => [layer.batchNumber, layer.quantity, layer.expiryDate]),
    ).toEqual([
      ['LOT-A', 1, new Date('2026-12-21T00:00:00.000Z')],
      ['LOT-B', 4, new Date('2027-01-15T00:00:00.000Z')],
    ]);
  });

  it('clearly rejects adding a new expiry-tracked batch without an expiry date', async () => {
    const service = new InventoryService(createPrismaMock() as PrismaService, {} as never);
    const tx = { inventoryMovement: { findFirst: jest.fn().mockResolvedValue(null) } };

    await expect(
      (service as any).resolveInventoryExpiry(
        tx,
        'business-a',
        'product-a',
        'location-a',
        'NEW-LOT',
        undefined,
        true,
        true,
      ),
    ).rejects.toThrow('Expiry date is required for a new batch');
    expect(tx.inventoryMovement.findFirst).toHaveBeenCalledTimes(1);
  });

  it('rejects adding stock to a batch whose expiry is today or earlier', () => {
    const service = new InventoryService(createPrismaMock() as PrismaService, {} as never);
    const today = new Date(
      `${new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Dar_es_Salaam',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date())}T00:00:00.000Z`,
    );
    const yesterday = new Date(today);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    expect(() =>
      (service as any).assertExpiryAfterToday(yesterday, 'Africa/Dar_es_Salaam'),
    ).toThrow('Expiry date must be after today to add stock');
    expect(() => (service as any).assertExpiryAfterToday(today, 'Africa/Dar_es_Salaam')).toThrow(
      'Expiry date must be after today to add stock',
    );
    expect(() =>
      (service as any).assertExpiryAfterToday(tomorrow, 'Africa/Dar_es_Salaam'),
    ).not.toThrow();
  });

  it('revalidates pending expiry-tracked adjustments before posting stock', async () => {
    const prisma = createPrismaMock();
    const service = new InventoryService(prisma as PrismaService, {} as never);
    const today = new Date(
      `${new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Dar_es_Salaam',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date())}T00:00:00.000Z`,
    );
    const yesterday = new Date(today);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const adjustment = {
      id: 'adjustment-a',
      status: 'PENDING',
      items: [
        {
          id: 'item-a',
          productId: 'product-a',
          locationId: 'location-a',
          difference: 1,
          expiryDate: yesterday,
          product: {
            id: 'product-a',
            name: 'QA expiry product',
            requiresExpiry: true,
            buyingPrice: 100,
          },
        },
      ],
    };
    jest.spyOn(service, 'getStockAdjustmentById').mockResolvedValue(adjustment as never);
    prisma.stockAdjustment.findFirst.mockResolvedValue(adjustment);
    prisma.stockAdjustment.updateMany.mockResolvedValue({ count: 1 });
    prisma.business.findUnique.mockResolvedValue({
      allowNegativeStock: false,
      timezone: 'Africa/Dar_es_Salaam',
    });

    await expect(
      service.approveStockAdjustment('business-a', 'adjustment-a', 'owner-a'),
    ).rejects.toThrow('Expiry date must be after today to add stock');
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});

describe('InventoryService stock adjustment approval', () => {
  it('rejects duplicate approval without a second balance update, movement, or audit event', async () => {
    const prisma = createPrismaMock();
    const service = new InventoryService(prisma as PrismaService, {} as never);
    const adjustment = { id: 'adjustment-a', status: 'APPROVED', items: [] };
    jest.spyOn(service, 'getStockAdjustmentById').mockResolvedValue(adjustment as never);
    prisma.stockAdjustment.findFirst.mockResolvedValue(adjustment);

    await expect(
      service.approveStockAdjustment('business-a', 'adjustment-a', 'owner-a'),
    ).rejects.toThrow('Cannot approve adjustment in APPROVED status');

    expect(prisma.stockAdjustment.updateMany).not.toHaveBeenCalled();
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});

describe('InventoryService stock transfer guards', () => {
  it('rejects a same-location transfer before opening a transaction', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await expect(
      service.createStockTransfer('business-a', 'owner-a', {
        fromLocationId: 'location-a',
        toLocationId: 'location-a',
        items: [{ productId: 'qa-product', quantity: 1 }],
      }),
    ).rejects.toThrow('Source and destination locations must differ');

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.stockTransfer.create).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive transfer location before creating a record or audit', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.location.findFirst
      .mockResolvedValueOnce({ id: 'location-from' })
      .mockResolvedValueOnce(null);
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await expect(
      service.createStockTransfer('business-a', 'owner-a', {
        fromLocationId: 'location-from',
        toLocationId: 'inactive-location',
        items: [{ productId: 'qa-product', quantity: 1 }],
      }),
    ).rejects.toThrow('Active source or destination location not found in this business');

    expect(prisma.stockTransfer.create).not.toHaveBeenCalled();
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects alternate transfer units without creating a record, movement, or audit', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.location.findFirst
      .mockResolvedValueOnce({ id: 'location-from' })
      .mockResolvedValueOnce({ id: 'location-to' });
    prisma.stockTransfer.findMany.mockResolvedValue([]);
    prisma.product.findFirst.mockResolvedValue({
      id: 'qa-product',
      defaultUnit: { name: 'Bottle' },
    });
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await expect(
      service.createStockTransfer('business-a', 'owner-a', {
        fromLocationId: 'location-from',
        toLocationId: 'location-to',
        items: [{ productId: 'qa-product', quantity: 1, unit: 'Case' }],
      }),
    ).rejects.toThrow(
      'Inventory transfers use the product base unit (Bottle); convert alternate units before transferring',
    );

    expect(prisma.stockTransfer.create).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('stores the product base unit on a transfer draft without moving stock', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.location.findFirst
      .mockResolvedValueOnce({ id: 'location-from' })
      .mockResolvedValueOnce({ id: 'location-to' });
    prisma.stockTransfer.findMany.mockResolvedValue([]);
    prisma.product.findFirst.mockResolvedValue({
      id: 'qa-product',
      defaultUnit: { name: 'Bottle' },
    });
    prisma.stockTransfer.create.mockResolvedValue({ id: 'transfer-a' });
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await service.createStockTransfer('business-a', 'owner-a', {
      fromLocationId: 'location-from',
      toLocationId: 'location-to',
      reason: 'TRANSFER',
      items: [{ productId: 'qa-product', quantity: 1 }],
    });

    expect(prisma.stockTransfer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DRAFT',
          items: {
            create: [
              expect.objectContaining({
                productId: 'qa-product',
                quantity: 1,
                unit: 'Bottle',
              }),
            ],
          },
        }),
      }),
    );
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it('rejects sending an insufficient multi-line transfer before any stock, status, movement, or audit writes', async () => {
    const prisma = createPrismaMock();
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    const transfer = {
      id: 'transfer-a',
      status: 'DRAFT',
      fromLocationId: 'location-from',
      toLocationId: 'location-to',
      items: [
        {
          id: 'item-a',
          productId: 'product-a',
          quantity: 1,
          product: { name: 'QA product A', buyingPrice: 100 },
        },
        {
          id: 'item-b',
          productId: 'product-b',
          quantity: 1,
          product: { name: 'QA product B', buyingPrice: 100 },
        },
      ],
    };
    prisma.stockTransfer.findFirst.mockResolvedValue(transfer);
    prisma.$queryRaw
      .mockResolvedValueOnce([{ quantity: 2 }])
      .mockResolvedValueOnce([{ quantity: 0 }]);
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await expect(service.sendStockTransfer('business-a', 'transfer-a', 'owner-a')).rejects.toThrow(
      'Insufficient stock for QA product B',
    );

    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.stockTransfer.update).not.toHaveBeenCalled();
    expect(prisma.stockTransferItem.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate sending after a transfer leaves DRAFT without another stock, movement, or audit write', async () => {
    const prisma = createPrismaMock();
    const transfer = {
      id: 'transfer-a',
      status: 'SENT',
      fromLocationId: 'location-from',
      toLocationId: 'location-to',
      items: [],
    };
    const service = new InventoryService(prisma as PrismaService, {} as never);
    jest.spyOn(service, 'getStockTransferById').mockResolvedValue(transfer as never);
    prisma.stockTransfer.findFirst.mockResolvedValue(transfer);

    await expect(service.sendStockTransfer('business-a', 'transfer-a', 'owner-a')).rejects.toThrow(
      'Only DRAFT transfers can be sent',
    );

    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.stockTransfer.update).not.toHaveBeenCalled();
    expect(prisma.stockTransferItem.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects over-remaining and zero receipts without stock, transfer, movement, or audit writes', async () => {
    const prisma = createPrismaMock();
    const transfer = {
      id: 'transfer-a',
      status: 'SENT',
      fromLocationId: 'location-from',
      toLocationId: 'location-to',
      items: [
        {
          id: 'item-a',
          productId: 'product-a',
          quantity: 3,
          receivedQuantity: 1,
          product: { name: 'QA product', buyingPrice: 100 },
        },
      ],
    };
    const service = new InventoryService(prisma as PrismaService, {} as never);
    jest.spyOn(service, 'getStockTransferById').mockResolvedValue(transfer as never);
    prisma.stockTransfer.findFirst.mockResolvedValue(transfer);

    await expect(
      service.receiveStockTransfer('business-a', 'transfer-a', 'owner-a', { 'item-a': 3 }),
    ).rejects.toThrow('Received quantity exceeds remaining quantity for QA product');
    await expect(
      service.receiveStockTransfer('business-a', 'transfer-a', 'owner-a', { 'item-a': 0 }),
    ).rejects.toThrow('At least one positive received quantity is required');

    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.stockTransfer.update).not.toHaveBeenCalled();
    expect(prisma.stockTransferItem.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate receipt after completion without another stock, movement, or audit write', async () => {
    const prisma = createPrismaMock();
    const transfer = {
      id: 'transfer-a',
      status: 'COMPLETED',
      fromLocationId: 'location-from',
      toLocationId: 'location-to',
      items: [
        {
          id: 'item-a',
          productId: 'product-a',
          quantity: 1,
          receivedQuantity: 1,
          product: { name: 'QA product', buyingPrice: 100 },
        },
      ],
    };
    const service = new InventoryService(prisma as PrismaService, {} as never);
    jest.spyOn(service, 'getStockTransferById').mockResolvedValue(transfer as never);
    prisma.stockTransfer.findFirst.mockResolvedValue(transfer);

    await expect(
      service.receiveStockTransfer('business-a', 'transfer-a', 'owner-a', { 'item-a': 1 }),
    ).rejects.toThrow('Only SENT or PARTIAL transfers can be received');

    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.stockTransfer.update).not.toHaveBeenCalled();
    expect(prisma.stockTransferItem.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});

describe('InventoryService expiry batch allocation', () => {
  it('allocates the earliest-expiring eligible batches and excludes expired or untracked stock', async () => {
    const prisma = createPrismaMock();
    const service = new InventoryService(prisma as PrismaService, {} as never);
    prisma.business.findUnique.mockResolvedValue({ timezone: 'UTC' });
    prisma.stockBalance.findUnique.mockResolvedValue({
      product: {
        name: 'Expiry product',
        sku: 'EXP-1',
        buyingPrice: 100,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      location: { name: 'Warehouse' },
    });
    prisma.inventoryMovement.findMany.mockResolvedValue([]);
    jest.spyOn(service as any, 'replayLayers').mockReturnValue([
      {
        quantity: 2,
        batchNumber: 'LOT-LATE',
        expiryDate: new Date('2027-02-01T00:00:00.000Z'),
        receivedAt: new Date('2026-01-02T00:00:00.000Z'),
        untracked: false,
      },
      {
        quantity: 1,
        batchNumber: 'LOT-SOON',
        expiryDate: new Date('2026-12-01T00:00:00.000Z'),
        receivedAt: new Date('2026-01-03T00:00:00.000Z'),
        untracked: false,
      },
      {
        quantity: 5,
        batchNumber: 'LOT-EXPIRED',
        expiryDate: new Date('2026-01-01T00:00:00.000Z'),
        receivedAt: new Date('2025-01-01T00:00:00.000Z'),
        untracked: false,
      },
      { quantity: 4, batchNumber: null, expiryDate: null, untracked: true },
    ]);

    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    try {
      const allocations = await service.allocateExpiryTrackedStock(
        prisma,
        'business-a',
        'product-a',
        'location-a',
        2,
        12,
        'Expiry product',
      );

      expect(allocations).toEqual([
        {
          quantity: 1,
          batchNumber: 'LOT-SOON',
          expiryDate: new Date('2026-12-01T00:00:00.000Z'),
        },
        { quantity: 1, batchNumber: 'LOT-LATE', expiryDate: new Date('2027-02-01T00:00:00.000Z') },
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('blocks a sale when only untracked or expired quantities can cover it', async () => {
    const prisma = createPrismaMock();
    const service = new InventoryService(prisma as PrismaService, {} as never);
    prisma.business.findUnique.mockResolvedValue({ timezone: 'UTC' });
    prisma.stockBalance.findUnique.mockResolvedValue({
      product: {
        name: 'Expiry product',
        sku: 'EXP-1',
        buyingPrice: 100,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      location: { name: 'Warehouse' },
    });
    prisma.inventoryMovement.findMany.mockResolvedValue([]);
    jest.spyOn(service as any, 'replayLayers').mockReturnValue([
      {
        quantity: 3,
        batchNumber: 'LOT-EXPIRED',
        expiryDate: new Date('2026-01-01T00:00:00.000Z'),
        receivedAt: new Date('2025-01-01T00:00:00.000Z'),
        untracked: false,
      },
      { quantity: 2, batchNumber: null, expiryDate: null, untracked: true },
    ]);

    await expect(
      service.allocateExpiryTrackedStock(
        prisma,
        'business-a',
        'product-a',
        'location-a',
        1,
        5,
        'Expiry product',
      ),
    ).rejects.toThrow(
      'Insufficient non-expired, batch-tracked stock for Expiry product; available: 0',
    );
  });
});

describe('InventoryService physical count lifecycle', () => {
  const makeCount = (status: string, systemQuantity = 5, countedQuantity = 4) => ({
    id: 'count-a',
    businessId: 'business-a',
    locationId: 'location-a',
    countNumber: 'CNT-QA-1',
    status,
    items: [
      {
        id: 'line-a',
        productId: 'product-a',
        systemQuantity,
        countedQuantity,
        variance: countedQuantity - systemQuantity,
        product: { id: 'product-a', name: 'QA product', sku: 'QA-1', buyingPrice: 1000 },
      },
    ],
  });

  function setup(count: ReturnType<typeof makeCount>) {
    const prisma = createPrismaMock();
    const notifications = { checkStockLevel: jest.fn().mockResolvedValue(undefined) };
    const service = new InventoryService(prisma as PrismaService, notifications as never);
    jest.spyOn(service, 'getPhysicalCountById').mockResolvedValue(count as never);
    prisma.physicalCount.findFirst.mockResolvedValue(count);
    prisma.physicalCount.update.mockImplementation(async ({ data }: any) => ({
      ...count,
      ...data,
    }));
    prisma.business.findUnique.mockResolvedValue({ allowNegativeStock: false });
    prisma.stockBalance.upsert.mockResolvedValue({ quantity: count.items[0].systemQuantity });
    prisma.$queryRaw.mockResolvedValue([{ quantity: count.items[0].systemQuantity }]);
    return { prisma, service, notifications };
  }

  it('cancels only a draft count and audits without changing stock or movements', async () => {
    const draft = makeCount('DRAFT');
    const cancelled = { ...draft, status: 'CANCELLED' };
    const { prisma, service } = setup(draft);
    prisma.physicalCount.findFirst.mockResolvedValueOnce(draft).mockResolvedValueOnce(cancelled);
    prisma.physicalCount.updateMany.mockResolvedValue({ count: 1 });
    prisma.inventoryMovement.findFirst.mockResolvedValue(null);

    await expect(
      service.cancelDraftPhysicalCount('business-a', 'count-a', 'owner-a'),
    ).resolves.toEqual(cancelled);

    expect(prisma.physicalCount.updateMany).toHaveBeenCalledWith({
      where: { id: 'count-a', businessId: 'business-a', status: 'DRAFT' },
      data: { status: 'CANCELLED' },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: 'business-a',
        userId: 'owner-a',
        action: 'CANCEL',
        entityType: 'PhysicalCount',
        entityId: 'count-a',
      }),
    });
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('rejects cancelling a processed count or a draft count with stock movements', async () => {
    const { prisma: processedPrisma, service: processedService } = setup(makeCount('COMPLETED'));
    await expect(
      processedService.cancelDraftPhysicalCount('business-a', 'count-a', 'owner-a'),
    ).rejects.toThrow('Only DRAFT physical counts can be cancelled');
    expect(processedPrisma.physicalCount.updateMany).not.toHaveBeenCalled();
    expect(processedPrisma.auditLog.create).not.toHaveBeenCalled();

    const { prisma: movedPrisma, service: movedService } = setup(makeCount('DRAFT'));
    movedPrisma.inventoryMovement.findFirst.mockResolvedValue({ id: 'movement-a' });
    await expect(
      movedService.cancelDraftPhysicalCount('business-a', 'count-a', 'owner-a'),
    ).rejects.toThrow('Cannot cancel a draft physical count with stock movements');
    expect(movedPrisma.physicalCount.updateMany).not.toHaveBeenCalled();
    expect(movedPrisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects a concurrent draft count cancellation without writing an audit event', async () => {
    const { prisma, service } = setup(makeCount('DRAFT'));
    prisma.inventoryMovement.findFirst.mockResolvedValue(null);
    prisma.physicalCount.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.cancelDraftPhysicalCount('business-a', 'count-a', 'owner-a'),
    ).rejects.toThrow('Physical count has already been processed');

    expect(prisma.auditLog.create).not.toHaveBeenCalled();
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('persists draft variance summary when the count snapshot is created', async () => {
    const prisma = createPrismaMock();
    const product = {
      id: 'product-a',
      name: 'QA product',
      sku: 'QA-1',
      status: 'ACTIVE',
      buyingPrice: 1000,
    };
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.location.findFirst.mockResolvedValue({
      id: 'location-a',
      businessId: 'business-a',
      isActive: true,
    });
    prisma.physicalCount.findMany.mockResolvedValue([]);
    prisma.stockBalance.findUnique.mockResolvedValue({ quantity: 5 });
    prisma.product.findFirst.mockResolvedValue(product);
    prisma.physicalCount.create.mockImplementation(async ({ data }: any) => ({
      id: 'count-a',
      ...data,
      location: { id: 'location-a', name: 'QA location' },
      items: data.items.create.map((item: any) => ({ id: 'line-a', ...item, product })),
    }));
    const service = new InventoryService(prisma as PrismaService, {} as never);

    const result = await service.createPhysicalCount('business-a', 'owner-a', {
      locationId: 'location-a',
      items: [{ productId: 'product-a', countedQuantity: 4 }],
    });

    expect(result).toEqual(
      expect.objectContaining({ status: 'DRAFT', varianceCount: 1, totalVarianceAmount: 1000 }),
    );
    expect(prisma.physicalCount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DRAFT',
          varianceCount: 1,
          totalVarianceAmount: 1000,
          items: {
            create: [
              expect.objectContaining({ systemQuantity: 5, countedQuantity: 4, variance: -1 }),
            ],
          },
        }),
      }),
    );
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'CREATE', entityId: 'count-a' }),
    });
  });

  describe('InventoryService draft adjustment deletion and transfer cancellation', () => {
    const owner = {
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    };
    const adjustment = (status: string, locationId = 'location-a') => ({
      id: 'adjustment-a',
      businessId: 'business-a',
      status,
      items: [{ id: 'adjustment-item-a', locationId, productId: 'product-a', quantity: 1 }],
    });
    const transfer = (
      status: string,
      fromLocationId = 'location-a',
      toLocationId = 'location-b',
    ) => ({
      id: 'transfer-a',
      businessId: 'business-a',
      status,
      fromLocationId,
      toLocationId,
      fromLocation: { id: fromLocationId, name: 'Source' },
      toLocation: { id: toLocationId, name: 'Destination' },
      items: [{ id: 'transfer-item-a', productId: 'product-a', quantity: 1 }],
    });

    it('deletes only a draft adjustment and audits without writing stock or movement', async () => {
      const prisma = createPrismaMock();
      const draft = adjustment('DRAFT');
      prisma.user.findFirst.mockResolvedValue(owner);
      prisma.stockAdjustment.findFirst.mockResolvedValue(draft);
      prisma.inventoryMovement.findFirst.mockResolvedValue(null);
      prisma.stockAdjustment.deleteMany.mockResolvedValue({ count: 1 });
      const service = new InventoryService(prisma as PrismaService, {} as never);

      await expect(
        service.deleteDraftStockAdjustment('business-a', 'adjustment-a', 'owner-a'),
      ).resolves.toEqual({ id: 'adjustment-a', deleted: true });

      expect(prisma.stockAdjustment.deleteMany).toHaveBeenCalledWith({
        where: { id: 'adjustment-a', businessId: 'business-a', status: 'DRAFT' },
      });
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          businessId: 'business-a',
          userId: 'owner-a',
          action: 'DELETE',
          entityType: 'StockAdjustment',
          entityId: 'adjustment-a',
        }),
      });
      expect(prisma.stockBalance.update).not.toHaveBeenCalled();
      expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it('rejects deleting a non-draft adjustment or an adjustment with a movement', async () => {
      const processedPrisma = createPrismaMock();
      processedPrisma.user.findFirst.mockResolvedValue(owner);
      processedPrisma.stockAdjustment.findFirst.mockResolvedValue(adjustment('PENDING'));
      const processedService = new InventoryService(processedPrisma as PrismaService, {} as never);

      await expect(
        processedService.deleteDraftStockAdjustment('business-a', 'adjustment-a', 'owner-a'),
      ).rejects.toThrow('Only DRAFT adjustments can be deleted');
      expect(processedPrisma.stockAdjustment.deleteMany).not.toHaveBeenCalled();
      expect(processedPrisma.auditLog.create).not.toHaveBeenCalled();

      const movedPrisma = createPrismaMock();
      movedPrisma.user.findFirst.mockResolvedValue(owner);
      movedPrisma.stockAdjustment.findFirst.mockResolvedValue(adjustment('DRAFT'));
      movedPrisma.inventoryMovement.findFirst.mockResolvedValue({ id: 'movement-a' });
      const movedService = new InventoryService(movedPrisma as PrismaService, {} as never);

      await expect(
        movedService.deleteDraftStockAdjustment('business-a', 'adjustment-a', 'owner-a'),
      ).rejects.toThrow('Cannot delete a draft adjustment with stock movements');
      expect(movedPrisma.stockAdjustment.deleteMany).not.toHaveBeenCalled();
      expect(movedPrisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('does not audit a duplicate adjustment deletion', async () => {
      const prisma = createPrismaMock();
      prisma.user.findFirst.mockResolvedValue(owner);
      prisma.stockAdjustment.findFirst
        .mockResolvedValueOnce(adjustment('DRAFT'))
        .mockResolvedValueOnce(adjustment('DRAFT'))
        .mockResolvedValueOnce(null);
      prisma.inventoryMovement.findFirst.mockResolvedValue(null);
      prisma.stockAdjustment.deleteMany.mockResolvedValue({ count: 1 });
      const service = new InventoryService(prisma as PrismaService, {} as never);

      await service.deleteDraftStockAdjustment('business-a', 'adjustment-a', 'owner-a');
      await expect(
        service.deleteDraftStockAdjustment('business-a', 'adjustment-a', 'owner-a'),
      ).rejects.toThrow('Stock adjustment not found');

      expect(prisma.stockAdjustment.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    });

    it('cancels only a draft transfer and audits without writing stock or movement', async () => {
      const prisma = createPrismaMock();
      const draft = transfer('DRAFT');
      const cancelled = transfer('CANCELLED');
      prisma.user.findFirst.mockResolvedValue(owner);
      prisma.stockTransfer.findFirst
        .mockResolvedValueOnce(draft)
        .mockResolvedValueOnce(draft)
        .mockResolvedValueOnce(cancelled);
      prisma.inventoryMovement.findFirst.mockResolvedValue(null);
      prisma.stockTransfer.updateMany.mockResolvedValue({ count: 1 });
      const service = new InventoryService(prisma as PrismaService, {} as never);

      await expect(
        service.cancelDraftStockTransfer('business-a', 'transfer-a', 'owner-a'),
      ).resolves.toEqual(cancelled);

      expect(prisma.stockTransfer.updateMany).toHaveBeenCalledWith({
        where: { id: 'transfer-a', businessId: 'business-a', status: 'DRAFT' },
        data: { status: 'CANCELLED' },
      });
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          businessId: 'business-a',
          userId: 'owner-a',
          action: 'CANCEL',
          entityType: 'StockTransfer',
          entityId: 'transfer-a',
        }),
      });
      expect(prisma.stockBalance.update).not.toHaveBeenCalled();
      expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it('rejects cancelling a non-draft transfer or a transfer with a movement', async () => {
      const processedPrisma = createPrismaMock();
      processedPrisma.user.findFirst.mockResolvedValue(owner);
      processedPrisma.stockTransfer.findFirst.mockResolvedValue(transfer('SENT'));
      const processedService = new InventoryService(processedPrisma as PrismaService, {} as never);

      await expect(
        processedService.cancelDraftStockTransfer('business-a', 'transfer-a', 'owner-a'),
      ).rejects.toThrow('Only DRAFT transfers can be cancelled');
      expect(processedPrisma.stockTransfer.updateMany).not.toHaveBeenCalled();
      expect(processedPrisma.auditLog.create).not.toHaveBeenCalled();

      const movedPrisma = createPrismaMock();
      movedPrisma.user.findFirst.mockResolvedValue(owner);
      movedPrisma.stockTransfer.findFirst.mockResolvedValue(transfer('DRAFT'));
      movedPrisma.inventoryMovement.findFirst.mockResolvedValue({ id: 'movement-a' });
      const movedService = new InventoryService(movedPrisma as PrismaService, {} as never);

      await expect(
        movedService.cancelDraftStockTransfer('business-a', 'transfer-a', 'owner-a'),
      ).rejects.toThrow('Cannot cancel a draft transfer with stock movements');
      expect(movedPrisma.stockTransfer.updateMany).not.toHaveBeenCalled();
      expect(movedPrisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('rejects a duplicate transfer cancellation without a second audit', async () => {
      const prisma = createPrismaMock();
      prisma.user.findFirst.mockResolvedValue(owner);
      prisma.stockTransfer.findFirst
        .mockResolvedValueOnce(transfer('DRAFT'))
        .mockResolvedValueOnce(transfer('DRAFT'))
        .mockResolvedValueOnce(transfer('CANCELLED'))
        .mockResolvedValueOnce(transfer('CANCELLED'))
        .mockResolvedValueOnce(transfer('CANCELLED'));
      prisma.inventoryMovement.findFirst.mockResolvedValue(null);
      prisma.stockTransfer.updateMany.mockResolvedValue({ count: 1 });
      const service = new InventoryService(prisma as PrismaService, {} as never);

      await service.cancelDraftStockTransfer('business-a', 'transfer-a', 'owner-a');
      await expect(
        service.cancelDraftStockTransfer('business-a', 'transfer-a', 'owner-a'),
      ).rejects.toThrow('Only DRAFT transfers can be cancelled');

      expect(prisma.stockTransfer.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    });

    it('denies draft actions outside the user location scope', async () => {
      const prisma = createPrismaMock();
      prisma.user.findFirst.mockResolvedValue({
        userRoles: [{ role: { name: 'Staff', isSystem: false } }],
        locationAccesses: [{ locationId: 'location-allowed' }],
      });
      prisma.stockAdjustment.findFirst.mockResolvedValue(null);
      prisma.stockTransfer.findFirst.mockResolvedValue(null);
      const service = new InventoryService(prisma as PrismaService, {} as never);

      await expect(
        service.deleteDraftStockAdjustment('business-a', 'adjustment-a', 'staff-a'),
      ).rejects.toThrow('Stock adjustment not found');
      await expect(
        service.cancelDraftStockTransfer('business-a', 'transfer-a', 'staff-a'),
      ).rejects.toThrow('Stock transfer not found');
      await expect(
        service.cancelDraftPhysicalCount('business-a', 'count-a', 'staff-a'),
      ).rejects.toThrow('Physical count not found');

      expect(prisma.stockAdjustment.deleteMany).not.toHaveBeenCalled();
      expect(prisma.stockTransfer.updateMany).not.toHaveBeenCalled();
      expect(prisma.physicalCount.updateMany).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
      expect(prisma.stockAdjustment.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'adjustment-a',
            businessId: 'business-a',
            items: {
              some: { locationId: { in: ['location-allowed'] } },
              every: { locationId: { in: ['location-allowed'] } },
            },
          },
        }),
      );
      expect(prisma.stockTransfer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'transfer-a',
            businessId: 'business-a',
            fromLocationId: { in: ['location-allowed'] },
            toLocationId: { in: ['location-allowed'] },
          },
        }),
      );
      expect(prisma.physicalCount.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'count-a',
            businessId: 'business-a',
            locationId: { in: ['location-allowed'] },
          },
        }),
      );
    });
  });

  it('snapshots an expiry-tracked count by batch and carries the batch expiry into the count line', async () => {
    const prisma = createPrismaMock();
    const expiryDate = new Date('2026-12-21T00:00:00.000Z');
    const product = {
      id: 'product-a',
      name: 'QA expiry product',
      sku: 'EXP-QA-1',
      status: 'ACTIVE',
      buyingPrice: 1000,
      requiresExpiry: true,
    };
    const balance = {
      quantity: 3,
      product: {
        name: product.name,
        sku: product.sku,
        buyingPrice: 1000,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      location: { name: 'QA location' },
    };
    prisma.user.findFirst.mockResolvedValue({
      userRoles: [{ role: { name: 'Owner', isSystem: true } }],
      locationAccesses: [],
    });
    prisma.location.findFirst.mockResolvedValue({
      id: 'location-a',
      businessId: 'business-a',
      isActive: true,
    });
    prisma.physicalCount.findMany.mockResolvedValue([]);
    prisma.stockBalance.findUnique.mockResolvedValue(balance);
    prisma.inventoryMovement.findMany.mockResolvedValue([
      {
        productId: 'product-a',
        locationId: 'location-a',
        type: 'PURCHASE',
        quantity: 3,
        batchNumber: 'LOT-A',
        expiryDate,
        unitCost: 1000,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
        product: { name: product.name, sku: product.sku, buyingPrice: 1000 },
        location: { name: 'QA location' },
      },
    ]);
    prisma.inventoryMovement.findFirst.mockResolvedValue({ expiryDate });
    prisma.product.findFirst.mockResolvedValue(product);
    prisma.physicalCount.create.mockImplementation(async ({ data }: any) => ({
      id: 'count-a',
      ...data,
      location: { id: 'location-a', name: 'QA location' },
      items: data.items.create.map((item: any) => ({ id: 'line-a', ...item, product })),
    }));
    const service = new InventoryService(prisma as PrismaService, {} as never);

    await service.createPhysicalCount('business-a', 'owner-a', {
      locationId: 'location-a',
      items: [{ productId: 'product-a', batchNumber: ' LOT-A ', countedQuantity: 2 }],
    });

    expect(prisma.physicalCount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: {
            create: [
              expect.objectContaining({
                batchNumber: 'LOT-A',
                systemQuantity: 3,
                countedQuantity: 2,
                variance: -1,
                expiryDate,
              }),
            ],
          },
        }),
      }),
    );
  });

  it('completes a count without touching balances or movements and persists variance summary', async () => {
    const count = makeCount('DRAFT', 5, 4);
    const { prisma, service } = setup(count);
    prisma.product.findMany.mockResolvedValue([{ id: 'product-a', buyingPrice: 1000 }]);

    const result = await service.completePhysicalCount('business-a', 'count-a', 'owner-a');

    expect(result).toEqual(
      expect.objectContaining({ status: 'COMPLETED', varianceCount: 1, totalVarianceAmount: 1000 }),
    );
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'COMPLETE', entityId: 'count-a' }),
    });
  });

  it('rejects duplicate completion without an update or stock movement', async () => {
    const count = makeCount('COMPLETED');
    const { prisma, service } = setup(count);

    await expect(service.completePhysicalCount('business-a', 'count-a', 'owner-a')).rejects.toThrow(
      'Only DRAFT physical counts can be completed',
    );
    expect(prisma.physicalCount.update).not.toHaveBeenCalled();
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('rejects posting a stale snapshot without changing balance, status, movement, or audit', async () => {
    const count = makeCount('COMPLETED', 5, 4);
    const { prisma, service } = setup(count);
    prisma.$queryRaw.mockResolvedValue([{ quantity: 6 }]);

    await expect(service.postPhysicalCount('business-a', 'count-a', 'owner-a')).rejects.toThrow(
      'Stock for QA product changed since the count snapshot; create a fresh count',
    );
    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.physicalCount.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('posts a negative variance exactly once with a linked adjustment movement and POST audit', async () => {
    const count = makeCount('COMPLETED', 5, 4);
    const { prisma, service, notifications } = setup(count);

    await service.postPhysicalCount('business-a', 'count-a', 'owner-a');

    expect(prisma.stockBalance.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productId_locationId: { productId: 'product-a', locationId: 'location-a' } },
        data: { quantity: 4, lastMovementAt: expect.any(Date) },
      }),
    );
    expect(prisma.inventoryMovement.create).toHaveBeenCalledTimes(1);
    expect(prisma.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'ADJUSTMENT',
        quantity: -1,
        referenceId: 'count-a',
        referenceType: 'PhysicalCount',
        createdBy: 'owner-a',
      }),
    });
    expect(prisma.physicalCount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'count-a' },
        data: expect.objectContaining({ status: 'POSTED' }),
      }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'POST', entityId: 'count-a' }),
    });
    expect(notifications.checkStockLevel).toHaveBeenCalledWith(
      'business-a',
      'product-a',
      'location-a',
    );
  });

  it('posts a zero variance without creating a stock movement', async () => {
    const count = makeCount('COMPLETED', 5, 5);
    const { prisma, service, notifications } = setup(count);

    await service.postPhysicalCount('business-a', 'count-a', 'owner-a');

    expect(prisma.stockBalance.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.physicalCount.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'POSTED' }) }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'POST', entityId: 'count-a' }),
    });
    expect(notifications.checkStockLevel).not.toHaveBeenCalled();
  });

  it('rejects duplicate posting without a second movement or audit', async () => {
    const count = makeCount('POSTED');
    const { prisma, service } = setup(count);

    await expect(service.postPhysicalCount('business-a', 'count-a', 'owner-a')).rejects.toThrow(
      'Only COMPLETED physical counts can be posted',
    );
    expect(prisma.stockBalance.upsert).not.toHaveBeenCalled();
    expect(prisma.physicalCount.update).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});
