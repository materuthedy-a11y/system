/**
 * Phase 25 (Settings) QA users — local only, idempotent. Password: PH25test!2026.
 *  - ph25.hr     : users.view/create/edit/delete only (no settings, no money)
 *  - ph25.senior : broad role (settings, payments, reports, users) — more powerful than ph25.hr
 *  - ph25.roles  : roles.manage + users.view, nothing else
 *
 * Run: pnpm exec ts-node src/database/phase25-settings-qa-users.ts
 */
import { PrismaClient } from '@prisma/client';
import { ensureQaFixtures } from './qa-fixture-helpers';

const prisma = new PrismaClient();
const HR = ['users.view', 'users.create', 'users.edit', 'users.delete'];
const SENIOR = [
  ...HR,
  'settings.view',
  'settings.edit',
  'payments.view',
  'payments.create',
  'reports.view',
  'reports.export',
];

ensureQaFixtures(prisma, {
  label: 'Phase 25',
  password: 'PH25test!2026',
  roles: { 'PH25Q HR': HR, 'PH25Q Senior': SENIOR, 'PH25Q Roles': ['roles.manage', 'users.view'] },
  users: [
    {
      email: 'ph25.hr@example.test',
      firstName: 'PH25',
      lastName: 'HR',
      role: 'PH25Q HR',
      locations: 'all',
    },
    {
      email: 'ph25.senior@example.test',
      firstName: 'PH25',
      lastName: 'Senior',
      role: 'PH25Q Senior',
      locations: 'all',
    },
    {
      email: 'ph25.roles@example.test',
      firstName: 'PH25',
      lastName: 'Roles',
      role: 'PH25Q Roles',
      locations: 'all',
    },
  ],
})
  .then(() => console.log('PH25 QA users ready'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
