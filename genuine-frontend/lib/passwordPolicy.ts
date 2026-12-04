// Mirrors genuine-backend/src/common/validators/password-policy.ts: one rule for every form that sets a password.
export const PASSWORD_MAX_LENGTH = 128;
export const PASSPHRASE_MIN_LENGTH = 15;

export const PASSWORD_POLICY_MESSAGE =
  'Use 8–128 characters with uppercase and lowercase letters, a number and a symbol, or 15+ characters with uppercase and lowercase letters and a number.';

/** Requirement checklist shown under new-password fields. Any non-letter, non-digit character counts as a symbol. */
export const passwordRules = [
  { label: '8–128 characters', test: (value: string) => value.length >= 8 && value.length <= PASSWORD_MAX_LENGTH },
  { label: 'Uppercase and lowercase letters', test: (value: string) => /[a-z]/.test(value) && /[A-Z]/.test(value) },
  { label: 'A number', test: (value: string) => /\d/.test(value) },
  { label: 'A symbol, or 15+ characters', test: (value: string) => /[^A-Za-z0-9]/.test(value) || value.length >= PASSPHRASE_MIN_LENGTH },
];

export function isStrongPassword(value: string): boolean {
  return passwordRules.every((rule) => rule.test(value));
}
