import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  PipeTransform,
  ValidationPipe as NestValidationPipe,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';

@Injectable()
export class ValidationPipe implements PipeTransform {
  async transform(value: any, metadata: ArgumentMetadata) {
    if (!value) {
      throw new BadRequestException('No data submitted');
    }

    const { metatype } = metadata;

    if (!metatype || !this.toValidate(metatype)) {
      return value;
    }

    const object = plainToInstance(metatype, value);
    const errors = await validate(object, {
      skipMissingProperties: false,
      forbidNonWhitelisted: true,
      whitelist: true,
      transform: true,
    });

    if (errors.length > 0) {
      const formattedErrors = this.formatErrors(errors);
      throw new BadRequestException({
        message: 'Validation failed',
        errors: formattedErrors,
      });
    }

    return value;
  }

  private toValidate(metatype: unknown): boolean {
    const types: unknown[] = [String, Boolean, Number, Array, Object];
    return !types.includes(metatype);
  }

  private formatErrors(errors: any[]) {
    return errors.reduce((acc, error) => {
      acc[error.property] = Object.values(error.constraints);
      return acc;
    }, {});
  }
}

// Type checks say what is wrong with a value; range checks only make sense once the type is right.
const TYPE_CONSTRAINTS = [
  'isDefined',
  'isNotEmpty',
  'isString',
  'isInt',
  'isNumber',
  'isNumberString',
  'isBoolean',
  'isEnum',
  'isIn',
  'isEmail',
  'isDateString',
  'isArray',
];

/**
 * One readable message per invalid field. The default flattening listed every failed rule
 * ("Page is too large; Page must be a whole number; …" for page=abc) and prefixed nested fields
 * with their path ("productUnits.1.Each unit …"), and those messages are shown to users as toasts.
 */
export function readableValidationMessages(errors: ValidationError[]): string[] {
  const messages: string[] = [];
  const visit = (error: ValidationError) => {
    const constraints = error.constraints ?? {};
    const keys = Object.keys(constraints);
    if (keys.length) {
      const key = TYPE_CONSTRAINTS.find((name) => keys.includes(name)) ?? keys[0];
      messages.push(humanizeDefaultMessage(error.property, key, constraints[key], error.value));
    }
    for (const child of error.children ?? []) visit(child);
  };
  errors.forEach(visit);
  return [...new Set(messages)];
}

/** "unitPrice" → "Unit price", "poNumber" → "PO number". */
function fieldLabel(property: string) {
  const words = property
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b(po|grn|id|sku|vat|url)\b/g, (word) => word.toUpperCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * class-validator's built-in messages start with the raw property name and use library wording
 * ("unitPrice must be a number conforming to the specified constraints"). Messages a DTO wrote
 * itself are left as they are.
 */
function humanizeDefaultMessage(
  property: string,
  constraint: string,
  message: string,
  value?: unknown,
) {
  if (constraint === 'whitelistValidation') return `Unknown field: ${property}`;
  // A real number that still fails @IsNumber only broke maxDecimalPlaces (e.g. 1.555 for money).
  if (
    constraint === 'isNumber' &&
    message.startsWith(`${property} `) &&
    typeof value === 'number' &&
    Number.isFinite(value)
  )
    return `${fieldLabel(property)} has too many decimal places`;
  // @IsEnum([...]) with a plain array lists no values ("must be one of the following values: ").
  if (constraint === 'isEnum' && /values:\s*$/.test(message))
    return `${fieldLabel(property)} is not one of the allowed values`;
  if (!message.startsWith(`${property} `)) return message;
  const rest = message
    .slice(property.length + 1)
    .replace('must be a number conforming to the specified constraints', 'must be a valid number')
    .replace(/must be shorter than or equal to (\d+) characters/, 'must be at most $1 characters')
    .replace(/must be longer than or equal to (\d+) characters/, 'must be at least $1 characters')
    .replace(/must contain at least (\d+) elements/, (_match, count: string) =>
      count === '1' ? 'must contain at least one item' : `must contain at least ${count} items`,
    )
    .replace(/must contain no more than (\d+) elements/, 'must contain at most $1 items')
    .replace('must be a Date instance', 'must be a valid date')
    .replace('must be a UUID', 'is not a valid reference');
  return `${fieldLabel(property)} ${rest}`;
}

// Export default NestJS ValidationPipe configured
export const createValidationPipe = () =>
  new NestValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: {
      enableImplicitConversion: true,
    },
    exceptionFactory: (errors) => new BadRequestException(readableValidationMessages(errors)),
  });
