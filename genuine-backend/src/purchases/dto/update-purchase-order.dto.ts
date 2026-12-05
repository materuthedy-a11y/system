import {
  IsString,
  IsNumber,
  IsOptional,
  ValidateNested,
  Min,
  ArrayMinSize,
  IsDate,
  Max,
  IsBoolean,
  MaxLength,
  Validate,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ExclusivePurchaseTaxInputsConstraint } from './create-purchase-order.dto';

export class UpdatePurchaseOrderItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  id?: string;

  @IsString()
  @MaxLength(128)
  productId: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  unitId?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  quantity: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdatePurchaseOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  locationId?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  expectedDeliveryDate?: Date;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => UpdatePurchaseOrderItemDto)
  @ArrayMinSize(1)
  items?: UpdatePurchaseOrderItemDto[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  shippingCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Validate(ExclusivePurchaseTaxInputsConstraint)
  taxAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  taxPercentage?: number;

  @IsOptional()
  @IsBoolean()
  taxRecoverable?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNumber?: string;
}
