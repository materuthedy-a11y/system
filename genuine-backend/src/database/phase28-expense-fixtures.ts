/**
 * Phase 28 QA fixtures (local only). Idempotent.
 *
 * Creates, inside "Genuine Liquor Store":
 *  - role "PH28 QA Expense Creator" (expenses.view/create/edit/delete only — no approve/pay)
 *  - user ph28.creator@example.test / PH28test!2026 with access to Main Warehouse
 *  - expense category "PH28 QA Budget" with a TZS 10.00 MONTHLY budget
 *  - user ph28.payments.viewer@example.test / PH28test!2026 (payments.view only, Main Warehouse)
 *  - user ph28.periods.viewer@example.test / PH28test!2026 (settings.view only, Main Warehouse)
 *  - 28.7 matrix (same password, Main Warehouse): ph28.expense.viewer, ph28.approver, ph28.payer,
 *    ph28.payment.manager @example.test
 * Then prints existing accounting periods so a non-overlapping QA period can be chosen.
 *
 * Run: pnpm exec ts-node src/database/phase28-expense-fixtures.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BUSINESS_NAME = 'Genuine Liquor Store';
const ROLE_NAME = 'PH28 QA Expense Creator';
const QA_EMAIL = 'ph28.creator@example.test';
const QA_PASSWORD = 'PH28test!2026';
const PERMISSION_KEYS = ['expenses.view', 'expenses.create', 'expenses.edit', 'expenses.delete'];

async function main() {
  const business = await prisma.business.findUnique({ where: { name: BUSINESS_NAME } });
  if (!business) throw new Error(`${BUSINESS_NAME} not found; nothing created.`);

  const permissions = await prisma.permission.findMany({
    where: { businessId: business.id, key: { in: PERMISSION_KEYS } },
    select: { id: true, key: true },
  });
  const missing = PERMISSION_KEYS.filter((key) => !permissions.some((p) => p.key === key));
  if (missing.length) throw new Error(`Missing permissions: ${missing.join(', ')}`);

  let role = await prisma.role.findFirst({ where: { businessId: business.id, name: ROLE_NAME } });
  if (!role)
    role = await prisma.role.create({
      data: {
        businessId: business.id,
        name: ROLE_NAME,
        description: 'Phase 28 QA: creates and submits expenses; cannot approve or pay.',
        permissions: { connect: permissions.map(({ id }) => ({ id })) },
      },
    });

  const location = await prisma.location.findFirst({
    where: { businessId: business.id, name: 'Main Warehouse', isActive: true },
    select: { id: true },
  });
  if (!location) throw new Error('Main Warehouse not found');

  let user = await prisma.user.findUnique({ where: { email: QA_EMAIL } });
  if (!user)
    user = await prisma.user.create({
      data: {
        businessId: business.id,
        email: QA_EMAIL,
        passwordHash: await bcrypt.hash(QA_PASSWORD, 10),
        firstName: 'PH28',
        lastName: 'Expense Creator QA',
        isActive: true,
        isVerified: true,
        userRoles: { create: { roleId: role.id } },
      },
    });
  await prisma.userLocationAccess.upsert({
    where: {
      businessId_userId_locationId: {
        businessId: business.id,
        userId: user.id,
        locationId: location.id,
      },
    },
    create: { businessId: business.id, userId: user.id, locationId: location.id },
    update: {},
  });

  const category = await prisma.expenseCategory.upsert({
    where: { businessId_code: { businessId: business.id, code: 'PH28_QA_BUDGET' } },
    create: {
      businessId: business.id,
      name: 'PH28 QA Budget',
      code: 'PH28_QA_BUDGET',
      description: 'Phase 28 QA budget-limit checks',
      budgetLimit: 10,
      budgetPeriod: 'MONTHLY',
    },
    update: {},
  });

  // One "Other" source payment so the finance register's Other filter has a row to show.
  const cash = await prisma.paymentMethod.findFirst({
    where: { businessId: business.id, name: 'Cash', isActive: true },
    select: { id: true },
  });
  if (!cash) throw new Error('Active Cash payment method not found');
  const otherNumber = 'PH28-QA-OTHER-001';
  const otherPayment =
    (await prisma.payment.findFirst({
      where: { businessId: business.id, paymentNumber: otherNumber },
      select: { id: true },
    })) ??
    (await prisma.payment.create({
      data: {
        businessId: business.id,
        paymentNumber: otherNumber,
        paymentDate: new Date('2026-12-03T09:00:00.000Z'),
        referenceType: 'Other',
        referenceId: 'PH28 QA other income',
        direction: 'INFLOW',
        amount: 1,
        paymentMethodId: cash.id,
        reference: 'PH28-QA-OTHER-REF',
        notes: 'Phase 28 QA fixture: Other-source inflow',
        status: 'RECORDED',
        createdBy: user.id,
        processedAt: new Date(),
      },
      select: { id: true },
    }));

  // Eight more TZS 1 "Other" inflows so the register has 21 rows and a second page.
  for (let index = 2; index <= 9; index += 1) {
    const paymentNumber = `PH28-QA-OTHER-${String(index).padStart(3, '0')}`;
    const exists = await prisma.payment.findFirst({
      where: { businessId: business.id, paymentNumber },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.payment.create({
      data: {
        businessId: business.id,
        paymentNumber,
        paymentDate: new Date(`2026-12-01T0${index}:00:00.000Z`),
        referenceType: 'Other',
        referenceId: `PH28 QA paging ${index}`,
        direction: 'INFLOW',
        amount: 1,
        paymentMethodId: cash.id,
        notes: 'Phase 28 QA fixture: register paging',
        status: 'RECORDED',
        createdBy: user.id,
        processedAt: new Date(),
      },
    });
  }

  // Payments viewer: payments.view only (no business-profile or settings access), Main Warehouse.
  const viewPermission = await prisma.permission.findFirst({
    where: { businessId: business.id, key: 'payments.view' },
    select: { id: true },
  });
  if (!viewPermission) throw new Error('Missing permission: payments.view');
  const viewerRoleName = 'PH28 QA Payments Viewer';
  const viewerRole =
    (await prisma.role.findFirst({ where: { businessId: business.id, name: viewerRoleName } })) ??
    (await prisma.role.create({
      data: {
        businessId: business.id,
        name: viewerRoleName,
        description: 'Phase 28 QA: payments.view only.',
        permissions: { connect: [{ id: viewPermission.id }] },
      },
    }));
  const viewerEmail = 'ph28.payments.viewer@example.test';
  const viewer =
    (await prisma.user.findUnique({ where: { email: viewerEmail } })) ??
    (await prisma.user.create({
      data: {
        businessId: business.id,
        email: viewerEmail,
        passwordHash: await bcrypt.hash(QA_PASSWORD, 10),
        firstName: 'PH28',
        lastName: 'Payments Viewer QA',
        isActive: true,
        isVerified: true,
        userRoles: { create: { roleId: viewerRole.id } },
      },
    }));
  await prisma.userLocationAccess.upsert({
    where: {
      businessId_userId_locationId: {
        businessId: business.id,
        userId: viewer.id,
        locationId: location.id,
      },
    },
    create: { businessId: business.id, userId: viewer.id, locationId: location.id },
    update: {},
  });

  // Periods viewer: settings.view only (read accounting periods, cannot change them), Main Warehouse.
  const settingsView = await prisma.permission.findFirst({
    where: { businessId: business.id, key: 'settings.view' },
    select: { id: true },
  });
  if (!settingsView) throw new Error('Missing permission: settings.view');
  const periodsRoleName = 'PH28 QA Periods Viewer';
  const periodsRole =
    (await prisma.role.findFirst({ where: { businessId: business.id, name: periodsRoleName } })) ??
    (await prisma.role.create({
      data: {
        businessId: business.id,
        name: periodsRoleName,
        description: 'Phase 28 QA: settings.view only.',
        permissions: { connect: [{ id: settingsView.id }] },
      },
    }));
  const periodsEmail = 'ph28.periods.viewer@example.test';
  const periodsViewer =
    (await prisma.user.findUnique({ where: { email: periodsEmail } })) ??
    (await prisma.user.create({
      data: {
        businessId: business.id,
        email: periodsEmail,
        passwordHash: await bcrypt.hash(QA_PASSWORD, 10),
        firstName: 'PH28',
        lastName: 'Periods Viewer QA',
        isActive: true,
        isVerified: true,
        userRoles: { create: { roleId: periodsRole.id } },
      },
    }));
  await prisma.userLocationAccess.upsert({
    where: {
      businessId_userId_locationId: {
        businessId: business.id,
        userId: periodsViewer.id,
        locationId: location.id,
      },
    },
    create: { businessId: business.id, userId: periodsViewer.id, locationId: location.id },
    update: {},
  });

  // Phase 28.7 role matrix: one QA user per responsibility, each limited to Main Warehouse.
  const matrix = [
    {
      email: 'ph28.expense.viewer@example.test',
      last: 'Expense Viewer QA',
      role: 'PH28 QA Expense View Only',
      keys: ['expenses.view'],
    },
    {
      email: 'ph28.approver@example.test',
      last: 'Approver QA',
      role: 'PH28 QA Expense Approver',
      keys: ['expenses.view', 'expenses.approve'],
    },
    {
      email: 'ph28.payer@example.test',
      last: 'Payer QA',
      role: 'PH28 QA Expense Payer',
      keys: ['expenses.view', 'expenses.pay'],
    },
    {
      email: 'ph28.payment.manager@example.test',
      last: 'Payment Manager QA',
      role: 'PH28 QA Payment Manager',
      keys: ['payments.view', 'payments.reconcile', 'payments.void'],
    },
  ];
  for (const spec of matrix) {
    const perms = await prisma.permission.findMany({
      where: { businessId: business.id, key: { in: spec.keys } },
      select: { id: true, key: true },
    });
    if (perms.length !== spec.keys.length)
      throw new Error(`Missing permissions for ${spec.role}: ${spec.keys.join(', ')}`);
    const matrixRole =
      (await prisma.role.findFirst({ where: { businessId: business.id, name: spec.role } })) ??
      (await prisma.role.create({
        data: {
          businessId: business.id,
          name: spec.role,
          description: `Phase 28.7 QA: ${spec.keys.join(', ')}`,
          permissions: { connect: perms.map(({ id }) => ({ id })) },
        },
      }));
    const matrixUser =
      (await prisma.user.findUnique({ where: { email: spec.email } })) ??
      (await prisma.user.create({
        data: {
          businessId: business.id,
          email: spec.email,
          passwordHash: await bcrypt.hash(QA_PASSWORD, 10),
          firstName: 'PH28',
          lastName: spec.last,
          isActive: true,
          isVerified: true,
          userRoles: { create: { roleId: matrixRole.id } },
        },
      }));
    await prisma.userLocationAccess.upsert({
      where: {
        businessId_userId_locationId: {
          businessId: business.id,
          userId: matrixUser.id,
          locationId: location.id,
        },
      },
      create: { businessId: business.id, userId: matrixUser.id, locationId: location.id },
      update: {},
    });
  }

  // PH21-only approver: proves location-scoped notification delivery (Phase 29).
  const branch = await prisma.location.findFirst({
    where: { businessId: business.id, name: 'PH21 Test Branch', isActive: true },
    select: { id: true },
  });
  if (branch) {
    const branchPerms = await prisma.permission.findMany({
      where: {
        businessId: business.id,
        key: { in: ['expenses.view', 'expenses.create', 'expenses.approve'] },
      },
      select: { id: true },
    });
    const branchRoleName = 'PH28 QA Branch Approver';
    const branchRole =
      (await prisma.role.findFirst({ where: { businessId: business.id, name: branchRoleName } })) ??
      (await prisma.role.create({
        data: {
          businessId: business.id,
          name: branchRoleName,
          description: 'Phase 29 QA: PH21-only expense approver.',
          permissions: { connect: branchPerms },
        },
      }));
    const branchEmail = 'ph28.branch.approver@example.test';
    const branchUser =
      (await prisma.user.findUnique({ where: { email: branchEmail } })) ??
      (await prisma.user.create({
        data: {
          businessId: business.id,
          email: branchEmail,
          passwordHash: await bcrypt.hash(QA_PASSWORD, 10),
          firstName: 'PH28',
          lastName: 'Branch Approver QA',
          isActive: true,
          isVerified: true,
          userRoles: { create: { roleId: branchRole.id } },
        },
      }));
    await prisma.userLocationAccess.upsert({
      where: {
        businessId_userId_locationId: {
          businessId: business.id,
          userId: branchUser.id,
          locationId: branch.id,
        },
      },
      create: { businessId: business.id, userId: branchUser.id, locationId: branch.id },
      update: {},
    });
  }

  // One payment inside the PH19 tenant-B business, to prove the register never shows it here.
  let tenantBPaymentId: string | null = null;
  const tenantB = await prisma.business.findUnique({
    where: { name: 'PH19 Tenant Test Business B' },
  });
  if (tenantB) {
    const tenantBNumber = 'PH28-QA-TENANTB-001';
    const tenantBMethod =
      (await prisma.paymentMethod.findFirst({
        where: { businessId: tenantB.id },
        select: { id: true },
      })) ??
      (await prisma.paymentMethod.create({
        data: {
          businessId: tenantB.id,
          name: 'Cash',
          code: 'CASH',
          methodType: 'CASH',
          isActive: true,
        },
        select: { id: true },
      }));
    const tenantBUser = await prisma.user.findFirst({
      where: { businessId: tenantB.id },
      select: { id: true },
    });
    const existing = await prisma.payment.findFirst({
      where: { businessId: tenantB.id, paymentNumber: tenantBNumber },
      select: { id: true },
    });
    tenantBPaymentId =
      existing?.id ??
      (
        await prisma.payment.create({
          data: {
            businessId: tenantB.id,
            paymentNumber: tenantBNumber,
            paymentDate: new Date('2026-12-03T09:00:00.000Z'),
            referenceType: 'Other',
            referenceId: 'PH28 QA tenant B income',
            direction: 'INFLOW',
            amount: 7,
            paymentMethodId: tenantBMethod.id,
            reference: 'PH28-QA-TENANTB-REF',
            status: 'RECORDED',
            createdBy: tenantBUser?.id ?? user.id,
            processedAt: new Date(),
          },
          select: { id: true },
        })
      ).id;
  }

  const periods = await prisma.accountingPeriod.findMany({
    where: { businessId: business.id },
    orderBy: { startDate: 'asc' },
    select: { period: true, startDate: true, endDate: true, status: true },
  });

  console.log(
    JSON.stringify(
      {
        businessId: business.id,
        roleId: role.id,
        userId: user.id,
        mainWarehouseId: location.id,
        budgetCategoryId: category.id,
        otherPaymentId: otherPayment.id,
        tenantBPaymentId,
        periods,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
