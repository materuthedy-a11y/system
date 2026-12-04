import 'reflect-metadata';
import { LoggerService } from '../common/logger/logger.service';
import { PrismaService } from '../database/prisma.service';
import { NotificationEventType } from './dto';
import { NotificationsService } from './notifications.service';

const owner = {
  id: 'owner',
  firstName: 'Owner',
  lastName: '',
  email: 'owner@example.test',
  userRoles: [{ role: { name: 'Owner', isSystem: true } }],
  locationAccesses: [],
};
const mainStaff = {
  id: 'main-staff',
  firstName: 'Main',
  lastName: 'Staff',
  email: 'main@example.test',
  userRoles: [{ role: { name: 'QA', isSystem: false } }],
  locationAccesses: [{ locationId: 'loc-main' }],
};
const branchStaff = {
  id: 'branch-staff',
  firstName: 'Branch',
  lastName: 'Staff',
  email: 'branch@example.test',
  userRoles: [{ role: { name: 'QA', isSystem: false } }],
  locationAccesses: [{ locationId: 'loc-branch' }],
};

function setup(expenseLocation: string | null) {
  const create = jest.fn().mockResolvedValue({ id: 'n-1' });
  const prisma = {
    user: { findMany: jest.fn().mockResolvedValue([owner, mainStaff, branchStaff]) },
    business: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam' }) },
    notificationPreference: { findMany: jest.fn().mockResolvedValue([]) },
    notificationTemplate: { findFirst: jest.fn().mockResolvedValue(null) },
    expense: { findFirst: jest.fn().mockResolvedValue({ locationId: expenseLocation }) },
    $transaction: jest.fn((work: (tx: unknown) => unknown) => work({ notification: { create } })),
  };
  const service = new NotificationsService(
    prisma as unknown as PrismaService,
    { error: jest.fn(), debug: jest.fn() } as unknown as LoggerService,
  );
  return { service, create };
}

const inboxUsers = (create: jest.Mock) =>
  create.mock.calls[0][0].data.inboxEntries.create.map((entry: { userId: string }) => entry.userId);

describe('Notification recipients respect location access', () => {
  it('delivers a location event only to owners and staff assigned to that location', async () => {
    const { service, create } = setup('loc-branch');
    await service.publishEvent({
      businessId: 'b',
      eventType: NotificationEventType.EXPENSE_APPROVED,
      referenceType: 'Expense',
      referenceId: 'exp-1',
      variables: { expenseNumber: 'EXP-1', amount: 1 },
    });
    expect(inboxUsers(create)).toEqual(['owner', 'branch-staff']);
  });

  it('keeps business-wide records away from location-restricted staff', async () => {
    const { service, create } = setup(null);
    await service.publishEvent({
      businessId: 'b',
      eventType: NotificationEventType.EXPENSE_APPROVED,
      referenceType: 'Expense',
      referenceId: 'exp-2',
      variables: { expenseNumber: 'EXP-2', amount: 1 },
    });
    expect(inboxUsers(create)).toEqual(['owner']);
  });

  it('scopes low-stock alerts to the stock location and names it in the subject', async () => {
    const { service, create } = setup('unused');
    await service.enqueueLowStock({
      businessId: 'b',
      productId: 'prod-1',
      locationId: 'loc-main',
      quantity: 2,
      threshold: 5,
      productName: 'Bia',
      locationName: 'Main Warehouse',
      alertedAt: new Date('2026-12-04T10:00:00.000Z'),
    });
    expect(inboxUsers(create)).toEqual(['owner', 'main-staff']);
    expect(create.mock.calls[0][0].data.subject).toBe('Low stock: Bia at Main Warehouse');
  });

  it('does not broadcast customer-facing events without an internal permission to every user', async () => {
    const { service, create } = setup(null);
    await service.publishEvent({
      businessId: 'b',
      eventType: NotificationEventType.COLLECTION_REMINDER,
      variables: { invoiceNumber: 'INV-1' },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('never fails the business operation when storing the event notification fails', async () => {
    const { service } = setup(null);
    const prisma = (service as unknown as { prisma: { user: { findMany: jest.Mock } } }).prisma;
    prisma.user.findMany.mockRejectedValueOnce(new Error('database unavailable'));
    const logger = (service as unknown as { appLogger: { error: jest.Mock } }).appLogger;
    await expect(
      service.publishEvent({
        businessId: 'b',
        eventType: NotificationEventType.EXPENSE_APPROVED,
        referenceType: 'Expense',
        referenceId: 'exp-1',
      }),
    ).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('database unavailable'));
  });
});
