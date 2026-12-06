import { Transform } from 'class-transformer';
import { IsPhoneNumber, Matches } from 'class-validator';

/** Digits with an optional leading "+", allowing spaces, dashes and brackets inside. */
export const PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{5,28}[0-9]$/;
export const PHONE_MESSAGE = 'Enter a valid phone number, e.g. +255 712 345 678';

/**
 * Trim and drop the leading apostrophe our CSV export adds to stop spreadsheets reading
 * "+255…" as a formula, so exported files import cleanly. Anything else that is not a plain
 * phone number (e.g. "=+255…") is rejected rather than stored.
 */
export const normalizePhone = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/^'/, '').trim() : value;

/** Phone rule for customers, suppliers and their contacts. */
export function ContactPhone(): PropertyDecorator {
  return (target, key) => {
    Transform(normalizePhone)(target, key);
    IsPhoneNumber(undefined, { message: PHONE_MESSAGE })(target, key);
    Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })(target, key);
  };
}
