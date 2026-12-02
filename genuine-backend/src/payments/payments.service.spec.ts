import { PaymentsService } from './payments.service';
import { PaymentDirection, PaymentReferenceType } from './dto';

describe('PaymentsService supplier account payments', () => {
  it('records an audited supplier outflow without linking it to a purchase order', async () => {
    const supplier = { id: 'supplier-1', supplierCode: 'SUP-00001' };
    const tx = {
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({ id: 'method-1', requiresReference: false }),
      },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      businessSettings: { findUnique: jest.fn().mockResolvedValue(null) },
      supplier: { findFirst: jest.fn().mockResolvedValue(supplier) },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'payment-1' }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
    const service = new PaymentsService(prisma as any, {} as any, {} as any);
    jest.spyOn(service, 'getPaymentById').mockResolvedValue({ id: 'payment-1' } as any);

    await service.createPayment('business-1', 'user-1', {
      referenceType: PaymentReferenceType.SupplierAccount,
      referenceId: supplier.id,
      amount: 1100,
      paymentMethodId: 'method-1',
      idempotencyKey: 'supplier-account-payment-1',
    } as any);

    const savedPayment = tx.payment.create.mock.calls[0][0].data;
    expect(savedPayment).toMatchObject({
      businessId: 'business-1',
      referenceType: PaymentReferenceType.SupplierAccount,
      referenceId: supplier.id,
      supplierId: supplier.id,
      amount: 1100,
      direction: PaymentDirection.OUTFLOW,
      status: 'RECORDED',
    });
    expect(savedPayment.poId).toBeUndefined();
    expect(savedPayment.referenceNumber).toBeNull();
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'CREATE',
          entityType: 'Payment',
          entityId: 'payment-1',
        }),
      }),
    );
  });

  it('rejects a supplier reference outside the active business', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      supplier: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new PaymentsService({} as any, {} as any, {} as any);

    await expect(
      (service as any).resolvePaymentReference(
        tx,
        'business-1',
        PaymentReferenceType.SupplierAccount,
        'supplier-from-another-business',
        new Date(),
      ),
    ).rejects.toThrow('Supplier not found');
    expect(tx.supplier.findFirst).toHaveBeenCalledWith({
      where: { id: 'supplier-from-another-business', businessId: 'business-1' },
      select: { id: true, supplierCode: true },
    });
  });

  it('continues to reject purchase-order payments above the order balance', async () => {
    const tx = {
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({ id: 'method-1', requiresReference: false }),
      },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      purchaseOrder: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'po-1',
          poNumber: 'PO-00001',
          status: 'APPROVED',
          totalAmount: 100,
          supplierId: 'supplier-1',
        }),
      },
      payment: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
        create: jest.fn(),
      },
      purchaseReturn: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { totalReturnAmount: 0 } }),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
    const service = new PaymentsService(prisma as any, {} as any, {} as any);

    await expect(
      service.createPayment('business-1', 'user-1', {
        referenceType: PaymentReferenceType.PurchaseOrder,
        referenceId: 'po-1',
        amount: 101,
        paymentMethodId: 'method-1',
      } as any),
    ).rejects.toThrow('Payment exceeds the balance due (100)');
    expect(tx.payment.create).not.toHaveBeenCalled();
  });

  it('classifies supplier-account payments and exposes their counterparty in payment details', async () => {
    const payment = {
      id: 'payment-1',
      referenceType: PaymentReferenceType.SupplierAccount,
      referenceId: 'supplier-1',
      referenceNumber: null,
      invoiceId: null,
      poId: null,
      expenseId: null,
      customer: null,
      supplier: { id: 'supplier-1', name: 'Supplier One', supplierCode: 'SUP-00001' },
      paymentMethod: { name: 'Cash' },
      invoice: null,
      po: null,
      expense: null,
    };
    const prisma = {
      payment: { findFirst: jest.fn().mockResolvedValue(payment) },
      business: { findUnique: jest.fn().mockResolvedValue({ currency: 'TZS' }) },
    };
    const service = new PaymentsService(prisma as any, {} as any, {} as any);

    await expect(service.getPaymentById('business-1', payment.id)).resolves.toMatchObject({
      sourceType: 'SUPPLIER_ACCOUNT',
      sourceReference: 'SUP-00001',
      counterpartyName: 'Supplier One',
      paymentMethodName: 'Cash',
    });
  });
});

