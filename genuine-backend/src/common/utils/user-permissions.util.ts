import { PrismaService } from '../../database/prisma.service';

type PermissionReader = Pick<PrismaService, 'user'>;

/**
 * Every permission key a user holds through roles and direct grants; null when the user is not a
 * member of the business (or, with activeOnly, not an active member).
 */
export async function userPermissionKeys(
  prisma: PermissionReader,
  businessId: string,
  userId: string,
  { activeOnly = true } = {},
): Promise<Set<string> | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, businessId, ...(activeOnly ? { isActive: true } : {}) },
    include: {
      userRoles: { include: { role: { include: { permissions: { select: { key: true } } } } } },
      permissions: { select: { key: true } },
    },
  });
  if (!user) return null;
  return new Set([
    ...user.userRoles.flatMap(({ role }) => role.permissions.map(({ key }) => key)),
    ...user.permissions.map(({ key }) => key),
  ]);
}
