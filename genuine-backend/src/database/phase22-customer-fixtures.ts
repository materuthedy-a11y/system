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
import { ensureQaFixtures } from './qa-fixture-helpers';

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
  await ensureQaFixtures(prisma, {
    label: 'Phase 22',
    password: PASSWORD,
    roles: Object.fromEntries(Object.entries(ROLES).map(([name, keys]) => [name, [...keys]])),
    users: USERS.map((user) => ({
      email: user.email,
      firstName: 'PH22',
      lastName: user.lastName,
      role: user.role,
      locations: ['Main Warehouse'],
    })),
  });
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
