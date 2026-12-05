import {
  IsOptional,
  IsString,
  IsEnum,
  IsInt,
  Max,
  Min,
  MaxLength,
  IsNumberString,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ProductFilterDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  brandId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  supplierId?: string;

  @IsOptional()
  @IsEnum(['ACTIVE', 'INACTIVE', 'DISCONTINUED'], {
    message: 'Status must be ACTIVE, INACTIVE or DISCONTINUED',
  })
  status?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'Minimum price must be a number' })
  minPrice?: string;

  @IsOptional()
  @IsNumberString({}, { message: 'Maximum price must be a number' })
  maxPrice?: string;

  @IsOptional()
  @IsEnum(['BELOW_MINIMUM', 'LOW_STOCK', 'NORMAL', 'OVERSTOCKED'], {
    message: 'Stock status must be BELOW_MINIMUM, LOW_STOCK, NORMAL or OVERSTOCKED',
  })
  stockStatus?: string;

  @IsOptional()
  @IsString()
  sortBy?: string;

  @IsOptional()
  @IsString()
  sortOrder?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Page must be a whole number of 1 or more' })
  @Min(1, { message: 'Page must be a whole number of 1 or more' })
  @Max(1000000, { message: 'Page is too large' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit must be a whole number between 1 and 100' })
  @Min(1, { message: 'Limit must be a whole number between 1 and 100' })
  @Max(100, { message: 'Limit must be a whole number between 1 and 100' })
  limit?: number;
}
