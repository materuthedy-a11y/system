import { ExecutionContext } from '@nestjs/common';
import { ThrottlerOptions } from '@nestjs/throttler';

/** Normalised email an auth request targets, or null when the body names none. */
export function throttledAccount(request: { body?: unknown }): string | null {
  const email = (request.body as { email?: unknown } | undefined)?.email;
  if (typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  return normalized ? normalized.slice(0, 254) : null;
}

/**
 * Second throttler keyed by the target account instead of the client IP.
 *
 * Per-IP limits stop one client flooding the API, but an IP is only as trustworthy as the
 * X-Forwarded-For chain in front of the API: a spoofed or shared address can dodge or exhaust
 * them. Counting attempts per email caps password guessing, reset-email flooding and
 * workspace-restore attempts for one account no matter which addresses they come from.
 *
 * The module-wide limit is effectively unlimited; auth routes set the real limits with
 * `@Throttle({ account: { ... } })`. Requests without an email in the body are skipped.
 */
export const ACCOUNT_THROTTLER: ThrottlerOptions = {
  name: 'account',
  ttl: 60_000,
  limit: Number.MAX_SAFE_INTEGER,
  getTracker: (request: Record<string, unknown>) =>
    `account:${throttledAccount(request as { body?: unknown }) ?? ''}`,
  skipIf: (context: ExecutionContext) =>
    !throttledAccount(context.switchToHttp().getRequest<{ body?: unknown }>()),
};
