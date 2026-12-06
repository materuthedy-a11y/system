/**
 * Phase 22 (Customers) QA fixtures — local only, idempotent.
 *
 * Inside "Genuine Liquor Store" creates:
 *  - role "PH22Q Customer Manager": customers.view/create/edit/delete + sales.view/create/approve
 *    + payments.view/create (so invoice/payment effects on balances can be tested)
 *  - role "PH22Q Customer Viewer": customers.view only
 *  - users ph22.manager / ph22.viewer / ph22.none @example.test (password PH22test!2026),
 *    all with access to Main Warehouse. ph22.none has no role.
 *
 * Run:     pnpm exec ts-node src/database/phase22-customer-fixtures.ts
 * Cleanup: pnpm exec ts-node src/database/phase22-customer-fixtures.ts --cleanup
 *          (removes PH22Q- customers without history, the PH22Q roles and ph22.* users)
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BUSINESS_NAME = 'Genuine Liquor Store';
const PASSWORD = 'PH22test!2026';
const ROLES = {
  'PH22Q Customer Manager': [
    'customers.view',
    'customers.create',
    'customers.edit',
    'customers.delete',
    'sales.view',
    'sales.create',
    'sales.approve',
    'payments.view',
    'payments.create',
  ],
  'PH22Q Customer Viewer': ['customers.view'],
} as const;
const USERS = [
  { email: 'ph22.manager@example.test', lastName: 'Manager', role: 'PH22Q Customer Manager' },
  { email: 'ph22.viewer@example.test', lastName: 'Viewer', role: 'PH22Q Customer Viewer' },
  { email: 'ph22.none@example.test', lastName: 'None', role: null },
] as const;

async function setup() {
  const business = await prisma.business.findUnique({ where: { name: BUSINESS_NAME } });
  if (!business) throw new Error(`${BUSINESS_NAME} not found; nothing created.`);
  const location = await prisma.location.findFirst({
    where: { businessId: business.id, name: 'Main Warehouse' },
  });
  if (!location) throw new Error('Main Warehouse not found.');

  const roleIds: Record<string, string> = {};
  for (const [name, keys] of Object.entries(ROLES)) {
    const permissions = await prisma.permission.findMany({
      where: { businessId: business.id, key: { in: [...keys] } },
      select: { id: true, key: true },
    });
    const missing = keys.filter((key) => !permissions.some((p) => p.key === key));
    if (missing.length) throw new Error(`Missing permissions: ${missing.join(', ')}`);
    const role =
      (await prisma.role.findFirst({ where: { businessId: business.id, name } })) ??
      (await prisma.role.create({
        data: { businessId: business.id, name, description: 'Phase 22 QA fixture' },
      }));
    await prisma.role.update({
      where: { id: role.id },
      data: { permissions: { set: permissions.map(({ id }) => ({ id })) } },
    });
    roleIds[name] = role.id;
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  for (const spec of USERS) {
    const user =
      (await prisma.user.findUnique({ where: { email: spec.email } })) ??
      (await prisma.user.create({
        data: {
          businessId: business.id,
          email: spec.email,
          passwordHash,
          firstName: 'PH22',
          lastName: spec.lastName,
          isActive: true,
          isVerified: true,
        },
      }));
    if (spec.role)
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: roleIds[spec.role] } },
        create: { userId: user.id, roleId: roleIds[spec.role] },
        update: {},
      });
    const access = await prisma.userLocationAccess.findFirst({
      where: { userId: user.id, locationId: location.id },
    });
    if (!access)
      await prisma.userLocationAccess.create({
        data: { businessId: business.id, userId: user.id, locationId: location.id },
      });
  }
  console.log('PH22 fixtures ready:', USERS.map((u) => u.email).join(', '));
}

async function cleanup() {
  const business = await prisma.business.findUnique({ where: { name: BUSINESS_NAME } });
  if (!business) return;
  const customers = await prisma.customer.findMany({
    where: {
      businessId: business.id,
      OR: [{ name: { startsWith: 'PH22Q' } }, { customerCode: { startsWith: 'PH22Q' } }],
    },
    select: { id: true, name: true, _count: { select: { salesInvoices: true, payments: true } } },
  });
  for (const customer of customers) {
    if (customer._count.salesInvoices || customer._count.payments) {
      console.log(`Kept ${customer.name}: it has sales/payment history.`);
      continue;
    }
    await prisma.customer.delete({ where: { id: customer.id } });
  }
  await prisma.user.deleteMany({ where: { email: { in: USERS.map((u) => u.email) } } });
  await prisma.role.deleteMany({
    where: { businessId: business.id, name: { in: Object.keys(ROLES) } },
  });
  console.log(`PH22 cleanup done (${customers.length} customers checked).`);
}

(process.argv.includes('--cleanup') ? cleanup() : setup())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
