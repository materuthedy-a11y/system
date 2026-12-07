import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateFeedbackDto {
  @IsIn(['BUG', 'QUESTION', 'IDEA'], { message: 'Choose a ticket type: problem, question or idea' })
  category: string;

  @IsString()
  @IsNotEmpty({ message: 'Enter a subject' })
  @Matches(/\S/, { message: 'Enter a subject' })
  @MaxLength(120)
  subject: string;

  @IsString()
  @IsNotEmpty({ message: 'Enter a message' })
  @Matches(/\S/, { message: 'Enter a message' })
  @MaxLength(5000)
  message: string;

  @IsOptional()
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT'], {
    message: 'Choose a priority: low, normal, high or urgent',
  })
  priority?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  pagePath?: string;
}
