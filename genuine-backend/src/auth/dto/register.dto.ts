import { IsStrongPassword } from '../../common/validators/password-policy';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, MinLength, MaxLength } from 'class-validator';

export class RegisterDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail({}, { message: 'Email must be valid' })
  @MaxLength(254, { message: 'Email must not exceed 254 characters' })
  email: string;

  @IsString()
  @IsStrongPassword()
  password: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(2, { message: 'First name must be at least 2 characters' })
  @MaxLength(60, { message: 'First name must not exceed 60 characters' })
  firstName: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(2, { message: 'Last name must be at least 2 characters' })
  @MaxLength(60, { message: 'Last name must not exceed 60 characters' })
  lastName: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Business name is required' })
  @MinLength(2, { message: 'Business name must be at least 2 characters' })
  @MaxLength(120, { message: 'Business name must not exceed 120 characters' })
  businessName: string;

  @IsString()
  @IsIn(['Distribution', 'Retail', 'Wholesale', 'Other'], {
    message: 'Business type must be Distribution, Retail, Wholesale, or Other',
  })
  businessType: string;
}
