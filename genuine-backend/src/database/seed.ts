import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  // Deploy-safe guard: skip when a business already exists unless SEED_FORCE=true.
  const force = process.env.SEED_FORCE === 'true';
  const existingBusiness = await prisma.business.findFirst({ select: { id: true, name: true } });
  if (existingBusiness && !force) {
    console.log(
      `⏭️  Database already seeded (${existingBusiness.name}). Set SEED_FORCE=true to wipe and reseed.`,
    );
    return;
  }
  if (existingBusiness && force) {
    console.log('⚠️  SEED_FORCE=true — wiping existing data before reseed.');
  }

  // Clean up existing data
  const tablenames = await prisma.$queryRaw<
    Array<{ tablename: string }>
  >`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename != '_prisma_migrations'`;

  const tables = tablenames.map(({ tablename }) => `"${tablename}"`).join(', ');

  try {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} CASCADE;`);
    console.log('🧹 Cleaned existing database tables');
  } catch (error) {
    console.log('⚠️ Could not truncate all tables:', error);
  }

  // Create test business
  const business = await prisma.business.create({
    data: {
      name: 'Materuni Home',
      description: 'General retail & wholesale store — groceries, beverages, household goods',
      businessType: 'Retail',
      phone: '+255 754 221187',
      email: 'materugervas5@gmail.com',
      address: 'Sinza, Dar es Salaam, Tanzania',
      currency: 'TZS',
      taxPercentage: 18.0,
      allowNegativeStock: false,
      costingMethod: 'WEIGHTED_AVERAGE',
    },
  });

  console.log('✅ Business created:', business.id);

  // Create default roles
  const ownerRole = await prisma.role.create({
    data: {
      business: {
        connect: { id: business.id },
      },
      name: 'Owner',
      description: 'Business owner with full access',
      isDefault: true,
      isSystem: true,
    },
  });

  await prisma.role.create({
    data: {
      business: {
        connect: { id: business.id },
      },
      name: 'Admin',
      description: 'Administrator',
      isDefault: false,
      isSystem: true,
    },
  });

  await prisma.role.create({
    data: {
      businessId: business.id,
      name: 'Manager',
      description: 'Manager',
      isDefault: false,
      isSystem: true,
    },
  });

  await prisma.role.create({
    data: {
      businessId: business.id,
      name: 'Salesperson',
      description: 'Sales representative',
      isDefault: false,
      isSystem: true,
    },
  });

  console.log('✅ Default roles created');

  // Create default permissions
  const permissions = [
    // Products
    { key: 'products.view', category: 'products', action: 'view' },
    { key: 'products.create', category: 'products', action: 'create' },
    { key: 'products.edit', category: 'products', action: 'edit' },
    { key: 'products.delete', category: 'products', action: 'delete' },

    // Sales
    { key: 'sales.view', category: 'sales', action: 'view' },
    { key: 'sales.create', category: 'sales', action: 'create' },
    { key: 'sales.edit', category: 'sales', action: 'edit' },
    { key: 'sales.discount', category: 'sales', action: 'discount' },
    { key: 'sales.approve', category: 'sales', action: 'approve' },
    { key: 'sales.cancel', category: 'sales', action: 'cancel' },

    // Purchases
    { key: 'purchases.view', category: 'purchases', action: 'view' },
    { key: 'purchases.create', category: 'purchases', action: 'create' },
    { key: 'purchases.edit', category: 'purchases', action: 'edit' },
    { key: 'purchases.approve', category: 'purchases', action: 'approve' },
    { key: 'purchases.cancel', category: 'purchases', action: 'cancel' },

    // Payments
    { key: 'payments.view', category: 'payments', action: 'view' },
    { key: 'payments.create', category: 'payments', action: 'create' },

    // Inventory
    { key: 'inventory.view', category: 'inventory', action: 'view' },
    { key: 'inventory.adjust', category: 'inventory', action: 'adjust' },
    { key: 'inventory.transfer', category: 'inventory', action: 'transfer' },

    // Expenses
    { key: 'expenses.view', category: 'expenses', action: 'view' },
    { key: 'expenses.create', category: 'expenses', action: 'create' },
    { key: 'expenses.edit', category: 'expenses', action: 'edit' },
    { key: 'expenses.delete', category: 'expenses', action: 'delete' },
    { key: 'expenses.approve', category: 'expenses', action: 'approve' },
    { key: 'expenses.pay', category: 'expenses', action: 'pay' },

    // Reports
    { key: 'reports.view', category: 'reports', action: 'view' },
    { key: 'reports.export', category: 'reports', action: 'export' },

    // Suppliers
    { key: 'suppliers.view', category: 'suppliers', action: 'view' },
    { key: 'suppliers.create', category: 'suppliers', action: 'create' },
    { key: 'suppliers.edit', category: 'suppliers', action: 'edit' },
    { key: 'suppliers.delete', category: 'suppliers', action: 'delete' },

    // Customers
    { key: 'customers.view', category: 'customers', action: 'view' },
    { key: 'customers.create', category: 'customers', action: 'create' },
    { key: 'customers.edit', category: 'customers', action: 'edit' },
    { key: 'customers.delete', category: 'customers', action: 'delete' },

    // Admin
    { key: 'users.view', category: 'users', action: 'view' },
    { key: 'users.create', category: 'users', action: 'create' },
    { key: 'users.edit', category: 'users', action: 'edit' },
    { key: 'users.delete', category: 'users', action: 'delete' },
    { key: 'roles.manage', category: 'roles', action: 'manage' },
    { key: 'settings.view', category: 'settings', action: 'view' },
    { key: 'settings.edit', category: 'settings', action: 'edit' },
    { key: 'audit.view', category: 'audit', action: 'view' },
    { key: 'audit.export', category: 'audit', action: 'export' },
    { key: 'collections.view', category: 'collections', action: 'view' },
    { key: 'collections.manage', category: 'collections', action: 'manage' },
    { key: 'collections.configure', category: 'collections', action: 'configure' },
  ];

  const createdPermissions = [];
  for (const perm of permissions) {
    const created = await prisma.permission.create({
      data: {
        businessId: business.id,
        key: perm.key,
        name: perm.key.replace('_', ' ').toUpperCase(),
        category: perm.category,
        action: perm.action,
        isSystem: true,
      },
    });
    createdPermissions.push(created);
  }

  console.log(`✅ ${createdPermissions.length} permissions created`);

  // Assign all permissions to Owner role
  await prisma.role.update({
    where: { id: ownerRole.id },
    data: {
      permissions: {
        connect: createdPermissions.map((p) => ({ id: p.id })),
      },
    },
  });

  console.log('✅ Permissions assigned to Owner role');

  // Create admin user
  const passwordHash = await bcrypt.hash('admin123', 10);

  const adminUser = await prisma.user.create({
    data: {
      businessId: business.id,
      email: 'materugervas5@gmail.com',
      passwordHash,
      firstName: 'Admin',
      lastName: 'User',
      isActive: true,
      isVerified: true,
      userRoles: {
        create: {
          roleId: ownerRole.id,
        },
      },
      permissions: {
        connect: createdPermissions.map((p) => ({ id: p.id })),
      },
    },
  });

  console.log('✅ Admin user created:', adminUser.email);

  // Create default units
  const units = [
    { name: 'Piece', symbol: 'pcs' },
    { name: 'Bottle', symbol: 'btl' },
    { name: 'Carton', symbol: 'ctn' },
    { name: 'Crate', symbol: 'crt' },
    { name: 'Box', symbol: 'box' },
    { name: 'Bag', symbol: 'bag' },
    { name: 'Kilogram', symbol: 'kg' },
    { name: 'Gram', symbol: 'g' },
    { name: 'Litre', symbol: 'L' },
    { name: 'Dozen', symbol: 'dz' },
    { name: 'Meter', symbol: 'm' },
    { name: 'Set', symbol: 'set' },
  ];

  for (const unit of units) {
    const existing = await prisma.unit.findFirst({ where: { businessId: null, name: unit.name } });
    if (!existing) {
      await prisma.unit.create({
        data: {
          name: unit.name,
          symbol: unit.symbol,
          isSystem: true,
        },
      });
    }
  }

  console.log(`✅ ${units.length} default units created`);

  // Create default payment methods
  const paymentMethods = [
    { name: 'Cash' },
    { name: 'Bank Transfer' },
    { name: 'M-Pesa' },
    { name: 'Tigo Pesa' },
    { name: 'Airtel Money' },
    { name: 'Halopesa' },
    { name: 'Credit' },
  ];

  for (const method of paymentMethods) {
    await prisma.paymentMethod.create({
      data: {
        businessId: business.id,
        name: method.name,
      },
    });
  }

  console.log(`✅ ${paymentMethods.length} default payment methods created`);

  // Create default expense categories
  const expenseCategories = [
    { name: 'Salary' },
    { name: 'Transport' },
    { name: 'Fuel' },
    { name: 'Electricity' },
    { name: 'Water' },
    { name: 'Rent' },
    { name: 'Internet' },
    { name: 'Maintenance' },
    { name: 'Office Supplies' },
    { name: 'Marketing' },
    { name: 'Tax' },
    { name: 'Bank Charges' },
  ];

  for (const category of expenseCategories) {
    await prisma.expenseCategory.create({
      data: {
        businessId: business.id,
        name: category.name,
        code: category.name
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 32),
      },
    });
  }

  console.log(`✅ ${expenseCategories.length} default expense categories created`);

  // Create default customer type
  await prisma.customerType.create({
    data: {
      businessId: business.id,
      name: 'Retail',
      isSystem: true,
    },
  });

  await prisma.customerType.create({
    data: {
      businessId: business.id,
      name: 'Wholesale',
      isSystem: true,
    },
  });

  console.log('✅ Default customer types created');

  // Create default location (Main Warehouse)
  const mainLocation = await prisma.location.create({
    data: {
      businessId: business.id,
      name: 'Main Warehouse',
      code: 'MAIN',
      type: 'WAREHOUSE',
      managerId: adminUser.id,
    },
  });

  console.log('✅ Main warehouse location created');

  // Create default category
  const beverageCategory = await prisma.category.create({
    data: {
      businessId: business.id,
      name: 'Beverages',
      description: 'All beverage products',
    },
  });

  console.log('✅ Default category created');

  // Create test supplier
  const testSupplier = await prisma.supplier.create({
    data: {
      businessId: business.id,
      name: 'Kariakoo Wholesalers Ltd',
      supplierCode: 'SUP-00000',
      phone: '+255 789 654321',
      email: 'supplier@example.com',
      paymentTerms: 'NET-30',
      creditLimit: 10000000,
      openingBalance: 0,
      isActive: true,
      address: {
        create: {
          street: '123 Business Street',
          city: 'Dar es Salaam',
          region: 'Dar',
          postalCode: '10101',
          country: 'Tanzania',
        },
      },
      contacts: {
        create: [
          {
            firstName: 'John',
            lastName: 'Supplier',
            email: 'supplier@example.com',
            phone: '+255 789 654321',
            position: 'Sales Manager',
            isPrimary: true,
          },
        ],
      },
    },
  });

  console.log('✅ Test supplier created');

  // Create test product
  const bottleUnit = await prisma.unit.findFirst({
    where: { symbol: 'btl' },
  });

  const testProduct = await prisma.product.create({
    data: {
      businessId: business.id,
      sku: 'BEV-000',
      name: 'Coca Cola 500ml',
      barcode: '123456789',
      categoryId: beverageCategory.id,
      supplierId: testSupplier.id,
      buyingPrice: 1500,
      sellingPrice: 2000,
      minimumStock: 20,
      reorderLevel: 30,
      defaultUnitId: bottleUnit?.id || '',
    },
  });

  console.log('✅ Test product created');

  // Create stock balance for test product
  await prisma.stockBalance.create({
    data: {
      businessId: business.id,
      productId: testProduct.id,
      locationId: mainLocation.id,
      quantity: 100,
      lastMovementAt: new Date(),
    },
  });

  console.log('✅ Stock balance created for test product');

  // Create test customer
  await prisma.customer.create({
    data: {
      businessId: business.id,
      name: 'Test Customer',
      customerCode: 'CUST-00000',
      customerType: 'RETAIL',
      phone: '+255 700 123456',
      email: 'customer@example.com',
      paymentTerms: 'NET-30',
      creditLimit: 5000000,
      openingBalance: 0,
      isActive: true,
    },
  });
  console.log('✅ Test customer created');

  // Create costing method
  await prisma.costingMethod.create({
    data: {
      businessId: business.id,
      method: 'WEIGHTED_AVERAGE',
    },
  });

  console.log('✅ Costing method created');

  // Create initial financial summary for current month
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const period = `${year}-${month}`;

  const startDate = new Date(year, now.getMonth(), 1);
  const endDate = new Date(year, now.getMonth() + 1, 0);

  await prisma.financialSummary.create({
    data: {
      businessId: business.id,
      period,
      startDate,
      endDate,
    },
  });

  console.log('✅ Financial summary created for current month');

  // Create accounting period
  await prisma.accountingPeriod.create({
    data: {
      businessId: business.id,
      period,
      startDate,
      endDate,
    },
  });

  console.log('✅ Accounting period created');

  // ---------- Rich demo dataset (Materuni Home, trading since July 2026) ----------
  const { seedDemoData } = await import('./demo-data');
  const unitRows = await prisma.unit.findMany({ where: { isSystem: true } });
  const unitIds: Record<string, string> = {};
  for (const u of unitRows) unitIds[u.symbol] = u.id;
  const pmRows = await prisma.paymentMethod.findMany({ where: { businessId: business.id } });
  const paymentMethodIds: Record<string, string> = {};
  for (const m of pmRows) paymentMethodIds[m.name] = m.id;
  const ecRows = await prisma.expenseCategory.findMany({ where: { businessId: business.id } });
  await seedDemoData({
    prisma,
    businessId: business.id,
    userId: adminUser.id,
    locationIds: [mainLocation.id],
    categoryIds: [beverageCategory.id],
    unitIds,
    supplierIds: [testSupplier.id],
    productIds: [testProduct.id],
    productPrices: [
      { id: testProduct.id, buying: testProduct.buyingPrice, selling: testProduct.sellingPrice },
    ],
    customerIds: [],
    paymentMethodIds,
    expenseCategoryIds: ecRows.map((c) => c.id),
  });

  console.log('\n✅ ✅ ✅ SEEDING COMPLETE! ✅ ✅ ✅\n');
  console.log('Login Credentials:');
  console.log('Email: materugervas5@gmail.com');
  console.log('Password: admin123');
  console.log('\nBusiness ID:', business.id);
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
