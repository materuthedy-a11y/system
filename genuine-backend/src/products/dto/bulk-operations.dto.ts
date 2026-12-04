import {
  IsString,
  IsArray,
  IsNumber,
  IsEnum,
  ValidateNested,
  Min,
  IsOptional,
  ArrayMinSize,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateProductDto } from './create-product.dto';

export class BulkUpdatePriceDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one product' })
  @ArrayMaxSize(500, { message: 'Update at most 500 products at a time' })
  @ValidateNested({ each: true })
  @Type(() => PriceUpdateItemDto)
  items: PriceUpdateItemDto[];
}

class PriceUpdateItemDto {
  @IsString()
  productId: string;

  @IsOptional()
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  buyingPrice?: number;

  @IsOptional()
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  sellingPrice?: number;

  @IsOptional()
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  wholesalePrice?: number;
}

export class BulkUpdateStatusDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one product' })
  @ArrayMaxSize(500, { message: 'Update at most 500 products at a time' })
  @IsString({ each: true })
  productIds: string[];

  @IsEnum(['ACTIVE', 'INACTIVE', 'DISCONTINUED'])
  status: string;
}

export class BulkImportProductsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'The import file has no products' })
  @ArrayMaxSize(500, { message: 'Import at most 500 products at a time' })
  @ValidateNested({ each: true })
  @Type(() => CreateProductDto)
  products: CreateProductDto[];
}
