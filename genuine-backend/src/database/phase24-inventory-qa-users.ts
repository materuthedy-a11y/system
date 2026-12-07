/**
 * Phase 24 (Inventory) QA users — local only, idempotent. Password: PH24test!2026.
 *  - ph24.manager  : inventory.view/adjust/transfer, every location (creates documents)
 *  - ph24.approver : inventory.view/adjust/transfer, every location (approves others' work)
 *  - ph24.viewer   : inventory.view only, every location
 *  - ph24.branch   : inventory.view/adjust/transfer, Main Warehouse only
 *  - ph24.none     : no role
 *
 * Run: pnpm exec ts-node src/database/phase24-inventory-qa-users.ts
 */
import { PrismaClient } from '@prisma/client';
import { ensureQaFixtures } from './qa-fixture-helpers';

const prisma = new PrismaClient();
const FULL = ['inventory.view', 'inventory.adjust', 'inventory.transfer'];

ensureQaFixtures(prisma, {
  label: 'Phase 24',
  password: 'PH24test!2026',
  roles: { 'PH24Q Inventory Full': FULL, 'PH24Q Inventory Viewer': ['inventory.view'] },
  users: [
    {
      email: 'ph24.manager@example.test',
      firstName: 'PH24',
      lastName: 'Manager',
      role: 'PH24Q Inventory Full',
      locations: 'all',
    },
    {
      email: 'ph24.approver@example.test',
      firstName: 'PH24',
      lastName: 'Approver',
      role: 'PH24Q Inventory Full',
      locations: 'all',
    },
    {
      email: 'ph24.viewer@example.test',
      firstName: 'PH24',
      lastName: 'Viewer',
      role: 'PH24Q Inventory Viewer',
      locations: 'all',
    },
    {
      email: 'ph24.branch@example.test',
      firstName: 'PH24',
      lastName: 'Branch',
      role: 'PH24Q Inventory Full',
      locations: ['Main Warehouse'],
    },
    {
      email: 'ph24.none@example.test',
      firstName: 'PH24',
      lastName: 'None',
      role: null,
      locations: ['Main Warehouse'],
    },
  ],
})
  .then(() => console.log('PH24 QA users ready'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