describe('PaymentsService expense payment workflow', () => {
  it('rejects payment for a draft expense before creating a payment record', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      expense: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'expense-1',
          businessId: 'business-1',
          locationId: null,
          status: 'DRAFT',
          paymentMethodId: 'method-1',
          amount: 1,
        }),
      },
      payment: {
        create: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new PaymentsService(prisma as any, {} as any, {} as any);

    await expect(
      service.payExpense('business-1', 'user-1', 'expense-1', {
        paymentMethodId: 'method-1',
        amount: 1,
      }),
    ).rejects.toThrow('Only approved expenses can be paid');
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
});

describe('PaymentsService financial report consistency', () => {
  it('uses the same legacy invoice-payment direction in cash flow and as-of financial reports', async () => {
    const payments = [
      {
        id: 'legacy-invoice-payment',
        amount: 100,
        direction: null,
        invoiceId: null,
        referenceType: 'SalesInvoice',
        paymentDate: new Date('2026-11-05T12:00:00.000Z'),
        status: 'RECORDED',
      },
      {
        id: 'legacy-other-payment',
        amount: 25,
        direction: null,
        invoiceId: null,
        referenceType: 'Other',
        paymentDate: new Date('2026-11-06T12:00:00.000Z'),
        status: 'RECORDED',
      },
    ];
    const prisma = {
      payment: { findMany: jest.fn().mockResolvedValue(payments) },
      business: {
        findUnique: jest.fn().mockResolvedValue({
          currency: 'TZS',
          timezone: 'Africa/Dar_es_Salaam',
          settings: { weekStartsOn: 'MONDAY' },
        }),
      },
      salesInvoice: { findMany: jest.fn().mockResolvedValue([]) },
      salesReturn: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseOrder: { findMany: jest.fn().mockResolvedValue([]) },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseReturn: { findMany: jest.fn().mockResolvedValue([]) },
      inventoryMovement: { findMany: jest.fn().mockResolvedValue([]) },
      stockBalance: { findMany: jest.fn().mockResolvedValue([]) },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const inventory = {
      getStockValuationReport: jest
        .fn()
        .mockResolvedValue({ totalValue: 0, costingMethod: 'WEIGHTED_AVERAGE' }),
    };
    const service = new PaymentsService(prisma as any, inventory as any, {} as any);

    const cashFlow = await service.getCashFlowReport('business-a', {
      dateFrom: '2026-11-01',
      dateTo: '2026-11-15',
      groupBy: 'DAILY',
    } as any);
    const summary = await service.getFinancialSummary('business-a', {
      dateAs: '2026-11-15',
    } as any);
    const operationalBalance = await service.getTrialBalanceReport('business-a', {
      dateAs: '2026-11-15',
    } as any);

    expect(cashFlow.totalInflows).toBe(100);
    expect(cashFlow.totalOutflows).toBe(25);
    expect(cashFlow.closingBalance).toBe(75);
    expect(summary.cashOnHand).toBe(cashFlow.closingBalance);
    expect(
      operationalBalance.items.find((item) => item.accountName.startsWith('Cash'))?.debit,
    ).toBe(cashFlow.closingBalance);
  });
});

describe('PaymentsService accounting period reopen', () => {
  const lockedPeriod = {
    id: 'period-1',
    businessId: 'business-1',
    period: '2026-11',
    status: 'LOCKED',
    lockedBy: 'user-1',
    lockedAt: new Date('2026-11-10T00:00:00.000Z'),
  };

  function createService(period = lockedPeriod) {
    const tx = {
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue(period),
        update: jest.fn().mockImplementation(async ({ data }) => ({ ...period, ...data })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)) };
    return { service: new PaymentsService(prisma as any, {} as any, {} as any), tx };
  }

  it('reopens a locked period, clears lock metadata, and records an audit event', async () => {
    const { service, tx } = createService();
    const result = await service.reopenAccountingPeriod('business-1', 'user-2', 'period-1');

    expect(result).toMatchObject({
      status: 'OPEN',
      lockedBy: null,
      lockedAt: null,
      periodName: '2026-11',
    });
    expect(tx.accountingPeriod.update).toHaveBeenCalledWith({
      where: { id: 'period-1' },
      data: { status: 'OPEN', lockedBy: null, lockedAt: null },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'REOPEN',
          entityType: 'AccountingPeriod',
          entityId: 'period-1',
        }),
      }),
    );
  });

  it('does not reopen a permanently closed period', async () => {
    const { service, tx } = createService({ ...lockedPeriod, status: 'CLOSED' });

    await expect(
      service.reopenAccountingPeriod('business-1', 'user-2', 'period-1'),
    ).rejects.toThrow('Only locked periods can be reopened');
    expect(tx.accountingPeriod.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
