/**
 * Phase 12 QA fixtures (local only). Idempotent.
 *
 * Inside "Genuine Liquor Store" creates one role + user per expense permission
 * (password PH12test!2026, all @example.test): ph12.finance (all expense + payment
 * permissions), ph12.approver, ph12.none, ph12.view, ph12.create, ph12.edit, ph12.delete,
 * ph12.pay, ph12.settings.edit, and ph12.restricted (expense permissions, Main Warehouse only).
 * Everyone else gets every active location.
 *
 * Categories "PH12 QA No Budget", "PH12 QA Monthly" (1,000 MONTHLY), "PH12 QA Quarterly"
 * (5,000), "PH12 QA Yearly" (20,000) and "PH12 QA Zero" (0 MONTHLY).
 *
 * Run: pnpm exec ts-node src/database/phase12-expense-fixtures.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BUSINESS_NAME = 'Genuine Liquor Store';
const PASSWORD = 'PH12test!2026';

const USERS: Array<{ slug: string; permissions: string[]; restricted?: boolean }> = [
  {
    slug: 'finance',
    permissions: [
      'expenses.view',
      'expenses.create',
      'expenses.edit',
      'expenses.delete',
      'expenses.approve',
      'expenses.pay',
      'payments.view',
      'payments.create',
      'payments.void',
      'settings.view',
      'settings.edit',
      'reports.view',
    ],
  },
  // Second person for approvals (creators cannot approve their own expense).
  { slug: 'approver', permissions: ['expenses.view', 'expenses.approve'] },
  { slug: 'none', permissions: [] },
  { slug: 'view', permissions: ['expenses.view'] },
  { slug: 'create', permissions: ['expenses.create'] },
  { slug: 'edit', permissions: ['expenses.view', 'expenses.edit'] },
  { slug: 'delete', permissions: ['expenses.view', 'expenses.delete'] },
  { slug: 'pay', permissions: ['expenses.view', 'expenses.pay'] },
  { slug: 'settings.edit', permissions: ['settings.edit'] },
  {
    slug: 'restricted',
    permissions: [
      'expenses.view',
      'expenses.create',
      'expenses.edit',
      'expenses.delete',
      'expenses.approve',
      'expenses.pay',
    ],
    restricted: true,
  },
];

// Budget categories for boundary tests (budgets in TZS).
const CATEGORIES = [
  { name: 'PH12 QA No Budget', code: 'PH12_NO_BUDGET', budgetLimit: null, budgetPeriod: null },
  { name: 'PH12 QA Monthly', code: 'PH12_MONTHLY', budgetLimit: 1000, budgetPeriod: 'MONTHLY' },
  {
    name: 'PH12 QA Quarterly',
    code: 'PH12_QUARTERLY',
    budgetLimit: 5000,
    budgetPeriod: 'QUARTERLY',
  },
  { name: 'PH12 QA Yearly', code: 'PH12_YEARLY', budgetLimit: 20000, budgetPeriod: 'YEARLY' },
  { name: 'PH12 QA Zero', code: 'PH12_ZERO', budgetLimit: 0, budgetPeriod: 'MONTHLY' },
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
    const roleName = `PH12 QA ${spec.slug}`;
    let role = await prisma.role.findFirst({ where: { businessId: business.id, name: roleName } });
    if (!role)
      role = await prisma.role.create({
        data: {
          businessId: business.id,
          name: roleName,
          description: `Phase 12 QA: ${spec.permissions.join(', ') || 'no finance permissions'}`,
          permissions: { connect: permissions.map(({ id }) => ({ id })) },
        },
      });
    else
      await prisma.role.update({
        where: { id: role.id },
        data: { permissions: { set: permissions.map(({ id }) => ({ id })) } },
      });
    const email = `ph12.${spec.slug}@example.test`;
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user)
      user = await prisma.user.create({
        data: {
          businessId: business.id,
          email,
          passwordHash,
          firstName: 'PH12',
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

  for (const category of CATEGORIES) {
    const row = await prisma.expenseCategory.upsert({
      where: { businessId_code: { businessId: business.id, code: category.code } },
      create: { businessId: business.id, ...category, isActive: true },
      update: {
        budgetLimit: category.budgetLimit,
        budgetPeriod: category.budgetPeriod,
        isActive: true,
      },
    });
    console.log(`category ${row.name} budget ${row.budgetLimit ?? '-'} ${row.budgetPeriod ?? ''}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
