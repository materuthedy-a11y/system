/**
 * Single source of truth for permission dependencies. A permission listed here only makes
 * sense together with every permission it depends on (e.g. voiding a payment requires being
 * able to see payments). Used both when a role is created/edited (reject incomplete roles)
 * and when roles are repaired at sign-in (drop grants whose dependencies are missing), so a
 * role accepted by Team access is never silently changed later.
 */
export const PERMISSION_DEPENDENCIES: Readonly<Record<string, readonly string[]>> = {
  'products.edit': ['products.view'],
  'products.delete': ['products.view'],
  'products.cost': ['products.view'],
  'suppliers.edit': ['suppliers.view'],
  'suppliers.delete': ['suppliers.view'],
  'customers.edit': ['customers.view'],
  'customers.delete': ['customers.view'],
  'users.edit': ['users.view'],
  'users.delete': ['users.view'],
  'purchases.create': ['products.view', 'suppliers.view'],
  'purchases.edit': ['purchases.view'],
  'purchases.approve': ['purchases.view'],
  'purchases.cancel': ['purchases.view'],
  'sales.create': ['products.view', 'customers.view'],
  'sales.edit': ['sales.view'],
  'sales.discount': ['sales.view'],
  'sales.price_override': ['sales.create'],
  'sales.approve': ['sales.view'],
  'sales.cancel': ['sales.view'],
  'inventory.adjust': ['inventory.view'],
  'inventory.transfer': ['inventory.view'],
  'expenses.edit': ['expenses.view'],
  'expenses.delete': ['expenses.view'],
  'expenses.approve': ['expenses.view'],
  'expenses.pay': ['expenses.view'],
  'reports.export': ['reports.view'],
  'audit.export': ['audit.view'],
  'payments.reconcile': ['payments.view'],
  'payments.void': ['payments.view'],
  'insights.manage': ['insights.view'],
};

/** payments.create needs at least one place to record payments from. */
export const PAYMENT_CREATE_SOURCES: readonly string[] = [
  'sales.view',
  'purchases.view',
  'expenses.view',
];

/** Dependencies missing from a set of grants (empty when the role is complete). */
export function missingPermissionDependencies(keys: Iterable<string>): string[] {
  const granted = new Set(keys);
  const missing = new Set<string>();
  for (const [permission, dependencies] of Object.entries(PERMISSION_DEPENDENCIES))
    if (granted.has(permission))
      for (const dependency of dependencies) if (!granted.has(dependency)) missing.add(dependency);
  if (granted.has('payments.create') && !PAYMENT_CREATE_SOURCES.some((key) => granted.has(key)))
    missing.add(PAYMENT_CREATE_SOURCES.join(' or '));
  return [...missing];
}

/** Remove grants whose dependencies are missing, repeating until the set is stable. */
export function normalizePermissionGrants(keys: Iterable<string>): Set<string> {
  const normalized = new Set(keys);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [key, required] of Object.entries(PERMISSION_DEPENDENCIES)) {
      if (normalized.has(key) && required.some((dependency) => !normalized.has(dependency))) {
        normalized.delete(key);
        changed = true;
      }
    }
    if (
      normalized.has('payments.create') &&
      !PAYMENT_CREATE_SOURCES.some((key) => normalized.has(key))
    ) {
      normalized.delete('payments.create');
      changed = true;
    }
  }
  return normalized;
}
