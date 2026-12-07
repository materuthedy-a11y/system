import { ConflictException, NotFoundException } from '@nestjs/common';
import { PERMISSION_KEY } from '../common/decorators';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

type Person = { id: string; firstName: string; lastName: string; email: string; agent: boolean };
const amina: Person = {
  id: 'user-a',
  firstName: 'Amina',
  lastName: 'Juma',
  email: 'amina@example.test',
  agent: false,
};
const neema: Person = {
  id: 'admin-a',
  firstName: 'Neema',
  lastName: 'Kweka',
  email: 'neema@example.test',
  agent: true,
};
const baraka: Person = {
  id: 'admin-b',
  firstName: 'Baraka',
  lastName: 'Mollel',
  email: 'baraka@example.test',
  agent: true,
};

/** A small in-memory business: people (some agents), one ticket, existing ticket numbers. */
function setup(ticket: Record<string, unknown> = {}, existingNumbers: string[] = []) {
  const people = [amina, neema, baraka];
  const asUser = (p: Person) => ({
    ...p,
    isActive: true,
    permissions: [],
    userRoles: p.agent ? [{ role: { permissions: [{ key: 'settings.edit' }] } }] : [],
  });
  const submission = {
    id: 'feedback-1',
    ticketNumber: 'HD-202612-00001',
    subject: 'Cannot save',
    status: 'OPEN',
    priority: 'NORMAL',
    submittedById: amina.id,
    assignedToId: null,
    ...ticket,
  };
  const prisma: any = {
    user: {
      findFirst: jest.fn(async ({ where }: any) => {
        const p = people.find((x) => x.id === where.id);
        return p ? asUser(p) : null;
      }),
      findMany: jest.fn(async () =>
        people
          .filter((p) => p.agent)
          .map((p) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, email: p.email })),
      ),
    },
    business: { findUnique: jest.fn(async () => ({ timezone: 'Africa/Dar_es_Salaam' })) },
    feedbackSubmission: {
      create: jest.fn(async ({ data }: any) => ({ id: 'feedback-new', ...data })),
      findFirst: jest.fn(async ({ where }: any) =>
        where.id === submission.id ? submission : null,
      ),
      findMany: jest.fn(async ({ where }: any) =>
        where.ticketNumber ? existingNumbers.map((ticketNumber) => ({ ticketNumber })) : [],
      ),
      findFirstOrThrow: jest.fn(async () => submission),
      update: jest.fn(),
    },
    feedbackMessage: {
      create: jest.fn(async ({ data }: any) => ({ id: 'message-new', ...data })),
      findMany: jest.fn(async () => [
        {
          id: 'm1',
          senderId: amina.id,
          senderType: 'USER',
          senderName: 'Amina Juma',
          body: 'Hi',
          createdAt: new Date(),
        },
        {
          id: 'm2',
          senderId: neema.id,
          senderType: 'ADMIN',
          senderName: 'Neema Kweka',
          body: 'Hello',
          createdAt: new Date(),
        },
      ]),
    },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(prisma));
  const notifications = { createNotification: jest.fn() };
  const service = new SupportService(
    prisma as PrismaService,
    notifications as unknown as NotificationsService,
  );
  const notified = () =>
    notifications.createNotification.mock.calls.map(([, dto]: any) => ({
      to: dto.recipients.map((r: any) => r.userId).sort(),
      subject: dto.subject,
      reference: `${dto.referenceType}:${dto.referenceId}`,
    }));
  return { prisma, service, notifications, notified };
}

