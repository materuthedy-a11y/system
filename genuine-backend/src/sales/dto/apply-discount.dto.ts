import { IsNumber, IsOptional, IsString, Max, Min, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';

export class ApplyDiscountDto {
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  percentage: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
