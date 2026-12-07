/**
 * Permission keys of the signed-in user on a request (roles + direct grants). The JWT strategy
 * loads the user with `permissions` and `userRoles.role.permissions`; entries may be keys or
 * `{ key }` objects.
 */
export function requestPermissionKeys(user: unknown): Set<string> {
  const keys = new Set<string>();
  const add = (entry: unknown) => {
    if (typeof entry === 'string') keys.add(entry);
    else if (entry && typeof (entry as { key?: unknown }).key === 'string')
      keys.add((entry as { key: string }).key);
  };
  const u = user as {
    permissions?: unknown[];
    userRoles?: Array<{ role?: { permissions?: unknown[] } }>;
  };
  if (Array.isArray(u?.permissions)) u.permissions.forEach(add);
  if (Array.isArray(u?.userRoles))
    u.userRoles.forEach((ur) => {
      if (Array.isArray(ur.role?.permissions)) ur.role.permissions.forEach(add);
    });
  return keys;
}
