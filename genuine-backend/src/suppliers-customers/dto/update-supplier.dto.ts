import {
  IsString,
  IsEmail,
  IsOptional,
  IsNumber,
  IsEnum,
  Min,
  ValidateNested,
  IsBoolean,
} from 'class-validator';
import { ContactPhone } from '../../common/validators/phone';
import { Type } from 'class-transformer';
import { PartyName } from './party-name';

export class SupplierContactUpdateDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @ContactPhone()
  phone?: string;

  @IsOptional()
  @IsString()
  position?: string;
}

export class SupplierAddressUpdateDto {
  @IsOptional()
  @IsString()
  street?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsString()
  postalCode?: string;

  @IsOptional()
  @IsString()
  country?: string;
}

export class UpdateSupplierDto {
  @IsOptional()
  @PartyName('Supplier')
  name?: string;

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
  @Type(() => SupplierAddressUpdateDto)
  address?: SupplierAddressUpdateDto | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => SupplierContactUpdateDto)
  contacts?: SupplierContactUpdateDto[];

  @IsOptional()
  @IsString()
  bankName?: string;

  @IsOptional()
  @IsString()
  bankAccountNumber?: string;

  @IsOptional()
  @IsString()
  bankSwiftCode?: string;

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  creditLimit?: number;

  @IsOptional()
  @IsEnum(['NET-7', 'NET-14', 'NET-30', 'NET-45', 'NET-60', 'CASH'])
  paymentTerms?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  photo?: string | null;
}
