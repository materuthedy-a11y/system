import {
  IsString,
  IsNumber,
  IsBoolean,
  IsEnum,
  IsOptional,
  Matches,
  Min,
  Max,
  MaxLength,
  MinLength,
  IsEmail,
  IsIn,
  ValidateIf,
} from 'class-validator';
import { ContactPhone } from '../../common/validators/phone';
import { IsTimeZone } from '../../common/validators/time-zone';
import { Transform } from 'class-transformer';

export class UpdateBusinessProfileDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: 'Business name must be at least 2 characters' })
  @MaxLength(120, { message: 'Business name must be at most 120 characters' })
  name?: string;

  /** Empty string clears the number. */
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @ContactPhone()
  phone?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @ContactPhone()
  phone2?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  registrationNumber?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsTimeZone()
  timezone?: string;

  @IsOptional()
  @IsIn(['en', 'sw'], { message: 'Language must be English or Swahili' })
  language?: string;

  /** Empty string clears the email. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @ValidateIf((_, value) => value !== '')
  @IsEmail({}, { message: 'Enter a valid email address' })
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  businessDescription?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: 'Business name must be at least 2 characters' })
  @MaxLength(120, { message: 'Business name must be at most 120 characters' })
  businessName?: string;

  @IsOptional()
  @IsString()
  businessType?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @Matches(/^(?:https:\/\/[^\s]+|data:image\/webp;base64,[A-Za-z0-9+/]+={0,2})$/, {
    message: 'Use an HTTPS logo link or upload a logo image',
  })
  @MaxLength(90_000)
  logoUrl?: string | null;

  @IsOptional()
  @IsIn(['CALENDAR', 'JULY', 'APRIL'], {
    message: 'Financial year must start in January (calendar), April or July',
  })
  financialYear?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  taxPercentage?: number;

  @IsOptional()
  @IsBoolean()
  allowNegativeStock?: boolean;

  @IsOptional()
  @IsBoolean()
  requireApprovalForDiscounts?: boolean;

  @IsOptional()
  @IsBoolean()
  requireApprovalForReturns?: boolean;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z]{3}$/, { message: 'Currency must be a three-letter ISO code' })
  currency?: string;

  @IsOptional()
  @IsEnum(['FIFO', 'WEIGHTED_AVERAGE'])
  costingMethod?: 'FIFO' | 'WEIGHTED_AVERAGE';
}

export class BusinessProfileResponseDto {
  id: string;
  name: string;
  businessType: string;
  description?: string;
  email?: string;
  phone?: string;
  phone2?: string;
  legalName?: string;
  registrationNumber?: string;
  address?: string;
  city?: string;
  region?: string;
  country: string;
  taxId?: string;
  timezone: string;
  language: string;
  website?: string;
  logoUrl?: string;
  financialYear: string;
  currency: string;
  taxPercentage: number;
  allowNegativeStock: boolean;
  requireApprovalForDiscounts: boolean;
  requireApprovalForReturns: boolean;
  costingMethod: string;
  isSetupComplete: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
