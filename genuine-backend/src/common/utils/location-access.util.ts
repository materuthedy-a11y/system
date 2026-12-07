import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

/** Location visibility: owners/admins see all; staff see their explicit business memberships. */
export async function accessibleLocationIds(
  prisma: Pick<PrismaService, 'user'>,
  businessId: string,
  userId: string,
): Promise<string[] | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, businessId, isActive: true },
    select: {
      userRoles: { select: { role: { select: { name: true, isSystem: true } } } },
      locationAccesses: {
        where: { businessId, location: { isActive: true } },
        select: { locationId: true },
      },
    },
  });
  if (!user) throw new NotFoundException('User not found');
  if (user.userRoles.some(({ role }) => role.isSystem && ['Owner', 'Admin'].includes(role.name)))
    return null;
  const ids = user.locationAccesses.map(({ locationId }) => locationId);
  if (!ids.length)
    throw new ForbiddenException('Ask an administrator to assign you a business location');
  return ids;
}

/**
 * Owners/admins, and staff whose location access covers every active location. Business-wide
 * financial reports (Overview, Reports) are only for these users; branch staff see their branches.
 */
export async function hasBusinessWideAccess(
  prisma: Pick<PrismaService, 'user' | 'location'>,
  businessId: string,
  userId: string,
): Promise<boolean> {
  let ids: string[] | null;
  try {
    ids = await accessibleLocationIds(prisma, businessId, userId);
  } catch (error) {
    if (error instanceof ForbiddenException) return false; // no location assigned yet
    throw error;
  }
  if (ids === null) return true;
  const missing = await prisma.location.count({
    where: { businessId, isActive: true, id: { notIn: ids } },
  });
  return missing === 0;
}

export async function assertLocationAccess(
  prisma: Pick<PrismaService, 'user'>,
  businessId: string,
  userId: string,
  locationId: string,
) {
  const allowed = await accessibleLocationIds(prisma, businessId, userId);
  if (allowed && !allowed.includes(locationId))
    throw new ForbiddenException('You do not have access to this location');
}
