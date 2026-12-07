/**
 * Shared helpers for local QA fixture scripts (phase22+). Idempotent: running a script twice
 * leaves the same roles, permissions, users and location access.
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

export const QA_BUSINESS_NAME = 'Genuine Liquor Store';

export type QaUserSpec = {
  email: string;
  firstName: string;
  lastName: string;
  /** Role name from `roles`, or null for a user with no role. */
  role: string | null;
  /** Built-in role to assign as-is (never modified), e.g. 'Admin', 'Manager', 'Salesperson'. */
  systemRole?: string;
  /** 'all' = every active location; otherwise location names. */
  locations: 'all' | string[];
};

export async function ensureQaFixtures(
  prisma: PrismaClient,
  options: {
    password: string;
    roles: Record<string, string[]>;
    users: QaUserSpec[];
    label: string;
  },
) {
  const business = await prisma.business.findUnique({ where: { name: QA_BUSINESS_NAME } });
  if (!business) throw new Error(`${QA_BUSINESS_NAME} not found; nothing created.`);
  const activeLocations = await prisma.location.findMany({
    where: { businessId: business.id, isActive: true },
    select: { id: true, name: true },
  });

  const roleIds: Record<string, string> = {};
  for (const [name, keys] of Object.entries(options.roles)) {
    const permissions = await prisma.permission.findMany({
      where: { businessId: business.id, key: { in: keys } },
      select: { id: true, key: true },
    });
    const missing = keys.filter((key) => !permissions.some((p) => p.key === key));
    if (missing.length) throw new Error(`Missing permissions: ${missing.join(', ')}`);
    const role =
      (await prisma.role.findFirst({ where: { businessId: business.id, name } })) ??
      (await prisma.role.create({
        data: { businessId: business.id, name, description: `${options.label} QA fixture` },
      }));
    await prisma.role.update({
      where: { id: role.id },
      data: { permissions: { set: permissions.map(({ id }) => ({ id })) } },
    });
    roleIds[name] = role.id;
  }

  const passwordHash = await bcrypt.hash(options.password, 10);
  for (const spec of options.users) {
    const user =
      (await prisma.user.findUnique({ where: { email: spec.email } })) ??
      (await prisma.user.create({
        data: {
          businessId: business.id,
          email: spec.email,
          passwordHash,
          firstName: spec.firstName,
          lastName: spec.lastName,
          isActive: true,
          isVerified: true,
        },
      }));
    if (spec.systemRole) {
      const systemRole = await prisma.role.findFirst({
        where: { businessId: business.id, name: spec.systemRole, isSystem: true },
      });
      if (!systemRole) throw new Error(`System role ${spec.systemRole} not found`);
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: systemRole.id } },
        create: { userId: user.id, roleId: systemRole.id },
        update: {},
      });
    }
    if (spec.role)
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: roleIds[spec.role] } },
        create: { userId: user.id, roleId: roleIds[spec.role] },
        update: {},
      });
    const wanted =
      spec.locations === 'all'
        ? activeLocations
        : activeLocations.filter((location) => spec.locations.includes(location.name));
    for (const location of wanted) {
      const access = await prisma.userLocationAccess.findFirst({
        where: { userId: user.id, locationId: location.id },
      });
      if (!access)
        await prisma.userLocationAccess.create({
          data: { businessId: business.id, userId: user.id, locationId: location.id },
        });
    }
  }
  return business;
}
