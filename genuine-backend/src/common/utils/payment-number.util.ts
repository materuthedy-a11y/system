import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { normalizeDocumentPrefix } from './document-number.util';

/** Year+month (YYYYMM) of an instant in the business time zone, not UTC. */
export function businessYearMonth(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)?.value || '00';
  return `${part('year')}${part('month')}`;
}

/**
 * Next payment number for any entry point (payments register, sales invoice payment,
 * refund, purchase order payment): `<receiptPrefix|PAY>-YYYYMM-00001`, where YYYYMM is the
 * payment date's month in the business time zone. One advisory lock per business+prefix is
 * shared by every caller so concurrent payments from different screens cannot take the same
 * number. Must run inside the transaction that creates the payment.
 */
export async function nextPaymentNumber(
  tx: Prisma.TransactionClient,
  businessId: string,
  date: Date,
): Promise<string> {
  const [settings, business] = await Promise.all([
    tx.businessSettings.findUnique({ where: { businessId }, select: { receiptPrefix: true } }),
    tx.business.findUnique({ where: { id: businessId }, select: { timezone: true } }),
  ]);
  const month = businessYearMonth(date, business?.timezone || 'Africa/Dar_es_Salaam');
  const prefix = `${normalizeDocumentPrefix(settings?.receiptPrefix, 'PAY')}-${month}-`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-number:${businessId}:${prefix}`}, 0)) IS NULL AS locked`;
  // Custom numbers may share the prefix; only purely numeric suffixes take part in the sequence.
  const rows = await tx.payment.findMany({
    where: { businessId, paymentNumber: { startsWith: prefix } },
    select: { paymentNumber: true },
  });
  const highest = rows.reduce((max, row) => {
    const suffix = row.paymentNumber.slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  const sequence = highest + 1;
  if (sequence > 99999)
    throw new ConflictException('Payment number sequence exhausted for this month');
  return `${prefix}${String(sequence).padStart(5, '0')}`;
}