describe('Help desk tickets', () => {
  it('gives a new ticket the next readable number and tells every agent', async () => {
    const { prisma, service, notified } = setup({}, ['HD-202612-00001', 'HD-202612-00002']);
    jest.useFakeTimers().setSystemTime(new Date('2026-12-07T09:00:00Z'));

    const created = await service.createFeedback('business-a', amina.id, {
      category: 'BUG',
      subject: '  Cannot save  ',
      message: '  Save fails.  ',
      pagePath: '/dashboard/products/new',
      priority: 'HIGH',
    });
    jest.useRealTimers();

    expect(created.ticketNumber).toBe('HD-202612-00003');
    expect(prisma.feedbackSubmission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          submittedById: amina.id,
          subject: 'Cannot save',
          message: 'Save fails.',
          pagePath: '/dashboard/products/new',
        }),
      }),
    );
    expect(notified()).toEqual([
      {
        to: [neema.id, baraka.id].sort(),
        subject: 'New help desk ticket HD-202612-00003',
        reference: 'FeedbackSubmission:feedback-new',
      },
    ]);
  });

  it('rejects a submitter who is not an active user in that business', async () => {
    const { prisma, service } = setup();
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(
      service.createFeedback('business-b', 'stranger', {
        category: 'BUG',
        subject: 'Cannot save',
        message: 'Save fails.',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.feedbackSubmission.create).not.toHaveBeenCalled();
  });

  it('marks each message as the reader’s own by who sent it, not by sender type', async () => {
    const { service } = setup();
    const forNeema = await service.listMessages('business-a', neema.id, 'feedback-1');
    expect(forNeema.map((m: any) => m.isMine)).toEqual([false, true]);
    expect(forNeema[0]).not.toHaveProperty('senderId');
    const forAmina = await service.listMessages('business-a', amina.id, 'feedback-1');
    expect(forAmina.map((m: any) => m.isMine)).toEqual([true, false]);
  });

  it('an agent reply moves the ticket to In progress and notifies the person who opened it', async () => {
    const { prisma, service, notified } = setup();
    await service.addMessage('business-a', neema.id, 'feedback-1', ' We are looking into this. ');
    expect(prisma.feedbackMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ senderType: 'ADMIN', body: 'We are looking into this.' }),
      }),
    );
    expect(prisma.feedbackSubmission.update).toHaveBeenCalledWith({
      where: { id: 'feedback-1' },
      data: expect.objectContaining({ status: 'IN_PROGRESS' }),
    });
    expect(notified()).toEqual([
      {
        to: [amina.id],
        subject: 'Reply on HD-202612-00001',
        reference: 'FeedbackSubmission:feedback-1',
      },
    ]);
  });

  it('an agent writing on their own ticket is the person asking, not the help desk', async () => {
    const { prisma, service, notified } = setup({ submittedById: neema.id });
    await service.addMessage('business-a', neema.id, 'feedback-1', 'More detail');
    expect(prisma.feedbackMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ senderType: 'USER' }) }),
    );
    expect(prisma.feedbackSubmission.update).toHaveBeenCalledWith({
      where: { id: 'feedback-1' },
      data: expect.objectContaining({ status: 'OPEN' }),
    });
    // The other agent hears about it; Neema is not told about her own message.
    expect(notified()[0].to).toEqual([baraka.id]);
  });

  it('a reply from the person who asked goes to the assignee only', async () => {
    const { service, notified } = setup({ status: 'WAITING_ON_USER', assignedToId: baraka.id });
    await service.addMessage('business-a', amina.id, 'feedback-1', 'Here is the screenshot');
    expect(notified()[0].to).toEqual([baraka.id]);
  });

  it('a closed ticket takes no more messages', async () => {
    const { prisma, service } = setup({ status: 'CLOSED' });
    await expect(
      service.addMessage('business-a', amina.id, 'feedback-1', 'Still broken'),
    ).rejects.toThrow(
      new ConflictException('This ticket is closed. Open a new ticket if you still need help.'),
    );
    expect(prisma.feedbackMessage.create).not.toHaveBeenCalled();
  });

  it('blocks a different non-agent user from a ticket', async () => {
    const { prisma, service } = setup({ submittedById: 'someone-else' });
    await expect(service.listMessages('business-a', amina.id, 'feedback-1')).rejects.toThrow(
      'You do not have access to this feedback conversation',
    );
    expect(prisma.feedbackMessage.findMany).not.toHaveBeenCalled();
  });

  it('records status changes in the audit log and tells the person who opened the ticket', async () => {
    const { prisma, service, notified } = setup();
    await service.updateStatus('business-a', neema.id, 'feedback-1', { status: 'WAITING_ON_USER' });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: 'FeedbackSubmission',
        entityId: 'feedback-1',
        action: 'STATUS_CHANGE',
        beforeData: JSON.stringify({ status: 'OPEN' }),
        afterData: JSON.stringify({ status: 'WAITING_ON_USER' }),
      }),
    });
    expect(notified()).toEqual([
      {
        to: [amina.id],
        subject: 'HD-202612-00001 is now Waiting for you',
        reference: 'FeedbackSubmission:feedback-1',
      },
    ]);
  });

  it('assigns only to an active agent, audits it and tells the new assignee', async () => {
    const { prisma, service, notified } = setup();
    await expect(service.assign('business-a', neema.id, 'feedback-1', amina.id)).rejects.toThrow(
      'Active help desk agent not found in this business',
    );
    expect(prisma.feedbackSubmission.update).not.toHaveBeenCalled();

    await service.assign('business-a', neema.id, 'feedback-1', baraka.id);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'ASSIGN' }),
    });
    expect(notified()[0]).toEqual({
      to: [baraka.id],
      subject: 'HD-202612-00001 was assigned to you',
      reference: 'FeedbackSubmission:feedback-1',
    });
  });

  it('a failed notification does not undo the ticket', async () => {
    const { service, notifications } = setup();
    notifications.createNotification.mockRejectedValue(new Error('inbox down'));
    await expect(
      service.addMessage('business-a', neema.id, 'feedback-1', 'Working on it'),
    ).resolves.toMatchObject({ isMine: true });
  });

  it('requires help desk access (settings.edit) to manage tickets and see the agent list', () => {
    for (const handler of ['listInbox', 'updateStatus', 'updatePriority', 'assign', 'listAgents'])
      expect(
        Reflect.getMetadata(
          PERMISSION_KEY,
          (SupportController.prototype as unknown as Record<string, () => void>)[handler],
        ),
      ).toEqual(['settings.edit']);
  });
});
