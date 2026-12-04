/**
 * Phase 11 QA fixtures (local only). Idempotent.
 *
 * Inside "Genuine Liquor Store" creates ph11.finance (all finance + sales/purchase permissions,
 * no location restriction — the API stand-in for an Owner) and one role + user per finance
 * permission so each
 * route can be tested with and without the permission it requires (password PH11test!2026):
 *   ph11.none            — no finance permissions
 *   ph11.view            — payments.view
 *   ph11.create          — payments.create
 *   ph11.reconcile       — payments.reconcile
 *   ph11.void            — payments.void
 *   ph11.settings.view   — settings.view
 *   ph11.settings.edit   — settings.edit
 *   ph11.reports         — reports.view
 *   ph11.expenses.pay    — expenses.pay
 *   ph11.restricted      — payments.view/create/reconcile/void, reports.view, expenses.view;
 *                          location access: Main Warehouse only
 * (all @example.test; permission users get every active location, restricted gets Main Warehouse)
 *
 * Payment methods: "PH11 QA Cash" (normal), "PH11 QA Ref Required" (requiresReference),
 * "PH11 QA Inactive" (inactive).
 *
 * Run: pnpm exec ts-node src/database/phase11-payments-fixtures.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BUSINESS_NAME = 'Genuine Liquor Store';
const PASSWORD = 'PH11test!2026';

const USERS: Array<{ slug: string; permissions: string[]; restricted?: boolean }> = [
  {
    slug: 'finance',
    permissions: [
      'payments.view',
      'payments.create',
      'payments.reconcile',
      'payments.void',
      'settings.view',
      'settings.edit',
      'reports.view',
      'expenses.view',
      'expenses.create',
      'expenses.edit',
      'expenses.approve',
      'expenses.pay',
      'sales.view',
      'sales.create',
      'sales.edit',
      'purchases.view',
      'purchases.create',
      'purchases.edit',
      'purchases.approve',
      'purchases.cancel',
      'sales.approve',
      'sales.cancel',
      'customers.view',
      'suppliers.view',
      'products.view',
      'inventory.view',
    ],
  },
  // Second person for approvals (creators cannot approve their own PO/expense).
  {
    slug: 'approver',
    permissions: [
      'purchases.view',
      'purchases.approve',
      'expenses.view',
      'expenses.approve',
      'sales.view',
      'sales.approve',
    ],
  },
  { slug: 'none', permissions: [] },
  { slug: 'view', permissions: ['payments.view'] },
  // Grants follow PERMISSION_DEPENDENCIES (otherwise sign-in repair strips them).
  { slug: 'create', permissions: ['payments.create', 'sales.view'] },
  { slug: 'reconcile', permissions: ['payments.view', 'payments.reconcile'] },
  { slug: 'void', permissions: ['payments.view', 'payments.void'] },
  { slug: 'settings.view', permissions: ['settings.view'] },
  { slug: 'settings.edit', permissions: ['settings.edit'] },
  { slug: 'reports', permissions: ['reports.view'] },
  { slug: 'expenses.pay', permissions: ['expenses.view', 'expenses.pay'] },
  {
    slug: 'restricted',
    permissions: [
      'payments.view',
      'payments.create',
      'payments.reconcile',
      'payments.void',
      'reports.view',
      'expenses.view',
    ],
    restricted: true,
  },
];

const METHODS = [
  { name: 'PH11 QA Cash', code: 'PH11_QA_CASH', requiresReference: false, isActive: true },
  { name: 'PH11 QA Ref Required', code: 'PH11_QA_REF', requiresReference: true, isActive: true },
  { name: 'PH11 QA Inactive', code: 'PH11_QA_INACTIVE', requiresReference: false, isActive: false },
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
    const roleName = `PH11 QA ${spec.slug}`;
    let role = await prisma.role.findFirst({ where: { businessId: business.id, name: roleName } });
    if (!role)
      role = await prisma.role.create({
        data: {
          businessId: business.id,
          name: roleName,
          description: `Phase 11 QA: ${spec.permissions.join(', ') || 'no finance permissions'}`,
          permissions: { connect: permissions.map(({ id }) => ({ id })) },
        },
      });
    else
      await prisma.role.update({
        where: { id: role.id },
        data: { permissions: { set: permissions.map(({ id }) => ({ id })) } },
      });
    const email = `ph11.${spec.slug}@example.test`;
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user)
      user = await prisma.user.create({
        data: {
          businessId: business.id,
          email,
          passwordHash,
          firstName: 'PH11',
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

  // Credit customer for invoice fixtures. Email stays empty so PAYMENT_RECEIVED never tries to
  // email anyone through Genuine's real SMTP account (the email path is tested on tenant B).
  const customer = await prisma.customer.upsert({
    where: { businessId_customerCode: { businessId: business.id, customerCode: 'PH11-QA-CUST' } },
    create: {
      businessId: business.id,
      customerCode: 'PH11-QA-CUST',
      name: 'PH11 QA Customer',
      email: '',
      phone: '',
      customerType: 'RETAIL',
      paymentTerms: 'NET-30',
      creditLimit: 1_000_000,
    },
    update: { creditLimit: 1_000_000, email: '', isActive: true },
  });
  console.log(`customer ${customer.name} (${customer.id}) credit limit ${customer.creditLimit}`);

  for (const method of METHODS) {
    const row = await prisma.paymentMethod.upsert({
      where: { businessId_name: { businessId: business.id, name: method.name } },
      create: { businessId: business.id, ...method, methodType: 'CUSTOM' },
      update: { requiresReference: method.requiresReference, isActive: method.isActive },
    });
    console.log(
      `method ${row.name} (${row.isActive ? 'active' : 'inactive'}${row.requiresReference ? ', reference required' : ''})`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
