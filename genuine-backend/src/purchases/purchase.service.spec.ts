import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InventoryService } from '../inventory/inventory.service';
import { LoggerService } from '../common/logger/logger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../database/prisma.service';
import { CreateGRNDto, CreatePurchaseOrderDto, CreatePurchaseReturnDto } from './dto';
import { PurchaseService } from './purchase.service';

describe('PurchaseService purchase-order idempotency fingerprint', () => {
  const service = new PurchaseService(
    {} as unknown as PrismaService,
    {} as LoggerService,
    {} as NotificationsService,
    {} as InventoryService,
  );
  const fingerprint = (dto: CreatePurchaseOrderDto): string => {
    const method = Reflect.get(service, '_createPurchaseOrderFingerprint');
    if (typeof method !== 'function') throw new Error('Fingerprint method is unavailable');
    return method.call(service, dto);
  };
  const request = (unitId: string): CreatePurchaseOrderDto => ({
    supplierId: 'supplier-a',
    locationId: 'location-a',
    items: [{ productId: 'product-a', unitId, quantity: 2, unitPrice: 12000 }],
  });

  it('treats a different purchase unit as a different idempotent request', () => {
    expect(fingerprint(request('unit-case'))).not.toBe(fingerprint(request('unit-each')));
  });

  it('keeps an identical purchase request fingerprint stable', () => {
    expect(fingerprint(request('unit-case'))).toBe(fingerprint(request('unit-case')));
  });
});

describe('PurchaseService document numbering in the business time zone', () => {
  const service = new PurchaseService(
    {} as unknown as PrismaService,
    {} as LoggerService,
    {} as NotificationsService,
    {} as InventoryService,
  );
  const createTransaction = () => ({
    business: {
      findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam' }),
    },
    businessSettings: {
      findUnique: jest.fn().mockResolvedValue({ poPrefix: null, grnPrefix: null }),
    },
    purchaseOrder: { findMany: jest.fn().mockResolvedValue([]) },
    goodsReceivedNote: { findMany: jest.fn().mockResolvedValue([]) },
    purchaseReturn: { findMany: jest.fn().mockResolvedValue([]) },
  });
  const generate = (methodName: string, tx: object): Promise<string> => {
    const method = Reflect.get(service, methodName);
    if (typeof method !== 'function') throw new Error(`${methodName} is unavailable`);
    return method.call(service, 'business-a', tx);
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  it('uses the EAT month for purchase orders before UTC month rollover', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T21:30:00.000Z'));

    await expect(generate('_generatePONumber', createTransaction())).resolves.toBe(
      'PO-202612-00001',
    );
  });

  it('continues the purchase-order sequence for the EAT month', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T21:30:00.000Z'));
    const tx = createTransaction();
    tx.purchaseOrder.findMany.mockResolvedValue([{ poNumber: 'PO-202612-00007' }]);

    await expect(generate('_generatePONumber', tx)).resolves.toBe('PO-202612-00008');
    expect(tx.purchaseOrder.findMany).toHaveBeenCalledWith({
      where: { businessId: 'business-a', poNumber: { startsWith: 'PO-202612-' } },
      select: { poNumber: true },
    });
  });

  it('uses the EAT month for GRNs at year rollover', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T21:00:00.000Z'));

    await expect(generate('_generateGRNNumber', createTransaction())).resolves.toBe(
      'GRN-202701-00001',
    );
  });

  it('uses the EAT month for returns at year rollover', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T21:00:00.000Z'));

    await expect(generate('_generateReturnNumber', createTransaction())).resolves.toBe(
      'RET-202701-00001',
    );
  });
});

describe('PurchaseService purchase-order date filters', () => {
  const prisma = {
    user: {
      findFirst: jest.fn().mockResolvedValue({
        userRoles: [{ role: { name: 'Owner', isSystem: true } }],
        locationAccesses: [],
      }),
    },
    business: {
      findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam' }),
    },
    purchaseOrder: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
  };
  const service = new PurchaseService(
    prisma as unknown as PrismaService,
    {} as LoggerService,
    {} as NotificationsService,
    {} as InventoryService,
  );

  it('filters by inclusive calendar days in the business time zone', async () => {
    await service.getAllPurchaseOrders('business-a', 'owner-a', {
      dateFrom: '2026-12-02',
      dateTo: '2026-12-02',
    });

    expect(prisma.purchaseOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orderDate: {
            gte: new Date('2026-12-01T21:00:00.000Z'),
            lte: new Date('2026-12-02T20:59:59.999Z'),
          },
        }),
      }),
    );
  });
});

