import { IsStrongPassword } from '../../common/validators/password-policy';
import { IsString } from 'class-validator';

export class ResetPasswordDto {
  @IsString()
  token: string;

  @IsString()
  @IsStrongPassword()
  newPassword: string;
}
