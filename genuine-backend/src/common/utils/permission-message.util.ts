/**
 * Plain-language text for a missing permission. API errors are shown to users as toasts, so they
 * must not carry internal keys such as `sales.price_override`.
 */
const ACTIONS: Record<string, string> = {
  view: 'view',
  create: 'create',
  edit: 'change',
  delete: 'delete',
  approve: 'approve',
  cancel: 'cancel',
  discount: 'give discounts on',
  price_override: 'change prices on',
  reconcile: 'reconcile',
  void: 'void',
  pay: 'pay',
  export: 'export',
  import: 'import',
  manage: 'manage',
  cost: 'see costs and margins of',
  adjust: 'adjust',
  transfer: 'transfer',
};

const SUBJECTS: Record<string, string> = {
  sales: 'sales',
  payments: 'payments',
  settings: 'business settings',
  purchases: 'purchases',
  products: 'products',
  customers: 'customers',
  suppliers: 'suppliers',
  inventory: 'inventory',
  reports: 'reports',
  expenses: 'expenses',
  users: 'team members',
  roles: 'roles',
  locations: 'locations',
  finance: 'finance',
  notifications: 'notifications',
  copilot: 'the assistant',
  insights: 'business insights',
  collections: 'collections',
  audit: 'the audit log',
};

export function permissionDeniedMessage(keys: string[]): string {
  const [subject, action] = (keys[0] || '').split('.');
  const verb = ACTIONS[action];
  const noun = SUBJECTS[subject];
  return verb && noun
    ? `Your account is not allowed to ${verb} ${noun}. Ask your administrator for access.`
    : 'Your account is not allowed to do this. Ask your administrator for access.';
}
