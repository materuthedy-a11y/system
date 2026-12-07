import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Trim text so " Juma " and "Juma" are the same value everywhere (checks, storage, search). */
export const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Name rules for customers and suppliers, shared by create, edit and CSV import. */
export function PartyName(label: 'Customer' | 'Supplier'): PropertyDecorator {
  return (target, key) => {
    Transform(trimText)(target, key);
    IsString({ message: `${label} name is required` })(target, key);
    MinLength(2, { message: `${label} name must be at least 2 characters` })(target, key);
    MaxLength(120, { message: `${label} name must be at most 120 characters` })(target, key);
  };
}
