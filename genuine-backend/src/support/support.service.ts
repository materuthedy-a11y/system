import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationEventType, NotificationType } from '../notifications/dto/notification.dto';
import { businessYearMonth } from '../common/utils/payment-number.util';
import { userPermissionKeys } from '../common/utils/user-permissions.util';
import { CreateFeedbackDto, UpdateFeedbackStatusDto } from './dto';

/** Help desk agents: people who may manage every ticket in the business. */
export const HELP_DESK_PERMISSION = 'settings.edit';

const STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  WAITING_ON_USER: 'Waiting for you',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};
/** Tickets still needing work; always listed in the agents' inbox, however many there are. */
const ACTIVE_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_ON_USER'];
const RECENT_FINISHED_LIMIT = 100;

const feedbackFields = {
  id: true,
  ticketNumber: true,
  category: true,
  subject: true,
  message: true,
  pagePath: true,
  priority: true,
  assignedToId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const inboxFields = {
  ...feedbackFields,
  submitterName: true,
  submitterEmail: true,
  assignedTo: { select: { id: true, firstName: true, lastName: true, email: true } },
} as const;

type Person = { id: string; firstName: string; lastName: string; email: string };
const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`.trim();

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async createFeedback(businessId: string, userId: string, dto: CreateFeedbackDto) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, businessId, isActive: true },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    if (!user) throw new NotFoundException('Active account not found in this business');

    const submission = await this.prisma.$transaction(async (tx) => {
      const ticketNumber = await this.nextTicketNumber(tx, businessId);
      const created = await tx.feedbackSubmission.create({
        data: {
          businessId,
          ticketNumber,
          submittedById: userId,
          submitterName: fullName(user),
          submitterEmail: user.email,
          category: dto.category,
          subject: dto.subject.trim(),
          message: dto.message.trim(),
          pagePath: dto.pagePath?.trim() || null,
          priority: dto.priority || 'NORMAL',
        },
        select: feedbackFields,
      });
      await tx.feedbackMessage.create({
        data: {
          businessId,
          submissionId: created.id,
          senderId: userId,
          senderType: 'USER',
          senderName: fullName(user),
          senderEmail: user.email,
          body: dto.message.trim(),
        },
      });
      return created;
    });

    const agents = (await this.listAgents(businessId)).filter((agent) => agent.id !== userId);
    await this.notify(
      businessId,
      agents,
      NotificationEventType.SUPPORT_TICKET_CREATED,
      submission.id,
      `New help desk ticket ${submission.ticketNumber}`,
      `${fullName(user)} opened "${submission.subject}" (${submission.priority.toLowerCase()} priority).`,
    );
    return submission;
  }

  async listMyFeedback(businessId: string, userId: string) {
    return this.prisma.feedbackSubmission.findMany({
      where: { businessId, submittedById: userId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: feedbackFields,
    });
  }

  /** Every ticket still needing work, plus the most recent finished ones. */
  async listInbox(businessId: string) {
    const [active, finished] = await Promise.all([
      this.prisma.feedbackSubmission.findMany({
        where: { businessId, status: { in: ACTIVE_STATUSES } },
        orderBy: { updatedAt: 'desc' },
        select: inboxFields,
      }),
      this.prisma.feedbackSubmission.findMany({
        where: { businessId, status: { notIn: ACTIVE_STATUSES } },
        orderBy: { updatedAt: 'desc' },
        take: RECENT_FINISHED_LIMIT,
        select: inboxFields,
      }),
    ]);
    return [...active, ...finished].sort((a, b) => +b.updatedAt - +a.updatedAt);
  }

  async listAgents(businessId: string): Promise<Person[]> {
    return this.prisma.user.findMany({
      where: {
        businessId,
        isActive: true,
        OR: [
          { permissions: { some: { key: HELP_DESK_PERMISSION } } },
          {
            userRoles: {
              some: { role: { permissions: { some: { key: HELP_DESK_PERMISSION } } } },
            },
          },
        ],
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, email: true },
    });
  }

  /** `isMine` tells the reader which messages they wrote; ids of other people stay on the server. */
  async listMessages(businessId: string, userId: string, submissionId: string) {
    await this.assertCanAccessSubmission(businessId, userId, submissionId);
    const messages = await this.prisma.feedbackMessage.findMany({
      where: { businessId, submissionId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        senderId: true,
        senderType: true,
        senderName: true,
        body: true,
        createdAt: true,
      },
    });
    return messages.map(({ senderId, ...message }) => ({
      ...message,
      isMine: senderId === userId,
    }));
  }

  async addMessage(businessId: string, userId: string, submissionId: string, body: string) {
    const { submission, sender, isAgent } = await this.assertCanAccessSubmission(
      businessId,
      userId,
      submissionId,
    );
    const message = body.trim();
    if (!message) throw new BadRequestException('Message cannot be empty');
    if (submission.status === 'CLOSED')
      throw new ConflictException(
        'This ticket is closed. Open a new ticket if you still need help.',
      );
    // An agent replying on their own ticket is the person asking, not the help desk.
    const agentReply = isAgent && submission.submittedById !== userId;
    const nextStatus =
      agentReply && ['OPEN', 'WAITING_ON_USER'].includes(submission.status)
        ? 'IN_PROGRESS'
        : !agentReply && ['WAITING_ON_USER', 'RESOLVED'].includes(submission.status)
          ? 'OPEN'
          : submission.status;

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.feedbackMessage.create({
        data: {
          businessId,
          submissionId,
          senderId: sender.id,
          senderType: agentReply ? 'ADMIN' : 'USER',
          senderName: fullName(sender),
          senderEmail: sender.email,
          body: message,
        },
        select: { id: true, senderType: true, senderName: true, body: true, createdAt: true },
      });
      await tx.feedbackSubmission.update({
        where: { id: submission.id },
        data: { updatedAt: new Date(), status: nextStatus },
      });
      return row;
    });

    if (agentReply) {
      await this.notifySubmitter(
        businessId,
        submission,
        `Reply on ${submission.ticketNumber}`,
        `${fullName(sender)} replied to "${submission.subject}".`,
      );
    } else {
      const assignee = submission.assignedToId
        ? (await this.listAgents(businessId)).filter((a) => a.id === submission.assignedToId)
        : [];
      const recipients = (assignee.length ? assignee : await this.listAgents(businessId)).filter(
        (agent) => agent.id !== userId,
      );
      await this.notify(
        businessId,
        recipients,
        NotificationEventType.SUPPORT_TICKET_UPDATED,
        submission.id,
        `New message on ${submission.ticketNumber}`,
        `${fullName(sender)} replied to "${submission.subject}".`,
      );
    }
    return { ...created, isMine: true };
  }

  async updateStatus(
    businessId: string,
    actorId: string,
    id: string,
    dto: UpdateFeedbackStatusDto,
  ) {
    const before = await this.findSubmission(businessId, id);
    if (before.status === dto.status) return this.findInboxItem(businessId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.feedbackSubmission.update({ where: { id }, data: { status: dto.status } });
      await this.audit(
        tx,
        businessId,
        actorId,
        id,
        'STATUS_CHANGE',
        { status: before.status },
        {
          status: dto.status,
        },
      );
    });
    await this.notifySubmitter(
      businessId,
      before,
      `${before.ticketNumber} is now ${STATUS_LABELS[dto.status] ?? dto.status}`,
      dto.status === 'WAITING_ON_USER'
        ? `The help desk needs more information on "${before.subject}". Open the ticket to reply.`
        : `Your ticket "${before.subject}" was marked ${(STATUS_LABELS[dto.status] ?? dto.status).toLowerCase()}.`,
      actorId,
    );
    return this.findInboxItem(businessId, id);
  }

  async updatePriority(businessId: string, actorId: string, id: string, priority: string) {
    const before = await this.findSubmission(businessId, id);
    if (before.priority !== priority)
      await this.prisma.$transaction(async (tx) => {
        await tx.feedbackSubmission.update({ where: { id }, data: { priority } });
        await this.audit(
          tx,
          businessId,
          actorId,
          id,
          'UPDATE',
          { priority: before.priority },
          {
            priority,
          },
        );
      });
    return this.findInboxItem(businessId, id);
  }

  async assign(businessId: string, actorId: string, id: string, userId?: string | null) {
    const before = await this.findSubmission(businessId, id);
    let agent: Person | undefined;
    if (userId) {
      agent = (await this.listAgents(businessId)).find((candidate) => candidate.id === userId);
      if (!agent) throw new NotFoundException('Active help desk agent not found in this business');
    }
    if ((before.assignedToId || null) !== (userId || null)) {
      await this.prisma.$transaction(async (tx) => {
        await tx.feedbackSubmission.update({
          where: { id },
          data: { assignedToId: userId || null },
        });
        await this.audit(
          tx,
          businessId,
          actorId,
          id,
          'ASSIGN',
          { assignedToId: before.assignedToId },
          {
            assignedToId: userId || null,
          },
        );
      });
      if (agent && agent.id !== actorId)
        await this.notify(
          businessId,
          [agent],
          NotificationEventType.SUPPORT_TICKET_UPDATED,
          id,
          `${before.ticketNumber} was assigned to you`,
          `Help desk ticket "${before.subject}" is now yours to handle.`,
        );
    }
    return this.findInboxItem(businessId, id);
  }

  private async assertCanAccessSubmission(
    businessId: string,
    userId: string,
    submissionId: string,
  ) {
    const [submission, user, keys] = await Promise.all([
      this.findSubmission(businessId, submissionId),
      this.prisma.user.findFirst({
        where: { id: userId, businessId, isActive: true },
        select: { id: true, firstName: true, lastName: true, email: true },
      }),
      userPermissionKeys(this.prisma, businessId, userId),
    ]);
    if (!user) throw new NotFoundException('Active account not found in this business');
    const isAgent = Boolean(keys?.has(HELP_DESK_PERMISSION));
    if (submission.submittedById !== userId && !isAgent)
      throw new ForbiddenException('You do not have access to this feedback conversation');
    return { submission, sender: user, isAgent };
  }

  private async findSubmission(businessId: string, id: string) {
    const submission = await this.prisma.feedbackSubmission.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        ticketNumber: true,
        subject: true,
        status: true,
        priority: true,
        submittedById: true,
        assignedToId: true,
      },
    });
    if (!submission) throw new NotFoundException('Feedback submission not found');
    return submission;
  }

  private findInboxItem(businessId: string, id: string) {
    return this.prisma.feedbackSubmission.findFirstOrThrow({
      where: { id, businessId },
      select: inboxFields,
    });
  }

  /** HD-YYYYMM-00001 in the business month; one advisory lock per business and month. */
  private async nextTicketNumber(tx: Prisma.TransactionClient, businessId: string) {
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    const prefix = `HD-${businessYearMonth(new Date(), business?.timezone || 'Africa/Dar_es_Salaam')}-`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ticket-number:${businessId}:${prefix}`}, 0)) IS NULL AS locked`;
    const rows = await tx.feedbackSubmission.findMany({
      where: { businessId, ticketNumber: { startsWith: prefix } },
      select: { ticketNumber: true },
    });
    const highest = rows.reduce((max, row) => {
      const suffix = (row.ticketNumber || '').slice(prefix.length);
      return /^\d+$/.test(suffix) ? Math.max(max, Number(suffix)) : max;
    }, 0);
    return `${prefix}${String(highest + 1).padStart(5, '0')}`;
  }

  private audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    entityId: string,
    action: string,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ) {
    return tx.auditLog.create({
      data: {
        businessId,
        userId,
        entityType: 'FeedbackSubmission',
        entityId,
        action,
        description: 'Help desk ticket updated',
        beforeData: JSON.stringify(before),
        afterData: JSON.stringify(after),
      },
    });
  }

  private async notifySubmitter(
    businessId: string,
    submission: { id: string; submittedById: string | null },
    subject: string,
    body: string,
    actorId?: string,
  ) {
    if (!submission.submittedById || submission.submittedById === actorId) return;
    const submitter = await this.prisma.user.findFirst({
      where: { id: submission.submittedById, businessId, isActive: true },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    if (submitter)
      await this.notify(
        businessId,
        [submitter],
        NotificationEventType.SUPPORT_TICKET_UPDATED,
        submission.id,
        subject,
        body,
      );
  }

  /** In-app only. A failed notification never undoes the ticket change itself. */
  private async notify(
    businessId: string,
    people: Person[],
    eventType: NotificationEventType,
    ticketId: string,
    subject: string,
    body: string,
  ) {
    if (!people.length) return;
    try {
      await this.notifications.createNotification(businessId, {
        type: NotificationType.IN_APP,
        eventType,
        recipients: people.map((person) => ({
          userId: person.id,
          name: fullName(person) || person.email,
        })),
        subject,
        body,
        referenceType: 'FeedbackSubmission',
        referenceId: ticketId,
      });
    } catch (error) {
      this.logger.warn(`Help desk notification failed: ${(error as Error).message}`);
    }
  }
}
