import { ExpensesService } from './expenses.service';
import { PrismaService } from '../database/prisma.service';
import { ExpenseStatus } from './dto';

describe('ExpensesService list filters', () => {
  it('preserves search and category filters when a location is selected', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Owner', isSystem: true } }],
          locationAccesses: [],
        }),
      },
      location: {
        findFirst: jest.fn().mockResolvedValue({ id: 'location-a' }),
      },
      business: {
        findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam' }),
      },
      expense: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

    await service.listExpenses('business-a', 'owner-a', {
      search: 'PH28 QA',
      status: ExpenseStatus.DRAFT,
      categoryId: 'category-rent',
      locationId: 'location-a',
      fromDate: '2026-12-02',
      toDate: '2026-12-02',
    });

    const where = prisma.expense.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      businessId: 'business-a',
      status: 'DRAFT',
      // 2 Dec 2026 as a whole EAT day (UTC+3).
      expenseDate: {
        gte: new Date('2026-12-01T21:00:00.000Z'),
        lte: new Date('2026-12-02T20:59:59.999Z'),
      },
    });
    expect(where.AND).toHaveLength(3);
    expect(where.AND).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          OR: expect.arrayContaining([
            { categoryId: 'category-rent' },
            { items: { some: { categoryId: 'category-rent' } } },
          ]),
        }),
        expect.objectContaining({
          OR: expect.arrayContaining([
            { expenseNumber: { contains: 'PH28 QA', mode: 'insensitive' } },
          ]),
        }),
        { locationId: 'location-a' },
      ]),
    );
  });
});

describe('ExpensesService summary', () => {
  it('separates recognized, pending, approved, paid, and rejected totals', async () => {
    const rows = [
      { status: ExpenseStatus.DRAFT, amount: 11, items: [] },
      { status: ExpenseStatus.PENDING_APPROVAL, amount: 13, items: [] },
      {
        status: ExpenseStatus.APPROVED,
        amount: 17,
        items: [{ categoryId: 'category-rent', category: { name: 'Rent' }, amount: 17 }],
      },
      {
        status: ExpenseStatus.PAID,
        amount: 19,
        items: [{ categoryId: 'category-water', category: { name: 'Water' }, amount: 19 }],
      },
      { status: ExpenseStatus.REJECTED, amount: 23, items: [] },
    ];
    const prisma = {
      expense: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
    };
    const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

    await expect(service.getExpenseSummary('business-a')).resolves.toMatchObject({
      totalExpenses: 36,
      totalApproved: 17,
      totalPaid: 19,
      totalPending: 13,
      totalRejected: 23,
      byCategory: [
        { category: 'Rent', count: 1, total: 17 },
        { category: 'Water', count: 1, total: 19 },
      ],
    });
  });

  describe('ExpensesService draft totals', () => {
    it('rejects a client total that differs from the sum of expense lines before writing', async () => {
      const prisma = {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            userRoles: [{ role: { name: 'Owner', isSystem: true } }],
            locationAccesses: [],
          }),
        },
        $transaction: jest.fn(),
      };
      const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

      await expect(
        service.createExpense('business-a', 'owner-a', {
          expenseDate: '2026-12-02',
          totalAmount: 4.01,
          items: [
            { expenseCategoryId: 'category-rent', amount: 2.5 },
            { expenseCategoryId: 'category-water', amount: 1.5 },
          ],
        }),
      ).rejects.toThrow('Items total must equal totalAmount');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('ExpensesService draft-only edits', () => {
    it('rejects editing or deleting a pending expense before writing', async () => {
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        expense: {
          findFirst: jest.fn().mockResolvedValue({ status: ExpenseStatus.PENDING_APPROVAL }),
          update: jest.fn(),
          delete: jest.fn(),
        },
      };
      const prisma = {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            userRoles: [{ role: { name: 'Owner', isSystem: true } }],
            locationAccesses: [],
          }),
        },
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) =>
          callback(tx),
        ),
      };
      const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

      await expect(service.updateExpense('business-a', 'owner-a', 'expense-a', {})).rejects.toThrow(
        'Only draft expenses can be updated',
      );
      await expect(service.deleteExpense('business-a', 'owner-a', 'expense-a')).rejects.toThrow(
        'Only draft expenses can be deleted',
      );
      expect(tx.expense.update).not.toHaveBeenCalled();
      expect(tx.expense.delete).not.toHaveBeenCalled();
    });
  });

  describe('ExpensesService accounting periods', () => {
    it('rejects a draft dated within a closed period before creating an expense', async () => {
      const tx = {
        expenseCategory: {
          findMany: jest.fn().mockResolvedValue([{ id: 'category-rent' }]),
        },
        accountingPeriod: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'period-closed',
            period: 'December 2026',
            status: 'CLOSED',
          }),
        },
        expense: {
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
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) =>
          callback(tx),
        ),
      };
      const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

      await expect(
        service.createExpense('business-a', 'owner-a', {
          expenseDate: '2026-12-02',
          totalAmount: 1,
          items: [{ expenseCategoryId: 'category-rent', amount: 1 }],
        }),
      ).rejects.toThrow('Transactions are blocked for closed period December 2026');
      expect(tx.expense.create).not.toHaveBeenCalled();
    });
  });

  describe('ExpensesService relation scope', () => {
    it('rejects a category that does not belong to the business', async () => {
      const tx = {
        expenseCategory: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        expense: {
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
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) =>
          callback(tx),
        ),
      };
      const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

      await expect(
        service.createExpense('business-a', 'owner-a', {
          totalAmount: 1,
          items: [{ expenseCategoryId: 'foreign-category', amount: 1 }],
        }),
      ).rejects.toThrow('One or more active expense categories were not found in this business');
      expect(tx.expense.create).not.toHaveBeenCalled();
    });

    it('rejects a location that does not belong to the business', async () => {
      const tx = {
        expenseCategory: {
          findMany: jest.fn().mockResolvedValue([{ id: 'category-rent' }]),
        },
        location: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        expense: {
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
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) =>
          callback(tx),
        ),
      };
      const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

      await expect(
        service.createExpense('business-a', 'owner-a', {
          locationId: 'foreign-location',
          totalAmount: 1,
          items: [{ expenseCategoryId: 'category-rent', amount: 1 }],
        }),
      ).rejects.toThrow('Active location not found');
      expect(tx.expense.create).not.toHaveBeenCalled();
    });
  });

  describe('ExpensesService separation of duties', () => {
    it('rejects approval by the expense creator before updating', async () => {
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        expense: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'expense-1',
            businessId: 'business-a',
            status: ExpenseStatus.PENDING_APPROVAL,
            createdBy: 'creator-a',
            expenseDate: new Date('2026-12-02T00:00:00.000Z'),
            items: [],
          }),
          update: jest.fn(),
        },
      };
      const prisma = {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            userRoles: [{ role: { name: 'Owner', isSystem: true } }],
            locationAccesses: [],
          }),
        },
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) =>
          callback(tx),
        ),
      };
      const service = new ExpensesService(prisma as unknown as PrismaService, {} as never);

      await expect(
        service.approveExpense('business-a', 'creator-a', 'expense-1', 'Approval note'),
      ).rejects.toThrow('The expense creator cannot approve their own expense');
      expect(tx.expense.update).not.toHaveBeenCalled();
    });
  });
});

