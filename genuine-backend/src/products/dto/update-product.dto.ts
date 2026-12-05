import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

class ProductUnitUpdateDto {
  @IsString()
  unitId: string;

  @IsNumber(
    { allowInfinity: false, allowNaN: false },
    { message: 'Each unit needs a numeric conversion factor' },
  )
  @Min(0.0001, { message: 'Each unit conversion factor must be greater than zero' })
  conversionFactor: number;

  @IsBoolean()
  isDefault: boolean;
}

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(1, { message: 'Enter a product name' })
  @MaxLength(160, { message: 'Product name must not exceed 160 characters' })
  name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @IsString() brandId?: string | null;
  @IsOptional() @IsString() supplierId?: string | null;

  @IsOptional()
  @IsNumber(
    { allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 },
    { message: 'Buying price must be a number with at most 2 decimal places' },
  )
  @Min(0, { message: 'Buying price cannot be negative' })
  buyingPrice?: number;
  @IsOptional()
  @IsNumber(
    { allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 },
    { message: 'Selling price must be a number with at most 2 decimal places' },
  )
  @Min(0, { message: 'Selling price cannot be negative' })
  sellingPrice?: number;
  @IsOptional()
  @IsNumber(
    { allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 },
    { message: 'Wholesale price must be a number with at most 2 decimal places' },
  )
  @Min(0, { message: 'Wholesale price cannot be negative' })
  wholesalePrice?: number | null;

  @IsOptional() @IsString() defaultUnitId?: string;
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ProductUnitUpdateDto)
  @IsArray()
  productUnits?: ProductUnitUpdateDto[];
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(180000, { each: true })
  @ArrayMaxSize(5, { message: 'A product can have at most five images' })
  images?: string[];
  @IsOptional()
  @IsInt({ message: 'Minimum stock must be a whole number' })
  @Min(0, { message: 'Minimum stock cannot be negative' })
  minimumStock?: number;
  @IsOptional()
  @IsInt({ message: 'Reorder level must be a whole number' })
  @Min(0, { message: 'Reorder level cannot be negative' })
  reorderLevel?: number;
  @IsOptional()
  @IsEnum(['ACTIVE', 'INACTIVE', 'DISCONTINUED'], {
    message: 'Status must be ACTIVE, INACTIVE or DISCONTINUED',
  })
  status?: string;
  @IsOptional() @IsString() @MaxLength(128) barcode?: string | null;
  @IsOptional() @IsString() @MaxLength(120) manufacturer?: string | null;
  @IsOptional() @IsNumber({ allowInfinity: false, allowNaN: false }) @Min(0) weight?: number | null;
  @IsOptional() @IsString() @MaxLength(80) color?: string | null;
  @IsOptional() @IsString() @MaxLength(80) size?: string | null;
  @IsOptional()
  @IsInt({ message: 'Expiry days must be a whole number' })
  @Min(0, { message: 'Expiry days cannot be negative' })
  expiryDays?: number | null;
  @IsOptional() @IsBoolean() requiresExpiry?: boolean;
}
