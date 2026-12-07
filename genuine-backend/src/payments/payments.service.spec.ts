import { PaymentsService } from './payments.service';
import { PaymentDirection, PaymentReferenceType } from './dto';

// An unrestricted (Owner) user: location scope checks allow every location.
const OWNER_USER = {
  userRoles: [{ role: { name: 'Owner', isSystem: true } }],
  locationAccesses: [],
};

describe('PaymentsService supplier account payments', () => {
  it('records an audited supplier outflow without linking it to a purchase order', async () => {
    const supplier = { id: 'supplier-1', supplierCode: 'SUP-00001' };
    const tx = {
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({ id: 'method-1', requiresReference: false }),
      },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      businessSettings: { findUnique: jest.fn().mockResolvedValue(null) },
      business: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam' }) },
      supplier: { findFirst: jest.fn().mockResolvedValue(supplier) },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'payment-1' }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Owner', isSystem: true } }],
          locationAccesses: [],
        }),
      },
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
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Owner', isSystem: true } }],
          locationAccesses: [],
        }),
      },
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
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Owner', isSystem: true } }],
          locationAccesses: [],
        }),
      },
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

  const approvedExpense = {
    id: 'expense-1',
    businessId: 'business-1',
    expenseNumber: 'EXP-202612-00001',
    locationId: null,
    status: 'APPROVED',
    paymentMethodId: 'method-1',
    amount: 100,
  };

  function payTx(existingKeyPayment: { id: string } | null = null) {
    return {
      $queryRaw: jest.fn().mockResolvedValue([]),
      expense: {
        findFirst: jest.fn().mockResolvedValue(approvedExpense),
        update: jest.fn().mockImplementation(async ({ data }) => ({ ...approvedExpense, ...data })),
      },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      paymentMethod: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'method-1', name: 'Cash', requiresReference: false }),
      },
      payment: {
        findFirst: jest
          .fn()
          .mockImplementation(async ({ where }) =>
            where.idempotencyKey ? existingKeyPayment : null,
          ),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'payment-new', ...data })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
  }

  it('stores a hashed idempotency key on a partial expense payment', async () => {
    const tx = payTx();
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(OWNER_USER) },
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
    const service = new PaymentsService(prisma as any, {} as any, {} as any);
    jest.spyOn(service, 'getPaymentById').mockResolvedValue({ id: 'payment-new' } as any);
    jest.spyOn(service as any, 'nextPaymentNumber').mockResolvedValue('PAY-1');

    await service.payExpense('business-1', 'user-2', 'expense-1', {
      paymentMethodId: 'method-1',
      amount: 40,
      idempotencyKey: 'dialog-key-1',
    });

    const saved = tx.payment.create.mock.calls[0][0].data;
    expect(saved).toMatchObject({ amount: 40, expenseId: 'expense-1', direction: 'OUTFLOW' });
    expect(saved.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    expect(saved.idempotencyKey).not.toContain('dialog-key-1');
    expect(tx.expense.update.mock.calls[0][0].data).toMatchObject({
      status: 'APPROVED',
      isPaid: false,
    });
  });

  it.each([undefined, '   '])(
    'rejects a reference-required method without a transaction reference (%p)',
    async (transactionReference) => {
      const tx = payTx();
      tx.paymentMethod.findFirst.mockResolvedValue({
        id: 'method-bank',
        name: 'Bank Transfer',
        requiresReference: true,
      });
      const prisma = {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            userRoles: [{ role: { name: 'Owner', isSystem: true } }],
            locationAccesses: [],
          }),
        },
        $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
      };
      const service = new PaymentsService(prisma as any, {} as any, {} as any);

      await expect(
        service.payExpense('business-1', 'user-2', 'expense-1', {
          paymentMethodId: 'method-bank',
          amount: 40,
          transactionReference,
        }),
      ).rejects.toThrow('Bank Transfer requires a transaction reference');
      expect(tx.payment.create).not.toHaveBeenCalled();
      expect(tx.expense.update).not.toHaveBeenCalled();
    },
  );

  it('returns the original payment when the same expense payment is submitted twice', async () => {
    const tx = payTx({ id: 'payment-original' });
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(OWNER_USER) },
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
    const service = new PaymentsService(prisma as any, {} as any, {} as any);
    const getById = jest
      .spyOn(service, 'getPaymentById')
      .mockResolvedValue({ id: 'payment-original' } as any);

    await expect(
      service.payExpense('business-1', 'user-2', 'expense-1', {
        paymentMethodId: 'method-1',
        amount: 40,
        idempotencyKey: 'dialog-key-1',
      }),
    ).resolves.toMatchObject({ id: 'payment-original' });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.expense.update).not.toHaveBeenCalled();
    expect(getById).toHaveBeenCalledWith('business-1', 'payment-original');
  });
});

