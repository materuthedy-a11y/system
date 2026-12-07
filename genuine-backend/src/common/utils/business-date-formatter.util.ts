import { PrismaService } from '../../database/prisma.service';
import { formatBusinessDateTime, formatBusinessDay } from './business-date-format.util';

/**
 * Date writers for files people read (CSV/PDF): the business time zone and saved date format,
 * loaded once per export instead of raw ISO timestamps.
 */
export async function businessDateFormatter(
  prisma: Pick<PrismaService, 'business'>,
  businessId: string,
) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { timezone: true, settings: { select: { dateFormat: true } } },
  });
  const timeZone = business?.timezone || 'Africa/Dar_es_Salaam';
  const dateFormat = business?.settings?.dateFormat || 'DD/MM/YYYY';
  return {
    day: (date?: Date | null) => (date ? formatBusinessDay(date, timeZone, dateFormat) : ''),
    dateTime: (date?: Date | null) =>
      date ? formatBusinessDateTime(date, timeZone, dateFormat, { alwaysTime: true }) : '',
  };
}
