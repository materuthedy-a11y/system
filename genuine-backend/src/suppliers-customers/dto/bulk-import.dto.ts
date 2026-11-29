import { IsArray } from 'class-validator';
import { Type } from 'class-transformer';

// Rows are validated one-by-one inside the service so a single invalid row
// fails only itself instead of rejecting the whole batch at the pipe level.
export class BulkImportCustomersDto {
  @IsArray()
  @Type(() => Object)
  customers: Record<string, unknown>[];
}

export class BulkImportSuppliersDto {
  @IsArray()
  @Type(() => Object)
  suppliers: Record<string, unknown>[];
}
