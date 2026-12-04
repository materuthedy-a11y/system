/**
 * Phase 13 QA fixtures (local only). Idempotent.
 *
 * Inside "Genuine Liquor Store" creates one role + user per notification-relevant permission
 * (password PH13test!2026, all @example.test): ph13.none, ph13.settings.view,
 * ph13.settings.edit, ph13.sales, ph13.sales.restricted (sales.view, Main Warehouse only),
 * ph13.payments, ph13.inventory, ph13.expenses, ph13.reports (reports.view + export). Everyone except the restricted user gets
 * every active location.
 *
 * Run: pnpm exec ts-node src/database/phase13-notification-fixtures.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BUSINESS_NAME = 'Genuine Liquor Store';
const PASSWORD = 'PH13test!2026';

const USERS: Array<{ slug: string; permissions: string[]; restricted?: boolean }> = [
  { slug: 'none', permissions: [] },
  { slug: 'settings.view', permissions: ['settings.view'] },
  { slug: 'settings.edit', permissions: ['settings.view', 'settings.edit'] },
  {
    slug: 'sales',
    permissions: ['sales.view', 'sales.create', 'products.view', 'customers.view'],
  },
  // Same event permission, but only Main Warehouse: must not see events of other locations.
  { slug: 'sales.restricted', permissions: ['sales.view'], restricted: true },
  { slug: 'payments', permissions: ['payments.view'] },
  { slug: 'inventory', permissions: ['inventory.view'] },
  { slug: 'expenses', permissions: ['expenses.view'] },
  { slug: 'reports', permissions: ['reports.view', 'reports.export'] },
  // Reporting: report viewer limited to Main Warehouse (business-wide finance must stay hidden).
  {
    slug: 'reports.restricted',
    permissions: ['reports.view', 'reports.export'],
    restricted: true,
  },
];

async function main() {
  const business = await prisma.business.findUnique({ where: { name: BUSINESS_NAME } });
  if (!business) throw new Error(`${BUSINESS_NAME} not found; nothing created.`);
  const location = await prisma.location.findFirst({
    where: { businessId: business.id, name: 'Main Warehouse', isActive: true },
    select: { id: true },
  });
  if (!location) throw new Error('Main Warehouse not found');
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const allLocations = await prisma.location.findMany({
    where: { businessId: business.id, isActive: true },
    select: { id: true },
  });

  for (const spec of USERS) {
    const permissions = await prisma.permission.findMany({
      where: { businessId: business.id, key: { in: spec.permissions } },
      select: { id: true, key: true },
    });
    const missing = spec.permissions.filter((key) => !permissions.some((p) => p.key === key));
    if (missing.length) throw new Error(`Missing permissions: ${missing.join(', ')}`);
    const roleName = `PH13 QA ${spec.slug}`;
    let role = await prisma.role.findFirst({ where: { businessId: business.id, name: roleName } });
    if (!role)
      role = await prisma.role.create({
        data: {
          businessId: business.id,
          name: roleName,
          description: `Phase 13 QA: ${spec.permissions.join(', ') || 'no finance permissions'}`,
          permissions: { connect: permissions.map(({ id }) => ({ id })) },
        },
      });
    else
      await prisma.role.update({
        where: { id: role.id },
        data: { permissions: { set: permissions.map(({ id }) => ({ id })) } },
      });
    const email = `ph13.${spec.slug}@example.test`;
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user)
      user = await prisma.user.create({
        data: {
          businessId: business.id,
          email,
          passwordHash,
          firstName: 'PH13',
          lastName: `QA ${spec.slug}`,
          isActive: true,
          isVerified: true,
          userRoles: { create: { roleId: role.id } },
        },
      });
    // Staff without UserLocationAccess rows have no locations at all, so the permission
    // users get every active location; only the restricted user is limited to Main Warehouse.
    const locationIds = spec.restricted ? [location.id] : allLocations.map((row) => row.id);
    for (const locationId of locationIds)
      await prisma.userLocationAccess.upsert({
        where: {
          businessId_userId_locationId: { businessId: business.id, userId: user.id, locationId },
        },
        create: { businessId: business.id, userId: user.id, locationId },
        update: {},
      });
    console.log(
      `user ${email} → ${spec.permissions.join(', ') || '(none)'}${spec.restricted ? ' [Main Warehouse only]' : ''}`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
