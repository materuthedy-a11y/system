/**
 * Phase 26 (roles audit) QA users — local only, idempotent. Password: PH26test!2026.
 * One user per built-in role (the roles themselves are never modified):
 *  - ph26.admin   : Admin       (all locations)
 *  - ph26.manager : Manager     (Main Warehouse only)
 *  - ph26.sales   : Salesperson (Main Warehouse only)
 * Plus users with no role yet, for custom roles that the Admin creates through the API:
 *  - ph26.cashier, ph26.storekeeper, ph26.accountant, ph26.expviewer
 *
 * Run: pnpm exec ts-node src/database/phase26-role-qa-users.ts
 */
import { PrismaClient } from '@prisma/client';
import { ensureQaFixtures, QaUserSpec } from './qa-fixture-helpers';

const prisma = new PrismaClient();
const user = (
  name: string,
  systemRole: string | undefined,
  locations: QaUserSpec['locations'],
): QaUserSpec => ({
  email: `ph26.${name}@example.test`,
  firstName: 'PH26',
  lastName: name.charAt(0).toUpperCase() + name.slice(1),
  role: null,
  systemRole,
  locations,
});

ensureQaFixtures(prisma, {
  label: 'Phase 26',
  password: 'PH26test!2026',
  roles: {},
  users: [
    user('admin', 'Admin', 'all'),
    user('manager', 'Manager', ['Main Warehouse']),
    user('sales', 'Salesperson', ['Main Warehouse']),
    user('cashier', undefined, ['Main Warehouse']),
    user('storekeeper', undefined, ['Main Warehouse']),
    user('accountant', undefined, 'all'),
    user('expviewer', undefined, 'all'),
  ],
})
  .then(() => console.log('PH26 QA users ready'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
