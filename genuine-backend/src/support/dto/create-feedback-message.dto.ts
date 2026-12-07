import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class CreateFeedbackMessageDto {
  @IsString()
  @IsNotEmpty({ message: 'Write a message before sending' })
  @Matches(/\S/, { message: 'Write a message before sending' })
  @MaxLength(5000)
  body: string;
}
