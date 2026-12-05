import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, Max, Min, IsInt, IsNumber, MaxLength } from 'class-validator';

export class SalesInvoiceFilterDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  salespersonId?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'OVERDUE'])
  status?: string;

  @IsOptional()
  @IsString()
  dateFrom?: string;

  @IsOptional()
  @IsString()
  dateTo?: string;

  @IsOptional()
  @IsIn(['INVOICE', 'ISSUED'])
  dateBasis?: 'INVOICE' | 'ISSUED';

  @IsOptional()
  @IsIn(['invoiceNumber', 'totalAmount', 'invoiceDate', 'issuedDate', 'dueDate', 'createdAt'])
  sortBy?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class SalesPaymentDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  paymentNumber?: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @IsString()
  paymentMethodId: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class SalesCancelDto {
  @IsString()
  @MaxLength(500)
  reason: string;
}

export class SalesRejectDto {
  @IsString()
  @MaxLength(500)
  reason: string;
}
