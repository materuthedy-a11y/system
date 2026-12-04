import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import nodemailer from 'nodemailer';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { LoggerService } from '../common/logger/logger.service';
import { businessDayBounds, businessLocalDay } from '../common/utils/accounting-period.util';
import {
  CreateNotificationDto,
  CreateNotificationTemplateDto,
  EmailConfigDto,
  NotificationEventType,
  NotificationRecipientDto,
  NotificationType,
  SMSConfigDto,
  TestSMSConfigDto,
  UpdateNotificationTemplateDto,
} from './dto';

const MAX_ATTEMPTS = 5;
const INTERNAL_PERMISSION: Partial<Record<NotificationEventType, string>> = {
  [NotificationEventType.PAYMENT_RECEIVED]: 'payments.view',
  [NotificationEventType.PAYMENT_DUE]: 'sales.view',
  [NotificationEventType.INVOICE_CREATED]: 'sales.view',
  [NotificationEventType.SALES_INVOICE_ISSUED]: 'sales.view',
  [NotificationEventType.LOW_STOCK]: 'inventory.view',
  [NotificationEventType.PURCHASE_ORDER_APPROVED]: 'purchases.view',
  [NotificationEventType.EXPENSE_APPROVED]: 'expenses.view',
  [NotificationEventType.REPORT_GENERATED]: 'reports.view',
};

type EventInput = {
  businessId: string;
  eventType: NotificationEventType;
  referenceId?: string;
  referenceType?: string;
  /** Location the event concerns when the reference itself is not location-scoped (e.g. stock). */
  locationId?: string;
  idempotencyKey?: string;
  subject?: string;
  body?: string;
  variables?: Record<string, unknown>;
  externalRecipients?: Array<{ email?: string; phoneNumber?: string; name: string }>;
};

type EmailSecret = {
  smtpHost?: string;
  smtpPort?: number;
  smtpUsername?: string;
  smtpPassword?: string;
  secure?: boolean;
  apiKey?: string;
};

