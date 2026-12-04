import { IsStrongPassword } from '../../common/validators/password-policy';
import { IsString, IsOptional } from 'class-validator';

export class ChangePasswordDto {
  @IsOptional()
  @IsString()
  currentPassword?: string;

  @IsOptional()
  @IsString()
  oldPassword?: string;

  @IsString()
  @IsStrongPassword()
  newPassword: string;
}
