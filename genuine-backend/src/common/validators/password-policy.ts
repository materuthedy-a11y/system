import { ValidateBy, ValidationOptions } from 'class-validator';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
/** Long passwords (e.g. browser-generated ones) need no symbol. */
export const PASSPHRASE_MIN_LENGTH = 15;

export const PASSWORD_POLICY_MESSAGE =
  'Use 8–128 characters with uppercase and lowercase letters, a number and a symbol, or 15+ characters with uppercase and lowercase letters and a number';

/**
 * One password rule for every place a password is set (register, reset, change, team users).
 * Any non-letter, non-digit character counts as a symbol (#, -, _, ., space…), and a password
 * of 15+ characters needs no symbol, so browser password-manager suggestions are accepted.
 */
export function isStrongPassword(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) return false;
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value)) return false;
  return /[^A-Za-z0-9]/.test(value) || value.length >= PASSPHRASE_MIN_LENGTH;
}

export function IsStrongPassword(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isStrongPassword',
      validator: {
        validate: (value) => isStrongPassword(value),
        defaultMessage: () => PASSWORD_POLICY_MESSAGE,
      },
    },
    options,
  );
}
