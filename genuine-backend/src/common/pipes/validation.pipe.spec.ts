import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { createValidationPipe } from './validation.pipe';

class Line {
  @IsNumber({}, { message: 'Factor must be a number' })
  @Min(0.01, { message: 'Factor must be greater than zero' })
  factor: number;
}

class Query {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Page must be a whole number' })
  @Min(1, { message: 'Page must be 1 or more' })
  @Max(10, { message: 'Page is too large' })
  page?: number;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => Line)
  lines?: Line[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  unitPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  amount?: number;

  @IsOptional()
  @MaxLength(5)
  paidNotes?: string;

  @IsOptional()
  @IsEnum(['SHOP', 'DEPOT'])
  locationType?: string;
}

async function messages(value: unknown) {
  try {
    await createValidationPipe().transform(value, { type: 'body', metatype: Query });
    return [];
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as { message: string[] };
  }
}

describe('readable validation messages', () => {
  it('reports the type problem once instead of every failed rule', async () => {
    expect(await messages({ page: 'abc' })).toEqual(
      expect.objectContaining({ message: ['Page must be a whole number'] }),
    );
  });

  it('reports a range problem when the type is right', async () => {
    expect(await messages({ page: 50 })).toEqual(
      expect.objectContaining({ message: ['Page is too large'] }),
    );
  });

  it('does not prefix nested messages with their path', async () => {
    expect(await messages({ lines: [{ factor: 1 }, { factor: 0 }] })).toEqual(
      expect.objectContaining({ message: ['Factor must be greater than zero'] }),
    );
  });

  it('rewrites built-in messages into plain language', async () => {
    expect(await messages({ unitPrice: 'abc' })).toEqual(
      expect.objectContaining({ message: ['Unit price must be a valid number'] }),
    );
    expect(await messages({ paidNotes: 'too long' })).toEqual(
      expect.objectContaining({ message: ['Paid notes must be at most 5 characters'] }),
    );
    expect(await messages({ locationType: 'CASTLE' })).toEqual(
      expect.objectContaining({ message: ['Location type is not one of the allowed values'] }),
    );
    expect(await messages({ amount: 1.555 })).toEqual(
      expect.objectContaining({ message: ['Amount has too many decimal places'] }),
    );
    expect(await messages({ amount: 'abc' })).toEqual(
      expect.objectContaining({ message: ['Amount must be a valid number'] }),
    );
    expect(await messages({ hack: 1 })).toEqual(
      expect.objectContaining({ message: ['Unknown field: hack'] }),
    );
  });
});
