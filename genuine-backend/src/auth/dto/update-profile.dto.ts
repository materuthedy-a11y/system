import { Transform } from 'class-transformer';
import { PHONE_MESSAGE, PHONE_PATTERN } from '../../common/validators/phone';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/**
 * The signed-in user's own details. Email, role and locations are deliberately not editable
 * here: they are managed by the business owner (Team access) or need verification.
 * Same name limits as Team access so both screens accept the same values.
 */
export class UpdateProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'First name must be at least 2 characters' })
  @MaxLength(80, { message: 'First name must be at most 80 characters' })
  firstName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Last name must be at least 2 characters' })
  @MaxLength(80, { message: 'Last name must be at most 80 characters' })
  lastName?: string;

  /** Empty string clears the number. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(30, { message: 'Phone number must be at most 30 characters' })
  @Matches(new RegExp(`^$|${PHONE_PATTERN.source}`), { message: PHONE_MESSAGE })
  phone?: string;
}
