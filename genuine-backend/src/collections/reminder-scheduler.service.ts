import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { CollectionsService } from './collections.service';
import { DebtCalculationService } from './debt-calculation.service';
import { ReminderChannel, ReminderStage } from './reminder-templates';

function localParts(timeZone: string, date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return { weekday: get('weekday'), hour: Number(get('hour')) % 24 };
}

@Injectable()
export class ReminderSchedulerService {
  private readonly logger = new Logger(ReminderSchedulerService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly collections: CollectionsService,
    private readonly debt: DebtCalculationService,
  ) {}

  @Cron('17 * * * *')
  async scan() {
    if (this.running) return;
    this.running = true;
    try {
      const schedules = await this.prisma.reminderSchedule.findMany({
        where: { enabled: true },
        include: { business: { select: { id: true, timezone: true, isActive: true } } },
      });
      for (const schedule of schedules) {
        try {
          await this.processBusiness(schedule.businessId, schedule);
        } catch (error) {
          this.logger.error(
            `Reminder scan failed for business ${schedule.businessId}: ${(error as Error).message}`,
          );
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async processBusiness(businessId: string, schedule: any) {
    const tz = schedule.business?.timezone || 'Africa/Dar_es_Salaam';
    if (!schedule.business?.isActive) return;
    const { weekday, hour } = localParts(tz);
    if (schedule.workingHoursOnly) {
      if (schedule.skipWeekends && (weekday === 'Sat' || weekday === 'Sun')) return;
      if (hour < schedule.workStartHour || hour >= schedule.workEndHour) return;
    }

    const debtors = await this.debt.customerDebts(businessId);
    if (!debtors.length) return;
    const prefs = await this.prisma.customerReminderPreference.findMany({ where: { businessId } });
    const prefByCustomer = new Map(prefs.map((p) => [p.customerId, p]));

    // Sent-log counts for caps, keyed by customer/invoice
    const logs = await this.prisma.reminderLog.findMany({
      where: { businessId, status: 'SENT' },
      select: { customerId: true, invoiceId: true, stage: true, sentAt: true, channel: true },
    });
    const sentByInvoice = new Map<string, typeof logs>();
    const sentByCustomer = new Map<string, typeof logs>();
    for (const log of logs) {
      if (log.invoiceId) {
        const arr = sentByInvoice.get(log.invoiceId) || [];
        arr.push(log);
        sentByInvoice.set(log.invoiceId, arr);
      }
      const arr = sentByCustomer.get(log.customerId) || [];
      arr.push(log);
      sentByCustomer.set(log.customerId, arr);
    }

    const intervalMs = (schedule.overdueIntervalDays || 7) * 86400000;
    const cooldownMs = (schedule.cooldownHours ?? 48) * 3600000;
    const now = Date.now();

    for (const debtor of debtors) {
      const pref = prefByCustomer.get(debtor.customer.id);
      if (pref?.optedOut) continue;
      const customerLogs = sentByCustomer.get(debtor.customer.id) || [];
      if (customerLogs.length >= (schedule.maxRemindersPerCustomer || 12)) continue;

      for (const inv of debtor.invoices) {
        if (inv.balance <= 0) continue;
        const stage = this.collections['stageFor'](inv, schedule) as ReminderStage | null;
        if (!stage) continue;

        const invoiceLogs = sentByInvoice.get(inv.invoiceId) || [];
        if (invoiceLogs.length >= (schedule.maxRemindersPerInvoice || 6)) continue;

        const lastSent = [...invoiceLogs, ...customerLogs]
          .map((l) => l.sentAt?.getTime() || 0)
          .reduce((a, b) => Math.max(a, b), 0);
        if (lastSent && now - lastSent < cooldownMs) continue;

        // OVERDUE stage cadence: only once per overdueIntervalDays per invoice
        if (stage === 'OVERDUE') {
          const lastOverdue = invoiceLogs
            .filter((l) => l.stage === 'OVERDUE')
            .map((l) => l.sentAt?.getTime() || 0)
            .reduce((a, b) => Math.max(a, b), 0);
          if (lastOverdue && now - lastOverdue < intervalMs) continue;
          if (!lastOverdue && inv.daysOverdue % (schedule.overdueIntervalDays || 7) !== 0) continue;
        }
        // LONG_OVERDUE: only once per interval too
        if (stage === 'LONG_OVERDUE') {
          const lastLong = invoiceLogs
            .filter((l) => l.stage === 'LONG_OVERDUE')
            .map((l) => l.sentAt?.getTime() || 0)
            .reduce((a, b) => Math.max(a, b), 0);
          if (lastLong && now - lastLong < intervalMs) continue;
        }

        const channel = this.pickChannel(debtor, pref, schedule);
        try {
          await this.collections.sendReminders(businessId, null, {
            items: [
              {
                customerId: debtor.customer.id,
                invoiceId: inv.invoiceId,
                channel,
                stage,
              },
            ],
          } as any);
        } catch (error) {
          this.logger.warn(
            `Auto reminder failed for invoice ${inv.invoiceId}: ${(error as Error).message}`,
          );
        }
      }
    }
  }

  private pickChannel(debtor: any, pref: any, schedule: any): ReminderChannel {
    const hasEmail = Boolean(debtor.customer.email?.includes('@'));
    const hasPhone = Boolean(debtor.customer.phone);
    if (pref?.preferredChannel === 'SMS' && hasPhone && schedule.smsEnabled !== false) return 'SMS';
    if (pref?.preferredChannel === 'EMAIL' && hasEmail && schedule.emailEnabled !== false)
      return 'EMAIL';
    if (hasEmail && schedule.emailEnabled !== false) return 'EMAIL';
    if (hasPhone && schedule.smsEnabled !== false) return 'SMS';
    return hasEmail ? 'EMAIL' : 'SMS';
  }
}