describe('ExpensesService location scope for restricted staff', () => {
  const restrictedUser = {
    userRoles: [{ role: { name: 'PH28 QA Expense Approver', isSystem: false } }],
    locationAccesses: [{ locationId: 'loc-main' }],
  };

  function serviceWith(expense: Record<string, unknown>) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      expense: {
        findFirst: jest.fn().mockResolvedValue({ items: [], ...expense }),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(restrictedUser) },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    return { service: new ExpensesService(prisma as unknown as PrismaService, {} as never), tx };
  }

  it('hides another location’s expense from every action before writing', async () => {
    const { service, tx } = serviceWith({
      id: 'exp-other',
      locationId: 'loc-branch',
      status: ExpenseStatus.PENDING_APPROVAL,
      createdBy: 'creator',
    });
    for (const action of [
      () => service.updateExpense('b', 'approver', 'exp-other', { notes: 'x' }),
      () => service.deleteExpense('b', 'approver', 'exp-other'),
      () => service.submitForApproval('b', 'approver', 'exp-other'),
      () => service.approveExpense('b', 'approver', 'exp-other'),
      () => service.rejectExpense('b', 'approver', 'exp-other', 'reason'),
    ])
      await expect(action()).rejects.toThrow('Expense not found');
    expect(tx.expense.update).not.toHaveBeenCalled();
    expect(tx.expense.delete).not.toHaveBeenCalled();
  });

  it('hides business-wide expenses from restricted staff', async () => {
    const { service, tx } = serviceWith({
      id: 'exp-wide',
      locationId: null,
      status: ExpenseStatus.PENDING_APPROVAL,
      createdBy: 'creator',
    });
    await expect(service.approveExpense('b', 'approver', 'exp-wide')).rejects.toThrow(
      'Expense not found',
    );
    expect(tx.expense.update).not.toHaveBeenCalled();
  });

  it('refuses to create a business-wide expense for restricted staff', async () => {
    const { service } = serviceWith({});
    await expect(
      service.createExpense('b', 'creator', {
        totalAmount: 1,
        items: [{ expenseCategoryId: 'cat', amount: 1 }],
      } as any),
    ).rejects.toThrow('Business-wide expenses can only be recorded by owners and administrators');
  });
});
