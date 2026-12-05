import {
  IsString,
  IsNumber,
  IsOptional,
  IsEnum,
  Min,
  ValidateNested,
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

class ProductUnitDto {
  @IsString()
  unitId: string;

  @IsNumber(
    { allowInfinity: false, allowNaN: false },
    { message: 'Each unit needs a numeric conversion factor' },
  )
  @Min(0.01, { message: 'Each unit conversion factor must be greater than zero' })
  conversionFactor: number;

  @IsBoolean()
  isDefault: boolean;
}

export class CreateProductDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(1, { message: 'Enter a SKU' })
  @MaxLength(64, { message: 'SKU must not exceed 64 characters' })
  sku: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(1, { message: 'Enter a product name' })
  @MaxLength(160, { message: 'Product name must not exceed 160 characters' })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsString()
  categoryId: string;

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsNumber(
    { allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 },
    { message: 'Buying price must be a number with at most 2 decimal places' },
  )
  @Min(0, { message: 'Buying price cannot be negative' })
  buyingPrice: number;

  @IsNumber(
    { allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 },
    { message: 'Selling price must be a number with at most 2 decimal places' },
  )
  @Min(0, { message: 'Selling price cannot be negative' })
  sellingPrice: number;

  @IsOptional()
  @IsNumber(
    { allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 },
    { message: 'Wholesale price must be a number with at most 2 decimal places' },
  )
  @Min(0, { message: 'Wholesale price cannot be negative' })
  wholesalePrice?: number;

  @IsString()
  defaultUnitId: string;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ProductUnitDto)
  @ArrayMinSize(1, { message: 'Add at least one unit' })
  productUnits?: ProductUnitDto[];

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

  @IsOptional()
  @IsString()
  @MaxLength(128)
  barcode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  manufacturer?: string;

  @IsOptional()
  @IsNumber({ allowInfinity: false, allowNaN: false })
  @Min(0)
  weight?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  size?: string;

  @IsOptional()
  @IsInt({ message: 'Expiry days must be a whole number' })
  @Min(0, { message: 'Expiry days cannot be negative' })
  expiryDays?: number;

  @IsOptional()
  @IsBoolean()
  requiresExpiry?: boolean;
}
