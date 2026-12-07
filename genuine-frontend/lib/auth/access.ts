import type { AuthUser } from '@/lib/api';

/**
 * Overview and Reports show business-wide finance, so they need reports.view AND access to every
 * location (the server enforces the same rule). Branch staff work from their own pages instead.
 */
export function canViewBusinessReports(
  user: Pick<AuthUser, 'permissions' | 'businessWideAccess'> | null | undefined
) {
  return Boolean(user?.permissions.includes('reports.view') && user.businessWideAccess !== false);
}

/** reports.view, but limited to some locations: explain why reports are not available. */
export function isBranchLimitedReporter(
  user: Pick<AuthUser, 'permissions' | 'businessWideAccess'> | null | undefined
) {
  return Boolean(user?.permissions.includes('reports.view') && user.businessWideAccess === false);
}

/** Buying prices, margins and stock values (the server hides them without products.cost). */
export function canSeeCost(user: Pick<AuthUser, 'permissions'> | null | undefined) {
  return Boolean(user?.permissions.includes('products.cost'));
}
