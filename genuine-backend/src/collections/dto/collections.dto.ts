import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class DebtorQueryDto {
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsIn(['current', '30', '60', '90', '120']) bucket?: string;
  @IsOptional() @IsIn(['contactable', 'opted_out', 'all']) contactable?: string;
  @IsOptional() @IsIn(['balance', 'daysOverdue', 'name', 'risk']) sortBy?: string;
  @IsOptional() @IsIn(['asc', 'desc']) sortOrder?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class SendReminderItemDto {
  @IsString() @MaxLength(64) customerId!: string;
  @IsOptional() @IsString() @MaxLength(64) invoiceId?: string;
  @IsIn(['EMAIL', 'SMS']) channel!: 'EMAIL' | 'SMS';
  @IsOptional() @IsIn(['sw', 'en']) language?: 'sw' | 'en';
  @IsOptional() @IsString() @MaxLength(40) stage?: string;
}

export class SendReminderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SendReminderItemDto)
  items!: SendReminderItemDto[];
  @IsOptional() @IsBoolean() force?: boolean;
}

export class ReminderListQueryDto {
  @IsOptional() @IsString() @MaxLength(64) customerId?: string;
  @IsOptional() @IsString() @MaxLength(64) invoiceId?: string;
  @IsOptional() @IsIn(['EMAIL', 'SMS']) channel?: string;
  @IsOptional() @IsIn(['SCHEDULED', 'SENT', 'FAILED', 'CANCELLED', 'SKIPPED']) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class OptOutDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class PreferenceDto {
  @IsOptional() @IsBoolean() emailEnabled?: boolean;
  @IsOptional() @IsBoolean() smsEnabled?: boolean;
  @IsOptional() @IsIn(['EMAIL', 'SMS']) preferredChannel?: 'EMAIL' | 'SMS';
  @IsOptional() @IsIn(['sw', 'en']) preferredLanguage?: 'sw' | 'en';
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class ScheduleDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(30) dueSoonDays?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) earlyOverdueDays?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(7) @Max(365) longOverdueDays?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) overdueIntervalDays?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) maxRemindersPerInvoice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) maxRemindersPerCustomer?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(720) cooldownHours?: number;
  @IsOptional() @IsBoolean() workingHoursOnly?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(23) workStartHour?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(23) workEndHour?: number;
  @IsOptional() @IsBoolean() skipWeekends?: boolean;
  @IsOptional() @IsBoolean() emailEnabled?: boolean;
  @IsOptional() @IsBoolean() smsEnabled?: boolean;
  @IsOptional() @IsIn(['sw', 'en']) defaultLanguage?: 'sw' | 'en';
}

export { IsEmail };

export class PaymentInstructionsDto {
  @IsOptional() @IsString() @MaxLength(40) mpesaPaybill?: string | null;
  @IsOptional() @IsString() @MaxLength(40) mpesaTill?: string | null;
  @IsOptional() @IsString() @MaxLength(40) tigoPesa?: string | null;
  @IsOptional() @IsString() @MaxLength(40) airtelMoney?: string | null;
  @IsOptional() @IsString() @MaxLength(40) halotelPesa?: string | null;
  @IsOptional() @IsString() @MaxLength(80) bankName?: string | null;
  @IsOptional() @IsString() @MaxLength(60) bankAccount?: string | null;
  @IsOptional() @IsString() @MaxLength(120) accountName?: string | null;
  @IsOptional() @IsString() @MaxLength(300) customNote?: string | null;
}
