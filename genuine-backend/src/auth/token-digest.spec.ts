import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { tokenDigest, tokenMatches } from './token-digest';

describe('token digest', () => {
  const jwt = new JwtService({ secret: 'spec-secret' });
  const tokenFor = (n: number) =>
    jwt.sign({ sub: 'cmx9g1r0q0001eeptyqwi55bg', email: 'a@example.test', type: 'refresh', n });

  it('shows why bcrypt is unsafe for JWTs: two tokens of one user share the first 72 bytes', async () => {
    const [first, second] = [tokenFor(1), tokenFor(2)];
    expect(first).not.toEqual(second);
    expect(first.slice(0, 72)).toEqual(second.slice(0, 72));
    expect(await bcrypt.compare(first, await bcrypt.hash(second, 4))).toBe(true);
  });

  it('matches only the exact token', async () => {
    const [first, second] = [tokenFor(1), tokenFor(2)];
    const stored = tokenDigest(second);
    expect(await tokenMatches(second, stored)).toBe(true);
    expect(await tokenMatches(first, stored)).toBe(false);
    expect(await tokenMatches(second, null)).toBe(false);
  });

  it('accepts a legacy bcrypt hash only when allowed', async () => {
    const token = tokenFor(3);
    const legacy = await bcrypt.hash(token, 4);
    expect(await tokenMatches(token, legacy)).toBe(false);
    expect(await tokenMatches(token, legacy, { allowLegacy: true })).toBe(true);
  });
});
