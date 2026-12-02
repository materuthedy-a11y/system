import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/dto';
import {
  ACTIVE_PAYMENT_STATUSES,
  DebtCalculationService,
  DebtorInvoice,
} from './debt-calculation.service';
import {
  listReminderTemplates,
  renderReminderTemplate,
  ReminderChannel,
  ReminderLanguage,
  ReminderStage,
  ReminderVariables,
} from './reminder-templates';
import {
  DebtorQueryDto,
  OptOutDto,
  PaymentInstructionsDto,
  PreferenceDto,
  ReminderListQueryDto,
  ScheduleDto,
  SendReminderDto,
} from './dto/collections.dto';

export interface PaymentInstructions {
  mpesaPaybill?: string | null;
  mpesaTill?: string | null;
  tigoPesa?: string | null;
  airtelMoney?: string | null;
  halotelPesa?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  accountName?: string | null;
  customNote?: string | null;
}

const STAGES: ReminderStage[] = [
  'DUE_SOON',
  'DUE_DATE',
  'EARLY_OVERDUE',
  'OVERDUE',
  'LONG_OVERDUE',
];
const roundMoney = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const money = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

export function normalizeTzPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+')) {
    const d = digits.slice(1);
    return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
  }
  digits = digits.replace(/^0+/, '');
  if (digits.startsWith('255') && digits.length === 12) return `+${digits}`;
  if (digits.length === 9) return `+255${digits}`;
  if (digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

@Injectable()
export class CollectionsService {
  private readonly logger = new Logger(CollectionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly debt: DebtCalculationService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------- Debtors ----------

  async getDebtors(businessId: string, query: DebtorQueryDto) {
    const debtors = await this.debt.customerDebts(businessId);
    const prefs = await this.prisma.customerReminderPreference.findMany({
      where: { businessId, customerId: { in: debtors.map((d) => d.customer.id) } },
    });
    const prefByCustomer = new Map(prefs.map((p) => [p.customerId, p]));
    const debtorIds = debtors.map((d) => d.customer.id);
    const paymentStats = debtorIds.length
      ? await this.prisma.payment.groupBy({
          by: ['customerId'],
          where: {
            businessId,
            customerId: { in: debtorIds },
            status: { in: ACTIVE_PAYMENT_STATUSES },
          },
          _count: { _all: true },
        })
      : [];
    const paidCountByCustomer = new Map(paymentStats.map((p) => [p.customerId, p._count._all]));
    let rows = debtors.map((d) => {
      const pref = prefByCustomer.get(d.customer.id);
      const hasEmail = Boolean(d.customer.email?.includes('@'));
      const phone =
        normalizeTzPhone(d.customer.phone) || normalizeTzPhone(d.customer.secondaryPhone);
      const buckets = { current: 0, '30': 0, '60': 0, '90': 0, '120': 0 };
      let overdueCount = 0;
      for (const inv of d.invoices) {
        buckets[this.debt.agingBucket(inv.daysOverdue)] += inv.balance;
        if (inv.daysOverdue > 0) overdueCount += 1;
      }
      const optedOut = pref?.optedOut || false;
      const risk = this.riskFor({
        maxDaysOverdue: d.maxDaysOverdue,
        overdueCount,
        debt: d.debt,
        creditLimit: d.customer.creditLimit || 0,
        paidCount: paidCountByCustomer.get(d.customer.id) || 0,
        optedOut,
      });
      return {
        customerId: d.customer.id,
        name: d.customer.name,
        customerCode: d.customer.customerCode,
        phone: d.customer.phone,
        email: d.customer.email,
        creditLimit: d.customer.creditLimit || 0,
        debt: d.debt,
        openingBalance: d.openingBalance,
        invoiceDebt: d.invoiceDebt,
        invoiceCount: d.invoiceCount,
        maxDaysOverdue: d.maxDaysOverdue,
        oldestDueDate: d.oldestDueDate,
        buckets: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, roundMoney(v)])),
        contactable: Boolean(hasEmail || phone),
        preferredChannel: pref?.preferredChannel || (hasEmail ? 'EMAIL' : phone ? 'SMS' : null),
        preferredLanguage: pref?.preferredLanguage || 'sw',
        optedOut,
        riskScore: risk.score,
        riskLevel: risk.level,
      };
    });

    const search = query.search?.trim().toLowerCase();
    if (search)
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(search) || r.customerCode.toLowerCase().includes(search),
      );
    if (query.bucket)
      rows = rows.filter((r) => (r.buckets as Record<string, number>)[query.bucket!] > 0);
    if (query.contactable === 'contactable') rows = rows.filter((r) => r.contactable);
    if (query.contactable === 'opted_out') rows = rows.filter((r) => r.optedOut);

    const dir = query.sortOrder === 'asc' ? 1 : -1;
    const sortBy = query.sortBy || 'balance';
    rows.sort((a, b) => {
      if (sortBy === 'name') return dir * a.name.localeCompare(b.name);
      if (sortBy === 'daysOverdue') return dir * (a.maxDaysOverdue - b.maxDaysOverdue);
      if (sortBy === 'risk') return dir * (a.riskScore - b.riskScore);
      return query.sortOrder === 'asc' ? a.debt - b.debt : b.debt - a.debt;
    });

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 25));
    const total = rows.length;
    const data = rows.slice((page - 1) * limit, page * limit);

    const totals = rows.reduce(
      (acc, r) => {
        acc.totalDebt += r.debt;
        acc.overdueDebt += r.maxDaysOverdue > 0 ? r.debt : 0;
        acc.optedOut += r.optedOut ? 1 : 0;
        return acc;
      },
      { totalDebt: 0, overdueDebt: 0, optedOut: 0 },
    );
    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      summary: {
        debtorCount: rows.length,
        totalDebt: roundMoney(totals.totalDebt),
        overdueDebt: roundMoney(totals.overdueDebt),
        optedOutCount: totals.optedOut,
        highRiskCount: rows.filter((r) => r.riskLevel === 'HIGH' || r.riskLevel === 'CRITICAL')
          .length,
        currency: await this.businessCurrency(businessId),
      },
    };
  }

  async getAging(businessId: string) {
    const invoices = await this.debt.outstandingInvoices(businessId);
    const buckets = { current: 0, days30: 0, days60: 0, days90: 0, days120Plus: 0 };
    let count = 0;
    for (const inv of invoices) {
      if (inv.balance <= 0) continue;
      count++;
      const b = this.debt.agingBucket(inv.daysOverdue);
      const key =
        b === 'current'
          ? 'current'
          : b === '30'
            ? 'days30'
            : b === '60'
              ? 'days60'
              : b === '90'
                ? 'days90'
                : 'days120Plus';
      buckets[key] += inv.balance;
    }
    return {
      invoiceCount: count,
      total: roundMoney(Object.values(buckets).reduce((s, v) => s + v, 0)),
      buckets: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, roundMoney(v)])),
      currency: await this.businessCurrency(businessId),
    };
  }

  /** Heuristic debtor risk score (0-100) from overdue severity, breadth, credit utilization and payment history. */
  private riskFor(input: {
    maxDaysOverdue: number;
    overdueCount: number;
    debt: number;
    creditLimit: number;
    paidCount: number;
    optedOut: boolean;
  }): { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' } {
    const severity = Math.min(input.maxDaysOverdue / 3, 35);
    const breadth = Math.min(input.overdueCount * 8, 20);
    const utilization =
      input.creditLimit > 0
        ? Math.min(input.debt / input.creditLimit, 1) * 20
        : input.debt > 0
          ? 10
          : 0;
    const history = input.paidCount === 0 ? 15 : input.paidCount < 3 ? 8 : 0;
    const optOut = input.optedOut ? 5 : 0;
    const score = Math.min(100, Math.round(severity + breadth + utilization + history + optOut));
    const level = score >= 80 ? 'CRITICAL' : score >= 55 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW';
    return { score, level };
  }

  async getDebtorDetail(businessId: string, customerId: string) {
    const debtors = await this.debt.customerDebts(businessId);
    const debtor = debtors.find((d) => d.customer.id === customerId);
    if (!debtor) {
      const exists = await this.prisma.customer.findFirst({
        where: { id: customerId, businessId },
        select: { id: true },
      });
      if (!exists) throw new NotFoundException('Customer not found');
      return {
        customerId,
        name: '',
        debt: 0,
        invoiceCount: 0,
        invoices: [],
        preference: null,
        reminders: [],
      };
    }
    const [pref, reminders, paidAgg] = await Promise.all([
      this.prisma.customerReminderPreference.findUnique({
        where: { businessId_customerId: { businessId, customerId } },
      }),
      this.reminderHistory(businessId, { customerId, limit: 50 }),
      this.prisma.payment.aggregate({
        where: { businessId, customerId, status: { in: ACTIVE_PAYMENT_STATUSES } },
        _count: { _all: true },
      }),
    ]);
    const risk = this.riskFor({
      maxDaysOverdue: debtor.maxDaysOverdue,
      overdueCount: debtor.invoices.filter((i) => i.daysOverdue > 0).length,
      debt: debtor.debt,
      creditLimit: debtor.customer.creditLimit || 0,
      paidCount: paidAgg._count._all,
      optedOut: pref?.optedOut || false,
    });
    return {
      customerId: debtor.customer.id,
      name: debtor.customer.name,
      customerCode: debtor.customer.customerCode,
      creditLimit: debtor.customer.creditLimit || 0,
      riskScore: risk.score,
      riskLevel: risk.level,
      phone: debtor.customer.phone,
      email: debtor.customer.email,
      openingBalance: debtor.openingBalance,
      debt: debtor.debt,
      invoiceDebt: debtor.invoiceDebt,
      invoiceCount: debtor.invoiceCount,
      maxDaysOverdue: debtor.maxDaysOverdue,
      invoices: debtor.invoices.map((i) => this.invoiceDto(i)),
      preference: pref,
      reminders: reminders.data,
    };
  }

  // ---------- Recommendations ----------

  async getRecommendations(businessId: string) {
    const schedule = await this.getScheduleRow(businessId);
    const debtors = await this.debt.customerDebts(businessId);
    const prefs = await this.prisma.customerReminderPreference.findMany({
      where: { businessId },
    });
    const prefByCustomer = new Map(prefs.map((p) => [p.customerId, p]));
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { name: true, currency: true, phone: true, email: true },
    });
    const out: any[] = [];
    for (const d of debtors) {
      const pref = prefByCustomer.get(d.customer.id);
      for (const inv of d.invoices) {
        const stage = this.stageFor(inv, schedule);
        if (!stage) continue;
        const channel = this.pickChannel(d.customer, pref, schedule);
        const language = (pref?.preferredLanguage ||
          schedule?.defaultLanguage ||
          'sw') as ReminderLanguage;
        const vars = this.varsFor(d.customer.name, inv, business, language);
        const rendered = renderReminderTemplate(stage, channel, language, vars);
        const instr = await this.getPaymentInstructions(businessId);
        rendered.body = this.decorateWithPaymentInstructions(
          rendered.body,
          channel,
          instr,
          inv.invoiceNumber,
        );
        const blockers = this.blockersFor(d, inv, pref, schedule, channel);
        out.push({
          customerId: d.customer.id,
          customerName: d.customer.name,
          customerCode: d.customer.customerCode,
          phone: d.customer.phone,
          email: d.customer.email,
          invoiceId: inv.invoiceId,
          invoiceNumber: inv.invoiceNumber,
          balance: inv.balance,
          currency: business?.currency || 'TZS',
          dueDate: inv.dueDate || inv.issuedDate || inv.invoiceDate,
          daysOverdue: inv.daysOverdue,
          stage,
          channel,
          language,
          subject: rendered.subject,
          body: rendered.body,
          optedOut: pref?.optedOut || false,
          blockers,
          eligible: blockers.length === 0,
        });
      }
    }
    out.sort((a, b) => b.daysOverdue - a.daysOverdue || b.balance - a.balance);
    return { data: out, currency: business?.currency || 'TZS' };
  }

  // ---------- Sending ----------

  async sendReminders(businessId: string, userId: string, dto: SendReminderDto) {
    if (!dto.items?.length) throw new BadRequestException('At least one reminder item is required');
    if (dto.items.length > 50) throw new BadRequestException('Maximum 50 reminders per request');
    const results: any[] = [];
    for (const item of dto.items) {
      try {
        const log = await this.sendOne(businessId, userId, item, 'MANUAL', dto.force === true);
        results.push({
          customerId: item.customerId,
          invoiceId: item.invoiceId || null,
          ok: true,
          id: log.id,
          status: log.status,
        });
      } catch (error) {
        results.push({
          customerId: item.customerId,
          invoiceId: item.invoiceId || null,
          ok: false,
          error: error instanceof Error ? error.message : 'Send failed',
        });
      }
    }
    return {
      results,
      sent: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
    };
  }

  private async sendOne(
    businessId: string,
    userId: string | null,
    item: {
      customerId: string;
      invoiceId?: string;
      channel: 'EMAIL' | 'SMS';
      language?: string;
      stage?: string;
    },
    origin: 'MANUAL' | 'AUTOMATIC',
    force = false,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: item.customerId, businessId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    if (!customer.isActive || customer.status !== 'ACTIVE')
      throw new BadRequestException('Customer account is not active');

    const pref = await this.prisma.customerReminderPreference.findUnique({
      where: { businessId_customerId: { businessId, customerId: customer.id } },
    });
    if (pref?.optedOut && !force)
      throw new ConflictException('Customer has opted out of reminders');

    const channel = item.channel;
    if (channel === 'EMAIL' && pref?.emailEnabled === false && !force)
      throw new ConflictException('Customer disabled email reminders');
    if (channel === 'SMS' && pref?.smsEnabled === false && !force)
      throw new ConflictException('Customer disabled SMS reminders');

    const schedule = await this.getScheduleRow(businessId);
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { name: true, currency: true, phone: true, email: true },
    });

    let invoice: DebtorInvoice | null = null;
    let debt: number;
    let stage: ReminderStage;
    let vars: ReminderVariables;

    if (item.invoiceId) {
      const all = await this.debt.outstandingInvoices(businessId);
      invoice =
        all.find((i) => i.invoiceId === item.invoiceId && i.customerId === customer.id) || null;
      if (!invoice) throw new BadRequestException('Invoice not found or has no balance due');
      if (invoice.balance <= 0) throw new BadRequestException('Invoice has no balance due');
      debt = invoice.balance;
      stage = (
        STAGES.includes(item.stage as ReminderStage) ? item.stage : this.stageFor(invoice, schedule)
      ) as ReminderStage;
      if (!stage) stage = invoice.daysOverdue > 0 ? 'EARLY_OVERDUE' : 'DUE_DATE';
      vars = this.varsFor(
        customer.name,
        invoice,
        business,
        (item.language ||
          pref?.preferredLanguage ||
          schedule?.defaultLanguage ||
          'sw') as ReminderLanguage,
      );
    } else {
      const debtor = (await this.debt.customerDebts(businessId)).find(
        (d) => d.customer.id === customer.id,
      );
      if (!debtor || debtor.debt <= 0)
        throw new BadRequestException('Customer has no outstanding debt');
      debt = debtor.debt;
      const open = debtor.invoices;
      const maxOverdue = open.reduce((m, i) => Math.max(m, i.daysOverdue), 0);
      const minDue = open.reduce<Date | null>((acc, i) => {
        const d = i.dueDate || i.issuedDate || i.invoiceDate;
        return !acc || d < acc ? d : acc;
      }, null);
      const pseudo: DebtorInvoice = {
        customerId: customer.id,
        invoiceId: '',
        invoiceNumber: '',
        totalAmount: debt,
        totalPaid: 0,
        returned: 0,
        refunded: 0,
        balance: debt,
        status: 'OPEN',
        dueDate: minDue,
        issuedDate: null,
        invoiceDate: minDue || new Date(),
        daysUntilDue: 0,
        daysOverdue: maxOverdue,
      };
      stage = (
        STAGES.includes(item.stage as ReminderStage) ? item.stage : this.stageFor(pseudo, schedule)
      ) as ReminderStage;
      if (!stage) stage = maxOverdue > 0 ? 'EARLY_OVERDUE' : 'DUE_DATE';
      vars = this.varsFor(
        customer.name,
        null,
        business,
        (item.language ||
          pref?.preferredLanguage ||
          schedule?.defaultLanguage ||
          'sw') as ReminderLanguage,
        {
          invoiceCount: open.length,
          totalBalance: money(debt),
          balanceOverride: money(debt),
          oldestDueDate: minDue,
        },
      );
    }

    // Cooldown / duplicate guard (skipped for force or when cooldownHours <= 0)
    const cooldownHours = schedule?.cooldownHours ?? 48;
    if (!force && cooldownHours > 0) {
      const since = new Date(Date.now() - cooldownHours * 3600_000);
      const recent = await this.prisma.reminderLog.findFirst({
        where: {
          businessId,
          customerId: customer.id,
          ...(item.invoiceId ? { invoiceId: item.invoiceId } : {}),
          status: 'SENT',
          sentAt: { gte: since },
        },
        select: { id: true },
      });
      if (recent)
        throw new ConflictException(
          `A reminder was already sent within the last ${cooldownHours}h`,
        );
    }

    const language = (item.language ||
      pref?.preferredLanguage ||
      schedule?.defaultLanguage ||
      'sw') as ReminderLanguage;
    const rendered = renderReminderTemplate(stage, channel, language, vars);
    const payInstr = await this.getPaymentInstructions(businessId);
    const reference = invoice?.invoiceNumber || customer.customerCode || customer.name;
    rendered.body = this.decorateWithPaymentInstructions(
      rendered.body,
      channel,
      payInstr,
      reference,
    );

    const recipient =
      channel === 'EMAIL'
        ? { email: customer.email, name: customer.name }
        : {
            phoneNumber:
              normalizeTzPhone(customer.phone) || normalizeTzPhone(customer.secondaryPhone),
            name: customer.name,
          };
    if (channel === 'EMAIL' && !recipient.email?.includes('@'))
      throw new BadRequestException('Customer has no valid email address');
    if (channel === 'SMS' && !recipient.phoneNumber)
      throw new BadRequestException('Customer has no valid phone number');

    const idempotencyKey = `REMINDER:${randomUUID()}`;
    const notification = await this.notifications.createNotification(businessId, {
      type: channel === 'EMAIL' ? NotificationType.EMAIL : NotificationType.SMS,
      eventType: 'COLLECTION_REMINDER' as any,
      subject: rendered.subject || `Payment reminder — ${customer.name}`,
      body: rendered.body,
      recipients: [recipient as any],
      referenceId: item.invoiceId || customer.id,
      referenceType: item.invoiceId ? 'SalesInvoice' : 'Customer',
      idempotencyKey,
    });

    const log = await this.prisma.reminderLog.create({
      data: {
        businessId,
        customerId: customer.id,
        invoiceId: item.invoiceId || null,
        stage,
        channel,
        status: 'SENT',
        origin,
        templateKey: `${stage.toLowerCase()}.${channel.toLowerCase()}`,
        language,
        body: rendered.body,
        variables: vars as unknown as Prisma.InputJsonValue,
        scheduledAt: new Date(),
        sentAt: new Date(),
        notificationId: notification.id,
        balanceAtSend: debt,
        daysOverdue: vars.daysOverdue,
        sentByUserId: userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId: userId || undefined,
        action: 'CREATE',
        entityType: 'ReminderLog',
        entityId: log.id,
        description: `${origin === 'MANUAL' ? 'Manual' : 'Automatic'} ${channel} reminder (${stage}) sent to customer ${customer.id}${item.invoiceId ? ` for invoice ${item.invoiceId}` : ''}`,
        afterData: JSON.stringify({
          channel,
          stage,
          balance: debt,
          notificationId: notification.id,
        }),
      },
    });

    const actorId = userId || (await this.systemUserId(businessId));
    if (actorId) {
      await this.prisma.customerActivity.create({
        data: {
          businessId,
          customerId: customer.id,
          userId: actorId,
          type: 'NOTE',
          description: `Payment reminder sent via ${channel} (${stage})${item.invoiceId ? '' : ' — account summary'}`,
          reference: log.id,
        },
      });
    }

    return log;
  }

  // ---------- History ----------

  async reminderHistory(businessId: string, query: ReminderListQueryDto) {
    const where: Prisma.ReminderLogWhereInput = {
      businessId,
      ...(query.customerId && { customerId: query.customerId }),
      ...(query.invoiceId && { invoiceId: query.invoiceId }),
      ...(query.channel && { channel: query.channel }),
      ...(query.status && { status: query.status }),
    };
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 25));
    const [data, total] = await Promise.all([
      this.prisma.reminderLog.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, customerCode: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
          sentByUser: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.reminderLog.count({ where }),
    ]);
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async cancelReminder(businessId: string, id: string) {
    const log = await this.prisma.reminderLog.findFirst({ where: { id, businessId } });
    if (!log) throw new NotFoundException('Reminder not found');
    if (log.status !== 'SCHEDULED')
      throw new ConflictException('Only scheduled reminders can be cancelled');
    return this.prisma.reminderLog.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  // ---------- Preferences / opt-out ----------

  async setOptOut(businessId: string, customerId: string, userId: string, dto: OptOutDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const pref = await this.prisma.customerReminderPreference.upsert({
      where: { businessId_customerId: { businessId, customerId } },
      create: {
        businessId,
        customerId,
        optedOut: true,
        optedOutAt: new Date(),
        optOutReason: dto.reason || null,
      },
      update: { optedOut: true, optedOutAt: new Date(), optOutReason: dto.reason || null },
    });
    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId,
        action: 'UPDATE',
        entityType: 'CustomerReminderPreference',
        entityId: pref.id,
        description: `Customer ${customerId} opted out of reminders`,
      },
    });
    return pref;
  }

  async clearOptOut(businessId: string, customerId: string, userId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const pref = await this.prisma.customerReminderPreference.upsert({
      where: { businessId_customerId: { businessId, customerId } },
      create: { businessId, customerId, optedOut: false },
      update: { optedOut: false, optedOutAt: null, optOutReason: null },
    });
    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId,
        action: 'UPDATE',
        entityType: 'CustomerReminderPreference',
        entityId: pref.id,
        description: `Customer ${customerId} opted back into reminders`,
      },
    });
    return pref;
  }

  async updatePreference(businessId: string, customerId: string, dto: PreferenceDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return this.prisma.customerReminderPreference.upsert({
      where: { businessId_customerId: { businessId, customerId } },
      create: {
        businessId,
        customerId,
        ...(dto.emailEnabled !== undefined && { emailEnabled: dto.emailEnabled }),
        ...(dto.smsEnabled !== undefined && { smsEnabled: dto.smsEnabled }),
        ...(dto.preferredChannel && { preferredChannel: dto.preferredChannel }),
        ...(dto.preferredLanguage && { preferredLanguage: dto.preferredLanguage }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
      update: {
        ...(dto.emailEnabled !== undefined && { emailEnabled: dto.emailEnabled }),
        ...(dto.smsEnabled !== undefined && { smsEnabled: dto.smsEnabled }),
        ...(dto.preferredChannel && { preferredChannel: dto.preferredChannel }),
        ...(dto.preferredLanguage && { preferredLanguage: dto.preferredLanguage }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
  }

  // ---------- Schedule ----------

  async getSchedule(businessId: string) {
    const row = await this.getScheduleRow(businessId);
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    return {
      ...(row || {
        enabled: false,
        dueSoonDays: 3,
        earlyOverdueDays: 7,
        longOverdueDays: 30,
        overdueIntervalDays: 7,
        maxRemindersPerInvoice: 6,
        maxRemindersPerCustomer: 12,
        cooldownHours: 48,
        workingHoursOnly: true,
        workStartHour: 8,
        workEndHour: 18,
        skipWeekends: true,
        emailEnabled: true,
        smsEnabled: true,
        defaultLanguage: 'sw',
      }),
      timezone: business?.timezone || 'Africa/Dar_es_Salaam',
      configured: Boolean(row),
    };
  }

  async updateSchedule(businessId: string, userId: string, dto: ScheduleDto) {
    if (
      dto.workStartHour !== undefined &&
      dto.workEndHour !== undefined &&
      dto.workStartHour >= dto.workEndHour
    )
      throw new BadRequestException('workStartHour must be before workEndHour');
    const data = { ...dto } as any;
    delete data.timezone;
    const row = await this.prisma.reminderSchedule.upsert({
      where: { businessId },
      create: { businessId, ...data },
      update: data,
    });
    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId,
        action: row ? 'UPDATE' : 'CREATE',
        entityType: 'ReminderSchedule',
        entityId: row.id,
        description: 'Reminder schedule configuration updated',
        afterData: JSON.stringify(data),
      },
    });
    return this.getSchedule(businessId);
  }

  async getScheduleRow(businessId: string) {
    return this.prisma.reminderSchedule.findUnique({ where: { businessId } });
  }

  // ---------- Templates ----------

  listTemplates() {
    return { data: listReminderTemplates() };
  }

  // ---------- Payment matching ----------

  /** Find open invoices/customers matching an incoming payment reference (M-Pesa code, invoice no, customer code/name, phone). */
  async matchPaymentReference(businessId: string, query: string) {
    const q = query.trim();
    if (q.length < 2) return { data: [] };
    const digits = q.replace(/\D/g, '');
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        businessId,
        status: { notIn: ['DRAFT', 'CANCELLED', 'PAID'] },
        OR: [
          { invoiceNumber: { contains: q, mode: 'insensitive' } },
          ...(digits.length >= 4
            ? [
                { customer: { phone: { contains: digits.slice(-9) } } },
                { customer: { secondaryPhone: { contains: digits.slice(-9) } } },
              ]
            : []),
          { customer: { customerCode: { contains: q, mode: 'insensitive' } } },
          { customer: { name: { contains: q, mode: 'insensitive' } } },
        ],
      },
      include: {
        customer: { select: { id: true, name: true, customerCode: true, phone: true } },
      },
      orderBy: { invoiceDate: 'desc' },
      take: 15,
    });
    const withBalances = await Promise.all(
      invoices.map(async (inv) => {
        const calc = await this.debt.invoiceBalance(this.prisma, businessId, inv.id);
        return {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          customerId: inv.customer.id,
          customerName: inv.customer.name,
          customerCode: inv.customer.customerCode,
          phone: inv.customer.phone,
          balance: calc?.balance ?? inv.balance ?? 0,
          status: inv.status,
          dueDate: inv.dueDate,
          invoiceDate: inv.invoiceDate,
        };
      }),
    );
    return {
      data: withBalances
        .filter((i) => i.balance > 0)
        .sort((a, b) => b.invoiceDate.getTime() - a.invoiceDate.getTime())
        .slice(0, 10),
    };
  }

  // ---------- Payment instructions ----------

  async getPaymentInstructions(businessId: string): Promise<PaymentInstructions | null> {
    const row = await this.prisma.businessSettings.findUnique({
      where: { businessId },
      select: { paymentInstructions: true },
    });
    const raw = row?.paymentInstructions as PaymentInstructions | null;
    if (!raw || typeof raw !== 'object') return null;
    const clean = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => typeof v === 'string' && v.trim()),
    ) as PaymentInstructions;
    return Object.keys(clean).length ? clean : null;
  }

  async updatePaymentInstructions(businessId: string, userId: string, dto: PaymentInstructionsDto) {
    const clean = Object.fromEntries(
      Object.entries(dto).filter(([, v]) => typeof v === 'string' && v.trim()),
    );
    const row = await this.prisma.businessSettings.upsert({
      where: { businessId },
      create: { businessId, paymentInstructions: clean as Prisma.InputJsonValue },
      update: { paymentInstructions: clean as Prisma.InputJsonValue },
    });
    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId,
        action: 'UPDATE',
        entityType: 'BusinessSettings',
        entityId: row.id,
        description: 'Payment instructions for reminders updated',
        afterData: JSON.stringify(clean),
      },
    });
    return clean;
  }

  private paymentLines(instr: PaymentInstructions, reference: string): string[] {
    const lines: string[] = [];
    if (instr.mpesaPaybill)
      lines.push(
        `M-Pesa Paybill ${instr.mpesaPaybill}${instr.accountName ? `, Account name: ${instr.accountName}` : ''}, Account: ${reference}`,
      );
    if (instr.mpesaTill) lines.push(`M-Pesa Till ${instr.mpesaTill}`);
    if (instr.tigoPesa) lines.push(`Tigo Pesa ${instr.tigoPesa}`);
    if (instr.airtelMoney) lines.push(`Airtel Money ${instr.airtelMoney}`);
    if (instr.halotelPesa) lines.push(`Halotel Pesa ${instr.halotelPesa}`);
    if (instr.bankName && instr.bankAccount)
      lines.push(
        `${instr.bankName} — A/C ${instr.bankAccount}${instr.accountName ? ` (${instr.accountName})` : ''}`,
      );
    if (instr.customNote) lines.push(instr.customNote);
    return lines;
  }

  private decorateWithPaymentInstructions(
    body: string,
    channel: ReminderChannel,
    instr: PaymentInstructions | null,
    reference: string,
  ): string {
    if (!instr) return body;
    const lines = this.paymentLines(instr, reference);
    if (!lines.length) return body;
    if (channel === 'EMAIL')
      return `${body}<p><strong>Jinsi ya kulipa / How to pay:</strong><br>${lines.join('<br>')}</p>`;
    const short = lines.slice(0, 2).join('; ');
    return `${body} Lipa: ${short}`.slice(0, 1500);
  }

  // ---------- Internals ----------

  stageFor(
    inv: {
      dueDate: Date | null;
      issuedDate: Date | null;
      invoiceDate: Date;
      daysOverdue: number;
      daysUntilDue: number;
    },
    schedule: any,
  ): ReminderStage | null {
    const s = schedule || {};
    const dueSoonDays = s.dueSoonDays ?? 3;
    const earlyDays = s.earlyOverdueDays ?? 7;
    const longDays = s.longOverdueDays ?? 30;
    const daysUntil = inv.daysUntilDue;
    if (daysUntil > 0) return daysUntil <= dueSoonDays ? 'DUE_SOON' : null;
    if (inv.daysOverdue === 0) return 'DUE_DATE';
    if (inv.daysOverdue <= earlyDays) return 'EARLY_OVERDUE';
    if (inv.daysOverdue >= longDays) return 'LONG_OVERDUE';
    return 'OVERDUE';
  }

  private pickChannel(customer: any, pref: any, schedule: any): ReminderChannel {
    const hasEmail = Boolean(customer.email?.includes('@'));
    const hasPhone = Boolean(
      normalizeTzPhone(customer.phone) || normalizeTzPhone(customer.secondaryPhone),
    );
    if (pref?.preferredChannel === 'SMS' && hasPhone && (schedule?.smsEnabled ?? true))
      return 'SMS';
    if (pref?.preferredChannel === 'EMAIL' && hasEmail && (schedule?.emailEnabled ?? true))
      return 'EMAIL';
    if (hasEmail && (schedule?.emailEnabled ?? true)) return 'EMAIL';
    if (hasPhone && (schedule?.smsEnabled ?? true)) return 'SMS';
    return hasEmail ? 'EMAIL' : 'SMS';
  }

  private blockersFor(
    d: any,
    inv: DebtorInvoice,
    pref: any,
    schedule: any,
    channel: ReminderChannel,
  ): string[] {
    const blockers: string[] = [];
    if (pref?.optedOut) blockers.push('Customer opted out of reminders');
    const hasEmail = Boolean(d.customer.email?.includes('@'));
    const hasPhone = Boolean(
      normalizeTzPhone(d.customer.phone) || normalizeTzPhone(d.customer.secondaryPhone),
    );
    if (channel === 'EMAIL' && !hasEmail) blockers.push('No valid email address');
    if (channel === 'SMS' && !hasPhone) blockers.push('No valid phone number');
    if (channel === 'EMAIL' && pref?.emailEnabled === false)
      blockers.push('Email reminders disabled for customer');
    if (channel === 'SMS' && pref?.smsEnabled === false)
      blockers.push('SMS reminders disabled for customer');
    if (schedule?.emailEnabled === false && channel === 'EMAIL')
      blockers.push('Email channel disabled for business');
    if (schedule?.smsEnabled === false && channel === 'SMS')
      blockers.push('SMS channel disabled for business');
    return blockers;
  }

  private varsFor(
    customerName: string,
    inv: DebtorInvoice | null,
    business: any,
    language: ReminderLanguage,
    extra?: {
      invoiceCount?: number;
      totalBalance?: string;
      balanceOverride?: string;
      oldestDueDate?: Date | null;
    },
  ): ReminderVariables {
    const fmtDate = (d?: Date | null) =>
      d
        ? new Intl.DateTimeFormat(language === 'sw' ? 'sw-TZ' : 'en-GB', {
            dateStyle: 'medium',
            timeZone: 'Africa/Dar_es_Salaam',
          }).format(d)
        : '';
    return {
      customerName,
      businessName: business?.name || '',
      invoiceNumber: inv?.invoiceNumber,
      invoiceCount: extra?.invoiceCount,
      balance: extra?.balanceOverride ?? money(inv?.balance ?? 0),
      totalBalance: extra?.totalBalance,
      currency: business?.currency || 'TZS',
      dueDate: fmtDate(
        inv ? inv.dueDate || inv.issuedDate || inv.invoiceDate : extra?.oldestDueDate,
      ),
      daysOverdue: inv?.daysOverdue ?? 0,
      businessPhone: business?.phone || undefined,
      businessEmail: business?.email || undefined,
    };
  }

  private invoiceDto(i: DebtorInvoice) {
    return {
      invoiceId: i.invoiceId,
      invoiceNumber: i.invoiceNumber,
      balance: i.balance,
      totalAmount: i.totalAmount,
      totalPaid: i.totalPaid,
      returned: i.returned,
      refunded: i.refunded,
      status: i.status,
      dueDate: i.dueDate,
      daysOverdue: i.daysOverdue,
      daysUntilDue: i.daysUntilDue,
      stage: this.stageFor(i, null),
      bucket: this.debt.agingBucket(i.daysOverdue),
    };
  }

  private async businessCurrency(businessId: string) {
    const b = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { currency: true },
    });
    return b?.currency || 'TZS';
  }

  private async systemUserId(businessId: string) {
    const u = await this.prisma.user.findFirst({
      where: { businessId, isActive: true },
      select: { id: true },
    });
    return u?.id || '';
  }
}
