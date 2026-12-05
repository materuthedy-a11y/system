import { IsOptional, IsString, IsIn, IsInt, Matches, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class PurchaseOrderFilterDto {
  @IsOptional()
  @IsString()
  search?: string; // PO number, supplier name

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  locationId?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED', 'CANCELLED'])
  status?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use a start date in YYYY-MM-DD format' })
  dateFrom?: string; // YYYY-MM-DD

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use an end date in YYYY-MM-DD format' })
  dateTo?: string;

  @IsOptional()
  @IsIn(['poNumber', 'totalAmount', 'orderDate', 'createdAt'])
  sortBy?: string; // 'poNumber', 'totalAmount', 'orderDate', 'createdAt'

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: string; // 'asc', 'desc'

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Page must be a whole number of 1 or more' })
  @Min(1, { message: 'Page must be a whole number of 1 or more' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit must be a whole number between 1 and 100' })
  @Min(1, { message: 'Limit must be a whole number between 1 and 100' })
  @Max(100, { message: 'Limit must be a whole number between 1 and 100' })
  limit?: number;
}
