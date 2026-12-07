import { registerDecorator, ValidationOptions } from 'class-validator';

/** True for an IANA time zone the runtime knows, e.g. "Africa/Dar_es_Salaam". */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Every business date (reports, statements, exports) is computed in this zone; an unknown value
 * would silently fall back to UTC, so it is rejected instead.
 */
export function IsTimeZone(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) =>
    registerDecorator({
      name: 'isTimeZone',
      target: target.constructor,
      propertyName: propertyKey as string,
      options: { message: 'Choose a valid time zone, e.g. Africa/Dar_es_Salaam', ...options },
      validator: { validate: (value: unknown) => isValidTimeZone(value) },
    });
}
