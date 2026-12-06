/**
 * Phase 23 (Reports) QA fixtures — local only, idempotent.
 *
 * Inside "Genuine Liquor Store":
 *  - role "PH23Q Reports Viewer": reports.view
 *  - role "PH23Q Reports Exporter": reports.view + reports.export
 *  - ph23.viewer   (viewer role, access to EVERY active location)
 *  - ph23.exporter (exporter role, access to EVERY active location)
 *  - ph23.partial  (exporter role, Main Warehouse only — business-wide reports must be refused)
 * Password for all: PH23test!2026.
 *
 * Run: pnpm exec ts-node src/database/phase23-report-fixtures.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BUSINESS_NAME = 'Genuine Liquor Store';
const PASSWORD = 'PH23test!2026';
const ROLES: Record<string, string[]> = {
  'PH23Q Reports Viewer': ['reports.view'],
  'PH23Q Reports Exporter': ['reports.view', 'reports.export'],
};
const USERS = [
  {
    email: 'ph23.viewer@example.test',
    lastName: 'Viewer',
    role: 'PH23Q Reports Viewer',
    all: true,
  },
  {
    email: 'ph23.exporter@example.test',
    lastName: 'Exporter',
    role: 'PH23Q Reports Exporter',
    all: true,
  },
  {
    email: 'ph23.partial@example.test',
    lastName: 'Partial',
    role: 'PH23Q Reports Exporter',
    all: false,
  },
];

async function main() {
  const business = await prisma.business.findUnique({ where: { name: BUSINESS_NAME } });
  if (!business) throw new Error(`${BUSINESS_NAME} not found; nothing created.`);
  const locations = await prisma.location.findMany({
    where: { businessId: business.id, isActive: true },
    select: { id: true, name: true },
  });
  const main = locations.find((location) => location.name === 'Main Warehouse');
  if (!main) throw new Error('Main Warehouse not found.');

  const roleIds: Record<string, string> = {};
  for (const [name, keys] of Object.entries(ROLES)) {
    const permissions = await prisma.permission.findMany({
      where: { businessId: business.id, key: { in: keys } },
      select: { id: true, key: true },
    });
    const missing = keys.filter((key) => !permissions.some((p) => p.key === key));
    if (missing.length) throw new Error(`Missing permissions: ${missing.join(', ')}`);
    const role =
      (await prisma.role.findFirst({ where: { businessId: business.id, name } })) ??
      (await prisma.role.create({
        data: { businessId: business.id, name, description: 'Phase 23 QA fixture' },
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
          firstName: 'PH23',
          lastName: spec.lastName,
          isActive: true,
          isVerified: true,
        },
      }));
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: roleIds[spec.role] } },
      create: { userId: user.id, roleId: roleIds[spec.role] },
      update: {},
    });
    for (const location of spec.all ? locations : [main]) {
      const access = await prisma.userLocationAccess.findFirst({
        where: { userId: user.id, locationId: location.id },
      });
      if (!access)
        await prisma.userLocationAccess.create({
          data: { businessId: business.id, userId: user.id, locationId: location.id },
        });
    }
  }
  console.log('PH23 fixtures ready:', USERS.map((u) => u.email).join(', '));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
