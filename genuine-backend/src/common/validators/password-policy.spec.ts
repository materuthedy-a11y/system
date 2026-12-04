import { isStrongPassword } from './password-policy';

describe('password policy', () => {
  it.each([
    ['PH17test!2026', true],
    ['Kx9#mP2qR', true], // any symbol counts, not only @$!%*?&
    ['Ab3-cd9_Ef7.gh', true],
    ['Wq7nR4tXk9LmP2s', true], // 15+ characters, browser-generated style, no symbol
    ['Wq7nR4tXk9LmP2', false], // 14 characters and no symbol
    ['admin123', false],
    ['ALLUPPER1!', false],
    ['alllower1!', false],
    ['NoDigits!!', false],
    ['Aa1!', false],
    ['Aa1!' + 'x'.repeat(125), false], // over 128
  ])('%s -> %s', (password, expected) => {
    expect(isStrongPassword(password)).toBe(expected);
  });
});
