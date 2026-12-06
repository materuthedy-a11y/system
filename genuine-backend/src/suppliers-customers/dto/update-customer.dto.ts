import {
  IsString,
  IsEmail,
  IsOptional,
  IsNumber,
  IsEnum,
  Min,
  ValidateNested,
  IsBoolean,
  MaxLength,
} from 'class-validator';
import { ContactPhone } from '../../common/validators/phone';
import { Type } from 'class-transformer';
// Edits replace the whole address and contact list, so they follow the same rules as create.
import { CustomerAddressDto, CustomerContactDto, CustomerName } from './create-customer.dto';

export class UpdateCustomerDto {
  @IsOptional()
  @CustomerName()
  name?: string;

  @IsOptional()
  @IsEnum(['RETAIL', 'WHOLESALE', 'CORPORATE', 'DISTRIBUTOR'])
  customerType?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @ContactPhone()
  phone?: string;

  @IsOptional()
  @ContactPhone()
  secondaryPhone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CustomerAddressDto)
  address?: CustomerAddressDto | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CustomerContactDto)
  contacts?: CustomerContactDto[];

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  creditLimit?: number;

  @IsOptional()
  @IsEnum(['NET-7', 'NET-14', 'NET-30', 'NET-45', 'NET-60', 'COD', 'PREPAID'])
  paymentTerms?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsEnum(['ACTIVE', 'SUSPENDED', 'BLACKLISTED', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180_000)
  photo?: string | null;
}
