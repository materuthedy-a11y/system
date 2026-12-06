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
  MinLength,
} from 'class-validator';
import { ContactPhone } from '../../common/validators/phone';
import { Transform, Type } from 'class-transformer';

/** Trim text so " Juma " and "Juma" are the same value everywhere (checks, storage, search). */
export const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Customer name rules, shared by create, edit and CSV import. */
export function CustomerName(): PropertyDecorator {
  return (target, key) => {
    Transform(trimText)(target, key);
    IsString({ message: 'Customer name is required' })(target, key);
    MinLength(2, { message: 'Customer name must be at least 2 characters' })(target, key);
    MaxLength(120, { message: 'Customer name must be at most 120 characters' })(target, key);
  };
}

export class CustomerContactDto {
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

export class CustomerAddressDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'Address street is required' })
  street: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'Address city is required' })
  city: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'Address region is required' })
  region: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: 'Address postal code is required' })
  postalCode: string;

  @IsOptional()
  @IsString()
  country?: string;
}

export class CreateCustomerDto {
  @CustomerName()
  name: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(40, { message: 'Customer code must be at most 40 characters' })
  customerCode?: string;

  @IsEnum(['RETAIL', 'WHOLESALE', 'CORPORATE', 'DISTRIBUTOR'])
  customerType: string;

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
  @Type(() => CustomerAddressDto)
  address?: CustomerAddressDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CustomerContactDto)
  contacts?: CustomerContactDto[];

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsNumber()
  @Min(0)
  creditLimit: number;

  @IsEnum(['NET-7', 'NET-14', 'NET-30', 'NET-45', 'NET-60', 'COD', 'PREPAID'])
  paymentTerms: string;

  @IsNumber()
  @Min(0)
  openingBalance: number;

  @IsBoolean()
  isActive: boolean;

  @IsOptional()
  @IsEnum(['ACTIVE', 'SUSPENDED', 'BLACKLISTED', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180_000)
  photo?: string | null;
}
