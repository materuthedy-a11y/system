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

export { trimText };

/** Customer name rules, shared by create, edit and CSV import. */
export const CustomerName = (): PropertyDecorator => PartyName('Customer');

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
