import {
  IsString,
  IsEmail,
  IsOptional,
  IsNumber,
  IsEnum,
  Min,
  ValidateNested,
  IsBoolean,
  IsNotEmpty,
  MaxLength,
} from 'class-validator';
import { ContactPhone } from '../../common/validators/phone';
import { Transform, Type } from 'class-transformer';
import { PartyName, trimText } from './party-name';

export class SupplierContactDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'Contact first name is required' })
  firstName: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'Contact last name is required' })
  lastName: string;

  @IsEmail()
  email: string;

  @ContactPhone()
  phone: string;

  @IsOptional()
  @IsString()
  position?: string;
}

export class SupplierAddressDto {
  @IsString()
  street: string;

  @IsString()
  city: string;

  @IsString()
  region: string;

  @IsString()
  postalCode: string;

  @IsOptional()
  @IsString()
  country?: string;
}

export class CreateSupplierDto {
  @PartyName('Supplier')
  name: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(40, { message: 'Supplier code must be at most 40 characters' })
  supplierCode?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEmail()
  email: string;

  @ContactPhone()
  phone: string;

  @IsOptional()
  @ContactPhone()
  secondaryPhone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SupplierAddressDto)
  address?: SupplierAddressDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => SupplierContactDto)
  contacts?: SupplierContactDto[];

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

  @IsEnum(['NET-7', 'NET-14', 'NET-30', 'NET-45', 'NET-60', 'CASH'])
  paymentTerms: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  openingBalance?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  photo?: string;
}
