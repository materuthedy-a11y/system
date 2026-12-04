import { IsString, MaxLength, Matches } from 'class-validator';

const PHOTO_MESSAGE = 'Use a JPG, PNG or WebP profile photo under 5 MB';

export class UpdateAvatarDto {
  @IsString({ message: PHOTO_MESSAGE })
  @MaxLength(7_000_000, { message: PHOTO_MESSAGE })
  @Matches(/^$|^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/, {
    message: PHOTO_MESSAGE,
  })
  avatar: string;
}
