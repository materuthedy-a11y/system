import { IsOptional, IsString, IsIn, IsNumber, Matches, MaxLength } from 'class-validator';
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
  @IsNumber()
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;
}