describe('PurchaseService location authorization', () => {
  const locationUser = {
    userRoles: [],
    locationAccesses: [{ locationId: 'location-a' }],
  };
  const createService = (prisma: object) =>
    new PurchaseService(
      prisma as unknown as PrismaService,
      { log: jest.fn() } as unknown as LoggerService,
      {} as NotificationsService,
      {} as InventoryService,
    );

  const createServiceForForeignLocation = (status: string) => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue(locationUser),
      },
      purchaseOrder: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'purchase-order-a',
          locationId: 'location-b',
          status,
          createdBy: 'creator-a',
        }),
        updateMany: jest.fn(),
      },
    };
    const service = createService(prisma);
    return { prisma, service };
  };

  it('rejects updates to purchase orders outside the user location before mutation', async () => {
    const { prisma, service } = createServiceForForeignLocation('DRAFT');

    await expect(
      service.updatePurchaseOrder('business-a', 'purchase-order-a', 'user-a', {
        notes: 'restricted update',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.purchaseOrder.updateMany).not.toHaveBeenCalled();
  });

  it('rejects approval of purchase orders outside the user location before mutation', async () => {
    const { prisma, service } = createServiceForForeignLocation('DRAFT');

    await expect(
      service.approvePurchaseOrder('business-a', 'purchase-order-a', 'user-a'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.purchaseOrder.updateMany).not.toHaveBeenCalled();
  });

  it('rejects cancellation of purchase orders outside the user location before mutation', async () => {
    const { prisma, service } = createServiceForForeignLocation('ORDERED');

    await expect(
      service.cancelPurchaseOrder('business-a', 'purchase-order-a', 'user-a', 'QA test'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.purchaseOrder.updateMany).not.toHaveBeenCalled();
  });

  it('rejects detail reads for GRNs outside the user location', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      goodsReceivedNote: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = createService(prisma);

    await expect(service.getGRNById('business-a', 'grn-a', 'user-a')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.goodsReceivedNote.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'grn-a',
          businessId: 'business-a',
          purchaseOrder: { locationId: { in: ['location-a'] } },
        },
      }),
    );
  });

  it('filters GRN lists to locations assigned to the user', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      goodsReceivedNote: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = createService(prisma);

    await expect(service.getAllGRNs('business-a', 'user-a')).resolves.toEqual([]);
    expect(prisma.goodsReceivedNote.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId: 'business-a',
          purchaseOrder: { locationId: { in: ['location-a'] } },
        },
      }),
    );
  });

  it('rejects GRN creation for a purchase order outside the user location', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseOrder: {
        findFirst: jest.fn().mockResolvedValue({ locationId: 'location-b' }),
      },
      $transaction: jest.fn(),
    };
    const service = createService(prisma);

    await expect(
      service.createGRN('business-a', 'user-a', {
        purchaseOrderId: 'purchase-order-a',
        items: [{}],
      } as CreateGRNDto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects GRN updates outside the user location before mutation', async () => {
    const tx = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      goodsReceivedNote: {
        findFirst: jest.fn().mockResolvedValue({
          purchaseOrderId: 'purchase-order-a',
          purchaseOrder: { locationId: 'location-b', items: [] },
          status: 'RECEIVED',
          items: [],
        }),
        update: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    await expect(
      service.updateGRN('business-a', 'grn-a', 'user-a', { notes: 'restricted update' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.goodsReceivedNote.update).not.toHaveBeenCalled();
  });

  it('rejects GRN acceptance outside the user location before mutation', async () => {
    const tx = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      goodsReceivedNote: {
        findFirst: jest.fn().mockResolvedValue({
          purchaseOrder: { locationId: 'location-b' },
          status: 'RECEIVED',
          receivedDate: new Date(),
          items: [],
        }),
        updateMany: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    await expect(service.acceptGRN('business-a', 'grn-a', 'user-a')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.goodsReceivedNote.updateMany).not.toHaveBeenCalled();
  });

  it('rejects GRN rejection outside the user location before mutation', async () => {
    const tx = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      goodsReceivedNote: {
        findFirst: jest.fn().mockResolvedValue({
          purchaseOrderId: 'purchase-order-a',
          purchaseOrder: { locationId: 'location-b' },
          status: 'RECEIVED',
        }),
        updateMany: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    await expect(
      service.rejectGRN('business-a', 'grn-a', 'user-a', 'QA rejection'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.goodsReceivedNote.updateMany).not.toHaveBeenCalled();
  });

  it('hides purchase returns outside the user location from detail reads', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseReturn: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = createService(prisma);

    await expect(
      service.getPurchaseReturnById('business-a', 'return-a', 'user-a'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.purchaseReturn.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'return-a',
          businessId: 'business-a',
          purchaseOrder: { locationId: { in: ['location-a'] } },
        },
      }),
    );
  });

  it('filters purchase return lists to locations assigned to the user', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseReturn: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = createService(prisma);

    await expect(service.getAllPurchaseReturns('business-a', 'user-a')).resolves.toEqual([]);
    expect(prisma.purchaseReturn.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId: 'business-a',
          purchaseOrder: { locationId: { in: ['location-a'] } },
        },
      }),
    );
  });

  it('rejects purchase return creation for a purchase order outside the user location', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseOrder: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'purchase-order-a', locationId: 'location-b' }),
      },
      gRNItem: { findMany: jest.fn() },
    };
    const service = createService(prisma);

    await expect(
      service.createPurchaseReturn('business-a', 'user-a', {
        purchaseOrderId: 'purchase-order-a',
        items: [
          {
            purchaseOrderItemId: 'purchase-order-item-a',
            quantity: 1,
            reason: 'DEFECTIVE',
          },
        ],
      } as CreatePurchaseReturnDto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.gRNItem.findMany).not.toHaveBeenCalled();
  });

  it('rejects purchase return approval outside the user location before mutation', async () => {
    const tx = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseReturn: {
        findFirst: jest.fn().mockResolvedValue({
          purchaseOrderId: 'purchase-order-a',
          purchaseOrder: { locationId: 'location-b' },
          items: [],
          status: 'DRAFT',
        }),
        updateMany: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    await expect(
      service.approvePurchaseReturn('business-a', 'return-a', 'user-a'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.purchaseReturn.updateMany).not.toHaveBeenCalled();
  });

  it('rejects purchase return rejection outside the user location before mutation', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseReturn: {
        findFirst: jest.fn().mockResolvedValue({
          purchaseOrder: { locationId: 'location-b' },
          status: 'DRAFT',
        }),
        updateMany: jest.fn(),
      },
    };
    const service = createService(prisma);

    await expect(
      service.rejectPurchaseReturn('business-a', 'return-a', 'user-a', 'restricted reject'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.purchaseReturn.updateMany).not.toHaveBeenCalled();
  });

  it('rejects purchase payment idempotency replays outside the user location', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(locationUser) },
      purchaseOrder: {
        findFirst: jest.fn().mockResolvedValue({ locationId: 'location-b' }),
      },
      payment: { findFirst: jest.fn() },
      $transaction: jest.fn(),
    };
    const service = createService(prisma);

    await expect(
      service.createPurchasePayment('business-a', 'purchase-order-a', 'user-a', {
        idempotencyKey: 'existing-payment-key',
        amount: 100,
        paymentMethodId: 'cash-method',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.payment.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires a nonblank reason before rejecting a purchase return', async () => {
    const prisma = {
      purchaseReturn: {
        findFirst: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    const service = createService(prisma);

    await expect(
      service.rejectPurchaseReturn('business-a', 'return-a', 'user-a', '   '),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.purchaseReturn.findFirst).not.toHaveBeenCalled();
    expect(prisma.purchaseReturn.updateMany).not.toHaveBeenCalled();
  });

  it('rejects purchase-return reasons longer than 500 characters', async () => {
    const prisma = {
      purchaseReturn: {
        findFirst: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    const service = createService(prisma);

    await expect(
      service.rejectPurchaseReturn('business-a', 'return-a', 'user-a', 'x'.repeat(501)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.purchaseReturn.findFirst).not.toHaveBeenCalled();
    expect(prisma.purchaseReturn.updateMany).not.toHaveBeenCalled();
  });
});
