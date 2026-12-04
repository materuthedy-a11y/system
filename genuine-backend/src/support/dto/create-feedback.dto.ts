import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateFeedbackDto {
  @IsIn(['BUG', 'QUESTION', 'IDEA'])
  category: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'Enter a subject' })
  @MaxLength(120)
  subject: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'Enter a message' })
  @MaxLength(5000)
  message: string;

  @IsOptional()
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT'])
  priority?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  pagePath?: string;
}