type SmsSecret = {
  accountSid?: string;
  apiKey?: string;
  username?: string;
  apiSecret?: string;
};

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private worker?: NodeJS.Timeout;
  private scheduledScan?: NodeJS.Timeout;
  private draining = false;
  private scanning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly appLogger: LoggerService,
  ) {}

  onModuleInit() {
    // The database is the durable outbox. The worker can be replaced by the job
    // queue in the next phase without changing notification producers.
    this.worker = setInterval(
      () => void this.drainPending().catch((error) => this.logError(error)),
      5000,
    );
    this.worker.unref();
    this.scheduledScan = setInterval(
      () => void this.runScheduledScans().catch((error) => this.logError(error)),
      15 * 60 * 1000,
    );
    this.scheduledScan.unref();
  }

  onModuleDestroy() {
    if (this.worker) clearInterval(this.worker);
    if (this.scheduledScan) clearInterval(this.scheduledScan);
  }

  async enqueuePasswordResetEmail(input: {
    businessId: string;
    email: string;
    firstName: string;
    resetLink: string;
  }) {
    const providerConfigured = await this.prisma.emailConfig.findUnique({
      where: { businessId: input.businessId },
      select: { businessId: true },
    });
    if (!providerConfigured) {
      // Auth-critical emails fall back to the platform SMTP account when the
      // business has not configured its own provider.
      const sent = await this.sendPlatformEmail(
        input.email,
        input.firstName || input.email,
        'Reset your Mizania account password',
        this.passwordResetHtml(input.firstName, input.resetLink),
      );
      if (sent) {
        this.logger.log(
          `Password reset email sent via platform SMTP for business ${input.businessId}`,
        );
        return true;
      }
      this.logger.warn(
        `Password reset email not queued: no email provider configured for business ${input.businessId}`,
      );
      return false;
    }

    const subject = 'Reset your Mizania account password';
    const body = this.passwordResetHtml(input.firstName, input.resetLink);
    const idempotencyKey = `PASSWORD_RESET:${randomBytes(18).toString('hex')}`;

    await this.prisma.notification.create({
      data: {
        businessId: input.businessId,
        type: NotificationType.EMAIL,
        eventType: 'PASSWORD_RESET',
        status: 'PENDING',
        subject,
        body,
        idempotencyKey,
        recipients: {
          create: [{ email: input.email, name: input.firstName || input.email, status: 'PENDING' }],
        },
        logs: {
          create: [
            { recipient: input.email, status: 'PENDING', message: 'Password reset email queued' },
          ],
        },
      },
    });
    return true;
  }

  private passwordResetHtml(firstName: string, resetLink: string) {
    const safeName = this.escapeHtml(firstName || 'there');
    const safeLink = this.escapeHtml(resetLink);
    return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#20231f"><h2>Password reset requested</h2><p>Hello ${safeName},</p><p>Use the secure link below to choose a new password. This link expires in one hour and can only be used once.</p><p style="margin:28px 0"><a href="${safeLink}" style="background:#173d31;color:#fff;padding:13px 20px;border-radius:8px;text-decoration:none">Reset password</a></p><p>If you did not request this change, you can ignore this email. Your current password will remain active.</p></div>`;
  }

  private async sendPlatformEmail(to: string, name: string, subject: string, html: string) {
    const host = process.env.PLATFORM_SMTP_HOST;
    const port = Number(process.env.PLATFORM_SMTP_PORT);
    const user = process.env.PLATFORM_SMTP_USER;
    const pass = process.env.PLATFORM_SMTP_PASS;
    if (!host || !Number.isFinite(port) || !user || !pass) return false;
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 30000,
    });
    try {
      await transporter.sendMail({
        from: {
          name: process.env.PLATFORM_SMTP_FROM_NAME || 'Mizania',
          address: process.env.PLATFORM_SMTP_FROM_EMAIL || user,
        },
        to: { name, address: to },
        subject,
        html,
      });
      return true;
    } catch {
      return false;
    } finally {
      transporter.close();
    }
  }

  async createTemplate(businessId: string, dto: CreateNotificationTemplateDto) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Template name is required');
    try {
      return await this.prisma.notificationTemplate.create({
        data: {
          businessId,
          name,
          type: dto.type,
          eventType: dto.eventType,
          subject: dto.subject.trim(),
          body: dto.body,
          description: dto.description?.trim() || null,
          variables: dto.variables || [],
        },
      });
    } catch (error) {
      this.mapUniqueError(error, 'A template with this name already exists');
      throw error;
    }
  }

  async getTemplateById(businessId: string, id: string) {
    const row = await this.prisma.notificationTemplate.findFirst({ where: { id, businessId } });
    if (!row) throw new NotFoundException('Notification template not found');
    return row;
  }

  async getAllTemplates(
    businessId: string,
    filter: { eventType?: NotificationEventType; type?: NotificationType },
  ) {
    return this.prisma.notificationTemplate.findMany({
      where: {
        businessId,
        ...(filter.eventType && { eventType: filter.eventType }),
        ...(filter.type && { type: filter.type }),
      },
      orderBy: [{ eventType: 'asc' }, { name: 'asc' }],
    });
  }

  async updateTemplate(businessId: string, id: string, dto: UpdateNotificationTemplateDto) {
    const before = await this.prisma.notificationTemplate.findFirst({ where: { id, businessId } });
    if (!before) throw new NotFoundException('Notification template not found');
    const name = dto.name?.trim();
    if (name === '') throw new BadRequestException('Template name is required');
    try {
      return await this.prisma.notificationTemplate.update({
        where: { id },
        data: {
          ...(name !== undefined && { name }),
          ...(dto.subject !== undefined && { subject: dto.subject.trim() }),
          ...(dto.body !== undefined && { body: dto.body }),
          ...(dto.description !== undefined && { description: dto.description?.trim() || null }),
          ...(dto.variables !== undefined && { variables: dto.variables }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
      });
    } catch (error) {
      this.mapUniqueError(error, 'A template with this name already exists');
      throw error;
    }
  }

  async deleteTemplate(businessId: string, id: string) {
    const result = await this.prisma.notificationTemplate.deleteMany({ where: { id, businessId } });
    if (!result.count) throw new NotFoundException('Notification template not found');
  }

  async createNotification(businessId: string, dto: CreateNotificationDto) {
    this.validateRecipients(dto.type, dto.recipients || []);
    const existing = dto.idempotencyKey
      ? await this.prisma.notification.findFirst({
          where: { businessId, idempotencyKey: dto.idempotencyKey },
          select: { id: true },
        })
      : null;
    if (existing) return this.getNotificationById(businessId, existing.id);

    const message = await this.resolveMessage(businessId, dto);
    const userIds = (dto.recipients || []).flatMap((recipient) =>
      recipient.userId ? [recipient.userId] : [],
    );
    if (userIds.length) await this.assertBusinessUsers(businessId, userIds);

    let createdId: string;
    try {
      createdId = await this.prisma.$transaction(async (tx) => {
        const notification = await tx.notification.create({
          data: {
            businessId,
            type: dto.type,
            eventType: dto.eventType,
            status: dto.type === NotificationType.IN_APP ? 'SENT' : 'PENDING',
            subject: message.subject,
            body: message.body,
            referenceId: dto.referenceId,
            referenceType: dto.referenceType,
            idempotencyKey: dto.idempotencyKey,
            sentAt: dto.type === NotificationType.IN_APP ? new Date() : null,
            recipients: {
              create: (dto.recipients || []).map((recipient) => ({
                userId: recipient.userId,
                email: recipient.email,
                phoneNumber: recipient.phoneNumber,
                name: recipient.name.trim(),
                status: dto.type === NotificationType.IN_APP ? 'SENT' : 'PENDING',
                sentAt: dto.type === NotificationType.IN_APP ? new Date() : null,
              })),
            },
            logs: {
              create: (dto.recipients || []).map((recipient) => ({
                recipient: recipient.userId || recipient.email || recipient.phoneNumber || '',
                status: dto.type === NotificationType.IN_APP ? 'SENT' : 'PENDING',
                message:
                  dto.type === NotificationType.IN_APP
                    ? 'Delivered to in-app inbox'
                    : 'Queued for provider delivery',
              })),
            },
          },
        });
        if (dto.type === NotificationType.IN_APP) {
          await tx.inAppNotification.createMany({
            data: userIds.map((userId) => ({ notificationId: notification.id, userId })),
            skipDuplicates: true,
          });
        }
        return notification.id;
      });
    } catch (error) {
      // A concurrent request with the same key won the race: return its notification, the same
      // answer a sequential retry gets, instead of failing the retry.
      if (dto.idempotencyKey && (error as Prisma.PrismaClientKnownRequestError)?.code === 'P2002') {
        const winner = await this.prisma.notification.findFirst({
          where: { businessId, idempotencyKey: dto.idempotencyKey },
          select: { id: true },
        });
        if (winner) return this.getNotificationById(businessId, winner.id);
      }
      this.mapUniqueError(error, 'Notification idempotency key was already used');
      throw error;
    }
    return this.getNotificationById(businessId, createdId);
  }

  async sendNotificationNow(businessId: string, notificationId: string) {
    const row = await this.prisma.notification.findFirst({
      where: { id: notificationId, businessId },
      select: { id: true, status: true, type: true, eventType: true, attemptCount: true },
    });
    if (!row) throw new NotFoundException('Notification not found');
    if (row.type === NotificationType.IN_APP) return this.getNotificationById(businessId, row.id);
    if (row.eventType === 'SMS_TEST') {
      throw new ConflictException('SMS provider test messages cannot be retried');
    }
    if (row.status === 'SENT')
      throw new ConflictException('Notification has already been delivered');
    if (row.status === 'SENDING') throw new ConflictException('Notification is already being sent');
    // FAILED and PARTIALLY_SENT both stop after MAX_ATTEMPTS; say so instead of a vague conflict.
    if (row.attemptCount >= MAX_ATTEMPTS) {
      throw new ConflictException(
        `Notification exhausted its retry limit (${MAX_ATTEMPTS} attempts); undelivered recipients were not sent`,
      );
    }
    if (!(await this.hasProviderConfig(businessId, row.type)))
      throw new ConflictException(
        `No ${row.type === NotificationType.EMAIL ? 'email' : 'SMS'} provider is configured for this business`,
      );
    const sent = await this.deliver(notificationId, businessId, { manual: true });
    if (!sent)
      throw new ConflictException(
        'Notification is already being sent or has already been delivered',
      );
    return this.getNotificationById(businessId, notificationId);
  }

  async getNotificationById(businessId: string, id: string) {
    const row = await this.prisma.notification.findFirst({
      where: { id, businessId },
      include: { recipients: true, logs: { orderBy: { timestamp: 'desc' } } },
    });
    if (!row) throw new NotFoundException('Notification not found');
    // Password reset messages contain a live bearer link. Never return it
    // through settings/admin notification APIs, even while the outbox retries.
    if (row.eventType === 'PASSWORD_RESET') return { ...row, body: '[redacted]' };
    return row;
  }

  async getAllNotifications(
    businessId: string,
    filter: {
      status?: string;
      type?: NotificationType;
      eventType?: NotificationEventType;
      page?: number;
      limit?: number;
    },
  ) {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const where: Prisma.NotificationWhereInput = {
      businessId,
      ...(filter.status && { status: filter.status }),
      ...(filter.type && { type: filter.type }),
      ...(filter.eventType && { eventType: filter.eventType }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        select: {
          id: true,
          type: true,
          eventType: true,
          status: true,
          subject: true,
          attemptCount: true,
          lastAttemptAt: true,
          nextRetryAt: true,
          createdAt: true,
          recipients: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return {
      data: rows.map(({ recipients, ...row }) => ({
        ...row,
        recipientCount: recipients.length,
        sentCount: recipients.filter((recipient) => recipient.status === 'SENT').length,
        failedCount: recipients.filter((recipient) => recipient.status === 'FAILED').length,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getInAppNotifications(
    businessId: string,
    userId: string,
    filter: {
      unreadOnly?: boolean;
      archivedOnly?: boolean;
      search?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const search = filter.search?.trim();
    const where: Prisma.InAppNotificationWhereInput = {
      userId,
      user: { businessId },
      isArchived: filter.archivedOnly === true,
      ...(filter.unreadOnly && { isRead: false }),
      ...(search && {
        notification: {
          is: {
            OR: [
              { subject: { contains: search, mode: 'insensitive' } },
              { body: { contains: search, mode: 'insensitive' } },
              { eventType: { contains: search, mode: 'insensitive' } },
            ],
          },
        },
      }),
    };
    const [data, total, unreadCount] = await Promise.all([
      this.prisma.inAppNotification.findMany({
        where,
        include: {
          notification: {
            select: {
              id: true,
              type: true,
              eventType: true,
              subject: true,
              body: true,
              referenceId: true,
              referenceType: true,
              createdAt: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.inAppNotification.count({ where }),
      this.prisma.inAppNotification.count({
        where: { userId, user: { businessId }, isRead: false, isArchived: false },
      }),
    ]);
    return {
      data: data.map((entry) => ({
        ...entry.notification,
        id: entry.id,
        notificationId: entry.notificationId,
        isRead: entry.isRead,
        readAt: entry.readAt,
        isArchived: entry.isArchived,
        archivedAt: entry.archivedAt,
        createdAt: entry.createdAt,
      })),
      unreadCount,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getInAppPreferences(businessId: string, userId: string) {
    await this.assertBusinessUsers(businessId, [userId]);
    // Only events that reach staff have per-user preferences; customer-facing events such as
    // COLLECTION_REMINDER have no internal audience to opt in or out.
    const values = Object.values(NotificationEventType).filter(
      (eventType) => INTERNAL_PERMISSION[eventType],
    );
    const saved = await this.prisma.notificationPreference.findMany({
      where: { userId, eventType: { in: values } },
      select: { eventType: true, inAppEnabled: true, emailEnabled: true, smsEnabled: true },
    });
    const byType = new Map(saved.map((item) => [item.eventType, item]));
    return values.map((eventType) => {
      const pref = byType.get(eventType);
      return {
        eventType,
        inAppEnabled: pref?.inAppEnabled ?? true,
        emailEnabled: pref?.emailEnabled ?? true,
        smsEnabled: pref?.smsEnabled ?? true,
      };
    });
  }

  async updateInAppPreference(
    businessId: string,
    userId: string,
    dto: {
      eventType: NotificationEventType;
      inAppEnabled?: boolean;
      emailEnabled?: boolean;
      smsEnabled?: boolean;
    },
  ) {
    await this.assertBusinessUsers(businessId, [userId]);
    const data = {
      ...(dto.inAppEnabled !== undefined ? { inAppEnabled: dto.inAppEnabled } : {}),
      ...(dto.emailEnabled !== undefined ? { emailEnabled: dto.emailEnabled } : {}),
      ...(dto.smsEnabled !== undefined ? { smsEnabled: dto.smsEnabled } : {}),
    };
    const preference = await this.prisma.notificationPreference.upsert({
      where: { userId_eventType: { userId, eventType: dto.eventType } },
      create: { userId, eventType: dto.eventType, ...data },
      update: data,
      select: { eventType: true, inAppEnabled: true, emailEnabled: true, smsEnabled: true },
    });
    return preference;
  }

  async markAsRead(businessId: string, userId: string, inboxId: string) {
    const result = await this.prisma.inAppNotification.updateMany({
      where: { id: inboxId, userId, user: { businessId }, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    if (result.count) return { id: inboxId, isRead: true };
    const existing = await this.prisma.inAppNotification.findFirst({
      where: { id: inboxId, userId, user: { businessId } },
      select: { id: true, isRead: true },
    });
    if (!existing) throw new NotFoundException('In-app notification not found');
    return existing;
  }

  async markAllAsRead(businessId: string, userId: string) {
    const result = await this.prisma.inAppNotification.updateMany({
      where: { userId, user: { businessId }, isRead: false, isArchived: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: result.count };
  }

  async archiveInAppNotification(businessId: string, userId: string, inboxId: string) {
    const result = await this.prisma.inAppNotification.updateMany({
      where: { id: inboxId, userId, user: { businessId }, isArchived: false },
      data: { isArchived: true, archivedAt: new Date() },
    });
    if (result.count) return { id: inboxId, isArchived: true };
    const existing = await this.prisma.inAppNotification.findFirst({
      where: { id: inboxId, userId, user: { businessId } },
      select: { id: true, isArchived: true },
    });
    if (!existing) throw new NotFoundException('In-app notification not found');
    return existing;
  }

  async restoreInAppNotification(businessId: string, userId: string, inboxId: string) {
    const result = await this.prisma.inAppNotification.updateMany({
      where: { id: inboxId, userId, user: { businessId }, isArchived: true },
      data: { isArchived: false, archivedAt: null },
    });
    if (result.count) return { id: inboxId, isArchived: false };
    const existing = await this.prisma.inAppNotification.findFirst({
      where: { id: inboxId, userId, user: { businessId } },
      select: { id: true, isArchived: true },
    });
    if (!existing) throw new NotFoundException('In-app notification not found');
    return existing;
  }

  async deleteInAppInboxEntry(businessId: string, userId: string, inboxId: string) {
    const result = await this.prisma.inAppNotification.deleteMany({
      where: { id: inboxId, userId, user: { businessId } },
    });
    if (!result.count) throw new NotFoundException('In-app notification not found');
  }

  async setEmailConfig(businessId: string, userId: string, dto: EmailConfigDto) {
    const secret: EmailSecret = {};
    if (dto.provider === 'SMTP') {
      if (!dto.smtpHost?.trim() || !dto.smtpPort || !dto.smtpUsername || !dto.smtpPassword) {
        throw new BadRequestException('SMTP host, port, username and password are required');
      }
      Object.assign(secret, {
        smtpHost: dto.smtpHost.trim(),
        smtpPort: dto.smtpPort,
        smtpUsername: dto.smtpUsername,
        smtpPassword: dto.smtpPassword,
        // Nodemailer uses implicit TLS only on port 465. Port 587 upgrades
        // with STARTTLS after connecting and must start with secure=false.
        secure: dto.smtpPort === 465 ? true : dto.smtpPort === 587 ? false : (dto.secure ?? false),
      });
    } else {
      if (!dto.apiKey?.trim()) throw new BadRequestException('SendGrid API key is required');
      secret.apiKey = dto.apiKey;
    }
    const fromName = dto.fromName.trim();
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.emailConfig.findUnique({
        where: { businessId },
        select: { provider: true, fromEmail: true, fromName: true },
      });
      await tx.emailConfig.upsert({
        where: { businessId },
        create: {
          businessId,
          provider: dto.provider,
          fromEmail: dto.fromEmail,
          fromName,
          config: this.encrypt(secret),
        },
        update: {
          provider: dto.provider,
          fromEmail: dto.fromEmail,
          fromName,
          config: this.encrypt(secret),
        },
      });
      // Only non-secret fields are audited; credentials stay encrypted in config.
      await tx.auditLog.create({
        data: {
          businessId,
          userId,
          entityType: 'EmailConfig',
          entityId: businessId,
          action: before ? 'UPDATE' : 'CREATE',
          beforeData: before ? JSON.stringify(before) : undefined,
          afterData: JSON.stringify({ provider: dto.provider, fromEmail: dto.fromEmail, fromName }),
          description: `${before ? 'UPDATE' : 'CREATE'} email provider configuration`,
        },
      });
    });
    return { message: 'Email configuration saved' };
  }

  async getEmailConfig(businessId: string) {
    const row = await this.prisma.emailConfig.findUnique({ where: { businessId } });
    if (!row) throw new NotFoundException('Email configuration not found');
    return {
      provider: row.provider,
      fromEmail: row.fromEmail,
      fromName: row.fromName,
      configured: true,
    };
  }

  async setSmsConfig(businessId: string, userId: string, dto: SMSConfigDto) {
    const secret: SmsSecret = { apiKey: dto.apiKey?.trim() };
    const sender = dto.fromNumber?.trim() || '';
    if (dto.provider === 'TWILIO') {
      if (!dto.accountSid?.trim() || !secret.apiKey || !/^\+[1-9]\d{6,14}$/.test(sender))
        throw new BadRequestException(
          'Twilio requires Account SID, auth token and a verified E.164 From phone number',
        );
      secret.accountSid = dto.accountSid.trim();
    } else if (dto.provider === 'AFRICAS_TALKING') {
      if (!dto.username?.trim() || !secret.apiKey)
        throw new BadRequestException("Africa's Talking requires a username and API key");
      secret.username = dto.username.trim();
    } else if (dto.provider === 'EHUB') {
      if (
        !secret.apiKey ||
        !dto.apiSecret?.trim() ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sender)
      )
        throw new BadRequestException(
          'eHUB requires an API key, API secret and approved sender ID UUID',
        );
      secret.apiSecret = dto.apiSecret.trim();
    } else {
      if (!secret.apiKey) throw new BadRequestException('This SMS provider requires an API key');
      if (dto.provider === 'DARSMS' && !sender) dto.fromNumber = 'DARSMS';
    }
    const fromNumber = dto.fromNumber?.trim() || '';
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.sMSConfig.findUnique({
        where: { businessId },
        select: { provider: true, fromNumber: true },
      });
      await tx.sMSConfig.upsert({
        where: { businessId },
        create: { businessId, provider: dto.provider, fromNumber, config: this.encrypt(secret) },
        update: { provider: dto.provider, fromNumber, config: this.encrypt(secret) },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          userId,
          entityType: 'SMSConfig',
          entityId: businessId,
          action: before ? 'UPDATE' : 'CREATE',
          beforeData: before ? JSON.stringify(before) : undefined,
          afterData: JSON.stringify({ provider: dto.provider, fromNumber }),
          description: `${before ? 'UPDATE' : 'CREATE'} SMS provider configuration`,
        },
      });
    });
    return { message: 'SMS configuration saved' };
  }

  async getSmsConfig(businessId: string) {
    const row = await this.prisma.sMSConfig.findUnique({ where: { businessId } });
    if (!row) throw new NotFoundException('SMS configuration not found');
    return { provider: row.provider, fromNumber: row.fromNumber, configured: true };
  }

  async sendTestSms(businessId: string, userId: string, dto: TestSMSConfigDto) {
    const to = dto.to.trim();
    let providerId: string | undefined;
    try {
      providerId = await this.sendSms(
        businessId,
        to,
        'Mizania SMS delivery test. If you received this message, your SMS provider is connected.',
        `test-${randomBytes(12).toString('hex')}`,
      );
    } catch (error) {
      const failureMessage = this.safeError(error).slice(0, 1000);
      try {
        await this.recordSmsTestDelivery(businessId, to, 'FAILED', failureMessage);
        await this.prisma.auditLog.create({
          data: {
            businessId,
            userId,
            entityType: 'SMSConfig',
            entityId: businessId,
            action: 'TEST_FAILED',
            afterData: JSON.stringify({ failure: failureMessage }),
            description: 'TEST SMS provider connection failed',
          },
        });
      } catch (loggingError) {
        this.logError(loggingError);
      }
      throw error;
    }
    let deliveryLogged = false;
    let auditLogged = false;
    try {
      await this.recordSmsTestDelivery(
        businessId,
        to,
        'SENT',
        'Provider accepted the test SMS.',
        providerId,
      );
      deliveryLogged = true;
    } catch (loggingError) {
      this.logError(loggingError);
    }
    try {
      await this.prisma.auditLog.create({
        data: {
          businessId,
          userId,
          entityType: 'SMSConfig',
          entityId: businessId,
          action: 'TEST',
          afterData: JSON.stringify({ providerId: providerId || null }),
          description: 'TEST SMS provider connection accepted',
        },
      });
      auditLogged = true;
    } catch (loggingError) {
      this.logError(loggingError);
    }
    // The SMS has already been accepted; never report it as failed or invite a
    // duplicate send just because a local log or audit write could not be saved.
    const message = deliveryLogged
      ? auditLogged
        ? 'Test SMS accepted and recorded in the delivery log'
        : 'Test SMS accepted and recorded in the delivery log; audit record could not be saved'
      : 'Test SMS accepted by the provider, but its delivery log could not be saved. Check the server log before retrying.';
    return { message, providerId };
  }

  private async recordSmsTestDelivery(
    businessId: string,
    to: string,
    status: 'SENT' | 'FAILED',
    message: string,
    providerId?: string,
  ) {
    const logMessage = providerId ? `${message} Provider ID: ${providerId}` : message;
    await this.prisma.notification.create({
      data: {
        businessId,
        type: NotificationType.SMS,
        eventType: 'SMS_TEST',
        status,
        subject: 'SMS provider test',
        body: 'Mizania SMS delivery test. If you received this message, your SMS provider is connected.',
        idempotencyKey: null,
        attemptCount: 1,
        lastAttemptAt: new Date(),
        sentAt: status === 'SENT' ? new Date() : null,
        recipients: {
          create: [
            {
              phoneNumber: to,
              name: 'SMS test recipient',
              status,
              sentAt: status === 'SENT' ? new Date() : null,
              failureReason: status === 'FAILED' ? message : null,
              providerId: providerId || null,
            },
          ],
        },
        logs: { create: [{ recipient: to, status, message: logMessage }] },
      },
    });
  }

  async publishEvent(input: EventInput) {
    try {
      await this.persistEvent(input);
    } catch (error) {
      this.logError(error);
    }
  }

  private async persistEvent(input: EventInput) {
    const permitted = await this.findEventUsers(input.businessId, input.eventType);
    // Location-restricted staff only receive events about records at their own locations.
    const recordLocation =
      input.locationId ??
      (await this.referenceLocation(input.businessId, input.referenceType, input.referenceId));
    const candidates = permitted.filter((user) => {
      const unrestricted = user.userRoles.some(
        ({ role }) => role.isSystem && ['Owner', 'Admin'].includes(role.name),
      );
      if (unrestricted || recordLocation === undefined) return true;
      if (recordLocation === null) return false;
      return user.locationAccesses.some(({ locationId }) => locationId === recordLocation);
    });
    const preferences = candidates.length
      ? await this.prisma.notificationPreference.findMany({
          where: { userId: { in: candidates.map((user) => user.id) }, eventType: input.eventType },
          select: { userId: true, inAppEnabled: true },
        })
      : [];
    const disabled = new Set(
      preferences
        .filter((preference) => !preference.inAppEnabled)
        .map((preference) => preference.userId),
    );
    const targets = candidates.filter((user) => !disabled.has(user.id));
    const defaultMessage = this.defaultEventMessage(input.eventType, input.variables || {});
    const internalMessage =
      input.subject && input.body
        ? { subject: input.subject, body: input.body }
        : await this.eventMessage(
            input.businessId,
            input.eventType,
            NotificationType.IN_APP,
            input.variables || {},
            input.subject || defaultMessage.subject,
            input.body || defaultMessage.body,
          );
    const externalMessage =
      input.subject && input.body
        ? { subject: input.subject, body: input.body }
        : await this.eventMessage(
            input.businessId,
            input.eventType,
            (input.externalRecipients || []).some((item) => item.email)
              ? NotificationType.EMAIL
              : NotificationType.SMS,
            input.variables || {},
            input.subject || defaultMessage.subject,
            input.body || defaultMessage.body,
          );
    const internalKey = input.idempotencyKey || this.eventKey(input, 'IN_APP');
    if (targets.length) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const notification = await tx.notification.create({
            data: {
              businessId: input.businessId,
              type: NotificationType.IN_APP,
              eventType: input.eventType,
              status: 'SENT',
              subject: internalMessage.subject,
              body: internalMessage.body,
              referenceId: input.referenceId,
              referenceType: input.referenceType,
              idempotencyKey: internalKey,
              sentAt: new Date(),
              recipients: {
                create: targets.map((user) => ({
                  userId: user.id,
                  name: this.userName(user),
                  status: 'SENT',
                  sentAt: new Date(),
                })),
              },
              logs: {
                create: targets.map((user) => ({
                  recipient: user.id,
                  status: 'SENT',
                  message: 'Delivered to in-app inbox',
                })),
              },
              inboxEntries: { create: targets.map((user) => ({ userId: user.id })) },
            },
          });
          this.logger.debug(`Created in-app notification ${notification.id}`);
        });
      } catch (error) {
        if ((error as Prisma.PrismaClientKnownRequestError)?.code !== 'P2002') this.logError(error);
      }
    }
    // Honour per-user channel preferences: external recipients that match an
    // active user's email/phone inherit that user's opt-outs for this event.
    const externalRecipients = input.externalRecipients || [];
    const prefFiltered = externalRecipients.length
      ? await this.filterExternalRecipientsByPreference(
          input.businessId,
          input.eventType,
          externalRecipients,
        )
      : externalRecipients;
    for (const recipient of prefFiltered) {
      const destination = recipient.email || recipient.phoneNumber;
      if (!destination) continue;
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.notification.create({
            data: {
              businessId: input.businessId,
              type: recipient.email ? NotificationType.EMAIL : NotificationType.SMS,
              eventType: input.eventType,
              status: 'PENDING',
              subject: externalMessage.subject,
              body: externalMessage.body,
              referenceId: input.referenceId,
              referenceType: input.referenceType,
              idempotencyKey: `${input.idempotencyKey || this.eventKey(input, 'EXTERNAL')}:${destination.toLowerCase()}`,
              recipients: { create: [{ ...recipient, status: 'PENDING' }] },
              logs: {
                create: [
                  {
                    recipient: destination,
                    status: 'PENDING',
                    message: 'Queued for provider delivery',
                  },
                ],
              },
            },
          });
        });
      } catch (error) {
        if ((error as Prisma.PrismaClientKnownRequestError)?.code !== 'P2002') this.logError(error);
      }
    }
  }

  async enqueueLowStock(input: {
    businessId: string;
    productId: string;
    locationId: string;
    quantity: number;
    threshold: number;
    productName: string;
    locationName: string;
    /** When this low-stock episode started (the claim time); one alert per episode. */
    alertedAt: Date;
  }) {
    const { alertedAt, ...variables } = input;
    await this.publishEvent({
      businessId: input.businessId,
      eventType: NotificationEventType.LOW_STOCK,
      referenceId: input.productId,
      referenceType: 'Product',
      locationId: input.locationId,
      idempotencyKey: `LOW_STOCK:${input.productId}:${input.locationId}:${alertedAt.toISOString()}`,
      variables,
      subject: `Low stock: ${input.productName} at ${input.locationName}`,
      body: `${input.productName} has ${input.quantity} units at ${input.locationName}; reorder threshold is ${input.threshold}.`,
    });
  }

  /**
   * Low-stock alerts fire once per episode: the first time stock at a location falls to or
   * below the threshold. `StockBalance.lowStockAlertedAt` holds the episode; it is cleared when
   * stock rises above the threshold so the next drop alerts again. Returns the claim time when
   * this caller won the episode (concurrent movements and scans cannot alert twice).
   */
  private async claimLowStockEpisode(balanceId: string): Promise<Date | null> {
    const alertedAt = new Date();
    const claimed = await this.prisma.$executeRaw`
      UPDATE "StockBalance" SET "lowStockAlertedAt" = ${alertedAt}
      WHERE "id" = ${balanceId} AND "lowStockAlertedAt" IS NULL`;
    return claimed ? alertedAt : null;
  }

  async checkStockLevel(businessId: string, productId: string, locationId: string) {
    try {
      const [product, balance, location, settings] = await Promise.all([
        this.prisma.product.findFirst({
          where: { id: productId, businessId, status: 'ACTIVE' },
          select: { name: true, minimumStock: true, reorderLevel: true },
        }),
        this.prisma.stockBalance.findFirst({
          where: { productId, locationId, location: { businessId, isActive: true } },
          select: { id: true, quantity: true, lowStockAlertedAt: true },
        }),
        this.prisma.location.findFirst({
          where: { id: locationId, businessId, isActive: true },
          select: { name: true },
        }),
        this.prisma.businessSettings.findUnique({
          where: { businessId },
          select: { lowStockThreshold: true },
        }),
      ]);
      // No stock row means the product is not carried at this location: nothing to alert.
      if (!product || !location || !balance) return;
      // Same threshold as the Inventory low-stock report: the business-wide minimum
      // (Settings › low stock threshold) applies when a product's own levels are lower.
      const threshold = Math.max(
        product.minimumStock,
        product.reorderLevel,
        settings?.lowStockThreshold ?? 0,
      );
      if (balance.quantity > threshold) {
        // Back above the threshold: re-arm so the next drop alerts again.
        if (balance.lowStockAlertedAt)
          await this.prisma.$executeRaw`
            UPDATE "StockBalance" SET "lowStockAlertedAt" = NULL WHERE "id" = ${balance.id}`;
        return;
      }
      const alertedAt = await this.claimLowStockEpisode(balance.id);
      if (!alertedAt) return;
      await this.enqueueLowStock({
        businessId,
        productId,
        locationId,
        quantity: balance.quantity,
        threshold,
        productName: product.name,
        locationName: location.name,
        alertedAt,
      });
    } catch (error) {
      this.logError(error);
    }
  }

  async runScheduledScans() {
    if (this.scanning) return;
    this.scanning = true;
    try {
      await Promise.all([this.scanLowStock(), this.scanPaymentDue()]);
    } finally {
      this.scanning = false;
    }
  }

  async drainPending(limit = 20) {
    if (this.draining) return 0;
    this.draining = true;
    try {
      const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
      await this.prisma.notification.updateMany({
        where: {
          type: { in: [NotificationType.EMAIL, NotificationType.SMS] },
          status: 'SENDING',
          lastAttemptAt: { lte: staleBefore },
        },
        data: { status: 'FAILED', nextRetryAt: new Date() },
      });
      const due = await this.prisma.notification.findMany({
        where: {
          type: { in: [NotificationType.EMAIL, NotificationType.SMS] },
          eventType: { not: 'SMS_TEST' },
          status: { in: ['PENDING', 'FAILED', 'PARTIALLY_SENT'] },
          attemptCount: { lt: MAX_ATTEMPTS },
          OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }],
        },
        select: { id: true, businessId: true },
        orderBy: { createdAt: 'asc' },
        take: Math.min(Math.max(limit, 1), 100),
      });
      let claimed = 0;
      for (const row of due) if (await this.deliver(row.id, row.businessId)) claimed++;
      return claimed;
    } finally {
      this.draining = false;
    }
  }

  async processNow(businessId: string, limit = 20) {
    const ids = await this.prisma.notification.findMany({
      where: {
        businessId,
        type: { in: [NotificationType.EMAIL, NotificationType.SMS] },
        eventType: { not: 'SMS_TEST' },
        status: { in: ['PENDING', 'FAILED', 'PARTIALLY_SENT'] },
        attemptCount: { lt: MAX_ATTEMPTS },
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }],
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    let processed = 0;
    for (const item of ids) if (await this.deliver(item.id, businessId)) processed++;
    return { processed, selected: ids.length };
  }

  private async resolveMessage(businessId: string, dto: CreateNotificationDto) {
    let subject = dto.subject?.trim() || '';
    let body = dto.body || '';
    if (dto.templateId) {
      const template = await this.prisma.notificationTemplate.findFirst({
        where: { id: dto.templateId, businessId, isActive: true },
      });
      if (!template) throw new NotFoundException('Active notification template not found');
      if (template.type !== dto.type || template.eventType !== dto.eventType) {
        throw new BadRequestException(
          'Template channel and event type must match the notification',
        );
      }
      subject = template.subject;
      body = template.body;
      for (const variable of template.variables) {
        if (dto.variables?.[variable] === undefined)
          throw new BadRequestException(`Missing template variable: ${variable}`);
      }
    }
    if (!subject || !body)
      throw new BadRequestException('Provide a template or both subject and body');
    const variables = dto.variables || {};
    const render = (text: string) =>
      text.replace(/{{\s*([a-zA-Z0-9_.-]+)\s*}}/g, (_match, key: string) => {
        const value = key
          .split('.')
          .reduce<unknown>(
            (acc, part) =>
              acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined,
            variables,
          );
        if (value === undefined || value === null)
          throw new BadRequestException(`Missing template variable: ${key}`);
        return this.escapeHtml(String(value));
      });
    return { subject: render(subject), body: render(body) };
  }

  private async eventMessage(
    businessId: string,
    eventType: NotificationEventType,
    type: NotificationType,
    variables: Record<string, unknown>,
    fallbackSubject: string,
    fallbackBody: string,
  ) {
    const template = await this.prisma.notificationTemplate.findFirst({
      where: { businessId, eventType, type, isActive: true },
      orderBy: { updatedAt: 'desc' },
    });
    if (!template) return { subject: fallbackSubject, body: fallbackBody };
    // A business event must never be lost because a template is misconfigured: fall back to
    // the built-in message and log the template problem instead of dropping the event.
    const missing = template.variables.filter(
      (key) => variables[key] === undefined || variables[key] === null,
    );
    if (missing.length) {
      this.logger.warn(
        `Template "${template.name}" (${eventType}/${type}) needs ${missing.join(', ')}; using the default message`,
      );
      return { subject: fallbackSubject, body: fallbackBody };
    }
    const render = (value: string) =>
      value.replace(/{{\s*([a-zA-Z0-9_.-]+)\s*}}/g, (_match, key: string) => {
        const resolved = key
          .split('.')
          .reduce<unknown>(
            (current, part) =>
              current && typeof current === 'object'
                ? (current as Record<string, unknown>)[part]
                : undefined,
            variables,
          );
        if (resolved === undefined || resolved === null)
          throw new BadRequestException(`Missing event template variable: ${key}`);
        return this.escapeHtml(String(resolved));
      });
    try {
      return { subject: render(template.subject), body: render(template.body) };
    } catch (error) {
      this.logger.warn(
        `Template "${template.name}" (${eventType}/${type}) could not be rendered (${this.safeError(error)}); using the default message`,
      );
      return { subject: fallbackSubject, body: fallbackBody };
    }
  }

  private validateRecipients(type: NotificationType, recipients: NotificationRecipientDto[]) {
    if (!recipients.length)
      throw new BadRequestException('At least one notification recipient is required');
    const seen = new Set<string>();
    for (const recipient of recipients) {
      const target =
        type === NotificationType.EMAIL
          ? recipient.email?.trim().toLowerCase()
          : type === NotificationType.SMS
            ? recipient.phoneNumber?.trim()
            : recipient.userId;
      if (!target)
        throw new BadRequestException(
          `${type} recipients require ${type === NotificationType.EMAIL ? 'email' : type === NotificationType.SMS ? 'phoneNumber' : 'userId'}`,
        );
      if (type === NotificationType.IN_APP && !recipient.userId)
        throw new BadRequestException('In-app recipients must be users');
      if (seen.has(target))
        throw new BadRequestException('Duplicate notification recipients are not allowed');
      seen.add(target);
    }
  }

  private async assertBusinessUsers(businessId: string, userIds: string[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, businessId, isActive: true },
      select: { id: true },
    });
    if (new Set(users.map((user) => user.id)).size !== new Set(userIds).size) {
      throw new NotFoundException('One or more active recipients were not found in this business');
    }
  }

  /** Drop external recipients whose matching user disabled this channel for the event. */
  private async filterExternalRecipientsByPreference(
    businessId: string,
    eventType: NotificationEventType,
    recipients: Array<{ email?: string; phoneNumber?: string; name: string }>,
  ) {
    const emails = recipients
      .map((r) => r.email?.toLowerCase())
      .filter((e): e is string => Boolean(e));
    const phones = recipients.map((r) => r.phoneNumber).filter((p): p is string => Boolean(p));
    if (!emails.length && !phones.length) return recipients;
    const users = await this.prisma.user.findMany({
      where: {
        businessId,
        isActive: true,
        OR: [
          ...(emails.length ? [{ email: { in: emails, mode: 'insensitive' as const } }] : []),
          ...(phones.length ? [{ phone: { in: phones } }] : []),
        ],
      },
      select: { id: true, email: true, phone: true },
    });
    if (!users.length) return recipients;
    const prefs = await this.prisma.notificationPreference.findMany({
      where: { userId: { in: users.map((u) => u.id) }, eventType },
      select: { userId: true, emailEnabled: true, smsEnabled: true },
    });
    const prefByUser = new Map(prefs.map((p) => [p.userId, p]));
    const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));
    const userByPhone = new Map(users.filter((u) => u.phone).map((u) => [u.phone as string, u.id]));
    return recipients.filter((r) => {
      const userId =
        (r.email && userByEmail.get(r.email.toLowerCase())) ||
        (r.phoneNumber && userByPhone.get(r.phoneNumber));
      if (!userId) return true; // not a registered user — business-configured recipient, keep it
      const pref = prefByUser.get(userId);
      if (!pref) return true;
      if (r.email && !pref.emailEnabled) return false;
      if (r.phoneNumber && !pref.smsEnabled) return false;
      return true;
    });
  }

  private async findEventUsers(businessId: string, eventType: NotificationEventType) {
    const permission = INTERNAL_PERMISSION[eventType];
    // Customer-facing events (e.g. COLLECTION_REMINDER) have no internal audience. Without this
    // guard `key: undefined` matches every permission and the event would reach every user.
    if (!permission) return [];
    return this.prisma.user.findMany({
      where: {
        businessId,
        isActive: true,
        OR: [
          { permissions: { some: { key: permission } } },
          { userRoles: { some: { role: { permissions: { some: { key: permission } } } } } },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        userRoles: { select: { role: { select: { name: true, isSystem: true } } } },
        locationAccesses: { where: { businessId }, select: { locationId: true } },
      },
    });
  }

  /**
   * Location of the record an event refers to: a location id, `null` for a business-wide
   * record (no location), or `undefined` when the event is not tied to a location-scoped record.
   */
  private async referenceLocation(
    businessId: string,
    referenceType?: string,
    referenceId?: string,
  ): Promise<string | null | undefined> {
    if (!referenceType || !referenceId) return undefined;
    const where = { id: referenceId, businessId };
    if (referenceType === 'SalesInvoice')
      return (await this.prisma.salesInvoice.findFirst({ where, select: { locationId: true } }))
        ?.locationId;
    if (referenceType === 'PurchaseOrder')
      return (await this.prisma.purchaseOrder.findFirst({ where, select: { locationId: true } }))
        ?.locationId;
    if (referenceType === 'Expense') {
      const expense = await this.prisma.expense.findFirst({ where, select: { locationId: true } });
      return expense ? expense.locationId : undefined;
    }
    if (referenceType === 'Payment') {
      const payment = await this.prisma.payment.findFirst({
        where,
        select: {
          invoice: { select: { locationId: true } },
          po: { select: { locationId: true } },
          expense: { select: { locationId: true } },
        },
      });
      if (!payment) return undefined;
      return (
        payment.invoice?.locationId || payment.po?.locationId || payment.expense?.locationId || null
      );
    }
    return undefined;
  }

  private userName(user: { firstName: string; lastName: string; email: string }) {
    return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
  }

  private defaultEventMessage(
    eventType: NotificationEventType,
    variables: Record<string, unknown>,
  ) {
    const eventLabel = String(eventType).replace(/_/g, ' ');
    const label = String(
      variables.invoiceNumber ||
        variables.paymentNumber ||
        variables.poNumber ||
        variables.expenseNumber ||
        variables.reportName ||
        eventLabel,
    );
    switch (eventType) {
      case NotificationEventType.PAYMENT_RECEIVED:
        return {
          subject: `Payment received: ${label}`,
          body: `We received ${variables.amount ?? ''} for invoice ${variables.invoiceNumber || 'your account'}. Thank you.`,
        };
      case NotificationEventType.INVOICE_CREATED:
      case NotificationEventType.SALES_INVOICE_ISSUED:
        return {
          subject: `Invoice ${label}`,
          body: `Invoice ${label} for ${variables.totalAmount ?? ''} has been created or issued.`,
        };
      case NotificationEventType.PAYMENT_DUE:
        return {
          subject: `Payment overdue: ${label}`,
          body: `Invoice ${label} is overdue by ${variables.daysOverdue ?? 0} days. Balance: ${variables.balance ?? ''} ${variables.currency ?? ''}.`,
        };
      case NotificationEventType.LOW_STOCK:
        return {
          subject: `Low stock: ${variables.productName || label}`,
          body: `${variables.productName || label} has ${variables.quantity ?? 0} units at ${variables.locationName || 'the location'}; reorder threshold is ${variables.threshold ?? ''}.`,
        };
      case NotificationEventType.PURCHASE_ORDER_APPROVED: {
        const supplierName = this.escapeHtml(String(variables.supplierName || 'supplier'));
        const currency = this.escapeHtml(String(variables.currency || ''));
        const amount = Number(variables.totalAmount);
        const formattedAmount = Number.isFinite(amount)
          ? new Intl.NumberFormat('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(amount)
          : this.escapeHtml(String(variables.totalAmount ?? ''));
        const safeLabel = this.escapeHtml(label);
        return {
          subject: `Purchase order approved: ${safeLabel}`,
          body: `Purchase order ${safeLabel} for ${supplierName}, totaling ${currency} ${formattedAmount}, has been approved.`,
        };
      }
      case NotificationEventType.EXPENSE_APPROVED:
        return {
          subject: `Expense approved: ${label}`,
          body: `Expense ${label} for ${variables.amount ?? ''} has been approved.`,
        };
      case NotificationEventType.REPORT_GENERATED:
        return {
          subject: `Report generated: ${label}`,
          body: `${label} was generated in ${variables.format || 'an available format'}.`,
        };
      default:
        return {
          subject: `${eventLabel}: ${label}`,
          body: `${eventLabel} — ${label}`,
        };
    }
  }

  private eventKey(input: EventInput, channel: string) {
    return `${input.eventType}:${input.referenceType || 'event'}:${
      input.referenceId ||
      createHash('sha256')
        .update(JSON.stringify(input.variables || {}))
        .digest('hex')
    }:${channel}`;
  }

  private async scanLowStock() {
    // Re-arm every pair whose stock is back above its threshold.
    await this.prisma.$executeRaw`
      UPDATE "StockBalance" s SET "lowStockAlertedAt" = NULL
      FROM "Product" p
      LEFT JOIN "BusinessSettings" bs ON bs."businessId" = p."businessId"
      WHERE p."id" = s."productId" AND s."lowStockAlertedAt" IS NOT NULL
        AND s."quantity" > GREATEST(p."reorderLevel", p."minimumStock", COALESCE(bs."lowStockThreshold", 0))`;
    const pageSize = 500;
    // Claimed rows drop out of the query, so each pass reads the first page again; the cap
    // stops a runaway loop if claims keep failing.
    for (let pass = 0; pass < 1000; pass++) {
      const lowStocks = await this.prisma.$queryRaw<
        Array<{
          balanceId: string;
          businessId: string;
          productId: string;
          productName: string;
          locationId: string;
          locationName: string;
          quantity: number;
          threshold: number;
        }>
      >`
        SELECT s."id" AS "balanceId", p."businessId", p."id" AS "productId", p."name" AS "productName",
               l."id" AS "locationId", l."name" AS "locationName",
               s."quantity"::double precision AS "quantity",
               GREATEST(p."reorderLevel", p."minimumStock", COALESCE(bs."lowStockThreshold", 0))::double precision AS "threshold"
        FROM "StockBalance" s
        JOIN "Product" p ON p."id" = s."productId" AND p."status" = 'ACTIVE'
        JOIN "Business" b ON b."id" = p."businessId" AND b."isActive" = true
        LEFT JOIN "BusinessSettings" bs ON bs."businessId" = p."businessId"
        JOIN "Location" l ON l."id" = s."locationId" AND l."businessId" = p."businessId" AND l."isActive" = true
        WHERE s."lowStockAlertedAt" IS NULL
          AND s."quantity" <= GREATEST(p."reorderLevel", p."minimumStock", COALESCE(bs."lowStockThreshold", 0))
          -- Only locations that carry the product (stock now, or any movement there before):
          -- new products open a zero balance everywhere.
          AND (s."quantity" <> 0 OR EXISTS (
            SELECT 1 FROM "InventoryMovement" m
            WHERE m."productId" = s."productId" AND m."locationId" = s."locationId"
          ))
        ORDER BY p."businessId", p."id", l."id"
        LIMIT ${pageSize}
      `;
      for (const { balanceId, ...row } of lowStocks) {
        try {
          const alertedAt = await this.claimLowStockEpisode(balanceId);
          if (alertedAt) await this.enqueueLowStock({ ...row, alertedAt });
        } catch (error) {
          this.logError(error);
        }
      }
      if (lowStocks.length < pageSize) break;
    }
  }

  private async scanPaymentDue() {
    // Due dates are business calendar days: compare against the end of today in each
    // business's time zone (EAT), and count overdue days between business days.
    const now = new Date();
    const zones = await this.prisma.business.findMany({
      where: { isActive: true },
      select: { timezone: true },
      distinct: ['timezone'],
    });
    const today = new Date(
      Math.max(
        ...zones
          .map((zone) => zone.timezone || 'Africa/Dar_es_Salaam')
          .concat('Africa/Dar_es_Salaam')
          .map((zone) => businessDayBounds(businessLocalDay(now, zone), zone).end.getTime()),
      ),
    );
    const pageSize = 500;
    let skip = 0;
    while (true) {
      const invoices = await this.prisma.salesInvoice.findMany({
        where: {
          status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] },
          OR: [{ dueDate: { lte: today } }, { dueDate: null, issuedDate: { lte: today } }],
          balance: { gt: 0 },
          business: { isActive: true },
        },
        include: {
          customer: { select: { name: true } },
          business: { select: { currency: true, timezone: true } },
        },
        orderBy: { id: 'asc' },
        skip,
        take: pageSize,
      });
      for (const invoice of invoices) {
        const dueDate = invoice.dueDate || invoice.issuedDate;
        if (!dueDate) continue;
        const zone = invoice.business.timezone || 'Africa/Dar_es_Salaam';
        const todayLocal = businessLocalDay(now, zone);
        // Not yet due in this business's own calendar (the page cutoff is the latest zone).
        if (businessDayBounds(todayLocal, zone).end < dueDate) continue;
        const days = Math.max(
          0,
          Math.round(
            (Date.parse(`${todayLocal}T00:00:00Z`) -
              Date.parse(`${businessLocalDay(dueDate, zone)}T00:00:00Z`)) /
              86400000,
          ),
        );
        const reminderWeek = Math.floor(days / 7);
        const variables = {
          invoiceNumber: invoice.invoiceNumber,
          customerName: invoice.customer.name,
          balance: invoice.balance,
          currency: invoice.business.currency,
          daysOverdue: days,
        };
        await this.publishEvent({
          businessId: invoice.businessId,
          eventType: NotificationEventType.PAYMENT_DUE,
          referenceId: invoice.id,
          referenceType: 'SalesInvoice',
          idempotencyKey: `PAYMENT_DUE:${invoice.id}:W${reminderWeek}`,
          variables,
          subject: `Payment overdue: ${invoice.invoiceNumber}`,
          body: `Invoice ${invoice.invoiceNumber} is ${days} days overdue. Balance due: ${invoice.balance} ${invoice.business.currency}.`,
          // Staff only (owner decision, 04/12/2026): customers are contacted through Collections
          // reminders, which the business controls, not by this automatic weekly scan.
        });
      }
      if (invoices.length < pageSize) break;
      skip += invoices.length;
    }
  }

  /** `manual`: an administrator's "send now" retries immediately instead of waiting for the backoff. */
  private async deliver(
    notificationId: string,
    businessId: string,
    options: { manual?: boolean } = {},
  ) {
    const candidate = await this.prisma.notification.findFirst({
      where: { id: notificationId, businessId },
      select: { type: true, eventType: true },
    });
    if (
      !candidate ||
      candidate.eventType === 'SMS_TEST' ||
      !(await this.hasProviderConfig(businessId, candidate.type))
    )
      return false;
    const claim = await this.prisma.notification.updateMany({
      where: {
        id: notificationId,
        businessId,
        type: { in: [NotificationType.EMAIL, NotificationType.SMS] },
        status: { in: ['PENDING', 'FAILED', 'PARTIALLY_SENT'] },
        attemptCount: { lt: MAX_ATTEMPTS },
        ...(options.manual
          ? {}
          : { OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }] }),
      },
      data: {
        status: 'SENDING',
        attemptCount: { increment: 1 },
        lastAttemptAt: new Date(),
        nextRetryAt: null,
      },
    });
    if (!claim.count) return false;
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId, businessId },
      include: { recipients: true },
    });
    if (!notification) return false;
    const pending = notification.recipients.filter((recipient) => recipient.status !== 'SENT');
    for (const recipient of pending) {
      try {
        const providerId =
          notification.type === NotificationType.EMAIL
            ? await this.sendEmail(
                businessId,
                recipient.email,
                recipient.name,
                notification.subject,
                notification.body,
              )
            : await this.sendSms(
                businessId,
                recipient.phoneNumber,
                notification.body,
                `${notificationId}:${recipient.id}`,
              );
        await this.prisma.$transaction([
          this.prisma.notificationRecipient.update({
            where: { id: recipient.id },
            data: { status: 'SENT', sentAt: new Date(), failureReason: null, providerId },
          }),
          this.prisma.notificationLog.create({
            data: {
              notificationId,
              recipient: recipient.email || recipient.phoneNumber || '',
              status: 'SENT',
              message: providerId
                ? `Provider accepted the message. Provider ID: ${providerId}`
                : 'Provider accepted the message; no provider message ID was returned.',
            },
          }),
        ]);
      } catch (error) {
        const message = this.safeError(error);
        await this.prisma.$transaction([
          this.prisma.notificationRecipient.update({
            where: { id: recipient.id },
            data: { status: 'FAILED', failureReason: message.slice(0, 1000) },
          }),
          this.prisma.notificationLog.create({
            data: {
              notificationId,
              recipient: recipient.email || recipient.phoneNumber || '',
              status: 'FAILED',
              message: message.slice(0, 1000),
            },
          }),
        ]);
      }
    }
    const recipients = await this.prisma.notificationRecipient.findMany({
      where: { notificationId },
      select: { status: true },
    });
    const sent = recipients.filter((recipient) => recipient.status === 'SENT').length;
    const failed = recipients.length - sent;
    const status = failed === 0 ? 'SENT' : sent === 0 ? 'FAILED' : 'PARTIALLY_SENT';
    const attemptCount = notification.attemptCount;
    const nextRetryAt =
      failed && attemptCount < MAX_ATTEMPTS
        ? new Date(Date.now() + Math.min(60, 2 ** attemptCount) * 60_000)
        : null;
    await this.prisma.notification.update({
      where: { id: notificationId },
      data: { status, sentAt: status === 'SENT' ? new Date() : null, nextRetryAt },
    });
    return true;
  }

  private async hasProviderConfig(businessId: string, type: string) {
    if (type === NotificationType.EMAIL) {
      return Boolean(
        await this.prisma.emailConfig.findUnique({
          where: { businessId },
          select: { businessId: true },
        }),
      );
    }
    if (type === NotificationType.SMS) {
      return Boolean(
        await this.prisma.sMSConfig.findUnique({
          where: { businessId },
          select: { businessId: true },
        }),
      );
    }
    return false;
  }

  private async sendEmail(
    businessId: string,
    to: string | null,
    name: string,
    subject: string,
    html: string,
  ) {
    if (!to) throw new BadRequestException('Recipient email is missing');
    const config = await this.prisma.emailConfig.findUnique({ where: { businessId } });
    if (!config) throw new BadRequestException('Configure an email provider before sending email');
    const secret = this.decrypt<EmailSecret>(config.config);
    if (config.provider === 'SMTP') {
      const transporter = nodemailer.createTransport({
        host: secret.smtpHost,
        port: secret.smtpPort,
        secure: secret.secure,
        auth: { user: secret.smtpUsername, pass: secret.smtpPassword },
        connectionTimeout: 20000,
        greetingTimeout: 20000,
        socketTimeout: 60000,
      });
      let timeout: NodeJS.Timeout | undefined;
      try {
        const sent = await Promise.race([
          transporter.sendMail({
            from: { name: config.fromName, address: config.fromEmail },
            to: { name, address: to },
            subject,
            html,
          }),
          new Promise<never>((_resolve, reject) => {
            timeout = setTimeout(() => {
              transporter.close();
              reject(new Error('Email provider delivery timed out'));
            }, 60000);
          }),
        ]);
        return sent.messageId;
      } finally {
        if (timeout) clearTimeout(timeout);
        transporter.close();
      }
    }
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to, name }] }],
        from: { email: config.fromEmail, name: config.fromName },
        subject,
        content: [{ type: 'text/html', value: html }],
      }),
      signal: AbortSignal.timeout(15000),
    });
    const responseText = await response.text();
    if (!response.ok)
      throw new Error(
        `SendGrid request failed (${response.status}): ${responseText.slice(0, 300)}`,
      );
    return response.headers.get('x-message-id') || undefined;
  }

  private async sendSms(
    businessId: string,
    to: string | null,
    body: string,
    idempotencyKey?: string,
  ) {
    if (!to) throw new BadRequestException('Recipient phone number is missing');
    const config = await this.prisma.sMSConfig.findUnique({ where: { businessId } });
    if (!config) throw new BadRequestException('Configure an SMS provider before sending SMS');
    const secret = this.decrypt<SmsSecret>(config.config);
    if (config.provider === 'TWILIO') {
      if (!secret.accountSid || !secret.apiKey)
        throw new ConflictException(
          'Twilio credentials are incomplete; save the provider settings again',
        );
      const auth = Buffer.from(`${secret.accountSid}:${secret.apiKey}`).toString('base64');
      const form = new URLSearchParams({ To: to, From: config.fromNumber, Body: body });
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${secret.accountSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form,
          signal: AbortSignal.timeout(15000),
        },
      );
      const data = (await response.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (!response.ok)
        throw new Error(
          `Twilio request failed (${response.status}): ${this.safeProviderMessage(data.message, [secret.accountSid, secret.apiKey])}`,
        );
      return data.sid;
    }
    if (config.provider === 'AFRICAS_TALKING') {
      if (!secret.username || !secret.apiKey)
        throw new ConflictException(
          "Africa's Talking credentials are incomplete; save the provider settings again",
        );
      const form = new URLSearchParams({ username: secret.username, to, message: body });
      if (config.fromNumber) form.set('from', config.fromNumber);
      const response = await fetch('https://api.africastalking.com/version1/messaging', {
        method: 'POST',
        headers: {
          apiKey: secret.apiKey || '',
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        SMSMessageData?: {
          Recipients?: Array<{ status?: string; messageId?: string; statusCode?: number }>;
        };
      };
      const recipient = data.SMSMessageData?.Recipients?.[0];
      if (!response.ok || (recipient?.statusCode !== undefined && recipient.statusCode !== 101))
        throw new Error(
          `Africa's Talking request failed (${response.status}): ${this.safeProviderMessage(recipient?.status, [secret.username, secret.apiKey])}`,
        );
      return recipient?.messageId;
    }

    if (config.provider === 'SASISMS') {
      if (!secret.apiKey)
        throw new ConflictException('SasiSMS API key is missing; save the provider settings again');
      const path = '/v1/messages';
      const headers: Record<string, string> = {
        Authorization: `Bearer ${secret.apiKey}`,
        'Content-Type': 'application/json',
      };
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
      let response: Response;
      try {
        response = await fetch(`https://sms.sasidigital.co.tz${path}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            to,
            message: body,
            ...(config.fromNumber ? { sender_id: config.fromNumber } : {}),
          }),
          signal: AbortSignal.timeout(15000),
        });
      } catch (error) {
        const timedOut =
          error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        throw new BadGatewayException(
          timedOut
            ? 'SasiSMS did not respond before the request timed out. Check provider status and try again later.'
            : 'Mizania could not connect to SasiSMS. Check backend outbound internet access and provider status.',
        );
      }
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        data?: { id?: string; status?: string };
        error?: { code?: string; message?: string };
      };
      if (!response.ok || data.success === false) {
        const code = data.error?.code || `http_${response.status}`;
        const providerMessage = this.safeProviderMessage(data.error?.message, [secret.apiKey], 240);
        const sourceAddressMismatch = /source_address filter mismatch/i.test(
          data.error?.message || '',
        );
        const reason: Record<string, string> = {
          unauthorized: 'The SasiSMS API key is invalid, revoked or not authorized.',
          insufficient_credits: 'The SasiSMS account does not have enough credits.',
          sender_id_not_allowed: 'The sender ID is not approved for this SasiSMS account.',
          validation_error:
            'SasiSMS rejected the recipient or message. Use a local number (07…) or international digits without + (255…).',
          send_failed: sourceAddressMismatch
            ? `SasiSMS rejected the sender: ${providerMessage || 'source_address filter mismatch'}. Wait for your Sender ID approval or ask SasiSMS support to allow the sender on this account, then save that approved sender ID here.`
            : providerMessage
              ? `SasiSMS could not submit the message: ${providerMessage}`
              : 'SasiSMS could not submit this message. Check the SasiSMS message log and account balance for the provider-side reason; this code is not explained in their public API reference.',
          rate_limit_exceeded: 'The SasiSMS request limit was reached. Wait before trying again.',
          service_unavailable: 'SasiSMS is temporarily unavailable. Try again later.',
        };
        throw new BadGatewayException(
          `SasiSMS rejected the message (${response.status}, ${code}): ${reason[code] || 'Check the API key, recipient format and account status in SasiSMS.'}`,
        );
      }
      return data.data?.id;
    }

    if (config.provider === 'DARSMS') {
      if (!secret.apiKey)
        throw new ConflictException('DARSMS API key is missing; save the provider settings again');
      const response = await fetch('https://dev.darsms.co.tz/api/v1/integrations/sms/send', {
        method: 'POST',
        headers: { 'X-API-Key': secret.apiKey || '', 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderId: config.fromNumber || 'DARSMS', to: [to], message: body }),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        data?: { messageIds?: string[]; batchId?: string };
      };
      if (!response.ok || data.success === false)
        throw new Error(
          `DARSMS request failed (${response.status}): ${this.safeProviderMessage(data.message, [secret.apiKey])}`,
        );
      return data.data?.messageIds?.[0] || data.data?.batchId;
    }

    if (config.provider === 'EHUB') {
      if (!secret.apiKey || !secret.apiSecret || !config.fromNumber)
        throw new ConflictException(
          'eHUB credentials or approved sender UUID are missing; save the provider settings again',
        );
      const path = '/api/v1/sms/send';
      const rawBody = JSON.stringify({ to, message: body, sender_id: config.fromNumber });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const payload = `${timestamp}\nPOST\n${path}\n${rawBody}`;
      const signature = createHmac('sha256', secret.apiSecret || '')
        .update(payload)
        .digest('hex');
      const response = await fetch(`https://sms.ehub.co.tz${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret.apiKey}`,
          'X-Timestamp': timestamp,
          'X-Signature': signature,
          'Content-Type': 'application/json',
        },
        body: rawBody,
        signal: AbortSignal.timeout(15000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        data?: { message_id?: string };
      };
      if (!response.ok || data.success === false)
        throw new Error(
          `eHUB SMS request failed (${response.status}): ${this.safeProviderMessage(data.message, [secret.apiKey, secret.apiSecret])}`,
        );
      return data.data?.message_id;
    }

    if (config.provider === 'SAKURA') {
      if (!secret.apiKey)
        throw new ConflictException(
          'Sakura SMS API key is missing; save the provider settings again',
        );
      const response = await fetch('https://sms.sakuragroup.co.tz/api/v1/sms/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to,
          message: body,
          ...(config.fromNumber ? { sender_id: config.fromNumber } : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        message_id?: string;
      };
      if (!response.ok || (data.status && data.status !== 'success' && data.status !== 'queued'))
        throw new Error(
          `Sakura SMS request failed (${response.status}): ${this.safeProviderMessage(data.message, [secret.apiKey])}`,
        );
      return data.message_id;
    }

    throw new BadRequestException(`Unsupported SMS provider: ${config.provider}`);
  }

  private encrypt(value: unknown) {
    const key = this.encryptionKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return [
      'v1',
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  private decrypt<T>(value: string): T {
    const [version, iv, tag, ciphertext] = value.split('.');
    if (version !== 'v1' || !iv || !tag || !ciphertext)
      throw new ConflictException('Stored provider configuration has an unsupported format');
    const keys = [this.encryptionKey()];
    if (process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS) {
      keys.push(this.encryptionKey(process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS));
    }
    for (const key of keys) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
        decipher.setAuthTag(Buffer.from(tag, 'base64url'));
        const plaintext = Buffer.concat([
          decipher.update(Buffer.from(ciphertext, 'base64url')),
          decipher.final(),
        ]).toString('utf8');
        return JSON.parse(plaintext) as T;
      } catch {
        // Try the previous key during a controlled secret rotation.
      }
    }
    throw new ConflictException('Provider configuration cannot be decrypted with the active keys');
  }

  private encryptionKey(secret = process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY) {
    if (!secret || secret.length < 32)
      throw new ConflictException(
        'Set NOTIFICATION_CONFIG_ENCRYPTION_KEY to at least 32 characters',
      );
    return createHash('sha256').update(secret).digest();
  }

  private safeProviderMessage(
    message: string | undefined,
    secrets: Array<string | undefined>,
    maxLength = 300,
  ) {
    let safeMessage = (message || 'provider rejected the message')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\bsk_(?:live|test)_[A-Za-z0-9_-]+\b/gi, '[redacted API key]');
    for (const secret of secrets) {
      if (secret && secret.length >= 4)
        safeMessage = safeMessage.split(secret).join('[redacted credential]');
    }
    return safeMessage.slice(0, maxLength);
  }

  private escapeHtml(value: string) {
    return value.replace(
      /[&<>"']/g,
      (character) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ||
        character,
    );
  }

  private mapUniqueError(error: unknown, message: string) {
    if ((error as Prisma.PrismaClientKnownRequestError)?.code === 'P2002')
      throw new ConflictException(message);
  }

  private safeError(error: unknown) {
    // Connection failures to several addresses (e.g. localhost on IPv4 and IPv6) surface as an
    // AggregateError whose own message is empty; use the inner errors or the error code instead
    // so the delivery log always explains the failure.
    const value = error as { message?: unknown; code?: unknown; errors?: unknown[] } | null;
    const message = typeof value?.message === 'string' ? value.message.trim() : '';
    if (message) return message;
    const inner = Array.isArray(value?.errors)
      ? [
          ...new Set(
            value.errors
              .map((item) => {
                const detail = item as { message?: unknown; code?: unknown };
                return String(detail?.message || detail?.code || '').trim();
              })
              .filter(Boolean),
          ),
        ].join('; ')
      : '';
    if (inner) return inner;
    if (typeof value?.code === 'string' && value.code)
      return `Provider connection failed (${value.code})`;
    return 'Notification provider failed';
  }

  private logError(error: unknown) {
    const message = this.safeError(error);
    this.logger.error(message);
    this.appLogger.error(`[NOTIFICATIONS] ${message}`);
  }
}
