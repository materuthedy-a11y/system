import { IsString, MaxLength, Matches } from 'class-validator';

const PHOTO_MESSAGE = 'Use a JPG, PNG or WebP cover photo under 5 MB';

/** Same limits as the profile photo (UpdateAvatarDto); empty string removes it. */
export class UpdateCoverPhotoDto {
  @IsString({ message: PHOTO_MESSAGE })
  @MaxLength(7_000_000, { message: PHOTO_MESSAGE })
  @Matches(/^$|^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/, {
    message: PHOTO_MESSAGE,
  })
  coverPhoto: string;
}