describe('PaymentsService voiding expense payments', () => {
  const expense = {
    id: 'expense-1',
    businessId: 'business-1',
    locationId: null,
    status: 'PAID',
    paymentMethodId: 'method-planned',
    amount: 100,
  };
  const payment = {
    id: 'payment-2',
    businessId: 'business-1',
    status: 'RECORDED',
    isReconciled: false,
    paymentDate: new Date('2026-11-20T10:00:00.000Z'),
    expenseId: 'expense-1',
    invoiceId: null,
    poId: null,
    invoice: null,
    po: null,
    expense: { locationId: null },
  };

  function voidTx(options: {
    closedPeriod?: boolean;
    remaining?: { amount: number; latest: Record<string, unknown> | null };
  }) {
    const remaining = options.remaining ?? { amount: 0, latest: null };
    return {
      $queryRaw: jest.fn().mockResolvedValue([]),
      accountingPeriod: {
        findFirst: jest
          .fn()
          .mockResolvedValue(
            options.closedPeriod ? { id: 'p-1', period: '2026-11', status: 'CLOSED' } : null,
          ),
      },
      payment: {
        findFirst: jest
          .fn()
          .mockImplementation(async ({ where }) => (where.id ? payment : remaining.latest)),
        update: jest.fn().mockResolvedValue({ ...payment, status: 'VOIDED' }),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: remaining.amount } }),
      },
      expense: {
        findFirst: jest.fn().mockResolvedValue(expense),
        update: jest.fn().mockResolvedValue({}),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
  }

  function serviceFor(tx: any) {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(OWNER_USER) },
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
    return new PaymentsService(prisma as any, {} as any, {} as any);
  }

  it('refuses to void a payment dated inside a closed accounting period', async () => {
    const tx = voidTx({ closedPeriod: true });
    await expect(
      serviceFor(tx).voidPayment('business-1', 'user-1', 'payment-2', { reason: 'Wrong amount' }),
    ).rejects.toThrow('Transactions are blocked for closed period 2026-11');
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(tx.expense.update).not.toHaveBeenCalled();
  });

  it('keeps the remaining partial payment reference after voiding another one', async () => {
    const tx = voidTx({
      remaining: {
        amount: 60,
        latest: {
          id: 'payment-1',
          paymentMethodId: 'method-mpesa',
          transactionId: 'MPESA-ABC123',
          reference: null,
          createdBy: 'user-3',
        },
      },
    });
    await serviceFor(tx).voidPayment('business-1', 'user-1', 'payment-2', {
      reason: 'Duplicate entry',
    });
    expect(tx.expense.update).toHaveBeenCalledWith({
      where: { id: 'expense-1' },
      data: expect.objectContaining({
        status: 'APPROVED',
        isPaid: false,
        paidBy: null,
        paidAt: null,
        paymentMethodId: 'method-mpesa',
        paymentReference: 'MPESA-ABC123',
      }),
    });
  });

  it.each([
    ['a reconciled payment', { isReconciled: true, status: 'RECONCILED' }, 'Reconciled payments'],
    ['an already voided payment', { status: 'VOIDED' }, 'Payment is already voided'],
  ])('refuses to void %s before any write', async (_label, override, message) => {
    const tx = voidTx({});
    tx.payment.findFirst.mockImplementation(async ({ where }: any) =>
      where.id ? { ...payment, ...override } : null,
    );
    await expect(
      serviceFor(tx).voidPayment('business-1', 'user-1', 'payment-2', { reason: 'Retry' }),
    ).rejects.toThrow(message);
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(tx.expense.update).not.toHaveBeenCalled();
  });

  it.each([
    [
      'an already reconciled payment',
      { isReconciled: true, status: 'RECONCILED' },
      'already reconciled',
    ],
    ['a voided payment', { status: 'VOIDED' }, 'Voided payments cannot be reconciled'],
  ])('refuses to reconcile %s', async (_label, override, message) => {
    const tx = voidTx({});
    tx.payment.findFirst.mockResolvedValue({ ...payment, ...override });
    await expect(
      serviceFor(tx).reconcilePayment('business-1', 'user-1', 'payment-2', {
        bankStatementReference: 'STMT-2',
      } as any),
    ).rejects.toThrow(message);
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('rejects a blank void reason before opening a transaction', async () => {
    const tx = voidTx({});
    const service = serviceFor(tx);
    await expect(
      service.voidPayment('business-1', 'user-1', 'payment-2', { reason: '   ' }),
    ).rejects.toThrow('A reason is required to void a payment');
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('rejects a blank bank statement reference and trims a valid one', async () => {
    const tx = voidTx({});
    tx.payment.update.mockResolvedValue({ ...payment, status: 'RECONCILED' });
    const service = serviceFor(tx);
    await expect(
      service.reconcilePayment('business-1', 'user-1', 'payment-2', {
        bankStatementReference: '  ',
      } as any),
    ).rejects.toThrow('A bank statement reference is required');
    expect(tx.payment.update).not.toHaveBeenCalled();

    await service.reconcilePayment('business-1', 'user-1', 'payment-2', {
      bankStatementReference: '  STMT-9  ',
    } as any);
    expect(tx.payment.update.mock.calls[0][0].data).toMatchObject({
      status: 'RECONCILED',
      isReconciled: true,
      bankStatementReference: 'STMT-9',
    });
  });

  it('keeps the planned payment method when the last payment is voided', async () => {
    const tx = voidTx({ remaining: { amount: 0, latest: null } });
    await serviceFor(tx).voidPayment('business-1', 'user-1', 'payment-2', {
      reason: 'Paid in error',
    });
    expect(tx.expense.update.mock.calls[0][0].data).toMatchObject({
      status: 'APPROVED',
      isPaid: false,
      paymentMethodId: 'method-planned',
      paymentReference: null,
    });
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
      goodsReceivedNote: { findMany: jest.fn().mockResolvedValue([]) },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseReturn: { findMany: jest.fn().mockResolvedValue([]) },
      inventoryMovement: { findMany: jest.fn().mockResolvedValue([]) },
      stockBalance: { findMany: jest.fn().mockResolvedValue([]) },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      customer: { findMany: jest.fn().mockResolvedValue([]) },
      supplier: { findMany: jest.fn().mockResolvedValue([]) },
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
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(OWNER_USER) },
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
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

describe('PaymentsService accounting period creation', () => {
  function createService(overlap: unknown = null) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue(overlap),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'period-new', ...data })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      business: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam' }) },
      $transaction: jest.fn((callback: (client: any) => unknown) => callback(tx)),
    };
    return { service: new PaymentsService(prisma as any, {} as any, {} as any), tx };
  }

  it('stores whole business days so the last day is inside the period', async () => {
    const { service, tx } = createService();
    await service.createAccountingPeriod('business-1', 'user-1', {
      periodName: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    } as any);
    const data = tx.accountingPeriod.create.mock.calls[0][0].data;
    expect(data.startDate.toISOString()).toBe('2026-10-31T21:00:00.000Z');
    expect(data.endDate.toISOString()).toBe('2026-11-30T20:59:59.999Z');
  });

  it('allows a one-day period and rejects an inverted range before writing', async () => {
    const { service, tx } = createService();
    await service.createAccountingPeriod('business-1', 'user-1', {
      periodName: 'Stock count day',
      startDate: '2026-12-31',
      endDate: '2026-12-31',
    } as any);
    expect(tx.accountingPeriod.create).toHaveBeenCalledTimes(1);
    await expect(
      service.createAccountingPeriod('business-1', 'user-1', {
        periodName: 'Backwards',
        startDate: '2026-12-02',
        endDate: '2026-12-01',
      } as any),
    ).rejects.toThrow('The start date must be on or before the end date');
    expect(tx.accountingPeriod.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a period that overlaps an existing one', async () => {
    const { service, tx } = createService({ period: '2026-11' });
    await expect(
      service.createAccountingPeriod('business-1', 'user-1', {
        periodName: 'Late November',
        startDate: '2026-11-30',
        endDate: '2026-12-05',
      } as any),
    ).rejects.toThrow('Accounting period overlaps 2026-11');
    expect(tx.accountingPeriod.create).not.toHaveBeenCalled();
  });
});
