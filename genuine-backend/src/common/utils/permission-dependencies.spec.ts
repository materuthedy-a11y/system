import {
  PERMISSION_DEPENDENCIES,
  missingPermissionDependencies,
  normalizePermissionGrants,
} from './permission-dependencies';

describe('permission dependencies', () => {
  it('rejects payments.reconcile/void without payments.view (role create/edit)', () => {
    expect(missingPermissionDependencies(['payments.void'])).toEqual(['payments.view']);
    expect(missingPermissionDependencies(['payments.reconcile'])).toEqual(['payments.view']);
    expect(missingPermissionDependencies(['payments.view', 'payments.void'])).toEqual([]);
  });

  it('requires a payment source for payments.create', () => {
    expect(missingPermissionDependencies(['payments.create'])).toEqual([
      'sales.view or purchases.view or expenses.view',
    ]);
    expect(missingPermissionDependencies(['payments.create', 'expenses.view'])).toEqual([]);
  });

  it('every role accepted by validation is left unchanged by sign-in repair', () => {
    // A role passes validation only when nothing is missing; repair must then be a no-op.
    for (const [permission, dependencies] of Object.entries(PERMISSION_DEPENDENCIES)) {
      const complete = [
        permission,
        ...dependencies,
        ...dependencies.flatMap((d) => PERMISSION_DEPENDENCIES[d] || []),
      ];
      const grants =
        permission === 'sales.price_override'
          ? [...complete, 'products.view', 'customers.view']
          : complete;
      expect(missingPermissionDependencies(grants)).toEqual([]);
      expect([...normalizePermissionGrants(grants)].sort()).toEqual([...new Set(grants)].sort());
    }
  });

  it('repair drops grants whose dependencies are missing, transitively', () => {
    expect([...normalizePermissionGrants(['sales.price_override', 'sales.create'])]).toEqual([]);
    expect([...normalizePermissionGrants(['payments.void', 'payments.create'])]).toEqual([]);
  });
});
