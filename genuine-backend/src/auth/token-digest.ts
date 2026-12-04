import { createHash, timingSafeEqual } from 'crypto';
import * as bcrypt from 'bcrypt';

const PREFIX = 'sha256:';

/**
 * Digest for high-entropy bearer secrets (refresh and password-reset JWTs).
 *
 * bcrypt only reads the first 72 bytes of its input. Every JWT issued to one user starts with
 * the same header and `{"sub":"<userId>",...` prefix, so a bcrypt hash of one token also
 * matched every other token of that user: rotated refresh tokens and replaced reset links
 * stayed usable. SHA-256 covers the whole token; the tokens are random enough that a slow
 * hash adds nothing.
 */
export function tokenDigest(token: string): string {
  return PREFIX + createHash('sha256').update(token, 'utf8').digest('hex');
}

export async function tokenMatches(
  token: string,
  stored: string | null | undefined,
  options: { allowLegacy?: boolean } = {},
): Promise<boolean> {
  if (!stored) return false;
  if (stored.startsWith(PREFIX)) {
    const expected = Buffer.from(stored, 'utf8');
    const actual = Buffer.from(tokenDigest(token), 'utf8');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
  // Sessions created before the digest change keep working until their next refresh, which
  // stores a digest. Reset links never accept the legacy form: a new link must be requested.
  return options.allowLegacy === true && bcrypt.compare(token, stored);
}
