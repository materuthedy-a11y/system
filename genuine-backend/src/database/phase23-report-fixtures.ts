/**
 * Phase 23 (Reports) QA fixtures — local only, idempotent. Password: PH23test!2026.
 *  - ph23.viewer   : reports.view, every location
 *  - ph23.exporter : reports.view + reports.export, every location
 *  - ph23.partial  : reports.view + reports.export, Main Warehouse only (business-wide reports refused)
 *
 * Run: pnpm exec ts-node src/database/phase23-report-fixtures.ts
 */
import { PrismaClient } from '@prisma/client';
import { ensureQaFixtures } from './qa-fixture-helpers';

const prisma = new PrismaClient();

ensureQaFixtures(prisma, {
  label: 'Phase 23',
  password: 'PH23test!2026',
  roles: {
    'PH23Q Reports Viewer': ['reports.view'],
    'PH23Q Reports Exporter': ['reports.view', 'reports.export'],
  },
  users: [
    {
      email: 'ph23.viewer@example.test',
      firstName: 'PH23',
      lastName: 'Viewer',
      role: 'PH23Q Reports Viewer',
      locations: 'all',
    },
    {
      email: 'ph23.exporter@example.test',
      firstName: 'PH23',
      lastName: 'Exporter',
      role: 'PH23Q Reports Exporter',
      locations: 'all',
    },
    {
      email: 'ph23.partial@example.test',
      firstName: 'PH23',
      lastName: 'Partial',
      role: 'PH23Q Reports Exporter',
      locations: ['Main Warehouse'],
    },
  ],
})
  .then(() => console.log('PH23 fixtures ready'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
